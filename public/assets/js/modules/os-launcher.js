import { db } from '../db.js';
import { getPendingOutboxCount } from '../sync.js';
import { escapeHtml, formatCurrency } from '../ui/components.js';
import { renderIcon } from '../ui/icons.js';
import { openMenu, openSlideOver } from '../ui/overlays.js';
import { startLobeyOsTour, startPageTour } from '../ui/tour-guide.js';
import {
    getFirstRunSetupStatus,
    mountFirstRunSetupWizard,
    resumeFirstRunSetup
} from './first-run-setup.js';
import { getWebsitePreset } from './website-builder.js';
import { hasCapability } from './staff-rbac.js';
import { canAccessPage, canAccessAnyPage, shouldMaskFinance } from '../ui/permissions.js';

function getTimeGreeting() {
    const hr = new Date().getHours();
    if (hr < 12) return 'Good morning';
    if (hr < 17) return 'Good afternoon';
    return 'Good evening';
}

/**
 * Compute the role-filtered and plan/installation-filtered App Roster for the active operator.
 */
export function buildInstalledAppRoster(tenant, operator, metrics = {}) {
    const role = String(operator?.role || 'teacher');
    const roleSlug = String(operator?.role_slug || role);
    const isAdmin = ['school_owner', 'principal'].includes(role) || ['school_owner', 'principal'].includes(roleSlug);
    const isBursar = ['bursar', 'senior_bursar', 'accountant'].includes(role) || ['bursar', 'senior_bursar', 'accountant'].includes(roleSlug);
    const isTeacher = ['teacher', 'form_teacher', 'subject_teacher'].includes(role) || ['teacher', 'form_teacher', 'subject_teacher'].includes(roleSlug);
    const isAdmissions = ['clerk', 'admissions_clerk'].includes(role) || ['clerk', 'admissions_clerk'].includes(roleSlug);

    const installedSlugs = new Set((tenant.modules || []).map((m) => m.module_slug));
    // Core modules are always available
    installedSlugs.add('core_directory');
    installedSlugs.add('core_academics');

    const schoolApps = [];

    if (canAccessAnyPage(operator, ['bursary.overview', 'academics.students', 'academics.gradebook']) && (isAdmin || isBursar || canAccessPage(operator, 'bursary.overview'))) {
        schoolApps.push({
            id: 'overview',
            href: '/overview',
            name: 'Executive Analytics',
            caption: 'Metrics & charts',
            icon: 'analytics',
            dock: true,
            badge: null
        });
    }

    if (installedSlugs.has('core_directory') && canAccessPage(operator, 'academics.students')) {
        schoolApps.push({
            id: 'directory',
            href: '/directory',
            name: 'Students & Directory',
            caption: 'Admissions & rosters',
            icon: 'directory',
            dock: true,
            badge: metrics.studentCount > 0 ? String(metrics.studentCount) : null
        });
    }

    // Bursar / Accounts role completely hides academic grade editing tools & continuous assessment grid
    if (!isBursar && installedSlugs.has('core_academics') && canAccessAnyPage(operator, ['academics.gradebook', 'academics.attendance', 'academics.classes', 'academics.students'])) {
        schoolApps.push({
            id: 'academics',
            href: '/academics',
            name: 'Academics & Gradebook',
            caption: 'Scores & attendance',
            icon: 'academics',
            dock: true,
            badge: null
        });
    }

    if (installedSlugs.has('core_academics') && canAccessPage(operator, 'academics.report_cards')) {
        schoolApps.push({
            id: 'report_cards',
            href: '/report-cards',
            name: 'Report Cards',
            caption: 'Branded term sheets',
            icon: 'report-cards',
            dock: true,
            badge: null
        });
    }

    if (canAccessPage(operator, 'academics.classes')) {
        schoolApps.push({
            id: 'sections',
            href: '/sections',
            name: 'Sections & Promotions',
            caption: 'Mapping matrix',
            icon: 'sections',
            dock: false,
            badge: null
        });
    }

    if (installedSlugs.has('cbt_exams') && (canAccessPage(operator, 'academics.gradebook') || hasCapability(operator, 'can_manage_cbt'))) {
        schoolApps.push({
            id: 'cbt',
            href: '/cbt',
            name: 'CBT & Offline Exams',
            caption: 'Timed lab tests',
            icon: 'cbt',
            dock: false,
            badge: null
        });
    }

    if (installedSlugs.has('teacher_portal') && (isTeacher || isAdmin || canAccessPage(operator, 'academics.gradebook'))) {
        schoolApps.push({
            id: 'teacher_portal',
            href: '/teacher-portal',
            name: 'Teacher Portal',
            caption: 'Assigned classes & desk',
            icon: 'academics',
            dock: false,
            badge: null
        });
    }

    if ((installedSlugs.has('student_portal') || installedSlugs.has('parent_portal')) && (isAdmin || role === 'teacher')) {
        const stuMod = (tenant.modules || []).find((m) => m.module_slug === 'student_portal');
        const cbtOn = installedSlugs.has('cbt_exams') && installedSlugs.has('student_portal') && stuMod?.public_settings?.cbt_portal_enabled !== false;
        schoolApps.push({
            id: 'portal',
            href: '/portal',
            name: 'Student & Parent Portal',
            caption: 'Family views & CBT switch',
            icon: 'students',
            dock: false,
            badge: installedSlugs.has('cbt_exams') ? (cbtOn ? 'CBT On' : 'CBT Off') : null
        });
    }

    if (installedSlugs.has('result_pin_checker') && (isAdmin || canAccessPage(operator, 'academics.report_cards'))) {
        schoolApps.push({
            id: 'result_checker',
            href: '/result-checker',
            name: 'Result PIN Checker',
            caption: 'Scratch PINs & verify',
            icon: 'vault',
            dock: false,
            badge: null
        });
    }

    if (installedSlugs.has('bursary_ledger') && canAccessAnyPage(operator, ['bursary.overview', 'bursary.ledger', 'bursary.receipts'])) {
        schoolApps.push({
            id: 'bursary',
            href: '/bursary',
            name: 'Bursary & Fee Ledger',
            caption: 'Ledgers & billing',
            icon: 'bursary',
            dock: true,
            badge: (!shouldMaskFinance(operator) && metrics.unpaidStudents > 0) ? `${metrics.unpaidStudents} due` : null,
            badgeVariant: metrics.unpaidStudents > 0 ? 'is-warning' : ''
        });
    }

    if ((installedSlugs.has('paystack_gateway') || installedSlugs.has('bursary_ledger')) && canAccessPage(operator, 'bursary.receipts')) {
        schoolApps.push({
            id: 'checkout',
            href: '/checkout',
            name: installedSlugs.has('paystack_gateway') ? 'Paystack Collections' : 'Fee Checkout',
            caption: installedSlugs.has('paystack_gateway') ? 'Online & offline fees' : 'Offline receipting',
            icon: 'checkout',
            dock: true,
            badge: null
        });
    }

    if (installedSlugs.has('mono_direct_debit') && canAccessPage(operator, 'bursary.receipts')) {
        schoolApps.push({
            id: 'mono',
            href: '/checkout',
            name: 'Mono Direct Debit',
            caption: 'Tuition mandates',
            icon: 'direct-debit',
            dock: false,
            badge: null
        });
    }

    if (installedSlugs.has('custom_smtp_mailer') && canAccessPage(operator, 'marketplace.store')) {
        schoolApps.push({
            id: 'smtp',
            href: '/settings?tab=credentials',
            name: 'School Mailer (SMTP)',
            caption: 'Domain dispatch',
            icon: 'mailer',
            dock: false,
            badge: null
        });
    }

    const systemApps = [];
    if (canAccessPage(operator, 'marketplace.store')) {
        systemApps.push({
            id: 'appstore',
            href: '/marketplace',
            name: 'App Store',
            caption: 'Install & manage apps',
            icon: 'appstore',
            dock: true,
            badge: metrics.availableStoreCount > 0 ? `+${metrics.availableStoreCount}` : null
        });
    }
    if (canAccessPage(operator, 'settings.roles')) {
        systemApps.push({
            id: 'staff',
            href: '/users',
            name: 'User Config & Roles',
            caption: 'Parents, Students & RBAC',
            icon: 'staff-rbac',
            dock: false,
            badge: null
        });
    }
    if (isAdmin || isBursar || hasCapability(operator, 'can_import_export_data')) {
        systemApps.push({
            id: 'datatools',
            href: '/data-tools',
            name: 'Data & Sync Tools',
            caption: 'CSV import & outbox',
            icon: 'data-tools',
            dock: false,
            badge: metrics.pendingOutbox > 0 ? String(metrics.pendingOutbox) : null,
            badgeVariant: metrics.pendingOutbox > 0 ? 'is-warning' : ''
        });
    }
    if (canAccessPage(operator, 'branding.studio')) {
        systemApps.push({
            id: 'branding',
            href: '/settings?tab=branding',
            name: 'Brand & Doc Studio',
            caption: 'Crest & letterheads',
            icon: 'branding',
            dock: false,
            badge: null
        });
    }
    if (canAccessPage(operator, 'website.builder')) {
        systemApps.push({
            id: 'website',
            href: '/settings?tab=website',
            name: 'Website Builder',
            caption: tenant.website_config?.is_published
                ? getWebsitePreset(tenant.website_config?.preset).name
                : 'Presets & homepage',
            icon: 'website',
            dock: false,
            badge: tenant.website_config?.is_published ? 'Live' : null
        });
    }
    if (canAccessPage(operator, 'settings.roles')) {
        systemApps.push({
            id: 'terminals',
            href: '/terminals',
            name: 'Shared Terminals',
            caption: 'Offline PIN devices',
            icon: 'terminals',
            dock: false,
            badge: null
        });
    }
    if (canAccessAnyPage(operator, ['settings.billing', 'marketplace.store', 'academics.classes'])) {
        systemApps.push({
            id: 'controls_suite',
            href: '/settings?tab=controls',
            name: 'Controls Suite',
            caption: 'Subjects & term rules',
            icon: 'shield-check',
            dock: false,
            badge: null
        });
        systemApps.push({
            id: 'settings',
            href: '/settings?tab=academics',
            name: 'System Config',
            caption: 'Weights, Matrix & Vault',
            icon: 'settings',
            dock: true,
            badge: null
        });
    }
    if (canAccessPage(operator, 'marketplace.store')) {
        systemApps.push({
            id: 'credentials_vault',
            href: '/settings?tab=credentials',
            name: 'Credentials & Vault',
            caption: 'API keys & SMTP',
            icon: 'vault',
            dock: false,
            badge: null
        });
    }

    if (isAdmin || canAccessPage(operator, 'settings.roles')) {
        systemApps.push({
            id: 'workflows',
            href: '/workflows',
            name: 'Workflow Studio',
            caption: 'Visual n8n automations',
            icon: 'workflow',
            dock: true,
            badge: null
        });
    }

    // Direct Support Relay to Lobey Office Superadmins (available to all school staff)
    systemApps.push({
        id: 'support',
        href: '/support',
        name: 'Support Desk',
        caption: 'Relay to Superadmins',
        icon: 'help-circle',
        dock: true,
        badge: metrics.supportUnread > 0 ? String(metrics.supportUnread) : null,
        badgeVariant: metrics.supportUnread > 0 ? 'is-warning' : ''
    });

    const integrationMap = tenant.module_integrations?.by_slug || {};
    const APP_TO_MODULE = {
        overview: 'overview_analytics', directory: 'core_directory', academics: 'core_academics',
        report_cards: 'report_cards', sections: 'sections', cbt: 'cbt_exams', teacher_portal: 'teacher_portal',
        portal: 'student_portal', result_checker: 'result_pin_checker', bursary: 'bursary_ledger',
        checkout: 'paystack_gateway', mono: 'mono_direct_debit', smtp: 'custom_smtp_mailer',
        staff: 'staff_rbac', datatools: 'data_sync_tools', branding: 'branding_studio',
        website: 'website_builder', terminals: 'shared_terminals'
    };
    [...schoolApps, ...systemApps].forEach((app) => {
        const modSlug = APP_TO_MODULE[app.id];
        if (!modSlug) return;
        const entry = integrationMap[modSlug];
        const mode = entry ? (typeof entry === 'string' ? entry : entry.runtime_mode) : null;
        app.runtimeMode = mode || 'standalone';
        if (app.runtimeMode === 'workflow_integration' && !app.badge) app.badge = 'n8n';
    });

    return { schoolApps, systemApps, allApps: [...schoolApps, ...systemApps] };
}

