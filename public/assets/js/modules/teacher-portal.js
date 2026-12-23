import { db } from '../db.js';
import { escapeHtml, renderEmptyState } from '../ui/components.js';
import { renderIcon } from '../ui/icons.js';
import {
    filterScopedClassArms,
    filterScopedSubjects,
    filterScopedStudents,
    getDataScope
} from '../ui/permissions.js';

/**
 * Lobey OS - Teacher Portal & Dashboard (/teacher-portal)
 * Installable Marketplace App (`teacher_portal`).
 * Scoped automatically to the logged-in teacher's assigned class arms & subjects.
 */
export async function renderTeacherPortalApp(container, { tenant, operator, navigateTo }) {
    const [rawArms, rawSubjects, rawStudents, rawAssessments, rawAttendance] = await Promise.all([
        db.class_arms.where('tenant_id').equals(tenant.id).toArray(),
        db.subjects.where('tenant_id').equals(tenant.id).toArray(),
        db.students.where('tenant_id').equals(tenant.id).toArray(),
        db.assessments.where('tenant_id').equals(tenant.id).toArray(),
        db.attendance_logs.where('tenant_id').equals(tenant.id).toArray()
    ]);

    const classArms = filterScopedClassArms(rawArms.filter((a) => !a.is_deleted), operator)
        .sort((a, b) => `${a.level_name} ${a.arm_label}`.localeCompare(`${b.level_name} ${b.arm_label}`));
    const subjects = filterScopedSubjects(rawSubjects.filter((s) => !s.is_deleted), operator)
        .sort((a, b) => a.name.localeCompare(b.name));
    const students = filterScopedStudents(rawStudents.filter((s) => !s.is_deleted && (s.status || 'active') === 'active'), operator);
    const assessments = rawAssessments.filter((a) => !a.is_deleted);
    const attendance = rawAttendance.filter((a) => !a.is_deleted);

    const todayStr = new Date().toISOString().slice(0, 10);
    const classIds = new Set(classArms.map((c) => c.id));
    const todayAtt = attendance.filter((a) => a.attendance_date === todayStr && classIds.has(a.class_arm_id));
    const presentToday = todayAtt.filter((a) => a.status === 'present' || a.status === 'late').length;
    const attRate = todayAtt.length > 0 ? Math.round((presentToday / todayAtt.length) * 100) : null;

    const currentYear = tenant.curriculum?.calendar?.current_session || '2026/2027';
    const currentTerm = tenant.curriculum?.calendar?.active_term || tenant.curriculum?.calendar?.labels?.[0] || 'First Term';
    const termScores = assessments.filter((a) => a.academic_year === currentYear && a.term_label === currentTerm && classIds.has(a.class_arm_id));

    const teacherPortalMod = (tenant.modules || []).find((m) => m.module_slug === 'teacher_portal');
    const notice = teacherPortalMod?.public_settings?.portal_notice || '';
    const hasCbt = (tenant.modules || []).some((m) => m.module_slug === 'cbt_exams');
    const scope = getDataScope(operator);

    let activeClassId = classArms[0]?.id || '';

    function draw() {
        const classStudents = students.filter((s) => !activeClassId || s.class_arm_id === activeClassId);
        const classMap = new Map(classArms.map((c) => [c.id, `${c.level_name} ${c.arm_label}`]));

        container.innerHTML = `
            <div class="d-flex flex-wrap justify-content-between align-items-end gap-3 mb-4">
                <div>
                    <h1 class="font-editorial display-6 text-white mb-0">Welcome, ${escapeHtml(operator.full_name || 'Teacher')}</h1>
                </div>
                <div class="d-flex flex-wrap gap-2">
                    <span class="lobey-pill text-white">${escapeHtml(operator.role_name || operator.role || 'Teacher')}</span>
                    <span class="lobey-pill font-mono-subtle text-subtle-ink">Scope: ${escapeHtml(scope.replace(/_/g, ' '))}</span>
                </div>
            </div>

            ${notice ? `
                <div class="lobey-banner lobey-banner--info mb-4">
                    <div class="small text-muted-ink">
                        <strong class="text-white">Staffroom Notice:</strong> ${escapeHtml(notice)}
                    </div>
                </div>
            ` : ''}

            <!-- Quick KPIs -->
            <div class="row g-3 mb-4 lobey-dashboard-grid">
                <div class="col-6 col-lg-3">
                    <div class="lobey-kpi-card">
                        <div class="d-flex justify-content-between align-items-center gap-2 mb-1">
                            <span class="text-subtle-ink small">Assigned Class Arms</span>
                            <span class="lobey-kpi-icon">${renderIcon('sections', { size: 17 })}</span>
                        </div>
                        <div class="h3 fw-bold text-white font-mono-subtle mb-0">${classArms.length}</div>
                        <div class="text-muted-ink" style="font-size:0.74rem;">Active teaching roster</div>
                    </div>
                </div>
                <div class="col-6 col-lg-3">
                    <div class="lobey-kpi-card">
                        <div class="d-flex justify-content-between align-items-center gap-2 mb-1">
                            <span class="text-subtle-ink small">My Students</span>
                            <span class="lobey-kpi-icon">${renderIcon('directory', { size: 17 })}</span>
                        </div>
                        <div class="h3 fw-bold text-white font-mono-subtle mb-0">${students.length}</div>
                        <div class="text-muted-ink" style="font-size:0.74rem;">Enrolled across classes</div>
                    </div>
                </div>
                <div class="col-6 col-lg-3">
                    <div class="lobey-kpi-card">
                        <div class="d-flex justify-content-between align-items-center gap-2 mb-1">
                            <span class="text-subtle-ink small">Scores Recorded</span>
                            <span class="lobey-kpi-icon">${renderIcon('academics', { size: 17 })}</span>
                        </div>
                        <div class="h3 fw-bold text-white font-mono-subtle mb-0">${termScores.length}</div>
                        <div class="text-muted-ink" style="font-size:0.74rem;">${escapeHtml(currentTerm)} entries</div>
                    </div>
                </div>
                <div class="col-6 col-lg-3">
                    <div class="lobey-kpi-card">
                        <div class="d-flex justify-content-between align-items-center gap-2 mb-1">
                            <span class="text-subtle-ink small">Today's Roll-Call</span>
                            <span class="lobey-kpi-icon">${renderIcon('clipboard-check', { size: 17 })}</span>
                        </div>
                        <div class="h3 fw-bold text-white font-mono-subtle mb-0">${attRate !== null ? `${attRate}%` : 'Pending'}</div>
                        <div class="text-muted-ink" style="font-size:0.74rem;">${todayAtt.length} marked today</div>
                    </div>
                </div>
            </div>

            <!-- Quick Classroom Actions -->
            <div class="row g-3 mb-4">
                <div class="col-md-3 col-6">
                    <button type="button" class="surface-card surface-card-interactive p-3 w-100 text-start tp-jump-btn" data-route="/academics">
                        <i class="fa-solid fa-table-cells text-white mb-2 d-block fs-5" aria-hidden="true"></i>
                        <div class="small fw-semibold text-white">Enter CA &amp; Exam Scores</div>
                        <div class="text-subtle-ink" style="font-size:0.74rem;">Offline assessment grid</div>
                    </button>
                </div>
                <div class="col-md-3 col-6">
                    <button type="button" class="surface-card surface-card-interactive p-3 w-100 text-start tp-jump-btn" data-route="/academics">
                        <i class="fa-solid fa-clipboard-check text-white mb-2 d-block fs-5" aria-hidden="true"></i>
                        <div class="small fw-semibold text-white">Daily Attendance</div>
                        <div class="text-subtle-ink" style="font-size:0.74rem;">One-tap roll-call</div>
                    </button>
                </div>
                <div class="col-md-3 col-6">
                    <button type="button" class="surface-card surface-card-interactive p-3 w-100 text-start tp-jump-btn" data-route="/report-cards">
                        <i class="fa-solid fa-file-lines text-white mb-2 d-block fs-5" aria-hidden="true"></i>
                        <div class="small fw-semibold text-white">Report Cards &amp; Remarks</div>
                        <div class="text-subtle-ink" style="font-size:0.74rem;">Class broadsheets</div>
                    </button>
                </div>
                <div class="col-md-3 col-6">
                    <button type="button" class="surface-card surface-card-interactive p-3 w-100 text-start tp-jump-btn" data-route="${hasCbt ? '/cbt' : '/directory'}">
                        <i class="fa-solid ${hasCbt ? 'fa-laptop-code' : 'fa-address-book'} text-white mb-2 d-block fs-5" aria-hidden="true"></i>
                        <div class="small fw-semibold text-white">${hasCbt ? 'CBT Exam Bank' : 'Student Roster'}</div>
                        <div class="text-subtle-ink" style="font-size:0.74rem;">${hasCbt ? 'Create timed lab exams' : 'View guardian contacts'}</div>
                    </button>
                </div>
            </div>

            <!-- Assigned Subjects & Class Roster -->
            <div class="row g-4">
                <div class="col-lg-4">
                    <div class="surface-card p-4 h-100">
                        <h2 class="h6 fw-semibold text-white mb-1">Assigned Subjects (${subjects.length})</h2>
                        <p class="small text-muted-ink mb-3">Subjects accessible under your academic scope.</p>
                        <div class="d-flex flex-wrap gap-2">
                            ${subjects.map((s) => `
                                <span class="lobey-pill text-white">
                                    ${escapeHtml(s.name)} <span class="text-subtle-ink font-mono-subtle ms-1">${escapeHtml(s.code)}</span>
                                </span>
                            `).join('') || '<span class="small text-subtle-ink">No subjects configured yet.</span>'}
                        </div>
                    </div>
                </div>

                <div class="col-lg-8">
                    <div class="surface-card p-4">
                        <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
                            <h2 class="h6 fw-semibold text-white mb-0">My Class Roster (${classStudents.length})</h2>
                            <select id="tp-class-select" class="form-select form-select-sm lobey-input" style="max-width:210px;">
                                <option value="">All Assigned Classes (${students.length})</option>
                                ${classArms.map((c) => `<option value="${escapeHtml(c.id)}" ${activeClassId === c.id ? 'selected' : ''}>${escapeHtml(c.level_name)} ${escapeHtml(c.arm_label)}</option>`).join('')}
                            </select>
                        </div>

                        ${classStudents.length === 0 ? renderEmptyState({
                            icon: 'fa-solid fa-user-graduate',
                            title: 'No students in this class arm yet',
                            description: 'Students assigned to your class arm will appear here automatically.'
                        }) : `
                            <div class="table-responsive">
                                <table class="table lobey-table align-middle mb-0">
                                    <thead>
                                        <tr><th>Adm. No</th><th>Student</th><th>Class</th><th>Guardian</th></tr>
                                    </thead>
                                    <tbody>
                                        ${classStudents.slice(0, 25).map((st) => `
                                            <tr>
                                                <td class="font-mono-subtle text-muted-ink small">${escapeHtml(st.admission_no)}</td>
                                                <td class="fw-medium text-white small">${escapeHtml(st.first_name)} ${escapeHtml(st.last_name)}</td>
                                                <td><span class="lobey-pill">${escapeHtml(classMap.get(st.class_arm_id) || '\u2014')}</span></td>
                                                <td class="small text-muted-ink">${escapeHtml(st.guardian_name || '\u2014')} ${st.guardian_phone ? `\u00b7 ${escapeHtml(st.guardian_phone)}` : ''}</td>
                                            </tr>
                                        `).join('')}
                                    </tbody>
                                </table>
                            </div>
                        `}
                    </div>
                </div>
            </div>
        `;

        container.querySelectorAll('.tp-jump-btn').forEach((btn) => {
            btn.addEventListener('click', () => navigateTo(btn.dataset.route));
        });
        container.querySelector('#tp-class-select')?.addEventListener('change', (e) => {
            activeClassId = e.target.value;
            draw();
        });
    }

    draw();
}
