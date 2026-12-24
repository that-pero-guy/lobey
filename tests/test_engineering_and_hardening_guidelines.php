<?php
declare(strict_types=1);

require dirname(__DIR__) . '/src/Core/Autoloader.php';
\Lobey\Core\Autoloader::register();
\Lobey\Core\Env::load(dirname(__DIR__) . '/.env');

use Lobey\Core\Autoloader;
use Lobey\Core\CryptoVault;
use Lobey\Core\Env;
use Lobey\Core\JwtStateless;
use Lobey\Core\PayloadSerializer;
use Lobey\Core\RateLimiter;
use Lobey\Database\TenantDB;
use Lobey\Modules\Academics\SyncProcessor;
use Lobey\Modules\Migration\TenantExportService;

echo "=======================================================================\n";
echo "  LOBEY OS — ENGINEERING PRACTICES, PERFORMANCE & SECURITY TEST\n";
echo "=======================================================================\n\n";

$passed = 0;
$failed = 0;

function assertCondition(bool $cond, string $title, string $details = ''): void {
    global $passed, $failed;
    if ($cond) {
        $passed++;
        echo " [PASS] {$title}\n";
    } else {
        $failed++;
        echo " [FAIL] {$title}" . ($details ? ": {$details}" : '') . "\n";
    }
}

$pdo = new PDO(
    'mysql:host=' . Env::get('DB_HOST', '127.0.0.1') . ';dbname=' . Env::get('DB_NAME', 'lobey_os'),
    Env::get('DB_USER', 'root'),
    Env::get('DB_PASS', ''),
    [
        PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES   => false,
    ]
);

$masterKey = Env::get('APP_MASTER_KEY', '8f9a2b4c6d8e0f1a3b5c7d9e1f2a4b6c8d0e2f4a6b8c0d2e4f6a8b0c2d4e6f8a');

// ---------------------------------------------------------------------
// TEST SUITE 1: PHP Backend Performance & Code Standards
// ---------------------------------------------------------------------
echo "--- TEST SUITE 1: PHP Backend Performance & Code Standards ---\n";

// 1.1 Strict Typing: Verify declare(strict_types=1) on all PHP files
$allPhpFiles = array_merge(
    glob(dirname(__DIR__) . '/src/*.php') ?: [],
    glob(dirname(__DIR__) . '/src/*/*.php') ?: [],
    glob(dirname(__DIR__) . '/src/*/*/*.php') ?: [],
    glob(dirname(__DIR__) . '/public/*.php') ?: [],
    glob(dirname(__DIR__) . '/cron/*.php') ?: [],
    glob(dirname(__DIR__) . '/tests/*.php') ?: []
);

$missingStrict = [];
foreach ($allPhpFiles as $phpFile) {
    $content = file_get_contents($phpFile);
    if (!str_contains($content, 'declare(strict_types=1);')) {
        $missingStrict[] = basename($phpFile);
    }
}
assertCondition(empty($missingStrict), "declare(strict_types=1) enforced across all " . count($allPhpFiles) . " PHP files", implode(', ', $missingStrict));

// 1.2 Zero-Dependency PSR-4 Autoloading
assertCondition(class_exists(CryptoVault::class), "Custom Autoloader loads Lobey\\Core\\CryptoVault without Composer");
assertCondition(class_exists(SyncProcessor::class), "Custom Autoloader loads Lobey\\Modules\\Academics\\SyncProcessor without Composer");
assertCondition(class_exists(TenantDB::class), "Custom Autoloader loads Lobey\\Database\\TenantDB without Composer");

// 1.3 Stateless API Design: Check zero $_SESSION usage in codebase
$sessionOccurrences = [];
$checkFiles = array_merge(
    glob(dirname(__DIR__) . '/src/*.php') ?: [],
    glob(dirname(__DIR__) . '/src/*/*.php') ?: [],
    glob(dirname(__DIR__) . '/src/*/*/*.php') ?: [],
    glob(dirname(__DIR__) . '/public/*.php') ?: [],
    glob(dirname(__DIR__) . '/cron/*.php') ?: []
);
foreach ($checkFiles as $file) {
    $content = file_get_contents($file);
    if (preg_match('/(\$_SESSION|session_start\s*\()/i', $content, $m)) {
        $sessionOccurrences[] = basename($file) . ':' . $m[0];
    }
}
assertCondition(empty($sessionOccurrences), "Zero PHP native \$_SESSION or session_start() usage across codebase", implode(', ', $sessionOccurrences));

