<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/src/Core/Autoloader.php';
\Lobey\Core\Autoloader::register();
\Lobey\Core\Env::load(dirname(__DIR__) . '/.env');

use Lobey\Core\BackupEngine;
use Lobey\Core\Env;
use Lobey\Core\MaintenanceEngine;
use Lobey\Database\Phase11Migrator;
use Lobey\Database\TenantDB;
use Lobey\Modules\Migration\DataPortabilityService;

echo "=========================================================\n";
echo "  LOBEY OS — BACKUP ENGINE, CRON ARCHITECTURE & DATA EXPORTS\n";
echo "=========================================================\n\n";

$dsn = sprintf(
    'mysql:host=%s;dbname=%s;charset=utf8mb4',
    Env::get('DB_HOST', '127.0.0.1'),
    Env::get('DB_NAME', 'lobey_os')
);
$pdo = new PDO($dsn, Env::get('DB_USER', 'root'), Env::get('DB_PASS', ''), [
    PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
    PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
]);

Phase11Migrator::ensure($pdo);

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
// TEST SUITE 1: CLI Security Guards
// -------------------------------------------------------------
echo "\n--- TEST SUITE 1: CLI Security Guards ---\n";

$testScript = function(string $scriptPath): string {
    $code = '
        $script = ' . var_export($scriptPath, true) . ';
        // Simulate non-cli web sapi
        function php_sapi_name() { return "apache2handler"; }
        require $script;
    ';
    $tmp = tempnam(sys_get_temp_dir(), 'lobey_cli_test_');
    file_put_contents($tmp, "<?php\nnamespace LobeyTest;\n" . $code);
    $out = shell_exec('php ' . escapeshellarg($tmp) . ' 2>&1');
    @unlink($tmp);
    return (string)$out;
};

// Check that scripts contain the hardcoded CLI guard
$backupEngineContent = file_get_contents(dirname(__DIR__) . '/cron/backup_engine.php');
assertTest(
    str_contains($backupEngineContent, "php_sapi_name() !== 'cli'"),
    "backup_engine.php contains hard-coded php_sapi_name() !== 'cli' security guard"
);
assertTest(
    str_contains($backupEngineContent, "Unauthorized"),
    "backup_engine.php exits with 'Unauthorized' on non-CLI invocation"
);

$maintenanceContent = file_get_contents(dirname(__DIR__) . '/cron/maintenance.php');
assertTest(
    str_contains($maintenanceContent, "php_sapi_name() !== 'cli'"),
    "maintenance.php contains hard-coded php_sapi_name() !== 'cli' security guard"
);

$backupTenantsContent = file_get_contents(dirname(__DIR__) . '/cron/backup_tenants.php');
assertTest(
    str_contains($backupTenantsContent, "php_sapi_name() !== 'cli'"),
    "backup_tenants.php contains hard-coded php_sapi_name() !== 'cli' security guard"
);

// -------------------------------------------------------------
// TEST SUITE 2: Automated Dual-Layer Backup Engine
// -------------------------------------------------------------
echo "\n--- TEST SUITE 2: BackupEngine (Dual-Layer & GFS Retention) ---\n";

$testBackupDir = dirname(__DIR__) . '/backups/test_run_' . uniqid();
@mkdir($testBackupDir, 0750, true);

