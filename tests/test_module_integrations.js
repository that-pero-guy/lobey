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

const skeletonRenderers = await import('../public/assets/js/ui/skeletons.js');
const tenantSkeletonRoutes = [
    '/', '/workflows', '/overview', '/directory', '/academics', '/report-cards',
    '/sections', '/bursary', '/checkout', '/marketplace', '/terminals', '/support',
    '/cbt', '/teacher-portal', '/result-checker', '/users', '/staff', '/profile',
    '/data-tools', '/portal', '/onboarding', '/settings', '/not-found'
];
let routeSkeletonsRendered = false;
try {
    routeSkeletonsRendered = tenantSkeletonRoutes.every((path) =>
        skeletonRenderers.renderRouteSkeleton(path, new URLSearchParams()).includes('lobey-skeleton-stage')
    );
    routeSkeletonsRendered = routeSkeletonsRendered &&
        skeletonRenderers.renderPlatformHomeSkeleton().includes('<section id="roi"') &&
        skeletonRenderers.renderRegisterWizardSkeleton().includes('lobey-plan-choice-card') &&
        skeletonRenderers.renderPlatformLoginSkeleton().includes('input-group') &&
        skeletonRenderers.renderVerifyPageSkeleton().includes('input-group') &&
        skeletonRenderers.renderTenantLoginSkeleton().includes('lobey-pin-keypad') &&
        skeletonRenderers.renderMandatoryOnboardingSkeleton().includes('border-primary border-opacity-25') &&
        ['overview', 'support', 'workflows'].every((tab) =>
            skeletonRenderers.renderSuperadminShellSkeleton(tab).includes('lobey-skeleton-stage')
        );
} catch (error) {
    console.error('Skeleton renderer failed:', error);
}
t('Landing, auth/setup, all tenant routes, and Superadmin skeletons render without runtime errors', routeSkeletonsRendered);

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
const landingSkeletonStart = skeletons.indexOf('export function renderPlatformHomeSkeleton');
const landingSkeletonEnd = skeletons.indexOf('\nexport function ', landingSkeletonStart + 1);
const landingSkeleton = skeletons.slice(landingSkeletonStart, landingSkeletonEnd);
t('Landing skeleton includes each real landing section and shared footer', ['roi', 'showdown', 'roles', 'curricula', 'pricing', 'modules', 'schools'].every((id) => landingSkeleton.includes(`<section id="${id}"`)) && landingSkeleton.includes('<footer class="lobey-footer'));
t('Landing footer skeleton includes three link columns and its legal row', /Array\.from\(\{ length: 3 \}\)/.test(landingSkeleton) && landingSkeleton.includes('col-6 col-md-4 col-lg-2') && landingSkeleton.includes('section-divider pt-4 d-flex flex-column flex-sm-row'));
const registerSkeletonStart = skeletons.indexOf('export function renderRegisterWizardSkeleton');
const registerSkeleton = skeletons.slice(registerSkeletonStart, skeletons.indexOf('\n/**', registerSkeletonStart));
t('Registration skeleton includes the first-step plan selector and all three tier cards', registerSkeleton.includes('max-width:600px') && /Array\.from\(\{ length: 3 \}\)/.test(registerSkeleton) && registerSkeleton.includes('lobey-plan-choice-card'));
const platformLoginSkeletonStart = skeletons.indexOf('export function renderPlatformLoginSkeleton');
const platformLoginSkeleton = skeletons.slice(platformLoginSkeletonStart, skeletons.indexOf('\n/**', platformLoginSkeletonStart));
const verifySkeletonStart = skeletons.indexOf('export function renderVerifyPageSkeleton');
const verifySkeleton = skeletons.slice(verifySkeletonStart, skeletons.indexOf('\n/**', verifySkeletonStart));
t('Platform sign-in and verification skeletons show workspace domain addons', platformLoginSkeleton.includes('input-group') && verifySkeleton.includes('input-group') && (platformLoginSkeleton.match(/lobey-skeleton--input lobey-skeleton--subtle/g) || []).length === 1 && (verifySkeleton.match(/lobey-skeleton--input lobey-skeleton--subtle/g) || []).length === 1);
const onboardingSkeletonStart = skeletons.indexOf('export function renderMandatoryOnboardingSkeleton');
const onboardingSkeleton = skeletons.slice(onboardingSkeletonStart, skeletons.indexOf('\n/**', onboardingSkeletonStart));
t('Mandatory onboarding skeleton includes quick-start, setup details, eight fields and confirmation', onboardingSkeleton.includes('border-primary border-opacity-25') && onboardingSkeleton.includes('surface-inset p-3 mb-4') && /Array\.from\(\{ length: 8 \}\)/.test(onboardingSkeleton) && onboardingSkeleton.includes('surface-inset p-3 mt-3 mb-4'));
const officeShellSkeletonStart = skeletons.indexOf('export function renderSuperadminShellSkeleton');
const officeShellSkeleton = skeletons.slice(officeShellSkeletonStart);
t('Superadmin skeleton mobile navigation has four destinations', /os-mobile-tabbar no-print" aria-hidden="true">\s*\$\{Array\.from\(\{ length: 4 \}\)/.test(officeShellSkeleton));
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

const serverIndex = read('public/index.php');
const htaccess = read('public/.htaccess');
const serviceWorker = read('public/sw.js');
const responseCache = read('src/Core/ResponseCache.php');
const landing = read('public/assets/js/modules/landing.js');
t('Landing copy removes redundant explanatory labels', !landing.includes('Offline-First School Operating System') && !landing.includes('School Economics &amp; Time Savings') && !landing.includes('Architectural Showdown') && !landing.includes('Custom Roles &amp; Data Scoping') && !landing.includes('Interactive Academic Engine') && !landing.includes('Modular App Ecosystem') && !landing.includes('Isolated Workspaces'));
t('Superadmin header keeps only the page title and contextual controls', sa.includes('office-topbar-mobile-title') && !/<span class="fw-semibold text-white text-truncate d-none d-md-inline"[^>]*>Lobey Office</.test(sa));
t('Platform overview response is cached and public tenants are bounded', serverIndex.includes("header('Cache-Control: public, max-age=30, stale-while-revalidate=300')") && serverIndex.includes('ResponseCache::get') && serverIndex.includes('LIMIT 100'));
t('Static assets use immutable versioned caching and PWA cache-first handling', htaccess.includes('max-age=31536000, immutable') && htaccess.includes('RewriteRule ^assets/v[0-9]+/(.+)$ assets/$1') && htaccess.includes('no-cache, no-store, must-revalidate') && serviceWorker.includes("const CACHE_NAME = 'lobey-os-shell-v132'") && serviceWorker.includes("url.searchParams.has('v')"));
t('Service Worker excludes authenticated APIs and clears API cache on logout', serviceWorker.includes('PUBLIC_API_PATHS') && serviceWorker.includes('CLEAR_API_CACHE') && read('public/assets/js/ui/presence.js').includes('CLEAR_API_CACHE'));
t('App entrypoint lazy-loads heavy feature modules via dynamic import()', app.includes("import('./modules/superadmin.js')") && app.includes("import('./modules/workflow-studio.js')") && app.includes("import('./modules/bursary.js')") && app.includes("updateViaCache: 'none'"));
t('Shared response cache supports Redis and local fallback', responseCache.includes('class ResponseCache') && responseCache.includes('class_exists(\'Redis\')') && responseCache.includes('/storage/cache/'));
t('Production PDO configuration supports persistent connections', /PDO::ATTR_PERSISTENT\s*=>/.test(serverIndex) && read('.env.production.example').includes('DB_PERSISTENT=true'));

t('Superadmin impersonation supports audit and full-control modes', sa.includes('id="drawer-impersonate-readonly-btn"') && sa.includes('id="drawer-impersonate-full-btn"') && sa.includes("control_mode: controlMode") && sa.includes("control_mode === 'full_control'"));
t('Superadmin full-control sessions reach the backend with an explicit control mode', serverIndex.includes("(string)($body['control_mode'] ?? 'read_only')") && saService.includes("'control_mode'") && saExec !== '');
t('Impersonated JWT resolves as a tenant actor for configuration permissions', read('src/Core/RbacGuard.php').includes("($claims['role'] ?? '') === 'support_auditor'") && read('src/Core/PermissionGuard.php').includes("$controlMode === 'full_control'"));
t('Office navigation uses short morph transitions with reduced-motion fallback', sa.includes('document.startViewTransition(update)') && appCss.includes('@keyframes lobey-view-morph-out') && appCss.includes('prefers-reduced-motion'));

console.log(`\nResults: ${pass}/${pass + fail} passed.`);
process.exit(fail ? 1 : 0);
