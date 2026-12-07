import { db, cacheTenantBootstrap, getCachedTenantBySubdomain } from './db.js';
import {
    getTerminalStaffList,
    unlockTerminalWithPin,
    getActiveTerminalOperator,
    lockTerminal
} from './terminal-switcher.js';
import {
    escapeHtml,
    renderEmptyState,
    setButtonLoading,
    setFieldError,
    clearFieldError,
    bindPasswordToggles,
    renderPinKeypad,
    bindPinKeypad,
    applySchoolFavicon,
    bindFullscreenButton,
    toggleFullscreen
} from './ui/components.js';
import { ModalManager, openTerminalPinSwitchModal, openFirstLoginPasswordResetModal } from './ui/disclosure.js';
import { renderIcon, initContextualIconObserver } from './ui/icons.js';
import {
    getDockPreferences,
    saveDockPreferences,
    applyWorkspaceNavLayout,
    resolvePinnedDockApps,
    renderDockStatusTrayMarkup,
    mountDockStatusTray,
    openDockCustomizer
} from './ui/dock-status-tray.js';
import {
    openMenu,
    openAppLauncherOverlay,
    closeActiveMenu,
    closeAllSlideOvers
} from './ui/overlays.js';
import {
    renderPlatformHomeSkeleton,
    renderRegisterWizardSkeleton,
    renderPlatformLoginSkeleton,
    renderVerifyPageSkeleton,
    renderAdminQueueSkeleton,
    renderTenantLoginSkeleton,
    renderOsShellSkeleton,
    renderRouteSkeleton,
    renderCbtSkeleton,
    renderProfileConfigSkeleton,
    renderMandatoryOnboardingSkeleton
} from './ui/skeletons.js';
import { toast } from './ui/notifications.js';
import { notificationService } from './ui/notification-service.js';
import {
    presenceTracker,
    probeTenantSession,
    logoutRemoteSession,
    broadcastSessionEvent,
    subscribeCrossTabSession,
    rememberRecentWorkspace,
    setSessionId,
    renderPresenceDot,
    renderPresenceBadge,
    formatHeartbeatAgo,
    PRESENCE_META
} from './ui/presence.js';
import { SyncStatusBar } from './ui/sync-status-bar.js';
import { SystemNavigator } from './ui/system-navigator.js';
import { initTooltips, cleanTooltips } from './ui/tooltip.js';
import { startLobeyOsTour, startPageTour } from './ui/tour-guide.js';
import {
    mountRegisterWizard,
    mountVerifyStatusPage,
    mountPlatformLoginPage
} from './modules/onboarding.js';
import { mountCheckoutView } from './modules/checkout.js';
import {
    mountWorkspaceDashboard,
    mountDirectoryView,
    mountMarketplaceView,
    mountTerminalsView
} from './modules/workspace-views.js';
import { renderAcademicsModule } from './modules/academics.js';
import { renderBursaryModule } from './modules/bursary.js';
import { renderMarketplaceModule } from './modules/marketplace.js';
import { renderSettingsWorkspace } from './modules/settings.js';
import { renderPublishedSchoolWebsite } from './modules/website-builder.js';
import { renderStudentParentPortal } from './modules/portal.js';
import { renderSuperadminCommandCenter } from './modules/superadmin.js';
import { renderInteractiveLandingPage } from './modules/landing.js';
import {
    initGlobalInteractions,
    initCoconutUI,
    bindWorkspaceShortcuts,
    toggleShortcutsHelpModal
} from './ui/interactions.js';
import { bindTactileInteractions } from './ui/audio-tactile.js';
import {
    canAccessPage,
    canAccessAnyPage,
    isSupportReadOnly
} from './ui/permissions.js';
import { renderCbtApp } from './modules/cbt.js';
import { renderTeacherPortalApp } from './modules/teacher-portal.js';
import { renderResultCheckerApp } from './modules/result-checker.js';
import { renderStaffRbacModule } from './modules/staff-rbac.js';
import { renderProfileConfigPage } from './modules/profile-config.js';
import { mountTokenBadge, initTokenCallbackHandler, showPurchaseModal } from './modules/ai-token-manager.js';
import { renderDataToolsModule } from './modules/data-tools.js';
import { mountSectionsPromotionView } from './modules/sections-promotion.js';
import { renderReportCardsApp } from './modules/report-cards.js';
import {
    isMandatoryOnboardingRequired,
    mountMandatorySchoolOnboarding
} from './modules/first-run-setup.js';
import { renderOsHomeLauncher, buildInstalledAppRoster } from './modules/os-launcher.js';
import { renderWorkflowStudio } from './modules/workflow-studio.js';
import { renderSupportWorkspace, flushOfflineSupportQueue } from './modules/support.js';

const APP_MODE = document.body.dataset.mode || 'tenant';
const SUBDOMAIN = document.body.dataset.subdomain || '';

let activeSyncBar = null;
let activeSysNav = null;
let cachedTenant = null;
let mountedShellKey = null;
let operatorListenerBound = false;
let tenantSessionProbed = false;
let loginHeartbeatTicker = null;
let liveEffectivePath = '/';
let liveLaunchPageTour = null;

if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('/sw.js').catch((err) => console.error('SW registration failed:', err));
    });
}

// ============================================================================
// GLOBAL THEME SELECTOR (Synced across Floating FAB, OS Topbar & Command Palette)
// ============================================================================
const LOBEY_THEMES = [
    { id: 'default',  label: 'Obsidian', icon: 'contrast', swatch: 'linear-gradient(135deg, #F3F2EE 0%, #272B33 55%, #0B0C0E 100%)', meta: '#0B0C0E' },
    { id: 'midnight', label: 'Midnight', icon: 'moon',     swatch: 'linear-gradient(135deg, #6EA0FF 0%, #1E293B 58%, #0d1117 100%)', meta: '#0d1117' },
    { id: 'ocean',    label: 'Ocean',    icon: 'waves',    swatch: 'linear-gradient(135deg, #38BDF8 0%, #0F294A 58%, #0a1423 100%)', meta: '#0a1423' },
    { id: 'forest',   label: 'Forest',   icon: 'trees',    swatch: 'linear-gradient(135deg, #34D399 0%, #143320 58%, #0b160d 100%)', meta: '#0b160d' },
    { id: 'sunset',   label: 'Sunset',   icon: 'sun',      swatch: 'linear-gradient(135deg, #FB923C 0%, #3B1D12 58%, #160e0b 100%)', meta: '#160e0b' },
    { id: 'rose',     label: 'Rose',     icon: 'heart',    swatch: 'linear-gradient(135deg, #FB7185 0%, #381526 58%, #150b11 100%)', meta: '#150b11' },
    { id: 'light',    label: 'Daylight', icon: 'sparkles', swatch: 'linear-gradient(135deg, #FFFFFF 0%, #E7E4DC 62%, #14161B 100%)', meta: '#F6F5F1' },
];

function applyLobeyTheme(themeId) {
    const valid = LOBEY_THEMES.find((t) => t.id === themeId) || LOBEY_THEMES[0];
    document.documentElement.setAttribute('data-theme', valid.id);
    document.documentElement.setAttribute('data-bs-theme', valid.id === 'light' ? 'light' : 'dark');
    localStorage.setItem('lobey-theme', valid.id);

    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', valid.meta || '#0B0C0E');

    document.querySelectorAll('.theme-option[data-theme]').forEach((b) => {
        const isAct = b.dataset.theme === valid.id;
        b.classList.toggle('active', isAct);
        b.setAttribute('aria-checked', String(isAct));
    });

    window.dispatchEvent(new CustomEvent('lobey:theme-changed', { detail: valid }));
}

function renderThemeOptionsMarkup(currentTheme) {
    return `
        <div class="theme-panel-title">Appearance</div>
        ${LOBEY_THEMES.map((t) => `
            <button type="button" class="theme-option ${t.id === currentTheme ? 'active' : ''}" data-theme="${t.id}" role="menuitemradio" aria-checked="${t.id === currentTheme}">
                <span class="theme-icon">${renderIcon(t.icon, { size: 14 })}</span>
                <span>${t.label}</span>
                <span class="theme-swatch ms-auto" style="background: ${t.swatch};"></span>
            </button>
        `).join('')}
    `;
}

function initThemeSelector() {
    const container = document.getElementById('theme-fab');
    if (!container) return;

    const currentTheme = localStorage.getItem('lobey-theme') || 'default';
    applyLobeyTheme(currentTheme);

    container.innerHTML = `
        <button class="theme-fab-toggle" id="theme-fab-btn" aria-label="Change theme" aria-haspopup="menu" aria-expanded="false" data-tooltip="Appearance" data-tooltip-pos="right">
            ${renderIcon('palette', { size: 17 })}
        </button>
        <div class="theme-panel" id="theme-panel" role="menu" aria-label="Theme selector">
            ${renderThemeOptionsMarkup(currentTheme)}
        </div>
    `;

    const fab = document.getElementById('theme-fab-btn');
    const panel = document.getElementById('theme-panel');

    const closePanel = () => {
        panel.classList.remove('open');
        fab.setAttribute('aria-expanded', 'false');
    };

    fab.addEventListener('click', (e) => {
        e.stopPropagation();
        const opening = !panel.classList.contains('open');
        panel.classList.toggle('open', opening);
        fab.setAttribute('aria-expanded', String(opening));
    });

    document.addEventListener('click', (e) => {
        if (!panel.contains(e.target) && e.target !== fab) closePanel();
    });

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && panel.classList.contains('open')) closePanel();
    });

    container.querySelectorAll('.theme-option').forEach((btn) => {
        btn.addEventListener('click', () => {
            applyLobeyTheme(btn.dataset.theme);
            closePanel();
        });
    });
}

initThemeSelector();
initTooltips();
initContextualIconObserver();
initGlobalInteractions();
initCoconutUI();
bindTactileInteractions(document);

function navigateTo(path) {
    cleanTooltips();
    closeActiveMenu();
    closeAllSlideOvers();
    window.history.pushState({}, '', path);
    routeCurrentView();
    if (window.scrollY > 0) {
        window.scrollTo({ top: 0, behavior: window.scrollY > 40 ? 'smooth' : 'instant' });
    }
}

window.addEventListener('popstate', () => {
    cleanTooltips();
    closeActiveMenu();
    closeAllSlideOvers();
    routeCurrentView();
});

function mountSyncStatusInto(slotId, tenantId = null) {
    activeSyncBar?.destroy();
    activeSyncBar = null;
    const mount = document.getElementById(slotId);
    if (mount) {
        activeSyncBar = new SyncStatusBar(mount, tenantId, { onNavigate: navigateTo });
    }
}

// ============================================================================
// LEGAL DOCUMENTS MODAL
// ============================================================================
const LEGAL_DOCS = {
    terms: {
        title: 'Terms of Service',
        updated: 'Effective November 1, 2026',
        body: `
            <p class="text-muted-ink small mb-3">These Terms of Service govern institutional access to and use of the Lobey School Operating System ("Lobey").</p>
            <h4 class="h6 fw-semibold text-white mt-4">1. Institutional Workspaces & Verification</h4>
            <p class="text-muted-ink small">Each school is provisioned an isolated workspace subdomain upon identity and administrative verification. School administrators are responsible for maintaining accurate staff permissions and safeguarding offline terminal access PINs.</p>
            <h4 class="h6 fw-semibold text-white mt-4">2. Payment & Communication Integrations</h4>
            <p class="text-muted-ink small">Schools may connect third-party payment processors and email providers within their workspace settings. All settlement funds flow directly between the institution's configured provider and its designated bank accounts.</p>
            <h4 class="h6 fw-semibold text-white mt-4">3. Offline Operation & Synchronization</h4>
            <p class="text-muted-ink small mb-0">Lobey provides local browser storage so school operations continue uninterrupted during internet outages. Institutions remain responsible for periodically connecting terminals online to synchronize records.</p>
        `
    },
    privacy: {
        title: 'Privacy Policy',
        updated: 'Effective November 1, 2026',
        body: `
            <p class="text-muted-ink small mb-3">Lobey processes institutional, staff, parent, and student records strictly on behalf of verified educational institutions.</p>
            <h4 class="h6 fw-semibold text-white mt-4">1. Institutional Data Ownership</h4>
            <p class="text-muted-ink small">Every school retains full ownership and control over its student directory, academic assessments, attendance logs, and financial records. Lobey never sells or monetizes student or school data.</p>
            <h4 class="h6 fw-semibold text-white mt-4">2. Local Device Storage</h4>
            <p class="text-muted-ink small mb-0">Authorized school browsers store session tokens and workspace records locally to enable offline access. Administrators can revoke terminal access or rotate staff PINs at any time.</p>
        `
    },
    dpa: {
        title: 'Data Protection & Isolation',
        updated: 'NDPA & GDPR Aligned',
        body: `
            <p class="text-muted-ink small mb-3">Lobey is structured to align with the Nigeria Data Protection Act (NDPA) and international educational privacy standards.</p>
            <h4 class="h6 fw-semibold text-white mt-4">1. Tenant Data Isolation</h4>
            <p class="text-muted-ink small">All database queries, synchronization payloads, and local storage partitions are scoped strictly to each verified school's unique identifier.</p>
            <h4 class="h6 fw-semibold text-white mt-4">2. Credential Encryption</h4>
            <p class="text-muted-ink small mb-0">Third-party API secrets configured by a school are encrypted at rest and never exposed to client browsers.</p>
        `
    },
    acceptable_use: {
        title: 'Acceptable Use Policy',
        updated: 'Effective November 1, 2026',
        body: `
            <p class="text-muted-ink small mb-3">Lobey workspaces may only be used by accredited or duly registered educational institutions and authorized school personnel.</p>
            <ul class="text-muted-ink small ps-3 mb-0">
                <li class="mb-2">Institutions must not impersonate another school or register misleading subdomains.</li>
                <li class="mb-2">Staff credentials and shared terminal PINs must only be issued to authorized personnel.</li>
                <li>Attempts to bypass tenant isolation or scrape platform data are strictly prohibited.</li>
            </ul>
        `
    }
};

function renderSharedFooter(baseDomain) {
    return `
        <footer class="lobey-footer section-divider pt-5 pb-4 mt-auto">
            <div class="container pt-2">
                <div class="row g-4 pb-5">
                    <div class="col-lg-4 pe-lg-5">
                        <div class="fw-bold text-white fs-5 mb-2">Lobey</div>
                        <p class="text-muted-ink small mb-3" style="line-height: 1.65;">
                            A calm, offline-capable school operating system built for administrators, teachers, bursars, and families.
                        </p>
                        <p class="text-subtle-ink small mb-0">
                            Support: <a href="mailto:support@${escapeHtml(baseDomain)}" class="footer-link">support@${escapeHtml(baseDomain)}</a>
                        </p>
                    </div>

                    <div class="col-6 col-md-4 col-lg-2 offset-lg-1">
                        <h4 class="text-white small fw-semibold mb-3">Platform</h4>
                        <ul class="list-unstyled d-flex flex-column gap-2 mb-0">
                            <li><a href="/#sandbox" class="footer-link">Sandbox</a></li>
                            <li><a href="/#curricula" class="footer-link">Curricula</a></li>
                            <li><a href="/#pricing" class="footer-link">Plans &amp; Pricing</a></li>
                            <li><a href="/#modules" class="footer-link">Modules</a></li>
                            <li><a href="/#schools" class="footer-link">Active Schools</a></li>
                        </ul>
                    </div>

                    <div class="col-6 col-md-4 col-lg-2">
                        <h4 class="text-white small fw-semibold mb-3">Access</h4>
                        <ul class="list-unstyled d-flex flex-column gap-2 mb-0">
                            <li><a href="/login" data-spa-link class="footer-link">School Sign In</a></li>
                            <li><a href="/register" data-spa-link class="footer-link">Register a School</a></li>
                            <li><a href="/verify" data-spa-link class="footer-link">Verification Status</a></li>
                            <li><a href="/admin" data-spa-link class="footer-link">Verification Queue</a></li>
                        </ul>
                    </div>

                    <div class="col-6 col-md-4 col-lg-3">
                        <h4 class="text-white small fw-semibold mb-3">Legal & Compliance</h4>
                        <ul class="list-unstyled d-flex flex-column gap-2 mb-0">
                            <li><button type="button" data-legal="terms" class="btn btn-link p-0 footer-link text-start legal-trigger">Terms of Service</button></li>
                            <li><button type="button" data-legal="privacy" class="btn btn-link p-0 footer-link text-start legal-trigger">Privacy Policy</button></li>
                            <li><button type="button" data-legal="dpa" class="btn btn-link p-0 footer-link text-start legal-trigger">Data Protection (NDPA / GDPR)</button></li>
                            <li><button type="button" data-legal="faqs" class="btn btn-link p-0 footer-link text-start legal-trigger">Frequently Asked Questions</button></li>
                            <li><button type="button" data-legal="acceptable_use" class="btn btn-link p-0 footer-link text-start legal-trigger">Acceptable Use Policy</button></li>
                        </ul>
                    </div>
                </div>

                <div class="section-divider pt-4 d-flex flex-column flex-sm-row justify-content-between align-items-center gap-2 small text-subtle-ink">
                    <div>&copy; ${new Date().getFullYear()} Lobey Technologies. All rights reserved.</div>
                    <div class="d-flex gap-3">
                        <button type="button" data-legal="privacy" class="btn btn-link p-0 text-subtle-ink text-decoration-none small legal-trigger">Privacy</button>
                        <button type="button" data-legal="terms" class="btn btn-link p-0 text-subtle-ink text-decoration-none small legal-trigger">Terms</button>
                        <button type="button" data-legal="dpa" class="btn btn-link p-0 text-subtle-ink text-decoration-none small legal-trigger">Security & Data</button>
                        <button type="button" data-legal="faqs" class="btn btn-link p-0 text-subtle-ink text-decoration-none small legal-trigger">FAQs</button>
                    </div>
                </div>
            </div>
        </footer>
    `;
}

