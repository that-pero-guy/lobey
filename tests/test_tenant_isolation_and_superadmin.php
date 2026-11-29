<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/src/Core/Autoloader.php';
\Lobey\Core\Autoloader::register();
\Lobey\Core\Env::load(dirname(__DIR__) . '/.env');

use Lobey\Core\Env;
use Lobey\Core\JwtStateless;
use Lobey\Core\PermissionGuard;
use Lobey\Core\RbacGuard;
use Lobey\Core\TenantContext;
use Lobey\Database\TenantDB;
use Lobey\Modules\Superadmin\SuperadminService;

echo "=======================================================================\n";
echo "  LOBEY OS — MULTI-TENANT ISOLATION, MODULE APPS & SUPERADMIN SUITE     \n";
echo "=======================================================================\n\n";

$masterKey = Env::get('APP_MASTER_KEY', '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef');
$baseDomain = Env::get('APP_BASE_DOMAIN', 'lobey.local');

$pdo = new PDO(
    'mysql:host=' . Env::get('DB_HOST', '127.0.0.1') . ';dbname=' . Env::get('DB_NAME', 'lobey_os'),
    Env::get('DB_USER', 'root'),
    Env::get('DB_PASS', ''),
    [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]
);

$passed = 0;
$failed = 0;

function assertCondition(bool $condition, string $name, string $details = ''): void {
    global $passed, $failed;
    if ($condition) {
        $passed++;
        echo " [PASS] {$name}\n";
    } else {
        $failed++;
        echo " [FAIL] {$name}" . ($details ? ": {$details}" : '') . "\n";
    }
}

// -------------------------------------------------------------------------
// Helper: Perform Local HTTP request to Apache
// -------------------------------------------------------------------------
function makeRequest(string $path, string $host, string $method = 'GET', ?array $body = null, array $headers = []): array {
    $url = "http://127.0.0.1" . $path;
    $ch = curl_init();
    
    $reqHeaders = [
        "Host: {$host}",
        "Accept: application/json, text/html, */*"
    ];
    foreach ($headers as $k => $v) {
        $reqHeaders[] = "{$k}: {$v}";
    }

    curl_setopt($ch, CURLOPT_URL, $url);
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($ch, CURLOPT_HTTPHEADER, $reqHeaders);
    curl_setopt($ch, CURLOPT_FOLLOWLOCATION, false);
    curl_setopt($ch, CURLOPT_TIMEOUT, 6);

    if ($method === 'POST') {
        curl_setopt($ch, CURLOPT_POST, true);
        if ($body !== null) {
            $json = json_encode($body);
            curl_setopt($ch, CURLOPT_POSTFIELDS, $json);
            $reqHeaders[] = 'Content-Type: application/json';
            curl_setopt($ch, CURLOPT_HTTPHEADER, $reqHeaders);
        }
    }

    $response = curl_exec($ch);
    $status = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    // cURL handles auto-close upon destructor/scope exit in PHP 8.0+

    $json = is_string($response) ? json_decode($response, true) : null;
    return [
        'status' => $status,
        'body'   => $response,
        'json'   => $json
    ];
}

// -------------------------------------------------------------------------
// Fetch Test Tenants
// -------------------------------------------------------------------------
$stmt = $pdo->query("SELECT id, subdomain, school_name, verification_status FROM tenants WHERE verification_status = 'verified' ORDER BY subdomain ASC");
$verifiedTenants = $stmt->fetchAll(PDO::FETCH_ASSOC);

if (count($verifiedTenants) < 2) {
    die("Requires at least 2 verified tenants to test isolation.\n");
}

$tenantA = $verifiedTenants[0]; // e.g. bca or bethany
$tenantB = $verifiedTenants[1]; // e.g. bethany or westwood

