<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/src/Core/Autoloader.php';
\Lobey\Core\Autoloader::register();
\Lobey\Core\Env::load(dirname(__DIR__) . '/.env');

use Lobey\Core\PermissionGuard;
use Lobey\Core\JwtStateless;
use Lobey\Database\Phase13Migrator;
use Lobey\Modules\Superadmin\SuperadminService;

echo "=========================================================\n";
echo "  LOBEY OS — CMS & SUPPORT IMPERSONATION ENGINE TEST\n";
echo "=========================================================\n\n";

$pdo = new PDO(
    'mysql:host=' . \Lobey\Core\Env::get('DB_HOST', '127.0.0.1') . ';dbname=' . \Lobey\Core\Env::get('DB_NAME', 'lobey_os'),
    \Lobey\Core\Env::get('DB_USER', 'root'),
    \Lobey\Core\Env::get('DB_PASS', ''),
    [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]
);

$passed = 0;
$failed = 0;

function assertTest(bool $condition, string $name, string $details = ''): void {
    global $passed, $failed;
    if ($condition) {
        $passed++;
        echo " [PASS] {$name}\n";
    } else {
        $failed++;
        echo " [FAIL] {$name}" . ($details ? ": {$details}" : '') . "\n";
    }
}

// -------------------------------------------------------------
// TEST SUITE 1: Phase 13 Schema & Migrations
// -------------------------------------------------------------
echo "\n--- TEST SUITE 1: Phase 13 Schema & Seeded Content ---\n";
$migResult = Phase13Migrator::ensure($pdo);
assertTest($migResult === true, "Phase13Migrator::ensure() executes cleanly");

$tContent = $pdo->query("SHOW TABLES LIKE 'platform_content'")->fetchAll();
assertTest(!empty($tContent), "platform_content table exists");

$tChangelogs = $pdo->query("SHOW TABLES LIKE 'platform_changelogs'")->fetchAll();
assertTest(!empty($tChangelogs), "platform_changelogs table exists");

$tSupportLogs = $pdo->query("SHOW TABLES LIKE 'support_impersonation_logs'")->fetchAll();
assertTest(!empty($tSupportLogs), "support_impersonation_logs table exists");

// Check seeded legal slugs
$stmt = $pdo->query("SELECT document_slug FROM platform_content ORDER BY document_slug ASC");
$seededSlugs = $stmt->fetchAll(PDO::FETCH_COLUMN);
assertTest(in_array('terms_of_service', $seededSlugs), "Seeded document: terms_of_service exists");
assertTest(in_array('privacy_policy', $seededSlugs), "Seeded document: privacy_policy exists");
assertTest(in_array('ndpa_compliance', $seededSlugs), "Seeded document: ndpa_compliance exists");
assertTest(in_array('faqs', $seededSlugs), "Seeded document: faqs exists");

// Check seeded changelog
$stmtCh = $pdo->query("SELECT version_tag, is_published FROM platform_changelogs WHERE version_tag = 'v2.4.0' LIMIT 1");
$seededCh = $stmtCh->fetch(PDO::FETCH_ASSOC);
assertTest(!empty($seededCh) && (int)$seededCh['is_published'] === 1, "Seeded changelog v2.4.0 is published");

// -------------------------------------------------------------
// TEST SUITE 2: Global Platform Content Management (Legals & FAQs)
// -------------------------------------------------------------
echo "\n--- TEST SUITE 2: Global Platform Content CMS & XSS Prevention ---\n";
$masterKey = \Lobey\Core\Env::get('JWT_SECRET', 'test_secret_key_12345_secure_entropy');
$svc = new SuperadminService($pdo, $masterKey);

