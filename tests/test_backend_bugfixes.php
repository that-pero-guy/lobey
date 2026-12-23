<?php
declare(strict_types=1);

/**
 * Regression verification for backend security & logic fixes.
 */

require_once dirname(__DIR__) . '/src/Core/Autoloader.php';
\Lobey\Core\Autoloader::register();
\Lobey\Core\Env::load(dirname(__DIR__) . '/.env');

use Lobey\Core\Env;
use Lobey\Core\MaintenanceEngine;
use Lobey\Core\RateLimiter;
use Lobey\Database\Phase8Migrator;
use Lobey\Database\Phase12Migrator;
use Lobey\Database\Phase14Migrator;
use Lobey\Database\TenantDB;
use Lobey\Modules\Academics\ReportCardRenderer;
use Lobey\Modules\Bursary\WebhookHandler;
use Lobey\Modules\Migration\AiConfigExecutor;
use Lobey\Modules\Superadmin\SuperadminService;
use Lobey\Modules\Superadmin\WorkflowExecutionEngine;
use Lobey\Modules\Workflows\WorkflowEngine;

echo "=======================================================================\n";
echo "  LOBEY OS - BACKEND BUGFIXES & HARDENING REGRESSION SUITE\n";
echo "=======================================================================\n\n";

$pdo = new PDO(
    'mysql:host=' . Env::get('DB_HOST', '127.0.0.1') . ';dbname=' . Env::get('DB_NAME', 'lobey_os') . ';charset=utf8mb4',
    Env::get('DB_USER', 'root'),
    Env::get('DB_PASS', ''),
    [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]
);

Phase8Migrator::ensure($pdo);
Phase12Migrator::ensure($pdo);
Phase14Migrator::ensure($pdo);

$masterKey = Env::get('APP_MASTER_KEY', 'default-test-master-key-32-bytes!!');
if (strlen($masterKey) < 32) {
    $masterKey = str_pad($masterKey, 32, '0');
}

$passed = 0;
$failed = 0;

function bfAssert(bool $cond, string $label, string $details = ''): void {
    global $passed, $failed;
    if ($cond) {
        $passed++;
        echo " [PASS] {$label}\n";
    } else {
        $failed++;
        echo " [FAIL] {$label}" . ($details !== '' ? " ({$details})" : '') . "\n";
    }
}

// ---------------------------------------------------------------------------
// 1. MaintenanceEngine prunes stale rate_limits using `ts` column (not `reset_at`)
// ---------------------------------------------------------------------------
$staleKey = 'test_stale_' . bin2hex(random_bytes(4));
$pdo->prepare("INSERT INTO rate_limits (`key`, ts) VALUES (:k, :t)")
    ->execute([':k' => $staleKey, ':t' => time() - 100000]);
$maint = new MaintenanceEngine($pdo, sys_get_temp_dir());
$maintRes = $maint->pruneStaleSessionsAndTokens(30);
bfAssert(($maintRes['api_rate_limits_pruned'] ?? 0) >= 1, 'MaintenanceEngine prunes stale rate_limits rows via ts column');
$chkStale = $pdo->prepare("SELECT COUNT(*) FROM rate_limits WHERE `key` = :k");
$chkStale->execute([':k' => $staleKey]);
bfAssert((int)$chkStale->fetchColumn() === 0, 'Stale rate_limits row was deleted by MaintenanceEngine');

// ---------------------------------------------------------------------------
// 2. RateLimiter::enforce does not persist rejected rows & surfaces 429 cleanly
// ---------------------------------------------------------------------------
$rlKey = 'test_rl_' . bin2hex(random_bytes(4));
$limiter = new RateLimiter($pdo);
$limiter->enforce($rlKey, 1, 60);
$threw429 = false;
try {
    $limiter->enforce($rlKey, 1, 60);
} catch (RuntimeException $e) {
    $threw429 = ($e->getCode() === 429);
}
bfAssert($threw429, 'RateLimiter::enforce blocks 2nd request when max=1 with HTTP 429');
$rlCountStmt = $pdo->prepare("SELECT COUNT(*) FROM rate_limits WHERE `key` = :k");
$rlCountStmt->execute([':k' => $rlKey]);
bfAssert((int)$rlCountStmt->fetchColumn() === 1, 'RateLimiter::enforce keeps exact max row count without bloating on rejection');
$pdo->prepare("DELETE FROM rate_limits WHERE `key` = :k")->execute([':k' => $rlKey]);

