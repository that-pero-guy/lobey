import { db } from '../db.js';
import { enqueueMutation } from '../sync.js';
import {
    escapeHtml,
    setButtonLoading,
    renderEmptyState,
    renderCollapsibleSection,
    bindCollapsibleSections
} from '../ui/components.js';
import { renderIcon } from '../ui/icons.js';
import { openSlideOver } from '../ui/overlays.js';
import { toast } from '../ui/notifications.js';
import {
    loadAcademicStructure,
    resolveSectionForArm
} from './sections-promotion.js';
import { getAvailableSessions, fetchTermsForSession } from './academic-session.js';

export function normalizeControlsSuite(raw = {}) {
    const src = raw && typeof raw === 'object' ? raw : {};
    return {
        subject_registration_mode: src.subject_registration_mode === 'student_self_select' ? 'student_self_select' : 'admin_only',
        require_admin_approval: Boolean(src.require_admin_approval),
        registration_open: src.registration_open !== false,
        registration_deadline: typeof src.registration_deadline === 'string' ? src.registration_deadline : '',
        allow_student_portal_dashboard: src.allow_student_portal_dashboard !== false,
        auto_enroll_compulsory_on_term: src.auto_enroll_compulsory_on_term !== false,
        lock_past_terms: src.lock_past_terms !== false,
        require_principal_report_signoff: Boolean(src.require_principal_report_signoff),
        allow_parent_receipt_download: src.allow_parent_receipt_download !== false,
        section_policies: (src.section_policies && typeof src.section_policies === 'object' && !Array.isArray(src.section_policies))
            ? JSON.parse(JSON.stringify(src.section_policies))
            : {}
    };
}

export function resolveSectionPolicy(section, controls) {
    const policies = controls?.section_policies || {};
    if (!section) {
        return {
            section_id: 'default',
            section_name: 'General',
            has_compulsory_subjects: false,
            compulsory_subject_ids: [],
            elective_subject_ids: [],
            min_subjects: 0,
            max_subjects: 0,
            allow_student_self_select: true
        };
    }
    const direct = policies[section.id];
    if (direct) {
        return {
            section_id: section.id,
            section_name: section.name,
            has_compulsory_subjects: Boolean(direct.has_compulsory_subjects),
            compulsory_subject_ids: Array.isArray(direct.compulsory_subject_ids) ? [...direct.compulsory_subject_ids] : [],
            elective_subject_ids: Array.isArray(direct.elective_subject_ids) ? [...direct.elective_subject_ids] : [],
            min_subjects: Number(direct.min_subjects || 0),
            max_subjects: Number(direct.max_subjects || 0),
            allow_student_self_select: direct.allow_student_self_select !== false
        };
    }
    // Match by name fallback
    const byName = Object.values(policies).find(
        (p) => String(p.section_name || '').toLowerCase() === String(section.name || '').toLowerCase()
    );
    if (byName) {
        return {
            section_id: section.id,
            section_name: section.name,
            has_compulsory_subjects: Boolean(byName.has_compulsory_subjects),
            compulsory_subject_ids: Array.isArray(byName.compulsory_subject_ids) ? [...byName.compulsory_subject_ids] : [],
            elective_subject_ids: Array.isArray(byName.elective_subject_ids) ? [...byName.elective_subject_ids] : [],
            min_subjects: Number(byName.min_subjects || 0),
            max_subjects: Number(byName.max_subjects || 0),
            allow_student_self_select: byName.allow_student_self_select !== false
        };
    }
    return {
        section_id: section.id,
        section_name: section.name,
        has_compulsory_subjects: false,
        compulsory_subject_ids: [],
        elective_subject_ids: [],
        min_subjects: Number(section.min_subjects || 0),
        max_subjects: 0,
        allow_student_self_select: true
    };
}

/**
 * ============================================================================
 * Institutional Controls Suite (/settings?tab=controls)
 * Sub-tabs:
 *  1. Policy & Governance (Admin-assigned vs Student Self-Config per Term + global toggles)
 *  2. Section Compulsory Subjects Matrix (per-section compulsory, electives, min/max & self-select)
 *  3. Term Subject Enrollments & Approvals (admin bulk-assign per class arm, student overrides, approvals)
 * ============================================================================
 */
