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
    curl_close($ch);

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
$stmt = $pdo->query("SELECT id, subdomain, school_name, verification_status FROM tenants WHERE verification_status = 'verified'");
$verifiedTenants = $stmt->fetchAll(PDO::FETCH_ASSOC);

if (count($verifiedTenants) < 2) {
    die("Requires at least 2 verified tenants to test isolation.\n");
}

$tenantA = $verifiedTenants[0]; // e.g. bethany
$tenantB = $verifiedTenants[1]; // e.g. westwood

echo "--- TENANT SETUP ---\n";
echo "Tenant A: {$tenantA['school_name']} ({$tenantA['subdomain']}.{$baseDomain}) [ID: {$tenantA['id']}]\n";
echo "Tenant B: {$tenantB['school_name']} ({$tenantB['subdomain']}.{$baseDomain}) [ID: {$tenantB['id']}]\n\n";

// Generate Stateless JWTs for operators of Tenant A and Tenant B
$tokenA = JwtStateless::issue([
    'sub'       => 'usr-owner-a',
    'tenant_id' => $tenantA['id'],
    'subdomain' => $tenantA['subdomain'],
    'role'      => 'school_owner',
    'email'     => 'owner@' . $tenantA['subdomain'] . '.lobey.local'
], $masterKey, 3600);

