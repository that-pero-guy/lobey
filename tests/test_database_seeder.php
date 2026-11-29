<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/src/Core/Autoloader.php';
\Lobey\Core\Autoloader::register();
\Lobey\Core\Env::load(dirname(__DIR__) . '/.env');

echo "=========================================================\n";
echo "  LOBEY OS — DATABASE RESET & SEEDER VERIFICATION TEST\n";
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
// TEST SUITE 1: Guardrails & CLI Safety Checks
// -------------------------------------------------------------
echo "\n--- TEST SUITE 1: Safety Guardrails ---\n";

// 1.1 Test missing --force flag exits with code 1
$cmdNoForce = 'php ' . escapeshellarg(dirname(__DIR__) . '/database/seed.php') . ' 2>&1';
exec($cmdNoForce, $outNoForce, $exitNoForce);
assertTest($exitNoForce === 1, "Executing seed.php without --force exits with status code 1");
assertTest(str_contains(implode("\n", $outNoForce), "SAFETY GUARD ACTIVE"), "Executing seed.php without --force displays safety guard notice");

// 1.2 Test --help flag exits with code 0
$cmdHelp = 'php ' . escapeshellarg(dirname(__DIR__) . '/database/seed.php') . ' --help 2>&1';
exec($cmdHelp, $outHelp, $exitHelp);
assertTest($exitHelp === 0, "Executing seed.php with --help exits with status code 0");
assertTest(str_contains(implode("\n", $outHelp), "Usage: php database/seed.php"), "Help menu outputs usage details");

// 1.3 Full Seeding Execution
$cmdFullSeed = 'php ' . escapeshellarg(dirname(__DIR__) . '/database/seed.php') . ' --force --per-arm=32 2>&1';
exec($cmdFullSeed, $outFullSeed, $exitFullSeed);
assertTest($exitFullSeed === 0, "Full global seeder execution exits with code 0");

// -------------------------------------------------------------
// TEST SUITE 2: Preserved Core Registries
// -------------------------------------------------------------
echo "\n--- TEST SUITE 2: Preservation of Core Platform Configs ---\n";

$currCount = $pdo->query("SELECT COUNT(*) FROM curriculum_presets")->fetchColumn();
assertTest((int)$currCount >= 4, "curriculum_presets preserved with >= 4 blueprints (count: {$currCount})");

$plansCount = $pdo->query("SELECT COUNT(*) FROM subscription_plans")->fetchColumn();
assertTest((int)$plansCount >= 3, "subscription_plans preserved with >= 3 tiers (count: {$plansCount})");

$modulesCount = $pdo->query("SELECT COUNT(*) FROM marketplace_modules")->fetchColumn();
assertTest((int)$modulesCount >= 10, "marketplace_modules preserved (count: {$modulesCount})");

$tenantsCount = $pdo->query("SELECT COUNT(*) FROM tenants")->fetchColumn();
assertTest((int)$tenantsCount >= 3, "tenants preserved (count: {$tenantsCount})");

$tenantModulesCount = $pdo->query("SELECT COUNT(*) FROM tenant_modules")->fetchColumn();
assertTest((int)$tenantModulesCount >= 1, "tenant_modules preserved (count: {$tenantModulesCount})");

$tenantRolesCount = $pdo->query("SELECT COUNT(*) FROM tenant_roles")->fetchColumn();
assertTest((int)$tenantRolesCount >= 1, "tenant_roles preserved (count: {$tenantRolesCount})");

$ownerCount = $pdo->query("SELECT COUNT(*) FROM users WHERE role = 'school_owner'")->fetchColumn();
assertTest((int)$ownerCount >= 1, "School owners in users preserved (count: {$ownerCount})");

// -------------------------------------------------------------
// TEST SUITE 3: Seeded Academic Foundation
// -------------------------------------------------------------
echo "\n--- TEST SUITE 3: Seeded Academics Foundation ---\n";

$tenants = $pdo->query("SELECT id, subdomain, school_name, curriculum_preset_id FROM tenants WHERE verification_status IN ('verified', 'pending_review', 'on_hold')")->fetchAll(PDO::FETCH_ASSOC);

foreach ($tenants as $t) {
    $tid = $t['id'];
    $sub = $t['subdomain'];

    // 5 Class Arms per tenant
    $armCount = $pdo->query("SELECT COUNT(*) FROM class_arms WHERE tenant_id = '{$tid}' AND is_deleted = 0")->fetchColumn();
    assertTest((int)$armCount === 5, "Tenant {$sub}: exactly 5 class arms seeded");

    // 8 Subjects per tenant
    $subjCount = $pdo->query("SELECT COUNT(*) FROM subjects WHERE tenant_id = '{$tid}' AND is_deleted = 0")->fetchColumn();
    assertTest((int)$subjCount === 8, "Tenant {$sub}: exactly 8 subjects seeded");
}