// Ensure a mock superadmin exists
$saStmt = $pdo->query("SELECT * FROM platform_admins LIMIT 1");
$mockAdmin = $saStmt->fetch(PDO::FETCH_ASSOC);
if (!$mockAdmin) {
    $adminId = PermissionGuard::uuidv4();
    $pdo->prepare("
        INSERT INTO platform_admins (id, email, password_hash, full_name, role, is_active, created_at)
        VALUES (:id, 'audit_admin@lobey.app', 'dummy_hash', 'Auditor Admin', 'platform_superadmin', 1, :now)
    ")->execute([':id' => $adminId, ':now' => (int)(microtime(true) * 1000)]);
    $mockAdmin = [
        'id'        => $adminId,
        'email'     => 'audit_admin@lobey.app',
        'full_name' => 'Auditor Admin',
        'role'      => 'platform_superadmin'
    ];
}

// Snapshot live seeded legal docs so the XSS test never pollutes the database
$origTosRow = $pdo->query("SELECT * FROM platform_content WHERE document_slug = 'terms_of_service' LIMIT 1")->fetch(PDO::FETCH_ASSOC) ?: null;
$origFaqRow = $pdo->query("SELECT * FROM platform_content WHERE document_slug = 'faqs' LIMIT 1")->fetch(PDO::FETCH_ASSOC) ?: null;

// 2.1 Save Legal Document with XSS injection attempt
$xssPayload = [
    [
        'heading' => '<script>alert("xss")</script>1. Institutional Boundaries',
        'body'    => '<img src="x" onerror="alert(1)">Each institution operates in strict isolation.'
    ],
    [
        'heading' => '2. Financial Integrity',
        'body'    => '<b>All settlements</b> flow directly to designated accounts.'
    ]
];

$saveDocRes = $svc->savePlatformContent(
    $mockAdmin,
    'terms_of_service',
    'Updated Terms of Service 2026',
    $xssPayload
);
assertTest(!empty($saveDocRes['document_slug']), "savePlatformContent succeeds for terms_of_service");
assertTest($saveDocRes['title'] === 'Updated Terms of Service 2026', "Document title correctly updated");

// Verify XSS tags AND script body were stripped into safe text
$cleanedSections = $saveDocRes['content_parsed'];
assertTest(is_array($cleanedSections) && count($cleanedSections) === 2, "Structured sections array preserved");
assertTest(!str_contains($cleanedSections[0]['heading'], '<script>') && !str_contains($cleanedSections[0]['heading'], 'alert("xss")'), "Raw <script> tag and script body stripped from heading");
assertTest(!str_contains($cleanedSections[0]['body'], '<img'), "Raw <img> tag stripped from body");
assertTest(str_contains($cleanedSections[0]['body'], 'Each institution operates in strict isolation.'), "Prose body text intact");

// 2.2 Save FAQ with categories
$faqPayload = [
    [
        'category' => 'Offline Operation',
        'question' => 'How does Lobey OS handle internet blackouts?',
        'answer'   => 'All daily school operations run inside browser IndexedDB and sync to cloud once connection resumes.'
    ],
    [
        'category' => 'Data Privacy',
        'question' => 'Can Lobey staff view student grades?',
        'answer'   => 'Support auditors have temporary read-only view strictly for diagnostic assistance; all modifications are physically blocked.'
    ]
];

$saveFaqRes = $svc->savePlatformContent(
    $mockAdmin,
    'faqs',
    'Frequently Asked Questions',
    $faqPayload
);
assertTest(!empty($saveFaqRes['document_slug']), "savePlatformContent succeeds for faqs");
$fetchedFaq = $svc->getPlatformContent('faqs');
assertTest(count($fetchedFaq['content_parsed']) === 2, "FAQ content retrieved with 2 structured items");
assertTest($fetchedFaq['content_parsed'][0]['category'] === 'Offline Operation', "FAQ category preserved");

// -------------------------------------------------------------
// TEST SUITE 3: What's New Release Manager
// -------------------------------------------------------------
echo "\n--- TEST SUITE 3: What's New Release Manager ---\n";

$testVersion = 'v2.5.0-test';
$feats = [
    [
        'category'    => 'feature',
        'title'       => 'Instant Offline CBT Terminals',
        'description' => 'Students can sit for timed examinations with zero latency even during ISP outages.'
    ],
    [
        'category'    => 'security',
        'title'       => 'Support Impersonation Guard',
        'description' => 'Zero-session cryptographic support audit mode with strict read-only guarantees.'
    ]
];

// 3.1 Save draft changelog
$draftRes = $svc->saveChangelog(
    $mockAdmin,
    [
        'version_tag'     => $testVersion,
        'release_date_ms' => (int)(microtime(true) * 1000),
        'title'           => 'The Winter Operational Release',
        'features'        => $feats,
        'is_published'    => 0 // draft
    ]
);
assertTest(!empty($draftRes['id']), "saveChangelog creates draft release");
$draftId = $draftRes['id'];

// 3.2 Latest published changelog does NOT return unpublished draft
$latestPub = $svc->getLatestPublishedChangelog();
assertTest($latestPub === null || $latestPub['version_tag'] !== $testVersion, "Draft changelog is not returned by getLatestPublishedChangelog");

// 3.3 Publish release
$pubRes = $svc->publishChangelog($mockAdmin, $draftId, true);
assertTest(!empty($pubRes['id']) && (int)$pubRes['is_published'] === 1, "publishChangelog publishes release");

// 3.4 Now latest published changelog returns our new release
$latestPubNow = $svc->getLatestPublishedChangelog();
assertTest(!empty($latestPubNow) && $latestPubNow['version_tag'] === $testVersion, "getLatestPublishedChangelog returns newly published version");
assertTest(count($latestPubNow['features_parsed']) === 2, "Features JSON returned as parsed array");

// Clean up test changelog
$svc->deleteChangelog($mockAdmin, $draftId);
$latestAfterDel = $svc->getLatestPublishedChangelog();
assertTest($latestAfterDel === null || $latestAfterDel['version_tag'] !== $testVersion, "Test changelog cleanly deleted");

// -------------------------------------------------------------
// TEST SUITE 4: Support Impersonation Engine (Issuance, Consumption & Replay Guard)
// -------------------------------------------------------------
echo "\n--- TEST SUITE 4: Support Impersonation Engine ---\n";

// Ensure a mock tenant exists
$tStmt = $pdo->query("SELECT * FROM tenants LIMIT 1");
$mockTenant = $tStmt->fetch(PDO::FETCH_ASSOC);
if (!$mockTenant) {
    $tId = PermissionGuard::uuidv4();
    $pdo->prepare("
        INSERT INTO tenants (id, school_name, subdomain, verification_status, plan_slug, created_at)
        VALUES (:id, 'Westwood Academy Test', 'westwood-test', 'verified', 'growth', :now)
    ")->execute([':id' => $tId, ':now' => (int)(microtime(true) * 1000)]);
    $mockTenant = [
        'id'          => $tId,
        'school_name' => 'Westwood Academy Test',
        'subdomain'   => 'westwood-test'
    ];
}

// 4.1 Step 1: Issue Support Token (/api/v1/superadmin/impersonate/init)
$initRes = $svc->initSupportImpersonation(
    $mockAdmin,
    $mockTenant['id'],
    'http',
    'lobey.local',
    '192.168.1.50',
    'Mozilla/5.0 Test Suite'
);

assertTest($initRes['status'] === 'ok', "initSupportImpersonation returns status: ok");
assertTest(strlen($initRes['token']) === 64, "Generated 64-char cryptographically secure token");
assertTest(str_contains($initRes['launch_url'], "/support-login?token=" . $initRes['token']), "Launch URL contains /support-login?token={rawToken}");
assertTest($initRes['expires_at_ms'] > (int)(microtime(true) * 1000), "Expires timestamp is in future (5-minute window)");

// Verify record in support_impersonation_logs
$rawToken = $initRes['token'];
$tokenHash = hash('sha256', $rawToken);
$logStmt = $pdo->prepare("SELECT * FROM support_impersonation_logs WHERE token_hash = :hash LIMIT 1");
$logStmt->execute([':hash' => $tokenHash]);
$logRow = $logStmt->fetch(PDO::FETCH_ASSOC);

assertTest(!empty($logRow), "Immutable log record stored in support_impersonation_logs");
assertTest($logRow['superadmin_user_id'] === $mockAdmin['id'], "Log recorded correct superadmin_user_id");
assertTest($logRow['target_tenant_id'] === $mockTenant['id'], "Log recorded correct target_tenant_id");
assertTest(empty($logRow['consumed_at_ms']), "Token initially unconsumed (consumed_at_ms is NULL)");

// 4.2 Step 2: Tenant-Side Token Consumption (/api/v1/auth/support-login)
$masterKey = \Lobey\Core\Env::get('JWT_SECRET', 'test_secret_key_12345_secure_entropy');
$consumeRes = SuperadminService::consumeSupportLogin(
    $pdo,
    $rawToken,
    $mockTenant['id'],
    '192.168.1.50',
    'Mozilla/5.0 Test Suite',
    $masterKey
);

assertTest($consumeRes['status'] === 'ok', "consumeSupportLogin succeeds");
assertTest(!empty($consumeRes['token']), "Issues stateless JWT string");
assertTest($consumeRes['operator']['role'] === 'support_auditor', "Operator claims role: 'support_auditor'");
assertTest($consumeRes['operator']['is_impersonating'] === true, "Operator claims is_impersonating: true");
assertTest($consumeRes['operator']['is_support_read_only'] === true, "Operator claims is_support_read_only: true");

// Verify JWT signature and claims
$decodedJwt = JwtStateless::verify($consumeRes['token'], $masterKey);
assertTest($decodedJwt !== null, "JWT HMAC-SHA256 signature validates with master secret");
assertTest($decodedJwt['role'] === 'support_auditor', "JWT contains role: 'support_auditor'");
assertTest($decodedJwt['is_impersonating'] === true, "JWT contains is_impersonating: true");

// Verify consumed_at_ms is now marked in database
$logStmt->execute([':hash' => $tokenHash]);
$logRowAfter = $logStmt->fetch(PDO::FETCH_ASSOC);
assertTest(!empty($logRowAfter['consumed_at_ms']), "consumed_at_ms is now populated in support_impersonation_logs");

// 4.3 Double-spend protection: Replay of consumed token MUST fail
$doubleSpendBlocked = false;
try {
    SuperadminService::consumeSupportLogin(
        $pdo,
        $rawToken,
        $mockTenant['id'],
        '192.168.1.50',
        'Mozilla/5.0 Test Suite',
        $masterKey
    );
} catch (RuntimeException $e) {
    if (str_contains($e->getMessage(), 'already been consumed') && $e->getCode() === 401) {
        $doubleSpendBlocked = true;
    }
}
assertTest($doubleSpendBlocked, "Replay attack strictly blocked with HTTP 401 ('already been consumed')");

// 4.4 Expiration protection: Expired token MUST fail
$expiredRawToken = bin2hex(random_bytes(32));
$expiredHash = hash('sha256', $expiredRawToken);
$pastMs = (int)(microtime(true) * 1000) - 600000; // 10 minutes ago
$pdo->prepare("
    INSERT INTO support_impersonation_logs (id, superadmin_user_id, target_tenant_id, token_hash, issued_at_ms, expires_at_ms, ip_address)
    VALUES (:id, :aid, :tid, :hash, :issued, :exp, '127.0.0.1')
")->execute([
    ':id'     => PermissionGuard::uuidv4(),
    ':aid'    => $mockAdmin['id'],
    ':tid'    => $mockTenant['id'],
    ':hash'   => $expiredHash,
    ':issued' => $pastMs - 300000,
    ':exp'    => $pastMs
]);

$expiredBlocked = false;
try {
    SuperadminService::consumeSupportLogin(
        $pdo,
        $expiredRawToken,
        $mockTenant['id'],
        '127.0.0.1',
        'Mozilla/5.0 Test Suite',
        $masterKey
    );
} catch (RuntimeException $e) {
    if (str_contains($e->getMessage(), 'expired') && $e->getCode() === 401) {
        $expiredBlocked = true;
    }
}
assertTest($expiredBlocked, "Expired token strictly blocked with HTTP 401 ('has expired')");

// 4.5 Tenant cross-domain isolation check
$foreignRawToken = bin2hex(random_bytes(32));
$foreignHash = hash('sha256', $foreignRawToken);
$nowMs = (int)(microtime(true) * 1000);
$pdo->prepare("
    INSERT INTO support_impersonation_logs (id, superadmin_user_id, target_tenant_id, token_hash, issued_at_ms, expires_at_ms, ip_address)
    VALUES (:id, :aid, 'different-tenant-uuid', :hash, :issued, :exp, '127.0.0.1')
")->execute([
    ':id'     => PermissionGuard::uuidv4(),
    ':aid'    => $mockAdmin['id'],
    ':hash'   => $foreignHash,
    ':issued' => $nowMs,
    ':exp'    => $nowMs + 300000
]);

