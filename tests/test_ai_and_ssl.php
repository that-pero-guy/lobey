<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/src/Core/Autoloader.php';
\Lobey\Core\Autoloader::register();
\Lobey\Core\Env::load(dirname(__DIR__) . '/.env');

use Lobey\Core\AIEducationalEngine;
use Lobey\Core\AIUsageTracker;
use Lobey\Core\PermissionGuard;
use Lobey\Database\Phase11Migrator;
use Lobey\Database\Phase12Migrator;
use Lobey\Database\TenantDB;
use Lobey\Modules\Migration\AiConfigExecutor;
use Lobey\Modules\Migration\AiMigrationAdvisor;

echo "======================================================================\n";
echo "  LOBEY OS — VERSATILE EDUCATIONAL AI, TOKEN GATING & SSL VERIFICATION\n";
echo "======================================================================\n\n";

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
// SUITE 1: Wildcard SSL Certificate & Apache VirtualHost
// -------------------------------------------------------------
echo "\n--- TEST SUITE 1: Wildcard SSL Certificate & Apache Configuration ---\n";

$crtPath = \Lobey\Core\Env::get('SSL_CRT_PATH', 'C:\\xampp\\apache\\conf\\ssl.crt\\lobey.crt');
$keyPath = \Lobey\Core\Env::get('SSL_KEY_PATH', 'C:\\xampp\\apache\\conf\\ssl.key\\lobey.key');
$vhostsPath = \Lobey\Core\Env::get('VHOSTS_CONF_PATH', 'C:\\xampp\\apache\\conf\\extra\\httpd-vhosts.conf');

if (!file_exists($crtPath) && PHP_OS_FAMILY !== 'Windows') {
    echo " [SKIP] Local XAMPP Windows certificate checks skipped in non-Windows/CI environment.\n";
} else {
    assertTest(file_exists($crtPath), "SSL Certificate file exists at {$crtPath}");
    assertTest(file_exists($keyPath), "SSL Private Key file exists at {$keyPath}");
    assertTest(filesize($crtPath) > 500, "Certificate file has valid non-zero size");
    assertTest(filesize($keyPath) > 500, "Private key file has valid non-zero size");

    if (file_exists($crtPath)) {
        $certContent = file_get_contents($crtPath);
        $certParsed = openssl_x509_parse($certContent);
        assertTest(is_array($certParsed), "OpenSSL can parse lobey.crt");
        
        $commonName = $certParsed['subject']['CN'] ?? '';
        assertTest(in_array($commonName, ['lobey.local', '*.lobey.local'], true), "Certificate Common Name (CN) is valid wildcard/domain", "Got: {$commonName}");
        
        $san = $certParsed['extensions']['subjectAltName'] ?? '';
        assertTest(str_contains($san, 'DNS:lobey.local'), "SAN contains 'DNS:lobey.local'");
        assertTest(str_contains($san, 'DNS:*.lobey.local'), "SAN contains wildcard 'DNS:*.lobey.local'");
        assertTest(str_contains($san, 'DNS:localhost'), "SAN contains 'DNS:localhost'");
        assertTest(str_contains($san, 'IP Address:127.0.0.1'), "SAN contains 'IP Address:127.0.0.1'");

        $validTo = $certParsed['validTo_time_t'] ?? 0;
        $yearsRemaining = ($validTo - time()) / (365 * 86400);
        assertTest($yearsRemaining > 5.0, "Certificate validity exceeds 5 years", sprintf('%.1f years remaining', $yearsRemaining));
    }
}

if (file_exists($vhostsPath)) {
    $vhostsContent = file_get_contents($vhostsPath);
    assertTest(str_contains($vhostsContent, '<VirtualHost *:443>'), "httpd-vhosts.conf has <VirtualHost *:443>");
    assertTest(str_contains($vhostsContent, 'ServerName lobey.local'), "VirtualHost *:443 contains ServerName lobey.local");
    assertTest(str_contains($vhostsContent, '*.lobey.local'), "VirtualHost *:443 contains *.lobey.local wildcard alias");
    assertTest(str_contains($vhostsContent, 'SSLEngine on'), "VirtualHost *:443 has SSLEngine on");
    assertTest(str_contains($vhostsContent, 'lobey.crt'), "VirtualHost points to lobey.crt");
    assertTest(str_contains($vhostsContent, 'lobey.key'), "VirtualHost points to lobey.key");
}