// -------------------------------------------------------------
// TEST SUITE 4: Seeded Student Directory & Admission Numbers
// -------------------------------------------------------------
echo "\n--- TEST SUITE 4: Student Directory & Sequential Numbers ---\n";

foreach ($tenants as $t) {
    $tid = $t['id'];
    $sub = $t['subdomain'];

    $stCount = $pdo->query("SELECT COUNT(*) FROM students WHERE tenant_id = '{$tid}' AND status = 'active'")->fetchColumn();
    assertTest((int)$stCount === 160, "Tenant {$sub}: exactly 160 active students seeded (32 per arm across 5 arms)");

    // Check sequential admission numbers
    $firstAdm = $pdo->query("SELECT admission_no FROM students WHERE tenant_id = '{$tid}' ORDER BY admission_no ASC LIMIT 1")->fetchColumn();
    $lastAdm = $pdo->query("SELECT admission_no FROM students WHERE tenant_id = '{$tid}' ORDER BY admission_no DESC LIMIT 1")->fetchColumn();
    assertTest($firstAdm === 'STD/2026/001', "Tenant {$sub}: starts at sequential admission number STD/2026/001");
    assertTest($lastAdm === 'STD/2026/160', "Tenant {$sub}: ends at sequential admission number STD/2026/160");

    // Check Nigerian names
    $sampleStudents = $pdo->query("SELECT first_name, last_name, gender, guardian_name, guardian_phone FROM students WHERE tenant_id = '{$tid}' LIMIT 5")->fetchAll(PDO::FETCH_ASSOC);
    foreach ($sampleStudents as $s) {
        assertTest(!empty($s['first_name']) && !empty($s['last_name']), "Student {$s['first_name']} {$s['last_name']} has realistic name");
        assertTest(in_array($s['gender'], ['M', 'F']), "Student gender is binary valid ('M' or 'F')");
        assertTest(!empty($s['guardian_phone']) && str_starts_with($s['guardian_phone'], '+234'), "Guardian phone uses Nigerian international format (+234)");
        break; // test one sample thoroughly per tenant
    }
}

// -------------------------------------------------------------
// TEST SUITE 5: Bursary & Ledger Billing / Collections
// -------------------------------------------------------------
echo "\n--- TEST SUITE 5: Bursary Fee Structures & Ledger Entries ---\n";

