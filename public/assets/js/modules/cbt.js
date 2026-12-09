import { db, getMeta, setMeta, deleteMeta } from '../db.js';
import { enqueueMutation } from '../sync.js';
import { escapeHtml, renderEmptyState, setButtonLoading, renderCollapsibleSection, bindCollapsibleSections } from '../ui/components.js';
import { toast } from '../ui/notifications.js';
import { renderIcon } from '../ui/icons.js';
import { openMenu } from '../ui/overlays.js';
import { computeGrade } from './report-cards.js';
import { getAvailableSessions, fetchTermsForSession, getActiveCalendar } from './academic-session.js';

// ============================================================================
// LOCAL EXAM PAPER ENCRYPTION (Web Crypto AES-GCM + Local HTTP Dev Fallback)
// ============================================================================
async function deriveLocalPaperKey(secretSeed) {
    if (!(window.crypto && window.crypto.subtle)) return null;
    const raw = new TextEncoder().encode(secretSeed.padEnd(32, '0').slice(0, 32));
    return window.crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

async function sealExamPaper(secretSeed, payloadObj) {
function uint8ToBase64(bytes) {
    let bin = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
        bin += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    return btoa(bin);
}

function base64ToUint8(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
        out[i] = bin.charCodeAt(i);
    }
    return out;
}

    const json = JSON.stringify(payloadObj);
    const key = await deriveLocalPaperKey(secretSeed);
    if (key) {
        const iv = window.crypto.getRandomValues(new Uint8Array(12));
        const ct = await window.crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(json));
        return {
            alg: 'AES-GCM',
            iv: uint8ToBase64(iv),
            ct: uint8ToBase64(new Uint8Array(ct))
        };
    }
    return { alg: 'B64', ct: uint8ToBase64(new TextEncoder().encode(json)) };
}

async function unsealExamPaper(secretSeed, sealed) {
    if (!sealed) return null;
    try {
        if (sealed.alg === 'AES-GCM') {
            const key = await deriveLocalPaperKey(secretSeed);
            if (!key) return null;
            const iv = base64ToUint8(sealed.iv);
            const ct = base64ToUint8(sealed.ct);
            const plain = await window.crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ct);
            return JSON.parse(new TextDecoder().decode(plain));
        }
        return JSON.parse(new TextDecoder().decode(base64ToUint8(sealed.ct)));
    } catch {
        return null;
    }
}

