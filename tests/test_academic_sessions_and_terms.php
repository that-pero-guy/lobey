<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/src/Core/Autoloader.php';
\Lobey\Core\Autoloader::register();
\Lobey\Core\Env::load(dirname(__DIR__) . '/.env');

use Lobey\Database\TenantDB;
use Lobey\Modules\Settings\TenantConfigService;

$pdo = new PDO(
    'mysql:host=' . \Lobey\Core\Env::get('DB_HOST', '127.0.0.1') . ';dbname=' . \Lobey\Core\Env::get('DB_NAME', 'lobey_os'),
    \Lobey\Core\Env::get('DB_USER', 'root'),
    \Lobey\Core\Env::get('DB_PASS', ''),
    [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]
);
$passed = 0;
$failed = 0;

function assertTest(bool $condition, string $msg): void {
    global $passed, $failed;
    if ($condition) {
        echo " [PASS] {$msg}\n";
        $passed++;
    } else {
        echo " [FAIL] {$msg}\n";
        $failed++;
    }
}

echo "=========================================================\n";
echo "  LOBEY OS — ACADEMIC SESSIONS & TERMS VERIFICATION\n";
echo "=========================================================\n\n";

// Pick a test tenant or create one
$stmt = $pdo->query("SELECT id FROM tenants WHERE verification_status = 'verified' LIMIT 1");
$tenantId = (string)($stmt->fetchColumn() ?: '');

if ($tenantId === '') {
    $tenantId = 'test-session-tenant-01';
    $pdo->prepare("
        INSERT INTO tenants (id, subdomain, school_name, plan_slug, verification_status, created_at, updated_at)
        VALUES (:id, 'session-test', 'Session Test Academy', 'starter', 'verified', NOW(), 1700000000000)
        ON DUPLICATE KEY UPDATE verification_status = 'verified'
    ")->execute([':id' => $tenantId]);
}

$tenantDb = new TenantDB($pdo, $tenantId);
$cfgService = new TenantConfigService($tenantDb);

echo "--- TEST SUITE 1: TenantConfigService Sessions & Terms ---\n";

// 1. getAcademicSessions
$sessions = $cfgService->getAcademicSessions();
assertTest(is_array($sessions) && !empty($sessions), 'getAcademicSessions returns non-empty list of sessions');
assertTest(isset($sessions[0]['id'], $sessions[0]['name'], $sessions[0]['is_current']), 'Session object contains id, name, and is_current');

// 2. getTermsForSession with empty string MUST throw InvalidArgumentException
$threw = false;
try {
    $cfgService->getTermsForSession('');
} catch (InvalidArgumentException $e) {
    $threw = true;
}
assertTest($threw, 'getTermsForSession("") throws InvalidArgumentException when session_id is omitted');

// 3. getTermsForSession with valid session_id
$terms = $cfgService->getTermsForSession('2026/2027');
assertTest(is_array($terms) && count($terms) >= 1, 'getTermsForSession("2026/2027") returns terms array');
assertTest($terms[0]['session_id'] === '2026/2027', 'Terms returned explicitly carry the requested session_id');
assertTest(!empty($terms[0]['label']), 'Each term has a non-empty label');

echo "\n--- TEST SUITE 2: Custom Sessions & Calendar Sanitization ---\n";

// 4. Update institutional settings with custom sessions
$customSessionsPayload = [
    'academic_calendar' => [
        'current_session' => '2026/2027',
        'active_term'     => 'Term 1',
        'labels'          => ['Term 1', 'Term 2', 'Term 3'],
        'sessions'        => [
            [
                'id'    => '2025/2026',
                'name'  => '2025/2026 (Past Year)',
                'terms' => ['Past Term 1', 'Past Term 2', 'Past Term 3'],
            ],
            [
                'id'    => '2026/2027',
                'name'  => '2026/2027 (Active)',
                'terms' => ['Term 1', 'Term 2', 'Term 3'],
            ]
        ]
    ]
];

$cfgService->updateInstitutionalSettings($customSessionsPayload);

$sessionsAfter = $cfgService->getAcademicSessions();
$has2025 = false;
foreach ($sessionsAfter as $s) {
    if ($s['id'] === '2025/2026') {
        $has2025 = true;
        break;
    }
}
assertTest($has2025, 'Configured custom sessions are preserved and returned by getAcademicSessions');

$terms2025 = $cfgService->getTermsForSession('2025/2026');
assertTest(
    $terms2025[0]['label'] === 'Past Term 1' && $terms2025[0]['session_id'] === '2025/2026',
    'getTermsForSession retrieves session-specific terms for 2025/2026'
);

echo "\n--- TEST SUITE 3: HTTP API Parameter Contract Simulation ---\n";

// Simulate /api/v1/academics/terms endpoint validation logic
function simulateAcademicsTermsEndpoint(array $queryParams, TenantConfigService $service): array {
    $sessionId = trim((string)($queryParams['session_id'] ?? $queryParams['academic_year'] ?? ''));
    if ($sessionId === '') {
        return [
            'status_code' => 422,
            'body'        => ['error' => 'Academic terms belong to a session. session_id (or academic_year) query parameter is required before terms can be fetched.']
        ];
    }
    try {
        $terms = $service->getTermsForSession($sessionId);
        return [
            'status_code' => 200,
            'body'        => ['status' => 'ok', 'session_id' => $sessionId, 'terms' => $terms]
        ];
    } catch (\Throwable $e) {
        return [
            'status_code' => 422,
            'body'        => ['error' => $e->getMessage()]
        ];
    }
}

// 1. Missing session_id or academic_year must return 422
$respEmpty = simulateAcademicsTermsEndpoint([], $cfgService);
assertTest($respEmpty['status_code'] === 422, 'Academics terms endpoint rejects request with 422 when session_id is omitted');
assertTest(str_contains($respEmpty['body']['error'], 'session_id (or academic_year) query parameter is required'), 'Error message informs user session parameter is required');

// 2. Whitespace-only session_id must return 422
$respWhitespace = simulateAcademicsTermsEndpoint(['session_id' => '   '], $cfgService);
assertTest($respWhitespace['status_code'] === 422, 'Academics terms endpoint rejects empty/whitespace session_id with 422');

// 3. Passing valid session_id returns 200 with terms
$respValid = simulateAcademicsTermsEndpoint(['session_id' => '2026/2027'], $cfgService);
assertTest($respValid['status_code'] === 200, 'Academics terms endpoint returns 200 with valid session_id');
assertTest($respValid['body']['session_id'] === '2026/2027', 'Returned payload echoes back session_id');
assertTest(count($respValid['body']['terms']) > 0, 'Returned payload contains array of terms belonging to session');

// 4. Passing academic_year alias returns 200 with terms
$respAlias = simulateAcademicsTermsEndpoint(['academic_year' => '2026/2027'], $cfgService);
assertTest($respAlias['status_code'] === 200, 'Academics terms endpoint accepts academic_year alias');
assertTest($respAlias['body']['session_id'] === '2026/2027', 'Alias properly resolves to session_id in response');

echo "\n=========================================================\n";
echo "  SUMMARY: {$passed} Passed, {$failed} Failed\n";
echo "=========================================================\n";

exit($failed > 0 ? 1 : 0);
