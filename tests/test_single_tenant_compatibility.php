<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/src/Core/Autoloader.php';
\Lobey\Core\Autoloader::register();
\Lobey\Core\Env::load(dirname(__DIR__) . '/.env');

use Lobey\Core\Env;
use Lobey\Database\TenantDB;
use Lobey\Modules\Academics\ReportCardRenderer;
use Lobey\Modules\Academics\SyncProcessor;
use Lobey\Modules\Migration\AiMigrationAdvisor;
use Lobey\Modules\Migration\MigrationService;
use Lobey\Modules\Migration\TenantExportService;

echo "=======================================================================\n";
echo "  LOBEY OS — SINGLE-TENANT SCHOOL ARCHITECTURE COMPATIBILITY TEST\n";
echo "=======================================================================\n\n";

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

// Setup BCA Tenant
$bcaStmt = $pdo->query("SELECT * FROM tenants WHERE subdomain = 'bca' LIMIT 1");
$bcaTenant = $bcaStmt->fetch(PDO::FETCH_ASSOC);
if (!$bcaTenant) {
    echo "Creating BCA tenant for test...\n";
    $bcaId = TenantExportService::uuidV4();
    $pdo->prepare("
        INSERT INTO tenants (id, subdomain, school_name, curriculum_preset_id, plan_slug, verification_status, updated_at)
        VALUES (:id, 'bca', 'Bethany Christian Academy', 'curr-ng-nerdc-01', 'enterprise', 'verified', :now)
    ")->execute([':id' => $bcaId, ':now' => (int)(microtime(true)*1000)]);
    $bcaStmt = $pdo->query("SELECT * FROM tenants WHERE subdomain = 'bca' LIMIT 1");
    $bcaTenant = $bcaStmt->fetch(PDO::FETCH_ASSOC);
}

$tenantDb = new TenantDB($pdo, $bcaTenant['id']);

// Credit tokens for AI tests
$tracker = new \Lobey\Core\AIUsageTracker($pdo);
$tracker->addPurchasedTokens($bcaTenant['id'], 500);

// -------------------------------------------------------------------------
// STEP 1: Verify Schema Analysis on Single-Tenant Tables
// -------------------------------------------------------------------------
echo "\n--- TEST SUITE 1: Schema Classification for Single-Tenant Structure ---\n";

$advisor = new AiMigrationAdvisor($tenantDb, '', ['role' => 'school_owner', 'email' => 'admin@bca.org.ng'], $bcaTenant['id']);
$singleTenantTables = [
    [
        'table_name' => 'classrooms',
        'headers'    => ['id', 'name', 'teacher_id', 'class_level', 'created_at'],
        'sample_rows'=> [['1', 'JSS 1A', '5', 'JSS 1', '2026-01-10']]
    ],
    [
        'table_name' => 'users',
        'headers'    => ['id', 'username', 'first_name', 'last_name', 'role', 'current_class', 'class_level'],
        'sample_rows'=> [['101', 'BCA/2024/001', 'David', 'Adeyemi', 'student', 'JSS 1A', 'JSS 1']]
    ],
    [
        'table_name' => 'subjects',
        'headers'    => ['id', 'name', 'code'],
        'sample_rows'=> [['1', 'Basic Technology', 'BST101']]
    ],
    [
        'table_name' => 'grades',
        'headers'    => ['id', 'student_id', 'subject_id', 'first_note', 'first_ass', 'first_test', 'second_note', 'second_ass', 'second_test', 'exam', 'total', 'grade'],
        'sample_rows'=> [['500', '101', '1', '5', '5', '10', '5', '5', '10', '55', '95', 'A1']]
    ],
    [
        'table_name' => 'payments',
        'headers'    => ['id', 'user_id', 'amount', 'reference', 'status', 'purpose'],
        'sample_rows'=> [['1', '101', '45000', 'PAY-BCA-987654', 'success', 'school_fees']]
    ],
    [
        'table_name' => 'fee_pricing',
        'headers'    => ['id', 'fee_type_id', 'class_id', 'amount'],
        'sample_rows'=> [['1', '2', '1', '45000.00']]
    ]
];

$analysis = $advisor->analyzeSchemaForMigration($singleTenantTables);
$mappings = $analysis['mappings'] ?? [];
$entityByTable = [];
$mappingByTable = [];
$studentUserMapping = [];
foreach ($mappings as $m) {
    $entityByTable[$m['source_table']] = $m['target_entity'];
    $mappingByTable[$m['source_table']] = $m['column_mapping'] ?? [];
    if (($m['source_table'] ?? '') === 'users' && ($m['target_entity'] ?? '') === 'students') {
        $studentUserMapping = $m['column_mapping'] ?? [];
    }
}

assertCondition(($entityByTable['classrooms'] ?? '') === 'class_arms', "Table 'classrooms' maps to 'class_arms'");
assertCondition(in_array($entityByTable['users'] ?? '', ['students', 'staff'], true), "Table 'users' maps to valid user entity ('students' or 'staff')");
assertCondition(($entityByTable['subjects'] ?? '') === 'subjects', "Table 'subjects' maps to 'subjects'");
assertCondition(($entityByTable['grades'] ?? '') === 'assessments', "Table 'grades' maps to 'assessments'");
assertCondition(($entityByTable['payments'] ?? '') === 'bursary_ledger_entries', "Table 'payments' maps to 'bursary_ledger_entries'");
assertCondition(($entityByTable['fee_pricing'] ?? '') === 'fee_structures', "Table 'fee_pricing' maps to 'fee_structures'");

// Verify intelligent column mappings
$userStudentColMap = !empty($studentUserMapping) ? $studentUserMapping : ($mappingByTable['users'] ?? []);
assertCondition(in_array($userStudentColMap['admission_no'] ?? '', ['username', 'id'], true), "users.username/id mapped to admission_no");
assertCondition(($mappingByTable['grades']['admission_no'] ?? '') === 'student_id', "grades.student_id mapped to admission_no");
assertCondition(($mappingByTable['grades']['subject_code'] ?? '') === 'subject_id', "grades.subject_id mapped to subject_code");
assertCondition(isset($analysis['historical_context']), "Schema analysis includes historical context payload");

// -------------------------------------------------------------------------
// STEP 2: Ingest Single-Tenant Data into BCA Tenant
// -------------------------------------------------------------------------
echo "\n--- TEST SUITE 2: Bulk Import & Normalization into BCA Tenant ---\n";

$migrator = new MigrationService($tenantDb);

// Configure BCA 7-column academic config on tenant if not set
$bcaColumns = [
    ['key' => 'first_note',  'label' => '1st Note',  'max' => 5],
    ['key' => 'first_ass',   'label' => '1st Ass',   'max' => 5],
    ['key' => 'first_test',  'label' => '1st Test',  'max' => 10],
    ['key' => 'second_note', 'label' => '2nd Note',  'max' => 5],
    ['key' => 'second_ass',  'label' => '2nd Ass',   'max' => 5],
    ['key' => 'second_test', 'label' => '2nd Test',  'max' => 10],
    ['key' => 'exam',        'label' => 'Exam',      'max' => 60],
];
$bcaGradingScale = [
    ['min' => 85, 'max' => 100, 'grade' => 'A1', 'remark' => 'Distinction'],
    ['min' => 75, 'max' => 84.99, 'grade' => 'A2', 'remark' => 'Excellent'],
    ['min' => 70, 'max' => 74.99, 'grade' => 'B1', 'remark' => 'Very Good'],
    ['min' => 65, 'max' => 69.99, 'grade' => 'B2', 'remark' => 'Good'],
    ['min' => 60, 'max' => 64.99, 'grade' => 'UC', 'remark' => 'Upper Credit'],
    ['min' => 55, 'max' => 59.99, 'grade' => 'LC', 'remark' => 'Lower Credit'],
    ['min' => 50, 'max' => 54.99, 'grade' => 'P',  'remark' => 'Pass'],
    ['min' => 0,  'max' => 49.99, 'grade' => 'F',  'remark' => 'Fail'],
];
$customConfig = json_decode((string)($bcaTenant['custom_academic_config'] ?? '{}'), true) ?: [];
$customConfig['columns'] = $bcaColumns;
$customConfig['grading_scale'] = $bcaGradingScale;
$pdo->prepare("UPDATE tenants SET custom_academic_config = :cfg WHERE id = :tid")
    ->execute([':cfg' => json_encode($customConfig), ':tid' => $bcaTenant['id']]);

// Refresh tenant record
$bcaTenant['custom_academic_config'] = json_encode($customConfig);

// Simulate datasets exported directly from single-tenant database
$datasets = [
    [
        'entity' => 'class_arms',
        'rows'   => [
            ['level_name' => 'JSS 1', 'arm_label' => 'Alpha', 'stage_name' => 'Junior Secondary', 'capacity' => 40],
            ['level_name' => 'SS 2',  'arm_label' => 'Science', 'stage_name' => 'Senior Secondary', 'capacity' => 35],
        ]
    ],
    [
        'entity' => 'subjects',
        'rows'   => [
            ['code' => 'MTH-101', 'name' => 'General Mathematics'],
            ['code' => 'ENG-101', 'name' => 'English Language'],
            ['code' => 'CHM-201', 'name' => 'Chemistry'],
        ]
    ],
    [
        'entity' => 'students',
        'rows'   => [
            [
                'username'      => 'BCA/2026/001',
                'first_name'    => 'Chinedu',
                'last_name'     => 'Eze',
                'gender'        => 'Male',
                'current_class' => 'JSS 1 Alpha',
                'guardian_name' => 'Obinna Eze',
                'guardian_phone'=> '08031234567'
            ],
            [
                'username'      => 'BCA/2026/002',
                'full_name'     => 'Amina Bello',
                'gender'        => 'Female',
                'class_level'   => 'JSS 1',
                'arm'           => 'Alpha',
                'guardian_name' => 'Ibrahim Bello',
                'guardian_phone'=> '08039876543'
            ],
            [
                'username'      => 'BCA/2026/050',
                'first_name'    => 'Folake',
                'last_name'     => 'Adeyemi',
                'gender'        => 'F',
                'current_class' => 'SS 2 Science',
                'guardian_name' => 'Tunde Adeyemi',
                'guardian_phone'=> '08021112233'
            ]
        ]
    ],
    [
        'entity' => 'assessments',
        'rows'   => [
            [
                'admission_no' => 'BCA/2026/001',
                'subject_code' => 'MTH-101',
                'academic_year'=> '2026/2027',
                'term_label'   => 'First Term',
                // BCA 7-column continuous assessment breakdown
                'first_note'   => 5.0,
                'first_ass'    => 4.5,
                'first_test'   => 9.0,
                'second_note'  => 5.0,
                'second_ass'   => 5.0,
                'second_test'  => 8.5,
                'exam'         => 51.0,
                'total'        => 88.0,
                'grade'        => 'A1',
            ],
            [
                'admission_no' => 'BCA/2026/002',
                'subject_code' => 'MTH-101',
                'academic_year'=> '2026/2027',
                'term_label'   => 'First Term',
                'first_note'   => 4.0,
                'first_ass'    => 4.0,
                'first_test'   => 7.0,
                'second_note'  => 4.0,
                'second_ass'   => 4.0,
                'second_test'  => 8.0,
                'exam'         => 42.0,
                'total'        => 73.0,
                'grade'        => 'B1',
            ]
        ]
    ]
];

$batchResult = $migrator->commitBatch($datasets, [
    'source_format'    => 'sql',
    'source_filename'  => 'bcaorgng_bca246_dump.sql',
    'duplicate_policy' => 'update',
    'academic_year'    => '2026/2027',
    'term_label'       => 'First Term'
], ['id' => 'test-admin', 'role' => 'admin']);

assertCondition($batchResult['status'] === 'committed', "Migration batch committed successfully");
assertCondition(($batchResult['rows_imported'] + $batchResult['rows_updated']) >= 7, "Imported/updated single-tenant rows");

// Verify student record in database
$stuCheck = $pdo->prepare("SELECT * FROM students WHERE tenant_id = :tid AND admission_no = 'BCA/2026/001'");
$stuCheck->execute([':tid' => $bcaTenant['id']]);
$stu = $stuCheck->fetch(PDO::FETCH_ASSOC);
assertCondition(!empty($stu), "Student BCA/2026/001 created from username");
assertCondition($stu['first_name'] === 'Chinedu' && $stu['last_name'] === 'Eze', "Student name correctly parsed");

// Verify student from full_name
$stu2Check = $pdo->prepare("SELECT * FROM students WHERE tenant_id = :tid AND admission_no = 'BCA/2026/002'");
$stu2Check->execute([':tid' => $bcaTenant['id']]);
$stu2 = $stu2Check->fetch(PDO::FETCH_ASSOC);
assertCondition(!empty($stu2) && $stu2['first_name'] === 'Amina' && $stu2['last_name'] === 'Bello', "Student Amina Bello parsed from full_name");

// Verify assessment scores_json preserved all 7 components
$assCheck = $pdo->prepare("
    SELECT a.*, s.name as sub_name
    FROM assessments a
    JOIN subjects s ON s.id = a.subject_id
    WHERE a.tenant_id = :tid AND a.student_id = :sid AND s.code = 'MTH-101'
");
$assCheck->execute([':tid' => $bcaTenant['id'], ':sid' => $stu['id']]);
$ass = $assCheck->fetch(PDO::FETCH_ASSOC);
assertCondition(!empty($ass), "Assessment record created for BCA/2026/001 in Mathematics");

$scores = json_decode((string)$ass['scores_json'], true) ?: [];
assertCondition(isset($scores['first_note']) && $scores['first_note'] == 5.0, "scores_json preserves 'first_note' (5.0)");
assertCondition(isset($scores['first_ass']) && $scores['first_ass'] == 4.5, "scores_json preserves 'first_ass' (4.5)");
assertCondition(isset($scores['first_test']) && $scores['first_test'] == 9.0, "scores_json preserves 'first_test' (9.0)");
assertCondition(isset($scores['second_note']) && $scores['second_note'] == 5.0, "scores_json preserves 'second_note' (5.0)");
assertCondition(isset($scores['second_ass']) && $scores['second_ass'] == 5.0, "scores_json preserves 'second_ass' (5.0)");
assertCondition(isset($scores['second_test']) && $scores['second_test'] == 8.5, "scores_json preserves 'second_test' (8.5)");
assertCondition(isset($scores['exam']) && $scores['exam'] == 51.0, "scores_json preserves 'exam' (51.0)");
assertCondition((float)$ass['total_score'] == 88.0, "total_score correctly computed as 88.0");
assertCondition($ass['grade_letter'] === 'A1', "grade_letter matches 'A1'");

// -------------------------------------------------------------------------
// STEP 3: Verify ReportCardRenderer with 7-column Assessment
// -------------------------------------------------------------------------
echo "\n--- TEST SUITE 3: Report Card & Broadsheet Rendering with 7 Columns ---\n";

$renderer = new ReportCardRenderer($tenantDb, $bcaTenant);
$reportHtml = $renderer->renderHtml('report_card', $stu['class_arm_id'], '2026/2027', 'First Term', $stu['id']);

assertCondition(str_contains($reportHtml, '1st Note (5)'), "Report card table header contains '1st Note (5)'");
assertCondition(str_contains($reportHtml, '1st Test (10)'), "Report card table header contains '1st Test (10)'");
assertCondition(str_contains($reportHtml, '2nd Test (10)'), "Report card table header contains '2nd Test (10)'");
assertCondition(str_contains($reportHtml, 'Exam (60)'), "Report card table header contains 'Exam (60)'");
assertCondition(str_contains($reportHtml, 'Chinedu Eze'), "Report card displays student name Chinedu Eze");
assertCondition(str_contains($reportHtml, '88'), "Report card renders total score 88");
assertCondition(str_contains($reportHtml, '1st of 2'), "Class position correctly computed as 1st of 2");

$broadsheetHtml = $renderer->renderHtml('broadsheet', $stu['class_arm_id'], '2026/2027', 'First Term');
assertCondition(str_contains($broadsheetHtml, 'Class Broadsheet'), "Broadsheet document renders successfully");
assertCondition(str_contains($broadsheetHtml, 'Chinedu Eze') && str_contains($broadsheetHtml, 'Amina Bello'), "Broadsheet lists all class students");

// -------------------------------------------------------------------------
// STEP 4: Offline Sync & Conflict Resolution for 7-Column Scores
// -------------------------------------------------------------------------
echo "\n--- TEST SUITE 4: Offline Sync Processor CRDT with Dynamic Scores ---\n";

$sync = new SyncProcessor($tenantDb);
$nowMs = (int)(microtime(true) * 1000);
$mutation = [
    'mutation_id'      => TenantExportService::uuidV4(),
    'entity_table'     => 'assessments',
    'client_timestamp' => $nowMs + 500,
    'payload'          => [
        'id'            => $ass['id'],
        'student_id'    => $stu['id'],
        'class_arm_id'  => $stu['class_arm_id'],
        'subject_id'    => $ass['subject_id'],
        'academic_year' => '2026/2027',
        'term_label'    => 'First Term',
        'scores_json'   => [
            'first_note' => 5.0, 'first_ass' => 5.0, 'first_test' => 10.0,
            'second_note'=> 5.0, 'second_ass'=> 5.0, 'second_test'=> 10.0,
            'exam'       => 55.0
        ],
        'total_score'   => 95.0,
        'grade_letter'  => 'A1',
        'remark'        => 'Distinction'
    ]
];

$syncResult = $sync->processBatch([$mutation], $nowMs, ['id' => 'owner-1', 'role' => 'school_owner']);
assertCondition(($syncResult['status'] ?? '') === 'ok' && in_array($mutation['mutation_id'], $syncResult['ack_mutation_ids'] ?? [], true), "SyncProcessor accepted offline mutation with 7 score components");

$refreshedAss = $pdo->query("SELECT * FROM assessments WHERE id = '{$ass['id']}'")->fetch(PDO::FETCH_ASSOC);
assertCondition((float)$refreshedAss['total_score'] === 95.0, "total_score updated to 95.0 via offline sync");
$refScores = json_decode((string)$refreshedAss['scores_json'], true) ?: [];
assertCondition($refScores['first_test'] == 10.0 && $refScores['exam'] == 55.0, "scores_json updated cleanly via sync");

// -------------------------------------------------------------------------
// STEP 5: Automated Tenant Backup Redundancy
// -------------------------------------------------------------------------
echo "\n--- TEST SUITE 5: Backup Redundancy Execution ---\n";

$backupScript = dirname(__DIR__) . '/cron/backup_tenants.php';
$outDir = dirname(__DIR__) . '/backups/test_run_' . date('Ymd');
$cmd = sprintf('"%s" "%s" --tenant=bca --out="%s"', PHP_BINARY, $backupScript, $outDir);
exec($cmd, $backupOutput, $backupExitCode);

assertCondition($backupExitCode === 0, "Daily tenant backup script exited with code 0");

$todayDir = $outDir . '/' . date('Y-m-d');
$jsonGz = $todayDir . '/bca.json.gz';
$sqlGz = $todayDir . '/bca.sql.gz';
assertCondition(is_file($jsonGz), "bca.json.gz created");
assertCondition(is_file($sqlGz), "bca.sql.gz created");

if (is_file($jsonGz)) {
    $rawJson = gzdecode(file_get_contents($jsonGz));
    $parsed = json_decode($rawJson, true);
    assertCondition(isset($parsed['tables']['assessments']) && count($parsed['tables']['assessments']) >= 2, "Backup contains exported assessments with full scores_json");
    assertCondition(isset($parsed['tables']['students']) && count($parsed['tables']['students']) >= 3, "Backup contains exported students");
}

// Cleanup test backup dir
if (is_dir($outDir)) {
    foreach (glob($todayDir . '/*') as $f) @unlink($f);
    @rmdir($todayDir);
    @rmdir($outDir);
}

// -------------------------------------------------------------------------
// STEP 6: High-Volume Multi-Session Bulk Processing & Context Recall
// -------------------------------------------------------------------------
echo "\n--- TEST SUITE 6: High-Volume Multi-Session Bulk Processing & Memory Recall ---\n";

// 1. Prepare 50 students and 20 subjects
$bulkSubjects = [];
for ($s = 1; $s <= 20; $s++) {
    $bulkSubjects[] = [
        'code' => sprintf('BULK-%02d', $s),
        'name' => sprintf('Bulk Course %02d', $s),
    ];
}

$bulkStudents = [];
for ($st = 1; $st <= 50; $st++) {
    $bulkStudents[] = [
        'username'      => sprintf('BULK/2026/%04d', $st),
        'first_name'    => 'Student' . $st,
        'last_name'     => 'Benchmarker',
        'gender'        => ($st % 2 === 0) ? 'F' : 'M',
        'current_class' => 'JSS 1 Alpha',
    ];
}

// 2. Generate 3,000 assessment rows across 3 legacy sessions (session_id 1, 2, 3) and 3 terms (term_id 1, 2, 3)
$bulkAssessments = [];
$sessionMap = [
    '1' => '2023/2024',
    '2' => '2024/2025',
    '3' => '2025/2026',
];
$termMap = [
    '1' => 'First Term',
    '2' => 'Second Term',
    '3' => 'Third Term',
];

$count = 0;
for ($st = 1; $st <= 50; $st++) {
    for ($s = 1; $s <= 20; $s++) {
        for ($term = 1; $term <= 3; $term++) {
            $sessId = (string)(($count % 3) + 1);
            $bulkAssessments[] = [
                'admission_no' => sprintf('BULK/2026/%04d', $st),
                'subject_code' => sprintf('BULK-%02d', $s),
                'session_id'   => $sessId,
                'term_id'      => (string)$term,
                'first_note'   => 5.0,
                'first_ass'    => 4.5,
                'first_test'   => 9.0,
                'second_note'  => 5.0,
                'second_ass'   => 5.0,
                'second_test'  => 8.5,
                'exam'         => 50.0,
                'total'        => 87.0,
                'grade'        => 'A1',
            ];
            $count++;
        }
    }
}

$bulkDatasets = [
    ['entity' => 'subjects',    'rows' => $bulkSubjects],
    ['entity' => 'students',    'rows' => $bulkStudents],
    ['entity' => 'assessments', 'rows' => $bulkAssessments],
];

echo "Benchmarking chunked bulk ingestion of " . count($bulkAssessments) . " multi-session assessment rows...\n";
$benchStart = microtime(true);

$mappingPlanToSave = [
    'mappings' => [
        ['source_table' => 'grades', 'target_entity' => 'assessments', 'column_mapping' => ['admission_no' => 'student_id', 'subject_code' => 'subject_id', 'academic_year' => 'session_id', 'term_label' => 'term_id']],
        ['source_table' => 'users',  'target_entity' => 'students',    'column_mapping' => ['admission_no' => 'username', 'first_name' => 'first_name', 'last_name' => 'last_name']]
    ]
];

$bulkResult = $migrator->commitBatch($bulkDatasets, [
    'source_format'    => 'sql',
    'source_filename'  => 'legacy_historical_dump.sql',
    'duplicate_policy' => 'update',
    'session_map'      => $sessionMap,
    'term_map'         => $termMap,
    'mapping_plan'     => $mappingPlanToSave,
    'academic_year'    => '2025/2026',
    'term_label'       => 'First Term',
], ['id' => 'test-admin', 'role' => 'admin']);

$benchElapsed = microtime(true) - $benchStart;
$totalRowsProcessed = $bulkResult['rows_imported'] + $bulkResult['rows_updated'];
$rate = ($benchElapsed > 0) ? round($totalRowsProcessed / $benchElapsed) : 0;
echo "Processed {$totalRowsProcessed} rows in " . round($benchElapsed, 3) . "s (~{$rate} rows/sec)\n";

assertCondition($bulkResult['status'] === 'committed', "High-volume batch committed successfully");
assertCondition($bulkResult['rows_imported'] >= 3000, "Imported >= 3000 assessment rows");
assertCondition($benchElapsed < 15.0, "Bulk import completed in < 15.0s (achieved " . round($benchElapsed, 3) . "s)");

// 3. Verify that migration_batches retained the multi-session context and mapping plan
$batchCheck = $pdo->prepare("SELECT mapping_plan_json, session_context_json FROM migration_batches WHERE id = :bid");
$batchCheck->execute([':bid' => $bulkResult['batch_id']]);
$savedBatch = $batchCheck->fetch(PDO::FETCH_ASSOC);

assertCondition(!empty($savedBatch['mapping_plan_json']), "migration_batches recorded mapping_plan_json");
assertCondition(!empty($savedBatch['session_context_json']), "migration_batches recorded session_context_json");

$sessCtx = json_decode((string)$savedBatch['session_context_json'], true) ?: [];
$touched = $sessCtx['touched_sessions'] ?? [];
assertCondition(in_array('2023/2024', $touched, true) && in_array('2024/2025', $touched, true) && in_array('2025/2026', $touched, true), "session_context_json remembers all 3 historical sessions");

// 4. Verify that AiMigrationAdvisor recalls past sessions and context
$historicalCtx = $advisor->getHistoricalMigrationContext();
assertCondition($historicalCtx['past_batches_count'] >= 2, "Historical context reports past batches");
assertCondition(in_array('2023/2024', $historicalCtx['remembered_sessions'], true), "AiAdvisor remembered session '2023/2024'");
assertCondition(in_array('2024/2025', $historicalCtx['remembered_sessions'], true), "AiAdvisor remembered session '2024/2025'");
assertCondition(in_array('2025/2026', $historicalCtx['remembered_sessions'], true), "AiAdvisor remembered session '2025/2026'");
assertCondition(!empty($historicalCtx['past_mapping_plans']), "AiAdvisor remembered past mapping plans");

// 5. Verify accuracy of grade queries across different historical sessions
$sess1Count = (int)$pdo->query("SELECT COUNT(*) FROM assessments a JOIN students s ON s.id = a.student_id WHERE a.tenant_id = '{$bcaTenant['id']}' AND a.academic_year = '2023/2024' AND s.admission_no LIKE 'BULK/2026/%'")->fetchColumn();
$sess2Count = (int)$pdo->query("SELECT COUNT(*) FROM assessments a JOIN students s ON s.id = a.student_id WHERE a.tenant_id = '{$bcaTenant['id']}' AND a.academic_year = '2024/2025' AND s.admission_no LIKE 'BULK/2026/%'")->fetchColumn();
$sess3Count = (int)$pdo->query("SELECT COUNT(*) FROM assessments a JOIN students s ON s.id = a.student_id WHERE a.tenant_id = '{$bcaTenant['id']}' AND a.academic_year = '2025/2026' AND s.admission_no LIKE 'BULK/2026/%'")->fetchColumn();

assertCondition($sess1Count === 1000, "Exactly 1,000 grades mapped to session 2023/2024");
assertCondition($sess2Count === 1000, "Exactly 1,000 grades mapped to session 2024/2025");
assertCondition($sess3Count === 1000, "Exactly 1,000 grades mapped to session 2025/2026");

// Verify 1 sample assessment in 2023/2024
$sampleAss = $pdo->query("
    SELECT a.*, s.admission_no, sub.code as sub_code
    FROM assessments a
    JOIN students s ON s.id = a.student_id
    JOIN subjects sub ON sub.id = a.subject_id
    WHERE a.tenant_id = '{$bcaTenant['id']}' AND a.academic_year = '2023/2024'
    LIMIT 1
")->fetch(PDO::FETCH_ASSOC);

assertCondition(!empty($sampleAss), "Sample historical assessment found");
assertCondition(str_starts_with($sampleAss['admission_no'], 'BULK/2026/'), "Sample assessment correctly linked to student UUID");
assertCondition(str_starts_with($sampleAss['sub_code'], 'BULK-'), "Sample assessment correctly linked to subject UUID");

// Clean up bulk test data
$pdo->prepare("DELETE FROM assessments WHERE tenant_id = :tid AND academic_year IN ('2023/2024', '2024/2025', '2025/2026')")->execute([':tid' => $bcaTenant['id']]);
$pdo->prepare("DELETE FROM students WHERE tenant_id = :tid AND admission_no LIKE 'BULK/2026/%'")->execute([':tid' => $bcaTenant['id']]);
$pdo->prepare("DELETE FROM subjects WHERE tenant_id = :tid AND code LIKE 'BULK-%'")->execute([':tid' => $bcaTenant['id']]);

// Clean up test migration data for clean slate
$pdo->prepare("DELETE FROM assessments WHERE tenant_id = :tid")->execute([':tid' => $bcaTenant['id']]);
$pdo->prepare("DELETE FROM students WHERE tenant_id = :tid AND admission_no LIKE 'BCA/2026/%'")->execute([':tid' => $bcaTenant['id']]);

echo "\n=======================================================================\n";
echo "  SUMMARY: {$passed} Passed, {$failed} Failed\n";
echo "=======================================================================\n";
