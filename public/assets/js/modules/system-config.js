import {
    escapeHtml,
    setButtonLoading,
    bindPasswordToggles,
    renderOfflineGuardrail
} from '../ui/components.js';
import { renderBsCollapse } from '../ui/disclosure.js';
import { renderIcon } from '../ui/icons.js';
import { openSlideOver } from '../ui/overlays.js';
import { renderCredentialsVaultSkeleton } from '../ui/skeletons.js';
import { toast, confirmDialog } from '../ui/notifications.js';

const WEIGHT_PRESETS = [
    {
        id: 'std_20_20_60',
        label: '20 / 20 / 60 (Standard)',
        columns: [
            { key: 'ca1', label: '1st CA', max: 20 },
            { key: 'ca2', label: '2nd CA', max: 20 },
            { key: 'exam', label: 'Exam', max: 60 }
        ]
    },
    {
        id: 'three_ca_60',
        label: '10 / 10 / 20 / 60 (3-CA)',
        columns: [
            { key: 'ca1', label: '1st CA', max: 10 },
            { key: 'ca2', label: '2nd CA', max: 10 },
            { key: 'project', label: 'Project / CBT', max: 20 },
            { key: 'exam', label: 'Exam', max: 60 }
        ]
    },
    {
        id: 'sem_30_70',
        label: '30 / 70 (Exam-Heavy)',
        columns: [
            { key: 'ca', label: 'Continuous Assessment', max: 30 },
            { key: 'exam', label: 'Terminal Exam', max: 70 }
        ]
    },
    {
        id: 'bal_40_60',
        label: '40 / 60 (Coursework)',
        columns: [
            { key: 'coursework', label: 'Coursework', max: 20 },
            { key: 'midterm', label: 'Mid-Term Test', max: 20 },
            { key: 'exam', label: 'Final Exam', max: 60 }
        ]
    }
];

const GRADING_PRESETS = [
    {
        id: 'waec_nerdc',
        label: 'WAEC / NERDC (A1-F9)',
        bands: [
            { grade: 'A1', min: 75, max: 100, gpa: 4.0, remark: 'Excellent' },
            { grade: 'B2', min: 70, max: 74,  gpa: 3.6, remark: 'Very Good' },
            { grade: 'B3', min: 65, max: 69,  gpa: 3.2, remark: 'Good' },
            { grade: 'C4', min: 60, max: 64,  gpa: 2.8, remark: 'Credit' },
            { grade: 'C5', min: 55, max: 59,  gpa: 2.5, remark: 'Credit' },
            { grade: 'C6', min: 50, max: 54,  gpa: 2.2, remark: 'Credit' },
            { grade: 'D7', min: 45, max: 49,  gpa: 1.5, remark: 'Pass' },
            { grade: 'E8', min: 40, max: 44,  gpa: 1.0, remark: 'Pass' },
            { grade: 'F9', min: 0,  max: 39,  gpa: 0.0, remark: 'Fail' }
        ]
    },
    {
        id: 'us_af_gpa',
        label: 'A-F Standard (4.0 GPA)',
        bands: [
            { grade: 'A',  min: 90, max: 100, gpa: 4.0, remark: 'Distinction' },
            { grade: 'B+', min: 85, max: 89,  gpa: 3.5, remark: 'Very Good' },
            { grade: 'B',  min: 80, max: 84,  gpa: 3.0, remark: 'Good' },
            { grade: 'C+', min: 75, max: 79,  gpa: 2.5, remark: 'Above Average' },
            { grade: 'C',  min: 70, max: 74,  gpa: 2.0, remark: 'Satisfactory' },
            { grade: 'D',  min: 60, max: 69,  gpa: 1.0, remark: 'Minimum Pass' },
            { grade: 'F',  min: 0,  max: 59,  gpa: 0.0, remark: 'Fail' }
        ]
    },
    {
        id: 'uk_gcse',
        label: 'UK GCSE (9-1)',
        bands: [
            { grade: '9', min: 90, max: 100, gpa: 4.0, remark: 'Exceptional' },
            { grade: '8', min: 80, max: 89,  gpa: 3.7, remark: 'Distinction' },
            { grade: '7', min: 70, max: 79,  gpa: 3.3, remark: 'Strong Pass' },
            { grade: '6', min: 60, max: 69,  gpa: 2.8, remark: 'Good Pass' },
            { grade: '5', min: 50, max: 59,  gpa: 2.3, remark: 'Standard Pass' },
            { grade: '4', min: 40, max: 49,  gpa: 1.8, remark: 'Pass' },
            { grade: '3', min: 30, max: 39,  gpa: 1.2, remark: 'Developing' },
            { grade: '2', min: 20, max: 29,  gpa: 0.7, remark: 'Emerging' },
            { grade: '1', min: 0,  max: 19,  gpa: 0.0, remark: 'Needs Support' }
        ]
    },
    {
        id: 'ib_7_1',
        label: 'IB Continuum (7-1)',
        bands: [
            { grade: '7', min: 85, max: 100, gpa: 4.0, remark: 'Excellent' },
            { grade: '6', min: 75, max: 84,  gpa: 3.6, remark: 'Very Good' },
            { grade: '5', min: 65, max: 74,  gpa: 3.0, remark: 'Good' },
            { grade: '4', min: 55, max: 64,  gpa: 2.4, remark: 'Satisfactory' },
            { grade: '3', min: 45, max: 54,  gpa: 1.8, remark: 'Mediocre' },
            { grade: '2', min: 30, max: 44,  gpa: 1.0, remark: 'Poor' },
            { grade: '1', min: 0,  max: 29,  gpa: 0.0, remark: 'Very Poor' }
        ]
    }
];

const MODULE_ICON_BY_SLUG = {
    core_directory: 'directory',
    core_academics: 'academics',
    cbt_exams: 'cbt',
    bursary_ledger: 'bursary',
    paystack_gateway: 'checkout',
    mono_direct_debit: 'direct-debit',
    custom_smtp_mailer: 'mailer'
};