function bindGlobalLinksAndLegals() {
    document.querySelectorAll('[data-spa-link]').forEach((link) => {
        if (link.dataset.boundSpa) return;
        link.dataset.boundSpa = '1';
        link.addEventListener('click', (e) => {
            e.preventDefault();
            navigateTo(link.getAttribute('href'));
        });
    });

    const slugMap = {
        terms: 'terms_of_service',
        privacy: 'privacy_policy',
        dpa: 'ndpa_compliance',
        acceptable_use: 'terms_of_service',
        faqs: 'faqs'
    };

    document.querySelectorAll('.legal-trigger').forEach((btn) => {
        if (btn.dataset.boundLegal) return;
        btn.dataset.boundLegal = '1';
        btn.addEventListener('click', async () => {
            const rawKey = btn.dataset.legal;
            const slug = slugMap[rawKey] || rawKey;
            const fallbackDoc = LEGAL_DOCS[rawKey];

            // Attempt dynamic fetch from /api/v1/content?slug=...
            try {
                const res = await fetch(`/api/v1/content?slug=${encodeURIComponent(slug)}`);
                if (res.ok) {
                    const data = await res.json();
                    if (data.status === 'ok' && data.document) {
                        const doc = data.document;
                        let parsed = doc.content_json;
                        if (typeof parsed === 'string') {
                            try { parsed = JSON.parse(parsed); } catch { parsed = []; }
                        }
                        if (Array.isArray(parsed) && parsed.length > 0) {
                            let contentHtml = '';
                            if (slug === 'faqs' || parsed[0]?.question) {
                                contentHtml = `
                                    <div class="accordion accordion-flush" id="public-faq-acc">
                                        ${parsed.map((item, idx) => `
                                            <div class="accordion-item bg-transparent border-bottom border-secondary border-opacity-25 py-2">
                                                <h2 class="accordion-header" id="pfaq-h-${idx}">
                                                    <button class="accordion-button collapsed bg-transparent text-white fw-medium shadow-none px-0" type="button" data-bs-toggle="collapse" data-bs-target="#pfaq-c-${idx}" aria-expanded="false">
                                                        ${escapeHtml(item.question || '')}
                                                    </button>
                                                </h2>
                                                <div id="pfaq-c-${idx}" class="accordion-collapse collapse" data-bs-parent="#public-faq-acc">
                                                    <div class="accordion-body px-0 text-muted-ink small pt-1" style="line-height:1.68;">
                                                        ${escapeHtml(item.answer || '')}
                                                    </div>
                                                </div>
                                            </div>
                                        `).join('')}
                                    </div>
                                `;
                            } else {
                                contentHtml = `
                                    <div class="d-flex flex-column gap-4">
                                        ${parsed.map((sec) => `
                                            <div>
                                                <h4 class="h6 fw-semibold text-white mb-2">${escapeHtml(sec.heading || '')}</h4>
                                                <p class="text-muted-ink small mb-0" style="line-height:1.7;">${escapeHtml(sec.body || '')}</p>
                                            </div>
                                        `).join('')}
                                    </div>
                                `;
                            }

                            const updatedLabel = doc.last_updated_at
                                ? `Effective ${new Date(Number(doc.last_updated_at)).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })}`
                                : (fallbackDoc?.updated || 'Current Platform Terms');

                            ModalManager.open({
                                title: doc.title || fallbackDoc?.title || 'Legal Document',
                                subtitle: updatedLabel,
                                kicker: 'LEGAL & COMPLIANCE',
                                icon: 'shield-check',
                                size: 'md',
                                scrollable: true,
                                trigger: btn,
                                bodyHtml: `<div style="line-height: 1.68;">${contentHtml}</div>`,
                                footerHtml: `<button type="button" class="btn btn-ghost-minimal btn-sm px-4" data-bs-dismiss="modal">Close</button>`
                            });
                            return;
                        }
                    }
                }
            } catch (err) {
                console.warn('Dynamic legal fetch failed, using fallback:', err);
            }

            // Fallback to offline hardcoded docs
            if (fallbackDoc) {
                ModalManager.open({
                    title: fallbackDoc.title,
                    subtitle: fallbackDoc.updated,
                    kicker: 'LEGAL & COMPLIANCE',
                    icon: 'shield-check',
                    size: 'md',
                    scrollable: true,
                    trigger: btn,
                    bodyHtml: `<div style="line-height: 1.68;">${fallbackDoc.body}</div>`,
                    footerHtml: `<button type="button" class="btn btn-ghost-minimal btn-sm px-4" data-bs-dismiss="modal">Close</button>`
                });
            }
        });
    });
}

// ============================================================================
// TENANT "WHAT'S NEW IN LOBEY OS" CELEBRATORY TRIGGER
// ============================================================================
async function checkAndShowWhatsNew(tenant, operator) {
    if (!operator || operator.is_impersonating || String(operator.id || '').startsWith('support_') || operator.role === 'student' || operator.role === 'parent') {
        return;
    }
    try {
        const metaRecord = await db.meta.get('last_seen_changelog_version');
        const lastSeen = metaRecord?.value || null;

        const res = await fetch('/api/v1/changelogs/latest');
        if (!res.ok) return;
        const data = await res.json();
        const ch = data.changelog;
        if (!ch || !ch.version_tag) return;

        if (lastSeen !== ch.version_tag) {
            showCelebratoryWhatsNewModal(ch, async () => {
                await db.meta.put({ key: 'last_seen_changelog_version', value: ch.version_tag });
            });
        }
    } catch (err) {
        console.warn('Changelog trigger check failed:', err);
    }
}

function showCelebratoryWhatsNewModal(changelog, onDismiss) {
    let feats = changelog.features_json;
    if (typeof feats === 'string') {
        try { feats = JSON.parse(feats); } catch { feats = []; }
    }
    if (!Array.isArray(feats)) feats = [];

    const categoryBadge = (cat) => {
        switch (cat) {
            case 'feature': return 'badge-success';
            case 'academics': return 'badge-info';
            case 'finance': return 'badge-warning';
            case 'security': return 'badge-primary';
            case 'fix': return 'badge-danger';
            default: return 'badge-neutral';
        }
    };

    const relDate = changelog.release_date_ms
        ? new Date(Number(changelog.release_date_ms)).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })
        : 'Recent Release';

    ModalManager.open({
        size: 'md',
        scrollable: true,
        hideHeader: true,
        bodyHtml: `
            <div class="whats-new-modal-body lobey-content-reader p-3 p-md-4 text-center">
                <div class="whats-new-confetti-wrap" aria-hidden="true">
                    <span class="whats-new-confetti c1"></span>
                    <span class="whats-new-confetti c2"></span>
                    <span class="whats-new-confetti c3"></span>
                    <span class="whats-new-confetti c4"></span>
                    <span class="whats-new-confetti c5"></span>
                </div>
                <div class="d-inline-flex align-items-center justify-content-center p-3 rounded-circle surface-elevated text-warning mb-3 shadow-sm" style="width:64px; height:64px; border: 1px solid var(--lobey-border-subtle);">
                    ${renderIcon('sparkles', { size: 32 })}
                </div>
                <div>
                    <span class="badge badge-warning font-mono-subtle mb-2 px-3 py-1" style="font-size:0.78rem;">${escapeHtml(changelog.version_tag)}</span>
                </div>
                <h2 class="h5 fw-bold text-white mb-1">${escapeHtml(changelog.title || "What's New in Lobey OS")}</h2>
                <p class="text-subtle-ink small mb-4">Released ${escapeHtml(relDate)}</p>

                <div class="d-flex flex-column gap-2 text-start mb-4" style="max-height:360px; overflow-y:auto;">
                    ${feats.map((f) => `
                        <div class="surface-card p-3 rounded-3 whats-new-feature-card" style="border: 1px solid var(--lobey-border-subtle);">
                            <div class="d-flex align-items-center justify-content-between mb-1">
                                <span class="badge ${categoryBadge(f.category)} text-uppercase" style="font-size:0.62rem; letter-spacing:0.04em;">${escapeHtml(f.category || 'Feature')}</span>
                            </div>
                            <h3 class="small fw-semibold text-white mb-1">${escapeHtml(f.title || '')}</h3>
                            <p class="text-muted-ink small mb-0" style="font-size:0.78rem; line-height:1.6;">${escapeHtml(f.description || '')}</p>
                        </div>
                    `).join('')}
                </div>

                <button type="button" class="btn btn-primary-minimal w-100 py-2 fw-semibold" data-whats-new-close>
                    Explore Lobey OS
                </button>
            </div>
        `,
        onMount: ({ bodyEl, close }) => {
            bodyEl.querySelector('[data-whats-new-close]')?.addEventListener('click', () => {
                close();
                if (typeof onDismiss === 'function') onDismiss();
            });
        },
        onClose: () => {
            if (typeof onDismiss === 'function') onDismiss();
        }
    });
}

// ============================================================================
// PLATFORM ROOT VIEWS (lobey.local: /, /register, /login, /verify, /admin)
// ============================================================================
async function fetchPlatformOverview() {
    let data = { base_domain: 'lobey.local', curricula: [], modules: [], tenants: [] };
    try {
        const res = await fetch('/api/v1/superadmin/overview');
        if (res.ok) data = await res.json();
    } catch (err) {
        console.warn('Could not fetch platform overview:', err);
    }
    return data;
}

function renderPlatformFrame({ baseDomain, rightActionHtml, bodyHtml }) {
    return `
        <a href="#main-content" class="skip-link">Skip to content</a>
        <div class="d-flex flex-column min-vh-100">
            <nav class="navbar minimal-nav sticky-top py-3">
                <div class="container">
                    <a class="navbar-brand fw-bold text-white fs-5" href="/" data-spa-link>Lobey</a>
                    <div class="d-flex align-items-center gap-3">
                        <div id="platform-sync-slot" class="d-none d-sm-block"></div>
                        ${rightActionHtml}
                    </div>
                </div>
            </nav>

            <main id="main-content" class="container py-5 flex-grow-1">
                ${bodyHtml}
            </main>

            ${renderSharedFooter(baseDomain)}
        </div>
    `;
}

// VIEW A: Platform Home (/) — Interactive Landing Experience
async function renderPlatformHome() {
    const root = document.getElementById('app-root');
    root.innerHTML = renderPlatformHomeSkeleton();
    bindGlobalLinksAndLegals();

    const data = await fetchPlatformOverview();
    renderInteractiveLandingPage(root, {
        data,
        navigateTo,
        renderSharedFooter,
        bindGlobalLinksAndLegals
    });
}

// VIEW B: Dedicated 4-Step Onboarding Wizard (/register)
async function renderRegisterPage() {
    const root = document.getElementById('app-root');
    const hostFallback = window.location.hostname || 'lobey.local';
    root.innerHTML = renderPlatformFrame({
        baseDomain: hostFallback,
        rightActionHtml: `<span class="small text-muted-ink">Already registered? <a href="/login" data-spa-link class="text-white text-decoration-underline ms-1">Sign in</a></span>`,
        bodyHtml: renderRegisterWizardSkeleton()
    });
    bindGlobalLinksAndLegals();

    const data = await fetchPlatformOverview();

    root.innerHTML = renderPlatformFrame({
        baseDomain: data.base_domain,
        rightActionHtml: `<span class="small text-muted-ink">Already registered? <a href="/login" data-spa-link class="text-white text-decoration-underline ms-1">Sign in</a></span>`,
        bodyHtml: `
            <div class="lobey-wizard-container mb-4">
                <a href="/" data-spa-link class="text-muted-ink text-decoration-none small d-inline-flex align-items-center gap-1">
                    <i class="fa-solid fa-arrow-left" aria-hidden="true"></i>Back to home
                </a>
            </div>
            <div id="register-wizard-mount"></div>
        `
    });

    bindGlobalLinksAndLegals();
    mountSyncStatusInto('platform-sync-slot', null);
    await mountRegisterWizard({
        mountEl: document.getElementById('register-wizard-mount'),
        overviewData: data,
        navigateTo
    });
}

// VIEW C: Dedicated Platform Login / Workspace Finder (/login)
async function renderPlatformLoginPage() {
    const root = document.getElementById('app-root');
    const hostFallback = window.location.hostname || 'lobey.local';
    root.innerHTML = renderPlatformFrame({
        baseDomain: hostFallback,
        rightActionHtml: `<span class="small text-muted-ink">New school? <a href="/register" data-spa-link class="text-white text-decoration-underline ms-1">Register</a></span>`,
        bodyHtml: renderPlatformLoginSkeleton()
    });
    bindGlobalLinksAndLegals();

    const data = await fetchPlatformOverview();

    root.innerHTML = renderPlatformFrame({
        baseDomain: data.base_domain,
        rightActionHtml: `<span class="small text-muted-ink">New school? <a href="/register" data-spa-link class="text-white text-decoration-underline ms-1">Register</a></span>`,
        bodyHtml: `
            <div class="lobey-form-narrow mb-4">
                <a href="/" data-spa-link class="text-muted-ink text-decoration-none small">
                    <i class="fa-solid fa-arrow-left me-1" aria-hidden="true"></i>Back to home
                </a>
            </div>
            <div id="platform-login-mount"></div>
        `
    });

    bindGlobalLinksAndLegals();
    mountPlatformLoginPage({
        mountEl: document.getElementById('platform-login-mount'),
        baseDomain: data.base_domain,
        navigateTo
    });
}

// VIEW D: Dedicated Verification Status Tracker (/verify)
async function renderVerifyPage() {
    const root = document.getElementById('app-root');
    const hostFallback = window.location.hostname || 'lobey.local';
    root.innerHTML = renderPlatformFrame({
        baseDomain: hostFallback,
        rightActionHtml: `<a href="/login" data-spa-link class="btn btn-ghost-minimal btn-sm px-3">Sign In</a>`,
        bodyHtml: renderVerifyPageSkeleton()
    });
    bindGlobalLinksAndLegals();

    const data = await fetchPlatformOverview();

    root.innerHTML = renderPlatformFrame({
        baseDomain: data.base_domain,
        rightActionHtml: `<a href="/login" data-spa-link class="btn btn-ghost-minimal btn-sm px-3">Sign In</a>`,
        bodyHtml: `
            <div class="lobey-form-narrow mb-4">
                <a href="/" data-spa-link class="text-muted-ink text-decoration-none small">
                    <i class="fa-solid fa-arrow-left me-1" aria-hidden="true"></i>Back to home
                </a>
            </div>
            <div id="verify-status-mount"></div>
        `
    });

    bindGlobalLinksAndLegals();
    mountSyncStatusInto('platform-sync-slot', null);
    await mountVerifyStatusPage({
        mountEl: document.getElementById('verify-status-mount'),
        baseDomain: data.base_domain,
        navigateTo
    });
}

// VIEW E: Office Superadmin Command Center (/admin)
async function renderSuperadminQueuePage() {
    const root = document.getElementById('app-root');
    await renderSuperadminCommandCenter(root, {
        navigateTo,
        bindGlobalLinksAndLegals
    });
}

// ============================================================================
// TENANT SUBDOMAIN WORKSPACE (westwood.lobey.local)
// ============================================================================
async function loadTenantContext() {
    if (cachedTenant) return cachedTenant;

    let tenant = null;
    if (navigator.onLine) {
        try {
            const res = await fetch('/api/v1/bootstrap');
            if (res.ok) {
                const payload = await res.json();
                tenant = payload.tenant;
                await cacheTenantBootstrap(tenant, payload.server_time_ms);
            }
        } catch {
            console.warn('Network bootstrap failed, falling back to local cache.');
        }
    }

    if (!tenant) {
        tenant = await getCachedTenantBySubdomain(SUBDOMAIN);
    }

    cachedTenant = tenant;
    return tenant;
}

