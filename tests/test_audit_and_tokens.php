<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/src/Core/Autoloader.php';
\Lobey\Core\Autoloader::register();
\Lobey\Core\Env::load(dirname(__DIR__) . '/.env');

use Lobey\Core\AIUsageTracker;
use Lobey\Core\PermissionGuard;
use Lobey\Core\RateLimiter;
use Lobey\Database\Phase12Migrator;
use Lobey\Database\TenantDB;
use Lobey\Modules\Bursary\TokenPurchaseService;
use Lobey\Modules\Migration\AiMigrationAdvisor;

echo "=========================================================\n";
echo "  LOBEY OS — AUDIT, RATE LIMITER & TOKEN TRACKER VERIFICATION\n";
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
// TEST 1: Schema & Migrator
// -------------------------------------------------------------
echo "\n--- TEST SUITE 1: Phase 12 Migrations & Schema ---\n";
$migResult = Phase12Migrator::ensure($pdo);
assertTest($migResult === true, "Phase12Migrator::ensure() succeeds");

$tAudit = $pdo->query("SHOW TABLES LIKE 'audit_log'")->fetchAll();
assertTest(!empty($tAudit), "audit_log table exists");

$tUsage = $pdo->query("SHOW TABLES LIKE 'ai_usage'")->fetchAll();
assertTest(!empty($tUsage), "ai_usage table exists");

$tRate = $pdo->query("SHOW TABLES LIKE 'rate_limits'")->fetchAll();
assertTest(!empty($tRate), "rate_limits table exists");

$vBal = $pdo->query("SHOW FULL TABLES WHERE Table_type = 'VIEW' AND Tables_in_lobey_os = 'tenant_token_balance'")->fetchAll();
assertTest(!empty($vBal), "tenant_token_balance view exists");

// -------------------------------------------------------------
// TEST 2: PermissionGuard & Audit Logging
// -------------------------------------------------------------
echo "\n--- TEST SUITE 2: PermissionGuard & Audit Logging ---\n";
$testTid = '00000000-0000-4000-8000-000000000001';
$fakeSessionTid = '00000000-0000-4000-8000-000000000002';

// 2a. Tenant Mismatch Guard
$tenantMismatchCaught = false;
try {
    new PermissionGuard($pdo, $testTid, 'school_owner', $fakeSessionTid, 'attacker@test.com');
} catch (RuntimeException $e) {
    if ($e->getMessage() === 'Tenant mismatch') {
        $tenantMismatchCaught = true;
    }
}
assertTest($tenantMismatchCaught, "PermissionGuard blocks tenant mismatch and throws RuntimeException");

// Verify audit_log entry for mismatch
$stmt = $pdo->prepare("SELECT * FROM audit_log WHERE tenant_id = :tid AND action = 'rbac_tenant_mismatch' ORDER BY created_at DESC LIMIT 1");
$stmt->execute([':tid' => $testTid]);
$auditRow = $stmt->fetch(PDO::FETCH_ASSOC);
assertTest($auditRow !== false && $auditRow['actor'] === 'attacker@test.com', "audit_log recorded rbac_tenant_mismatch with correct actor");

// 2b. Role-Based Denial Guard (teacher attempting smart_migrate)
$guardTeacher = new PermissionGuard($pdo, $testTid, 'teacher', $testTid, 'teacher@test.com');
$rbacDeniedCaught = false;
try {
    $guardTeacher->assert('smart_migrate');
} catch (RuntimeException $e) {
    if (str_contains($e->getMessage(), 'Permission denied for action: smart_migrate')) {
        $rbacDeniedCaught = true;
    }
}
assertTest($rbacDeniedCaught, "PermissionGuard blocks teacher from smart_migrate and throws RuntimeException");

$stmt = $pdo->prepare("SELECT * FROM audit_log WHERE tenant_id = :tid AND action = 'rbac_denied' ORDER BY created_at DESC LIMIT 1");
$stmt->execute([':tid' => $testTid]);
$auditDenial = $stmt->fetch(PDO::FETCH_ASSOC);
assertTest($auditDenial !== false && $auditDenial['actor'] === 'teacher@test.com', "audit_log recorded rbac_denied for teacher");

// 2c. Owner / Principal Permitted
$guardOwner = new PermissionGuard($pdo, $testTid, 'school_owner', $testTid, 'owner@test.com');
$ownerOk = true;
try {
    $guardOwner->assert('smart_migrate');
} catch (Throwable) {
    $ownerOk = false;
}
assertTest($ownerOk, "PermissionGuard allows school_owner for smart_migrate");

// -------------------------------------------------------------
// TEST 3: RateLimiter (Sliding Window & Auth Lockout)
// -------------------------------------------------------------
echo "\n--- TEST SUITE 3: RateLimiter ---\n";
$limiter = new RateLimiter($pdo);
$rateKey = "test_ai_limiter:" . bin2hex(random_bytes(4));

