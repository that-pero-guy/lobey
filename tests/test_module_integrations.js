// Static regression checks for school-module → Workflow Studio integrations.
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const ws = read('public/assets/js/modules/workflow-studio.js');
const app = read('public/assets/js/app.js');
const launcher = read('public/assets/js/modules/os-launcher.js');
const sa = read('public/assets/js/modules/superadmin.js');
const icons = read('public/assets/js/ui/icons.js');
const migrator = read('src/Database/Phase14Migrator.php');
const sectionsView = read('public/assets/js/modules/sections-promotion.js');
const appCss = read('public/assets/css/app.css');
const disclosure = read('public/assets/js/ui/disclosure.js');
const skeletons = read('public/assets/js/ui/skeletons.js');
const workspaceViews = read('public/assets/js/modules/workspace-views.js');
const teacherPortal = read('public/assets/js/modules/teacher-portal.js');
const supportView = read('public/assets/js/modules/support.js');
const bursaryView = read('public/assets/js/modules/bursary.js');
const pageHeaderSources = [
    workspaceViews,
    launcher,
    bursaryView,
    read('public/assets/js/modules/marketplace.js'),
    read('public/assets/js/modules/settings.js'),
    teacherPortal,
    supportView,
    read('public/assets/js/modules/data-tools.js'),
    read('public/assets/js/modules/report-cards.js'),
    sectionsView,
    read('public/assets/js/modules/profile-config.js'),
    read('public/assets/js/modules/portal.js'),
    read('public/assets/js/modules/staff-rbac.js'),
    read('public/assets/js/modules/result-checker.js'),
    read('public/assets/js/modules/checkout.js'),
    read('public/assets/js/modules/cbt.js'),
    sa
];

let pass = 0, fail = 0;
const t = (name, ok) => { ok ? pass++ : fail++; console.log(` [${ok ? 'PASS' : 'FAIL'}] ${name}`); };