async function initTenantWorkspace() {
    const root = document.getElementById('app-root');
    if (!cachedTenant) {
        const path = window.location.pathname;
        const urlParams = new URLSearchParams(window.location.search);
        const effectivePath = (path === '/' && urlParams.get('tab') === 'bursary') ? '/bursary' : path;
        if (path === '/login') {
            root.innerHTML = renderTenantLoginSkeleton();
        } else {
            const sidebarCollapsed = localStorage.getItem('lobey-sidebar-collapsed') === '1';
            root.innerHTML = renderOsShellSkeleton(effectivePath, { sidebarCollapsed, urlParams });
        }
    }

    const tenant = await loadTenantContext();

    if (!tenant) {
        root.innerHTML = `
            <div class="container py-5">
                <div class="lobey-form-narrow">
                    ${renderEmptyState({
                        icon: 'fa-solid fa-wifi',
                        title: 'Offline cache unavailable',
                        description: `Connect to the internet once to download ${SUBDOMAIN}'s workspace, curriculum, and staff profiles.`
                    })}
                </div>
            </div>
        `;
        return;
    }

    if (!operatorListenerBound) {
        operatorListenerBound = true;
        window.addEventListener('lobey:operator-changed', () => renderTenantShell(tenant));
        subscribeCrossTabSession((ev) => {
            if (ev?.payload?.mode === 'tenant' && ev?.payload?.tenantId === tenant.id) {
                if (ev.type === 'login' || ev.type === 'logout') {
                    mountedShellKey = null;
                    renderTenantShell(tenant);
                }
            }
        });
        window.addEventListener('lobey:presence-updated', (ev) => {
            const st = ev.detail || {};
            const status = st.activeStatus || 'offline';
            const meta = PRESENCE_META[status] || PRESENCE_META.offline;
            document.querySelectorAll('[data-live-presence-dot]').forEach((dot) => {
                dot.className = `lobey-presence-dot ${meta.dotClass}${dot.dataset.dotExtra ? ` ${dot.dataset.dotExtra}` : ''}`;
                dot.title = meta.label;
                dot.setAttribute('aria-label', meta.label);
            });
            document.querySelectorAll('[data-live-presence-label]').forEach((el) => {
                el.textContent = meta.label;
            });
            document.querySelectorAll('[data-live-heartbeat-ago]').forEach((el) => {
                el.textContent = st.lastHeartbeatAt ? formatHeartbeatAgo(st.lastHeartbeatAt) : 'connecting…';
            });
        });
        window.addEventListener('online', async () => {
            const op = await getActiveTerminalOperator(tenant.id);
            if (op) {
                const count = await flushOfflineSupportQueue(tenant, op);
                if (count > 0) {
                    toast.success('Support requests relayed', `${count} offline support ticket${count === 1 ? '' : 's'} delivered to Lobey Superadmins.`);
                }
            }
        });
    }

    await renderTenantShell(tenant);
}

async function renderTenantShell(tenant) {
    applySchoolFavicon(tenant);
    const urlParams = new URLSearchParams(window.location.search);

    // Support Impersonation Engine: Token Consumption Bridge
    const rawSupportToken = urlParams.get('token') || (window.location.pathname === '/support-login' ? urlParams.get('token') : null);
    if (rawSupportToken) {
        try {
            const supRes = await fetch('/api/v1/auth/support-login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ token: rawSupportToken })
            });
            const supData = await supRes.json();
            if (supRes.ok && supData.token) {
                localStorage.setItem(`lobey_jwt_${tenant.id}`, supData.token);
                await db.meta.put({ key: `active_operator_${tenant.id}`, value: supData.operator });
                toast.warning('Support Audit Mode Active', `You are viewing ${tenant.school_name}. Changes are strictly disabled.`);
            } else {
                toast.error('Support login failed', supData.error || 'Token expired or invalid.');
            }
        } catch (err) {
            toast.error('Support login failed', err.message);
        }
        window.history.replaceState({}, '', '/');
    }

    const supportTokenParam = urlParams.get('support_token');
    if (supportTokenParam) {
        try {
            const supRes = await fetch(`/api/v1/support/verify-session?support_token=${encodeURIComponent(supportTokenParam)}`);
            if (supRes.ok) {
                const supData = await supRes.json();
                sessionStorage.setItem('lobey_support_token', supportTokenParam);
                sessionStorage.setItem('lobey_support_control_mode', supData.support_session?.control_mode || (supData.support_session?.read_only ? 'read_only' : 'full_control'));
                await db.meta.put({ key: `active_operator_${tenant.id}`, value: supData.operator });
                if (supData.operator?.is_support_override) {
                    toast.success('Superadmin Override Active', 'Operating with full administrative control & bypassed permissions.');
                } else {
                    toast.warning('Support Audit Mode', 'Read-only inspection session active. Modifications are disabled.');
                }
            } else {
                sessionStorage.removeItem('lobey_support_token');
                sessionStorage.removeItem('lobey_support_control_mode');
                toast.error('Support session invalid', 'Token expired or does not belong to this workspace.');
            }
        } catch {
            sessionStorage.removeItem('lobey_support_token');
            sessionStorage.removeItem('lobey_support_control_mode');
            toast.error('Support session failed', 'Could not verify support session token.');
        }
        window.history.replaceState({}, '', '/');
    }

    const root = document.getElementById('app-root');
    const path = window.location.pathname;

    if (loginHeartbeatTicker) {
        clearInterval(loginHeartbeatTicker);
        loginHeartbeatTicker = null;
    }

    rememberRecentWorkspace({
        subdomain: tenant.subdomain,
        schoolName: tenant.school_name,
        workspaceUrl: `${window.location.origin}/login`
    });

    // Smart Session Awareness: verify local IndexedDB + server JWT/HttpOnly cookie on initial load or /login
    let sessionProbe = null;
    if (!tenantSessionProbed || path === '/login') {
        sessionProbe = await probeTenantSession(tenant);
        tenantSessionProbed = true;
    }

    const operator = sessionProbe ? sessionProbe.operator : await getActiveTerminalOperator(tenant.id);
    const staffList = await getTerminalStaffList(tenant.id);

    const startTenantPresence = (op) => {
        if (!op || String(op.id || '').startsWith('support_')) {
            presenceTracker.stop({ silent: true });
            return;
        }
        presenceTracker.start({
            mode: 'tenant',
            tenantId: tenant.id,
            operator: op,
            sessionId: op.session_id || null,
            authMethod: op.auth_method || null,
            onSessionInvalid: async (reason) => {
                await db.meta.delete(`active_operator_${tenant.id}`);
                localStorage.removeItem(`lobey_jwt_${tenant.id}`);
                mountedShellKey = null;
                document.body.classList.remove('os-authenticated-shell');
                activeSysNav?.destroy();
                activeSysNav = null;
                const msg = reason === 'account_disabled'
                    ? 'Your school account was deactivated by an administrator.'
                    : 'Your session expired or was revoked. Please sign in again.';
                toast.warning('Session ended', msg);
                window.history.replaceState({}, '', '/login');
                renderTenantShell(tenant);
            }
        });
    };

    // Public School Website Preview (for authenticated admins testing from Settings)
    if (operator && path === '/' && urlParams.get('preview') === 'public') {
        startTenantPresence(operator);
        mountedShellKey = null;
        document.body.classList.remove('os-authenticated-shell');
        renderPublishedSchoolWebsite(root, tenant, true, { onBindLinks: bindGlobalLinksAndLegals });
        return;
    }

    // Published Public School Website for unauthenticated root visitors
    if (!operator && path === '/' && tenant.website_config?.is_published) {
        presenceTracker.stop({ silent: true });
        mountedShellKey = null;
        document.body.classList.remove('os-authenticated-shell');
        renderPublishedSchoolWebsite(root, tenant, false, { onBindLinks: bindGlobalLinksAndLegals });
        return;
    }

    document.body.classList.remove('school-public-site');

    // Dedicated Smart Tenant Sign-In Page (/login) — aware of active session, status & heartbeat
    if (!operator || path === '/login') {
        mountedShellKey = null;
        document.body.classList.remove('os-authenticated-shell');
        if (path !== '/login') window.history.replaceState({}, '', '/login');

        if (operator) {
            startTenantPresence(operator);
        } else {
            presenceTracker.stop({ silent: true });
        }

        const pState = presenceTracker.getState();
        const activeStatus = operator
            ? (pState.running ? pState.activeStatus : (sessionProbe?.session?.active_status || (navigator.onLine ? 'online' : 'offline')))
            : 'offline';
        const lastHbMs = operator
            ? (pState.lastHeartbeatAt || sessionProbe?.session?.last_heartbeat_at || operator.last_heartbeat_at || operator.unlocked_at || Date.now())
            : 0;
        const authMethodLabel = operator
            ? (operator.auth_method === 'pin' ? 'Offline Terminal PIN' : (operator.is_support_read_only ? 'Support Audit' : 'Verified Account Session'))
            : '';
        const onlineStaffCount = Number(sessionProbe?.onlineStaffCount || 0);
        const switchRequested = urlParams.get('switch') === '1';

        const reasonBanners = {
            session_expired: 'Your previous session expired. Please sign in again to continue.',
            session_revoked: 'Your previous session was signed out remotely. Sign in to start a fresh session.',
            account_disabled: 'Your account is currently disabled. Contact your school administrator.'
        };
        const noticeBanner = (!operator && sessionProbe?.reason && reasonBanners[sessionProbe.reason])
            ? `<div class="lobey-banner lobey-banner--warning mb-4 small">${escapeHtml(reasonBanners[sessionProbe.reason])}</div>`
            : '';

        const opInitials = operator
            ? (operator.full_name || 'AD').split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase() || '').join('')
            : '';
        const brandLogo = tenant.document_branding?.logo_data_url || '';
        const schoolInitial = (tenant.school_name || 'L').trim().charAt(0).toUpperCase();

        root.innerHTML = `
            <div class="min-vh-100 d-flex flex-column justify-content-between p-4">
                <div class="container d-flex justify-content-between align-items-center flex-wrap gap-2">
                    <div class="d-flex align-items-center gap-2 min-w-0">
                        <div class="lobey-brand-monogram flex-shrink-0" style="width:28px;height:28px;font-size:0.9rem;">
                            ${brandLogo
                                ? `<img src="${escapeHtml(brandLogo)}" alt="${escapeHtml(tenant.school_name)}" width="24" height="24" style="width:24px;height:24px;object-fit:contain;" />`
                                : escapeHtml(schoolInitial)}
                        </div>
                        <span class="fw-semibold text-white text-truncate">${escapeHtml(tenant.school_name)}</span>
                    </div>
                    <div id="tenant-login-sync-slot"></div>
                </div>

                <div class="lobey-form-narrow my-auto py-4">
                    <div class="surface-card p-4 p-md-5">
                        ${operator ? `
                            <!-- SMART ACTIVE SESSION CARD -->
                            <div class="d-flex align-items-center justify-content-between flex-wrap gap-2 mb-3">
                                <span class="lobey-presence-pill ${(PRESENCE_META[activeStatus] || PRESENCE_META.online).pillClass}">
                                    <span class="lobey-presence-dot ${(PRESENCE_META[activeStatus] || PRESENCE_META.online).dotClass}" data-live-presence-dot></span>
                                    <span>Signed in · <span data-live-presence-label>${escapeHtml((PRESENCE_META[activeStatus] || PRESENCE_META.online).label)}</span></span>
                                </span>
                                <span class="small text-subtle-ink font-mono-subtle">
                                    Heartbeat <span data-live-heartbeat-ago>${escapeHtml(formatHeartbeatAgo(lastHbMs))}</span>
                                </span>
                            </div>

                            <h1 class="font-editorial h2 text-white mb-1">Welcome back</h1>
                            <p class="small text-muted-ink mb-4">You already have an active session on ${escapeHtml(tenant.school_name)}.</p>

                            <div class="lobey-session-card p-3 mb-4">
                                <div class="d-flex align-items-center gap-3 min-w-0">
                                    <div class="os-avatar-presence-wrap flex-shrink-0">
                                        <span class="lobey-operator-avatar overflow-hidden" style="width:44px;height:44px;font-size:0.95rem;">
                                            ${operator.profile?.avatar_data_url
                                                ? `<img src="${escapeHtml(operator.profile.avatar_data_url)}" alt="${escapeHtml(operator.full_name)}" style="width:100%;height:100%;object-fit:cover;" />`
                                                : escapeHtml(opInitials)}
                                        </span>
                                        <span class="lobey-presence-dot ${(PRESENCE_META[activeStatus] || PRESENCE_META.online).dotClass} is-avatar-badge" data-live-presence-dot data-dot-extra="is-avatar-badge"></span>
                                    </div>
                                    <div class="min-w-0 flex-grow-1">
                                        <div class="fw-semibold text-white text-truncate">${escapeHtml(operator.full_name)}</div>
                                        <div class="small text-muted-ink text-truncate">${escapeHtml(operator.email || operator.code || '')}</div>
                                        <div class="d-flex align-items-center flex-wrap gap-2 mt-1">
                                            <span class="lobey-pill text-capitalize" style="font-size:0.68rem;">${escapeHtml(operator.role_name || String(operator.role || 'staff').replace(/_/g, ' '))}</span>
                                            <span class="text-subtle-ink" style="font-size:0.7rem;">${escapeHtml(authMethodLabel)}</span>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            <div class="d-flex flex-column gap-2">
                                <button type="button" id="smart-continue-btn" class="btn btn-primary-minimal w-100 py-2 d-inline-flex align-items-center justify-content-center gap-2">
                                    <span>Continue to Workspace</span>
                                    ${renderIcon('arrow-right', { size: 15 })}
                                </button>
                                <div class="d-flex flex-wrap gap-2">
                                    <button type="button" id="smart-toggle-switch-btn" class="btn btn-ghost-minimal btn-sm flex-grow-1 py-2">
                                        Switch Account
                                    </button>
                                    <button type="button" id="smart-signout-btn" class="btn btn-danger-minimal btn-sm flex-grow-1 py-2">
                                        Sign Out
                                    </button>
                                </div>
                            </div>

                            <div id="smart-switch-form-wrap" class="${switchRequested ? '' : 'd-none'} mt-4 pt-4 border-top border-secondary border-opacity-25">
                                <div class="small fw-semibold text-white mb-3">Sign in with a different account</div>
                        ` : `
                            <div class="d-flex align-items-center justify-content-between flex-wrap gap-2 mb-3">
                                ${navigator.onLine
                                    ? `<span class="lobey-presence-pill ${onlineStaffCount > 0 ? 'is-online' : 'is-offline'}">
                                           <span class="lobey-presence-dot ${onlineStaffCount > 0 ? 'is-online' : 'is-offline'}" aria-hidden="true"></span>
                                           <span>${onlineStaffCount > 0 ? `${onlineStaffCount} active on workspace` : 'Not signed in'}</span>
                                       </span>`
                                    : `<span class="lobey-presence-pill is-away">
                                           <span class="lobey-presence-dot is-away" aria-hidden="true"></span>
                                           <span>Offline Terminal Mode</span>
                                       </span>`}
                                <span class="small text-subtle-ink font-mono-subtle">${escapeHtml(tenant.subdomain)}</span>
                            </div>

                            <h1 class="font-editorial h2 text-white mb-1">Sign in</h1>
                            <p class="small text-muted-ink mb-4">Access ${escapeHtml(tenant.school_name)} via your account credentials or shared terminal PIN.</p>
                            ${noticeBanner}
                            <div id="smart-switch-form-wrap">
                        `}

                            <!-- Dual-Mode Login: Primary Online Credentials -->
                            <form id="password-login-form" novalidate class="mb-4">
                                <div class="mb-3">
                                    <label for="login-ident" class="lobey-label">Email or Staff ID</label>
                                    <input id="login-ident" name="identifier" required autocomplete="username" placeholder="staff@school.edu.ng" class="form-control lobey-input" />
                                </div>
                                <div class="mb-3">
                                    <label for="login-pass-field" class="lobey-label">Password</label>
                                    <div class="input-group">
                                        <input id="login-pass-field" name="password" type="password" required autocomplete="current-password" class="form-control lobey-input" />
                                        <button type="button" class="btn btn-ghost-minimal px-3" data-toggle-secret="#login-pass-field" aria-label="Show password">
                                            ${renderIcon('eye', { size: 16 })}
                                        </button>
                                    </div>
                                </div>
                                <button type="submit" id="pass-submit-btn" class="btn btn-primary-minimal w-100 py-2 d-inline-flex align-items-center justify-content-center gap-2">
                                    ${renderIcon('arrow-right', { size: 15 })}
                                    <span>Sign In</span>
                                </button>
                            </form>

                            <!-- Shared Device Quick-Switch (Offline & Online) -->
                            <div class="pt-3 border-top border-secondary border-opacity-25">
                                <div class="d-flex align-items-center justify-content-between mb-2">
                                    <span class="small fw-semibold text-white">Shared Terminal Quick-Switch</span>
                                    <span class="badge bg-secondary bg-opacity-25 text-muted-ink font-mono-subtle">${staffList.length} staff cached</span>
                                </div>
                                <p class="text-subtle-ink small mb-3" style="font-size:0.75rem;">Tap any staff avatar to unlock with 4–6 digit offline PIN in 0ms.</p>

                                ${staffList.length === 0 ? `
                                    <div class="p-3 text-center border border-secondary border-opacity-25 rounded-3 text-subtle-ink small">
                                        <i class="fa-solid fa-users me-2 opacity-50"></i>No staff cached on this terminal yet. Sign in with password once while online.
                                    </div>
                                ` : `
                                    <div class="terminal-staff-roster-grid d-flex flex-column gap-2 mb-3" style="max-height: 220px; overflow-y: auto;">
                                        ${staffList.map((s) => {
                                            const initials = (s.full_name || 'Staff').split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase() || '').join('');
                                            const roleName = s.role_name || (s.role ? s.role.replace(/_/g, ' ') : 'Staff');
                                            return `
                                                <button type="button" class="btn btn-ghost-minimal w-100 text-start p-2 d-flex align-items-center gap-3 border border-secondary border-opacity-25 rounded-3 staff-quick-switch-btn" data-staff-id="${escapeHtml(s.id)}" style="background: rgba(255, 255, 255, 0.02); transition: background 0.15s ease;">
                                                    <div class="position-relative flex-shrink-0">
                                                        <span class="lobey-operator-avatar d-inline-flex align-items-center justify-content-center rounded-circle" style="width:36px;height:36px;background: rgba(255,255,255,0.08); font-size:0.85rem; font-weight:600; color:#F3F2EE;">
                                                            ${escapeHtml(initials)}
                                                        </span>
                                                        <span class="lobey-presence-dot is-offline is-avatar-badge"></span>
                                                    </div>
                                                    <div class="min-w-0 flex-grow-1">
                                                        <div class="fw-semibold text-white text-truncate small">${escapeHtml(s.full_name)}</div>
                                                        <div class="text-subtle-ink text-truncate text-capitalize" style="font-size:0.72rem;">${escapeHtml(roleName)}</div>
                                                    </div>
                                                    <span class="text-muted-ink small font-mono-subtle flex-shrink-0">
                                                        <i class="fa-solid fa-key me-1 opacity-75"></i>PIN
                                                    </span>
                                                </button>
                                            `;
                                        }).join('')}
                                    </div>
                                `}

                                <details class="lobey-disclosure mt-2">
                                    <summary class="small text-subtle-ink text-center py-1 cursor-pointer">Manual PIN Keypad</summary>
                                    <div class="pt-3">
                                        <form id="pin-unlock-form" novalidate>
                                            <div class="mb-3">
                                                <label for="staff-select" class="lobey-label">Select Staff Profile</label>
                                                <select id="staff-select" class="form-select lobey-input">
                                                    ${staffList.map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.full_name)} (${escapeHtml((s.role_name || s.role || 'staff').replace(/_/g, ' '))})</option>`).join('')}
                                                </select>
                                            </div>
                                            <div class="mb-3">
                                                <label for="pin-input" class="lobey-label">Offline Access PIN</label>
                                                <div class="input-group">
                                                    <input id="pin-input" type="password" inputmode="numeric" maxlength="6" required placeholder="••••"
                                                        class="form-control lobey-input text-center font-mono-subtle fs-5" style="letter-spacing: 0.4em;" />
                                                    <button type="button" class="btn btn-ghost-minimal px-3" data-toggle-secret="#pin-input" aria-label="Show PIN">
                                                        ${renderIcon('eye', { size: 16 })}
                                                    </button>
                                                </div>
                                            </div>
                                            <div class="mb-3">
                                                ${renderPinKeypad('#pin-input')}
                                            </div>
                                            <button type="submit" id="pin-submit-btn" class="btn btn-primary-minimal w-100 py-2 d-inline-flex align-items-center justify-content-center gap-2">
                                                ${renderIcon('unlock', { size: 16 })}<span>Unlock Terminal</span>
                                            </button>
                                        </form>
                                    </div>
                                </details>
                            </div>
                        </div>
                    </div>
                </div>

                <div class="text-center small text-subtle-ink">Powered by Lobey OS</div>
            </div>
        `;

        bindPasswordToggles(root);
        bindPinKeypad(root);
        mountSyncStatusInto('tenant-login-sync-slot', tenant.id);

        root.querySelectorAll('.staff-quick-switch-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                const staffId = btn.getAttribute('data-staff-id');
                openTerminalPinSwitchModal({
                    tenant,
                    staffList,
                    selectedStaffId: staffId,
                    currentOperator: operator,
                    unlockFn: unlockTerminalWithPin,
                    onSwitched: (newOp) => {
                        toast.success('Terminal unlocked', `Welcome back, ${newOp.full_name}.`);
                        window.history.replaceState({}, '', '/');
                        renderTenantShell(tenant);
                    }
                });
            });
        });

        if (operator) {
            loginHeartbeatTicker = setInterval(() => {
                const st = presenceTracker.getState();
                const ts = st.lastHeartbeatAt || lastHbMs;
                document.querySelectorAll('[data-live-heartbeat-ago]').forEach((el) => {
                    el.textContent = formatHeartbeatAgo(ts);
                });
            }, 5000);

            document.getElementById('smart-continue-btn')?.addEventListener('click', () => {
                const prefLanding = operator.profile?.preferences?.default_landing || '/';
                const dest = (operator.role === 'student' || operator.role === 'parent') ? '/' : prefLanding;
                window.history.replaceState({}, '', dest);
                renderTenantShell(tenant);
            });

            document.getElementById('smart-toggle-switch-btn')?.addEventListener('click', () => {
                const wrap = document.getElementById('smart-switch-form-wrap');
                if (wrap) {
                    wrap.classList.toggle('d-none');
                    if (!wrap.classList.contains('d-none')) {
                        wrap.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                    }
                }
            });

            document.getElementById('smart-signout-btn')?.addEventListener('click', async (e) => {
                const btn = e.currentTarget;
                setButtonLoading(btn, true, 'Signing out...');
                presenceTracker.stop();
                await logoutRemoteSession({
                    mode: 'tenant',
                    tenantId: tenant.id,
                    operatorId: operator.id,
                    sessionId: operator.session_id
                });
                await lockTerminal(tenant.id);
                toast.info('Signed out', 'Your session has ended and status is now Offline.');
            });
        }

        document.getElementById('pin-unlock-form')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            const pinInput = document.getElementById('pin-input');
            const btn = document.getElementById('pin-submit-btn');
            clearFieldError(pinInput);
            const staffId = document.getElementById('staff-select').value;
            const pin = pinInput.value.trim();

            if (!/^\d{4,6}$/.test(pin)) {
                setFieldError(pinInput, 'Enter your 4 to 6 digit numeric PIN.');
                return;
            }
            setButtonLoading(btn, true, 'Verifying...');
            try {
                await unlockTerminalWithPin(tenant.id, staffId, pin);
                toast.success('Terminal unlocked', 'Welcome back to your workspace.');
                window.history.replaceState({}, '', '/');
            } catch (err) {
                setFieldError(pinInput, err.message);
                setButtonLoading(btn, false);
            }
        });

        document.getElementById('password-login-form')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            const identEl = document.getElementById('login-ident');
            const passEl = document.getElementById('login-pass-field');
            const btn = document.getElementById('pass-submit-btn');
            clearFieldError(identEl);
            clearFieldError(passEl);

            if (!navigator.onLine) {
                toast.warning('You are offline', 'Switch to Terminal PIN to sign in offline.');
                return;
            }
            if (!identEl.value.trim()) { setFieldError(identEl, 'Enter your email or staff ID.'); return; }
            if (!passEl.value) { setFieldError(passEl, 'Enter your password.'); return; }

            setButtonLoading(btn, true, 'Signing in...');
            try {
                const res = await fetch('/api/v1/auth/login', {
                    method: 'POST',
                    credentials: 'same-origin',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ identifier: identEl.value.trim(), password: passEl.value })
                });
                const result = await res.json();
                if (!res.ok) {
                    setFieldError(passEl, result.error || 'Invalid credentials.');
                    return;
                }

                // First-Login Security: Force permanent password & offline PIN setup on initial login
                if (result.user?.must_change_password) {
                    openFirstLoginPasswordResetModal({
                        tenant,
                        token: result.token,
                        user: result.user,
                        onSuccess: async (updatedUser, refreshedToken) => {
                            const sid = result.session?.session_id || '';
                            localStorage.setItem(`lobey_jwt_${tenant.id}`, refreshedToken);
                            if (sid) setSessionId(tenant.id, updatedUser.id, sid);
                            await db.meta.put({
                                key: `active_operator_${tenant.id}`,
                                value: {
                                    id: updatedUser.id,
                                    tenant_id: tenant.id,
                                    full_name: updatedUser.full_name,
                                    email: updatedUser.email,
                                    code: updatedUser.staff_or_student_code,
                                    role: updatedUser.role,
                                    role_id: updatedUser.role_id || null,
                                    role_name: updatedUser.role_name || null,
                                    permissions: updatedUser.resolved_permissions || {},
                                    permissions_matrix: updatedUser.permissions_matrix || null,
                                    assigned_class_arms: updatedUser.assigned_class_arms || [],
                                    assigned_subjects: updatedUser.assigned_subjects || [],
                                    academic_scopes: updatedUser.academic_scopes || [],
                                    linked_student_ids: updatedUser.linked_student_ids || [],
                                    profile: updatedUser.profile || {},
                                    auth_method: 'password',
                                    session_id: sid,
                                    active_status: 'online',
                                    last_heartbeat_at: result.session?.last_heartbeat_at || Date.now(),
                                    unlocked_at: Date.now()
                                }
                            });
                            if (updatedUser.profile?.preferences?.theme) {
                                applyLobeyTheme(updatedUser.profile.preferences.theme);
                            }
                            broadcastSessionEvent('login', { mode: 'tenant', tenantId: tenant.id, operatorId: updatedUser.id, sessionId: sid });
                            toast.success('Security setup complete', `Welcome to your workspace, ${updatedUser.full_name}.`);
                            const prefLanding = updatedUser.profile?.preferences?.default_landing || '/';
                            window.history.replaceState({}, '', (updatedUser.role === 'student' || updatedUser.role === 'parent') ? '/' : prefLanding);
                            renderTenantShell(tenant);
                        }
                    });
                    return;
                }

                const sid = result.session?.session_id || '';
                localStorage.setItem(`lobey_jwt_${tenant.id}`, result.token);
                if (sid) setSessionId(tenant.id, result.user.id, sid);
                await db.meta.put({
                    key: `active_operator_${tenant.id}`,
                    value: {
                        id: result.user.id,
                        tenant_id: tenant.id,
                        full_name: result.user.full_name,
                        email: result.user.email,
                        code: result.user.staff_or_student_code,
                        role: result.user.role,
                        role_id: result.user.role_id || null,
                        role_name: result.user.role_name || null,
                        permissions: result.user.resolved_permissions || {},
                        permissions_matrix: result.user.permissions_matrix || null,
                        assigned_class_arms: result.user.assigned_class_arms || [],
                        assigned_subjects: result.user.assigned_subjects || [],
                        academic_scopes: result.user.academic_scopes || [],
                        linked_student_ids: result.user.linked_student_ids || [],
                        profile: result.user.profile || {},
                        auth_method: 'password',
                        session_id: sid,
                        active_status: 'online',
                        last_heartbeat_at: result.session?.last_heartbeat_at || Date.now(),
                        unlocked_at: Date.now()
                    }
                });
                if (result.user.profile?.preferences?.theme) {
                    applyLobeyTheme(result.user.profile.preferences.theme);
                }
                broadcastSessionEvent('login', { mode: 'tenant', tenantId: tenant.id, operatorId: result.user.id, sessionId: sid });
                toast.success('Signed in', `Welcome, ${result.user.full_name}.`);
                const prefLanding = result.user.profile?.preferences?.default_landing || '/';
                window.history.replaceState({}, '', (result.user.role === 'student' || result.user.role === 'parent') ? '/' : prefLanding);
                renderTenantShell(tenant);
            } catch {
                toast.error('Sign in failed', 'Could not reach server. Try again.');
            } finally {
                setButtonLoading(btn, false);
            }
        });
        return;
    }

    // Start live heartbeat & active status tracking for authenticated workspace / portal session
    startTenantPresence(operator);

    // Dedicated Mobile-First Student & Parent Self-Service Portal
    if (operator.role === 'student' || operator.role === 'parent') {
        mountedShellKey = null;
        document.body.classList.remove('os-authenticated-shell');
        const handlePortalSignOut = async () => {
            presenceTracker.stop();
            await logoutRemoteSession({
                mode: 'tenant',
                tenantId: tenant.id,
                operatorId: operator.id,
                sessionId: operator.session_id
            });
            await lockTerminal(tenant.id);
            navigateTo('/login');
        };
        const installedSet = new Set((tenant.modules || []).map((m) => (typeof m === 'string' ? m : m.module_slug)));
        const reqPortalSlug = operator.role === 'parent' ? 'parent_portal' : 'student_portal';
        if (!installedSet.has(reqPortalSlug)) {
            root.innerHTML = `
                <div class="min-vh-100 d-flex align-items-center justify-content-center p-4" style="background: var(--bg-canvas);">
                    <div class="surface-card p-5 text-center" style="max-width: 480px;">
                        <div class="lobey-empty-icon mb-3">${renderIcon('lock', { size: 22 })}</div>
                        <h1 class="font-editorial h3 text-white mb-2">${operator.role === 'parent' ? 'Parent Portal Unavailable' : 'Student Portal Unavailable'}</h1>
                        <p class="small text-muted-ink mb-4">
                            ${escapeHtml(tenant.school_name)} has not activated the <strong class="text-white">${operator.role === 'parent' ? 'Parent Portal' : 'Student Dashboard & Portal'}</strong> app yet. Please contact your school administrator.
                        </p>
                        <button type="button" id="portal-disabled-signout" class="btn btn-primary-minimal btn-sm px-4 py-2">Sign Out</button>
                    </div>
                </div>
            `;
            document.getElementById('portal-disabled-signout')?.addEventListener('click', handlePortalSignOut);
            return;
        }
        await renderStudentParentPortal(root, {
            tenant,
            operator,
            onSignOut: handlePortalSignOut,
            onOpenCbt: (studentRec) => {
                root.innerHTML = `<div class="container py-4" style="max-width:960px;" id="portal-cbt-host">${renderCbtSkeleton()}</div>`;
                renderCbtApp(document.getElementById('portal-cbt-host'), {
                    tenant,
                    operator,
                    lockedStudent: studentRec,
                    onExit: () => renderTenantShell(tenant)
                });
            },
            onOpenProfile: () => {
                root.innerHTML = `<div class="container py-4" style="max-width:960px;" id="portal-profile-host">${renderProfileConfigSkeleton()}</div>`;
                renderProfileConfigPage(document.getElementById('portal-profile-host'), {
                    tenant,
                    operator,
                    onProfileUpdated: () => {},
                    onBack: () => renderTenantShell(tenant)
                });
            }
        });
        return;
    }

    // Mandatory Verified School Onboarding Gate — Forces Core Module setup as soon as verified
    if (await isMandatoryOnboardingRequired(tenant)) {
        mountedShellKey = null;
        document.body.classList.remove('os-authenticated-shell');
        if (path !== '/onboarding') {
            window.history.replaceState({}, '', '/onboarding');
        }
        root.innerHTML = renderMandatoryOnboardingSkeleton();
        await mountMandatorySchoolOnboarding({
            root,
            tenant,
            operator,
            onCompleted: () => {
                cachedTenant = tenant;
                mountedShellKey = null;
                window.history.replaceState({}, '', '/');
                renderTenantShell(tenant);
            },
            onLockTerminal: async () => {
                presenceTracker.stop();
                await logoutRemoteSession({
                    mode: 'tenant',
                    tenantId: tenant.id,
                    operatorId: operator.id,
                    sessionId: operator.session_id
                });
                await lockTerminal(tenant.id);
                mountedShellKey = null;
                activeSysNav?.destroy();
                activeSysNav = null;
                navigateTo('/login');
            }
        });
        return;
    }
    if (path === '/onboarding') {
        window.history.replaceState({}, '', '/');
    }

    // Authenticated Tenant App-Centric Operating System Shell
    // Desktop: Top OS Bar + Full Viewport + Floating Quick-Switch Dock + System Navigator (Ctrl+K)
    // Mobile (<768px): Compact Top Bar + Edge-to-Edge Labeled Bottom Tab Bar + Slide-Up System Navigator
    document.body.classList.add('os-authenticated-shell');
    const effectivePath = (path === '/' && urlParams.get('tab') === 'bursary') ? '/bursary' : path;
    liveEffectivePath = effectivePath;
    const isHomeLauncher = effectivePath === '/';
    const resolvedBaseDomain = tenant.base_domain || window.location.hostname.replace(/^[^.]+\./, '') || 'lobey.local';
    const { schoolApps, systemApps, allApps } = buildInstalledAppRoster(tenant, operator);

    const routeLabels = {
        '/': 'All Apps',
        '/overview': 'Executive Analytics',
        '/directory': 'Students & Directory',
        '/academics': 'Academics & Gradebook',
        '/report-cards': 'Report Cards & Broadsheets',
        '/cbt': 'CBT & Offline Exams',
        '/teacher-portal': 'Teacher Portal & Dashboard',
        '/portal': 'Student & Parent Portal',
        '/result-checker': 'Result PIN Checker',
        '/sections': 'Sections & Promotions',
        '/bursary': 'Bursary & Fee Ledger',
        '/checkout': 'Fee Checkout & Payments',
        '/users': 'User Configuration Suite',
        '/staff': 'User Configuration Suite',
        '/profile': 'Profile Setup',
        '/data-tools': 'Data & Sync Inspector',
        '/marketplace': 'App Store',
        '/terminals': 'Shared Terminals',
        '/settings': 'System & Studio',
        '/workflows': 'Workflow Studio',
        '/support': 'Support Desk'
    };
    const activeAppTitle = routeLabels[effectivePath] || 'Workspace';
    const brandLogo = tenant.document_branding?.logo_data_url || '';
    const schoolInitial = (tenant.school_name || 'L').trim().charAt(0).toUpperCase();
    const operatorInitials = (operator.full_name || 'AD')
        .split(/\s+/)
        .slice(0, 2)
        .map((p) => p[0]?.toUpperCase() || '')
        .join('');

    const dockSchoolApps = schoolApps.filter((a) => a.dock);
    const dockSystemApps = systemApps.filter((a) => a.dock);

    // Build 5 balanced mobile bottom tabs tailored to the operator's installed apps
    const hasBursary = schoolApps.some((a) => a.id === 'bursary');
    const hasAcademics = schoolApps.some((a) => a.id === 'academics');
    const hasAppStore = systemApps.some((a) => a.id === 'appstore');
    const mobileTab3 = hasBursary
        ? { href: '/bursary', label: 'Fees', icon: 'bursary' }
        : { href: '/directory', label: 'Students', icon: 'directory' };
    const mobileTab4 = hasAppStore
        ? { href: '/marketplace', label: 'Store', icon: 'appstore' }
        : (hasAcademics
            ? { href: '/report-cards', label: 'Reports', icon: 'report-cards' }
            : { href: '/checkout', label: 'Pay', icon: 'checkout' });

    const handleLockOperator = async () => {
        sessionStorage.removeItem('lobey_support_token');
        sessionStorage.removeItem('lobey_support_control_mode');
        presenceTracker.stop();
        await logoutRemoteSession({
            mode: 'tenant',
            tenantId: tenant.id,
            operatorId: operator.id,
            sessionId: operator.session_id
        });
        await lockTerminal(tenant.id);
        mountedShellKey = null;
        document.body.classList.remove('os-authenticated-shell');
        activeSysNav?.destroy();
        activeSysNav = null;
        toast.show({ title: 'Signed out & locked', message: 'Your active status is now Offline. Select a profile or sign in.', variant: 'info' });
        navigateTo('/login');
    };

    const handleQuickSwitchPin = async (triggerEl = null) => {
        const latestStaff = await getTerminalStaffList(tenant.id);
        if (!latestStaff || latestStaff.length === 0) {
            await handleLockOperator();
            return;
        }
        openTerminalPinSwitchModal({
            tenant,
            staffList: latestStaff,
            currentOperator: operator,
            trigger: triggerEl,
            unlockFn: unlockTerminalWithPin,
            onSwitched: (nextOp) => {
                mountedShellKey = null;
                toast.success('Profile switched', `Now operating as ${nextOp.full_name}.`);
            }
        });
    };

    const launchTour = () => startLobeyOsTour({ tenant, operator, apps: allApps, navigateTo });
    const launchPageTour = () => startPageTour({ route: liveEffectivePath, tenant, operator, navigateTo });
    liveLaunchPageTour = launchPageTour;
    notificationService.init({ tenant, operator, navigateTo });

    if (!activeSysNav) {
        activeSysNav = new SystemNavigator({
            tenant,
            operator,
            apps: allApps,
            activePath: effectivePath,
            onNavigate: (href) => navigateTo(href),
            onLockTerminal: handleLockOperator,
            onQuickSwitchPin: () => handleQuickSwitchPin(),
            onStartTour: launchTour,
            onStartPageTour: () => liveLaunchPageTour?.(),
            onOpenNotifications: () => notificationService.openCenter(),
            onToggleFullscreen: () => toggleFullscreen()
        });
    } else {
        activeSysNav.updateContext({
            tenant,
            operator,
            apps: allApps,
            activePath: effectivePath,
            onStartPageTour: () => liveLaunchPageTour?.()
        });
    }

    const shellKey = `${tenant.id}:${operator.id}`;
    const shellAlreadyMounted = mountedShellKey === shellKey && Boolean(document.getElementById('workspace-main'));

    if (!shellAlreadyMounted) {
        mountedShellKey = shellKey;
        const sidebarCollapsed = localStorage.getItem('lobey-sidebar-collapsed') === '1';
        const dockPrefs = getDockPreferences();
        applyWorkspaceNavLayout(dockPrefs);
        const isAdminRole = ['school_owner', 'principal'].includes(operator.role);

        // Tenant-Side Trigger: Check latest changelog and display celebratory modal if new
        checkAndShowWhatsNew(tenant, operator);

        root.innerHTML = `
            <a href="#workspace-main" class="skip-link">Skip to content</a>
            <div class="os-shell">
                <!-- Persistent Top OS Bar (Calm, decluttered with structured Menus & Submenus) -->
                <header class="os-topbar no-print">
                    <div class="d-flex align-items-center gap-2 gap-md-3 min-w-0">
                        <button type="button" id="os-sidebar-toggle" class="lobey-icon-btn" data-tooltip="Toggle Sidebar" data-tooltip-pos="bottom" aria-label="Toggle sidebar navigation">
                            ${renderIcon('menu', { size: 18 })}
                        </button>

                        <a href="/" data-spa-link class="d-flex align-items-center gap-2 text-decoration-none min-w-0" data-tooltip="Home Dashboard" data-tooltip-pos="bottom" aria-label="Home Dashboard">
                            <div class="lobey-brand-monogram flex-shrink-0" style="width:30px;height:30px;font-size:1rem;">
                                ${brandLogo
                                    ? `<img src="${escapeHtml(brandLogo)}" alt="${escapeHtml(tenant.school_name)}" width="26" height="26" style="width:26px;height:26px;object-fit:contain;" />`
                                    : escapeHtml(schoolInitial)}
                            </div>
                            <span class="fw-semibold text-white text-truncate d-none d-xl-inline" style="font-size:0.9rem; max-width: 170px;">${escapeHtml(tenant.school_name)}</span>
                        </a>

                        <!-- Top OS Menu Bar: Apps, Navigate, Workspace (Desktop ≥ 992px) -->
                        <nav class="os-menubar d-none d-lg-flex align-items-center" role="menubar" aria-label="Lobey OS Top Menu Bar">
                            <button type="button" id="os-menu-apps-btn" class="os-menubar-btn" role="menuitem" aria-haspopup="menu" aria-expanded="false" data-tooltip="Installed apps &amp; direct sub-views" data-tooltip-pos="bottom">
                                <span class="os-menubar-label">Apps</span>
                                <span class="os-menubar-caret"><i class="fa-solid fa-chevron-down" aria-hidden="true"></i></span>
                            </button>
                            <button type="button" id="os-menu-nav-btn" class="os-menubar-btn" role="menuitem" aria-haspopup="menu" aria-expanded="false" data-tooltip="Direct views &amp; breadcrumbs" data-tooltip-pos="bottom">
                                <span class="os-menubar-label">Navigate</span>
                                <span class="os-menubar-caret"><i class="fa-solid fa-chevron-down" aria-hidden="true"></i></span>
                            </button>
                            <button type="button" id="os-menu-workspace-btn" class="os-menubar-btn" role="menuitem" aria-haspopup="menu" aria-expanded="false" data-tooltip="Operational tools &amp; exports" data-tooltip-pos="bottom">
                                <span class="os-menubar-label">Workspace</span>
                                <span class="os-menubar-caret"><i class="fa-solid fa-chevron-down" aria-hidden="true"></i></span>
                            </button>
                        </nav>

                        <span id="os-topbar-mobile-title" class="small fw-semibold text-white text-truncate d-inline d-lg-none" style="max-width: 42vw;">${escapeHtml(isHomeLauncher ? 'Home' : activeAppTitle)}</span>
                        <span id="os-topbar-sep" class="text-subtle-ink small d-none ${isHomeLauncher ? '' : 'd-lg-inline'}">/</span>
                        <span id="os-topbar-title" class="small fw-semibold text-white text-truncate d-none ${isHomeLauncher ? '' : 'd-lg-inline'}">${escapeHtml(activeAppTitle)}</span>
                    </div>

                    <div class="d-flex align-items-center gap-1 gap-sm-2 flex-shrink-0">
                        <button type="button" id="os-sysnav-trigger" class="os-nav-trigger" data-tooltip="Search & Command Palette" data-tooltip-kbd="Ctrl K" data-tooltip-pos="bottom" aria-label="Open System Navigator">
                            ${renderIcon('search', { size: 15 })}
                            <span class="d-none d-md-inline">Search</span>
                            <span class="sys-nav-kbd d-none d-lg-inline">Ctrl K</span>
                        </button>

                        <!-- High-density items: Show directly on wide XL viewports -->
                        <div id="ai-token-slot" class="d-none d-xl-inline-flex"></div>
                        <div id="tenant-sync-slot" class="d-none d-xl-inline-flex" data-tooltip="View Sync Queue & Connectivity" data-tooltip-pos="bottom"></div>

                        <button type="button" id="os-notif-btn" class="lobey-icon-btn os-notif-btn" data-tooltip="Notifications" data-tooltip-pos="bottom" aria-label="Notifications">
                            ${renderIcon('bell', { size: 17 })}
                            <span class="os-notif-badge d-none" data-notif-badge></span>
                        </button>

                        <!-- Mobile Workspace Tools Trigger (< 992px) -->
                        <button type="button" id="os-mobile-tools-btn" class="lobey-icon-btn d-inline-flex d-lg-none" data-tooltip="Workspace Tools" data-tooltip-pos="bottom" aria-label="Workspace tools" aria-haspopup="menu" aria-expanded="false">
                            <i class="fa-solid fa-ellipsis-vertical" aria-hidden="true"></i>
                        </button>

                        <div class="ps-1 ps-sm-2 border-start border-secondary border-opacity-25">
                            <button type="button" id="os-account-menu-btn" class="os-account-pill os-menubar-btn" data-tooltip="Operator Profile &amp; Terminal Session" data-tooltip-pos="bottom" aria-haspopup="menu" aria-expanded="false" aria-label="Account, status, theme & terminal menu">
                                <span class="os-avatar-presence-wrap flex-shrink-0">
                                    <span class="lobey-operator-avatar overflow-hidden" style="width:26px;height:26px;font-size:0.68rem;">
                                        ${operator.profile?.avatar_data_url
                                            ? `<img src="${escapeHtml(operator.profile.avatar_data_url)}" alt="${escapeHtml(operator.full_name)}" width="26" height="26" style="width:26px;height:26px;object-fit:cover;" />`
                                            : escapeHtml(operatorInitials)}
                                    </span>
                                    <span class="lobey-presence-dot ${(PRESENCE_META[presenceTracker.getState().activeStatus] || PRESENCE_META.online).dotClass} is-avatar-badge-sm" data-live-presence-dot data-dot-extra="is-avatar-badge-sm"></span>
                                </span>
                                <span class="d-none d-md-inline small fw-medium text-white text-truncate" style="max-width: 90px;">${escapeHtml(operator.full_name.split(' ')[0])}</span>
                                <span class="os-menubar-caret"><i class="fa-solid fa-chevron-down text-subtle-ink" style="font-size:0.65rem;" aria-hidden="true"></i></span>
                            </button>
                        </div>
                    </div>
                </header>

                <!-- Collapsible Sidebar + Active App Viewport Frame -->
                <div class="os-body-frame">
                    <div class="os-sidebar-backdrop no-print" id="os-sidebar-backdrop"></div>

                    <aside class="os-sidebar no-print ${sidebarCollapsed ? 'collapsed' : ''}" id="os-sidebar" aria-label="Workspace sidebar">
                        <div class="os-sb-mobile-head d-flex d-lg-none align-items-center justify-content-between gap-2">
                            <div class="d-flex align-items-center gap-2 min-w-0">
                                <div class="lobey-brand-monogram flex-shrink-0" style="width:30px;height:30px;font-size:0.95rem;">
                                    ${brandLogo
                                        ? `<img src="${escapeHtml(brandLogo)}" alt="" width="24" height="24" style="width:24px;height:24px;object-fit:contain;" />`
                                        : escapeHtml(schoolInitial)}
                                </div>
                                <div class="min-w-0">
                                    <div class="small fw-semibold text-white text-truncate">${escapeHtml(tenant.school_name)}</div>
                                    <div class="text-subtle-ink text-truncate" style="font-size:0.7rem;">${escapeHtml(operator.full_name)}</div>
                                </div>
                            </div>
                            <button type="button" id="os-sidebar-close-btn" class="lobey-icon-btn" aria-label="Close navigation menu">
                                ${renderIcon('x', { size: 17 })}
                            </button>
                        </div>
                        <nav class="os-sb-nav" id="os-sb-nav">
                            <div class="os-sb-group-label">Launcher</div>
                            <a href="/" data-spa-link data-nav-route="/" class="os-sb-link ${isHomeLauncher ? 'active' : ''}" data-tooltip="All Apps Home" data-tooltip-pos="right">
                                <span class="os-sb-icon">${renderIcon('app-launcher', { size: 17 })}</span>
                                <span class="os-sb-text">All Apps</span>
                            </a>

                            <div class="os-sb-group-label">School Apps</div>
                            ${schoolApps.map((app) => {
                                const baseHref = app.href.split('?')[0];
                                const isActive = effectivePath === baseHref;
                                return `
                                    <a href="${escapeHtml(app.href)}" data-spa-link data-nav-route="${escapeHtml(baseHref)}" class="os-sb-link ${isActive ? 'active' : ''}" data-tooltip="${escapeHtml(app.name)}" data-tooltip-pos="right">
                                        <span class="os-sb-icon">${renderIcon(app.icon, { size: 17 })}</span>
                                        <span class="os-sb-text text-truncate flex-grow-1">${escapeHtml(app.name)}</span>
                                        ${app.badge ? `<span class="os-sb-badge section-badge-code">${escapeHtml(app.badge)}</span>` : ''}
                                    </a>
                                `;
                            }).join('')}

                            ${systemApps.length > 0 ? `
                                <div class="os-sb-group-label">System &amp; Studio</div>
                                ${systemApps.map((app) => {
                                    const baseHref = app.href.split('?')[0];
                                    const isActive = effectivePath === baseHref && (!app.href.includes('?') || window.location.search === `?${app.href.split('?')[1]}`);
                                    return `
                                        <a href="${escapeHtml(app.href)}" data-spa-link data-nav-route="${escapeHtml(app.href)}" class="os-sb-link ${isActive ? 'active' : ''}" data-tooltip="${escapeHtml(app.name)}" data-tooltip-pos="right">
                                            <span class="os-sb-icon">${renderIcon(app.icon, { size: 17 })}</span>
                                            <span class="os-sb-text text-truncate flex-grow-1">${escapeHtml(app.name)}</span>
                                        </a>
                                    `;
                                }).join('')}
                            ` : ''}
                        </nav>

                        <div class="os-sb-footer">
                            <button type="button" id="os-sidebar-collapse-btn" class="os-sb-link w-100 border-0 bg-transparent d-none d-lg-flex" data-tooltip="${sidebarCollapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}" data-tooltip-pos="right">
                                <span class="os-sb-icon" id="os-sidebar-collapse-icon">${renderIcon(sidebarCollapsed ? 'sidebar-expand' : 'sidebar-collapse', { size: 17 })}</span>
                                <span class="os-sb-text">Collapse Sidebar</span>
                            </button>
                            <button type="button" id="os-sidebar-tour-btn" class="os-sb-link w-100 border-0 bg-transparent" data-tooltip="Guided Tour" data-tooltip-pos="right">
                                <span class="os-sb-icon">${renderIcon('help-circle', { size: 17 })}</span>
                                <span class="os-sb-text">Take a Tour</span>
                            </button>
                        </div>
                    </aside>

                    <!-- Active App Full-Height Viewport -->
                    <main id="workspace-main" class="os-viewport"></main>
                </div>

                <!-- Desktop Floating Quick-Switch App Dock (>= 992px, customizable) -->
                <nav class="os-dock-wrap no-print" aria-label="Quick-switch app dock">
                    <div class="os-dock" id="os-workspace-dock"></div>
                </nav>

                <!-- Mobile Bottom Navigation Bar (< 768px) — Plain-English Labels -->
                <nav class="os-mobile-tabbar no-print" aria-label="Mobile navigation">
                    <a href="/" data-spa-link data-nav-route="/" class="os-mobile-tab ${isHomeLauncher ? 'active' : ''}">
                        ${renderIcon('home', { size: 19 })}
                        <span>Home</span>
                    </a>
                    <a href="${hasAcademics ? '/academics' : '/overview'}" data-spa-link data-nav-route="${hasAcademics ? '/academics' : '/overview'}" class="os-mobile-tab ${effectivePath === (hasAcademics ? '/academics' : '/overview') ? 'active' : ''}">
                        ${renderIcon(hasAcademics ? 'academics' : 'analytics', { size: 19 })}
                        <span>${hasAcademics ? 'Grades' : 'Overview'}</span>
                    </a>
                    <a href="${mobileTab3.href}" data-spa-link data-nav-route="${mobileTab3.href}" class="os-mobile-tab ${effectivePath === mobileTab3.href ? 'active' : ''}">
                        ${renderIcon(mobileTab3.icon, { size: 19 })}
                        <span>${mobileTab3.label}</span>
                    </a>
                    <a href="${mobileTab4.href}" data-spa-link data-nav-route="${mobileTab4.href}" class="os-mobile-tab ${effectivePath === mobileTab4.href ? 'active' : ''}">
                        ${renderIcon(mobileTab4.icon, { size: 19 })}
                        <span>${mobileTab4.label}</span>
                    </a>
                    <button type="button" id="os-mobile-nav-btn" class="os-mobile-tab">
                        ${renderIcon('search', { size: 19 })}
                        <span>Search</span>
                    </button>
                </nav>
            </div>
        `;

        bindGlobalLinksAndLegals();
        mountSyncStatusInto('tenant-sync-slot', tenant.id);
        mountTokenBadge(document.getElementById('ai-token-slot'), { tenant, operator });
        initTokenCallbackHandler({ tenant, operator });

        // Collapsible Sidebar behavior (desktop rail toggle + mobile drawer)
        const osSidebar = document.getElementById('os-sidebar');
        const osBackdrop = document.getElementById('os-sidebar-backdrop');
        const closeMobileSidebar = () => {
            osSidebar?.classList.remove('mobile-open');
            osBackdrop?.classList.remove('open');
        };
        const toggleSidebar = () => {
            if (window.innerWidth < 992) {
                const open = !osSidebar?.classList.contains('mobile-open');
                osSidebar?.classList.toggle('mobile-open', open);
                osBackdrop?.classList.toggle('open', open);
            } else {
                const collapsed = !osSidebar?.classList.contains('collapsed');
                osSidebar?.classList.toggle('collapsed', collapsed);
                localStorage.setItem('lobey-sidebar-collapsed', collapsed ? '1' : '0');
                const cBtn = document.getElementById('os-sidebar-collapse-btn');
                const iconSlot = document.getElementById('os-sidebar-collapse-icon');
                if (iconSlot) iconSlot.innerHTML = renderIcon(collapsed ? 'sidebar-expand' : 'sidebar-collapse', { size: 17 });
                if (cBtn) cBtn.setAttribute('data-tooltip', collapsed ? 'Expand Sidebar' : 'Collapse Sidebar');
            }
        };
        document.getElementById('os-sidebar-toggle')?.addEventListener('click', toggleSidebar);
        document.getElementById('os-sidebar-close-btn')?.addEventListener('click', closeMobileSidebar);
        document.getElementById('os-sidebar-collapse-btn')?.addEventListener('click', toggleSidebar);
        osBackdrop?.addEventListener('click', closeMobileSidebar);
        osSidebar?.addEventListener('click', (e) => {
            if (e.target.closest('[data-spa-link]')) closeMobileSidebar();
        });

        const triggerAppsOverlay = () => {
            const roster = buildInstalledAppRoster(tenant, operator);
            openAppLauncherOverlay({
                tenant,
                schoolApps: roster.schoolApps,
                systemApps: roster.systemApps,
                activePath: window.location.pathname,
                onNavigate: (href) => navigateTo(href),
                onOpenNavigator: () => activeSysNav?.open()
            });
        };

        const openDockSettings = () => {
            const r = buildInstalledAppRoster(tenant, operator);
            openDockCustomizer({ schoolApps: r.schoolApps, systemApps: r.systemApps });
        };

        const renderLiveDock = () => {
            const dockEl = document.getElementById('os-workspace-dock') || document.querySelector('.os-dock');
            if (!dockEl) return;
            const prefs = getDockPreferences();
            applyWorkspaceNavLayout(prefs);
            const r = buildInstalledAppRoster(tenant, operator);
            const { dockSchoolApps: dSchool, dockSystemApps: dSys, orderedPinned, isCustomOrder } = resolvePinnedDockApps(r.schoolApps, r.systemApps, prefs);
            const curPath = window.location.pathname || '/';
            const homeNow = curPath === '/' || curPath === '/index.html';
            const hasLeftActions = prefs.showLauncherBtn || prefs.showSearchBtn;
            const renderDockAppLink = (app) => {
                const baseHref = app.href.split('?')[0];
                const active = curPath === baseHref;
                return `<a href="${escapeHtml(app.href)}" data-spa-link data-nav-route="${escapeHtml(baseHref)}" class="os-dock-item ${active ? 'active' : ''}" data-tooltip="${escapeHtml(app.name)}" data-tooltip-pos="top" aria-label="${escapeHtml(app.name)}">${renderIcon(app.icon, { size: 20 })}</a>`;
            };

            dockEl.innerHTML = `
                ${prefs.showLauncherBtn ? `
                    <button type="button" id="os-dock-apps-btn" class="os-dock-item ${homeNow ? 'active' : ''}" data-tooltip="All Apps Overlay" data-tooltip-pos="top" aria-label="All Apps Overlay">
                        ${renderIcon('app-launcher', { size: 20 })}
                    </button>
                ` : ''}
                ${prefs.showSearchBtn ? `
                    <button type="button" id="os-dock-nav-btn" class="os-dock-item" data-tooltip="System Navigator" data-tooltip-kbd="Ctrl K" data-tooltip-pos="top" aria-label="System Navigator">
                        ${renderIcon('compass', { size: 20 })}
                    </button>
                ` : ''}
                ${hasLeftActions && orderedPinned.length > 0 ? '<span class="os-dock-divider" aria-hidden="true"></span>' : ''}
                ${isCustomOrder
                    ? orderedPinned.map(renderDockAppLink).join('')
                    : `${dSchool.map(renderDockAppLink).join('')}${dSys.length > 0 ? `<span class="os-dock-divider" aria-hidden="true"></span>${dSys.map(renderDockAppLink).join('')}` : ''}`}
                ${renderDockStatusTrayMarkup(prefs)}
            `;
            dockEl.scrollLeft = 0;
            document.getElementById('os-dock-apps-btn')?.addEventListener('click', triggerAppsOverlay);
            document.getElementById('os-dock-nav-btn')?.addEventListener('click', () => activeSysNav?.open());
            mountDockStatusTray(dockEl, { onCustomize: openDockSettings });
            bindGlobalLinksAndLegals();
        };

        if (window.__lobeyDockPrefListener) {
            window.removeEventListener('lobey:dock-prefs-changed', window.__lobeyDockPrefListener);
        }
        window.__lobeyDockPrefListener = () => renderLiveDock();
        window.addEventListener('lobey:dock-prefs-changed', window.__lobeyDockPrefListener);

        document.getElementById('os-sysnav-trigger')?.addEventListener('click', () => activeSysNav?.open());
        document.getElementById('os-apps-overlay-btn')?.addEventListener('click', triggerAppsOverlay);
        document.getElementById('os-mobile-nav-btn')?.addEventListener('click', () => activeSysNav?.open());
        renderLiveDock();

        // Topbar Unified Tools, Quick Actions & Submenus
        const openToolsMenu = (triggerEl) => {
            openMenu({
                trigger: triggerEl,
                width: 272,
                items: [
                    { type: 'label', label: 'Quick Create' },
                    {
                        label: 'Enroll Student',
                        subtitle: 'Student Directory & Admissions',
                        icon: 'user-plus',
                        onSelect: () => navigateTo('/directory')
                    },
                    ...(hasAcademics ? [{
                        label: 'Scores & Attendance',
                        subtitle: 'Continuous assessments & grading',
                        icon: 'academics',
                        onSelect: () => navigateTo('/academics')
                    }] : []),
                    ...(hasBursary ? [{
                        label: 'Collect Fee Receipt',
                        subtitle: 'Online Paystack & offline bursary',
                        icon: 'checkout',
                        onSelect: () => navigateTo('/checkout')
                    }] : []),
                    ...(isAdminRole ? [{
                        label: 'Class Arms & Sections',
                        subtitle: 'Manage arms & student promotions',
                        icon: 'sections',
                        onSelect: () => navigateTo('/sections')
                    }] : []),
                    { type: 'divider' },
                    { type: 'label', label: 'Platform & Copilot Tools' },
                    {
                        label: 'Platform AI Tokens',
                        subtitle: 'Company Paystack quota top-up',
                        icon: 'sparkles',
                        submenu: [
                            { type: 'label', label: 'AI Token Quota' },
                            {
                                label: 'Buy Tokens (Company Paystack)',
                                subtitle: 'Top up quota with card or transfer',
                                icon: 'checkout',
                                onSelect: () => showPurchaseModal({ tenant, operator })
                            },
                            {
                                label: 'AI Config Assistant',
                                subtitle: 'Natural-language workspace setup',
                                icon: 'sparkles',
                                onSelect: () => navigateTo('/settings?tab=ai_config')
                            }
                        ]
                    },
                    {
                        label: 'Offline Sync & Telemetry',
                        subtitle: 'Cloud sync controls & backups',
                        icon: 'refresh',
                        submenu: [
                            { type: 'label', label: 'Cloud Synchronization' },
                            {
                                label: 'Force Cloud Sync Now',
                                subtitle: 'Flush pending local mutations',
                                icon: 'refresh',
                                onSelect: () => {
                                    window.dispatchEvent(new CustomEvent('lobey:trigger-sync'));
                                    toast.info('Sync Triggered', 'Initiating immediate cloud synchronization…');
                                }
                            },
                            {
                                label: 'Export Offline Database Backup',
                                subtitle: 'Download encrypted snapshot',
                                icon: 'download',
                                onSelect: () => navigateTo('/settings?tab=general')
                            }
                        ]
                    },
                    {
                        label: 'Workspace View Controls',
                        subtitle: 'Apps launcher, fullscreen & store',
                        icon: 'app-launcher',
                        submenu: [
                            { type: 'label', label: 'Workspace View' },
                            {
                                label: 'All Apps Launcher',
                                subtitle: 'Full workspace app roster',
                                icon: 'app-launcher',
                                onSelect: triggerAppsOverlay
                            },
                            {
                                label: 'Toggle Fullscreen Mode',
                                subtitle: document.fullscreenElement ? 'Exit fullscreen' : 'Enter immersive view',
                                icon: 'expand',
                                onSelect: () => {
                                    if (!document.fullscreenElement) {
                                        document.documentElement.requestFullscreen?.().catch(() => null);
                                    } else {
                                        document.exitFullscreen?.().catch(() => null);
                                    }
                                }
                            },
                            {
                                label: 'System Navigator (Search)',
                                subtitle: 'Ctrl+K quick command palette',
                                icon: 'search',
                                onSelect: () => activeSysNav?.open()
                            },
                            {
                                label: 'Current Page Guide',
                                subtitle: 'Tour icon controls and page actions',
                                icon: 'help-circle',
                                onSelect: () => liveLaunchPageTour?.()
                            },
                            {
                                label: 'Interactive App Tour',
                                subtitle: 'Full walkthrough of all Lobey OS workspaces',
                                icon: 'compass',
                                onSelect: launchTour
                            },
                            ...(isAdminRole ? [{
                                label: 'App Store & Marketplace',
                                subtitle: 'Install workspace modules',
                                icon: 'appstore',
                                onSelect: () => navigateTo('/marketplace')
                            }] : [])
                        ]
                    },
                    { type: 'divider' },
                    {
                        label: 'Contact Lobey Operations',
                        subtitle: 'Open Support Relay ticket',
                        icon: 'help-circle',
                        onSelect: () => navigateTo('/support')
                    }
                ]
            });
        };

        // ── Tools / quick-create triggers (both open the Workspace menu)
        document.getElementById('os-tools-menu-btn')?.addEventListener('click', (e) => openToolsMenu(e.currentTarget));
        document.getElementById('os-quick-create-btn')?.addEventListener('click', (e) => openToolsMenu(e.currentTarget));

        // ── Top OS Menu Bar ────────────────────────────────────────────────────────────────
        // Apps Menu: grouped by Academics & Records, Bursary & Payments, Configuration & Store
        document.getElementById('os-menu-apps-btn')?.addEventListener('click', (e) => {
            const curPath = liveEffectivePath;
            const curRoster = buildInstalledAppRoster(tenant, operator);
            openMenu({
                trigger: e.currentTarget,
                align: 'left',
                width: 288,
                items: [
                    { type: 'label', label: 'Academics & Records' },
                    ...(hasAcademics ? [{
                        label: 'Academics',
                        subtitle: 'Scores, attendance & report cards',
                        icon: 'academics',
                        submenu: [
                            { type: 'label', label: 'Academic Views' },
                            { label: 'Student Directory', icon: 'students', active: curPath === '/directory', onSelect: () => navigateTo('/directory') },
                            { label: 'Assessment Score Grid', icon: 'table', active: curPath === '/academics' && window.location.search.includes('tab=assessments'), onSelect: () => navigateTo('/academics?tab=assessments') },
                            { label: 'Attendance Roll-Call', icon: 'clipboard-check', active: curPath === '/academics' && window.location.search.includes('tab=attendance'), onSelect: () => navigateTo('/academics?tab=attendance') },
                            { label: 'Report Cards', icon: 'report-cards', active: curPath === '/report-cards', onSelect: () => navigateTo('/report-cards') },
                            { type: 'divider' },
                            { label: 'Class Arms & Subjects', icon: 'layers', onSelect: () => navigateTo('/academics?tab=classes') },
                            { label: 'Class Sections', icon: 'sections', onSelect: () => navigateTo('/sections') },
                        ]
                    }] : [
                        { label: 'Student Directory', icon: 'students', active: curPath === '/directory', onSelect: () => navigateTo('/directory') }
                    ]),
                    ...(hasBursary ? [{
                        label: 'Bursary & Finance',
                        subtitle: 'Fee ledgers, receipts & invoices',
                        icon: 'bursary',
                        submenu: [
                            { type: 'label', label: 'Bursary Views' },
                            { label: 'Financial Overview', icon: 'analytics', active: curPath === '/bursary' && !window.location.search.includes('tab='), onSelect: () => navigateTo('/bursary') },
                            { label: 'Fee Ledger & Invoices', icon: 'file-invoice', active: curPath === '/bursary' && window.location.search.includes('tab=ledger'), onSelect: () => navigateTo('/bursary?tab=ledger') },
                            { label: 'Fee Structures', icon: 'settings', active: curPath === '/bursary' && window.location.search.includes('tab=structures'), onSelect: () => navigateTo('/bursary?tab=structures') },
                            { label: 'Balance Sheet', icon: 'layers', onSelect: () => navigateTo('/bursary?tab=statements') },
                            { type: 'divider' },
                            { label: 'Paystack Online Checkout', icon: 'checkout', active: curPath === '/checkout', onSelect: () => navigateTo('/checkout') },
                        ]
                    }] : []),
                    { type: 'divider' },
                    { type: 'label', label: 'Configuration & Store' },
                    ...(isAdminRole ? [
                        {
                            label: 'Settings',
                            subtitle: 'Controls, grading, branding & vault',
                            icon: 'settings',
                            active: curPath === '/settings',
                            submenu: [
                                { type: 'label', label: 'Settings Areas' },
                                { label: 'General Controls', icon: 'settings', onSelect: () => navigateTo('/settings?tab=controls') },
                                { label: 'Grading Rubrics', icon: 'academics', onSelect: () => navigateTo('/settings?tab=academics') },
                                { label: 'School Branding', icon: 'report-cards', onSelect: () => navigateTo('/settings?tab=branding') },
                                { label: 'Staff & Roles', icon: 'staff-rbac', onSelect: () => navigateTo('/staff') },
                                { label: 'Data & Backups', icon: 'download', onSelect: () => navigateTo('/data-tools') },
                            ]
                        },
                        { label: 'App Store & Marketplace', subtitle: 'Install workspace modules', icon: 'appstore', active: curPath === '/marketplace', onSelect: () => navigateTo('/marketplace') },
                    ] : []),
                    ...(curRoster.schoolApps.filter((a) => !['academics', 'bursary'].includes(a.id)).map((app) => ({
                        label: app.name,
                        icon: app.icon,
                        active: curPath === (app.href || '').split('?')[0],
                        onSelect: () => navigateTo(app.href)
                    }))),
                ]
            });
        });

        // Navigate Menu: breadcrumb jump to current app views
        document.getElementById('os-menu-nav-btn')?.addEventListener('click', (e) => {
            const curPath = liveEffectivePath;
            const curRoster = buildInstalledAppRoster(tenant, operator);
            openMenu({
                trigger: e.currentTarget,
                align: 'left',
                width: 260,
                items: [
                    { type: 'label', label: 'Jump To' },
                    { label: 'Home Dashboard', icon: 'home', active: curPath === '/', onSelect: () => navigateTo('/') },
                    ...curRoster.schoolApps.map((app) => ({
                        label: app.name,
                        icon: app.icon,
                        active: curPath === (app.href || '').split('?')[0],
                        onSelect: () => navigateTo(app.href)
                    })),
                    { type: 'divider' },
                    { label: 'Student Directory', icon: 'students', active: curPath === '/directory', onSelect: () => navigateTo('/directory') },
                    ...(isAdminRole ? [
                        { label: 'Class Sections', icon: 'sections', onSelect: () => navigateTo('/sections') },
                        { label: 'Staff Profiles', icon: 'staff-rbac', onSelect: () => navigateTo('/staff') },
                        { label: 'Workspace Settings', icon: 'settings', onSelect: () => navigateTo('/settings?tab=controls') },
                    ] : []),
                    { type: 'divider' },
                    { label: 'System Navigator', subtitle: 'Ctrl+K command palette', icon: 'search', kbd: 'Ctrl K', onSelect: () => activeSysNav?.open() },
                ]
            });
        });

        // Workspace Menu: sync, export/print, view controls, tools & help
        document.getElementById('os-menu-workspace-btn')?.addEventListener('click', (e) => {
            openMenu({
                trigger: e.currentTarget,
                align: 'left',
                width: 272,
                items: [
                    { type: 'label', label: 'Sync & Outbox' },
                    {
                        label: 'Force Cloud Sync',
                        subtitle: 'Flush pending local mutations',
                        icon: 'refresh',
                        onSelect: () => {
                            window.dispatchEvent(new CustomEvent('lobey:trigger-sync'));
                            toast.info('Sync Triggered', 'Initiating cloud synchronization…');
                        }
                    },
                    {
                        label: 'Export Offline Database Backup',
                        subtitle: 'Download encrypted local snapshot',
                        icon: 'download',
                        onSelect: () => navigateTo('/settings?tab=general')
                    },
                    { type: 'divider' },
                    { type: 'label', label: 'Export & Print' },
                    {
                        label: 'Export CSV / Broadsheet',
                        subtitle: 'Download data sheets',
                        icon: 'download',
                        submenu: [
                            { type: 'label', label: 'Available Exports' },
                            { label: 'Student Directory CSV', icon: 'download', onSelect: () => navigateTo('/data-tools?tab=export') },
                            { label: 'Academic Broadsheet CSV', icon: 'download', onSelect: () => navigateTo('/data-tools?tab=export') },
                            { label: 'Financial Audit Trail CSV', icon: 'download', onSelect: () => navigateTo('/data-tools?tab=export') },
                        ]
                    },
                    { label: 'Print Current View', subtitle: 'Send this screen to printer', icon: 'printer', onSelect: () => window.print() },
                    { type: 'divider' },
                    { type: 'label', label: 'View & Layout' },
                    { label: 'All Apps Launcher', subtitle: 'Full workspace app roster', icon: 'app-launcher', onSelect: triggerAppsOverlay },
                    {
                        label: document.fullscreenElement ? 'Exit Fullscreen' : 'Enter Fullscreen',
                        subtitle: document.fullscreenElement ? 'Return to windowed mode' : 'Distraction-free immersive view',
                        icon: document.fullscreenElement ? 'minimize' : 'expand',
                        onSelect: () => toggleFullscreen()
                    },
                    { label: 'Customize Dock & Layout', subtitle: 'Pin apps, size, auto-hide & tray', icon: 'dock', onSelect: openDockSettings },
                    { label: 'Keyboard Shortcuts (?)', icon: 'compass', onSelect: toggleShortcutsHelpModal },
                    { type: 'divider' },
                    { label: 'Current Page Guide', subtitle: 'Explain icons & controls on screen', icon: 'help-circle', onSelect: () => liveLaunchPageTour?.() },
                    { label: 'Interactive App Tour', subtitle: 'Full walkthrough of all Lobey OS', icon: 'compass', onSelect: launchTour },
                    { label: 'Contact Lobey Operations', subtitle: 'Open a support relay ticket', icon: 'help-circle', onSelect: () => navigateTo('/support') },
                ]
            });
        });

        // Mobile Tools Button (<992px): compact app switcher + workspace tools
        document.getElementById('os-mobile-tools-btn')?.addEventListener('click', (e) => {
            const curPath = liveEffectivePath;
            const curRoster = buildInstalledAppRoster(tenant, operator);
            openMenu({
                trigger: e.currentTarget,
                align: 'right',
                width: 268,
                items: [
                    { type: 'label', label: 'Apps' },
                    { label: 'Home Dashboard', icon: 'home', active: curPath === '/', onSelect: () => navigateTo('/') },
                    ...curRoster.schoolApps.map((app) => ({
                        label: app.name,
                        icon: app.icon,
                        active: curPath === (app.href || '').split('?')[0],
                        onSelect: () => navigateTo(app.href)
                    })),
                    { label: 'Student Directory', icon: 'students', active: curPath === '/directory', onSelect: () => navigateTo('/directory') },
                    { type: 'divider' },
                    { type: 'label', label: 'Workspace' },
                    {
                        label: 'Force Cloud Sync',
                        icon: 'refresh',
                        onSelect: () => {
                            window.dispatchEvent(new CustomEvent('lobey:trigger-sync'));
                            toast.info('Sync', 'Cloud sync triggered.');
                        }
                    },
                    { label: 'Print Current View', icon: 'printer', onSelect: () => window.print() },
                    { label: 'All Apps Launcher', icon: 'app-launcher', onSelect: triggerAppsOverlay },
                    { type: 'divider' },
                    { label: 'System Navigator', icon: 'search', kbd: 'Ctrl K', onSelect: () => activeSysNav?.open() },
                    { label: 'Current Page Guide', icon: 'help-circle', onSelect: () => liveLaunchPageTour?.() },
                    { label: 'Interactive App Tour', icon: 'compass', onSelect: launchTour },
                ]
            });
        });

        // Topbar Unified Account, Active Status, Theme & Preferences Menu
        document.getElementById('os-account-menu-btn')?.addEventListener('click', (e) => {
            const currentTheme = localStorage.getItem('lobey-theme') || 'default';
            const curDockPrefs = getDockPreferences();
            const pState = presenceTracker.getState();
            const curStatus = pState.activeStatus || 'online';
            const curManual = pState.manualStatus || 'auto';
            openMenu({
                trigger: e.currentTarget,
                width: 276,
                headerHtml: `
                    <div class="d-flex align-items-center gap-2">
                        <div class="os-avatar-presence-wrap flex-shrink-0">
                            <div class="lobey-operator-avatar overflow-hidden" style="width:34px;height:34px;font-size:0.78rem;">
                                ${operator.profile?.avatar_data_url
                                    ? `<img src="${escapeHtml(operator.profile.avatar_data_url)}" alt="${escapeHtml(operator.full_name)}" style="width:100%;height:100%;object-fit:cover;" />`
                                    : escapeHtml(operatorInitials)}
                            </div>
                            <span class="lobey-presence-dot ${(PRESENCE_META[curStatus] || PRESENCE_META.online).dotClass} is-avatar-badge-sm" data-live-presence-dot data-dot-extra="is-avatar-badge-sm"></span>
                        </div>
                        <div class="min-w-0 flex-grow-1">
                            <div class="small fw-semibold text-white text-truncate">${escapeHtml(operator.full_name)}</div>
                            <div class="text-subtle-ink text-capitalize text-truncate" style="font-size:0.72rem;">${escapeHtml(String(operator.role || 'staff').replace(/_/g, ' '))} · ${escapeHtml(tenant.plan?.name || 'Starter')}</div>
                            <div class="d-flex align-items-center gap-1 mt-1" style="font-size:0.68rem;">
                                ${renderPresenceBadge(curStatus)}
                                <span class="text-subtle-ink font-mono-subtle text-truncate" data-live-heartbeat-ago>${escapeHtml(pState.lastHeartbeatAt ? formatHeartbeatAgo(pState.lastHeartbeatAt) : 'live')}</span>
                            </div>
                        </div>
                    </div>
                `,
                items: [
                    { type: 'label', label: 'Active Status' },
                    {
                        type: 'custom',
                        html: `
                            <div class="px-2 pb-1">
                                <div class="lobey-status-picker" role="radiogroup" aria-label="Set active status">
                                    ${[
                                        { id: 'auto',    label: 'Online',  dot: 'is-online' },
                                        { id: 'away',    label: 'Away',    dot: 'is-away' },
                                        { id: 'busy',    label: 'Busy',    dot: 'is-busy' },
                                        { id: 'offline', label: 'Offline', dot: 'is-offline' }
                                    ].map((opt) => {
                                        const isAct = (opt.id === 'auto' && (curManual === 'auto' || curManual === 'online')) || curManual === opt.id;
                                        return `
                                            <button type="button" class="lobey-status-chip ${isAct ? 'active' : ''}" data-menu-presence="${opt.id}">
                                                <span class="lobey-presence-dot ${opt.dot}" aria-hidden="true"></span>
                                                <span>${opt.label}</span>
                                            </button>
                                        `;
                                    }).join('')}
                                </div>
                            </div>
                        `
                    },
                    { type: 'divider' },
                    { label: 'Profile & Security Setup', subtitle: 'Avatar, PIN & preferences', icon: 'staff-rbac', onSelect: () => navigateTo('/profile') },
                    ...(isAdminRole ? [{ label: 'Workspace Settings', subtitle: 'Controls, Grading, Branding & Vault', icon: 'settings', onSelect: () => navigateTo('/settings?tab=controls') }] : []),
                    { type: 'divider' },
                    { type: 'label', label: 'Appearance Theme' },
                    {
                        type: 'custom',
                        html: `
                            <div class="d-flex align-items-center justify-content-between gap-1 px-2 py-1">
                                ${LOBEY_THEMES.map((t) => `
                                    <button type="button" class="sys-nav-swatch ${t.id === currentTheme ? 'active' : ''}" data-menu-theme="${t.id}" title="${t.label}" aria-label="Theme: ${t.label}" style="background:${t.swatch}; width:24px; height:24px;"></button>
                                `).join('')}
                            </div>
                        `
                    },
                    { type: 'label', label: 'Navigation Layout' },
                    {
                        type: 'custom',
                        html: `
                            <div class="px-2 pb-1">
                                <div class="lobey-subtabs w-100 d-flex" role="radiogroup" aria-label="Navigation layout">
                                    ${[
                                        { id: 'both', label: 'Both' },
                                        { id: 'dock', label: 'Dock' },
                                        { id: 'sidebar', label: 'Sidebar' }
                                    ].map((opt) => `
                                        <button type="button" class="lobey-subtab flex-grow-1 justify-content-center ${curDockPrefs.navLayout === opt.id ? 'active' : ''}" data-menu-layout="${opt.id}" style="padding:0.22rem 0.4rem;font-size:0.72rem;">
                                            ${opt.label}
                                        </button>
                                    `).join('')}
                                </div>
                            </div>
                        `
                    },
                    {
                        label: 'Customize Dock & Layout',
                        subtitle: 'Pin apps, size, auto-hide & tray',
                        icon: 'dock',
                        onSelect: () => openDockSettings()
                    },
                    {
                        label: document.fullscreenElement ? 'Exit Fullscreen' : 'Enter Fullscreen',
                        subtitle: 'Distraction-free full-display mode',
                        icon: document.fullscreenElement ? 'minimize' : 'expand',
                        onSelect: () => toggleFullscreen()
                    },
                    { label: 'Notification Center', subtitle: 'Alerts, history & desktop push', icon: 'bell', onSelect: () => notificationService.openCenter() },
                    { label: 'Keyboard Shortcuts (?)', icon: 'compass', onSelect: toggleShortcutsHelpModal },
                    { label: 'Current Page Guide', subtitle: 'Explain icons & controls on this screen', icon: 'help-circle', onSelect: () => liveLaunchPageTour?.() },
                    { label: 'Interactive App Tour', subtitle: 'Full walkthrough of all Lobey OS workspaces', icon: 'compass', onSelect: launchTour },
                    { type: 'divider' },
                    { label: 'Quick-Switch Staff (PIN)', subtitle: 'Switch profile without leaving page', icon: 'unlock', onSelect: () => handleQuickSwitchPin(e.currentTarget) },
                    { label: 'Sign Out & Lock Terminal', subtitle: 'End session & go offline', icon: 'log-out', danger: true, onSelect: handleLockOperator }
                ],
                onMount: (menuEl) => {
                    menuEl.querySelectorAll('[data-menu-presence]').forEach((btn) => {
                        btn.addEventListener('click', async () => {
                            const nextMode = btn.dataset.menuPresence;
                            menuEl.querySelectorAll('[data-menu-presence]').forEach((b) => b.classList.toggle('active', b === btn));
                            await presenceTracker.setManualStatus(nextMode);
                            toast.info('Status updated', `Active status set to ${nextMode === 'auto' ? 'Online (Auto)' : nextMode}.`);
                        });
                    });
                    menuEl.querySelectorAll('[data-menu-theme]').forEach((sw) => {
                        sw.addEventListener('click', () => {
                            applyLobeyTheme(sw.dataset.menuTheme);
                            menuEl.querySelectorAll('[data-menu-theme]').forEach((b) => b.classList.toggle('active', b === sw));
                        });
                    });
                    menuEl.querySelectorAll('[data-menu-layout]').forEach((btn) => {
                        btn.addEventListener('click', () => {
                            saveDockPreferences({ navLayout: btn.dataset.menuLayout });
                            menuEl.querySelectorAll('[data-menu-layout]').forEach((b) => b.classList.toggle('active', b === btn));
                        });
                    });
                }
            });
        });

        // os-page-tour-btn removed from HTML; page guide is now in Workspace menu
        // kept as no-op guard for safety
        document.getElementById('os-page-tour-btn')?.addEventListener('click', () => liveLaunchPageTour?.());

        document.getElementById('os-notif-btn')?.addEventListener('click', () => {
            notificationService.openCenter();
        });
        notificationService.refreshBadges();
        bindFullscreenButton(document.getElementById('os-fullscreen-btn'));

        document.getElementById('os-sidebar-tour-btn')?.addEventListener('click', () => {
            closeMobileSidebar();
            launchTour();
        });

        bindWorkspaceShortcuts({
            onNavigate: (href) => navigateTo(href),
            onToggleSidebar: toggleSidebar,
            onOpenNavigator: () => activeSysNav?.open(),
            onStartPageTour: () => liveLaunchPageTour?.()
        });
    } else {
        // Zero-flicker in-place chrome highlight sync (Top Bar, Sidebar, Dock, Mobile Bar)
        const fullRoute = `${effectivePath}${window.location.search}`;
        document.getElementById('os-dock-apps-btn')?.classList.toggle('active', isHomeLauncher);
        const sepEl = document.getElementById('os-topbar-sep');
        const titleEl = document.getElementById('os-topbar-title');
        const mobileTitleEl = document.getElementById('os-topbar-mobile-title');
        if (sepEl) {
            sepEl.classList.remove('d-lg-none');
            sepEl.classList.toggle('d-lg-inline', !isHomeLauncher);
        }
        if (titleEl) {
            titleEl.textContent = activeAppTitle;
            titleEl.classList.remove('d-lg-none');
            titleEl.classList.toggle('d-lg-inline', !isHomeLauncher);
        }
        if (mobileTitleEl) {
            mobileTitleEl.textContent = isHomeLauncher ? 'Home' : activeAppTitle;
        }
        document.querySelectorAll('[data-nav-route]').forEach((el) => {
            const target = el.dataset.navRoute;
            const match = target.includes('?') ? fullRoute === target : effectivePath === target;
            el.classList.toggle('active', match);
        });

        // Sync OS menubar button active indicators (highlight the relevant top-bar menu)
        const appsRoutes = ['/academics', '/bursary', '/report-cards', '/directory', '/sections', '/checkout', '/staff', '/settings', '/marketplace', '/workflows', '/data-tools'];
        const isInAppsGroup = appsRoutes.some((r) => effectivePath.startsWith(r));
        document.getElementById('os-menu-apps-btn')?.classList.toggle('is-active', isInAppsGroup);
        // Navigate button lights up when any routable app view is active (always a jump tool)
        document.getElementById('os-menu-nav-btn')?.classList.toggle('is-active', !isHomeLauncher);
        // Workspace menu has no "active" route — stays neutral
        document.getElementById('os-menu-workspace-btn')?.classList.remove('is-active');
    }

    // Mount persistent Support / Superadmin Override Banner if active
    document.getElementById('os-support-audit-bar')?.remove();
    if (operator?.is_support_override) {
        const bar = document.createElement('div');
        bar.id = 'os-support-audit-bar';
        bar.className = 'os-support-banner os-support-override-banner no-print';
        bar.style.cssText = 'background: linear-gradient(90deg, #1C1504 0%, #2A1F08 50%, #1C1504 100%); border-bottom: 1px solid rgba(245, 158, 11, 0.4); color: #FDE68A; padding: 7px 16px; font-size: 12px; display: flex; align-items: center; justify-content: space-between; z-index: 1050;';
        bar.innerHTML = `
            <div style="display: flex; align-items: center; gap: 8px;">
                <span style="display: inline-flex; width: 8px; height: 8px; border-radius: 50%; background: #F59E0B; box-shadow: 0 0 8px #F59E0B;"></span>
                <strong style="color: #FCD34D;">Superadmin Override Active</strong>
                <span style="opacity: 0.9;">— Operating ${escapeHtml(tenant.school_name)} with full administrative control &amp; permission overrides unlocked.</span>
            </div>
            <div style="display: flex; align-items: center; gap: 8px;">
                <a href="${window.location.protocol}//${escapeHtml(resolvedBaseDomain)}/admin" class="btn btn-ghost-minimal btn-sm py-0 px-2 text-warning" style="border: 1px solid rgba(245, 158, 11, 0.4); border-radius: 4px; text-decoration: none;">
                    Return to Superadmin Office
                </a>
                <button type="button" id="exit-support-mode-btn" class="btn btn-ghost-minimal btn-sm py-0 px-2" style="border: 1px solid rgba(255, 255, 255, 0.2); border-radius: 4px;">Exit Override</button>
            </div>
        `;
        document.querySelector('.os-shell')?.prepend(bar);
        bar.querySelector('#exit-support-mode-btn')?.addEventListener('click', async () => {
            sessionStorage.removeItem('lobey_support_token');
            sessionStorage.removeItem('lobey_support_control_mode');
            await handleLockOperator();
        });
    } else if (isSupportReadOnly(operator)) {
        document.body.classList.add('lobey-support-audit-mode');
        const bar = document.createElement('div');
        bar.id = 'os-support-audit-bar';
        bar.className = 'os-support-banner no-print d-flex align-items-center justify-content-between px-3 py-2 bg-warning text-dark fw-medium small z-top shadow-sm';
        bar.innerHTML = `
            <div class="d-flex align-items-center gap-2">
                <span class="fs-6">⚠️</span>
                <span><strong>SUPPORT AUDIT MODE:</strong> You are viewing <strong>${escapeHtml(tenant.school_name)}</strong>. Changes are disabled.</span>
            </div>
            <div class="d-flex align-items-center gap-2">
                <a href="${window.location.protocol}//${escapeHtml(resolvedBaseDomain)}/admin" class="btn btn-sm btn-dark py-0 px-2 fw-semibold" style="font-size:0.75rem; text-decoration:none;">
                    Return to Superadmin Office
                </a>
                <button type="button" id="exit-support-mode-btn" class="btn btn-sm btn-outline-dark py-0 px-2 fw-semibold" style="font-size:0.75rem;">Exit Session</button>
            </div>
        `;
        document.querySelector('.os-shell')?.prepend(bar);
        bar.querySelector('#exit-support-mode-btn')?.addEventListener('click', async () => {
            sessionStorage.removeItem('lobey_support_token');
            sessionStorage.removeItem('lobey_support_control_mode');
            document.body.classList.remove('lobey-support-audit-mode');
            await db.meta.delete(`active_operator_${tenant.id}`);
            localStorage.removeItem(`lobey_jwt_${tenant.id}`);
            toast.info('Session Ended', 'Exited support audit mode.');
            window.location.href = '/login';
        });
    } else {
        document.body.classList.remove('lobey-support-audit-mode');
    }

    const workspaceMain = document.getElementById('workspace-main');

    // Route-Level Granular Permission Guard (enforced offline against permissions_matrix)
    const routePageGuards = {
        '/directory':    ['academics.students'],
        '/academics':    ['academics.gradebook', 'academics.attendance', 'academics.classes', 'academics.students'],
        '/report-cards': ['academics.report_cards'],
        '/sections':     ['academics.classes'],
        '/bursary':      ['bursary.overview', 'bursary.ledger', 'bursary.receipts'],
        '/checkout':     ['bursary.receipts', 'bursary.ledger'],
        '/marketplace':  ['marketplace.store'],
        '/users':        ['settings.roles'],
        '/staff':        ['settings.roles'],
        '/terminals':    ['settings.roles']
    };
    const reqPages = routePageGuards[effectivePath];
    if (reqPages && !canAccessAnyPage(operator, reqPages)) {
        workspaceMain.innerHTML = `
            <div class="surface-card p-5 text-center mx-auto my-4" style="max-width: 520px;">
                <div class="lobey-empty-icon mb-3"><i class="fa-solid fa-shield-halved" aria-hidden="true"></i></div>
                <h2 class="h5 fw-semibold text-white mb-2">Access Restricted by Role Policy</h2>
                <p class="small text-muted-ink mb-4">
                    Your assigned role (<strong class="text-white">${escapeHtml(operator.role_name || operator.role)}</strong>) does not have entry access to this page.
                </p>
                <a href="/" data-spa-link class="btn btn-primary-minimal btn-sm px-4 py-2">Return to All Apps</a>
            </div>
        `;
        bindGlobalLinksAndLegals();
        return;
    }

    // Paint layout-matched route skeleton immediately before async DB/API loads
    workspaceMain.innerHTML = renderRouteSkeleton(effectivePath, urlParams);
    // Smooth GPU-composited view entrance transition (clear class after finish so no transform containing block persists)
    workspaceMain.classList.remove('os-view-enter');
    void workspaceMain.offsetWidth;
    workspaceMain.classList.add('os-view-enter');
    workspaceMain.addEventListener('animationend', () => workspaceMain.classList.remove('os-view-enter'), { once: true });

    const renderBroadcastBannersInto = () => {
        const activeBanners = (tenant.platform_banners || []).filter((b) => !sessionStorage.getItem(`lobey_dismiss_banner_${b.id}`));
        const isPlanExpired = Boolean(tenant.plan?.is_expired);
        const expiredDismissed = Boolean(sessionStorage.getItem(`lobey_dismiss_plan_expired_${tenant.id}`));
        const showExpiredBanner = isPlanExpired && !expiredDismissed && effectivePath !== '/marketplace';

        if (activeBanners.length === 0 && !showExpiredBanner) return;
        const wrap = document.createElement('div');
        wrap.className = 'no-print';
        const revoked = Array.isArray(tenant.revoked_modules) ? tenant.revoked_modules : (tenant.plan?.revoked_modules || []);
        const expiredHtml = showExpiredBanner ? `
            <div class="os-broadcast-banner sev-critical" data-banner-id="plan-expired">
                <div class="min-w-0">
                    <div class="d-flex align-items-center gap-2 mb-1 flex-wrap">
                        <span class="lobey-pill text-uppercase" style="font-size:0.65rem;">Plan Expired</span>
                        <strong class="small text-white">${escapeHtml(tenant.plan?.name || 'Subscription')} expired — ineligible apps revoked</strong>
                    </div>
                    <div class="small text-muted-ink">
                        Your workspace fell back to <strong class="text-white">${escapeHtml(tenant.plan?.effective_name || 'Starter')}</strong>${revoked.length > 0 ? ` and revoked ${revoked.map((r) => escapeHtml(r.name || r.slug)).join(', ')}` : ''}.
                        <a href="/settings?tab=plan" data-spa-link class="text-white text-decoration-underline ms-1">Renew plan to restore</a>
                    </div>
                </div>
                <button type="button" class="btn btn-ghost-minimal btn-sm px-2 py-0" id="dismiss-expired-plan-banner" aria-label="Dismiss expiration notice">
                    <i class="fa-solid fa-xmark" aria-hidden="true"></i>
                </button>
            </div>
        ` : '';

        wrap.innerHTML = expiredHtml + activeBanners.map((b) => `
            <div class="os-broadcast-banner sev-${escapeHtml(b.severity || 'info')}" data-banner-id="${escapeHtml(b.id)}">
                <div class="min-w-0">
                    <div class="d-flex align-items-center gap-2 mb-1">
                        <span class="lobey-pill text-uppercase" style="font-size:0.65rem;">${escapeHtml(b.severity || 'notice')}</span>
                        <strong class="small text-white">${escapeHtml(b.title)}</strong>
                    </div>
                    <div class="small text-muted-ink">${escapeHtml(b.message)}</div>
                </div>
                <button type="button" class="btn btn-ghost-minimal btn-sm px-2 py-0 dismiss-platform-banner" data-bid="${escapeHtml(b.id)}" aria-label="Dismiss announcement">
                    <i class="fa-solid fa-xmark" aria-hidden="true"></i>
                </button>
            </div>
        `).join('');
        workspaceMain.prepend(wrap);
        wrap.querySelector('#dismiss-expired-plan-banner')?.addEventListener('click', (e) => {
            sessionStorage.setItem(`lobey_dismiss_plan_expired_${tenant.id}`, '1');
            e.currentTarget.closest('.os-broadcast-banner')?.remove();
        });
        wrap.querySelectorAll('.dismiss-platform-banner').forEach((btn) => {
            btn.addEventListener('click', () => {
                sessionStorage.setItem(`lobey_dismiss_banner_${btn.dataset.bid}`, '1');
                btn.closest('.os-broadcast-banner')?.remove();
            });
        });
    };

    const installedModuleSlugs = new Set((tenant.modules || []).map((m) => m.module_slug));
    const revokedModuleBySlug = new Map((tenant.revoked_modules || tenant.plan?.revoked_modules || []).map((r) => [r.slug, r]));
    const renderModuleBlockedScreen = (appName, requiredSlug) => {
        const rev = revokedModuleBySlug.get(requiredSlug);
        const isRevoked = Boolean(rev || tenant.plan?.is_expired);
        workspaceMain.innerHTML = `
            <div class="surface-card p-5 text-center mx-auto my-4" style="max-width: 540px;">
                <div class="lobey-empty-icon mb-3" style="${isRevoked ? 'color:var(--status-danger);border-color:rgba(217,102,102,0.35);' : ''}">
                    ${renderIcon(isRevoked ? 'lock' : 'appstore', { size: 22 })}
                </div>
                <h1 class="font-editorial h3 text-white mb-2">
                    ${isRevoked ? `${escapeHtml(appName)} Access Revoked` : `${escapeHtml(appName)} Is Not Installed`}
                </h1>
                <p class="small text-muted-ink mb-4" style="line-height: 1.65;">
                    ${isRevoked
                        ? `Access to <strong class="text-white">${escapeHtml(appName)}</strong> was automatically revoked because your <strong class="text-white">${escapeHtml(tenant.plan?.name || 'subscription')}</strong> plan expired or no longer includes this module. Your historical school records remain intact.`
                        : `<strong class="text-white">${escapeHtml(appName)}</strong> is currently uninstalled from this school workspace. Install it from the Lobey App Store to resume using it.`}
                </p>
                <div class="d-flex justify-content-center flex-wrap gap-2">
                    <a href="/" data-spa-link class="btn btn-ghost-minimal px-3 py-2">Back to Apps</a>
                    ${isRevoked
                        ? `<a href="/settings?tab=plan" data-spa-link class="btn btn-primary-minimal px-4 py-2">Renew Plan to Restore</a>`
                        : `<a href="/marketplace" data-spa-link class="btn btn-primary-minimal px-4 py-2">Open App Store</a>`}
                </div>
            </div>
        `;
        renderBroadcastBannersInto();
        bindGlobalLinksAndLegals();
    };

    // Workflow-integration bridge: when Superadmin set a module to `workflow_integration`,
    // school admins land on its n8n canvas. Standalone native renderers below are fully retained
    // and reachable with ?native=1 (or by reverting the module to `standalone`).
    const resolveModuleIntegrationForRoute = () => {
        const map = tenant?.module_integrations;
        if (!map || !map.by_route) return null;
        let entry = map.by_route[effectivePath] || null;
        if (effectivePath === '/settings') {
            const tabSlug = { website: 'website_builder', branding: 'branding_studio', credentials: 'custom_smtp_mailer' }[urlParams.get('tab') || ''];
            entry = tabSlug ? (map.by_slug?.[tabSlug] || null) : null;
        }
        if (!entry || entry.runtime_mode !== 'workflow_integration') return null;
        const coreSlugs = ['core_directory', 'core_academics', 'overview_analytics'];
        if (!coreSlugs.includes(entry.module_slug) && installedModuleSlugs.size && !installedModuleSlugs.has(entry.module_slug)) return null;
        return entry;
    };
    const buildRouteWithNativeFlag = () => {
        const p = new URLSearchParams(urlParams.toString());
        p.set('native', '1');
        return `${effectivePath}?${p.toString()}`;
    };
    const opRoleForBridge = String(operator?.role_slug || operator?.role || '');
    const bridgeEligible = ['school_owner', 'principal'].includes(opRoleForBridge) || ['school_owner', 'principal'].includes(String(operator?.role || ''));
    const bridgeEntry = (bridgeEligible && urlParams.get('native') !== '1' && !['/', '/workflows', '/support', '/marketplace'].includes(effectivePath))
        ? resolveModuleIntegrationForRoute()
        : null;

    if (bridgeEntry) {
        renderWorkflowStudio(workspaceMain, {
            tenant,
            operator,
            navigateTo,
            initialModuleSlug: bridgeEntry.module_slug,
            onOpenStandaloneApp: bridgeEntry.allow_native_fallback !== false ? () => navigateTo(buildRouteWithNativeFlag()) : null
        });
        return;
    }

    if (effectivePath === '/') {
        await renderOsHomeLauncher({
            mountEl: workspaceMain,
            tenant,
            operator,
            navigateTo,
            onOpenNavigator: (q = '') => activeSysNav?.open(q)
        });
    } else if (effectivePath === '/overview') {
        await mountWorkspaceDashboard({ mountEl: workspaceMain, tenant, operator, navigateTo });
    } else if (effectivePath === '/bursary') {
        if (!installedModuleSlugs.has('bursary_ledger')) {
            renderModuleBlockedScreen('Bursary & Fee Ledger', 'bursary_ledger');
            return;
        }
        await renderBursaryModule(workspaceMain, {
            tenant,
            operator,
            initialReceipt: urlParams.get('receipt') || '',
            initialSubtab: urlParams.get('tab') || 'ledger',
            onOpenMarketplace: () => navigateTo('/marketplace')
        });
    } else if (effectivePath === '/checkout') {
        if (!installedModuleSlugs.has('paystack_gateway') && !installedModuleSlugs.has('bursary_ledger') && !installedModuleSlugs.has('mono_direct_debit')) {
            renderModuleBlockedScreen('Fee Checkout & Collections', 'paystack_gateway');
            return;
        }
        await mountCheckoutView({ mountEl: workspaceMain, tenant, operator, navigateTo });
    } else if (effectivePath === '/directory') {
        await mountDirectoryView({
            mountEl: workspaceMain,
            tenant,
            operator,
            navigateTo,
            initialStudentId: urlParams.get('student') || '',
            initialArmId: urlParams.get('arm') || '',
            initialTab: urlParams.get('tab') || 'students'
        });
    } else if (effectivePath === '/report-cards') {
        await renderReportCardsApp(workspaceMain, {
            tenant,
            operator,
            navigateTo,
            initialViewMode: urlParams.get('view') || 'cards'
        });
    } else if (effectivePath === '/cbt') {
        if (!installedModuleSlugs.has('cbt_exams')) {
            renderModuleBlockedScreen('CBT & Offline Exams', 'cbt_exams');
            return;
        }
        await renderCbtApp(workspaceMain, {
            tenant,
            operator,
            initialTab: urlParams.get('tab') || 'bank'
        });
    } else if (effectivePath === '/teacher-portal') {
        if (!installedModuleSlugs.has('teacher_portal')) {
            renderModuleBlockedScreen('Teacher Portal & Dashboard', 'teacher_portal');
            return;
        }
        await renderTeacherPortalApp(workspaceMain, { tenant, operator, navigateTo });
    } else if (effectivePath === '/result-checker') {
        if (!installedModuleSlugs.has('result_pin_checker')) {
            renderModuleBlockedScreen('Result PIN Checker', 'result_pin_checker');
            return;
        }
        await renderResultCheckerApp(workspaceMain, { tenant, operator });
    } else if (effectivePath === '/portal') {
        if (!installedModuleSlugs.has('student_portal') && !installedModuleSlugs.has('parent_portal')) {
            renderModuleBlockedScreen('Student & Parent Portal', 'student_portal');
            return;
        }
        await renderStudentParentPortal(workspaceMain, {
            tenant,
            operator,
            embedded: true,
            onSignOut: handleLockOperator,
            onOpenCbt: () => navigateTo('/cbt'),
            onOpenProfile: () => navigateTo('/profile'),
            onNavigate: navigateTo
        });
    } else if (effectivePath === '/users' || effectivePath === '/staff') {
        await renderStaffRbacModule(workspaceMain, {
            tenant,
            operator,
            initialTab: urlParams.get('tab') || (effectivePath === '/users' ? 'parents' : 'roles')
        });
    } else if (effectivePath === '/profile') {
        await renderProfileConfigPage(workspaceMain, {
            tenant,
            operator,
            initialTab: urlParams.get('tab') || 'details',
            onProfileUpdated: () => { mountedShellKey = null; },
            onLockTerminal: handleLockOperator
        });
    } else if (effectivePath === '/data-tools') {
        await renderDataToolsModule(workspaceMain, {
            tenant,
            operator,
            initialTab: urlParams.get('tab') || 'import'
        });
    } else if (effectivePath === '/sections') {
        await mountSectionsPromotionView({
            mountEl: workspaceMain,
            tenant,
            operator,
            navigateTo,
            initialTab: urlParams.get('tab') || 'matrix',
            onStructureUpdated: (updated) => { cachedTenant = updated; }
        });
    } else if (effectivePath === '/academics') {
        await renderAcademicsModule(workspaceMain, {
            tenant,
            operator,
            initialArmId: urlParams.get('arm') || '',
            initialSubtab: urlParams.get('tab') || (urlParams.get('arm') ? 'assessments' : ''),
            onTenantUpdated: () => { cachedTenant = tenant; }
        });
    } else if (effectivePath === '/marketplace') {
        await renderMarketplaceModule(workspaceMain, {
            tenant,
            onModulesChanged: async () => {
                cachedTenant = null;
                const refreshed = await loadTenantContext();
                if (refreshed) Object.assign(tenant, refreshed);
                // Refresh dock items, sidebar links & System Navigator smoothly without tearing down the open App Store sheet
                const updated = buildInstalledAppRoster(tenant, operator);
                activeSysNav?.updateContext({ tenant, operator, apps: updated.allApps });

                const sbNavEl = document.getElementById('os-sb-nav');
                if (sbNavEl) {
                    sbNavEl.innerHTML = `
                        <div class="os-sb-group-label">Launcher</div>
                        <a href="/" data-spa-link data-nav-route="/" class="os-sb-link" data-tooltip="All Apps Home" data-tooltip-pos="right">
                            <span class="os-sb-icon">${renderIcon('app-launcher', { size: 17 })}</span>
                            <span class="os-sb-text">All Apps</span>
                        </a>
                        <div class="os-sb-group-label">School Apps</div>
                        ${updated.schoolApps.map((app) => {
                            const baseHref = app.href.split('?')[0];
                            return `
                                <a href="${escapeHtml(app.href)}" data-spa-link data-nav-route="${escapeHtml(baseHref)}" class="os-sb-link" data-tooltip="${escapeHtml(app.name)}" data-tooltip-pos="right">
                                    <span class="os-sb-icon">${renderIcon(app.icon, { size: 17 })}</span>
                                    <span class="os-sb-text text-truncate flex-grow-1">${escapeHtml(app.name)}</span>
                                    ${app.badge ? `<span class="os-sb-badge section-badge-code">${escapeHtml(app.badge)}</span>` : ''}
                                </a>
                            `;
                        }).join('')}
                        ${updated.systemApps.length > 0 ? `
                            <div class="os-sb-group-label">System &amp; Studio</div>
                            ${updated.systemApps.map((app) => `
                                <a href="${escapeHtml(app.href)}" data-spa-link data-nav-route="${escapeHtml(app.href)}" class="os-sb-link ${app.href === '/marketplace' ? 'active' : ''}" data-tooltip="${escapeHtml(app.name)}" data-tooltip-pos="right">
                                    <span class="os-sb-icon">${renderIcon(app.icon, { size: 17 })}</span>
                                    <span class="os-sb-text text-truncate flex-grow-1">${escapeHtml(app.name)}</span>
                                </a>
                            `).join('')}
                        ` : ''}
                    `;
                }

                window.dispatchEvent(new CustomEvent('lobey:dock-prefs-changed'));
                bindGlobalLinksAndLegals();
            },
            onOpenSettingsPlan: () => navigateTo('/settings?tab=plan'),
            onLaunchApp: (route) => navigateTo(route)
        });
    } else if (effectivePath === '/settings') {
        await renderSettingsWorkspace(workspaceMain, tenant, {
            initialTab: urlParams.get('tab') || 'academics',
            operator,
            onTenantUpdated: (updated) => {
                cachedTenant = updated;
                mountedShellKey = null;
            }
        });
    } else if (effectivePath === '/terminals') {
        await mountTerminalsView({ mountEl: workspaceMain, tenant, operator, navigateTo });
    } else if (effectivePath === '/workflows') {
        renderWorkflowStudio(workspaceMain, {
            tenant,
            operator,
            navigateTo,
            initialModuleSlug: urlParams.get('module') || '',
            initialCategory: urlParams.get('tab') === 'modules' ? 'school_modules_hub' : ''
        });
    } else if (effectivePath === '/support') {
        await renderSupportWorkspace(workspaceMain, { tenant, operator });
    } else {
        await renderOsHomeLauncher({ mountEl: workspaceMain, tenant, operator, navigateTo });
    }

    renderBroadcastBannersInto();
}