/**
 * ============================================================================
 * OS Home / Tactile Squircle App Launcher Grid (/)
 * Decluttered with segmented app filter, contextual menu, & slide-over setup.
 * ============================================================================
 */
export async function renderOsHomeLauncher({ mountEl, tenant, operator, navigateTo, onOpenNavigator = null }) {
    const [rawStudents, rawAttendance, ledger, pendingOutbox, setupStatus] = await Promise.all([
        db.students.where('tenant_id').equals(tenant.id).toArray(),
        db.attendance_logs.where('tenant_id').equals(tenant.id).toArray(),
        db.bursary_ledger_entries.toArray(),
        getPendingOutboxCount(tenant.id),
        getFirstRunSetupStatus(tenant.id)
    ]);

    const students = rawStudents.filter((s) => !s.is_deleted && (s.status || 'active') === 'active');
    const attendance = rawAttendance.filter((a) => !a.is_deleted);
    const todayStr = new Date().toISOString().slice(0, 10);
    const todayLogs = attendance.filter((a) => a.attendance_date === todayStr);
    const presentToday = todayLogs.filter((a) => a.status === 'present' || a.status === 'late').length;
    const attPct = todayLogs.length > 0 ? Math.round((presentToday / todayLogs.length) * 100) : null;

    // Count unpaid student balances
    const balMap = new Map();
    let totalCollected = 0;
    for (const e of ledger) {
        const amt = Number(e.amount) || 0;
        const cur = balMap.get(e.student_id) || 0;
        if (e.entry_type === 'debit') balMap.set(e.student_id, cur + amt);
        else {
            balMap.set(e.student_id, cur - amt);
            totalCollected += amt;
        }
    }
    let unpaidStudents = 0;
    for (const bal of balMap.values()) {
        if (bal > 0.01) unpaidStudents++;
    }

    const installedSlugs = new Set((tenant.modules || []).map((m) => m.module_slug));
    const catalog = tenant.marketplace_catalog || [];
    const availableStoreCount = catalog.filter((m) => !m.is_installed && !installedSlugs.has(m.slug)).length;

    const metrics = {
        studentCount: students.length,
        unpaidStudents,
        pendingOutbox,
        availableStoreCount
    };

    const { schoolApps, systemApps } = buildInstalledAppRoster(tenant, operator, metrics);
    const opRole = String(operator?.role || 'teacher');
    const opRoleSlug = String(operator?.role_slug || opRole);
    const isAdmin = ['school_owner', 'principal'].includes(opRole) || ['school_owner', 'principal'].includes(opRoleSlug);
    const isBursar = ['bursar', 'senior_bursar', 'accountant'].includes(opRole) || ['bursar', 'senior_bursar', 'accountant'].includes(opRoleSlug);
    const isTeacher = ['teacher', 'form_teacher', 'subject_teacher'].includes(opRole) || ['teacher', 'form_teacher', 'subject_teacher'].includes(opRoleSlug);
    const isAdmissions = ['clerk', 'admissions_clerk'].includes(opRole) || ['clerk', 'admissions_clerk'].includes(opRoleSlug);

    const needsSetup = isAdmin && !setupStatus.completed;
    const currency = (tenant.modules || []).find((m) => m.module_slug === 'bursary_ledger')?.public_settings?.currency || 'NGN';
    const curr = tenant.curriculum || {};

    // Resolve academic scope labels for assigned teachers
    const assignedArmIds = new Set(operator.assigned_class_arms || []);
    const assignedSubIds = new Set(operator.assigned_subjects || []);
    const currClasses = curr.classes || [];
    const allArms = currClasses.flatMap((c) => (c.arms || []).map((a) => ({
        id: a.id || `${c.id}_${a.arm_name || a.name}`,
        label: `${c.level_name || c.name} ${a.arm_label || a.arm_name || a.name || ''}`.trim()
    })));
    const assignedArmsLabels = allArms.filter((a) => assignedArmIds.has(a.id)).map((a) => a.label);
    const currSubjects = curr.subjects || [];
    const assignedSubjectsLabels = currSubjects.filter((s) => assignedSubIds.has(s.id) || assignedSubIds.has(s.code) || assignedSubIds.has(s.name)).map((s) => s.name);

    let activeCategory = localStorage.getItem('lobey-launcher-cat') || 'all';
    if (activeCategory === 'system' && systemApps.length === 0) activeCategory = 'all';
    let showTelemetry = localStorage.getItem('lobey-launcher-telemetry') !== '0';
    let systemExpanded = window.innerWidth >= 768;

    // Plain-English everyday tasks tailored to the user's role
    const appRoutes = new Set([...schoolApps, ...systemApps].map((a) => String(a.href || '').split('?')[0]));
    let quickTasks = [];
    if (isBursar) {
        quickTasks = [
            { href: '/checkout', label: 'Record Payment', hint: 'Issue official receipt', icon: 'receipt' },
            { href: '/bursary', label: 'Fee Ledgers', hint: 'Student debt balances', icon: 'bursary' },
            { href: '/bursary?tab=receipts', label: 'Receipts Vault', hint: 'Payment audit log', icon: 'vault' },
            { href: '/overview', label: 'Financial KPI', hint: 'Collections analytics', icon: 'analytics' }
        ];
    } else if (isTeacher) {
        quickTasks = [
            { href: '/academics?view=attendance', label: 'Attendance Roll-Call', hint: "Today's class register", icon: 'clipboard-check' },
            { href: '/academics?view=grades', label: 'Assessment Scores', hint: 'Continuous assessments', icon: 'academics' },
            { href: '/teacher-portal', label: 'Teacher Desk', hint: 'Assigned classes & subjects', icon: 'students' },
            { href: '/report-cards', label: 'Report Cards', hint: 'Term score sheets', icon: 'report-cards' }
        ];
    } else if (isAdmissions) {
        quickTasks = [
            { href: '/directory?action=admit', label: 'Admit Student', hint: 'Register new enrollment', icon: 'user-plus' },
            { href: '/directory', label: 'Student Directory', hint: 'Search & edit students', icon: 'directory' },
            { href: '/sections', label: 'Class Rosters', hint: 'Class arms & capacity', icon: 'sections' }
        ];
    } else {
        // Admin / Principal / Owner
        quickTasks = [
            ...(appRoutes.has('/directory') ? [{ href: '/directory', label: 'Add Student', hint: 'Enroll or find', icon: 'user-plus' }] : []),
            ...(appRoutes.has('/academics') ? [{ href: '/academics', label: 'Enter Grades', hint: 'Scores & roll call', icon: 'academics' }] : []),
            ...(appRoutes.has('/bursary') ? [{ href: '/bursary', label: 'Collect Fees', hint: 'Receipts & balances', icon: 'receipt' }] : []),
            { href: '/workflows', label: 'Workflow Studio', hint: 'Automations & alerts', icon: 'workflow' }
        ];
    }

    const openSetupOverlay = async () => {
        if (setupStatus.dismissed) await resumeFirstRunSetup(tenant.id);
        openSlideOver({
            title: 'Workspace Setup Checklist',
            subtitle: `${tenant.school_name} \u00b7 First-run onboarding`,
            kicker: 'WORKSPACE ONBOARDING',
            icon: 'sparkles',
            size: 'lg',
            expandable: true,
            bodyHtml: `<div id="os-setup-drawer-mount"></div>`,
            onMount: async ({ bodyEl, close }) => {
                const target = bodyEl.querySelector('#os-setup-drawer-mount');
                await mountFirstRunSetupWizard({
                    mountEl: target,
                    tenant,
                    operator,
                    onDone: () => {
                        close();
                        renderOsHomeLauncher({ mountEl, tenant, operator, navigateTo, onOpenNavigator });
                    },
                    onDismiss: () => {
                        close();
                        renderOsHomeLauncher({ mountEl, tenant, operator, navigateTo, onOpenNavigator });
                    }
                });
            }
        });
    };

    function renderTile(app) {
        return `
            <a href="${escapeHtml(app.href)}" data-spa-link class="os-app-tile">
                ${app.badge ? `<span class="os-app-badge ${app.badgeVariant || ''}">${escapeHtml(app.badge)}</span>` : ''}
                <div class="os-app-squircle">
                    ${renderIcon(app.icon, { size: 25, strokeWidth: 1.6 })}
                </div>
                <div class="small fw-semibold text-white mb-1">${escapeHtml(app.name)}</div>
                <div class="text-subtle-ink" style="font-size:0.73rem;">${escapeHtml(app.caption)}</div>
            </a>
        `;
    }

    function draw() {
        const showSchool = activeCategory === 'all' || activeCategory === 'school';
        const showSystem = systemApps.length > 0 && (activeCategory === 'all' || activeCategory === 'system');

        mountEl.innerHTML = `
            <div class="os-launcher-wrap">
                <!-- Quiet OS Greeting Header -->
                <header class="d-flex justify-content-between align-items-end flex-wrap gap-3 mb-4">
                    <div>
                        <p class="text-subtle-ink small mb-1 d-flex align-items-center gap-2">
                            <span>${escapeHtml(tenant.school_name)}</span>
                            <span>\u00b7</span>
                            <span>${escapeHtml(curr.calendar?.labels?.[0] || 'Active Term')}</span>
                        </p>
                        <h1 class="font-editorial display-5 text-white mb-0">
                            ${escapeHtml(getTimeGreeting())}, ${escapeHtml(operator.full_name.split(' ')[0])}
                        </h1>
                    </div>
                    <div class="d-flex align-items-center gap-2 flex-wrap">
                        ${needsSetup ? `
                            <button type="button" id="os-open-setup-pill" class="btn btn-ghost-minimal btn-sm px-3 py-2 d-inline-flex align-items-center gap-2 border-warning border-opacity-50 text-warning">
                                ${renderIcon('sparkles', { size: 15 })}
                                <span>Setup Checklist</span>
                            </button>
                        ` : ''}
                        ${isAdmin ? `
                            <a href="/marketplace" data-spa-link class="btn btn-primary-minimal btn-sm px-3 py-2 d-inline-flex align-items-center gap-2">
                                ${renderIcon('appstore', { size: 15 })}
                                <span>App Store</span>
                            </a>
                        ` : ''}
                        <button type="button" id="os-launcher-more-btn" class="lobey-icon-btn" aria-label="Launcher options" aria-haspopup="menu" aria-expanded="false" data-tooltip="View & Quick Options" data-tooltip-pos="bottom">
                            ${renderIcon('more-horizontal', { size: 17 })}
                        </button>
                    </div>
                </header>

                <!-- Unified Search + Category Filter Bar -->
                <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-4">
                    ${onOpenNavigator ? `
                        <button type="button" id="os-home-search-bar" class="surface-card-interactive px-3 py-2 d-flex align-items-center justify-content-between gap-3 text-start flex-grow-1 os-home-search-btn" style="cursor:pointer; max-width: 440px;">
                            <span class="d-flex align-items-center gap-2 text-muted-ink small min-w-0">
                                ${renderIcon('search', { size: 15, className: 'text-subtle-ink flex-shrink-0' })}
                                <span class="text-truncate">Find a student, app, or setting...</span>
                            </span>
                            <span class="sys-nav-kbd d-none d-sm-inline">Ctrl K</span>
                        </button>
                    ` : '<div></div>'}

                    <div class="d-flex align-items-center gap-2 flex-wrap">
                        <div class="lobey-subtabs" role="tablist" aria-label="Filter app sections">
                            <button type="button" class="lobey-subtab ${activeCategory === 'all' ? 'active' : ''} d-inline-flex align-items-center gap-2" data-launcher-cat="all">
                                ${renderIcon('app-launcher', { size: 13 })}
                                <span>All</span> <span class="tabular-nums opacity-75">${schoolApps.length + systemApps.length}</span>
                            </button>
                            <button type="button" class="lobey-subtab ${activeCategory === 'school' ? 'active' : ''} d-inline-flex align-items-center gap-2" data-launcher-cat="school">
                                ${renderIcon('school', { size: 13 })}
                                <span>School</span> <span class="tabular-nums opacity-75">${schoolApps.length}</span>
                            </button>
                            ${systemApps.length > 0 ? `
                                <button type="button" class="lobey-subtab ${activeCategory === 'system' ? 'active' : ''} d-inline-flex align-items-center gap-2" data-launcher-cat="system">
                                    ${renderIcon('settings', { size: 13 })}
                                    <span>Settings</span> <span class="tabular-nums opacity-75">${systemApps.length}</span>
                                </button>
                            ` : ''}
                        </div>
                        <button type="button" id="os-launcher-tour-btn" class="btn btn-ghost-minimal btn-sm px-3 d-inline-flex align-items-center gap-1" style="min-height:38px;">
                            ${renderIcon('help-circle', { size: 15 })}
                            <span>Guide Me</span>
                        </button>
                    </div>
                </div>

                <!-- Academic Scopes Banner for Form & Subject Teachers -->
                ${isTeacher && (assignedArmsLabels.length > 0 || assignedSubjectsLabels.length > 0) ? `
                    <div class="p-3 mb-4 rounded-3 d-flex flex-wrap align-items-center justify-content-between gap-3 border border-secondary border-opacity-25" style="background: rgba(255, 255, 255, 0.02);">
                        <div class="d-flex align-items-center gap-3">
                            <span class="d-inline-flex align-items-center justify-content-center rounded-circle flex-shrink-0" style="width:36px;height:36px;background:rgba(255,255,255,0.06);color:#F3F2EE;">
                                <i class="fa-solid fa-graduation-cap"></i>
                            </span>
                            <div>
                                <div class="small fw-semibold text-white">Assigned Academic Desk</div>
                                <div class="text-subtle-ink" style="font-size:0.75rem;">
                                    ${assignedArmsLabels.length > 0 ? `Classes: <span class="text-white">${escapeHtml(assignedArmsLabels.join(', '))}</span>` : 'All Class Arms'}
                                    ${assignedSubjectsLabels.length > 0 ? ` \u00b7 Subjects: <span class="text-white">${escapeHtml(assignedSubjectsLabels.join(', '))}</span>` : ''}
                                </div>
                            </div>
                        </div>
                        <a href="/teacher-portal" data-spa-link class="btn btn-ghost-minimal btn-sm px-3 py-2 small d-inline-flex align-items-center gap-2">
                            <span>Open Desk</span>
                            ${renderIcon('arrow-right', { size: 14 })}
                        </a>
                    </div>
                ` : ''}

                <!-- Plain-English Quick Tasks Strip (Effortless First-Tap Actions) -->
                ${quickTasks.length > 0 ? `
                    <section class="mb-4" aria-label="Common tasks">
                        <div class="os-quick-tasks">
                            ${quickTasks.map((qt) => `
                                <a href="${escapeHtml(qt.href)}" data-spa-link class="os-quick-task-card">
                                    <span class="os-quick-task-icon">${renderIcon(qt.icon, { size: 18 })}</span>
                                    <span class="min-w-0">
                                        <span class="d-block small fw-semibold text-white text-truncate">${escapeHtml(qt.label)}</span>
                                        <span class="d-block text-subtle-ink text-truncate" style="font-size:0.72rem;">${escapeHtml(qt.hint)}</span>
                                    </span>
                                </a>
                            `).join('')}
                        </div>
                    </section>
                ` : ''}

                <!-- Role-Scoped Live Telemetry Strip -->
                ${showTelemetry ? `
                    <div class="row g-2 mb-4 lp-hscroll-row lp-hscroll-row--compact">
                        ${isBursar ? `
                            <div class="col-6 col-md-3">
                                <a href="/bursary" data-spa-link class="surface-card-interactive p-3 d-block text-decoration-none">
                                    <div class="d-flex justify-content-between align-items-center text-subtle-ink" style="font-size:0.72rem;">
                                        <span>Total Collections</span>
                                        ${renderIcon('bursary', { size: 15 })}
                                    </div>
                                    <div class="h6 fw-semibold text-white mb-0 mt-1 text-truncate tabular-nums">${escapeHtml(formatCurrency(totalCollected, currency))}</div>
                                </a>
                            </div>
                            <div class="col-6 col-md-3">
                                <a href="/bursary" data-spa-link class="surface-card-interactive p-3 d-block text-decoration-none">
                                    <div class="d-flex justify-content-between align-items-center text-subtle-ink" style="font-size:0.72rem;">
                                        <span>Outstanding Debt</span>
                                        ${renderIcon('alert-triangle', { size: 15 })}
                                    </div>
                                    <div class="h5 fw-semibold ${unpaidStudents > 0 ? 'text-warning' : 'text-white'} mb-0 mt-1 tabular-nums">${unpaidStudents} students</div>
                                </a>
                            </div>
                            <div class="col-6 col-md-3">
                                <a href="/checkout" data-spa-link class="surface-card-interactive p-3 d-block text-decoration-none">
                                    <div class="d-flex justify-content-between align-items-center text-subtle-ink" style="font-size:0.72rem;">
                                        <span>Ledger Entries</span>
                                        ${renderIcon('receipt', { size: 15 })}
                                    </div>
                                    <div class="h5 fw-semibold text-white mb-0 mt-1 tabular-nums">${ledger.length}</div>
                                </a>
                            </div>
                        ` : (shouldMaskFinance(operator) ? `
                            <div class="col-6 col-md-3">
                                <a href="/directory" data-spa-link class="surface-card-interactive p-3 d-block text-decoration-none">
                                    <div class="d-flex justify-content-between align-items-center text-subtle-ink" style="font-size:0.72rem;">
                                        <span>Enrolled Students</span>
                                        ${renderIcon('students', { size: 15 })}
                                    </div>
                                    <div class="h5 fw-semibold text-white mb-0 mt-1 tabular-nums">${students.length}</div>
                                </a>
                            </div>
                            <div class="col-6 col-md-3">
                                <a href="/academics" data-spa-link class="surface-card-interactive p-3 d-block text-decoration-none">
                                    <div class="d-flex justify-content-between align-items-center text-subtle-ink" style="font-size:0.72rem;">
                                        <span>Attendance Today</span>
                                        ${renderIcon('clipboard-check', { size: 15 })}
                                    </div>
                                    <div class="h5 fw-semibold text-white mb-0 mt-1 tabular-nums">${attPct !== null ? `${attPct}%` : '\u2014'}</div>
                                </a>
                            </div>
                            <div class="col-6 col-md-3">
                                <a href="/teacher-portal" data-spa-link class="surface-card-interactive p-3 d-block text-decoration-none">
                                    <div class="d-flex justify-content-between align-items-center text-subtle-ink" style="font-size:0.72rem;">
                                        <span>Assigned Arms</span>
                                        ${renderIcon('academics', { size: 15 })}
                                    </div>
                                    <div class="h5 fw-semibold text-white mb-0 mt-1 tabular-nums">${assignedArmsLabels.length > 0 ? assignedArmsLabels.length : 'All'}</div>
                                </a>
                            </div>
                        ` : `
                            <div class="col-6 col-md-3">
                                <a href="/directory" data-spa-link class="surface-card-interactive p-3 d-block text-decoration-none">
                                    <div class="d-flex justify-content-between align-items-center text-subtle-ink" style="font-size:0.72rem;">
                                        <span>Students</span>
                                        ${renderIcon('students', { size: 15 })}
                                    </div>
                                    <div class="h5 fw-semibold text-white mb-0 mt-1 tabular-nums">${students.length}</div>
                                </a>
                            </div>
                            <div class="col-6 col-md-3">
                                <a href="/academics" data-spa-link class="surface-card-interactive p-3 d-block text-decoration-none">
                                    <div class="d-flex justify-content-between align-items-center text-subtle-ink" style="font-size:0.72rem;">
                                        <span>Attendance Today</span>
                                        ${renderIcon('clipboard-check', { size: 15 })}
                                    </div>
                                    <div class="h5 fw-semibold text-white mb-0 mt-1 tabular-nums">${attPct !== null ? `${attPct}%` : '\u2014'}</div>
                                </a>
                            </div>
                            <div class="col-6 col-md-3">
                                <a href="${installedSlugs.has('bursary_ledger') ? '/bursary' : '/marketplace'}" data-spa-link class="surface-card-interactive p-3 d-block text-decoration-none">
                                    <div class="d-flex justify-content-between align-items-center text-subtle-ink" style="font-size:0.72rem;">
                                        <span>Fees Collected</span>
                                        ${renderIcon('bursary', { size: 15 })}
                                    </div>
                                    <div class="h6 fw-semibold text-white mb-0 mt-1 text-truncate tabular-nums">${escapeHtml(formatCurrency(totalCollected, currency))}</div>
                                </a>
                            </div>
                        `)}
                        <div class="col-6 col-md-3">
                            <a href="/data-tools?tab=sync" data-spa-link class="surface-card-interactive p-3 d-block text-decoration-none">
                                <div class="d-flex justify-content-between align-items-center text-subtle-ink" style="font-size:0.72rem;">
                                    <span>Device Sync</span>
                                    ${renderIcon('sync', { size: 15 })}
                                </div>
                                <div class="h5 fw-semibold ${pendingOutbox > 0 ? 'text-warning' : 'text-white'} mb-0 mt-1 tabular-nums">${pendingOutbox === 0 ? 'All saved' : `${pendingOutbox} offline`}</div>
                            </a>
                        </div>
                    </div>
                ` : ''}

                <!-- Installed School Apps Grid -->
                ${showSchool ? `
                    <section class="mb-5" aria-label="Installed School Apps">
                        <div class="d-flex justify-content-between align-items-center mb-3">
                            <h2 class="small fw-semibold text-subtle-ink text-uppercase mb-0" style="letter-spacing:0.08em;">
                                School Apps
                            </h2>
                            <span class="small text-subtle-ink">${schoolApps.length} installed</span>
                        </div>
                        <div class="os-app-grid">
                            ${schoolApps.map(renderTile).join('')}
                        </div>
                    </section>
                ` : ''}

                <!-- System & Studio Apps Grid (Collapsible on mobile to keep Home uncluttered) -->
                ${showSystem ? `
                    <section aria-label="Admin and Settings Tools">
                        <button type="button" id="os-system-section-toggle" class="os-section-collapse-btn mb-3" aria-expanded="${(activeCategory === 'system' || systemExpanded) ? 'true' : 'false'}">
                            <span class="d-flex align-items-center gap-2">
                                <span class="small fw-semibold text-subtle-ink text-uppercase" style="letter-spacing:0.08em;">Admin &amp; Settings</span>
                                <span class="lobey-pill text-subtle-ink" style="font-size:0.68rem;">${systemApps.length} tools \u00b7 ${escapeHtml((tenant.plan?.name || 'Starter'))}</span>
                            </span>
                            <span class="text-subtle-ink d-inline-flex align-items-center gap-1 small">
                                <span class="d-md-none" style="font-size:0.74rem;">${(activeCategory === 'system' || systemExpanded) ? 'Hide' : 'Show'}</span>
                                <span style="display:inline-flex;transition:transform 0.2s ease;transform:rotate(${(activeCategory === 'system' || systemExpanded) ? '180deg' : '0deg'});">
                                    ${renderIcon('chevron-down', { size: 15 })}
                                </span>
                            </span>
                        </button>
                        ${(activeCategory === 'system' || systemExpanded) ? `
                            <div class="os-app-grid">
                                ${systemApps.map(renderTile).join('')}
                            </div>
                        ` : ''}
                    </section>
                ` : ''}
            </div>
        `;

        mountEl.querySelectorAll('[data-spa-link]').forEach((a) => {
            a.addEventListener('click', (e) => {
                e.preventDefault();
                navigateTo(a.getAttribute('href'));
            });
        });

        mountEl.querySelector('#os-home-search-bar')?.addEventListener('click', () => onOpenNavigator?.());
        mountEl.querySelector('#os-open-setup-pill')?.addEventListener('click', openSetupOverlay);
        mountEl.querySelector('#os-launcher-tour-btn')?.addEventListener('click', (e) => {
            openMenu({
                trigger: e.currentTarget,
                width: 260,
                items: [
                    {
                        label: 'Complete App Tour',
                        subtitle: 'Full walkthrough of all OS workspaces',
                        icon: 'compass',
                        onSelect: () => startLobeyOsTour({ tenant, operator, apps: [...schoolApps, ...systemApps], navigateTo })
                    },
                    {
                        label: 'Home Page Guide',
                        subtitle: 'Explain icons, quick tasks & controls on this screen',
                        icon: 'help-circle',
                        onSelect: () => startPageTour({ route: '/', tenant, operator, navigateTo })
                    }
                ]
            });
        });
        mountEl.querySelector('#os-system-section-toggle')?.addEventListener('click', () => {
            systemExpanded = !systemExpanded;
            draw();
        });

        mountEl.querySelectorAll('[data-launcher-cat]').forEach((btn) => {
            btn.addEventListener('click', () => {
                activeCategory = btn.dataset.launcherCat;
                localStorage.setItem('lobey-launcher-cat', activeCategory);
                draw();
            });
        });

        mountEl.querySelector('#os-launcher-more-btn')?.addEventListener('click', (e) => {
            openMenu({
                trigger: e.currentTarget,
                width: 244,
                items: [
                    { type: 'label', label: 'Launcher Layout' },
                    {
                        label: showTelemetry ? 'Hide Live Telemetry Strip' : 'Show Live Telemetry Strip',
                        icon: 'analytics',
                        active: showTelemetry,
                        onSelect: () => {
                            showTelemetry = !showTelemetry;
                            localStorage.setItem('lobey-launcher-telemetry', showTelemetry ? '1' : '0');
                            draw();
                        }
                    },
                    ...(needsSetup ? [
                        { type: 'divider' },
                        {
                            label: 'Open Setup Checklist',
                            subtitle: 'Configure arms, fees & keys',
                            icon: 'sparkles',
                            onSelect: openSetupOverlay
                        }
                    ] : []),
                    { type: 'divider' },
                    {
                        label: 'Executive Analytics',
                        subtitle: 'Full metrics & charts',
                        icon: 'analytics',
                        onSelect: () => navigateTo('/overview')
                    },
                    ...(isAdmin ? [{
                        label: 'System Settings',
                        subtitle: `${tenant.plan?.name || 'Starter'} Plan & Studio`,
                        icon: 'settings',
                        onSelect: () => navigateTo('/settings?tab=academics')
                    }] : [])
                ]
            });
        });
    }

    draw();
}
