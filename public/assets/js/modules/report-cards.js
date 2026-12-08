import { db } from '../db.js';
import { enqueueMutation } from '../sync.js';
import { escapeHtml, renderEmptyState, setButtonLoading } from '../ui/components.js';
import { mountRichTextEditor, renderRichHtml } from '../ui/rich-editor.js';
import {
    normalizeDocumentBranding,
    buildSharedDocumentCss,
    buildSingleReportCardSheetMarkup
} from '../ui/document-templates.js';
import { toast } from '../ui/notifications.js';
import { renderIcon } from '../ui/icons.js';
import { openMenu } from '../ui/overlays.js';
import { getAvailableSessions, fetchTermsForSession } from './academic-session.js';

export function computeGrade(score, gradingScale) {
    const val = Number(score) || 0;
    const scale = Array.isArray(gradingScale) ? gradingScale : [];
    for (const band of scale) {
        const min = Number(band.min ?? 0);
        const max = Number(band.max ?? 100);
        if (val >= min && val <= max + 0.09) {
            return {
                grade: String(band.grade ?? '\u2014'),
                remark: band.remark != null
                    ? String(band.remark)
                    : (band.gpa != null ? `GPA ${Number(band.gpa).toFixed(1)}` : '\u2014')
            };
        }
    }
    return { grade: '\u2014', remark: '\u2014' };
}