// Check Apache config syntax via CLI if httpd.exe exists
$httpdExe = 'C:\\xampp\\apache\\bin\\httpd.exe';
if (file_exists($httpdExe)) {
    $syntaxOutput = shell_exec("\"{$httpdExe}\" -t 2>&1") ?: '';
    assertTest(str_contains($syntaxOutput, 'Syntax OK'), "Apache httpd -t reports 'Syntax OK'", trim($syntaxOutput));
}

// -------------------------------------------------------------
// Setup Test Tenant for AI & Token Verification
// -------------------------------------------------------------
Phase11Migrator::ensure($pdo);
Phase12Migrator::ensure($pdo);

$testTenantId = 'test-ai-edu-001';
$masterKey = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

// Clean old test tenant
$pdo->prepare("DELETE FROM students WHERE tenant_id = :tid")->execute([':tid' => $testTenantId]);
$pdo->prepare("DELETE FROM class_arms WHERE tenant_id = :tid")->execute([':tid' => $testTenantId]);
$pdo->prepare("DELETE FROM ai_usage WHERE tenant_id = :tid")->execute([':tid' => $testTenantId]);
$pdo->prepare("DELETE FROM audit_log WHERE tenant_id = :tid")->execute([':tid' => $testTenantId]);
$pdo->prepare("DELETE FROM tenants WHERE id = :tid")->execute([':tid' => $testTenantId]);