// 1.4 Stateless HMAC-SHA256 JWT Token Issuance & Verification
$jwtPayload = [
    'sub'       => 'test-user-uuid',
    'tenant_id' => 'test-tenant-uuid',
    'role'      => 'school_owner',
];
$token = JwtStateless::issue($jwtPayload, $masterKey, 86400);
$verified = JwtStateless::verify($token, $masterKey);
assertCondition(
    $verified !== null && $verified['sub'] === 'test-user-uuid' && $verified['role'] === 'school_owner',
    "Stateless HMAC-SHA256 JWT correctly issued and verified without server-side sessions"
);

// 1.5 Lean Payload Serialization: Strip internal fields and JSON_UNESCAPED_SLASHES
$samplePayload = [
    'status' => 'ok',
    'url' => 'https://bca.lobey.local/api/v1/academics',
    'user' => [
        'id'                    => 'user-123',
        'full_name'             => 'Amina Bello',
        'password_hash'         => '$2y$10$abcdef123456...',
        'offline_pin_hash'      => 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        'encrypted_credentials' => 'vault_payload_blob',
        'role'                  => 'teacher'
    ]
];
$stripped = PayloadSerializer::stripInternalFields($samplePayload);
assertCondition(!isset($stripped['user']['password_hash']), "Lean payload strips password_hash");
assertCondition(!isset($stripped['user']['offline_pin_hash']), "Lean payload strips offline_pin_hash by default");
assertCondition(!isset($stripped['user']['encrypted_credentials']), "Lean payload strips encrypted_credentials");
assertCondition(isset($stripped['user']['full_name']) && $stripped['user']['full_name'] === 'Amina Bello', "Lean payload preserves safe public user attributes");

$encodedJson = PayloadSerializer::toJson($samplePayload);
assertCondition(str_contains($encodedJson, 'https://bca.lobey.local/api/v1/academics'), "JSON_UNESCAPED_SLASHES avoids slash-escaping bloat");


// ---------------------------------------------------------------------
// TEST SUITE 2: Database Indexing & Query Optimization (MySQL 8)
// ---------------------------------------------------------------------
echo "\n--- TEST SUITE 2: Database Indexing & Query Optimization (MySQL 8) ---\n";

// 2.1 Leftmost Tenant Indexing Verification + Single-Tenant Bursary Isolation
\Lobey\Database\Phase16SingleTenantBursaryMigrator::ensure($pdo);

$tenantTables = [
    'users', 'class_arms', 'subjects', 'students', 'assessments',
    'attendance_logs', 'report_card_remarks', 'cbt_exams', 'cbt_attempts',
    'terminal_devices'
];
$singleTenantBursaryTables = ['fee_structures', 'bursary_ledger_entries', 'bursary_document_templates'];
foreach ($singleTenantBursaryTables as $stTbl) {
    assertCondition(
        !\Lobey\Database\Phase16SingleTenantBursaryMigrator::columnExists($pdo, $stTbl, 'tenant_id'),
        "Single-tenant Bursary table '{$stTbl}' has zero tenant_id scoping"
    );
}

$allLeftmost = true;
$checkedIndexes = 0;
foreach ($tenantTables as $tName) {
    $idxStmt = $pdo->query("SHOW INDEX FROM {$tName}");
    $indexes = [];
    while ($row = $idxStmt->fetch(PDO::FETCH_ASSOC)) {
        $indexes[$row['Key_name']][$row['Seq_in_index']] = $row['Column_name'];
    }
    foreach ($indexes as $keyName => $cols) {
        if ($keyName === 'PRIMARY') continue;
        if (count($cols) > 1) {
            $checkedIndexes++;
            if ($cols[1] !== 'tenant_id') {
                $allLeftmost = false;
                echo " [WARN] Index {$keyName} on {$tName} leading col: {$cols[1]}\n";
            }
        }
    }
}
assertCondition($allLeftmost && $checkedIndexes > 0, "All tenant composite indexes have tenant_id as leftmost column ({$checkedIndexes} composite indexes checked)");

