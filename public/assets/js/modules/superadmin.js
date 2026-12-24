import {
    escapeHtml,
    formatCurrency,
    formatRelativeTime,
    setButtonLoading,
    bindPasswordToggles,
    renderEmptyState,
    renderCollapsibleSection,
    bindCollapsibleSections
} from '../ui/components.js';
import { DrawerManager, renderBsCollapse, ModalManager } from '../ui/disclosure.js';
import {
    renderSuperadminShellSkeleton,
    renderSuperadminTabSkeleton,
    renderSupportThreadSkeleton
} from '../ui/skeletons.js';
import { toast, confirmDialog } from '../ui/notifications.js';
import { renderIcon } from '../ui/icons.js';
import { openMenu, openSlideOver, closeAllSlideOvers } from '../ui/overlays.js';
import { paginateArray, renderPaginationBar, bindPaginationBar } from '../ui/pagination.js';
import {
    presenceTracker,
    logoutRemoteSession,
    broadcastSessionEvent,
    renderPresenceBadge,
    formatHeartbeatAgo,
    PRESENCE_META
} from '../ui/presence.js';
import { applyWorkspaceNavLayout } from '../ui/dock-status-tray.js';
import { renderWorkflowStudio } from './workflow-studio.js';

const OFFICE_TOKEN_KEY = 'lobey_office_jwt';
const OFFICE_PREFS_KEY = 'lobey-office-prefs';

const LOBEY_THEMES = [
    { id: 'default',  label: 'Obsidian', swatch: 'linear-gradient(135deg, #F3F2EE 0%, #272B33 55%, #0B0C0E 100%)', meta: '#0B0C0E' },
    { id: 'midnight', label: 'Midnight', swatch: 'linear-gradient(135deg, #6EA0FF 0%, #1E293B 58%, #0d1117 100%)', meta: '#0d1117' },
    { id: 'ocean',    label: 'Ocean',    swatch: 'linear-gradient(135deg, #38BDF8 0%, #0F294A 58%, #0a1423 100%)', meta: '#0a1423' },
    { id: 'forest',   label: 'Forest',   swatch: 'linear-gradient(135deg, #34D399 0%, #143320 58%, #0b160d 100%)', meta: '#0b160d' },
    { id: 'sunset',   label: 'Sunset',   swatch: 'linear-gradient(135deg, #FB923C 0%, #3B1D12 58%, #160e0b 100%)', meta: '#160e0b' },
    { id: 'rose',     label: 'Rose',     swatch: 'linear-gradient(135deg, #FB7185 0%, #381526 58%, #150b11 100%)', meta: '#150b11' },
    { id: 'light',    label: 'Daylight', swatch: 'linear-gradient(135deg, #FFFFFF 0%, #E7E4DC 62%, #14161B 100%)', meta: '#F6F5F1' }
];

const DEFAULT_OFFICE_PREFS = {
    theme: 'default',
    navLayout: 'both',           // 'both' | 'dock' | 'sidebar'
    dockSize: 'md',              // 'sm' | 'md' | 'lg'
    autoHideDock: false,
    tableDensity: 'comfortable', // 'comfortable' | 'compact'
    defaultOverviewLens: 'overview', // 'overview' | 'revenue' | 'sync'
    kpiVisibility: {
        verified_schools: true,
        platform_revenue: true,
        total_students: true,
        support_queue: true
    },
    pinnedOfficeApps: ['overview', 'tenants', 'registries:plans', 'registries:curricula', 'support', 'banners', 'audit'],
    autoRefreshTelemetry: true
};

const OFFICE_APPS = [
    { id: 'overview',             name: 'Executive Analytics',         icon: 'analytics',   category: 'Platform' },
    { id: 'tenants',              name: 'Schools & Queue',              icon: 'students',    category: 'Platform' },
    { id: 'workflows',            name: 'Workflow Studio',             icon: 'workflow',    category: 'Automation & Studio' },
    { id: 'registries:plans',     name: 'Plans & Pricing',             icon: 'sparkles',    category: 'Global Registries' },
    { id: 'registries:curricula', name: 'Curricula Blueprints',        icon: 'academics',   category: 'Global Registries' },
    { id: 'registries:modules',   name: 'App Store Catalog',           icon: 'appstore',    category: 'Global Registries' },
    { id: 'support',              name: 'Support Relay Desk',          icon: 'help-circle', category: 'Operations' },
    { id: 'banners',              name: 'Broadcast Banners',           icon: 'megaphone',   category: 'Operations' },
    { id: 'content',              name: 'Legals & FAQs CMS',           icon: 'file-text',   category: 'Platform CMS' },
    { id: 'changelogs',           name: "What's New Manager",          icon: 'sparkles',    category: 'Platform CMS' },
    { id: 'audit',                name: 'Office Audit Log',            icon: 'file-text',   category: 'Operations' }
];

function getOfficePreferences() {
    let parsed = {};
    try {
        const raw = localStorage.getItem(OFFICE_PREFS_KEY);
        if (raw) parsed = JSON.parse(raw) || {};
    } catch {
        parsed = {};
    }
    return {
        theme: LOBEY_THEMES.some((t) => t.id === parsed.theme) ? parsed.theme : (localStorage.getItem('lobey-theme') || 'default'),
        navLayout: ['both', 'dock', 'sidebar'].includes(parsed.navLayout) ? parsed.navLayout : 'both',
        dockSize: ['sm', 'md', 'lg'].includes(parsed.dockSize) ? parsed.dockSize : 'md',
        autoHideDock: Boolean(parsed.autoHideDock),
        tableDensity: ['comfortable', 'compact'].includes(parsed.tableDensity) ? parsed.tableDensity : 'comfortable',
        defaultOverviewLens: ['overview', 'revenue', 'sync'].includes(parsed.defaultOverviewLens) ? parsed.defaultOverviewLens : 'overview',
        kpiVisibility: {
            verified_schools: parsed.kpiVisibility?.verified_schools !== false,
            platform_revenue: parsed.kpiVisibility?.platform_revenue !== false,
            total_students: parsed.kpiVisibility?.total_students !== false,
            support_queue: parsed.kpiVisibility?.support_queue !== false
        },
        pinnedOfficeApps: Array.isArray(parsed.pinnedOfficeApps) && parsed.pinnedOfficeApps.length >= 2
            ? parsed.pinnedOfficeApps
            : [...DEFAULT_OFFICE_PREFS.pinnedOfficeApps],
        autoRefreshTelemetry: parsed.autoRefreshTelemetry !== false
    };
}

const MODULE_CATEGORIES = [
    { value: 'core', label: 'Core OS' },
    { value: 'academics', label: 'Academics' },
    { value: 'finance', label: 'Finance & Billing' },
    { value: 'integrations', label: 'Payments & Integrations' },
    { value: 'communications', label: 'Communications' },
    { value: 'operations', label: 'Operations' }
];

function applyOfficeTheme(themeId) {
    const valid = LOBEY_THEMES.find((t) => t.id === themeId) || LOBEY_THEMES[0];
    document.documentElement.setAttribute('data-theme', valid.id);
    document.documentElement.setAttribute('data-bs-theme', valid.id === 'light' ? 'light' : 'dark');
    localStorage.setItem('lobey-theme', valid.id);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', valid.meta || '#0B0C0E');
}

function getOfficeToken() {
    return localStorage.getItem(OFFICE_TOKEN_KEY) || '';
}

async function officeFetch(path, options = {}) {
    const token = getOfficeToken();
    const headers = {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(options.headers || {})
    };
    const normalizedBody = (options.body !== undefined && options.body !== null && typeof options.body === 'object' && !(options.body instanceof FormData))
        ? JSON.stringify(options.body)
        : options.body;
    const res = await fetch(path, { credentials: 'same-origin', ...options, body: normalizedBody, headers });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) {
        localStorage.removeItem(OFFICE_TOKEN_KEY);
        throw Object.assign(new Error(data.error || 'Office session expired.'), { status: 401 });
    }
    if (!res.ok) {
        throw Object.assign(new Error(data.error || 'Request failed.'), { status: res.status });
    }
    return data;
}

