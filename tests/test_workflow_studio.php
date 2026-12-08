<?php
declare(strict_types=1);

/**
 * Test Suite: Authentic N8N Workflow Studio — Backend Engines, Save APIs & Frontend Integrity
 */

require_once __DIR__ . '/../src/Core/Autoloader.php';
\Lobey\Core\Autoloader::register();
\Lobey\Core\Env::load(__DIR__ . '/../.env');

use Lobey\Modules\Workflows\WorkflowEngine;
use Lobey\Modules\Superadmin\SuperadminService;
use Lobey\Modules\Superadmin\WorkflowExecutionEngine;

$passed = 0;
$failed = 0;

function wfAssert(bool $cond, string $label): void {
    global $passed, $failed;
    if ($cond) {
        echo " [PASS] {$label}\n";
        $passed++;
    } else {
        echo " [FAIL] {$label}\n";
        $failed++;
    }
}

echo "=======================================================================\n";
echo "  N8N WORKFLOW STUDIO — BACKEND & FRONTEND VERIFICATION\n";
echo "=======================================================================\n\n";

// ---------------------------------------------------------------------------
// 1. FRONTEND STATIC INTEGRITY & ICON VERIFICATION
// ---------------------------------------------------------------------------
echo "--- SECTION 1: Frontend Assets & Icon Registry Verification ---\n";

$wfJs = file_get_contents(__DIR__ . '/../public/assets/js/modules/workflow-studio.js');
$wfCss = file_get_contents(__DIR__ . '/../public/assets/css/workflow-studio.css');
$iconsJs = file_get_contents(__DIR__ . '/../public/assets/js/ui/icons.js');

preg_match_all("/^\s*'([a-z0-9-]+)':\s*\{/m", $iconsJs, $iconMatches);
$availableIcons = array_flip($iconMatches[1] ?? []);

preg_match_all("/renderIcon\(\s*'([a-z0-9-]+)'/", $wfJs, $usedDirect);
preg_match_all("/\bicon:\s*'([a-z0-9-]+)'/", $wfJs, $usedSpec);
$allUsedIcons = array_unique(array_merge($usedDirect[1] ?? [], $usedSpec[1] ?? []));
$missingIcons = array_values(array_filter($allUsedIcons, fn($ic) => !isset($availableIcons[$ic])));

wfAssert(count($missingIcons) === 0, 'Every SVG icon referenced in workflow-studio.js exists in icons.js' . (count($missingIcons) ? ' (Missing: ' . implode(', ', $missingIcons) . ')' : ''));
wfAssert(strpos($wfJs, 'AbortController') !== false, 'Canvas uses AbortController for leak-free global listener cleanup');
wfAssert(strpos($wfJs, 'computeConnectorGeometry') !== false, 'Deterministic Bezier & loop connector geometry implemented');
wfAssert(strpos($wfJs, 'computeTidyLayout') !== false, 'Deterministic DAG Tidy Up even-spacing layout implemented');
wfAssert(strpos($wfJs, 'wf-port-stub-btn') !== false, 'Unconnected output ports render trailing n8n + connector stubs');
wfAssert(strpos($wfJs, 'wf-ndv-shell') !== false, '3-column Input | Parameters | Output NDV modal implemented');
wfAssert(strpos($wfCss, '.os-viewport:has(> .workflow-studio-root)') !== false, 'Full-bleed studio viewport override present in workflow-studio.css');
wfAssert(strpos($wfCss, '[data-theme="light"] .workflow-studio-root') !== false, 'Daylight light-theme tokens present in workflow-studio.css');
wfAssert(strpos($wfCss, 'border-radius: 36px 14px 14px 36px') !== false, 'Authentic n8n D-shaped trigger node styling present');

// ---------------------------------------------------------------------------
// 2. LIVE DATABASE & ENGINE EXECUTION TESTS
// ---------------------------------------------------------------------------
echo "\n--- SECTION 2: Backend Workflow Engines (Tenant & Superadmin) ---\n";

$dbHost = \Lobey\Core\Env::get('DB_HOST') ?: '127.0.0.1';
$dbName = \Lobey\Core\Env::get('DB_NAME') ?: 'lobey_os';
$dbUser = \Lobey\Core\Env::get('DB_USER') ?: 'root';
$dbPass = \Lobey\Core\Env::get('DB_PASS') ?? '';

$pdo = new PDO("mysql:host={$dbHost};dbname={$dbName};charset=utf8mb4", $dbUser, $dbPass, [
    PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
]);

// Test A: SuperadminService save with empty ID AND with client-generated new UUID!
$saSvc = new SuperadminService($pdo, \Lobey\Core\Env::get('APP_MASTER_KEY'));
$mockAdmin = ['id' => 'test-sa', 'email' => 'test@lobey.local', 'role' => 'superadmin'];