$isolationBlocked = false;
try {
    SuperadminService::consumeSupportLogin(
        $pdo,
        $foreignRawToken,
        $mockTenant['id'], // Wrong tenant!
        '127.0.0.1',
        'Mozilla/5.0 Test Suite',
        $masterKey
    );
} catch (RuntimeException $e) {
    if (str_contains($e->getMessage(), 'not issued for this school') && $e->getCode() === 403) {
        $isolationBlocked = true;
    }
}
assertTest($isolationBlocked, "Cross-tenant token consumption blocked with HTTP 403 ('not issued for this school')");

// -------------------------------------------------------------
// TEST SUITE 5: Strict Read-Only Backend Guard (PermissionGuard)
// -------------------------------------------------------------
echo "\n--- TEST SUITE 5: PermissionGuard Read-Only Physical Enforcement ---\n";

$impersonatingClaims = [
    'sub'              => $mockAdmin['id'],
    'role'             => 'support_auditor',
    'is_impersonating' => true,
    'tenant_id'        => $mockTenant['id']
];

// 5.1 POST request blocked
$postBlocked = false;
try {
    PermissionGuard::assertNotImpersonatingWrite($impersonatingClaims, 'POST', '/api/v1/grades/submit', false);
} catch (RuntimeException $e) {
    if ($e->getCode() === 403 && str_contains($e->getMessage(), 'read-only access')) {
        $postBlocked = true;
    }
}
assertTest($postBlocked, "PermissionGuard strictly blocks POST with HTTP 403 (read-only access)");

