import { db } from '../db.js';
import { enqueueMutation } from '../sync.js';
import {
    canAccessPage,
    canPerformAction,
    getDataScope,
    filterScopedClassArms,
    filterScopedSubjects,
    filterScopedStudents
} from '../ui/permissions.js';
import { toast } from '../ui/notifications.js';
import { setButtonLoading, renderOfflineGuardrail, renderCollapsibleSection, bindCollapsibleSections, debounce, delegateEvent } from '../ui/components.js';
import { confirmAction, DrawerManager, renderBsCollapse } from '../ui/disclosure.js';
import { cleanTooltips } from '../ui/tooltip.js';
import { renderIcon } from '../ui/icons.js';
import { openMenu } from '../ui/overlays.js';
import { getAvailableSessions, fetchTermsForSession } from './academic-session.js';

function esc(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function computeGrade(total, gradingScale) {
    const score = Number(total) || 0;
    const scale = Array.isArray(gradingScale) ? gradingScale : [];
    for (const band of scale) {
        const min = Number(band.min ?? 0);
        const max = Number(band.max ?? 100);
        if (score >= min && score <= max + 0.09) {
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

function downloadCsv(filename, headers, rows) {
    const escCsv = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [
        headers.map(escCsv).join(','),
        ...rows.map((r) => r.map(escCsv).join(','))
    ];
    const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
}

export async function renderAcademicsModule(container, { tenant, operator, initialArmId = '', initialSubtab = '', onTenantUpdated }) {
    const state = {
        subtab: initialSubtab || 'students', // students | classes | assessments | attendance
        search: '',
        filterClassId: initialArmId || 'ALL',
        academicYear: tenant.curriculum?.calendar?.current_session || '2026/2027',
        termLabel: tenant.curriculum?.calendar?.active_term || tenant.curriculum?.calendar?.labels?.[0] || 'First Term',
        selectedClassId: initialArmId || '',
        selectedSubjectId: '',
        attendanceDate: new Date().toISOString().slice(0, 10),
        showWeightsEditor: false
    };

    async function loadData() {
        const [rawArms, rawSubjects, rawStudents, rawAssessments, rawAttendance] = await Promise.all([
            db.class_arms.where('tenant_id').equals(tenant.id).toArray(),
            db.subjects.where('tenant_id').equals(tenant.id).toArray(),
            db.students.where('tenant_id').equals(tenant.id).toArray(),
            db.assessments.where('tenant_id').equals(tenant.id).toArray(),
            db.attendance_logs.where('tenant_id').equals(tenant.id).toArray()
        ]);

        const classArms = filterScopedClassArms(
            rawArms.filter(r => !r.is_deleted).sort((a, b) =>
                `${a.level_name} ${a.arm_label}`.localeCompare(`${b.level_name} ${b.arm_label}`)
            ),
            operator
        );
        const subjects = filterScopedSubjects(
            rawSubjects.filter(r => !r.is_deleted).sort((a, b) => a.name.localeCompare(b.name)),
            operator
        );
        const students = filterScopedStudents(
            rawStudents.filter(r => !r.is_deleted).sort((a, b) =>
                `${a.last_name} ${a.first_name}`.localeCompare(`${b.last_name} ${b.first_name}`)
            ),
            operator
        );
        const assessments = rawAssessments.filter(r => !r.is_deleted);
        const attendance = rawAttendance.filter(r => !r.is_deleted);

        if (!state.selectedClassId && classArms.length > 0) {
            state.selectedClassId = classArms[0].id;
        }
        if (!state.selectedSubjectId && subjects.length > 0) {
            state.selectedSubjectId = subjects[0].id;
        }

        return { classArms, subjects, students, assessments, attendance };
    }

    async function render() {
        cleanTooltips(container);
        const { classArms, subjects, students, assessments, attendance } = await loadData();
        const classMap = new Map(classArms.map(c => [c.id, `${c.level_name} ${c.arm_label}`]));
        const sessions = getAvailableSessions(tenant);

        // Ensure session is selected before terms are fetched
        let terms = [];
        if (state.academicYear) {
            terms = await fetchTermsForSession(tenant, state.academicYear);
            const termLabels = terms.map(t => typeof t === 'object' ? (t.id || t.label) : t);
            if (!termLabels.includes(state.termLabel) && termLabels.length > 0) {
                const active = terms.find(t => t.is_active);
                state.termLabel = active ? (active.id || active.label) : termLabels[0];
            }
        }
        const stages = tenant.curriculum?.levels?.stages || [];
        const columns = tenant.curriculum?.assessments?.columns || [];
        const gradingScale = tenant.curriculum?.grading || [];

        const allowedTabs = [
            canAccessPage(operator, 'academics.students') ? 'students' : null,
            canAccessPage(operator, 'academics.classes') ? 'classes' : null,
            canAccessPage(operator, 'academics.gradebook') ? 'assessments' : null,
            canAccessPage(operator, 'academics.attendance') ? 'attendance' : null
        ].filter(Boolean);
        if (allowedTabs.length > 0 && !allowedTabs.includes(state.subtab)) {
            state.subtab = allowedTabs[0];
        }
        const activeScope = getDataScope(operator);
        const scopeTag = activeScope !== 'all'
            ? ` \u2022 <span class="font-mono-subtle text-white">${esc(activeScope.replace(/_/g, ' '))}</span>`
            : '';

        container.innerHTML = `
            <div class="d-flex flex-wrap justify-content-between align-items-center gap-3 mb-4">
                <div>
                    <h2 class="font-editorial h2 text-white mb-1">Academics &amp; Directory</h2>
                    <p class="text-muted-ink small mb-0">${esc(tenant.curriculum?.name || 'Active Curriculum')} \u2022 Offline-first academic records${scopeTag}</p>
                </div>
                <div class="lobey-subtabs" role="tablist" aria-label="Academics sections">
                    ${allowedTabs.includes('students') ? `
                        <button type="button" class="lobey-subtab ${state.subtab === 'students' ? 'active' : ''}" data-acad-tab="students" data-tooltip="Student Roster&#10;${students.length} enrolled students" data-tooltip-pos="bottom">
                            ${renderIcon('students', { size: 15 })} Students <span class="tabular-nums">(${students.length})</span>
                        </button>
                    ` : ''}
                    ${allowedTabs.includes('classes') ? `
                        <button type="button" class="lobey-subtab ${state.subtab === 'classes' ? 'active' : ''}" data-acad-tab="classes" data-tooltip="Classes &amp; Subjects&#10;Arms, streams &amp; curricula" data-tooltip-pos="bottom">
                            ${renderIcon('layers', { size: 15 })} Classes &amp; Subjects
                        </button>
                    ` : ''}
                    ${allowedTabs.includes('assessments') ? `
                        <button type="button" class="lobey-subtab ${state.subtab === 'assessments' ? 'active' : ''}" data-acad-tab="assessments" data-tooltip="Assessment Score Grid&#10;Continuous assessments &amp; exams" data-tooltip-pos="bottom">
                            ${renderIcon('table', { size: 15 })} Assessment Grid
                        </button>
                    ` : ''}
                    ${allowedTabs.includes('attendance') ? `
                        <button type="button" class="lobey-subtab ${state.subtab === 'attendance' ? 'active' : ''}" data-acad-tab="attendance" data-tooltip="Attendance Registry&#10;Daily records &amp; term tallies" data-tooltip-pos="bottom">
                            ${renderIcon('clipboard-check', { size: 15 })} Attendance
                        </button>
                    ` : ''}
                </div>
            </div>

            <div id="acad-view-body"></div>
        `;

        container.querySelectorAll('[data-acad-tab]').forEach(btn => {
            btn.addEventListener('click', () => {
                state.subtab = btn.dataset.acadTab;
                render();
            });
        });

        const body = container.querySelector('#acad-view-body');
        if (state.subtab === 'students') {
            renderStudentsTab(body, { classArms, students, classMap });
        } else if (state.subtab === 'classes') {
            renderClassesTab(body, { classArms, subjects, stages });
        } else if (state.subtab === 'assessments') {
            renderAssessmentsTab(body, { classArms, subjects, students, assessments, terms, sessions, columns, gradingScale });
        } else if (state.subtab === 'attendance') {
            renderAttendanceTab(body, { classArms, students, attendance });
        }
    }

    // ------------------------------------------------------------------------
    // SUB-TAB 1: STUDENT DIRECTORY & OFFLINE ADMISSIONS
    // ------------------------------------------------------------------------
    function renderStudentsTab(body, { classArms, students, classMap }) {
        const filtered = students.filter(s => {
            const matchClass = state.filterClassId === 'ALL' || s.class_arm_id === state.filterClassId;
            const q = state.search.trim().toLowerCase();
            const matchSearch = !q ||
                `${s.first_name} ${s.last_name}`.toLowerCase().includes(q) ||
                (s.admission_no || '').toLowerCase().includes(q) ||
                (s.guardian_name || '').toLowerCase().includes(q);
            return matchClass && matchSearch;
        });

        const nextAdmNo = `STD-${String(students.length + 1).padStart(4, '0')}`;

        const openStudentProfileDrawer = (stu) => {
            if (!stu) return;
            DrawerManager.open({
                title: `${stu.first_name} ${stu.last_name}`,
                subtitle: `${stu.admission_no} \u00b7 ${classMap.get(stu.class_arm_id) || 'Unassigned'}`,
                kicker: 'STUDENT RECORD',
                icon: 'students',
                badge: stu.status || 'active',
                size: 'md',
                expandable: true,
                trackDirty: false,
                tabs: [
                    { id: 'bio', label: 'Identity & Bio', icon: 'user' },
                    { id: 'academic', label: 'Academic Placement', icon: 'academics' },
                    { id: 'guardian', label: 'Guardian & Health', icon: 'shield-check' }
                ],
                menuItems: [
                    {
                        label: 'Open Class Gradebook',
                        icon: 'academics',
                        onSelect: () => {
                            DrawerManager.close(true);
                            state.selectedClassId = stu.class_arm_id || state.selectedClassId;
                            state.subtab = 'assessments';
                            render();
                        }
                    },
                    {
                        label: 'Copy Admission No.',
                        icon: 'copy',
                        onSelect: () => {
                            navigator.clipboard?.writeText(stu.admission_no);
                            toast.success('Copied', `Admission number ${stu.admission_no} copied to clipboard.`);
                        }
                    },
                    { divider: true },
                    {
                        label: 'Print Profile Sheet',
                        icon: 'printer',
                        onSelect: () => window.print()
                    }
                ],
                bodyHtml: `
                    <!-- Tab 1: Bio -->
                    <div data-drawer-tab-pane="bio" class="d-flex flex-column gap-2">
                        <div class="list-row-item d-flex justify-content-between small">
                            <span class="text-muted-ink">Full Name</span>
                            <span class="fw-semibold text-white">${esc(stu.first_name)} ${esc(stu.last_name)}</span>
                        </div>
                        <div class="list-row-item d-flex justify-content-between small">
                            <span class="text-muted-ink">Admission No.</span>
                            <span class="font-mono-subtle tabular-nums text-white">${esc(stu.admission_no)}</span>
                        </div>
                        <div class="list-row-item d-flex justify-content-between small">
                            <span class="text-muted-ink">Gender</span>
                            <span class="text-white">${stu.gender === 'F' ? 'Female' : 'Male'}</span>
                        </div>
                        ${stu.date_of_birth ? `
                            <div class="list-row-item d-flex justify-content-between small">
                                <span class="text-muted-ink">Date of Birth</span>
                                <span class="font-mono-subtle tabular-nums text-white">${esc(stu.date_of_birth)}</span>
                            </div>
                        ` : ''}
                        <div class="list-row-item d-flex justify-content-between small">
                            <span class="text-muted-ink">Enrollment Status</span>
                            <span class="badge bg-success bg-opacity-25 text-success">${esc(stu.status || 'Active')}</span>
                        </div>
                    </div>

                    <!-- Tab 2: Academic Placement -->
                    <div data-drawer-tab-pane="academic" class="d-none d-flex flex-column gap-2">
                        <div class="list-row-item d-flex justify-content-between small">
                            <span class="text-muted-ink">Class Arm</span>
                            <span class="text-white fw-medium">${esc(classMap.get(stu.class_arm_id) || 'Unassigned')}</span>
                        </div>
                        <div class="list-row-item d-flex justify-content-between small">
                            <span class="text-muted-ink">Enrolled Academic Year</span>
                            <span class="font-mono-subtle tabular-nums text-white">${esc(state.academicYear || 'Current')}</span>
                        </div>
                        <div class="surface-inset p-3 rounded mt-2">
                            <div class="d-flex align-items-center justify-content-between mb-2">
                                <span class="small fw-semibold text-white">Continuous Assessment Quick Link</span>
                            </div>
                            <p class="small text-muted-ink mb-2">Jump straight to this student's broadsheet column in the assessment grid.</p>
                            <button type="button" class="btn btn-secondary-minimal btn-sm w-100" id="acad-prof-gradebook-tab">
                                ${renderIcon('academics', { size: 14 })}<span class="ms-1">Open Class Gradebook</span>
                            </button>
                        </div>
                    </div>

                    <!-- Tab 3: Guardian & Health -->
                    <div data-drawer-tab-pane="guardian" class="d-none d-flex flex-column gap-2">
                        <div class="list-row-item d-flex justify-content-between small">
                            <span class="text-muted-ink">Primary Guardian</span>
                            <span class="text-white fw-medium">${esc(stu.guardian_name || '\u2014')}</span>
                        </div>
                        ${stu.guardian_phone ? `
                            <div class="list-row-item d-flex justify-content-between small">
                                <span class="text-muted-ink">Guardian Phone</span>
                                <a href="tel:${esc(stu.guardian_phone)}" class="font-mono-subtle tabular-nums text-primary text-decoration-none">${esc(stu.guardian_phone)}</a>
                            </div>
                        ` : ''}
                        ${stu.secondary_guardian ? `
                            <div class="list-row-item d-flex justify-content-between small">
                                <span class="text-muted-ink">Secondary Contact</span>
                                <span class="text-white">${esc(stu.secondary_guardian)}</span>
                            </div>
                        ` : ''}
                        <div class="surface-inset p-3 rounded mt-2">
                            <span class="text-muted-ink small d-block mb-1">Medical Notes &amp; Allergies</span>
                            <span class="text-white small">${stu.medical_notes ? esc(stu.medical_notes) : 'No special medical instructions on file.'}</span>
                        </div>
                    </div>
                `,
                footerHtml: `
                    <button type="button" class="btn btn-ghost-minimal btn-sm px-3" data-drawer-close>Close</button>
                    <button type="button" class="btn btn-primary-minimal btn-sm px-3" id="acad-prof-gradebook">Open Gradebook</button>
                `,
                onMount: ({ bodyEl, footerEl, close }) => {
                    const jumpGradebook = () => {
                        close(true);
                        state.selectedClassId = stu.class_arm_id || state.selectedClassId;
                        state.subtab = 'assessments';
                        render();
                    };
                    footerEl.querySelector('#acad-prof-gradebook')?.addEventListener('click', jumpGradebook);
                    bodyEl.querySelector('#acad-prof-gradebook-tab')?.addEventListener('click', jumpGradebook);
                }
            });
        };

        const openAdmitDrawer = () => {
            DrawerManager.open({
                title: 'Admit Student Offline',
                subtitle: 'Saved immediately to this device and synced automatically',
                kicker: 'NEW ADMISSION',
                icon: 'user-plus',
                size: 'md',
                expandable: true,
                tabs: [
                    { id: 'identity', label: 'Identity & Arm', icon: 'user' },
                    { id: 'guardian', label: 'Guardian & Health', icon: 'shield-check' }
                ],
                menuItems: [
                    {
                        label: 'Auto-Generate Adm No.',
                        icon: 'hash',
                        onSelect: () => {
                            const input = document.querySelector('#admit-student-form input[name="admission_no"]');
                            if (input) {
                                input.value = `STD-${String(students.length + 1).padStart(4, '0')}`;
                                toast.info('Refreshed', 'Admission number refreshed.');
                            }
                        }
                    },
                    { divider: true },
                    {
                        label: 'Clear Form Fields',
                        icon: 'trash',
                        danger: true,
                        onSelect: () => {
                            const form = document.querySelector('#admit-student-form');
                            form?.reset();
                            toast.info('Cleared', 'Form fields cleared.');
                        }
                    }
                ],
                bodyHtml: `
                    ${classArms.length === 0 ? `
                        <div class="p-3 rounded border border-warning border-opacity-25 small text-warning mb-3" style="background: var(--lobey-bg-canvas);">
                            Create at least one Class Arm in <strong>Classes &amp; Subjects</strong> before admitting students.
                        </div>
                    ` : ''}
                    <form id="admit-student-form">
                        <!-- Subtab 1: Identity & Arm -->
                        <div data-drawer-tab-pane="identity">
                            <div class="mb-3">
                                <label class="lobey-label">Admission No.</label>
                                <input name="admission_no" required value="${esc(nextAdmNo)}" class="form-control lobey-input font-mono-subtle tabular-nums" />
                            </div>
                            <div class="row g-2 mb-3">
                                <div class="col-6">
                                    <label class="lobey-label">First Name</label>
                                    <input name="first_name" required autofocus placeholder="Ada" class="form-control lobey-input" />
                                </div>
                                <div class="col-6">
                                    <label class="lobey-label">Last Name</label>
                                    <input name="last_name" required placeholder="Okafor" class="form-control lobey-input" />
                                </div>
                            </div>
                            <div class="row g-2 mb-3">
                                <div class="col-5">
                                    <label class="lobey-label">Gender</label>
                                    <select name="gender" class="form-select lobey-input">
                                        <option value="F">Female</option>
                                        <option value="M">Male</option>
                                    </select>
                                </div>
                                <div class="col-7">
                                    <label class="lobey-label">Class Arm</label>
                                    <select name="class_arm_id" required class="form-select lobey-input">
                                        ${classArms.map(c => `<option value="${esc(c.id)}">${esc(c.level_name)} ${esc(c.arm_label)}</option>`).join('')}
                                    </select>
                                </div>
                            </div>
                            <div class="mb-3">
                                <label class="lobey-label">Date of Birth (Optional)</label>
                                <input name="date_of_birth" type="date" class="form-control lobey-input" />
                            </div>
                        </div>

                        <!-- Subtab 2: Guardian & Health -->
                        <div data-drawer-tab-pane="guardian" class="d-none">
                            <div class="row g-2 mb-3">
                                <div class="col-6">
                                    <label class="lobey-label">Guardian Name</label>
                                    <input name="guardian_name" placeholder="Mrs. Okafor" class="form-control lobey-input" />
                                </div>
                                <div class="col-6">
                                    <label class="lobey-label">Guardian Phone</label>
                                    <input name="guardian_phone" placeholder="+234..." class="form-control lobey-input font-mono-subtle" />
                                </div>
                            </div>
                            <div class="mb-3">
                                <label class="lobey-label">Secondary Guardian / Emergency Contact</label>
                                <input name="secondary_guardian" placeholder="Mr. Okafor \u00b7 +234..." class="form-control lobey-input" />
                            </div>
                            <div class="mb-3">
                                <label class="lobey-label">Medical Notes / Allergies</label>
                                <textarea name="medical_notes" rows="3" placeholder="Asthma inhaler, nut allergy, blood group..." class="form-control lobey-input"></textarea>
                            </div>
                        </div>
                    </form>
                `,
                footerHtml: `
                    <button type="button" class="btn btn-ghost-minimal btn-sm px-3" data-drawer-close>Cancel</button>
                    <button type="submit" form="admit-student-form" id="admit-submit-btn" class="btn btn-primary-minimal btn-sm px-4 d-inline-flex align-items-center justify-content-center gap-2" ${classArms.length === 0 ? 'disabled' : ''}>
                        ${renderIcon('plus', { size: 15 })}<span>Admit Student</span>
                    </button>
                `,
                onMount: ({ bodyEl, footerEl, markDirty, close }) => {
                    bindCollapsibleSections(bodyEl);
                    bodyEl.querySelector('#admit-student-form')?.addEventListener('submit', async (e) => {
                        e.preventDefault();
                        const submitBtn = footerEl.querySelector('#admit-submit-btn');
                        const fd = new FormData(e.target);
                        const now = Date.now();
                        setButtonLoading(submitBtn, true, 'Saving...');
                        const student = {
                            id: crypto.randomUUID(),
                            tenant_id: tenant.id,
                            admission_no: String(fd.get('admission_no') || '').trim(),
                            first_name: String(fd.get('first_name') || '').trim(),
                            last_name: String(fd.get('last_name') || '').trim(),
                            gender: fd.get('gender') === 'F' ? 'F' : 'M',
                            date_of_birth: String(fd.get('date_of_birth') || '').trim() || null,
                            class_arm_id: String(fd.get('class_arm_id') || ''),
                            guardian_name: String(fd.get('guardian_name') || '').trim() || null,
                            guardian_phone: String(fd.get('guardian_phone') || '').trim() || null,
                            secondary_guardian: String(fd.get('secondary_guardian') || '').trim() || null,
                            medical_notes: String(fd.get('medical_notes') || '').trim() || null,
                            status: 'active',
                            updated_at: now,
                            is_deleted: 0
                        };

                        await db.students.put(student);
                        await enqueueMutation({
                            tenantId: tenant.id,
                            userId: operator.id,
                            moduleSlug: 'core_directory',
                            entityTable: 'students',
                            entityId: student.id,
                            action: 'upsert',
                            payload: student,
                            label: `Admit ${student.first_name} ${student.last_name}`
                        });
                        markDirty(false);
                        toast.success('Student admitted', `${student.first_name} ${student.last_name} (${student.admission_no}) saved to device.`);
                        close(true);
                        render();
                    });
                }
            });
        };

        const isFiltered = state.filterClassId && state.filterClassId !== 'ALL';
        const activeClassLabel = isFiltered ? (classMap.get(state.filterClassId) || 'Class Arm') : 'All Classes';

        body.innerHTML = `
            <div class="surface-card p-4">
                <div class="d-flex flex-wrap gap-2 justify-content-between align-items-center mb-3">
                    <div class="d-flex flex-wrap gap-2 align-items-center flex-grow-1">
                        <div class="lobey-search-pill flex-grow-1" style="max-width: 260px;">
                            ${renderIcon('search', { size: 15, className: 'text-subtle-ink' })}
                            <input id="student-search-input" type="search" value="${esc(state.search)}" placeholder="Search name, admission no., guardian..." />
                        </div>
                        <button type="button" id="acad-stu-tools-btn" class="lobey-menu-trigger d-inline-flex align-items-center gap-2" aria-haspopup="menu" aria-expanded="false">
                            ${renderIcon('sliders', { size: 14 })}
                            <span>Filters &amp; Tools</span>
                            ${isFiltered ? `<span class="badge bg-primary-subtle text-primary border border-primary border-opacity-25" style="font-size:0.68rem; padding: 0.15rem 0.4rem;">${esc(activeClassLabel)}</span>` : ''}
                            <span class="lobey-menu-caret">${renderIcon('chevron-down', { size: 13 })}</span>
                        </button>
                        ${isFiltered ? `
                            <button type="button" id="acad-stu-reset-filter-btn" class="btn btn-ghost-minimal btn-sm py-1 px-2 text-muted-ink" data-tooltip="Show all class arms" data-tooltip-pos="top" aria-label="Clear class filter">
                                <i class="fa-solid fa-xmark me-1" aria-hidden="true"></i>Clear
                            </button>
                        ` : ''}
                    </div>
                    <button type="button" id="acad-open-admit-btn" class="btn btn-primary-minimal btn-sm px-3 py-2 d-inline-flex align-items-center gap-2" data-tooltip="Register and enroll a new student into the directory" data-tooltip-variant="primary" data-tooltip-pos="bottom">
                        ${renderIcon('user-plus', { size: 15 })}<span>Admit Student</span>
                    </button>
                </div>

                <div class="lobey-grid-scroll">
                    <table class="table lobey-table align-middle mb-0">
                        <thead>
                            <tr>
                                <th class="sticky-col" style="min-width: 195px;">Student</th>
                                <th style="min-width: 130px;">Adm. No</th>
                                <th style="min-width: 140px;">Class</th>
                                <th style="min-width: 150px;">Guardian</th>
                                <th class="text-end" style="min-width: 80px;">Action</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${filtered.map(s => `
                                <tr>
                                    <td class="sticky-col">
                                        <button type="button" class="btn btn-link p-0 text-start text-decoration-none acad-stu-profile-btn" data-id="${esc(s.id)}" data-tooltip="View student profile &amp; records" data-tooltip-pos="right">
                                            <div class="fw-medium text-white">${esc(s.first_name)} ${esc(s.last_name)}</div>
                                            <div class="text-subtle-ink small">${s.gender === 'F' ? 'Female' : 'Male'} \u2022 ${esc(s.status || 'active')}</div>
                                        </button>
                                    </td>
                                    <td class="font-mono-subtle tabular-nums text-muted-ink">${esc(s.admission_no)}</td>
                                    <td><span class="lobey-pill">${esc(classMap.get(s.class_arm_id) || 'Unassigned')}</span></td>
                                    <td class="small text-muted-ink">
                                        <div>${esc(s.guardian_name || '\u2014')}</div>
                                        <div class="text-subtle-ink font-mono-subtle">${esc(s.guardian_phone || '')}</div>
                                    </td>
                                    <td class="text-end">
                                        <button type="button" class="lobey-icon-btn acad-stu-menu-btn" data-id="${esc(s.id)}" data-tooltip="Student actions" data-tooltip-pos="left" aria-label="Student actions" aria-haspopup="menu" aria-expanded="false">
                                            ${renderIcon('more-horizontal', { size: 16 })}
                                        </button>
                                    </td>
                                </tr>
                            `).join('') || `
                                <tr>
                                    <td colspan="5" class="text-center text-muted-ink small py-5">No students found. Click <strong>Admit Student</strong> to add your first record.</td>
                                </tr>
                            `}
                        </tbody>
                    </table>
                </div>
            </div>
        `;

        body.querySelector('#acad-open-admit-btn')?.addEventListener('click', openAdmitDrawer);

        // Event Delegation: Attach a single listener to parent body rather than binding hundreds of row buttons
        delegateEvent(body, 'click', '.acad-stu-profile-btn', (e, btn) => {
            const target = students.find(s => s.id === btn.dataset.id);
            if (target) openStudentProfileDrawer(target);
        });

        // Debounced search input (300ms) to prevent spamming the DOM and layout recalculations
        const debouncedStudentSearch = debounce((query) => {
            state.search = query;
            renderStudentsTab(body, { classArms, students, classMap });
            const el = body.querySelector('#student-search-input');
            if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
        }, 300);

        body.querySelector('#student-search-input')?.addEventListener('input', (e) => {
            debouncedStudentSearch(e.target.value);
        });

        body.querySelector('#acad-stu-reset-filter-btn')?.addEventListener('click', () => {
            state.filterClassId = 'ALL';
            renderStudentsTab(body, { classArms, students, classMap });
        });

        body.querySelector('#acad-stu-tools-btn')?.addEventListener('click', (e) => {
            openMenu({
                trigger: e.currentTarget,
                width: 256,
                items: [
                    { type: 'label', label: 'Filter Directory' },
                    {
                        label: 'Filter by Class Arm',
                        subtitle: isFiltered ? activeClassLabel : 'All Class Arms',
                        icon: 'layers',
                        submenu: [
                            {
                                label: `All Class Arms (${students.length})`,
                                active: !isFiltered,
                                icon: !isFiltered ? 'check' : undefined,
                                onSelect: () => {
                                    state.filterClassId = 'ALL';
                                    renderStudentsTab(body, { classArms, students, classMap });
                                }
                            },
                            ...classArms.map((c) => ({
                                label: `${c.level_name} ${c.arm_label}`,
                                active: state.filterClassId === c.id,
                                icon: state.filterClassId === c.id ? 'check' : undefined,
                                onSelect: () => {
                                    state.filterClassId = c.id;
                                    renderStudentsTab(body, { classArms, students, classMap });
                                }
                            }))
                        ]
                    },
                    { type: 'divider' },
                    {
                        label: 'Directory Actions & Export',
                        icon: 'printer',
                        submenu: [
                            {
                                label: 'Print Student Directory',
                                icon: 'printer',
                                onSelect: () => window.print()
                            },
                            {
                                label: 'Export Student CSV',
                                icon: 'download',
                                onSelect: () => {
                                    const rows = filtered.map((s) => [
                                        s.admission_no || '',
                                        s.first_name || '',
                                        s.last_name || '',
                                        s.gender === 'F' ? 'Female' : 'Male',
                                        classMap.get(s.class_arm_id) || 'Unassigned',
                                        s.guardian_name || '',
                                        s.guardian_phone || '',
                                        s.status || 'active'
                                    ]);
                                    downloadCsv(
                                        `students-directory-${new Date().toISOString().slice(0, 10)}.csv`,
                                        ['Admission No', 'First Name', 'Last Name', 'Gender', 'Class Arm', 'Guardian Name', 'Guardian Phone', 'Status'],
                                        rows
                                    );
                                    toast.success('Directory Exported', `${rows.length} students exported to CSV.`);
                                }
                            }
                        ]
                    },
                    {
                        label: 'Admit New Student',
                        icon: 'user-plus',
                        onSelect: openAdmitDrawer
                    },
                    ...(isFiltered ? [
                        { type: 'divider' },
                        {
                            label: 'Reset Filter',
                            icon: 'refresh',
                            danger: true,
                            onSelect: () => {
                                state.filterClassId = 'ALL';
                                renderStudentsTab(body, { classArms, students, classMap });
                            }
                        }
                    ] : [])
                ]
            });
        });

        delegateEvent(body, 'click', '.acad-stu-menu-btn', (e, btn) => {
            const target = students.find(s => s.id === btn.dataset.id);
            if (!target) return;
            openMenu({
                trigger: btn,
                    width: 210,
                    items: [
                        {
                            label: 'View Student Profile',
                            icon: 'students',
                            onSelect: () => openStudentProfileDrawer(target)
                        },
                        {
                            label: 'Open Assessment Grid',
                            icon: 'table',
                            onSelect: () => {
                                state.selectedClassId = target.class_arm_id || state.selectedClassId;
                                state.subtab = 'assessments';
                                render();
                            }
                        },
                        {
                            label: 'Log Attendance',
                            icon: 'clipboard-check',
                            onSelect: () => {
                                state.selectedClassId = target.class_arm_id || state.selectedClassId;
                                state.subtab = 'attendance';
                                render();
                            }
                        },
                        { type: 'divider' },
                        {
                            label: 'Archive Student',
                            icon: 'trash',
                            danger: true,
                            onSelect: async () => {
                                const ok = await confirmAction({
                                    title: 'Archive student record?',
                                    message: `Remove ${target.first_name} ${target.last_name} from the active directory? Historical records stay preserved.`,
                                    detail: target.admission_no,
                                    confirmLabel: 'Archive Student',
                                    destructive: true
                                });
                                if (!ok) return;
                                const tomb = { ...target, is_deleted: 1, updated_at: Date.now() };
                                await db.students.put(tomb);
                                await enqueueMutation({
                                    tenantId: tenant.id,
                                    userId: operator.id,
                                    moduleSlug: 'core_directory',
                                    entityTable: 'students',
                                    entityId: tomb.id,
                                    action: 'delete',
                                    payload: tomb,
                                    label: `Archive ${target.first_name} ${target.last_name}`
                                });
                                toast.warning('Student archived', `${target.first_name} ${target.last_name} removed from active directory.`);
                                render();
                            }
                        }
                    ]
                });
        });
    }

    // ------------------------------------------------------------------------
    // SUB-TAB 2: CLASS ARMS & SUBJECTS SETUP (Slide-Over Drawers + Menus)
    // ------------------------------------------------------------------------
    function renderClassesTab(body, { classArms, subjects, stages }) {
        const levelOptions = stages.flatMap(st =>
            (st.classes || []).map(lvl => ({ stage: st.stage, level: lvl }))
        );

        const openAddClassDrawer = () => {
            DrawerManager.open({
                title: 'Add Class Arm',
                subtitle: `Mapped from ${tenant.curriculum?.code || 'Curriculum'}`,
                kicker: 'ACADEMIC STRUCTURE',
                icon: 'layers',
                size: 'sm',
                bodyHtml: `
                    <form id="add-class-form">
                        <div class="mb-3">
                            <label class="lobey-label">Curriculum Level</label>
                            <select name="level_combo" required class="form-select lobey-input">
                                ${levelOptions.length > 0
                                    ? levelOptions.map(o => `<option value="${esc(o.stage)}||${esc(o.level)}">${esc(o.level)} (${esc(o.stage)})</option>`).join('')
                                    : '<option value="General||Grade 1">Grade 1</option>'}
                            </select>
                        </div>
                        <div>
                            <label class="lobey-label">Arm Label</label>
                            <input name="arm_label" required autofocus value="A" placeholder="A / Gold / Science" class="form-control lobey-input" />
                        </div>
                    </form>
                `,
                footerHtml: `
                    <button type="button" class="btn btn-ghost-minimal btn-sm px-3" data-drawer-close>Cancel</button>
                    <button type="submit" form="add-class-form" id="add-class-submit-btn" class="btn btn-primary-minimal btn-sm px-4">Save Class Arm</button>
                `,
                onMount: ({ bodyEl, footerEl, markDirty, close }) => {
                    bodyEl.querySelector('#add-class-form')?.addEventListener('submit', async (e) => {
                        e.preventDefault();
                        const submitBtn = footerEl.querySelector('#add-class-submit-btn');
                        setButtonLoading(submitBtn, true, 'Saving...');
                        const fd = new FormData(e.target);
                        const [stageName, levelName] = String(fd.get('level_combo') || 'General||Class 1').split('||');
                        const armLabel = String(fd.get('arm_label') || 'A').trim();
                        const arm = {
                            id: crypto.randomUUID(),
                            tenant_id: tenant.id,
                            stage_name: stageName,
                            level_name: levelName,
                            arm_label: armLabel,
                            capacity: 40,
                            updated_at: Date.now(),
                            is_deleted: 0
                        };
                        await db.class_arms.put(arm);
                        await enqueueMutation({
                            tenantId: tenant.id,
                            userId: operator.id,
                            moduleSlug: 'core_directory',
                            entityTable: 'class_arms',
                            entityId: arm.id,
                            action: 'upsert',
                            payload: arm
                        });
                        state.selectedClassId = arm.id;
                        markDirty(false);
                        toast.success('Class arm added', `${arm.level_name} ${arm.arm_label} saved to device.`);
                        close(true);
                        render();
                    });
                }
            });
        };

        const openAddSubjectDrawer = () => {
            DrawerManager.open({
                title: 'Add Subject',
                subtitle: 'Available across continuous assessment sheets and report cards',
                kicker: 'CURRICULUM',
                icon: 'academics',
                size: 'sm',
                bodyHtml: `
                    <form id="add-subject-form">
                        <div class="mb-3">
                            <label class="lobey-label">Short Code</label>
                            <input name="code" required autofocus placeholder="MTH" maxlength="16" class="form-control lobey-input font-mono-subtle text-uppercase" />
                        </div>
                        <div>
                            <label class="lobey-label">Subject Name</label>
                            <input name="name" required placeholder="Mathematics" class="form-control lobey-input" />
                        </div>
                    </form>
                `,
                footerHtml: `
                    <button type="button" class="btn btn-ghost-minimal btn-sm px-3" data-drawer-close>Cancel</button>
                    <button type="submit" form="add-subject-form" id="add-subject-submit-btn" class="btn btn-primary-minimal btn-sm px-4">Save Subject</button>
                `,
                onMount: ({ bodyEl, footerEl, markDirty, close }) => {
                    bodyEl.querySelector('#add-subject-form')?.addEventListener('submit', async (e) => {
                        e.preventDefault();
                        const submitBtn = footerEl.querySelector('#add-subject-submit-btn');
                        setButtonLoading(submitBtn, true, 'Saving...');
                        const fd = new FormData(e.target);
                        const sub = {
                            id: crypto.randomUUID(),
                            tenant_id: tenant.id,
                            code: String(fd.get('code') || '').trim().toUpperCase(),
                            name: String(fd.get('name') || '').trim(),
                            stage_scope: 'ALL',
                            updated_at: Date.now(),
                            is_deleted: 0
                        };
                        await db.subjects.put(sub);
                        await enqueueMutation({
                            tenantId: tenant.id,
                            userId: operator.id,
                            moduleSlug: 'core_academics',
                            entityTable: 'subjects',
                            entityId: sub.id,
                            action: 'upsert',
                            payload: sub
                        });
                        state.selectedSubjectId = sub.id;
                        markDirty(false);
                        toast.success('Subject added', `${sub.code} \u2014 ${sub.name} saved to device.`);
                        close(true);
                        render();
                    });
                }
            });
        };

        const seedPresetClasses = async () => {
            const existingKeys = new Set(classArms.map(c => `${c.level_name}::${c.arm_label}`.toLowerCase()));
            for (const opt of levelOptions) {
                const key = `${opt.level}::A`.toLowerCase();
                if (existingKeys.has(key)) continue;
                const arm = {
                    id: crypto.randomUUID(),
                    tenant_id: tenant.id,
                    stage_name: opt.stage,
                    level_name: opt.level,
                    arm_label: 'A',
                    capacity: 40,
                    updated_at: Date.now(),
                    is_deleted: 0
                };
                await db.class_arms.put(arm);
                await enqueueMutation({
                    tenantId: tenant.id,
                    userId: operator.id,
                    moduleSlug: 'core_directory',
                    entityTable: 'class_arms',
                    entityId: arm.id,
                    action: 'upsert',
                    payload: arm
                });
            }
            toast.success('Preset classes seeded', 'Curriculum class levels have been populated.');
            render();
        };

        const seedCoreSubjects = async () => {
            const defaults = [
                { code: 'MTH', name: 'Mathematics' },
                { code: 'ENG', name: 'English Language' },
                { code: 'SCI', name: 'Basic Science' },
                { code: 'ICT', name: 'Computer Studies' },
                { code: 'CIV', name: 'Civic Education' }
            ];
            const existing = new Set(subjects.map(s => s.code.toUpperCase()));
            for (const item of defaults) {
                if (existing.has(item.code)) continue;
                const sub = {
                    id: crypto.randomUUID(),
                    tenant_id: tenant.id,
                    code: item.code,
                    name: item.name,
                    stage_scope: 'ALL',
                    updated_at: Date.now(),
                    is_deleted: 0
                };
                await db.subjects.put(sub);
                await enqueueMutation({
                    tenantId: tenant.id,
                    userId: operator.id,
                    moduleSlug: 'core_academics',
                    entityTable: 'subjects',
                    entityId: sub.id,
                    action: 'upsert',
                    payload: sub
                });
            }
            toast.success('Core subjects seeded', 'Default subjects added to catalog.');
            render();
        };

        body.innerHTML = `
            <div class="row g-4">
                <div class="col-lg-6">
                    <div class="surface-card p-4 h-100">
                        <div class="d-flex justify-content-between align-items-center gap-2 mb-3">
                            <div>
                                <h3 class="h6 fw-semibold text-white mb-0">Class Arms (${classArms.length})</h3>
                                <p class="text-subtle-ink small mb-0">Mapped from ${esc(tenant.curriculum?.code || 'Curriculum')}</p>
                            </div>
                            <div class="d-flex align-items-center gap-2">
                                <button type="button" id="acad-open-add-arm-btn" class="btn btn-primary-minimal btn-sm px-3 d-inline-flex align-items-center gap-1">
                                    ${renderIcon('plus', { size: 14 })}<span>Add Arm</span>
                                </button>
                                ${levelOptions.length > 0 ? `
                                    <button type="button" id="acad-arms-menu-btn" class="lobey-icon-btn" aria-label="Class arm options" aria-haspopup="menu" aria-expanded="false">
                                        ${renderIcon('more-horizontal', { size: 16 })}
                                    </button>
                                ` : ''}
                            </div>
                        </div>

                        <div class="d-flex flex-column">
                            ${classArms.map(c => `
                                <div class="list-row-item d-flex justify-content-between align-items-center py-2">
                                    <div>
                                        <span class="fw-medium text-white">${esc(c.level_name)} ${esc(c.arm_label)}</span>
                                        <span class="text-subtle-ink small ms-2">${esc(c.stage_name)}</span>
                                    </div>
                                    <button type="button" class="lobey-icon-btn delete-arm-btn" data-id="${esc(c.id)}" aria-label="Remove class arm">
                                        ${renderIcon('x', { size: 14 })}
                                    </button>
                                </div>
                            `).join('') || '<p class="text-muted-ink small text-center py-4 mb-0">No class arms created yet. Click <strong>Add Arm</strong> to start.</p>'}
                        </div>
                    </div>
                </div>

                <div class="col-lg-6">
                    <div class="surface-card p-4 h-100">
                        <div class="d-flex justify-content-between align-items-center gap-2 mb-3">
                            <div>
                                <h3 class="h6 fw-semibold text-white mb-0">Subjects Catalog (${subjects.length})</h3>
                                <p class="text-subtle-ink small mb-0">Used across assessment sheets</p>
                            </div>
                            <div class="d-flex align-items-center gap-2">
                                <button type="button" id="acad-open-add-sub-btn" class="btn btn-primary-minimal btn-sm px-3 d-inline-flex align-items-center gap-1">
                                    ${renderIcon('plus', { size: 14 })}<span>Add Subject</span>
                                </button>
                                <button type="button" id="acad-subs-menu-btn" class="lobey-icon-btn" aria-label="Subject options" aria-haspopup="menu" aria-expanded="false">
                                    ${renderIcon('more-horizontal', { size: 16 })}
                                </button>
                            </div>
                        </div>

                        <div class="d-flex flex-column">
                            ${subjects.map(sub => `
                                <div class="list-row-item d-flex justify-content-between align-items-center py-2">
                                    <div>
                                        <span class="font-mono-subtle text-muted-ink me-2">${esc(sub.code)}</span>
                                        <span class="fw-medium text-white">${esc(sub.name)}</span>
                                    </div>
                                    <button type="button" class="lobey-icon-btn delete-sub-btn" data-id="${esc(sub.id)}" aria-label="Remove subject">
                                        ${renderIcon('x', { size: 14 })}
                                    </button>
                                </div>
                            `).join('') || '<p class="text-muted-ink small text-center py-4 mb-0">No subjects added yet. Click <strong>Add Subject</strong> to start.</p>'}
                        </div>
                    </div>
                </div>
            </div>
        `;

        body.querySelector('#acad-open-add-arm-btn')?.addEventListener('click', openAddClassDrawer);
        body.querySelector('#acad-open-add-sub-btn')?.addEventListener('click', openAddSubjectDrawer);

        body.querySelector('#acad-arms-menu-btn')?.addEventListener('click', (e) => {
            openMenu({
                trigger: e.currentTarget,
                width: 224,
                items: [
                    { label: 'Seed Preset Classes', subtitle: 'Populate from curriculum', icon: 'sparkles', onSelect: seedPresetClasses }
                ]
            });
        });

        body.querySelector('#acad-subs-menu-btn')?.addEventListener('click', (e) => {
            openMenu({
                trigger: e.currentTarget,
                width: 224,
                items: [
                    { label: 'Seed Core Subjects', subtitle: 'Math, English, Science, ICT, Civic', icon: 'academics', onSelect: seedCoreSubjects }
                ]
            });
        });

        delegateEvent(body, 'click', '.delete-arm-btn', async (e, btn) => {
            const arm = classArms.find(c => c.id === btn.dataset.id);
            if (!arm) return;
            const ok = await confirmAction({
                title: 'Delete class arm?',
                message: `Remove ${arm.level_name} ${arm.arm_label} from active classes? Existing historical scores remain preserved.`,
                detail: `${arm.level_name} ${arm.arm_label} \u00b7 ${arm.stage_name}`,
                confirmLabel: 'Delete Class Arm',
                destructive: true,
                trigger: btn
            });
            if (!ok) return;
            const tomb = { ...arm, is_deleted: 1, updated_at: Date.now() };
            await db.class_arms.put(tomb);
            await enqueueMutation({
                tenantId: tenant.id,
                userId: operator.id,
                moduleSlug: 'core_directory',
                entityTable: 'class_arms',
                entityId: tomb.id,
                action: 'delete',
                payload: tomb
            });
            toast.warning('Class arm removed', `${arm.level_name} ${arm.arm_label} deleted locally.`);
            render();
        });

        delegateEvent(body, 'click', '.delete-sub-btn', async (e, btn) => {
            const sub = subjects.find(s => s.id === btn.dataset.id);
            if (!sub) return;
            const ok = await confirmAction({
                title: 'Delete subject?',
                message: `Remove ${sub.name} from the active subjects catalog?`,
                detail: `${sub.code} \u2014 ${sub.name}`,
                confirmLabel: 'Delete Subject',
                destructive: true,
                trigger: btn
            });
            if (!ok) return;
            const tomb = { ...sub, is_deleted: 1, updated_at: Date.now() };
            await db.subjects.put(tomb);
            await enqueueMutation({
                tenantId: tenant.id,
                userId: operator.id,
                moduleSlug: 'core_academics',
                entityTable: 'subjects',
                entityId: tomb.id,
                action: 'delete',
                payload: tomb
            });
            toast.warning('Subject removed', `${sub.code} \u2014 ${sub.name} deleted locally.`);
            render();
        });
    }

    // ------------------------------------------------------------------------
    // SUB-TAB 3: DYNAMIC CURRICULUM ASSESSMENT GRID
    // ------------------------------------------------------------------------
    function renderAssessmentsTab(body, { classArms, subjects, students, assessments, terms, sessions, columns, gradingScale }) {
        const classStudents = students.filter(s => s.class_arm_id === state.selectedClassId);
        const existingMap = new Map();
        for (const a of assessments) {
            if (
                a.class_arm_id === state.selectedClassId &&
                a.subject_id === state.selectedSubjectId &&
                a.academic_year === state.academicYear &&
                a.term_label === state.termLabel
            ) {
                existingMap.set(a.student_id, a);
            }
        }

        const selectedArmObj = classArms.find((c) => c.id === state.selectedClassId);
        const selectedSubObj = subjects.find((s) => s.id === state.selectedSubjectId);
        const mobileFilterSummary = `${selectedArmObj ? `${selectedArmObj.level_name} ${selectedArmObj.arm_label}` : 'Class'} \u00b7 ${selectedSubObj ? selectedSubObj.code : 'Subject'} \u00b7 ${state.termLabel}`;

        body.innerHTML = `
            <div class="surface-card p-3 p-md-4 mb-4">
                <!-- Mobile Filter Collapse Trigger (< 768px) -->
                <div class="d-flex d-md-none justify-content-between align-items-center gap-2">
                    <div class="min-w-0">
                        <div class="small fw-semibold text-white text-truncate">${esc(mobileFilterSummary)}</div>
                        <div class="text-subtle-ink font-mono-subtle" style="font-size:0.72rem;">${esc(state.academicYear)} \u00b7 ${classStudents.length} students</div>
                    </div>
                    <button type="button" class="btn btn-ghost-minimal btn-sm d-inline-flex align-items-center gap-2 lobey-filter-toggle-btn flex-shrink-0" data-bs-toggle="collapse" data-bs-target="#assess-filters-collapse" aria-expanded="false" aria-controls="assess-filters-collapse">
                        <span>Filters</span>
                        <i class="fa-solid fa-chevron-down lobey-chevron" aria-hidden="true"></i>
                    </button>
                </div>

                <div class="collapse d-md-block" id="assess-filters-collapse">
                    <div class="row g-2 align-items-end mt-2 mt-md-0">
                        <div class="col-md-3">
                            <label class="form-label small text-muted-ink mb-1">Class Arm</label>
                            <select id="assess-class-select" class="form-select lobey-input">
                                ${classArms.map(c => `<option value="${esc(c.id)}" ${c.id === state.selectedClassId ? 'selected' : ''}>${esc(c.level_name)} ${esc(c.arm_label)}</option>`).join('') || '<option value="">No class arms</option>'}
                            </select>
                        </div>
                        <div class="col-md-3">
                            <label class="form-label small text-muted-ink mb-1">Subject</label>
                            <select id="assess-subject-select" class="form-select lobey-input">
                                ${subjects.map(s => `<option value="${esc(s.id)}" ${s.id === state.selectedSubjectId ? 'selected' : ''}>${esc(s.name)} (${esc(s.code)})</option>`).join('') || '<option value="">No subjects</option>'}
                            </select>
                        </div>
                        <div class="col-md-2">
                            <label class="form-label small text-muted-ink mb-1">Academic Session</label>
                            <select id="assess-session-select" class="form-select lobey-input font-mono-subtle tabular-nums">
                                ${(sessions || []).map(s => `
                                    <option value="${esc(s.id)}" ${s.id === state.academicYear ? 'selected' : ''}>
                                        ${esc(s.name)}${s.is_current ? ' (Current)' : ''}
                                    </option>
                                `).join('')}
                            </select>
                        </div>
                        <div class="col-md-2">
                            <label class="form-label small text-muted-ink mb-1">Term / Period</label>
                            <select id="assess-term-select" class="form-select lobey-input" ${!state.academicYear ? 'disabled' : ''}>
                                ${!state.academicYear
                                    ? '<option value="">Select session first...</option>'
                                    : (terms || []).map(t => {
                                        const val = typeof t === 'object' ? (t.id || t.label) : t;
                                        const lbl = typeof t === 'object' ? (t.label || t.id) : t;
                                        return `<option value="${esc(val)}" ${val === state.termLabel ? 'selected' : ''}>${esc(lbl)}</option>`;
                                    }).join('')}
                            </select>
                        </div>
                        <div class="col-md-2 text-md-end">
                            <button type="button" id="assess-actions-menu-btn" class="lobey-menu-trigger w-100 justify-content-between" aria-haspopup="menu" aria-expanded="false">
                                <span class="d-inline-flex align-items-center gap-2">${renderIcon('settings', { size: 14 })}<span>Actions</span></span>
                                <span class="lobey-menu-caret">${renderIcon('chevron-down', { size: 13 })}</span>
                            </button>
                        </div>
                    </div>
                </div>

                <!-- Inline Collapsible Curriculum Grading Scale & Weight Breakdown (A1-F9) -->
                <div class="mt-3">
                    ${renderCollapsibleSection({
                        id: 'assess-sec-rubric',
                        title: 'Grading Scale & Weight Breakdown',
                        subtitle: columns.map(c => `${c.label}: ${Number(c.max)}%`).join(' \u00b7 '),
                        icon: 'award',
                        badgeHtml: `<span class="lobey-pill text-white">${gradingScale.length} bands</span>`,
                        open: false,
                        bodyHtml: `
                            <div class="d-flex flex-wrap gap-2">
                                ${gradingScale.map((band) => `
                                    <div class="surface-inset px-3 py-2 small d-inline-flex align-items-center gap-2 tabular-nums">
                                        <span class="fw-semibold text-white font-mono-subtle">${esc(band.grade)}</span>
                                        <span class="text-muted-ink font-mono-subtle" style="font-size:0.75rem;">${Number(band.min ?? 0)}-${Number(band.max ?? 100)}</span>
                                        ${band.remark ? `<span class="text-subtle-ink" style="font-size:0.74rem;">${esc(band.remark)}</span>` : ''}
                                    </div>
                                `).join('') || '<span class="small text-subtle-ink">Standard curriculum grading bands active.</span>'}
                            </div>
                        `
                    })}
                </div>

                ${state.showWeightsEditor ? `
                    <div class="mt-3">
                        ${renderCollapsibleSection({
                            id: 'assess-sec-weights-editor',
                            title: 'Customize Assessment Column Weights',
                            subtitle: 'Override the curriculum preset for this school (weights must total 100%)',
                            icon: 'sliders',
                            badgeHtml: `<span class="lobey-pill text-white">${columns.length} columns</span>`,
                            open: true,
                            bodyHtml: `
                                <form id="override-weights-form">
                                    <div class="row g-2 mb-3">
                                        ${columns.map((col, idx) => `
                                            <div class="col-md-4">
                                                <div class="input-group input-group-sm">
                                                    <input name="label_${idx}" value="${esc(col.label)}" required class="form-control lobey-input" placeholder="Column label" ${!navigator.onLine ? 'readonly' : ''} />
                                                    <input name="max_${idx}" type="number" min="1" max="100" value="${Number(col.max)}" required class="form-control lobey-input text-center font-mono-subtle tabular-nums" style="max-width: 72px;" ${!navigator.onLine ? 'readonly' : ''} />
                                                    <input type="hidden" name="key_${idx}" value="${esc(col.key)}" />
                                                    <span class="input-group-text bg-transparent border-secondary border-opacity-25 text-muted-ink">%</span>
                                                </div>
                                            </div>
                                        `).join('')}
                                    </div>
                                    <div id="weights-feedback" class="small mb-2 d-none"></div>
                                    ${!navigator.onLine
                                        ? renderOfflineGuardrail({ message: 'Connect to the internet to update school-wide assessment weights' })
                                        : `
                                            <div class="d-flex flex-wrap align-items-center justify-content-between gap-2">
                                                <button type="submit" id="save-weights-btn" class="btn btn-primary-minimal btn-sm px-3">Save School Weights</button>
                                                <a href="/settings?tab=academics" data-spa-link class="small text-muted-ink text-decoration-underline">
                                                    Open Full Weights &amp; Grading Matrix Config &rarr;
                                                </a>
                                            </div>
                                        `}
                                </form>
                            `
                        })}
                    </div>
                ` : ''}
            </div>

            <div class="surface-card p-3 p-md-4">
                ${classArms.length === 0 || subjects.length === 0 ? `
                    <p class="text-muted-ink small text-center py-5 mb-0">Create Class Arms, Subjects, and Students first to record continuous assessments.</p>
                ` : classStudents.length === 0 ? `
                    <p class="text-muted-ink small text-center py-5 mb-0">No active students enrolled in this class arm yet.</p>
                ` : `
                    <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
                        <div class="small text-muted-ink">
                            Press <span class="sys-nav-kbd">Enter</span> or <span class="sys-nav-kbd">\u2191</span><span class="sys-nav-kbd">\u2193</span> for students, <span class="sys-nav-kbd">Tab</span> or <span class="sys-nav-kbd">\u2190</span><span class="sys-nav-kbd">\u2192</span> across score columns.
                        </div>
                        <span id="grid-save-status" class="lobey-pill tabular-nums">${navigator.onLine ? 'All changes saved' : 'Offline \u00b7 Saves to device'}</span>
                    </div>
                    <div class="lobey-grid-scroll">
                        <table class="table lobey-table align-middle mb-0">
                            <thead>
                                <tr>
                                    <th class="sticky-col" style="min-width: 190px;">Student</th>
                                    ${columns.map(col => `<th class="text-center" style="min-width: 105px;" data-lobey-tooltip="true" data-tooltip="${esc(col.label)} Assessment Component&#10;Maximum score: ${Number(col.max)} marks (${Number(col.max)}% weight)" data-tooltip-pos="top" data-tooltip-critical="true">${esc(col.label)}<div class="text-subtle-ink fw-normal tabular-nums" style="font-size:0.72rem;">Max ${Number(col.max)}</div></th>`).join('')}
                                    <th class="text-center">Total</th>
                                    <th class="text-center">Grade</th>
                                    <th>Remark</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${classStudents.map((st, rowIdx) => {
                                    const rec = existingMap.get(st.id);
                                    const scores = (rec && typeof rec.scores_json === 'object' && rec.scores_json) ? rec.scores_json : {};
                                    const total = columns.reduce((acc, c) => acc + (Number(scores[c.key]) || 0), 0);
                                    const hasAny = columns.some(c => scores[c.key] !== undefined && scores[c.key] !== '');
                                    const { grade, remark } = hasAny ? computeGrade(total, gradingScale) : { grade: '\u2014', remark: '\u2014' };
                                    return `
                                        <tr data-student-row="${esc(st.id)}">
                                            <td class="sticky-col">
                                                <div class="fw-medium text-white">${esc(st.first_name)} ${esc(st.last_name)}</div>
                                                <div class="font-mono-subtle tabular-nums text-subtle-ink">${esc(st.admission_no)}</div>
                                            </td>
                                            ${columns.map((col, colIdx) => `
                                                <td class="text-center">
                                                    <input
                                                        type="number"
                                                        step="0.5"
                                                        min="0"
                                                        max="${Number(col.max)}"
                                                        value="${scores[col.key] !== undefined ? esc(scores[col.key]) : ''}"
                                                        data-student-id="${esc(st.id)}"
                                                        data-row-idx="${rowIdx}"
                                                        data-col-idx="${colIdx}"
                                                        data-col-key="${esc(col.key)}"
                                                        data-col-max="${Number(col.max)}"
                                                        placeholder="0"
                                                        aria-label="${esc(`${st.first_name} ${st.last_name} ${col.label}`)}"
                                                        class="form-control form-control-sm lobey-input text-center font-mono-subtle tabular-nums score-cell-input mx-auto"
                                                        style="max-width: 84px;"
                                                    />
                                                </td>
                                            `).join('')}
                                            <td class="text-center fw-semibold text-white font-mono-subtle tabular-nums cell-total">${hasAny ? total.toFixed(1).replace(/\.0$/, '') : '\u2014'}</td>
                                            <td class="text-center"><span class="lobey-pill cell-grade">${esc(grade)}</span></td>
                                            <td class="small text-muted-ink cell-remark">${esc(remark)}</td>
                                        </tr>
                                    `;
                                }).join('')}
                            </tbody>
                        </table>
                    </div>
                `}
            </div>
        `;

        body.querySelector('#assess-class-select')?.addEventListener('change', (e) => { state.selectedClassId = e.target.value; render(); });
        body.querySelector('#assess-subject-select')?.addEventListener('change', (e) => { state.selectedSubjectId = e.target.value; render(); });
        body.querySelector('#assess-session-select')?.addEventListener('change', async (e) => {
            state.academicYear = e.target.value.trim();
            if (state.academicYear) {
                const fetchedTerms = await fetchTermsForSession(tenant, state.academicYear);
                const termLabels = fetchedTerms.map(t => typeof t === 'object' ? (t.id || t.label) : t);
                if (!termLabels.includes(state.termLabel) && termLabels.length > 0) {
                    const active = fetchedTerms.find(t => t.is_active);
                    state.termLabel = active ? (active.id || active.label) : termLabels[0];
                }
            }
            render();
        });
        body.querySelector('#assess-term-select')?.addEventListener('change', (e) => { state.termLabel = e.target.value; render(); });
        body.querySelector('#assess-actions-menu-btn')?.addEventListener('click', (e) => {
            openMenu({
                trigger: e.currentTarget,
                width: 248,
                items: [
                    { type: 'label', label: 'Assessment Sheet Options' },
                    {
                        label: state.showWeightsEditor ? 'Hide Weight Editor' : 'Customize Column Weights',
                        subtitle: 'Override CA & Exam percentages',
                        icon: 'settings',
                        active: state.showWeightsEditor,
                        onSelect: () => { state.showWeightsEditor = !state.showWeightsEditor; render(); }
                    },
                    {
                        label: 'Full Grading Matrix Config',
                        subtitle: 'Configure grade bands & remarks',
                        icon: 'academics',
                        onSelect: () => {
                            window.history.pushState({}, '', '/settings?tab=academics');
                            window.dispatchEvent(new PopStateEvent('popstate'));
                        }
                    },
                    { type: 'divider' },
                    {
                        label: 'Print Assessment Sheet',
                        subtitle: 'Print current class & subject scores',
                        icon: 'printer',
                        onSelect: () => window.print()
                    }
                ]
            });
        });

        // Weights Override Handler
        body.querySelector('#override-weights-form')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            const submitForm = e.currentTarget;
            if (submitForm.dataset.submitting === '1') return;
            submitForm.dataset.submitting = '1';
            const submitBtn = submitForm.querySelector('[type="submit"]');
            if (submitBtn) submitBtn.disabled = true;
            try {
            const fd = new FormData(e.target);
            const fb = body.querySelector('#weights-feedback');
            const newCols = columns.map((_, idx) => ({
                key: String(fd.get(`key_${idx}`)),
                label: String(fd.get(`label_${idx}`)).trim(),
                max: Number(fd.get(`max_${idx}`))
            }));
            const sum = newCols.reduce((a, c) => a + c.max, 0);
            if (sum !== 100) {
                fb.className = 'small mb-2 text-warning';
                fb.textContent = `Column weights must equal 100% (currently ${sum}%).`;
                fb.classList.remove('d-none');
                return;
            }
            if (!navigator.onLine) {
                fb.className = 'small mb-2 text-warning';
                fb.textContent = 'Connect online to update school-wide curriculum weights.';
                fb.classList.remove('d-none');
                return;
            }
            const res = await fetch('/api/v1/curriculum/override', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ columns: newCols })
            });
            const result = await res.json();
            if (!res.ok) {
                fb.className = 'small mb-2 text-danger';
                fb.textContent = result.error || 'Could not update weights.';
                fb.classList.remove('d-none');
                return;
            }
            tenant.curriculum.assessments = result.assessments;
            await db.tenants.put(tenant);
            state.showWeightsEditor = false;
            if (onTenantUpdated) onTenantUpdated(tenant);
            render();
            } finally {
                delete submitForm.dataset.submitting;
                if (submitBtn) submitBtn.disabled = false;
            }
        });

        // Live Score Calculation, Spreadsheet Keyboard Navigation & 1.2s Cell Save Pulse
        const saveTimers = new Map();
        const colCount = columns.length;
        const rowCount = classStudents.length;

        const focusGridCell = (r, c) => {
            const target = body.querySelector(`.score-cell-input[data-row-idx="${r}"][data-col-idx="${c}"]`);
            if (target) {
                target.focus();
                target.select();
                return true;
            }
            return false;
        };

        const triggerCellSavePulse = (cellInput) => {
            if (!cellInput) return;
            cellInput.classList.remove('is-saved-pulse');
            void cellInput.offsetWidth;
            cellInput.classList.add('is-saved-pulse');
            clearTimeout(cellInput._pulseTimer);
            cellInput._pulseTimer = setTimeout(() => {
                cellInput.classList.remove('is-saved-pulse');
            }, 1250);
        };

        body.querySelectorAll('.score-cell-input').forEach(input => {
            input.addEventListener('focus', () => input.select());
            input.addEventListener('keydown', (e) => {
                const curRow = Number(input.dataset.rowIdx);
                const curCol = Number(input.dataset.colIdx);

                if (e.key === 'Enter' || e.key === 'ArrowDown') {
                    e.preventDefault();
                    focusGridCell(curRow + 1, curCol);
                    return;
                }
                if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    focusGridCell(curRow - 1, curCol);
                    return;
                }
                if (e.key === 'ArrowRight') {
                    e.preventDefault();
                    if (curCol + 1 < colCount) {
                        focusGridCell(curRow, curCol + 1);
                    } else if (curRow + 1 < rowCount) {
                        focusGridCell(curRow + 1, 0);
                    }
                    return;
                }
                if (e.key === 'ArrowLeft') {
                    e.preventDefault();
                    if (curCol - 1 >= 0) {
                        focusGridCell(curRow, curCol - 1);
                    } else if (curRow - 1 >= 0) {
                        focusGridCell(curRow - 1, colCount - 1);
                    }
                    return;
                }
                if (e.key === 'Tab') {
                    e.preventDefault();
                    if (!e.shiftKey) {
                        if (curCol + 1 < colCount) focusGridCell(curRow, curCol + 1);
                        else if (curRow + 1 < rowCount) focusGridCell(curRow + 1, 0);
                    } else {
                        if (curCol - 1 >= 0) focusGridCell(curRow, curCol - 1);
                        else if (curRow - 1 >= 0) focusGridCell(curRow - 1, colCount - 1);
                    }
                }
            });

            input.addEventListener('input', () => {
                const studentId = input.dataset.studentId;
                const maxVal = Number(input.dataset.colMax);
                const touchedInput = input;
                let num = parseFloat(input.value);
                if (!Number.isNaN(num)) {
                    if (num < 0) { num = 0; input.value = '0'; }
                    if (num > maxVal) { num = maxVal; input.value = String(maxVal); }
                }

                const rowEl = body.querySelector(`[data-student-row="${studentId}"]`);
                const rowInputs = rowEl.querySelectorAll('.score-cell-input');
                const scoresObj = {};
                let total = 0;
                rowInputs.forEach(inp => {
                    const v = parseFloat(inp.value);
                    if (!Number.isNaN(v)) {
                        scoresObj[inp.dataset.colKey] = v;
                        total += v;
                    }
                });
                const { grade, remark } = computeGrade(total, gradingScale);
                const cellTotal = rowEl.querySelector('.cell-total');
                const cellGrade = rowEl.querySelector('.cell-grade');
                const cellRemark = rowEl.querySelector('.cell-remark');
                if (cellTotal) cellTotal.textContent = total.toFixed(1).replace(/\.0$/, '');
                if (cellGrade) cellGrade.textContent = grade;
                if (cellRemark) cellRemark.textContent = remark;

                const statusEl = body.querySelector('#grid-save-status');
                if (statusEl) statusEl.textContent = 'Saving...';

                clearTimeout(saveTimers.get(studentId));
                saveTimers.set(studentId, setTimeout(async () => {
                    const existing = existingMap.get(studentId);
                    const record = {
                        id: existing ? existing.id : crypto.randomUUID(),
                        tenant_id: tenant.id,
                        student_id: studentId,
                        class_arm_id: state.selectedClassId,
                        subject_id: state.selectedSubjectId,
                        academic_year: state.academicYear,
                        term_label: state.termLabel,
                        scores_json: scoresObj,
                        total_score: Number(total.toFixed(2)),
                        grade_letter: grade,
                        remark,
                        recorded_by: operator.id,
                        updated_at: Date.now(),
                        is_deleted: 0
                    };
                    existingMap.set(studentId, record);
                    await db.assessments.put(record);
                    triggerCellSavePulse(touchedInput);
                    await enqueueMutation({
                        tenantId: tenant.id,
                        userId: operator.id,
                        moduleSlug: 'core_academics',
                        entityTable: 'assessments',
                        entityId: record.id,
                        action: 'upsert',
                        payload: record,
                        label: `Scores (${selectedSubObj?.code || 'Assessment'})`
                    });
                    if (statusEl) {
                        statusEl.textContent = navigator.onLine
                            ? 'Saved to device \u2192 Synced'
                            : 'Saved to device \u00b7 Will sync offline';
                    }
                }, 260));
            });
        });
        bindCollapsibleSections(body);
    }

    // ------------------------------------------------------------------------
    // SUB-TAB 4: DAILY ATTENDANCE ROLL-CALL
    // ------------------------------------------------------------------------
    function renderAttendanceTab(body, { classArms, students, attendance }) {
        const classStudents = students.filter(s => s.class_arm_id === state.selectedClassId);
        const dayMap = new Map();
        for (const a of attendance) {
            if (a.class_arm_id === state.selectedClassId && a.attendance_date === state.attendanceDate) {
                dayMap.set(a.student_id, a);
            }
        }

        const counts = { present: 0, absent: 0, late: 0, excused: 0 };
        classStudents.forEach(s => {
            const st = dayMap.get(s.id)?.status;
            if (st && st in counts) counts[st]++;
        });

        body.innerHTML = `
            <div class="lobey-collapsible-stack mb-4">
                ${renderCollapsibleSection({
                    id: 'att-roll-call-sec',
                    title: 'Daily Attendance Roll-Call & Filters',
                    subtitle: `${classStudents.length} students enrolled \u00b7 ${state.attendanceDate}`,
                    icon: 'clipboard-check',
                    badgeHtml: `<span class="lobey-pill text-white">${counts.present} Present \u00b7 ${counts.absent} Absent \u00b7 ${counts.late} Late</span>`,
                    open: true,
                    bodyHtml: `
                        <div class="row g-2 align-items-end">
                            <div class="col-md-4">
                                <label class="form-label small text-muted-ink mb-1">Class Arm</label>
                                <select id="att-class-select" class="form-select lobey-input">
                                    ${classArms.map(c => `<option value="${esc(c.id)}" ${c.id === state.selectedClassId ? 'selected' : ''}>${esc(c.level_name)} ${esc(c.arm_label)}</option>`).join('') || '<option value="">No class arms</option>'}
                                </select>
                            </div>
                            <div class="col-md-3">
                                <label class="form-label small text-muted-ink mb-1">Date</label>
                                <input id="att-date-input" type="date" value="${esc(state.attendanceDate)}" class="form-control lobey-input" />
                            </div>
                            <div class="col-md-5 d-flex justify-content-md-end align-items-center gap-3 flex-wrap">
                                <div class="d-flex align-items-center gap-3 small text-muted-ink tabular-nums" id="att-summary-counts">
                                    <span>Present <strong class="text-white" data-att-count="present">${counts.present}</strong></span>
                                    <span>Absent <strong class="text-warning" data-att-count="absent">${counts.absent}</strong></span>
                                    <span>Late <strong class="text-white" data-att-count="late">${counts.late}</strong></span>
                                </div>
                                <button type="button" id="att-bulk-menu-btn" class="lobey-menu-trigger" aria-haspopup="menu" aria-expanded="false" ${classStudents.length === 0 ? 'disabled' : ''}>
                                    ${renderIcon('clipboard-check', { size: 14 })}
                                    <span>Roll-Call Actions</span>
                                    <span class="lobey-menu-caret">${renderIcon('chevron-down', { size: 13 })}</span>
                                </button>
                            </div>
                        </div>
                    `
                })}
            </div>

            <div class="surface-card p-3 p-md-4">
                ${classStudents.length === 0 ? `
                    <p class="text-muted-ink small text-center py-5 mb-0">No active students in this class arm.</p>
                ` : `
                    <div class="d-flex flex-column">
                        ${classStudents.map(st => {
                            const curStatus = dayMap.get(st.id)?.status || '';
                            const statuses = [
                                { key: 'present', label: 'Present', short: 'P' },
                                { key: 'absent', label: 'Absent', short: 'A' },
                                { key: 'late', label: 'Late', short: 'L' },
                                { key: 'excused', label: 'Excused', short: 'E' }
                            ];
                            return `
                                <div class="list-row-item d-flex flex-column flex-sm-row justify-content-between align-items-sm-center gap-2" data-att-row="${esc(st.id)}">
                                    <div class="min-w-0">
                                        <div class="fw-medium text-white text-truncate">${esc(st.first_name)} ${esc(st.last_name)}</div>
                                        <div class="font-mono-subtle tabular-nums text-subtle-ink">${esc(st.admission_no)}</div>
                                    </div>
                                    <div class="lobey-att-group" role="group" aria-label="Attendance for ${esc(st.first_name)} ${esc(st.last_name)}">
                                        ${statuses.map((opt) => `
                                            <button
                                                type="button"
                                                class="lobey-att-btn is-${opt.key} ${curStatus === opt.key ? 'active' : ''}"
                                                data-att-student="${esc(st.id)}"
                                                data-att-status="${opt.key}"
                                                aria-pressed="${curStatus === opt.key ? 'true' : 'false'}"
                                            >
                                                ${opt.label}
                                            </button>
                                        `).join('')}
                                    </div>
                                </div>
                            `;
                        }).join('')}
                    </div>
                `}
            </div>
        `;

        body.querySelector('#att-class-select')?.addEventListener('change', (e) => { state.selectedClassId = e.target.value; render(); });
        body.querySelector('#att-date-input')?.addEventListener('change', (e) => { state.attendanceDate = e.target.value; render(); });

        function refreshAttendanceCountersDom() {
            const c = { present: 0, absent: 0, late: 0, excused: 0 };
            classStudents.forEach(s => {
                const st = dayMap.get(s.id)?.status;
                if (st && st in c) c[st]++;
            });
            ['present', 'absent', 'late'].forEach((k) => {
                const el = body.querySelector(`[data-att-count="${k}"]`);
                if (el) el.textContent = String(c[k]);
            });
        }

        async function recordAttendance(studentId, status) {
            const existing = dayMap.get(studentId);
            const row = {
                id: existing ? existing.id : crypto.randomUUID(),
                tenant_id: tenant.id,
                student_id: studentId,
                class_arm_id: state.selectedClassId,
                attendance_date: state.attendanceDate,
                status,
                recorded_by: operator.id,
                updated_at: Date.now(),
                is_deleted: 0
            };
            dayMap.set(studentId, row);
            await db.attendance_logs.put(row);
            await enqueueMutation({
                tenantId: tenant.id,
                userId: operator.id,
                moduleSlug: 'core_academics',
                entityTable: 'attendance_logs',
                entityId: row.id,
                action: 'upsert',
                payload: row
            });
        }

        // Instant 0ms optimistic 1-tap attendance toggles (no jarring DOM tear-down)
        body.querySelectorAll('.lobey-att-btn').forEach(btn => {
            btn.addEventListener('click', async () => {
                const sid = btn.dataset.attStudent;
                const status = btn.dataset.attStatus;
                const rowEl = body.querySelector(`[data-att-row="${sid}"]`);
                rowEl?.querySelectorAll('.lobey-att-btn').forEach((b) => {
                    const isMatch = b.dataset.attStatus === status;
                    b.classList.toggle('active', isMatch);
                    b.setAttribute('aria-pressed', String(isMatch));
                });
                await recordAttendance(sid, status);
                refreshAttendanceCountersDom();
            });
        });

        body.querySelector('#att-bulk-menu-btn')?.addEventListener('click', (e) => {
            openMenu({
                trigger: e.currentTarget,
                width: 236,
                items: [
                    { type: 'label', label: 'Bulk Roll-Call Actions' },
                    {
                        label: 'Mark All Present',
                        subtitle: `All ${classStudents.length} students in class`,
                        icon: 'check',
                        onSelect: async () => {
                            for (const st of classStudents) await recordAttendance(st.id, 'present');
                            toast.success('Roll-call updated', `Marked ${classStudents.length} students present.`);
                            render();
                        }
                    },
                    {
                        label: 'Mark Unmarked Present',
                        subtitle: 'Keep existing absent/late entries',
                        icon: 'clipboard-check',
                        onSelect: async () => {
                            let n = 0;
                            for (const st of classStudents) {
                                if (!dayMap.get(st.id)?.status) { await recordAttendance(st.id, 'present'); n++; }
                            }
                            toast.success('Roll-call updated', n > 0 ? `Marked ${n} unmarked students present.` : 'All students were already marked.');
                            render();
                        }
                    },
                    { type: 'divider' },
                    {
                        label: 'Mark All Absent',
                        subtitle: 'Override all students for this date',
                        icon: 'x',
                        danger: true,
                        onSelect: async () => {
                            for (const st of classStudents) await recordAttendance(st.id, 'absent');
                            toast.warning('Roll-call updated', `Marked ${classStudents.length} students absent.`);
                            render();
                        }
                    }
                ]
            });
        });
        bindCollapsibleSections(body);
    }

    await render();
}