const block = ws.slice(ws.indexOf('export const SCHOOL_MODULE_INTEGRATIONS'), ws.indexOf('];', ws.indexOf('export const SCHOOL_MODULE_INTEGRATIONS')));
const slugs = [...block.matchAll(/module_slug:\s*'([a-z_]+)'/g)].map((m) => m[1]);
t('20 school modules registered as integrations', slugs.length === 20);
t('All modules seeded in Phase14Migrator', slugs.every((s) => migrator.includes(`'${s}'`)));
const modIcons = [...block.matchAll(/icon:\s*'([a-z-]+)'/g)].map((m) => m[1]);
t('All module icons exist in icons.js', modIcons.every((i) => icons.includes(`'${i}'`) || icons.includes(`"${i}"`) || new RegExp(`\\b${i.replace('-', '\\-')}\\s*:`).test(icons) || icons.includes(`['${i}']`)));
t('isSuperadminMode declared', /const isSuperadminMode\s*=/.test(ws));
t('findWorkflowAppForModule declared', /function findWorkflowAppForModule\(/.test(ws));
t('Duplicate hub renderer removed', !ws.includes('function renderSchoolModulesIntegrationsHtml'));
t('Module hub button wired', ws.includes("querySelector('#wf-btn-module-hub')?.addEventListener"));
t('Module cards open module workflow', ws.includes('card.dataset.modCard'));
t('Bulk buttons gated for Superadmin', /\$\{isSuperadminMode \? `\s*<div[^>]*>\s*<button type="button" id="wf-bulk-convert-all-btn"/.test(ws));
t('Canvas Configure Module button', ws.includes('wf-canvas-mod-cfg-btn'));
t('Superadmin registry runtime mode selector', sa.includes('name="runtime_mode"') && sa.includes('runtime_mode: fd.get'));
t('Superadmin forwards initialModuleSlug', sa.includes('initialModuleSlug, initialCategory'));
t('Native module routes are not replaced by Workflow Studio', !app.includes('resolveModuleIntegrationForRoute'));
t('Workflow Studio remains available on its explicit route', /effectivePath === '\/workflows'[\s\S]*?renderWorkflowStudio\(workspaceMain/.test(app));
t('Workflow integration status does not add n8n badges to native apps', !launcher.includes("app.badge = 'n8n'"));
t('Apps, Navigate, and Workspace top-bar menus are removed', !['os-menu-apps-btn', 'os-menu-nav-btn', 'os-menu-workspace-btn'].some((id) => app.includes(id)));
const mobileNavStart = app.indexOf('<nav class="os-mobile-tabbar');
const mobileNav = app.slice(mobileNavStart, app.indexOf('</nav>', mobileNavStart));
const mobileNavLabels = ['Home', 'Grades', 'Search', 'Store', 'More'].map((label) => mobileNav.indexOf(`<span>${label}</span>`));
const osShellSkeletonStart = skeletons.indexOf('export function renderOsShellSkeleton');
const osShellSkeleton = skeletons.slice(osShellSkeletonStart, skeletons.indexOf('// TENANT OS VIEW SKELETONS', osShellSkeletonStart));
t('Mobile navigation is Home, Grades, Search, Store, More', mobileNavLabels.every((position) => position >= 0) && mobileNavLabels.every((position, index) => index === 0 || position > mobileNavLabels[index - 1]));
t('Mobile navigation items are five sibling controls', (mobileNav.match(/class="os-mobile-tab(?:\s|")/g) || []).length === 5 && /<button[^>]*id="os-mobile-search-btn"[^>]*>[\s\S]*?<\/button>\s*<a href="\/marketplace"/.test(mobileNav));
t('Mobile Search opens System Navigator and More toggles the sidebar', app.includes("getElementById('os-mobile-search-btn')?.addEventListener('click', () => activeSysNav?.open())") && app.includes("mobileMoreButton?.addEventListener('click', toggleSidebar)") && app.includes("mobileMoreButton?.setAttribute('aria-expanded', String(open))"));
t('Mobile header reserves its brand mark and lets the page title shrink cleanly', /\.os-topbar > \.d-flex:first-child > a\[aria-label="Home Dashboard"\]\s*\{[^}]*flex:\s*0 0 30px/.test(appCss) && /#os-topbar-mobile-title\s*\{[^}]*min-width:\s*0/.test(appCss));
t('Workspace skeleton mirrors the mobile header title, notifications and account controls', /os-skeleton-mobile-control lobey-skeleton--subtle/.test(osShellSkeleton) && /os-skeleton-mobile-control d-inline-flex d-lg-none/.test(osShellSkeleton) && /d-inline d-lg-none lobey-skeleton--subtle/.test(osShellSkeleton) && /os-account-pill os-menubar-btn/.test(osShellSkeleton) && /d-none d-xl-block/.test(osShellSkeleton));
t('Mobile landing skeleton shows the menu toggle and hides desktop actions', /navbar-toggler[^`]*d-lg-none/.test(skeletons) && /d-none d-lg-flex align-items-center gap-2/.test(skeletons));
t('Mobile header keeps Search in the dock instead of duplicating it in the top bar', /\.os-topbar #os-sysnav-trigger\s*\{\s*display:\s*none !important/.test(appCss) && mobileNav.includes('<span>Search</span>'));
const tenantContextLoader = app.slice(app.indexOf('async function loadTenantContext()'), app.indexOf('async function refreshTenantBootstrap()'));
t('Cached tenant is used before network bootstrap', tenantContextLoader.indexOf('getCachedTenantBySubdomain') < tenantContextLoader.indexOf("fetch('/api/v1/bootstrap')"));
t('Cached startup renders the shell before refreshing bootstrap', /await renderTenantShell\(tenant, renderId\);[\s\S]*?void refreshTenantBootstrap\(tenant\)/.test(app));
t('Stale tenant context loads stop before rendering the shell', /const tenant = await loadTenantContext\(\);[\s\S]*?if \(renderId !== currentRouteRenderId\) return;[\s\S]*?await renderTenantShell\(tenant, renderId\)/.test(app));
t('SPA navigation isolates the mount before asynchronous route rendering', /nextMain = currentMain\.cloneNode\(false\)[\s\S]*?currentMain\.replaceWith\(nextMain\)/.test(app));
t('Mobile page action controls remain in a horizontal scroll row', appCss.includes('flex-wrap: nowrap !important;') && appCss.includes('overflow-x: auto;') && appCss.includes('overscroll-behavior-x: contain;'));
t('Sections promotion tabs and preview stay horizontally aligned on mobile', sectionsView.includes('sp-promotion-tabs') && appCss.includes('#workspace-main .d-flex:has(> .sp-promotion-tabs)') && appCss.includes('#sp-dryrun-btn {\n        flex: 0 0 auto;'));
t('All KPI dashboards share one spacing rhythm', [workspaceViews, teacherPortal, supportView, bursaryView, sectionsView, sa].every((source) => source.includes('lobey-dashboard-grid')) && appCss.includes('.lobey-dashboard-grid') && /\.lobey-kpi-card\s*\{[^}]*padding:\s*1\.25rem 1\.5rem/.test(appCss));
t('Overview metrics use icons matched to their subject', /Active Students[\s\S]*?renderIcon\('directory'/.test(workspaceViews) && /Mean Assessment Score[\s\S]*?renderIcon\('academics'/.test(workspaceViews));
t('Teacher and support metrics use subject-specific icons', /Assigned Class Arms[\s\S]*?renderIcon\('sections'/.test(teacherPortal) && /My Students[\s\S]*?renderIcon\('directory'/.test(teacherPortal) && /Active Relay[\s\S]*?renderIcon\('sync'/.test(supportView) && /Superadmin Replies[\s\S]*?renderIcon\('message'/.test(supportView));
t('Action banners stack cleanly on narrow screens', /@media \(max-width: 575\.98px\)[\s\S]*?\.lobey-banner > \.d-flex:first-child\s*\{[^}]*flex:\s*1 1 100%/.test(appCss));
t('Page headers omit redundant descriptions before titles', pageHeaderSources.every((source) => !/<p class="text-subtle-ink small mb-1">[\s\S]*?<\/p>\s*<h1/.test(source)));
t('Mobile page headers keep tabs and actions in one scrollable row', appCss.includes('#workspace-main .d-flex.justify-content-between.align-items-end:has(> div > h1)') && appCss.includes('> :last-child {\n        display: flex !important;\n        flex-wrap: nowrap !important;') && appCss.includes('overflow-x: auto;') && appCss.includes('.lobey-subtabs.d-none {\n        display: none !important;'));
t('Mobile modal dialogs open as 70vh bottom sheets with scrollable content', /\.modal\.lobey-bs-modal\.show\s*\{[^}]*align-items:\s*flex-end/.test(appCss) && /\.lobey-modal-dialog--md[\s\S]*?min-height:\s*70dvh/.test(appCss) && /\.offcanvas\.lobey-bs-offcanvas\s*\{[^}]*height:\s*70dvh/.test(appCss) && appCss.includes('transform: translateY(100%) !important;'));
t('Modal and drawer titles wrap instead of truncating', disclosure.includes('<h2 class="modal-title h6 fw-semibold text-white mb-0" id="${MODAL_ID}-title"></h2>') && disclosure.includes('<h2 class="offcanvas-title h6 fw-semibold text-white mb-0" id="${DRAWER_ID}-title"></h2>') && !disclosure.includes('text-truncate" id="${MODAL_ID}-title') && !disclosure.includes('text-truncate" id="${DRAWER_ID}-title'));
t('Mobile modal actions stay horizontally scrollable without shrinking', appCss.includes('.modal.lobey-bs-modal .lobey-modal-footer > *') && appCss.includes('flex: 0 0 auto;') && appCss.includes('white-space: nowrap;'));
for (const fn of ['renderBursaryModule', 'renderCbtApp', 'renderReportCardsApp', 'mountDirectoryView', 'mountCheckoutView']) {
    t(`Standalone renderer retained: ${fn}`, app.includes(`${fn}(`));
}

// Superadmin <-> School Admin Workflow Studio Parity checks
const wfCss = read('public/assets/css/workflow-studio.css');
const saService = read('src/Modules/Superadmin/SuperadminService.php');
const saExec = read('src/Modules/Superadmin/WorkflowExecutionEngine.php');

t('Superadmin apiCall serializes JSON object bodies before officeFetch', ws.includes('officeFetch(endpoint, { ...opts, body: serializedBody })'));
t('Superadmin officeFetch safely serializes object bodies', sa.includes('JSON.stringify(options.body)'));
t('Superadmin shell uses unified Workflow Studio naming & workflow icon', sa.includes("name: 'Workflow Studio'") && sa.includes("title: 'Workflow Studio'") && !sa.includes('Workflow App Studio'));
t('Shared renderWorkflowStudioSkeleton wired for both /workflows and Superadmin workflows tab', skeletons.includes("case '/workflows':") && skeletons.includes("if (tab === 'workflows')"));
t('Full-bleed canvas hides floating OS dock to prevent bottom HUD collision', wfCss.includes('body:has(.workflow-studio-root) .os-dock-wrap'));
t('Superadmin listWorkflowApps & executeWorkflowApp match Tenant schema & inline execution', saService.includes("'workflows' => $apps") && saService.includes('?array $inlineWorkflow = null'));
t('Superadmin WorkflowExecutionEngine returns identical node_results trace fields', saExec.includes("'node_label'") && saExec.includes("'input_payload'") && saExec.includes("'trace' => array_values($nodeResults)"));
const officeMobileNavStart = sa.indexOf('<nav class="os-mobile-tabbar office-mobile-tabbar');
const officeMobileNav = officeMobileNavStart >= 0 ? sa.slice(officeMobileNavStart, sa.indexOf('</nav>', officeMobileNavStart)) : '';
t('Superadmin mobile nav has four destinations and an accessible More control', ['Overview', 'Schools', 'Plans', 'More'].every((label) => officeMobileNav.includes(`<span>${label}</span>`)) && (officeMobileNav.match(/class="os-mobile-tab"/g) || []).length === 4 && /id="office-mobile-menu-btn"[^>]*aria-expanded="false"[^>]*aria-controls="office-sidebar"/.test(officeMobileNav));
t('Superadmin More opens and closes the mobile sidebar accessibly', sa.includes("mobileMenuBtn?.addEventListener('click', toggleSidebar)") && sa.includes("backdropEl?.addEventListener('click', closeMobileSidebar)") && sa.includes("mobileMenuBtn?.setAttribute('aria-expanded', String(open))"));
t('Superadmin compact header and four-column navigation are phone-scoped', /@media \(max-width: 767\.98px\) \{[\s\S]*?\.office-topbar #office-sidebar-toggle,[\s\S]*?\.office-mobile-tabbar \{\s*grid-template-columns: repeat\(4, minmax\(0, 1fr\)\)/.test(appCss));
t('Superadmin tables receive responsive profile-card labels', sa.includes('labelOfficeTables(root)') && sa.includes("cell.setAttribute('data-label', headers[index])") && /office-mobile-card-table tbody tr\s*\{[^}]*display:\s*grid/.test(appCss));
t('Superadmin tenant detail drawer rises as a 75vh mobile bottom sheet', sa.includes("drawerEl?.classList.add('office-tenant-detail-sheet')") && sa.includes("classList.remove('office-tenant-detail-sheet')") && /#lobey-singleton-drawer\.office-tenant-detail-sheet\s*\{[^}]*height:\s*75dvh[^}]*transform:\s*translateY\(100%\)/.test(appCss) && /#lobey-singleton-drawer\.office-tenant-detail-sheet\.show\s*\{\s*transform:\s*translateY\(0\)/.test(appCss));

console.log(`\nResults: ${pass}/${pass + fail} passed.`);
process.exit(fail ? 1 : 0);