// Fetch or create real active school_owner users for Tenant A and Tenant B
$userA = $pdo->query("SELECT id, email FROM users WHERE tenant_id = '{$tenantA['id']}' AND role = 'school_owner' AND is_active = 1 AND is_deleted = 0 LIMIT 1")->fetch(PDO::FETCH_ASSOC);
if (!$userA) {
    $uIdA = PermissionGuard::uuidv4();
    $uEmailA = 'owner@' . $tenantA['subdomain'] . '.lobey.local';
    $pdo->prepare("INSERT INTO users (id, tenant_id, email, password_hash, role, full_name, is_active, is_deleted, updated_at) VALUES (?, ?, ?, 'dummy_hash', 'school_owner', 'School Owner A', 1, 0, NOW())")
        ->execute([$uIdA, $tenantA['id'], $uEmailA]);
    $userA = ['id' => $uIdA, 'email' => $uEmailA];
}

$userB = $pdo->query("SELECT id, email FROM users WHERE tenant_id = '{$tenantB['id']}' AND role = 'school_owner' AND is_active = 1 AND is_deleted = 0 LIMIT 1")->fetch(PDO::FETCH_ASSOC);
if (!$userB) {
    $uIdB = PermissionGuard::uuidv4();
    $uEmailB = 'owner@' . $tenantB['subdomain'] . '.lobey.local';
    $pdo->prepare("INSERT INTO users (id, tenant_id, email, password_hash, role, full_name, is_active, is_deleted, updated_at) VALUES (?, ?, ?, 'dummy_hash', 'school_owner', 'School Owner B', 1, 0, NOW())")
        ->execute([$uIdB, $tenantB['id'], $uEmailB]);
    $userB = ['id' => $uIdB, 'email' => $uEmailB];
}

echo "--- TENANT SETUP ---\n";
echo "Tenant A: {$tenantA['school_name']} ({$tenantA['subdomain']}.{$baseDomain}) [ID: {$tenantA['id']}]\n";
echo "Tenant B: {$tenantB['school_name']} ({$tenantB['subdomain']}.{$baseDomain}) [ID: {$tenantB['id']}]\n\n";

// Generate Stateless JWTs for verified operators of Tenant A and Tenant B
$tokenA = JwtStateless::issue([
    'sub'       => $userA['id'],
    'tenant_id' => $tenantA['id'],
    'subdomain' => $tenantA['subdomain'],
    'role'      => 'school_owner',
    'email'     => $userA['email']
], $masterKey, 3600);

$tokenB = JwtStateless::issue([
    'sub'       => $userB['id'],
    'tenant_id' => $tenantB['id'],
    'subdomain' => $tenantB['subdomain'],
    'role'      => 'school_owner',
    'email'     => $userB['email']
], $masterKey, 3600);


// =========================================================================
// TEST SUITE 1: Platform & School Module UI Shells
// =========================================================================
echo "--- TEST SUITE 1: Platform & School App Module Shells ---\n";

// 1.1 Platform Root UI
$resRoot = makeRequest('/', $baseDomain);
assertCondition($resRoot['status'] === 200, "Platform root (/) returns HTTP 200");
assertCondition(str_contains((string)$resRoot['body'], 'data-mode="platform_root"'), "Platform root shell specifies data-mode='platform_root'");
assertCondition(str_contains((string)$resRoot['body'], 'id="app-root"'), "Platform root renders app-root anchor");

// 1.2 Platform Auth & Onboarding Routes
$resLogin = makeRequest('/login', $baseDomain);
assertCondition($resLogin['status'] === 200, "Platform /login returns HTTP 200");
$resRegister = makeRequest('/register', $baseDomain);
assertCondition($resRegister['status'] === 200, "Platform /register returns HTTP 200");
$resVerify = makeRequest('/verify', $baseDomain);
assertCondition($resVerify['status'] === 200, "Platform /verify returns HTTP 200");
$resAdmin = makeRequest('/admin', $baseDomain);
assertCondition($resAdmin['status'] === 200, "Platform /admin returns HTTP 200");

