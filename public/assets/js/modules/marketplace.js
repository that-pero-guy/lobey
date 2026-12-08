import { cacheTenantBootstrap } from '../db.js';
import { toast, confirmDialog } from '../ui/notifications.js';
import {
    escapeHtml,
    setButtonLoading,
    bindPasswordToggles,
    renderEmptyState,
    bindLongPressButton
} from '../ui/components.js';
import { renderIcon } from '../ui/icons.js';
import { openMenu } from '../ui/overlays.js';
import { mountAppPreviewStage } from '../ui/app-preview-stage.js';
import { renderAppStoreSkeleton } from '../ui/skeletons.js';

const APP_ROUTE_MAP = {
    core_directory: '/directory',
    core_academics: '/academics',
    teacher_portal: '/teacher-portal',
    student_portal: '/portal',
    parent_portal: '/portal',
    result_pin_checker: '/result-checker',
    cbt_exams: '/cbt',
    bursary_ledger: '/bursary',
    paystack_gateway: '/checkout',
    mono_direct_debit: '/checkout',
    custom_smtp_mailer: null
};

const APP_ROLE_ACCESS = {
    core_directory: ['School Owner', 'Principal', 'Teachers', 'Bursar'],
    core_academics: ['School Owner', 'Principal', 'Teachers'],
    teacher_portal: ['Teachers', 'Form Teachers', 'Principal', 'School Owner'],
    student_portal: ['Students', 'School Owner', 'Principal'],
    parent_portal: ['Parents / Guardians', 'School Owner', 'Principal'],
    result_pin_checker: ['Students', 'Parents', 'Exam Officer', 'School Owner'],
    bursary_ledger: ['School Owner', 'Principal', 'Bursar'],
    paystack_gateway: ['School Owner', 'Bursar', 'Parents & Students (Checkout)'],
    mono_direct_debit: ['School Owner', 'Bursar', 'Parents'],
    cbt_exams: ['School Owner', 'Principal', 'Teachers', 'Students (via Student Portal)'],
    custom_smtp_mailer: ['School Owner', 'Principal', 'Bursar']
};

const FILTER_CATEGORIES = [
    { id: 'all', label: 'All' },
    { id: 'installed', label: 'Installed' },
    { id: 'portals', label: 'Portals & Dashboards' },
    { id: 'core', label: 'Core OS' },
    { id: 'finance', label: 'Finance & Billing' },
    { id: 'academics', label: 'Academics' },
    { id: 'integrations', label: 'Payments' },
    { id: 'communications', label: 'Communications' }
];

async function refreshTenantBootstrap(tenant) {
    const bootRes = await fetch('/api/v1/bootstrap');
    if (bootRes.ok) {
        const payload = await bootRes.json();
        await cacheTenantBootstrap(payload.tenant, payload.server_time_ms);
        Object.assign(tenant, payload.tenant);
    }
}

/**
 * ============================================================================
 * Lobey App Store Experience (/marketplace)
 * Features:
 *  - Interactive MacBook & iPhone Live Previews (In-Motion + Hands-On) for every app
 *  - Guided 3-Step Post-Install Setup Wizard Modal (auto-prompted on install or pending setup)
 *  - Category Dropdown Menu & Instant Search
 *  - Slide-Over Product Sheet + Seamless Plan Upgrade Modal
 * ============================================================================
 */