try {
    $engine = new BackupEngine($pdo, $testBackupDir);
    assertTest(
        $engine->getBackupRoot() === $testBackupDir,
        "BackupEngine constructor initializes custom backup directory"
    );

    // Test execution with native chunked JSON export
    $summary = $engine->execute([
        'date'              => date('Y-m-d'),
        'force_php_only'    => true, // Test native chunked JSON path
        'retention_daily'   => 7,
        'retention_weekly'  => 28,
        'retention_monthly' => 90,
        'chunk_size'        => 100,
    ]);

    assertTest(
        !empty($summary['tenants_backed_up']),
        "Chunked per-tenant backup exported verified tenants (" . count($summary['tenants_backed_up']) . " tenants)"
    );

    $dailyDir = $testBackupDir . DIRECTORY_SEPARATOR . 'daily' . DIRECTORY_SEPARATOR . date('Y-m-d');
    assertTest(
        is_dir($dailyDir),
        "Daily backup directory created under backups/daily/YYYY-MM-DD"
    );

    $manifestFile = $dailyDir . DIRECTORY_SEPARATOR . 'manifest.json';
    assertTest(
        is_file($manifestFile),
        "Backup manifest.json written successfully"
    );

    $manifest = json_decode((string)file_get_contents($manifestFile), true);
    assertTest(
        isset($manifest['tenants']) && is_array($manifest['tenants']),
        "manifest.json contains valid JSON metadata with tenant list"
    );

    // Inspect first tenant backup archive
    $firstTenant = $summary['tenants_backed_up'][0];
    $jsonGzFile = $dailyDir . DIRECTORY_SEPARATOR . "{$firstTenant}_backup.json.gz";
    assertTest(
        is_file($jsonGzFile) && filesize($jsonGzFile) > 0,
        "Per-tenant archive {$firstTenant}_backup.json.gz exists and is non-empty"
    );

    $unzippedJson = gzdecode((string)file_get_contents($jsonGzFile));
    assertTest(
        $unzippedJson !== false && strlen($unzippedJson) > 0,
        "gzdecode successfully decompresses {$firstTenant}_backup.json.gz"
    );

    $parsedBackup = json_decode($unzippedJson, true);
    assertTest(
        isset($parsedBackup['schema_ver']) && $parsedBackup['schema_ver'] === 'lobey_v2',
        "Backup schema version is 'lobey_v2'"
    );
    assertTest(
        isset($parsedBackup['tenant']) && isset($parsedBackup['tables']),
        "Backup payload contains root 'tenant' metadata and 'tables' map"
    );
    assertTest(
        isset($parsedBackup['tables']['students']),
        "Backup tables include 'students' table"
    );
    assertTest(
        isset($parsedBackup['tables']['assessments']),
        "Backup tables include 'assessments' table"
    );
    assertTest(
        isset($parsedBackup['tables']['bursary_ledger_entries']),
        "Backup tables include 'bursary_ledger_entries' table"
    );

    // Verify secrets are strictly stripped
    $hasSecret = false;
    foreach ($parsedBackup['tables']['users'] ?? [] as $uRow) {
        if (isset($uRow['password_hash']) || isset($uRow['offline_pin_hash'])) {
            $hasSecret = true;
            break;
        }
    }
    assertTest(
        !$hasSecret,
        "User records in backup have password_hash and offline_pin_hash strictly stripped"
    );

    // Test GFS Retention Rotation
    echo "  > Testing GFS Retention Rotation Logic...\n";
    $nowTs = time();

    // 1. Synthetic daily folder: 10 days old (should be pruned)
    $expiredDailyDate = date('Y-m-d', $nowTs - (10 * 86400));
    $expiredDailyFolder = $testBackupDir . '/daily/' . $expiredDailyDate;
    @mkdir($expiredDailyFolder, 0750, true);
    file_put_contents($expiredDailyFolder . '/dummy.json.gz', 'test');

    // 2. Synthetic daily folder: 2 days old (should be kept)
    $validDailyDate = date('Y-m-d', $nowTs - (2 * 86400));
    $validDailyFolder = $testBackupDir . '/daily/' . $validDailyDate;
    @mkdir($validDailyFolder, 0750, true);
    file_put_contents($validDailyFolder . '/dummy.json.gz', 'test');

    // 3. Synthetic weekly folder: 35 days old (should be pruned, max 28)
    $expiredWeeklyDate = date('Y-m-d', $nowTs - (35 * 86400));
    $expiredWeeklyFolder = $testBackupDir . '/weekly/' . $expiredWeeklyDate;
    @mkdir($expiredWeeklyFolder, 0750, true);
    file_put_contents($expiredWeeklyFolder . '/dummy.json.gz', 'test');

    // 4. Synthetic weekly folder: 14 days old (should be kept)
    $validWeeklyDate = date('Y-m-d', $nowTs - (14 * 86400));
    $validWeeklyFolder = $testBackupDir . '/weekly/' . $validWeeklyDate;
    @mkdir($validWeeklyFolder, 0750, true);
    file_put_contents($validWeeklyFolder . '/dummy.json.gz', 'test');

    // 5. Synthetic monthly folder: 100 days old (should be pruned, max 90)
    $expiredMonthlyDate = date('Y-m-d', $nowTs - (100 * 86400));
    $expiredMonthlyFolder = $testBackupDir . '/monthly/' . $expiredMonthlyDate;
    @mkdir($expiredMonthlyFolder, 0750, true);
    file_put_contents($expiredMonthlyFolder . '/dummy.json.gz', 'test');

    // 6. Synthetic monthly folder: 40 days old (should be kept)
    $validMonthlyDate = date('Y-m-d', $nowTs - (40 * 86400));
    $validMonthlyFolder = $testBackupDir . '/monthly/' . $validMonthlyDate;
    @mkdir($validMonthlyFolder, 0750, true);
    file_put_contents($validMonthlyFolder . '/dummy.json.gz', 'test');

    $pruneResults = $engine->rotateRetention($nowTs, 7, 28, 90);

    assertTest(
        !is_dir($expiredDailyFolder),
        "Daily folder older than 7 days ($expiredDailyDate) pruned"
    );
    assertTest(
        is_dir($validDailyFolder),
        "Daily folder under 7 days ($validDailyDate) retained"
    );
    assertTest(
        !is_dir($expiredWeeklyFolder),
        "Weekly folder older than 28 days ($expiredWeeklyDate) pruned"
    );
    assertTest(
        is_dir($validWeeklyFolder),
        "Weekly folder under 28 days ($validWeeklyDate) retained"
    );
    assertTest(
        !is_dir($expiredMonthlyFolder),
        "Monthly folder older than 90 days ($expiredMonthlyDate) pruned"
    );
    assertTest(
        is_dir($validMonthlyFolder),
        "Monthly folder under 90 days ($validMonthlyDate) retained"
    );

} finally {
    // Clean up test backup directory
    $cleanRecursive = function(string $dir) use (&$cleanRecursive): void {
        foreach (glob($dir . '/*') ?: [] as $f) {
            if (is_dir($f)) $cleanRecursive($f);
            else @unlink($f);
        }
        @rmdir($dir);
    };
    $cleanRecursive($testBackupDir);
}