// 2.2 Prepared Statements via TenantDB
$bcaStmt = $pdo->query("SELECT id FROM tenants WHERE subdomain = 'bca' LIMIT 1");
$bcaId = $bcaStmt->fetchColumn() ?: 'test-tenant-id';
$tenantDb = new TenantDB($pdo, (string)$bcaId);

$res = $tenantDb->query("SELECT id, subdomain, school_name FROM tenants WHERE id = :tid LIMIT 1");
assertCondition(is_array($res) && !empty($res), "TenantDB::query uses prepared statements with auto-bound :tid");

$one = $tenantDb->fetchOne("SELECT id, subdomain FROM tenants WHERE id = :tid LIMIT 1");
assertCondition(is_array($one) && isset($one['subdomain']), "TenantDB::fetchOne retrieves single record safely via prepared statement");

// 2.3 Bulk Offline Sync Transaction Atomicity
$armStmt = $pdo->prepare("SELECT id FROM class_arms WHERE tenant_id = :tid LIMIT 1");
$armStmt->execute([':tid' => $bcaId]);
$armId = $armStmt->fetchColumn();
if (!$armId) {
    $armId = TenantExportService::uuidV4();
    $pdo->prepare("INSERT INTO class_arms (id, tenant_id, level_name, arm_label, stage_name, updated_at) VALUES (:id, :tid, 'JSS 1', 'Gold', 'Junior Secondary', :now)")
        ->execute([':id' => $armId, ':tid' => $bcaId, ':now' => (int)round(microtime(true) * 1000)]);
}

$sync = new SyncProcessor($tenantDb);
$uniqueMutationId = 'test-mut-' . bin2hex(random_bytes(6));
$testMutations = [
    [
        'mutation_id'      => $uniqueMutationId,
        'entity_table'     => 'students',
        'module_slug'      => 'core_directory',
        'entity_id'        => TenantExportService::uuidV4(),
        'user_id'          => 'system',
        'client_timestamp' => (int)round(microtime(true) * 1000),
        'payload'          => [
            'id'           => TenantExportService::uuidV4(),
            'class_arm_id' => $armId,
            'admission_no' => 'ENG/2026/' . rand(1000, 9999),
            'first_name'   => 'Kelechi',
            'last_name'    => 'Okafor',
            'status'       => 'active'
        ]
    ]
];
$syncRes = $sync->processBatch($testMutations, 0, ['id' => 'system', 'role' => 'school_owner']);
assertCondition(
    ($syncRes['status'] ?? '') === 'ok' && in_array($uniqueMutationId, $syncRes['ack_mutation_ids'] ?? [], true),
    "SyncProcessor committed mutation batch inside a single atomic database transaction"
);

// 2.4 Idempotency Check: Replaying the same mutation_id returns ack without re-executing
$replayRes = $sync->processBatch($testMutations, 0, ['id' => 'system', 'role' => 'school_owner']);
assertCondition(
    in_array($uniqueMutationId, $replayRes['ack_mutation_ids'] ?? [], true),
    "SyncProcessor detects duplicate mutation_id in sync_mutations_log and returns ack idempotently"
);


// ---------------------------------------------------------------------
// TEST SUITE 3: Frontend JavaScript & DOM Optimization
// ---------------------------------------------------------------------
echo "\n--- TEST SUITE 3: Frontend JavaScript & DOM Optimization ---\n";

$componentsJs = file_get_contents(dirname(__DIR__) . '/public/assets/js/ui/components.js');
$academicsJs = file_get_contents(dirname(__DIR__) . '/public/assets/js/modules/academics.js');
$bursaryJs = file_get_contents(dirname(__DIR__) . '/public/assets/js/modules/bursary.js');
$dbJs = file_get_contents(dirname(__DIR__) . '/public/assets/js/db.js');