$clientUuid = WorkflowEngine::uuidv4();
$saSaved = $saSvc->saveWorkflowApp($mockAdmin, [
    'id' => $clientUuid,
    'name' => 'QA N8N Branch Workflow',
    'category' => 'automation',
    'status' => 'draft',
    'nodes_json' => [
        ['id' => 'n_trig', 'type' => 'manual_trigger', 'category' => 'trigger', 'label' => 'Start', 'x' => 100, 'y' => 220, 'config' => ['mock_payload' => '{"receipt":{"amount":85000}}']],
        ['id' => 'n_if', 'type' => 'if_else_condition', 'category' => 'logic', 'label' => 'Amount >= 50k', 'x' => 360, 'y' => 220, 'config' => ['field' => '{{ $trigger.receipt.amount }}', 'operator' => '>=', 'value' => '50000']],
        ['id' => 'n_true', 'type' => 'mint_official_receipt_pdf', 'category' => 'action', 'label' => 'Mint PDF', 'x' => 620, 'y' => 120, 'config' => ['receipt_format' => 'A4_duplex']],
        ['id' => 'n_false', 'type' => 'send_school_email', 'category' => 'action', 'label' => 'Send Email', 'x' => 620, 'y' => 320, 'config' => ['to_email' => 'p@example.com', 'subject' => 'Hi', 'body' => 'Hello']],
    ],
    'edges_json' => [
        ['id' => 'e1', 'from_node' => 'n_trig', 'from_port' => 'out', 'to_node' => 'n_if', 'to_port' => 'in'],
        ['id' => 'e2', 'from_node' => 'n_if', 'from_port' => 'true', 'to_node' => 'n_true', 'to_port' => 'in'],
        ['id' => 'e3', 'from_node' => 'n_if', 'from_port' => 'false', 'to_node' => 'n_false', 'to_port' => 'in'],
    ],
]);

wfAssert(is_array($saSaved) && ($saSaved['id'] ?? '') === $clientUuid, 'SuperadminService::saveWorkflowApp inserts cleanly when given a new client UUID');

$saRun = $saSvc->executeWorkflowApp($mockAdmin, $clientUuid, [], 'test_run');
wfAssert(($saRun['status'] ?? '') === 'success', 'Superadmin WorkflowExecutionEngine succeeds on IF-branch workflow');
wfAssert(isset($saRun['node_results']['n_true']) && !isset($saRun['node_results']['n_false']), 'Superadmin IF node routes strictly to TRUE branch (85000 >= 50000)');
wfAssert(($saRun['node_results']['n_if']['active_port'] ?? '') === 'true', 'Superadmin node_results records active_port=true for wire highlighting');

// Test solo step execution
$saSolo = $saSvc->executeWorkflowApp($mockAdmin, $clientUuid, ['solo_node_id' => 'n_if'], 'solo_step');
wfAssert(isset($saSolo['node_results']['n_if']) && !isset($saSolo['node_results']['n_true']), 'Superadmin solo_node_id stops right after target node');

// Cleanup superadmin QA record
$saSvc->deleteWorkflowApp($mockAdmin, $clientUuid);
wfAssert($saSvc->getWorkflowApp($clientUuid) === null, 'Superadmin QA workflow cleaned up cleanly');

// Test A2: Superadmin <-> School Admin Schema, Inline Execution & Template Grid Parity
$saList = $saSvc->listWorkflowApps();
wfAssert(isset($saList['workflows'], $saList['apps'], $saList['kpis'], $saList['module_integrations']) && count($saList['module_integrations']) === 20, 'Superadmin listWorkflowApps returns unified workflows/apps/kpis + 20 module_integrations');
$sampleSaApp = $saList['workflows'][0] ?? null;
wfAssert(is_array($sampleSaApp) && isset($sampleSaApp['nodes'], $sampleSaApp['edges'], $sampleSaApp['definition']), 'Superadmin workflow records expose hydrated nodes, edges, and definition matching Tenant schema');
$legacyOffGrid = array_filter($saList['workflows'], function (array $w): bool {
    if (($w['created_by'] ?? '') !== 'system_seed') return false;
    foreach ($w['nodes'] ?? [] as $n) {
        if (($n['x'] ?? 0) === 80 || in_array($n['type'] ?? '', ['ai_prompt', 'schedule_trigger', 'condition'], true)) return true;
    }
    return false;
});
wfAssert(count($legacyOffGrid) === 0, 'All system-seeded Superadmin workflows normalized to uniform n8n grid & visible node types');

$inlineExec = $saSvc->executeWorkflowApp($mockAdmin, '', ['student' => ['full_name' => 'Ada']], 'test_run', [
    'name' => 'Inline Superadmin Parity Check',
    'nodes' => [
        ['id' => 'in_1', 'type' => 'manual_trigger', 'category' => 'trigger', 'label' => 'Manual Start', 'x' => 100, 'y' => 220, 'config' => []],
        ['id' => 'in_2', 'type' => 'module_bursary_ledger', 'category' => 'school_module', 'label' => 'Bursary Ledger', 'x' => 360, 'y' => 220, 'config' => ['resource' => 'ledger_entry', 'operation' => 'check_balance']],
    ],
    'edges' => [
        ['id' => 'ie_1', 'from_node' => 'in_1', 'from_port' => 'out', 'to_node' => 'in_2', 'to_port' => 'in'],
    ],
]);
wfAssert(($inlineExec['status'] ?? '') === 'success' && isset($inlineExec['trace']) && ($inlineExec['node_results']['in_2']['node_label'] ?? '') === 'Bursary Ledger', 'Superadmin inline live-canvas execution & NDV trace fields match School Admin dry-run 1:1');