function slugifyKey(label, fallback = 'col') {
    const clean = String(label || '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 20);
    return clean || fallback;
}

function evaluateScore(score, bands) {
    const val = Number(score);
    if (Number.isNaN(val)) return { grade: '\u2014', gpa: null, remark: '\u2014' };
    for (const b of bands) {
        const min = Number(b.min ?? 0);
        const max = Number(b.max ?? 100);
        if (val >= min && val <= max + 0.09) {
            return {
                grade: String(b.grade || '\u2014'),
                gpa: b.gpa !== undefined && b.gpa !== '' && b.gpa !== null ? Number(b.gpa) : null,
                remark: String(b.remark || '\u2014')
            };
        }
    }
    return { grade: '\u2014', gpa: null, remark: 'Unmapped score' };
}

function validateGradingBands(bands) {
    const warnings = [];
    if (!bands.length) {
        warnings.push('Add at least one grading band.');
        return warnings;
    }
    const sorted = [...bands]
        .map((b, i) => ({ ...b, idx: i, min: Number(b.min ?? 0), max: Number(b.max ?? 100) }))
        .sort((a, b) => b.min - a.min);

    if (sorted[0].max < 100) warnings.push(`Top band ends at ${sorted[0].max}% (gap up to 100%).`);
    if (sorted[sorted.length - 1].min > 0) warnings.push(`Lowest band starts at ${sorted[sorted.length - 1].min}% (scores below won't map).`);

    for (let i = 0; i < sorted.length; i++) {
        const cur = sorted[i];
        if (!String(cur.grade || '').trim()) warnings.push(`Band #${i + 1} is missing a grade label.`);
        if (cur.min > cur.max) warnings.push(`Band "${cur.grade || i + 1}" has Min (${cur.min}) > Max (${cur.max}).`);
        if (i < sorted.length - 1) {
            const next = sorted[i + 1];
            if (next.max >= cur.min) {
                warnings.push(`Overlap between "${cur.grade}" (${cur.min}-${cur.max}) and "${next.grade}" (${next.min}-${next.max}).`);
            } else if (cur.min - next.max > 1) {
                warnings.push(`Gap between "${next.grade}" (ends ${next.max}) and "${cur.grade}" (starts ${cur.min}).`);
            }
        }
    }
    return warnings;
}

// ============================================================================
// 1. ACADEMIC WEIGHTS, GRADING MATRIX & CALENDAR ENGINE (Sub-Tabbed + Unified Save)
// ============================================================================
export function renderAcademicGradingConfig(mountEl, tenant, { refreshTenantCache, onTenantUpdated } = {}) {
    const curr = tenant.curriculum || {};
    let subView = 'weights'; // 'weights' | 'grading'

    let columns = (curr.assessments?.columns || [
        { key: 'ca1', label: '1st CA', max: 20 },
        { key: 'ca2', label: '2nd CA', max: 20 },
        { key: 'exam', label: 'Exam', max: 60 }
    ]).map((c) => ({ key: String(c.key || ''), label: String(c.label || ''), max: Number(c.max || 0) }));

    let bands = (Array.isArray(curr.grading) && curr.grading.length > 0
        ? curr.grading
        : GRADING_PRESETS[0].bands
    ).map((b) => ({
        grade: String(b.grade || ''),
        min: Number(b.min ?? 0),
        max: Number(b.max ?? 100),
        gpa: b.gpa !== undefined && b.gpa !== null && b.gpa !== '' ? Number(b.gpa) : '',
        remark: String(b.remark || '')
    }));

    const cal = Object.assign({
        current_session: '2026/2027',
        active_term: 'First Term',
        labels: ['First Term', 'Second Term', 'Third Term'],
        pass_mark: 50,
        allow_teacher_override: false,
        show_positions: true,
        show_class_average: true,
        next_term_begins: ''
    }, curr.calendar || {});

    const baseline = {
        columns: JSON.stringify(columns),
        bands: JSON.stringify(bands),
        cal: JSON.stringify(cal)
    };

    let simScore = 78;

    const getDirtyState = () => ({
        weights: JSON.stringify(columns) !== baseline.columns,
        bands: JSON.stringify(bands) !== baseline.bands,
        cal: JSON.stringify(cal) !== baseline.cal
    });

    const isAnythingDirty = () => {
        const d = getDirtyState();
        return d.weights || d.bands || d.cal;
    };

    function updateDirtyBar() {
        const bar = mountEl.querySelector('#acad-dirty-bar');
        const saveAllBtn = mountEl.querySelector('#save-all-academic-btn');
        const dirty = getDirtyState();
        const total = columns.reduce((s, c) => s + (Number(c.max) || 0), 0);
        const bandWarnings = validateGradingBands(bands);
        const canSave = total === 100 && columns.every((c) => c.label.trim() && Number(c.max) > 0) && bands.length > 0 && bands.every((b) => b.grade.trim());

        const changedLabels = [];
        if (dirty.weights) changedLabels.push('Assessment Weights');
        if (dirty.cal) changedLabels.push('Calendar & Policies');
        if (dirty.bands) changedLabels.push('Grading Matrix');

        if (bar) {
            bar.classList.toggle('is-dirty', changedLabels.length > 0);
            const msgEl = bar.querySelector('#acad-dirty-msg');
            if (msgEl) {
                if (changedLabels.length > 0) {
                    msgEl.innerHTML = `<span class="text-white fw-medium">Unsaved changes:</span> ${escapeHtml(changedLabels.join(' \u00b7 '))}`;
                } else {
                    msgEl.innerHTML = `<span class="text-subtle-ink">All academic settings are synced with cloud &amp; offline terminals.</span>`;
                }
            }
            const warnEl = bar.querySelector('#acad-dirty-warn');
            if (warnEl) {
                if (total !== 100) {
                    warnEl.textContent = `Weights sum to ${total}% (must equal 100%)`;
                    warnEl.classList.remove('d-none');
                } else if (bandWarnings.length > 0) {
                    warnEl.textContent = `${bandWarnings.length} grading scale warning${bandWarnings.length === 1 ? '' : 's'}`;
                    warnEl.classList.remove('d-none');
                } else {
                    warnEl.classList.add('d-none');
                }
            }
        }
        if (saveAllBtn) {
            saveAllBtn.disabled = !canSave || changedLabels.length === 0;
        }
    }

    function updateSimulatorDOM() {
        const res = evaluateScore(simScore, bands);
        const passMark = Number(cal.pass_mark ?? 50);
        const passed = simScore >= passMark;
        const gEl = mountEl.querySelector('#sim-grade-out');
        const rEl = mountEl.querySelector('#sim-remark-out');
        const gpaEl = mountEl.querySelector('#sim-gpa-out');
        const stEl = mountEl.querySelector('#sim-status-out');
        const valEl = mountEl.querySelector('#sim-score-val');
        if (valEl) valEl.textContent = `${simScore}%`;
        if (gEl) gEl.textContent = res.grade;
        if (rEl) rEl.textContent = res.remark;
        if (gpaEl) gpaEl.textContent = res.gpa !== null ? res.gpa.toFixed(2) : '\u2014';
        if (stEl) {
            stEl.textContent = passed ? 'PASS' : 'BELOW PASS MARK';
            stEl.className = `lobey-pill font-mono-subtle ${passed ? 'text-success' : 'text-warning'}`;
        }
    }

    function updateWeightsProgressDOM() {
        const total = columns.reduce((s, c) => s + (Number(c.max) || 0), 0);
        const valid = total === 100 && columns.every((c) => c.label.trim() && Number(c.max) > 0);
        const badge = mountEl.querySelector('#weight-sum-badge');
        const bar = mountEl.querySelector('#weight-sum-bar');
        const autoBalBtn = mountEl.querySelector('#auto-balance-weights-btn');
        if (badge) {
            badge.textContent = `Total: ${total} / 100`;
            badge.className = `lobey-pill font-mono-subtle ${total === 100 ? 'text-success' : 'text-warning'}`;
        }
        if (bar) {
            bar.style.width = `${Math.min(100, Math.max(0, total))}%`;
            bar.className = `lobey-progress-fill ${total === 100 ? 'is-success' : 'is-warning'}`;
        }
        if (autoBalBtn) {
            autoBalBtn.classList.toggle('d-none', total === 100 || columns.length === 0);
        }
        const saveWBtn = mountEl.querySelector('#save-weights-btn');
        if (saveWBtn) saveWBtn.disabled = !valid;
        updateDirtyBar();
    }

    function updateBandWarningsDOM() {
        const warnings = validateGradingBands(bands);
        const slot = mountEl.querySelector('#band-warnings-slot');
        if (slot) {
            if (warnings.length === 0) {
                slot.innerHTML = `<span class="lobey-pill text-success d-inline-flex align-items-center gap-1">${renderIcon('check-circle', { size: 13 })}<span>Contiguous 0-100% scale</span></span>`;
            } else {
                slot.innerHTML = `
                    <div class="d-flex flex-column gap-1">
                        ${warnings.map((w) => `
                            <div class="small text-warning d-flex align-items-center gap-1">
                                ${renderIcon('alert-triangle', { size: 13 })}<span>${escapeHtml(w)}</span>
                            </div>
                        `).join('')}
                    </div>
                `;
            }
        }
        updateDirtyBar();
    }

    async function saveAcademicPayload(payload, btn, successTitle, successBody) {
        setButtonLoading(btn, true, 'Saving...');
        try {
            const res = await fetch('/api/v1/settings/save', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Could not save academic configuration.');
            await refreshTenantCache(tenant);
            onTenantUpdated?.(tenant);
            toast.success(successTitle, successBody);
            renderAcademicGradingConfig(mountEl, tenant, { refreshTenantCache, onTenantUpdated });
        } catch (err) {
            toast.error('Save failed', err.message);
            setButtonLoading(btn, false);
        }
    }

    function draw() {
        const totalWeight = columns.reduce((s, c) => s + (Number(c.max) || 0), 0);
        const weightsValid = totalWeight === 100 && columns.every((c) => c.label.trim() && Number(c.max) > 0);
        const bandWarnings = validateGradingBands(bands);
        const dirty = getDirtyState();

        mountEl.innerHTML = `
            <!-- Focused Sub-Tab Navigation + Unified Save Bar -->
            <div class="d-flex flex-wrap justify-content-between align-items-center gap-3 mb-4">
                <div class="lobey-subtabs" role="tablist" aria-label="Academic configuration sections">
                    <button type="button" class="lobey-subtab ${subView === 'weights' ? 'active' : ''}" data-acad-sub="weights" role="tab" aria-selected="${subView === 'weights'}" data-tooltip="Assessment Weights &amp; Calendar" data-tooltip-pos="bottom">
                        ${renderIcon('sliders', { size: 14 })}
                        <span>Weights</span>
                        ${dirty.weights || dirty.cal ? '<span class="lobey-dirty-dot" aria-label="Unsaved changes"></span>' : ''}
                    </button>
                    <button type="button" class="lobey-subtab ${subView === 'grading' ? 'active' : ''}" data-acad-sub="grading" role="tab" aria-selected="${subView === 'grading'}" data-tooltip="Grading Matrix &amp; Score Simulator" data-tooltip-pos="bottom">
                        ${renderIcon('award', { size: 14 })}
                        <span>Grading</span>
                        ${dirty.bands ? '<span class="lobey-dirty-dot" aria-label="Unsaved changes"></span>' : ''}
                    </button>
                </div>

                <div class="d-flex align-items-center gap-2 flex-wrap">
                    <span class="lobey-pill text-subtle-ink font-mono-subtle">${escapeHtml(curr.code || 'CUSTOM')}</span>
                    <span class="lobey-pill font-mono-subtle ${totalWeight === 100 ? 'text-success' : 'text-warning'}">${columns.length} cols \u00b7 ${totalWeight}%</span>
                    <span class="lobey-pill font-mono-subtle ${bandWarnings.length === 0 ? 'text-white' : 'text-warning'}">${bands.length} bands</span>
                </div>
            </div>

            <!-- Unified Dirty-State Action Bar -->
            <div id="acad-dirty-bar" class="lobey-save-bar mb-4 ${isAnythingDirty() ? 'is-dirty' : ''}">
                <div class="d-flex align-items-center gap-2 flex-wrap min-w-0">
                    <span class="text-muted-ink">${renderIcon('sparkles', { size: 15 })}</span>
                    <div id="acad-dirty-msg" class="small text-muted-ink"></div>
                    <span id="acad-dirty-warn" class="lobey-pill text-warning d-none" style="font-size:0.72rem;"></span>
                </div>
                <div class="d-flex align-items-center gap-2 flex-shrink-0">
                    <button type="button" id="save-all-academic-btn" class="btn btn-primary-minimal btn-sm px-3 py-1 d-inline-flex align-items-center gap-2" ${(!isAnythingDirty() || !weightsValid) ? 'disabled' : ''}>
                        ${renderIcon('cloud', { size: 14 })}
                        <span>Save All Academic Changes</span>
                    </button>
                </div>
            </div>

            ${subView === 'weights' ? `
                <div class="row g-4">
                    <!-- Assessment Column Weights -->
                    <div class="col-lg-6">
                        <div class="surface-card p-4 h-100 d-flex flex-column">
                            <div class="d-flex justify-content-between align-items-start gap-2 mb-3">
                                <div>
                                    <div class="d-flex align-items-center gap-2 mb-1">
                                        <h2 class="h6 fw-semibold text-white mb-0">Assessment Column Weights</h2>
                                        ${curr.is_custom_weights ? '<span class="lobey-pill text-white" style="font-size:0.68rem;">Custom</span>' : '<span class="lobey-pill text-subtle-ink" style="font-size:0.68rem;">Preset</span>'}
                                    </div>
                                    <p class="small text-muted-ink mb-0">Define CA, Test, Project &amp; Exam columns totaling 100%.</p>
                                </div>
                                <span id="weight-sum-badge" class="lobey-pill font-mono-subtle ${totalWeight === 100 ? 'text-success' : 'text-warning'}">
                                    Total: ${totalWeight} / 100
                                </span>
                            </div>

                            <div class="lobey-progress-track mb-3">
                                <div id="weight-sum-bar" class="lobey-progress-fill ${totalWeight === 100 ? 'is-success' : 'is-warning'}" style="width:${Math.min(100, Math.max(0, totalWeight))}%;"></div>
                            </div>

                            <!-- Quick Weight Presets -->
                            <div class="mb-3">
                                <div class="lobey-label mb-1">Quick Weight Templates</div>
                                <div class="d-flex flex-wrap gap-1">
                                    ${WEIGHT_PRESETS.map((pr) => `
                                        <button type="button" class="btn btn-ghost-minimal btn-sm py-1 px-2 apply-w-preset" data-preset="${pr.id}" style="font-size:0.74rem;">
                                            ${escapeHtml(pr.label)}
                                        </button>
                                    `).join('')}
                                </div>
                            </div>

                            <div class="d-flex flex-column gap-2 mb-3" id="weights-rows-list">
                                ${columns.map((c, idx) => `
                                    <div class="surface-inset p-2 px-3 d-flex align-items-center gap-2">
                                        <div class="flex-grow-1">
                                            <input type="text" class="form-control form-control-sm lobey-input w-label" data-idx="${idx}" value="${escapeHtml(c.label)}" placeholder="Column label (e.g. 1st CA)" />
                                        </div>
                                        <div style="width: 96px;">
                                            <input type="text" class="form-control form-control-sm lobey-input font-mono-subtle w-key" data-idx="${idx}" value="${escapeHtml(c.key)}" placeholder="key" title="Machine key" />
                                        </div>
                                        <div style="width: 74px;">
                                            <input type="number" min="1" max="100" class="form-control form-control-sm lobey-input font-mono-subtle text-end w-max" data-idx="${idx}" value="${Number(c.max)}" aria-label="Max score" />
                                        </div>
                                        <button type="button" class="lobey-icon-btn w-del" data-idx="${idx}" ${columns.length <= 1 ? 'disabled' : ''} data-tooltip="Remove column" aria-label="Remove column">
                                            ${renderIcon('trash', { size: 14 })}
                                        </button>
                                    </div>
                                `).join('')}
                            </div>

                            <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 pt-3 mt-auto border-top border-secondary border-opacity-10">
                                <div class="d-flex gap-2 align-items-center flex-wrap">
                                    <button type="button" id="add-weight-col-btn" class="lobey-icon-btn" data-tooltip="Add Assessment Column" aria-label="Add assessment column" ${columns.length >= 8 ? 'disabled' : ''}>
                                        ${renderIcon('plus', { size: 15 })}
                                    </button>
                                    <button type="button" id="auto-balance-weights-btn" class="lobey-icon-btn text-white ${totalWeight === 100 ? 'd-none' : ''}" data-tooltip="Auto-Balance Weights to 100%" aria-label="Auto-balance weights to 100%">
                                        ${renderIcon('scale', { size: 15 })}
                                    </button>
                                    ${curr.is_custom_weights ? `
                                        <button type="button" id="reset-weights-btn" class="lobey-icon-btn" data-tooltip="Reset Weights to Curriculum Preset" aria-label="Reset weights to preset">
                                            ${renderIcon('sync', { size: 14 })}
                                        </button>
                                    ` : ''}
                                </div>
                                <button type="button" id="save-weights-btn" class="btn btn-primary-minimal btn-sm px-3" ${!weightsValid ? 'disabled' : ''}>
                                    Save Weights
                                </button>
                            </div>
                        </div>
                    </div>

                    <!-- Academic Calendar, Session & Policy Controls -->
                    <div class="col-lg-6">
                        <div class="surface-card p-4 h-100 d-flex flex-column">
                            <h2 class="h6 fw-semibold text-white mb-1">Academic Calendar &amp; Report Policies</h2>
                            <p class="small text-muted-ink mb-3">Active session, term names, pass threshold, and report card visibility rules.</p>

                            <form id="calendar-policy-form" class="d-flex flex-column flex-grow-1">
                                <div class="row g-2 mb-2">
                                    <div class="col-6">
                                        <label class="lobey-label">Current Academic Session</label>
                                        <input name="current_session" value="${escapeHtml(cal.current_session)}" placeholder="2026/2027" class="form-control form-control-sm lobey-input font-mono-subtle cal-input" />
                                    </div>
                                    <div class="col-6">
                                        <label class="lobey-label">Active Term / Period</label>
                                        <select name="active_term" class="form-select form-select-sm lobey-input cal-input">
                                            ${(cal.labels || ['First Term', 'Second Term', 'Third Term']).map((lbl) => `
                                                <option value="${escapeHtml(lbl)}" ${cal.active_term === lbl ? 'selected' : ''}>${escapeHtml(lbl)}</option>
                                            `).join('')}
                                        </select>
                                    </div>
                                </div>

                                <div class="mb-2">
                                    <label class="lobey-label">Term / Semester Labels <span class="text-subtle-ink fw-normal">(comma-separated)</span></label>
                                    <input name="labels_csv" value="${escapeHtml((cal.labels || []).join(', '))}" placeholder="First Term, Second Term, Third Term" class="form-control form-control-sm lobey-input cal-input" />
                                </div>

                                <div class="mb-2">
                                    <label class="lobey-label">Academic Sessions List <span class="text-subtle-ink fw-normal">(comma-separated)</span></label>
                                    <input name="sessions_csv" value="${escapeHtml(Array.isArray(cal.sessions) && cal.sessions.length > 0 ? cal.sessions.map((s) => (typeof s === 'object' ? s.name || s.id : s)).join(', ') : [cal.current_session, '2024/2025', '2025/2026', '2026/2027', '2027/2028', '2028/2029'].filter((v, i, a) => a.indexOf(v) === i).join(', '))}" placeholder="2025/2026, 2026/2027, 2027/2028" class="form-control form-control-sm lobey-input cal-input font-mono-subtle" />
                                    <div class="text-subtle-ink mt-1" style="font-size:0.7rem;">Academic terms belong to a session; changing session dynamically loads that session's terms across all modules.</div>
                                </div>

                                <div class="row g-2 mb-3">
                                    <div class="col-5">
                                        <label class="lobey-label">Minimum Pass Mark (%)</label>
                                        <input name="pass_mark" type="number" min="0" max="100" value="${Number(cal.pass_mark ?? 50)}" class="form-control form-control-sm lobey-input font-mono-subtle cal-input" />
                                    </div>
                                    <div class="col-7">
                                        <label class="lobey-label">Next Term Resumption</label>
                                        <input name="next_term_begins" value="${escapeHtml(cal.next_term_begins || '')}" placeholder="e.g. Mon, 11 Jan 2027" class="form-control form-control-sm lobey-input cal-input" />
                                    </div>
                                </div>

                                <div class="surface-inset p-3 mb-3 d-flex flex-column gap-2">
                                    <div class="form-check form-switch mb-0">
                                        <input class="form-check-input cal-input" type="checkbox" role="switch" id="cal-show-pos" name="show_positions" ${cal.show_positions ? 'checked' : ''} />
                                        <label class="form-check-label small text-white" for="cal-show-pos">Rank students &amp; display class positions on report cards</label>
                                    </div>
                                    <div class="form-check form-switch mb-0">
                                        <input class="form-check-input cal-input" type="checkbox" role="switch" id="cal-show-avg" name="show_class_average" ${cal.show_class_average ? 'checked' : ''} />
                                        <label class="form-check-label small text-white" for="cal-show-avg">Show subject class averages &amp; highest/lowest bounds</label>
                                    </div>
                                    <div class="form-check form-switch mb-0">
                                        <input class="form-check-input cal-input" type="checkbox" role="switch" id="cal-allow-override" name="allow_teacher_override" ${cal.allow_teacher_override ? 'checked' : ''} />
                                        <label class="form-check-label small text-white" for="cal-allow-override">Allow subject teachers to edit previously locked scores</label>
                                    </div>
                                </div>

                                <div class="mt-auto pt-3 border-top border-secondary border-opacity-10 d-flex justify-content-end">
                                    <button type="submit" id="save-calendar-btn" class="btn btn-primary-minimal btn-sm px-3">
                                        Save Calendar &amp; Policies
                                    </button>
                                </div>
                            </form>
                        </div>
                    </div>
                </div>
            ` : `
                <!-- Grading Matrix & Interactive Simulator -->
                <div class="surface-card p-4">
                    <div class="d-flex flex-wrap justify-content-between align-items-start gap-3 mb-3">
                        <div>
                            <div class="d-flex align-items-center gap-2 mb-1">
                                <h2 class="h6 fw-semibold text-white mb-0">Custom Grading Matrix &amp; GPA Scale</h2>
                                ${curr.is_custom_grading ? '<span class="lobey-pill text-white" style="font-size:0.68rem;">Custom Matrix</span>' : '<span class="lobey-pill text-subtle-ink" style="font-size:0.68rem;">Preset Scale</span>'}
                            </div>
                            <p class="small text-muted-ink mb-0">Configure grade boundaries, optional 4.0/5.0 GPA points, and automatic report card remarks.</p>
                        </div>

                        <div class="d-flex flex-wrap gap-1">
                            ${GRADING_PRESETS.map((gp) => `
                                <button type="button" class="btn btn-ghost-minimal btn-sm py-1 px-2 apply-g-preset" data-preset="${gp.id}" style="font-size:0.74rem;">
                                    ${escapeHtml(gp.label)}
                                </button>
                            `).join('')}
                        </div>
                    </div>

                    <!-- Live Grading Simulator Bar -->
                    <div class="surface-inset lp-liquid-glass p-3 mb-3 d-flex flex-wrap align-items-center justify-content-between gap-3">
                        <div class="d-flex align-items-center gap-3 flex-grow-1" style="min-width: 220px;">
                            <span class="small fw-semibold text-white text-nowrap d-inline-flex align-items-center gap-2">
                                ${renderIcon('sliders', { size: 14, className: 'text-muted-ink' })}
                                <span>Live Simulator</span>
                            </span>
                            <input type="range" id="grading-sim-slider" min="0" max="100" value="${simScore}" class="form-range flex-grow-1 mb-0" style="max-width: 260px;" aria-label="Test score slider" />
                            <span id="sim-score-val" class="font-mono-subtle fw-semibold text-white" style="min-width: 44px;">${simScore}%</span>
                        </div>
                        <div class="d-flex align-items-center gap-2 flex-wrap small">
                            <span class="text-subtle-ink">Grade:</span>
                            <span id="sim-grade-out" class="badge badge-neutral font-mono-subtle px-2 py-1">\u2014</span>
                            <span class="text-subtle-ink ms-1">GPA:</span>
                            <span id="sim-gpa-out" class="font-mono-subtle text-white">\u2014</span>
                            <span class="text-subtle-ink ms-1">Remark:</span>
                            <span id="sim-remark-out" class="text-white fw-medium">\u2014</span>
                            <span id="sim-status-out" class="lobey-pill font-mono-subtle ms-1">PASS</span>
                        </div>
                    </div>

                    <!-- Band Integrity Status + Auto-Fix -->
                    <div class="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-3">
                        <div id="band-warnings-slot"></div>
                        <div class="d-flex gap-1">
                            <button type="button" id="sort-fix-bands-btn" class="lobey-icon-btn" data-tooltip="Auto-Fix &amp; Snap Contiguous 0-100% Bounds" aria-label="Auto-fix grading bounds">
                                ${renderIcon('sparkles', { size: 15 })}
                            </button>
                        </div>
                    </div>

                    <!-- Grading Bands Table -->
                    <div class="table-responsive mb-3">
                        <table class="table lobey-table align-middle mb-0">
                            <thead>
                                <tr>
                                    <th style="width: 110px;">Grade</th>
                                    <th style="width: 110px;">Min %</th>
                                    <th style="width: 110px;">Max %</th>
                                    <th style="width: 110px;">GPA (opt)</th>
                                    <th>Automatic Remark</th>
                                    <th class="text-end" style="width: 56px;"></th>
                                </tr>
                            </thead>
                            <tbody>
                                ${bands.map((b, idx) => `
                                    <tr>
                                        <td><input type="text" class="form-control form-control-sm lobey-input font-mono-subtle fw-semibold g-grade" data-idx="${idx}" value="${escapeHtml(b.grade)}" placeholder="A1" /></td>
                                        <td><input type="number" min="0" max="100" class="form-control form-control-sm lobey-input font-mono-subtle g-min" data-idx="${idx}" value="${Number(b.min)}" /></td>
                                        <td><input type="number" min="0" max="100" class="form-control form-control-sm lobey-input font-mono-subtle g-max" data-idx="${idx}" value="${Number(b.max)}" /></td>
                                        <td><input type="number" step="0.1" min="0" max="10" class="form-control form-control-sm lobey-input font-mono-subtle g-gpa" data-idx="${idx}" value="${b.gpa === '' ? '' : Number(b.gpa)}" placeholder="4.0" /></td>
                                        <td><input type="text" class="form-control form-control-sm lobey-input g-remark" data-idx="${idx}" value="${escapeHtml(b.remark)}" placeholder="Excellent" /></td>
                                        <td class="text-end">
                                            <button type="button" class="lobey-icon-btn g-del" data-idx="${idx}" ${bands.length <= 1 ? 'disabled' : ''} aria-label="Remove grade band">
                                                ${renderIcon('trash', { size: 14 })}
                                            </button>
                                        </td>
                                    </tr>
                                `).join('')}
                            </tbody>
                        </table>
                    </div>

                    <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 pt-2 border-top border-secondary border-opacity-10">
                        <div class="d-flex gap-2 align-items-center">
                            <button type="button" id="add-grade-band-btn" class="lobey-icon-btn" data-tooltip="Add Grade Band" aria-label="Add grade band" ${bands.length >= 15 ? 'disabled' : ''}>
                                ${renderIcon('plus', { size: 15 })}
                            </button>
                            ${curr.is_custom_grading ? `
                                <button type="button" id="reset-grading-btn" class="lobey-icon-btn" data-tooltip="Reset Grading Matrix to Preset" aria-label="Reset grading matrix to preset">
                                    ${renderIcon('sync', { size: 14 })}
                                </button>
                            ` : ''}
                        </div>
                        <button type="button" id="save-grading-btn" class="btn btn-primary-minimal btn-sm px-4">
                            Save Grading Matrix
                        </button>
                    </div>
                </div>
            `}
        `;

        // Sub-tab switching
        mountEl.querySelectorAll('[data-acad-sub]').forEach((btn) => {
            btn.addEventListener('click', () => {
                if (subView === btn.dataset.acadSub) return;
                subView = btn.dataset.acadSub;
                draw();
            });
        });

        // Unified Save All button
        mountEl.querySelector('#save-all-academic-btn')?.addEventListener('click', async (e) => {
            const d = getDirtyState();
            const payload = {};
            if (d.weights) payload.academic_weights = { columns };
            if (d.cal) payload.academic_calendar = cal;
            if (d.bands) {
                payload.grading_matrix = {
                    bands: bands.map((b) => ({
                        grade: b.grade.trim(),
                        min: Number(b.min),
                        max: Number(b.max),
                        gpa: b.gpa === '' ? null : Number(b.gpa),
                        remark: b.remark.trim()
                    }))
                };
            }
            if (Object.keys(payload).length === 0) return;
            await saveAcademicPayload(
                payload,
                e.currentTarget,
                'Academic configuration saved',
                'Updated weights, calendar policies, and grading scale synced across terminals.'
            );
        });

        // --- Weights Listeners ---
        mountEl.querySelectorAll('.apply-w-preset').forEach((btn) => {
            btn.addEventListener('click', () => {
                const pr = WEIGHT_PRESETS.find((x) => x.id === btn.dataset.preset);
                if (!pr) return;
                columns = pr.columns.map((c) => ({ ...c }));
                draw();
            });
        });

        mountEl.querySelectorAll('.w-label').forEach((inp) => {
            inp.addEventListener('input', () => {
                const idx = Number(inp.dataset.idx);
                const prevAuto = slugifyKey(columns[idx].label, `col_${idx + 1}`);
                const wasAuto = !columns[idx].key || columns[idx].key === prevAuto || /^col_\d+$/.test(columns[idx].key);
                columns[idx].label = inp.value;
                if (wasAuto) {
                    const nextKey = slugifyKey(inp.value, `col_${idx + 1}`);
                    columns[idx].key = nextKey;
                    const keyInp = mountEl.querySelector(`.w-key[data-idx="${idx}"]`);
                    if (keyInp) keyInp.value = nextKey;
                }
                updateWeightsProgressDOM();
            });
        });
        mountEl.querySelectorAll('.w-key').forEach((inp) => {
            inp.addEventListener('input', () => {
                columns[Number(inp.dataset.idx)].key = inp.value.toLowerCase().replace(/[^a-z0-9_]/g, '');
                updateDirtyBar();
            });
        });
        mountEl.querySelectorAll('.w-max').forEach((inp) => {
            inp.addEventListener('input', () => {
                columns[Number(inp.dataset.idx)].max = Math.max(0, Number(inp.value) || 0);
                updateWeightsProgressDOM();
            });
        });
        mountEl.querySelectorAll('.w-del').forEach((btn) => {
            btn.addEventListener('click', () => {
                if (columns.length <= 1) return;
                columns.splice(Number(btn.dataset.idx), 1);
                draw();
            });
        });
        mountEl.querySelector('#add-weight-col-btn')?.addEventListener('click', () => {
            const remaining = Math.max(5, 100 - columns.reduce((s, c) => s + (Number(c.max) || 0), 0));
            columns.push({ key: `col_${columns.length + 1}`, label: `Assessment ${columns.length + 1}`, max: remaining });
            draw();
        });
        mountEl.querySelector('#auto-balance-weights-btn')?.addEventListener('click', () => {
            const curSum = columns.reduce((s, c) => s + Math.max(1, Number(c.max) || 1), 0);
            let running = 0;
            columns.forEach((c, idx) => {
                if (idx === columns.length - 1) {
                    c.max = Math.max(1, 100 - running);
                } else {
                    const scaled = Math.max(1, Math.round((Math.max(1, Number(c.max) || 1) / curSum) * 100));
                    c.max = scaled;
                    running += scaled;
                }
            });
            draw();
            toast.info('Weights balanced', 'Columns proportionally scaled to total 100%.');
        });
        mountEl.querySelector('#reset-weights-btn')?.addEventListener('click', async (e) => {
            const ok = await confirmDialog({
                title: 'Reset Assessment Weights?',
                message: 'Are you sure you want to revert all assessment columns and weights back to the curriculum defaults?',
                confirmLabel: 'Reset Weights',
                variant: 'danger'
            });
            if (!ok) return;
            saveAcademicPayload(
                { academic_weights: { reset: true } },
                e.currentTarget,
                'Weights restored',
                'Reverted to default curriculum assessment weights.'
            );
        });
        mountEl.querySelector('#save-weights-btn')?.addEventListener('click', (e) => {
            saveAcademicPayload(
                { academic_weights: { columns } },
                e.currentTarget,
                'Assessment weights saved',
                'Gradebook & report cards now use your updated weights.'
            );
        });

        // --- Calendar Listeners ---
        const calForm = mountEl.querySelector('#calendar-policy-form');
        calForm?.querySelectorAll('.cal-input').forEach((el) => {
            const syncCal = () => {
                const fd = new FormData(calForm);
                cal.current_session = String(fd.get('current_session') || '2026/2027').trim();
                const labels = String(fd.get('labels_csv') || '').split(',').map((s) => s.trim()).filter(Boolean);
                cal.labels = labels.length ? labels : ['First Term', 'Second Term', 'Third Term'];
                cal.active_term = String(fd.get('active_term') || cal.labels[0]);
                cal.pass_mark = Math.max(0, Math.min(100, Number(fd.get('pass_mark') || 50)));
                cal.next_term_begins = String(fd.get('next_term_begins') || '').trim();
                cal.show_positions = mountEl.querySelector('#cal-show-pos')?.checked || false;
                cal.show_class_average = mountEl.querySelector('#cal-show-avg')?.checked || false;
                cal.allow_teacher_override = mountEl.querySelector('#cal-allow-override')?.checked || false;
                const sessionsCsv = String(fd.get('sessions_csv') || '').trim();
                if (sessionsCsv) {
                    const sessionIds = sessionsCsv.split(',').map((s) => s.trim()).filter(Boolean);
                    if (sessionIds.length > 0) {
                        cal.sessions = sessionIds.map((sid) => ({ id: sid, name: sid, terms: cal.labels }));
                    }
                }
                updateDirtyBar();
            };
            el.addEventListener(el.tagName === 'SELECT' || el.type === 'checkbox' ? 'change' : 'input', syncCal);
        });
        calForm?.addEventListener('submit', (e) => {
            e.preventDefault();
            saveAcademicPayload(
                { academic_calendar: cal },
                mountEl.querySelector('#save-calendar-btn'),
                'Calendar & policies saved',
                `${cal.current_session} \u00b7 ${cal.active_term} updated.`
            );
        });

        // --- Grading Matrix Listeners ---
        mountEl.querySelectorAll('.apply-g-preset').forEach((btn) => {
            btn.addEventListener('click', () => {
                const pr = GRADING_PRESETS.find((x) => x.id === btn.dataset.preset);
                if (!pr) return;
                bands = pr.bands.map((b) => ({ ...b }));
                draw();
            });
        });
        mountEl.querySelector('#grading-sim-slider')?.addEventListener('input', (e) => {
            simScore = Number(e.target.value) || 0;
            updateSimulatorDOM();
        });
        mountEl.querySelectorAll('.g-grade').forEach((inp) => {
            inp.addEventListener('input', () => {
                bands[Number(inp.dataset.idx)].grade = inp.value;
                updateSimulatorDOM();
                updateBandWarningsDOM();
            });
        });
        mountEl.querySelectorAll('.g-min').forEach((inp) => {
            inp.addEventListener('input', () => {
                bands[Number(inp.dataset.idx)].min = Number(inp.value) || 0;
                updateSimulatorDOM();
                updateBandWarningsDOM();
            });
        });
        mountEl.querySelectorAll('.g-max').forEach((inp) => {
            inp.addEventListener('input', () => {
                bands[Number(inp.dataset.idx)].max = Number(inp.value) || 0;
                updateSimulatorDOM();
                updateBandWarningsDOM();
            });
        });
        mountEl.querySelectorAll('.g-gpa').forEach((inp) => {
            inp.addEventListener('input', () => {
                bands[Number(inp.dataset.idx)].gpa = inp.value === '' ? '' : Number(inp.value);
                updateSimulatorDOM();
                updateDirtyBar();
            });
        });
        mountEl.querySelectorAll('.g-remark').forEach((inp) => {
            inp.addEventListener('input', () => {
                bands[Number(inp.dataset.idx)].remark = inp.value;
                updateSimulatorDOM();
                updateDirtyBar();
            });
        });
        mountEl.querySelectorAll('.g-del').forEach((btn) => {
            btn.addEventListener('click', () => {
                if (bands.length <= 1) return;
                bands.splice(Number(btn.dataset.idx), 1);
                draw();
            });
        });
        mountEl.querySelector('#add-grade-band-btn')?.addEventListener('click', () => {
            const lowestMin = bands.reduce((m, b) => Math.min(m, Number(b.min ?? 100)), 100);
            const nextMax = Math.max(0, lowestMin - 1);
            const nextMin = Math.max(0, nextMax - 9);
            bands.push({ grade: `G${bands.length + 1}`, min: nextMin, max: nextMax, gpa: '', remark: 'Pass' });
            draw();
        });
        mountEl.querySelector('#sort-fix-bands-btn')?.addEventListener('click', () => {
            bands.sort((a, b) => Number(b.min) - Number(a.min));
            bands.forEach((b, idx) => {
                if (idx === 0) {
                    b.max = 100;
                } else {
                    const upperMin = Number(bands[idx - 1].min);
                    b.max = Math.max(0, upperMin - 1);
                }
                if (idx === bands.length - 1) {
                    b.min = 0;
                } else if (b.min > b.max) {
                    b.min = Math.max(0, b.max - 5);
                }
            });
            draw();
            toast.info('Bounds snapped', 'Sorted descending and repaired gaps across 0-100%.');
        });
        mountEl.querySelector('#reset-grading-btn')?.addEventListener('click', async (e) => {
            const ok = await confirmDialog({
                title: 'Reset Grading Scale?',
                message: 'Are you sure you want to revert the grading matrix and grade bands back to curriculum defaults?',
                confirmLabel: 'Reset Grading',
                variant: 'danger'
            });
            if (!ok) return;
            saveAcademicPayload(
                { grading_matrix: { reset: true } },
                e.currentTarget,
                'Grading scale reset',
                'Reverted to curriculum default grading bands.'
            );
        });
        mountEl.querySelector('#save-grading-btn')?.addEventListener('click', (e) => {
            saveAcademicPayload(
                {
                    grading_matrix: {
                        bands: bands.map((b) => ({
                            grade: b.grade.trim(),
                            min: Number(b.min),
                            max: Number(b.max),
                            gpa: b.gpa === '' ? null : Number(b.gpa),
                            remark: b.remark.trim()
                        }))
                    }
                },
                e.currentTarget,
                'Grading matrix saved',
                'All score sheets and report cards now evaluate against your custom scale.'
            );
        });

        updateSimulatorDOM();
        updateBandWarningsDOM();
        updateDirtyBar();
    }

    draw();
}

// ============================================================================
// 2. CREDENTIALS & AES-256-GCM INTEGRATION VAULT (Clean Cards + Slide-Over Drawer)
// ============================================================================
export async function renderCredentialsVaultConfig(mountEl, tenant, { refreshTenantCache, onTenantUpdated, onSwitchTab } = {}) {
    let catalog = Array.isArray(tenant.marketplace_catalog) && tenant.marketplace_catalog.length > 0
        ? tenant.marketplace_catalog
        : null;

    if (!catalog) {
        mountEl.innerHTML = renderCredentialsVaultSkeleton();
        try {
            const res = await fetch('/api/v1/marketplace');
            if (res.ok) {
                const data = await res.json();
                catalog = data.modules || [];
                tenant.marketplace_catalog = catalog;
            } else {
                catalog = [];
            }
        } catch {
            catalog = [];
        }
    }

    const getConfigurable = () => (catalog || []).filter((m) => Array.isArray(m.config_fields_schema) && m.config_fields_schema.length > 0);

    function openVaultDrawer(mod) {
        const fields = mod.config_fields_schema || [];
        const iconName = MODULE_ICON_BY_SLUG[mod.slug] || 'vault';
        const isOffline = !navigator.onLine;
        const advPattern = /(subaccount|webhook|split|encryption|tls|ssl|reply_to|sender)/i;
        const primaryFields = fields.filter((f) => !advPattern.test(`${f.key} ${f.label || ''}`));
        const advancedFields = fields.filter((f) => advPattern.test(`${f.key} ${f.label || ''}`));

        const renderVaultField = (f) => {
            const isSecret = Boolean(f.secret || f.type === 'password' || f.type === 'secret');
            const inputId = `vd-${mod.slug}-${f.key}`;
            const val = isSecret ? '' : (mod.public_settings?.[f.key] ?? '');
            const placeholder = isSecret
                ? (mod.has_secrets ? '\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022 (saved in vault \u2014 leave blank to keep)' : 'Enter secret key (encrypted via AES-256-GCM)')
                : `Enter ${f.label || f.key}`;

            if (f.type === 'boolean') {
                return `
                    <div class="surface-inset p-3">
                        <div class="form-check form-switch mb-0">
                            <input class="form-check-input" type="checkbox" role="switch" id="${escapeHtml(inputId)}" name="pub_${escapeHtml(f.key)}" ${val ? 'checked' : ''} ${isOffline ? 'disabled' : ''} />
                            <label class="form-check-label small text-white" for="${escapeHtml(inputId)}">${escapeHtml(f.label || f.key)}</label>
                        </div>
                    </div>
                `;
            }

            return `
                <div>
                    <label for="${escapeHtml(inputId)}" class="lobey-label d-flex align-items-center justify-content-between">
                        <span>${escapeHtml(f.label || f.key)}</span>
                        ${isSecret ? `<span class="text-subtle-ink d-inline-flex align-items-center gap-1" style="font-size:0.7rem;">${renderIcon('lock', { size: 11 })}<span>AES-256</span></span>` : ''}
                    </label>
                    ${isSecret ? `
                        <div class="input-group input-group-sm">
                            <input id="${escapeHtml(inputId)}" type="password" name="sec_${escapeHtml(f.key)}" placeholder="${escapeHtml(placeholder)}" autocomplete="off" class="form-control lobey-input font-mono-subtle" ${isOffline ? 'readonly' : ''} />
                            <button type="button" class="btn btn-ghost-minimal px-3" data-toggle-secret="#${escapeHtml(inputId)}" aria-label="Toggle secret visibility">
                                ${renderIcon('eye', { size: 15 })}
                            </button>
                        </div>
                    ` : `
                        <input id="${escapeHtml(inputId)}" type="${f.type === 'number' ? 'number' : 'text'}" name="pub_${escapeHtml(f.key)}" value="${escapeHtml(val)}" placeholder="${escapeHtml(placeholder)}" autocomplete="off" class="form-control form-control-sm lobey-input font-mono-subtle" ${isOffline ? 'readonly' : ''} />
                    `}
                </div>
            `;
        };

        openSlideOver({
            title: mod.name,
            subtitle: `${mod.developer_name || 'Lobey'} \u00b7 AES-256-GCM Credential Vault`,
            kicker: 'ENCRYPTED VAULT',
            icon: iconName,
            badge: mod.has_secrets ? 'Vaulted' : (mod.is_installed ? 'Active' : 'Inactive'),
            size: 'md',
            expandable: true,
            bodyHtml: `
                <div class="surface-inset p-3 mb-3 small text-muted-ink d-flex align-items-start gap-2">
                    <span class="text-white flex-shrink-0 mt-1">${renderIcon('shield-check', { size: 15 })}</span>
                    <div style="line-height:1.55;">
                        Secret keys are encrypted server-side with <strong class="text-white">AES-256-GCM</strong> and never returned to browsers. Leave secret fields blank to retain existing keys.
                    </div>
                </div>

                <form id="vault-drawer-form" class="d-flex flex-column gap-3">
                    ${primaryFields.map(renderVaultField).join('')}

                    ${advancedFields.length > 0 ? renderBsCollapse({
                        id: `vault-adv-${mod.slug}`,
                        title: mod.slug === 'paystack_gateway'
                            ? 'Split Subaccount & Webhook Secret'
                            : 'Advanced Gateway Options',
                        subtitle: 'Optional split settlement routing and webhook verification keys',
                        expanded: false,
                        bodyHtml: `<div class="d-flex flex-column gap-3">${advancedFields.map(renderVaultField).join('')}</div>`
                    }) : ''}

                    ${!mod.is_core_mandatory ? `
                        <div class="surface-inset p-3">
                            <div class="form-check form-switch mb-0">
                                <input class="form-check-input" type="checkbox" role="switch" id="vd-enabled-${escapeHtml(mod.slug)}" name="is_enabled" ${mod.is_installed ? 'checked' : ''} ${isOffline ? 'disabled' : ''} />
                                <label class="form-check-label small text-white" for="vd-enabled-${escapeHtml(mod.slug)}">Integration Enabled</label>
                            </div>
                        </div>
                    ` : ''}
                </form>
            `,
            footerHtml: isOffline
                ? `<div class="w-100">${renderOfflineGuardrail({ message: 'Connect to the internet to complete online payment or update gateway keys' })}</div>`
                : `
                    <button type="button" class="btn btn-ghost-minimal btn-sm px-3" data-drawer-close>Cancel</button>
                    <button type="submit" form="vault-drawer-form" id="vd-save-btn" class="btn btn-primary-minimal btn-sm px-4 d-inline-flex align-items-center gap-2">
                        ${renderIcon('lock', { size: 14 })}
                        <span>Save &amp; Encrypt Vault</span>
                    </button>
                `,
            onMount: ({ el, markDirty, close }) => {
                bindPasswordToggles(el);
                const form = el.querySelector('#vault-drawer-form');
                form?.addEventListener('submit', async (e) => {
                    e.preventDefault();
                    if (!navigator.onLine) return;
                    const btn = el.querySelector('#vd-save-btn');
                    const fd = new FormData(form);
                    const publicSettings = {};
                    const secrets = {};

                    for (const f of fields) {
                        const isSecret = Boolean(f.secret || f.type === 'password' || f.type === 'secret');
                        if (isSecret) {
                            const raw = String(fd.get(`sec_${f.key}`) || '').trim();
                            if (raw !== '') secrets[f.key] = raw;
                        } else if (f.type === 'boolean') {
                            publicSettings[f.key] = Boolean(form.querySelector(`[name="pub_${f.key}"]`)?.checked);
                        } else if (f.type === 'number') {
                            const raw = String(fd.get(`pub_${f.key}`) || '').trim();
                            if (raw !== '') publicSettings[f.key] = Number(raw);
                        } else {
                            publicSettings[f.key] = String(fd.get(`pub_${f.key}`) || '').trim();
                        }
                    }

                    const enableCheckbox = form.querySelector('[name="is_enabled"]');
                    const isEnabled = enableCheckbox ? enableCheckbox.checked : true;

                    setButtonLoading(btn, true, 'Encrypting...');
                    try {
                        const res = await fetch('/api/v1/marketplace/configure', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                                module_slug: mod.slug,
                                is_enabled: isEnabled,
                                public_settings: publicSettings,
                                secrets
                            })
                        });
                        const data = await res.json();
                        if (!res.ok) throw new Error(data.error || 'Could not save credentials.');
                        if (Array.isArray(data.modules)) {
                            catalog = data.modules;
                            tenant.marketplace_catalog = catalog;
                        }
                        await refreshTenantCache(tenant);
                        onTenantUpdated?.(tenant);
                        markDirty(false);
                        toast.success(`${mod.name} updated`, Object.keys(secrets).length > 0
                            ? 'Secrets encrypted via AES-256-GCM and stored in your school vault.'
                            : 'Integration settings saved.');
                        close(true);
                        drawVault();
                    } catch (err) {
                        toast.error('Vault save failed', err.message);
                        setButtonLoading(btn, false);
                    }
                });
            }
        });
    }

    function drawVault() {
        const configurableMods = getConfigurable();
        const vaultedCount = configurableMods.filter((m) => m.has_secrets).length;
        const activeCount = configurableMods.filter((m) => m.is_installed).length;

        mountEl.innerHTML = `
            <!-- Vault Status Overview Strip -->
            <div class="surface-card lp-liquid-glass p-4 mb-4">
                <div class="d-flex flex-wrap justify-content-between align-items-center gap-3">
                    <div class="d-flex align-items-center gap-3">
                        <span class="lobey-kpi-icon">${renderIcon('vault', { size: 19 })}</span>
                        <div>
                            <h2 class="h6 fw-semibold text-white mb-0">Zero-Exposure AES-256-GCM Credential Vault</h2>
                            <p class="small text-muted-ink mb-0">
                                Configure payment gateways, direct debit mandates, and custom SMTP dispatch in a clean slide-over drawer.
                            </p>
                        </div>
                    </div>
                    <div class="d-flex align-items-center gap-2 flex-wrap">
                        <span class="lobey-pill text-white">${activeCount} active</span>
                        <span class="lobey-pill text-success d-inline-flex align-items-center gap-1">
                            ${renderIcon('lock', { size: 12 })}<span>${vaultedCount} encrypted</span>
                        </span>
                    </div>
                </div>
            </div>

            <!-- Decluttered Integration Cards Grid -->
            <div class="row g-3">
                ${configurableMods.map((mod) => {
                    const fields = mod.config_fields_schema || [];
                    const isUnlocked = Boolean(mod.is_unlocked_by_plan);
                    const planTitle = String(mod.min_plan_slug || 'starter').replace(/^\w/, (c) => c.toUpperCase());
                    const iconName = MODULE_ICON_BY_SLUG[mod.slug] || 'cube';
                    const secretCount = fields.filter((f) => f.secret || f.type === 'password' || f.type === 'secret').length;
                    const publicSetCount = fields.filter((f) => !(f.secret || f.type === 'password' || f.type === 'secret') && mod.public_settings?.[f.key]).length;

                    return `
                        <div class="col-md-6">
                            <div class="surface-card surface-card-interactive lp-liquid-glass p-4 h-100 d-flex flex-column justify-content-between ${!isUnlocked ? 'opacity-75' : ''}">
                                <div>
                                    <div class="d-flex justify-content-between align-items-start gap-2 mb-3">
                                        <div class="d-flex align-items-center gap-3 min-w-0">
                                            <div class="lobey-kpi-icon flex-shrink-0">
                                                ${renderIcon(iconName, { size: 18 })}
                                            </div>
                                            <div class="min-w-0">
                                                <h3 class="h6 fw-semibold text-white mb-0 text-truncate">${escapeHtml(mod.name)}</h3>
                                                <div class="text-subtle-ink" style="font-size:0.74rem;">${escapeHtml(mod.developer_name || 'Lobey')} \u00b7 ${escapeHtml(planTitle)} Tier</div>
                                            </div>
                                        </div>
                                        <div class="flex-shrink-0">
                                            ${!isUnlocked
                                                ? `<span class="lobey-pill text-warning">Plan Locked</span>`
                                                : mod.has_secrets
                                                    ? `<span class="lobey-pill text-success d-inline-flex align-items-center gap-1">${renderIcon('lock', { size: 11 })}<span>Vaulted</span></span>`
                                                    : mod.is_installed
                                                        ? `<span class="lobey-pill text-white">Active</span>`
                                                        : `<span class="lobey-pill text-subtle-ink">Inactive</span>`}
                                        </div>
                                    </div>

                                    <p class="small text-muted-ink mb-3" style="line-height:1.55;">
                                        ${escapeHtml(mod.short_tagline || mod.description || '')}
                                    </p>

                                    <div class="d-flex flex-wrap gap-2 mb-3">
                                        <span class="lobey-pill text-subtle-ink font-mono-subtle" style="font-size:0.7rem;">
                                            ${fields.length} field${fields.length === 1 ? '' : 's'}
                                        </span>
                                        ${secretCount > 0 ? `
                                            <span class="lobey-pill text-subtle-ink font-mono-subtle" style="font-size:0.7rem;">
                                                ${secretCount} secret key${secretCount === 1 ? '' : 's'}
                                            </span>
                                        ` : ''}
                                        ${publicSetCount > 0 ? `
                                            <span class="lobey-pill text-white font-mono-subtle" style="font-size:0.7rem;">
                                                ${publicSetCount} configured
                                            </span>
                                        ` : ''}
                                    </div>
                                </div>

                                <div class="pt-3 border-top border-secondary border-opacity-10">
                                    ${!isUnlocked ? `
                                        <button type="button" class="btn btn-primary-minimal btn-sm w-100 py-2 cred-upgrade-btn d-inline-flex align-items-center justify-content-center gap-2">
                                            ${renderIcon('sparkles', { size: 14 })}
                                            <span>Upgrade to ${escapeHtml(planTitle)} to Unlock</span>
                                        </button>
                                    ` : `
                                        <button type="button" class="btn btn-ghost-minimal btn-sm w-100 py-2 open-vault-drawer-btn d-inline-flex align-items-center justify-content-center gap-2" data-slug="${escapeHtml(mod.slug)}">
                                            ${renderIcon('key', { size: 14 })}
                                            <span>${mod.has_secrets || mod.is_installed ? 'Manage Vault & Settings' : 'Connect Integration'}</span>
                                        </button>
                                    `}
                                </div>
                            </div>
                        </div>
                    `;
                }).join('') || `
                    <div class="col-12">
                        <div class="surface-card p-5 text-center small text-muted-ink">
                            No configurable modules found in the catalog yet.
                        </div>
                    </div>
                `}
            </div>
        `;

        mountEl.querySelectorAll('.cred-upgrade-btn').forEach((btn) => {
            btn.addEventListener('click', () => onSwitchTab?.('plan'));
        });

        mountEl.querySelectorAll('.open-vault-drawer-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                const mod = configurableMods.find((m) => m.slug === btn.dataset.slug);
                if (mod) openVaultDrawer(mod);
            });
        });
    }

    drawVault();
}