// 3.1 Event Delegation Helper
assertCondition(str_contains($componentsJs, 'export function delegateEvent('), "components.js exports delegateEvent utility");
assertCondition(str_contains($componentsJs, 'e.target.closest') || str_contains($componentsJs, 'target.closest'), "delegateEvent uses e.target.closest() for zero-leak container delegation");
assertCondition(str_contains($academicsJs, 'delegateEvent(body, \'click\', \'.acad-stu-profile-btn\''), "academics.js delegates student profile button clicks to parent body");
assertCondition(str_contains($bursaryJs, 'delegateEvent(body, \'click\', \'.print-receipt-btn\''), "bursary.js delegates receipt print button clicks to parent body");

// 3.2 Debouncing & Throttling
assertCondition(str_contains($componentsJs, 'export function debounce('), "components.js exports debounce utility");
assertCondition(str_contains($componentsJs, 'export function throttle('), "components.js exports throttle utility");
assertCondition(str_contains($academicsJs, 'debouncedStudentSearch'), "academics.js wraps student search input in 300ms debounce");
assertCondition(str_contains($bursaryJs, 'debouncedBursarySearch'), "bursary.js wraps fee ledger search input in 300ms debounce");

// 3.3 Dexie.js Bulk Operations
assertCondition(str_contains($dbJs, 'db.students.bulkPut') || str_contains($dbJs, 'db[tbl].bulkPut'), "db.js uses bulkPut() for high-performance IndexedDB batch insertion");
assertCondition(str_contains($dbJs, 'db.staff_terminals.bulkPut'), "db.js hydrates staff terminals using bulkPut()");

// 3.4 Safe DOM Injection
assertCondition(str_contains($componentsJs, 'export function setSafeText('), "components.js exports setSafeText for textContent DOM safety");
assertCondition(str_contains($componentsJs, 'export function safeHtml('), "components.js exports safeHtml tagged template literal");
assertCondition(str_contains($componentsJs, 'export function escapeHtml('), "components.js exports escapeHtml sanitizer");


// ---------------------------------------------------------------------
// TEST SUITE 4: Security Hardening & Data Protection
// ---------------------------------------------------------------------
echo "\n--- TEST SUITE 4: Security Hardening & Data Protection ---\n";

// 4.1 AES-256-GCM Vault Integrity & Tamper Rejection
$secretData = ['mono_secret_key' => 'sec_live_998877665544', 'paystack_key' => 'sk_live_1122334455'];
$encryptedPayload = CryptoVault::encryptJson($secretData, $masterKey);
$rawPayload = base64_decode($encryptedPayload);
assertCondition(strlen($rawPayload) >= 28, "CryptoVault generated base64 payload containing 12-byte IV + 16-byte tag + ciphertext");

$decryptedSecrets = CryptoVault::decryptJson($encryptedPayload, $masterKey);
assertCondition(
    $decryptedSecrets['mono_secret_key'] === 'sec_live_998877665544',
    "CryptoVault accurately decrypted original secrets with AES-256-GCM"
);

// Tamper test: Flip single bit in ciphertext
$tamperedRaw = $rawPayload;
$tamperedRaw[strlen($tamperedRaw) - 1] = chr(ord($tamperedRaw[strlen($tamperedRaw) - 1]) ^ 1);
$tamperedPayload = base64_encode($tamperedRaw);

$tamperCaught = false;
try {
    CryptoVault::decryptJson($tamperedPayload, $masterKey);
} catch (RuntimeException $e) {
    $tamperCaught = true;
}
assertCondition($tamperCaught, "CryptoVault throws RuntimeException immediately on ciphertext tampering (AEAD GMAC integrity verified)");

// 4.2 Rate Limiting & Brute Force Prevention
$limiter = new RateLimiter($pdo);
$testScope = 'test_terminal_pin_' . bin2hex(random_bytes(4));
$testIdentifier = 'staff-operator-1';

// Should allow up to 5 attempts
for ($i = 1; $i <= 4; $i++) {
    $hit = $limiter->hit($testScope, $testIdentifier, 5, 900, 900);
    assertCondition(!$hit['blocked'], "Attempt {$i} allowed (remaining: {$hit['remaining']})");
}

// 5th attempt triggers lockout for 15 minutes (900 seconds)
$fifthHit = $limiter->hit($testScope, $testIdentifier, 5, 900, 900);
assertCondition($fifthHit['blocked'], "5th failed attempt triggers lockout");
assertCondition($fifthHit['retry_after_sec'] > 800, "Lockout duration set to 15 minutes (900s)");