// ---------------------------------------------------------------------------
// 3. WorkflowExecutionEngine: tenants query, platform_audit_logs insert, SSRF guard
// ---------------------------------------------------------------------------
$wfExec = new WorkflowExecutionEngine($pdo, $masterKey);
$wfAppId = WorkflowEngine::uuidv4();
$wfRow = [
    'id'         => $wfAppId,
    'name'       => 'Bugfix Regression Flow',
    'nodes_json' => [
        ['id' => 'n1', 'type' => 'manual_trigger', 'category' => 'trigger', 'label' => 'Start', 'config' => []],
        ['id' => 'n2', 'type' => 'db_query', 'category' => 'action', 'label' => 'List Tenants', 'config' => ['table' => 'tenants']],
        ['id' => 'n3', 'type' => 'db_action', 'category' => 'action', 'label' => 'Audit', 'config' => ['action' => 'create_audit_log', 'event' => 'bugfix_wf_audit', 'notes' => 'Regression check']],
    ],
    'edges_json' => [
        ['id' => 'e1', 'from_node' => 'n1', 'from_port' => 'out', 'to_node' => 'n2', 'to_port' => 'in'],
        ['id' => 'e2', 'from_node' => 'n2', 'from_port' => 'out', 'to_node' => 'n3', 'to_port' => 'in'],
    ],
];
$wfRun = $wfExec->execute($wfRow, [], 'manual', 'test-admin');
bfAssert(($wfRun['status'] ?? '') === 'success', 'WorkflowExecutionEngine db_query(tenants) + audit_log_record succeeds');
$dbRows = $wfRun['node_results']['n2']['output']['rows'] ?? [];
bfAssert(is_array($dbRows) && (empty($dbRows) || array_key_exists('school_name', $dbRows[0])), 'db_query(tenants) returns valid school_name column');
$audCheck = $pdo->prepare("SELECT id, admin_email, summary FROM platform_audit_logs WHERE action = 'bugfix_wf_audit' ORDER BY created_at DESC LIMIT 1");
$audCheck->execute();
$audRow = $audCheck->fetch();
bfAssert($audRow !== false && ($audRow['admin_email'] ?? '') === 'workflow_engine@lobey.local', 'audit_log_record writes valid row into platform_audit_logs');
$pdo->prepare("DELETE FROM platform_audit_logs WHERE action = 'bugfix_wf_audit'")->execute();
$pdo->prepare("DELETE FROM platform_workflow_runs WHERE app_id = :aid")->execute([':aid' => $wfAppId]);

// SSRF test on http_request node
$ssrfRow = [
    'id'         => WorkflowEngine::uuidv4(),
    'name'       => 'SSRF Guard Check',
    'nodes_json' => [
        ['id' => 's1', 'type' => 'manual_trigger', 'category' => 'trigger', 'label' => 'Start', 'config' => []],
        ['id' => 's2', 'type' => 'http_request', 'category' => 'action', 'label' => 'Local Metadata', 'config' => ['method' => 'GET', 'url' => 'http://169.254.169.254/latest/meta-data/']],
    ],
    'edges_json' => [
        ['id' => 'se1', 'from_node' => 's1', 'from_port' => 'out', 'to_node' => 's2', 'to_port' => 'in'],
    ],
];
$ssrfRun = $wfExec->execute($ssrfRow, [], 'manual', 'test-admin');
bfAssert(
    ($ssrfRun['status'] ?? '') === 'failed' && str_contains((string)($ssrfRun['error'] ?? ''), 'SSRF guard'),
    'WorkflowExecutionEngine blocks private/link-local SSRF HTTP targets',
    json_encode($ssrfRun) ?: ''
);
$pdo->prepare("DELETE FROM platform_workflow_runs WHERE app_id = :aid")->execute([':aid' => $ssrfRow['id']]);

// ---------------------------------------------------------------------------
// 4. WebhookHandler rejects unsigned LBY-TOK-* webhooks even in Paystack test mode
// ---------------------------------------------------------------------------
$wh = new WebhookHandler($pdo, $masterKey);
$fakePayload = json_encode([
    'event' => 'charge.success',
    'data'  => [
        'reference' => 'LBY-TOK-' . strtoupper(bin2hex(random_bytes(4))),
        'amount'    => 800000,
        'metadata'  => ['type' => 'token_purchase', 'tokens' => 2000],
    ],
]);
$whBlocked = false;
try {
    $wh->handlePaystack($fakePayload, '');
} catch (RuntimeException $e) {
    $whBlocked = in_array((int)$e->getCode(), [400, 401], true);
}
bfAssert($whBlocked, 'WebhookHandler rejects unsigned token purchase webhook even in test mode');