$tokenB = JwtStateless::issue([
    'sub'       => 'usr-owner-b',
    'tenant_id' => $tenantB['id'],
    'subdomain' => $tenantB['subdomain'],
    'role'      => 'school_owner',
    'email'     => 'owner@' . $tenantB['subdomain'] . '.lobey.local'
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

// 2.1 Workspace Overview
$resOverviewA = makeRequest('/api/v1/workspace/overview', $hostA, 'GET', null, $authHeaderA);
assertCondition($resOverviewA['status'] === 200, "GET /api/v1/workspace/overview for Tenant A returns HTTP 200");
assertCondition(isset($resOverviewA['json']['stats']), "Overview returns stats payload");
assertCondition(isset($resOverviewA['json']['students_count']), "Overview returns student count");

// 2.2 Academics: Students, Classes & Subjects
$resStudentsA = makeRequest('/api/v1/academics/students', $hostA, 'GET', null, $authHeaderA);
assertCondition($resStudentsA['status'] === 200, "GET /api/v1/academics/students for Tenant A returns HTTP 200");
assertCondition(is_array($resStudentsA['json']['students'] ?? null), "Students list returned as array");

$resClassesA = makeRequest('/api/v1/academics/classes', $hostA, 'GET', null, $authHeaderA);
assertCondition($resClassesA['status'] === 200, "GET /api/v1/academics/classes for Tenant A returns HTTP 200");

// 2.3 Bursary: Fee Structures & Ledger
$resBursaryA = makeRequest('/api/v1/bursary/ledger', $hostA, 'GET', null, $authHeaderA);
assertCondition($resBursaryA['status'] === 200, "GET /api/v1/bursary/ledger for Tenant A returns HTTP 200");
assertCondition(is_array($resBursaryA['json']['entries'] ?? null), "Fee ledger entries returned as array");

// 2.4 Staff & Terminals
$resStaffA = makeRequest('/api/v1/terminals', $hostA, 'GET', null, $authHeaderA);
assertCondition($resStaffA['status'] === 200, "GET /api/v1/terminals for Tenant A returns HTTP 200");

// 2.5 Settings & Configuration
$resConfigA = makeRequest('/api/v1/settings/config', $hostA, 'GET', null, $authHeaderA);
assertCondition($resConfigA['status'] === 200, "GET /api/v1/settings/config for Tenant A returns HTTP 200");
assertCondition(isset($resConfigA['json']['school_name']), "Config returns school_name");


// =========================================================================
// TEST SUITE 3: Strict Tenant Isolation (Zero Data Leakage)
// =========================================================================
echo "\n--- TEST SUITE 3: Strict Tenant Isolation & Anti-Tampering ---\n";

$hostB = "{$tenantB['subdomain']}.{$baseDomain}";
$authHeaderB = ['Authorization' => "Bearer {$tokenB}"];

// Fetch a student belonging to Tenant B directly from DB
$dbStudentB = $pdo->query("SELECT id, admission_no, first_name, last_name FROM students WHERE tenant_id = '{$tenantB['id']}' LIMIT 1")->fetch(PDO::FETCH_ASSOC);
$dbStudentA = $pdo->query("SELECT id, admission_no, first_name, last_name FROM students WHERE tenant_id = '{$tenantA['id']}' LIMIT 1")->fetch(PDO::FETCH_ASSOC);

assertCondition(!empty($dbStudentB), "Test student exists in Tenant B");
assertCondition(!empty($dbStudentA), "Test student exists in Tenant A");

// 3.1 Token Rejection across Subdomains (Token A sent to Subdomain B)
$resCrossToken = makeRequest('/api/v1/academics/students', $hostB, 'GET', null, $authHeaderA);
// The token's tenant_id does not match the resolved tenant of hostB
assertCondition(
    $resCrossToken['status'] === 403 || $resCrossToken['status'] === 401 || ($resCrossToken['json']['error'] ?? '') !== '',
    "Tenant A token cannot access Tenant B subdomain endpoints (HTTP 403/401 enforced)"
);

// 3.2 ID parameter tampering: Querying Tenant B's student ID through Tenant A's host
$resTamperedStudent = makeRequest("/api/v1/academics/students/{$dbStudentB['id']}", $hostA, 'GET', null, $authHeaderA);
assertCondition(
    $resTamperedStudent['status'] === 404 || empty($resTamperedStudent['json']['student']),
    "Querying Tenant B student ID on Tenant A returns HTTP 404 / empty (zero cross-tenant disclosure)"
);

// 3.3 Verify Student List Isolation
$studentsInA = $resStudentsA['json']['students'] ?? [];
$leakedBStudent = array_filter($studentsInA, fn($s) => $s['admission_no'] === $dbStudentB['admission_no'] || $s['id'] === $dbStudentB['id']);
assertCondition(count($leakedBStudent) === 0, "Tenant A student list contains ZERO records from Tenant B");

// 3.4 Bursary Ledger Isolation: Ensure Tenant A cannot see Tenant B's ledger entries
$dbLedgerB = $pdo->query("SELECT id, receipt_no, amount FROM bursary_ledger_entries WHERE tenant_id = '{$tenantB['id']}' LIMIT 1")->fetch(PDO::FETCH_ASSOC);
if ($dbLedgerB) {
    $resTamperedReceipt = makeRequest("/api/v1/bursary/receipt/{$dbLedgerB['id']}", $hostA, 'GET', null, $authHeaderA);
    assertCondition(
        $resTamperedReceipt['status'] === 404 || empty($resTamperedReceipt['json']['receipt']),
        "Tenant A cannot view or print Tenant B fee receipts"
    );

    $entriesInA = $resBursaryA['json']['entries'] ?? [];
    $leakedBEntry = array_filter($entriesInA, fn($e) => $e['id'] === $dbLedgerB['id']);
    assertCondition(count($leakedBEntry) === 0, "Tenant A ledger contains ZERO entries from Tenant B");
}

// 3.5 Offline Sync Mutation Cross-Tenant Injection Protection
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
// The mutation with tenantB's ID sent to hostA must NOT insert into Tenant B
$hackedStudent = $pdo->query("SELECT id FROM students WHERE admission_no = 'HACK/2026/001'")->fetchColumn();
assertCondition(empty($hackedStudent), "Cross-tenant sync mutation injection is rejected (injected student does not exist)");


// =========================================================================
// TEST SUITE 4: Superadmin Cross-School Dashboard & Telemetry
// =========================================================================
echo "\n--- TEST SUITE 4: Superadmin Cross-School Dashboard Access ---\n";

$superadminService = new SuperadminService($pdo, $masterKey);

// 4.1 Global Telemetry
$telemetry = $superadminService->getTelemetry();
assertCondition(!empty($telemetry), "Superadmin getTelemetry() returns platform statistics");
assertCondition(isset($telemetry['tenant_statistics']['total_schools']), "Telemetry contains total_schools metric");
assertCondition($telemetry['tenant_statistics']['total_schools'] >= 2, "Telemetry accurately counts registered schools (>= 2)");
assertCondition(isset($telemetry['tenant_statistics']['active_verified']), "Telemetry contains active_verified metric");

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
    $tenantA['id'],
    $singleUseToken['token'],
    $masterKey,
    '127.0.0.1'
);

assertCondition(!empty($consumed['token']), "consumeSupportLogin successfully exchanged token for JWT");
assertCondition($consumed['operator']['is_impersonating'] === true, "Consumed operator has is_impersonating = true");

// Replay test: Consuming the exact same single-use token again MUST fail
$replayed = false;
try {
    SuperadminService::consumeSupportLogin(
        $pdo,
        $tenantA['id'],
        $singleUseToken['token'],
        $masterKey,
        '127.0.0.1'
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