function deterministicShuffle(items, seedStr) {
    const arr = [...items];
    let h = 2166136261;
    for (let i = 0; i < seedStr.length; i++) {
        h ^= seedStr.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    for (let i = arr.length - 1; i > 0; i--) {
        h ^= h << 13; h ^= h >>> 17; h ^= h << 5;
        const j = Math.abs(h) % (i + 1);
        [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
}

function gradeAttempt(questions, answers, maxGradebookScore, manualScore = 0) {
    let objectiveScore = 0;
    let totalPossible = 0;
    let shortAnswerCount = 0;

    for (const q of questions) {
        const pts = Number(q.points) || 1;
        totalPossible += pts;
        const given = String(answers[q.id] ?? '').trim();
        if (q.type === 'mcq' || q.type === 'tf') {
            if (given !== '' && given.toLowerCase() === String(q.correct || '').trim().toLowerCase()) {
                objectiveScore += pts;
            }
        } else if (q.type === 'short') {
            shortAnswerCount++;
            if (q.correct && given.toLowerCase() === String(q.correct).trim().toLowerCase()) {
                objectiveScore += pts;
            }
        }
    }

    const earned = Math.min(totalPossible, objectiveScore + (Number(manualScore) || 0));
    const scaledScore = totalPossible > 0
        ? Math.round(((earned / totalPossible) * (Number(maxGradebookScore) || 60)) * 10) / 10
        : 0;

    return { objectiveScore, totalPossible, scaledScore, shortAnswerCount };
}

function formatCountdown(ms) {
    const totalSec = Math.max(0, Math.floor(ms / 1000));
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Offline-First CBT & Computer Lab Exam App (/cbt)
 */
export async function renderCbtApp(container, { tenant, operator, lockedStudent = null, onExit = null, initialTab = '' }) {
    const isStudentOnly = Boolean(lockedStudent) || operator?.role === 'student';

    const [rawArms, rawSubjects, rawStudents, rawExams, rawAttempts] = await Promise.all([
        db.class_arms.where('tenant_id').equals(tenant.id).toArray(),
        db.subjects.where('tenant_id').equals(tenant.id).toArray(),
        db.students.where('tenant_id').equals(tenant.id).toArray(),
        db.cbt_exams.where('tenant_id').equals(tenant.id).toArray(),
        db.cbt_attempts.where('tenant_id').equals(tenant.id).toArray()
    ]);

    const classArms = rawArms.filter((a) => !a.is_deleted);
    const subjects = rawSubjects.filter((s) => !s.is_deleted);
    const students = rawStudents.filter((s) => !s.is_deleted && (s.status || 'active') === 'active');
    let exams = rawExams.filter((e) => !e.is_deleted).sort((a, b) => Number(b.updated_at || 0) - Number(a.updated_at || 0));
    let attempts = rawAttempts.filter((a) => !a.is_deleted);

    const curr = tenant.curriculum || {};
    const sessions = getAvailableSessions(tenant);
    const terms = curr.calendar?.labels || ['First Term', 'Second Term', 'Third Term'];
    const columns = curr.assessments?.columns || [
        { key: 'ca1', label: '1st CA', max: 20 },
        { key: 'ca2', label: '2nd CA', max: 20 },
        { key: 'exam', label: 'Exam', max: 60 }
    ];
    const gradingScale = curr.grading || [];

    const armMap = new Map(classArms.map((a) => [a.id, `${a.level_name} ${a.arm_label}`]));
    const subjectMap = new Map(subjects.map((s) => [s.id, s.name]));
    const studentMap = new Map(students.map((s) => [s.id, s]));

    let activeTab = (initialTab && ['bank', 'runner', 'results'].includes(initialTab))
        ? initialTab
        : (isStudentOnly ? 'runner' : 'bank'); // 'bank' | 'runner' | 'results'
    let editingExam = null;
    let activeSession = null; // Live exam runner session
    let timerInterval = null;
    let selectedResultExamId = exams[0]?.id || '';

    // Check if an interrupted offline exam session exists in IndexedDB (crash/refresh recovery!)
    const activePointerKey = `cbt_active_session_${tenant.id}`;
    const savedPointer = await getMeta(activePointerKey, null);
    if (savedPointer?.examId && savedPointer?.studentId) {
        const sealed = await getMeta(`cbt_paper_${tenant.id}_${savedPointer.examId}_${savedPointer.studentId}`, null);
        const restored = await unsealExamPaper(`${tenant.id}:${savedPointer.studentId}`, sealed);
        if (restored) {
            activeSession = restored;
            activeTab = 'runner';
        }
    }

    function stopTimer() {
        if (timerInterval) {
            clearInterval(timerInterval);
            timerInterval = null;
        }
    }

    async function persistActiveSession() {
        if (!activeSession) return;
        const sealed = await sealExamPaper(`${tenant.id}:${activeSession.studentId}`, activeSession);
        await setMeta(`cbt_paper_${tenant.id}_${activeSession.examId}_${activeSession.studentId}`, sealed);
        await setMeta(activePointerKey, { examId: activeSession.examId, studentId: activeSession.studentId });
    }

    async function submitActiveExam(autoExpired = false) {
        if (!activeSession) return;
        stopTimer();

        const exam = exams.find((e) => e.id === activeSession.examId);
        const maxGb = exam?.max_gradebook_score ?? activeSession.maxGradebookScore ?? 60;
        const graded = gradeAttempt(activeSession.questions, activeSession.answers, maxGb, 0);
        const now = Date.now();

        const existing = attempts.find((a) => a.exam_id === activeSession.examId && a.student_id === activeSession.studentId);
        const attemptRec = {
            id: existing?.id || crypto.randomUUID(),
            tenant_id: tenant.id,
            exam_id: activeSession.examId,
            student_id: activeSession.studentId,
            answers_json: activeSession.answers,
            objective_score: graded.objectiveScore,
            manual_score: 0,
            max_score: graded.totalPossible || 100,
            scaled_score: graded.scaledScore,
            started_at_ms: activeSession.startedAtMs,
            submitted_at_ms: now,
            status: 'submitted',
            updated_at: now,
            is_deleted: 0
        };

        await db.cbt_attempts.put(attemptRec);
        await enqueueMutation({
            tenantId: tenant.id,
            userId: operator?.id || activeSession.studentId,
            moduleSlug: 'cbt_exams',
            entityTable: 'cbt_attempts',
            entityId: attemptRec.id,
            action: 'upsert',
            payload: attemptRec,
            label: `CBT submission (${activeSession.studentCode})`
        });

        attempts = attempts.filter((a) => a.id !== attemptRec.id);
        attempts.push(attemptRec);

        // Clean up local active session pointer
        await deleteMeta(activePointerKey);
        await deleteMeta(`cbt_paper_${tenant.id}_${activeSession.examId}_${activeSession.studentId}`);

        const summary = {
            examTitle: activeSession.examTitle,
            studentName: activeSession.studentName,
            objectiveScore: graded.objectiveScore,
            totalPossible: graded.totalPossible,
            scaledScore: graded.scaledScore,
            maxGradebookScore: maxGb,
            autoExpired
        };
        activeSession = null;

        toast.success(
            autoExpired ? 'Time expired \u2014 Exam auto-submitted' : 'Exam submitted & graded offline',
            `Score: ${summary.objectiveScore}/${summary.totalPossible} (Scaled: ${summary.scaledScore}/${summary.maxGradebookScore})`
        );

        renderSubmissionReceipt(summary);
    }

    function renderSubmissionReceipt(summary) {
        container.innerHTML = `
            <div class="surface-card p-4 p-md-5 mx-auto text-center" style="max-width: 560px;">
                <div class="lobey-empty-icon mb-3"><i class="fa-solid fa-check text-success"></i></div>
                <h2 class="font-editorial h2 text-white mb-1">${summary.autoExpired ? 'Time Up \u2014 Submitted' : 'Exam Submitted'}</h2>
                <p class="small text-muted-ink mb-4">${escapeHtml(summary.examTitle)} \u00b7 ${escapeHtml(summary.studentName)}</p>

                <div class="row g-2 mb-4">
                    <div class="col-6">
                        <div class="surface-inset p-3">
                            <div class="small text-subtle-ink">Raw Score</div>
                            <div class="h4 fw-bold text-white mb-0">${summary.objectiveScore} / ${summary.totalPossible}</div>
                        </div>
                    </div>
                    <div class="col-6">
                        <div class="surface-inset p-3">
                            <div class="small text-subtle-ink">Gradebook Score</div>
                            <div class="h4 fw-bold text-success mb-0">${summary.scaledScore} / ${summary.maxGradebookScore}</div>
                        </div>
                    </div>
                </div>

                <p class="small text-muted-ink mb-4">
                    Saved safely to local device storage and queued for automatic sync to the school gradebook.
                </p>

                <button type="button" id="cbt-done-return" class="btn btn-primary-minimal px-4 py-2">
                    ${isStudentOnly ? 'Return to Available Exams' : 'Back to CBT Studio'}
                </button>
            </div>
        `;
        container.querySelector('#cbt-done-return')?.addEventListener('click', () => draw());
    }

    async function pushAttemptToGradebook(exam, attempt) {
        const now = Date.now();
        const existingAss = await db.assessments
            .where('tenant_id').equals(tenant.id)
            .filter((a) =>
                !a.is_deleted &&
                a.student_id === attempt.student_id &&
                a.subject_id === exam.subject_id &&
                a.academic_year === exam.academic_year &&
                a.term_label === exam.term_label
            )
            .first();

        const scores = existingAss
            ? (typeof existingAss.scores_json === 'string' ? JSON.parse(existingAss.scores_json || '{}') : { ...(existingAss.scores_json || {}) })
            : {};

        scores[exam.assessment_column_key || 'exam'] = Number(attempt.scaled_score) || 0;
        const total = Object.values(scores).reduce((s, v) => s + (Number(v) || 0), 0);
        const g = computeGrade(total, gradingScale);

        const assRecord = {
            id: existingAss?.id || crypto.randomUUID(),
            tenant_id: tenant.id,
            student_id: attempt.student_id,
            class_arm_id: exam.class_arm_id,
            subject_id: exam.subject_id,
            academic_year: exam.academic_year,
            term_label: exam.term_label,
            scores_json: scores,
            total_score: Math.round(total * 10) / 10,
            grade_letter: g.grade,
            remark: g.remark,
            recorded_by: operator?.id || 'cbt_engine',
            updated_at: now,
            is_deleted: 0
        };

        await db.assessments.put(assRecord);
        await enqueueMutation({
            tenantId: tenant.id,
            userId: operator?.id || 'cbt_engine',
            moduleSlug: 'core_academics',
            entityTable: 'assessments',
            entityId: assRecord.id,
            action: 'upsert',
            payload: assRecord,
            label: `CBT gradebook sync (${exam.assessment_column_key})`
        });

        const updatedAttempt = { ...attempt, status: 'synced_to_gradebook', updated_at: now };
        await db.cbt_attempts.put(updatedAttempt);
        await enqueueMutation({
            tenantId: tenant.id,
            userId: operator?.id || 'cbt_engine',
            moduleSlug: 'cbt_exams',
            entityTable: 'cbt_attempts',
            entityId: updatedAttempt.id,
            action: 'upsert',
            payload: updatedAttempt,
            label: 'Mark CBT attempt synced'
        });

        attempts = attempts.map((a) => (a.id === updatedAttempt.id ? updatedAttempt : a));
    }

    function draw() {
        stopTimer();

        if (activeSession) {
            renderLiveExamRunner();
            return;
        }

        const cbtModes = [
            ...(!isStudentOnly ? [{ id: 'bank', label: `Question Banks (${exams.length})`, subtitle: 'Create & manage offline papers', icon: 'layers' }] : []),
            { id: 'runner', label: 'Take Exam (Lab Mode)', subtitle: 'Timed encrypted test runner', icon: 'cbt' },
            ...(!isStudentOnly ? [{ id: 'results', label: 'Results & Gradebook Sync', subtitle: 'Review attempts & post scores', icon: 'analytics' }] : [])
        ];
        const curCbtMode = cbtModes.find((m) => m.id === activeTab) || cbtModes[0];

        container.innerHTML = `
            <div class="d-flex flex-wrap justify-content-between align-items-end gap-3 mb-4">
                <div>
                    <p class="text-subtle-ink small mb-1">Offline Computer Lab Engine \u00b7 Encrypted Local Papers</p>
                    <h1 class="font-editorial display-6 text-white mb-0">CBT &amp; Offline Exams</h1>
                </div>
                <div class="d-flex align-items-center gap-2">
                    ${cbtModes.length > 1 ? `
                        <button type="button" id="cbt-mode-menu-btn" class="lobey-menu-trigger" aria-haspopup="menu" aria-expanded="false">
                            ${renderIcon(curCbtMode.icon, { size: 15 })}
                            <span>${escapeHtml(curCbtMode.label)}</span>
                            <span class="lobey-menu-caret">${renderIcon('chevron-down', { size: 13 })}</span>
                        </button>
                    ` : ''}
                    ${onExit ? `<button type="button" id="cbt-exit-btn" class="btn btn-ghost-minimal btn-sm px-3">Back to Portal</button>` : ''}
                </div>
            </div>

            <div id="cbt-body"></div>
        `;

        container.querySelector('#cbt-exit-btn')?.addEventListener('click', () => onExit?.());
        container.querySelector('#cbt-mode-menu-btn')?.addEventListener('click', (e) => {
            openMenu({
                trigger: e.currentTarget,
                width: 260,
                items: [
                    { type: 'label', label: 'CBT Workspace Views' },
                    ...cbtModes.map((m) => ({
                        label: m.label,
                        subtitle: m.subtitle,
                        icon: m.icon,
                        active: activeTab === m.id,
                        onSelect: () => {
                            activeTab = m.id;
                            editingExam = null;
                            draw();
                        }
                    }))
                ]
            });
        });

        const body = container.querySelector('#cbt-body');
        if (activeTab === 'bank') renderBankTab(body);
        else if (activeTab === 'runner') renderRunnerLobby(body);
        else renderResultsTab(body);
    }

    function renderBankTab(body) {
        if (editingExam) {
            const qList = Array.isArray(editingExam.questions_json) ? editingExam.questions_json : [];
            body.innerHTML = `
                <div class="surface-card p-4">
                    <div class="d-flex justify-content-between align-items-center mb-3">
                        <h2 class="h6 fw-semibold text-white mb-0">${editingExam._isNew ? 'Create CBT Exam' : 'Edit CBT Exam'}</h2>
                        <button type="button" id="cbt-cancel-edit" class="btn btn-ghost-minimal btn-sm">Back to Exams</button>
                    </div>

                    <div class="lobey-collapsible-stack mb-4">
                        ${renderCollapsibleSection({
                            id: 'cbt-sec-config',
                            title: 'Exam Scope, Timing & Gradebook Column',
                            subtitle: `${editingExam.title || 'Untitled Exam'} \u00b7 ${Number(editingExam.duration_minutes) || 30} min`,
                            icon: 'sliders',
                            badgeHtml: `<span class="lobey-pill text-capitalize">${escapeHtml(editingExam.status || 'draft')}</span>`,
                            open: true,
                            bodyHtml: `
                                <div class="row g-2">
                                    <div class="col-md-6">
                                        <label class="lobey-label">Exam Title</label>
                                        <input id="cbt-f-title" class="form-control form-control-sm lobey-input" value="${escapeHtml(editingExam.title)}" placeholder="e.g. Mid-Term Mathematics CBT" />
                                    </div>
                                    <div class="col-md-3">
                                        <label class="lobey-label">Class Arm</label>
                                        <select id="cbt-f-arm" class="form-select form-select-sm lobey-input">
                                            ${classArms.map((a) => `<option value="${escapeHtml(a.id)}" ${a.id === editingExam.class_arm_id ? 'selected' : ''}>${escapeHtml(a.level_name)} ${escapeHtml(a.arm_label)}</option>`).join('')}
                                        </select>
                                    </div>
                                    <div class="col-md-3">
                                        <label class="lobey-label">Subject</label>
                                        <select id="cbt-f-sub" class="form-select form-select-sm lobey-input">
                                            ${subjects.map((s) => `<option value="${escapeHtml(s.id)}" ${s.id === editingExam.subject_id ? 'selected' : ''}>${escapeHtml(s.name)}</option>`).join('')}
                                        </select>
                                    </div>
                                    <div class="col-md-3">
                                        <label class="lobey-label">Academic Session</label>
                                        <select id="cbt-f-session" class="form-select form-select-sm lobey-input font-mono-subtle tabular-nums">
                                            ${sessions.map((s) => `
                                                <option value="${escapeHtml(s.id)}" ${s.id === (editingExam.academic_year || curr.calendar?.current_session || '2026/2027') ? 'selected' : ''}>
                                                    ${escapeHtml(s.name)}${s.is_current ? ' (Current)' : ''}
                                                </option>
                                            `).join('')}
                                        </select>
                                    </div>
                                    <div class="col-md-3">
                                        <label class="lobey-label">Term</label>
                                        <select id="cbt-f-term" class="form-select form-select-sm lobey-input" ${!(editingExam.academic_year || curr.calendar?.current_session) ? 'disabled' : ''}>
                                            ${terms.map((t) => `<option value="${escapeHtml(t)}" ${t === editingExam.term_label ? 'selected' : ''}>${escapeHtml(t)}</option>`).join('')}
                                        </select>
                                    </div>
                                    <div class="col-md-3">
                                        <label class="lobey-label">Target Gradebook Column</label>
                                        <select id="cbt-f-col" class="form-select form-select-sm lobey-input">
                                            ${columns.map((c) => `<option value="${escapeHtml(c.key)}" data-max="${c.max}" ${c.key === editingExam.assessment_column_key ? 'selected' : ''}>${escapeHtml(c.label)} (Max ${c.max})</option>`).join('')}
                                        </select>
                                    </div>
                                    <div class="col-md-2">
                                        <label class="lobey-label">Duration (min)</label>
                                        <input type="number" min="1" max="240" id="cbt-f-dur" class="form-control form-control-sm lobey-input" value="${Number(editingExam.duration_minutes) || 30}" />
                                    </div>
                                    <div class="col-md-2">
                                        <label class="lobey-label">Status</label>
                                        <select id="cbt-f-status" class="form-select form-select-sm lobey-input">
                                            <option value="draft" ${editingExam.status === 'draft' ? 'selected' : ''}>Draft</option>
                                            <option value="published" ${editingExam.status === 'published' ? 'selected' : ''}>Published</option>
                                            <option value="closed" ${editingExam.status === 'closed' ? 'selected' : ''}>Closed</option>
                                        </select>
                                    </div>
                                    <div class="col-md-2 d-flex align-items-end">
                                        <div class="form-check form-switch mb-1">
                                            <input class="form-check-input" type="checkbox" id="cbt-f-rand" ${editingExam.randomize_questions ? 'checked' : ''} />
                                            <label class="form-check-label small text-white" for="cbt-f-rand">Shuffle</label>
                                        </div>
                                    </div>
                                </div>
                            `
                        })}

                        ${renderCollapsibleSection({
                            id: 'cbt-sec-questions',
                            title: 'Question Bank & Authoring Studio',
                            subtitle: `${qList.length} total question${qList.length === 1 ? '' : 's'} configured`,
                            icon: 'clipboard-check',
                            badgeHtml: `<span class="lobey-pill text-white">${qList.length} items</span>`,
                            open: true,
                            bodyHtml: `
                                <div class="d-flex justify-content-between align-items-center mb-3">
                                    <div class="small text-muted-ink">Add timed multiple-choice, true/false, or short-answer questions.</div>
                                    <div class="d-flex gap-2">
                                        <button type="button" class="btn btn-ghost-minimal btn-sm cbt-add-q" data-qtype="mcq">+ Multiple Choice</button>
                                        <button type="button" class="btn btn-ghost-minimal btn-sm cbt-add-q" data-qtype="tf">+ True / False</button>
                                        <button type="button" class="btn btn-ghost-minimal btn-sm cbt-add-q" data-qtype="short">+ Short Answer</button>
                                    </div>
                                </div>

                                <div class="d-flex flex-column gap-3 mb-2">
                                    ${qList.map((q, idx) => `
                                        <div class="surface-inset p-3">
                                            <div class="d-flex justify-content-between align-items-center mb-2">
                                                <span class="small fw-semibold text-white">Q${idx + 1} \u00b7 <span class="text-uppercase text-muted-ink">${escapeHtml(q.type)}</span></span>
                                                <div class="d-flex align-items-center gap-2">
                                                    <input type="number" min="1" max="50" class="form-control form-control-sm lobey-input cbt-q-pts" data-idx="${idx}" value="${Number(q.points) || 1}" style="width:72px;" title="Points" />
                                                    <button type="button" class="btn btn-ghost-minimal btn-sm cbt-del-q" data-idx="${idx}"><i class="fa-solid fa-trash-can"></i></button>
                                                </div>
                                            </div>
                                            <textarea rows="2" class="form-control form-control-sm lobey-input mb-2 cbt-q-prompt" data-idx="${idx}" placeholder="Enter question prompt...">${escapeHtml(q.prompt)}</textarea>
                                            ${q.type === 'mcq' ? `
                                                <div class="row g-2 mb-2">
                                                    ${(q.options || ['', '', '', '']).map((opt, oi) => `
                                                        <div class="col-sm-6">
                                                            <input type="text" class="form-control form-control-sm lobey-input cbt-q-opt" data-idx="${idx}" data-oi="${oi}" value="${escapeHtml(opt)}" placeholder="Option ${String.fromCharCode(65 + oi)}" />
                                                        </div>
                                                    `).join('')}
                                                </div>
                                                <label class="lobey-label">Correct Option</label>
                                                <select class="form-select form-select-sm lobey-input cbt-q-correct" data-idx="${idx}" style="max-width:260px;">
                                                    ${(q.options || ['', '', '', '']).map((opt, oi) => `
                                                        <option value="${escapeHtml(opt)}" ${q.correct === opt && opt !== '' ? 'selected' : ''}>Option ${String.fromCharCode(65 + oi)}${opt ? `: ${escapeHtml(opt.slice(0, 35))}` : ''}</option>
                                                    `).join('')}
                                                </select>
                                            ` : q.type === 'tf' ? `
                                                <label class="lobey-label">Correct Answer</label>
                                                <select class="form-select form-select-sm lobey-input cbt-q-correct" data-idx="${idx}" style="max-width:180px;">
                                                    <option value="True" ${q.correct === 'True' ? 'selected' : ''}>True</option>
                                                    <option value="False" ${q.correct === 'False' ? 'selected' : ''}>False</option>
                                                </select>
                                            ` : `
                                                <label class="lobey-label">Expected Keyword / Answer (Optional for auto-match)</label>
                                                <input type="text" class="form-control form-control-sm lobey-input cbt-q-correct" data-idx="${idx}" value="${escapeHtml(q.correct || '')}" placeholder="e.g. Photosynthesis" />
                                            `}
                                        </div>
                                    `).join('') || `<div class="small text-muted-ink py-3 text-center">Add questions using the buttons above.</div>`}
                                </div>
                            `
                        })}
                    </div>

                    <button type="button" id="cbt-save-exam" class="btn btn-primary-minimal px-4 py-2">
                        <i class="fa-solid fa-floppy-disk me-1" aria-hidden="true"></i> Save Exam Bank Offline
                    </button>
                </div>
            `;

            const syncMetaFields = () => {
                editingExam.title = body.querySelector('#cbt-f-title')?.value.trim() || '';
                editingExam.class_arm_id = body.querySelector('#cbt-f-arm')?.value || '';
                editingExam.subject_id = body.querySelector('#cbt-f-sub')?.value || '';
                editingExam.academic_year = body.querySelector('#cbt-f-session')?.value || (curr.calendar?.current_session || '2026/2027');
                editingExam.term_label = body.querySelector('#cbt-f-term')?.value || terms[0];
                const colSel = body.querySelector('#cbt-f-col');
                editingExam.assessment_column_key = colSel?.value || 'exam';
                editingExam.max_gradebook_score = Number(colSel?.selectedOptions?.[0]?.dataset?.max) || 60;
                editingExam.duration_minutes = Math.max(1, Number(body.querySelector('#cbt-f-dur')?.value) || 30);
                editingExam.status = body.querySelector('#cbt-f-status')?.value || 'draft';
                editingExam.randomize_questions = body.querySelector('#cbt-f-rand')?.checked ? 1 : 0;
            };

            body.querySelector('#cbt-f-session')?.addEventListener('change', async (e) => {
                const sId = e.target.value.trim();
                const tSel = body.querySelector('#cbt-f-term');
                if (!tSel) return;
                if (!sId) {
                    tSel.innerHTML = '<option value="">Select session first...</option>';
                    tSel.disabled = true;
                    return;
                }
                tSel.disabled = true;
                tSel.innerHTML = '<option value="">Loading terms...</option>';
                try {
                    const fetched = await fetchTermsForSession(tenant, sId);
                    tSel.disabled = false;
                    tSel.innerHTML = fetched.map((t) => {
                        const val = typeof t === 'object' ? (t.id || t.label) : t;
                        const lbl = typeof t === 'object' ? (t.label || t.id) : t;
                        return `<option value="${escapeHtml(val)}" ${val === editingExam.term_label ? 'selected' : ''}>${escapeHtml(lbl)}</option>`;
                    }).join('');
                    editingExam.academic_year = sId;
                    editingExam.term_label = tSel.value;
                } catch {
                    tSel.innerHTML = '<option value="">Error loading terms</option>';
                }
            });

            body.querySelector('#cbt-cancel-edit')?.addEventListener('click', () => { editingExam = null; draw(); });
            body.querySelectorAll('.cbt-add-q').forEach((b) => {
                b.addEventListener('click', () => {
                    syncMetaFields();
                    const type = b.dataset.qtype;
                    editingExam.questions_json.push({
                        id: crypto.randomUUID(),
                        type,
                        prompt: '',
                        points: 2,
                        options: type === 'mcq' ? ['Option A', 'Option B', 'Option C', 'Option D'] : [],
                        correct: type === 'tf' ? 'True' : (type === 'mcq' ? 'Option A' : '')
                    });
                    renderBankTab(body);
                });
            });
            body.querySelectorAll('.cbt-del-q').forEach((b) => {
                b.addEventListener('click', () => {
                    syncMetaFields();
                    editingExam.questions_json.splice(Number(b.dataset.idx), 1);
                    renderBankTab(body);
                });
            });
            body.querySelectorAll('.cbt-q-prompt').forEach((el) => {
                el.addEventListener('input', () => { editingExam.questions_json[Number(el.dataset.idx)].prompt = el.value; });
            });
            body.querySelectorAll('.cbt-q-pts').forEach((el) => {
                el.addEventListener('input', () => { editingExam.questions_json[Number(el.dataset.idx)].points = Math.max(1, Number(el.value) || 1); });
            });
            body.querySelectorAll('.cbt-q-opt').forEach((el) => {
                el.addEventListener('input', () => {
                    const q = editingExam.questions_json[Number(el.dataset.idx)];
                    const prev = q.options[Number(el.dataset.oi)];
                    q.options[Number(el.dataset.oi)] = el.value;
                    if (q.correct === prev) q.correct = el.value;
                });
            });
            body.querySelectorAll('.cbt-q-correct').forEach((el) => {
                const evt = el.tagName === 'SELECT' ? 'change' : 'input';
                el.addEventListener(evt, () => { editingExam.questions_json[Number(el.dataset.idx)].correct = el.value; });
            });

            body.querySelector('#cbt-save-exam')?.addEventListener('click', async (e) => {
                syncMetaFields();
                if (!editingExam.title || !editingExam.class_arm_id || !editingExam.subject_id) {
                    toast.warning('Missing fields', 'Provide exam title, class arm, and subject.');
                    return;
                }
                if (editingExam.questions_json.length === 0) {
                    toast.warning('No questions yet', 'Add at least one question before saving.');
                    return;
                }
                const btn = e.currentTarget;
                setButtonLoading(btn, true, 'Saving...');
                try {
                    const now = Date.now();
                    const rec = {
                        id: editingExam.id || crypto.randomUUID(),
                        tenant_id: tenant.id,
                        title: editingExam.title,
                        class_arm_id: editingExam.class_arm_id,
                        subject_id: editingExam.subject_id,
                        academic_year: editingExam.academic_year || '2026/2027',
                        term_label: editingExam.term_label,
                        assessment_column_key: editingExam.assessment_column_key,
                        max_gradebook_score: editingExam.max_gradebook_score,
                        duration_minutes: editingExam.duration_minutes,
                        randomize_questions: editingExam.randomize_questions,
                        status: editingExam.status,
                        questions_json: editingExam.questions_json,
                        created_by: operator?.id || 'terminal',
                        updated_at: now,
                        is_deleted: 0
                    };
                    await db.cbt_exams.put(rec);
                    await enqueueMutation({
                        tenantId: tenant.id,
                        userId: operator?.id || 'terminal',
                        moduleSlug: 'cbt_exams',
                        entityTable: 'cbt_exams',
                        entityId: rec.id,
                        action: 'upsert',
                        payload: rec,
                        label: `Save CBT exam "${rec.title}"`
                    });
                    exams = [rec, ...exams.filter((x) => x.id !== rec.id)];
                    selectedResultExamId = rec.id;
                    editingExam = null;
                    toast.success('CBT exam saved', 'Available offline across lab terminals and queued for sync.');
                    draw();
                } catch (err) {
                    toast.error('Save failed', err.message);
                    setButtonLoading(btn, false);
                }
            });
            bindCollapsibleSections(body);
            return;
        }

        body.innerHTML = `
            <div class="d-flex justify-content-between align-items-center mb-3">
                <p class="small text-muted-ink mb-0">Publish exams so students can download encrypted papers and complete tests completely offline.</p>
                <button type="button" id="cbt-new-exam" class="btn btn-primary-minimal btn-sm px-3" ${classArms.length === 0 || subjects.length === 0 ? 'disabled' : ''}>
                    <i class="fa-solid fa-plus me-1" aria-hidden="true"></i> New CBT Exam
                </button>
            </div>

            ${exams.length === 0 ? renderEmptyState({
                icon: 'fa-solid fa-laptop-code',
                title: 'No CBT exams created yet',
                description: 'Create a timed multiple-choice, true/false, or short-answer exam bank mapped directly to your gradebook.'
            }) : `
                <div class="row g-3">
                    ${exams.map((ex) => {
                        const qCount = Array.isArray(ex.questions_json) ? ex.questions_json.length : 0;
                        const attCount = attempts.filter((a) => a.exam_id === ex.id).length;
                        return `
                            <div class="col-md-6">
                                <div class="surface-card p-4 h-100 d-flex flex-column justify-content-between">
                                    <div>
                                        <div class="d-flex justify-content-between align-items-start gap-2 mb-2">
                                            <h3 class="h6 fw-semibold text-white mb-0">${escapeHtml(ex.title)}</h3>
                                            <span class="lobey-pill text-capitalize">${escapeHtml(ex.status)}</span>
                                        </div>
                                        <div class="small text-muted-ink mb-3">
                                            ${escapeHtml(armMap.get(ex.class_arm_id) || 'Class')} \u00b7 ${escapeHtml(subjectMap.get(ex.subject_id) || 'Subject')} \u00b7 ${escapeHtml(ex.term_label)}
                                        </div>
                                        <div class="d-flex flex-wrap gap-2 small text-subtle-ink mb-3">
                                            <span><i class="fa-regular fa-circle-question me-1"></i>${qCount} questions</span>
                                            <span><i class="fa-regular fa-clock me-1"></i>${ex.duration_minutes} min</span>
                                            <span><i class="fa-solid fa-bullseye me-1"></i>Maps to ${escapeHtml(ex.assessment_column_key)} (${ex.max_gradebook_score})</span>
                                            <span><i class="fa-solid fa-user-check me-1"></i>${attCount} submitted</span>
                                        </div>
                                    </div>
                                    <div class="d-flex gap-2">
                                        <button type="button" class="btn btn-ghost-minimal btn-sm cbt-edit-btn" data-eid="${escapeHtml(ex.id)}">Edit Questions</button>
                                        <button type="button" class="btn btn-ghost-minimal btn-sm cbt-view-res" data-eid="${escapeHtml(ex.id)}">View Scores</button>
                                    </div>
                                </div>
                            </div>
                        `;
                    }).join('')}
                </div>
            `}
        `;

        body.querySelector('#cbt-new-exam')?.addEventListener('click', () => {
            editingExam = {
                _isNew: true,
                id: crypto.randomUUID(),
                title: '',
                class_arm_id: classArms[0]?.id || '',
                subject_id: subjects[0]?.id || '',
                academic_year: getActiveCalendar(tenant).currentSession,
                term_label: getActiveCalendar(tenant).activeTerm,
                assessment_column_key: columns[columns.length - 1]?.key || 'exam',
                max_gradebook_score: columns[columns.length - 1]?.max || 60,
                duration_minutes: 30,
                randomize_questions: 1,
                status: 'published',
                questions_json: [
                    { id: crypto.randomUUID(), type: 'mcq', prompt: '', points: 2, options: ['Option A', 'Option B', 'Option C', 'Option D'], correct: 'Option A' }
                ]
            };
            renderBankTab(body);
        });

        body.querySelectorAll('.cbt-edit-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                const found = exams.find((e) => e.id === btn.dataset.eid);
                if (found) {
                    editingExam = JSON.parse(JSON.stringify(found));
                    renderBankTab(body);
                }
            });
        });

        body.querySelectorAll('.cbt-view-res').forEach((btn) => {
            btn.addEventListener('click', () => {
                selectedResultExamId = btn.dataset.eid;
                activeTab = 'results';
                draw();
            });
        });
    }

    function renderRunnerLobby(body) {
        const published = exams.filter((e) => e.status === 'published' && (!lockedStudent || e.class_arm_id === lockedStudent.class_arm_id));
        if (published.length === 0) {
            body.innerHTML = renderEmptyState({
                icon: 'fa-solid fa-laptop-code',
                title: 'No published CBT exams available',
                description: 'Published exams for your class will appear here and download locally for offline test-taking.'
            });
            return;
        }

        body.innerHTML = `
            <div class="surface-card p-4" style="max-width: 680px;">
                <h2 class="h6 fw-semibold text-white mb-1">Start Offline Exam Session</h2>
                <p class="small text-muted-ink mb-4">
                    The exam paper is sealed into local device storage on start. Answers auto-save on every click and survive refreshes or network outages.
                </p>

                <form id="cbt-start-form">
                    <div class="mb-3">
                        <label class="lobey-label">Select Published Exam</label>
                        <select name="exam_id" required class="form-select lobey-input">
                            ${published.map((ex) => `
                                <option value="${escapeHtml(ex.id)}">
                                    ${escapeHtml(ex.title)} \u2014 ${escapeHtml(armMap.get(ex.class_arm_id) || 'Class')} \u00b7 ${escapeHtml(subjectMap.get(ex.subject_id) || 'Subject')} (${ex.duration_minutes} min)
                                </option>
                            `).join('')}
                        </select>
                    </div>
                    ${lockedStudent ? `
                        <input type="hidden" name="admission_no" value="${escapeHtml(lockedStudent.admission_no)}" />
                        <div class="surface-inset p-3 mb-4 small text-muted-ink">
                            Candidate: <strong class="text-white">${escapeHtml(lockedStudent.first_name)} ${escapeHtml(lockedStudent.last_name)}</strong>
                            (<span class="font-mono-subtle">${escapeHtml(lockedStudent.admission_no)}</span>)
                        </div>
                    ` : `
                        <div class="mb-4">
                            <label class="lobey-label">Student Admission Number</label>
                            <input name="admission_no" required placeholder="e.g. STD-0001" list="cbt-stu-datalist" class="form-control lobey-input font-mono-subtle" />
                            <datalist id="cbt-stu-datalist">
                                ${students.map((s) => `<option value="${escapeHtml(s.admission_no)}">${escapeHtml(s.first_name)} ${escapeHtml(s.last_name)}</option>`).join('')}
                            </datalist>
                        </div>
                    `}
                    <button type="submit" class="btn btn-primary-minimal px-4 py-2">
                        <i class="fa-solid fa-lock me-1" aria-hidden="true"></i> Download Paper &amp; Start Timer
                    </button>
                </form>
            </div>
        `;

        body.querySelector('#cbt-start-form')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            const fd = new FormData(e.target);
            const examId = String(fd.get('exam_id') || '');
            const admNo = String(fd.get('admission_no') || '').trim().toUpperCase();
            const exam = published.find((x) => x.id === examId);
            const student = lockedStudent || students.find((s) => String(s.admission_no || '').toUpperCase() === admNo);

            if (!exam) return toast.error('Exam not found', 'Select a published exam.');
            if (!student) return toast.error('Student not found', `No active student with admission number "${admNo}".`);

            const rawQs = Array.isArray(exam.questions_json) ? exam.questions_json : [];
            const orderedQs = exam.randomize_questions
                ? deterministicShuffle(rawQs, `${exam.id}:${student.id}`)
                : rawQs;
            const now = Date.now();
            activeSession = {
                examId: exam.id,
                examTitle: exam.title,
                studentId: student.id,
                studentCode: student.admission_no,
                studentName: `${student.first_name} ${student.last_name}`,
                maxGradebookScore: exam.max_gradebook_score,
                questions: orderedQs,
                answers: {},
                currentIndex: 0,
                startedAtMs: now,
                endsAtMs: now + ((Number(exam.duration_minutes) || 30) * 60 * 1000)
            };
            await persistActiveSession();
            draw();
        });
    }

    function renderLiveExamRunner() {
        const qs = activeSession.questions;
        const idx = Math.max(0, Math.min(qs.length - 1, activeSession.currentIndex || 0));
        activeSession.currentIndex = idx;
        const q = qs[idx];
        const answeredCount = qs.filter((item) => String(activeSession.answers[item.id] ?? '').trim() !== '').length;

        container.innerHTML = `
            <div class="surface-card p-3 p-md-4 mb-3">
                <div class="d-flex flex-wrap justify-content-between align-items-center gap-2">
                    <div>
                        <div class="small text-subtle-ink">${escapeHtml(activeSession.studentName)} (${escapeHtml(activeSession.studentCode)}) \u00b7 Offline Auto-Save Active</div>
                        <h2 class="h5 fw-semibold text-white mb-0">${escapeHtml(activeSession.examTitle)}</h2>
                    </div>
                    <div class="d-flex align-items-center gap-3">
                        <div class="text-end">
                            <div class="text-subtle-ink" style="font-size:0.68rem;">TIME REMAINING</div>
                            <div id="cbt-timer-display" class="h4 font-mono-subtle fw-bold text-white mb-0">${formatCountdown(activeSession.endsAtMs - Date.now())}</div>
                        </div>
                        <button type="button" id="cbt-submit-now" class="btn btn-primary-minimal btn-sm px-3">Submit Exam</button>
                    </div>
                </div>
            </div>

            <div class="row g-3">
                <div class="col-lg-8">
                    <div class="surface-card p-4">
                        <div class="d-flex justify-content-between align-items-center mb-3">
                            <span class="lobey-pill">Question ${idx + 1} of ${qs.length}</span>
                            <span class="small text-muted-ink">${Number(q.points) || 1} point(s)</span>
                        </div>
                        <p class="fs-5 text-white mb-4" style="line-height:1.55;">${escapeHtml(q.prompt || '(No question text)')}</p>

                        ${q.type === 'mcq' ? `
                            <div class="d-flex flex-column gap-2">
                                ${(q.options || []).map((opt, oi) => {
                                    const chosen = activeSession.answers[q.id] === opt;
                                    return `
                                        <button type="button" class="lobey-option-card cbt-ans-opt ${chosen ? 'selected' : ''}" data-val="${escapeHtml(opt)}">
                                            <div class="d-flex align-items-center gap-2">
                                                <span class="lobey-option-radio"></span>
                                                <span class="fw-semibold text-muted-ink me-1">${String.fromCharCode(65 + oi)}.</span>
                                                <span class="text-white">${escapeHtml(opt)}</span>
                                            </div>
                                        </button>
                                    `;
                                }).join('')}
                            </div>
                        ` : q.type === 'tf' ? `
                            <div class="d-flex gap-2">
                                ${['True', 'False'].map((opt) => `
                                    <button type="button" class="lobey-option-card cbt-ans-opt ${activeSession.answers[q.id] === opt ? 'selected' : ''}" data-val="${opt}">
                                        <div class="d-flex align-items-center gap-2"><span class="lobey-option-radio"></span><span class="text-white fw-semibold">${opt}</span></div>
                                    </button>
                                `).join('')}
                            </div>
                        ` : `
                            <textarea id="cbt-short-ans" rows="3" class="form-control lobey-input" placeholder="Type your answer here (auto-saved offline)...">${escapeHtml(activeSession.answers[q.id] || '')}</textarea>
                        `}

                        <div class="d-flex justify-content-between align-items-center mt-4 pt-3" style="border-top:1px solid var(--lobey-border-subtle);">
                            <button type="button" id="cbt-prev-q" class="btn btn-ghost-minimal btn-sm" ${idx === 0 ? 'disabled' : ''}>Previous</button>
                            <button type="button" id="cbt-next-q" class="btn btn-primary-minimal btn-sm px-3" ${idx === qs.length - 1 ? 'disabled' : ''}>Next Question</button>
                        </div>
                    </div>
                </div>

                <div class="col-lg-4">
                    <div class="surface-card p-3">
                        <div class="d-flex justify-content-between align-items-center mb-2">
                            <span class="small fw-semibold text-white">Question Navigator</span>
                            <span class="small text-subtle-ink">${answeredCount}/${qs.length} answered</span>
                        </div>
                        <div class="d-flex flex-wrap gap-2">
                            ${qs.map((item, qi) => {
                                const isAns = String(activeSession.answers[item.id] ?? '').trim() !== '';
                                return `
                                    <button type="button" class="btn btn-sm cbt-jump-q ${qi === idx ? 'btn-primary-minimal' : (isAns ? 'btn-ghost-minimal border-success text-success' : 'btn-ghost-minimal')}" data-qi="${qi}" style="width:40px;">
                                        ${qi + 1}
                                    </button>
                                `;
                            }).join('')}
                        </div>
                    </div>
                </div>
            </div>
        `;

        container.querySelectorAll('.cbt-ans-opt').forEach((b) => {
            b.addEventListener('click', async () => {
                activeSession.answers[q.id] = b.dataset.val;
                await persistActiveSession();
                renderLiveExamRunner();
            });
        });

        container.querySelector('#cbt-short-ans')?.addEventListener('input', (e) => {
            activeSession.answers[q.id] = e.target.value;
            persistActiveSession();
        });

        container.querySelector('#cbt-prev-q')?.addEventListener('click', () => { activeSession.currentIndex = Math.max(0, idx - 1); persistActiveSession(); renderLiveExamRunner(); });
        container.querySelector('#cbt-next-q')?.addEventListener('click', () => { activeSession.currentIndex = Math.min(qs.length - 1, idx + 1); persistActiveSession(); renderLiveExamRunner(); });
        container.querySelectorAll('.cbt-jump-q').forEach((b) => {
            b.addEventListener('click', () => { activeSession.currentIndex = Number(b.dataset.qi); persistActiveSession(); renderLiveExamRunner(); });
        });
        container.querySelector('#cbt-submit-now')?.addEventListener('click', () => submitActiveExam(false));

        // Live countdown tick
        stopTimer();
        timerInterval = setInterval(() => {
            if (!activeSession || !container.isConnected) return stopTimer();
            const el = container.querySelector('#cbt-timer-display');
            if (!el) return stopTimer();
            const rem = activeSession.endsAtMs - Date.now();
            el.textContent = formatCountdown(rem);
            el.classList.toggle('text-danger', rem < 60000);
            if (rem <= 0) {
                submitActiveExam(true);
            }
        }, 1000);
    }

    function renderResultsTab(body) {
        if (exams.length === 0) {
            body.innerHTML = renderEmptyState({ icon: 'fa-solid fa-chart-simple', title: 'No CBT results yet', description: 'Create and publish a CBT exam first.' });
            return;
        }
        const exam = exams.find((e) => e.id === selectedResultExamId) || exams[0];
        selectedResultExamId = exam.id;
        const examAttempts = attempts.filter((a) => a.exam_id === exam.id);
        const totalAttempts = examAttempts.length;
        const avgScore = totalAttempts > 0
            ? (examAttempts.reduce((s, a) => s + (Number(a.scaled_score) || 0), 0) / totalAttempts).toFixed(1)
            : '0';
        const highestScore = totalAttempts > 0
            ? Math.max(...examAttempts.map(a => Number(a.scaled_score) || 0))
            : 0;
        const lowestScore = totalAttempts > 0
            ? Math.min(...examAttempts.map(a => Number(a.scaled_score) || 0))
            : 0;

        body.innerHTML = `
            <div class="surface-card p-4 mb-4">
                <div class="d-flex flex-wrap justify-content-between align-items-center gap-2">
                    <div class="d-flex flex-wrap align-items-center gap-2">
                        <select id="cbt-res-exam" class="form-select form-select-sm lobey-input" style="width:auto; min-width:min(260px, 100%); max-width:100%;">
                            ${exams.map((ex) => `<option value="${escapeHtml(ex.id)}" ${ex.id === exam.id ? 'selected' : ''}>${escapeHtml(ex.title)} (${escapeHtml(armMap.get(ex.class_arm_id) || 'Class')})</option>`).join('')}
                        </select>
                        <span class="small text-muted-ink">Target: <strong class="text-white">${escapeHtml(exam.assessment_column_key)}</strong> (Max ${exam.max_gradebook_score})</span>
                    </div>
                    <button type="button" id="cbt-push-all-gb" class="btn btn-primary-minimal btn-sm px-3" ${examAttempts.length === 0 ? 'disabled' : ''}>
                        <i class="fa-solid fa-arrows-rotate me-1" aria-hidden="true"></i> Push All Scores to Gradebook
                    </button>
                </div>
            </div>

            <div class="lobey-collapsible-stack">
                ${renderCollapsibleSection({
                    id: 'cbt-sec-analytics',
                    title: 'Exam Performance & Score Distribution',
                    subtitle: `${totalAttempts} submissions \u00b7 Avg ${avgScore} / ${exam.max_gradebook_score}`,
                    icon: 'chart-bar',
                    badgeHtml: `<span class="lobey-pill text-white">${totalAttempts} attempts</span>`,
                    open: true,
                    bodyHtml: `
                        <div class="row g-3">
                            <div class="col-6 col-md-3">
                                <div class="surface-inset p-3 text-center">
                                    <div class="text-subtle-ink small mb-1">Submissions</div>
                                    <div class="h4 fw-semibold text-white mb-0 tabular-nums">${totalAttempts}</div>
                                </div>
                            </div>
                            <div class="col-6 col-md-3">
                                <div class="surface-inset p-3 text-center">
                                    <div class="text-subtle-ink small mb-1">Class Average</div>
                                    <div class="h4 fw-semibold text-white mb-0 tabular-nums">${avgScore}</div>
                                </div>
                            </div>
                            <div class="col-6 col-md-3">
                                <div class="surface-inset p-3 text-center">
                                    <div class="text-subtle-ink small mb-1">Highest Score</div>
                                    <div class="h4 fw-semibold text-success mb-0 tabular-nums">${highestScore}</div>
                                </div>
                            </div>
                            <div class="col-6 col-md-3">
                                <div class="surface-inset p-3 text-center">
                                    <div class="text-subtle-ink small mb-1">Lowest Score</div>
                                    <div class="h4 fw-semibold text-warning mb-0 tabular-nums">${lowestScore}</div>
                                </div>
                            </div>
                        </div>
                    `
                })}

                ${renderCollapsibleSection({
                    id: 'cbt-sec-submissions',
                    title: 'Candidate Submissions & Gradebook Auto-Sync',
                    subtitle: 'Inspect objective scores, apply manual adjustments, and sync to continuous assessment',
                    icon: 'clipboard-check',
                    open: true,
                    bodyHtml: `
                        <div class="table-responsive">
                            <table class="lobey-table">
                                <thead>
                                    <tr>
                                        <th>Student</th>
                                        <th class="text-center">Objective Score</th>
                                        <th class="text-center">Manual Adj.</th>
                                        <th class="text-center">Scaled (${exam.max_gradebook_score})</th>
                                        <th class="text-center">Status</th>
                                        <th class="text-end">Action</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    ${examAttempts.length === 0 ? `
                                        <tr><td colspan="6" class="text-center text-muted-ink py-4">No students have submitted this exam yet.</td></tr>
                                    ` : examAttempts.map((att) => {
                                        const stu = studentMap.get(att.student_id);
                                        return `
                                            <tr>
                                                <td>
                                                    <div class="fw-medium text-white">${escapeHtml(stu ? `${stu.first_name} ${stu.last_name}` : att.student_id)}</div>
                                                    <div class="font-mono-subtle text-subtle-ink" style="font-size:0.72rem;">${escapeHtml(stu?.admission_no || '')}</div>
                                                </td>
                                                <td class="text-center font-mono-subtle">${att.objective_score} / ${att.max_score}</td>
                                                <td class="text-center">
                                                    <input type="number" step="0.5" min="0" max="${att.max_score}" value="${Number(att.manual_score) || 0}" class="form-control form-control-sm lobey-input text-center mx-auto cbt-manual-input" data-aid="${escapeHtml(att.id)}" style="width:76px;" />
                                                </td>
                                                <td class="text-center font-mono-subtle fw-semibold text-white">${att.scaled_score}</td>
                                                <td class="text-center"><span class="lobey-pill">${escapeHtml(att.status.replace(/_/g, ' '))}</span></td>
                                                <td class="text-end">
                                                    <button type="button" class="btn btn-ghost-minimal btn-sm cbt-push-one" data-aid="${escapeHtml(att.id)}">Sync Score</button>
                                                </td>
                                            </tr>
                                        `;
                                    }).join('')}
                                </tbody>
                            </table>
                        </div>
                    `
                })}
            </div>
        `;

        body.querySelector('#cbt-res-exam')?.addEventListener('change', (e) => { selectedResultExamId = e.target.value; renderResultsTab(body); });
        body.querySelectorAll('.cbt-manual-input').forEach((inp) => {
            inp.addEventListener('change', async () => {
                const att = attempts.find((a) => a.id === inp.dataset.aid);
                if (!att) return;
                const manual = Math.max(0, Number(inp.value) || 0);
                const totalPossible = Number(att.max_score) || 100;
                const earned = Math.min(totalPossible, (Number(att.objective_score) || 0) + manual);
                const scaled = Math.round(((earned / totalPossible) * (Number(exam.max_gradebook_score) || 60)) * 10) / 10;
                const updated = { ...att, manual_score: manual, scaled_score: scaled, updated_at: Date.now() };
                await db.cbt_attempts.put(updated);
                await enqueueMutation({
                    tenantId: tenant.id, userId: operator?.id || 'terminal', moduleSlug: 'cbt_exams',
                    entityTable: 'cbt_attempts', entityId: updated.id, action: 'upsert', payload: updated,
                    label: 'Update CBT manual score'
                });
                attempts = attempts.map((a) => (a.id === updated.id ? updated : a));
                renderResultsTab(body);
            });
        });

        body.querySelectorAll('.cbt-push-one').forEach((b) => {
            b.addEventListener('click', async () => {
                const att = attempts.find((a) => a.id === b.dataset.aid);
                if (!att) return;
                setButtonLoading(b, true, 'Syncing...');
                await pushAttemptToGradebook(exam, att);
                toast.success('Synced to gradebook', `Score ${att.scaled_score} posted to ${exam.assessment_column_key}.`);
                renderResultsTab(body);
            });
        });

        body.querySelector('#cbt-push-all-gb')?.addEventListener('click', async (e) => {
            const btn = e.currentTarget;
            setButtonLoading(btn, true, 'Pushing...');
            for (const att of examAttempts) {
                await pushAttemptToGradebook(exam, att);
            }
            toast.success('All scores pushed', `${examAttempts.length} CBT score(s) written to the Assessments gradebook.`);
            renderResultsTab(body);
        });
        bindCollapsibleSections(body);
    }

    draw();
}