export function ordinal(n) {
    if (!n || Number.isNaN(Number(n))) return '\u2014';
    const s = ['th', 'st', 'nd', 'rd'];
    const v = n % 100;
    return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

function fmtScore(n) {
    const v = Number(n);
    if (Number.isNaN(v)) return '\u2014';
    return v.toFixed(1).replace(/\.0$/, '');
}

function csvCell(val) {
    const str = String(val ?? '');
    return /[",\n\r]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

/**
 * Compute full report cards & master broadsheet analytics for a class arm / year / term
 * directly from offline IndexedDB assessments & attendance logs.
 */
export function computeClassReportData({
    classArm,
    students,
    subjects,
    assessments,
    attendance,
    remarks,
    academicYear,
    termLabel,
    gradingScale
}) {
    const classLabel = classArm ? `${classArm.level_name} ${classArm.arm_label}` : 'Class';
    const classStudents = students.filter((s) => s.class_arm_id === classArm?.id && (s.status || 'active') === 'active');
    const termAssessments = assessments.filter((a) =>
        a.class_arm_id === classArm?.id &&
        a.academic_year === academicYear &&
        a.term_label === termLabel
    );

    const subjectMap = new Map(subjects.map((s) => [s.id, s]));
    const bySubjectScores = new Map();
    const byStudentSubject = new Map();
    const gradedSubjectIds = new Set();

    for (const a of termAssessments) {
        const total = Number(a.total_score) || 0;
        if (!bySubjectScores.has(a.subject_id)) bySubjectScores.set(a.subject_id, []);
        bySubjectScores.get(a.subject_id).push({ studentId: a.student_id, total });

        if (!byStudentSubject.has(a.student_id)) byStudentSubject.set(a.student_id, new Map());
        byStudentSubject.get(a.student_id).set(a.subject_id, a);
        gradedSubjectIds.add(a.subject_id);
    }

    // Subject statistics: class average, highest, lowest, and per-student subject position (tie-aware)
    const subjectStats = new Map();
    for (const [subId, entries] of bySubjectScores.entries()) {
        const totals = entries.map((e) => e.total);
        const avg = totals.length > 0 ? totals.reduce((s, v) => s + v, 0) / totals.length : 0;
        const highest = totals.length > 0 ? Math.max(...totals) : 0;
        const lowest = totals.length > 0 ? Math.min(...totals) : 0;

        const sorted = [...entries].sort((a, b) => b.total - a.total);
        const positions = new Map();
        let rank = 0;
        let prev = null;
        sorted.forEach((item, idx) => {
            if (prev === null || Math.abs(item.total - prev) > 0.001) {
                rank = idx + 1;
                prev = item.total;
            }
            positions.set(item.studentId, rank);
        });

        subjectStats.set(subId, { avg, highest, lowest, positions });
    }

    const remarkMap = new Map();
    for (const r of (remarks || [])) {
        if (r.academic_year === academicYear && r.term_label === termLabel && !r.is_deleted) {
            remarkMap.set(r.student_id, r);
        }
    }

    const reports = classStudents.map((student) => {
        const stuMap = byStudentSubject.get(student.id) || new Map();
        const rows = [];
        let totalPoints = 0;

        for (const [subId, rec] of stuMap.entries()) {
            const sub = subjectMap.get(subId);
            const scores = typeof rec.scores_json === 'string'
                ? (() => { try { return JSON.parse(rec.scores_json); } catch { return {}; } })()
                : (rec.scores_json || {});
            const total = Number(rec.total_score) || 0;
            const st = subjectStats.get(subId) || { avg: 0, highest: 0, lowest: 0, positions: new Map() };
            const g = computeGrade(total, gradingScale);
            rows.push({
                subjectId: subId,
                subjectCode: sub?.code || '',
                subjectName: sub?.name || 'Subject',
                scores,
                total,
                classAvg: st.avg,
                highest: st.highest,
                lowest: st.lowest,
                subjectPosition: st.positions.get(student.id) || null,
                grade: g.grade,
                remark: g.remark
            });
            totalPoints += total;
        }
        rows.sort((a, b) => a.subjectName.localeCompare(b.subjectName));

        const average = rows.length > 0 ? totalPoints / rows.length : 0;
        const overallGrade = computeGrade(average, gradingScale);

        const stuAtt = attendance.filter((a) => a.student_id === student.id && a.class_arm_id === classArm?.id);
        const attPresent = stuAtt.filter((a) => a.status === 'present' || a.status === 'late').length;
        const attAbsent = stuAtt.filter((a) => a.status === 'absent').length;
        const attLate = stuAtt.filter((a) => a.status === 'late').length;
        const remRec = remarkMap.get(student.id) || null;

        return {
            student,
            classLabel,
            classSize: classStudents.length,
            rows,
            totalPoints,
            average,
            overallGrade,
            attPresent,
            attAbsent,
            attLate,
            remarkRecord: remRec,
            teacherRemark: remRec?.teacher_remark || '',
            principalRemark: remRec?.principal_remark || '',
            rank: 1
        };
    });

    // Overall tie-aware class ranking
    const ranked = [...reports].sort((a, b) => b.average - a.average);
    let rank = 0;
    let prevAvg = null;
    ranked.forEach((r, idx) => {
        if (prevAvg === null || Math.abs(r.average - prevAvg) > 0.001) {
            rank = idx + 1;
            prevAvg = r.average;
        }
        r.rank = rank;
    });

    const activeSubjects = subjects.filter((s) => gradedSubjectIds.has(s.id));
    return {
        classLabel,
        reports,
        ranked,
        activeSubjects: activeSubjects.length > 0 ? activeSubjects : subjects,
        byStudentSubject,
        subjectStats
    };
}

/**
 * Generates clean A4 print-ready HTML for one or multiple report cards.
 */
export function buildReportCardsPrintHtml({ tenant, branding, columns, academicYear, termLabel, reports }) {
    const normBrand = normalizeDocumentBranding(branding);
    const accent = normBrand.accent_color || '#111827';
    const isCompact = normBrand.report_card_config.style === 'compact';
    const sheetCss = buildSharedDocumentCss(normBrand, { maxWidth: '820px', isCompact });

    const sheets = reports.map((r) => `
        <div class="print-page-wrap">
            ${buildSingleReportCardSheetMarkup({
                tenant,
                branding: normBrand,
                columns,
                academicYear,
                termLabel,
                report: r
            })}
        </div>
    `).join('');

    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<title>Report Cards \u2014 ${escapeHtml(tenant.school_name)}</title>
<style>
    @page { size: A4 portrait; margin: 12mm; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; color: #111; margin: 0; padding: 22px; background: #f4f4f5; }
    .toolbar { max-width: 820px; margin: 0 auto 14px; display: flex; justify-content: space-between; align-items: center; }
    .toolbar button { padding: 8px 18px; border-radius: 6px; border: none; background: ${escapeHtml(accent)}; color: #fff; font-weight: 600; cursor: pointer; }
    .print-page-wrap { margin-bottom: 24px; page-break-after: always; }
    .print-page-wrap:last-child { page-break-after: auto; }
    ${sheetCss}
    @media print { .toolbar { display: none; } body { background: #fff; padding: 0; } .print-page-wrap { margin: 0; } .doc-sheet { border: none; max-width: none; } }
</style>
</head>
<body>
    <div class="toolbar">
        <strong>${escapeHtml(tenant.school_name)} \u00b7 ${reports.length} Report Card${reports.length === 1 ? '' : 's'}</strong>
        <button onclick="window.print()">Print / Save as PDF</button>
    </div>
    ${sheets}
</body>
</html>`;
}

/**
 * Self-Contained Termly Report Cards & Master Class Broadsheet App (/report-cards)
 */
export async function renderReportCardsApp(container, { tenant, operator = null, navigateTo, initialViewMode = 'cards' }) {
    const [rawArms, rawSubjects, rawStudents, rawAssessments, rawAttendance, rawRemarks, cachedTenantRec] = await Promise.all([
        db.class_arms.where('tenant_id').equals(tenant.id).toArray(),
        db.subjects.where('tenant_id').equals(tenant.id).toArray(),
        db.students.where('tenant_id').equals(tenant.id).toArray(),
        db.assessments.where('tenant_id').equals(tenant.id).toArray(),
        db.attendance_logs.where('tenant_id').equals(tenant.id).toArray(),
        db.report_card_remarks.where('tenant_id').equals(tenant.id).toArray(),
        db.tenants.get(tenant.id)
    ]);

    const classArms = rawArms.filter((a) => !a.is_deleted)
        .sort((a, b) => `${a.level_name} ${a.arm_label}`.localeCompare(`${b.level_name} ${b.arm_label}`));
    const subjects = rawSubjects.filter((s) => !s.is_deleted).sort((a, b) => a.name.localeCompare(b.name));
    const students = rawStudents.filter((s) => !s.is_deleted)
        .sort((a, b) => `${a.last_name} ${a.first_name}`.localeCompare(`${b.last_name} ${b.first_name}`));
    const assessments = rawAssessments.filter((a) => !a.is_deleted);
    const attendance = rawAttendance.filter((a) => !a.is_deleted);
    let remarks = rawRemarks.filter((r) => !r.is_deleted);

    const branding = cachedTenantRec?.document_branding || tenant.document_branding || {};
    const curr = tenant.curriculum || {};
    const terms = curr.calendar?.labels || ['First Term', 'Second Term', 'Third Term'];
    const columns = curr.assessments?.columns || [
        { key: 'ca1', label: '1st CA', max: 20 },
        { key: 'ca2', label: '2nd CA', max: 20 },
        { key: 'exam', label: 'Exam', max: 60 }
    ];
    const gradingScale = curr.grading || [];

    let remarkEditors = [];
    function destroyRemarkEditors() {
        remarkEditors.forEach((ed) => ed?.destroy?.());
        remarkEditors = [];
    }

    const state = {
        viewMode: initialViewMode === 'broadsheet' ? 'broadsheet' : 'cards', // 'cards' | 'broadsheet'
        classArmId: classArms[0]?.id || '',
        academicYear: curr.calendar?.current_session || '2026/2027',
        termLabel: curr.calendar?.active_term || terms[0] || 'First Term',
        selectedStudentId: ''
    };

    function openPrintWindow(html) {
        const win = window.open('', '_blank', 'width=940,height=920');
        if (!win) {
            toast.warning('Pop-up blocked', 'Allow pop-ups to print report cards.');
            return;
        }
        win.document.write(html);
        win.document.close();
        win.focus();
    }

    function printBroadsheet(classData) {
        const accent = branding.accent_color || '#111827';
        const contactLine = [branding.address, branding.phone, branding.email].filter(Boolean).join(' \u2022 ')
            || `${tenant.subdomain}.lobey.app`;
        const letterheadSubHtml = renderRichHtml(branding.letterhead_header_html || '', {
            school_name: tenant.school_name || 'School',
            class_arm: classData.classLabel || '',
            term_label: state.termLabel || '',
            academic_year: state.academicYear || ''
        });
        const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<title>Class Broadsheet \u2014 ${escapeHtml(classData.classLabel)}</title>
<style>
    @page { size: A4 landscape; margin: 10mm; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; color: #111; margin: 0; padding: 18px; background: #fff; }
    .hdr { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid ${escapeHtml(accent)}; padding-bottom: 10px; margin-bottom: 14px; }
    .hdr-left { display: flex; align-items: center; gap: 12px; }
    table { width: 100%; border-collapse: collapse; font-size: 11px; }
    th, td { border: 1px solid #d4d4d8; padding: 6px 7px; }
    th { background: #f4f4f5; text-transform: uppercase; font-size: 10px; color: #3f3f46; }
    .num { text-align: center; font-family: monospace; }
    .mono { font-family: monospace; }
    .actions { text-align: right; margin-bottom: 10px; }
    .actions button { padding: 7px 16px; border: none; border-radius: 5px; background: ${escapeHtml(accent)}; color: #fff; font-weight: 600; cursor: pointer; }
    @media print { .actions { display: none; } body { padding: 0; } }
</style>
</head>
<body>
    <div class="actions"><button onclick="window.print()">Print Broadsheet (A4 Landscape)</button></div>
    <div class="hdr">
        <div class="hdr-left">
            ${branding.logo_data_url ? `<img src="${escapeHtml(branding.logo_data_url)}" alt="Crest" style="width:44px;height:44px;object-fit:contain;" />` : ''}
            <div>
                <div style="font-size:17px;font-weight:700;color:${escapeHtml(accent)};">${escapeHtml(tenant.school_name)} \u2014 Master Class Broadsheet</div>
                <div style="font-size:11px;color:#52525b;">${escapeHtml(contactLine)}</div>
                ${letterheadSubHtml ? `<div style="font-size:10.5px;color:#52525b;margin-top:2px;">${letterheadSubHtml}</div>` : ''}
            </div>
        </div>
        <div style="font-family:monospace;font-size:12px;">${escapeHtml(classData.classLabel)} \u00b7 ${escapeHtml(state.academicYear)} \u00b7 ${escapeHtml(state.termLabel)}</div>
    </div>
    <table>
        <thead>
            <tr>
                <th class="num">Pos</th>
                <th>Adm No.</th>
                <th>Student Name</th>
                ${classData.activeSubjects.map((s) => `<th class="num" title="${escapeHtml(s.name)}">${escapeHtml(s.code || s.name.slice(0, 6))}</th>`).join('')}
                <th class="num">Total</th>
                <th class="num">Avg</th>
                <th class="num">Grade</th>
            </tr>
        </thead>
        <tbody>
            ${classData.ranked.map((r) => `
                <tr>
                    <td class="num"><strong>${ordinal(r.rank)}</strong></td>
                    <td class="mono">${escapeHtml(r.student.admission_no)}</td>
                    <td><strong>${escapeHtml(r.student.first_name)} ${escapeHtml(r.student.last_name)}</strong></td>
                    ${classData.activeSubjects.map((s) => {
                        const rec = classData.byStudentSubject.get(r.student.id)?.get(s.id);
                        return `<td class="num">${rec ? fmtScore(rec.total_score) : '\u2014'}</td>`;
                    }).join('')}
                    <td class="num"><strong>${fmtScore(r.totalPoints)}</strong></td>
                    <td class="num"><strong>${r.average.toFixed(1)}%</strong></td>
                    <td class="num">${escapeHtml(r.overallGrade.grade)}</td>
                </tr>
            `).join('')}
        </tbody>
    </table>
</body>
</html>`;
        openPrintWindow(html);
    }

    function exportBroadsheetCsv(classData) {
        const headers = [
            'Position', 'Admission No', 'Student Name',
            ...classData.activeSubjects.map((s) => s.code || s.name),
            'Total Score', 'Term Average (%)', 'Overall Grade'
        ];
        const rows = classData.ranked.map((r) => [
            ordinal(r.rank),
            r.student.admission_no,
            `${r.student.first_name} ${r.student.last_name}`,
            ...classData.activeSubjects.map((s) => {
                const rec = classData.byStudentSubject.get(r.student.id)?.get(s.id);
                return rec ? fmtScore(rec.total_score) : '';
            }),
            fmtScore(r.totalPoints),
            r.average.toFixed(1),
            r.overallGrade.grade
        ]);
        const csv = [headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n');
        const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `broadsheet_${classData.classLabel.replace(/\s+/g, '_')}_${state.termLabel.replace(/\s+/g, '_')}.csv`;
        a.click();
        URL.revokeObjectURL(url);
        toast.success('Broadsheet exported', 'Downloaded CSV ready for Excel or Google Sheets.');
    }

    async function draw() {
        if (classArms.length === 0) {
            container.innerHTML = renderEmptyState({
                icon: 'fa-solid fa-file-lines',
                title: 'No class arms configured yet',
                description: 'Create your school sections and record assessments first to generate report cards and class broadsheets.',
                ctaLabel: 'Open Sections & Promotions',
                ctaId: 'rc-go-sections'
            });
            container.querySelector('#rc-go-sections')?.addEventListener('click', () => navigateTo('/sections'));
            return;
        }

        const sessions = getAvailableSessions(tenant);
        let terms = [];
        if (state.academicYear) {
            terms = await fetchTermsForSession(tenant, state.academicYear);
            const termLabels = terms.map((t) => typeof t === 'object' ? (t.id || t.label) : t);
            if (!termLabels.includes(state.termLabel) && termLabels.length > 0) {
                const active = terms.find((t) => t.is_active);
                state.termLabel = active ? (active.id || active.label) : termLabels[0];
            }
        }

        const activeArm = classArms.find((a) => a.id === state.classArmId) || classArms[0];
        state.classArmId = activeArm.id;

        const classData = computeClassReportData({
            classArm: activeArm,
            students,
            subjects,
            assessments,
            attendance,
            remarks,
            academicYear: state.academicYear,
            termLabel: state.termLabel,
            gradingScale
        });

        if (!state.selectedStudentId || !classData.reports.some((r) => r.student.id === state.selectedStudentId)) {
            state.selectedStudentId = classData.reports[0]?.student.id || '';
        }

        const activeReport = classData.reports.find((r) => r.student.id === state.selectedStudentId) || null;
        const serverPrintParams = new URLSearchParams({
            class_arm_id: state.classArmId,
            academic_year: state.academicYear,
            term_label: state.termLabel,
            mode: state.viewMode === 'broadsheet' ? 'broadsheet' : 'bulk'
        });

        container.innerHTML = `
            <div class="d-flex flex-wrap justify-content-between align-items-end gap-3 mb-4">
                <div>
                    <p class="text-subtle-ink small mb-1">${escapeHtml(curr.name || 'Academic Records')} \u00b7 Offline-Ready</p>
                    <h1 class="font-editorial display-6 text-white mb-0">Report Cards &amp; Broadsheets</h1>
                </div>
                <div class="d-flex flex-wrap align-items-center gap-2">
                    <button type="button" id="rc-view-menu-btn" class="lobey-menu-trigger" aria-haspopup="menu" aria-expanded="false">
                        ${renderIcon(state.viewMode === 'broadsheet' ? 'table' : 'report-cards', { size: 15 })}
                        <span>${state.viewMode === 'broadsheet' ? 'Class Broadsheet Matrix' : 'Student Report Cards'}</span>
                        <span class="lobey-menu-caret">${renderIcon('chevron-down', { size: 13 })}</span>
                    </button>
                    <button type="button" id="rc-export-menu-btn" class="lobey-menu-trigger" aria-haspopup="menu" aria-expanded="false" ${classData.reports.length === 0 ? 'disabled' : ''}>
                        ${renderIcon('printer', { size: 15 })}
                        <span>Print &amp; Export</span>
                        <span class="lobey-menu-caret">${renderIcon('chevron-down', { size: 13 })}</span>
                    </button>
                </div>
            </div>

            <!-- Filter Bar (Collapsible on screens < 768px) -->
            <div class="surface-card p-3 mb-4">
                <div class="d-flex d-md-none justify-content-between align-items-center gap-2">
                    <div class="min-w-0">
                        <div class="small fw-semibold text-white text-truncate">${escapeHtml(classData.classLabel)} \u00b7 ${escapeHtml(state.termLabel)}</div>
                        <div class="text-subtle-ink font-mono-subtle tabular-nums" style="font-size:0.72rem;">${escapeHtml(state.academicYear)} \u00b7 ${classData.reports.length} students</div>
                    </div>
                    <button type="button" class="btn btn-ghost-minimal btn-sm d-inline-flex align-items-center gap-2 lobey-filter-toggle-btn flex-shrink-0" data-bs-toggle="collapse" data-bs-target="#rc-filters-collapse" aria-expanded="false" aria-controls="rc-filters-collapse">
                        <span>Filters</span>
                        <i class="fa-solid fa-chevron-down lobey-chevron" aria-hidden="true"></i>
                    </button>
                </div>

                <div class="collapse d-md-block" id="rc-filters-collapse">
                    <div class="row g-2 align-items-end mt-2 mt-md-0">
                        <div class="col-md-4">
                            <label class="lobey-label">Class Arm</label>
                            <select id="rc-arm" class="form-select form-select-sm lobey-input">
                                ${classArms.map((a) => `
                                    <option value="${escapeHtml(a.id)}" ${a.id === state.classArmId ? 'selected' : ''}>
                                        ${escapeHtml(a.level_name)} ${escapeHtml(a.arm_label)} (${escapeHtml(a.stage_name)})
                                    </option>
                                `).join('')}
                            </select>
                        </div>
                        <div class="col-md-3">
                            <label class="lobey-label">Academic Session</label>
                            <select id="rc-year" class="form-select form-select-sm lobey-input font-mono-subtle tabular-nums">
                                ${sessions.map((s) => `
                                    <option value="${escapeHtml(s.id)}" ${s.id === state.academicYear ? 'selected' : ''}>
                                        ${escapeHtml(s.name)}${s.is_current ? ' (Current)' : ''}
                                    </option>
                                `).join('')}
                            </select>
                        </div>
                        <div class="col-md-3">
                            <label class="lobey-label">Term / Semester</label>
                            <select id="rc-term" class="form-select form-select-sm lobey-input" ${!state.academicYear ? 'disabled' : ''}>
                                ${!state.academicYear
                                    ? '<option value="">Select a session first...</option>'
                                    : terms.map((t) => {
                                        const val = typeof t === 'object' ? (t.id || t.label) : t;
                                        const lbl = typeof t === 'object' ? (t.label || t.id) : t;
                                        return `<option value="${escapeHtml(val)}" ${val === state.termLabel ? 'selected' : ''}>${escapeHtml(lbl)}</option>`;
                                    }).join('')}
                            </select>
                        </div>
                        <div class="col-md-2 text-md-end d-none d-md-block">
                            <div class="small text-subtle-ink tabular-nums">${classData.reports.length} student${classData.reports.length === 1 ? '' : 's'}</div>
                            <div class="small text-white fw-medium tabular-nums">${classData.activeSubjects.length} subject${classData.activeSubjects.length === 1 ? '' : 's'}</div>
                        </div>
                    </div>
                </div>
            </div>

            ${state.viewMode === 'broadsheet' ? renderBroadsheetSection(classData) : renderReportCardsSection(classData, activeReport)}
        `;

        container.querySelector('#rc-view-menu-btn')?.addEventListener('click', (e) => {
            openMenu({
                trigger: e.currentTarget,
                width: 244,
                items: [
                    { type: 'label', label: 'Display Mode' },
                    {
                        label: 'Student Report Cards',
                        subtitle: 'Individual termly sheets & remarks',
                        icon: 'report-cards',
                        active: state.viewMode === 'cards',
                        onSelect: () => { state.viewMode = 'cards'; draw(); }
                    },
                    {
                        label: 'Class Broadsheet Matrix',
                        subtitle: 'Master ranked class score table',
                        icon: 'table',
                        active: state.viewMode === 'broadsheet',
                        onSelect: () => { state.viewMode = 'broadsheet'; draw(); }
                    }
                ]
            });
        });

        container.querySelector('#rc-export-menu-btn')?.addEventListener('click', (e) => {
            openMenu({
                trigger: e.currentTarget,
                width: 256,
                items: [
                    { type: 'label', label: 'Print & Export Options' },
                    {
                        label: `Print All Report Cards (${classData.reports.length})`,
                        subtitle: 'Branded offline print sheet',
                        icon: 'printer',
                        disabled: classData.reports.length === 0,
                        onSelect: () => {
                            const html = buildReportCardsPrintHtml({
                                tenant,
                                branding,
                                columns,
                                academicYear: state.academicYear,
                                termLabel: state.termLabel,
                                reports: classData.ranked
                            });
                            openPrintWindow(html);
                        }
                    },
                    {
                        label: 'Print Landscape Broadsheet',
                        subtitle: 'A4 master class score sheet',
                        icon: 'table',
                        disabled: classData.ranked.length === 0,
                        onSelect: () => printBroadsheet(classData)
                    },
                    {
                        label: 'Export Broadsheet CSV',
                        subtitle: 'Spreadsheet-compatible download',
                        icon: 'download',
                        disabled: classData.ranked.length === 0,
                        onSelect: () => exportBroadsheetCsv(classData)
                    },
                    ...(navigator.onLine ? [
                        { type: 'divider' },
                        {
                            label: 'Open Server PDF View',
                            subtitle: 'Server-rendered print document',
                            icon: 'external-link',
                            onSelect: () => window.open(`/api/v1/report-cards/print?${serverPrintParams.toString()}`, '_blank', 'noopener')
                        }
                    ] : [])
                ]
            });
        });

        container.querySelector('#rc-arm')?.addEventListener('change', (e) => {
            state.classArmId = e.target.value;
            state.selectedStudentId = '';
            draw();
        });
        container.querySelector('#rc-year')?.addEventListener('change', async (e) => {
            state.academicYear = e.target.value;
            if (state.academicYear) {
                const fetchedTerms = await fetchTermsForSession(tenant, state.academicYear);
                const termLabels = fetchedTerms.map((t) => typeof t === 'object' ? (t.id || t.label) : t);
                if (!termLabels.includes(state.termLabel) && termLabels.length > 0) {
                    const active = fetchedTerms.find((t) => t.is_active);
                    state.termLabel = active ? (active.id || active.label) : termLabels[0];
                }
            }
            draw();
        });
        container.querySelector('#rc-term')?.addEventListener('change', (e) => { state.termLabel = e.target.value; draw(); });

        container.querySelector('#rc-print-broadsheet')?.addEventListener('click', () => printBroadsheet(classData));
        container.querySelector('#rc-export-broadsheet-csv')?.addEventListener('click', () => exportBroadsheetCsv(classData));

        container.querySelectorAll('.rc-student-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                state.selectedStudentId = btn.dataset.studentId;
                draw();
            });
        });

        container.querySelector('#rc-print-single')?.addEventListener('click', () => {
            if (!activeReport) return;
            const html = buildReportCardsPrintHtml({
                tenant,
                branding,
                columns,
                academicYear: state.academicYear,
                termLabel: state.termLabel,
                reports: [activeReport]
            });
            openPrintWindow(html);
        });

        destroyRemarkEditors();
        if (activeReport && state.viewMode === 'cards') {
            const tHost = container.querySelector('#rc-rte-teacher-remark');
            const pHost = container.querySelector('#rc-rte-principal-remark');
            if (tHost) {
                remarkEditors.push(
                    mountRichTextEditor(tHost, {
                        value: activeReport.teacherRemark,
                        name: 'teacher_remark',
                        preset: 'compact',
                        minHeight: '68px',
                        placeholder: activeReport.overallGrade.remark || 'Enter teacher remark...',
                        ariaLabel: "Class Teacher's Remark"
                    })
                );
            }
            if (pHost) {
                remarkEditors.push(
                    mountRichTextEditor(pHost, {
                        value: activeReport.principalRemark,
                        name: 'principal_remark',
                        preset: 'compact',
                        minHeight: '68px',
                        placeholder: 'Leave blank to use default Principal remark template...',
                        ariaLabel: "Principal's Remark"
                    })
                );
            }
        }

        container.querySelector('#rc-remarks-form')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            if (!activeReport) return;
            const btn = container.querySelector('#rc-save-remarks-btn');
            const fd = new FormData(e.target);
            const teacherRemark = String(fd.get('teacher_remark') || '').trim();
            const principalRemark = String(fd.get('principal_remark') || '').trim();

            setButtonLoading(btn, true, 'Saving...');
            try {
                const now = Date.now();
                const existing = activeReport.remarkRecord;
                const record = {
                    id: existing?.id || crypto.randomUUID(),
                    tenant_id: tenant.id,
                    student_id: activeReport.student.id,
                    class_arm_id: state.classArmId,
                    academic_year: state.academicYear,
                    term_label: state.termLabel,
                    teacher_remark: teacherRemark,
                    principal_remark: principalRemark,
                    updated_by: operator?.id || 'terminal',
                    updated_at: now,
                    is_deleted: 0
                };

                await db.report_card_remarks.put(record);
                await enqueueMutation({
                    tenantId: tenant.id,
                    userId: operator?.id || 'terminal',
                    moduleSlug: 'core_academics',
                    entityTable: 'report_card_remarks',
                    entityId: record.id,
                    action: 'upsert',
                    payload: record,
                    label: `Report remarks (${activeReport.student.admission_no})`
                });

                remarks = remarks.filter((r) => r.id !== record.id);
                remarks.push(record);
                toast.success('Remarks saved', 'Custom teacher and principal remarks are stamped on this report card.');
                draw();
            } catch (err) {
                toast.error('Could not save remarks', err.message);
                setButtonLoading(btn, false);
            }
        });
    }

    function renderBroadsheetSection(classData) {
        if (classData.ranked.length === 0) {
            return renderEmptyState({
                icon: 'fa-solid fa-table-cells',
                title: 'No students in this class arm',
                description: 'Admit students into this class arm to generate a master class broadsheet.'
            });
        }

        return `
            <div class="surface-card p-4">
                <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
                    <div>
                        <h2 class="h6 fw-semibold text-white mb-0">Master Class Broadsheet \u2014 ${escapeHtml(classData.classLabel)}</h2>
                        <p class="small text-muted-ink mb-0">${escapeHtml(state.academicYear)} \u00b7 ${escapeHtml(state.termLabel)} \u00b7 Ranked by term average</p>
                    </div>
                    <div class="d-flex gap-2">
                        <button type="button" id="rc-export-broadsheet-csv" class="btn btn-ghost-minimal btn-sm">
                            <i class="fa-solid fa-file-csv me-1" aria-hidden="true"></i> Export CSV
                        </button>
                        <button type="button" id="rc-print-broadsheet" class="btn btn-primary-minimal btn-sm">
                            <i class="fa-solid fa-print me-1" aria-hidden="true"></i> Print Landscape A4
                        </button>
                    </div>
                </div>

                <div class="lobey-grid-scroll">
                    <table class="lobey-table">
                        <thead>
                            <tr>
                                <th class="sticky-col" style="min-width: 195px;">Student</th>
                                <th class="text-center">Pos</th>
                                ${classData.activeSubjects.map((s) => `
                                    <th class="text-center" style="min-width: 72px;" title="${escapeHtml(s.name)}">${escapeHtml(s.code || s.name.slice(0, 6))}</th>
                                `).join('')}
                                <th class="text-center">Total</th>
                                <th class="text-center">Avg</th>
                                <th class="text-center">Grade</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${classData.ranked.map((r) => `
                                <tr>
                                    <td class="sticky-col">
                                        <div class="fw-medium text-white">${escapeHtml(r.student.first_name)} ${escapeHtml(r.student.last_name)}</div>
                                        <div class="font-mono-subtle tabular-nums text-subtle-ink" style="font-size:0.74rem;">${escapeHtml(r.student.admission_no)}</div>
                                    </td>
                                    <td class="text-center font-mono-subtle tabular-nums fw-semibold">${ordinal(r.rank)}</td>
                                    ${classData.activeSubjects.map((s) => {
                                        const rec = classData.byStudentSubject.get(r.student.id)?.get(s.id);
                                        return `<td class="text-center font-mono-subtle tabular-nums">${rec ? fmtScore(rec.total_score) : '<span class="text-subtle-ink">\u2014</span>'}</td>`;
                                    }).join('')}
                                    <td class="text-center font-mono-subtle tabular-nums fw-semibold">${fmtScore(r.totalPoints)}</td>
                                    <td class="text-center font-mono-subtle tabular-nums fw-semibold text-white">${r.average.toFixed(1)}%</td>
                                    <td class="text-center"><span class="lobey-pill">${escapeHtml(r.overallGrade.grade)}</span></td>
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>
                </div>
            </div>
        `;
    }

    function renderReportCardsSection(classData, activeReport) {
        if (classData.reports.length === 0) {
            return renderEmptyState({
                icon: 'fa-solid fa-users',
                title: 'No active students in this class arm',
                description: 'Admit students to this class arm from the Students Directory first.'
            });
        }

        return `
            <div class="row g-4">
                <!-- Left Roster -->
                <div class="col-lg-4">
                    <div class="surface-card p-3">
                        <div class="d-flex justify-content-between align-items-center px-2 pb-2 mb-2" style="border-bottom:1px solid var(--lobey-border-subtle);">
                            <span class="small fw-semibold text-white">Class Roster</span>
                            <span class="small text-subtle-ink">Ranked</span>
                        </div>
                        <div class="d-flex flex-column gap-1" style="max-height: 560px; overflow-y: auto;">
                            ${classData.ranked.map((r) => {
                                const selected = activeReport?.student.id === r.student.id;
                                return `
                                    <button type="button" class="lobey-option-card py-2 px-3 rc-student-btn ${selected ? 'selected' : ''}" data-student-id="${escapeHtml(r.student.id)}">
                                        <div class="d-flex justify-content-between align-items-center gap-2">
                                            <div class="min-w-0">
                                                <div class="small fw-semibold text-white text-truncate">${escapeHtml(r.student.first_name)} ${escapeHtml(r.student.last_name)}</div>
                                                <div class="font-mono-subtle text-subtle-ink" style="font-size:0.72rem;">${escapeHtml(r.student.admission_no)} \u00b7 ${r.rows.length} subj</div>
                                            </div>
                                            <div class="text-end flex-shrink-0">
                                                <div class="small fw-semibold text-white">${r.average.toFixed(1)}%</div>
                                                <div class="text-subtle-ink" style="font-size:0.7rem;">${ordinal(r.rank)}</div>
                                            </div>
                                        </div>
                                    </button>
                                `;
                            }).join('')}
                        </div>
                    </div>
                </div>

                <!-- Right Live A4 Sheet + Custom Remarks -->
                <div class="col-lg-8">
                    ${activeReport ? `
                        <div class="surface-card p-4 mb-3">
                            <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 pb-3 mb-3" style="border-bottom:1px solid var(--lobey-border-subtle);">
                                <div>
                                    <div class="fw-semibold text-white">${escapeHtml(activeReport.student.first_name)} ${escapeHtml(activeReport.student.last_name)}</div>
                                    <div class="small text-muted-ink">
                                        ${escapeHtml(activeReport.student.admission_no)} \u00b7 ${escapeHtml(activeReport.classLabel)} \u00b7
                                        Position: <strong class="text-white">${ordinal(activeReport.rank)} of ${activeReport.classSize}</strong> \u00b7
                                        Avg: <strong class="text-white">${activeReport.average.toFixed(1)}% (${escapeHtml(activeReport.overallGrade.grade)})</strong>
                                    </div>
                                </div>
                                <button type="button" id="rc-print-single" class="btn btn-primary-minimal btn-sm px-3">
                                    <i class="fa-solid fa-print me-1" aria-hidden="true"></i> Print A4 Report Card
                                </button>
                            </div>

                            <div class="table-responsive mb-4">
                                <table class="lobey-table">
                                    <thead>
                                        <tr>
                                            <th>Subject</th>
                                            ${columns.map((c) => `<th class="text-center">${escapeHtml(c.label)}</th>`).join('')}
                                            <th class="text-center">Total</th>
                                            <th class="text-center">Avg</th>
                                            <th class="text-center">Hi / Lo</th>
                                            <th class="text-center">Pos</th>
                                            <th class="text-center">Grade</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        ${activeReport.rows.length === 0 ? `
                                            <tr><td colspan="${columns.length + 6}" class="text-center text-muted-ink py-4">No scores entered for this term yet. Record scores in Academics.</td></tr>
                                        ` : activeReport.rows.map((row) => `
                                            <tr>
                                                <td class="fw-medium text-white">${escapeHtml(row.subjectName)}</td>
                                                ${columns.map((c) => `<td class="text-center font-mono-subtle text-muted-ink">${row.scores[c.key] ?? '\u2014'}</td>`).join('')}
                                                <td class="text-center font-mono-subtle fw-semibold text-white">${fmtScore(row.total)}</td>
                                                <td class="text-center font-mono-subtle text-muted-ink">${row.classAvg.toFixed(1)}</td>
                                                <td class="text-center font-mono-subtle text-muted-ink">${fmtScore(row.highest)} / ${fmtScore(row.lowest)}</td>
                                                <td class="text-center font-mono-subtle">${ordinal(row.subjectPosition)}</td>
                                                <td class="text-center"><span class="lobey-pill">${escapeHtml(row.grade)}</span></td>
                                            </tr>
                                        `).join('')}
                                    </tbody>
                                </table>
                            </div>

                            <!-- Editable Offline-First Teacher & Principal Remarks -->
                            <form id="rc-remarks-form" class="surface-inset p-3">
                                <div class="small fw-semibold text-white mb-2">Official Term Remarks (Formatted &amp; Saved Offline for A4 Print)</div>
                                <div class="row g-3 mb-3">
                                    <div class="col-md-6">
                                        <label class="lobey-label">Class Teacher's Remark</label>
                                        <div id="rc-rte-teacher-remark"></div>
                                    </div>
                                    <div class="col-md-6">
                                        <label class="lobey-label">Principal's Remark</label>
                                        <div id="rc-rte-principal-remark"></div>
                                    </div>
                                </div>
                                <button type="submit" id="rc-save-remarks-btn" class="btn btn-ghost-minimal btn-sm">
                                    <i class="fa-solid fa-check me-1" aria-hidden="true"></i> Save Remarks
                                </button>
                            </form>
                        </div>
                    ` : ''}
                </div>
            </div>
        `;
    }

    draw();
}