// ---------------------------------------------------------------------------
// 5. AiConfigExecutor uses permissions_matrix (denies Bursar on academic config)
// ---------------------------------------------------------------------------
$tid = '00000000-0000-4000-8000-000000000777';
$nowMs = (int)round(microtime(true) * 1000);
$pdo->prepare("
    INSERT INTO tenants (id, subdomain, school_name, curriculum_preset_id, plan_slug, verification_status, updated_at)
    VALUES (:id, 'bugfix-acad-test', 'Bugfix Regression School', 'curr-ng-nerdc-01', 'enterprise', 'verified', :now)
    ON DUPLICATE KEY UPDATE school_name = VALUES(school_name)
")->execute([':id' => $tid, ':now' => $nowMs]);

$tenantDb = new TenantDB($pdo, $tid);
$bursarActor = ['id' => 'bursar-test', 'role' => 'bursar', 'email' => 'bursar@bugfix.test', 'tenant_id' => $tid];
$executor = new AiConfigExecutor($tenantDb, $masterKey);
$planId = WorkflowEngine::uuidv4();
$pdo->prepare("
    INSERT INTO ai_config_runs (id, tenant_id, requested_by, prompt_text, provider, planned_actions_json, status, updated_at)
    VALUES (:id, :tid, :req, 'Set grading', 'deterministic', :actions, 'planned', :now)
")->execute([
    ':id'      => $planId,
    ':tid'     => $tid,
    ':req'     => 'bursar-test',
    ':actions' => json_encode([['type' => 'configure_assessment_weights', 'params' => ['columns' => [['key' => 'exam', 'label' => 'Exam', 'max' => 100]]]]]),
    ':now'     => $nowMs,
]);
$bursarDenied = false;
try {
    $applyRes = $executor->applyPlan($planId, null, $bursarActor);
    $bursarDenied = empty($applyRes['applied_count']);
} catch (RuntimeException $e) {
    $bursarDenied = ($e->getCode() === 403 || str_contains(strtolower($e->getMessage()), 'permission') || str_contains(strtolower($e->getMessage()), 'denied'));
}
bfAssert($bursarDenied, 'AiConfigExecutor reads permissions_matrix and denies Bursar configure_assessment_weights');
$pdo->prepare("DELETE FROM ai_config_runs WHERE id = :id")->execute([':id' => $planId]);

// ---------------------------------------------------------------------------
// 6. ReportCardRenderer escapes academicYear, termLabel, and classLabel
// ---------------------------------------------------------------------------
$armId = WorkflowEngine::uuidv4();
$stuId = WorkflowEngine::uuidv4();
$pdo->prepare("INSERT INTO class_arms (id, tenant_id, stage_name, level_name, arm_label, updated_at) VALUES (:id, :tid, 'Secondary', '<script>alert(1)</script>', 'A', :now)")
    ->execute([':id' => $armId, ':tid' => $tid, ':now' => $nowMs]);
$pdo->prepare("INSERT INTO students (id, tenant_id, admission_no, first_name, last_name, class_arm_id, updated_at) VALUES (:id, :tid, 'BF/001', 'Ada', 'Okafor', :arm, :now)")
    ->execute([':id' => $stuId, ':tid' => $tid, ':arm' => $armId, ':now' => $nowMs]);

$renderer = new ReportCardRenderer($tenantDb, ['id' => $tid, 'school_name' => 'Bugfix School', 'curriculum_preset_id' => 'curr-ng-nerdc-01']);
$html = $renderer->renderHtml('single', $armId, '2026/<img src=x>', 'First"<script>', $stuId);
bfAssert(
    !str_contains($html, '<script>alert(1)</script>') && !str_contains($html, '<img src=x>'),
    'ReportCardRenderer HTML-escapes classLabel, academicYear, and termLabel'
);

