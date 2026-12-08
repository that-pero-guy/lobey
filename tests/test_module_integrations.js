// Static regression checks for school-module → Workflow Studio integrations.
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const ws = read('public/assets/js/modules/workflow-studio.js');
const app = read('public/assets/js/app.js');
const sa = read('public/assets/js/modules/superadmin.js');
const icons = read('public/assets/js/ui/icons.js');
const migrator = read('src/Database/Phase14Migrator.php');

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
t('Tenant bridge with ?native=1 fallback', app.includes("urlParams.get('native') !== '1'"));
for (const fn of ['renderBursaryModule', 'renderCbtApp', 'renderReportCardsApp', 'mountDirectoryView', 'mountCheckoutView']) {
    t(`Standalone renderer retained: ${fn}`, app.includes(`${fn}(`));
}

// Superadmin <-> School Admin Workflow Studio Parity checks
const skeletons = read('public/assets/js/ui/skeletons.js');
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

console.log(`\nResults: ${pass}/${pass + fail} passed.`);
process.exit(fail ? 1 : 0);
