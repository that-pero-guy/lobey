import { db, getMeta, setMeta } from '../db.js';
import { enqueueMutation } from '../sync.js';
import {
    escapeHtml,
    renderEmptyState,
    setButtonLoading,
    setFieldError,
    clearFieldError,
    renderCollapsibleSection,
    bindCollapsibleSections
} from '../ui/components.js';
import { toast, confirmDialog } from '../ui/notifications.js';

const STRUCTURE_META_KEY = (tenantId) => `academic_structure_${tenantId}`;

function deriveShortCode(name, fallbackIdx = 1) {
    const words = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (words.length >= 2) {
        return words.map((w) => w[0]).join('').toUpperCase().slice(0, 4);
    }
    if (words.length === 1) {
        return words[0].slice(0, 3).toUpperCase();
    }
    return `SEC${fallbackIdx}`;
}

/**
 * Derive default sections from the active curriculum preset's level_hierarchy
 */
export function buildDefaultSectionsFromCurriculum(tenant) {
    const stages = tenant.curriculum?.levels?.stages || [];
    if (stages.length === 0) {
        return [
            { id: 'sec-primary', code: 'PRI', name: 'Primary', head_name: '', pass_threshold: 45, min_subjects: 5, levels: ['Primary 1', 'Primary 2', 'Primary 3', 'Primary 4', 'Primary 5', 'Primary 6'] },
            { id: 'sec-junior', code: 'JSS', name: 'Junior Secondary', head_name: '', pass_threshold: 50, min_subjects: 6, levels: ['JSS 1', 'JSS 2', 'JSS 3'] },
            { id: 'sec-senior', code: 'SSS', name: 'Senior Secondary', head_name: '', pass_threshold: 50, min_subjects: 6, levels: ['SSS 1', 'SSS 2', 'SSS 3'] }
        ];
    }
    return stages.map((st, idx) => ({
        id: `sec-${idx + 1}-${deriveShortCode(st.stage, idx + 1).toLowerCase()}`,
        code: deriveShortCode(st.stage, idx + 1),
        name: st.stage,
        head_name: '',
        pass_threshold: idx === 0 ? 45 : 50,
        min_subjects: 5,
        levels: Array.isArray(st.classes) ? [...st.classes] : []
    }));
}

/**
 * Resolve effective sections (preferring local IndexedDB -> server tenant.academic_structure -> curriculum defaults)
 */
export async function loadAcademicStructure(tenant) {
    const local = await getMeta(STRUCTURE_META_KEY(tenant.id), null);
    const server = tenant.academic_structure || {};

    const sections = (Array.isArray(local?.sections) && local.sections.length > 0)
        ? local.sections
        : ((Array.isArray(server.sections) && server.sections.length > 0)
            ? server.sections
            : buildDefaultSectionsFromCurriculum(tenant));

    const promotion_matrix = (Array.isArray(local?.promotion_matrix) && local.promotion_matrix.length > 0)
        ? local.promotion_matrix
        : (Array.isArray(server.promotion_matrix) ? server.promotion_matrix : []);

    return { sections, promotion_matrix };
}

/**
 * Find which section a class arm belongs to (matching level name or stage_name)
 */
export function resolveSectionForArm(arm, sections) {
    if (!arm) return null;
    for (const sec of sections) {
        if ((sec.levels || []).some((l) => l.toLowerCase() === String(arm.level_name || '').toLowerCase())) {
            return sec;
        }
    }
    for (const sec of sections) {
        if (sec.name.toLowerCase() === String(arm.stage_name || '').toLowerCase()) {
            return sec;
        }
    }
    return sections[0] || null;
}

/**
 * Auto-generate sequential promotion mappings across ordered sections and class arms
 * e.g., Primary 6 A -> JSS 1 A (cross-section), JSS 1 A -> JSS 2 A, SSS 3 A -> graduate
 */
export function autoBuildPromotionMatrix(sections, classArms) {
    const orderedLevels = sections.flatMap((sec) =>
        (sec.levels || []).map((lvl) => ({ level: lvl, section: sec }))
    );

    const levelRank = new Map();
    orderedLevels.forEach((item, idx) => {
        levelRank.set(item.level.toLowerCase(), idx);
    });

    const sortedArms = [...classArms].sort((a, b) => {
        const ra = levelRank.has(a.level_name.toLowerCase()) ? levelRank.get(a.level_name.toLowerCase()) : 999;
        const rb = levelRank.has(b.level_name.toLowerCase()) ? levelRank.get(b.level_name.toLowerCase()) : 999;
        if (ra !== rb) return ra - rb;
        return `${a.level_name} ${a.arm_label}`.localeCompare(`${b.level_name} ${b.arm_label}`);
    });

    return sortedArms.map((arm) => {
        const sec = resolveSectionForArm(arm, sections);
        const curRank = levelRank.get(arm.level_name.toLowerCase());
        let action = 'graduate';
        let targetArmId = '';

        if (typeof curRank === 'number' && curRank < orderedLevels.length - 1) {
            const nextLevelName = orderedLevels[curRank + 1].level;
            // Prefer same arm_label in next level, otherwise first arm in next level
            const sameLabelMatch = sortedArms.find(
                (cand) => cand.level_name.toLowerCase() === nextLevelName.toLowerCase() &&
                          cand.arm_label.toLowerCase() === arm.arm_label.toLowerCase()
            );
            const anyMatch = sortedArms.find(
                (cand) => cand.level_name.toLowerCase() === nextLevelName.toLowerCase()
            );
            const target = sameLabelMatch || anyMatch;
            if (target) {
                action = 'promote';
                targetArmId = target.id;
            } else {
                // Next level exists in section order, but class arm isn't created yet
                action = 'hold';
                targetArmId = '';
            }
        }

        return {
            source_arm_id: arm.id,
            action, // 'promote' | 'graduate' | 'hold'
            target_arm_id: targetArmId,
            min_average: Number(sec?.pass_threshold ?? 50),
            fallback_action: 'repeat' // 'repeat' | 'manual_review'
        };
    });
}