// 5.2 PUT request blocked
$putBlocked = false;
try {
    PermissionGuard::assertNotImpersonatingWrite($impersonatingClaims, 'PUT', '/api/v1/students/update', false);
} catch (RuntimeException $e) {
    if ($e->getCode() === 403) {
        $putBlocked = true;
    }
}
assertTest($putBlocked, "PermissionGuard strictly blocks PUT with HTTP 403");

// 5.3 DELETE request blocked
$deleteBlocked = false;
try {
    PermissionGuard::assertNotImpersonatingWrite($impersonatingClaims, 'DELETE', '/api/v1/bursary/invoice', false);
} catch (RuntimeException $e) {
    if ($e->getCode() === 403) {
        $deleteBlocked = true;
    }
}
assertTest($deleteBlocked, "PermissionGuard strictly blocks DELETE with HTTP 403");

// 5.4 /api/v1/sync mutation blocked
$syncBlocked = false;
try {
    PermissionGuard::assertNotImpersonatingWrite($impersonatingClaims, 'POST', '/api/v1/sync', false);
} catch (RuntimeException $e) {
    if ($e->getCode() === 403) {
        $syncBlocked = true;
    }
}
assertTest($syncBlocked, "PermissionGuard strictly blocks /api/v1/sync with HTTP 403");

