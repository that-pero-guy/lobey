import { db } from '../db.js';
import { escapeHtml, formatCurrency, renderEmptyState, setButtonLoading, bindFullscreenButton, applySchoolFavicon, renderCollapsibleSection, bindCollapsibleSections } from '../ui/components.js';
import { toast } from '../ui/notifications.js';
import { notificationService } from '../ui/notification-service.js';
import { renderIcon } from '../ui/icons.js';
import { openMenu } from '../ui/overlays.js';
import { renderStudentPortalSkeleton } from '../ui/skeletons.js';
import { computeClassReportData, buildReportCardsPrintHtml, ordinal } from './report-cards.js';
import { normalizeControlsSuite, resolveSectionPolicy } from './controls-suite.js';
import { buildDefaultSectionsFromCurriculum, resolveSectionForArm } from './sections-promotion.js';
import { getAvailableSessions, fetchTermsForSession } from './academic-session.js';

/**
 * Student & Parent Self-Service Portal (Dedicated Mobile-First Read-Only Workspace)
 * Mounted automatically when operator.role is 'student' or 'parent'.
 */
export async function renderStudentParentPortal(root, { tenant, operator, onSignOut, onOpenCbt = null, onOpenProfile = null, embedded = false, onNavigate = null }) {
    const token = localStorage.getItem(`lobey_jwt_${tenant.id}`) || '';
    const brand = tenant.document_branding || {};
    const curr = tenant.curriculum || {};
    const terms = curr.calendar?.labels || ['First Term', 'Second Term', 'Third Term'];
    const columns = curr.assessments?.columns || [
        { key: 'ca1', label: '1st CA', max: 20 },
        { key: 'ca2', label: '2nd CA', max: 20 },
        { key: 'exam', label: 'Exam', max: 60 }
    ];
    const gradingScale = curr.grading || [];
    const currency = tenant.plan?.currency || 'NGN';
    const isAdminPreview = ['school_owner', 'principal'].includes(operator?.role);
    const installedMods = Array.isArray(tenant.modules) ? tenant.modules : [];
    const getMod = (slug) => installedMods.find((m) => (typeof m === 'string' ? m === slug : m.module_slug === slug));
    const studentPortalMod = getMod('student_portal');
    const cbtMod = getMod('cbt_exams');
    let cbtPortalEnabled = Boolean(
        cbtMod &&
        studentPortalMod &&
        (studentPortalMod.public_settings?.cbt_portal_enabled !== false)
    );

    root.innerHTML = renderStudentPortalSkeleton({ embedded });

    let portalData = null;

    // 1. Check for returning Paystack callback verification (?reference=...)
    const urlParams = new URLSearchParams(window.location.search);
    const paystackRef = urlParams.get('reference') || urlParams.get('trxref');
    if (paystackRef && navigator.onLine) {
        try {
            const vRes = await fetch('/api/v1/bursary/paystack/verify', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    ...(token ? { 'Authorization': `Bearer ${token}` } : {})
                },
                body: JSON.stringify({ reference: paystackRef, operator_id: operator.id })
            });
            const vData = await vRes.json();
            if (vRes.ok) {
                toast.success('Payment verified', `Receipt ${vData.receipt_no} credited (${formatCurrency(vData.amount, currency)}).`);
            } else {
                toast.warning('Verification notice', vData.error || 'Could not confirm payment reference.');
            }
        } catch {
            // Continue loading portal
        }
        window.history.replaceState({}, '', embedded ? '/portal' : '/');
    }

    // 2. Fetch live portal data (fallback gracefully to Dexie offline cache)
    if (navigator.onLine) {
        try {
            const res = await fetch('/api/v1/portal/me', {
                headers: {
                    ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
                    'X-Lobey-Operator': operator.id
                }
            });
            if (res.ok) {
                portalData = await res.json();
            }
        } catch {
            // Offline fallback below
        }
    }

    if (!portalData) {
        const [allStudents, allArms, allSubjects, allAssessments, allAttendance, allLedger, allRemarks] = await Promise.all([
            db.students.where('tenant_id').equals(tenant.id).toArray(),
            db.class_arms.where('tenant_id').equals(tenant.id).toArray(),
            db.subjects.where('tenant_id').equals(tenant.id).toArray(),
            db.assessments.where('tenant_id').equals(tenant.id).toArray(),
            db.attendance_logs.where('tenant_id').equals(tenant.id).toArray(),
            db.bursary_ledger_entries.toArray(),
            db.report_card_remarks.where('tenant_id').equals(tenant.id).toArray()
        ]);
        const linkedIds = new Set(operator.linked_student_ids || []);
        const matched = allStudents.filter((s) =>
            !s.is_deleted && (
                linkedIds.has(s.id) ||
                String(s.admission_no || '').toUpperCase() === String(operator.code || '').toUpperCase()
            )
        );
        portalData = {
            viewer: operator,
            students: matched,
            class_arms: allArms.filter((a) => !a.is_deleted),
            subjects: allSubjects.filter((s) => !s.is_deleted),
            assessments: allAssessments.filter((a) => !a.is_deleted),
            class_assessments: allAssessments.filter((a) => !a.is_deleted),
            attendance_logs: allAttendance.filter((a) => !a.is_deleted),
            ledger_entries: allLedger,
            remarks: allRemarks.filter((r) => !r.is_deleted),
            payment_gateways: {
                paystack: Boolean(getMod('paystack_gateway')),
                mono: Boolean(getMod('mono_direct_debit'))
            }
        };
    }

    const students = portalData.students || [];
    const arms = portalData.class_arms || [];
    const subjects = portalData.subjects || [];
    const assessments = portalData.assessments || [];
    const classAssessments = portalData.class_assessments || assessments;
    const attendanceLogs = portalData.attendance_logs || [];
    const ledgerEntries = portalData.ledger_entries || [];
    const remarks = portalData.remarks || [];
    const gateways = portalData.payment_gateways || { paystack: false, mono: false };
    const controlsSuite = normalizeControlsSuite(portalData.controls_suite || tenant.controls_suite || {});
    const sections = (Array.isArray(portalData.academic_structure?.sections) && portalData.academic_structure.sections.length > 0)
        ? portalData.academic_structure.sections
        : ((Array.isArray(tenant.academic_structure?.sections) && tenant.academic_structure.sections.length > 0)
            ? tenant.academic_structure.sections
            : buildDefaultSectionsFromCurriculum(tenant));
    let subjectEnrollments = Array.isArray(portalData.subject_enrollments)
        ? [...portalData.subject_enrollments]
        : (Array.isArray(tenant.student_subject_enrollments) ? [...tenant.student_subject_enrollments] : []);
    if (portalData.portal_flags && typeof portalData.portal_flags.cbt_portal_enabled === 'boolean') {
        cbtPortalEnabled = portalData.portal_flags.cbt_portal_enabled;
    }

    const sessions = getAvailableSessions(tenant);
    const initialSession = curr.calendar?.current_session || sessions[0]?.id || '2026/2027';

    const state = {
        activeTab: 'overview', // 'overview' | 'subjects' | 'academics' | 'attendance' | 'fees'
        studentId: students[0]?.id || '',
        academicYear: initialSession,
        termLabel: curr.calendar?.active_term || terms[0] || 'First Term',
        draftSubjectIds: null,
        draftKey: ''
    };

    async function draw() {
        const availableSessions = getAvailableSessions(tenant);
        if (!state.academicYear && availableSessions.length > 0) {
            state.academicYear = availableSessions[0].id;
        }

        // Academic terms strictly belong to the selected session
        let sessionTerms = [];
        try {
            sessionTerms = await fetchTermsForSession(tenant, state.academicYear);
        } catch {
            sessionTerms = terms.map((t) => ({ id: t, label: t, session_id: state.academicYear }));
        }

        if (!sessionTerms.some((t) => (t.id || t.label) === state.termLabel)) {
            state.termLabel = sessionTerms[0]?.label || sessionTerms[0]?.id || 'First Term';
        }

        const student = students.find((s) => s.id === state.studentId) || students[0] || null;
        const arm = student ? arms.find((a) => a.id === student.class_arm_id) : null;
        const classLabel = arm ? `${arm.level_name} ${arm.arm_label}` : 'Unassigned';
        const studentSection = resolveSectionForArm(arm, sections);
        const sectionPolicy = resolveSectionPolicy(studentSection, controlsSuite);
        const compulsoryIds = sectionPolicy.has_compulsory_subjects ? (sectionPolicy.compulsory_subject_ids || []) : [];
        const compulsorySet = new Set(compulsoryIds);
        const electivePoolIds = (sectionPolicy.elective_subject_ids || []).filter((id) => !compulsorySet.has(id));
        const electiveSubjects = electivePoolIds.length > 0
            ? subjects.filter((s) => electivePoolIds.includes(s.id))
            : subjects.filter((s) => !compulsorySet.has(s.id));
        const compulsorySubjects = subjects.filter((s) => compulsorySet.has(s.id));

        const termEnrollment = student
            ? (subjectEnrollments.find((e) => e.student_id === student.id && e.academic_year === state.academicYear && e.term_label === state.termLabel) || null)
            : null;
        const deadlinePassed = Boolean(
            controlsSuite.registration_deadline &&
            new Date(`${controlsSuite.registration_deadline}T23:59:59`).getTime() < Date.now()
        );
        const studentSelfSelectAllowed = Boolean(
            controlsSuite.subject_registration_mode === 'student_self_select' &&
            sectionPolicy.allow_student_self_select &&
            (operator.role === 'student' || isAdminPreview)
        );
        const canStudentEditTerm = Boolean(
            studentSelfSelectAllowed &&
            controlsSuite.registration_open &&
            !deadlinePassed &&
            termEnrollment?.approval_status !== 'locked'
        );
        const showSubjectsTab = Boolean(controlsSuite.allow_student_portal_dashboard || studentSelfSelectAllowed);

        const curDraftKey = `${student?.id || ''}|${state.academicYear}|${state.termLabel}`;
        if (state.draftKey !== curDraftKey || !Array.isArray(state.draftSubjectIds)) {
            const baseIds = termEnrollment?.subject_ids?.length
                ? [...termEnrollment.subject_ids]
                : [...compulsoryIds];
            compulsoryIds.forEach((cid) => { if (!baseIds.includes(cid)) baseIds.push(cid); });
            state.draftSubjectIds = [...new Set(baseIds)];
            state.draftKey = curDraftKey;
        }
        const selectedSubjectSet = new Set(state.draftSubjectIds);

        // Compute academic report for selected student
        let studentReport = null;
        if (student) {
            const syntheticStudents = [student];
            const classPeerIds = new Set(
                classAssessments
                    .filter((a) => a.class_arm_id === student.class_arm_id && a.academic_year === state.academicYear && a.term_label === state.termLabel)
                    .map((a) => a.student_id)
            );
            classPeerIds.forEach((pid) => {
                if (pid !== student.id) {
                    syntheticStudents.push({ id: pid, class_arm_id: student.class_arm_id, first_name: 'Peer', last_name: '', admission_no: '', status: 'active' });
                }
            });

            const mergedAssessments = [
                ...assessments.filter((a) => a.student_id === student.id),
                ...classAssessments.filter((a) => a.student_id !== student.id)
            ];

            const classData = computeClassReportData({
                classArm: arm || { id: student.class_arm_id, level_name: classLabel, arm_label: '' },
                students: syntheticStudents,
                subjects,
                assessments: mergedAssessments,
                attendance: attendanceLogs,
                remarks,
                academicYear: state.academicYear,
                termLabel: state.termLabel,
                gradingScale
            });
            studentReport = classData.reports.find((r) => r.student.id === student.id) || null;
        }

        // Compute attendance breakdown
        const stuAtt = student ? attendanceLogs.filter((a) => a.student_id === student.id) : [];
        const attPresent = stuAtt.filter((a) => a.status === 'present').length;
        const attLate = stuAtt.filter((a) => a.status === 'late').length;
        const attAbsent = stuAtt.filter((a) => a.status === 'absent').length;
        const attExcused = stuAtt.filter((a) => a.status === 'excused').length;
        const attRate = stuAtt.length > 0 ? Math.round(((attPresent + attLate) / stuAtt.length) * 100) : 100;

        // Compute fee ledger totals
        const stuLedger = student
            ? ledgerEntries.filter((e) => e.student_id === student.id)
                .sort((a, b) => Number(b.created_at_ms || 0) - Number(a.created_at_ms || 0))
            : [];
        const totalBilled = stuLedger.filter((e) => e.entry_type === 'debit').reduce((s, e) => s + Number(e.amount || 0), 0);
        const totalPaid = stuLedger.filter((e) => e.entry_type === 'credit').reduce((s, e) => s + Number(e.amount || 0), 0);
        const outstanding = Math.max(0, totalBilled - totalPaid);

        root.innerHTML = `
            <div class="${embedded ? '' : 'min-vh-100'} d-flex flex-column" style="background: ${embedded ? 'transparent' : 'var(--lobey-bg-canvas)'};">
                ${embedded ? `
                    <div class="d-flex flex-wrap justify-content-between align-items-end gap-3 mb-4">
                        <div>
                            <p class="text-subtle-ink small mb-1">Student &amp; Parent Portal Workspace</p>
                            <h1 class="font-editorial display-6 text-white mb-0">Student &amp; Parent Portal</h1>
                        </div>
                        <div class="d-flex flex-wrap align-items-center gap-2">
                            ${isAdminPreview && studentPortalMod ? `
                                <div class="d-inline-flex align-items-center gap-2 px-3 py-2 rounded border border-secondary border-opacity-25" style="background: var(--lobey-bg-surface);">
                                    <div class="form-check form-switch mb-0 d-flex align-items-center gap-2">
                                        <input class="form-check-input mt-0" type="checkbox" role="switch" id="portal-admin-cbt-toggle" ${cbtPortalEnabled ? 'checked' : ''} />
                                        <label class="form-check-label small text-white text-nowrap" for="portal-admin-cbt-toggle">
                                            CBT Portal: <strong>${cbtPortalEnabled ? 'Active' : 'Deactivated'}</strong>
                                        </label>
                                    </div>
                                </div>
                            ` : ''}
                            ${cbtPortalEnabled && onOpenCbt ? `
                                <button type="button" id="portal-open-cbt" class="btn btn-primary-minimal btn-sm px-3">
                                    <i class="fa-solid fa-laptop-code me-1" aria-hidden="true"></i>Launch CBT Exams
                                </button>
                            ` : ''}
                            ${isAdminPreview && onNavigate ? `
                                <button type="button" id="portal-open-users" class="btn btn-ghost-minimal btn-sm px-3">
                                    <i class="fa-solid fa-users-gear me-1" aria-hidden="true"></i>Configure Users
                                </button>
                            ` : ''}
                        </div>
                    </div>
                ` : `
                    <!-- Mobile-First Portal Top Header -->
                    <header class="os-topbar">
                        <div class="d-flex align-items-center gap-2 min-w-0">
                            <div class="lobey-brand-monogram" style="width:30px;height:30px;font-size:0.95rem;">
                                ${brand.logo_data_url
                                    ? `<img src="${escapeHtml(brand.logo_data_url)}" alt="" style="width:100%;height:100%;object-fit:contain;padding:2px;" />`
                                    : escapeHtml((tenant.school_name || 'S').charAt(0).toUpperCase())}
                            </div>
                            <div class="min-w-0">
                                <div class="fw-semibold text-white small text-truncate">${escapeHtml(tenant.school_name)}</div>
                                <div class="text-subtle-ink" style="font-size:0.68rem;">${operator.role === 'parent' ? 'Parent Portal' : 'Student Portal'}</div>
                            </div>
                        </div>

                        <div class="d-flex align-items-center gap-2 flex-shrink-0">
                            ${isAdminPreview && studentPortalMod ? `
                                <div class="d-inline-flex align-items-center gap-2 px-2 py-1 rounded border border-secondary border-opacity-25" style="background: var(--lobey-bg-surface);">
                                    <div class="form-check form-switch mb-0 d-flex align-items-center gap-2">
                                        <input class="form-check-input mt-0" type="checkbox" role="switch" id="portal-admin-cbt-toggle" ${cbtPortalEnabled ? 'checked' : ''} />
                                        <label class="form-check-label small text-white text-nowrap" for="portal-admin-cbt-toggle" style="font-size:0.74rem;">
                                            CBT Portal ${cbtPortalEnabled ? 'Active' : 'Paused'}
                                        </label>
                                    </div>
                                </div>
                            ` : ''}
                            ${cbtPortalEnabled && (operator.role === 'student' || isAdminPreview) && onOpenCbt ? `
                                <button type="button" id="portal-open-cbt" class="btn btn-ghost-minimal btn-sm" aria-label="CBT Exams">
                                    <i class="fa-solid fa-laptop-code me-sm-1" aria-hidden="true"></i>
                                    <span class="d-none d-sm-inline">CBT Exams</span>
                                </button>
                            ` : (!cbtPortalEnabled && cbtMod && operator.role === 'student' ? `
                                <span class="lobey-pill text-subtle-ink small d-none d-sm-inline-flex" title="CBT Portal is currently deactivated by your school">CBT Paused</span>
                            ` : '')}
                            ${onOpenProfile ? `
                                <button type="button" id="portal-open-profile" class="btn btn-ghost-minimal btn-sm" aria-label="My Profile">
                                    <i class="fa-solid fa-user-gear me-sm-1" aria-hidden="true"></i>
                                    <span class="d-none d-sm-inline">My Profile</span>
                                </button>
                            ` : ''}
                            <button type="button" id="portal-notif-btn" class="lobey-icon-btn os-notif-btn" aria-label="Notifications" title="Notifications">
                                ${renderIcon('bell', { size: 16 })}
                                <span class="os-notif-badge d-none" data-notif-badge></span>
                            </button>
                            <button type="button" id="portal-fullscreen-btn" class="lobey-icon-btn d-none d-sm-inline-flex" aria-label="Enter fullscreen mode" aria-pressed="false" title="Fullscreen">
                                ${renderIcon('expand', { size: 16 })}
                            </button>
                            <button type="button" id="portal-signout" class="btn btn-ghost-minimal btn-sm" aria-label="Sign Out">
                                <span class="d-none d-sm-inline">Sign Out</span><i class="fa-solid fa-right-from-bracket ms-sm-1" aria-hidden="true"></i>
                            </button>
                        </div>
                    </header>
                `}

                <main class="${embedded ? '' : 'container py-4'} flex-grow-1" style="${embedded ? '' : 'max-width: 960px;'}">
                    ${students.length === 0 ? renderEmptyState({
                        icon: 'fa-solid fa-user-graduate',
                        title: 'No student profile linked yet',
                        description: 'Ask your school administrator to link your account code to a student admission record in Staff & RBAC.'
                    }) : `
                        <!-- Student Switcher (for Parents with multiple wards) & Welcome -->
                        <div class="surface-card p-4 mb-4">
                            <div class="d-flex flex-wrap justify-content-between align-items-center gap-3">
                                <div>
                                    <div class="text-subtle-ink small mb-1">Welcome, ${escapeHtml(operator.full_name)}</div>
                                    <h1 class="font-editorial h2 text-white mb-1">${escapeHtml(student.first_name)} ${escapeHtml(student.last_name)}</h1>
                                    <div class="d-flex flex-wrap align-items-center gap-2 small text-muted-ink">
                                        <span class="font-mono-subtle text-white">${escapeHtml(student.admission_no)}</span>
                                        <span>\u00b7</span>
                                        <span>${escapeHtml(classLabel)}</span>
                                        <span>\u00b7</span>
                                        <span class="text-capitalize">${escapeHtml(student.status || 'active')}</span>
                                    </div>
                                </div>
                                ${students.length > 1 ? `
                                    <div class="w-100 w-sm-auto" style="min-width: min(220px, 100%);">
                                        <label class="lobey-label">Switch Child</label>
                                        <select id="portal-child-select" class="form-select form-select-sm lobey-input">
                                            ${students.map((s) => `
                                                <option value="${escapeHtml(s.id)}" ${s.id === student.id ? 'selected' : ''}>
                                                    ${escapeHtml(s.first_name)} ${escapeHtml(s.last_name)} (${escapeHtml(s.admission_no)})
                                                </option>
                                            `).join('')}
                                        </select>
                                    </div>
                                ` : ''}
                            </div>
                        </div>

                        <!-- Portal Section Menu Dropdown -->
                        <div class="d-flex justify-content-between align-items-center pb-3 mb-4" style="border-bottom:1px solid var(--lobey-border-subtle);">
                            <button type="button" id="portal-section-menu-btn" class="lobey-menu-trigger" aria-haspopup="menu" aria-expanded="false">
                                ${renderIcon(
                                    state.activeTab === 'subjects' ? 'academics'
                                        : state.activeTab === 'academics' ? 'report-cards'
                                        : state.activeTab === 'attendance' ? 'clipboard-check'
                                        : state.activeTab === 'fees' ? 'receipt'
                                        : 'app-launcher',
                                    { size: 15 }
                                )}
                                <span>${escapeHtml(
                                    state.activeTab === 'subjects' ? 'My Subjects (Per Term)'
                                        : state.activeTab === 'academics' ? 'Results & Report Card'
                                        : state.activeTab === 'attendance' ? 'Attendance History'
                                        : state.activeTab === 'fees' ? 'Fee Statement & Payments'
                                        : 'Student Overview'
                                )}</span>
                                <span class="lobey-menu-caret">${renderIcon('chevron-down', { size: 13 })}</span>
                            </button>
                            <span class="small text-subtle-ink">${escapeHtml(state.termLabel)} \u00b7 ${escapeHtml(state.academicYear)}</span>
                        </div>

                        ${state.activeTab === 'overview' ? `
                            ${canStudentEditTerm && !termEnrollment ? `
                                <div class="lobey-banner lobey-banner--info mb-4 d-flex flex-wrap justify-content-between align-items-center gap-2">
                                    <div class="small text-muted-ink">
                                        <strong class="text-white">${escapeHtml(state.termLabel)} Subject Registration is Open:</strong>
                                        Choose your elective subjects for ${escapeHtml(state.termLabel)} (${escapeHtml(state.academicYear)}).
                                        ${compulsorySubjects.length > 0 ? `${compulsorySubjects.length} compulsory subject(s) are already locked for ${escapeHtml(studentSection?.name || 'your section')}.` : ''}
                                    </div>
                                    <button type="button" id="portal-quick-subjects" class="btn btn-primary-minimal btn-sm px-3">
                                        Configure Subjects \u2192
                                    </button>
                                </div>
                            ` : ''}

                            <div class="row g-3 mb-4">
                                <div class="col-sm-4">
                                    <div class="surface-card p-3 h-100">
                                        <div class="small text-subtle-ink mb-1">Term Average</div>
                                        <div class="h3 fw-bold text-white mb-0">${studentReport ? studentReport.average.toFixed(1) + '%' : '\u2014'}</div>
                                        <div class="small text-muted-ink mt-1">${studentReport ? `Grade ${escapeHtml(studentReport.overallGrade.grade)} \u00b7 ${ordinal(studentReport.rank)} in class` : 'No grades yet'}</div>
                                    </div>
                                </div>
                                <div class="col-sm-4">
                                    <div class="surface-card p-3 h-100">
                                        <div class="small text-subtle-ink mb-1">Attendance Rate</div>
                                        <div class="h3 fw-bold text-white mb-0">${attRate}%</div>
                                        <div class="small text-muted-ink mt-1">${attPresent} present \u00b7 ${attAbsent} absent \u00b7 ${attLate} late</div>
                                    </div>
                                </div>
                                <div class="col-sm-4">
                                    <div class="surface-card p-3 h-100">
                                        <div class="small text-subtle-ink mb-1">Fee Balance</div>
                                        <div class="h3 fw-bold ${outstanding > 0 ? 'text-warning' : 'text-success'} mb-0">${formatCurrency(outstanding, currency)}</div>
                                        <div class="small text-muted-ink mt-1">${outstanding > 0 ? 'Outstanding balance' : 'Fees fully settled'}</div>
                                    </div>
                                </div>
                            </div>

                            <div class="surface-card p-4">
                                <h2 class="h6 fw-semibold text-white mb-3">Academic Profile</h2>
                                <div class="row g-3 small">
                                    <div class="col-sm-6"><div class="text-subtle-ink">Full Name</div><div class="text-white fw-medium">${escapeHtml(student.first_name)} ${escapeHtml(student.last_name)}</div></div>
                                    <div class="col-sm-6"><div class="text-subtle-ink">Admission Number</div><div class="text-white font-mono-subtle">${escapeHtml(student.admission_no)}</div></div>
                                    <div class="col-sm-6"><div class="text-subtle-ink">Class Arm</div><div class="text-white fw-medium">${escapeHtml(classLabel)}</div></div>
                                    <div class="col-sm-6"><div class="text-subtle-ink">Curriculum</div><div class="text-white fw-medium">${escapeHtml(curr.name || 'Standard')}</div></div>
                                    <div class="col-sm-6"><div class="text-subtle-ink">Guardian</div><div class="text-white fw-medium">${escapeHtml(student.guardian_name || '\u2014')}</div></div>
                                    <div class="col-sm-6"><div class="text-subtle-ink">Guardian Contact</div><div class="text-white fw-medium">${escapeHtml(student.guardian_phone || '\u2014')}</div></div>
                                </div>
                                ${outstanding > 0 ? `
                                    <div class="mt-4 pt-3 d-flex flex-wrap justify-content-between align-items-center gap-2" style="border-top:1px solid var(--lobey-border-subtle);">
                                        <div class="small text-muted-ink">Balance due: <strong class="text-white">${formatCurrency(outstanding, currency)}</strong></div>
                                        <button type="button" class="btn btn-primary-minimal btn-sm px-3" id="portal-quick-pay">
                                            Pay Outstanding Balance <i class="fa-solid fa-arrow-right ms-1" aria-hidden="true"></i>
                                        </button>
                                    </div>
                                ` : ''}
                            </div>
                        ` : ''}

                        ${state.activeTab === 'subjects' ? `
                            <div class="surface-card p-4">
                                <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
                                    <div>
                                        <h2 class="h5 fw-semibold text-white mb-0">Per-Term Subject Configuration</h2>
                                        <div class="small text-subtle-ink">
                                            ${escapeHtml(studentSection?.name || 'School Section')} \u00b7 ${escapeHtml(classLabel)}
                                            ${sectionPolicy.min_subjects > 0 ? ` \u00b7 Min ${sectionPolicy.min_subjects}` : ''}
                                            ${sectionPolicy.max_subjects > 0 ? ` \u00b7 Max ${sectionPolicy.max_subjects}` : ''}
                                        </div>
                                    </div>
                                    <div class="d-flex flex-wrap align-items-center gap-2">
                                        <select id="portal-subj-year" class="form-select form-select-sm lobey-input" style="width:auto;">
                                            ${availableSessions.map((s) => `<option value="${escapeHtml(s.id)}" ${s.id === state.academicYear ? 'selected' : ''}>${escapeHtml(s.name)}</option>`).join('')}
                                        </select>
                                        <select id="portal-subj-term" class="form-select form-select-sm lobey-input" style="width:auto;">
                                            ${sessionTerms.map((t) => `<option value="${escapeHtml(t.id || t.label)}" ${(t.id || t.label) === state.termLabel ? 'selected' : ''}>${escapeHtml(t.label || t.id)}</option>`).join('')}
                                        </select>
                                    </div>
                                </div>

                                ${!studentSelfSelectAllowed ? `
                                    <div class="lobey-banner lobey-banner--info mb-4">
                                        <div class="small text-muted-ink">
                                            <strong class="text-white">Administrator-Managed Subjects:</strong>
                                            Subjects for ${escapeHtml(studentSection?.name || 'this section')} are configured by your school administrators. Below are your enrolled subjects for ${escapeHtml(state.termLabel)} (${escapeHtml(state.academicYear)}).
                                        </div>
                                    </div>
                                ` : (!canStudentEditTerm ? `
                                    <div class="lobey-banner lobey-banner--warning mb-4">
                                        <div class="small text-muted-ink">
                                            <strong class="text-white">${termEnrollment?.approval_status === 'locked' ? 'Subjects Locked by Administrator:' : 'Registration Window Closed:'}</strong>
                                            ${termEnrollment?.approval_status === 'locked'
                                                ? 'Your termly subjects have been locked by your school administrator.'
                                                : (deadlinePassed
                                                    ? `The registration deadline (${escapeHtml(controlsSuite.registration_deadline)}) has passed.`
                                                    : 'Subject self-configuration is currently paused by your school administrator.')}
                                        </div>
                                    </div>
                                ` : `
                                    <div class="surface-inset p-3 mb-4 d-flex flex-wrap justify-content-between align-items-center gap-2 small">
                                        <div class="text-muted-ink">
                                            Selected for <strong class="text-white">${escapeHtml(state.termLabel)}</strong>:
                                            <strong class="text-white tabular-nums">${selectedSubjectSet.size}</strong> subject${selectedSubjectSet.size === 1 ? '' : 's'}
                                            ${sectionPolicy.min_subjects > 0 ? ` (Min ${sectionPolicy.min_subjects}` + (sectionPolicy.max_subjects > 0 ? ` / Max ${sectionPolicy.max_subjects})` : ')') : (sectionPolicy.max_subjects > 0 ? ` (Max ${sectionPolicy.max_subjects})` : '')}
                                            ${controlsSuite.registration_deadline ? ` \u00b7 Closes ${escapeHtml(controlsSuite.registration_deadline)}` : ''}
                                        </div>
                                        <div>
                                            ${termEnrollment ? (
                                                termEnrollment.approval_status === 'pending_approval'
                                                    ? '<span class="lobey-status-pill is-pending">Pending Admin Approval</span>'
                                                    : '<span class="lobey-status-pill is-verified">Saved &amp; Approved</span>'
                                            ) : '<span class="lobey-pill text-subtle-ink">Not Saved Yet</span>'}
                                        </div>
                                    </div>
                                `)}

                                <div class="lobey-collapsible-stack mb-4">
                                    ${compulsorySubjects.length > 0 ? renderCollapsibleSection({
                                        id: 'portal-sec-compulsory',
                                        title: `Compulsory Subjects (${compulsorySubjects.length})`,
                                        subtitle: `Locked core courses for ${studentSection?.name || 'Your Section'}`,
                                        icon: 'fa-solid fa-lock',
                                        open: true,
                                        badgeHtml: `<span class="lobey-pill text-white">${compulsorySubjects.length} Core</span>`,
                                        bodyHtml: `
                                            <div class="row g-2">
                                                ${compulsorySubjects.map((sub) => `
                                                    <div class="col-sm-6">
                                                        <div class="surface-inset p-3 d-flex justify-content-between align-items-center gap-2">
                                                            <div class="d-flex align-items-center gap-2 min-w-0">
                                                                <span class="text-white flex-shrink-0">${renderIcon('lock', { size: 14 })}</span>
                                                                <div class="min-w-0">
                                                                    <div class="small fw-semibold text-white text-truncate">${escapeHtml(sub.name)}</div>
                                                                    <div class="font-mono-subtle text-subtle-ink" style="font-size:0.7rem;">${escapeHtml(sub.code || 'CORE')}</div>
                                                                </div>
                                                            </div>
                                                            <span class="lobey-pill text-white flex-shrink-0" style="font-size:0.65rem;">Compulsory</span>
                                                        </div>
                                                    </div>
                                                `).join('')}
                                            </div>
                                        `
                                    }) : ''}

                                    ${renderCollapsibleSection({
                                        id: 'portal-sec-electives',
                                        title: canStudentEditTerm ? `Elective Subjects Selection` : `Enrolled Elective Subjects (${[...selectedSubjectSet].filter((id) => !compulsorySet.has(id)).length})`,
                                        subtitle: canStudentEditTerm ? `Choose your courses for ${state.termLabel}` : `Approved elective courses for this term`,
                                        icon: 'fa-solid fa-book-open',
                                        open: true,
                                        badgeHtml: `<span class="lobey-pill text-info">${selectedSubjectSet.size} Enrolled</span>`,
                                        bodyHtml: canStudentEditTerm ? `
                                            ${electiveSubjects.length === 0 ? `
                                                <div class="surface-inset p-3 small text-muted-ink">All offered subjects for your section are compulsory.</div>
                                            ` : `
                                                <div class="row g-2 mb-3">
                                                    ${electiveSubjects.map((sub) => {
                                                        const isPicked = selectedSubjectSet.has(sub.id);
                                                        return `
                                                            <div class="col-sm-6">
                                                                <label class="lobey-option-card p-3 w-100 d-flex justify-content-between align-items-center gap-2 mb-0 ${isPicked ? 'active' : ''}" style="cursor:pointer;">
                                                                    <span class="d-flex align-items-center gap-2 min-w-0">
                                                                        <input type="checkbox" class="form-check-input mt-0 portal-elective-chk" value="${escapeHtml(sub.id)}" ${isPicked ? 'checked' : ''} />
                                                                        <span class="min-w-0">
                                                                            <span class="d-block small fw-medium text-white text-truncate">${escapeHtml(sub.name)}</span>
                                                                            <span class="d-block font-mono-subtle text-subtle-ink" style="font-size:0.7rem;">${escapeHtml(sub.code || 'ELEC')}</span>
                                                                        </span>
                                                                    </span>
                                                                    <span class="lobey-pill flex-shrink-0" style="font-size:0.65rem;">${isPicked ? 'Selected' : 'Elective'}</span>
                                                                </label>
                                                            </div>
                                                        `;
                                                    }).join('')}
                                                </div>
                                            `}
                                            <div class="d-flex justify-content-end gap-2 pt-3 border-top border-secondary border-opacity-25">
                                                <button type="button" id="portal-save-subjects-btn" class="btn btn-primary-minimal px-4 py-2" ${!navigator.onLine ? 'disabled' : ''}>
                                                    Save ${escapeHtml(state.termLabel)} Subjects (${selectedSubjectSet.size})
                                                </button>
                                            </div>
                                        ` : `
                                            ${(() => {
                                                const enrolledElectives = subjects.filter((s) => selectedSubjectSet.has(s.id) && !compulsorySet.has(s.id));
                                                if (enrolledElectives.length === 0) {
                                                    return `<div class="surface-inset p-3 small text-muted-ink">${compulsorySubjects.length > 0 ? 'No additional elective subjects assigned for this term.' : 'No subjects have been assigned for this term yet.'}</div>`;
                                                }
                                                return `
                                                    <div class="row g-2">
                                                        ${enrolledElectives.map((sub) => `
                                                            <div class="col-sm-6">
                                                                <div class="surface-inset p-3 d-flex justify-content-between align-items-center gap-2">
                                                                    <div class="min-w-0">
                                                                        <div class="small fw-medium text-white text-truncate">${escapeHtml(sub.name)}</div>
                                                                        <div class="font-mono-subtle text-subtle-ink" style="font-size:0.7rem;">${escapeHtml(sub.code || 'SUB')}</div>
                                                                    </div>
                                                                    <span class="lobey-pill text-subtle-ink flex-shrink-0" style="font-size:0.65rem;">Elective</span>
                                                                </div>
                                                            </div>
                                                        `).join('')}
                                                    </div>
                                                `;
                                            })()}
                                        `
                                    })}
                                </div>
                            </div>
                        ` : ''}

                        ${state.activeTab === 'academics' ? `
                            <div class="surface-card p-4">
                                <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
                                    <div class="d-flex flex-wrap gap-2">
                                        <select id="portal-year" class="form-select form-select-sm lobey-input" style="width:auto;">
                                            ${availableSessions.map((s) => `<option value="${escapeHtml(s.id)}" ${s.id === state.academicYear ? 'selected' : ''}>${escapeHtml(s.name)}</option>`).join('')}
                                        </select>
                                        <select id="portal-term" class="form-select form-select-sm lobey-input" style="width:auto;">
                                            ${sessionTerms.map((t) => `<option value="${escapeHtml(t.id || t.label)}" ${(t.id || t.label) === state.termLabel ? 'selected' : ''}>${escapeHtml(t.label || t.id)}</option>`).join('')}
                                        </select>
                                    </div>
                                    <button type="button" id="portal-print-rc" class="btn btn-primary-minimal btn-sm" ${!studentReport ? 'disabled' : ''}>
                                        <i class="fa-solid fa-print me-1" aria-hidden="true"></i> Print Report Card
                                    </button>
                                </div>

                                ${renderCollapsibleSection({
                                    id: 'portal-sec-broadsheet',
                                    title: 'Continuous Assessment & Examination Broadsheet',
                                    subtitle: `Term academic scores and performance analytics (${state.termLabel} ${state.academicYear})`,
                                    icon: 'fa-solid fa-graduation-cap',
                                    open: true,
                                    badgeHtml: studentReport?.rows?.length ? `<span class="lobey-pill">${studentReport.rows.length} Subjects</span>` : '',
                                    bodyHtml: `
                                        <div class="table-responsive">
                                            <table class="lobey-table">
                                                <thead>
                                                    <tr>
                                                        <th>Subject</th>
                                                        ${columns.map((c) => `<th class="text-center">${escapeHtml(c.label)}</th>`).join('')}
                                                        <th class="text-center">Total</th>
                                                        <th class="text-center">Class Avg</th>
                                                        <th class="text-center">Pos</th>
                                                        <th class="text-center">Grade</th>
                                                    </tr>
                                                </thead>
                                                <tbody>
                                                    ${!studentReport || studentReport.rows.length === 0 ? `
                                                        <tr><td colspan="${columns.length + 5}" class="text-center text-muted-ink py-4">No continuous assessment records published for this term yet.</td></tr>
                                                    ` : studentReport.rows.map((r) => `
                                                        <tr>
                                                            <td class="fw-medium text-white">${escapeHtml(r.subjectName)}</td>
                                                            ${columns.map((c) => `<td class="text-center font-mono-subtle text-muted-ink">${r.scores[c.key] ?? '\u2014'}</td>`).join('')}
                                                            <td class="text-center font-mono-subtle fw-semibold text-white">${Number(r.total).toFixed(1).replace(/\.0$/, '')}</td>
                                                            <td class="text-center font-mono-subtle text-muted-ink">${r.classAvg.toFixed(1)}</td>
                                                            <td class="text-center font-mono-subtle">${ordinal(r.subjectPosition)}</td>
                                                            <td class="text-center"><span class="lobey-pill">${escapeHtml(r.grade)}</span></td>
                                                        </tr>
                                                    `).join('')}
                                                </tbody>
                                            </table>
                                        </div>
                                    `
                                })}
                            </div>
                        ` : ''}

                        ${state.activeTab === 'attendance' ? `
                            <div class="surface-card p-4">
                                <div class="row g-2 mb-4">
                                    <div class="col-6 col-sm-3"><div class="surface-inset p-3 text-center"><div class="h4 fw-bold text-success mb-0">${attPresent}</div><div class="small text-muted-ink">Present</div></div></div>
                                    <div class="col-6 col-sm-3"><div class="surface-inset p-3 text-center"><div class="h4 fw-bold text-danger mb-0">${attAbsent}</div><div class="small text-muted-ink">Absent</div></div></div>
                                    <div class="col-6 col-sm-3"><div class="surface-inset p-3 text-center"><div class="h4 fw-bold text-warning mb-0">${attLate}</div><div class="small text-muted-ink">Late</div></div></div>
                                    <div class="col-6 col-sm-3"><div class="surface-inset p-3 text-center"><div class="h4 fw-bold text-white mb-0">${attExcused}</div><div class="small text-muted-ink">Excused</div></div></div>
                                </div>

                                ${renderCollapsibleSection({
                                    id: 'portal-sec-att-log',
                                    title: 'Daily Attendance Audit Log',
                                    subtitle: `${stuAtt.length} roll-call entries recorded for the current session`,
                                    icon: 'fa-solid fa-calendar-check',
                                    open: true,
                                    badgeHtml: `<span class="lobey-pill text-success">${attPresent} Days Present</span>`,
                                    bodyHtml: `
                                        <div class="table-responsive">
                                            <table class="lobey-table">
                                                <thead><tr><th>Date</th><th>Status</th></tr></thead>
                                                <tbody>
                                                    ${stuAtt.length === 0 ? `
                                                        <tr><td colspan="2" class="text-center text-muted-ink py-4">No attendance records logged yet.</td></tr>
                                                    ` : stuAtt.slice(0, 60).map((a) => `
                                                        <tr>
                                                            <td class="font-mono-subtle text-white">${escapeHtml(a.attendance_date)}</td>
                                                            <td><span class="lobey-pill text-capitalize">${escapeHtml(a.status)}</span></td>
                                                        </tr>
                                                    `).join('')}
                                                </tbody>
                                            </table>
                                        </div>
                                    `
                                })}
                            </div>
                        ` : ''}

                        ${state.activeTab === 'fees' ? `
                            <div class="surface-card p-4 mb-4">
                                <div class="d-flex flex-wrap justify-content-between align-items-center gap-3 pb-3 mb-3" style="border-bottom:1px solid var(--lobey-border-subtle);">
                                    <div>
                                        <div class="small text-subtle-ink">Total Billed: ${formatCurrency(totalBilled, currency)} \u00b7 Paid: ${formatCurrency(totalPaid, currency)}</div>
                                        <div class="h4 fw-bold text-white mb-0 mt-1">Outstanding: ${formatCurrency(outstanding, currency)}</div>
                                    </div>
                                    ${outstanding > 0 ? `
                                        <div class="d-flex flex-wrap gap-2">
                                            <button type="button" id="portal-pay-paystack" class="btn btn-primary-minimal btn-sm px-3" ${!gateways.paystack || !navigator.onLine ? 'disabled' : ''}>
                                                <i class="fa-solid fa-credit-card me-1" aria-hidden="true"></i> Pay via Paystack
                                            </button>
                                            ${gateways.mono ? `
                                                <button type="button" id="portal-pay-mono" class="btn btn-ghost-minimal btn-sm px-3" ${!navigator.onLine ? 'disabled' : ''}>
                                                    <i class="fa-solid fa-building-columns me-1" aria-hidden="true"></i> Mono Direct Debit
                                                </button>
                                            ` : ''}
                                        </div>
                                    ` : `<span class="lobey-pill text-success"><i class="fa-solid fa-check me-1"></i> Cleared</span>`}
                                </div>

                                ${outstanding > 0 && !gateways.paystack && !gateways.mono ? `
                                    <div class="small text-muted-ink mb-3">Online checkout is not enabled by the school yet. Please visit the Bursary office to settle fees.</div>
                                ` : ''}

                                ${renderCollapsibleSection({
                                    id: 'portal-sec-fees-ledger',
                                    title: 'Statement of Account & Transaction Ledger',
                                    subtitle: `${stuLedger.length} billing items and payment transaction entries`,
                                    icon: 'fa-solid fa-receipt',
                                    open: true,
                                    badgeHtml: outstanding > 0 ? `<span class="lobey-pill text-warning">${formatCurrency(outstanding, currency)} Due</span>` : '<span class="lobey-pill text-success">Balanced</span>',
                                    bodyHtml: `
                                        <div class="table-responsive">
                                            <table class="lobey-table">
                                                <thead>
                                                    <tr>
                                                        <th>Date</th>
                                                        <th>Description</th>
                                                        <th>Ref / Receipt</th>
                                                        <th class="text-end">Amount</th>
                                                    </tr>
                                                </thead>
                                                <tbody>
                                                    ${stuLedger.length === 0 ? `
                                                        <tr><td colspan="4" class="text-center text-muted-ink py-4">No fee invoices or payments recorded yet.</td></tr>
                                                    ` : stuLedger.map((e) => {
                                                        const isCredit = e.entry_type === 'credit';
                                                        return `
                                                            <tr>
                                                                <td class="small text-muted-ink">${new Date(Number(e.created_at_ms || Date.now())).toLocaleDateString()}</td>
                                                                <td>
                                                                    <div class="small fw-medium text-white">${escapeHtml(e.title)}</div>
                                                                    <div class="text-subtle-ink" style="font-size:0.72rem;">${escapeHtml(e.academic_year || '')} \u00b7 ${escapeHtml(e.term_label || '')}</div>
                                                                </td>
                                                                <td class="font-mono-subtle small text-muted-ink">${escapeHtml(e.receipt_no || e.external_reference || 'Invoice')}</td>
                                                                <td class="text-end font-mono-subtle fw-semibold ${isCredit ? 'text-success' : 'text-white'}">
                                                                    ${isCredit ? '-' : '+'}${formatCurrency(Number(e.amount || 0), currency)}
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
                        ` : ''}
                    `}
                </main>
            </div>
        `;

        applySchoolFavicon(tenant);
        if (!embedded) {
            notificationService.init({ tenant, operator, navigateTo: onNavigate });
            root.querySelector('#portal-notif-btn')?.addEventListener('click', () => notificationService.openCenter());
            notificationService.refreshBadges();
            bindFullscreenButton(root.querySelector('#portal-fullscreen-btn'));
        }
        root.querySelector('#portal-signout')?.addEventListener('click', () => onSignOut?.());
        root.querySelector('#portal-open-cbt')?.addEventListener('click', () => onOpenCbt?.(student));
        root.querySelector('#portal-open-profile')?.addEventListener('click', () => onOpenProfile?.());
        root.querySelector('#portal-child-select')?.addEventListener('change', (e) => { state.studentId = e.target.value; draw(); });
        root.querySelector('#portal-section-menu-btn')?.addEventListener('click', (e) => {
            openMenu({
                trigger: e.currentTarget,
                align: 'left',
                width: 248,
                items: [
                    { type: 'label', label: 'Portal Sections' },
                    { label: 'Student Overview', subtitle: 'Summary, attendance & balance', icon: 'app-launcher', active: state.activeTab === 'overview', onSelect: () => { state.activeTab = 'overview'; draw(); } },
                    ...(showSubjectsTab ? [{
                        label: 'My Subjects (Per Term)',
                        subtitle: studentSelfSelectAllowed ? 'Configure electives & compulsory courses' : 'Assigned term subjects',
                        icon: 'academics',
                        active: state.activeTab === 'subjects',
                        onSelect: () => { state.activeTab = 'subjects'; draw(); }
                    }] : []),
                    { label: 'Results & Report Card', subtitle: 'Termly scores & printable sheet', icon: 'report-cards', active: state.activeTab === 'academics', onSelect: () => { state.activeTab = 'academics'; draw(); } },
                    { label: 'Attendance History', subtitle: 'Daily presence & late logs', icon: 'clipboard-check', active: state.activeTab === 'attendance', onSelect: () => { state.activeTab = 'attendance'; draw(); } },
                    { label: 'Fee Statement & Payments', subtitle: 'Invoices, receipts & Paystack', icon: 'receipt', active: state.activeTab === 'fees', onSelect: () => { state.activeTab = 'fees'; draw(); } }
                ]
            });
        });
        root.querySelector('#portal-admin-cbt-toggle')?.addEventListener('change', async (e) => {
            const nextEnabled = e.target.checked;
            e.target.disabled = true;
            try {
                const res = await fetch('/api/v1/portal/toggle-cbt', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        ...(token ? { Authorization: `Bearer ${token}` } : {}),
                        ...(operator?.id ? { 'X-Lobey-Operator': operator.id } : {})
                    },
                    body: JSON.stringify({ cbt_portal_enabled: nextEnabled })
                });
                const data = await res.json();
                if (!res.ok) throw new Error(data.error || 'Could not update CBT Portal status.');
                cbtPortalEnabled = Boolean(data.cbt_portal_enabled);
                if (studentPortalMod && typeof studentPortalMod === 'object') {
                    studentPortalMod.public_settings = { ...(studentPortalMod.public_settings || {}), cbt_portal_enabled: cbtPortalEnabled };
                }
                toast.success(
                    cbtPortalEnabled ? 'CBT Portal Activated' : 'CBT Portal Deactivated',
                    cbtPortalEnabled
                        ? 'Students can now launch timed CBT exams from their Student Portal.'
                        : 'Student CBT exam access is now paused until reactivated.'
                );
                draw();
            } catch (err) {
                e.target.checked = !nextEnabled;
                e.target.disabled = false;
                toast.error('Toggle failed', err.message);
            }
        });

        root.querySelector('#portal-open-users')?.addEventListener('click', () => onNavigate?.('/users'));
        root.querySelector('#portal-quick-pay')?.addEventListener('click', () => { state.activeTab = 'fees'; draw(); });
        root.querySelector('#portal-quick-subjects')?.addEventListener('click', () => { state.activeTab = 'subjects'; draw(); });
        root.querySelector('#portal-year')?.addEventListener('change', async (e) => {
            state.academicYear = e.target.value;
            try {
                const termsForSession = await fetchTermsForSession(tenant, state.academicYear);
                if (termsForSession.length > 0) {
                    state.termLabel = termsForSession[0].label || termsForSession[0].id;
                }
            } catch {
                // Keep current term
            }
            await draw();
        });
        root.querySelector('#portal-term')?.addEventListener('change', async (e) => {
            state.termLabel = e.target.value;
            await draw();
        });
        root.querySelector('#portal-subj-year')?.addEventListener('change', async (e) => {
            state.academicYear = e.target.value;
            state.draftKey = '';
            try {
                const termsForSession = await fetchTermsForSession(tenant, state.academicYear);
                if (termsForSession.length > 0) {
                    state.termLabel = termsForSession[0].label || termsForSession[0].id;
                }
            } catch {
                // Keep current term
            }
            await draw();
        });
        root.querySelector('#portal-subj-term')?.addEventListener('change', async (e) => {
            state.termLabel = e.target.value;
            state.draftKey = '';
            await draw();
        });

        root.querySelectorAll('.portal-elective-chk').forEach((chk) => {
            chk.addEventListener('change', () => {
                const sid = chk.value;
                const next = new Set(state.draftSubjectIds || []);
                if (chk.checked) {
                    if (sectionPolicy.max_subjects > 0 && next.size >= sectionPolicy.max_subjects) {
                        chk.checked = false;
                        toast.warning('Subject limit reached', `You can select up to ${sectionPolicy.max_subjects} subjects for ${state.termLabel}.`);
                        return;
                    }
                    next.add(sid);
                } else if (!compulsorySet.has(sid)) {
                    next.delete(sid);
                }
                state.draftSubjectIds = [...next];
                draw();
            });
        });

        root.querySelector('#portal-save-subjects-btn')?.addEventListener('click', async (e) => {
            if (!student) return;
            const btn = e.currentTarget;
            const chosen = [...new Set([...compulsoryIds, ...(state.draftSubjectIds || [])])];
            if (sectionPolicy.min_subjects > 0 && chosen.length < sectionPolicy.min_subjects) {
                toast.warning('More subjects required', `Select at least ${sectionPolicy.min_subjects} subjects for ${state.termLabel} (currently ${chosen.length}).`);
                return;
            }
            if (sectionPolicy.max_subjects > 0 && chosen.length > sectionPolicy.max_subjects) {
                toast.warning('Too many subjects', `Select at most ${sectionPolicy.max_subjects} subjects for ${state.termLabel}.`);
                return;
            }
            setButtonLoading(btn, true, 'Saving subjects...');
            try {
                const res = await fetch('/api/v1/controls/subject-enrollments/save', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        ...(token ? { Authorization: `Bearer ${token}` } : {}),
                        ...(operator?.id ? { 'X-Lobey-Operator': operator.id } : {})
                    },
                    body: JSON.stringify({
                        student_id: student.id,
                        academic_year: state.academicYear,
                        term_label: state.termLabel,
                        subject_ids: chosen,
                        actor_role: operator.role
                    })
                });
                const data = await res.json();
                if (!res.ok) throw new Error(data.error || 'Could not save your subjects.');
                if (data.enrollment) {
                    subjectEnrollments = [
                        ...subjectEnrollments.filter((en) => !(en.student_id === student.id && en.academic_year === state.academicYear && en.term_label === state.termLabel)),
                        data.enrollment
                    ];
                }
                toast.success(
                    `${state.termLabel} subjects saved`,
                    data.enrollment?.approval_status === 'pending_approval'
                        ? 'Submitted for school administrator approval.'
                        : `${chosen.length} subjects registered for ${state.termLabel} (${state.academicYear}).`
                );
                draw();
            } catch (err) {
                toast.error('Registration failed', err.message);
                setButtonLoading(btn, false);
            }
        });

        root.querySelector('#portal-print-rc')?.addEventListener('click', () => {
            if (!studentReport) return;
            const html = buildReportCardsPrintHtml({
                tenant,
                branding: brand,
                columns,
                academicYear: state.academicYear,
                termLabel: state.termLabel,
                reports: [studentReport]
            });
            const win = window.open('', '_blank', 'width=900,height=920');
            if (win) {
                win.document.write(html);
                win.document.close();
                win.focus();
            }
        });

        root.querySelector('#portal-pay-paystack')?.addEventListener('click', async (e) => {
            const btn = e.currentTarget;
            setButtonLoading(btn, true, 'Starting Paystack...');
            try {
                const res = await fetch('/api/v1/bursary/paystack/initialize', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        ...(token ? { 'Authorization': `Bearer ${token}` } : {})
                    },
                    body: JSON.stringify({
                        email: operator.email || `${student.admission_no.toLowerCase()}@${tenant.subdomain}.lobey.app`,
                        amount: outstanding,
                        student_id: student.id,
                        academic_year: state.academicYear,
                        term_label: state.termLabel,
                        title: `${state.termLabel} Fee Settlement (${student.admission_no})`,
                        callback_url: `${window.location.origin}${embedded ? '/portal' : '/'}`
                    })
                });
                const data = await res.json();
                if (!res.ok || !data.authorization_url) throw new Error(data.error || 'Could not initialize Paystack checkout.');
                window.location.href = data.authorization_url;
            } catch (err) {
                toast.error('Checkout error', err.message);
                setButtonLoading(btn, false);
            }
        });

        root.querySelector('#portal-pay-mono')?.addEventListener('click', async (e) => {
            const btn = e.currentTarget;
            setButtonLoading(btn, true, 'Setting up Mono...');
            try {
                const res = await fetch('/api/v1/bursary/mono/initialize', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        ...(token ? { 'Authorization': `Bearer ${token}` } : {})
                    },
                    body: JSON.stringify({
                        student_id: student.id,
                        amount: outstanding,
                        installments: 3
                    })
                });
                const data = await res.json();
                if (!res.ok) throw new Error(data.error || 'Could not start Mono Direct Debit.');
                toast.success('Mono Mandate Ready', `Mandate reference ${data.mandate_ref} prepared for ${data.installments} monthly installments.`);
            } catch (err) {
                toast.error('Mono error', err.message);
            } finally {
                setButtonLoading(btn, false);
            }
        });

        bindCollapsibleSections(root);
    }

    await draw();
}