// ============================================================================
// 3. GENERAL INSTITUTIONAL CONFIG & SNAPSHOT INSPECTOR DRAWER
// ============================================================================
export function renderGeneralSystemConfig(mountEl, tenant, { refreshTenantCache, onTenantUpdated } = {}) {
    const gen = Object.assign({
        timezone: 'Africa/Lagos',
        default_currency: 'NGN',
        receipt_prefix: 'RCT',
        attendance_cutoff_time: '08:30',
        auto_sync_interval_sec: 45,
        require_pin_on_idle: false,
        support_email: tenant.document_branding?.email || '',
        support_phone: tenant.document_branding?.phone || ''
    }, tenant.general_config || {});

    const curricula = Array.isArray(tenant.available_curricula) ? tenant.available_curricula : [];
    const currentPresetId = tenant.curriculum?.preset_id || '';

    function buildConfigSnapshot() {
        const installedMods = (tenant.modules || []).map((m) => ({
            slug: m.module_slug,
            name: m.name,
            category: m.category,
            public_settings: m.public_settings || {},
            credentials_vaulted: Boolean(m.has_secrets)
        }));
        return {
            exported_at: new Date().toISOString(),
            institution: {
                id: tenant.id,
                school_name: tenant.school_name,
                subdomain: tenant.subdomain,
                plan: tenant.plan?.slug || 'starter',
                billing_cycle: tenant.plan?.billing_cycle || 'termly'
            },
            general_config: gen,
            curriculum: {
                code: tenant.curriculum?.code,
                name: tenant.curriculum?.name,
                calendar: tenant.curriculum?.calendar,
                assessment_weights: tenant.curriculum?.assessments,
                grading_matrix: tenant.curriculum?.grading
            },
            academic_structure: {
                sections_count: (tenant.academic_structure?.sections || []).length,
                promotion_rules_count: (tenant.academic_structure?.promotion_matrix || []).length
            },
            integrations_vault: installedMods,
            branding_configured: Boolean(tenant.document_branding?.logo_data_url || tenant.document_branding?.motto),
            website_published: Boolean(tenant.website_config?.is_published)
        };
    }

    const snapshotJson = JSON.stringify(buildConfigSnapshot(), null, 2);

    function openSnapshotDrawer() {
        openSlideOver({
            title: 'Workspace Config Snapshot',
            subtitle: 'Sanitized live configuration JSON (AES-256 secrets redacted)',
            kicker: 'SYSTEM DIAGNOSTICS',
            icon: 'file-text',
            badge: `${(tenant.modules || []).length} modules`,
            size: 'lg',
            expandable: true,
            menuItems: [
                {
                    label: 'Copy Snapshot JSON',
                    icon: 'copy',
                    onSelect: () => {
                        navigator.clipboard?.writeText(snapshotJson);
                        toast.success('Copied', 'Config snapshot copied to clipboard.');
                    }
                },
                {
                    label: 'Download JSON File',
                    icon: 'download',
                    onSelect: () => {
                        const blob = new Blob([snapshotJson], { type: 'application/json' });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement('a');
                        a.href = url;
                        a.download = `config-snapshot-${(tenant.slug || 'tenant')}.json`;
                        a.click();
                        URL.revokeObjectURL(url);
                        toast.success('Downloaded', 'Config snapshot downloaded.');
                    }
                }
            ],
            bodyHtml: `
                <pre class="surface-inset p-3 font-mono-subtle text-muted-ink mb-0" style="font-size:0.75rem; max-height: 70vh; overflow: auto; white-space: pre-wrap;">${escapeHtml(snapshotJson)}</pre>
            `,
            footerHtml: `
                <button type="button" id="drawer-copy-json-btn" class="btn btn-ghost-minimal btn-sm px-3 d-inline-flex align-items-center gap-1">
                    ${renderIcon('copy', { size: 13 })}<span>Copy JSON</span>
                </button>
                <button type="button" id="drawer-dl-json-btn" class="btn btn-primary-minimal btn-sm px-3 d-inline-flex align-items-center gap-1">
                    ${renderIcon('download', { size: 13 })}<span>Download File</span>
                </button>
            `,
            onMount: ({ el }) => {
                el.querySelector('#drawer-copy-json-btn')?.addEventListener('click', async () => {
                    try {
                        await navigator.clipboard.writeText(snapshotJson);
                        toast.success('Config copied', 'Sanitized configuration JSON copied to clipboard.');
                    } catch {
                        toast.warning('Copy unavailable', 'Use Download File instead.');
                    }
                });
                el.querySelector('#drawer-dl-json-btn')?.addEventListener('click', () => {
                    const blob = new Blob([snapshotJson], { type: 'application/json' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `${tenant.subdomain || 'school'}-lobey-config.json`;
                    a.click();
                    URL.revokeObjectURL(url);
                    toast.success('Snapshot downloaded', a.download);
                });
            }
        });
    }

    mountEl.innerHTML = `
        <form id="general-config-form">
            <div class="row g-4">
                <!-- Identity & Curriculum -->
                <div class="col-lg-7">
                    <div class="surface-card p-4 h-100">
                        <div class="d-flex align-items-center gap-2 mb-1">
                            <span class="text-muted-ink">${renderIcon('school', { size: 16 })}</span>
                            <h2 class="h6 fw-semibold text-white mb-0">Institution Identity &amp; Curriculum</h2>
                        </div>
                        <p class="small text-muted-ink mb-3">Core school profile, isolated subdomain, and base curriculum framework.</p>

                        <div class="mb-3">
                            <label class="lobey-label">School / Institution Name</label>
                            <input name="school_name" required value="${escapeHtml(tenant.school_name || '')}" class="form-control form-control-sm lobey-input" />
                        </div>

                        <div class="mb-3">
                            <label class="lobey-label">Workspace Origin URL</label>
                            <div class="input-group input-group-sm">
                                <input type="text" readonly value="${escapeHtml(window.location.origin)}" class="form-control lobey-input font-mono-subtle text-muted-ink" />
                                <button type="button" id="copy-origin-btn" class="btn btn-ghost-minimal px-2 d-inline-flex align-items-center justify-content-center" data-tooltip="Copy Workspace Origin URL" aria-label="Copy workspace origin URL">
                                    ${renderIcon('copy', { size: 14 })}
                                </button>
                            </div>
                        </div>

                        ${curricula.length > 0 ? `
                            <div class="mb-3">
                                <label class="lobey-label">Base Curriculum Preset</label>
                                <select name="curriculum_preset_id" class="form-select form-select-sm lobey-input">
                                    ${curricula.map((c) => `
                                        <option value="${escapeHtml(c.id)}" ${c.id === currentPresetId || c.code === tenant.curriculum?.code ? 'selected' : ''}>
                                            ${escapeHtml(c.name)} (${escapeHtml(c.code)})
                                        </option>
                                    `).join('')}
                                </select>
                                <div class="text-subtle-ink mt-1" style="font-size:0.72rem;">Custom assessment weights &amp; grading matrix overrides are preserved unless explicitly reset.</div>
                            </div>
                        ` : ''}

                        <div class="row g-2">
                            <div class="col-sm-6">
                                <label class="lobey-label">Support Email</label>
                                <input type="email" name="support_email" value="${escapeHtml(gen.support_email)}" placeholder="registry@school.edu" class="form-control form-control-sm lobey-input" />
                            </div>
                            <div class="col-sm-6">
                                <label class="lobey-label">Support Phone</label>
                                <input name="support_phone" value="${escapeHtml(gen.support_phone)}" placeholder="+234..." class="form-control form-control-sm lobey-input" />
                            </div>
                        </div>
                    </div>
                </div>

                <!-- Regional, Sync & Terminal Security -->
                <div class="col-lg-5 d-flex flex-column gap-4">
                    <div class="surface-card p-4">
                        <div class="d-flex align-items-center gap-2 mb-1">
                            <span class="text-muted-ink">${renderIcon('globe', { size: 16 })}</span>
                            <h2 class="h6 fw-semibold text-white mb-0">Regional, Ledger &amp; Sync Defaults</h2>
                        </div>
                        <p class="small text-muted-ink mb-3">Currency formatting, receipt numbering, attendance cutoff &amp; terminal idle lock.</p>

                        <div class="row g-2 mb-2">
                            <div class="col-6">
                                <label class="lobey-label">Default Currency</label>
                                <select name="default_currency" class="form-select form-select-sm lobey-input font-mono-subtle">
                                    ${['NGN', 'USD', 'GBP', 'EUR', 'GHS', 'KES', 'ZAR', 'CAD'].map((cur) => `
                                        <option value="${cur}" ${gen.default_currency === cur ? 'selected' : ''}>${cur}</option>
                                    `).join('')}
                                </select>
                            </div>
                            <div class="col-6">
                                <label class="lobey-label">Receipt Prefix</label>
                                <input name="receipt_prefix" value="${escapeHtml(gen.receipt_prefix)}" placeholder="RCT" class="form-control form-control-sm lobey-input font-mono-subtle" />
                            </div>
                        </div>

                        <div class="row g-2 mb-2">
                            <div class="col-6">
                                <label class="lobey-label">Timezone</label>
                                <select name="timezone" class="form-select form-select-sm lobey-input">
                                    ${['Africa/Lagos', 'Africa/Accra', 'Africa/Nairobi', 'Africa/Johannesburg', 'Europe/London', 'America/New_York', 'UTC'].map((tz) => `
                                        <option value="${tz}" ${gen.timezone === tz ? 'selected' : ''}>${tz}</option>
                                    `).join('')}
                                </select>
                            </div>
                            <div class="col-6">
                                <label class="lobey-label">Late Cutoff</label>
                                <input type="time" name="attendance_cutoff_time" value="${escapeHtml(gen.attendance_cutoff_time)}" class="form-control form-control-sm lobey-input font-mono-subtle" />
                            </div>
                        </div>

                        <div class="row g-2 align-items-center mb-3">
                            <div class="col-6">
                                <label class="lobey-label">Auto-Sync (sec)</label>
                                <input type="number" min="15" max="600" name="auto_sync_interval_sec" value="${Number(gen.auto_sync_interval_sec)}" class="form-control form-control-sm lobey-input font-mono-subtle" />
                            </div>
                            <div class="col-6 pt-3">
                                <div class="form-check form-switch mb-0">
                                    <input class="form-check-input" type="checkbox" role="switch" id="gen-pin-idle" name="require_pin_on_idle" ${gen.require_pin_on_idle ? 'checked' : ''} />
                                    <label class="form-check-label small text-white" for="gen-pin-idle">Idle PIN lock</label>
                                </div>
                            </div>
                        </div>

                        <button type="submit" id="save-general-btn" class="btn btn-primary-minimal btn-sm w-100 py-2 d-inline-flex align-items-center justify-content-center gap-2">
                            ${renderIcon('cloud', { size: 14 })}
                            <span>Save General Configuration</span>
                        </button>
                    </div>

                    <!-- Compact Config Diagnostics & Snapshot Drawer Trigger -->
                    <div class="surface-card lp-liquid-glass p-4">
                        <div class="d-flex justify-content-between align-items-center gap-2 mb-2">
                            <div>
                                <h3 class="h6 fw-semibold text-white mb-0">Config Snapshot &amp; Export</h3>
                                <div class="small text-subtle-ink">Inspect sanitized live JSON or download backup</div>
                            </div>
                            <button type="button" id="open-cfg-snapshot-btn" class="lobey-icon-btn" data-tooltip="Inspect &amp; Export Config JSON" aria-label="Inspect config snapshot JSON">
                                ${renderIcon('file-text', { size: 15 })}
                            </button>
                        </div>
                        <div class="d-flex flex-wrap gap-2 small">
                            <span class="lobey-pill text-white">${(tenant.modules || []).length} modules</span>
                            <span class="lobey-pill text-subtle-ink">${(tenant.academic_structure?.sections || []).length} sections</span>
                            <span class="lobey-pill text-subtle-ink">${tenant.website_config?.is_published ? 'Website Live' : 'Website Draft'}</span>
                        </div>
                    </div>

                    <!-- NDPA / GDPR Data Controller Portability & Streaming Exports Card -->
                    <div class="surface-card lp-liquid-glass p-4 mt-3">
                        <div class="d-flex justify-content-between align-items-center gap-2 mb-2">
                            <div>
                                <div class="d-flex align-items-center gap-2">
                                    <h3 class="h6 fw-semibold text-white mb-0">Data Controller Portability (NDPA / GDPR)</h3>
                                    <span class="badge bg-success bg-opacity-25 text-success small font-mono-subtle" style="font-size:0.7rem;">NDPA \u00a738 / GDPR Art 20</span>
                                </div>
                                <div class="small text-subtle-ink mt-1">Download machine-readable institutional records instantly at zero cost with near-0MB memory streaming.</div>
                            </div>
                            <button type="button" id="open-portability-drawer-btn" class="btn btn-primary-minimal btn-sm py-1 px-3 d-inline-flex align-items-center gap-1">
                                ${renderIcon('download', { size: 13 })}
                                <span>Export Workspace Data</span>
                            </button>
                        </div>

                        <div class="row g-2 mt-2">
                            <div class="col-12 col-md-4">
                                <button type="button" class="btn btn-ghost-minimal btn-sm w-100 text-start d-flex align-items-center justify-content-between py-2 px-3 dt-stream-btn" data-stream="students">
                                    <div class="text-truncate">
                                        <div class="text-white small fw-semibold text-truncate"><i class="fa-solid fa-users me-2 text-info"></i>Students &amp; Contacts</div>
                                        <div class="text-subtle-ink" style="font-size:0.72rem;">Active, withdrawn &amp; guardians</div>
                                    </div>
                                    ${renderIcon('download', { size: 13 })}
                                </button>
                            </div>
                            <div class="col-12 col-md-4">
                                <button type="button" class="btn btn-ghost-minimal btn-sm w-100 text-start d-flex align-items-center justify-content-between py-2 px-3 dt-stream-btn" data-stream="broadsheet">
                                    <div class="text-truncate">
                                        <div class="text-white small fw-semibold text-truncate"><i class="fa-solid fa-graduation-cap me-2 text-warning"></i>Academic Broadsheet</div>
                                        <div class="text-subtle-ink" style="font-size:0.72rem;">Flattened CA1, CA2 &amp; Exam</div>
                                    </div>
                                    ${renderIcon('download', { size: 13 })}
                                </button>
                            </div>
                            <div class="col-12 col-md-4">
                                <button type="button" class="btn btn-ghost-minimal btn-sm w-100 text-start d-flex align-items-center justify-content-between py-2 px-3 dt-stream-btn" data-stream="bursary">
                                    <div class="text-truncate">
                                        <div class="text-white small fw-semibold text-truncate"><i class="fa-solid fa-receipt me-2 text-success"></i>Financial Audit Trail</div>
                                        <div class="text-subtle-ink" style="font-size:0.72rem;">Immutable ledger with ISO dates</div>
                                    </div>
                                    ${renderIcon('download', { size: 13 })}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </form>
    `;

    mountEl.querySelector('#copy-origin-btn')?.addEventListener('click', async () => {
        try {
            await navigator.clipboard.writeText(window.location.origin);
            toast.success('Copied', window.location.origin);
        } catch {
            toast.info('Workspace URL', window.location.origin);
        }
    });

    mountEl.querySelector('#open-cfg-snapshot-btn')?.addEventListener('click', openSnapshotDrawer);
    mountEl.querySelector('#open-portability-drawer-btn')?.addEventListener('click', () => openDataPortabilitySlideOver(tenant));

    mountEl.querySelectorAll('.dt-stream-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const streamType = btn.dataset.stream;
            await triggerStreamDownload(streamType, btn);
        });
    });

    mountEl.querySelector('#general-config-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = mountEl.querySelector('#save-general-btn');
        const fd = new FormData(e.target);

        const payload = {
            school_name: String(fd.get('school_name') || '').trim(),
            curriculum_preset_id: String(fd.get('curriculum_preset_id') || '').trim() || undefined,
            general_config: {
                default_currency: String(fd.get('default_currency') || 'NGN'),
                receipt_prefix: String(fd.get('receipt_prefix') || 'RCT').trim(),
                timezone: String(fd.get('timezone') || 'Africa/Lagos'),
                attendance_cutoff_time: String(fd.get('attendance_cutoff_time') || '08:30'),
                support_email: String(fd.get('support_email') || '').trim(),
                support_phone: String(fd.get('support_phone') || '').trim(),
                auto_sync_interval_sec: Number(fd.get('auto_sync_interval_sec') || 45),
                require_pin_on_idle: mountEl.querySelector('#gen-pin-idle')?.checked || false
            }
        };

        setButtonLoading(btn, true, 'Saving...');
        try {
            const res = await fetch('/api/v1/settings/save', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Could not save general settings.');
            await refreshTenantCache(tenant);
            onTenantUpdated?.(tenant);
            toast.success('General configuration saved', 'Workspace identity and operational defaults updated.');
            renderGeneralSystemConfig(mountEl, tenant, { refreshTenantCache, onTenantUpdated });
        } catch (err) {
            toast.error('Save failed', err.message);
            setButtonLoading(btn, false);
        }
    });
}