// 5.5 GET read request ALLOWED
$getAllowed = false;
try {
    PermissionGuard::assertNotImpersonatingWrite($impersonatingClaims, 'GET', '/api/v1/students/list', false);
    $getAllowed = true;
} catch (RuntimeException) {
    $getAllowed = false;
}
assertTest($getAllowed, "PermissionGuard allows GET inspection requests without error");

// 5.6 Normal staff operator (is_impersonating = false) is NOT blocked
$normalStaffClaims = [
    'sub'              => 'staff-uuid-123',
    'role'             => 'teacher',
    'is_impersonating' => false,
    'tenant_id'        => $mockTenant['id']
];
$normalStaffAllowed = false;
try {
    PermissionGuard::assertNotImpersonatingWrite($normalStaffClaims, 'POST', '/api/v1/grades/submit', false);
    $normalStaffAllowed = true;
} catch (RuntimeException) {
    $normalStaffAllowed = false;
}
assertTest($normalStaffAllowed, "PermissionGuard allows normal staff (is_impersonating = false) mutations");

// Restore original platform_content rows so test runs never pollute live/dev DB
foreach (['terms_of_service' => $origTosRow, 'faqs' => $origFaqRow] as $restoreSlug => $origRow) {
    if (is_array($origRow)) {
        $pdo->prepare("
            UPDATE platform_content
            SET title = :title, content_json = :content, last_updated_at = :ts, published_by = :by
            WHERE document_slug = :slug
        ")->execute([
            ':title'   => $origRow['title'],
            ':content' => $origRow['content_json'],
            ':ts'      => $origRow['last_updated_at'],
            ':by'      => $origRow['published_by'],
            ':slug'    => $restoreSlug,
        ]);
    }
}

// -------------------------------------------------------------
// SUMMARY
// -------------------------------------------------------------
echo "\n=========================================================\n";
echo "  SUMMARY: {$passed} PASSED, {$failed} FAILED\n";
echo "=========================================================\n";

if ($failed > 0) {
    exit(1);
}