$limiter->clearKey($rateKey);
$hit1 = false; $hit2 = false; $hit3 = false; $hit4Blocked = false;

try { $limiter->enforce($rateKey, 3, 60); $hit1 = true; } catch (Throwable) {}
try { $limiter->enforce($rateKey, 3, 60); $hit2 = true; } catch (Throwable) {}
try { $limiter->enforce($rateKey, 3, 60); $hit3 = true; } catch (Throwable) {}
try { $limiter->enforce($rateKey, 3, 60); } catch (RuntimeException $e) {
    if ($e->getMessage() === 'Rate limit exceeded') {
        $hit4Blocked = true;
    }
}
assertTest($hit1 && $hit2 && $hit3 && $hit4Blocked, "RateLimiter sliding window allows max (3) and blocks 4th request with 429");

// Polymorphic check(key, max, seconds) test
$polyKey = "test_poly:" . bin2hex(random_bytes(4));
$polyThrows = false;
$limiter->enforce($polyKey, 1, 60);
try {
    $limiter->check($polyKey, 1, 60); // 2nd call should exceed limit of 1
} catch (RuntimeException $e) {
    $polyThrows = true;
}
assertTest($polyThrows, "RateLimiter polymorphic check(key, max, seconds) throws when limit exceeded");

// Auth lockout test
$authScope = 'test_auth';
$authId = 'user_' . bin2hex(random_bytes(4));
$limiter->clear($authScope, $authId);
$initCheck = $limiter->check($authScope, $authId, 3, 60);
assertTest(!$initCheck['blocked'] && $initCheck['remaining'] === 3, "Auth lockout initial check allows access");

// -------------------------------------------------------------
// TEST 4: AIUsageTracker & tenant_token_balance
// -------------------------------------------------------------
echo "\n--- TEST SUITE 4: AIUsageTracker & Balances ---\n";
$tokenTid = '00000000-0000-4000-8000-000000000099';
$pdo->prepare("DELETE FROM ai_usage WHERE tenant_id = :tid")->execute([':tid' => $tokenTid]);

$tracker = new AIUsageTracker($pdo);
$initRem = $tracker->getRemaining($tokenTid);
assertTest($initRem === 0, "Uncredited tenant has exactly 0 remaining tokens");

$exhaustedCaught = false;
try {
    $tracker->verifyBalance($tokenTid, 1);
} catch (RuntimeException $e) {
    if ($e->getCode() === 402 && str_contains($e->getMessage(), 'AI token quota exhausted')) {
        $exhaustedCaught = true;
    }
}
assertTest($exhaustedCaught, "verifyBalance() throws HTTP 402 when quota is exhausted");

// Credit 500 tokens
$tracker->addPurchasedTokens($tokenTid, 500);
$afterBuy = $tracker->getRemaining($tokenTid);
assertTest($afterBuy === 500, "After purchasing 500 tokens, getRemaining() returns 500");

// Consume 15 tokens
$tracker->addTokens($tokenTid, 15);
$afterUse = $tracker->getRemaining($tokenTid);
assertTest($afterUse === 485, "After using 15 tokens, getRemaining() returns 485");

$usage = $tracker->getUsage($tokenTid);
assertTest($usage['tokens_purchased'] === 500 && $usage['tokens_used'] === 15 && $usage['tokens_remaining'] === 485, "getUsage() returns exact ledger values");

// Query tenant_token_balance view
$vStmt = $pdo->prepare("SELECT * FROM tenant_token_balance WHERE tenant_id = :tid");
$vStmt->execute([':tid' => $tokenTid]);
$vRow = $vStmt->fetch(PDO::FETCH_ASSOC);
assertTest($vRow !== false && (int)$vRow['tokens_remaining'] === 485, "tenant_token_balance view matches ledger remaining balance (485)");

// -------------------------------------------------------------
// TEST 5: TokenPurchaseService
// -------------------------------------------------------------
echo "\n--- TEST SUITE 5: TokenPurchaseService ---\n";
$purchaseSvc = new TokenPurchaseService($pdo);
$pkgs = $purchaseSvc->listPackages();
assertTest(count($pkgs) >= 3, "TokenPurchaseService lists at least 3 packages");

$orderRef = 'ORD-' . bin2hex(random_bytes(4));
$pRes = $purchaseSvc->recordPurchase($tokenTid, 2000, $orderRef, 'paystack', 'bursar@test.com');
assertTest($pRes['status'] === 'ok' && $pRes['tokens_added'] === 2000 && $pRes['new_balance'] === 2485, "recordPurchase() added 2,000 tokens (balance: 2,485)");