/**
 * Trigger streaming CSV download via /api/v1/data/export/stream.
 */
export async function triggerStreamDownload(streamType, btnEl = null) {
    if (btnEl) setButtonLoading(btnEl, true, 'Streaming...');
    try {
        const res = await fetch(`/api/v1/data/export/stream?type=${encodeURIComponent(streamType)}`);
        if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            throw new Error(err.error || `Export failed (HTTP ${res.status}).`);
        }
        const blob = await res.blob();
        const disp = res.headers.get('Content-Disposition') || '';
        const match = disp.match(/filename="?([^"]+)"?/i);
        const filename = match ? match[1] : `${streamType}_export.csv`;

        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        toast.success('Download complete', `${filename} saved successfully.`);
    } catch (e) {
        toast.error('Export failed', e.message);
    } finally {
        if (btnEl) setButtonLoading(btnEl, false);
    }
}

/**
 * Self-Service Data Portability SlideOver (NDPA / GDPR compliance).
 */
export function openDataPortabilitySlideOver(tenant) {
    const sub = tenant.subdomain || 'school';
    openSlideOver({
        title: 'Export Workspace Data',
        subtitle: 'NDPA 2023 \u00a738 & GDPR Art 20 Data Controller Portability',
        kicker: 'STATUTORY COMPLIANCE',
        icon: 'download',
        badge: 'Zero-Cost Portability',
        size: 'lg',
        bodyHtml: `
            <div class="mb-4">
                <div class="surface-inset p-3 mb-3 border-success border-opacity-25">
                    <div class="d-flex align-items-center gap-2 text-success small fw-semibold mb-1">
                        <i class="fa-solid fa-scale-balanced"></i>
                        <span>Legal Data Controller Rights (NDPA / GDPR)</span>
                    </div>
                    <div class="text-subtle-ink small" style="font-size:0.8rem; line-height:1.4;">
                        Under Section 38 of the <strong>Nigeria Data Protection Act (NDPA) 2023</strong> and <strong>GDPR Article 20</strong>, this educational institution is the sole Data Controller. You hold unfettered, zero-cost rights to export and transfer your complete institutional records anytime in open, machine-readable formats.
                    </div>
                </div>

                <h4 class="h6 fw-semibold text-white mb-2">High-Performance Streaming CSV Exports</h4>
                <p class="text-subtle-ink small mb-3">Streamed directly from your MySQL database (<code>php://output</code>) with near-0MB server memory footprint. Safe for large schools.</p>

                <div class="d-flex flex-column gap-3 mb-4">
                    <!-- Option 1: Student Directory & Contacts -->
                    <div class="surface-card p-3 d-flex flex-column justify-content-between">
                        <div class="d-flex justify-content-between align-items-start gap-2 mb-2">
                            <div>
                                <div class="text-white fw-semibold small"><i class="fa-solid fa-users me-2 text-info"></i>Student Directory &amp; Contacts</div>
                                <div class="text-subtle-ink small" style="font-size:0.75rem;">All active, graduated, and withdrawn students, class arms, sections, and guardian telephone numbers.</div>
                            </div>
                            <span class="badge bg-secondary small">CSV</span>
                        </div>
                        <button type="button" class="btn btn-primary-minimal btn-sm w-100 dt-modal-stream" data-target="students">
                            <i class="fa-solid fa-download me-1"></i> Download Student Directory (CSV)
                        </button>
                    </div>

                    <!-- Option 2: Academic Broadsheet -->
                    <div class="surface-card p-3 d-flex flex-column justify-content-between">
                        <div class="d-flex justify-content-between align-items-start gap-2 mb-2">
                            <div>
                                <div class="text-white fw-semibold small"><i class="fa-solid fa-graduation-cap me-2 text-warning"></i>Academic Continuous Assessment Broadsheet</div>
                                <div class="text-subtle-ink small" style="font-size:0.75rem;">Pivots continuous assessment scores JSON into flattened columns (Student, Subject, CA1, CA2, CA3, Exam, Total Score, Grade, Remark).</div>
                            </div>
                            <span class="badge bg-secondary small">CSV</span>
                        </div>
                        <button type="button" class="btn btn-primary-minimal btn-sm w-100 dt-modal-stream" data-target="broadsheet">
                            <i class="fa-solid fa-download me-1"></i> Download Academic Broadsheet (CSV)
                        </button>
                    </div>

                    <!-- Option 3: Financial Audit Trail -->
                    <div class="surface-card p-3 d-flex flex-column justify-content-between">
                        <div class="d-flex justify-content-between align-items-start gap-2 mb-2">
                            <div>
                                <div class="text-white fw-semibold small"><i class="fa-solid fa-receipt me-2 text-success"></i>Financial Audit Trail (Bursary Ledger)</div>
                                <div class="text-subtle-ink small" style="font-size:0.75rem;">Immutable bursary ledger entries with receipt numbers, amounts, channels, and Unix millisecond timestamps converted to ISO-8601 dates for Excel / Google Sheets.</div>
                            </div>
                            <span class="badge bg-secondary small">CSV</span>
                        </div>
                        <button type="button" class="btn btn-primary-minimal btn-sm w-100 dt-modal-stream" data-target="bursary">
                            <i class="fa-solid fa-download me-1"></i> Download Financial Audit Trail (CSV)
                        </button>
                    </div>
                </div>

                <h4 class="h6 fw-semibold text-white mb-2">Authoritative Workspace Archives</h4>
                <p class="text-subtle-ink small mb-3">Download complete snapshots containing all database tables (password hashes and API secrets are automatically stripped).</p>

                <div class="row g-2">
                    <div class="col-4">
                        <button type="button" class="btn btn-ghost-minimal btn-sm w-100 dt-modal-archive py-2" data-fmt="csv_zip">
                            <i class="fa-solid fa-file-zipper me-1 text-info"></i> CSV Bundle (.zip)
                        </button>
                    </div>
                    <div class="col-4">
                        <button type="button" class="btn btn-ghost-minimal btn-sm w-100 dt-modal-archive py-2" data-fmt="json">
                            <i class="fa-solid fa-code me-1 text-success"></i> JSON Archive
                        </button>
                    </div>
                    <div class="col-4">
                        <button type="button" class="btn btn-ghost-minimal btn-sm w-100 dt-modal-archive py-2" data-fmt="sql">
                            <i class="fa-solid fa-server me-1 text-warning"></i> SQL Dump
                        </button>
                    </div>
                </div>
            </div>
        `,
        footerHtml: `
            <div class="d-flex justify-content-between align-items-center w-100 small text-subtle-ink">
                <span>All exports logged in data export audit trail</span>
                <button type="button" class="btn btn-ghost-minimal btn-sm" data-drawer-close>Close</button>
            </div>
        `,
        onMount: ({ el }) => {
            el.querySelectorAll('.dt-modal-stream').forEach((btn) => {
                btn.addEventListener('click', async () => {
                    const target = btn.dataset.target;
                    await triggerStreamDownload(target, btn);
                });
            });

            el.querySelectorAll('.dt-modal-archive').forEach((btn) => {
                btn.addEventListener('click', async () => {
                    const fmt = btn.dataset.fmt;
                    setButtonLoading(btn, true, 'Generating...');
                    try {
                        const res = await fetch(`/api/v1/data/export?format=${encodeURIComponent(fmt)}`);
                        if (!res.ok) {
                            const err = await res.json().catch(() => ({}));
                            throw new Error(err.error || 'Archive export failed.');
                        }
                        const blob = await res.blob();
                        const disp = res.headers.get('Content-Disposition') || '';
                        const match = disp.match(/filename="?([^"]+)"?/i);
                        const filename = match ? match[1] : `${sub}_backup.${fmt}`;

                        const a = document.createElement('a');
                        a.href = URL.createObjectURL(blob);
                        a.download = filename;
                        document.body.appendChild(a);
                        a.click();
                        a.remove();
                        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
                        toast.success('Download ready', filename);
                    } catch (e) {
                        toast.error('Download failed', e.message);
                    } finally {
                        setButtonLoading(btn, false);
                    }
                });
            });
        }
    });
}