// 1.3 School App Workspace Shells (Tenant A & Tenant B)
$resTenantA = makeRequest('/', "{$tenantA['subdomain']}.{$baseDomain}");
assertCondition($resTenantA['status'] === 200, "Tenant A ({$tenantA['subdomain']}) workspace returns HTTP 200");
assertCondition(str_contains((string)$resTenantA['body'], 'data-mode="tenant"'), "Tenant A shell specifies data-mode='tenant'");
assertCondition(str_contains((string)$resTenantA['body'], "data-subdomain=\"{$tenantA['subdomain']}\""), "Tenant A shell contains correct subdomain attribute");
assertCondition(str_contains((string)$resTenantA['body'], $tenantA['school_name']), "Tenant A title reflects school name");

// 1.4 Non-existent Subdomain Gate (404)
$res404 = makeRequest('/', "nonexistent-school-xyz.{$baseDomain}");
assertCondition($res404['status'] === 404, "Unknown subdomain returns HTTP 404");
assertCondition(str_contains((string)$res404['body'], 'Workspace Not Found'), "404 page indicates Workspace Not Found");


// =========================================================================
// TEST SUITE 2: Core School Module Data APIs
// =========================================================================
echo "\n--- TEST SUITE 2: Core School Module Data APIs ---\n";

$hostA = "{$tenantA['subdomain']}.{$baseDomain}";
$authHeaderA = ['Authorization' => "Bearer {$tokenA}"];

// 2.1 Offline Bootstrap (App Shell + Directory + Academics + Bursary Snapshots)
$resBootstrapA = makeRequest('/api/v1/bootstrap', $hostA, 'GET', null, $authHeaderA);
assertCondition($resBootstrapA['status'] === 200, "GET /api/v1/bootstrap for Tenant A returns HTTP 200");
assertCondition(isset($resBootstrapA['json']['tenant']['school_name']), "Bootstrap returns verified tenant metadata");

$acadA = $resBootstrapA['json']['tenant']['academic_snapshot'] ?? [];
$bursaryA = $resBootstrapA['json']['tenant']['bursary_snapshot'] ?? [];

assertCondition(is_array($acadA['students'] ?? null), "Bootstrap returns student directory snapshot");
assertCondition(is_array($acadA['class_arms'] ?? null), "Bootstrap returns class arms snapshot");
assertCondition(is_array($acadA['subjects'] ?? null), "Bootstrap returns subjects snapshot");
assertCondition(is_array($bursaryA['fee_structures'] ?? null), "Bootstrap returns fee structures snapshot");
assertCondition(is_array($bursaryA['bursary_ledger_entries'] ?? null), "Bootstrap returns bursary ledger snapshot");
assertCondition(is_array($resBootstrapA['json']['tenant']['shared_terminal_staff'] ?? null), "Bootstrap returns staff terminals snapshot");
assertCondition(is_array($resBootstrapA['json']['tenant']['tenant_roles'] ?? null), "Bootstrap returns RBAC roles snapshot");

// 2.2 Academics: Sessions & Terms API
$resSessionsA = makeRequest('/api/v1/academics/sessions', $hostA, 'GET', null, $authHeaderA);
assertCondition($resSessionsA['status'] === 200, "GET /api/v1/academics/sessions returns HTTP 200");
assertCondition(is_array($resSessionsA['json']['sessions'] ?? null), "Sessions returned as array");

$resTermsA = makeRequest('/api/v1/academics/terms?session_id=2025/2026', $hostA, 'GET', null, $authHeaderA);
assertCondition($resTermsA['status'] === 200, "GET /api/v1/academics/terms returns HTTP 200");

// 2.3 Staff & Roles API
$resStaffA = makeRequest('/api/v1/staff/list', $hostA, 'GET', null, $authHeaderA);
assertCondition($resStaffA['status'] === 200, "GET /api/v1/staff/list returns HTTP 200");
$resRolesA = makeRequest('/api/v1/roles/list', $hostA, 'GET', null, $authHeaderA);
assertCondition($resRolesA['status'] === 200, "GET /api/v1/roles/list returns HTTP 200");

// 2.4 Billing & SaaS Tiers API
$resPlansA = makeRequest('/api/v1/billing/plans', $hostA, 'GET', null, $authHeaderA);
assertCondition($resPlansA['status'] === 200, "GET /api/v1/billing/plans returns HTTP 200");