foreach ($tenants as $t) {
    $tid = $t['id'];
    $sub = $t['subdomain'];

    // Fee structure check (single-tenant fee_structures joined via class_arms or global schedule)
    $feeStmt = $pdo->prepare("
        SELECT f.* FROM fee_structures f
        LEFT JOIN class_arms ca ON ca.id = f.class_arm_id
        WHERE (ca.tenant_id = :tid OR f.class_arm_id IS NULL)
          AND f.academic_year = '2025/2026'
          AND f.term_label = 'First Term'
        LIMIT 1
    ");
    $feeStmt->execute([':tid' => $tid]);
    $fee = $feeStmt->fetch(PDO::FETCH_ASSOC);
    assertTest(!empty($fee), "Tenant {$sub}: fee_structure exists for 2025/2026 First Term");
    assertTest((float)$fee['amount'] === 75000.00, "Tenant {$sub}: tuition fee amount is ₦75,000.00");

    // Debits check (100% of students billed)
    $debitCount = $pdo->query("SELECT COUNT(*) FROM bursary_ledger_entries b INNER JOIN students s ON s.id = b.student_id WHERE s.tenant_id = '{$tid}' AND b.entry_type = 'debit'")->fetchColumn();
    assertTest((int)$debitCount === 160, "Tenant {$sub}: 160 debit entries (100% of students billed)");

    // Credits check (~70% paid)
    $creditCount = $pdo->query("SELECT COUNT(*) FROM bursary_ledger_entries b INNER JOIN students s ON s.id = b.student_id WHERE s.tenant_id = '{$tid}' AND b.entry_type = 'credit'")->fetchColumn();
    $creditRatio = (int)$creditCount / 160.0;
    assertTest($creditRatio >= 0.60 && $creditRatio <= 0.80, "Tenant {$sub}: credit entries within 70% ± 10% tolerance (count: {$creditCount}, ratio: " . round($creditRatio * 100) . "%)");

    // Receipt numbers check
    $rctSamples = $pdo->query("SELECT b.receipt_no, b.payment_channel FROM bursary_ledger_entries b INNER JOIN students s ON s.id = b.student_id WHERE s.tenant_id = '{$tid}' AND b.entry_type = 'credit' LIMIT 3")->fetchAll(PDO::FETCH_ASSOC);
    foreach ($rctSamples as $r) {
        assertTest(str_starts_with($r['receipt_no'], 'RCT-'), "Credit entry has formatted receipt_no {$r['receipt_no']}");
        assertTest(in_array($r['payment_channel'], ['cash', 'bank_transfer', 'paystack']), "Payment channel valid ({$r['payment_channel']})");
        break;
    }
}

// -------------------------------------------------------------
// TEST SUITE 6: Assessment Grid (Scores & Grades)
// -------------------------------------------------------------
echo "\n--- TEST SUITE 6: Assessment Grid & Scoring Mathematical Coherence ---\n";

foreach ($tenants as $t) {
    $tid = $t['id'];
    $sub = $t['subdomain'];

    // 160 students * 8 subjects = 1,280 assessment rows
    $assessCount = $pdo->query("SELECT COUNT(*) FROM assessments WHERE tenant_id = '{$tid}'")->fetchColumn();
    assertTest((int)$assessCount === 1280, "Tenant {$sub}: exactly 1,280 assessment rows (160 students × 8 subjects)");

    // Sample assessment scores validation
    $sampleAssess = $pdo->query("SELECT * FROM assessments WHERE tenant_id = '{$tid}' LIMIT 5")->fetchAll(PDO::FETCH_ASSOC);
    foreach ($sampleAssess as $a) {
        $parsed = json_decode($a['scores_json'], true);
        assertTest(is_array($parsed) && isset($parsed['total']), "scores_json parsed properly with total field");
        assertTest((float)$a['total_score'] === (float)$parsed['total'], "total_score matches scores_json total");
        assertTest(!empty($a['grade_letter']), "grade_letter populated ({$a['grade_letter']})");
        assertTest(!empty($a['remark']), "remark populated ({$a['remark']})");
        break;
    }
}

// -------------------------------------------------------------
// TEST SUITE 7: Attendance Logs
// -------------------------------------------------------------
echo "\n--- TEST SUITE 7: Attendance Logs ---\n";

foreach ($tenants as $t) {
    $tid = $t['id'];
    $sub = $t['subdomain'];

    // 160 students * 5 days = 800 attendance logs
    $attCount = $pdo->query("SELECT COUNT(*) FROM attendance_logs WHERE tenant_id = '{$tid}'")->fetchColumn();
    assertTest((int)$attCount === 800, "Tenant {$sub}: exactly 800 attendance records (160 students × 5 weekdays)");

    $presentCount = $pdo->query("SELECT COUNT(*) FROM attendance_logs WHERE tenant_id = '{$tid}' AND status = 'present'")->fetchColumn();
    $presentRatio = (int)$presentCount / 800.0;
    assertTest($presentRatio >= 0.85 && $presentRatio <= 0.95, "Tenant {$sub}: present status ~90% (actual: " . round($presentRatio * 100) . "%)");
}

// -------------------------------------------------------------
// TEST SUITE 8: Single-Tenant Flag Test (--tenant=<subdomain>)
// -------------------------------------------------------------
echo "\n--- TEST SUITE 8: Single-Tenant Filter Option (--tenant) ---\n";

$cmdSingleTenant = 'php ' . escapeshellarg(dirname(__DIR__) . '/database/seed.php') . ' --force --tenant=westwood --per-arm=30 2>&1';
exec($cmdSingleTenant, $outSingle, $exitSingle);
assertTest($exitSingle === 0, "Executing seed.php with --tenant=westwood exits with 0");
$singleOutput = implode("\n", $outSingle);
$cleanSingleOutput = preg_replace('/\x1b\[[0-9;]*m/', '', $singleOutput);
assertTest(str_contains($cleanSingleOutput, "Westwood Park School"), "Single-tenant seeder targets Westwood Park School");
assertTest(str_contains($cleanSingleOutput, "Schools Processed:     1"), "Single-tenant seeder processed exactly 1 school");

// -------------------------------------------------------------
// SUMMARY
// -------------------------------------------------------------
echo "\n=========================================================\n";
echo "  SUMMARY: {$passed} PASSED, {$failed} FAILED\n";
echo "=========================================================\n";

if ($failed > 0) {
    exit(1);
}
exit(0);