// ============================================================================
// STARTUP ERROR BOUNDARY & ENTRY ROUTER
// ============================================================================
function renderFatalStartupError(err) {
    const root = document.getElementById('app-root');
    if (!root) return;
    const msg = err?.message || String(err || 'Unknown startup error');
    root.innerHTML = `
        <div class="d-flex align-items-center justify-content-center min-vh-100 p-4" style="background: #0B0C0E; color: #F3F2EE;">
            <main class="surface-card p-4 p-md-5 text-center" style="max-width: 520px; width: 100%; border: 1px solid rgba(255,255,255,0.08); border-radius: 1rem; background: #121418;">
                <div class="mb-3">
                    <span class="d-inline-flex align-items-center justify-content-center rounded-circle" style="width: 48px; height: 48px; background: rgba(239, 68, 68, 0.12); color: #EF4444;">
                        <i class="fa-solid fa-triangle-exclamation fs-5" aria-hidden="true"></i>
                    </span>
                </div>
                <h1 class="h5 fw-semibold mb-2">Workspace Startup Interrupted</h1>
                <p class="text-muted-ink small mb-3">
                    Lobey OS encountered an unexpected issue while initializing your local workspace shell:
                </p>
                <div class="surface-inset p-3 text-start mb-4 rounded font-mono-subtle small text-danger" style="background: rgba(0,0,0,0.4); word-break: break-word;">
                    ${escapeHtml(msg)}
                </div>
                <div class="d-flex justify-content-center gap-2">
                    <button class="btn btn-primary-minimal btn-sm px-3" onclick="window.location.reload()">
                        <i class="fa-solid fa-rotate-right me-1" aria-hidden="true"></i> Reload
                    </button>
                    <button class="btn btn-ghost-minimal btn-sm px-3" onclick="try{if(window.indexedDB)indexedDB.deleteDatabase('LobeyOS_Local');localStorage.clear();sessionStorage.clear();if('serviceWorker' in navigator)navigator.serviceWorker.getRegistrations().then(r=>r.forEach(x=>x.unregister()));}catch(e){}window.location.reload();">
                        <i class="fa-solid fa-broom me-1" aria-hidden="true"></i> Clear Cache &amp; Reset
                    </button>
                </div>
            </main>
        </div>
    `;
}