// Insert test tenant
$stmt = $pdo->prepare("
    INSERT INTO tenants (id, subdomain, school_name, curriculum_preset_id, plan_slug, verification_status, updated_at)
    VALUES (:tid, 'ai-test', 'Apex Global Academy', 'curr-ng-nerdc-01', 'growth', 'verified', :now)
");
$stmt->execute([':tid' => $testTenantId, ':now' => (int)round(microtime(true) * 1000)]);

$tenantDb = new TenantDB($pdo, $testTenantId);
$actor = [
    'id'        => 'user-test-admin',
    'tenant_id' => $testTenantId,
    'email'     => 'principal@apex.test',
    'full_name' => 'Dr. Adeyemi Adeleke',
    'role'      => 'principal',
];

// Seed initial purchased tokens
$tracker = new AIUsageTracker($pdo);
$tracker->addPurchasedTokens($testTenantId, 1000);
$initialRemaining = $tracker->getRemaining($testTenantId);
assertTest($initialRemaining === 1000, "Test tenant initialized with 1,000 tokens", "Got: {$initialRemaining}");

// -------------------------------------------------------------
// SUITE 2: AIEducationalEngine Core Operations & Token Consumption
// -------------------------------------------------------------
echo "\n--- TEST SUITE 2: Versatile AIEducationalEngine Operations ---\n";

$eduEngine = new AIEducationalEngine($tenantDb, $masterKey, $actor, $testTenantId);

// Test 2A: Student Report Card Remarks Generator
echo "Testing Feature 1: Student Report Card Remarks...\n";
$remarksParams = [
    'student_name'   => 'Chukwudi Eze',
    'gender'         => 'M',
    'class_name'     => 'JSS 2 Diamond',
    'term_label'     => 'Second Term',
    'average_score'  => 78.5,
    'attendance_pct' => 96.0,
    'conduct'        => 'Exemplary, disciplined and cooperative',
    'subject_scores' => [
        ['subject' => 'Mathematics', 'score' => 84, 'grade' => 'A'],
        ['subject' => 'English Language', 'score' => 76, 'grade' => 'B'],
        ['subject' => 'Basic Science', 'score' => 88, 'grade' => 'A'],
    ],
];

$remResult = $eduEngine->generateReportRemarks($remarksParams);
assertTest(!empty($remResult['form_teacher_remark']), "Report card generates non-empty form_teacher_remark");
assertTest(!empty($remResult['principal_remark']), "Report card generates non-empty principal_remark");
assertTest(!empty($remResult['conduct_summary']), "Report card generates conduct_summary");
assertTest(!empty($remResult['next_term_goal']), "Report card generates next_term_goal");
assertTest(($remResult['tokens_consumed'] ?? 0) === 15, "Report card deducts exactly 15 tokens", "Consumed: " . ($remResult['tokens_consumed'] ?? 0));
assertTest(($remResult['tokens_remaining'] ?? 0) === 985, "Tokens remaining updated to 985", "Remaining: " . ($remResult['tokens_remaining'] ?? 0));

// Test 2B: CBT Exam Question Generator
echo "Testing Feature 2: CBT Question Generator...\n";
$cbtParams = [
    'subject'     => 'Mathematics',
    'class_level' => 'JSS 1',
    'topic'       => 'Fractions and Percentages',
    'count'       => 5,
    'difficulty'  => 'medium',
];

$cbtResult = $eduEngine->generateCbtQuestions($cbtParams);
assertTest($cbtResult['status'] === 'ok', "CBT question generation status is 'ok'");
assertTest(is_array($cbtResult['questions']), "CBT returns array of questions");
assertTest(count($cbtResult['questions']) >= 3, "CBT generated at least 3 questions", "Count: " . count($cbtResult['questions']));

$q1 = $cbtResult['questions'][0] ?? [];
assertTest(!empty($q1['question']), "Question 1 has non-empty question text");
assertTest(isset($q1['options']['A'], $q1['options']['B'], $q1['options']['C'], $q1['options']['D']), "Question 1 has 4 options (A-D)");
assertTest(in_array($q1['correct_option'] ?? '', ['A', 'B', 'C', 'D'], true), "Question 1 correct_option is A, B, C, or D");
assertTest(!empty($q1['explanation']), "Question 1 has detailed pedagogical explanation");
assertTest(($cbtResult['tokens_consumed'] ?? 0) >= 15, "CBT generator deducts tokens based on volume", "Consumed: " . ($cbtResult['tokens_consumed'] ?? 0));
$balAfterCbt = $tracker->getRemaining($testTenantId);
assertTest($cbtResult['tokens_remaining'] === $balAfterCbt, "CBT tokens_remaining matches DB balance");

// Test 2C: Executive School Diagnostics & SWOT
echo "Testing Feature 3: Executive School Diagnostics & SWOT...\n";
$execResult = $eduEngine->generateExecutiveInsights();
assertTest($execResult['status'] === 'ok', "Executive insights status is 'ok'");
assertTest(isset($execResult['metrics']['enrolled_students']), "Metrics contains enrolled_students");
assertTest(isset($execResult['metrics']['fee_collection_rate']), "Metrics contains fee_collection_rate");
assertTest(isset($execResult['metrics']['academic_pass_rate']), "Metrics contains academic_pass_rate");
assertTest(!empty($execResult['insights']['executive_headline']), "Diagnostic contains executive_headline");
assertTest(is_array($execResult['insights']['strengths']), "Diagnostic contains strengths array");
assertTest(is_array($execResult['insights']['vulnerabilities']), "Diagnostic contains vulnerabilities array");
assertTest(is_array($execResult['insights']['action_priorities']), "Diagnostic contains action_priorities array");
assertTest(($execResult['tokens_consumed'] ?? 0) === 30, "Executive audit deducts exactly 30 tokens", "Consumed: " . ($execResult['tokens_consumed'] ?? 0));

// Test 2D: Conversational Educational Advisor & Policy Consultant
echo "Testing Feature 4: Conversational School Advisor...\n";
$chatPrompt = "What continuous assessment weight formula do you recommend for secondary schools under WAEC?";
$chatResult = $eduEngine->chatAdvisor($chatPrompt);
assertTest($chatResult['status'] === 'ok', "Chat advisor status is 'ok'");
assertTest(!empty($chatResult['response']), "Chat advisor returned markdown response");
assertTest(is_array($chatResult['suggested_followups']), "Chat advisor returned suggested follow-ups");
assertTest(($chatResult['tokens_consumed'] ?? 0) === 10, "Chat advisor deducts exactly 10 tokens", "Consumed: " . ($chatResult['tokens_consumed'] ?? 0));

// -------------------------------------------------------------
// SUITE 3: Workspace Config Planner & File Ingestion Token Deduction
// -------------------------------------------------------------
echo "\n--- TEST SUITE 3: Workspace Config Planner & Token Deductions ---\n";

$executor = new AiConfigExecutor($tenantDb, $masterKey);

// 3A: Natural Language Configuration Run
$beforeNLTokens = $tracker->getRemaining($testTenantId);
$nlPlan = $executor->createPlan("Audit assessment weights and configure WAEC grading scale", $actor);
$afterNLTokens = $tracker->getRemaining($testTenantId);
assertTest($afterNLTokens < $beforeNLTokens, "Natural language config plan deducted tokens", "Before: {$beforeNLTokens}, After: {$afterNLTokens}");
assertTest(!empty($nlPlan['tokens_consumed']), "Plan result contains tokens_consumed > 0", "Tokens: " . ($nlPlan['tokens_consumed'] ?? 0));
assertTest($nlPlan['tokens_remaining'] === $afterNLTokens, "Plan tokens_remaining matches live DB balance");

// 3B: File Data Configuration Ingestion (deducts 25 tokens)
$beforeFileTokens = $tracker->getRemaining($testTenantId);
$mockFileData = [
    'school_profile' => [
        'school_name' => 'Apex Global High School',
        'motto'       => 'Excellence and Integrity',
        'address'     => '12 Victoria Island Road, Lagos',
    ],
    'class_arms' => [
        ['stage' => 'Senior Secondary', 'level' => 'SS 1', 'arm' => 'Science', 'capacity' => 40],
    ],
];
$filePlan = $executor->createPlan("Import school setup from attached JSON", $actor, $mockFileData);
$afterFileTokens = $tracker->getRemaining($testTenantId);
assertTest(($filePlan['tokens_consumed'] ?? 0) === 25, "File configuration ingestion deducted exactly 25 tokens", "Consumed: " . ($filePlan['tokens_consumed'] ?? 0));
assertTest($afterFileTokens === ($beforeFileTokens - 25), "Token balance decremented by 25 for file ingestion", "Before: {$beforeFileTokens}, After: {$afterFileTokens}");
assertTest($filePlan['tokens_remaining'] === $afterFileTokens, "File plan tokens_remaining matches live DB balance");

// -------------------------------------------------------------
// SUITE 4: Strict Quota Enforcement & Out-of-Tokens Gating
// -------------------------------------------------------------
echo "\n--- TEST SUITE 4: Strict Quota Balance Exhaustion ---\n";

// Drain tenant tokens completely
$currentRemaining = $tracker->getRemaining($testTenantId);
$tracker->addTokens($testTenantId, $currentRemaining);
$drainedRemaining = $tracker->getRemaining($testTenantId);
assertTest($drainedRemaining === 0, "Test tenant token balance successfully drained to 0", "Got: {$drainedRemaining}");

// Verify that attempting any AI operation with 0 tokens throws HTTP 400
$quotaBlocked = false;
$errorCode = 0;
$errorMessage = '';
try {
    $eduEngine->generateReportRemarks($remarksParams);
} catch (RuntimeException $e) {
    $quotaBlocked = true;
    $errorCode = (int)$e->getCode();
    $errorMessage = $e->getMessage();
}

assertTest($quotaBlocked, "AI call rejected when token balance is 0");
assertTest($errorCode === 402, "Quota rejection throws HTTP 402 error code", "Got code: {$errorCode}");
assertTest(str_contains($errorMessage, 'INSUFFICIENT_AI_TOKENS'), "Error message explicitly states 'INSUFFICIENT_AI_TOKENS'", "Got: {$errorMessage}");

// Verify immutable audit log recorded quota exhaustion event
$stmt = $pdo->prepare("
    SELECT action, details FROM audit_log 
    WHERE tenant_id = :tid AND action = 'ai_quota_exhausted' 
    ORDER BY created_at DESC LIMIT 1
");
$stmt->execute([':tid' => $testTenantId]);
$auditEntry = $stmt->fetch(PDO::FETCH_ASSOC);
assertTest(!empty($auditEntry), "audit_log contains 'ai_quota_exhausted' event");
if ($auditEntry) {
    $details = json_decode((string)$auditEntry['details'], true) ?: [];
    assertTest(($details['remaining'] ?? -1) === 0, "Audit log records remaining balance as 0");
}

// -------------------------------------------------------------
// Cleanup Test Tenant
// -------------------------------------------------------------
$pdo->prepare("DELETE FROM ai_usage WHERE tenant_id = :tid")->execute([':tid' => $testTenantId]);
$pdo->prepare("DELETE FROM audit_log WHERE tenant_id = :tid")->execute([':tid' => $testTenantId]);
$pdo->prepare("DELETE FROM tenants WHERE id = :tid")->execute([':tid' => $testTenantId]);

echo "\n======================================================================\n";
echo "  SUMMARY: {$passed} Passed, {$failed} Failed\n";
echo "======================================================================\n\n";

if ($failed > 0) {
    exit(1);
}