// 2.5 AI Tokens & Data Portability
$resTokensA = makeRequest('/api/v1/tokens/balance', $hostA, 'GET', null, $authHeaderA);
assertCondition($resTokensA['status'] === 200, "GET /api/v1/tokens/balance returns HTTP 200");

$resExportA = makeRequest('/api/v1/data/export/stream?type=students', $hostA, 'GET', null, $authHeaderA);
assertCondition($resExportA['status'] === 200, "GET /api/v1/data/export/stream returns HTTP 200", "Status was {$resExportA['status']}, body: " . substr((string)$resExportA['body'], 0, 200));


// =========================================================================
// TEST SUITE 3: Strict Tenant Isolation (Zero Data Leakage)
// =========================================================================
echo "\n--- TEST SUITE 3: Strict Tenant Isolation & Anti-Tampering ---\n";

$hostB = "{$tenantB['subdomain']}.{$baseDomain}";
$authHeaderB = ['Authorization' => "Bearer {$tokenB}"];

// Fetch direct sample records from Tenant B to attempt cross-tenant retrieval
$dbStudentB = $pdo->query("SELECT id, admission_no, first_name, last_name FROM students WHERE tenant_id = '{$tenantB['id']}' LIMIT 1")->fetch(PDO::FETCH_ASSOC);
$dbLedgerB = $pdo->query("SELECT b.id, b.receipt_no, b.amount FROM bursary_ledger_entries b INNER JOIN students st ON st.id = b.student_id WHERE st.tenant_id = '{$tenantB['id']}' LIMIT 1")->fetch(PDO::FETCH_ASSOC);
$dbStaffB = $pdo->query("SELECT id, email, staff_or_student_code FROM users WHERE tenant_id = '{$tenantB['id']}' LIMIT 1")->fetch(PDO::FETCH_ASSOC);

assertCondition(!empty($dbStudentB), "Test student verified in Tenant B DB");

// 3.1 Gateway Perimeter: Token Rejection across Subdomains (Token A sent to Subdomain B)
$resCrossToken = makeRequest('/api/v1/bootstrap', $hostB, 'GET', null, $authHeaderA);
assertCondition(
    $resCrossToken['status'] === 403,
    "Tenant A token sent to Tenant B is BLOCKED by Gateway (HTTP 403 enforced)"
);
assertCondition(
    str_contains((string)$resCrossToken['body'], 'Tenant boundary mismatch'),
    "Rejection message explicitly cites 'Tenant boundary mismatch'"
);