// ---------------------------------------------------------------------------
// 7. SuperadminService::resetOwnerCredentials preserves unrelated auth_rate_limits
// ---------------------------------------------------------------------------
$otherHash = hash('sha256', 'other-tenant-lockout');
$pdo->prepare("
    INSERT INTO auth_rate_limits (key_hash, scope, attempts, window_start_ms, locked_until_ms, updated_at_ms)
    VALUES (:kh, 'auth_login', 5, :now, :locked, :now)
    ON DUPLICATE KEY UPDATE locked_until_ms = VALUES(locked_until_ms)
")->execute([':kh' => $otherHash, ':now' => $nowMs, ':locked' => $nowMs + 600000]);

$ownerId = WorkflowEngine::uuidv4();
$pdo->prepare("
    INSERT INTO users (id, tenant_id, full_name, email, role, password_hash, is_active, updated_at)
    VALUES (:id, :tid, 'Owner Test', 'owner@bugfix.test', 'school_owner', :pw, 1, :now)
")->execute([':id' => $ownerId, ':tid' => $tid, ':pw' => password_hash('Secret123!', PASSWORD_BCRYPT), ':now' => $nowMs]);

$sa = new SuperadminService($pdo, $masterKey);
$sa->resetOwnerCredentials(['id' => 'adm-1', 'email' => 'qa@lobey.local'], $tid, '', '', true);
$otherLockCheck = $pdo->prepare("SELECT COUNT(*) FROM auth_rate_limits WHERE key_hash = :kh");
$otherLockCheck->execute([':kh' => $otherHash]);
bfAssert((int)$otherLockCheck->fetchColumn() === 1, 'SuperadminService::resetOwnerCredentials preserves active auth lockouts of unrelated tenants');

// ---------------------------------------------------------------------------
// 8. Front controller HTTP endpoint hardening checks (ephemeral php -S)
// ---------------------------------------------------------------------------
$studentUserId = WorkflowEngine::uuidv4();
$otherStuId = WorkflowEngine::uuidv4();
$pdo->prepare("INSERT INTO students (id, tenant_id, admission_no, first_name, last_name, class_arm_id, updated_at) VALUES (:id, :tid, 'BF/002', 'Bola', 'Seyi', :arm, :now)")
    ->execute([':id' => $otherStuId, ':tid' => $tid, ':arm' => $armId, ':now' => $nowMs]);
$pdo->prepare("
    INSERT INTO users (id, tenant_id, full_name, email, role, staff_or_student_code, password_hash, permissions_json, is_active, updated_at)
    VALUES (:id, :tid, 'Ada Okafor', 'ada@bugfix.test', 'student', 'BF/001', :pw, :perms, 1, :now)
")->execute([
    ':id'    => $studentUserId,
    ':tid'   => $tid,
    ':pw'    => password_hash('Secret123!', PASSWORD_BCRYPT),
    ':perms' => json_encode(['linked_student_ids' => [$stuId]]),
    ':now'   => $nowMs,
]);
$studentJwt = \Lobey\Core\JwtStateless::issue([
    'sub'                     => $studentUserId,
    'user_id'                 => $studentUserId,
    'tenant_id'               => $tid,
    'role'                    => 'student',
    'scope'                   => 'tenant',
], $masterKey);

$port = random_int(28100, 28900);
$docRoot = dirname(__DIR__) . DIRECTORY_SEPARATOR . 'public';
$router = $docRoot . DIRECTORY_SEPARATOR . 'index.php';
$nullDev = PHP_OS_FAMILY === 'Windows' ? 'NUL' : '/dev/null';
$proc = @proc_open(
    'php -S 127.0.0.1:' . $port . ' -t ' . escapeshellarg($docRoot) . ' ' . escapeshellarg($router),
    [0 => ['file', $nullDev, 'r'], 1 => ['file', $nullDev, 'w'], 2 => ['file', $nullDev, 'w']],
    $pipes,
    null,
    null,
    ['bypass_shell' => true]
);
if (is_resource($proc)) {
    usleep(350000);
    $httpCall = static function (string $method, string $path, array $headers = [], ?string $body = null) use ($port): int {
        $hdrs = array_merge(["Host: bugfix-acad-test.lobey.local", "Connection: close"], $headers);
        if ($body !== null) {
            $hdrs[] = 'Content-Type: application/json';
        }
        $ctx = stream_context_create([
            'http' => [
                'method'        => $method,
                'header'        => implode("\r\n", $hdrs) . "\r\n",
                'content'       => $body ?? '',
                'ignore_errors' => true,
                'timeout'       => 15,
            ],
        ]);
        @file_get_contents("http://127.0.0.1:{$port}{$path}", false, $ctx);
        $statusLine = $http_response_header[0] ?? 'HTTP/1.1 000';
        preg_match('/\s(\d{3})\s/', $statusLine, $m);
        return (int)($m[1] ?? 0);
    };

    try {
        $c1 = $httpCall('POST', '/api/v1/controls/subject-enrollments/save', [], json_encode(['actor_role' => 'school_owner', 'student_id' => $stuId]));
        bfAssert($c1 === 401, 'HTTP POST /api/v1/controls/subject-enrollments/save rejects unauthenticated actor_role spoofing (401)', "got {$c1}");

        $c2 = $httpCall('POST', '/api/v1/controls/subject-enrollments/save', ["Authorization: Bearer {$studentJwt}"], json_encode(['student_id' => $otherStuId, 'subject_ids' => []]));
        bfAssert($c2 === 403, 'HTTP POST /api/v1/controls/subject-enrollments/save blocks cross-student IDOR (403)', "got {$c2}");

        $c3 = $httpCall('GET', "/api/v1/report-cards/print?mode=single&class_arm_id={$armId}&student_id={$otherStuId}", ["Authorization: Bearer {$studentJwt}"]);
        bfAssert($c3 === 403, 'HTTP GET /api/v1/report-cards/print blocks student viewing another student report card (403)', "got {$c3}");

        $c4 = $httpCall('POST', '/api/v1/curriculum/override', [], json_encode(['columns' => [['label' => 'Exam', 'max' => 100]]]));
        bfAssert($c4 === 401, 'HTTP POST /api/v1/curriculum/override rejects unauthenticated caller (401)', "got {$c4}");

        $c5 = $httpCall('POST', '/api/v1/terminals/revoke', [], json_encode(['terminal_id' => 'term-1']));
        bfAssert($c5 === 401, 'HTTP POST /api/v1/terminals/revoke rejects unauthenticated caller (401)', "got {$c5}");

        $c6 = $httpCall('POST', '/api/v1/workflows/save', ["Authorization: Bearer {$studentJwt}"], json_encode(['name' => 'x']));
        bfAssert($c6 === 403, 'HTTP POST /api/v1/workflows/save blocks student caller (403)', "got {$c6}");

        $c7 = $httpCall('POST', '/api/v1/ai/chat', ["Authorization: Bearer {$studentJwt}"], json_encode(['message' => 'hi']));
        bfAssert($c7 === 403, 'HTTP POST /api/v1/ai/chat blocks student caller from consuming tenant AI tokens (403)', "got {$c7}");

        $c8 = $httpCall('POST', '/api/v1/tokens/deduct', ["Authorization: Bearer {$studentJwt}"], json_encode(['tokens' => 10, 'action_slug' => 'test']));
        bfAssert($c8 === 403, 'HTTP POST /api/v1/tokens/deduct blocks student caller (403)', "got {$c8}");
    } finally {
        if (PHP_OS_FAMILY === 'Windows') {
            $status = @proc_get_status($proc);
            if (!empty($status['pid'])) {
                @exec('taskkill /F /T /PID ' . (int)$status['pid'] . ' 2>NUL');
            }
        }
        @proc_terminate($proc);
        @proc_close($proc);
    }
}

// Cleanup all fixtures
$pdo->prepare("DELETE FROM auth_rate_limits WHERE key_hash = :kh")->execute([':kh' => $otherHash]);
$pdo->prepare("DELETE FROM students WHERE tenant_id = :tid")->execute([':tid' => $tid]);
$pdo->prepare("DELETE FROM class_arms WHERE tenant_id = :tid")->execute([':tid' => $tid]);
$pdo->prepare("DELETE FROM users WHERE tenant_id = :tid")->execute([':tid' => $tid]);
$pdo->prepare("DELETE FROM platform_audit_logs WHERE target_id = :tid")->execute([':tid' => $tid]);
$pdo->prepare("DELETE FROM tenants WHERE id = :tid")->execute([':tid' => $tid]);

echo "\n=======================================================================\n";
echo "  SUMMARY: {$passed} Passed, {$failed} Failed\n";
echo "=======================================================================\n";
if ($failed > 0) {
    exit(1);
}