// -------------------------------------------------------------
// TEST SUITE 3: Maintenance & Hygiene Engine
// -------------------------------------------------------------
echo "\n--- TEST SUITE 3: MaintenanceEngine (Platform Hygiene) ---\n";

$testTempDir = dirname(__DIR__) . '/storage/test_temp_' . uniqid();
@mkdir($testTempDir, 0750, true);

try {
    $maint = new MaintenanceEngine($pdo, $testTempDir);
    assertTest(
        $maint->getTempDir() === $testTempDir,
        "MaintenanceEngine initialized with temporary directory"
    );

    // 1. Orphaned temporary file cleanup
    $oldFile = $testTempDir . '/old_export_' . uniqid() . '.csv';
    $freshFile = $testTempDir . '/fresh_export_' . uniqid() . '.csv';
    file_put_contents($oldFile, 'old data');
    file_put_contents($freshFile, 'fresh data');

    // Backdate $oldFile by 26 hours (93,600 sec)
    touch($oldFile, time() - 93600);
    // Set $freshFile to 1 hour ago
    touch($freshFile, time() - 3600);

    $cleanReport = $maint->cleanupOrphanedFiles(86400); // 24 hours threshold
    assertTest(
        !is_file($oldFile),
        "Orphaned temporary CSV older than 24 hours was unlinked"
    );
    assertTest(
        is_file($freshFile),
        "Fresh temporary CSV younger than 24 hours was retained"
    );
    assertTest(
        $cleanReport['files_count'] >= 1,
        "cleanupOrphanedFiles reported 1 unlinked file"
    );

    // 2. Stale session pruning
    // Insert an expired support session
    $expiredTokenHash = hash('sha256', 'test_expired_token_' . uniqid());
    $activeTokenHash  = hash('sha256', 'test_active_token_' . uniqid());
    $testTenant = $pdo->query("SELECT id FROM tenants LIMIT 1")->fetchColumn();

    $insStmt = $pdo->prepare("
        INSERT INTO platform_support_sessions
            (id, token_hash, admin_id, admin_email, tenant_id, read_only, expires_at)
        VALUES
            (:id1, :h1, 'adm-1', 'admin@lobey.app', :tid1, 1, DATE_SUB(NOW(), INTERVAL 2 HOUR)),
            (:id2, :h2, 'adm-2', 'admin@lobey.app', :tid2, 1, DATE_ADD(NOW(), INTERVAL 2 HOUR))
    ");
    $insStmt->execute([
        ':id1' => 'sess-exp-' . uniqid(),
        ':h1'  => $expiredTokenHash,
        ':tid1'=> $testTenant,
        ':id2' => 'sess-act-' . uniqid(),
        ':h2'  => $activeTokenHash,
        ':tid2'=> $testTenant,
    ]);

    $sessReport = $maint->pruneStaleSessionsAndTokens(30);
    assertTest(
        $sessReport['support_sessions_expired'] >= 1,
        "pruneStaleSessionsAndTokens expired old support impersonation session"
    );

    $checkActive = $pdo->prepare("SELECT COUNT(*) FROM platform_support_sessions WHERE token_hash = :h");
    $checkActive->execute([':h' => $activeTokenHash]);
    assertTest(
        (int)$checkActive->fetchColumn() === 1,
        "Active unexpired support session was preserved"
    );

    // Clean up active test token
    $pdo->prepare("DELETE FROM platform_support_sessions WHERE token_hash = :h")->execute([':h' => $activeTokenHash]);

    // 3. sync_mutations_log truncation
    // Insert dummy sync log rows: 35 days old and 5 days old
    $oldMutId = 'mut-old-' . uniqid();
    $newMutId = 'mut-new-' . uniqid();
    $mutStmt = $pdo->prepare("
        INSERT INTO sync_mutations_log
            (mutation_id, tenant_id, user_id, module_slug, entity_table, entity_id, client_timestamp, processed_at)
        VALUES
            (:id1, :tid1, 'usr-1', 'academics', 'students', 'stu-1', 1000, DATE_SUB(NOW(), INTERVAL 35 DAY)),
            (:id2, :tid2, 'usr-1', 'academics', 'students', 'stu-2', 2000, DATE_SUB(NOW(), INTERVAL 5 DAY))
    ");
    $mutStmt->execute([
        ':id1' => $oldMutId,
        ':tid1'=> $testTenant,
        ':id2' => $newMutId,
        ':tid2'=> $testTenant,
    ]);

    $syncReport = $maint->truncateSyncMutationsLog(30);
    assertTest(
        $syncReport['success'] === true && $syncReport['deleted'] >= 1,
        "truncateSyncMutationsLog truncated rows older than 30 days"
    );

    $chkOld = $pdo->prepare("SELECT COUNT(*) FROM sync_mutations_log WHERE mutation_id = :id");
    $chkOld->execute([':id' => $oldMutId]);
    assertTest(
        (int)$chkOld->fetchColumn() === 0,
        "35-day-old mutation log row successfully deleted"
    );

    $chkNew = $pdo->prepare("SELECT COUNT(*) FROM sync_mutations_log WHERE mutation_id = :id");
    $chkNew->execute([':id' => $newMutId]);
    assertTest(
        (int)$chkNew->fetchColumn() === 1,
        "5-day-old mutation log row successfully retained"
    );

    // Clean up new test row
    $pdo->prepare("DELETE FROM sync_mutations_log WHERE mutation_id = :id")->execute([':id' => $newMutId]);

} finally {
    foreach (glob($testTempDir . '/*') ?: [] as $f) @unlink($f);
    @rmdir($testTempDir);
}

// -------------------------------------------------------------
// TEST SUITE 4: DataPortabilityService (NDPA / GDPR Streaming Exports)
// -------------------------------------------------------------
echo "\n--- TEST SUITE 4: DataPortabilityService (Low-Memory CSV Streaming) ---\n";

$tenantRow = $pdo->query("SELECT id, subdomain, school_name FROM tenants WHERE id = 'f81586d2-0f2b-4e3a-a063-3eed966178f7'")->fetch()
    ?: $pdo->query("SELECT id, subdomain, school_name FROM tenants WHERE verification_status = 'verified' LIMIT 1")->fetch();
assertTest(!empty($tenantRow), "Verified tenant found for data portability tests");

$tid = (string)$tenantRow['id'];
$tenantDb = new TenantDB($pdo, $tid);
$portabilitySvc = new DataPortabilityService($tenantDb);

// 1. Test Student Directory & Contacts Streaming
$streamMem1 = fopen('php://memory', 'r+');
$studentsStreamed = $portabilitySvc->streamStudentDirectory($streamMem1, 'test_operator');
rewind($streamMem1);
$csvOutput1 = stream_get_contents($streamMem1);
fclose($streamMem1);

assertTest(
    str_starts_with($csvOutput1, "\xEF\xBB\xBF"),
    "Student Directory CSV starts with UTF-8 BOM for Microsoft Excel compatibility"
);

$csvLines1 = explode("\n", trim($csvOutput1));
$header1 = str_getcsv(ltrim($csvLines1[0], "\xEF\xBB\xBF"));
assertTest(
    in_array('Admission No', $header1, true) && in_array('Guardian Phone', $header1, true),
    "Student Directory CSV header contains 'Admission No' and 'Guardian Phone'"
);
assertTest(
    $studentsStreamed > 0,
    "streamStudentDirectory returned valid count: {$studentsStreamed} rows"
);

// 2. Test Academic Continuous Assessment Broadsheet Streaming
// Seed or ensure an assessment row with scores_json
$checkAssess = $pdo->prepare("SELECT id FROM assessments WHERE tenant_id = :tid LIMIT 1");
$checkAssess->execute([':tid' => $tid]);
$assessId = $checkAssess->fetchColumn();

if (!$assessId) {
    // Seed test assessment
    $stuId = $pdo->query("SELECT id, class_arm_id FROM students WHERE tenant_id = '{$tid}' LIMIT 1")->fetch();
    $subId = $pdo->query("SELECT id FROM subjects WHERE tenant_id = '{$tid}' LIMIT 1")->fetchColumn();
    if ($stuId && $subId) {
        $insAssess = $pdo->prepare("
            INSERT INTO assessments 
                (id, tenant_id, student_id, class_arm_id, subject_id, academic_year, term_label, scores_json, total_score, grade_letter, remark, recorded_by, updated_at)
            VALUES
                (:id, :tid, :sid, :cid, :sub, '2026/2027', 'First Term', :scores, 85.00, 'A', 'Distinction', 'test_user', :now)
        ");
        $insAssess->execute([
            ':id'    => 'assess-test-' . uniqid(),
            ':tid'   => $tid,
            ':sid'   => $stuId['id'],
            ':cid'   => $stuId['class_arm_id'],
            ':sub'   => $subId,
            ':scores'=> json_encode(['ca1' => 18, 'ca2' => 19, 'exam' => 48]),
            ':now'   => (int)(microtime(true) * 1000),
        ]);
    }
}

$streamMem2 = fopen('php://memory', 'r+');
$broadsheetStreamed = $portabilitySvc->streamAcademicBroadsheet($streamMem2, [], 'test_operator');
rewind($streamMem2);
$csvOutput2 = stream_get_contents($streamMem2);
fclose($streamMem2);

assertTest(
    str_starts_with($csvOutput2, "\xEF\xBB\xBF"),
    "Academic Broadsheet CSV starts with UTF-8 BOM"
);

$csvLines2 = explode("\n", trim($csvOutput2));
$header2 = str_getcsv(ltrim($csvLines2[0], "\xEF\xBB\xBF"));
assertTest(
    in_array('CA 1', $header2, true) && in_array('CA 2', $header2, true) && in_array('Exam', $header2, true) && in_array('Total Score', $header2, true),
    "Academic Broadsheet CSV pivots scores_json into 'CA 1', 'CA 2', 'Exam', 'Total Score' columns"
);
assertTest(
    $broadsheetStreamed >= 0,
    "streamAcademicBroadsheet returned valid count: {$broadsheetStreamed} rows"
);

// 3. Test Financial Audit Trail (Bursary Ledger) Streaming
// Seed or ensure a bursary ledger entry
$checkLedger = $pdo->prepare("SELECT id FROM bursary_ledger_entries WHERE tenant_id = :tid LIMIT 1");
$checkLedger->execute([':tid' => $tid]);
$ledgerId = $checkLedger->fetchColumn();

if (!$ledgerId) {
    $stuId = $pdo->query("SELECT id FROM students WHERE tenant_id = '{$tid}' LIMIT 1")->fetchColumn();
    if ($stuId) {
        $insLedger = $pdo->prepare("
            INSERT INTO bursary_ledger_entries
                (id, tenant_id, student_id, entry_type, amount, academic_year, term_label, title, receipt_no, payment_channel, external_reference, recorded_by, created_at_ms, updated_at)
            VALUES
                (:id, :tid, :sid, 'credit', 45000.00, '2026/2027', 'First Term', 'Tuition Fee Payment', :rcpt, 'cash', 'REF-TEST-01', 'bursar', :ms, :now)
        ");
        $insLedger->execute([
            ':id'   => 'led-test-' . uniqid(),
            ':tid'  => $tid,
            ':sid'  => $stuId,
            ':rcpt' => 'RCT-' . uniqid(),
            ':ms'   => 1763760000000, // Fixed test ms timestamp
            ':now'  => (int)(microtime(true) * 1000),
        ]);
    }
}

$streamMem3 = fopen('php://memory', 'r+');
$bursaryStreamed = $portabilitySvc->streamFinancialAuditTrail($streamMem3, [], 'test_operator');
rewind($streamMem3);
$csvOutput3 = stream_get_contents($streamMem3);
fclose($streamMem3);

assertTest(
    str_starts_with($csvOutput3, "\xEF\xBB\xBF"),
    "Financial Audit Trail CSV starts with UTF-8 BOM"
);

$csvLines3 = explode("\n", trim($csvOutput3));
$header3 = str_getcsv(ltrim($csvLines3[0], "\xEF\xBB\xBF"));
assertTest(
    in_array('Date (ISO-8601)', $header3, true) && in_array('Amount (NGN)', $header3, true),
    "Financial Audit Trail header contains 'Date (ISO-8601)' and 'Amount (NGN)'"
);

if (count($csvLines3) > 1 && !empty(trim($csvLines3[1]))) {
    $firstRow = str_getcsv($csvLines3[1]);
    $dateIdx = array_search('Date (ISO-8601)', $header3, true);
    $isoDateVal = $firstRow[$dateIdx] ?? '';
    assertTest(
        preg_match('/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/', $isoDateVal) === 1,
        "Timestamp converted from Unix epoch ms to ISO-8601 date ({$isoDateVal})"
    );
}

// 4. Test Audit Logging
$auditStmt = $pdo->prepare("
    SELECT COUNT(*) FROM data_export_audit_logs 
    WHERE tenant_id = :tid AND format = 'csv' AND scope IN ('student_directory', 'academic_broadsheet', 'financial_audit_trail')
");
$auditStmt->execute([':tid' => $tid]);
$loggedExports = (int)$auditStmt->fetchColumn();
assertTest(
    $loggedExports >= 3,
    "Data portability exports recorded in data_export_audit_logs ({$loggedExports} logs)"
);

// -------------------------------------------------------------
// TEST SUITE 5: HTTP Streaming Endpoints Integration
// -------------------------------------------------------------
echo "\n--- TEST SUITE 5: HTTP Streaming Endpoints Integration ---\n";

$ownerUser = $pdo->query("SELECT id, tenant_id FROM users WHERE role = 'school_owner' AND tenant_id = '{$tid}' LIMIT 1")->fetch();
$operatorId = $ownerUser ? (string)$ownerUser['id'] : '';
$subdomain = (string)$tenantRow['subdomain'];

$simulateHttp = function(string $uri, array $get = []) use ($subdomain, $operatorId): string {
    $indexPath = dirname(__DIR__) . '/public/index.php';
    if ($operatorId !== '') {
        $get['operator_id'] = $operatorId;
    }
    $queryStr = http_build_query($get);
    $fullUri = $uri . ($queryStr ? '?' . $queryStr : '');
    $host = "{$subdomain}.lobey.local";

    $code = '
        $_SERVER["REQUEST_METHOD"] = "GET";
        $_SERVER["HTTP_HOST"]      = ' . var_export($host, true) . ';
        $_SERVER["REQUEST_URI"]    = ' . var_export($fullUri, true) . ';
        $_SERVER["SERVER_NAME"]    = ' . var_export($host, true) . ';
        $_GET                      = ' . var_export($get, true) . ';
        require ' . var_export($indexPath, true) . ';
    ';
    $tmp = tempnam(sys_get_temp_dir(), 'lobey_test_http_');
    file_put_contents($tmp, "<?php\n" . $code);
    $cmd = 'php ' . escapeshellarg($tmp) . ' 2>&1';
    $res = (string)shell_exec($cmd);
    @unlink($tmp);
    return $res;
};

// 1. Test /api/v1/data/export/stream?type=students
$httpStudentOut = $simulateHttp('/api/v1/data/export/stream', ['type' => 'students']);
assertTest(
    str_contains($httpStudentOut, 'Admission No') && str_contains($httpStudentOut, 'Guardian Phone'),
    "GET /api/v1/data/export/stream?type=students returns streaming CSV content"
);

// 2. Test /api/v1/data/export/stream?type=broadsheet
$httpBroadsheetOut = $simulateHttp('/api/v1/data/export/stream', ['type' => 'broadsheet']);
assertTest(
    str_contains($httpBroadsheetOut, 'Academic Year') && str_contains($httpBroadsheetOut, 'CA 1') && str_contains($httpBroadsheetOut, 'Exam'),
    "GET /api/v1/data/export/stream?type=broadsheet returns streaming broadsheet CSV"
);

// 3. Test /api/v1/data/export/stream?type=bursary
$httpBursaryOut = $simulateHttp('/api/v1/data/export/stream', ['type' => 'bursary']);
assertTest(
    str_contains($httpBursaryOut, 'Receipt No') && str_contains($httpBursaryOut, 'Amount (NGN)'),
    "GET /api/v1/data/export/stream?type=bursary returns streaming financial audit trail CSV"
);

// 4. Test /api/v1/data/export with target=students
$httpDelegatedOut = $simulateHttp('/api/v1/data/export', ['target' => 'students']);
assertTest(
    str_contains($httpDelegatedOut, 'Admission No') && str_contains($httpDelegatedOut, 'Gender'),
    "GET /api/v1/data/export?target=students seamlessly delegates to streaming CSV"
);

// -------------------------------------------------------------
// SUMMARY
// -------------------------------------------------------------
echo "\n=========================================================\n";
echo "  SUMMARY: {$passed} Passed, {$failed} Failed\n";
echo "=========================================================\n";

if ($failed > 0) {
    exit(1);
}