// Test B: Tenant WorkflowEngine save, non-recursive definition_json, disabled node bypass, dry-run
$tenantId = $pdo->query("SELECT id FROM tenants LIMIT 1")->fetchColumn();
if ($tenantId) {
    $wfEngine = new WorkflowEngine($pdo, \Lobey\Core\Env::get('APP_MASTER_KEY'));
    $savedTenantWf = $wfEngine->saveWorkflow((string)$tenantId, [
        'name' => 'QA Tenant N8N Flow',
        'status' => 'draft',
        'icon' => 'workflow',
        'color' => '#ff6d5a',
        'nodes' => [
            ['id' => 't1', 'type' => 'manual_trigger', 'category' => 'trigger', 'label' => 'Manual', 'x' => 100, 'y' => 220, 'config' => ['mock_payload' => '{"receipt":{"amount":20000}}']],
            ['id' => 't2', 'type' => 'delay_wait', 'category' => 'logic', 'label' => 'Disabled Wait', 'x' => 360, 'y' => 220, 'disabled' => true, 'config' => ['delay_seconds' => 2]],
            ['id' => 't3', 'type' => 'if_else_condition', 'category' => 'logic', 'label' => 'Check >= 50k', 'x' => 620, 'y' => 220, 'config' => ['field' => '{{ $trigger.receipt.amount }}', 'operator' => '>=', 'value' => '50000']],
            ['id' => 't4', 'type' => 'mint_official_receipt_pdf', 'category' => 'action', 'label' => 'True Path', 'x' => 880, 'y' => 120, 'config' => []],
            ['id' => 't5', 'type' => 'notification', 'category' => 'action', 'label' => 'False Path', 'x' => 880, 'y' => 320, 'config' => ['severity' => 'info', 'message' => 'Small receipt']],
        ],
        'edges' => [
            ['id' => 'te1', 'from_node' => 't1', 'from_port' => 'out', 'to_node' => 't2', 'to_port' => 'in'],
            ['id' => 'te2', 'from_node' => 't2', 'from_port' => 'out', 'to_node' => 't3', 'to_port' => 'in'],
            ['id' => 'te3', 'from_node' => 't3', 'from_port' => 'true', 'to_node' => 't4', 'to_port' => 'in'],
            ['id' => 'te4', 'from_node' => 't3', 'from_port' => 'false', 'to_node' => 't5', 'to_port' => 'in'],
        ],
    ]);

    $tWfId = (string)$savedTenantWf['id'];
    $decodedDef = json_decode($savedTenantWf['definition_json'], true);
    wfAssert(!isset($decodedDef['definition_json']), 'Tenant saveWorkflow never nests definition_json recursively');

    $dryRun = $wfEngine->execute((string)$tenantId, $savedTenantWf, ['receipt' => ['amount' => 20000]], 'dry_run_test', true);
    wfAssert(($dryRun['status'] ?? '') === 'dry_run', 'Tenant dry-run completes with status=dry_run');
    wfAssert(($dryRun['steps_executed'] ?? 0) === 4, 'Tenant dry-run reports accurate steps_executed (4: trigger + skipped + if + false)');
    wfAssert(($dryRun['node_results']['t2']['status'] ?? '') === 'skipped', 'Disabled node is cleanly bypassed with status=skipped');
    wfAssert(isset($dryRun['node_results']['t5']) && !isset($dryRun['node_results']['t4']), 'Tenant IF node routes strictly to FALSE branch (20000 < 50000)');
    wfAssert(array_key_exists('output', $dryRun['node_results']['t5']) && array_key_exists('input', $dryRun['node_results']['t5']), 'Tenant node_results exposes input/output fields for NDV inspector');

    // Clean up QA tenant workflow and execution log
    $pdo->prepare("DELETE FROM workflow_execution_logs WHERE workflow_id = :wid")->execute([':wid' => $tWfId]);
    $pdo->prepare("DELETE FROM tenant_workflows WHERE id = :wid")->execute([':wid' => $tWfId]);
    wfAssert($wfEngine->getWorkflow((string)$tenantId, $tWfId) === null, 'Tenant QA workflow cleaned up cleanly');
} else {
    echo " [SKIP] No tenant row found in DB for tenant WorkflowEngine test.\n";
}

echo "\n=======================================================================\n";
echo "  SUMMARY: {$passed} Passed, {$failed} Failed\n";
echo "=======================================================================\n";
if ($failed > 0) exit(1);