/**
 * ============================================================================
 * Sections & Promotion Mapping Matrix Config View (/sections)
 * ============================================================================
 */
export async function mountSectionsPromotionView({ mountEl, tenant, operator, navigateTo, onStructureUpdated, initialTab = 'matrix' }) {
    const [rawArms, rawStudents, rawAssessments] = await Promise.all([
        db.class_arms.where('tenant_id').equals(tenant.id).toArray(),
        db.students.where('tenant_id').equals(tenant.id).toArray(),
        db.assessments.where('tenant_id').equals(tenant.id).toArray()
    ]);

    const classArms = rawArms.filter((a) => !a.is_deleted);
    const students = rawStudents.filter((s) => !s.is_deleted && (s.status || 'active') === 'active');
    const assessments = rawAssessments.filter((a) => !a.is_deleted);

    const loaded = await loadAcademicStructure(tenant);
    let sections = structuredClone(loaded.sections);
    let matrix = structuredClone(loaded.promotion_matrix);

    // Ensure every active class arm has a matrix row
    function syncMatrixWithArms() {
        const autoSuggested = autoBuildPromotionMatrix(sections, classArms);
        const existingBySource = new Map(matrix.map((m) => [m.source_arm_id, m]));
        matrix = autoSuggested.map((suggested) => {
            const prev = existingBySource.get(suggested.source_arm_id);
            if (!prev) return suggested;
            // Verify target still exists if promoting
            const targetStillValid = !prev.target_arm_id || classArms.some((a) => a.id === prev.target_arm_id);
            return {
                ...suggested,
                ...prev,
                target_arm_id: targetStillValid ? prev.target_arm_id : ''
            };
        });
    }

    syncMatrixWithArms();

    let activeTab = initialTab === 'sections' ? 'sections' : 'matrix'; // 'matrix' | 'sections'
    let hasUnsavedChanges = false;
    let dryRunPreview = null;

    async function persistStructure(saveBtn = null) {
        if (saveBtn) setButtonLoading(saveBtn, true, 'Saving configuration...');
        const payload = { sections, promotion_matrix: matrix };

        try {
            // 1. Atomic local persistence in IndexedDB
            await setMeta(STRUCTURE_META_KEY(tenant.id), payload);
            tenant.academic_structure = payload;
            const cachedRec = await db.tenants.get(tenant.id);
            if (cachedRec) {
                await db.tenants.put({ ...cachedRec, academic_structure: payload });
            }

            // 2. Persist to server if online
            if (navigator.onLine) {
                const res = await fetch('/api/v1/settings/save', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        sections_config: sections,
                        promotion_matrix: matrix
                    })
                });
                if (!res.ok) {
                    const err = await res.json().catch(() => ({}));
                    throw new Error(err.error || 'Server could not save academic structure.');
                }
            }

            hasUnsavedChanges = false;
            onStructureUpdated?.(tenant);
            toast.success(
                'Academic structure saved',
                navigator.onLine
                    ? 'Sections and promotion mapping matrix synced across workspace.'
                    : 'Saved locally in IndexedDB (will sync when back online).'
            );
            draw();
        } catch (err) {
            toast.error('Save failed', err.message);
            if (saveBtn) setButtonLoading(saveBtn, false);
        }
    }

    function computeStudentAverages() {
        const totals = new Map();
        for (const a of assessments) {
            const cur = totals.get(a.student_id) || { sum: 0, count: 0 };
            cur.sum += Number(a.total_score) || 0;
            cur.count += 1;
            totals.set(a.student_id, cur);
        }
        const avgs = new Map();
        for (const [sid, data] of totals.entries()) {
            avgs.set(sid, data.count > 0 ? data.sum / data.count : null);
        }
        return avgs;
    }

    function detectCircularLoops() {
        const nextMap = new Map();
        for (const row of matrix) {
            if (row.action === 'promote' && row.target_arm_id) {
                nextMap.set(row.source_arm_id, row.target_arm_id);
            }
        }
        const loops = new Set();
        for (const startId of nextMap.keys()) {
            const visited = new Set([startId]);
            let cur = nextMap.get(startId);
            while (cur) {
                if (visited.has(cur)) {
                    loops.add(startId);
                    break;
                }
                visited.add(cur);
                cur = nextMap.get(cur);
            }
        }
        return loops;
    }

    function draw() {
        const armMap = new Map(classArms.map((a) => [a.id, a]));
        const studentsPerArm = new Map();
        for (const s of students) {
            studentsPerArm.set(s.class_arm_id, (studentsPerArm.get(s.class_arm_id) || 0) + 1);
        }

        const mappedCount = matrix.filter((m) => m.action === 'graduate' || (m.action === 'promote' && m.target_arm_id)).length;
        const graduatingCount = matrix.filter((m) => m.action === 'graduate').length;
        const unmappedCount = matrix.length - mappedCount;
        const circularLoops = detectCircularLoops();

        mountEl.innerHTML = `
            <div class="d-flex justify-content-between align-items-end flex-wrap gap-3 mb-4">
                <div>
                    <p class="text-subtle-ink small mb-1">Academic Progression &amp; Hierarchy</p>
                    <h1 class="font-editorial display-6 text-white mb-0">Sections &amp; Promotion Matrix</h1>
                </div>
                <div class="d-flex flex-wrap gap-2">
                    <button type="button" id="sp-automap-btn" class="btn btn-ghost-minimal btn-sm px-3 py-2" ${classArms.length === 0 ? 'disabled' : ''}>
                        <i class="fa-solid fa-wand-magic-sparkles me-1" aria-hidden="true"></i>Auto-Map Sequentially
                    </button>
                    <button type="button" id="sp-save-btn" class="btn btn-primary-minimal btn-sm px-4 py-2">
                        <i class="fa-solid fa-floppy-disk me-1" aria-hidden="true"></i>${hasUnsavedChanges ? 'Save Changes *' : 'Save Configuration'}
                    </button>
                </div>
            </div>

            <!-- Executive KPI Strip -->
            <div class="row g-3 mb-4">
                <div class="col-6 col-lg-3">
                    <div class="lobey-kpi-card">
                        <div class="d-flex justify-content-between align-items-center mb-2">
                            <span class="small text-subtle-ink">Academic Sections</span>
                            <span class="lobey-kpi-icon"><i class="fa-solid fa-sitemap"></i></span>
                        </div>
                        <div class="lobey-kpi-value">${sections.length}</div>
                        <div class="small text-muted-ink mt-1">${sections.reduce((s, x) => s + (x.levels?.length || 0), 0)} ordered levels</div>
                    </div>
                </div>
                <div class="col-6 col-lg-3">
                    <div class="lobey-kpi-card">
                        <div class="d-flex justify-content-between align-items-center mb-2">
                            <span class="small text-subtle-ink">Mapped Class Arms</span>
                            <span class="lobey-kpi-icon"><i class="fa-solid fa-diagram-project"></i></span>
                        </div>
                        <div class="lobey-kpi-value">${mappedCount}<span class="fs-5 text-subtle-ink">/${matrix.length}</span></div>
                        <div class="lobey-progress-track mt-2">
                            <div class="lobey-progress-fill is-success" style="width:${matrix.length ? Math.round((mappedCount / matrix.length) * 100) : 0}%;"></div>
                        </div>
                    </div>
                </div>
                <div class="col-6 col-lg-3">
                    <div class="lobey-kpi-card">
                        <div class="d-flex justify-content-between align-items-center mb-2">
                            <span class="small text-subtle-ink">Graduating Arms</span>
                            <span class="lobey-kpi-icon"><i class="fa-solid fa-graduation-cap"></i></span>
                        </div>
                        <div class="lobey-kpi-value">${graduatingCount}</div>
                        <div class="small text-muted-ink mt-1">Transition to Alumni status</div>
                    </div>
                </div>
                <div class="col-6 col-lg-3">
                    <div class="lobey-kpi-card">
                        <div class="d-flex justify-content-between align-items-center mb-2">
                            <span class="small text-subtle-ink">Matrix Health</span>
                            <span class="lobey-kpi-icon"><i class="fa-solid fa-shield-halved"></i></span>
                        </div>
                        <div class="h4 fw-semibold ${circularLoops.size > 0 ? 'text-danger' : (unmappedCount > 0 ? 'text-warning' : 'text-success')} mb-0 mt-1">
                            ${circularLoops.size > 0 ? `${circularLoops.size} Loop Error` : (unmappedCount > 0 ? `${unmappedCount} Unmapped` : 'Ready')}
                        </div>
                        <div class="small text-subtle-ink mt-1">
                            ${circularLoops.size > 0 ? 'Resolve circular promotion targets' : (unmappedCount > 0 ? 'Assign targets or set graduate' : 'All class arms configured')}
                        </div>
                    </div>
                </div>
            </div>

            <!-- Sub-Navigation Tabs -->
            <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 pb-3 mb-4" style="border-bottom: 1px solid var(--lobey-border-subtle);">
                <div class="d-flex gap-2">
                    <button type="button" data-sptab="matrix" class="sp-tab-btn btn btn-sm ${activeTab === 'matrix' ? 'btn-primary-minimal' : 'btn-ghost-minimal'}">
                        <i class="fa-solid fa-arrow-right-arrow-left me-1" aria-hidden="true"></i>Promotion Mapping Matrix
                    </button>
                    <button type="button" data-sptab="sections" class="sp-tab-btn btn btn-sm ${activeTab === 'sections' ? 'btn-primary-minimal' : 'btn-ghost-minimal'}">
                        <i class="fa-solid fa-layer-group me-1" aria-hidden="true"></i>Academic Sections (${sections.length})
                    </button>
                </div>

                ${activeTab === 'matrix' && classArms.length > 0 ? `
                    <button type="button" id="sp-dryrun-btn" class="btn btn-ghost-minimal btn-sm px-3" ${circularLoops.size > 0 ? 'disabled' : ''}>
                        <i class="fa-solid fa-play me-1" aria-hidden="true"></i>Preview End-of-Session Promotion
                    </button>
                ` : ''}
            </div>

            <div id="sp-tab-content"></div>
        `;

        mountEl.querySelectorAll('.sp-tab-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                activeTab = btn.dataset.sptab;
                draw();
            });
        });

        mountEl.querySelector('#sp-save-btn')?.addEventListener('click', (e) => {
            if (circularLoops.size > 0) {
                toast.error('Circular promotion detected', 'Fix any class arm pointing back into a loop before saving.');
                return;
            }
            persistStructure(e.currentTarget);
        });

        mountEl.querySelector('#sp-automap-btn')?.addEventListener('click', () => {
            matrix = autoBuildPromotionMatrix(sections, classArms);
            hasUnsavedChanges = true;
            toast.show({ title: 'Sequential mapping generated', message: 'Review the mapped progression and click Save Configuration.', variant: 'info' });
            draw();
        });

        mountEl.querySelector('#sp-dryrun-btn')?.addEventListener('click', () => {
            const avgs = computeStudentAverages();
            const ruleBySource = new Map(matrix.map((m) => [m.source_arm_id, m]));
            const summary = { promote: [], graduate: [], repeat: [], unmapped: [] };

            for (const stu of students) {
                const rule = ruleBySource.get(stu.class_arm_id);
                if (!rule || rule.action === 'hold') {
                    summary.unmapped.push({ stu, reason: 'Held / Manual review' });
                    continue;
                }
                const avg = avgs.get(stu.id);
                const threshold = Number(rule.min_average) || 0;
                const passed = avg === null || avg >= threshold; // If no scores recorded yet, treat as eligible unless threshold enforced

                if (!passed) {
                    summary.repeat.push({ stu, avg, threshold });
                } else if (rule.action === 'graduate') {
                    summary.graduate.push({ stu, avg });
                } else if (rule.action === 'promote' && rule.target_arm_id) {
                    summary.promote.push({ stu, targetArmId: rule.target_arm_id, avg });
                } else {
                    summary.unmapped.push({ stu, reason: 'No destination arm selected' });
                }
            }
            dryRunPreview = summary;
            draw();
        });

        const contentEl = mountEl.querySelector('#sp-tab-content');

        // ====================================================================
        // TAB 1: PROMOTION MAPPING MATRIX
        // ====================================================================
        if (activeTab === 'matrix') {
            if (classArms.length === 0) {
                contentEl.innerHTML = renderEmptyState({
                    icon: 'fa-solid fa-diagram-project',
                    title: 'No class arms available to map',
                    description: 'Create or seed your school\'s class arms in Academics first, then configure their end-of-session promotion paths here.',
                    ctaLabel: 'Open Academics & Classes',
                    ctaHref: '/academics'
                });
                contentEl.querySelectorAll('[data-spa-link]').forEach((a) => {
                    a.addEventListener('click', (e) => { e.preventDefault(); navigateTo(a.getAttribute('href')); });
                });
                return;
            }

            // Visual section-to-section progression chain
            const flowHtml = sections.map((sec, idx) => {
                const secArmCount = classArms.filter((a) => resolveSectionForArm(a, sections)?.id === sec.id).length;
                const isLast = idx === sections.length - 1;
                return `
                    <div class="promo-node">
                        <div class="d-flex justify-content-between align-items-center gap-2 mb-1">
                            <span class="section-badge-code">${escapeHtml(sec.code)}</span>
                            <span class="small text-subtle-ink">\u2265${sec.pass_threshold}%</span>
                        </div>
                        <div class="small fw-semibold text-white text-truncate">${escapeHtml(sec.name)}</div>
                        <div class="text-subtle-ink" style="font-size:0.72rem;">${secArmCount} arms \u00b7 ${(sec.levels || []).length} levels</div>
                    </div>
                    <span class="promo-arrow" aria-hidden="true"><i class="fa-solid fa-arrow-right"></i></span>
                    ${isLast ? `
                        <div class="promo-node is-terminal">
                            <div class="d-flex justify-content-between align-items-center gap-2 mb-1">
                                <span class="section-badge-code">ALM</span>
                                <i class="fa-solid fa-graduation-cap text-success small" aria-hidden="true"></i>
                            </div>
                            <div class="small fw-semibold text-white">Alumni / Graduated</div>
                            <div class="text-subtle-ink" style="font-size:0.72rem;">Terminal exit</div>
                        </div>
                    ` : ''}
                `;
            }).join('');

            contentEl.innerHTML = `
                <!-- Section Progression Flow & Optional Dry-Run -->
                <div class="lobey-collapsible-stack mb-4">
                    ${renderCollapsibleSection({
                        id: 'sp-sec-pipeline',
                        title: 'Institutional Progression Pipeline',
                        subtitle: `${sections.length} stages \u00b7 Cross-section handoffs highlighted in matrix`,
                        icon: 'layer-group',
                        badgeHtml: `<span class="lobey-pill text-white">${sections.length} sections</span>`,
                        open: true,
                        bodyHtml: `<div class="promo-flow-chain">${flowHtml}</div>`
                    })}

                    ${dryRunPreview ? renderCollapsibleSection({
                        id: 'sp-sec-dryrun',
                        title: 'End-of-Session Promotion Dry-Run Evaluation',
                        subtitle: `Evaluated ${students.length} active students against configured pass mark thresholds`,
                        icon: 'clipboard-check',
                        badgeHtml: `<span class="lobey-pill text-success">${dryRunPreview.promote.length} Promote \u00b7 ${dryRunPreview.graduate.length} Graduate</span>`,
                        open: true,
                        bodyHtml: `
                            <div class="d-flex justify-content-end mb-2">
                                <button type="button" id="sp-close-dryrun" class="btn btn-link p-0 text-subtle-ink small">Dismiss Preview</button>
                            </div>
                            <div class="row g-2 mb-3 small">
                                <div class="col-6 col-md-3">
                                    <div class="surface-inset p-3">
                                        <div class="text-subtle-ink">Will Promote</div>
                                        <div class="h4 fw-semibold text-success mb-0">${dryRunPreview.promote.length}</div>
                                    </div>
                                </div>
                                <div class="col-6 col-md-3">
                                    <div class="surface-inset p-3">
                                        <div class="text-subtle-ink">Will Graduate</div>
                                        <div class="h4 fw-semibold text-white mb-0">${dryRunPreview.graduate.length}</div>
                                    </div>
                                </div>
                                <div class="col-6 col-md-3">
                                    <div class="surface-inset p-3">
                                        <div class="text-subtle-ink">Repeat / Below Pass</div>
                                        <div class="h4 fw-semibold text-warning mb-0">${dryRunPreview.repeat.length}</div>
                                    </div>
                                </div>
                                <div class="col-6 col-md-3">
                                    <div class="surface-inset p-3">
                                        <div class="text-subtle-ink">Held / Unmapped</div>
                                        <div class="h4 fw-semibold text-muted-ink mb-0">${dryRunPreview.unmapped.length}</div>
                                    </div>
                                </div>
                            </div>
                            <button type="button" id="sp-execute-promotion-btn" class="btn btn-primary-minimal btn-sm px-4 py-2" ${(dryRunPreview.promote.length + dryRunPreview.graduate.length) === 0 ? 'disabled' : ''}>
                                Execute Batch Promotion (${dryRunPreview.promote.length + dryRunPreview.graduate.length} students)
                            </button>
                        `
                    }) : ''}
                </div>

                <!-- Interactive Source -> Target Mapping Matrix Table -->
                <div class="surface-card overflow-hidden">
                    <div class="table-responsive">
                        <table class="lobey-table">
                            <thead>
                                <tr>
                                    <th>Source Section &amp; Class Arm</th>
                                    <th>Action</th>
                                    <th>Target Destination Class Arm</th>
                                    <th style="width: 120px;">Min Avg %</th>
                                    <th style="width: 175px;">If Below Pass</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${matrix.map((row, idx) => {
                                    const srcArm = armMap.get(row.source_arm_id);
                                    if (!srcArm) return '';
                                    const srcSec = resolveSectionForArm(srcArm, sections);
                                    const tgtArm = row.target_arm_id ? armMap.get(row.target_arm_id) : null;
                                    const tgtSec = tgtArm ? resolveSectionForArm(tgtArm, sections) : null;
                                    const isCrossSection = Boolean(srcSec && tgtSec && srcSec.id !== tgtSec.id);
                                    const isLoop = circularLoops.has(row.source_arm_id);
                                    const count = studentsPerArm.get(srcArm.id) || 0;

                                    return `
                                        <tr>
                                            <td>
                                                <div class="d-flex align-items-center gap-2">
                                                    <span class="section-badge-code">${escapeHtml(srcSec?.code || 'GEN')}</span>
                                                    <div>
                                                        <div class="fw-medium text-white">${escapeHtml(srcArm.level_name)} ${escapeHtml(srcArm.arm_label)}</div>
                                                        <div class="text-subtle-ink" style="font-size:0.74rem;">${escapeHtml(srcSec?.name || srcArm.stage_name)} \u00b7 ${count} student${count === 1 ? '' : 's'}</div>
                                                    </div>
                                                </div>
                                            </td>
                                            <td>
                                                <select class="form-select form-select-sm lobey-input" data-mx-action="${idx}" style="min-width: 145px;">
                                                    <option value="promote" ${row.action === 'promote' ? 'selected' : ''}>Promote to Next</option>
                                                    <option value="graduate" ${row.action === 'graduate' ? 'selected' : ''}>Graduate (Alumni)</option>
                                                    <option value="hold" ${row.action === 'hold' ? 'selected' : ''}>Hold / Manual</option>
                                                </select>
                                            </td>
                                            <td>
                                                ${row.action === 'promote' ? `
                                                    <div class="d-flex align-items-center gap-2 flex-wrap">
                                                        <select class="form-select form-select-sm lobey-input ${isLoop ? 'is-invalid' : ''}" data-mx-target="${idx}" style="min-width: 185px;">
                                                            <option value="">\u2014 Select destination arm \u2014</option>
                                                            ${classArms
                                                                .filter((cand) => cand.id !== srcArm.id)
                                                                .map((cand) => {
                                                                    const cSec = resolveSectionForArm(cand, sections);
                                                                    return `<option value="${escapeHtml(cand.id)}" ${cand.id === row.target_arm_id ? 'selected' : ''}>${escapeHtml(cand.level_name)} ${escapeHtml(cand.arm_label)} (${escapeHtml(cSec?.code || cand.stage_name)})</option>`;
                                                                }).join('')}
                                                        </select>
                                                        ${isCrossSection ? `<span class="lobey-pill text-white" style="font-size:0.68rem;">Cross-Section</span>` : ''}
                                                        ${isLoop ? `<span class="small text-danger">Circular loop</span>` : ''}
                                                    </div>
                                                ` : row.action === 'graduate' ? `
                                                    <span class="small text-success"><i class="fa-solid fa-graduation-cap me-1" aria-hidden="true"></i>Mark status as Graduated</span>
                                                ` : `
                                                    <span class="small text-subtle-ink">Requires manual placement</span>
                                                `}
                                            </td>
                                            <td>
                                                <input type="number" min="0" max="100" value="${Number(row.min_average) || 0}" data-mx-min="${idx}" class="form-control form-control-sm lobey-input font-mono-subtle text-center" ${row.action === 'hold' ? 'disabled' : ''} />
                                            </td>
                                            <td>
                                                <select class="form-select form-select-sm lobey-input" data-mx-fallback="${idx}" ${row.action === 'hold' ? 'disabled' : ''}>
                                                    <option value="repeat" ${row.fallback_action === 'repeat' ? 'selected' : ''}>Repeat Class</option>
                                                    <option value="manual_review" ${row.fallback_action === 'manual_review' ? 'selected' : ''}>Principal Review</option>
                                                </select>
                                            </td>
                                        </tr>
                                    `;
                                }).join('')}
                            </tbody>
                        </table>
                    </div>
                </div>
            `;

            contentEl.querySelectorAll('[data-mx-action]').forEach((sel) => {
                sel.addEventListener('change', () => {
                    const idx = Number(sel.dataset.mxAction);
                    matrix[idx].action = sel.value;
                    if (sel.value !== 'promote') matrix[idx].target_arm_id = '';
                    hasUnsavedChanges = true;
                    draw();
                });
            });

            contentEl.querySelectorAll('[data-mx-target]').forEach((sel) => {
                sel.addEventListener('change', () => {
                    const idx = Number(sel.dataset.mxTarget);
                    matrix[idx].target_arm_id = sel.value;
                    hasUnsavedChanges = true;
                    draw();
                });
            });

            contentEl.querySelectorAll('[data-mx-min]').forEach((inp) => {
                inp.addEventListener('change', () => {
                    const idx = Number(inp.dataset.mxMin);
                    matrix[idx].min_average = Math.max(0, Math.min(100, Number(inp.value) || 0));
                    hasUnsavedChanges = true;
                });
            });

            contentEl.querySelectorAll('[data-mx-fallback]').forEach((sel) => {
                sel.addEventListener('change', () => {
                    const idx = Number(sel.dataset.mxFallback);
                    matrix[idx].fallback_action = sel.value;
                    hasUnsavedChanges = true;
                });
            });

            contentEl.querySelector('#sp-close-dryrun')?.addEventListener('click', () => {
                dryRunPreview = null;
                draw();
            });

            contentEl.querySelector('#sp-execute-promotion-btn')?.addEventListener('click', async () => {
                const totalAffected = dryRunPreview.promote.length + dryRunPreview.graduate.length;
                const ok = await confirmDialog({
                    title: 'Execute End-of-Session Promotion?',
                    message: `This will promote ${dryRunPreview.promote.length} student(s) to their mapped destination arms and graduate ${dryRunPreview.graduate.length} student(s) to Alumni status. Changes save locally and sync automatically.`,
                    confirmLabel: `Apply to ${totalAffected} Students`,
                    variant: 'primary'
                });
                if (!ok) return;

                const now = Date.now();
                for (const item of dryRunPreview.promote) {
                    const updated = { ...item.stu, class_arm_id: item.targetArmId, updated_at: now };
                    await db.students.put(updated);
                    await enqueueMutation({
                        tenantId: tenant.id,
                        userId: operator.id,
                        moduleSlug: 'core_directory',
                        entityTable: 'students',
                        entityId: updated.id,
                        action: 'upsert',
                        payload: updated,
                        label: `Promote ${updated.first_name} ${updated.last_name}`
                    });
                }
                for (const item of dryRunPreview.graduate) {
                    const updated = { ...item.stu, status: 'graduated', updated_at: now };
                    await db.students.put(updated);
                    await enqueueMutation({
                        tenantId: tenant.id,
                        userId: operator.id,
                        moduleSlug: 'core_directory',
                        entityTable: 'students',
                        entityId: updated.id,
                        action: 'upsert',
                        payload: updated,
                        label: `Graduate ${updated.first_name} ${updated.last_name}`
                    });
                }

                toast.success('Batch promotion complete', `${dryRunPreview.promote.length} promoted, ${dryRunPreview.graduate.length} graduated.`);
                dryRunPreview = null;
                mountSectionsPromotionView({ mountEl, tenant, operator, navigateTo, onStructureUpdated });
            });
            return;
        }

        // ====================================================================
        // TAB 2: ACADEMIC SECTIONS MANAGER
        // ====================================================================
        contentEl.innerHTML = `
            <div class="row g-4">
                <div class="col-lg-4">
                    <div class="surface-card p-4">
                        <div class="d-flex justify-content-between align-items-center mb-3">
                            <h2 class="h6 fw-semibold text-white mb-0">Add Academic Section</h2>
                            <button type="button" id="sp-seed-sections-btn" class="btn btn-link p-0 small text-muted-ink text-decoration-none">Reset to Preset</button>
                        </div>

                        <form id="sp-add-section-form" novalidate>
                            <div class="row g-2 mb-3">
                                <div class="col-8">
                                    <label for="sec-name" class="lobey-label">Section Name</label>
                                    <input id="sec-name" required placeholder="e.g. Early Years" class="form-control lobey-input" />
                                </div>
                                <div class="col-4">
                                    <label for="sec-code" class="lobey-label">Code</label>
                                    <input id="sec-code" required maxlength="5" placeholder="EYFS" class="form-control lobey-input font-mono-subtle text-uppercase" />
                                </div>
                            </div>

                            <div class="row g-2 mb-3">
                                <div class="col-7">
                                    <label for="sec-head" class="lobey-label">Head of Section</label>
                                    <input id="sec-head" placeholder="Optional" class="form-control lobey-input" />
                                </div>
                                <div class="col-5">
                                    <label for="sec-pass" class="lobey-label">Pass Mark (%)</label>
                                    <input id="sec-pass" type="number" min="0" max="100" value="50" class="form-control lobey-input font-mono-subtle" />
                                </div>
                            </div>

                            <div class="mb-3">
                                <label for="sec-levels" class="lobey-label">Ordered Class Levels (comma-separated)</label>
                                <textarea id="sec-levels" rows="2" placeholder="Nursery 1, Nursery 2, Reception" class="form-control lobey-input"></textarea>
                                <div class="lobey-field-hint">Order defines automatic sequential promotion flow.</div>
                            </div>

                            <button type="submit" class="btn btn-primary-minimal btn-sm w-100 py-2">Add Section</button>
                        </form>
                    </div>
                </div>

                <div class="col-lg-8">
                    <div class="lobey-collapsible-stack">
                        ${sections.map((sec, idx) => {
                            const secArms = classArms.filter((a) => resolveSectionForArm(a, sections)?.id === sec.id);
                            const secStudentCount = secArms.reduce((sum, a) => sum + (studentsPerArm.get(a.id) || 0), 0);
                            return renderCollapsibleSection({
                                id: `sp-sec-${sec.id || idx}`,
                                title: sec.name,
                                subtitle: `Pass: ${Number(sec.pass_threshold)}% \u00b7 ${secArms.length} arms \u00b7 ${secStudentCount} students`,
                                icon: 'layer-group',
                                badgeHtml: `<span class="section-badge-code">${escapeHtml(sec.code)}</span>`,
                                open: idx === 0,
                                bodyHtml: `
                                    <div class="d-flex justify-content-between align-items-center mb-3">
                                        <div class="text-subtle-ink small">
                                            ${sec.head_name ? `Head of Section: <strong class="text-white">${escapeHtml(sec.head_name)}</strong>` : 'No Head assigned'}
                                        </div>
                                        <div class="d-flex align-items-center gap-1">
                                            <button type="button" class="btn btn-ghost-minimal btn-sm py-1 px-2" data-sec-up="${idx}" ${idx === 0 ? 'disabled' : ''} title="Move up">
                                                <i class="fa-solid fa-arrow-up" aria-hidden="true"></i>
                                            </button>
                                            <button type="button" class="btn btn-ghost-minimal btn-sm py-1 px-2" data-sec-down="${idx}" ${idx === sections.length - 1 ? 'disabled' : ''} title="Move down">
                                                <i class="fa-solid fa-arrow-down" aria-hidden="true"></i>
                                            </button>
                                            <button type="button" class="btn btn-ghost-minimal btn-sm py-1 px-2 text-muted-ink" data-sec-delete="${idx}" title="Remove section">
                                                <i class="fa-solid fa-trash-can" aria-hidden="true"></i>
                                            </button>
                                        </div>
                                    </div>

                                    <div class="row g-2 align-items-end">
                                        <div class="col-md-7">
                                            <label class="lobey-label">Ordered Levels</label>
                                            <input type="text" data-sec-edit-levels="${idx}" value="${escapeHtml((sec.levels || []).join(', '))}" class="form-control form-control-sm lobey-input" />
                                        </div>
                                        <div class="col-6 col-md-3">
                                            <label class="lobey-label">Section Head</label>
                                            <input type="text" data-sec-edit-head="${idx}" value="${escapeHtml(sec.head_name || '')}" placeholder="Unassigned" class="form-control form-control-sm lobey-input" />
                                        </div>
                                        <div class="col-6 col-md-2">
                                            <label class="lobey-label">Pass %</label>
                                            <input type="number" min="0" max="100" data-sec-edit-pass="${idx}" value="${Number(sec.pass_threshold) || 50}" class="form-control form-control-sm lobey-input font-mono-subtle" />
                                        </div>
                                    </div>
                                `
                            });
                        }).join('')}
                    </div>
                </div>
            </div>
        `;

        contentEl.querySelector('#sp-seed-sections-btn')?.addEventListener('click', () => {
            sections = buildDefaultSectionsFromCurriculum(tenant);
            syncMatrixWithArms();
            hasUnsavedChanges = true;
            toast.show({ title: 'Sections reset', message: 'Restored default sections from curriculum preset.', variant: 'info' });
            draw();
        });

        contentEl.querySelector('#sp-add-section-form')?.addEventListener('submit', (e) => {
            e.preventDefault();
            const nameEl = contentEl.querySelector('#sec-name');
            const codeEl = contentEl.querySelector('#sec-code');
            const headEl = contentEl.querySelector('#sec-head');
            const passEl = contentEl.querySelector('#sec-pass');
            const levelsEl = contentEl.querySelector('#sec-levels');
            clearFieldError(nameEl);
            clearFieldError(codeEl);

            const name = nameEl.value.trim();
            const code = (codeEl.value.trim() || deriveShortCode(name, sections.length + 1)).toUpperCase();
            if (!name) {
                setFieldError(nameEl, 'Enter a section name.');
                return;
            }
            const levels = levelsEl.value.split(',').map((s) => s.trim()).filter(Boolean);
            sections.push({
                id: `sec-${Date.now()}`,
                code,
                name,
                head_name: headEl.value.trim(),
                pass_threshold: Math.max(0, Math.min(100, Number(passEl.value) || 50)),
                min_subjects: 5,
                levels
            });
            syncMatrixWithArms();
            hasUnsavedChanges = true;
            toast.success('Section added', `${name} (${code}) added. Save configuration to sync.`);
            draw();
        });

        contentEl.querySelectorAll('[data-sec-up]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const i = Number(btn.dataset.secUp);
                if (i > 0) {
                    [sections[i - 1], sections[i]] = [sections[i], sections[i - 1]];
                    hasUnsavedChanges = true;
                    draw();
                }
            });
        });

        contentEl.querySelectorAll('[data-sec-down]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const i = Number(btn.dataset.secDown);
                if (i < sections.length - 1) {
                    [sections[i + 1], sections[i]] = [sections[i], sections[i + 1]];
                    hasUnsavedChanges = true;
                    draw();
                }
            });
        });

        contentEl.querySelectorAll('[data-sec-delete]').forEach((btn) => {
            btn.addEventListener('click', async () => {
                const i = Number(btn.dataset.secDelete);
                const target = sections[i];
                const ok = await confirmDialog({
                    title: `Remove "${target.name}" section?`,
                    message: 'Existing class arms and students will not be deleted, but promotion mappings for this section will need review.',
                    confirmLabel: 'Remove Section',
                    variant: 'danger'
                });
                if (!ok) return;
                sections.splice(i, 1);
                syncMatrixWithArms();
                hasUnsavedChanges = true;
                draw();
            });
        });

        contentEl.querySelectorAll('[data-sec-edit-levels]').forEach((inp) => {
            inp.addEventListener('change', () => {
                const idx = Number(inp.dataset.secEditLevels);
                sections[idx].levels = inp.value.split(',').map((s) => s.trim()).filter(Boolean);
                hasUnsavedChanges = true;
            });
        });
        contentEl.querySelectorAll('[data-sec-edit-head]').forEach((inp) => {
            inp.addEventListener('change', () => {
                const idx = Number(inp.dataset.secEditHead);
                sections[idx].head_name = inp.value.trim();
                hasUnsavedChanges = true;
            });
        });
        contentEl.querySelectorAll('[data-sec-edit-pass]').forEach((inp) => {
            inp.addEventListener('change', () => {
                const idx = Number(inp.dataset.secEditPass);
                sections[idx].pass_threshold = Math.max(0, Math.min(100, Number(inp.value) || 50));
                hasUnsavedChanges = true;
            });
        });
        bindCollapsibleSections(mountEl);
    }

    draw();
}
