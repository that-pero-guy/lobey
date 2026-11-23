<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/src/Core/Autoloader.php';
\Lobey\Core\Autoloader::register();
\Lobey\Core\Env::load(dirname(__DIR__) . '/.env');

use Lobey\Core\AIUsageTracker;
use Lobey\Core\Env;
use Lobey\Core\PermissionGuard;
use Lobey\Database\Phase12Migrator;
use Lobey\Database\TenantDB;
use Lobey\Modules\Bursary\CompanyPaystackService;
use Lobey\Modules\Bursary\TokenPurchaseService;
use Lobey\Modules\Migration\AiMigrationAdvisor;

echo "=========================================================\n";
echo "  LOBEY OS — TOKEN PURCHASE FLOW & LIFECYCLE VERIFICATION\n";
echo "=========================================================\n\n";

$pdo = new PDO(
    'mysql:host=' . Env::get('DB_HOST', '127.0.0.1') . ';dbname=' . Env::get('DB_NAME', 'lobey_os'),
    Env::get('DB_USER', 'root'),
    Env::get('DB_PASS', ''),
    [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]
);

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

// Ensure Phase 12 schema
Phase12Migrator::ensure($pdo);

// Setup test tenant
$testTid = '00000000-0000-4000-8000-000000000888';
$pdo->prepare("
    INSERT INTO tenants (id, subdomain, school_name, curriculum_preset_id, plan_slug, verification_status, updated_at)
    VALUES (:id, 'tokenflow-test', 'Token Flow Academy', 'curr-ng-nerdc-01', 'enterprise', 'verified', :now)
    ON DUPLICATE KEY UPDATE school_name = VALUES(school_name)
")->execute([':id' => $testTid, ':now' => (int)(microtime(true)*1000)]);

// Clean slate for test tenant
$pdo->prepare("DELETE FROM ai_usage WHERE tenant_id = :tid")->execute([':tid' => $testTid]);
$pdo->prepare("DELETE FROM audit_log WHERE tenant_id = :tid")->execute([':tid' => $testTid]);

// -------------------------------------------------------------
// STEP 1: Package Configuration & Rates
// -------------------------------------------------------------
echo "\n--- TEST SUITE 1: Package Configuration & Rates ---\n";
$purchaseSvc = new TokenPurchaseService($pdo);
$pkgs = $purchaseSvc->listPackages();

assertCondition(count($pkgs) >= 3, "Available packages list has at least 3 tiers");

$starter = null;
$growth = null;
$enterprise = null;
foreach ($pkgs as $p) {
    if ($p['id'] === 'pack_500') $starter = $p;
    if ($p['id'] === 'pack_2000') $growth = $p;
    if ($p['id'] === 'pack_10000') $enterprise = $p;
}

assertCondition($starter !== null && $starter['tokens'] === 500 && $starter['price_ngn'] === 2500, "Starter Pack: 500 tokens = ₦2,500");
assertCondition($growth !== null && $growth['tokens'] === 2000 && $growth['price_ngn'] === 8000, "Growth Pack: 2,000 tokens = ₦8,000");
assertCondition($enterprise !== null && $enterprise['tokens'] === 10000 && $enterprise['price_ngn'] === 30000, "Enterprise Pack: 10,000 tokens = ₦30,000");

// -------------------------------------------------------------
// STEP 2: Central Company Paystack Configuration
// -------------------------------------------------------------
echo "\n--- TEST SUITE 2: Central Company Paystack Config ---\n";
$companyPaystack = new CompanyPaystackService($pdo);
$cfg = $companyPaystack->getPublicConfig();

assertCondition(isset($cfg['public_key']), "Public Paystack key configured");
assertCondition(isset($cfg['is_test_mode']), "Test mode flag accessible");
assertCondition($cfg['settlement_account'] === 'Lobey OS Central Platform', "Settles into Central Lobey OS Platform Operations (zero school split)");

// -------------------------------------------------------------
// STEP 3: Company Paystack Initialization
// -------------------------------------------------------------
echo "\n--- TEST SUITE 3: Company Paystack Initialization ---\n";
$initResult = $companyPaystack->initializePurchase(
    $testTid,
    2000,
    'bursar@tokenflow.edu.ng',
    'https://tokenflow-test.lobey.local/?tab=settings',
    'bursar@tokenflow.edu.ng'
);

assertCondition(!empty($initResult['reference']), "Transaction reference generated");
assertCondition(str_starts_with($initResult['reference'], 'LBY-TOK-'), "Reference prefix is 'LBY-TOK-'");
assertCondition((int)$initResult['amount_ngn'] === 8000, "NGN amount correctly calculated for 2,000 tokens (₦8,000)");
assertCondition($initResult['tokens'] === 2000, "Tokens amount tracked (2,000)");

// Verify custom amount initialization (e.g. 350 tokens)
$customInit = $companyPaystack->initializePurchase(
    $testTid,
    350,
    'owner@tokenflow.edu.ng',
    'https://tokenflow-test.lobey.local/?tab=settings',
    'owner@tokenflow.edu.ng'
);
assertCondition((int)$customInit['amount_ngn'] === (int)round(350 * 4.5), "Custom token price calculated at standard rate (₦4.5/token)");

// Verify audit trail for initialization
$initAudit = $pdo->prepare("SELECT * FROM audit_log WHERE tenant_id = :tid AND action = 'ai_tokens_checkout_initiated' ORDER BY created_at DESC LIMIT 1");
$initAudit->execute([':tid' => $testTid]);
$auditRow = $initAudit->fetch(PDO::FETCH_ASSOC);
assertCondition($auditRow !== false, "audit_log recorded ai_tokens_checkout_initiated");

// -------------------------------------------------------------
// STEP 4: Paystack Verification & Ledger Credit
// -------------------------------------------------------------
echo "\n--- TEST SUITE 4: Paystack Verification & Credit ---\n";
$verifyResult = $companyPaystack->verifyPurchase($initResult['reference'], $testTid);

assertCondition($verifyResult['status'] === 'ok', "Verification succeeded");
assertCondition($verifyResult['tokens_added'] === 2000, "2,000 tokens added to tenant");
assertCondition($verifyResult['new_balance'] === 2000, "Tenant balance is now 2,000");

// Verify double-credit prevention (idempotency)
$secondVerify = $companyPaystack->verifyPurchase($initResult['reference'], $testTid);
assertCondition(!empty($secondVerify['already_credited']), "Duplicate verification recognizes order is already credited");
assertCondition($secondVerify['new_balance'] === 2000, "Duplicate verification does not double-credit (balance remains 2,000)");

// -------------------------------------------------------------
// STEP 5: Instant Simulated / Offline Sandbox Top-Up
// -------------------------------------------------------------
echo "\n--- TEST SUITE 5: Instant Simulated Sandbox Top-Up ---\n";
$simOrderRef = 'SIM-' . bin2hex(random_bytes(6));
$simResult = $purchaseSvc->recordPurchase(
    $testTid,
    500,
    $simOrderRef,
    'simulated',
    'admin@tokenflow.edu.ng'
);

assertCondition($simResult['status'] === 'ok', "Simulated purchase completed");
assertCondition($simResult['tokens_added'] === 500, "500 tokens credited");
assertCondition($simResult['new_balance'] === 2500, "Tenant balance updated from 2,000 to 2,500");

// Check audit log for simulated purchase
$simAudit = $pdo->prepare("SELECT * FROM audit_log WHERE tenant_id = :tid AND action = 'ai_tokens_purchased' ORDER BY created_at DESC LIMIT 1");
$simAudit->execute([':tid' => $testTid]);
$simAuditRow = $simAudit->fetch(PDO::FETCH_ASSOC);
assertCondition($simAuditRow !== false && $simAuditRow['actor'] === 'admin@tokenflow.edu.ng', "audit_log recorded ai_tokens_purchased with admin actor");

// -------------------------------------------------------------
// STEP 6: AI Consumption, Depletion & Quota Enforcement
// -------------------------------------------------------------
echo "\n--- TEST SUITE 6: AI Consumption & Quota Enforcement ---\n";
$tracker = new AIUsageTracker($pdo);

// Consume 1,000 tokens
$tracker->addTokens($testTid, 1000);
$remAfterUse = $tracker->getRemaining($testTid);
assertCondition($remAfterUse === 1500, "Balance reduced by 1,000 (remaining: 1,500)");

// Consume remaining 1,500 tokens
$tracker->addTokens($testTid, 1500);
$remZero = $tracker->getRemaining($testTid);
assertCondition($remZero === 0, "Balance reduced to exactly 0");

// Verify AI action is blocked with HTTP 400 when quota is 0
$tenantDb = new TenantDB($pdo, $testTid);
$advisor = new AiMigrationAdvisor($tenantDb, '', ['role' => 'school_owner', 'email' => 'owner@tokenflow.edu.ng'], $testTid);

$blocked = false;
try {
    $advisor->analyzeSchemaForMigration([
        ['table_name' => 'students', 'headers' => ['name', 'admission_no'], 'sample_rows' => []]
    ]);
} catch (RuntimeException $e) {
    if ($e->getCode() === 400 && str_contains($e->getMessage(), 'quota exhausted')) {
        $blocked = true;
    }
}
assertCondition($blocked, "AI action blocked with 400 when quota is exhausted");

// Verify quota exhausted audit log
$qAudit = $pdo->prepare("SELECT * FROM audit_log WHERE tenant_id = :tid AND action = 'ai_quota_exhausted' ORDER BY created_at DESC LIMIT 1");
$qAudit->execute([':tid' => $testTid]);
assertCondition($qAudit->fetch(PDO::FETCH_ASSOC) !== false, "audit_log recorded ai_quota_exhausted");

// Top up again with Growth Pack (2,000 tokens)
$topupResult = $purchaseSvc->recordPurchase(
    $testTid,
    2000,
    'TOPUP-' . bin2hex(random_bytes(4)),
    'company_paystack',
    'bursar@tokenflow.edu.ng'
);
assertCondition($topupResult['new_balance'] === 2000, "After top-up, balance restored to 2,000 tokens");

// Now AI action succeeds!
$mapResult = $advisor->analyzeSchemaForMigration([
    ['table_name' => 'students_list', 'headers' => ['username', 'first_name', 'last_name'], 'sample_rows' => []]
]);
assertCondition(!empty($mapResult['mappings']), "AI action resumes smoothly after token top-up");

// -------------------------------------------------------------
// STEP 7: Security & Validation Guards
// -------------------------------------------------------------
echo "\n--- TEST SUITE 7: Security & Validation Guards ---\n";

// Reject 0 tokens
$zeroRejected = false;
try {
    $companyPaystack->initializePurchase($testTid, 0, 'bursar@tokenflow.edu.ng', '', 'bursar@tokenflow.edu.ng');
} catch (InvalidArgumentException $e) {
    $zeroRejected = true;
}
assertCondition($zeroRejected, "Reject 0 token quantity with InvalidArgumentException");

// Reject negative tokens
$negRejected = false;
try {
    $companyPaystack->initializePurchase($testTid, -500, 'bursar@tokenflow.edu.ng', '', 'bursar@tokenflow.edu.ng');
} catch (InvalidArgumentException $e) {
    $negRejected = true;
}
assertCondition($negRejected, "Reject negative token quantity with InvalidArgumentException");

// Clean up test data
$pdo->prepare("DELETE FROM ai_usage WHERE tenant_id = :tid")->execute([':tid' => $testTid]);
$pdo->prepare("DELETE FROM audit_log WHERE tenant_id = :tid")->execute([':tid' => $testTid]);
$pdo->prepare("DELETE FROM tenants WHERE id = :tid")->execute([':tid' => $testTid]);

echo "\n=========================================================\n";
echo "  SUMMARY: {$passed} Passed, {$failed} Failed\n";
echo "=========================================================\n";

if ($failed > 0) {
    exit(1);
}