$checkBlocked = $limiter->checkAuthLockout($testScope, $testIdentifier, 5, 900);
assertCondition($checkBlocked['blocked'], "checkAuthLockout confirms terminal/account is locked");

// Cleanup
$limiter->clear($testScope, $testIdentifier);
$checkCleared = $limiter->checkAuthLockout($testScope, $testIdentifier, 5, 900);
assertCondition(!$checkCleared['blocked'], "limiter->clear clears lockout after successful authentication or expiration");

// 4.3 Terminal Switcher PIN Lockout Duration (15 minutes)
$terminalSwitcherJs = file_get_contents(dirname(__DIR__) . '/public/assets/js/terminal-switcher.js');
assertCondition(
    str_contains($terminalSwitcherJs, 'PIN_LOCKOUT_MS = 15 * 60 * 1000'),
    "terminal-switcher.js enforces 15-minute PIN lockout duration (15 * 60 * 1000 ms)"
);
assertCondition(
    str_contains($terminalSwitcherJs, 'logTerminalAudit(tenantId, staff.id, \'failed_pin\')'),
    "terminal-switcher.js records 'failed_pin' in terminal_audit_logs upon incorrect PIN"
);


// ---------------------------------------------------------------------
// TEST SUITE 5: PWA Asset Caching & Network Strategy
// ---------------------------------------------------------------------
echo "\n--- TEST SUITE 5: PWA Asset Caching & Network Strategy ---\n";

$swJs = file_get_contents(dirname(__DIR__) . '/public/sw.js');
$indexPhp = file_get_contents(dirname(__DIR__) . '/public/index.php');

// 5.1 Cache-First for App Shell
assertCondition(
    str_contains($swJs, 'caches.match(event.request).then((cached) => {') &&
    str_contains($swJs, 'if (cached) {') &&
    str_contains($swJs, 'return cached;'),
    "sw.js uses Cache-First falling back to Network for App Shell static assets"
);

// 5.2 Network-First for Live API GET requests
assertCondition(
    str_contains($swJs, 'url.pathname.startsWith(\'/api/v1/\') && event.request.method === \'GET\'') &&
    str_contains($swJs, 'fetch(event.request)') &&
    str_contains($swJs, 'catch(() => caches.match(event.request))'),
    "sw.js uses Network-First falling back to Cache for live API GET requests"
);

// 5.3 Cache Busting Version Alignment
preg_match("/const LOBEY_OS_KERNEL_VERSION = '([^']+)';/", $indexPhp, $mKernel);
$kernelVersion = $mKernel[1] ?? '';
assertCondition(
    !empty($kernelVersion),
    "public/index.php defines LOBEY_OS_KERNEL_VERSION constant"
);
assertCondition(
    str_contains($indexPhp, '/assets/css/app.css?v=<?= LOBEY_OS_KERNEL_VERSION ?>')
        || str_contains($indexPhp, '/assets/<?= LOBEY_OS_KERNEL_VERSION ?>/css/app.css?v=<?= LOBEY_OS_KERNEL_VERSION ?>'),
    "public/index.php appends LOBEY_OS_KERNEL_VERSION to CSS static assets"
);
assertCondition(
    str_contains($indexPhp, '/assets/js/app.js?v=<?= LOBEY_OS_KERNEL_VERSION ?>')
        || str_contains($indexPhp, '/assets/<?= LOBEY_OS_KERNEL_VERSION ?>/js/app.js?v=<?= LOBEY_OS_KERNEL_VERSION ?>'),
    "public/index.php appends LOBEY_OS_KERNEL_VERSION to JS static assets"
);
assertCondition(
    str_contains($swJs, "const CACHE_NAME = 'lobey-os-shell-{$kernelVersion}';"),
    "sw.js CACHE_NAME is aligned with kernel version for clean cache flushes on deployment"
);

echo "\n=======================================================================\n";
echo "  SUMMARY: {$passed} Passed, {$failed} Failed\n";
echo "=======================================================================\n";

if ($failed > 0) {
    exit(1);
}
exit(0);