function fmtDate(val) {
    if (!val) return '\u2014';
    const d = new Date(val);
    if (Number.isNaN(d.getTime())) return String(val);
    return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function dedupeByKey(items, key = 'slug') {
    if (!Array.isArray(items)) return [];
    const seen = new Set();
    const out = [];
    for (const item of items) {
        if (!item || typeof item !== 'object') continue;
        const val = String(item[key] ?? '').trim().toLowerCase();
        if (val) {
            if (seen.has(val)) continue;
            seen.add(val);
        }
        out.push(item);
    }
    return out;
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

function statusPillHtml(status) {
    const map = {
        verified:       { cls: 'is-verified', dot: 'online',  label: 'Verified' },
        pending_review: { cls: 'is-pending',  dot: 'offline', label: 'Pending Review' },
        on_hold:        { cls: 'is-pending',  dot: 'offline', label: 'On Hold' },
        suspended:      { cls: 'is-pending text-danger', dot: 'offline', label: 'Suspended' },
        rejected:       { cls: 'is-pending text-muted-ink', dot: 'offline', label: 'Rejected' }
    };
    const s = map[status] || map.pending_review;
    return `<span class="lobey-status-pill ${s.cls}"><span class="status-dot ${s.dot}"></span>${s.label}</span>`;
}

function auditActionCategory(action = '') {
    const a = String(action).toLowerCase();
    if (a.includes('login')) return 'auth';
    if (a.startsWith('tenant_plan') || a.includes('recovery')) return 'plans';
    if (a.includes('impersonat') || a.includes('support')) return 'support';
    if (a.startsWith('tenant_')) return 'lifecycle';
    if (a.includes('curriculum') || a.includes('module') || a.includes('plan')) return 'registries';
    if (a.includes('banner')) return 'banners';
    return 'other';
}

function buildPlanDonutSvg(planMetrics, totalSchools) {
    const r = 46;
    const cx = 60;
    const cy = 60;
    const circ = 2 * Math.PI * r;
    const shades = ['#F3F2EE', '#A5ABB6', '#6C727F', '#454A55', '#2F343E'];

    if (totalSchools <= 0) {
        return `
            <svg viewBox="0 0 120 120" width="128" height="128" role="img" aria-label="No schools registered yet">
                <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="rgba(255,255,255,0.08)" stroke-width="12" />
                <text x="${cx}" y="${cy + 4}" text-anchor="middle" fill="#9296A0" font-size="11">0</text>
            </svg>
        `;
    }

    let offset = 0;
    const arcs = planMetrics.map((seg, i) => {
        const count = Number(seg.school_count || 0);
        if (count <= 0) return '';
        const len = (count / totalSchools) * circ;
        const dash = `${Math.max(0, len - 2).toFixed(2)} ${circ.toFixed(2)}`;
        const strokeOffset = (-offset).toFixed(2);
        offset += len;
        return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${shades[i % shades.length]}" stroke-width="12" stroke-dasharray="${dash}" stroke-dashoffset="${strokeOffset}" transform="rotate(-90 ${cx} ${cy})" />`;
    }).join('');

    return `
        <svg viewBox="0 0 120 120" width="128" height="128" role="img" aria-label="Schools by subscription tier">
            <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="rgba(255,255,255,0.06)" stroke-width="12" />
            ${arcs}
            <text x="${cx}" y="${cy - 2}" text-anchor="middle" fill="#F3F2EE" font-size="18" font-family="Instrument Serif, Georgia, serif">${totalSchools}</text>
            <text x="${cx}" y="${cy + 13}" text-anchor="middle" fill="#9296A0" font-size="8.5" letter-spacing="0.06em">SCHOOLS</text>
        </svg>
    `;
}

let activeOfficeKeyHandler = null;
let activeOfficeTablesObserver = null;

/**
 * Lobey OS - Office Superadmin Command Center (/admin)
 * Visual & architectural parity with the School Admin OS Dashboard:
 * persistent topbar, collapsible left sidebar, floating desktop dock, mobile tabbar,
 * Ctrl+K Office Navigator, analytics focus lenses, donut/bar visualizations & slide-overs.
 */
export async function renderSuperadminCommandCenter(root, { navigateTo, bindGlobalLinksAndLegals }) {
    if (activeOfficeKeyHandler) {
        document.removeEventListener('keydown', activeOfficeKeyHandler);
        activeOfficeKeyHandler = null;
    }

    let admin = null;
    let baseDomain = 'lobey.local';
    let scheme = window.location.protocol.replace(':', '') || 'http';
    let activeTab = 'overview';      // overview | tenants | registries | banners | audit
    let overviewLens = 'overview';   // overview | revenue | sync
    let registrySubtab = 'curricula';// curricula | modules | plans
    let pendingWorkflowModuleSlug = '';
    let pendingWorkflowCategory = '';
    let lastLoadedAt = null;
    let shellMounted = false;

    // Cached state
    let telemetry = null;
    let tenants = [];
    let registries = { curricula: [], modules: [], plans: [] };
    let banners = [];
    let auditLogs = [];
    let supportTickets = [];
    let supportKpis = { total: 0, open_queue: 0, waiting_school: 0, resolved_count: 0, urgent_high: 0, unread_count: 0 };
    let platformDocuments = [];
    let platformChangelogs = [];
    let activeContentSlug = 'terms_of_service';

    // Filters & Drawer state
    let tenantStatusFilter = 'all';
    let tenantPlanFilter = 'all';
    let tenantCurrFilter = 'all';
    let tenantQuery = '';
    let selectedTenantId = null;
    let editingCurriculumId = null;
    let editingModuleSlug = null;
    let editingPlanSlug = null;
    let editingBannerId = null;
    let auditQuery = '';
    let auditCategoryFilter = 'all';
    let supportStatusFilter = 'active';
    let supportPriorityFilter = 'all';
    let supportCategoryFilter = 'all';
    let supportQuery = '';
    let tenantsPage = 1;
    let tenantsPageSize = 15;
    let auditPage = 1;
    let auditPageSize = 20;

    function getAdminInitials() {
        const parts = String(admin?.full_name || admin?.email || 'LO').trim().split(/\s+/);
        return ((parts[0]?.[0] || 'L') + (parts[1]?.[0] || parts[0]?.[1] || 'O')).toUpperCase();
    }

    function startOfficePresence() {
        if (!admin?.id) return;
        presenceTracker.start({
            mode: 'superadmin',
            tenantId: null,
            operator: { id: admin.id, role: 'platform_superadmin', full_name: admin.full_name },
            sessionId: admin.session_id || null,
            authMethod: 'superadmin',
            onSessionInvalid: () => {
                localStorage.removeItem(OFFICE_TOKEN_KEY);
                admin = null;
                toast.warning('Office session ended', 'Your Superadmin session expired. Please sign in again.');
                renderOfficeLogin();
            }
        });
    }

    async function checkSession() {
        try {
            const me = await officeFetch('/api/v1/superadmin/auth/me');
            if (!me || me.authenticated === false || !me.admin) {
                admin = null;
                presenceTracker.stop({ silent: true });
                return false;
            }
            admin = me.admin;
            baseDomain = me.base_domain || baseDomain;
            scheme = me.scheme || scheme;
            startOfficePresence();
            return true;
        } catch {
            admin = null;
            presenceTracker.stop({ silent: true });
            return false;
        }
    }

    function renderOfficeLogin() {
        presenceTracker.stop({ silent: true });
        document.body.classList.remove('os-authenticated-shell');
        shellMounted = false;
        activeOfficeTablesObserver?.disconnect();
        activeOfficeTablesObserver = null;
        closeAllSlideOvers();
        root.innerHTML = `
            <div class="min-vh-100 d-flex flex-column justify-content-between p-4" style="background: var(--lobey-bg-canvas);">
                <header class="container d-flex justify-content-between align-items-center gap-2">
                    <a href="/" data-spa-link class="d-flex align-items-center gap-2 text-white fw-semibold text-decoration-none text-nowrap">
                        <img src="/assets/images/lobey-logo.png" alt="Lobey" width="48" height="30" style="width:48px;height:30px;object-fit:contain;" />
                        <span>Lobey <span class="text-subtle-ink fw-normal small ms-1 d-none d-sm-inline">Office Operations</span></span>
                    </a>
                    <a href="/" data-spa-link class="btn btn-ghost-minimal btn-sm px-3 text-nowrap">Back to Platform</a>
                </header>

                <main class="lobey-form-narrow my-auto py-4">
                    <div class="surface-card lp-liquid-glass p-4 p-md-5">
                        <div class="d-inline-flex align-items-center gap-2 lobey-pill mb-3">
                            ${renderIcon('shield-check', { size: 13 })}
                            <span>Internal Operations Console</span>
                        </div>
                        <h1 class="font-editorial h2 text-white mb-1">Superadmin Sign In</h1>
                        <p class="small text-muted-ink mb-4">
                            Every verification, plan override, support session, and registry edit is recorded in the immutable office audit trail.
                        </p>

                        <form id="office-login-form" novalidate>
                            <div class="mb-3">
                                <label for="off-email" class="lobey-label">Office Email</label>
                                <input id="off-email" name="email" type="email" required autocomplete="username" placeholder="admin@lobey.app" class="form-control lobey-input" />
                            </div>
                            <div class="mb-3">
                                <label for="off-pass" class="lobey-label">Password</label>
                                <div class="input-group">
                                    <input id="off-pass" name="password" type="password" required autocomplete="current-password" placeholder="\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022" class="form-control lobey-input" />
                                    <button type="button" class="btn btn-ghost-minimal px-3" data-toggle-secret="#off-pass" aria-label="Show password">
                                        ${renderIcon('eye', { size: 15 })}
                                    </button>
                                </div>
                            </div>
                            <div class="mb-4">
                                <label for="off-pin" class="lobey-label">Office 2FA PIN <span class="text-subtle-ink fw-normal">(4-6 digits)</span></label>
                                <input id="off-pin" name="office_pin" type="password" inputmode="numeric" maxlength="6" placeholder="0000" class="form-control lobey-input font-mono-subtle" />
                            </div>
                            <div id="office-login-err" class="small text-danger mb-3 d-none" role="alert"></div>
                            <button type="submit" id="office-login-btn" class="btn btn-primary-minimal w-100 py-2 d-inline-flex align-items-center justify-content-center gap-2">
                                ${renderIcon('lock', { size: 15 })}
                                <span>Enter Command Center</span>
                            </button>
                        </form>
                    </div>
                </main>

                <footer class="text-center small text-subtle-ink">Lobey Technologies \u00b7 Internal Operations</footer>
            </div>
        `;

        bindPasswordToggles(root);
        bindGlobalLinksAndLegals?.();

        root.querySelector('#office-login-form')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            const btn = root.querySelector('#office-login-btn');
            const errEl = root.querySelector('#office-login-err');
            errEl.classList.add('d-none');

            const fd = new FormData(e.target);
            setButtonLoading(btn, true, 'Verifying...');
            try {
                const res = await fetch('/api/v1/superadmin/auth/login', {
                    method: 'POST',
                    credentials: 'same-origin',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        email: String(fd.get('email') || '').trim(),
                        password: String(fd.get('password') || ''),
                        office_pin: String(fd.get('office_pin') || '').trim()
                    })
                });
                const data = await res.json();
                if (!res.ok) throw new Error(data.error || 'Authentication failed.');
                localStorage.setItem(OFFICE_TOKEN_KEY, data.token);
                admin = { ...data.admin, session_id: data.session?.session_id || '' };
                startOfficePresence();
                broadcastSessionEvent('login', { mode: 'superadmin', adminId: admin.id });
                toast.success('Command Center unlocked', `Signed in as ${admin.full_name}.`);
                await loadAllAndDraw();
            } catch (err) {
                errEl.textContent = err.message;
                errEl.classList.remove('d-none');
                setButtonLoading(btn, false);
            }
        });
    }

    async function loadActiveTabData() {
        try {
            if (activeTab === 'overview') {
                const [telRes, tRes] = await Promise.all([
                    officeFetch('/api/v1/superadmin/telemetry'),
                    tenants.length ? Promise.resolve({ tenants }) : officeFetch('/api/v1/superadmin/tenants').catch(() => ({ tenants: [] }))
                ]);
                telemetry = telRes;
                baseDomain = telemetry.base_domain || baseDomain;
                scheme = telemetry.scheme || scheme;
                if (tRes?.tenants) tenants = tRes.tenants;
            } else if (activeTab === 'tenants') {
                const [tRes, rRes] = await Promise.all([
                    officeFetch('/api/v1/superadmin/tenants'),
                    registries.plans.length ? Promise.resolve(registries) : officeFetch('/api/v1/superadmin/registries')
                ]);
                tenants = tRes.tenants || [];
                baseDomain = tRes.base_domain || baseDomain;
                scheme = tRes.scheme || scheme;
                registries = rRes;
            } else if (activeTab === 'registries') {
                const [rRes, tRes] = await Promise.all([
                    officeFetch('/api/v1/superadmin/registries'),
                    telemetry ? Promise.resolve(telemetry) : officeFetch('/api/v1/superadmin/telemetry').catch(() => null)
                ]);
                if (rRes) {
                    registries = {
                        curricula: dedupeByKey(rRes.curricula, 'code'),
                        modules: dedupeByKey(rRes.modules, 'slug'),
                        plans: dedupeByKey(rRes.plans, 'slug')
                    };
                }
                if (tRes) telemetry = tRes;
            } else if (activeTab === 'banners') {
                const [bRes, rRes] = await Promise.all([
                    officeFetch('/api/v1/superadmin/banners'),
                    registries.plans?.length ? Promise.resolve(registries) : officeFetch('/api/v1/superadmin/registries').catch(() => registries)
                ]);
                banners = Array.isArray(bRes?.banners) ? bRes.banners : [];
                if (rRes && Array.isArray(rRes.plans)) {
                    registries = {
                        curricula: dedupeByKey(rRes.curricula, 'code'),
                        modules: dedupeByKey(rRes.modules, 'slug'),
                        plans: dedupeByKey(rRes.plans, 'slug')
                    };
                }
            } else if (activeTab === 'audit') {
                const aRes = await officeFetch('/api/v1/superadmin/audit-logs?limit=200');
                auditLogs = aRes.logs || [];
            } else if (activeTab === 'support') {
                const sRes = await officeFetch('/api/v1/superadmin/support/tickets');
                supportTickets = sRes.tickets || [];
                supportKpis = sRes.kpis || supportKpis;
            } else if (activeTab === 'content') {
                const cRes = await officeFetch('/api/v1/superadmin/content');
                platformDocuments = cRes.documents || [];
            } else if (activeTab === 'changelogs') {
                const chRes = await officeFetch('/api/v1/superadmin/changelogs');
                platformChangelogs = chRes.changelogs || [];
            } else if (activeTab === 'workflows') {
                // Workflow Studio handles internal state loading
            }
            lastLoadedAt = new Date();
        } catch (err) {
            if (err.status === 401) {
                renderOfficeLogin();
                return false;
            }
            toast.error('Load failed', err.message);
        }
        return true;
    }

    async function switchOfficeSection(nextTab, { subtab = null, showSkeleton = true } = {}) {
        const tabChanged = activeTab !== nextTab || (subtab && registrySubtab !== subtab);
        activeTab = nextTab;
        if (subtab) registrySubtab = subtab;
        selectedTenantId = null;
        closeAllSlideOvers();
        const update = async () => {
            if (tabChanged || showSkeleton) {
                await loadAllAndDraw({ showTabSkeleton: showSkeleton });
            } else {
                drawActiveViewport();
            }
        };
        if (document.startViewTransition && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
            await document.startViewTransition(update).finished;
        } else {
            await update();
        }
    }

    async function jumpToTenants({ status = 'all', plan = 'all', tenantId = null } = {}) {
        activeTab = 'tenants';
        tenantStatusFilter = status;
        tenantPlanFilter = plan;
        selectedTenantId = tenantId;
        closeAllSlideOvers();
        await loadAllAndDraw({ showTabSkeleton: true });
    }

    function openOfficeNavigator() {
        const navActions = [
            { group: 'Platform', label: 'Executive Overview', subtitle: 'Telemetry, KPIs & sync health', icon: 'analytics', run: () => switchOfficeSection('overview') },
            { group: 'Platform', label: 'Schools & Verification Queue', subtitle: 'Approve, suspend, impersonate & override plans', icon: 'students', run: () => switchOfficeSection('tenants') },
            { group: 'Automation', label: 'Workflow Studio', subtitle: 'Visual n8n automations, webhooks & AI pipelines', icon: 'workflow', run: () => switchOfficeSection('workflows') },
            { group: 'Automation', label: 'School Module Integrations (20 Apps)', subtitle: 'Configure modules as n8n integrations or revert to native code', icon: 'sliders', run: () => { pendingWorkflowCategory = 'school_modules_hub'; switchOfficeSection('workflows'); } },
            { group: 'Operations', label: 'Support Relay Desk', subtitle: 'Answer school support tickets & live relays', icon: 'help-circle', run: () => switchOfficeSection('support') },
            { group: 'Registries', label: 'Curriculum Blueprints', subtitle: 'Global WAEC, IGCSE, IB & US presets', icon: 'academics', run: () => switchOfficeSection('registries', { subtab: 'curricula' }) },
            { group: 'Registries', label: 'App Store Catalog', subtitle: 'Manage global installable modules', icon: 'appstore', run: () => switchOfficeSection('registries', { subtab: 'modules' }) },
            { group: 'Registries', label: 'Subscription Plans & Pricing', subtitle: 'Configure landing page tiers & entitlements', icon: 'sparkles', run: () => switchOfficeSection('registries', { subtab: 'plans' }) },
            { group: 'Operations', label: 'Broadcast Banners', subtitle: 'Push platform notices to schools', icon: 'megaphone', run: () => switchOfficeSection('banners') },
            { group: 'Platform CMS', label: 'Legals & FAQs CMS', subtitle: 'Manage Terms, Privacy, NDPA compliance & FAQs', icon: 'file-text', run: () => switchOfficeSection('content') },
            { group: 'Platform CMS', label: "What's New Release Manager", subtitle: 'Draft and publish feature changelogs', icon: 'sparkles', run: () => switchOfficeSection('changelogs') },
            { group: 'Operations', label: 'Immutable Office Audit Log', subtitle: 'Inspect superadmin compliance trail', icon: 'file-text', run: () => switchOfficeSection('audit') },
            { group: 'Preferences', label: 'Customize Office & Layout', subtitle: 'Themes, navigation dock, density & card controls', icon: 'sliders', run: () => openOfficeCustomizer() },
            { group: 'Quick Actions', label: 'Provision New School', subtitle: 'Open onboarding wizard', icon: 'plus', run: () => navigateTo('/register') },
            { group: 'Quick Actions', label: 'Refresh Live Telemetry', subtitle: 'Reload active view metrics', icon: 'refresh', run: () => loadAllAndDraw({ showTabSkeleton: false }) }
        ];

        openSlideOver({
            title: 'Office Navigator',
            subtitle: 'Jump to any school workspace, registry, or command',
            kicker: 'SUPERADMIN NAVIGATOR',
            icon: 'compass',
            badge: 'Ctrl K',
            size: 'sm',
            bodyHtml: `
                <div class="mb-3">
                    <input id="office-nav-q" type="search" placeholder="Search school, subdomain, section, or action..." class="form-control lobey-input" autocomplete="off" />
                </div>
                <div id="office-nav-results" class="d-flex flex-column gap-1"></div>
            `,
            onMount: ({ bodyEl, close }) => {
                const input = bodyEl.querySelector('#office-nav-q');
                const listEl = bodyEl.querySelector('#office-nav-results');

                const renderList = () => {
                    const q = (input?.value || '').trim().toLowerCase();
                    const matchedSchools = tenants
                        .filter((t) => !q || `${t.school_name} ${t.subdomain} ${t.owner_email || ''}`.toLowerCase().includes(q))
                        .slice(0, q ? 8 : 4)
                        .map((t) => ({
                            group: 'Schools',
                            label: t.school_name,
                            subtitle: `${t.subdomain}.${baseDomain} \u00b7 ${t.plan_slug || 'starter'} \u00b7 ${t.verification_status}`,
                            icon: 'school',
                            run: () => jumpToTenants({ status: 'all', tenantId: t.id })
                        }));

                    const matchedActions = navActions.filter((a) => !q || `${a.label} ${a.subtitle} ${a.group}`.toLowerCase().includes(q));
                    const items = [...matchedSchools, ...matchedActions];

                    if (items.length === 0) {
                        listEl.innerHTML = `<div class="surface-inset p-4 text-center small text-muted-ink">No matching schools or commands.</div>`;
                        return;
                    }

                    let lastGroup = '';
                    listEl.innerHTML = items.map((it, idx) => {
                        const header = it.group !== lastGroup
                            ? `<div class="lobey-menu-label px-1 mt-2 mb-1">${escapeHtml(it.group)}</div>`
                            : '';
                        lastGroup = it.group;
                        return `
                            ${header}
                            <button type="button" class="lobey-option-card py-2 px-3 d-flex align-items-center gap-3 text-start office-nav-pick" data-idx="${idx}">
                                <span class="lobey-kpi-icon flex-shrink-0" style="width:30px;height:30px;">${renderIcon(it.icon, { size: 15 })}</span>
                                <span class="min-w-0 flex-grow-1">
                                    <span class="d-block small fw-semibold text-white text-truncate">${escapeHtml(it.label)}</span>
                                    <span class="d-block text-subtle-ink text-truncate" style="font-size:0.72rem;">${escapeHtml(it.subtitle)}</span>
                                </span>
                            </button>
                        `;
                    }).join('');

                    listEl.querySelectorAll('.office-nav-pick').forEach((btn) => {
                        btn.addEventListener('click', () => {
                            const chosen = items[Number(btn.dataset.idx)];
                            close();
                            chosen?.run?.();
                        });
                    });
                };

                renderList();
                input?.addEventListener('input', renderList);
                requestAnimationFrame(() => input?.focus());
            }
        });
    }

    function getActiveSectionMeta() {
        if (activeTab === 'overview') return { title: 'Executive Analytics', navKey: 'overview' };
        if (activeTab === 'tenants') return { title: 'Schools & Queue', navKey: 'tenants' };
        if (activeTab === 'workflows') return { title: 'Workflow Studio', navKey: 'workflows' };
        if (activeTab === 'registries') {
            if (registrySubtab === 'modules') return { title: 'App Store Catalog', navKey: 'registries:modules' };
            if (registrySubtab === 'plans') return { title: 'Plans & Pricing', navKey: 'registries:plans' };
            return { title: 'Curriculum Blueprints', navKey: 'registries:curricula' };
        }
        if (activeTab === 'banners') return { title: 'Broadcast Banners', navKey: 'banners' };
        if (activeTab === 'support') return { title: 'Support Relay Desk', navKey: 'support' };
        if (activeTab === 'content') return { title: 'Legals & FAQs CMS', navKey: 'content' };
        if (activeTab === 'changelogs') return { title: "What's New Manager", navKey: 'changelogs' };
        return { title: 'Office Audit Log', navKey: 'audit' };
    }

    function syncShellChrome() {
        const k = telemetry?.kpis || {};
        const pendingBadge = Number(k.pending_schools ?? tenants.filter((t) => ['pending_review', 'on_hold'].includes(t.verification_status)).length);
        const supportUnread = Number(supportKpis.unread_count || k.unread_support_tickets || 0);
        const { title, navKey } = getActiveSectionMeta();

        const titleEl = root.querySelector('#office-topbar-title');
        if (titleEl) titleEl.textContent = title;
        const mobileTitleEl = root.querySelector('#office-topbar-mobile-title');
        if (mobileTitleEl) mobileTitleEl.textContent = title;

        const syncLbl = root.querySelector('#office-sync-label');
        if (syncLbl) {
            syncLbl.textContent = lastLoadedAt
                ? `Synced ${lastLoadedAt.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`
                : 'Live';
        }

        const pendingEl = root.querySelector('#office-sb-pending-badge');
        if (pendingEl) {
            pendingEl.textContent = String(pendingBadge);
            pendingEl.classList.toggle('d-none', pendingBadge <= 0);
        }

        const supportEl = root.querySelector('#office-sb-support-badge');
        if (supportEl) {
            supportEl.textContent = String(supportUnread);
            supportEl.classList.toggle('d-none', supportUnread <= 0);
        }

        root.querySelectorAll('[data-office-nav]').forEach((el) => {
            const target = el.dataset.officeNav;
            const match = target === navKey || (target === 'registries' && activeTab === 'registries');
            el.classList.toggle('active', match);
        });
    }

    function saveOfficePreferences(patch = {}) {
        const next = { ...getOfficePreferences(), ...patch };
        try {
            localStorage.setItem(OFFICE_PREFS_KEY, JSON.stringify(next));
        } catch {}
        applyOfficePreferences(next);
        return next;
    }

    function applyOfficePreferences(prefs = getOfficePreferences()) {
        applyOfficeTheme(prefs.theme);
        applyWorkspaceNavLayout({
            navLayout: prefs.navLayout,
            dockSize: prefs.dockSize,
            autoHide: prefs.autoHideDock
        });
        document.body.classList.toggle('lobey-table-compact', prefs.tableDensity === 'compact');
        renderOfficeDockMarkup();
    }

    function renderOfficeDockMarkup() {
        const dockEl = root.querySelector('#office-dock-items');
        if (!dockEl) return;
        const prefs = getOfficePreferences();
        const byId = new Map(OFFICE_APPS.map((a) => [a.id, a]));
        const pinnedApps = prefs.pinnedOfficeApps.map((id) => byId.get(id)).filter(Boolean);

        dockEl.innerHTML = `
            <button type="button" id="office-dock-nav-btn" class="os-dock-item" data-tooltip="Office Navigator" data-tooltip-kbd="Ctrl K" data-tooltip-pos="top" aria-label="Office Navigator">
                ${renderIcon('compass', { size: 18 })}
            </button>
            <span class="os-dock-divider" aria-hidden="true"></span>
            ${pinnedApps.map((app) => `
                <button type="button" class="os-dock-item ${activeTab === app.id || (activeTab === 'registries' && app.id.startsWith('registries:') && app.id.endsWith(registrySubtab)) ? 'active' : ''}" data-office-nav="${escapeHtml(app.id)}" data-tooltip="${escapeHtml(app.name)}" data-tooltip-pos="top" aria-label="${escapeHtml(app.name)}">
                    ${renderIcon(app.icon, { size: 18 })}
                </button>
            `).join('')}
            <span class="os-dock-divider" aria-hidden="true"></span>
            <button type="button" id="office-dock-customize-btn" class="os-dock-item" data-tooltip="Customize Office &amp; Layout" data-tooltip-pos="top" aria-label="Customize office &amp; layout">
                ${renderIcon('sliders', { size: 18 })}
            </button>
        `;

        dockEl.querySelector('#office-dock-nav-btn')?.addEventListener('click', openOfficeNavigator);
        dockEl.querySelector('#office-dock-customize-btn')?.addEventListener('click', openOfficeCustomizer);
        dockEl.querySelectorAll('[data-office-nav]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const nav = btn.dataset.officeNav;
                if (nav.startsWith('registries:')) {
                    switchOfficeSection('registries', { subtab: nav.split(':')[1] });
                } else {
                    switchOfficeSection(nav);
                }
            });
        });
    }

    function openOfficeCustomizer() {
        let currentPrefs = getOfficePreferences();

        openSlideOver({
            title: 'Customize Office & Layout',
            subtitle: 'Appearance themes, floating dock personalization & executive controls',
            kicker: 'OFFICE PREFERENCES',
            icon: 'sliders',
            size: 'md',
            expandable: true,
            bodyHtml: `<div id="office-customizer-mount"></div>`,
            footerHtml: `
                <button type="button" id="office-cust-reset-btn" class="btn btn-ghost-minimal btn-sm px-3">Reset Defaults</button>
                <button type="button" class="btn btn-primary-minimal btn-sm px-4" data-drawer-close>Done</button>
            `,
            onMount: ({ bodyEl }) => {
                const mount = bodyEl.querySelector('#office-customizer-mount');

                function draw() {
                    const prefs = currentPrefs;
                    const pinnedSet = new Set(prefs.pinnedOfficeApps);
                    const byId = new Map(OFFICE_APPS.map((a) => [a.id, a]));
                    const orderedApps = [
                        ...prefs.pinnedOfficeApps.map((id) => byId.get(id)).filter(Boolean),
                        ...OFFICE_APPS.filter((a) => !pinnedSet.has(a.id))
                    ];

                    mount.innerHTML = `
                        <!-- 1. Appearance Theme (Parity with School Admin) -->
                        <div class="mb-4">
                            <div class="lobey-label mb-2">Appearance Theme</div>
                            <div class="row g-2">
                                ${LOBEY_THEMES.map((th) => `
                                    <div class="col-6 col-sm-4">
                                        <button type="button" class="lobey-option-card w-100 text-start p-2 h-100 ${prefs.theme === th.id ? 'active' : ''}" data-oc-theme="${th.id}">
                                            <div class="d-flex align-items-center justify-content-between mb-2">
                                                <span style="width:22px; height:22px; border-radius:50%; background:${th.swatch}; display:inline-block; border:1px solid rgba(255,255,255,0.2);"></span>
                                                ${prefs.theme === th.id ? renderIcon('check', { size: 14, className: 'text-warning' }) : ''}
                                            </div>
                                            <div class="small fw-semibold text-white">${escapeHtml(th.label)}</div>
                                            <div class="text-subtle-ink" style="font-size:0.68rem;">${escapeHtml(th.id === 'default' ? 'Calm Dark Obsidian' : `${th.label} Tone`)}</div>
                                        </button>
                                    </div>
                                `).join('')}
                            </div>
                        </div>

                        <!-- 2. Navigation Layout & Floating Dock -->
                        <div class="mb-4">
                            <div class="lobey-label mb-2">Navigation Layout (Desktop)</div>
                            <div class="row g-2 mb-3">
                                ${[
                                    { id: 'both', label: 'Both', desc: 'Sidebar + Floating Dock', icon: 'layers' },
                                    { id: 'dock', label: 'Dock Only', desc: 'Full canvas + Dock', icon: 'dock' },
                                    { id: 'sidebar', label: 'Sidebar Only', desc: 'Left rail only', icon: 'panel-right' }
                                ].map((opt) => `
                                    <div class="col-4">
                                        <button type="button" class="lobey-option-card w-100 text-start p-2 px-3 h-100 ${prefs.navLayout === opt.id ? 'active' : ''}" data-oc-layout="${opt.id}">
                                            <div class="mb-1 text-white">${renderIcon(opt.icon, { size: 16 })}</div>
                                            <div class="small fw-semibold text-white">${escapeHtml(opt.label)}</div>
                                            <div class="text-subtle-ink" style="font-size:0.68rem;line-height:1.3;">${escapeHtml(opt.desc)}</div>
                                        </button>
                                    </div>
                                `).join('')}
                            </div>

                            <div class="surface-inset p-3 mb-2 d-flex flex-wrap justify-content-between align-items-center gap-2 ${prefs.navLayout === 'sidebar' ? 'opacity-50' : ''}">
                                <span class="small text-white">Dock Icon Size</span>
                                <div class="lobey-subtabs" role="radiogroup" aria-label="Dock size">
                                    ${[
                                        { id: 'sm', label: 'Compact' },
                                        { id: 'md', label: 'Standard' },
                                        { id: 'lg', label: 'Large' }
                                    ].map((s) => `
                                        <button type="button" class="lobey-subtab ${prefs.dockSize === s.id ? 'active' : ''}" data-oc-size="${s.id}" style="padding:0.24rem 0.65rem;font-size:0.74rem;">
                                            ${s.label}
                                        </button>
                                    `).join('')}
                                </div>
                            </div>

                            <label class="surface-inset p-3 d-flex justify-content-between align-items-center gap-2 mb-0 ${prefs.navLayout === 'sidebar' ? 'opacity-50' : ''}" style="cursor:pointer;">
                                <div>
                                    <div class="small text-white">Auto-Hide Floating Dock</div>
                                    <div class="text-subtle-ink" style="font-size:0.72rem;">Reveals dock on mouse hover near bottom edge</div>
                                </div>
                                <input type="checkbox" id="oc-autohide" class="form-check-input" ${prefs.autoHideDock ? 'checked' : ''} />
                            </label>
                        </div>

                        <!-- 3. Pinned Office Dock Apps -->
                        <div class="mb-4 ${prefs.navLayout === 'sidebar' ? 'opacity-50' : ''}">
                            <div class="d-flex justify-content-between align-items-center mb-2">
                                <span class="lobey-label mb-0">Pinned Office Apps</span>
                                <span class="text-subtle-ink small font-mono-subtle">${pinnedSet.size} of ${OFFICE_APPS.length} pinned</span>
                            </div>
                            <div class="d-flex flex-column gap-2">
                                ${orderedApps.map((app, idx) => {
                                    const isPinned = pinnedSet.has(app.id);
                                    return `
                                        <div class="surface-inset p-2 px-3 d-flex align-items-center justify-content-between gap-2">
                                            <div class="d-flex align-items-center gap-2 min-w-0">
                                                <span class="text-white flex-shrink-0">${renderIcon(app.icon, { size: 16 })}</span>
                                                <div class="min-w-0">
                                                    <div class="small fw-medium text-white text-truncate">${escapeHtml(app.name)}</div>
                                                    <div class="text-subtle-ink font-mono-subtle" style="font-size:0.68rem;">${escapeHtml(app.category)}</div>
                                                </div>
                                            </div>
                                            <div class="d-flex align-items-center gap-2 flex-shrink-0">
                                                ${isPinned ? `
                                                    <button type="button" class="lobey-icon-btn oc-app-more-menu" data-oc-app="${escapeHtml(app.id)}" data-tooltip="Reorder app" aria-label="Reorder app" aria-haspopup="menu" aria-expanded="false">
                                                        ${renderIcon('more-vertical', { size: 14 })}
                                                    </button>
                                                ` : ''}
                                                <button type="button" class="btn ${isPinned ? 'btn-ghost-minimal' : 'btn-primary-minimal'} btn-sm py-0 px-2 font-mono-subtle oc-toggle-pin" data-oc-app="${escapeHtml(app.id)}" style="font-size:0.72rem;">
                                                    ${isPinned ? 'Unpin' : 'Pin to Dock'}
                                                </button>
                                            </div>
                                        </div>
                                    `;
                                }).join('')}
                            </div>
                        </div>

                        <!-- 4. Dashboard View & Table Density Preferences -->
                        <div class="mb-4">
                            <div class="lobey-label mb-2">Executive Analytics &amp; Table Density</div>
                            <div class="surface-inset p-3 mb-2 d-flex justify-content-between align-items-center gap-2">
                                <div>
                                    <div class="small text-white">Table Row Density</div>
                                    <div class="text-subtle-ink" style="font-size:0.72rem;">Adjust line height across all platform directory tables</div>
                                </div>
                                <div class="lobey-subtabs" role="radiogroup" aria-label="Table density">
                                    <button type="button" class="lobey-subtab ${prefs.tableDensity === 'comfortable' ? 'active' : ''}" data-oc-density="comfortable" style="padding:0.24rem 0.65rem;font-size:0.74rem;">Comfortable</button>
                                    <button type="button" class="lobey-subtab ${prefs.tableDensity === 'compact' ? 'active' : ''}" data-oc-density="compact" style="padding:0.24rem 0.65rem;font-size:0.74rem;">Compact</button>
                                </div>
                            </div>

                            <div class="surface-inset p-3 mb-2 d-flex justify-content-between align-items-center gap-2">
                                <div>
                                    <div class="small text-white">Default Overview Lens</div>
                                    <div class="text-subtle-ink" style="font-size:0.72rem;">Default view loaded on Executive Analytics</div>
                                </div>
                                <select id="oc-default-lens" class="form-select form-select-sm lobey-input w-auto">
                                    <option value="overview" ${prefs.defaultOverviewLens === 'overview' ? 'selected' : ''}>Executive Summary</option>
                                    <option value="revenue" ${prefs.defaultOverviewLens === 'revenue' ? 'selected' : ''}>ARR &amp; Revenue</option>
                                    <option value="sync" ${prefs.defaultOverviewLens === 'sync' ? 'selected' : ''}>Sync Telemetry</option>
                                </select>
                            </div>

                            <div class="surface-inset p-3 d-flex flex-column gap-2">
                                <div class="small fw-medium text-white mb-1">KPI Metric Cards Visibility</div>
                                ${[
                                    { key: 'verified_schools', label: 'Total Schools & Verification Pipeline' },
                                    { key: 'platform_revenue', label: 'Est. Termly SaaS Revenue & Volume' },
                                    { key: 'total_students',   label: 'Active Population (Students & Staff)' },
                                    { key: 'support_queue',    label: 'Sync Success Rate & Throughput' },
                                ].map((kpi) => `
                                    <label class="d-flex align-items-center justify-content-between gap-2 mb-0" style="cursor:pointer;">
                                        <span class="small text-muted-ink">${escapeHtml(kpi.label)}</span>
                                        <input type="checkbox" class="form-check-input oc-kpi-toggle" data-oc-kpi="${kpi.key}" ${prefs.kpiVisibility[kpi.key] !== false ? 'checked' : ''} />
                                    </label>
                                `).join('')}
                            </div>
                        </div>
                    `;

                    // Theme clicks
                    mount.querySelectorAll('[data-oc-theme]').forEach((btn) => {
                        btn.addEventListener('click', () => {
                            currentPrefs = saveOfficePreferences({ theme: btn.dataset.ocTheme });
                            draw();
                        });
                    });

                    // Layout clicks
                    mount.querySelectorAll('[data-oc-layout]').forEach((btn) => {
                        btn.addEventListener('click', () => {
                            currentPrefs = saveOfficePreferences({ navLayout: btn.dataset.ocLayout });
                            draw();
                        });
                    });

                    // Size clicks
                    mount.querySelectorAll('[data-oc-size]').forEach((btn) => {
                        btn.addEventListener('click', () => {
                            currentPrefs = saveOfficePreferences({ dockSize: btn.dataset.ocSize });
                            draw();
                        });
                    });

                    // Auto-hide checkbox
                    mount.querySelector('#oc-autohide')?.addEventListener('change', (e) => {
                        currentPrefs = saveOfficePreferences({ autoHideDock: e.target.checked });
                        draw();
                    });

                    // Pin toggle
                    mount.querySelectorAll('.oc-toggle-pin').forEach((btn) => {
                        btn.addEventListener('click', () => {
                            const appId = btn.dataset.ocApp;
                            const curPinned = [...currentPrefs.pinnedOfficeApps];
                            const idx = curPinned.indexOf(appId);
                            if (idx >= 0) {
                                if (curPinned.length <= 2) {
                                    toast.warning('Minimum apps', 'Keep at least 2 apps pinned to the dock.');
                                    return;
                                }
                                curPinned.splice(idx, 1);
                            } else {
                                curPinned.push(appId);
                            }
                            currentPrefs = saveOfficePreferences({ pinnedOfficeApps: curPinned });
                            draw();
                        });
                    });

                    // Reorder app menu
                    mount.querySelectorAll('.oc-app-more-menu').forEach((btn) => {
                        btn.addEventListener('click', (e) => {
                            const appId = btn.dataset.ocApp;
                            const cur = [...currentPrefs.pinnedOfficeApps];
                            const idx = cur.indexOf(appId);
                            openMenu({
                                trigger: e.currentTarget,
                                width: 170,
                                items: [
                                    {
                                        label: 'Move Up',
                                        icon: 'arrow-up',
                                        disabled: idx <= 0,
                                        onSelect: () => {
                                            if (idx > 0) {
                                                const tmp = cur[idx - 1];
                                                cur[idx - 1] = cur[idx];
                                                cur[idx] = tmp;
                                                currentPrefs = saveOfficePreferences({ pinnedOfficeApps: cur });
                                                draw();
                                            }
                                        }
                                    },
                                    {
                                        label: 'Move Down',
                                        icon: 'arrow-down',
                                        disabled: idx === -1 || idx >= cur.length - 1,
                                        onSelect: () => {
                                            if (idx >= 0 && idx < cur.length - 1) {
                                                const tmp = cur[idx + 1];
                                                cur[idx + 1] = cur[idx];
                                                cur[idx] = tmp;
                                                currentPrefs = saveOfficePreferences({ pinnedOfficeApps: cur });
                                                draw();
                                            }
                                        }
                                    }
                                ]
                            });
                        });
                    });

                    // Table density
                    mount.querySelectorAll('[data-oc-density]').forEach((btn) => {
                        btn.addEventListener('click', () => {
                            currentPrefs = saveOfficePreferences({ tableDensity: btn.dataset.ocDensity });
                            draw();
                            const _tabBody = root.querySelector('#office-tab-body');
                            if (activeTab === 'overview') { if (_tabBody) renderOverviewTab(_tabBody); }
                            else if (activeTab === 'tenants') { if (_tabBody) renderTenantsTab(_tabBody); }
                        });
                    });

                    // Default lens
                    mount.querySelector('#oc-default-lens')?.addEventListener('change', (e) => {
                        currentPrefs = saveOfficePreferences({ defaultOverviewLens: e.target.value });
                    });

                    // KPI toggles
                    mount.querySelectorAll('.oc-kpi-toggle').forEach((chk) => {
                        chk.addEventListener('change', () => {
                            const kpiKey = chk.dataset.ocKpi;
                            const updated = { ...currentPrefs.kpiVisibility, [kpiKey]: chk.checked };
                            currentPrefs = saveOfficePreferences({ kpiVisibility: updated });
                            if (activeTab === 'overview') renderOverviewTab(root.querySelector('#office-tab-body'));
                        });
                    });
                }

                draw();

                bodyEl.querySelector('#office-cust-reset-btn')?.addEventListener('click', () => {
                    currentPrefs = saveOfficePreferences({ ...DEFAULT_OFFICE_PREFS });
                    draw();
                    toast.success('Office preferences reset', 'Defaults restored.');
                    if (activeTab === 'overview') renderOverviewTab(root.querySelector('#office-tab-body'));
                });
            }
        });
    }

    // ========================================================================
    // OS SHELL CHROME (Exact sibling of School Admin Dashboard in app.js)
    // ========================================================================
    function mountShellOnce() {
        if (shellMounted && root.querySelector('#office-tab-body')) {
            syncShellChrome();
            return;
        }
        shellMounted = true;

        const sidebarCollapsed = localStorage.getItem('lobey-office-sidebar-collapsed') === '1';
        const dockHidden = getOfficePreferences().navLayout === 'sidebar';
        document.body.classList.add('os-authenticated-shell');
        document.body.classList.toggle('os-dock-hidden', dockHidden);
        const initials = getAdminInitials();
        const firstName = String(admin?.full_name || 'Superadmin').split(' ')[0];

        root.innerHTML = `
            <a href="#office-tab-body" class="skip-link">Skip to content</a>
            <div class="os-shell office-shell">
                <!-- Persistent Top OS Bar -->
                <header class="os-topbar office-topbar no-print">
                    <div class="d-flex align-items-center gap-2 gap-md-3 min-w-0">
                        <button type="button" id="office-sidebar-toggle" class="lobey-icon-btn" data-tooltip="Toggle Sidebar" data-tooltip-pos="bottom" aria-label="Toggle sidebar navigation" aria-expanded="false" aria-controls="office-sidebar">
                            ${renderIcon('menu', { size: 18 })}
                        </button>

                        <button type="button" id="office-brand-home" class="btn btn-link p-0 d-flex align-items-center gap-2 text-decoration-none min-w-0 border-0">
                            <img src="/assets/images/lobey-logo.png" alt="Lobey" width="48" height="30" style="width:48px;height:30px;object-fit:contain;" />
                            <span id="office-topbar-mobile-title" class="small fw-semibold text-white text-truncate d-md-none">Executive Analytics</span>
                        </button>
                        <span id="office-topbar-title" class="small fw-semibold text-white text-truncate d-none d-lg-inline">Executive Analytics</span>
                    </div>

                    <div class="d-flex align-items-center gap-2 flex-shrink-0">
                        <button type="button" id="office-nav-trigger" class="os-nav-trigger" data-tooltip="Search Schools & Commands" data-tooltip-kbd="Ctrl K" data-tooltip-pos="bottom" aria-label="Open Office Navigator">
                            ${renderIcon('search', { size: 15 })}
                            <span class="d-none d-md-inline">Search</span>
                            <span class="sys-nav-kbd d-none d-lg-inline">Ctrl K</span>
                        </button>

                        <button type="button" id="office-quick-actions-btn" class="lobey-icon-btn" data-tooltip="Quick Actions" data-tooltip-pos="bottom" aria-label="Quick actions menu" aria-haspopup="menu" aria-expanded="false">
                            ${renderIcon('plus', { size: 17 })}
                        </button>

                        <button type="button" id="office-customize-btn" class="lobey-icon-btn" data-tooltip="Customize Office &amp; Layout" data-tooltip-pos="bottom" aria-label="Customize office &amp; layout">
                            ${renderIcon('sliders', { size: 16 })}
                        </button>

                        <button type="button" id="office-sync-pill" class="lobey-status-pill is-verified border-0" data-tooltip="Click to refresh live telemetry" data-tooltip-pos="bottom" style="cursor:pointer;">
                            <span class="status-dot online"></span>
                            <span id="office-sync-label" class="d-none d-sm-inline">Live</span>
                        </button>

                        <div class="ps-2 border-start border-secondary border-opacity-25">
                            <button type="button" id="office-account-menu-btn" class="os-account-pill" aria-haspopup="menu" aria-expanded="false" aria-label="Superadmin account & theme menu">
                                <span class="lobey-operator-avatar" style="width:26px;height:26px;font-size:0.68rem;">${escapeHtml(initials)}</span>
                                <span class="d-none d-md-inline small fw-medium text-white">${escapeHtml(firstName)}</span>
                                ${renderIcon('chevron-down', { size: 14, className: 'text-subtle-ink' })}
                            </button>
                        </div>
                    </div>
                </header>

                <!-- Collapsible Left Sidebar + Full-Height Active Viewport -->
                <div class="os-body-frame">
                    <div class="os-sidebar-backdrop no-print" id="office-sidebar-backdrop"></div>

                    <aside class="os-sidebar no-print ${sidebarCollapsed ? 'collapsed' : ''}" id="office-sidebar" aria-label="Office superadmin sidebar">
                        <nav class="os-sb-nav">
                            <div class="os-sb-group-label">Platform</div>
                            <button type="button" class="os-sb-link w-100 border-0 bg-transparent text-start" data-office-nav="overview" data-tooltip="Executive Analytics" data-tooltip-pos="right">
                                <span class="os-sb-icon">${renderIcon('analytics', { size: 17 })}</span>
                                <span class="os-sb-text flex-grow-1">Executive Analytics</span>
                            </button>
                            <button type="button" class="os-sb-link w-100 border-0 bg-transparent text-start" data-office-nav="tenants" data-tooltip="Schools & Queue" data-tooltip-pos="right">
                                <span class="os-sb-icon">${renderIcon('students', { size: 17 })}</span>
                                <span class="os-sb-text flex-grow-1">Schools &amp; Queue</span>
                                <span id="office-sb-pending-badge" class="os-sb-badge section-badge-code d-none">0</span>
                            </button>

                            <div class="os-sb-group-label">Global Registries</div>
                            <button type="button" class="os-sb-link w-100 border-0 bg-transparent text-start" data-office-nav="registries:curricula" data-tooltip="Curriculum Blueprints" data-tooltip-pos="right">
                                <span class="os-sb-icon">${renderIcon('academics', { size: 17 })}</span>
                                <span class="os-sb-text flex-grow-1">Curricula</span>
                            </button>
                            <button type="button" class="os-sb-link w-100 border-0 bg-transparent text-start" data-office-nav="registries:modules" data-tooltip="App Store Catalog" data-tooltip-pos="right">
                                <span class="os-sb-icon">${renderIcon('appstore', { size: 17 })}</span>
                                <span class="os-sb-text flex-grow-1">App Store Catalog</span>
                            </button>
                            <button type="button" class="os-sb-link w-100 border-0 bg-transparent text-start" data-office-nav="registries:plans" data-tooltip="Plans & Pricing" data-tooltip-pos="right">
                                <span class="os-sb-icon">${renderIcon('sparkles', { size: 17 })}</span>
                                <span class="os-sb-text flex-grow-1">Plans &amp; Pricing</span>
                            </button>

                            <div class="os-sb-group-label">System &amp; Studio</div>
                            <button type="button" class="os-sb-link w-100 border-0 bg-transparent text-start" data-office-nav="workflows" data-tooltip="Workflow Studio" data-tooltip-pos="right">
                                <span class="os-sb-icon">${renderIcon('workflow', { size: 17 })}</span>
                                <span class="os-sb-text flex-grow-1">Workflow Studio</span>
                            </button>

                            <div class="os-sb-group-label">Platform CMS</div>
                            <button type="button" class="os-sb-link w-100 border-0 bg-transparent text-start" data-office-nav="content" data-tooltip="Legals &amp; FAQs CMS" data-tooltip-pos="right">
                                <span class="os-sb-icon">${renderIcon('file-text', { size: 17 })}</span>
                                <span class="os-sb-text flex-grow-1">Legals &amp; FAQs</span>
                            </button>
                            <button type="button" class="os-sb-link w-100 border-0 bg-transparent text-start" data-office-nav="changelogs" data-tooltip="What's New Manager" data-tooltip-pos="right">
                                <span class="os-sb-icon">${renderIcon('sparkles', { size: 17 })}</span>
                                <span class="os-sb-text flex-grow-1">What's New</span>
                            </button>

                            <div class="os-sb-group-label">Operations</div>
                            <button type="button" class="os-sb-link w-100 border-0 bg-transparent text-start" data-office-nav="support" data-tooltip="Support Relay Desk" data-tooltip-pos="right">
                                <span class="os-sb-icon">${renderIcon('help-circle', { size: 17 })}</span>
                                <span class="os-sb-text flex-grow-1">Support Relay</span>
                                <span id="office-sb-support-badge" class="os-sb-badge section-badge-code d-none">0</span>
                            </button>
                            <button type="button" class="os-sb-link w-100 border-0 bg-transparent text-start" data-office-nav="banners" data-tooltip="Broadcast Banners" data-tooltip-pos="right">
                                <span class="os-sb-icon">${renderIcon('megaphone', { size: 17 })}</span>
                                <span class="os-sb-text flex-grow-1">Broadcast Banners</span>
                            </button>
                            <button type="button" class="os-sb-link w-100 border-0 bg-transparent text-start" data-office-nav="audit" data-tooltip="Office Audit Log" data-tooltip-pos="right">
                                <span class="os-sb-icon">${renderIcon('file-text', { size: 17 })}</span>
                                <span class="os-sb-text flex-grow-1">Audit Log</span>
                            </button>
                        </nav>

                        <div class="os-sb-footer">
                            <button type="button" id="office-sidebar-collapse-btn" class="os-sb-link w-100 border-0 bg-transparent d-none d-lg-flex" data-tooltip="${sidebarCollapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}" data-tooltip-pos="right">
                                <span class="os-sb-icon" id="office-sb-collapse-icon">${renderIcon(sidebarCollapsed ? 'sidebar-expand' : 'sidebar-collapse', { size: 17 })}</span>
                                <span class="os-sb-text">Collapse Sidebar</span>
                            </button>
                            <a href="/" data-spa-link class="os-sb-link" data-tooltip="Public Landing Page" data-tooltip-pos="right">
                                <span class="os-sb-icon">${renderIcon('globe', { size: 17 })}</span>
                                <span class="os-sb-text">Public Landing</span>
                            </a>
                        </div>
                    </aside>

                    <!-- Active App Full-Height Viewport -->
                    <main id="office-tab-body" class="os-viewport"></main>
                </div>

                <!-- Desktop Floating Quick-Switch Dock -->
                <nav class="os-dock-wrap no-print" aria-label="Office quick-switch dock">
                    <div class="os-dock" id="office-dock-items">
                    </div>
                </nav>

                <!-- Mobile Bottom Navigation Bar (< 768px) -->
                <nav class="os-mobile-tabbar office-mobile-tabbar no-print" aria-label="Mobile office navigation">
                    <button type="button" class="os-mobile-tab" data-office-nav="overview">
                        ${renderIcon('analytics', { size: 19 })}
                        <span>Overview</span>
                    </button>
                    <button type="button" class="os-mobile-tab" data-office-nav="tenants">
                        ${renderIcon('students', { size: 19 })}
                        <span>Schools</span>
                    </button>
                    <button type="button" class="os-mobile-tab" data-office-nav="registries:plans">
                        ${renderIcon('sparkles', { size: 19 })}
                        <span>Plans</span>
                    </button>
                    <button type="button" id="office-mobile-menu-btn" class="os-mobile-tab" aria-expanded="false" aria-controls="office-sidebar" aria-label="Open all office sections">
                        ${renderIcon('menu', { size: 19 })}
                        <span>More</span>
                    </button>
                </nav>
            </div>
        `;

        const labelOfficeTables = (container) => {
            const tables = [];
            if (container.matches?.('table')) tables.push(container);
            tables.push(...container.querySelectorAll('table'));
            tables.forEach((table) => {
                const headers = [...table.querySelectorAll('thead tr:last-child th')]
                    .map((header) => header.textContent.replace(/\s+/g, ' ').trim());
                if (!headers.length) return;
                table.classList.add('office-mobile-card-table');
                table.querySelectorAll('tbody tr').forEach((row) => {
                    const cells = [...row.children].filter((cell) => cell.matches('td'));
                    if (cells.length !== headers.length) return;
                    cells.forEach((cell, index) => cell.setAttribute('data-label', headers[index]));
                });
            });
        };
        labelOfficeTables(root);
        activeOfficeTablesObserver?.disconnect();
        activeOfficeTablesObserver = new MutationObserver((records) => {
            records.forEach((record) => record.addedNodes.forEach((node) => {
                if (node instanceof Element) labelOfficeTables(node);
            }));
        });
        activeOfficeTablesObserver.observe(root, { childList: true, subtree: true });

        bindGlobalLinksAndLegals?.();
        applyOfficePreferences();

        const sidebarEl = root.querySelector('#office-sidebar');
        const backdropEl = root.querySelector('#office-sidebar-backdrop');
        const mobileMenuBtn = root.querySelector('#office-mobile-menu-btn');
        const sidebarToggleBtn = root.querySelector('#office-sidebar-toggle');
        sidebarToggleBtn?.setAttribute('aria-expanded', String(window.innerWidth >= 992 && !sidebarEl?.classList.contains('collapsed')));
        const setMobileNavigationOpen = (open) => {
            sidebarEl?.classList.toggle('mobile-open', open);
            backdropEl?.classList.toggle('open', open);
            mobileMenuBtn?.setAttribute('aria-expanded', String(open));
            sidebarToggleBtn?.setAttribute('aria-expanded', String(open));
        };
        const closeMobileSidebar = () => {
            setMobileNavigationOpen(false);
        };
        const toggleSidebar = () => {
            if (window.innerWidth < 992) {
                setMobileNavigationOpen(!sidebarEl?.classList.contains('mobile-open'));
            } else {
                const collapsed = !sidebarEl?.classList.contains('collapsed');
                sidebarEl?.classList.toggle('collapsed', collapsed);
                sidebarToggleBtn?.setAttribute('aria-expanded', String(!collapsed));
                localStorage.setItem('lobey-office-sidebar-collapsed', collapsed ? '1' : '0');
                const cBtn = root.querySelector('#office-sidebar-collapse-btn');
                const iconSlot = root.querySelector('#office-sb-collapse-icon');
                if (iconSlot) iconSlot.innerHTML = renderIcon(collapsed ? 'sidebar-expand' : 'sidebar-collapse', { size: 17 });
                if (cBtn) cBtn.setAttribute('data-tooltip', collapsed ? 'Expand Sidebar' : 'Collapse Sidebar');
            }
        };

        root.querySelector('#office-sidebar-toggle')?.addEventListener('click', toggleSidebar);
        root.querySelector('#office-sidebar-collapse-btn')?.addEventListener('click', toggleSidebar);
        backdropEl?.addEventListener('click', closeMobileSidebar);
        root.querySelector('#office-brand-home')?.addEventListener('click', () => switchOfficeSection('overview'));
        root.querySelector('#office-nav-trigger')?.addEventListener('click', openOfficeNavigator);
        root.querySelector('#office-customize-btn')?.addEventListener('click', openOfficeCustomizer);
        root.querySelector('#office-dock-nav-btn')?.addEventListener('click', openOfficeNavigator);
        mobileMenuBtn?.addEventListener('click', toggleSidebar);

        root.querySelector('#office-sync-pill')?.addEventListener('click', async () => {
            await loadAllAndDraw({ showTabSkeleton: false });
            toast.info('Refreshed', 'Latest platform telemetry synchronized.');
        });

        root.querySelectorAll('[data-office-nav]').forEach((btn) => {
            btn.addEventListener('click', () => {
                closeMobileSidebar();
                const nav = btn.dataset.officeNav;
                if (nav.startsWith('registries:')) {
                    switchOfficeSection('registries', { subtab: nav.split(':')[1] });
                } else {
                    switchOfficeSection(nav);
                }
            });
        });

        // Quick Actions Menu (+)
        root.querySelector('#office-quick-actions-btn')?.addEventListener('click', (e) => {
            openMenu({
                trigger: e.currentTarget,
                width: 248,
                items: [
                    { type: 'label', label: 'Platform Quick Actions' },
                    { label: 'Provision New School', subtitle: 'Launch onboarding wizard', icon: 'plus', onSelect: () => navigateTo('/register') },
                    { label: 'Workflow Studio', subtitle: 'Visual n8n automations', icon: 'workflow', onSelect: () => switchOfficeSection('workflows') },
                    { label: 'Review Pending Schools', subtitle: 'Open verification queue', icon: 'shield-check', onSelect: () => jumpToTenants({ status: 'pending_review' }) },
                    { type: 'divider' },
                    { label: 'New Subscription Tier', subtitle: 'Publish to landing & billing', icon: 'sparkles', onSelect: () => { editingPlanSlug = '__new__'; switchOfficeSection('registries', { subtab: 'plans' }); } },
                    { label: 'Publish Broadcast Banner', subtitle: 'Notify all school workspaces', icon: 'megaphone', onSelect: () => { editingBannerId = null; switchOfficeSection('banners'); } },
                    { label: 'Refresh Live Metrics', subtitle: 'Sync active telemetry', icon: 'refresh', onSelect: () => loadAllAndDraw({ showTabSkeleton: false }) }
                ]
            });
        });

        // Unified Account, Active Status, Theme Swatches & Preferences Menu
        root.querySelector('#office-account-menu-btn')?.addEventListener('click', (e) => {
            const currentTheme = localStorage.getItem('lobey-theme') || 'default';
            const isDockHidden = document.body.classList.contains('os-dock-hidden');
            const pState = presenceTracker.getState();
            const curStatus = pState.activeStatus || 'online';
            const curManual = pState.manualStatus || 'auto';
            openMenu({
                trigger: e.currentTarget,
                width: 274,
                headerHtml: `
                    <div class="d-flex align-items-center gap-2">
                        <div class="os-avatar-presence-wrap flex-shrink-0">
                            <div class="lobey-operator-avatar" style="width:34px;height:34px;font-size:0.78rem;">${escapeHtml(initials)}</div>
                            <span class="lobey-presence-dot ${(PRESENCE_META[curStatus] || PRESENCE_META.online).dotClass} is-avatar-badge-sm" data-live-presence-dot data-dot-extra="is-avatar-badge-sm"></span>
                        </div>
                        <div class="min-w-0 flex-grow-1">
                            <div class="small fw-semibold text-white text-truncate">${escapeHtml(admin?.full_name || 'Superadmin')}</div>
                            <div class="text-subtle-ink text-truncate" style="font-size:0.72rem;">${escapeHtml(admin?.email || 'Platform Operations')}</div>
                            <div class="d-flex align-items-center gap-1 mt-1" style="font-size:0.68rem;">
                                ${renderPresenceBadge(curStatus)}
                                <span class="text-subtle-ink font-mono-subtle" data-live-heartbeat-ago>${escapeHtml(pState.lastHeartbeatAt ? formatHeartbeatAgo(pState.lastHeartbeatAt) : 'live')}</span>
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
                                <div class="lobey-status-picker" role="radiogroup" aria-label="Set office status">
                                    ${[
                                        { id: 'auto',    label: 'Online',  dot: 'is-online' },
                                        { id: 'away',    label: 'Away',    dot: 'is-away' },
                                        { id: 'busy',    label: 'Busy',    dot: 'is-busy' },
                                        { id: 'offline', label: 'Offline', dot: 'is-offline' }
                                    ].map((opt) => {
                                        const isAct = (opt.id === 'auto' && (curManual === 'auto' || curManual === 'online')) || curManual === opt.id;
                                        return `
                                            <button type="button" class="lobey-status-chip ${isAct ? 'active' : ''}" data-office-presence="${opt.id}">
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
                    { label: 'Refresh Active View', subtitle: 'Reload live platform data', icon: 'refresh', onSelect: () => loadAllAndDraw({ showTabSkeleton: false }) },
                    { label: 'Visit Public Landing', subtitle: 'Preview live pricing & tiers', icon: 'globe', onSelect: () => navigateTo('/') },
                    { type: 'divider' },
                    { type: 'label', label: 'Appearance Theme' },
                    {
                        type: 'custom',
                        html: `
                            <div class="d-flex align-items-center justify-content-between gap-1 px-2 py-1">
                                ${LOBEY_THEMES.map((t) => `
                                    <button type="button" class="sys-nav-swatch ${t.id === currentTheme ? 'active' : ''}" data-office-theme="${t.id}" title="${t.label}" aria-label="Theme: ${t.label}" style="background:${t.swatch}; width:24px; height:24px;"></button>
                                `).join('')}
                            </div>
                        `
                    },
                    {
                        label: isDockHidden ? 'Show Floating Dock' : 'Hide Floating Dock',
                        subtitle: 'Keep bottom viewport open',
                        icon: 'dock',
                        active: !isDockHidden,
                        onSelect: () => {
                            const nextHidden = !document.body.classList.contains('os-dock-hidden');
                            saveOfficePreferences({ navLayout: nextHidden ? 'sidebar' : 'both' });
                        }
                    },
                    { type: 'divider' },
                    {
                        label: 'Sign Out of Office',
                        icon: 'log-out',
                        danger: true,
                        onSelect: async () => {
                            presenceTracker.stop();
                            await logoutRemoteSession({ mode: 'superadmin', operatorId: admin?.id, sessionId: admin?.session_id });
                            admin = null;
                            toast.info('Signed out', 'Office Superadmin session closed.');
                            renderOfficeLogin();
                        }
                    }
                ],
                onMount: (menuEl) => {
                    menuEl.querySelectorAll('[data-office-presence]').forEach((btn) => {
                        btn.addEventListener('click', async () => {
                            const nextMode = btn.dataset.officePresence;
                            menuEl.querySelectorAll('[data-office-presence]').forEach((b) => b.classList.toggle('active', b === btn));
                            await presenceTracker.setManualStatus(nextMode);
                            toast.info('Status updated', `Office active status set to ${nextMode === 'auto' ? 'Online (Auto)' : nextMode}.`);
                        });
                    });
                    menuEl.querySelectorAll('[data-office-theme]').forEach((sw) => {
                        sw.addEventListener('click', () => {
                            applyOfficeTheme(sw.dataset.officeTheme);
                            menuEl.querySelectorAll('[data-office-theme]').forEach((b) => b.classList.toggle('active', b === sw));
                        });
                    });
                }
            });
        });

        activeOfficeKeyHandler = (e) => {
            if (!root.querySelector('#office-tab-body')?.isConnected) {
                document.removeEventListener('keydown', activeOfficeKeyHandler);
                activeOfficeKeyHandler = null;
                return;
            }
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
                e.preventDefault();
                openOfficeNavigator();
            }
        };
        document.addEventListener('keydown', activeOfficeKeyHandler);
        syncShellChrome();
    }

    function drawActiveViewport() {
        mountShellOnce();
        syncShellChrome();
        const bodyEl = root.querySelector('#office-tab-body');
        if (!bodyEl) return;

        bodyEl.classList.remove('os-view-enter');
        void bodyEl.offsetWidth;
        bodyEl.classList.add('os-view-enter');
        bodyEl.addEventListener('animationend', () => bodyEl.classList.remove('os-view-enter'), { once: true });

        try {
            if (activeTab === 'overview') renderOverviewTab(bodyEl);
            else if (activeTab === 'tenants') renderTenantsTab(bodyEl);
            else if (activeTab === 'workflows') {
                const initialModuleSlug = pendingWorkflowModuleSlug;
                const initialCategory = pendingWorkflowCategory;
                pendingWorkflowModuleSlug = '';
                pendingWorkflowCategory = '';
                renderWorkflowStudio(bodyEl, { officeFetch, navigateTo, initialModuleSlug, initialCategory });
            }
            else if (activeTab === 'registries') renderRegistriesTab(bodyEl);
            else if (activeTab === 'banners') renderBannersTab(bodyEl);
            else if (activeTab === 'support') renderSupportRelayTab(bodyEl);
            else if (activeTab === 'content') renderPlatformContentTab(bodyEl);
            else if (activeTab === 'changelogs') renderChangelogsTab(bodyEl);
            else if (activeTab === 'audit') renderAuditTab(bodyEl);
        } catch (err) {
            console.error('[Lobey Office] View render error:', err);
            bodyEl.innerHTML = renderEmptyState({
                icon: 'alert-triangle',
                title: 'Unable to render this view',
                description: err?.message || 'An unexpected rendering error occurred.',
                actionHtml: `<button type="button" id="office-retry-view-btn" class="btn btn-primary-minimal btn-sm px-3">Reload View</button>`
            });
            bodyEl.querySelector('#office-retry-view-btn')?.addEventListener('click', () => loadAllAndDraw({ showTabSkeleton: true }));
        }
    }

    async function loadAllAndDraw({ showTabSkeleton = true } = {}) {
        if (shellMounted && root.querySelector('#office-tab-body')) {
            syncShellChrome();
            if (showTabSkeleton) {
                const __tabBEl = root.querySelector('#office-tab-body'); if (__tabBEl) __tabBEl.innerHTML = renderSuperadminTabSkeleton(activeTab);
            }
        } else {
            root.innerHTML = renderSuperadminShellSkeleton(activeTab);
        }
        const ok = await loadActiveTabData();
        if (ok) drawActiveViewport();
    }

    // ========================================================================
    // TAB 1: EXECUTIVE ANALYTICS (Mirrors School Admin Dashboard Layout)
    // ========================================================================
    function renderOverviewTab(el) {
        const k = telemetry?.kpis || {};
        const pb = k.plan_breakdown || { starter: 0, growth: 0, enterprise: 0 };
        const planMetrics = telemetry?.plan_metrics || [
            { slug: 'starter', name: 'Starter', school_count: pb.starter || 0, estimated_revenue: 0, currency: 'NGN' },
            { slug: 'growth', name: 'Growth', school_count: pb.growth || 0, estimated_revenue: 0, currency: 'NGN' },
            { slug: 'enterprise', name: 'Enterprise', school_count: pb.enterprise || 0, estimated_revenue: 0, currency: 'NGN' }
        ];
        const totalPlans = planMetrics.reduce((s, p) => s + Number(p.school_count || 0), 0);
        const syncSeries = telemetry?.sync_daily_series || [];
        const maxDaySync = Math.max(...syncSeries.map((d) => Number(d.count || 0)), 1);
        const recentSyncs = telemetry?.recent_syncs || [];
        const rejections = telemetry?.recent_rejections || [];
        const usage = telemetry?.tenant_usage || [];
        const verifiedPct = k.total_schools > 0 ? Math.round((Number(k.verified_schools || 0) / Number(k.total_schools)) * 100) : 0;
        const syncSuccessPct = Math.max(0, Math.min(100, Number((100 - Number(k.sync_error_rate || 0)).toFixed(2))));
        const pendingCount = Number(k.pending_schools || 0);
        const blockedCount = Number(k.rejected_syncs || 0);
        const advisoriesCount = (pendingCount > 0 ? 1 : 0) + (blockedCount > 0 ? 1 : 0);
        const shades = ['#F3F2EE', '#A5ABB6', '#6C727F', '#454A55', '#2F343E'];

        const openAdvisoriesDrawer = () => {
            openSlideOver({
                title: 'Platform Advisories & Queue',
                subtitle: 'Actionable tenant verification & sync security alerts',
                kicker: 'SYSTEM ADVISORIES',
                icon: 'bell',
                badge: advisoriesCount > 0 ? `${advisoriesCount} active` : 'All clear',
                size: 'md',
                expandable: true,
                bodyHtml: `
                    ${pendingCount > 0 ? `
                        <div class="surface-inset p-3 mb-3">
                            <div class="d-flex align-items-start gap-3">
                                <span class="text-warning mt-1 flex-shrink-0">${renderIcon('alert-triangle', { size: 17 })}</span>
                                <div class="flex-grow-1">
                                    <div class="small fw-semibold text-white mb-1">${pendingCount} school${pendingCount === 1 ? '' : 's'} awaiting verification</div>
                                    <p class="text-muted-ink small mb-2" style="line-height:1.55;">
                                        Review pending registrations to activate isolated subdomains and unlock school workspaces.
                                    </p>
                                    <button type="button" class="btn btn-primary-minimal btn-sm px-3" id="adv-open-pending">Open Verification Queue</button>
                                </div>
                            </div>
                        </div>
                    ` : ''}

                    ${blockedCount > 0 ? `
                        <div class="surface-inset p-3 mb-3">
                            <div class="d-flex align-items-start gap-3">
                                <span class="text-warning mt-1 flex-shrink-0">${renderIcon('shield-check', { size: 17 })}</span>
                                <div class="flex-grow-1">
                                    <div class="small fw-semibold text-white mb-1">${blockedCount} unauthorized sync payload${blockedCount === 1 ? '' : 's'} blocked</div>
                                    <p class="text-muted-ink small mb-2" style="line-height:1.55;">
                                        PermissionGuard automatically intercepted mismatched or unauthorized offline mutations.
                                    </p>
                                    <button type="button" class="btn btn-ghost-minimal btn-sm px-3" id="adv-lens-sync">Inspect Sync Health</button>
                                </div>
                            </div>
                        </div>
                    ` : ''}

                    ${advisoriesCount === 0 ? renderEmptyState({
                        icon: 'check-circle',
                        title: 'Platform operating normally',
                        description: 'Zero pending school verifications and zero blocked sync payloads.'
                    }) : ''}
                `,
                onMount: ({ bodyEl, close }) => {
                    bodyEl.querySelector('#adv-open-pending')?.addEventListener('click', () => {
                        close();
                        jumpToTenants({ status: 'pending_review' });
                    });
                    bodyEl.querySelector('#adv-lens-sync')?.addEventListener('click', () => {
                        close();
                        overviewLens = 'sync';
                        renderOverviewTab(el);
                    });
                }
            });
        };

        const renderSyncChartCard = () => `
            <div class="surface-card p-4 h-100 d-flex flex-column justify-content-between">
                <div class="d-flex justify-content-between align-items-start gap-2 mb-2">
                    <div class="d-flex align-items-start gap-2">
                        <span class="text-subtle-ink mt-1">${renderIcon('sync', { size: 18 })}</span>
                        <div>
                            <h2 class="h6 fw-semibold text-white mb-0">Offline-to-Cloud Sync Throughput (7 Days)</h2>
                            <p class="small text-subtle-ink mb-0">Daily idempotent mutation batches across all schools</p>
                        </div>
                    </div>
                    <button type="button" class="lobey-icon-btn" id="ov-sync-card-menu" aria-label="Sync card actions" aria-haspopup="menu" aria-expanded="false">
                        ${renderIcon('more-horizontal', { size: 16 })}
                    </button>
                </div>
                <div class="lobey-bar-chart my-2" role="img" aria-label="Seven day platform sync throughput chart">
                    ${syncSeries.map((b) => {
                        const pct = b.count > 0 ? Math.max(10, Math.round((b.count / maxDaySync) * 100)) : 5;
                        return `
                            <div class="lobey-bar-col" data-tooltip="${escapeHtml(b.day)}: ${b.count} syncs" data-tooltip-pos="top">
                                <div class="lobey-bar-track">
                                    <div class="lobey-bar-fill ${b.count === 0 ? 'is-muted' : ''}" style="height:${pct}%;"></div>
                                </div>
                                <div class="text-subtle-ink" style="font-size:0.72rem;">${escapeHtml(b.label)}</div>
                            </div>
                        `;
                    }).join('')}
                </div>
                <div class="section-divider pt-3 mt-2 d-flex flex-wrap justify-content-between align-items-center gap-2 small text-muted-ink">
                    <span>7-Day Total: <strong class="text-white tabular-nums">${syncSeries.reduce((s, d) => s + Number(d.count || 0), 0).toLocaleString()}</strong></span>
                    <span>${Number(k.active_banners || 0)} live banner${Number(k.active_banners) === 1 ? '' : 's'} \u00b7 ${Number(k.active_support_sessions || 0)} support session${Number(k.active_support_sessions) === 1 ? '' : 's'}</span>
                </div>
            </div>
        `;

        const renderPlansDonutCard = () => `
            <div class="surface-card p-4 h-100 d-flex flex-column justify-content-between">
                <div class="d-flex justify-content-between align-items-start gap-2 mb-3">
                    <div class="d-flex align-items-start gap-2">
                        <span class="text-subtle-ink mt-1">${renderIcon('sparkles', { size: 18 })}</span>
                        <div>
                            <h2 class="h6 fw-semibold text-white mb-0">Schools by Subscription Tier</h2>
                            <p class="small text-subtle-ink mb-0">Click any tier to filter schools in the directory</p>
                        </div>
                    </div>
                    <button type="button" class="lobey-icon-btn" id="ov-plans-card-menu" aria-label="Plan tier actions" aria-haspopup="menu" aria-expanded="false">
                        ${renderIcon('more-horizontal', { size: 16 })}
                    </button>
                </div>

                <div class="d-flex flex-column flex-sm-row align-items-center gap-4 my-auto">
                    <div class="flex-shrink-0">
                        ${buildPlanDonutSvg(planMetrics, totalPlans)}
                    </div>
                    <div class="flex-grow-1 w-100 d-flex flex-column gap-2">
                        ${planMetrics.map((row, i) => {
                            const cnt = Number(row.school_count || 0);
                            const share = totalPlans > 0 ? Math.round((cnt / totalPlans) * 100) : 0;
                            return `
                                <button type="button" class="lobey-interactive-row text-start border-0 bg-transparent p-1 rounded ov-pick-plan" data-plan-slug="${escapeHtml(row.slug)}">
                                    <div class="d-flex justify-content-between align-items-center gap-2 small mb-1 min-w-0">
                                        <span class="d-flex align-items-center gap-2 text-white min-w-0">
                                            <span class="flex-shrink-0" style="width:8px;height:8px;border-radius:2px;background:${shades[i % shades.length]};display:inline-block;"></span>
                                            <span class="text-nowrap">${escapeHtml(row.name)}</span>
                                        </span>
                                        <span class="text-muted-ink tabular-nums text-nowrap flex-shrink-0">
                                            ${cnt} <span class="text-subtle-ink">(${share}%)</span>
                                        </span>
                                    </div>
                                    <div class="lobey-progress-track">
                                        <div class="lobey-progress-fill" style="width:${share}%; background:${shades[i % shades.length]};"></div>
                                    </div>
                                </button>
                            `;
                        }).join('')}
                    </div>
                </div>
            </div>
        `;

        const renderTenantUsageCard = () => `
            <div class="surface-card p-4">
                <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
                    <div class="d-flex align-items-start gap-2">
                        <span class="text-subtle-ink mt-1">${renderIcon('server', { size: 18 })}</span>
                        <div>
                            <h2 class="h6 fw-semibold text-white mb-0">Per-Tenant Storage &amp; Sync Utilization</h2>
                            <p class="small text-subtle-ink mb-0">Click any institution row to open its control slide-over</p>
                        </div>
                    </div>
                    <button type="button" id="ov-view-all-schools-btn" class="lobey-icon-btn" data-tooltip="Open Schools Directory" aria-label="Open Schools Directory">
                        ${renderIcon('directory', { size: 15 })}
                    </button>
                </div>
                <div class="table-responsive">
                    <table class="table lobey-table align-middle mb-0">
                        <thead>
                            <tr>
                                <th>School</th>
                                <th>Status</th>
                                <th>Plan</th>
                                <th class="text-end">Students</th>
                                <th class="text-end">Grades</th>
                                <th class="text-end">Ledger</th>
                                <th class="text-end">Syncs</th>
                                <th class="text-end">Last Sync</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${usage.map((u) => `
                                <tr class="lobey-clickable-row ov-tenant-row" data-tid="${escapeHtml(u.id)}">
                                    <td>
                                        <div class="fw-medium text-white small">${escapeHtml(u.school_name)}</div>
                                        <div class="font-mono-subtle text-subtle-ink" style="font-size:0.72rem;">${escapeHtml(u.subdomain)}.${escapeHtml(baseDomain)}</div>
                                    </td>
                                    <td>${statusPillHtml(u.verification_status)}</td>
                                    <td><span class="lobey-pill text-uppercase">${escapeHtml(u.plan_slug || 'starter')}</span></td>
                                    <td class="text-end font-mono-subtle">${Number(u.student_count || 0)}</td>
                                    <td class="text-end font-mono-subtle">${Number(u.assessment_count || 0)}</td>
                                    <td class="text-end font-mono-subtle">${Number(u.ledger_count || 0)}</td>
                                    <td class="text-end font-mono-subtle">${Number(u.sync_events || 0)}</td>
                                    <td class="text-end small text-subtle-ink text-nowrap">${escapeHtml(fmtDate(u.last_sync_at))}</td>
                                </tr>
                            `).join('') || '<tr><td colspan="8" class="text-center small text-muted-ink py-4">No tenant activity recorded yet.</td></tr>'}
                        </tbody>
                    </table>
                </div>
            </div>
        `;

        const renderSyncEventsSplit = () => `
            <div class="row g-4">
                <div class="col-lg-7">
                    <div class="surface-card p-4 h-100">
                        <div class="d-flex align-items-center gap-2 mb-1">
                            <span class="text-subtle-ink">${renderIcon('sync', { size: 17 })}</span>
                            <h2 class="h6 fw-semibold text-white mb-0">Recent Offline-to-Cloud Sync Events</h2>
                        </div>
                        <p class="small text-subtle-ink mb-3">Latest idempotent mutations committed in <code>sync_mutations_log</code>.</p>
                        <div class="table-responsive">
                            <table class="table lobey-table align-middle mb-0">
                                <thead>
                                    <tr><th>School</th><th>Entity</th><th>Module</th><th class="text-end">Processed</th></tr>
                                </thead>
                                <tbody>
                                    ${recentSyncs.slice(0, 12).map((s) => `
                                        <tr>
                                            <td class="small text-white">${escapeHtml(s.school_name || s.subdomain || s.tenant_id?.slice(0, 8))}</td>
                                            <td class="font-mono-subtle small text-muted-ink">${escapeHtml(s.entity_table)}</td>
                                            <td><span class="lobey-pill">${escapeHtml(s.module_slug)}</span></td>
                                            <td class="text-end small text-subtle-ink text-nowrap">${escapeHtml(fmtDate(s.processed_at))}</td>
                                        </tr>
                                    `).join('') || '<tr><td colspan="4" class="text-center small text-muted-ink py-4">No sync events yet.</td></tr>'}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>

                <div class="col-lg-5">
                    <div class="surface-card p-4 h-100">
                        <div class="d-flex align-items-center gap-2 mb-1">
                            <span class="text-warning">${renderIcon('shield-check', { size: 17 })}</span>
                            <h2 class="h6 fw-semibold text-white mb-0">Rejected / Unauthorized Payloads</h2>
                        </div>
                        <p class="small text-subtle-ink mb-3">Automatically blocked by <code>PermissionGuard</code>.</p>
                        ${rejections.length === 0 ? `
                            <div class="surface-inset p-4 text-center small text-muted-ink">
                                <div class="mb-2 text-white">${renderIcon('shield-check', { size: 22 })}</div>
                                Zero unauthorized sync payloads detected.
                            </div>
                        ` : `
                            <div class="d-flex flex-column gap-2">
                                ${rejections.slice(0, 10).map((r) => `
                                    <div class="surface-inset p-3 small">
                                        <div class="d-flex justify-content-between mb-1">
                                            <strong class="text-white">${escapeHtml(r.school_name || r.subdomain || 'Tenant')}</strong>
                                            <span class="font-mono-subtle text-warning">${escapeHtml(r.entity_table)}</span>
                                        </div>
                                        <div class="text-muted-ink" style="font-size:0.78rem;">${escapeHtml(r.reason)}</div>
                                        <div class="text-subtle-ink mt-1" style="font-size:0.7rem;">${escapeHtml(fmtDate(r.created_at))}</div>
                                    </div>
                                `).join('')}
                            </div>
                        `}
                    </div>
                </div>
            </div>
        `;

        el.innerHTML = `
            <!-- Header matching School Admin Executive Analytics -->
            <div class="d-flex justify-content-between align-items-end flex-wrap gap-3 mb-4">
                <div>
                    <h1 class="font-editorial display-6 text-white mb-0">Executive Analytics</h1>
                </div>

                <div class="d-flex align-items-center gap-2 flex-wrap">
                    <div class="lobey-subtabs" role="tablist" aria-label="Platform telemetry focus">
                        <button type="button" class="lobey-subtab ${overviewLens === 'overview' ? 'active' : ''}" data-ov-lens="overview" data-tooltip="Executive Platform Overview" data-tooltip-pos="bottom">
                            ${renderIcon('analytics', { size: 14 })}<span>Overview</span>
                        </button>
                        <button type="button" class="lobey-subtab ${overviewLens === 'revenue' ? 'active' : ''}" data-ov-lens="revenue" data-tooltip="Recurring Revenue &amp; Subscription Tiers" data-tooltip-pos="bottom">
                            ${renderIcon('bursary', { size: 14 })}<span>Revenue</span>
                        </button>
                        <button type="button" class="lobey-subtab ${overviewLens === 'sync' ? 'active' : ''}" data-ov-lens="sync" data-tooltip="Offline-to-Cloud Sync Telemetry" data-tooltip-pos="bottom">
                            ${renderIcon('sync', { size: 14 })}<span>Sync</span>
                        </button>
                    </div>

                    ${advisoriesCount > 0 ? `
                        <button type="button" id="office-alerts-btn" class="btn btn-ghost-minimal btn-sm px-3 py-2 d-inline-flex align-items-center gap-2 border-warning border-opacity-50 text-warning" data-tooltip="Open Platform Advisories" data-tooltip-pos="bottom">
                            ${renderIcon('bell', { size: 15 })}
                            <span class="tabular-nums">${advisoriesCount}</span>
                        </button>
                    ` : ''}

                    <button type="button" id="office-ov-actions-btn" class="btn btn-primary-minimal btn-sm px-3 py-2 d-inline-flex align-items-center gap-2" aria-haspopup="menu" aria-expanded="false">
                        ${renderIcon('plus', { size: 15 })}
                        <span>Actions</span>
                        ${renderIcon('chevron-down', { size: 14 })}
                    </button>
                </div>
            </div>

            <!-- TOP ROW: 4 Calm Executive KPI Cards (Horizontally scrollable on mobile, identical to School Admin) -->
            <div class="row g-3 mb-4 lp-hscroll-row lp-hscroll-row--compact lobey-dashboard-grid">
                <div class="col-sm-6 col-xl-3">
                    <div class="lobey-kpi-card" id="kpi-schools-card" style="cursor:pointer;" data-tooltip="Open Schools Directory">
                        <div class="d-flex justify-content-between align-items-center mb-3">
                            <span class="small text-muted-ink fw-medium">Total Schools</span>
                            <span class="lobey-kpi-icon">${renderIcon('school', { size: 17 })}</span>
                        </div>
                        <div class="d-flex align-items-baseline justify-content-between gap-2 mb-2">
                            <div class="lobey-kpi-value">${Number(k.total_schools || 0)}</div>
                            <span class="lobey-kpi-delta ${pendingCount > 0 ? 'is-warning' : 'is-positive'}">
                                ${pendingCount > 0 ? `${pendingCount} pending` : `${verifiedPct}% live`}
                            </span>
                        </div>
                        <div class="lobey-progress-track mb-1">
                            <div class="lobey-progress-fill is-success" style="width:${verifiedPct}%;"></div>
                        </div>
                        <div class="d-flex justify-content-between text-subtle-ink" style="font-size:0.72rem;">
                            <span>${Number(k.verified_schools || 0)} verified \u00b7 ${Number(k.suspended_schools || 0)} suspended</span>
                            <span>+${Number(k.recent_registrations || 0)} (7d)</span>
                        </div>
                    </div>
                </div>

                <div class="col-sm-6 col-xl-3">
                    <div class="lobey-kpi-card" id="kpi-revenue-card" style="cursor:pointer;" data-tooltip="Configure Plans & Pricing">
                        <div class="d-flex justify-content-between align-items-center mb-3">
                            <span class="small text-muted-ink fw-medium">Est. Termly SaaS Revenue</span>
                            <span class="lobey-kpi-icon">${renderIcon('bursary', { size: 17 })}</span>
                        </div>
                        <div class="d-flex align-items-baseline justify-content-between gap-2 mb-2">
                            <div class="lobey-kpi-value" style="font-size:1.45rem;">${formatCurrency(k.termly_saas_revenue || 0, 'NGN')}</div>
                        </div>
                        <div class="text-subtle-ink" style="font-size:0.72rem;">
                            School Fee Volume: <strong class="text-white tabular-nums">${formatCurrency(k.total_fee_volume || 0, 'NGN')}</strong>
                        </div>
                    </div>
                </div>

                <div class="col-sm-6 col-xl-3">
                    <div class="lobey-kpi-card">
                        <div class="d-flex justify-content-between align-items-center mb-3">
                            <span class="small text-muted-ink fw-medium">Active Population</span>
                            <span class="lobey-kpi-icon">${renderIcon('students', { size: 17 })}</span>
                        </div>
                        <div class="d-flex align-items-baseline justify-content-between gap-2 mb-2">
                            <div class="lobey-kpi-value">${Number(k.active_students || 0).toLocaleString()}</div>
                            <span class="lobey-kpi-delta">${Number(k.total_staff || 0).toLocaleString()} staff</span>
                        </div>
                        <div class="text-subtle-ink" style="font-size:0.72rem;">
                            Students &amp; staff operating across all tenants
                        </div>
                    </div>
                </div>

                <div class="col-sm-6 col-xl-3">
                    <div class="lobey-kpi-card">
                        <div class="d-flex justify-content-between align-items-center mb-3">
                            <span class="small text-muted-ink fw-medium">Sync Success Rate</span>
                            <span class="lobey-kpi-icon">${renderIcon('refresh', { size: 17 })}</span>
                        </div>
                        <div class="d-flex align-items-baseline justify-content-between gap-2 mb-2">
                            <div class="lobey-kpi-value">${syncSuccessPct}%</div>
                            <span class="lobey-kpi-delta ${blockedCount > 0 ? 'is-warning' : 'is-positive'}">
                                ${blockedCount} blocked
                            </span>
                        </div>
                        <div class="lobey-progress-track mb-1">
                            <div class="lobey-progress-fill ${Number(k.sync_error_rate || 0) > 5 ? 'is-warning' : 'is-success'}" style="width:${syncSuccessPct}%;"></div>
                        </div>
                        <div class="text-subtle-ink" style="font-size:0.72rem;">
                            ${Number(k.total_sync_events || 0).toLocaleString()} idempotent commits processed
                        </div>
                    </div>
                </div>
            </div>

            <!-- Lens-Driven Main Grid (Unclustered, calm parity with School Admin) -->
            ${overviewLens === 'overview' ? `
                <div class="row g-4 mb-4">
                    <div class="col-lg-7">${renderSyncChartCard()}</div>
                    <div class="col-lg-5">${renderPlansDonutCard()}</div>
                </div>
                ${renderTenantUsageCard()}
            ` : overviewLens === 'revenue' ? `
                <div class="row g-4 mb-4">
                    <div class="col-lg-5">${renderPlansDonutCard()}</div>
                    <div class="col-lg-7">
                        <div class="surface-card p-4 h-100">
                            <div class="d-flex justify-content-between align-items-center mb-3">
                                <div class="d-flex align-items-start gap-2">
                                    <span class="text-subtle-ink mt-1">${renderIcon('bursary', { size: 18 })}</span>
                                    <div>
                                        <h2 class="h6 fw-semibold text-white mb-0">Recurring Revenue Breakdown by Tier</h2>
                                        <p class="small text-subtle-ink mb-0">Estimated termly SaaS MRR contribution per plan</p>
                                    </div>
                                </div>
                                <button type="button" id="ov-edit-plans-btn" class="lobey-icon-btn" data-tooltip="Configure Plans &amp; Tiers" aria-label="Configure Plans and Tiers">
                                    ${renderIcon('sliders', { size: 15 })}
                                </button>
                            </div>
                            <div class="d-flex flex-column gap-3">
                                ${planMetrics.map((row) => {
                                    const pct = totalPlans > 0 ? Math.round((Number(row.school_count || 0) / totalPlans) * 100) : 0;
                                    return `
                                        <div class="surface-inset p-3">
                                            <div class="d-flex justify-content-between align-items-baseline mb-1">
                                                <span class="fw-semibold text-white small">${escapeHtml(row.name)}</span>
                                                <span class="font-mono-subtle text-white small">${formatCurrency(row.estimated_revenue || 0, row.currency || 'NGN')} / term</span>
                                            </div>
                                            <div class="d-flex justify-content-between small text-subtle-ink mb-2">
                                                <span>${Number(row.school_count || 0)} school${Number(row.school_count) === 1 ? '' : 's'}</span>
                                                <span>${pct}% share</span>
                                            </div>
                                            <div class="lobey-progress-track">
                                                <div class="lobey-progress-fill" style="width:${pct}%;"></div>
                                            </div>
                                        </div>
                                    `;
                                }).join('')}
                            </div>
                        </div>
                    </div>
                </div>
                ${renderTenantUsageCard()}
            ` : `
                <div class="mb-4">${renderSyncChartCard()}</div>
                ${renderSyncEventsSplit()}
            `}
        `;

        el.querySelectorAll('[data-ov-lens]').forEach((btn) => {
            btn.addEventListener('click', () => {
                overviewLens = btn.dataset.ovLens;
                renderOverviewTab(el);
            });
        });

        el.querySelector('#office-alerts-btn')?.addEventListener('click', openAdvisoriesDrawer);
        el.querySelector('#kpi-schools-card')?.addEventListener('click', () => jumpToTenants({ status: pendingCount > 0 ? 'pending_review' : 'all' }));
        el.querySelector('#kpi-revenue-card')?.addEventListener('click', () => switchOfficeSection('registries', { subtab: 'plans' }));
        el.querySelector('#ov-edit-plans-btn')?.addEventListener('click', () => switchOfficeSection('registries', { subtab: 'plans' }));
        el.querySelector('#ov-view-all-schools-btn')?.addEventListener('click', () => jumpToTenants({ status: 'all' }));

        el.querySelectorAll('.ov-pick-plan').forEach((btn) => {
            btn.addEventListener('click', () => jumpToTenants({ status: 'all', plan: btn.dataset.planSlug }));
        });

        el.querySelectorAll('.ov-tenant-row').forEach((row) => {
            row.addEventListener('click', () => jumpToTenants({ status: 'all', tenantId: row.dataset.tid }));
        });

        el.querySelector('#office-ov-actions-btn')?.addEventListener('click', (e) => {
            openMenu({
                trigger: e.currentTarget,
                width: 244,
                items: [
                    { type: 'label', label: 'Executive Actions' },
                    { label: 'Provision New School', subtitle: 'Create school workspace', icon: 'plus', onSelect: () => navigateTo('/register') },
                    { label: 'Review Pending Queue', subtitle: `${pendingCount} awaiting approval`, icon: 'shield-check', onSelect: () => jumpToTenants({ status: 'pending_review' }) },
                    { label: 'Configure Plans & Tiers', subtitle: 'Pricing, discounts & modules', icon: 'sparkles', onSelect: () => switchOfficeSection('registries', { subtab: 'plans' }) },
                    { type: 'divider' },
                    { label: 'Broadcast System Banner', subtitle: 'Push alert to all schools', icon: 'megaphone', onSelect: () => switchOfficeSection('banners') },
                    { label: 'Inspect Office Audit Log', subtitle: 'Immutable compliance log', icon: 'file-text', onSelect: () => switchOfficeSection('audit') }
                ]
            });
        });

        el.querySelector('#ov-sync-card-menu')?.addEventListener('click', (e) => {
            openMenu({
                trigger: e.currentTarget,
                width: 215,
                items: [
                    { label: 'Inspect Sync Events', icon: 'refresh', onSelect: () => { overviewLens = 'sync'; renderOverviewTab(el); } },
                    { label: 'Refresh Telemetry', icon: 'sparkles', onSelect: () => loadAllAndDraw({ showTabSkeleton: false }) }
                ]
            });
        });

        el.querySelector('#ov-plans-card-menu')?.addEventListener('click', (e) => {
            openMenu({
                trigger: e.currentTarget,
                width: 220,
                items: [
                    { label: 'View Revenue Breakdown', icon: 'bursary', onSelect: () => { overviewLens = 'revenue'; renderOverviewTab(el); } },
                    { label: 'Manage Plan Tiers', icon: 'sparkles', onSelect: () => switchOfficeSection('registries', { subtab: 'plans' }) }
                ]
            });
        });
    }

    // ========================================================================
    // TAB 2: SCHOOL TENANT DIRECTORY, VERIFICATION QUEUE & SLIDE-OVER CONTROLS
    // ========================================================================
    function getFilteredTenants() {
        const q = tenantQuery.trim().toLowerCase();
        return tenants.filter((t) => {
            if (tenantStatusFilter !== 'all' && t.verification_status !== tenantStatusFilter) return false;
            if (tenantPlanFilter !== 'all' && t.plan_slug !== tenantPlanFilter) return false;
            if (tenantCurrFilter !== 'all' && t.curriculum_code !== tenantCurrFilter) return false;
            if (q && !`${t.school_name} ${t.subdomain} ${t.owner_email || ''} ${t.owner_name || ''} ${t.curriculum_code || ''}`.toLowerCase().includes(q)) return false;
            return true;
        });
    }

    function renderTenantsTab(el) {
        const curriculaCodes = Array.from(new Set(tenants.map((t) => t.curriculum_code).filter(Boolean))).sort();
        const planSlugs = registries.plans?.length
            ? registries.plans.map((p) => ({ slug: p.slug, name: p.name }))
            : [{ slug: 'starter', name: 'Starter' }, { slug: 'growth', name: 'Growth' }, { slug: 'enterprise', name: 'Enterprise' }];
        const statusCounts = {
            all: tenants.length,
            pending_review: tenants.filter((t) => t.verification_status === 'pending_review').length,
            verified: tenants.filter((t) => t.verification_status === 'verified').length,
            on_hold: tenants.filter((t) => t.verification_status === 'on_hold').length,
            suspended: tenants.filter((t) => t.verification_status === 'suspended').length,
            rejected: tenants.filter((t) => t.verification_status === 'rejected').length
        };

        const isFiltered = tenantStatusFilter !== 'all' || tenantPlanFilter !== 'all' || tenantCurrFilter !== 'all' || tenantQuery.trim() !== '';

        el.innerHTML = `
            <div class="d-flex flex-wrap justify-content-between align-items-end gap-3 mb-4">
                <div>
                    <h1 class="font-editorial display-6 text-white mb-0">Schools Directory</h1>
                </div>
            </div>

            <div class="surface-card p-3 mb-3">
                <div class="d-flex flex-wrap justify-content-between align-items-center gap-3">
                    <div class="d-flex flex-wrap align-items-center gap-2">
                        <div class="lobey-search-pill" style="width: 250px; max-width: 100%;">
                            ${renderIcon('search', { size: 14, className: 'text-subtle-ink' })}
                            <input id="t-search" type="search" value="${escapeHtml(tenantQuery)}" placeholder="Search school, subdomain, owner..." />
                        </div>
                        <button type="button" id="superadmin-tenant-filters-btn" class="lobey-menu-trigger d-inline-flex align-items-center gap-2" aria-haspopup="menu" aria-expanded="false">
                            ${renderIcon('sliders', { size: 14 })}
                            <span>Filters &amp; Submenus</span>
                            ${isFiltered ? `<span class="badge bg-primary-subtle text-primary border border-primary border-opacity-25" style="font-size:0.68rem; padding: 0.15rem 0.4rem;">Filtered</span>` : ''}
                            <span class="lobey-menu-caret">${renderIcon('chevron-down', { size: 13 })}</span>
                        </button>
                        ${isFiltered ? `
                            <button type="button" id="sa-clear-filters-btn" class="btn btn-ghost-minimal btn-sm py-1 px-2 text-muted-ink" title="Clear all filters">
                                <i class="fa-solid fa-xmark me-1" aria-hidden="true"></i>Reset
                            </button>
                        ` : ''}
                    </div>

                    <div class="d-flex align-items-center gap-2">
                        <span id="tenants-result-count" class="small text-subtle-ink me-1"></span>
                        <button type="button" id="export-tenants-csv-btn" class="lobey-icon-btn" data-tooltip="Export Schools CSV" aria-label="Export Schools CSV">
                            ${renderIcon('download', { size: 15 })}
                        </button>
                        <a href="/register" data-spa-link class="btn btn-primary-minimal btn-sm px-3 d-inline-flex align-items-center gap-1" data-tooltip="Provision New School Workspace">
                            ${renderIcon('plus', { size: 14 })}<span>Provision</span>
                        </a>
                    </div>
                </div>
            </div>

            <div class="surface-card p-3" id="tenants-table-slot"></div>
        `;

        bindGlobalLinksAndLegals?.();

        const tableSlot = el.querySelector('#tenants-table-slot');
        const countEl = el.querySelector('#tenants-result-count');

        function renderTenantsTableOnly() {
            const filtered = getFilteredTenants();
            const paged = paginateArray(filtered, tenantsPage, tenantsPageSize);
            tenantsPage = paged.page;
            const hasFilter = tenantStatusFilter !== 'all' || tenantPlanFilter !== 'all' || tenantCurrFilter !== 'all' || tenantQuery.trim() !== '';
            if (countEl) {
                countEl.textContent = hasFilter
                    ? `Showing ${filtered.length} of ${tenants.length} schools`
                    : `${tenants.length} registered school${tenants.length === 1 ? '' : 's'}`;
            }

            tableSlot.innerHTML = `
                <div class="d-flex align-items-center gap-2 mb-3 px-1">
                    <span class="text-subtle-ink">${renderIcon('school', { size: 18 })}</span>
                    <h2 class="h6 fw-semibold text-white mb-0">Institutions &amp; Active Workspaces</h2>
                </div>
                <div class="table-responsive">
                    <table class="table lobey-table align-middle mb-0">
                        <thead>
                            <tr>
                                <th>Institution</th>
                                <th>Owner / Principal</th>
                                <th>Status</th>
                                <th>Plan</th>
                                <th class="text-end">Students</th>
                                <th class="text-end">Actions</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${paged.items.map((t) => `
                                <tr>
                                    <td>
                                        <div class="d-flex align-items-center gap-2">
                                            <span class="fw-semibold text-white">${escapeHtml(t.school_name)}</span>
                                            ${t.website_published ? `<span class="lobey-status-icon is-sm is-success" data-tooltip="Public Website Live" aria-label="Public website live">${renderIcon('website', { size: 12 })}</span>` : ''}
                                        </div>
                                        <div class="font-mono-subtle text-muted-ink" style="font-size:0.74rem;">${escapeHtml(t.subdomain)}.${escapeHtml(baseDomain)} \u00b7 ${escapeHtml(t.curriculum_code || '')}</div>
                                    </td>
                                    <td class="small">
                                        <div class="text-white">${escapeHtml(t.owner_name || '\u2014')}</div>
                                        <div class="text-subtle-ink" style="font-size:0.74rem;">${escapeHtml(t.owner_email || '')}</div>
                                    </td>
                                    <td>${statusPillHtml(t.verification_status)}</td>
                                    <td>
                                        <span class="lobey-pill text-uppercase">${escapeHtml(t.plan_slug || 'starter')}</span>
                                        ${t.plan_expires_at ? `<div class="text-subtle-ink" style="font-size:0.68rem;">Trial til ${escapeHtml(String(t.plan_expires_at).slice(0, 10))}</div>` : ''}
                                    </td>
                                    <td class="text-end font-mono-subtle">${Number(t.student_count || 0)}</td>
                                    <td class="text-end text-nowrap">
                                        <div class="d-inline-flex align-items-center gap-1">
                                            ${t.verification_status === 'verified' ? `
                                                <a href="${escapeHtml(scheme)}://${encodeURIComponent(t.subdomain)}.${escapeHtml(baseDomain)}/login" target="_blank" rel="noopener" class="lobey-icon-btn" data-tooltip="Open School Portal" aria-label="Open school portal">
                                                    ${renderIcon('external-link', { size: 14 })}
                                                </a>
                                            ` : `
                                                <button type="button" class="lobey-icon-btn is-primary quick-verify-btn" data-tid="${escapeHtml(t.id)}" data-tooltip="Quick Approve School" aria-label="Quick approve school">
                                                    ${renderIcon('check-circle', { size: 14 })}
                                                </button>
                                            `}
                                            <button type="button" class="lobey-icon-btn manage-tenant-btn" data-tid="${escapeHtml(t.id)}" data-tooltip="Manage Tenant &amp; Controls" aria-label="Manage school">
                                                ${renderIcon('sliders', { size: 14 })}
                                            </button>
                                        </div>
                                    </td>
                                </tr>
                            `).join('') || `
                                <tr>
                                    <td colspan="6" class="py-4">
                                        ${renderEmptyState({
                                            icon: 'school',
                                            title: 'No matching schools',
                                            description: 'Adjust your status, plan, curriculum, or search filter.',
                                            ctaLabel: hasFilter ? 'Reset Filters' : '',
                                            ctaId: hasFilter ? 'reset-tenant-filters-btn' : ''
                                        })}
                                    </td>
                                </tr>
                            `}
                        </tbody>
                    </table>
                </div>
                ${renderPaginationBar({
                    ...paged,
                    pageSizeOptions: [10, 15, 30, 50],
                    idPrefix: 'sa-tenants',
                    itemLabel: 'schools'
                })}
            `;

            bindPaginationBar(tableSlot, {
                idPrefix: 'sa-tenants',
                onPageChange: (p) => { tenantsPage = p; renderTenantsTableOnly(); },
                onPageSizeChange: (sz) => { tenantsPageSize = sz; tenantsPage = 1; renderTenantsTableOnly(); }
            });

            tableSlot.querySelector('#reset-tenant-filters-btn')?.addEventListener('click', () => {
                tenantStatusFilter = 'all';
                tenantPlanFilter = 'all';
                tenantCurrFilter = 'all';
                tenantQuery = '';
                renderTenantsTab(el);
            });

            tableSlot.querySelectorAll('.quick-verify-btn').forEach((btn) => {
                btn.addEventListener('click', async () => {
                    setButtonLoading(btn, true, '...');
                    try {
                        await officeFetch('/api/v1/superadmin/verify', {
                            method: 'POST',
                            body: JSON.stringify({ tenant_id: btn.dataset.tid, status: 'verified' })
                        });
                        toast.success('School verified', 'Isolated subdomain workspace is now live.');
                        await loadAllAndDraw({ showTabSkeleton: false });
                    } catch (err) {
                        toast.error('Verification failed', err.message);
                        setButtonLoading(btn, false);
                    }
                });
            });

            tableSlot.querySelectorAll('.manage-tenant-btn').forEach((btn) => {
                btn.addEventListener('click', () => {
                    selectedTenantId = btn.dataset.tid;
                    openTenantControlDrawer();
                });
            });
        }

        el.querySelector('#superadmin-tenant-filters-btn')?.addEventListener('click', (e) => {
            openMenu({
                trigger: e.currentTarget,
                width: 260,
                items: [
                    { type: 'label', label: 'Filter Schools Directory' },
                    {
                        label: 'Verification Status',
                        subtitle: tenantStatusFilter === 'all' ? 'All statuses' : tenantStatusFilter.replace('_', ' ').toUpperCase(),
                        icon: 'shield-check',
                        submenu: [
                            ['all', 'All Schools', 'school'],
                            ['pending_review', 'Pending Review', 'clock'],
                            ['verified', 'Verified Active', 'check-circle'],
                            ['on_hold', 'On Hold', 'pause'],
                            ['suspended', 'Suspended', 'alert-triangle'],
                            ['rejected', 'Rejected', 'x']
                        ].map(([st, lbl, ic]) => ({
                            label: `${lbl} (${statusCounts[st] || 0})`,
                            icon: ic,
                            active: tenantStatusFilter === st,
                            onSelect: () => {
                                tenantStatusFilter = st;
                                tenantsPage = 1;
                                renderTenantsTab(el);
                            }
                        }))
                    },
                    {
                        label: 'Subscription Plan',
                        subtitle: tenantPlanFilter === 'all' ? 'All plans' : (planSlugs.find(p => p.slug === tenantPlanFilter)?.name || tenantPlanFilter),
                        icon: 'sparkles',
                        submenu: [
                            {
                                label: 'All Plans',
                                active: tenantPlanFilter === 'all',
                                icon: tenantPlanFilter === 'all' ? 'check' : undefined,
                                onSelect: () => {
                                    tenantPlanFilter = 'all';
                                    tenantsPage = 1;
                                    renderTenantsTab(el);
                                }
                            },
                            ...planSlugs.map((p) => ({
                                label: p.name,
                                active: tenantPlanFilter === p.slug,
                                icon: tenantPlanFilter === p.slug ? 'check' : undefined,
                                onSelect: () => {
                                    tenantPlanFilter = p.slug;
                                    tenantsPage = 1;
                                    renderTenantsTab(el);
                                }
                            }))
                        ]
                    },
                    ...(curriculaCodes.length > 0 ? [
                        {
                            label: 'Curriculum Code',
                            subtitle: tenantCurrFilter === 'all' ? 'All curricula' : tenantCurrFilter,
                            icon: 'academics',
                            submenu: [
                                {
                                    label: 'All Curricula',
                                    active: tenantCurrFilter === 'all',
                                    icon: tenantCurrFilter === 'all' ? 'check' : undefined,
                                    onSelect: () => {
                                        tenantCurrFilter = 'all';
                                        tenantsPage = 1;
                                        renderTenantsTab(el);
                                    }
                                },
                                ...curriculaCodes.map((c) => ({
                                    label: c,
                                    active: tenantCurrFilter === c,
                                    icon: tenantCurrFilter === c ? 'check' : undefined,
                                    onSelect: () => {
                                        tenantCurrFilter = c;
                                        tenantsPage = 1;
                                        renderTenantsTab(el);
                                    }
                                }))
                            ]
                        }
                    ] : []),
                    { type: 'divider' },
                    {
                        label: 'Directory Actions',
                        icon: 'settings',
                        submenu: [
                            {
                                label: 'Export Schools CSV',
                                icon: 'download',
                                onSelect: () => el.querySelector('#export-tenants-csv-btn')?.click()
                            },
                            {
                                label: 'Provision New School',
                                icon: 'plus',
                                onSelect: () => {
                                    window.history.pushState({}, '', '/register');
                                    window.dispatchEvent(new PopStateEvent('popstate'));
                                }
                            }
                        ]
                    },
                    ...(isFiltered ? [
                        { type: 'divider' },
                        {
                            label: 'Reset All Filters',
                            icon: 'refresh',
                            danger: true,
                            onSelect: () => {
                                tenantStatusFilter = 'all';
                                tenantPlanFilter = 'all';
                                tenantCurrFilter = 'all';
                                tenantQuery = '';
                                tenantsPage = 1;
                                renderTenantsTab(el);
                            }
                        }
                    ] : [])
                ]
            });
        });

        el.querySelector('#sa-clear-filters-btn')?.addEventListener('click', () => {
            tenantStatusFilter = 'all';
            tenantPlanFilter = 'all';
            tenantCurrFilter = 'all';
            tenantQuery = '';
            tenantsPage = 1;
            renderTenantsTab(el);
        });

        el.querySelector('#t-search')?.addEventListener('input', (e) => {
            tenantQuery = e.target.value;
            renderTenantsTableOnly();
        });

        el.querySelector('#export-tenants-csv-btn')?.addEventListener('click', () => {
            const list = getFilteredTenants();
            downloadCsv(
                `lobey-schools-${new Date().toISOString().slice(0, 10)}.csv`,
                ['School Name', 'Subdomain', 'Status', 'Plan', 'Curriculum', 'Owner Name', 'Owner Email', 'Students', 'Staff', 'Fee Collected', 'Last Sync'],
                list.map((t) => [
                    t.school_name, `${t.subdomain}.${baseDomain}`, t.verification_status, t.plan_slug,
                    t.curriculum_code, t.owner_name, t.owner_email, t.student_count, t.staff_count,
                    t.fee_collected, t.last_sync_at || ''
                ])
            );
            toast.success('Export ready', `Downloaded ${list.length} school record${list.length === 1 ? '' : 's'}.`);
        });

        renderTenantsTableOnly();
        if (selectedTenantId) openTenantControlDrawer();
    }

    function openTenantControlDrawer() {
        const t = tenants.find((x) => x.id === selectedTenantId);
        if (!t) return;

        const plans = registries.plans?.length ? registries.plans : [
            { slug: 'starter', name: 'Starter' },
            { slug: 'growth', name: 'Growth' },
            { slug: 'enterprise', name: 'Enterprise' }
        ];
        const workspaceUrl = `${scheme}://${t.subdomain}.${baseDomain}`;

        openSlideOver({
            title: t.school_name,
            subtitle: `${t.subdomain}.${baseDomain} \u00b7 ${t.curriculum_name || t.curriculum_code || ''}`,
            kicker: 'TENANT REGISTRY',
            icon: 'school',
            badge: String(t.verification_status || 'pending').replace(/_/g, ' '),
            size: 'md',
            expandable: true,
            menuItems: [
                {
                    label: 'Open School Workspace',
                    icon: 'external-link',
                    onSelect: () => window.open(workspaceUrl, '_blank')
                },
                {
                    label: 'Copy Workspace URL',
                    icon: 'copy',
                    onSelect: () => {
                        navigator.clipboard?.writeText(workspaceUrl);
                        toast.success('Copied', 'Workspace URL copied to clipboard.');
                    }
                },
                {
                    label: 'Copy Subdomain',
                    icon: 'hash',
                    onSelect: () => {
                        navigator.clipboard?.writeText(t.subdomain);
                        toast.success('Copied', `Subdomain ${t.subdomain} copied.`);
                    }
                }
            ],
            bodyHtml: `
                <div class="d-flex justify-content-between align-items-center gap-2 mb-3">
                    ${statusPillHtml(t.verification_status)}
                    <button type="button" id="drawer-copy-url-btn" class="btn btn-ghost-minimal btn-sm px-2 py-1 d-inline-flex align-items-center gap-1">
                        ${renderIcon('copy', { size: 13 })}<span>Copy Workspace URL</span>
                    </button>
                </div>

                <!-- Live Tenant Diagnostics Grid -->
                <div class="row g-2 mb-3">
                    <div class="col-4"><div class="surface-inset p-2 text-center"><div class="text-subtle-ink" style="font-size:0.7rem;">Students</div><div class="fw-semibold text-white font-mono-subtle">${Number(t.student_count || 0)}</div></div></div>
                    <div class="col-4"><div class="surface-inset p-2 text-center"><div class="text-subtle-ink" style="font-size:0.7rem;">Staff</div><div class="fw-semibold text-white font-mono-subtle">${Number(t.staff_count || 0)}</div></div></div>
                    <div class="col-4"><div class="surface-inset p-2 text-center"><div class="text-subtle-ink" style="font-size:0.7rem;">Collected</div><div class="fw-semibold text-white font-mono-subtle" style="font-size:0.78rem;">${formatCurrency(t.fee_collected || 0, 'NGN')}</div></div></div>
                    <div class="col-4"><div class="surface-inset p-2 text-center"><div class="text-subtle-ink" style="font-size:0.7rem;">Terminals</div><div class="fw-semibold text-white font-mono-subtle">${Number(t.terminal_count || 0)}</div></div></div>
                    <div class="col-4"><div class="surface-inset p-2 text-center"><div class="text-subtle-ink" style="font-size:0.7rem;">Modules</div><div class="fw-semibold text-white font-mono-subtle">${Number(t.active_modules_count || 0)}</div></div></div>
                    <div class="col-4"><div class="surface-inset p-2 text-center"><div class="text-subtle-ink" style="font-size:0.7rem;">Last Sync</div><div class="fw-semibold text-white" style="font-size:0.72rem;">${escapeHtml(t.last_sync_at ? fmtDate(t.last_sync_at) : 'Never')}</div></div></div>
                </div>

                <!-- Collapsible Management Suite -->
                <div class="lobey-collapsible-stack mb-3">
                    ${renderCollapsibleSection({
                        id: 'sa-sec-lifecycle',
                        title: 'Workspace Verification & Suspension',
                        subtitle: 'Approve, reject, pause, or suspend tenant access',
                        icon: 'fa-solid fa-shield-halved',
                        open: true,
                        badgeHtml: statusPillHtml(t.verification_status),
                        bodyHtml: `
                            <input id="lc-reason" type="text" value="${escapeHtml(t.suspension_reason || t.rejection_reason || '')}" placeholder="Optional administrative reason / notice shown to school..." class="form-control form-control-sm lobey-input mb-3" />
                            <div class="d-flex align-items-center gap-2 flex-wrap">
                                <button type="button" class="btn btn-primary-minimal btn-sm lc-action-btn d-inline-flex align-items-center gap-2" data-st="verified">
                                    ${renderIcon('check', { size: 13 })}<span>Approve &amp; Verify</span>
                                </button>
                                <button type="button" id="lc-more-status-btn" class="btn btn-ghost-minimal btn-sm d-inline-flex align-items-center gap-2" aria-haspopup="menu" aria-expanded="false" data-tooltip="More lifecycle status actions">
                                    ${renderIcon('more-horizontal', { size: 14 })}<span>Status Options</span>
                                </button>
                            </div>
                        `
                    })}

                    ${renderCollapsibleSection({
                        id: 'sa-sec-impersonation',
                        title: 'School Impersonation',
                        subtitle: 'Open this school for audit or full configuration',
                        icon: 'fa-solid fa-eye',
                        open: false,
                        badgeHtml: '<span class="lobey-pill text-warning">5 min single-use \u00b7 Logged</span>',
                        bodyHtml: `
                            <p class="text-muted-ink mb-3" style="font-size:0.76rem;">
                                Open the workspace without a school password or PIN. Every session is recorded.
                            </p>
                            <div class="d-flex flex-wrap gap-2 mb-3">
                                <button type="button" id="drawer-impersonate-readonly-btn" class="btn btn-ghost-minimal btn-sm flex-grow-1 d-inline-flex align-items-center justify-content-center gap-2" ${t.verification_status !== 'verified' ? 'disabled' : ''}>
                                    ${renderIcon('eye', { size: 14 })}<span>Audit</span>
                                </button>
                                <button type="button" id="drawer-impersonate-full-btn" class="btn btn-primary-minimal btn-sm flex-grow-1 d-inline-flex align-items-center justify-content-center gap-2" ${t.verification_status !== 'verified' ? 'disabled' : ''}>
                                    ${renderIcon('sliders', { size: 14 })}<span>Configure</span>
                                </button>
                            </div>
                            <div>
                                <div class="d-flex align-items-center justify-content-between mb-1">
                                    <span class="text-subtle-ink fw-semibold" style="font-size:0.7rem; text-transform:uppercase; letter-spacing:0.04em;">Impersonation Audit Trail</span>
                                    <button type="button" id="drawer-refresh-imp-logs-btn" class="btn btn-link p-0 text-subtle-ink text-decoration-none" style="font-size:0.7rem;">Refresh</button>
                                </div>
                                <div id="drawer-imp-logs-slot" class="surface-inset p-2 rounded" style="max-height:150px; overflow-y:auto; font-size:0.72rem;">
                                    <span class="text-subtle-ink">Loading audit records...</span>
                                </div>
                            </div>
                        `
                    })}

                    ${renderCollapsibleSection({
                        id: 'sa-sec-plan',
                        title: 'Override Plan / Grant Comp Trial',
                        subtitle: 'Assign tier entitlements or comp evaluation trial period',
                        icon: 'fa-solid fa-sparkles',
                        open: true,
                        badgeHtml: t.is_plan_expired ? `
                            <span class="lobey-status-pill is-suspended" style="font-size:0.65rem;">Expired \u00b7 ${t.revoked_modules_count || 0} revoked</span>
                        ` : (t.plan_expires_at ? `
                            <span class="lobey-pill text-subtle-ink" style="font-size:0.65rem;">Exp: ${escapeHtml(String(t.plan_expires_at).slice(0, 10))}</span>
                        ` : ''),
                        bodyHtml: `
                            <form id="drawer-plan-form">
                                <div class="row g-2 mb-2">
                                    <div class="col-7">
                                        <select name="plan_slug" class="form-select form-select-sm lobey-input">
                                            ${plans.map((p) => `<option value="${escapeHtml(p.slug)}" ${p.slug === t.plan_slug ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('')}
                                        </select>
                                    </div>
                                    <div class="col-5">
                                        <input name="trial_days" type="number" min="0" max="365" placeholder="Trial days (opt)" class="form-control form-control-sm lobey-input font-mono-subtle" />
                                    </div>
                                </div>
                                <div class="d-flex gap-2">
                                    <button type="submit" id="drawer-plan-btn" class="btn btn-primary-minimal btn-sm flex-grow-1">Apply Plan Override</button>
                                    ${t.plan_slug && t.plan_slug !== 'starter' && !t.is_plan_expired ? `
                                        <button type="button" id="drawer-expire-plan-btn" class="btn btn-danger-minimal btn-sm text-nowrap" title="Expire subscription now and revoke ineligible apps">
                                            Expire Now
                                        </button>
                                    ` : ''}
                                </div>
                            </form>
                        `
                    })}

                    ${renderCollapsibleSection({
                        id: 'sa-sec-recovery',
                        title: 'Owner Credential Recovery & Terminal Unlock',
                        subtitle: `Owner: ${t.owner_name || 'Admin'} (${t.owner_email || '\u2014'})`,
                        icon: 'fa-solid fa-key',
                        open: false,
                        badgeHtml: '<span class="lobey-pill text-warning">Security Override</span>',
                        bodyHtml: `
                            <form id="drawer-recovery-form">
                                <div class="row g-2 mb-2">
                                    <div class="col-7">
                                        <input name="new_password" type="password" placeholder="New password (6+ chars)" autocomplete="new-password" class="form-control form-control-sm lobey-input" />
                                    </div>
                                    <div class="col-5">
                                        <input name="new_pin" type="text" inputmode="numeric" maxlength="6" placeholder="New PIN (4-6)" class="form-control form-control-sm lobey-input font-mono-subtle" />
                                    </div>
                                </div>
                                <div class="form-check form-switch mb-2">
                                    <input class="form-check-input" type="checkbox" role="switch" id="rec-unlock-terms" name="unlock_terminals" />
                                    <label class="form-check-label small text-muted-ink" for="rec-unlock-terms">Re-authorize revoked terminals &amp; clear login lockouts</label>
                                </div>
                                <button type="submit" id="drawer-rec-btn" class="btn btn-ghost-minimal btn-sm w-100">Reset Credentials / Unlock</button>
                            </form>
                        `
                    })}
                </div>
            `,
            onClose: () => {
                document.getElementById('lobey-singleton-drawer')?.classList.remove('office-tenant-detail-sheet');
                selectedTenantId = null;
            },
            onMount: ({ el: drawerEl, bodyEl, close }) => {
                drawerEl?.classList.add('office-tenant-detail-sheet');
                bindCollapsibleSections(bodyEl);
                bodyEl.querySelector('#drawer-copy-url-btn')?.addEventListener('click', async () => {
                    try {
                        await navigator.clipboard.writeText(workspaceUrl);
                        toast.success('Copied URL', workspaceUrl);
                    } catch {
                        toast.info('Workspace URL', workspaceUrl);
                    }
                });

                const applyLifecycleStatus = async (status, triggerBtn) => {
                    const reason = bodyEl.querySelector('#lc-reason')?.value.trim() || '';

                    if (status === 'suspended' || status === 'rejected') {
                        const ok = await confirmDialog({
                            title: status === 'suspended' ? `Suspend ${t.school_name}?` : `Reject ${t.school_name}?`,
                            message: status === 'suspended'
                                ? 'Suspending this workspace immediately blocks online sign-in and cloud sync for all staff and students until reactivated.'
                                : 'Rejecting this registration moves it out of the pending review queue.',
                            detail: `${t.subdomain}.${baseDomain}`,
                            confirmLabel: status === 'suspended' ? 'Suspend Workspace' : 'Reject Registration',
                            variant: 'danger'
                        });
                        if (!ok) return;
                    }

                    if (triggerBtn) setButtonLoading(triggerBtn, true, '...');
                    try {
                        await officeFetch('/api/v1/superadmin/verify', {
                            method: 'POST',
                            body: JSON.stringify({ tenant_id: t.id, status, reason })
                        });
                        toast.success('Lifecycle updated', `${t.school_name} is now ${status.replace('_', ' ')}.`);
                        close();
                        await loadAllAndDraw({ showTabSkeleton: false });
                    } catch (err) {
                        toast.error('Update failed', err.message);
                        if (triggerBtn) setButtonLoading(triggerBtn, false);
                    }
                };

                bodyEl.querySelectorAll('.lc-action-btn').forEach((btn) => {
                    btn.addEventListener('click', () => applyLifecycleStatus(btn.dataset.st, btn));
                });

                bodyEl.querySelector('#lc-more-status-btn')?.addEventListener('click', (e) => {
                    openMenu({
                        trigger: e.currentTarget,
                        width: 220,
                        items: [
                            {
                                label: 'Place on Hold',
                                subtitle: 'Temporarily pause tenant operations',
                                icon: 'pause',
                                onSelect: () => applyLifecycleStatus('on_hold', e.currentTarget)
                            },
                            {
                                label: 'Reject Registration',
                                subtitle: 'Move out of verification queue',
                                icon: 'x',
                                danger: false,
                                onSelect: () => applyLifecycleStatus('rejected', e.currentTarget)
                            },
                            { type: 'divider' },
                            {
                                label: 'Suspend Workspace',
                                subtitle: 'Block sign-in and sync immediately',
                                icon: 'alert-triangle',
                                danger: true,
                                onSelect: () => applyLifecycleStatus('suspended', e.currentTarget)
                            }
                        ]
                    });
                });

                const loadImpersonationLogs = async () => {
                    const slot = bodyEl.querySelector('#drawer-imp-logs-slot');
                    if (!slot) return;
                    try {
                        const lRes = await officeFetch(`/api/v1/superadmin/impersonate/logs?tenant_id=${encodeURIComponent(t.id)}&limit=10`);
                        const logs = lRes.logs || [];
                        if (logs.length === 0) {
                            slot.innerHTML = '<span class="text-subtle-ink">No support impersonation sessions recorded for this school.</span>';
                            return;
                        }
                        slot.innerHTML = logs.map((l) => {
                            const isConsumed = Boolean(l.consumed_at_ms);
                            const isExpired = Number(l.expires_at_ms) < Date.now() && !isConsumed;
                            const stBadge = isConsumed
                                ? '<span class="badge bg-success bg-opacity-25 text-success" style="font-size:0.6rem;">Consumed</span>'
                                : (isExpired ? '<span class="badge bg-secondary bg-opacity-25 text-subtle-ink" style="font-size:0.6rem;">Expired</span>' : '<span class="badge bg-warning bg-opacity-25 text-warning" style="font-size:0.6rem;">Active</span>');
                            const controlLabel = l.control_mode === 'full_control' ? 'Configure' : 'Audit';
                            return `
                                <div class="d-flex justify-content-between align-items-center py-1 border-bottom border-secondary border-opacity-10">
                                    <div class="text-truncate me-2" style="max-width: 65%;">
                                        <div class="text-white fw-medium text-truncate">${escapeHtml(l.admin_email || 'Superadmin')}</div>
                                        <div class="text-subtle-ink" style="font-size:0.65rem;">${controlLabel} \u00b7 IP: ${escapeHtml(l.ip_address || '\u2014')} \u00b7 ${formatRelativeTime(l.issued_at_ms)}</div>
                                    </div>
                                    <div>${stBadge}</div>
                                </div>
                            `;
                        }).join('');
                    } catch (err) {
                        slot.innerHTML = `<span class="text-danger">Failed to load logs: ${escapeHtml(err.message)}</span>`;
                    }
                };

                loadImpersonationLogs();
                bodyEl.querySelector('#drawer-refresh-imp-logs-btn')?.addEventListener('click', loadImpersonationLogs);

                const startImpersonation = async (e, controlMode) => {
                    const btn = e.currentTarget;
                    if (controlMode === 'full_control') {
                        const confirmed = await confirmDialog({
                            title: `Configure ${t.school_name}?`,
                            message: 'Open this school with Superadmin full-control access. Changes are allowed and will be recorded in the audit trail.',
                            detail: `${t.subdomain}.${baseDomain}`,
                            confirmLabel: 'Open Full Control',
                            variant: 'danger'
                        });
                        if (!confirmed) return;
                    }
                    setButtonLoading(btn, true, 'Opening...');
                    try {
                        const res = await officeFetch('/api/v1/superadmin/impersonate/init', {
                            method: 'POST',
                            body: JSON.stringify({ tenant_id: t.id, control_mode: controlMode })
                        });
                        toast.warning(
                            controlMode === 'full_control' ? 'Full-control session issued' : 'Audit session issued',
                            'The 5-minute school access token is ready.'
                        );
                        const launchUrl = res.launch_url || res.redirect_url;
                        if (launchUrl) window.open(launchUrl, '_blank', 'noopener');
                        loadImpersonationLogs();
                    } catch (err) {
                        toast.error('Impersonation failed', err.message);
                    } finally {
                        setButtonLoading(btn, false);
                    }
                };
                bodyEl.querySelector('#drawer-impersonate-readonly-btn')?.addEventListener('click', (e) => startImpersonation(e, 'read_only'));
                bodyEl.querySelector('#drawer-impersonate-full-btn')?.addEventListener('click', (e) => startImpersonation(e, 'full_control'));

                bodyEl.querySelector('#drawer-plan-form')?.addEventListener('submit', async (e) => {
                    e.preventDefault();
                    const btn = bodyEl.querySelector('#drawer-plan-btn');
                    const fd = new FormData(e.target);
                    setButtonLoading(btn, true, 'Updating...');
                    try {
                        const res = await officeFetch('/api/v1/superadmin/tenants/plan', {
                            method: 'POST',
                            body: JSON.stringify({
                                tenant_id: t.id,
                                plan_slug: fd.get('plan_slug'),
                                trial_days: fd.get('trial_days')
                            })
                        });
                        const revCount = (res.newly_revoked_modules || []).length;
                        toast.success(
                            'Plan overridden',
                            revCount > 0
                                ? `${t.school_name} updated and ${revCount} ineligible app${revCount === 1 ? ' was' : 's were'} revoked.`
                                : `${t.school_name} subscription updated.`
                        );
                        close();
                        await loadAllAndDraw({ showTabSkeleton: false });
                    } catch (err) {
                        toast.error('Override failed', err.message);
                        setButtonLoading(btn, false);
                    }
                });

                bodyEl.querySelector('#drawer-expire-plan-btn')?.addEventListener('click', async (e) => {
                    const btn = e.currentTarget;
                    const ok = await confirmDialog({
                        title: `Expire ${t.school_name}'s plan now?`,
                        message: 'This immediately marks the school\'s subscription as expired, reverts effective entitlements to Starter, and revokes any ineligible add-on apps until renewed.',
                        detail: `${t.subdomain}.${baseDomain} \u00b7 ${t.plan_name || t.plan_slug}`,
                        confirmLabel: 'Expire & Revoke Apps',
                        variant: 'danger'
                    });
                    if (!ok) return;

                    setButtonLoading(btn, true, 'Expiring...');
                    try {
                        const res = await officeFetch('/api/v1/superadmin/tenants/plan', {
                            method: 'POST',
                            body: JSON.stringify({
                                tenant_id: t.id,
                                plan_slug: t.plan_slug,
                                expire_now: true
                            })
                        });
                        const revCount = (res.newly_revoked_modules || []).length;
                        toast.warning(
                            'Plan expired',
                            revCount > 0
                                ? `Expired ${t.school_name} and revoked ${revCount} ineligible app${revCount === 1 ? '' : 's'}.`
                                : `Expired ${t.school_name}'s plan.`
                        );
                        close();
                        await loadAllAndDraw({ showTabSkeleton: false });
                    } catch (err) {
                        toast.error('Expiration failed', err.message);
                        setButtonLoading(btn, false);
                    }
                });

                bodyEl.querySelector('#drawer-recovery-form')?.addEventListener('submit', async (e) => {
                    e.preventDefault();
                    const btn = bodyEl.querySelector('#drawer-rec-btn');
                    const fd = new FormData(e.target);
                    setButtonLoading(btn, true, 'Recovering...');
                    try {
                        const res = await officeFetch('/api/v1/superadmin/tenants/reset-owner', {
                            method: 'POST',
                            body: JSON.stringify({
                                tenant_id: t.id,
                                new_password: fd.get('new_password'),
                                new_pin: fd.get('new_pin'),
                                unlock_terminals: bodyEl.querySelector('#rec-unlock-terms')?.checked || false
                            })
                        });
                        toast.success('Recovery complete', `Applied: ${(res.actions || []).join(', ')}.`);
                        e.target.reset();
                    } catch (err) {
                        toast.error('Recovery failed', err.message);
                    } finally {
                        setButtonLoading(btn, false);
                    }
                });
            }
        });
    }

    // ========================================================================
    // TAB 3: GLOBAL REGISTRY MANAGERS (CURRICULA, APP STORE, PLANS & DISCOUNTS)
    // ========================================================================
    function renderRegistriesTab(el) {
        const curricula = dedupeByKey(registries.curricula, 'code');
        const modules = dedupeByKey(registries.modules, 'slug');
        const plans = dedupeByKey(registries.plans, 'slug');
        const planCounts = telemetry?.kpis?.plan_breakdown || {};

        el.innerHTML = `
            <div class="d-flex flex-wrap justify-content-between align-items-end gap-3 mb-4">
                <div>
                    <h1 class="font-editorial display-6 text-white mb-0">Curricula, App Store &amp; Plans</h1>
                </div>
                <div class="lobey-subtabs" role="tablist" aria-label="Global registry managers">
                    <button type="button" class="lobey-subtab ${registrySubtab === 'curricula' ? 'active' : ''}" data-rsub="curricula" data-tooltip="Curriculum Blueprints (${curricula.length})" data-tooltip-pos="bottom">
                        ${renderIcon('academics', { size: 14 })}<span>Curricula</span><span class="opacity-75 font-mono-subtle">${curricula.length}</span>
                    </button>
                    <button type="button" class="lobey-subtab ${registrySubtab === 'modules' ? 'active' : ''}" data-rsub="modules" data-tooltip="App Store Module Catalog (${modules.length})" data-tooltip-pos="bottom">
                        ${renderIcon('appstore', { size: 14 })}<span>Catalog</span><span class="opacity-75 font-mono-subtle">${modules.length}</span>
                    </button>
                    <button type="button" class="lobey-subtab ${registrySubtab === 'plans' ? 'active' : ''}" data-rsub="plans" data-tooltip="Subscription Plans &amp; Hierarchical Tiers (${plans.length})" data-tooltip-pos="bottom">
                        ${renderIcon('sparkles', { size: 14 })}<span>Plans</span><span class="opacity-75 font-mono-subtle">${plans.length}</span>
                    </button>
                </div>
            </div>
            <div id="registry-sub-body"></div>
        `;

        el.querySelectorAll('[data-rsub]').forEach((btn) => {
            btn.addEventListener('click', () => {
                registrySubtab = btn.dataset.rsub;
                syncShellChrome();
                renderRegistriesTab(el);
            });
        });

        const subEl = el.querySelector('#registry-sub-body');

        if (registrySubtab === 'curricula') {
            const active = curricula.find((c) => c.id === editingCurriculumId) || curricula[0] || {
                id: '', code: '', name: '', region: 'Global',
                calendar_structure: { periods: 3, labels: ['First Term', 'Second Term', 'Third Term'] },
                level_hierarchy: { stages: [] },
                assessment_schema: { columns: [{ key: 'ca1', label: '1st CA', max: 20 }, { key: 'ca2', label: '2nd CA', max: 20 }, { key: 'exam', label: 'Exam', max: 60 }], total: 100 },
                grading_scale: [{ grade: 'A', min: 70, max: 100, remark: 'Excellent' }]
            };
            subEl.innerHTML = `
                <div class="row g-4">
                    <div class="col-lg-4">
                        <div class="surface-card p-3">
                            <div class="d-flex justify-content-between align-items-center mb-2 px-1">
                                <span class="small fw-semibold text-white d-inline-flex align-items-center gap-2">
                                    ${renderIcon('academics', { size: 14, className: 'text-subtle-ink' })}
                                    <span>Global Presets</span>
                                </span>
                                <button type="button" id="new-curr-btn" class="lobey-icon-btn" data-tooltip="Create Curriculum Blueprint" aria-label="Create curriculum blueprint" style="width:28px;height:28px;">
                                    ${renderIcon('plus', { size: 14 })}
                                </button>
                            </div>
                            <div class="d-flex flex-column gap-1">
                                ${curricula.map((c) => `
                                    <button type="button" class="lobey-option-card py-2 px-3 pick-curr-btn ${active.id === c.id ? 'selected' : ''}" data-id="${escapeHtml(c.id)}">
                                        <div class="small fw-semibold text-white">${escapeHtml(c.name)}</div>
                                        <div class="font-mono-subtle text-subtle-ink" style="font-size:0.72rem;">${escapeHtml(c.code)} \u00b7 ${escapeHtml(c.region)}</div>
                                    </button>
                                `).join('')}
                            </div>
                        </div>
                    </div>
                    <div class="col-lg-8">
                        <form id="curr-save-form" class="surface-card p-4">
                            <div class="d-flex justify-content-between align-items-center mb-3">
                                <div class="d-flex align-items-center gap-2">
                                    <span class="text-subtle-ink">${renderIcon('academics', { size: 17 })}</span>
                                    <h2 class="h6 fw-semibold text-white mb-0">${active.id ? `Edit ${escapeHtml(active.code)}` : 'Create Curriculum Blueprint'}</h2>
                                </div>
                                ${active.id ? `<button type="button" id="clone-curr-btn" class="lobey-icon-btn" data-tooltip="Clone Blueprint as New" aria-label="Clone blueprint as new">${renderIcon('copy', { size: 14 })}</button>` : ''}
                            </div>
                            <input type="hidden" name="id" value="${escapeHtml(active.id || '')}" />
                            <div class="row g-2 mb-3">
                                <div class="col-md-4"><label class="lobey-label">Code</label><input name="code" required value="${escapeHtml(active.code || '')}" class="form-control form-control-sm lobey-input font-mono-subtle" /></div>
                                <div class="col-md-5"><label class="lobey-label">Blueprint Name</label><input name="name" required value="${escapeHtml(active.name || '')}" class="form-control form-control-sm lobey-input" /></div>
                                <div class="col-md-3"><label class="lobey-label">Region</label><input name="region" value="${escapeHtml(active.region || 'Global')}" class="form-control form-control-sm lobey-input" /></div>
                            </div>

                            <div id="curr-live-summary" class="surface-inset p-3 mb-3 small"></div>

                            <div class="row g-3 mb-3">
                                <div class="col-md-6"><label class="lobey-label">Calendar Structure (JSON)</label><textarea name="calendar_structure" rows="4" class="form-control form-control-sm lobey-input font-mono-subtle curr-json-field">${escapeHtml(JSON.stringify(active.calendar_structure, null, 2))}</textarea></div>
                                <div class="col-md-6"><label class="lobey-label">Assessment Schema (JSON)</label><textarea name="assessment_schema" rows="4" class="form-control form-control-sm lobey-input font-mono-subtle curr-json-field">${escapeHtml(JSON.stringify(active.assessment_schema, null, 2))}</textarea></div>
                                <div class="col-md-6"><label class="lobey-label">Level Hierarchy (JSON)</label><textarea name="level_hierarchy" rows="5" class="form-control form-control-sm lobey-input font-mono-subtle curr-json-field">${escapeHtml(JSON.stringify(active.level_hierarchy, null, 2))}</textarea></div>
                                <div class="col-md-6"><label class="lobey-label">Grading Scale (JSON)</label><textarea name="grading_scale" rows="5" class="form-control form-control-sm lobey-input font-mono-subtle curr-json-field">${escapeHtml(JSON.stringify(active.grading_scale, null, 2))}</textarea></div>
                            </div>
                            <button type="submit" id="save-curr-btn" class="btn btn-primary-minimal btn-sm px-4 py-2">Save Curriculum Blueprint</button>
                        </form>
                    </div>
                </div>
            `;

            const updateCurrSummary = () => {
                const box = subEl.querySelector('#curr-live-summary');
                const form = subEl.querySelector('#curr-save-form');
                if (!box || !form) return;
                try {
                    const cal = JSON.parse(form.querySelector('[name="calendar_structure"]').value || '{}');
                    const ass = JSON.parse(form.querySelector('[name="assessment_schema"]').value || '{}');
                    const lvl = JSON.parse(form.querySelector('[name="level_hierarchy"]').value || '{}');
                    const grd = JSON.parse(form.querySelector('[name="grading_scale"]').value || '[]');
                    const cols = Array.isArray(ass.columns) ? ass.columns : [];
                    const totalWeight = cols.reduce((s, c) => s + (Number(c.max) || 0), 0);
                    const stages = Array.isArray(lvl.stages) ? lvl.stages : [];
                    const classCount = stages.reduce((s, st) => s + (Array.isArray(st.classes) ? st.classes.length : 0), 0);
                    const weightOk = totalWeight === 100;
                    box.innerHTML = `
                        <div class="d-flex flex-wrap justify-content-between align-items-center gap-2">
                            <div class="d-flex flex-wrap gap-2">
                                <span class="lobey-pill text-white">${(cal.labels || []).length} terms</span>
                                <span class="lobey-pill text-white">${stages.length} stages \u00b7 ${classCount} levels</span>
                                <span class="lobey-pill ${weightOk ? 'text-success' : 'text-warning'}">Assessment Sum: ${totalWeight}% ${weightOk ? '\u2713' : '(should be 100%)'}</span>
                                <span class="lobey-pill text-white">${Array.isArray(grd) ? grd.length : 0} grade bands</span>
                            </div>
                            <span class="small text-success d-inline-flex align-items-center gap-1">${renderIcon('check-circle', { size: 13 })}<span>Valid JSON</span></span>
                        </div>
                    `;
                } catch (err) {
                    box.innerHTML = `<span class="text-danger d-inline-flex align-items-center gap-1">${renderIcon('alert-triangle', { size: 13 })}<span>JSON Syntax Error: ${escapeHtml(err.message)}</span></span>`;
                }
            };
            updateCurrSummary();
            subEl.querySelectorAll('.curr-json-field').forEach((ta) => ta.addEventListener('input', updateCurrSummary));

            subEl.querySelectorAll('.pick-curr-btn').forEach((b) => b.addEventListener('click', () => { editingCurriculumId = b.dataset.id; renderRegistriesTab(el); }));
            subEl.querySelector('#new-curr-btn')?.addEventListener('click', () => { editingCurriculumId = '__new__'; renderRegistriesTab(el); });
            subEl.querySelector('#clone-curr-btn')?.addEventListener('click', () => {
                const form = subEl.querySelector('#curr-save-form');
                if (!form) return;
                form.querySelector('[name="id"]').value = '';
                form.querySelector('[name="code"]').value = `${active.code}_COPY`;
                form.querySelector('[name="name"]').value = `${active.name} (Copy)`;
                toast.info('Cloned in editor', 'Adjust code/name and click Save to create the new preset.');
            });
            subEl.querySelector('#curr-save-form')?.addEventListener('submit', async (e) => {
                e.preventDefault();
                const btn = subEl.querySelector('#save-curr-btn');
                const fd = new FormData(e.target);
                try {
                    const payload = {
                        id: fd.get('id'),
                        code: fd.get('code'),
                        name: fd.get('name'),
                        region: fd.get('region'),
                        calendar_structure: JSON.parse(String(fd.get('calendar_structure') || '{}')),
                        assessment_schema: JSON.parse(String(fd.get('assessment_schema') || '{}')),
                        level_hierarchy: JSON.parse(String(fd.get('level_hierarchy') || '{}')),
                        grading_scale: JSON.parse(String(fd.get('grading_scale') || '[]'))
                    };
                    setButtonLoading(btn, true, 'Saving...');
                    const res = await officeFetch('/api/v1/superadmin/curricula/save', { method: 'POST', body: JSON.stringify(payload) });
                    editingCurriculumId = res.curriculum?.id || null;
                    toast.success('Curriculum saved', `${payload.name} published to onboarding registry.`);
                    await loadAllAndDraw({ showTabSkeleton: false });
                } catch (err) {
                    toast.error('Invalid JSON or save error', err.message);
                    setButtonLoading(btn, false);
                }
            });
        } else if (registrySubtab === 'modules') {
            const active = modules.find((m) => m.slug === editingModuleSlug) || modules[0] || {
                slug: '', name: '', category: 'academics', icon_class: 'fa-solid fa-cube',
                developer_name: 'Lobey Core', min_plan_slug: 'starter', version: '1.0.0',
                offline_capable: true, description: '', config_fields_schema: [], features: []
            };
            subEl.innerHTML = `
                <div class="row g-4">
                    <div class="col-lg-4">
                        <div class="surface-card p-3">
                            <div class="d-flex justify-content-between align-items-center mb-2 px-1">
                                <span class="small fw-semibold text-white d-inline-flex align-items-center gap-2">
                                    ${renderIcon('appstore', { size: 14, className: 'text-subtle-ink' })}
                                    <span>App Store Modules</span>
                                </span>
                                <button type="button" id="new-mod-btn" class="lobey-icon-btn" data-tooltip="Publish New Module" aria-label="Publish new module" style="width:28px;height:28px;">
                                    ${renderIcon('plus', { size: 14 })}
                                </button>
                            </div>
                            <div class="d-flex flex-column gap-1">
                                ${modules.map((m) => `
                                    <button type="button" class="lobey-option-card py-2 px-3 pick-mod-btn ${active.slug === m.slug ? 'selected' : ''}" data-slug="${escapeHtml(m.slug)}">
                                        <div class="d-flex justify-content-between align-items-center gap-2">
                                            <span class="small fw-semibold text-white text-truncate">${escapeHtml(m.name)}</span>
                                            <span class="lobey-pill" style="font-size:0.65rem;">${m.is_core_mandatory ? 'Core (All)' : `${escapeHtml(m.min_plan_name || m.min_plan_slug || 'Starter')}+`}</span>
                                        </div>
                                        <div class="font-mono-subtle text-subtle-ink" style="font-size:0.72rem;">${escapeHtml(m.slug)}</div>
                                    </button>
                                `).join('')}
                            </div>
                        </div>
                    </div>
                    <div class="col-lg-8">
                        <form id="mod-save-form" class="surface-card p-4">
                            <div class="d-flex align-items-center gap-3 mb-3">
                                <div class="os-app-squircle os-app-squircle-sm" id="mod-icon-preview">
                                    ${renderIcon(active.icon_class || 'cube', { size: 20 })}
                                </div>
                                <div>
                                    <h2 class="h6 fw-semibold text-white mb-0">${active.slug ? `Edit ${escapeHtml(active.name)}` : 'Publish New App Store Module'}</h2>
                                    <div class="small text-subtle-ink">Set the <strong>Minimum Tier Required</strong> \u2014 higher tiers inherit this module automatically.</div>
                                </div>
                            </div>
                            <div class="row g-2 mb-2">
                                <div class="col-md-4"><label class="lobey-label">Module Slug</label><input name="slug" required value="${escapeHtml(active.slug || '')}" class="form-control form-control-sm lobey-input font-mono-subtle" /></div>
                                <div class="col-md-4"><label class="lobey-label">App Name</label><input name="name" required value="${escapeHtml(active.name || '')}" class="form-control form-control-sm lobey-input" /></div>
                                <div class="col-md-4"><label class="lobey-label">Minimum Tier Required</label>
                                    <select name="min_plan_slug" class="form-select form-select-sm lobey-input" ${active.is_core_mandatory ? 'disabled' : ''}>
                                        ${(plans.length ? plans : [{ slug: 'starter', name: 'Starter', tier_rank: 1 }, { slug: 'growth', name: 'Growth', tier_rank: 2 }, { slug: 'enterprise', name: 'Enterprise', tier_rank: 3 }]).map((p, idx) => `<option value="${escapeHtml(p.slug)}" ${active.min_plan_slug === p.slug ? 'selected' : ''}>Tier ${Number(p.tier_rank || idx + 1)} \u00b7 ${escapeHtml(p.name)}+</option>`).join('')}
                                    </select>
                                </div>
                            </div>
                            <div class="row g-2 mb-2">
                                <div class="col-md-4">
                                    <label class="lobey-label">Category</label>
                                    <select name="category" class="form-select form-select-sm lobey-input">
                                        ${MODULE_CATEGORIES.map((cat) => `<option value="${cat.value}" ${(active.category || 'academics') === cat.value ? 'selected' : ''}>${escapeHtml(cat.label)}</option>`).join('')}
                                    </select>
                                </div>
                                <div class="col-md-4"><label class="lobey-label">Icon Identifier</label><input id="mod-icon-inp" name="icon_class" value="${escapeHtml(active.icon_class || 'fa-solid fa-cube')}" class="form-control form-control-sm lobey-input font-mono-subtle" /></div>
                                <div class="col-md-4"><label class="lobey-label">Developer</label><input name="developer_name" value="${escapeHtml(active.developer_name || 'Lobey Core')}" class="form-control form-control-sm lobey-input" /></div>
                            </div>
                            <div class="mb-2"><label class="lobey-label">Short Description</label><input name="description" value="${escapeHtml(active.description || '')}" class="form-control form-control-sm lobey-input" /></div>
                            <div class="mb-3">
                                <div class="d-flex justify-content-between align-items-center mb-1">
                                    <label class="lobey-label mb-0">Config Fields Schema (JSON array)</label>
                                    <span id="mod-schema-status" class="small text-success">Valid JSON</span>
                                </div>
                                <textarea id="mod-schema-ta" name="config_fields_schema" rows="5" class="form-control form-control-sm lobey-input font-mono-subtle">${escapeHtml(JSON.stringify(active.config_fields_schema || [], null, 2))}</textarea>
                            </div>
                            <div class="row g-2 mb-3 align-items-end">
                                <div class="col-md-6">
                                    <label class="lobey-label">Runtime Mode</label>
                                    <select name="runtime_mode" class="form-select form-select-sm lobey-input">
                                        <option value="workflow_integration" ${(active.runtime_mode || 'workflow_integration') !== 'standalone' ? 'selected' : ''}>n8n Workflow Studio Integration</option>
                                        <option value="standalone" ${active.runtime_mode === 'standalone' ? 'selected' : ''}>Standalone Native App (retained code)</option>
                                    </select>
                                </div>
                                <div class="col-md-6 d-flex gap-2 align-items-center">
                                    <span class="lobey-pill" style="font-size:0.65rem;">${active.runtime_mode === 'standalone' ? 'STANDALONE CODE' : 'N8N INTEGRATION'}</span>
                                    ${active.slug ? `<button type="button" id="mod-open-wf-btn" class="btn btn-sm btn-outline-light">Open in Workflow Studio</button>` : ''}
                                </div>
                            </div>
                            <div class="d-flex justify-content-between align-items-center">
                                <div class="form-check form-switch mb-0">
                                    <input class="form-check-input" type="checkbox" role="switch" id="mod-off-cap" name="offline_capable" ${active.offline_capable ? 'checked' : ''} />
                                    <label class="form-check-label small text-white" for="mod-off-cap">Works 100% Offline</label>
                                </div>
                                <button type="submit" id="save-mod-btn" class="btn btn-primary-minimal btn-sm px-4 py-2">Save App Store Listing</button>
                            </div>
                        </form>
                    </div>
                </div>
            `;

            subEl.querySelector('#mod-icon-inp')?.addEventListener('input', (e) => {
                const slot = subEl.querySelector('#mod-icon-preview');
                if (slot) slot.innerHTML = renderIcon(e.target.value.trim() || 'cube', { size: 20 });
            });
            subEl.querySelector('#mod-schema-ta')?.addEventListener('input', (e) => {
                const st = subEl.querySelector('#mod-schema-status');
                if (!st) return;
                try {
                    const parsed = JSON.parse(e.target.value || '[]');
                    if (!Array.isArray(parsed)) throw new Error('Must be a JSON array');
                    st.className = 'small text-success';
                    st.textContent = `Valid JSON (${parsed.length} field${parsed.length === 1 ? '' : 's'})`;
                } catch (err) {
                    st.className = 'small text-danger';
                    st.textContent = err.message;
                }
            });

            subEl.querySelectorAll('.pick-mod-btn').forEach((b) => b.addEventListener('click', () => { editingModuleSlug = b.dataset.slug; renderRegistriesTab(el); }));
            subEl.querySelector('#new-mod-btn')?.addEventListener('click', () => { editingModuleSlug = '__new__'; renderRegistriesTab(el); });
            subEl.querySelector('#mod-open-wf-btn')?.addEventListener('click', () => {
                pendingWorkflowModuleSlug = active.slug;
                switchOfficeSection('workflows');
            });
            subEl.querySelector('#mod-save-form')?.addEventListener('submit', async (e) => {
                e.preventDefault();
                const btn = subEl.querySelector('#save-mod-btn');
                const fd = new FormData(e.target);
                try {
                    const payload = {
                        slug: fd.get('slug'),
                        name: fd.get('name'),
                        category: fd.get('category'),
                        icon_class: fd.get('icon_class'),
                        developer_name: fd.get('developer_name'),
                        min_plan_slug: fd.get('min_plan_slug'),
                        description: fd.get('description'),
                        short_tagline: fd.get('description'),
                        offline_capable: subEl.querySelector('#mod-off-cap')?.checked || false,
                        runtime_mode: fd.get('runtime_mode') || 'workflow_integration',
                        config_fields_schema: JSON.parse(String(fd.get('config_fields_schema') || '[]'))
                    };
                    setButtonLoading(btn, true, 'Saving...');
                    await officeFetch('/api/v1/superadmin/modules/save', { method: 'POST', body: JSON.stringify(payload) });
                    editingModuleSlug = payload.slug;
                    toast.success('App Store module saved', `${payload.name} updated globally.`);
                    await loadAllAndDraw({ showTabSkeleton: false });
                } catch (err) {
                    toast.error('Save failed', err.message);
                    setButtonLoading(btn, false);
                }
            });
        } else {
            const isCreatingNew = editingPlanSlug === '__new__';
            const active = isCreatingNew
                ? {
                    slug: '',
                    name: '',
                    tagline: '',
                    price_termly: 0,
                    annual_discount_pct: 10,
                    currency: 'NGN',
                    max_students: 500,
                    sort_order: plans.length + 1,
                    is_featured: false,
                    is_public: true,
                    badge_label: '',
                    allowed_modules: ['core_directory', 'core_academics'],
                    highlights: ['Offline PWA & Shared Terminal PINs', 'Global Curriculum & Assessment Grid']
                }
                : (plans.find((p) => p.slug === editingPlanSlug) || plans[0]);

            subEl.innerHTML = `
                <div class="row g-4">
                    <div class="col-lg-4">
                        <div class="surface-card p-3">
                            <div class="d-flex justify-content-between align-items-center mb-2 px-1">
                                <span class="small fw-semibold text-white d-inline-flex align-items-center gap-2">
                                    ${renderIcon('sparkles', { size: 14, className: 'text-subtle-ink' })}
                                    <span>Plans &amp; Tiers</span>
                                </span>
                                <button type="button" id="new-plan-btn" class="lobey-icon-btn" data-tooltip="Create New Subscription Tier" aria-label="Create new subscription tier" style="width:28px;height:28px;">
                                    ${renderIcon('plus', { size: 14 })}
                                </button>
                            </div>
                            <div class="d-flex flex-column gap-2">
                                ${plans.map((p) => `
                                    <button type="button" class="lobey-option-card py-2 px-3 pick-plan-btn ${!isCreatingNew && active?.slug === p.slug ? 'selected' : ''}" data-slug="${escapeHtml(p.slug)}">
                                        <div class="d-flex justify-content-between align-items-center gap-2">
                                            <span class="small fw-semibold text-white d-inline-flex align-items-center gap-1">
                                                <span>${escapeHtml(p.name)}</span>
                                                ${p.is_featured ? `<span class="lobey-pill text-white" style="font-size:0.62rem;padding:0.06rem 0.4rem;">Featured</span>` : ''}
                                            </span>
                                            <span class="font-mono-subtle small text-muted-ink">${escapeHtml(p.currency)} ${Number(p.price_termly).toLocaleString()}</span>
                                        </div>
                                        <div class="text-subtle-ink d-flex justify-content-between mt-1" style="font-size:0.72rem;">
                                            <span>${(p.allowed_modules || []).length} modules \u00b7 -${Number(p.annual_discount_pct ?? 10)}% yr \u00b7 ${p.is_public === false ? 'Hidden' : 'Landing'}</span>
                                            <span class="text-white">${Number(planCounts[p.slug] || 0)} schools</span>
                                        </div>
                                    </button>
                                `).join('')}
                            </div>
                        </div>
                    </div>
                    <div class="col-lg-8">
                        ${active ? `
                            <form id="plan-save-form" class="surface-card lp-liquid-glass p-4">
                                <div class="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-3">
                                    <div class="d-flex align-items-start gap-2">
                                        <span class="text-subtle-ink mt-1">${renderIcon('sparkles', { size: 18 })}</span>
                                        <div>
                                            <h2 class="h6 fw-semibold text-white mb-0">${isCreatingNew ? 'Create New Subscription Tier' : `Configure ${escapeHtml(active.name)} Tier`}</h2>
                                            <p class="small text-subtle-ink mb-0">Published tiers appear live on the landing page pricing grid &amp; school upgrade screen.</p>
                                        </div>
                                    </div>
                                    ${!isCreatingNew && active.slug && active.slug !== 'starter' ? `
                                        <button type="button" id="delete-plan-btn" class="lobey-icon-btn is-danger" data-slug="${escapeHtml(active.slug)}" data-tooltip="Delete Custom Tier" aria-label="Delete custom tier">
                                            ${renderIcon('trash', { size: 15 })}
                                        </button>
                                    ` : ''}
                                </div>
                                <div class="row g-2 mb-2">
                                    <div class="col-md-3">
                                        <label class="lobey-label">Tier Slug</label>
                                        <input name="slug" required value="${escapeHtml(active.slug || '')}" ${!isCreatingNew ? 'readonly' : ''} placeholder="e.g. campus_pro" class="form-control form-control-sm lobey-input font-mono-subtle" />
                                    </div>
                                    <div class="col-md-4"><label class="lobey-label">Tier Name</label><input name="name" required value="${escapeHtml(active.name || '')}" placeholder="e.g. Campus Pro" class="form-control form-control-sm lobey-input" /></div>
                                    <div class="col-md-3"><label class="lobey-label">Termly Price</label><input name="price_termly" type="number" min="0" value="${Number(active.price_termly || 0)}" class="form-control form-control-sm lobey-input font-mono-subtle" /></div>
                                    <div class="col-md-2"><label class="lobey-label">Currency</label><input name="currency" value="${escapeHtml(active.currency || 'NGN')}" class="form-control form-control-sm lobey-input font-mono-subtle" /></div>
                                </div>
                                <div class="row g-2 mb-2">
                                    <div class="col-md-3"><label class="lobey-label">Max Students</label><input name="max_students" type="number" value="${active.max_students ?? ''}" placeholder="Unlimited" class="form-control form-control-sm lobey-input font-mono-subtle" /></div>
                                    <div class="col-md-3"><label class="lobey-label">Annual Discount %</label><input name="annual_discount_pct" type="number" min="0" max="50" value="${Number(active.annual_discount_pct ?? 10)}" class="form-control form-control-sm lobey-input font-mono-subtle" /></div>
                                    <div class="col-md-2"><label class="lobey-label">Order</label><input name="sort_order" type="number" min="1" value="${Number(active.sort_order || 1)}" class="form-control form-control-sm lobey-input font-mono-subtle" /></div>
                                    <div class="col-md-4"><label class="lobey-label">Badge Label <span class="text-subtle-ink fw-normal">(Opt)</span></label><input name="badge_label" value="${escapeHtml(active.badge_label || '')}" placeholder="Most Popular" class="form-control form-control-sm lobey-input" /></div>
                                </div>
                                <div class="mb-3"><label class="lobey-label">Tagline</label><input name="tagline" value="${escapeHtml(active.tagline || '')}" placeholder="Short pitch displayed on the landing page card" class="form-control form-control-sm lobey-input" /></div>
                                <div class="d-flex flex-wrap gap-4 surface-inset p-3 mb-3">
                                    <div class="form-check form-switch mb-0">
                                        <input class="form-check-input" type="checkbox" role="switch" id="plan-is-public" name="is_public" ${active.is_public !== false ? 'checked' : ''} />
                                        <label class="form-check-label small text-white" for="plan-is-public">Show on Public Landing Page</label>
                                    </div>
                                    <div class="form-check form-switch mb-0">
                                        <input class="form-check-input" type="checkbox" role="switch" id="plan-is-featured" name="is_featured" ${active.is_featured ? 'checked' : ''} />
                                        <label class="form-check-label small text-white" for="plan-is-featured">Highlight as Recommended Tier</label>
                                    </div>
                                </div>
                                <div class="mb-3">
                                    <div class="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-2">
                                        <div>
                                            <label class="lobey-label mb-0">Hierarchical Module Access (Minimum Tier Required)</label>
                                            <div class="text-subtle-ink" style="font-size:0.72rem;">
                                                Tiers are hierarchical by Order: <strong>${escapeHtml(active.name || 'This tier')}</strong> (Tier ${Number(active.tier_rank || active.sort_order || 1)}) automatically unlocks all modules whose Minimum Tier Required is \u2264 Tier ${Number(active.tier_rank || active.sort_order || 1)}.
                                            </div>
                                        </div>
                                        <span class="lobey-pill text-white font-mono-subtle">${(active.allowed_modules || []).length} total unlocked</span>
                                    </div>

                                    ${(active.inherited_modules || []).length > 0 ? `
                                        <div class="surface-inset p-2 px-3 mb-2 small text-muted-ink d-flex align-items-center gap-2 flex-wrap">
                                            <span class="text-white fw-medium">Inherited from lower tiers:</span>
                                            <span>${(active.inherited_modules || []).length} module${(active.inherited_modules || []).length === 1 ? '' : 's'} automatically included</span>
                                        </div>
                                    ` : ''}

                                    <div class="row g-2">
                                        ${modules.map((m) => {
                                            const activeRank = Number(active.tier_rank || active.sort_order || 1);
                                            const modRank = Number(m.min_plan_rank || 1);
                                            const isUnlockedAtThisTier = m.is_core_mandatory || modRank <= activeRank;
                                            const statusTip = m.is_core_mandatory
                                                ? 'Core \u2014 Included in all tiers'
                                                : (isUnlockedAtThisTier
                                                    ? (modRank < activeRank ? `Inherited from ${m.min_plan_name || m.min_plan_slug}+` : `Unlocked at ${active.name || 'this tier'}`)
                                                    : `Locked \u2014 Requires ${m.min_plan_name || m.min_plan_slug}+`);
                                            const statusIcon = m.is_core_mandatory
                                                ? `<span class="lobey-status-icon is-sm is-info" data-tooltip="${escapeHtml(statusTip)}" aria-label="${escapeHtml(statusTip)}">${renderIcon('shield-check', { size: 12 })}</span>`
                                                : (isUnlockedAtThisTier
                                                    ? `<span class="lobey-status-icon is-sm is-success" data-tooltip="${escapeHtml(statusTip)}" aria-label="${escapeHtml(statusTip)}">${renderIcon('check-circle', { size: 12 })}</span>`
                                                    : `<span class="lobey-status-icon is-sm is-muted" data-tooltip="${escapeHtml(statusTip)}" aria-label="${escapeHtml(statusTip)}">${renderIcon('lock', { size: 12 })}</span>`);
                                            return `
                                                <div class="col-sm-6">
                                                    <div class="surface-inset p-2 px-3 d-flex align-items-center justify-content-between gap-2 small">
                                                        <div class="d-flex align-items-center gap-2 min-w-0">
                                                            ${statusIcon}
                                                            <div class="text-white text-truncate fw-medium">${escapeHtml(m.name)}</div>
                                                        </div>
                                                        ${m.is_core_mandatory ? `
                                                            <span class="lobey-status-icon is-sm is-muted" data-tooltip="Core module \u2014 Always unlocked across all tiers" aria-label="Core module">${renderIcon('sparkles', { size: 12 })}</span>
                                                        ` : `
                                                            <select class="form-select form-select-sm lobey-input font-mono-subtle plan-mod-min-tier flex-shrink-0" data-mod-slug="${escapeHtml(m.slug)}" style="width:auto; min-width:118px; font-size:0.72rem;" aria-label="Minimum tier required for ${escapeHtml(m.name)}">
                                                                ${plans.map((tp, idx) => `<option value="${escapeHtml(tp.slug)}" ${m.min_plan_slug === tp.slug ? 'selected' : ''}>T${Number(tp.tier_rank || idx + 1)} \u00b7 ${escapeHtml(tp.name)}+</option>`).join('')}
                                                            </select>
                                                        `}
                                                    </div>
                                                </div>
                                            `;
                                        }).join('')}
                                    </div>
                                </div>
                                <div class="mb-3"><label class="lobey-label">Plan Highlights (one per line)</label><textarea name="highlights" rows="4" class="form-control form-control-sm lobey-input">${escapeHtml((active.highlights || []).join('\n'))}</textarea></div>
                                <button type="submit" id="save-plan-btn" class="btn btn-primary-minimal btn-sm px-4 py-2">${isCreatingNew ? 'Create & Publish Tier' : 'Save Plan Pricing & Entitlements'}</button>
                            </form>
                        ` : ''}
                    </div>
                </div>
            `;

            subEl.querySelectorAll('.pick-plan-btn').forEach((b) => b.addEventListener('click', () => { editingPlanSlug = b.dataset.slug; renderRegistriesTab(el); }));
            subEl.querySelector('#new-plan-btn')?.addEventListener('click', () => { editingPlanSlug = '__new__'; renderRegistriesTab(el); });
            subEl.querySelector('#delete-plan-btn')?.addEventListener('click', async (e) => {
                const slug = e.currentTarget.dataset.slug;
                if (!slug) return;
                const ok = await confirmDialog({
                    title: `Delete custom tier "${slug}"?`,
                    message: 'This subscription tier will be permanently removed from the landing page and tenant billing options.',
                    confirmLabel: 'Delete Tier',
                    variant: 'danger'
                });
                if (!ok) return;
                try {
                    await officeFetch('/api/v1/superadmin/plans/delete', { method: 'POST', body: JSON.stringify({ slug }) });
                    editingPlanSlug = null;
                    toast.warning('Tier deleted', `"${slug}" removed from subscription plans.`);
                    await loadAllAndDraw({ showTabSkeleton: false });
                } catch (err) {
                    toast.error('Cannot delete tier', err.message);
                }
            });
            subEl.querySelector('#plan-save-form')?.addEventListener('submit', async (e) => {
                e.preventDefault();
                const btn = subEl.querySelector('#save-plan-btn');
                const fd = new FormData(e.target);
                const moduleMinTiers = {};
                subEl.querySelectorAll('.plan-mod-min-tier').forEach((sel) => {
                    if (sel.dataset.modSlug && sel.value) {
                        moduleMinTiers[sel.dataset.modSlug] = sel.value;
                    }
                });
                const highlights = String(fd.get('highlights') || '').split('\n').map((s) => s.trim()).filter(Boolean);
                const savedSlug = String(fd.get('slug') || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
                setButtonLoading(btn, true, 'Saving...');
                try {
                    await officeFetch('/api/v1/superadmin/plans/save', {
                        method: 'POST',
                        body: JSON.stringify({
                            slug: savedSlug,
                            name: fd.get('name'),
                            tagline: fd.get('tagline'),
                            price_termly: Number(fd.get('price_termly') || 0),
                            annual_discount_pct: Number(fd.get('annual_discount_pct') ?? 10),
                            currency: fd.get('currency'),
                            max_students: fd.get('max_students'),
                            sort_order: Number(fd.get('sort_order') || 1),
                            badge_label: fd.get('badge_label'),
                            is_public: subEl.querySelector('#plan-is-public')?.checked ?? true,
                            is_featured: subEl.querySelector('#plan-is-featured')?.checked ?? false,
                            module_min_tiers: moduleMinTiers,
                            highlights
                        })
                    });
                    editingPlanSlug = savedSlug;
                    toast.success('Subscription plan published', 'Changes apply immediately on the landing page & school upgrades.');
                    await loadAllAndDraw({ showTabSkeleton: false });
                } catch (err) {
                    toast.error('Save failed', err.message);
                    setButtonLoading(btn, false);
                }
            });
        }
    }

    // ========================================================================
    // TAB 4: SYSTEM-WIDE BROADCAST BANNERS (Create, Edit, Live Preview)
    // ========================================================================
    function renderBannersTab(el) {
        const editing = editingBannerId ? banners.find((b) => b.id === editingBannerId) : null;
        const uniquePlans = dedupeByKey(registries.plans, 'slug');
        const planSlugs = uniquePlans.length
            ? uniquePlans.map((p) => ({ slug: p.slug, name: p.name }))
            : [{ slug: 'starter', name: 'Starter' }, { slug: 'growth', name: 'Growth' }, { slug: 'enterprise', name: 'Enterprise' }];

        el.innerHTML = `
            <div class="d-flex flex-wrap justify-content-between align-items-end gap-3 mb-4">
                <div>
                    <h1 class="font-editorial display-6 text-white mb-0">Broadcast Banners</h1>
                </div>
                <span class="lobey-pill text-white">${banners.filter((b) => b.is_active).length} active \u00b7 ${banners.length} total</span>
            </div>

            <div class="row g-4">
                <div class="col-lg-5">
                    <form id="banner-save-form" class="surface-card p-4">
                        <div class="d-flex justify-content-between align-items-center mb-1">
                            <div class="d-flex align-items-center gap-2">
                                <span class="text-subtle-ink">${renderIcon('megaphone', { size: 17 })}</span>
                                <h2 class="h6 fw-semibold text-white mb-0">${editing ? 'Edit Broadcast Banner' : 'Push System-Wide Banner'}</h2>
                            </div>
                            ${editing ? `<button type="button" id="cancel-banner-edit-btn" class="btn btn-link btn-sm p-0 text-muted-ink text-decoration-none">Cancel</button>` : ''}
                        </div>
                        <p class="small text-muted-ink mb-3">Syncs into every targeted school's IndexedDB on next connection.</p>
                        <input type="hidden" name="id" value="${escapeHtml(editing?.id || '')}" />
                        <div class="mb-2"><label class="lobey-label">Headline</label><input id="bn-title" name="title" required value="${escapeHtml(editing?.title || '')}" placeholder="Scheduled Maintenance Window" class="form-control form-control-sm lobey-input" /></div>
                        <div class="mb-2"><label class="lobey-label">Announcement Message</label><textarea id="bn-msg" name="message" required rows="3" placeholder="Cloud sync will pause for 5 minutes on Sunday 02:00 UTC. Local offline work continues normally." class="form-control form-control-sm lobey-input">${escapeHtml(editing?.message || '')}</textarea></div>
                        <div class="row g-2 mb-3">
                            <div class="col-4">
                                <label class="lobey-label">Severity</label>
                                <select id="bn-sev" name="severity" class="form-select form-select-sm lobey-input">
                                    ${['info', 'release', 'warning', 'critical'].map((sv) => `<option value="${sv}" ${(editing?.severity || 'info') === sv ? 'selected' : ''}>${sv.charAt(0).toUpperCase() + sv.slice(1)}</option>`).join('')}
                                </select>
                            </div>
                            <div class="col-4">
                                <label class="lobey-label">Target Plan</label>
                                <select name="target_plan" class="form-select form-select-sm lobey-input">
                                    <option value="">All Plans</option>
                                    ${planSlugs.map((p) => `<option value="${escapeHtml(p.slug)}" ${(editing?.target_plan || '') === p.slug ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('')}
                                </select>
                            </div>
                            <div class="col-4">
                                <label class="lobey-label">Target Region</label>
                                <input name="target_region" value="${escapeHtml(editing?.target_region || '')}" placeholder="All" class="form-control form-control-sm lobey-input" />
                            </div>
                        </div>

                        <div class="mb-3">
                            <div class="lobey-label">Live School Dashboard Preview</div>
                            <div id="bn-live-preview"></div>
                        </div>

                        <button type="submit" id="save-banner-btn" class="btn btn-primary-minimal btn-sm w-100 py-2">
                            ${editing ? 'Update Broadcast Banner' : 'Publish Broadcast Banner'}
                        </button>
                    </form>
                </div>

                <div class="col-lg-7">
                    <div class="surface-card p-4">
                        <div class="d-flex align-items-center gap-2 mb-3">
                            <span class="text-subtle-ink">${renderIcon('megaphone', { size: 18 })}</span>
                            <h2 class="h6 fw-semibold text-white mb-0">Active &amp; Scheduled Banners (${banners.length})</h2>
                        </div>
                        <div class="d-flex flex-column gap-2">
                            ${banners.map((b) => `
                                <div class="surface-inset p-3 d-flex justify-content-between align-items-start gap-3">
                                    <div class="min-w-0">
                                        <div class="d-flex align-items-center gap-2 flex-wrap mb-1">
                                            <span class="fw-semibold text-white small">${escapeHtml(b.title)}</span>
                                            <span class="lobey-pill text-uppercase">${escapeHtml(b.severity)}</span>
                                            <span class="lobey-pill text-subtle-ink">${escapeHtml(b.target_plan || 'All Plans')}</span>
                                            ${b.target_region ? `<span class="lobey-pill text-subtle-ink">${escapeHtml(b.target_region)}</span>` : ''}
                                            ${b.is_active
                                                ? `<span class="lobey-status-icon is-sm is-success" data-tooltip="Live on school dashboards" aria-label="Live">${renderIcon('check-circle', { size: 12 })}</span>`
                                                : `<span class="lobey-status-icon is-sm is-muted" data-tooltip="Paused" aria-label="Paused">${renderIcon('pause', { size: 12 })}</span>`}
                                        </div>
                                        <div class="small text-muted-ink">${escapeHtml(b.message)}</div>
                                    </div>
                                    <div class="d-flex gap-1 flex-shrink-0">
                                        <button type="button" class="lobey-icon-btn edit-banner-btn" data-id="${escapeHtml(b.id)}" data-tooltip="Edit banner" aria-label="Edit banner">
                                            ${renderIcon('edit', { size: 14 })}
                                        </button>
                                        <button type="button" class="lobey-icon-btn banner-more-btn" data-id="${escapeHtml(b.id)}" data-tooltip="Banner options" aria-label="Banner options" aria-haspopup="menu" aria-expanded="false">
                                            ${renderIcon('more-vertical', { size: 14 })}
                                        </button>
                                    </div>
                                </div>
                            `).join('') || renderEmptyState({ icon: 'megaphone', title: 'No broadcast banners', description: 'Publish maintenance alerts or release notes to school dashboards.' })}
                        </div>
                    </div>
                </div>
            </div>
        `;

        const updatePreview = () => {
            const pv = el.querySelector('#bn-live-preview');
            if (!pv) return;
            const t = el.querySelector('#bn-title')?.value.trim() || 'Scheduled Maintenance Window';
            const m = el.querySelector('#bn-msg')?.value.trim() || 'Your announcement text will appear here inside school workspaces.';
            const sev = el.querySelector('#bn-sev')?.value || 'info';
            const variant = sev === 'critical' ? 'danger' : (sev === 'warning' ? 'warning' : 'info');
            pv.innerHTML = `
                <div class="lobey-banner lobey-banner--${variant} mb-0">
                    <div class="small">
                        <div class="fw-semibold text-white">${escapeHtml(t)}</div>
                        <div class="text-muted-ink">${escapeHtml(m)}</div>
                    </div>
                </div>
            `;
        };
        updatePreview();
        el.querySelector('#bn-title')?.addEventListener('input', updatePreview);
        el.querySelector('#bn-msg')?.addEventListener('input', updatePreview);
        el.querySelector('#bn-sev')?.addEventListener('change', updatePreview);

        el.querySelector('#cancel-banner-edit-btn')?.addEventListener('click', () => {
            editingBannerId = null;
            renderBannersTab(el);
        });

        el.querySelectorAll('.edit-banner-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                editingBannerId = btn.dataset.id;
                renderBannersTab(el);
            });
        });

        el.querySelector('#banner-save-form')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            const btn = el.querySelector('#save-banner-btn');
            const fd = new FormData(e.target);
            setButtonLoading(btn, true, editing ? 'Updating...' : 'Publishing...');
            try {
                await officeFetch('/api/v1/superadmin/banners/save', {
                    method: 'POST',
                    body: JSON.stringify({
                        id: fd.get('id') || undefined,
                        title: fd.get('title'),
                        message: fd.get('message'),
                        severity: fd.get('severity'),
                        target_plan: fd.get('target_plan'),
                        target_region: fd.get('target_region'),
                        is_active: editing ? editing.is_active : true
                    })
                });
                editingBannerId = null;
                toast.success(editing ? 'Banner updated' : 'Banner published', 'Schools will receive this announcement on next sync.');
                await loadAllAndDraw({ showTabSkeleton: false });
            } catch (err) {
                toast.error('Publish failed', err.message);
                setButtonLoading(btn, false);
            }
        });

        el.querySelectorAll('.banner-more-btn').forEach((btn) => {
            btn.addEventListener('click', (e) => {
                const b = banners.find((x) => x.id === btn.dataset.id);
                if (!b) return;
                openMenu({
                    trigger: e.currentTarget,
                    width: 200,
                    items: [
                        {
                            label: b.is_active ? 'Pause Banner' : 'Activate Banner',
                            subtitle: b.is_active ? 'Hide from workspaces' : 'Show on school dashboards',
                            icon: b.is_active ? 'pause' : 'play',
                            onSelect: async () => {
                                try {
                                    await officeFetch('/api/v1/superadmin/banners/save', {
                                        method: 'POST',
                                        body: JSON.stringify({ ...b, is_active: !b.is_active })
                                    });
                                    toast.success(b.is_active ? 'Banner paused' : 'Banner activated', b.title);
                                    await loadAllAndDraw({ showTabSkeleton: false });
                                } catch (err) {
                                    toast.error('Update failed', err.message);
                                }
                            }
                        },
                        { type: 'divider' },
                        {
                            label: 'Delete Banner',
                            subtitle: 'Remove permanently',
                            icon: 'trash',
                            danger: true,
                            onSelect: async () => {
                                const ok = await confirmDialog({
                                    title: 'Delete broadcast banner?',
                                    message: `Remove "${b?.title || 'this banner'}" permanently from all school dashboards?`,
                                    confirmLabel: 'Delete Banner',
                                    variant: 'danger'
                                });
                                if (!ok) return;
                                try {
                                    await officeFetch('/api/v1/superadmin/banners/delete', {
                                        method: 'POST',
                                        body: JSON.stringify({ id: btn.dataset.id })
                                    });
                                    if (editingBannerId === btn.dataset.id) editingBannerId = null;
                                    toast.info('Banner removed');
                                    await loadAllAndDraw({ showTabSkeleton: false });
                                } catch (err) {
                                    toast.error('Delete failed', err.message);
                                }
                            }
                        }
                    ]
                });
            });
        });
    }

    // ========================================================================
    // TAB 5: IMMUTABLE OFFICE AUDIT LOG
    // ========================================================================
    function getFilteredAuditLogs() {
        const q = auditQuery.trim().toLowerCase();
        return auditLogs.filter((l) => {
            if (auditCategoryFilter !== 'all' && auditActionCategory(l.action) !== auditCategoryFilter) return false;
            if (q && !`${l.admin_email} ${l.action} ${l.summary} ${l.ip_address || ''}`.toLowerCase().includes(q)) return false;
            return true;
        });
    }

    function renderAuditTab(el) {
        el.innerHTML = `
            <div class="d-flex flex-wrap justify-content-between align-items-end gap-3 mb-4">
                <div>
                    <h1 class="font-editorial display-6 text-white mb-0">Immutable Office Audit Log</h1>
                </div>
                <div class="d-flex flex-wrap align-items-center gap-2">
                    <select id="audit-cat-filter" class="form-select form-select-sm lobey-input" style="width:165px;">
                        <option value="all" ${auditCategoryFilter === 'all' ? 'selected' : ''}>All Actions</option>
                        <option value="auth" ${auditCategoryFilter === 'auth' ? 'selected' : ''}>Office Auth</option>
                        <option value="lifecycle" ${auditCategoryFilter === 'lifecycle' ? 'selected' : ''}>Tenant Lifecycle</option>
                        <option value="plans" ${auditCategoryFilter === 'plans' ? 'selected' : ''}>Plans &amp; Recovery</option>
                        <option value="support" ${auditCategoryFilter === 'support' ? 'selected' : ''}>Support Sessions</option>
                        <option value="registries" ${auditCategoryFilter === 'registries' ? 'selected' : ''}>Registries</option>
                        <option value="banners" ${auditCategoryFilter === 'banners' ? 'selected' : ''}>Banners</option>
                    </select>
                    <input id="audit-search" type="search" value="${escapeHtml(auditQuery)}" placeholder="Filter by admin, action, school, IP..." class="form-control form-control-sm lobey-input" style="width:240px; max-width:100%;" />
                    <button type="button" id="export-audit-csv-btn" class="lobey-icon-btn" data-tooltip="Export Audit Log CSV" aria-label="Export Audit Log CSV">
                        ${renderIcon('download', { size: 15 })}
                    </button>
                </div>
            </div>

            <div class="surface-card p-3" id="audit-table-slot"></div>
        `;

        const tableSlot = el.querySelector('#audit-table-slot');

        function renderAuditTableOnly() {
            const filtered = getFilteredAuditLogs();
            const paged = paginateArray(filtered, auditPage, auditPageSize);
            auditPage = paged.page;
            tableSlot.innerHTML = `
                <div class="d-flex align-items-center gap-2 mb-3 px-1">
                    <span class="text-subtle-ink">${renderIcon('file-text', { size: 18 })}</span>
                    <h2 class="h6 fw-semibold text-white mb-0">Immutable Audit Trail Events</h2>
                </div>
                <div class="table-responsive">
                    <table class="table lobey-table align-middle mb-0">
                        <thead>
                            <tr><th>Timestamp</th><th>Office Admin</th><th>Action</th><th>Summary</th><th class="text-end">IP Address</th></tr>
                        </thead>
                        <tbody>
                            ${paged.items.map((l) => `
                                <tr>
                                    <td class="small text-subtle-ink text-nowrap">${escapeHtml(fmtDate(l.created_at))}</td>
                                    <td class="small text-white">${escapeHtml(l.admin_email)}</td>
                                    <td><span class="lobey-pill font-mono-subtle">${escapeHtml(l.action)}</span></td>
                                    <td class="small text-muted-ink">
                                        <div>${escapeHtml(l.summary)}</div>
                                        ${l.details_json ? `
                                            <details class="mt-1">
                                                <summary class="text-subtle-ink" style="font-size:0.72rem;cursor:pointer;">Metadata</summary>
                                                <pre class="surface-inset p-2 mt-1 mb-0 font-mono-subtle text-muted-ink" style="font-size:0.7rem;white-space:pre-wrap;">${escapeHtml(l.details_json)}</pre>
                                            </details>
                                        ` : ''}
                                    </td>
                                    <td class="text-end font-mono-subtle small text-subtle-ink">${escapeHtml(l.ip_address || '\u2014')}</td>
                                </tr>
                            `).join('') || '<tr><td colspan="5" class="text-center small text-muted-ink py-4">No audit entries match your filter.</td></tr>'}
                        </tbody>
                    </table>
                </div>
                ${renderPaginationBar({
                    ...paged,
                    pageSizeOptions: [15, 20, 50, 100],
                    idPrefix: 'sa-audit',
                    itemLabel: 'audit entries'
                })}
            `;

            bindPaginationBar(tableSlot, {
                idPrefix: 'sa-audit',
                onPageChange: (p) => { auditPage = p; renderAuditTableOnly(); },
                onPageSizeChange: (sz) => { auditPageSize = sz; auditPage = 1; renderAuditTableOnly(); }
            });
        }

        el.querySelector('#audit-cat-filter')?.addEventListener('change', (e) => {
            auditCategoryFilter = e.target.value;
            auditPage = 1;
            renderAuditTableOnly();
        });
        el.querySelector('#audit-search')?.addEventListener('input', (e) => {
            auditQuery = e.target.value;
            auditPage = 1;
            renderAuditTableOnly();
        });
        el.querySelector('#export-audit-csv-btn')?.addEventListener('click', () => {
            const list = getFilteredAuditLogs();
            downloadCsv(
                `lobey-office-audit-${new Date().toISOString().slice(0, 10)}.csv`,
                ['Timestamp', 'Office Admin', 'Action', 'Target Type', 'Target ID', 'Summary', 'IP Address', 'Details'],
                list.map((l) => [l.created_at, l.admin_email, l.action, l.target_type, l.target_id, l.summary, l.ip_address, l.details_json || ''])
            );
            toast.success('Audit log exported', `Downloaded ${list.length} immutable audit entries.`);
        });

        renderAuditTableOnly();
    }

    // ========================================================================
    // TAB 6: MULTI-TENANT SUPPORT RELAY DESK (School Workspace <-> Superadmins)
    // ========================================================================
    function renderSupportRelayTab(el) {
        const statusMeta = {
            open:           { label: 'Open', dot: 'offline', cls: 'text-white' },
            in_progress:    { label: 'In Progress', dot: 'syncing', cls: 'text-white' },
            waiting_school: { label: 'Awaiting School', dot: 'syncing', cls: 'text-muted-ink' },
            resolved:       { label: 'Resolved', dot: 'online', cls: 'text-success' },
            closed:         { label: 'Closed', dot: 'online', cls: 'text-subtle-ink' }
        };
        const prioMeta = {
            low:    { label: 'Low', cls: 'text-subtle-ink' },
            normal: { label: 'Normal', cls: 'text-muted-ink' },
            high:   { label: 'High', cls: 'text-warning border-warning border-opacity-50' },
            urgent: { label: 'Urgent', cls: 'text-danger border-danger border-opacity-50' }
        };
        const catLabels = {
            technical: 'Technical',
            sync: 'Sync & Offline',
            billing: 'Billing & Plan',
            academics: 'Academics',
            bursary: 'Bursary',
            onboarding: 'Onboarding',
            security: 'Security',
            other: 'Other'
        };

        const renderStPill = (st) => {
            const m = statusMeta[st] || statusMeta.open;
            return `<span class="lobey-pill ${m.cls}"><span class="status-dot ${m.dot}"></span><span>${escapeHtml(m.label)}</span></span>`;
        };
        const renderPrPill = (pr) => {
            const m = prioMeta[pr] || prioMeta.normal;
            return `<span class="lobey-pill ${m.cls}">${escapeHtml(m.label)}</span>`;
        };

        const getFiltered = () => {
            const q = supportQuery.trim().toLowerCase();
            return supportTickets.filter((t) => {
                if (supportStatusFilter === 'active' && !['open', 'in_progress', 'waiting_school'].includes(t.status)) return false;
                if (supportStatusFilter !== 'all' && supportStatusFilter !== 'active' && t.status !== supportStatusFilter) return false;
                if (supportPriorityFilter !== 'all' && t.priority !== supportPriorityFilter) return false;
                if (supportCategoryFilter !== 'all' && t.category !== supportCategoryFilter) return false;
                if (!q) return true;
                return `${t.ticket_no} ${t.subject} ${t.school_name} ${t.subdomain} ${t.created_by_name}`.toLowerCase().includes(q);
            });
        };

        async function openOfficeSupportDrawer(ticketId, triggerEl = null) {
            const preview = supportTickets.find((t) => t.id === ticketId);
            let replyMode = 'public'; // 'public' | 'internal'

            const api = DrawerManager.open({
                title: preview ? `${preview.ticket_no} \u00b7 ${preview.subject}` : 'Support Relay Ticket',
                subtitle: preview ? `${preview.school_name} (${preview.subdomain}.${baseDomain})` : 'Loading...',
                kicker: 'SUPPORT RELAY',
                icon: 'help-circle',
                badge: preview ? (prioMeta[preview.priority]?.label || preview.priority) : '',
                size: 'lg',
                expandable: true,
                trackDirty: false,
                trigger: triggerEl,
                bodyHtml: renderSupportThreadSkeleton({ isOffice: true }),
                footerHtml: `<button type="button" class="btn btn-ghost-minimal btn-sm px-3" data-drawer-close>Close</button>`
            });

            async function hydrateOfficeThread() {
                try {
                    const data = await officeFetch(`/api/v1/superadmin/support/thread?id=${encodeURIComponent(ticketId)}`);
                    const tk = data.ticket;
                    const msgs = Array.isArray(data.messages) ? data.messages : [];

                    api.setTitle(`${tk.ticket_no} \u00b7 ${tk.subject}`, `${tk.school_name} (${tk.subdomain}.${baseDomain}) \u00b7 ${String(tk.plan_slug || 'starter').toUpperCase()}`);

                    api.setBody(`
                        <!-- School Context & 1-Click Read-Only Audit Bar -->
                        <div class="surface-inset p-3 mb-3">
                            <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
                                <div class="min-w-0">
                                    <div class="small fw-semibold text-white text-truncate">${escapeHtml(tk.school_name)}</div>
                                    <div class="text-subtle-ink font-mono-subtle" style="font-size:0.72rem;">
                                        Opened by ${escapeHtml(tk.created_by_name)} (${escapeHtml(String(tk.created_by_role || 'staff').replace(/_/g, ' '))})
                                        ${tk.created_by_email ? `\u00b7 ${escapeHtml(tk.created_by_email)}` : ''}
                                    </div>
                                </div>
                                <div class="d-flex gap-2 flex-shrink-0">
                                    <button type="button" id="sa-sup-impersonate-readonly-btn" class="btn btn-ghost-minimal btn-sm px-2 py-1 d-inline-flex align-items-center gap-1">
                                        ${renderIcon('eye', { size: 13 })}<span>Audit</span>
                                    </button>
                                    <button type="button" id="sa-sup-impersonate-full-btn" class="btn btn-primary-minimal btn-sm px-2 py-1 d-inline-flex align-items-center gap-1">
                                        ${renderIcon('sliders', { size: 13 })}<span>Configure</span>
                                    </button>
                                </div>
                            </div>
                            <div class="row g-2 align-items-center pt-2 border-top border-secondary border-opacity-10">
                                <div class="col-sm-4">
                                    <select id="sa-sup-status-sel" class="form-select form-select-sm lobey-input" aria-label="Ticket status">
                                        ${['open', 'in_progress', 'waiting_school', 'resolved', 'closed'].map((s) => `
                                            <option value="${s}" ${tk.status === s ? 'selected' : ''}>${escapeHtml(statusMeta[s]?.label || s)}</option>
                                        `).join('')}
                                    </select>
                                </div>
                                <div class="col-sm-4">
                                    <select id="sa-sup-prio-sel" class="form-select form-select-sm lobey-input" aria-label="Ticket priority">
                                        ${['low', 'normal', 'high', 'urgent'].map((p) => `
                                            <option value="${p}" ${tk.priority === p ? 'selected' : ''}>Priority: ${escapeHtml(prioMeta[p]?.label || p)}</option>
                                        `).join('')}
                                    </select>
                                </div>
                                <div class="col-sm-4 text-sm-end">
                                    <button type="button" id="sa-sup-assign-btn" class="btn btn-ghost-minimal btn-sm w-100">
                                        ${tk.assigned_admin_name ? `Assigned: ${escapeHtml(tk.assigned_admin_name.split(' ')[0])}` : 'Assign to Me'}
                                    </button>
                                </div>
                            </div>
                        </div>

                        ${tk.diagnostics ? `
                            <div class="mb-3">
                                ${renderBsCollapse({
                                    id: `sa-sup-diag-${tk.id}`,
                                    title: 'School Device Diagnostics',
                                    subtitle: `${tk.diagnostics.plan || ''} \u00b7 ${tk.diagnostics.pending_local_changes ?? 0} local pending \u00b7 ${tk.diagnostics.sync_errors_count ?? 0} sync errors`,
                                    expanded: false,
                                    bodyHtml: `
                                        <div class="d-flex flex-column gap-1 small font-mono-subtle text-muted-ink">
                                            ${Object.entries(tk.diagnostics).map(([k, v]) => `
                                                <div class="d-flex justify-content-between gap-2">
                                                    <span>${escapeHtml(k.replace(/_/g, ' '))}</span>
                                                    <span class="text-white text-end">${escapeHtml(String(v))}</span>
                                                </div>
                                            `).join('')}
                                        </div>
                                    `
                                })}
                            </div>
                        ` : ''}

                        <div class="lobey-support-thread">
                            ${msgs.map((m) => {
                                if (m.sender_type === 'system') {
                                    return `
                                        <div class="lobey-thread-system">
                                            <span>${escapeHtml(m.body)}</span>
                                            <span class="tabular-nums opacity-75">\u00b7 ${escapeHtml(formatRelativeTime(m.created_at_ms))}</span>
                                        </div>
                                    `;
                                }
                                const cls = m.is_internal_note
                                    ? 'is-internal'
                                    : (m.sender_type === 'superadmin' ? 'is-superadmin' : 'is-school');
                                return `
                                    <article class="lobey-thread-msg ${cls}">
                                        <div class="d-flex justify-content-between align-items-center gap-2 mb-2">
                                            <div class="d-flex align-items-center gap-2 min-w-0">
                                                <span class="small fw-semibold text-white text-truncate">${escapeHtml(m.sender_name)}</span>
                                                ${m.is_internal_note
                                                    ? `<span class="lobey-pill text-warning border-warning border-opacity-50" style="font-size:0.66rem;">Internal Note (Hidden from School)</span>`
                                                    : (m.sender_type === 'superadmin'
                                                        ? `<span class="lobey-pill text-white" style="font-size:0.66rem;">Superadmin Relay</span>`
                                                        : `<span class="text-subtle-ink text-capitalize" style="font-size:0.7rem;">${escapeHtml(String(m.sender_role || 'school').replace(/_/g, ' '))}</span>`)}
                                            </div>
                                            <span class="text-subtle-ink tabular-nums flex-shrink-0" style="font-size:0.72rem;">${escapeHtml(formatRelativeTime(m.created_at_ms))}</span>
                                        </div>
                                        <div class="small text-muted-ink" style="white-space: pre-wrap; line-height: 1.62;">${escapeHtml(m.body)}</div>
                                    </article>
                                `;
                            }).join('')}
                        </div>
                    `);

                    const renderComposerFooter = () => {
                        api.setFooter(`
                            <form id="sa-sup-reply-form" class="w-100 d-flex flex-column gap-2">
                                <div class="d-flex flex-wrap justify-content-between align-items-center gap-2">
                                    <div class="lobey-subtabs" role="tablist">
                                        <button type="button" class="lobey-subtab ${replyMode === 'public' ? 'active' : ''}" data-sa-reply-mode="public">Reply to School</button>
                                        <button type="button" class="lobey-subtab ${replyMode === 'internal' ? 'active' : ''}" data-sa-reply-mode="internal">Internal Note</button>
                                    </div>
                                    ${replyMode === 'public' ? `
                                        <select id="sa-sup-next-status" class="form-select form-select-sm lobey-input" style="width:auto; min-width: 150px;" aria-label="Set status after reply">
                                            <option value="waiting_school" selected>Set: Awaiting School</option>
                                            <option value="in_progress">Set: In Progress</option>
                                            <option value="resolved">Set: Resolved</option>
                                        </select>
                                    ` : `<span class="small text-warning">Visible to Office Superadmins only</span>`}
                                </div>
                                <textarea id="sa-sup-reply-body" rows="2" required placeholder="${replyMode === 'internal' ? 'Write an internal operations note...' : `Reply directly to ${escapeHtml(tk.school_name)}...`}" class="form-control lobey-input"></textarea>
                                <div class="d-flex justify-content-end gap-2">
                                    <button type="button" class="btn btn-ghost-minimal btn-sm px-3" data-drawer-close>Close</button>
                                    <button type="submit" id="sa-sup-send-btn" class="btn btn-primary-minimal btn-sm px-4">
                                        ${replyMode === 'internal' ? 'Save Internal Note' : 'Relay Reply to School'}
                                    </button>
                                </div>
                            </form>
                        `);

                        api.footerEl.querySelectorAll('[data-sa-reply-mode]').forEach((b) => {
                            b.addEventListener('click', () => {
                                replyMode = b.dataset.saReplyMode;
                                renderComposerFooter();
                            });
                        });

                        api.footerEl.querySelector('#sa-sup-reply-form')?.addEventListener('submit', async (ev) => {
                            ev.preventDefault();
                            const bodyTxt = api.footerEl.querySelector('#sa-sup-reply-body')?.value.trim() || '';
                            const sendBtn = api.footerEl.querySelector('#sa-sup-send-btn');
                            const nextSt = api.footerEl.querySelector('#sa-sup-next-status')?.value || '';
                            if (bodyTxt.length < 2) return;

                            setButtonLoading(sendBtn, true, replyMode === 'internal' ? 'Saving...' : 'Relaying...');
                            try {
                                await officeFetch('/api/v1/superadmin/support/reply', {
                                    method: 'POST',
                                    body: JSON.stringify({
                                        ticket_id: ticketId,
                                        body: bodyTxt,
                                        is_internal_note: replyMode === 'internal',
                                        status: replyMode === 'public' ? nextSt : null
                                    })
                                });
                                toast.success(
                                    replyMode === 'internal' ? 'Internal note saved' : 'Reply relayed to school',
                                    replyMode === 'internal' ? 'Recorded for Office operations team.' : `Delivered to ${tk.school_name}'s Support Workspace.`
                                );
                                await hydrateOfficeThread();
                                const refreshed = await officeFetch('/api/v1/superadmin/support/tickets');
                                supportTickets = refreshed.tickets || [];
                                supportKpis = refreshed.kpis || supportKpis;
                                syncShellChrome();
                                renderSupportTableOnly();
                            } catch (err) {
                                toast.error('Relay failed', err.message);
                                setButtonLoading(sendBtn, false);
                            }
                        });
                    };

                    renderComposerFooter();
                    requestAnimationFrame(() => { api.bodyEl.scrollTop = api.bodyEl.scrollHeight; });

                    // Status / Priority / Assign / Impersonate actions
                    const applyTicketUpdate = async (changes, successMsg) => {
                        try {
                            await officeFetch('/api/v1/superadmin/support/update', {
                                method: 'POST',
                                body: JSON.stringify({ ticket_id: ticketId, ...changes })
                            });
                            toast.success('Ticket updated', successMsg);
                            const refreshed = await officeFetch('/api/v1/superadmin/support/tickets');
                            supportTickets = refreshed.tickets || [];
                            supportKpis = refreshed.kpis || supportKpis;
                            syncShellChrome();
                            renderSupportTableOnly();
                            await hydrateOfficeThread();
                        } catch (err) {
                            toast.error('Update failed', err.message);
                        }
                    };

                    api.bodyEl.querySelector('#sa-sup-status-sel')?.addEventListener('change', (ev) => {
                        applyTicketUpdate({ status: ev.target.value }, `Status set to ${statusMeta[ev.target.value]?.label || ev.target.value}.`);
                    });
                    api.bodyEl.querySelector('#sa-sup-prio-sel')?.addEventListener('change', (ev) => {
                        applyTicketUpdate({ priority: ev.target.value }, `Priority set to ${prioMeta[ev.target.value]?.label || ev.target.value}.`);
                    });
                    api.bodyEl.querySelector('#sa-sup-assign-btn')?.addEventListener('click', () => {
                        applyTicketUpdate({ assign_to_me: true }, `Assigned ${tk.ticket_no} to ${admin?.full_name || 'you'}.`);
                    });
                    const startSupportImpersonation = async (ev, controlMode) => {
                        const btn = ev.currentTarget;
                        if (controlMode === 'full_control') {
                            const confirmed = await confirmDialog({
                                title: `Configure ${tk.school_name}?`,
                                message: 'Open full-control workspace access. Allowed changes are recorded in the immutable audit trail.',
                                detail: tk.tenant_subdomain ? `${tk.tenant_subdomain}.${baseDomain}` : tk.school_name,
                                confirmLabel: 'Open Full Control',
                                variant: 'danger'
                            });
                            if (!confirmed) return;
                        }
                        setButtonLoading(btn, true, 'Opening...');
                        try {
                            const imp = await officeFetch('/api/v1/superadmin/impersonate/init', {
                                method: 'POST',
                                body: JSON.stringify({ tenant_id: tk.tenant_id, control_mode: controlMode })
                            });
                            const launchUrl = imp.launch_url || imp.redirect_url || imp.impersonate_url;
                            if (launchUrl) {
                                window.open(launchUrl, '_blank', 'noopener');
                                toast.warning(
                                    controlMode === 'full_control' ? 'Full-control session issued' : 'Audit session issued',
                                    `Opened ${tk.school_name} (5 min token).`
                                );
                            }
                        } catch (err) {
                            toast.error('Impersonation failed', err.message);
                        } finally {
                            setButtonLoading(btn, false);
                        }
                    };
                    api.bodyEl.querySelector('#sa-sup-impersonate-readonly-btn')?.addEventListener('click', (ev) => startSupportImpersonation(ev, 'read_only'));
                    api.bodyEl.querySelector('#sa-sup-impersonate-full-btn')?.addEventListener('click', (ev) => startSupportImpersonation(ev, 'full_control'));

                    // Sync unread badge in background now that thread is read
                    officeFetch('/api/v1/superadmin/support/tickets').then((r) => {
                        supportTickets = r.tickets || [];
                        supportKpis = r.kpis || supportKpis;
                        syncShellChrome();
                        renderSupportTableOnly();
                    }).catch(() => {});
                } catch (err) {
                    api.setBody(`<div class="lobey-banner lobey-banner--danger"><div class="small text-muted-ink">${escapeHtml(err.message)}</div></div>`);
                }
            }

            await hydrateOfficeThread();
        }

        el.innerHTML = `
            <div class="d-flex flex-wrap justify-content-between align-items-end gap-3 mb-4">
                <div>
                    <h1 class="font-editorial display-6 text-white mb-0">Support Relay Desk</h1>
                </div>
                <button type="button" id="sa-sup-refresh-btn" class="btn btn-ghost-minimal btn-sm px-3 py-2 d-inline-flex align-items-center gap-2">
                    ${renderIcon('refresh', { size: 14 })}<span>Refresh Queue</span>
                </button>
            </div>

            <div class="row g-3 mb-4 lobey-dashboard-grid">
                <div class="col-6 col-lg-3">
                    <div class="lobey-kpi-card">
                        <div class="d-flex justify-content-between align-items-center mb-3">
                            <span class="small text-muted-ink fw-medium">Open Queue</span>
                            <span class="lobey-kpi-icon">${renderIcon('help-circle', { size: 17 })}</span>
                        </div>
                        <div class="h4 fw-semibold text-white font-mono-subtle tabular-nums mb-0">${supportKpis.open_queue}</div>
                    </div>
                </div>
                <div class="col-6 col-lg-3">
                    <div class="lobey-kpi-card">
                        <div class="d-flex justify-content-between align-items-center mb-3">
                            <span class="small text-muted-ink fw-medium">Unread From Schools</span>
                            <span class="lobey-kpi-icon">${renderIcon('bell', { size: 17 })}</span>
                        </div>
                        <div class="h4 fw-semibold ${supportKpis.unread_count > 0 ? 'text-warning' : 'text-white'} font-mono-subtle tabular-nums mb-0">${supportKpis.unread_count}</div>
                    </div>
                </div>
                <div class="col-6 col-lg-3">
                    <div class="lobey-kpi-card">
                        <div class="d-flex justify-content-between align-items-center mb-3">
                            <span class="small text-muted-ink fw-medium">Urgent / High</span>
                            <span class="lobey-kpi-icon">${renderIcon('alert-triangle', { size: 17 })}</span>
                        </div>
                        <div class="h4 fw-semibold ${supportKpis.urgent_high > 0 ? 'text-danger' : 'text-white'} font-mono-subtle tabular-nums mb-0">${supportKpis.urgent_high}</div>
                    </div>
                </div>
                <div class="col-6 col-lg-3">
                    <div class="lobey-kpi-card">
                        <div class="d-flex justify-content-between align-items-center mb-3">
                            <span class="small text-muted-ink fw-medium">Resolved</span>
                            <span class="lobey-kpi-icon">${renderIcon('check-circle', { size: 17 })}</span>
                        </div>
                        <div class="h4 fw-semibold text-success font-mono-subtle tabular-nums mb-0">${supportKpis.resolved_count}</div>
                    </div>
                </div>
            </div>

            <div class="surface-card p-3 p-md-4">
                <div class="d-flex align-items-center gap-2 mb-3 px-1">
                    <span class="text-subtle-ink">${renderIcon('help-circle', { size: 18 })}</span>
                    <h2 class="h6 fw-semibold text-white mb-0">Incoming School Support Tickets</h2>
                </div>
                <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
                    <div class="lobey-search-pill flex-grow-1" style="max-width: 300px;">
                        ${renderIcon('search', { size: 15, className: 'text-subtle-ink' })}
                        <input id="sa-sup-search" type="search" value="${escapeHtml(supportQuery)}" placeholder="Search ticket #, school, subject..." />
                    </div>
                    <button type="button" class="btn btn-ghost-minimal btn-sm d-md-none d-inline-flex align-items-center gap-2 lobey-filter-toggle-btn" data-bs-toggle="collapse" data-bs-target="#sa-sup-filters" aria-expanded="false" aria-controls="sa-sup-filters">
                        <span>Filters</span>
                        <i class="fa-solid fa-chevron-down lobey-chevron" aria-hidden="true"></i>
                    </button>
                    <div class="collapse d-md-block" id="sa-sup-filters">
                        <div class="d-flex flex-wrap gap-2 mt-2 mt-md-0">
                            <select id="sa-sup-st-filter" class="form-select form-select-sm lobey-input" style="width:auto; min-width: 140px;">
                                <option value="active" ${supportStatusFilter === 'active' ? 'selected' : ''}>Active Queue</option>
                                <option value="all" ${supportStatusFilter === 'all' ? 'selected' : ''}>All Statuses</option>
                                <option value="open" ${supportStatusFilter === 'open' ? 'selected' : ''}>Open</option>
                                <option value="in_progress" ${supportStatusFilter === 'in_progress' ? 'selected' : ''}>In Progress</option>
                                <option value="waiting_school" ${supportStatusFilter === 'waiting_school' ? 'selected' : ''}>Awaiting School</option>
                                <option value="resolved" ${supportStatusFilter === 'resolved' ? 'selected' : ''}>Resolved</option>
                            </select>
                            <select id="sa-sup-pr-filter" class="form-select form-select-sm lobey-input" style="width:auto; min-width: 130px;">
                                <option value="all" ${supportPriorityFilter === 'all' ? 'selected' : ''}>All Priorities</option>
                                <option value="urgent" ${supportPriorityFilter === 'urgent' ? 'selected' : ''}>Urgent</option>
                                <option value="high" ${supportPriorityFilter === 'high' ? 'selected' : ''}>High</option>
                                <option value="normal" ${supportPriorityFilter === 'normal' ? 'selected' : ''}>Normal</option>
                                <option value="low" ${supportPriorityFilter === 'low' ? 'selected' : ''}>Low</option>
                            </select>
                            <select id="sa-sup-cat-filter" class="form-select form-select-sm lobey-input" style="width:auto; min-width: 135px;">
                                <option value="all" ${supportCategoryFilter === 'all' ? 'selected' : ''}>All Categories</option>
                                ${Object.entries(catLabels).map(([k, lbl]) => `
                                    <option value="${k}" ${supportCategoryFilter === k ? 'selected' : ''}>${escapeHtml(lbl)}</option>
                                `).join('')}
                            </select>
                        </div>
                    </div>
                </div>

                <div id="sa-sup-table-slot"></div>
            </div>
        `;

        function renderSupportTableOnly() {
            const slot = el.querySelector('#sa-sup-table-slot');
            if (!slot) return;
            const list = getFiltered();

            if (list.length === 0) {
                slot.innerHTML = renderEmptyState({
                    icon: 'help-circle',
                    title: supportTickets.length === 0 ? 'No school support tickets yet' : 'No tickets match these filters',
                    description: supportTickets.length === 0
                        ? 'When school staff open a request from their Support Workspace (/support), it relays here immediately with workspace diagnostics.'
                        : 'Try adjusting the status, priority, or search filters.'
                });
                return;
            }

            slot.innerHTML = `
                <div class="lobey-grid-scroll">
                    <table class="lobey-table">
                        <thead>
                            <tr>
                                <th class="sticky-col" style="min-width: 240px;">School &amp; Ticket</th>
                                <th>Subject</th>
                                <th>Category</th>
                                <th>Priority</th>
                                <th>Status</th>
                                <th class="text-end">Updated</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${list.map((t) => `
                                <tr class="sa-sup-row" data-ticket-id="${escapeHtml(t.id)}" style="cursor:pointer;">
                                    <td class="sticky-col">
                                        <div class="d-flex align-items-center gap-2">
                                            ${t.unread_for_admin ? `<span class="status-dot offline" title="Unread school message"></span>` : ''}
                                            <span class="small fw-semibold text-white text-truncate" style="max-width: 190px;">${escapeHtml(t.school_name)}</span>
                                        </div>
                                        <div class="font-mono-subtle tabular-nums text-subtle-ink" style="font-size:0.72rem;">
                                            ${escapeHtml(t.ticket_no)} \u00b7 ${escapeHtml(t.subdomain)}
                                        </div>
                                    </td>
                                    <td>
                                        <div class="small fw-medium text-white text-truncate" style="max-width: 260px;">${escapeHtml(t.subject)}</div>
                                        <div class="text-subtle-ink text-truncate" style="font-size:0.72rem; max-width: 260px;">${escapeHtml(t.created_by_name)} \u00b7 ${t.message_count} msg${t.message_count === 1 ? '' : 's'}</div>
                                    </td>
                                    <td class="small text-muted-ink">${escapeHtml(catLabels[t.category] || t.category)}</td>
                                    <td>${renderPrPill(t.priority)}</td>
                                    <td>${renderStPill(t.status)}</td>
                                    <td class="text-end font-mono-subtle tabular-nums text-subtle-ink">${escapeHtml(formatRelativeTime(t.last_message_at))}</td>
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>
                </div>
            `;

            slot.querySelectorAll('.sa-sup-row').forEach((row) => {
                row.addEventListener('click', () => openOfficeSupportDrawer(row.dataset.ticketId, row));
            });
        }

        el.querySelector('#sa-sup-refresh-btn')?.addEventListener('click', () => loadAllAndDraw({ showTabSkeleton: false }));
        el.querySelector('#sa-sup-search')?.addEventListener('input', (e) => { supportQuery = e.target.value; renderSupportTableOnly(); });
        el.querySelector('#sa-sup-st-filter')?.addEventListener('change', (e) => { supportStatusFilter = e.target.value; renderSupportTableOnly(); });
        el.querySelector('#sa-sup-pr-filter')?.addEventListener('change', (e) => { supportPriorityFilter = e.target.value; renderSupportTableOnly(); });
        el.querySelector('#sa-sup-cat-filter')?.addEventListener('change', (e) => { supportCategoryFilter = e.target.value; renderSupportTableOnly(); });

        renderSupportTableOnly();
    }

    // ========================================================================
    // 7. GLOBAL PLATFORM CONTENT CMS (LEGALS & FAQS)
    // ========================================================================
    function renderPlatformContentTab(el) {
        const docSlugs = [
            { slug: 'terms_of_service', label: 'Terms of Service', icon: 'file-text' },
            { slug: 'privacy_policy', label: 'Privacy Policy', icon: 'shield' },
            { slug: 'ndpa_compliance', label: 'NDPA Compliance', icon: 'check' },
            { slug: 'faqs', label: 'Frequently Asked Questions', icon: 'help-circle' }
        ];

        let currentDoc = platformDocuments.find((d) => d.document_slug === activeContentSlug) || {
            document_slug: activeContentSlug,
            title: docSlugs.find((d) => d.slug === activeContentSlug)?.label || 'Document',
            content_json: []
        };

        let parsedContent = currentDoc.content_json;
        if (typeof parsedContent === 'string') {
            try { parsedContent = JSON.parse(parsedContent); } catch { parsedContent = []; }
        }
        if (!Array.isArray(parsedContent)) parsedContent = [];

        el.innerHTML = `
            <div class="d-flex flex-wrap justify-content-between align-items-end gap-3 mb-4">
                <div>
                    <h1 class="font-editorial display-6 text-white mb-0">Legals &amp; FAQs CMS</h1>
                </div>
                <div class="d-flex align-items-center gap-2">
                    <button type="button" id="cms-preview-btn" class="btn btn-ghost-minimal btn-sm d-inline-flex align-items-center gap-2">
                        ${renderIcon('eye', { size: 14 })}<span>Preview In-App Reader</span>
                    </button>
                    <button type="button" id="cms-save-btn" class="btn btn-primary-minimal btn-sm d-inline-flex align-items-center gap-2">
                        ${renderIcon('check', { size: 14 })}<span>Save &amp; Publish</span>
                    </button>
                </div>
            </div>

            <!-- Subnav Tabs -->
            <div class="d-flex align-items-center gap-2 mb-4 overflow-x-auto pb-1">
                ${docSlugs.map((tab) => `
                    <button type="button" class="btn btn-sm ${activeContentSlug === tab.slug ? 'btn-primary-minimal' : 'btn-ghost-minimal'} d-inline-flex align-items-center gap-2 text-nowrap" data-cms-tab="${tab.slug}">
                        ${renderIcon(tab.icon, { size: 14 })}<span>${escapeHtml(tab.label)}</span>
                    </button>
                `).join('')}
            </div>

            <!-- Document Editor Card -->
            <div class="surface-card p-4 rounded-3 border border-secondary border-opacity-25">
                <div class="d-flex flex-wrap align-items-center justify-content-between gap-3 mb-4 pb-3 border-bottom border-secondary border-opacity-25">
                    <div class="flex-grow-1" style="max-width: 420px;">
                        <label class="lobey-label mb-1">Document Title</label>
                        <input id="cms-doc-title" type="text" class="form-control form-control-sm lobey-input" value="${escapeHtml(currentDoc.title || '')}" />
                    </div>
                    <div class="d-flex align-items-center gap-3">
                        <div class="text-end">
                            <span class="badge bg-secondary bg-opacity-25 text-subtle-ink font-mono-subtle">${escapeHtml(currentDoc.document_slug)}</span>
                            <div class="text-subtle-ink mt-1" style="font-size:0.68rem;">
                                ${currentDoc.last_updated_at ? `Updated ${fmtDate(currentDoc.last_updated_at)}` : 'Draft content'}
                            </div>
                        </div>
                    </div>
                </div>

                <div class="mb-3">
                    <div class="d-flex align-items-center justify-content-between mb-2">
                        <div>
                            <h2 class="h6 fw-semibold text-white mb-0">
                                ${activeContentSlug === 'faqs' ? 'Structured FAQ Items' : 'Structured Legal Sections'}
                            </h2>
                            <p class="text-subtle-ink mb-0" style="font-size:0.74rem;">
                                ${activeContentSlug === 'faqs'
                                    ? 'Organize question and answer pairs. Content is automatically sanitized and stored as structured JSON to prevent XSS.'
                                    : 'Organize numbered or titled sections. Content is strictly stored as structured JSON blocks to prevent raw HTML injection.'}
                            </p>
                        </div>
                        <button type="button" id="cms-add-block-btn" class="btn btn-ghost-minimal btn-sm d-inline-flex align-items-center gap-2">
                            ${renderIcon('plus', { size: 14 })}<span>${activeContentSlug === 'faqs' ? 'Add FAQ Item' : 'Add Section Block'}</span>
                        </button>
                    </div>

                    <div id="cms-blocks-list" class="d-flex flex-column gap-3 mt-3"></div>
                </div>
            </div>
        `;

        const blocksContainer = el.querySelector('#cms-blocks-list');

        function renderBlocks() {
            if (parsedContent.length === 0) {
                blocksContainer.innerHTML = `
                    <div class="surface-inset p-4 text-center text-subtle-ink small rounded">
                        No sections created yet. Click "${activeContentSlug === 'faqs' ? 'Add FAQ Item' : 'Add Section Block'}" to start.
                    </div>
                `;
                return;
            }

            if (activeContentSlug === 'faqs') {
                blocksContainer.innerHTML = parsedContent.map((faq, idx) => `
                    <div class="surface-inset p-3 rounded border border-secondary border-opacity-10 cms-faq-card" data-idx="${idx}">
                        <div class="d-flex align-items-center justify-content-between mb-2">
                            <div class="d-flex align-items-center gap-2">
                                <span class="badge bg-primary bg-opacity-25 text-white font-mono-subtle" style="font-size:0.68rem;">FAQ #${idx + 1}</span>
                                <input type="text" class="form-control form-control-sm lobey-input cms-faq-cat" style="width:140px; font-size:0.75rem;" placeholder="Category" value="${escapeHtml(faq.category || 'General')}" />
                            </div>
                            <div class="d-flex align-items-center gap-1">
                                <button type="button" class="lobey-icon-btn cms-move-up" data-idx="${idx}" ${idx === 0 ? 'disabled' : ''} title="Move Up">
                                    ${renderIcon('arrow-up', { size: 13 })}
                                </button>
                                <button type="button" class="lobey-icon-btn cms-move-down" data-idx="${idx}" ${idx === parsedContent.length - 1 ? 'disabled' : ''} title="Move Down">
                                    ${renderIcon('arrow-down', { size: 13 })}
                                </button>
                                <button type="button" class="lobey-icon-btn text-danger cms-del-block" data-idx="${idx}" title="Delete Item">
                                    ${renderIcon('trash', { size: 13 })}
                                </button>
                            </div>
                        </div>
                        <div class="mb-2">
                            <label class="lobey-label mb-1" style="font-size:0.68rem;">Question</label>
                            <input type="text" class="form-control form-control-sm lobey-input cms-faq-q" value="${escapeHtml(faq.question || '')}" placeholder="e.g. Can Lobey OS operate without an active internet connection?" />
                        </div>
                        <div>
                            <label class="lobey-label mb-1" style="font-size:0.68rem;">Answer</label>
                            <textarea class="form-control form-control-sm lobey-input cms-faq-a" rows="3" placeholder="Clear, friendly answer...">${escapeHtml(faq.answer || '')}</textarea>
                        </div>
                    </div>
                `).join('');
            } else {
                blocksContainer.innerHTML = parsedContent.map((sec, idx) => `
                    <div class="surface-inset p-3 rounded border border-secondary border-opacity-10 cms-sec-card" data-idx="${idx}">
                        <div class="d-flex align-items-center justify-content-between mb-2">
                            <span class="badge bg-primary bg-opacity-25 text-white font-mono-subtle" style="font-size:0.68rem;">Section #${idx + 1}</span>
                            <div class="d-flex align-items-center gap-1">
                                <button type="button" class="lobey-icon-btn cms-move-up" data-idx="${idx}" ${idx === 0 ? 'disabled' : ''} title="Move Up">
                                    ${renderIcon('arrow-up', { size: 13 })}
                                </button>
                                <button type="button" class="lobey-icon-btn cms-move-down" data-idx="${idx}" ${idx === parsedContent.length - 1 ? 'disabled' : ''} title="Move Down">
                                    ${renderIcon('arrow-down', { size: 13 })}
                                </button>
                                <button type="button" class="lobey-icon-btn text-danger cms-del-block" data-idx="${idx}" title="Delete Section">
                                    ${renderIcon('trash', { size: 13 })}
                                </button>
                            </div>
                        </div>
                        <div class="mb-2">
                            <label class="lobey-label mb-1" style="font-size:0.68rem;">Section Heading</label>
                            <input type="text" class="form-control form-control-sm lobey-input cms-sec-heading" value="${escapeHtml(sec.heading || '')}" placeholder="e.g. 1. Institutional Workspaces & Verification" />
                        </div>
                        <div>
                            <label class="lobey-label mb-1" style="font-size:0.68rem;">Prose Body</label>
                            <textarea class="form-control form-control-sm lobey-input cms-sec-body" rows="4" placeholder="Legal prose content...">${escapeHtml(sec.body || '')}</textarea>
                        </div>
                    </div>
                `).join('');
            }

            blocksContainer.querySelectorAll('.cms-del-block').forEach((btn) => {
                btn.addEventListener('click', () => {
                    syncCurrentFormValues();
                    const idx = Number(btn.dataset.idx);
                    parsedContent.splice(idx, 1);
                    renderBlocks();
                });
            });

            blocksContainer.querySelectorAll('.cms-move-up').forEach((btn) => {
                btn.addEventListener('click', () => {
                    syncCurrentFormValues();
                    const idx = Number(btn.dataset.idx);
                    if (idx > 0) {
                        const temp = parsedContent[idx - 1];
                        parsedContent[idx - 1] = parsedContent[idx];
                        parsedContent[idx] = temp;
                        renderBlocks();
                    }
                });
            });

            blocksContainer.querySelectorAll('.cms-move-down').forEach((btn) => {
                btn.addEventListener('click', () => {
                    syncCurrentFormValues();
                    const idx = Number(btn.dataset.idx);
                    if (idx < parsedContent.length - 1) {
                        const temp = parsedContent[idx + 1];
                        parsedContent[idx + 1] = parsedContent[idx];
                        parsedContent[idx] = temp;
                        renderBlocks();
                    }
                });
            });
        }

        function syncCurrentFormValues() {
            if (activeContentSlug === 'faqs') {
                blocksContainer.querySelectorAll('.cms-faq-card').forEach((card) => {
                    const idx = Number(card.dataset.idx);
                    if (parsedContent[idx]) {
                        parsedContent[idx].category = card.querySelector('.cms-faq-cat')?.value || 'General';
                        parsedContent[idx].question = card.querySelector('.cms-faq-q')?.value || '';
                        parsedContent[idx].answer = card.querySelector('.cms-faq-a')?.value || '';
                    }
                });
            } else {
                blocksContainer.querySelectorAll('.cms-sec-card').forEach((card) => {
                    const idx = Number(card.dataset.idx);
                    if (parsedContent[idx]) {
                        parsedContent[idx].heading = card.querySelector('.cms-sec-heading')?.value || '';
                        parsedContent[idx].body = card.querySelector('.cms-sec-body')?.value || '';
                    }
                });
            }
        }

        renderBlocks();

        el.querySelectorAll('[data-cms-tab]').forEach((tabBtn) => {
            tabBtn.addEventListener('click', () => {
                syncCurrentFormValues();
                activeContentSlug = tabBtn.dataset.cmsTab;
                renderPlatformContentTab(el);
            });
        });

        el.querySelector('#cms-add-block-btn')?.addEventListener('click', () => {
            syncCurrentFormValues();
            if (activeContentSlug === 'faqs') {
                parsedContent.push({ category: 'General', question: '', answer: '' });
            } else {
                const nextNum = parsedContent.length + 1;
                parsedContent.push({ heading: `${nextNum}. `, body: '' });
            }
            renderBlocks();
        });

        el.querySelector('#cms-preview-btn')?.addEventListener('click', () => {
            syncCurrentFormValues();
            const title = el.querySelector('#cms-doc-title')?.value || currentDoc.title || 'Legal Document';
            let previewHtml = '';

            if (activeContentSlug === 'faqs') {
                previewHtml = `
                    <div class="accordion accordion-flush" id="cms-preview-acc">
                        ${parsedContent.map((faq, i) => `
                            <div class="accordion-item bg-transparent border-bottom border-secondary border-opacity-25 py-2">
                                <h2 class="accordion-header" id="cms-prev-h-${i}">
                                    <button class="accordion-button collapsed bg-transparent text-white fw-medium shadow-none px-0" type="button" data-bs-toggle="collapse" data-bs-target="#cms-prev-c-${i}">
                                        ${escapeHtml(faq.question || 'Untitled Question')}
                                    </button>
                                </h2>
                                <div id="cms-prev-c-${i}" class="accordion-collapse collapse" data-bs-parent="#cms-preview-acc">
                                    <div class="accordion-body px-0 text-muted-ink small pt-1" style="line-height:1.65;">
                                        ${escapeHtml(faq.answer || 'No answer provided yet.')}
                                    </div>
                                </div>
                            </div>
                        `).join('')}
                    </div>
                `;
            } else {
                previewHtml = `
                    <div class="d-flex flex-column gap-4">
                        ${parsedContent.map((sec) => `
                            <div>
                                <h3 class="h6 fw-semibold text-white mb-2">${escapeHtml(sec.heading || '')}</h3>
                                <p class="text-muted-ink small mb-0" style="line-height:1.7;">${escapeHtml(sec.body || '')}</p>
                            </div>
                        `).join('')}
                    </div>
                `;
            }

            ModalManager.open({
                title,
                subtitle: 'Live In-App Reader Preview \u00b7 modal-dialog-scrollable',
                kicker: 'CONTENT STUDIO',
                icon: 'eye',
                size: 'md',
                scrollable: true,
                bodyHtml: `<div style="line-height: 1.68;">${previewHtml}</div>`,
                footerHtml: `<button type="button" class="btn btn-ghost-minimal btn-sm px-4" data-bs-dismiss="modal">Close Preview</button>`
            });
        });

        el.querySelector('#cms-save-btn')?.addEventListener('click', async (e) => {
            const btn = e.currentTarget;
            syncCurrentFormValues();
            const title = (el.querySelector('#cms-doc-title')?.value || '').trim() || currentDoc.title;

            setButtonLoading(btn, true, 'Publishing...');
            try {
                const res = await officeFetch('/api/v1/superadmin/content/save', {
                    method: 'POST',
                    body: JSON.stringify({
                        document_slug: activeContentSlug,
                        title,
                        content_json: parsedContent
                    })
                });
                toast.success('Document published', `${title} is now live across lobey.app and school readers.`);
                const idx = platformDocuments.findIndex((d) => d.document_slug === activeContentSlug);
                if (idx >= 0) platformDocuments[idx] = res.document;
                else platformDocuments.push(res.document);
                renderPlatformContentTab(el);
            } catch (err) {
                toast.error('Save failed', err.message);
            } finally {
                setButtonLoading(btn, false);
            }
        });
    }

    // ========================================================================
    // 8. WHAT'S NEW RELEASE MANAGER
    // ========================================================================
    function renderChangelogsTab(el) {
        el.innerHTML = `
            <div class="d-flex flex-wrap justify-content-between align-items-end gap-3 mb-4">
                <div>
                    <h1 class="font-editorial display-6 text-white mb-0">What's New Manager</h1>
                </div>
                <div class="d-flex align-items-center gap-2">
                    <button type="button" id="ch-draft-new-btn" class="btn btn-primary-minimal btn-sm d-inline-flex align-items-center gap-2">
                        ${renderIcon('plus', { size: 14 })}<span>Draft New Release</span>
                    </button>
                </div>
            </div>

            <div class="surface-card p-4 rounded-3 border border-secondary border-opacity-25">
                <div class="d-flex align-items-center justify-content-between mb-3">
                    <h2 class="h6 fw-semibold text-white mb-0">Platform Changelogs &amp; Celebration Triggers</h2>
                    <span class="lobey-pill text-subtle-ink">${platformChangelogs.length} release${platformChangelogs.length === 1 ? '' : 's'}</span>
                </div>
                <div id="changelogs-table-slot"></div>
            </div>
        `;

        const slot = el.querySelector('#changelogs-table-slot');

        function renderTable() {
            if (platformChangelogs.length === 0) {
                slot.innerHTML = renderEmptyState({
                    icon: 'sparkles',
                    title: 'No Platform Releases Found',
                    message: 'Draft a new version release to announce features to staff on their next sign-in.',
                    actionLabel: 'Draft First Release',
                    onAction: () => openChangelogDrawer()
                });
                return;
            }

            slot.innerHTML = `
                <div class="table-responsive">
                    <table class="table lobey-table align-middle mb-0">
                        <thead>
                            <tr>
                                <th>Version</th>
                                <th>Title &amp; Features</th>
                                <th>Release Date</th>
                                <th>Status</th>
                                <th class="text-end">Actions</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${platformChangelogs.map((c) => {
                                let feats = c.features_json;
                                if (typeof feats === 'string') {
                                    try { feats = JSON.parse(feats); } catch { feats = []; }
                                }
                                if (!Array.isArray(feats)) feats = [];
                                const isPub = Boolean(Number(c.is_published));
                                const relDate = c.release_date_ms
                                    ? new Date(Number(c.release_date_ms)).toLocaleDateString()
                                    : '\u2014';

                                return `
                                    <tr>
                                        <td>
                                            <span class="badge bg-warning bg-opacity-10 text-warning font-mono-subtle" style="font-size:0.75rem;">${escapeHtml(c.version_tag)}</span>
                                        </td>
                                        <td>
                                            <div class="small fw-semibold text-white mb-1">${escapeHtml(c.title || 'Untitled Release')}</div>
                                            <div class="d-flex flex-wrap gap-1">
                                                ${feats.slice(0, 3).map((f) => `
                                                    <span class="badge bg-secondary bg-opacity-25 text-subtle-ink" style="font-size:0.65rem;">${escapeHtml(f.title || f.category)}</span>
                                                `).join('')}
                                                ${feats.length > 3 ? `<span class="badge bg-secondary bg-opacity-25 text-subtle-ink" style="font-size:0.65rem;">+${feats.length - 3} more</span>` : ''}
                                            </div>
                                        </td>
                                        <td class="small text-subtle-ink text-nowrap font-mono-subtle">${escapeHtml(relDate)}</td>
                                        <td>
                                            ${isPub
                                                ? '<span class="lobey-status-pill is-active" style="font-size:0.68rem;">Published</span>'
                                                : '<span class="lobey-status-pill is-suspended" style="font-size:0.68rem;">Draft</span>'}
                                        </td>
                                        <td class="text-end text-nowrap">
                                            <div class="d-inline-flex align-items-center gap-1">
                                                <button type="button" class="btn btn-ghost-minimal btn-sm ch-preview-btn py-1 px-2" data-id="${c.id}" title="Preview celebratory modal">
                                                    ${renderIcon('eye', { size: 13 })}<span>Preview</span>
                                                </button>
                                                <button type="button" class="btn btn-ghost-minimal btn-sm ch-pub-btn py-1 px-2" data-id="${c.id}" title="${isPub ? 'Unpublish' : 'Publish'}">
                                                    ${isPub ? 'Unpublish' : 'Publish'}
                                                </button>
                                                <button type="button" class="lobey-icon-btn ch-edit-btn" data-id="${c.id}" title="Edit release">
                                                    ${renderIcon('edit', { size: 14 })}
                                                </button>
                                                <button type="button" class="lobey-icon-btn text-danger ch-del-btn" data-id="${c.id}" title="Delete release">
                                                    ${renderIcon('trash', { size: 14 })}
                                                </button>
                                            </div>
                                        </td>
                                    </tr>
                                `;
                            }).join('')}
                        </tbody>
                    </table>
                </div>
            `;

            slot.querySelectorAll('.ch-preview-btn').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const ch = platformChangelogs.find((c) => c.id === btn.dataset.id);
                    if (ch) previewCelebratoryWhatsNewModal(ch);
                });
            });

            slot.querySelectorAll('.ch-pub-btn').forEach((btn) => {
                btn.addEventListener('click', async () => {
                    const ch = platformChangelogs.find((c) => c.id === btn.dataset.id);
                    if (!ch) return;
                    const nextPub = !Boolean(Number(ch.is_published));
                    try {
                        await officeFetch('/api/v1/superadmin/changelogs/publish', {
                            method: 'POST',
                            body: JSON.stringify({ id: ch.id, is_published: nextPub })
                        });
                        ch.is_published = nextPub ? 1 : 0;
                        toast.success(nextPub ? 'Release Published' : 'Release Un-published', `${ch.version_tag} is now ${nextPub ? 'live for all school staff' : 'hidden'}.`);
                        renderTable();
                    } catch (err) {
                        toast.error('Action failed', err.message);
                    }
                });
            });

            slot.querySelectorAll('.ch-edit-btn').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const ch = platformChangelogs.find((c) => c.id === btn.dataset.id);
                    if (ch) openChangelogDrawer(ch);
                });
            });

            slot.querySelectorAll('.ch-del-btn').forEach((btn) => {
                btn.addEventListener('click', async () => {
                    const ch = platformChangelogs.find((c) => c.id === btn.dataset.id);
                    if (!ch) return;
                    const ok = await confirmDialog({
                        title: `Delete Release ${ch.version_tag}?`,
                        message: 'This release will be permanently removed.',
                        confirmLabel: 'Delete Release',
                        variant: 'danger'
                    });
                    if (!ok) return;
                    try {
                        await officeFetch('/api/v1/superadmin/changelogs/delete', {
                            method: 'POST',
                            body: JSON.stringify({ id: ch.id })
                        });
                        platformChangelogs = platformChangelogs.filter((c) => c.id !== ch.id);
                        toast.success('Release deleted', `${ch.version_tag} was removed.`);
                        renderTable();
                    } catch (err) {
                        toast.error('Delete failed', err.message);
                    }
                });
            });
        }

        renderTable();

        el.querySelector('#ch-draft-new-btn')?.addEventListener('click', () => openChangelogDrawer());
    }

    function openChangelogDrawer(c = null) {
        let features = [];
        if (c?.features_json) {
            features = typeof c.features_json === 'string' ? JSON.parse(c.features_json) : c.features_json;
        }
        if (!Array.isArray(features)) features = [];
        if (features.length === 0) {
            features = [{ category: 'feature', title: '', description: '' }];
        }

        const dateStr = c?.release_date_ms
            ? new Date(Number(c.release_date_ms)).toISOString().slice(0, 10)
            : new Date().toISOString().slice(0, 10);

        openSlideOver({
            title: c ? `Edit Release ${c.version_tag}` : 'Draft New Platform Release',
            subtitle: 'Structured changelog distributed automatically to tenant workspaces',
            kicker: 'RELEASE MANAGER',
            icon: 'sparkles',
            size: 'md',
            expandable: true,
            bodyHtml: `
                <form id="drawer-changelog-form">
                    <div class="row g-3 mb-3">
                        <div class="col-6">
                            <label class="lobey-label mb-1">Version Tag *</label>
                            <input id="ch-dr-tag" type="text" class="form-control form-control-sm lobey-input font-mono-subtle" placeholder="e.g. v2.5.0" value="${escapeHtml(c?.version_tag || '')}" required />
                        </div>
                        <div class="col-6">
                            <label class="lobey-label mb-1">Release Date</label>
                            <input id="ch-dr-date" type="date" class="form-control form-control-sm lobey-input font-mono-subtle" value="${escapeHtml(dateStr)}" />
                        </div>
                    </div>

                    <div class="mb-3">
                        <label class="lobey-label mb-1">Release Title *</label>
                        <input id="ch-dr-title" type="text" class="form-control form-control-sm lobey-input" placeholder="e.g. The Term Performance & Bursary Engine Update" value="${escapeHtml(c?.title || '')}" required />
                    </div>

                    <div class="form-check form-switch mb-4">
                        <input class="form-check-input" type="checkbox" role="switch" id="ch-dr-published" ${c?.is_published ? 'checked' : ''} />
                        <label class="form-check-label small text-white" for="ch-dr-published">Publish immediately to school workspaces</label>
                    </div>

                    <div class="d-flex align-items-center justify-content-between mb-2">
                        <label class="lobey-label mb-0">Feature Highlights &amp; Fixes</label>
                        <button type="button" id="ch-dr-add-feat-btn" class="btn btn-ghost-minimal btn-sm py-0 px-2 d-inline-flex align-items-center gap-1" style="font-size:0.75rem;">
                            ${renderIcon('plus', { size: 12 })}<span>Add Feature</span>
                        </button>
                    </div>

                    <div id="ch-dr-features-list" class="d-flex flex-column gap-3"></div>
                </form>
            `,
            footerHtml: `
                <button type="button" class="btn btn-ghost-minimal btn-sm px-3" data-drawer-close>Cancel</button>
                <button type="button" id="ch-dr-save-btn" class="btn btn-primary-minimal btn-sm px-4">Save Release</button>
            `,
            onMount: ({ bodyEl, footerEl, close }) => {
                const listEl = bodyEl.querySelector('#ch-dr-features-list');

                function renderFeatureItems() {
                    listEl.innerHTML = features.map((f, i) => `
                        <div class="surface-inset p-3 rounded border border-secondary border-opacity-10 ch-feat-item" data-idx="${i}">
                            <div class="d-flex align-items-center justify-content-between mb-2">
                                <select class="form-select form-select-sm lobey-input ch-feat-cat" style="width:140px; font-size:0.75rem;">
                                    <option value="feature" ${f.category === 'feature' ? 'selected' : ''}>Feature</option>
                                    <option value="enhancement" ${f.category === 'enhancement' ? 'selected' : ''}>Enhancement</option>
                                    <option value="academics" ${f.category === 'academics' ? 'selected' : ''}>Academics</option>
                                    <option value="finance" ${f.category === 'finance' ? 'selected' : ''}>Finance</option>
                                    <option value="security" ${f.category === 'security' ? 'selected' : ''}>Security</option>
                                    <option value="fix" ${f.category === 'fix' ? 'selected' : ''}>Bug Fix</option>
                                </select>
                                <button type="button" class="lobey-icon-btn text-danger ch-feat-del" data-idx="${i}" title="Remove feature">
                                    ${renderIcon('trash', { size: 13 })}
                                </button>
                            </div>
                            <div class="mb-2">
                                <input type="text" class="form-control form-control-sm lobey-input ch-feat-title" placeholder="Feature title..." value="${escapeHtml(f.title || '')}" />
                            </div>
                            <div>
                                <textarea class="form-control form-control-sm lobey-input ch-feat-desc" rows="2" placeholder="Description of what was improved or added...">${escapeHtml(f.description || '')}</textarea>
                            </div>
                        </div>
                    `).join('');

                    listEl.querySelectorAll('.ch-feat-del').forEach((btn) => {
                        btn.addEventListener('click', () => {
                            syncFeatures();
                            const idx = Number(btn.dataset.idx);
                            features.splice(idx, 1);
                            renderFeatureItems();
                        });
                    });
                }

                function syncFeatures() {
                    listEl.querySelectorAll('.ch-feat-item').forEach((item) => {
                        const idx = Number(item.dataset.idx);
                        if (features[idx]) {
                            features[idx].category = item.querySelector('.ch-feat-cat')?.value || 'feature';
                            features[idx].title = item.querySelector('.ch-feat-title')?.value || '';
                            features[idx].description = item.querySelector('.ch-feat-desc')?.value || '';
                        }
                    });
                }

                renderFeatureItems();

                bodyEl.querySelector('#ch-dr-add-feat-btn')?.addEventListener('click', () => {
                    syncFeatures();
                    features.push({ category: 'feature', title: '', description: '' });
                    renderFeatureItems();
                });

                footerEl.querySelector('#ch-dr-save-btn')?.addEventListener('click', async (e) => {
                    const btn = e.currentTarget;
                    syncFeatures();
                    const tag = (bodyEl.querySelector('#ch-dr-tag')?.value || '').trim();
                    const title = (bodyEl.querySelector('#ch-dr-title')?.value || '').trim();
                    const dVal = bodyEl.querySelector('#ch-dr-date')?.value;
                    const releaseDateMs = dVal ? new Date(dVal).getTime() : Date.now();
                    const isPublished = bodyEl.querySelector('#ch-dr-published')?.checked;

                    if (!tag || !title) {
                        toast.error('Validation Error', 'Version tag and title are required.');
                        return;
                    }

                    const validFeatures = features.filter((f) => f.title.trim() !== '');

                    setButtonLoading(btn, true, 'Saving...');
                    try {
                        await officeFetch('/api/v1/superadmin/changelogs/save', {
                            method: 'POST',
                            body: JSON.stringify({
                                id: c?.id || null,
                                version_tag: tag,
                                release_date_ms: releaseDateMs,
                                title,
                                features_json: validFeatures,
                                is_published: isPublished
                            })
                        });
                        toast.success('Changelog Saved', `${tag} saved successfully.`);
                        const chRes = await officeFetch('/api/v1/superadmin/changelogs');
                        platformChangelogs = chRes.changelogs || [];
                        close();
                        const tabBody = root.querySelector('#office-tab-body');
                        if (tabBody && activeTab === 'changelogs') renderChangelogsTab(tabBody);
                    } catch (err) {
                        toast.error('Save failed', err.message);
                    } finally {
                        setButtonLoading(btn, false);
                    }
                });
            }
        });
    }

    function previewCelebratoryWhatsNewModal(changelog) {
        let feats = changelog.features_json;
        if (typeof feats === 'string') {
            try { feats = JSON.parse(feats); } catch { feats = []; }
        }
        if (!Array.isArray(feats)) feats = [];

        const categoryBadge = (cat) => {
            switch (cat) {
                case 'feature': return 'bg-success bg-opacity-25 text-success';
                case 'academics': return 'bg-info bg-opacity-25 text-info';
                case 'finance': return 'bg-warning bg-opacity-25 text-warning';
                case 'security': return 'bg-primary bg-opacity-25 text-white';
                case 'fix': return 'bg-danger bg-opacity-25 text-danger';
                default: return 'bg-secondary bg-opacity-25 text-subtle-ink';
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
                <div class="whats-new-modal-body p-3 p-md-4 text-center">
                    <div class="d-inline-flex align-items-center justify-content-center p-3 rounded-circle bg-warning bg-opacity-10 text-warning mb-3 shadow-sm" style="width:60px; height:60px;">
                        ${renderIcon('sparkles', { size: 30 })}
                    </div>
                    <div>
                        <span class="badge bg-warning bg-opacity-25 text-warning font-mono-subtle mb-2 px-3 py-1" style="font-size:0.78rem;">${escapeHtml(changelog.version_tag)}</span>
                    </div>
                    <h2 class="h5 fw-bold text-white mb-1">${escapeHtml(changelog.title || "What's New in Lobey OS")}</h2>
                    <p class="text-subtle-ink small mb-4">Released ${escapeHtml(relDate)}</p>

                    <div class="d-flex flex-column gap-2 text-start mb-4" style="max-height:360px; overflow-y:auto;">
                        ${feats.map((f) => `
                            <div class="surface-card p-3 rounded-3 border border-secondary border-opacity-25 whats-new-feature-card">
                                <div class="d-flex align-items-center justify-content-between mb-1">
                                    <span class="badge ${categoryBadge(f.category)} text-uppercase" style="font-size:0.62rem; letter-spacing:0.04em;">${escapeHtml(f.category || 'Feature')}</span>
                                </div>
                                <h3 class="small fw-semibold text-white mb-1">${escapeHtml(f.title || '')}</h3>
                                <p class="text-muted-ink small mb-0" style="font-size:0.78rem; line-height:1.6;">${escapeHtml(f.description || '')}</p>
                            </div>
                        `).join('')}
                    </div>

                    <button type="button" class="btn btn-primary-minimal w-100 py-2 fw-semibold" data-bs-dismiss="modal">
                        Got It &bull; Explore Lobey OS
                    </button>
                </div>
            `
        });
    }

    // Boot Command Center with layout-matched skeleton while verifying session
    root.innerHTML = renderSuperadminShellSkeleton(activeTab, {
        sidebarCollapsed: localStorage.getItem('lobey-office-sidebar-collapsed') === '1'
    });
    const authed = await checkSession();
    if (!authed) {
        renderOfficeLogin();
        return;
    }
    await loadAllAndDraw({ showTabSkeleton: false });
}