// 3.2 Audit Log Verification of Rejection
$mismatchLog = $pdo->query("
    SELECT * FROM audit_log 
    WHERE tenant_id = '{$tenantB['id']}' AND action = 'rbac_tenant_mismatch'
    ORDER BY created_at DESC LIMIT 1
")->fetch(PDO::FETCH_ASSOC);
assertCondition(!empty($mismatchLog), "Cross-tenant intrusion attempt automatically recorded in immutable audit_log");

// 3.3 Bootstrap Student Roster Isolation: Tenant A cannot see Tenant B's students
$studentsInA = $acadA['students'] ?? [];
$leakedBStudent = array_filter($studentsInA, fn($s) => $s['id'] === $dbStudentB['id'] || ($s['tenant_id'] ?? '') === $tenantB['id']);
assertCondition(count($leakedBStudent) === 0, "Tenant A student list contains ZERO records belonging to Tenant B");

// 3.4 Bursary Ledger Isolation: Tenant A cannot see Tenant B's fee transactions
$entriesInA = $bursaryA['bursary_ledger_entries'] ?? [];
$leakedBEntry = array_filter($entriesInA, fn($e) => $dbLedgerB && ($e['id'] === $dbLedgerB['id'] || ($e['receipt_no'] ?? '') === $dbLedgerB['receipt_no']));
assertCondition(count($leakedBEntry) === 0, "Tenant A bursary ledger contains ZERO entries belonging to Tenant B");

// 3.5 Staff Roster Isolation: Tenant A cannot see Tenant B's staff credentials
$staffInA = $resBootstrapA['json']['tenant']['shared_terminal_staff'] ?? [];
$leakedBStaff = array_filter($staffInA, fn($st) => $dbStaffB && ($st['id'] === $dbStaffB['id'] || ($st['email'] ?? '') === $dbStaffB['email']));
assertCondition(count($leakedBStaff) === 0, "Tenant A staff roster contains ZERO accounts belonging to Tenant B");

// 3.6 Offline Sync Mutation Cross-Tenant Injection Protection
$crossMutation = [
    'mutations' => [
        [
            'mutation_id'      => PermissionGuard::uuidv4(),
            'tenant_id'        => $tenantB['id'], // Tampered target tenant ID!
            'module_slug'      => 'academics',
            'entity_table'     => 'students',
            'action'           => 'insert',
            'client_timestamp' => time() * 1000,
            'payload'          => [
                'id'           => PermissionGuard::uuidv4(),
                'admission_no' => 'HACK/2026/001',
                'first_name'   => 'Malicious',
                'last_name'    => 'Injection'
            ]
        ]
    ]
];

$resSyncAttack = makeRequest('/api/v1/sync', $hostA, 'POST', $crossMutation, $authHeaderA);
$hackedStudent = $pdo->query("SELECT id FROM students WHERE admission_no = 'HACK/2026/001'")->fetchColumn();
assertCondition(empty($hackedStudent), "Cross-tenant sync mutation injection is rejected (tampered student was not inserted into DB)");


// =========================================================================
// TEST SUITE 4: Superadmin Cross-School Dashboard & Telemetry
// =========================================================================
echo "\n--- TEST SUITE 4: Superadmin Cross-School Dashboard Access ---\n";

$superadminService = new SuperadminService($pdo, $masterKey);

// 4.1 Global Telemetry
$telemetry = $superadminService->getTelemetry();
assertCondition(!empty($telemetry['kpis']), "Superadmin getTelemetry() returns platform statistics");
assertCondition(isset($telemetry['kpis']['total_schools']), "Telemetry contains total_schools metric");
assertCondition($telemetry['kpis']['total_schools'] >= 2, "Telemetry accurately counts registered schools (>= 2)");
assertCondition(isset($telemetry['kpis']['verified_schools']), "Telemetry contains verified_schools metric");

// 4.2 Superadmin School List & Inspection
$allSchools = $superadminService->listTenants();
assertCondition(count($allSchools) >= 2, "Superadmin listTenants() returns all school workspaces");

$foundA = false;
$foundB = false;
foreach ($allSchools as $school) {
    if ($school['id'] === $tenantA['id']) $foundA = true;
    if ($school['id'] === $tenantB['id']) $foundB = true;
}
assertCondition($foundA && $foundB, "Superadmin dashboard sees both Tenant A ({$tenantA['subdomain']}) and Tenant B ({$tenantB['subdomain']})");

// 4.3 Superadmin School Audit Logs
$auditLogs = $superadminService->listAuditLogs(50);
assertCondition(is_array($auditLogs), "Superadmin listAuditLogs() returns platform audit logs");


// =========================================================================
// TEST SUITE 5: Superadmin Impersonation & School Access
// =========================================================================
echo "\n--- TEST SUITE 5: Superadmin Support Impersonation & School Audit ---\n";

$adminActor = [
    'id'    => 'admin-super-01',
    'email' => 'superadmin@lobey.local',
    'role'  => 'platform_superadmin'
];

// 5.1 Initiate Support Session into Tenant A
$supportSessionA = $superadminService->createSupportImpersonation(
    $adminActor,
    $tenantA['id'],
    'http',
    $baseDomain,
    'full_control'
);

assertCondition(!empty($supportSessionA['support_token']), "Superadmin successfully generated support session token for Tenant A");
assertCondition(str_contains($supportSessionA['launch_url'], $supportSessionA['support_token']), "Launch URL includes support token parameter");

// 5.2 Verify Support Session from Tenant A's Subdomain
$verifyResA = makeRequest(
    '/api/v1/support/verify-session',
    $hostA,
    'GET',
    null,
    ['X-Lobey-Support-Token' => $supportSessionA['support_token']]
);

assertCondition($verifyResA['status'] === 200, "Superadmin support session verification on Tenant A returns HTTP 200");
assertCondition(($verifyResA['json']['status'] ?? '') === 'active', "Support session status is 'active'");
assertCondition(($verifyResA['json']['operator']['role'] ?? '') === 'school_owner', "Superadmin granted full school_owner operational access in full_control mode");
assertCondition(($verifyResA['json']['operator']['tenant_id'] ?? '') === $tenantA['id'], "Session is bound strictly to Tenant A");

// 5.3 Verify Support Token Replay Protection Across Other Tenants
// Tenant A's support token must NOT grant access to Tenant B!
$verifyResBWithTokenA = makeRequest(
    '/api/v1/support/verify-session',
    $hostB,
    'GET',
    null,
    ['X-Lobey-Support-Token' => $supportSessionA['support_token']]
);
assertCondition(
    $verifyResBWithTokenA['status'] === 401 || $verifyResBWithTokenA['status'] === 403,
    "Support token issued for Tenant A is REJECTED on Tenant B (cross-tenant token replay blocked)"
);

// 5.4 Superadmin Read-Only Audit Mode Enforcement
$supportAuditB = $superadminService->createSupportImpersonation(
    $adminActor,
    $tenantB['id'],
    'http',
    $baseDomain,
    'read_only'
);

assertCondition($supportAuditB['read_only'] === true, "Superadmin created read-only audit session for Tenant B");

$verifyAuditB = makeRequest(
    '/api/v1/support/verify-session',
    $hostB,
    'GET',
    null,
    ['X-Lobey-Support-Token' => $supportAuditB['support_token']]
);
assertCondition(($verifyAuditB['json']['support_session']['read_only'] ?? null) === true, "Tenant B session reflects read_only = true");
assertCondition(($verifyAuditB['json']['operator']['is_support_read_only'] ?? null) === true, "Operator is flagged as is_support_read_only");

// Attempt mutation while in Read-Only Audit Mode on Tenant B
$blockedMutation = makeRequest(
    '/api/v1/academics/students',
    $hostB,
    'POST',
    ['first_name' => 'ShouldBeBlocked', 'last_name' => 'ReadOnly', 'admission_no' => 'RO/TEST/01'],
    ['X-Lobey-Support-Token' => $supportAuditB['support_token']]
);
assertCondition(
    $blockedMutation['status'] === 403,
    "Read-only support audit session blocks write mutations with HTTP 403"
);

// 5.5 Single-Use Cryptographic Impersonation Token Test
$singleUseToken = $superadminService->initSupportImpersonation(
    $adminActor,
    $tenantA['id'],
    'http',
    $baseDomain,
    '127.0.0.1'
);

assertCondition(!empty($singleUseToken['token']), "initSupportImpersonation generated 5-minute single-use token");

$consumed = SuperadminService::consumeSupportLogin(
    $pdo,
    $singleUseToken['token'],
    $tenantA['id'],
    '127.0.0.1',
    'LobeyTestSuite/1.0',
    $masterKey
);

assertCondition(!empty($consumed['token']), "consumeSupportLogin successfully exchanged token for JWT");
assertCondition($consumed['operator']['is_impersonating'] === true, "Consumed operator has is_impersonating = true");

// Replay test: Consuming the exact same single-use token again MUST fail
$replayed = false;
try {
    SuperadminService::consumeSupportLogin(
        $pdo,
        $singleUseToken['token'],
        $tenantA['id'],
        '127.0.0.1',
        'LobeyTestSuite/1.0',
        $masterKey
    );
} catch (Throwable $e) {
    $replayed = true;
}
assertCondition($replayed, "Single-use support token cannot be replayed (anti-replay confirmed)");


echo "\n=======================================================================\n";
echo "  SUMMARY: {$passed} Passed, {$failed} Failed\n";
echo "=======================================================================\n";

if ($failed > 0) {
    exit(1);
}
exit(0);