window.addEventListener('unhandledrejection', (event) => {
    console.error('[Lobey OS] Unhandled promise rejection:', event.reason);
    const root = document.getElementById('app-root');
    if (root && (!root.innerHTML || root.innerHTML.includes('lobey-skeleton'))) {
        renderFatalStartupError(event.reason);
    }
});

async function routeCurrentView() {
    try {
        cleanTooltips();
        const path = window.location.pathname;

        if (APP_MODE === 'platform_root') {
            if (path === '/register') return await renderRegisterPage();
            if (path === '/login') return await renderPlatformLoginPage();
            if (path === '/verify') return await renderVerifyPage();
            if (path === '/admin') return await renderSuperadminQueuePage();
            await renderPlatformHome();

            const sec = (path || '').replace(/^\//, '').toLowerCase();
            const validSections = ['pricing', 'curricula', 'modules', 'schools', 'roles', 'roi', 'showdown', 'sandbox'];
            if (validSections.includes(sec)) {
                setTimeout(() => {
                    const el = document.getElementById(sec);
                    if (el) el.scrollIntoView({ behavior: 'smooth' });
                }, 120);
            }
            return;
        }

        await initTenantWorkspace();
    } catch (err) {
        console.error('[Lobey OS] Critical router exception:', err);
        renderFatalStartupError(err);
    }
}

routeCurrentView();