// Verify audit entry for token purchase
$pAudit = $pdo->prepare("SELECT * FROM audit_log WHERE tenant_id = :tid AND action = 'ai_tokens_purchased' ORDER BY created_at DESC LIMIT 1");
$pAudit->execute([':tid' => $tokenTid]);
$pRow = $pAudit->fetch(PDO::FETCH_ASSOC);
assertTest($pRow !== false && $pRow['actor'] === 'bursar@test.com', "audit_log recorded ai_tokens_purchased with bursar actor");

// -------------------------------------------------------------
// TEST 6: AiMigrationAdvisor Gating & Auditing
// -------------------------------------------------------------
echo "\n--- TEST SUITE 6: AiMigrationAdvisor Gating ---\n";
$zeroTokenTid = '00000000-0000-4000-8000-000000000088';
$pdo->prepare("DELETE FROM ai_usage WHERE tenant_id = :tid")->execute([':tid' => $zeroTokenTid]);

$tenantDbZero = new TenantDB($pdo, $zeroTokenTid);
$advisorZero = new AiMigrationAdvisor($tenantDbZero, '', ['role' => 'school_owner', 'email' => 'owner@zero.com'], $zeroTokenTid);

$advisorQuotaCaught = false;
try {
    $advisorZero->analyzeSchemaForMigration([
        ['table_name' => 'students_export', 'headers' => ['name', 'gender'], 'sample_rows' => []]
    ]);
} catch (RuntimeException $e) {
    if ($e->getCode() === 402 && str_contains($e->getMessage(), 'quota exhausted')) {
        $advisorQuotaCaught = true;
    }
}
assertTest($advisorQuotaCaught, "AiMigrationAdvisor blocks zero-token call with HTTP 402 'quota exhausted'");

$zAudit = $pdo->prepare("SELECT * FROM audit_log WHERE tenant_id = :tid AND action = 'ai_quota_exhausted' ORDER BY created_at DESC LIMIT 1");
$zAudit->execute([':tid' => $zeroTokenTid]);
$zRow = $zAudit->fetch(PDO::FETCH_ASSOC);
assertTest($zRow !== false && $zRow['actor'] === 'owner@zero.com', "audit_log recorded ai_quota_exhausted for zero-token tenant");

// Now top up zeroTokenTid with 100 tokens and run deterministic/fallback mapping
$trackerZero = new AIUsageTracker($pdo);
$trackerZero->addPurchasedTokens($zeroTokenTid, 100);

// With 100 tokens, analyzeSchemaForMigration should proceed without quota error!
$advisorFunded = new AiMigrationAdvisor($tenantDbZero, '', ['role' => 'school_owner', 'email' => 'owner@funded.com'], $zeroTokenTid);
$mapRes = $advisorFunded->analyzeSchemaForMigration([
    ['table_name' => 'scores_table', 'headers' => ['admission_no', 'ca1', 'exam'], 'sample_rows' => []]
]);
assertTest(!empty($mapRes['mappings']), "Funded tenant succeeds with schema analysis");

// Teacher trying to run AiMigrationAdvisor gets 403
$advisorTeacher = new AiMigrationAdvisor($tenantDbZero, '', ['role' => 'teacher', 'email' => 'teacher@school.com'], $zeroTokenTid);
$teacherBlocked = false;
try {
    $advisorTeacher->analyzeSchemaForMigration([]);
} catch (RuntimeException $e) {
    if ($e->getCode() === 403) {
        $teacherBlocked = true;
    }
}
assertTest($teacherBlocked, "AiMigrationAdvisor blocks teacher with HTTP 403");

// Tenant mismatch on AiMigrationAdvisor
$advisorMismatch = new AiMigrationAdvisor($tenantDbZero, '', ['role' => 'school_owner', 'email' => 'owner@test.com'], 'different-tenant-id');
$mismatchBlocked = false;
try {
    $advisorMismatch->analyzeSchemaForMigration([]);
} catch (RuntimeException $e) {
    if ($e->getCode() === 403 && $e->getMessage() === 'Tenant mismatch') {
        $mismatchBlocked = true;
    }
}
assertTest($mismatchBlocked, "AiMigrationAdvisor blocks tenant mismatch with HTTP 403");

// Clean up test data
$pdo->prepare("DELETE FROM ai_usage WHERE tenant_id IN (:t1, :t2, :t3)")->execute([':t1' => $testTid, ':t2' => $tokenTid, ':t3' => $zeroTokenTid]);
$pdo->prepare("DELETE FROM audit_log WHERE tenant_id IN (:t1, :t2, :t3)")->execute([':t1' => $testTid, ':t2' => $tokenTid, ':t3' => $zeroTokenTid]);

echo "\n=========================================================\n";
echo "  SUMMARY: {$passed} Passed, {$failed} Failed\n";
echo "=========================================================\n";

if ($failed > 0) {
    exit(1);
}