export async function renderControlsSuite(container, tenant, { refreshTenantCache, onTenantUpdated = null } = {}) {
    const [structure, rawSubjects, rawArms, rawStudents] = await Promise.all([
        loadAcademicStructure(tenant),
        db.subjects.where('tenant_id').equals(tenant.id).toArray(),
        db.class_arms.where('tenant_id').equals(tenant.id).toArray(),
        db.students.where('tenant_id').equals(tenant.id).toArray()
    ]);

    const sections = structure.sections || [];
    let subjects = rawSubjects.filter((s) => !s.is_deleted).sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
    const classArms = rawArms.filter((a) => !a.is_deleted).sort((a, b) => `${a.level_name} ${a.arm_label}`.localeCompare(`${b.level_name} ${b.arm_label}`));
    const students = rawStudents.filter((s) => !s.is_deleted && (s.status || 'active') === 'active');

    const curr = tenant.curriculum || {};
    const sessions = getAvailableSessions(tenant);
    const terms = curr.calendar?.labels || ['First Term', 'Second Term', 'Third Term'];
    const currentSession = curr.calendar?.current_session || '2026/2027';
    const currentTerm = curr.calendar?.active_term || terms[0] || 'First Term';

    let controls = normalizeControlsSuite(tenant.controls_suite || {});
    // Ensure every section has an initialized policy entry in local draft
    sections.forEach((sec) => {
        controls.section_policies[sec.id] = resolveSectionPolicy(sec, controls);
    });

    let activeSubtab = 'policy'; // 'policy' | 'sections' | 'enrollments'
    let selectedSectionId = sections[0]?.id || '';
    let selectedYear = currentSession;
    let selectedTerm = currentTerm;
    let selectedArmId = classArms[0]?.id || '';
    let enrollments = Array.isArray(tenant.student_subject_enrollments) ? [...tenant.student_subject_enrollments] : [];
    let isDirty = false;
    let loadingEnrollments = false;

    async function fetchEnrollmentsForTerm() {
        if (!navigator.onLine) return;
        loadingEnrollments = true;
        try {
            const qs = new URLSearchParams({ academic_year: selectedYear, term_label: selectedTerm });
            const res = await fetch(`/api/v1/controls/subject-enrollments?${qs.toString()}`);
            if (res.ok) {
                const data = await res.json();
                enrollments = data.enrollments || [];
            }
        } catch {
            // Keep cached enrollments
        } finally {
            loadingEnrollments = false;
        }
    }

    async function persistControlsSuite(btnEl = null) {
        if (!navigator.onLine) {
            toast.warning('Offline mode', 'Reconnect to save institutional controls across all school terminals.');
            return;
        }
        if (btnEl) setButtonLoading(btnEl, true, 'Saving controls...');
        try {
            const res = await fetch('/api/v1/settings/save', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ controls_suite: controls })
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Could not save Controls Suite.');

            tenant.controls_suite = normalizeControlsSuite(controls);
            if (refreshTenantCache) await refreshTenantCache(tenant);
            controls = normalizeControlsSuite(tenant.controls_suite || controls);
            sections.forEach((sec) => {
                controls.section_policies[sec.id] = resolveSectionPolicy(sec, controls);
            });
            isDirty = false;
            onTenantUpdated?.(tenant);
            toast.success('Controls Suite saved', 'Subject rules and portal controls are now live across all terminals.');
            draw();
        } catch (err) {
            toast.error('Save failed', err.message);
            if (btnEl) setButtonLoading(btnEl, false);
        }
    }

    function openStudentSubjectDrawer(student, arm, existingEnrollment) {
        const sec = resolveSectionForArm(arm, sections);
        const pol = resolveSectionPolicy(sec, controls);
        const compSet = new Set(pol.has_compulsory_subjects ? pol.compulsory_subject_ids : []);
        const currentSelected = new Set(
            existingEnrollment?.subject_ids?.length
                ? existingEnrollment.subject_ids
                : (pol.has_compulsory_subjects ? pol.compulsory_subject_ids : [])
        );
        compSet.forEach((id) => currentSelected.add(id));

        const statusVal = existingEnrollment?.approval_status || 'approved';

        openSlideOver({
            title: `${student.first_name} ${student.last_name}`,
            subtitle: `${student.admission_no} \u00b7 ${arm ? `${arm.level_name} ${arm.arm_label}` : 'Unassigned'} \u00b7 ${selectedTerm} (${selectedYear})`,
            kicker: 'SUBJECT ENROLLMENT',
            icon: 'academics',
            badge: sec ? sec.name : 'Subjects',
            size: 'md',
            expandable: true,
            bodyHtml: `
                <div class="surface-inset p-3 mb-3 small">
                    <div class="d-flex justify-content-between align-items-center flex-wrap gap-2">
                        <span class="text-muted-ink">Section Policy</span>
                        <span class="text-white fw-medium">
                            ${pol.has_compulsory_subjects ? `${compSet.size} compulsory` : 'No compulsory lock'}
                            ${pol.min_subjects > 0 ? ` \u00b7 Min ${pol.min_subjects}` : ''}
                            ${pol.max_subjects > 0 ? ` \u00b7 Max ${pol.max_subjects}` : ''}
                        </span>
                    </div>
                </div>

                <div class="mb-3">
                    <label class="lobey-label" for="enr-drawer-status">Enrollment Status</label>
                    <select id="enr-drawer-status" class="form-select form-select-sm lobey-input">
                        <option value="approved" ${statusVal === 'approved' ? 'selected' : ''}>Approved (Active)</option>
                        <option value="pending_approval" ${statusVal === 'pending_approval' ? 'selected' : ''}>Pending Approval</option>
                        <option value="locked" ${statusVal === 'locked' ? 'selected' : ''}>Locked (Student Cannot Edit)</option>
                    </select>
                </div>

                <div class="lobey-label mb-2">Enrolled Subjects (<span id="enr-drawer-count">${currentSelected.size}</span>)</div>
                ${subjects.length === 0 ? `
                    <div class="surface-inset p-3 small text-muted-ink">No subjects found. Add subjects in Academics or the Section Matrix first.</div>
                ` : `
                    <div class="d-flex flex-column gap-2" id="enr-drawer-subj-list">
                        ${subjects.map((sub) => {
                            const isComp = compSet.has(sub.id);
                            const checked = currentSelected.has(sub.id);
                            return `
                                <label class="surface-inset p-2 px-3 d-flex align-items-center justify-content-between gap-2 mb-0" style="cursor:pointer;">
                                    <span class="d-flex align-items-center gap-2 min-w-0">
                                        <input type="checkbox" class="form-check-input mt-0 enr-drawer-chk" value="${escapeHtml(sub.id)}" ${checked ? 'checked' : ''} />
                                        <span class="small text-white text-truncate">${escapeHtml(sub.name)}</span>
                                        <span class="font-mono-subtle text-subtle-ink" style="font-size:0.7rem;">${escapeHtml(sub.code || '')}</span>
                                    </span>
                                    ${isComp ? `<span class="lobey-pill text-white flex-shrink-0" style="font-size:0.65rem;">Compulsory</span>` : `<span class="text-subtle-ink flex-shrink-0" style="font-size:0.68rem;">Elective</span>`}
                                </label>
                            `;
                        }).join('')}
                    </div>
                `}
            `,
            footerHtml: `
                <button type="button" class="btn btn-ghost-minimal btn-sm px-3" data-drawer-close>Cancel</button>
                <button type="button" id="enr-drawer-save-btn" class="btn btn-primary-minimal btn-sm px-4">Save Student Subjects</button>
            `,
            onMount: ({ bodyEl, el, close }) => {
                const updateCount = () => {
                    const cnt = bodyEl.querySelectorAll('.enr-drawer-chk:checked').length;
                    const cEl = bodyEl.querySelector('#enr-drawer-count');
                    if (cEl) cEl.textContent = String(cnt);
                };
                bodyEl.querySelectorAll('.enr-drawer-chk').forEach((chk) => chk.addEventListener('change', updateCount));

                el.querySelector('#enr-drawer-save-btn')?.addEventListener('click', async (ev) => {
                    const btn = ev.currentTarget;
                    const chosenIds = [...bodyEl.querySelectorAll('.enr-drawer-chk:checked')].map((c) => c.value);
                    const approvalStatus = bodyEl.querySelector('#enr-drawer-status')?.value || 'approved';
                    if (chosenIds.length === 0) {
                        toast.warning('Select subjects', 'Choose at least one subject for this student.');
                        return;
                    }
                    setButtonLoading(btn, true, 'Saving...');
                    try {
                        const res = await fetch('/api/v1/controls/subject-enrollments/save', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                                student_id: student.id,
                                academic_year: selectedYear,
                                term_label: selectedTerm,
                                subject_ids: chosenIds,
                                approval_status: approvalStatus
                            })
                        });
                        const data = await res.json();
                        if (!res.ok) throw new Error(data.error || 'Could not save enrollment.');
                        await fetchEnrollmentsForTerm();
                        toast.success('Subjects assigned', `${student.first_name}'s ${selectedTerm} subjects updated (${chosenIds.length} subjects).`);
                        close();
                        draw();
                    } catch (err) {
                        toast.error('Save failed', err.message);
                        setButtonLoading(btn, false);
                    }
                });
            }
        });
    }

    function markDirty() {
        isDirty = true;
        const saveBar = container.querySelector('.lobey-save-bar');
        if (saveBar && !saveBar.classList.contains('is-dirty')) {
            saveBar.classList.add('is-dirty');
            const iconWrap = saveBar.querySelector('.d-flex.align-items-center.gap-2.flex-wrap');
            if (iconWrap && !iconWrap.querySelector('.lobey-dirty-dot')) {
                const shield = iconWrap.querySelector('svg');
                if (shield) {
                    const dot = document.createElement('span');
                    dot.className = 'lobey-dirty-dot';
                    dot.setAttribute('aria-hidden', 'true');
                    shield.replaceWith(dot);
                }
            }
        }
    }

    async function draw() {
        const isStudentSelfMode = controls.subject_registration_mode === 'student_self_select';
        const sectionsWithCompulsory = sections.filter((s) => controls.section_policies[s.id]?.has_compulsory_subjects).length;
        const pendingApprovalsCount = enrollments.filter((e) => e.approval_status === 'pending_approval').length;

        container.innerHTML = `
            <!-- Top Save Bar & Mode Status -->
            <div class="lobey-save-bar ${isDirty ? 'is-dirty' : ''} mb-4">
                <div class="d-flex align-items-center gap-2 flex-wrap small">
                    ${isDirty ? '<span class="lobey-dirty-dot" aria-hidden="true"></span>' : renderIcon('shield-check', { size: 15 })}
                    <span class="text-white fw-medium">Institutional Controls Suite</span>
                    <span class="text-subtle-ink">\u00b7</span>
                    <span class="lobey-pill text-white" style="font-size:0.7rem;">
                        ${isStudentSelfMode ? 'Student Dashboard Self-Config (Per Term)' : 'Administrator-Assigned Subjects'}
                    </span>
                    <span class="text-subtle-ink d-none d-md-inline">\u00b7 ${sectionsWithCompulsory} of ${sections.length} section${sections.length === 1 ? '' : 's'} with compulsory subjects</span>
                </div>
                <div class="d-flex align-items-center gap-2">
                    <button type="button" id="ctrl-save-all-btn" class="btn btn-primary-minimal btn-sm px-3" data-tooltip="Commit controls configuration to database" data-tooltip-variant="success" data-tooltip-pos="bottom" ${!navigator.onLine ? 'disabled' : ''}>
                        ${renderIcon('save', { size: 14 })}
                        <span class="ms-1">Save Controls</span>
                    </button>
                </div>
            </div>

            <!-- Controls Suite Sub-Tabs -->
            <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-4">
                <div class="lobey-subtabs" role="tablist" aria-label="Controls Suite sections">
                    <button type="button" class="lobey-subtab ${activeSubtab === 'policy' ? 'active' : ''}" data-ctrl-tab="policy" role="tab" aria-selected="${activeSubtab === 'policy'}" data-tooltip="Configure subject constraints, min/max limits &amp; term registration" data-tooltip-pos="bottom">
                        ${renderIcon('settings', { size: 14 })}
                        <span>Subject Policy &amp; Controls</span>
                    </button>
                    <button type="button" class="lobey-subtab ${activeSubtab === 'sections' ? 'active' : ''}" data-ctrl-tab="sections" role="tab" aria-selected="${activeSubtab === 'sections'}" data-tooltip="Set mandatory core subjects for Nursery, Primary, JSS &amp; SSS" data-tooltip-pos="bottom">
                        ${renderIcon('sections', { size: 14 })}
                        <span>Section Compulsory Subjects</span>
                    </button>
                    <button type="button" class="lobey-subtab ${activeSubtab === 'enrollments' ? 'active' : ''}" data-ctrl-tab="enrollments" role="tab" aria-selected="${activeSubtab === 'enrollments'}" data-tooltip="Approve term subject registrations &amp; audit enrollments" data-tooltip-pos="bottom">
                        ${renderIcon('clipboard-check', { size: 14 })}
                        <span>Term Enrollments${pendingApprovalsCount > 0 ? ` (${pendingApprovalsCount})` : ''}</span>
                    </button>
                </div>
            </div>

            <div id="ctrl-subtab-body"></div>
        `;

        container.querySelector('#ctrl-save-all-btn')?.addEventListener('click', (e) => persistControlsSuite(e.currentTarget));
        container.querySelectorAll('[data-ctrl-tab]').forEach((btn) => {
            btn.addEventListener('click', async () => {
                activeSubtab = btn.dataset.ctrlTab;
                if (activeSubtab === 'enrollments') {
                    await fetchEnrollmentsForTerm();
                }
                draw();
            });
        });

        const bodyEl = container.querySelector('#ctrl-subtab-body');

        // ====================================================================
        // SUB-TAB 1: SUBJECT POLICY & INSTITUTIONAL GOVERNANCE CONTROLS
        // ====================================================================
        if (activeSubtab === 'policy') {
            bodyEl.innerHTML = `
                <div class="row g-4">
                    <div class="col-lg-7">
                        <div class="surface-card p-4 mb-4">
                            <h2 class="h6 fw-semibold text-white mb-1">Who Configures Student Subjects Each Term?</h2>
                            <p class="small text-muted-ink mb-3" style="line-height:1.55;">
                                Choose whether school administrators assign subjects centrally or whether students configure their electives every term inside their Student Dashboard (while compulsory section subjects remain locked).
                            </p>

                            <div class="row g-3 mb-4">
                                <div class="col-md-6">
                                    <button type="button" class="lobey-option-card w-100 text-start p-3 h-100 ${!isStudentSelfMode ? 'active' : ''}" data-reg-mode="admin_only">
                                        <div class="d-flex justify-content-between align-items-center mb-2">
                                            <span class="lobey-kpi-icon">${renderIcon('staff-rbac', { size: 16 })}</span>
                                            ${!isStudentSelfMode ? `<span class="lobey-status-pill is-verified" style="font-size:0.65rem;">Active</span>` : ''}
                                        </div>
                                        <div class="fw-semibold text-white small mb-1">Administrators Manage Subjects</div>
                                        <div class="text-muted-ink" style="font-size:0.75rem; line-height:1.5;">
                                            Admins &amp; Principals assign compulsory and elective subjects per class arm or student. Students view their timetable read-only.
                                        </div>
                                    </button>
                                </div>
                                <div class="col-md-6">
                                    <button type="button" class="lobey-option-card w-100 text-start p-3 h-100 ${isStudentSelfMode ? 'active' : ''}" data-reg-mode="student_self_select">
                                        <div class="d-flex justify-content-between align-items-center mb-2">
                                            <span class="lobey-kpi-icon">${renderIcon('students', { size: 16 })}</span>
                                            ${isStudentSelfMode ? `<span class="lobey-status-pill is-verified" style="font-size:0.65rem;">Active</span>` : ''}
                                        </div>
                                        <div class="fw-semibold text-white small mb-1">Students Configure Per Term</div>
                                        <div class="text-muted-ink" style="font-size:0.75rem; line-height:1.5;">
                                            Activates the per-term Subject Registration dashboard for students. Compulsory subjects stay auto-locked; students choose electives within section limits.
                                        </div>
                                    </button>
                                </div>
                            </div>

                            ${isStudentSelfMode ? `
                                <div class="lobey-banner lobey-banner--info mb-3">
                                    <div class="small text-muted-ink">
                                        <strong class="text-white">Student Dashboard Active:</strong> Students signing into the Student Portal will see a dedicated <strong>Subjects (Per Term)</strong> registration workspace. You can still restrict specific sections (e.g., Primary) to Admin-only inside the <strong>Section Compulsory Subjects</strong> tab.
                                    </div>
                                </div>
                            ` : ''}

                            <div class="d-flex flex-column gap-2">
                                <div class="surface-inset p-3 d-flex justify-content-between align-items-center gap-3">
                                    <div class="min-w-0">
                                        <div class="small fw-medium text-white">Term Subject Registration Window Open</div>
                                        <div class="text-subtle-ink" style="font-size:0.74rem;">When turned off, students cannot add or drop subjects for the active term.</div>
                                    </div>
                                    <div class="form-check form-switch mb-0 flex-shrink-0">
                                        <input class="form-check-input ctrl-bool-toggle" type="checkbox" role="switch" data-ctrl-key="registration_open" ${controls.registration_open ? 'checked' : ''} />
                                    </div>
                                </div>

                                <div class="surface-inset p-3 d-flex flex-wrap justify-content-between align-items-center gap-3">
                                    <div class="min-w-0">
                                        <div class="small fw-medium text-white">Registration Closing Date (Optional)</div>
                                        <div class="text-subtle-ink" style="font-size:0.74rem;">Automatically freezes student self-configuration after this date.</div>
                                    </div>
                                    <input type="date" id="ctrl-deadline-input" value="${escapeHtml(controls.registration_deadline || '')}" class="form-control form-control-sm lobey-input font-mono-subtle" style="width: 170px;" />
                                </div>

                                <div class="surface-inset p-3 d-flex justify-content-between align-items-center gap-3">
                                    <div class="min-w-0">
                                        <div class="small fw-medium text-white">Require Administrator Approval for Student Selections</div>
                                        <div class="text-subtle-ink" style="font-size:0.74rem;">Student subject choices enter a Pending Approval queue for Principal/Admin sign-off.</div>
                                    </div>
                                    <div class="form-check form-switch mb-0 flex-shrink-0">
                                        <input class="form-check-input ctrl-bool-toggle" type="checkbox" role="switch" data-ctrl-key="require_admin_approval" ${controls.require_admin_approval ? 'checked' : ''} />
                                    </div>
                                </div>

                                <div class="surface-inset p-3 d-flex justify-content-between align-items-center gap-3">
                                    <div class="min-w-0">
                                        <div class="small fw-medium text-white">Auto-Enroll Section Compulsory Subjects Every Term</div>
                                        <div class="text-subtle-ink" style="font-size:0.74rem;">Automatically locks mandatory subjects for every student based on their section.</div>
                                    </div>
                                    <div class="form-check form-switch mb-0 flex-shrink-0">
                                        <input class="form-check-input ctrl-bool-toggle" type="checkbox" role="switch" data-ctrl-key="auto_enroll_compulsory_on_term" ${controls.auto_enroll_compulsory_on_term ? 'checked' : ''} />
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>

                    <div class="col-lg-5">
                        <div class="surface-card p-4 mb-4">
                            <h2 class="h6 fw-semibold text-white mb-1">Academic &amp; Portal Operational Controls</h2>
                            <p class="small text-muted-ink mb-3" style="line-height:1.55;">
                                Institution-wide guardrails applied across gradebooks, report cards, and student/parent dashboards.
                            </p>

                            <div class="d-flex flex-column gap-2">
                                <div class="surface-inset p-3 d-flex justify-content-between align-items-center gap-3">
                                    <div class="min-w-0">
                                        <div class="small fw-medium text-white">Show Subjects Tab in Student Dashboard</div>
                                        <div class="text-subtle-ink" style="font-size:0.74rem;">Lets students inspect (or configure) their subjects per term.</div>
                                    </div>
                                    <div class="form-check form-switch mb-0 flex-shrink-0">
                                        <input class="form-check-input ctrl-bool-toggle" type="checkbox" role="switch" data-ctrl-key="allow_student_portal_dashboard" ${controls.allow_student_portal_dashboard ? 'checked' : ''} />
                                    </div>
                                </div>

                                <div class="surface-inset p-3 d-flex justify-content-between align-items-center gap-3">
                                    <div class="min-w-0">
                                        <div class="small fw-medium text-white">Lock Past Terms from Teacher Edits</div>
                                        <div class="text-subtle-ink" style="font-size:0.74rem;">Prevents accidental score changes on closed academic terms.</div>
                                    </div>
                                    <div class="form-check form-switch mb-0 flex-shrink-0">
                                        <input class="form-check-input ctrl-bool-toggle" type="checkbox" role="switch" data-ctrl-key="lock_past_terms" ${controls.lock_past_terms ? 'checked' : ''} />
                                    </div>
                                </div>

                                <div class="surface-inset p-3 d-flex justify-content-between align-items-center gap-3">
                                    <div class="min-w-0">
                                        <div class="small fw-medium text-white">Require Principal Sign-Off for Report Cards</div>
                                        <div class="text-subtle-ink" style="font-size:0.74rem;">Flags unpublished drafts until reviewed by the Principal.</div>
                                    </div>
                                    <div class="form-check form-switch mb-0 flex-shrink-0">
                                        <input class="form-check-input ctrl-bool-toggle" type="checkbox" role="switch" data-ctrl-key="require_principal_report_signoff" ${controls.require_principal_report_signoff ? 'checked' : ''} />
                                    </div>
                                </div>

                                <div class="surface-inset p-3 d-flex justify-content-between align-items-center gap-3">
                                    <div class="min-w-0">
                                        <div class="small fw-medium text-white">Allow Parent Fee Receipt Downloads</div>
                                        <div class="text-subtle-ink" style="font-size:0.74rem;">Enables branded receipt downloads inside the Parent Portal.</div>
                                    </div>
                                    <div class="form-check form-switch mb-0 flex-shrink-0">
                                        <input class="form-check-input ctrl-bool-toggle" type="checkbox" role="switch" data-ctrl-key="allow_parent_receipt_download" ${controls.allow_parent_receipt_download ? 'checked' : ''} />
                                    </div>
                                </div>
                            </div>
                        </div>

                        <div class="surface-card p-4">
                            <div class="d-flex justify-content-between align-items-center mb-2">
                                <h3 class="h6 fw-semibold text-white mb-0">Quick Section Summary</h3>
                                <button type="button" class="btn btn-link p-0 small text-white text-decoration-none" id="ctrl-goto-sections-btn">Configure Matrix \u2192</button>
                            </div>
                            <div class="d-flex flex-column gap-2">
                                ${sections.map((sec) => {
                                    const p = controls.section_policies[sec.id] || resolveSectionPolicy(sec, controls);
                                    return `
                                        <div class="surface-inset p-2 px-3 d-flex justify-content-between align-items-center gap-2 small">
                                            <span class="text-white fw-medium text-truncate">${escapeHtml(sec.name)}</span>
                                            <span class="text-subtle-ink flex-shrink-0" style="font-size:0.72rem;">
                                                ${p.has_compulsory_subjects ? `${p.compulsory_subject_ids.length} compulsory` : 'No compulsory'} \u00b7 ${isStudentSelfMode && p.allow_student_self_select ? 'Student Self-Select' : 'Admin Assigned'}
                                            </span>
                                        </div>
                                    `;
                                }).join('') || '<div class="small text-muted-ink">No school sections configured yet.</div>'}
                            </div>
                        </div>
                    </div>
                </div>
            `;

            bodyEl.querySelectorAll('[data-reg-mode]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    controls.subject_registration_mode = btn.dataset.regMode;
                    isDirty = true;
                    draw();
                });
            });
            bodyEl.querySelectorAll('.ctrl-bool-toggle').forEach((chk) => {
                chk.addEventListener('change', () => {
                    controls[chk.dataset.ctrlKey] = chk.checked;
                    markDirty();
                });
            });
            bodyEl.querySelector('#ctrl-deadline-input')?.addEventListener('change', (e) => {
                controls.registration_deadline = e.target.value || '';
                isDirty = true;
                draw();
            });
            bodyEl.querySelector('#ctrl-goto-sections-btn')?.addEventListener('click', () => {
                activeSubtab = 'sections';
                draw();
            });
            return;
        }

        // ====================================================================
        // SUB-TAB 2: PER-SECTION COMPULSORY & ELECTIVE SUBJECTS MATRIX
        // ====================================================================
        if (activeSubtab === 'sections') {
            const activeSec = sections.find((s) => s.id === selectedSectionId) || sections[0] || null;
            const pol = activeSec ? (controls.section_policies[activeSec.id] || resolveSectionPolicy(activeSec, controls)) : null;
            if (activeSec) controls.section_policies[activeSec.id] = pol;

            const compSet = new Set(pol?.compulsory_subject_ids || []);
            const elecSet = new Set(pol?.elective_subject_ids || []);

            bodyEl.innerHTML = `
                <div class="row g-4">
                    <!-- Left: School Sections List -->
                    <div class="col-lg-4">
                        <div class="surface-card p-3">
                            <div class="lobey-label px-2 mb-2">School Sections (${sections.length})</div>
                            <div class="d-flex flex-column gap-2">
                                ${sections.map((sec) => {
                                    const p = controls.section_policies[sec.id] || resolveSectionPolicy(sec, controls);
                                    const isSel = activeSec && sec.id === activeSec.id;
                                    return `
                                        <button type="button" class="lobey-option-card text-start p-3 ${isSel ? 'active' : ''}" data-pick-section="${escapeHtml(sec.id)}">
                                            <div class="d-flex justify-content-between align-items-center gap-2 mb-1">
                                                <span class="fw-semibold text-white small text-truncate">${escapeHtml(sec.name)}</span>
                                                <span class="lobey-pill" style="font-size:0.65rem;">${escapeHtml(sec.code || 'SEC')}</span>
                                            </div>
                                            <div class="text-subtle-ink" style="font-size:0.72rem;">
                                                ${p.has_compulsory_subjects
                                                    ? `${p.compulsory_subject_ids.length} compulsory \u00b7 ${p.elective_subject_ids.length || 'All other'} electives`
                                                    : 'No compulsory subjects'}
                                            </div>
                                        </button>
                                    `;
                                }).join('') || '<div class="p-3 small text-muted-ink">Configure school sections in Sections &amp; Promotions first.</div>'}
                            </div>
                        </div>
                    </div>

                    <!-- Right: Selected Section Subject Rules & Matrix -->
                    <div class="col-lg-8">
                        ${!activeSec || !pol ? renderEmptyState({
                            icon: 'fa-solid fa-layer-group',
                            title: 'No sections available',
                            description: 'Create school sections (e.g. Primary, Junior Secondary, Senior Secondary) to configure compulsory subjects.'
                        }) : `
                            <div class="surface-card p-4">
                                <div class="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-3">
                                    <div>
                                        <div class="text-subtle-ink small mb-1">${escapeHtml((activeSec.levels || []).join(' \u00b7 ') || 'Section Levels')}</div>
                                        <h2 class="h5 fw-semibold text-white mb-0">${escapeHtml(activeSec.name)} Subject Rules</h2>
                                    </div>
                                    <span class="lobey-pill text-white">
                                        ${pol.has_compulsory_subjects ? `${compSet.size} Compulsory` : 'No Compulsory Lock'}
                                        ${pol.min_subjects > 0 ? ` \u00b7 Min ${pol.min_subjects}` : ''}
                                        ${pol.max_subjects > 0 ? ` \u00b7 Max ${pol.max_subjects}` : ''}
                                    </span>
                                </div>

                                <div class="lobey-collapsible-stack mb-4">
                                    ${renderCollapsibleSection({
                                        id: 'ctrl-sec-rules',
                                        title: 'Section Policy & Enrollment Limits',
                                        subtitle: pol.has_compulsory_subjects ? 'Compulsory subjects active \u00b7 Limits enforced' : 'No compulsory lock',
                                        icon: 'sliders',
                                        badgeHtml: `<span class="lobey-pill text-white">${pol.has_compulsory_subjects ? `${compSet.size} compulsory` : 'Open'}</span>`,
                                        open: true,
                                        bodyHtml: `
                                            <div class="row g-3">
                                                <div class="col-md-6">
                                                    <div class="surface-inset p-3 h-100 d-flex justify-content-between align-items-center gap-2">
                                                        <div>
                                                            <div class="small fw-medium text-white">Has Compulsory Subjects</div>
                                                            <div class="text-subtle-ink" style="font-size:0.72rem;">Lock required core subjects for every student in ${escapeHtml(activeSec.name)}.</div>
                                                        </div>
                                                        <div class="form-check form-switch mb-0 flex-shrink-0">
                                                            <input class="form-check-input" type="checkbox" role="switch" id="sec-has-compulsory-chk" ${pol.has_compulsory_subjects ? 'checked' : ''} />
                                                        </div>
                                                    </div>
                                                </div>

                                                <div class="col-md-6">
                                                    <div class="surface-inset p-3 h-100 d-flex justify-content-between align-items-center gap-2">
                                                        <div>
                                                            <div class="small fw-medium text-white">Allow Student Self-Selection</div>
                                                            <div class="text-subtle-ink" style="font-size:0.72rem;">
                                                                ${isStudentSelfMode
                                                                    ? `Let ${escapeHtml(activeSec.name)} students pick electives per term on their dashboard.`
                                                                    : 'Enable "Students Configure Per Term" in Policy tab to activate.'}
                                                            </div>
                                                        </div>
                                                        <div class="form-check form-switch mb-0 flex-shrink-0">
                                                            <input class="form-check-input" type="checkbox" role="switch" id="sec-allow-student-chk" ${pol.allow_student_self_select ? 'checked' : ''} ${!isStudentSelfMode ? 'disabled' : ''} />
                                                        </div>
                                                    </div>
                                                </div>

                                                <div class="col-6">
                                                    <label for="sec-min-subj" class="lobey-label">Min Subjects / Term (0 = none)</label>
                                                    <input id="sec-min-subj" type="number" min="0" max="30" value="${Number(pol.min_subjects || 0)}" class="form-control form-control-sm lobey-input font-mono-subtle" />
                                                </div>
                                                <div class="col-6">
                                                    <label for="sec-max-subj" class="lobey-label">Max Subjects / Term (0 = unlimited)</label>
                                                    <input id="sec-max-subj" type="number" min="0" max="30" value="${Number(pol.max_subjects || 0)}" class="form-control form-control-sm lobey-input font-mono-subtle" />
                                                </div>
                                            </div>
                                        `
                                    })}

                                    ${renderCollapsibleSection({
                                        id: 'ctrl-sec-subject-roles',
                                        title: `Assign Subject Roles for ${activeSec.name}`,
                                        subtitle: 'Classify curriculum courses as Compulsory, Elective, or Unassigned',
                                        icon: 'academics',
                                        badgeHtml: `<span class="lobey-pill text-white">${compSet.size} core \u00b7 ${elecSet.size} elec</span>`,
                                        open: true,
                                        bodyHtml: `
                                            <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
                                                <div class="small text-subtle-ink">Set each subject as Compulsory, Elective, or Excluded for this section.</div>
                                                <form id="ctrl-quick-add-subj-form" class="d-flex gap-1">
                                                    <input type="text" id="ctrl-new-subj-name" placeholder="Quick add subject..." class="form-control form-control-sm lobey-input" style="width: 170px;" />
                                                    <button type="submit" class="btn btn-ghost-minimal btn-sm px-2 text-nowrap">
                                                        ${renderIcon('plus', { size: 13 })} Add
                                                    </button>
                                                </form>
                                            </div>

                                            ${subjects.length === 0 ? `
                                                <div class="surface-inset p-4 text-center small text-muted-ink">
                                                    No school subjects exist yet. Add subjects above (e.g., Mathematics, English Language, Biology) to classify them for ${escapeHtml(activeSec.name)}.
                                                </div>
                                            ` : `
                                                <div class="d-flex flex-column gap-2">
                                                    ${subjects.map((sub) => {
                                                        const roleVal = (pol.has_compulsory_subjects && compSet.has(sub.id))
                                                            ? 'compulsory'
                                                            : (elecSet.has(sub.id) ? 'elective' : 'open');
                                                        return `
                                                            <div class="surface-inset p-2 px-3 d-flex flex-wrap justify-content-between align-items-center gap-2">
                                                                <div class="min-w-0">
                                                                    <div class="small fw-medium text-white text-truncate">${escapeHtml(sub.name)}</div>
                                                                    <div class="font-mono-subtle text-subtle-ink" style="font-size:0.7rem;">${escapeHtml(sub.code || 'SUB')}</div>
                                                                </div>
                                                                <div class="lobey-subtabs flex-shrink-0" role="group" aria-label="Role for ${escapeHtml(sub.name)}">
                                                                    ${pol.has_compulsory_subjects ? `
                                                                        <button type="button" class="lobey-subtab ${roleVal === 'compulsory' ? 'active' : ''}" data-subj-role="compulsory" data-subj-id="${escapeHtml(sub.id)}" style="padding:0.24rem 0.55rem;font-size:0.72rem;">
                                                                            Compulsory
                                                                        </button>
                                                                    ` : ''}
                                                                    <button type="button" class="lobey-subtab ${roleVal === 'elective' ? 'active' : ''}" data-subj-role="elective" data-subj-id="${escapeHtml(sub.id)}" style="padding:0.24rem 0.55rem;font-size:0.72rem;">
                                                                        Elective
                                                                    </button>
                                                                    <button type="button" class="lobey-subtab ${roleVal === 'open' ? 'active' : ''}" data-subj-role="open" data-subj-id="${escapeHtml(sub.id)}" style="padding:0.24rem 0.55rem;font-size:0.72rem;">
                                                                        Unassigned
                                                                    </button>
                                                                </div>
                                                            </div>
                                                        `;
                                                    }).join('')}
                                                </div>
                                            `}
                                        `
                                    })}
                                </div>
                            </div>
                        `}
                    </div>
                </div>
            `;

            bodyEl.querySelectorAll('[data-pick-section]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    selectedSectionId = btn.dataset.pickSection;
                    draw();
                });
            });

            if (activeSec && pol) {
                bodyEl.querySelector('#sec-has-compulsory-chk')?.addEventListener('change', (e) => {
                    pol.has_compulsory_subjects = e.target.checked;
                    if (!pol.has_compulsory_subjects) {
                        pol.compulsory_subject_ids = [];
                    }
                    markDirty();
                    setTimeout(() => {
                        draw();
                    }, 240);
                });

                bodyEl.querySelector('#sec-allow-student-chk')?.addEventListener('change', (e) => {
                    pol.allow_student_self_select = e.target.checked;
                    markDirty();
                });

                bodyEl.querySelector('#sec-min-subj')?.addEventListener('change', (e) => {
                    pol.min_subjects = Math.max(0, Math.min(30, Number(e.target.value) || 0));
                    isDirty = true;
                    draw();
                });

                bodyEl.querySelector('#sec-max-subj')?.addEventListener('change', (e) => {
                    pol.max_subjects = Math.max(0, Math.min(30, Number(e.target.value) || 0));
                    isDirty = true;
                    draw();
                });

                bodyEl.querySelectorAll('[data-subj-role]').forEach((btn) => {
                    btn.addEventListener('click', () => {
                        const sid = btn.dataset.subjId;
                        const role = btn.dataset.subjRole;
                        pol.compulsory_subject_ids = (pol.compulsory_subject_ids || []).filter((x) => x !== sid);
                        pol.elective_subject_ids = (pol.elective_subject_ids || []).filter((x) => x !== sid);
                        if (role === 'compulsory') pol.compulsory_subject_ids.push(sid);
                        if (role === 'elective') pol.elective_subject_ids.push(sid);
                        isDirty = true;
                        draw();
                    });
                });

                bodyEl.querySelector('#ctrl-quick-add-subj-form')?.addEventListener('submit', async (e) => {
                    e.preventDefault();
                    const submitForm = e.currentTarget;
                    if (submitForm.dataset.submitting === '1') return;
                    submitForm.dataset.submitting = '1';
                    const submitBtn = submitForm.querySelector('[type="submit"]');
                    if (submitBtn) submitBtn.disabled = true;
                    try {
                    const inp = bodyEl.querySelector('#ctrl-new-subj-name');
                    const name = (inp?.value || '').trim();
                    if (!name) return;
                    const code = name.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 6) || 'SUBJ';
                    const rec = {
                        id: crypto.randomUUID(),
                        tenant_id: tenant.id,
                        name,
                        code,
                        is_deleted: 0,
                        updated_at: Date.now()
                    };
                    await db.subjects.put(rec);
                    await enqueueMutation({
                        tenantId: tenant.id,
                        userId: 'admin',
                        moduleSlug: 'core_academics',
                        entityTable: 'subjects',
                        entityId: rec.id,
                        payload: rec
                    });
                    subjects.push(rec);
                    subjects.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
                    toast.success('Subject added', `${name} (${code}) added to your school catalog.`);
                    draw();
                    } finally {
                        delete submitForm.dataset.submitting;
                        if (submitBtn) submitBtn.disabled = false;
                    }
                });
            }
            return;
        }

        // ====================================================================
        // SUB-TAB 3: PER-TERM ENROLLMENTS, BULK CLASS ASSIGNMENT & APPROVALS
        // ====================================================================
        if (activeSubtab === 'enrollments') {
            const activeArm = classArms.find((a) => a.id === selectedArmId) || classArms[0] || null;
            const armSec = resolveSectionForArm(activeArm, sections);
            const armPol = resolveSectionPolicy(armSec, controls);
            const armStudents = activeArm
                ? students.filter((s) => s.class_arm_id === activeArm.id).sort((a, b) => `${a.first_name} ${a.last_name}`.localeCompare(`${b.first_name} ${b.last_name}`))
                : [];
            // Terms strictly belong to a session: fetch terms for selected session
            let terms = [];
            if (selectedYear) {
                terms = await fetchTermsForSession(tenant, selectedYear);
                const termLabels = terms.map((t) => typeof t === 'object' ? (t.id || t.label) : t);
                if (!termLabels.includes(selectedTerm) && termLabels.length > 0) {
                    const active = terms.find((t) => t.is_active);
                    selectedTerm = active ? (active.id || active.label) : termLabels[0];
                }
            }

            const enrByStudent = new Map(
                enrollments
                    .filter((e) => e.academic_year === selectedYear && e.term_label === selectedTerm)
                    .map((e) => [e.student_id, e])
            );
            const subjNameMap = new Map(subjects.map((s) => [s.id, s.name]));

            bodyEl.innerHTML = `
                <!-- Term & Class Arm Filter Bar -->
                <div class="surface-card p-3 mb-4 d-flex flex-wrap justify-content-between align-items-center gap-2">
                    <div class="d-flex flex-wrap align-items-center gap-2">
                        <select id="ctrl-enr-year" class="form-select form-select-sm lobey-input font-mono-subtle tabular-nums" style="width:auto;">
                            ${sessions.map((y) => `<option value="${escapeHtml(y.id)}" ${y.id === selectedYear ? 'selected' : ''}>${escapeHtml(y.name)}${y.is_current ? ' (Current)' : ''}</option>`).join('')}
                        </select>
                        <select id="ctrl-enr-term" class="form-select form-select-sm lobey-input" style="width:auto;" ${!selectedYear ? 'disabled' : ''}>
                            ${!selectedYear
                                ? '<option value="">Select session first...</option>'
                                : terms.map((t) => {
                                    const val = typeof t === 'object' ? (t.id || t.label) : t;
                                    const lbl = typeof t === 'object' ? (t.label || t.id) : t;
                                    return `<option value="${escapeHtml(val)}" ${val === selectedTerm ? 'selected' : ''}>${escapeHtml(lbl)}</option>`;
                                }).join('')}
                        </select>
                        <select id="ctrl-enr-arm" class="form-select form-select-sm lobey-input" style="width:auto; min-width: 170px;">
                            ${classArms.map((a) => `<option value="${escapeHtml(a.id)}" ${activeArm && a.id === activeArm.id ? 'selected' : ''}>${escapeHtml(a.level_name)} ${escapeHtml(a.arm_label)}</option>`).join('') || '<option value="">No class arms yet</option>'}
                        </select>
                    </div>
                    <div class="d-flex align-items-center gap-2">
                        ${armSec ? `<span class="lobey-pill">${escapeHtml(armSec.name)} \u00b7 ${armPol.has_compulsory_subjects ? `${armPol.compulsory_subject_ids.length} compulsory` : 'No compulsory'}</span>` : ''}
                        ${activeArm && armStudents.length > 0 && subjects.length > 0 ? `
                            <button type="button" id="ctrl-bulk-assign-btn" class="btn btn-primary-minimal btn-sm px-3" ${!navigator.onLine ? 'disabled' : ''}>
                                Bulk Assign Class Subjects
                            </button>
                        ` : ''}
                    </div>
                </div>

                <!-- Student Subject Enrollment Roster -->
                <div class="surface-card p-4">
                    <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
                        <div>
                            <h2 class="h6 fw-semibold text-white mb-0">
                                ${activeArm ? `${escapeHtml(activeArm.level_name)} ${escapeHtml(activeArm.arm_label)}` : 'Class'} \u2014 ${escapeHtml(selectedTerm)} (${escapeHtml(selectedYear)})
                            </h2>
                            <div class="small text-subtle-ink">${armStudents.length} active student${armStudents.length === 1 ? '' : 's'} \u00b7 ${loadingEnrollments ? 'Refreshing...' : `${armStudents.filter((s) => enrByStudent.has(s.id)).length} configured`}</div>
                        </div>
                    </div>

                    ${armStudents.length === 0 ? renderEmptyState({
                        icon: 'fa-solid fa-user-graduate',
                        title: 'No students in this class arm',
                        description: 'Admit students or pick another class arm to assign or approve termly subjects.'
                    }) : `
                        <div class="table-responsive">
                            <table class="lobey-table align-middle">
                                <thead>
                                    <tr>
                                        <th>Student</th>
                                        <th>Enrolled Subjects</th>
                                        <th>Configured By</th>
                                        <th>Status</th>
                                        <th class="text-end">Actions</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    ${armStudents.map((stu) => {
                                        const enr = enrByStudent.get(stu.id);
                                        const sids = enr?.subject_ids || [];
                                        const previewNames = sids.slice(0, 3).map((id) => subjNameMap.get(id) || 'Subject').join(', ');
                                        const extraCnt = Math.max(0, sids.length - 3);
                                        const stBadge = !enr
                                            ? '<span class="lobey-pill text-subtle-ink">Not Configured</span>'
                                            : enr.approval_status === 'pending_approval'
                                                ? '<span class="lobey-status-pill is-pending">Pending Approval</span>'
                                                : enr.approval_status === 'locked'
                                                    ? '<span class="lobey-pill text-white">Locked</span>'
                                                    : '<span class="lobey-status-pill is-verified">Approved</span>';
                                        return `
                                            <tr>
                                                <td>
                                                    <div class="fw-medium text-white small">${escapeHtml(stu.first_name)} ${escapeHtml(stu.last_name)}</div>
                                                    <div class="font-mono-subtle text-subtle-ink" style="font-size:0.72rem;">${escapeHtml(stu.admission_no)}</div>
                                                </td>
                                                <td class="small text-muted-ink">
                                                    ${sids.length > 0
                                                        ? `<span class="text-white fw-medium">${sids.length} subject${sids.length === 1 ? '' : 's'}</span> \u00b7 ${escapeHtml(previewNames)}${extraCnt > 0 ? ` +${extraCnt} more` : ''}`
                                                        : (armPol.has_compulsory_subjects && armPol.compulsory_subject_ids.length > 0
                                                            ? `<span class="text-subtle-ink">Inherits ${armPol.compulsory_subject_ids.length} compulsory subject(s)</span>`
                                                            : '<span class="text-subtle-ink">None assigned yet</span>')}
                                                </td>
                                                <td class="small text-capitalize text-muted-ink">${enr ? escapeHtml(enr.configured_by_role || 'admin') : '\u2014'}</td>
                                                <td>${stBadge}</td>
                                                <td class="text-end text-nowrap">
                                                    ${enr && enr.approval_status === 'pending_approval' ? `
                                                        <button type="button" class="btn btn-primary-minimal btn-sm px-2 me-1 ctrl-approve-enr-btn" data-enr-id="${escapeHtml(enr.id)}">Approve</button>
                                                    ` : ''}
                                                    <button type="button" class="btn btn-ghost-minimal btn-sm px-2 ctrl-edit-stu-enr-btn" data-stu-id="${escapeHtml(stu.id)}" ${!navigator.onLine ? 'disabled' : ''}>
                                                        Assign Subjects
                                                    </button>
                                                </td>
                                            </tr>
                                        `;
                                    }).join('')}
                                </tbody>
                            </table>
                        </div>
                    `}
                </div>
            `;

            bodyEl.querySelector('#ctrl-enr-year')?.addEventListener('change', async (e) => {
                selectedYear = e.target.value.trim();
                if (selectedYear) {
                    const fetchedTerms = await fetchTermsForSession(tenant, selectedYear);
                    const termLabels = fetchedTerms.map((t) => typeof t === 'object' ? (t.id || t.label) : t);
                    if (!termLabels.includes(selectedTerm) && termLabels.length > 0) {
                        const active = fetchedTerms.find((t) => t.is_active);
                        selectedTerm = active ? (active.id || active.label) : termLabels[0];
                    }
                }
                await fetchEnrollmentsForTerm();
                draw();
            });
            bodyEl.querySelector('#ctrl-enr-term')?.addEventListener('change', async (e) => {
                selectedTerm = e.target.value;
                await fetchEnrollmentsForTerm();
                draw();
            });
            bodyEl.querySelector('#ctrl-enr-arm')?.addEventListener('change', (e) => {
                selectedArmId = e.target.value;
                draw();
            });

            bodyEl.querySelectorAll('.ctrl-edit-stu-enr-btn').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const stu = armStudents.find((s) => s.id === btn.dataset.stuId);
                    if (stu) openStudentSubjectDrawer(stu, activeArm, enrByStudent.get(stu.id) || null);
                });
            });

            bodyEl.querySelectorAll('.ctrl-approve-enr-btn').forEach((btn) => {
                btn.addEventListener('click', async () => {
                    setButtonLoading(btn, true, '...');
                    try {
                        const res = await fetch('/api/v1/controls/subject-enrollments/bulk', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                                action: 'set_approval',
                                enrollment_id: btn.dataset.enrId,
                                approval_status: 'approved'
                            })
                        });
                        const data = await res.json();
                        if (!res.ok) throw new Error(data.error || 'Approval failed.');
                        await fetchEnrollmentsForTerm();
                        toast.success('Enrollment approved', 'Student subject registration is now approved.');
                        draw();
                    } catch (err) {
                        toast.error('Approval failed', err.message);
                        setButtonLoading(btn, false);
                    }
                });
            });

            bodyEl.querySelector('#ctrl-bulk-assign-btn')?.addEventListener('click', () => {
                if (!activeArm) return;
                const compSet = new Set(armPol.has_compulsory_subjects ? armPol.compulsory_subject_ids : []);
                openSlideOver({
                    title: `Bulk Assign \u2014 ${activeArm.level_name} ${activeArm.arm_label}`,
                    subtitle: `${selectedTerm} (${selectedYear}) \u00b7 Applies to all ${armStudents.length} active students`,
                    kicker: 'BATCH OPERATIONS',
                    icon: 'layers',
                    size: 'md',
                    expandable: true,
                    bodyHtml: `
                        <p class="small text-muted-ink mb-3">
                            Select the subjects to assign to every active student in <strong class="text-white">${escapeHtml(activeArm.level_name)} ${escapeHtml(activeArm.arm_label)}</strong> for <strong class="text-white">${escapeHtml(selectedTerm)}</strong>.
                        </p>
                        <div class="d-flex flex-column gap-2">
                            ${subjects.map((sub) => {
                                const isComp = compSet.has(sub.id);
                                return `
                                    <label class="surface-inset p-2 px-3 d-flex align-items-center justify-content-between gap-2 mb-0" style="cursor:pointer;">
                                        <span class="d-flex align-items-center gap-2 min-w-0">
                                            <input type="checkbox" class="form-check-input mt-0 bulk-subj-chk" value="${escapeHtml(sub.id)}" ${isComp ? 'checked' : ''} />
                                            <span class="small text-white text-truncate">${escapeHtml(sub.name)}</span>
                                        </span>
                                        ${isComp ? '<span class="lobey-pill text-white" style="font-size:0.65rem;">Compulsory</span>' : '<span class="text-subtle-ink" style="font-size:0.68rem;">Elective</span>'}
                                    </label>
                                `;
                            }).join('')}
                        </div>
                    `,
                    footerHtml: `
                        <button type="button" class="btn btn-ghost-minimal btn-sm px-3" data-drawer-close>Cancel</button>
                        <button type="button" id="bulk-assign-confirm-btn" class="btn btn-primary-minimal btn-sm px-4">Apply to ${armStudents.length} Students</button>
                    `,
                    onMount: ({ bodyEl: dBody, el, close }) => {
                        el.querySelector('#bulk-assign-confirm-btn')?.addEventListener('click', async (ev) => {
                            const btn = ev.currentTarget;
                            const chosen = [...dBody.querySelectorAll('.bulk-subj-chk:checked')].map((c) => c.value);
                            if (chosen.length === 0) {
                                toast.warning('No subjects selected', 'Choose at least one subject to assign.');
                                return;
                            }
                            setButtonLoading(btn, true, 'Assigning...');
                            try {
                                const res = await fetch('/api/v1/controls/subject-enrollments/bulk', {
                                    method: 'POST',
                                    headers: { 'Content-Type': 'application/json' },
                                    body: JSON.stringify({
                                        action: 'bulk_class',
                                        class_arm_id: activeArm.id,
                                        academic_year: selectedYear,
                                        term_label: selectedTerm,
                                        subject_ids: chosen
                                    })
                                });
                                const data = await res.json();
                                if (!res.ok) throw new Error(data.error || 'Bulk assignment failed.');
                                await fetchEnrollmentsForTerm();
                                toast.success('Class subjects assigned', `Assigned ${chosen.length} subjects to ${data.assigned_students} students.`);
                                close();
                                draw();
                            } catch (err) {
                                toast.error('Bulk assign failed', err.message);
                                setButtonLoading(btn, false);
                            }
                        });
                    }
                });
            });
        }
        bindCollapsibleSections(container);
    }

    draw();
}