export async function renderMarketplaceModule(container, {
    tenant,
    onModulesChanged = null,
    onOpenSettingsPlan = null,
    onLaunchApp = null
}) {
    let catalog = [];
    let plans = [];
    let planInfo = {
        slug: tenant.plan?.slug || 'starter',
        name: tenant.plan?.name || 'Starter',
        effective_slug: tenant.plan?.effective_slug || tenant.plan?.slug || 'starter',
        effective_name: tenant.plan?.effective_name || tenant.plan?.name || 'Starter',
        is_expired: Boolean(tenant.plan?.is_expired),
        plan_status: tenant.plan?.plan_status || 'active',
        plan_expires_at: tenant.plan?.plan_expires_at || null,
        days_remaining: tenant.plan?.days_remaining ?? null,
        revoked_modules: Array.isArray(tenant.plan?.revoked_modules) ? tenant.plan.revoked_modules : (tenant.revoked_modules || [])
    };
    let offlineMode = !navigator.onLine;
    let activeFilter = 'all';
    let searchQuery = '';
    let selectedSlug = null;
    let detailTab = 'overview'; // 'overview' | 'config'
    let upgradeModalTargetMod = null;
    let uninstallTargetMod = null;

    // Setup Wizard Modal State
    let setupWizardSlug = null;
    let setupWizardStep = 1; // 1 = Configure, 2 = Permissions & Ready Check, 3 = Complete
    let setupWizardDraft = { publicSettings: {}, secrets: {} };

    // Active preview controllers (destroyed on re-render to prevent timer leaks)
    let heroPreviewCtrl = null;
    let sheetPreviewCtrl = null;

    const cleanupPreviews = () => {
        heroPreviewCtrl?.destroy?.();
        heroPreviewCtrl = null;
        sheetPreviewCtrl?.destroy?.();
        sheetPreviewCtrl = null;
    };

    const setupKey = (slug) => `lobey_app_setup_done_${tenant.id}_${slug}`;
    const isSetupMarkedDone = (slug) => localStorage.getItem(setupKey(slug)) === '1';
    const markSetupDone = (slug) => localStorage.setItem(setupKey(slug), '1');

    const schoolDomain = `${tenant.subdomain || 'westwood'}.lobey.app`;

    container.innerHTML = renderAppStoreSkeleton();

    async function loadStoreData() {
        offlineMode = !navigator.onLine;
        if (!offlineMode) {
            try {
                const [catRes, plansRes] = await Promise.all([
                    fetch('/api/v1/marketplace'),
                    fetch('/api/v1/billing/plans')
                ]);
                if (catRes.ok) {
                    const data = await catRes.json();
                    catalog = data.modules || [];
                    if (data.plan) {
                        planInfo = { ...planInfo, ...data.plan };
                    }
                }
                if (plansRes.ok) {
                    const pData = await plansRes.json();
                    plans = pData.plans || [];
                    planInfo = {
                        ...planInfo,
                        slug: pData.current_plan || planInfo.slug,
                        effective_slug: pData.effective_plan || planInfo.effective_slug,
                        effective_name: pData.effective_plan_name || planInfo.effective_name,
                        is_expired: Boolean(pData.is_expired ?? planInfo.is_expired),
                        plan_status: pData.plan_status || planInfo.plan_status,
                        plan_expires_at: pData.plan_expires_at ?? planInfo.plan_expires_at,
                        days_remaining: pData.days_remaining ?? planInfo.days_remaining,
                        revoked_modules: Array.isArray(pData.revoked_modules) ? pData.revoked_modules : planInfo.revoked_modules
                    };
                }
                if (catalog.length > 0) return;
            } catch {
                offlineMode = true;
            }
        }

        if (Array.isArray(tenant.marketplace_catalog) && tenant.marketplace_catalog.length > 0) {
            catalog = tenant.marketplace_catalog;
        } else {
            catalog = (tenant.modules || []).map((m) => ({
                slug: m.module_slug,
                name: m.name,
                category: m.category,
                icon_class: 'fa-solid fa-cube',
                developer_name: 'Lobey Core',
                short_tagline: 'Installed in this school workspace.',
                long_description: 'Installed in this school workspace.',
                features: [],
                screenshots: [],
                offline_capable: true,
                is_core_mandatory: Boolean(m.is_core_mandatory),
                min_plan_slug: m.min_plan_slug || 'starter',
                is_unlocked_by_plan: true,
                is_installed: true,
                public_settings: m.public_settings || {},
                config_fields_schema: [],
                has_secrets: Boolean(m.has_secrets),
                version: '1.0.0'
            }));
        }
    }

    function needsConfigurationBeforeUse(mod) {
        const fields = Array.isArray(mod?.config_fields_schema) ? mod.config_fields_schema : [];
        return fields.some((f) => Boolean(f.secret || f.type === 'password' || f.type === 'secret'));
    }

    function appNeedsSetupPrompt(mod) {
        if (!mod || !mod.is_installed || mod.is_core_mandatory) return false;
        if (needsConfigurationBeforeUse(mod) && !mod.has_secrets) return true;
        return !isSetupMarkedDone(mod.slug);
    }

    function openSetupWizard(mod, startStep = 1) {
        if (!mod) return;
        setupWizardSlug = mod.slug;
        setupWizardStep = startStep;
        const defaults = mod.slug === 'bursary_ledger'
            ? { currency: 'NGN', receipt_prefix: 'RCT', ...(mod.public_settings || {}) }
            : { ...(mod.public_settings || {}) };
        setupWizardDraft = { publicSettings: defaults, secrets: {} };
        render();
    }

    async function quickInstallModule(mod, btnEl = null, autoInstallDeps = false) {
        if (offlineMode) {
            toast.warning('Offline mode', 'Reconnect to the internet to install or configure App Store apps.');
            return;
        }
        const depStatus = mod.dependency_status || { satisfied: true, missing_all: [], missing_any: [] };
        if (!depStatus.satisfied && !autoInstallDeps) {
            selectedSlug = mod.slug;
            detailTab = 'overview';
            render();
            toast.warning('Prerequisite app required', `Review required dependencies for ${mod.name} before installing.`);
            return;
        }

        if (btnEl) setButtonLoading(btnEl, true, autoInstallDeps ? 'Installing apps...' : 'Installing...');
        try {
            const defaults = mod.slug === 'bursary_ledger'
                ? { currency: 'NGN', receipt_prefix: 'RCT' }
                : (mod.slug === 'student_portal'
                    ? { cbt_portal_enabled: true, allow_report_download: true, ...(mod.public_settings || {}) }
                    : (mod.public_settings || {}));

            const res = await fetch('/api/v1/marketplace/configure', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    module_slug: mod.slug,
                    is_enabled: true,
                    public_settings: defaults,
                    secrets: {},
                    auto_install_dependencies: autoInstallDeps
                })
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Could not install app.');

            catalog = data.modules || data.catalog || catalog;
            await refreshTenantBootstrap(tenant);
            if (onModulesChanged) await onModulesChanged(tenant);
            toast.success(`${mod.name} installed`, autoInstallDeps
                ? 'Installed required dependencies and activated the app.'
                : 'Complete the quick setup wizard to start using it.');

            // Immediately launch the Setup Wizard Modal to prompt setup
            const freshMod = catalog.find((m) => m.slug === mod.slug) || { ...mod, is_installed: true };
            selectedSlug = null;
            openSetupWizard(freshMod, 1);
        } catch (err) {
            toast.error('Installation failed', err.message);
            if (btnEl) setButtonLoading(btnEl, false);
        }
    }

    function launchOrOpen(mod) {
        // If installed but setup not yet completed, prompt the Setup Wizard Modal first!
        if (appNeedsSetupPrompt(mod)) {
            openSetupWizard(mod, 1);
            return;
        }
        const route = APP_ROUTE_MAP[mod.slug];
        if (route && onLaunchApp) {
            document.getElementById('lobey-marketplace-overlays')?.remove();
            document.body.classList.remove('lobey-overlay-lock');
            onLaunchApp(route);
            return;
        }
        selectedSlug = mod.slug;
        detailTab = 'config';
        render();
    }

    function renderSmartActionBtn(mod, sizeClass = 'btn-sm') {
        const isUnlocked = mod.is_unlocked_by_plan !== false;
        const isRevokedByExpiry = Boolean(mod.is_revoked_by_expiry);
        const minPlan = String(mod.min_plan_slug || 'starter');
        const planTitle = mod.min_plan_name || (minPlan.charAt(0).toUpperCase() + minPlan.slice(1));

        if (mod.is_installed) {
            if (appNeedsSetupPrompt(mod)) {
                return `
                    <button type="button" class="btn btn-primary-minimal ${sizeClass} px-3 app-action-setup" data-slug="${escapeHtml(mod.slug)}">
                        Complete Setup
                    </button>
                `;
            }
            const hasRoute = Boolean(APP_ROUTE_MAP[mod.slug]);
            return `
                <button type="button" class="btn btn-ghost-minimal ${sizeClass} px-3 app-action-open" data-slug="${escapeHtml(mod.slug)}">
                    ${hasRoute ? 'Open' : 'Configure'}
                </button>
            `;
        }
        if (isUnlocked) {
            return `
                <button type="button" class="btn btn-primary-minimal ${sizeClass} px-3 app-action-install" data-slug="${escapeHtml(mod.slug)}" ${offlineMode ? 'disabled' : ''}>
                    Get
                </button>
            `;
        }
        if (isRevokedByExpiry) {
            return `
                <button type="button" class="btn btn-danger-minimal ${sizeClass} px-3 app-action-upgrade" data-slug="${escapeHtml(mod.slug)}" ${offlineMode ? 'disabled' : ''}>
                    Renew to Restore
                </button>
            `;
        }
        return `
            <button type="button" class="btn btn-ghost-minimal ${sizeClass} px-3 border-warning border-opacity-50 text-warning app-action-upgrade" data-slug="${escapeHtml(mod.slug)}" ${offlineMode ? 'disabled' : ''}>
                Min. Tier: ${escapeHtml(planTitle)}+
            </button>
        `;
    }

    function formatShortDate(dtStr) {
        if (!dtStr) return '';
        const d = new Date(String(dtStr).replace(' ', 'T'));
        if (Number.isNaN(d.getTime())) return String(dtStr);
        return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
    }

    function getFilteredCatalog() {
        const q = searchQuery.trim().toLowerCase();
        return catalog.filter((mod) => {
            if (activeFilter === 'installed' && !mod.is_installed) return false;
            if (activeFilter !== 'all' && activeFilter !== 'installed' && mod.category !== activeFilter) return false;
            if (!q) return true;
            const hay = `${mod.name} ${mod.developer_name} ${mod.short_tagline} ${mod.category} ${(mod.features || []).join(' ')}`.toLowerCase();
            return hay.includes(q);
        });
    }

    // ========================================================================
    // GUIDED POST-INSTALL SETUP WIZARD MODAL
    // ========================================================================
    function renderSetupWizardModal(mod) {
        if (!mod) return '';
        const fields = Array.isArray(mod.config_fields_schema) ? mod.config_fields_schema : [];
        const roles = APP_ROLE_ACCESS[mod.slug] || ['School Owner', 'Principal'];
        const hasRoute = Boolean(APP_ROUTE_MAP[mod.slug]);
        const steps = ['Configure', 'Access & Sync', 'Ready'];

        return `
            <div class="os-sheet-backdrop d-flex align-items-center justify-content-center p-3" id="setup-wizard-backdrop" role="dialog" aria-modal="true" aria-labelledby="setup-wizard-title">
                <div class="surface-card lobey-popup-modal app-setup-modal p-4 p-md-5">
                    <!-- Wizard Header -->
                    <div class="d-flex justify-content-between align-items-start gap-3 mb-3">
                        <div class="d-flex align-items-center gap-3 min-w-0">
                            <div class="os-app-squircle os-app-squircle-sm">
                                ${renderIcon(mod.icon_class || 'cube', { size: 22 })}
                            </div>
                            <div class="min-w-0">
                                <div class="d-flex align-items-center gap-2 flex-wrap mb-1">
                                    <span class="lobey-status-pill is-verified" style="font-size:0.68rem;padding:0.12rem 0.5rem;">
                                        <span class="status-dot online"></span> Installed
                                    </span>
                                    <span class="text-subtle-ink small">Setup Wizard</span>
                                </div>
                                <h2 class="font-editorial h3 text-white mb-0 text-truncate" id="setup-wizard-title">Set up ${escapeHtml(mod.name)}</h2>
                            </div>
                        </div>
                        <button type="button" id="setup-wiz-close" class="lobey-icon-btn lobey-modal-close-btn flex-shrink-0" aria-label="Close setup wizard" title="Close setup wizard (Esc)">
                            ${renderIcon('x', { size: 16 })}
                        </button>
                    </div>

                    <!-- Step Progress Pills -->
                    <div class="wizard-steps-nav mb-4" aria-label="Setup steps">
                        ${steps.map((label, idx) => {
                            const num = idx + 1;
                            const cls = num === setupWizardStep ? 'active' : (num < setupWizardStep ? 'completed' : '');
                            return `
                                <span class="step-pill ${cls}">
                                    <span class="step-num">${num < setupWizardStep ? '\u2713' : num}</span>
                                    <span>${escapeHtml(label)}</span>
                                </span>
                                ${idx < steps.length - 1 ? '<span class="step-pill-sep">\u2192</span>' : ''}
                            `;
                        }).join('')}
                    </div>

                    <!-- STEP 1: CONFIGURATION & VAULT CREDENTIALS -->
                    ${setupWizardStep === 1 ? `
                        <form id="setup-wiz-step1-form">
                            <p class="small text-muted-ink mb-3" style="line-height: 1.6;">
                                ${fields.length > 0
                                    ? `Configure your initial settings for <strong class="text-white">${escapeHtml(mod.name)}</strong>. Any API keys or secrets are sealed server-side with AES-256-GCM encryption.`
                                    : `<strong class="text-white">${escapeHtml(mod.name)}</strong> is installed and ready with zero external credentials required. Confirm your workspace defaults below.`}
                            </p>

                            ${mod.has_secrets ? `
                                <div class="lobey-banner lobey-banner--success mb-3">
                                    <div class="small text-muted-ink">
                                        <strong class="text-white">Vaulted keys detected:</strong> Leave secret inputs blank to keep existing encrypted credentials.
                                    </div>
                                </div>
                            ` : ''}

                            ${fields.length > 0 ? fields.map((f) => {
                                const isSecret = Boolean(f.secret || f.type === 'password' || f.type === 'secret');
                                const inputId = `wiz-fld-${mod.slug}-${f.key}`;
                                const val = isSecret
                                    ? (setupWizardDraft.secrets[f.key] ?? '')
                                    : (setupWizardDraft.publicSettings[f.key] ?? mod.public_settings?.[f.key] ?? '');
                                const placeholder = isSecret
                                    ? (mod.has_secrets ? '\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022 (saved in vault)' : `Enter ${f.label || f.key}`)
                                    : `Enter ${f.label || f.key}`;

                                if (f.type === 'boolean') {
                                    return `
                                        <div class="surface-inset p-3 mb-3">
                                            <div class="form-check form-switch mb-0">
                                                <input class="form-check-input" type="checkbox" role="switch" id="${escapeHtml(inputId)}" name="pub_${escapeHtml(f.key)}" ${val ? 'checked' : ''} />
                                                <label class="form-check-label small text-white" for="${escapeHtml(inputId)}">${escapeHtml(f.label || f.key)}</label>
                                            </div>
                                        </div>
                                    `;
                                }

                                return `
                                    <div class="mb-3">
                                        <label for="${escapeHtml(inputId)}" class="lobey-label">
                                            ${escapeHtml(f.label || f.key)}
                                            ${isSecret ? '<span class="text-subtle-ink ms-1"><i class="fa-solid fa-lock" aria-hidden="true"></i> AES-256 Vault</span>' : ''}
                                        </label>
                                        ${isSecret ? `
                                            <div class="input-group">
                                                <input id="${escapeHtml(inputId)}" type="password" name="sec_${escapeHtml(f.key)}" value="${escapeHtml(val)}" placeholder="${escapeHtml(placeholder)}" autocomplete="off" class="form-control lobey-input font-mono-subtle" />
                                                <button type="button" class="btn btn-ghost-minimal px-3" data-toggle-secret="#${escapeHtml(inputId)}" aria-label="Toggle visibility">
                                                    <i class="fa-regular fa-eye" aria-hidden="true"></i>
                                                </button>
                                            </div>
                                        ` : `
                                            <input id="${escapeHtml(inputId)}" type="${f.type === 'number' ? 'number' : 'text'}" name="pub_${escapeHtml(f.key)}" value="${escapeHtml(val)}" placeholder="${escapeHtml(placeholder)}" autocomplete="off" class="form-control lobey-input font-mono-subtle" />
                                        `}
                                    </div>
                                `;
                            }).join('') : `
                                <div class="surface-inset p-3 mb-3 small">
                                    <div class="d-flex justify-content-between align-items-center mb-2">
                                        <span class="text-muted-ink">Local Offline Storage</span>
                                        <span class="text-white fw-medium">IndexedDB Ready</span>
                                    </div>
                                    <div class="d-flex justify-content-between align-items-center mb-2">
                                        <span class="text-muted-ink">Background Cloud Sync</span>
                                        <span class="text-white fw-medium">Automatic</span>
                                    </div>
                                    <div class="d-flex justify-content-between align-items-center">
                                        <span class="text-muted-ink">App Launcher &amp; Dock</span>
                                        <span class="text-white fw-medium">Added Automatically</span>
                                    </div>
                                </div>
                            `}

                            <div class="wizard-actions-bar">
                                <button type="button" id="setup-wiz-skip" class="btn btn-link p-0 small text-muted-ink text-decoration-none">
                                    Set up later
                                </button>
                                <button type="submit" class="btn btn-primary-minimal px-4 py-2">
                                    Continue <i class="fa-solid fa-arrow-right ms-1" aria-hidden="true"></i>
                                </button>
                            </div>
                        </form>
                    ` : ''}

                    <!-- STEP 2: PERMISSIONS & SAVE -->
                    ${setupWizardStep === 2 ? `
                        <div>
                            <p class="small text-muted-ink mb-3" style="line-height:1.6;">
                                Review who can access <strong class="text-white">${escapeHtml(mod.name)}</strong> inside <strong class="text-white">${escapeHtml(tenant.school_name)}</strong> and confirm activation.
                            </p>

                            <div class="surface-inset p-3 mb-3">
                                <div class="small fw-semibold text-white mb-2">Enabled Staff &amp; Portal Roles</div>
                                <div class="d-flex flex-wrap gap-2">
                                    ${roles.map((r) => `<span class="lobey-pill text-white">${escapeHtml(r)}</span>`).join('')}
                                </div>
                                <div class="text-subtle-ink mt-2" style="font-size:0.74rem;">
                                    You can refine granular capabilities anytime in <strong>Roles &amp; Permissions Studio</strong>.
                                </div>
                            </div>

                            <div class="surface-inset p-3 mb-3 small">
                                <div class="d-flex justify-content-between align-items-center mb-1">
                                    <span class="text-muted-ink">Offline Capability</span>
                                    <span class="text-white fw-medium">${mod.offline_capable ? '100% Offline-First' : 'Encrypted Server Vault'}</span>
                                </div>
                                <div class="d-flex justify-content-between align-items-center">
                                    <span class="text-muted-ink">Vault Secrets</span>
                                    <span class="text-white fw-medium">${Object.keys(setupWizardDraft.secrets).length > 0 ? `${Object.keys(setupWizardDraft.secrets).length} key(s) ready to encrypt` : (mod.has_secrets ? 'Existing vault preserved' : 'None required')}</span>
                                </div>
                            </div>

                            <div class="wizard-actions-bar">
                                <button type="button" id="setup-wiz-back" class="btn btn-ghost-minimal px-3 py-2">
                                    <i class="fa-solid fa-arrow-left me-1" aria-hidden="true"></i> Back
                                </button>
                                <button type="button" id="setup-wiz-finish-btn" class="btn btn-primary-minimal px-4 py-2">
                                    Save &amp; Finish Setup
                                </button>
                            </div>
                        </div>
                    ` : ''}

                    <!-- STEP 3: COMPLETE & LAUNCH -->
                    ${setupWizardStep === 3 ? `
                        <div class="text-center py-2">
                            <div class="lobey-empty-icon mb-3" style="color:var(--lobey-status-success); border-color: rgba(88,184,132,0.4); background: var(--lobey-status-success-bg);">
                                ${renderIcon('check', { size: 22 })}
                            </div>
                            <h3 class="h5 fw-semibold text-white mb-2">${escapeHtml(mod.name)} is Ready</h3>
                            <p class="small text-muted-ink mx-auto mb-4" style="max-width: 400px; line-height:1.6;">
                                Your configuration has been saved and synced across this school's workspace terminals.
                            </p>
                            <div class="d-flex justify-content-center flex-wrap gap-2">
                                <button type="button" id="setup-wiz-done" class="btn btn-ghost-minimal px-4 py-2">Stay in App Store</button>
                                ${hasRoute ? `
                                    <button type="button" id="setup-wiz-launch" class="btn btn-primary-minimal px-4 py-2">
                                        Launch ${escapeHtml(mod.name)} <i class="fa-solid fa-arrow-right ms-1" aria-hidden="true"></i>
                                    </button>
                                ` : ''}
                            </div>
                        </div>
                    ` : ''}
                </div>
            </div>
        `;
    }

    // ========================================================================
    // SLIDE-OVER PRODUCT DETAIL SHEET (WITH MACBOOK / IPHONE LIVE PREVIEW)
    // ========================================================================
    function renderDetailSheet(mod) {
        if (!mod) return '';
        const isUnlocked = mod.is_unlocked_by_plan !== false;
        const fields = Array.isArray(mod.config_fields_schema) ? mod.config_fields_schema : [];
        const hasConfig = fields.length > 0 || !mod.is_core_mandatory;
        const minPlanTitle = mod.is_core_mandatory
            ? 'Core \u00b7 All Tiers'
            : `Min. Tier: ${mod.min_plan_name || String(mod.min_plan_slug || 'Starter').replace(/^\w/, (c) => c.toUpperCase())}+`;

        return `
            <div class="os-sheet-backdrop" id="appstore-sheet-backdrop" role="dialog" aria-modal="true" aria-labelledby="sheet-app-title">
                <div class="os-detail-sheet os-detail-sheet--wide">
                    <!-- Sheet Header -->
                    <div class="p-4 border-bottom border-secondary border-opacity-10">
                        <div class="d-flex justify-content-between align-items-start gap-3 mb-3">
                            <div class="d-flex align-items-center gap-3 min-w-0">
                                <div class="os-app-squircle os-app-squircle-sm">
                                    ${renderIcon(mod.icon_class || 'cube', { size: 22 })}
                                </div>
                                <div class="min-w-0">
                                    <h2 class="h5 fw-semibold text-white mb-0 text-truncate" id="sheet-app-title">${escapeHtml(mod.name)}</h2>
                                    <div class="small text-muted-ink">${escapeHtml(mod.developer_name || 'Lobey Core')} \u00b7 v${escapeHtml(mod.version || '1.0.0')}</div>
                                </div>
                            </div>
                            <button type="button" id="sheet-close-btn" class="lobey-icon-btn" aria-label="Close app details">
                                ${renderIcon('x', { size: 16 })}
                            </button>
                        </div>

                        <div class="d-flex justify-content-between align-items-center flex-wrap gap-2">
                            <div class="d-flex align-items-center gap-2 flex-wrap">
                                <span class="lobey-pill">${escapeHtml(minPlanTitle)}</span>
                                <span class="lobey-pill ${mod.offline_capable ? 'text-white' : 'text-subtle-ink'}">
                                    ${renderIcon(mod.offline_capable ? 'wifi' : 'cloud', { size: 13 })}
                                    <span>${mod.offline_capable ? 'Works 100% Offline' : 'Requires Internet'}</span>
                                </span>
                            </div>
                            <div class="d-flex align-items-center gap-2 flex-wrap">
                                ${mod.is_installed && !mod.is_core_mandatory ? `
                                    <button type="button" id="sheet-run-wizard-btn" class="btn btn-ghost-minimal btn-sm px-3" ${offlineMode ? 'disabled' : ''}>
                                        Setup Wizard
                                    </button>
                                    <button type="button" id="sheet-header-uninstall-btn" class="btn btn-danger-minimal btn-sm px-3 d-inline-flex align-items-center gap-1" ${offlineMode ? 'disabled' : ''}>
                                        ${renderIcon('trash', { size: 13 })}
                                        <span>Uninstall</span>
                                    </button>
                                ` : ''}
                                ${renderSmartActionBtn(mod, 'btn-sm')}
                            </div>
                        </div>

                        ${mod.is_revoked_by_expiry ? `
                            <div class="lobey-banner lobey-banner--danger mt-3 mb-0">
                                <div class="small text-muted-ink">
                                    <strong class="text-white">Revoked \u2014 Plan Expired:</strong> Access to ${escapeHtml(mod.name)} was automatically suspended when your subscription expired. Renew your plan to restore it immediately with your saved records intact.
                                </div>
                            </div>
                        ` : ''}

                        ${hasConfig && isUnlocked ? `
                            <div class="lobey-subtabs mt-3" role="tablist">
                                <button type="button" class="lobey-subtab ${detailTab === 'overview' ? 'active' : ''} sheet-tab-btn" data-tab="overview">
                                    Interactive Preview &amp; Overview
                                </button>
                                <button type="button" class="lobey-subtab ${detailTab === 'config' ? 'active' : ''} sheet-tab-btn" data-tab="config">
                                    ${renderIcon('vault', { size: 14 })}<span>Configuration &amp; Vault</span>
                                </button>
                            </div>
                        ` : ''}
                    </div>

                    <!-- Sheet Body -->
                    <div class="os-detail-sheet-body">
                        ${detailTab === 'overview' || !isUnlocked ? `
                            <!-- Interactive MacBook / iPhone Preview Stage -->
                            <div class="mb-4" id="sheet-device-preview-slot"></div>

                            <p class="text-muted-ink small mb-4" style="line-height: 1.7;">
                                ${escapeHtml(mod.long_description || mod.description)}
                            </p>

                            ${(() => {
                                const dep = mod.dependencies || { requires_all: [], requires_any: [] };
                                const depStat = mod.dependency_status || { satisfied: true, missing_all: [], missing_any: [], dependents_active: [] };
                                const hasAnyDep = (dep.requires_all?.length || 0) > 0 || (dep.requires_any?.length || 0) > 0;
                                if (!hasAnyDep && !(depStat.dependents_active?.length > 0)) return '';
                                const nameOf = (s) => catalog.find((x) => x.slug === s)?.name || s;
                                const isInst = (s) => Boolean(catalog.find((x) => x.slug === s)?.is_installed);
                                return `
                                    <div class="surface-inset p-3 mb-4 small">
                                        <div class="d-flex justify-content-between align-items-center mb-2">
                                            <span class="fw-semibold text-white">Module Dependencies</span>
                                            <span class="lobey-pill ${depStat.satisfied ? 'text-white' : 'text-warning'}" style="font-size:0.68rem;">
                                                ${depStat.satisfied ? 'All Requirements Met' : 'Missing Prerequisites'}
                                            </span>
                                        </div>
                                        ${(dep.requires_all || []).length > 0 ? `
                                            <div class="mb-2">
                                                <div class="text-subtle-ink mb-1" style="font-size:0.72rem;">Requires All:</div>
                                                <div class="d-flex flex-wrap gap-1">
                                                    ${dep.requires_all.map((s) => `
                                                        <span class="lobey-pill ${isInst(s) ? 'text-white' : 'text-warning'}">
                                                            <i class="fa-solid ${isInst(s) ? 'fa-check' : 'fa-link'} me-1" aria-hidden="true"></i>${escapeHtml(nameOf(s))}
                                                        </span>
                                                    `).join('')}
                                                </div>
                                            </div>
                                        ` : ''}
                                        ${(dep.requires_any || []).length > 0 ? `
                                            <div class="mb-2">
                                                <div class="text-subtle-ink mb-1" style="font-size:0.72rem;">Requires At Least One Portal:</div>
                                                <div class="d-flex flex-wrap gap-1">
                                                    ${dep.requires_any.map((s) => `
                                                        <span class="lobey-pill ${isInst(s) ? 'text-white' : 'text-warning'}">
                                                            <i class="fa-solid ${isInst(s) ? 'fa-check' : 'fa-link'} me-1" aria-hidden="true"></i>${escapeHtml(nameOf(s))}
                                                        </span>
                                                    `).join('')}
                                                </div>
                                            </div>
                                        ` : ''}
                                        ${!depStat.satisfied && isUnlocked && !mod.is_installed ? `
                                            <button type="button" id="sheet-install-with-deps-btn" data-slug="${escapeHtml(mod.slug)}" class="btn btn-primary-minimal btn-sm w-100 mt-2 py-2" ${offlineMode ? 'disabled' : ''}>
                                                <i class="fa-solid fa-layer-group me-1" aria-hidden="true"></i>Install Required Prerequisites &amp; Activate
                                            </button>
                                        ` : ''}
                                        ${(depStat.dependents_active || []).length > 0 ? `
                                            <div class="text-subtle-ink mt-2 pt-2 border-top border-secondary border-opacity-10" style="font-size:0.74rem;">
                                                Required by active apps: <strong class="text-white">${depStat.dependents_active.map((d) => escapeHtml(d.name)).join(', ')}</strong>
                                            </div>
                                        ` : ''}
                                    </div>
                                `;
                            })()}

                            <div class="mb-4">
                                <h3 class="small fw-semibold text-white text-uppercase mb-3" style="letter-spacing:0.06em;">What's Included</h3>
                                <ul class="list-unstyled d-flex flex-column gap-2 small text-muted-ink mb-0">
                                    ${(mod.features || []).map((f) => `
                                        <li class="d-flex align-items-start gap-2">
                                            <i class="fa-solid fa-check text-white mt-1" style="font-size:0.72rem;" aria-hidden="true"></i>
                                            <span>${escapeHtml(f)}</span>
                                        </li>
                                    `).join('') || '<li>Core institutional workspace capability.</li>'}
                                </ul>
                            </div>

                            <div class="surface-inset p-3 small">
                                <div class="fw-semibold text-white mb-1">Offline &amp; Data Privacy</div>
                                <div class="text-muted-ink" style="line-height:1.55;">
                                    ${mod.offline_capable
                                        ? 'Records created in this app save atomically to local IndexedDB with 0ms delay and synchronize automatically in the background when reconnected.'
                                        : 'This integration communicates securely through your server-side AES-256-GCM vault and requires an active internet connection.'}
                                </div>
                            </div>
                        ` : `
                            <form id="sheet-config-form" data-slug="${escapeHtml(mod.slug)}">
                                ${mod.has_secrets ? `
                                    <div class="lobey-banner lobey-banner--success mb-3">
                                        <div class="small text-muted-ink">
                                            <strong class="text-white">Credentials vaulted:</strong> Encrypted secrets are stored on the server using AES-256-GCM. Leave secret fields blank to keep existing keys.
                                        </div>
                                    </div>
                                ` : ''}

                                ${fields.map((f) => {
                                    const isSecret = Boolean(f.secret || f.type === 'password' || f.type === 'secret');
                                    const inputId = `sheet-fld-${mod.slug}-${f.key}`;
                                    const val = isSecret ? '' : (mod.public_settings?.[f.key] ?? '');
                                    const placeholder = isSecret
                                        ? (mod.has_secrets ? '\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022 (saved in vault)' : 'Enter secret key (AES-256-GCM)')
                                        : `Enter ${f.label || f.key}`;

                                    if (f.type === 'boolean') {
                                        return `
                                            <div class="surface-inset p-3 mb-3">
                                                <div class="form-check form-switch mb-0">
                                                    <input class="form-check-input" type="checkbox" role="switch" id="${escapeHtml(inputId)}" name="pub_${escapeHtml(f.key)}" ${val ? 'checked' : ''} ${offlineMode ? 'disabled' : ''} />
                                                    <label class="form-check-label small text-white" for="${escapeHtml(inputId)}">${escapeHtml(f.label || f.key)}</label>
                                                </div>
                                            </div>
                                        `;
                                    }

                                    return `
                                        <div class="mb-3">
                                            <label for="${escapeHtml(inputId)}" class="lobey-label">
                                                ${escapeHtml(f.label || f.key)}
                                                ${isSecret ? '<span class="text-subtle-ink ms-1"><i class="fa-solid fa-lock" aria-hidden="true"></i> Vault</span>' : ''}
                                            </label>
                                            ${isSecret ? `
                                                <div class="input-group">
                                                    <input id="${escapeHtml(inputId)}" type="password" name="sec_${escapeHtml(f.key)}" placeholder="${escapeHtml(placeholder)}" autocomplete="off" class="form-control lobey-input font-mono-subtle" ${offlineMode ? 'disabled' : ''} />
                                                    <button type="button" class="btn btn-ghost-minimal px-3" data-toggle-secret="#${escapeHtml(inputId)}" aria-label="Toggle secret visibility">
                                                        <i class="fa-regular fa-eye" aria-hidden="true"></i>
                                                    </button>
                                                </div>
                                            ` : `
                                                <input id="${escapeHtml(inputId)}" type="${f.type === 'number' ? 'number' : 'text'}" name="pub_${escapeHtml(f.key)}" value="${escapeHtml(val)}" placeholder="${escapeHtml(placeholder)}" autocomplete="off" class="form-control lobey-input font-mono-subtle" ${offlineMode ? 'disabled' : ''} />
                                            `}
                                        </div>
                                    `;
                                }).join('')}

                                <button type="submit" id="sheet-save-config-btn" class="btn btn-primary-minimal w-100 py-2 mb-3" ${offlineMode ? 'disabled' : ''}>
                                    ${mod.is_installed ? 'Save Configuration' : 'Configure & Activate App'}
                                </button>

                                ${!mod.is_core_mandatory && mod.is_installed ? `
                                    <div class="section-divider pt-3 mt-3">
                                        <div class="d-flex justify-content-between align-items-center gap-2">
                                            <div>
                                                <div class="small fw-semibold text-white">Uninstall App</div>
                                                <div class="text-subtle-ink" style="font-size:0.74rem;">Removes this app from all staff terminals and optionally erases vaulted API keys.</div>
                                            </div>
                                            <button type="button" id="sheet-uninstall-btn" class="btn btn-danger-minimal btn-sm px-3 text-nowrap d-inline-flex align-items-center gap-1" ${offlineMode ? 'disabled' : ''}>
                                                ${renderIcon('trash', { size: 13 })}
                                                <span>Uninstall App</span>
                                            </button>
                                        </div>
                                    </div>
                                ` : ''}
                            </form>
                        `}
                    </div>
                </div>
            </div>
        `;
    }

    function renderUninstallModal(mod) {
        if (!mod) return '';
        const dependents = mod.dependency_status?.dependents_active || [];
        return `
            <div class="os-sheet-backdrop d-flex align-items-center justify-content-center p-3" id="uninstall-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="uninstall-modal-title">
                <div class="surface-card lobey-popup-modal p-4 p-md-5 w-100" style="max-width: 500px;">
                    <div class="d-flex justify-content-between align-items-start gap-3 mb-3">
                        <div class="d-flex align-items-center gap-3 min-w-0">
                            <div class="os-app-squircle os-app-squircle-sm" style="color: var(--lobey-status-danger); border-color: rgba(217, 102, 102, 0.35);">
                                ${renderIcon('trash', { size: 20 })}
                            </div>
                            <div class="min-w-0">
                                <div class="lobey-modal-kicker">APP STORE \u00b7 REMOVAL</div>
                                <h2 class="h5 fw-semibold text-white mb-0 text-truncate" id="uninstall-modal-title">Uninstall ${escapeHtml(mod.name)}?</h2>
                            </div>
                        </div>
                        <button type="button" id="uninstall-modal-close" class="lobey-icon-btn lobey-modal-close-btn flex-shrink-0" aria-label="Close uninstall dialog" title="Close (Esc)">
                            ${renderIcon('x', { size: 16 })}
                        </button>
                    </div>

                    <p class="small text-muted-ink mb-3" style="line-height: 1.6;">
                        Uninstalling <strong class="text-white">${escapeHtml(mod.name)}</strong> immediately removes it from the App Launcher, Sidebar, Dock, and blocks sync/API requests across all school terminals. Historical student, exam, and ledger records remain preserved.
                    </p>

                    ${dependents.length > 0 ? `
                        <div class="lobey-banner lobey-banner--warning mb-3">
                            <div class="small text-muted-ink mb-2">
                                <strong class="text-white">Active dependent app${dependents.length === 1 ? '' : 's'}:</strong>
                                ${dependents.map((d) => escapeHtml(d.name)).join(', ')} require${dependents.length === 1 ? 's' : ''} ${escapeHtml(mod.name)}.
                            </div>
                            <div class="form-check mb-0">
                                <input class="form-check-input" type="checkbox" id="uninstall-cascade-chk" checked />
                                <label class="form-check-label small text-white" for="uninstall-cascade-chk">
                                    Also uninstall dependent app${dependents.length === 1 ? '' : 's'}
                                </label>
                            </div>
                        </div>
                    ` : ''}

                    <div class="surface-inset p-3 mb-4">
                        <div class="form-check form-switch mb-0">
                            <input class="form-check-input" type="checkbox" role="switch" id="uninstall-purge-vault-chk" checked />
                            <label class="form-check-label small text-white" for="uninstall-purge-vault-chk">
                                Erase saved settings &amp; AES-256 vaulted API keys
                            </label>
                        </div>
                        <div class="text-subtle-ink mt-1" style="font-size:0.74rem; padding-left: 2.5rem;">
                            Turn off if you plan to reinstall this app later and want to keep your existing credentials.
                        </div>
                    </div>

                    <div class="d-flex justify-content-between align-items-center flex-wrap gap-2 pt-2 border-top border-secondary border-opacity-10">
                        <div class="small text-subtle-ink d-flex align-items-center gap-2" style="font-size:0.75rem;">
                            <span class="text-danger">${renderIcon('alert-triangle', { size: 13 })}</span>
                            <span>Hold button to confirm uninstallation</span>
                        </div>
                        <div class="d-flex justify-content-end gap-2 ms-auto">
                            <button type="button" id="uninstall-modal-cancel" class="btn btn-ghost-minimal px-3 py-2">Cancel</button>
                            <button type="button" id="uninstall-modal-confirm" class="asanshay-long-press asanshay-long-press--danger lobey-hold-to-delete px-3 py-2" data-slug="${escapeHtml(mod.slug)}" data-asanshay-longpress data-duration="1500">
                                <span class="asanshay-long-press-fill" aria-hidden="true"></span>
                                <span class="asanshay-long-press-content d-inline-flex align-items-center gap-2">
                                    <span class="asanshay-long-press-icon">${renderIcon('trash', { size: 14 })}</span>
                                    <span class="asanshay-long-press-label">Hold to Uninstall App</span>
                                    <span class="asanshay-long-press-timer small text-muted-ink" aria-hidden="true">Hold</span>
                                </span>
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        `;
    }

    function renderUpgradeModal(mod) {
        if (!mod) return '';
        const currentSlug = planInfo.slug || tenant.plan?.slug || 'starter';
        const targetSlug = mod.min_plan_slug || (planInfo.is_expired ? currentSlug : 'growth');
        const isRenewal = Boolean(planInfo.is_expired && targetSlug === currentSlug);
        const currentPlan = plans.find((p) => p.slug === currentSlug) || { name: planInfo.name || tenant.plan?.name || 'Starter', price_termly: 0, currency: 'NGN', allowed_modules: [] };
        const targetPlan = plans.find((p) => p.slug === targetSlug) || { name: targetSlug.toUpperCase(), price_termly: 75000, currency: 'NGN', allowed_modules: [], highlights: [] };
        const unlockedApps = catalog.filter((m) => (targetPlan.allowed_modules || []).includes(m.slug));

        return `
            <div class="os-sheet-backdrop d-flex align-items-center justify-content-center p-3" id="upgrade-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="upgrade-modal-title">
                <div class="surface-card lobey-popup-modal p-4 p-md-5 w-100" style="max-width: 580px;">
                    <div class="d-flex justify-content-between align-items-start gap-2 mb-3">
                        <div>
                            <div class="small ${isRenewal ? 'text-danger' : 'text-warning'} mb-1">
                                ${isRenewal ? `Plan Expired \u00b7 Restore ${escapeHtml(mod.name)}` : `Unlock ${escapeHtml(mod.name)}`}
                            </div>
                            <h2 class="font-editorial h2 text-white mb-0" id="upgrade-modal-title">
                                ${isRenewal ? `Renew ${escapeHtml(targetPlan.name)}` : `Upgrade to ${escapeHtml(targetPlan.name)}`}
                            </h2>
                        </div>
                        <button type="button" id="upgrade-modal-close" class="lobey-icon-btn lobey-modal-close-btn flex-shrink-0" aria-label="Close plan dialog" title="Close (Esc)">
                            ${renderIcon('x', { size: 16 })}
                        </button>
                    </div>

                    <p class="small text-muted-ink mb-4">
                        ${isRenewal
                            ? `Renewing <strong class="text-white">${escapeHtml(targetPlan.name)}</strong> immediately restores <strong class="text-white">${escapeHtml(mod.name)}</strong> and any other apps revoked on expiration, with your saved vault keys and records intact.`
                            : `Switching to <strong class="text-white">${escapeHtml(targetPlan.name)}</strong> immediately unlocks <strong class="text-white">${escapeHtml(mod.name)}</strong> and all included modules\u2014no page reload required.`}
                    </p>

                    <div class="row g-3 mb-4">
                        <div class="col-6">
                            <div class="surface-inset p-3 h-100">
                                <div class="text-subtle-ink small mb-1">${planInfo.is_expired ? 'Expired Plan' : 'Current Plan'}</div>
                                <div class="fw-semibold text-white">${escapeHtml(currentPlan.name)}</div>
                                <div class="small text-muted-ink mt-1">
                                    ${planInfo.is_expired && planInfo.plan_expires_at
                                        ? `Expired ${escapeHtml(formatShortDate(planInfo.plan_expires_at))}`
                                        : (Number(currentPlan.price_termly) === 0 ? 'Free' : `${escapeHtml(currentPlan.currency)} ${Number(currentPlan.price_termly).toLocaleString()}/term`)}
                                </div>
                            </div>
                        </div>
                        <div class="col-6">
                            <div class="surface-inset p-3 h-100" style="border-color: var(--lobey-text-primary);">
                                <div class="text-subtle-ink small mb-1">${isRenewal ? 'Renewing Plan' : 'New Plan'}</div>
                                <div class="fw-semibold text-white">${escapeHtml(targetPlan.name)}</div>
                                <div class="small text-white mt-1">
                                    ${escapeHtml(targetPlan.currency || 'NGN')} ${Number(targetPlan.price_termly || 0).toLocaleString()} / term
                                </div>
                            </div>
                        </div>
                    </div>

                    <div class="surface-inset p-3 mb-4">
                        <div class="small fw-semibold text-white mb-2">Apps Included on ${escapeHtml(targetPlan.name)}</div>
                        <div class="d-flex flex-wrap gap-2">
                            ${unlockedApps.map((a) => `
                                <span class="lobey-pill text-white">
                                    ${renderIcon(a.icon_class || 'cube', { size: 13 })}
                                    <span>${escapeHtml(a.name)}</span>
                                </span>
                            `).join('')}
                        </div>
                    </div>

                    <div class="d-flex justify-content-end gap-2">
                        <button type="button" id="upgrade-modal-cancel" class="btn btn-ghost-minimal px-3 py-2">Not Now</button>
                        <button type="button" id="upgrade-modal-confirm" class="btn btn-primary-minimal px-4 py-2" data-target-plan="${escapeHtml(targetSlug)}" data-target-mod="${escapeHtml(mod.slug)}">
                            ${isRenewal ? `Renew ${escapeHtml(targetPlan.name)} &amp; Restore` : `Upgrade to ${escapeHtml(targetPlan.name)} &amp; Unlock`}
                        </button>
                    </div>
                </div>
            </div>
        `;
    }

    function render() {
        cleanupPreviews();

        const filtered = getFilteredCatalog();
        const featured = catalog.find((m) => m.slug === 'bursary_ledger' && !m.is_installed)
            || catalog.find((m) => m.slug === 'paystack_gateway' && !m.is_installed)
            || catalog.find((m) => m.slug === 'bursary_ledger')
            || catalog[0]
            || null;
        const selectedMod = selectedSlug ? catalog.find((m) => m.slug === selectedSlug) : null;
        const setupMod = setupWizardSlug ? catalog.find((m) => m.slug === setupWizardSlug) : null;
        const currentPlanName = planInfo.name || tenant.plan?.name || 'Starter';
        const effectivePlanName = planInfo.effective_name || currentPlanName;
        const pendingSetupApps = catalog.filter((m) => appNeedsSetupPrompt(m));
        const revokedApps = catalog.filter((m) => m.is_revoked_by_expiry);

        container.innerHTML = `
            <!-- App Store Header -->
            <div class="d-flex flex-wrap justify-content-between align-items-end gap-3 mb-4">
                <div>
                    <p class="text-subtle-ink small mb-1">
                        Lobey App Store \u00b7 ${escapeHtml(currentPlanName)} Plan
                        ${planInfo.is_expired ? `<span class="lobey-status-pill is-suspended ms-2" style="font-size:0.66rem;">Expired \u00b7 On ${escapeHtml(effectivePlanName)}</span>` : (planInfo.plan_expires_at ? `<span class="text-subtle-ink ms-1">\u00b7 Renews ${escapeHtml(formatShortDate(planInfo.plan_expires_at))}</span>` : '')}
                    </p>
                    <h1 class="font-editorial display-6 text-white mb-0">School Apps &amp; Integrations</h1>
                </div>
                <div class="d-flex align-items-center gap-2 flex-wrap">
                    <div class="lobey-search-pill" style="width: 260px; max-width: 100%;">
                        ${renderIcon('search', { size: 15, className: 'text-subtle-ink' })}
                        <input id="appstore-search-input" type="search" value="${escapeHtml(searchQuery)}" placeholder="Search apps..." />
                    </div>
                    ${onOpenSettingsPlan ? (planInfo.is_expired ? `
                        <button type="button" id="appstore-manage-plan-btn" class="btn btn-primary-minimal btn-sm px-3 py-2 d-inline-flex align-items-center gap-1">
                            ${renderIcon('sparkles', { size: 14 })}<span>Renew Plan</span>
                        </button>
                    ` : `
                        <button type="button" id="appstore-manage-plan-btn" class="lobey-icon-btn" data-tooltip="Manage Subscription Plan" aria-label="Manage Subscription Plan">
                            ${renderIcon('sparkles', { size: 15 })}
                        </button>
                    `) : ''}
                </div>
            </div>

            ${planInfo.is_expired ? `
                <div class="lobey-banner lobey-banner--danger mb-4 d-flex flex-wrap justify-content-between align-items-center gap-3">
                    <div class="d-flex align-items-start gap-2 small text-muted-ink">
                        <span class="mt-1 flex-shrink-0" style="color: var(--lobey-status-danger);">${renderIcon('alert-triangle', { size: 16 })}</span>
                        <div>
                            <strong class="text-white">Your ${escapeHtml(currentPlanName)} plan expired${planInfo.plan_expires_at ? ` on ${escapeHtml(formatShortDate(planInfo.plan_expires_at))}` : ''}.</strong>
                            Your workspace has fallen back to <strong class="text-white">${escapeHtml(effectivePlanName)}</strong> entitlements${revokedApps.length > 0 ? ` and ${revokedApps.length} ineligible app${revokedApps.length === 1 ? ' was' : 's were'} automatically revoked: <strong class="text-white">${revokedApps.map((a) => escapeHtml(a.name)).join(', ')}</strong>` : ''}.
                            Renew to restore access immediately.
                        </div>
                    </div>
                    <button type="button" id="appstore-renew-expired-btn" class="btn btn-primary-minimal btn-sm px-3 flex-shrink-0" ${offlineMode ? 'disabled' : ''}>
                        Renew ${escapeHtml(currentPlanName)} Plan
                    </button>
                </div>
            ` : ''}

            ${offlineMode ? `
                <div class="lobey-banner lobey-banner--warning mb-4">
                    <div class="small text-muted-ink">
                        <strong class="text-white">Offline Mode:</strong> Showing installed apps cached on this terminal. Reconnect to install new apps or update vaulted API credentials.
                    </div>
                </div>
            ` : ''}

            ${pendingSetupApps.length > 0 && !offlineMode ? `
                <div class="lobey-banner lobey-banner--info mb-4 d-flex flex-wrap justify-content-between align-items-center gap-2">
                    <div class="small text-muted-ink">
                        <strong class="text-white">${pendingSetupApps.length} installed app${pendingSetupApps.length === 1 ? '' : 's'} awaiting setup:</strong>
                        ${pendingSetupApps.map((m) => escapeHtml(m.name)).join(', ')}.
                    </div>
                    <button type="button" class="btn btn-primary-minimal btn-sm px-3 app-action-setup" data-slug="${escapeHtml(pendingSetupApps[0].slug)}">
                        Launch Setup Wizard
                    </button>
                </div>
            ` : ''}

            <!-- Editorial Featured Spotlight Banner with Live MacBook / iPhone Preview -->
            ${featured && activeFilter === 'all' && !searchQuery ? `
                <section class="appstore-hero mb-4" aria-label="Featured App">
                    <div class="row align-items-center g-4">
                        <div class="col-lg-6">
                            <div class="d-inline-flex align-items-center gap-2 small text-subtle-ink text-uppercase mb-2" style="letter-spacing:0.08em;">
                                <span>Featured App</span>
                                <span>\u00b7</span>
                                <span>${escapeHtml(featured.developer_name || 'Lobey')}</span>
                            </div>
                            <div class="d-flex align-items-center gap-3 mb-2">
                                <div class="os-app-squircle os-app-squircle-sm">
                                    ${renderIcon(featured.icon_class || 'bursary', { size: 22 })}
                                </div>
                                <h2 class="font-editorial h2 text-white mb-0">${escapeHtml(featured.name)}</h2>
                            </div>
                            <p class="text-muted-ink small mb-4" style="max-width: 520px; line-height: 1.65;">
                                ${escapeHtml(featured.long_description || featured.short_tagline)}
                            </p>
                            <div class="d-flex flex-wrap gap-2">
                                <button type="button" class="btn btn-ghost-minimal px-3 py-2 app-open-detail" data-slug="${escapeHtml(featured.slug)}">
                                    View Details
                                </button>
                                ${renderSmartActionBtn(featured, 'px-4 py-2')}
                            </div>
                        </div>
                        <div class="col-lg-6">
                            <div id="appstore-hero-preview-slot"></div>
                        </div>
                    </div>
                </section>
            ` : ''}

            <!-- Category Filter Dropdown Bar -->
            <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-4">
                <div class="d-flex align-items-center gap-2">
                    <button type="button" id="appstore-cat-menu-btn" class="lobey-menu-trigger" aria-haspopup="menu" aria-expanded="false">
                        ${renderIcon('appstore', { size: 14 })}
                        <span>Category: <strong>${escapeHtml((FILTER_CATEGORIES.find((c) => c.id === activeFilter) || FILTER_CATEGORIES[0]).label)}</strong></span>
                        <span class="lobey-menu-caret">${renderIcon('chevron-down', { size: 13 })}</span>
                    </button>
                    ${activeFilter !== 'all' ? `
                        <button type="button" id="appstore-clear-cat-btn" class="btn btn-link p-0 small text-muted-ink text-decoration-none ms-1">Reset</button>
                    ` : ''}
                </div>
                <span class="small text-subtle-ink tabular-nums">Showing ${filtered.length} of ${catalog.length} apps</span>
            </div>

            <!-- App Store Listing Grid -->
            ${filtered.length === 0 ? renderEmptyState({
                icon: 'fa-solid fa-magnifying-glass',
                title: 'No matching apps found',
                description: 'Try a different keyword or switch back to All apps.',
                ctaLabel: 'Show All Apps',
                ctaId: 'appstore-reset-filter-btn'
            }) : `
                <div class="row g-3">
                    ${filtered.map((mod) => {
                        const pendingSetup = appNeedsSetupPrompt(mod);
                        return `
                            <div class="col-md-6 col-xl-4">
                                <article class="appstore-card">
                                    <div>
                                        <div class="d-flex align-items-start justify-content-between gap-2 mb-3">
                                            <button type="button" class="d-flex align-items-center gap-3 text-start bg-transparent border-0 p-0 min-w-0 app-open-detail" data-slug="${escapeHtml(mod.slug)}">
                                                <div class="os-app-squircle os-app-squircle-sm">
                                                    ${renderIcon(mod.icon_class || 'cube', { size: 22 })}
                                                </div>
                                                <div class="min-w-0">
                                                    <h3 class="h6 fw-semibold text-white mb-0 text-truncate">${escapeHtml(mod.name)}</h3>
                                                    <div class="text-subtle-ink text-truncate" style="font-size:0.75rem;">
                                                        <span class="text-capitalize">${escapeHtml(mod.category)}</span> \u00b7 ${escapeHtml(mod.developer_name || 'Lobey')}
                                                    </div>
                                                </div>
                                            </button>
                                            ${mod.is_revoked_by_expiry ? `
                                                <span class="lobey-status-icon is-danger" data-tooltip="Revoked \u2014 Plan Expired" aria-label="Revoked due to plan expiry">
                                                    ${renderIcon('alert-triangle', { size: 13 })}
                                                </span>
                                            ` : (pendingSetup ? `
                                                <span class="lobey-status-icon is-warning" data-tooltip="Installed \u2014 Setup Pending" aria-label="Setup pending">
                                                    ${renderIcon('sliders', { size: 13 })}
                                                </span>
                                            ` : (mod.is_installed ? `
                                                <span class="lobey-status-icon is-success" data-tooltip="Installed &amp; Active" aria-label="Installed and active">
                                                    ${renderIcon('check-circle', { size: 13 })}
                                                </span>
                                            ` : ''))}
                                        </div>

                                        <p class="small text-muted-ink mb-3 line-clamp-2" style="line-height: 1.55;">
                                            ${escapeHtml(mod.short_tagline || mod.description)}
                                        </p>
                                    </div>

                                    <div class="d-flex justify-content-between align-items-center gap-2 pt-3 border-top border-secondary border-opacity-10">
                                        <div class="d-flex align-items-center gap-1">
                                            <button type="button" class="lobey-icon-btn app-open-detail" data-slug="${escapeHtml(mod.slug)}" data-tooltip="Interactive Live Preview" aria-label="Live preview of ${escapeHtml(mod.name)}" style="width:30px;height:30px;">
                                                ${renderIcon('terminals', { size: 14 })}
                                            </button>
                                            ${(() => {
                                                const ds = mod.dependency_status;
                                                const d = mod.dependencies || {};
                                                const reqs = [...(d.requires_all || []), ...(d.requires_any || [])].filter((s) => s !== 'core_academics' && s !== 'core_directory');
                                                if (reqs.length === 0) return '';
                                                const label = [
                                                    ...(d.requires_all || []).filter((s) => s !== 'core_academics' && s !== 'core_directory').map((s) => catalog.find((x) => x.slug === s)?.name || s),
                                                    ...((d.requires_any || []).length ? [`(${d.requires_any.map((s) => catalog.find((x) => x.slug === s)?.name || s).join(' or ')})`] : [])
                                                ].join(' + ');
                                                return `
                                                    <span class="lobey-status-icon ${ds?.satisfied ? 'is-muted' : 'is-warning'}" data-tooltip="Requires: ${escapeHtml(label)}" aria-label="Requires ${escapeHtml(label)}" style="width:30px;height:30px;">
                                                        ${renderIcon('link', { size: 13 })}
                                                    </span>
                                                `;
                                            })()}
                                        </div>
                                        <div class="d-flex align-items-center gap-1">
                                            ${renderSmartActionBtn(mod, 'btn-sm')}
                                            ${mod.is_installed && !mod.is_core_mandatory ? `
                                                <button type="button" class="lobey-icon-btn app-card-more-btn" data-slug="${escapeHtml(mod.slug)}" data-tooltip="More options" aria-label="More options for ${escapeHtml(mod.name)}" aria-haspopup="menu" aria-expanded="false" style="width:30px;height:30px;">
                                                    ${renderIcon('more-vertical', { size: 14 })}
                                                </button>
                                            ` : ''}
                                        </div>
                                    </div>
                                </article>
                            </div>
                        `;
                    }).join('')}
                </div>
            `}
        `;

        // Portal all App Store modals & slide-over sheets directly to document.body so they stay
        // viewport-fixed and immediately visible even when the user is scrolled down the catalog.
        const overlayMarkup = [
            renderDetailSheet(selectedMod),
            renderUpgradeModal(upgradeModalTargetMod),
            renderUninstallModal(uninstallTargetMod),
            renderSetupWizardModal(setupMod)
        ].join('').trim();

        let overlayRoot = document.getElementById('lobey-marketplace-overlays');
        if (window.__lobeyMarketplaceEsc) {
            document.removeEventListener('keydown', window.__lobeyMarketplaceEsc);
            window.__lobeyMarketplaceEsc = null;
        }
        if (overlayMarkup) {
            if (!overlayRoot) {
                overlayRoot = document.createElement('div');
                overlayRoot.id = 'lobey-marketplace-overlays';
                document.body.appendChild(overlayRoot);
            } else if (overlayRoot.parentElement !== document.body) {
                document.body.appendChild(overlayRoot);
            }
            overlayRoot.innerHTML = overlayMarkup;
            document.body.classList.add('lobey-overlay-lock');
            window.__lobeyMarketplaceEsc = (ev) => {
                if (!container.isConnected) {
                    document.removeEventListener('keydown', window.__lobeyMarketplaceEsc);
                    window.__lobeyMarketplaceEsc = null;
                    overlayRoot?.remove();
                    document.body.classList.remove('lobey-overlay-lock');
                    return;
                }
                if (ev.key !== 'Escape') return;
                ev.preventDefault();
                if (uninstallTargetMod) { uninstallTargetMod = null; render(); }
                else if (upgradeModalTargetMod) { upgradeModalTargetMod = null; render(); }
                else if (setupWizardSlug) { setupWizardSlug = null; render(); }
                else if (selectedSlug) { selectedSlug = null; render(); }
            };
            document.addEventListener('keydown', window.__lobeyMarketplaceEsc);
        } else {
            overlayRoot?.remove();
            overlayRoot = null;
            document.body.classList.remove('lobey-overlay-lock');
        }

        const qOverlay = (sel) => overlayRoot?.querySelector(sel) || null;
        const qAllOverlay = (sel) => (overlayRoot ? overlayRoot.querySelectorAll(sel) : []);

        bindPasswordToggles(container);
        if (overlayRoot) bindPasswordToggles(overlayRoot);

        // Mount Hero Interactive MacBook / iPhone Preview
        const heroSlot = container.querySelector('#appstore-hero-preview-slot');
        if (heroSlot && featured && !selectedMod && !setupMod && !uninstallTargetMod) {
            heroPreviewCtrl = mountAppPreviewStage(heroSlot, featured, {
                schoolDomain,
                compact: true,
                initialDevice: 'macbook',
                autoPlayDefault: true
            });
        }

        // Mount Detail Sheet Interactive MacBook / iPhone Preview
        const sheetSlot = qOverlay('#sheet-device-preview-slot');
        if (sheetSlot && selectedMod) {
            sheetPreviewCtrl = mountAppPreviewStage(sheetSlot, selectedMod, {
                schoolDomain,
                compact: false,
                initialDevice: 'macbook',
                autoPlayDefault: true
            });
        }

        // Search input
        const searchEl = container.querySelector('#appstore-search-input');
        searchEl?.addEventListener('input', (e) => {
            searchQuery = e.target.value;
            render();
            const next = container.querySelector('#appstore-search-input');
            if (next) { next.focus(); next.setSelectionRange(next.value.length, next.value.length); }
        });

        // Category Filter Dropdown Menu
        container.querySelector('#appstore-cat-menu-btn')?.addEventListener('click', (e) => {
            openMenu({
                trigger: e.currentTarget,
                align: 'left',
                width: 236,
                items: [
                    { type: 'label', label: 'App Store Categories' },
                    ...FILTER_CATEGORIES.map((cat) => {
                        const cnt = catalog.filter((m) =>
                            cat.id === 'all' ? true : (cat.id === 'installed' ? m.is_installed : m.category === cat.id)
                        ).length;
                        return {
                            label: cat.label,
                            badge: String(cnt),
                            active: activeFilter === cat.id,
                            onSelect: () => { activeFilter = cat.id; render(); }
                        };
                    })
                ]
            });
        });

        container.querySelector('#appstore-clear-cat-btn')?.addEventListener('click', () => {
            activeFilter = 'all';
            render();
        });

        container.querySelector('#appstore-reset-filter-btn')?.addEventListener('click', () => {
            activeFilter = 'all';
            searchQuery = '';
            render();
        });

        container.querySelector('#appstore-manage-plan-btn')?.addEventListener('click', () => onOpenSettingsPlan?.());

        container.querySelector('#appstore-renew-expired-btn')?.addEventListener('click', () => {
            const firstRevoked = catalog.find((m) => m.is_revoked_by_expiry)
                || catalog.find((m) => m.min_plan_slug === planInfo.slug)
                || { slug: planInfo.slug, name: `${currentPlanName} Plan Apps`, min_plan_slug: planInfo.slug };
            upgradeModalTargetMod = firstRevoked;
            render();
        });

        // Card-level Actions Menu (Setup Wizard, Vault Config, Uninstall App)
        container.querySelectorAll('.app-card-more-btn').forEach((btn) => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const mod = catalog.find((m) => m.slug === btn.dataset.slug);
                if (!mod) return;
                openMenu({
                    trigger: btn,
                    align: 'right',
                    width: 224,
                    items: [
                        { type: 'label', label: mod.name },
                        {
                            label: appNeedsSetupPrompt(mod) ? 'Complete Setup Wizard' : 'Run Setup Wizard',
                            icon: 'sparkles',
                            disabled: offlineMode,
                            onSelect: () => { selectedSlug = null; openSetupWizard(mod, 1); }
                        },
                        {
                            label: 'Configuration & Vault',
                            icon: 'vault',
                            onSelect: () => { selectedSlug = mod.slug; detailTab = 'config'; render(); }
                        },
                        { type: 'divider' },
                        {
                            label: 'Uninstall App',
                            icon: 'trash',
                            danger: true,
                            disabled: offlineMode,
                            onSelect: () => {
                                uninstallTargetMod = mod;
                                render();
                            }
                        }
                    ]
                });
            });
        });

        const qAllBoth = (sel) => [...container.querySelectorAll(sel), ...qAllOverlay(sel)];

        // Open detail slide-over with live MacBook/iPhone preview
        qAllBoth('.app-open-detail').forEach((el) => {
            el.addEventListener('click', () => {
                selectedSlug = el.dataset.slug;
                detailTab = 'overview';
                render();
            });
        });

        // Smart CTA buttons (in catalog grid & portaled Detail Sheet)
        qAllBoth('.app-action-open').forEach((btn) => {
            btn.addEventListener('click', () => {
                const mod = catalog.find((m) => m.slug === btn.dataset.slug);
                if (mod) launchOrOpen(mod);
            });
        });

        qAllBoth('.app-action-setup').forEach((btn) => {
            btn.addEventListener('click', () => {
                const mod = catalog.find((m) => m.slug === btn.dataset.slug);
                if (mod) {
                    selectedSlug = null;
                    openSetupWizard(mod, 1);
                }
            });
        });

        qAllBoth('.app-action-install').forEach((btn) => {
            btn.addEventListener('click', () => {
                const mod = catalog.find((m) => m.slug === btn.dataset.slug);
                if (mod) quickInstallModule(mod, btn);
            });
        });

        qAllBoth('.app-action-upgrade').forEach((btn) => {
            btn.addEventListener('click', () => {
                upgradeModalTargetMod = catalog.find((m) => m.slug === btn.dataset.slug) || null;
                render();
            });
        });

        // Detail Sheet controls
        const closeSheet = () => { selectedSlug = null; render(); };
        qOverlay('#sheet-close-btn')?.addEventListener('click', closeSheet);
        qOverlay('#appstore-sheet-backdrop')?.addEventListener('click', (e) => {
            if (e.target.id === 'appstore-sheet-backdrop') closeSheet();
        });
        qAllOverlay('.sheet-tab-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                detailTab = btn.dataset.tab;
                render();
            });
        });
        qOverlay('#sheet-run-wizard-btn')?.addEventListener('click', () => {
            if (!selectedMod) return;
            const target = selectedMod;
            selectedSlug = null;
            openSetupWizard(target, 1);
        });

        // Save Config inside Sheet
        qOverlay('#sheet-config-form')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const slug = form.dataset.slug;
            const mod = catalog.find((m) => m.slug === slug);
            const saveBtn = qOverlay('#sheet-save-config-btn');
            const fd = new FormData(form);
            const publicSettings = {};
            const secrets = {};

            for (const f of (mod?.config_fields_schema || [])) {
                const isSecret = Boolean(f.secret || f.type === 'password' || f.type === 'secret');
                if (isSecret) {
                    const v = String(fd.get(`sec_${f.key}`) || '').trim();
                    if (v !== '') secrets[f.key] = v;
                } else if (f.type === 'boolean') {
                    publicSettings[f.key] = fd.has(`pub_${f.key}`);
                } else {
                    publicSettings[f.key] = String(fd.get(`pub_${f.key}`) || '').trim();
                }
            }

            setButtonLoading(saveBtn, true, 'Encrypting & activating...');
            try {
                const res = await fetch('/api/v1/marketplace/configure', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        module_slug: slug,
                        is_enabled: true,
                        public_settings: publicSettings,
                        secrets
                    })
                });
                const data = await res.json();
                if (!res.ok) throw new Error(data.error || 'Could not save app configuration.');
                catalog = data.modules || data.catalog || catalog;
                markSetupDone(slug);
                await refreshTenantBootstrap(tenant);
                if (onModulesChanged) await onModulesChanged(tenant);
                toast.success(`${mod?.name || slug} activated`, 'Credentials sealed in AES-256-GCM vault.');
                render();
            } catch (err) {
                toast.error('Configuration failed', err.message);
                setButtonLoading(saveBtn, false);
            }
        });

        // Install missing prerequisites & activate inside Detail Sheet
        qOverlay('#sheet-install-with-deps-btn')?.addEventListener('click', async (e) => {
            const btn = e.currentTarget;
            const mod = catalog.find((m) => m.slug === btn.dataset.slug);
            if (!mod) return;
            setButtonLoading(btn, true, 'Installing dependencies...');
            try {
                const res = await fetch('/api/v1/marketplace/configure', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        module_slug: mod.slug,
                        is_enabled: true,
                        public_settings: mod.public_settings || {},
                        secrets: {},
                        auto_install_dependencies: true
                    })
                });
                const data = await res.json();
                if (!res.ok) throw new Error(data.error || 'Could not install prerequisites.');
                catalog = data.modules || data.catalog || catalog;
                await refreshTenantBootstrap(tenant);
                if (onModulesChanged) await onModulesChanged(tenant);
                toast.success(`${mod.name} installed`, 'Prerequisites and app activated.');
                const freshMod = catalog.find((m) => m.slug === mod.slug) || { ...mod, is_installed: true };
                selectedSlug = null;
                openSetupWizard(freshMod, 1);
            } catch (err) {
                toast.error('Installation failed', err.message);
                setButtonLoading(btn, false);
            }
        });

        // Uninstall optional app (from Sheet Header or Sheet Config Danger Zone)
        const triggerSheetUninstall = () => {
            if (!selectedMod || selectedMod.is_core_mandatory) return;
            uninstallTargetMod = selectedMod;
            render();
        };
        qOverlay('#sheet-header-uninstall-btn')?.addEventListener('click', triggerSheetUninstall);
        qOverlay('#sheet-uninstall-btn')?.addEventListener('click', triggerSheetUninstall);

        // Uninstall Confirmation Modal Controls
        const closeUninstall = () => { uninstallTargetMod = null; render(); };
        qOverlay('#uninstall-modal-close')?.addEventListener('click', closeUninstall);
        qOverlay('#uninstall-modal-cancel')?.addEventListener('click', closeUninstall);
        qOverlay('#uninstall-modal-backdrop')?.addEventListener('click', (e) => {
            if (e.target.id === 'uninstall-modal-backdrop') closeUninstall();
        });
        const uninstallConfirmBtn = qOverlay('#uninstall-modal-confirm');
        if (uninstallConfirmBtn) {
            bindLongPressButton(uninstallConfirmBtn, async (btn) => {
                const slug = btn.dataset.slug;
                const mod = catalog.find((m) => m.slug === slug);
                if (!mod) return;

                const purgeConfig = Boolean(qOverlay('#uninstall-purge-vault-chk')?.checked);
                const cascadeChk = qOverlay('#uninstall-cascade-chk');
                const cascadeDependents = cascadeChk ? Boolean(cascadeChk.checked) : false;

                setButtonLoading(btn, true, 'Uninstalling...');
                try {
                    const res = await fetch('/api/v1/marketplace/uninstall', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            module_slug: slug,
                            purge_config: purgeConfig,
                            cascade_dependents: cascadeDependents
                        })
                    });
                    const data = await res.json();
                    if (!res.ok) throw new Error(data.error || 'Could not uninstall app.');

                    catalog = data.modules || data.catalog || catalog;
                    const removedSlugs = data.uninstalled?.uninstalled_slugs || [slug];
                    removedSlugs.forEach((s) => localStorage.removeItem(setupKey(s)));

                    await refreshTenantBootstrap(tenant);
                    if (onModulesChanged) await onModulesChanged(tenant);

                    const extraCount = removedSlugs.length - 1;
                    toast.warning(
                        `${mod.name} uninstalled`,
                        extraCount > 0
                            ? `Removed along with ${extraCount} dependent app${extraCount === 1 ? '' : 's'} from all terminals.`
                            : (purgeConfig ? 'Removed from workspace and vaulted keys cleared.' : 'Removed from workspace; vaulted keys preserved.')
                    );
                    uninstallTargetMod = null;
                    selectedSlug = null;
                    render();
                } catch (err) {
                    toast.error('Uninstall failed', err.message);
                    setButtonLoading(btn, false);
                }
            });
        }

        // Setup Wizard Modal Event Bindings
        const closeSetupWizard = () => { setupWizardSlug = null; render(); };
        qOverlay('#setup-wiz-close')?.addEventListener('click', closeSetupWizard);
        qOverlay('#setup-wiz-skip')?.addEventListener('click', closeSetupWizard);
        qOverlay('#setup-wiz-done')?.addEventListener('click', closeSetupWizard);
        qOverlay('#setup-wizard-backdrop')?.addEventListener('click', (e) => {
            if (e.target.id === 'setup-wizard-backdrop') closeSetupWizard();
        });

        qOverlay('#setup-wiz-step1-form')?.addEventListener('submit', (e) => {
            e.preventDefault();
            if (!setupMod) return;
            const fd = new FormData(e.currentTarget);
            const pub = { ...setupWizardDraft.publicSettings };
            const sec = { ...setupWizardDraft.secrets };
            for (const f of (setupMod.config_fields_schema || [])) {
                const isSecret = Boolean(f.secret || f.type === 'password' || f.type === 'secret');
                if (isSecret) {
                    const v = String(fd.get(`sec_${f.key}`) || '').trim();
                    if (v !== '') sec[f.key] = v;
                } else if (f.type === 'boolean') {
                    pub[f.key] = fd.has(`pub_${f.key}`);
                } else {
                    pub[f.key] = String(fd.get(`pub_${f.key}`) || '').trim();
                }
            }
            setupWizardDraft = { publicSettings: pub, secrets: sec };
            setupWizardStep = 2;
            render();
        });

        qOverlay('#setup-wiz-back')?.addEventListener('click', () => {
            setupWizardStep = 1;
            render();
        });

        qOverlay('#setup-wiz-finish-btn')?.addEventListener('click', async (e) => {
            if (!setupMod) return;
            const btn = e.currentTarget;
            setButtonLoading(btn, true, 'Saving setup...');
            try {
                const res = await fetch('/api/v1/marketplace/configure', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        module_slug: setupMod.slug,
                        is_enabled: true,
                        public_settings: setupWizardDraft.publicSettings,
                        secrets: setupWizardDraft.secrets
                    })
                });
                const data = await res.json();
                if (!res.ok) throw new Error(data.error || 'Could not complete setup.');

                catalog = data.modules || data.catalog || catalog;
                markSetupDone(setupMod.slug);
                await refreshTenantBootstrap(tenant);
                if (onModulesChanged) await onModulesChanged(tenant);
                toast.success(`${setupMod.name} configured`, 'App setup completed and synced.');
                setupWizardStep = 3;
                render();
            } catch (err) {
                toast.error('Setup failed', err.message);
                setButtonLoading(btn, false);
            }
        });

        qOverlay('#setup-wiz-launch')?.addEventListener('click', () => {
            if (!setupMod) return;
            const route = APP_ROUTE_MAP[setupMod.slug];
            setupWizardSlug = null;
            cleanupPreviews();
            document.getElementById('lobey-marketplace-overlays')?.remove();
            document.body.classList.remove('lobey-overlay-lock');
            if (route && onLaunchApp) onLaunchApp(route);
            else render();
        });

        // Seamless Plan-Upgrade-to-Install Modal controls
        const closeUpgrade = () => { upgradeModalTargetMod = null; render(); };
        qOverlay('#upgrade-modal-close')?.addEventListener('click', closeUpgrade);
        qOverlay('#upgrade-modal-cancel')?.addEventListener('click', closeUpgrade);
        qOverlay('#upgrade-modal-backdrop')?.addEventListener('click', (e) => {
            if (e.target.id === 'upgrade-modal-backdrop') closeUpgrade();
        });

        qOverlay('#upgrade-modal-confirm')?.addEventListener('click', async (e) => {
            const btn = e.currentTarget;
            const targetPlanSlug = btn.dataset.targetPlan;
            const targetModSlug = btn.dataset.targetMod;
            const wasExpired = Boolean(planInfo.is_expired);

            setButtonLoading(btn, true, wasExpired ? 'Renewing plan...' : 'Upgrading plan...');
            try {
                const res = await fetch('/api/v1/billing/upgrade-plan', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ plan_slug: targetPlanSlug })
                });
                const data = await res.json();
                if (!res.ok) throw new Error(data.error || 'Plan update failed.');

                await refreshTenantBootstrap(tenant);
                await loadStoreData();
                if (onModulesChanged) await onModulesChanged(tenant);

                upgradeModalTargetMod = null;
                const restored = Array.isArray(data.restored_modules) ? data.restored_modules : [];
                const unlockedMod = catalog.find((m) => m.slug === targetModSlug);

                if (restored.length > 0) {
                    toast.success(
                        `${data.plan?.name || targetPlanSlug} plan active`,
                        `Restored ${restored.length} previously revoked app${restored.length === 1 ? '' : 's'} automatically.`
                    );
                } else {
                    toast.success(
                        `${wasExpired ? 'Renewed' : 'Upgraded to'} ${data.plan?.name || targetPlanSlug}`,
                        `${unlockedMod?.name || 'Plan modules'} unlocked.`
                    );
                }

                // Auto-install and launch the Setup Wizard only if the target app isn't already installed/restored
                if (unlockedMod && !unlockedMod.is_installed && unlockedMod.is_unlocked_by_plan) {
                    await quickInstallModule(unlockedMod, null);
                    return;
                }
                render();
            } catch (err) {
                toast.error('Plan update failed', err.message);
                setButtonLoading(btn, false);
            }
        });
    }

    await loadStoreData();
    render();
}
