<?php
declare(strict_types=1);

/**
 * ============================================================================
 * LOBEY OS — DATABASE RESET & SMART SEEDING CLI UTILITY
 * ============================================================================
 * Safely wipes all transactional school data while strictly preserving core
 * platform configurations, and injects realistic, mathematically coherent,
 * relational test datasets for active school workspaces.
 *
 * Usage:
 *   php database/seed.php --force
 *   php database/seed.php --force --per-arm=35
 *   php database/seed.php --force --tenant=bca
 *   php database/seed.php --help
 * ============================================================================
 */

// 1. Strict CLI-Only Execution Guardrail
if (php_sapi_name() !== 'cli') {
    http_response_code(403);
    exit("CLI only\n");
}

$projectRoot = dirname(__DIR__);

// Load Autoloader & Environment
require_once $projectRoot . '/src/Core/Autoloader.php';
\Lobey\Core\Autoloader::register();

if (file_exists($projectRoot . '/.env')) {
    \Lobey\Core\Env::load($projectRoot . '/.env');
}

// ============================================================================
// ANSI Color & CLI Formatting Helper
// ============================================================================
final class TermColor {
    public const RESET   = "\033[0m";
    public const BOLD    = "\033[1m";
    public const DIM     = "\033[2m";
    public const RED     = "\033[31m";
    public const GREEN   = "\033[32m";
    public const YELLOW  = "\033[33m";
    public const BLUE    = "\033[34m";
    public const MAGENTA = "\033[35m";
    public const CYAN    = "\033[36m";
    public const WHITE   = "\033[37m";
    public const GRAY    = "\033[90m";

    public static function check(): string {
        return self::GREEN . self::BOLD . "[✓]" . self::RESET;
    }
    public static function warn(): string {
        return self::YELLOW . self::BOLD . "[!]" . self::RESET;
    }
    public static function fail(): string {
        return self::RED . self::BOLD . "[✗]" . self::RESET;
    }
    public static function info(): string {
        return self::CYAN . self::BOLD . "[i]" . self::RESET;
    }
    public static function bullet(): string {
        return self::GRAY . " • " . self::RESET;
    }
}

// ============================================================================
// Parse Command Line Arguments & Options
// ============================================================================
$args = $argv;
array_shift($args); // remove script name

$options = [
    'force'    => false,
    'help'     => false,
    'quiet'    => false,
    'per-arm'  => 32, // Default 32 students per arm (30-50 range)
    'tenant'   => null,
    'dry-run'  => false,
];

foreach ($args as $arg) {
    if ($arg === '--force' || $arg === '-f') {
        $options['force'] = true;
    } elseif ($arg === '--help' || $arg === '-h') {
        $options['help'] = true;
    } elseif ($arg === '--quiet' || $arg === '-q') {
        $options['quiet'] = true;
    } elseif ($arg === '--dry-run') {
        $options['dry-run'] = true;
    } elseif (str_starts_with($arg, '--per-arm=')) {
        $val = (int)substr($arg, 10);
        $options['per-arm'] = max(30, min(50, $val));
    } elseif (str_starts_with($arg, '--tenant=')) {
        $options['tenant'] = trim(substr($arg, 9));
    }
}

// Help Menu
if ($options['help']) {
    echo "\n" . TermColor::CYAN . TermColor::BOLD . "LOBEY OS DATABASE RESET & SMART SEEDER" . TermColor::RESET . "\n";
    echo "Usage: php database/seed.php [options]\n\n";
    echo "Options:\n";
    echo "  --force, -f        Confirm execution of destructive reset and seeding.\n";
    echo "  --per-arm=<n>      Number of students per class arm (default: 32, clamped 30-50).\n";
    echo "  --tenant=<id|sub>  Seed only a specific tenant by UUID or subdomain.\n";
    echo "  --quiet, -q        Suppress granular step output.\n";
    echo "  --dry-run          Simulate execution without modifying the database.\n";
    echo "  --help, -h         Show this help screen.\n\n";
    exit(0);
}

// Banner
echo "\n" . TermColor::CYAN . TermColor::BOLD . "================================================================================" . TermColor::RESET . "\n";
echo "  " . TermColor::WHITE . TermColor::BOLD . "LOBEY OS — DATABASE RESET & SMART SEEDING CLI UTILITY" . TermColor::RESET . "\n";
echo "  " . TermColor::GRAY . "High-Performance Relational Test Data Generator (PHP 8.2+ / MySQL 8 / MariaDB)" . TermColor::RESET . "\n";
echo TermColor::CYAN . TermColor::BOLD . "================================================================================" . TermColor::RESET . "\n\n";

// 2. Environment Protection Guardrail
$appEnv = strtolower(trim((string)\Lobey\Core\Env::get('APP_ENV', 'development')));
if ($appEnv === 'production') {
    echo TermColor::fail() . " " . TermColor::RED . TermColor::BOLD . "CRITICAL SAFETY ABORT: Database reset cannot run in PRODUCTION (APP_ENV=production)." . TermColor::RESET . "\n\n";
    exit(1);
}

// Force Flag Verification Guardrail
if (!$options['force']) {
    echo TermColor::warn() . " " . TermColor::YELLOW . TermColor::BOLD . "SAFETY GUARD ACTIVE: Manual confirmation required." . TermColor::RESET . "\n";
    echo "    This utility will " . TermColor::RED . "PERMANENTLY WIPE" . TermColor::RESET . " all transactional records\n";
    echo "    (students, class arms, subjects, fees, ledger entries, assessments, and logs).\n\n";
    echo "    To proceed, execute with the " . TermColor::WHITE . TermColor::BOLD . "--force" . TermColor::RESET . " flag:\n";
    echo "        " . TermColor::GREEN . "php database/seed.php --force" . TermColor::RESET . "\n\n";
    echo "    Options:\n";
    echo "        " . TermColor::GREEN . "php database/seed.php --force --per-arm=40" . TermColor::RESET . " (30-50 students per arm)\n";
    echo "        " . TermColor::GREEN . "php database/seed.php --force --tenant=westwood" . TermColor::RESET . "\n\n";
    exit(1);
}

echo TermColor::check() . " Environment verified: " . TermColor::WHITE . TermColor::BOLD . $appEnv . TermColor::RESET . "\n";
echo TermColor::check() . " Force flag confirmed: " . TermColor::WHITE . TermColor::BOLD . "--force" . TermColor::RESET . "\n";

// Connect to Database via PDO
$dbHost = \Lobey\Core\Env::get('DB_HOST', '127.0.0.1');
$dbName = \Lobey\Core\Env::get('DB_NAME', 'lobey_os');
$dbUser = \Lobey\Core\Env::get('DB_USER', 'root');
$dbPass = \Lobey\Core\Env::get('DB_PASS', '');

try {
    $pdo = new PDO(
        "mysql:host={$dbHost};dbname={$dbName};charset=utf8mb4",
        $dbUser,
        $dbPass,
        [
            PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES   => false,
        ]
    );
    echo TermColor::check() . " Connected to database: " . TermColor::WHITE . "{$dbName}@{$dbHost}" . TermColor::RESET . "\n\n";
} catch (PDOException $e) {
    echo TermColor::fail() . " " . TermColor::RED . "Database connection failed: " . $e->getMessage() . TermColor::RESET . "\n\n";
    exit(1);
}

if ($options['dry-run']) {
    echo TermColor::warn() . " DRY RUN MODE: Database modifications will not be committed.\n\n";
}

$startTime = microtime(true);

// ============================================================================
// Batch Insertion Helper Function
// ============================================================================
function batchInsert(PDO $pdo, string $table, array $columns, array $rows, int $chunkSize = 150): int {
    if (empty($rows)) return 0;
    $colList = implode(', ', array_map(fn($c) => "`{$c}`", $columns));
    $numCols = count($columns);
    $totalInserted = 0;

    $chunks = array_chunk($rows, $chunkSize);
    foreach ($chunks as $chunk) {
        $rowPlaceholders = [];
        $values = [];
        foreach ($chunk as $row) {
            $rowPlaceholders[] = '(' . implode(', ', array_fill(0, $numCols, '?')) . ')';
            foreach ($columns as $col) {
                $values[] = $row[$col] ?? null;
            }
        }
        $sql = "INSERT INTO `{$table}` ({$colList}) VALUES " . implode(', ', $rowPlaceholders);
        $stmt = $pdo->prepare($sql);
        $stmt->execute($values);
        $totalInserted += count($chunk);
    }
    return $totalInserted;
}

function generateUuid(): string {
    $data = random_bytes(16);
    $data[6] = chr((ord($data[6]) & 0x0f) | 0x40);
    $data[8] = chr((ord($data[8]) & 0x3f) | 0x80);
    return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($data), 4));
}

// ============================================================================
// Realistic Nigerian Identity Data Pools
// ============================================================================
$MALE_NAMES = [
    'Chukwuemeka', 'Oluwaseun', 'Babatunde', 'Emeka', 'Ibrahim', 'Damilola',
    'Musa', 'Chinedu', 'Femi', 'Yusuf', 'Tunde', 'Kelechi', 'Adekunle',
    'Abubakar', 'Obinna', 'Segun', 'Uche', 'Suleiman', 'Faruk', 'Ayomide',
    'Oladipo', 'Chidi', 'Nnamdi', 'Godswill', 'Seyi', 'Victor', 'Emmanuel',
    'David', 'Daniel', 'Michael', 'Samuel', 'Gideon', 'Somtochukwu', 'Tobi'
];

$FEMALE_NAMES = [
    'Aisha', 'Chioma', 'Fatima', 'Zainab', 'Ngozi', 'Kehinde', 'Blessing',
    'Amina', 'Hauwa', 'Kemi', 'Halima', 'Folashade', 'Amaka', 'Maryam',
    'Funmilayo', 'Precious', 'Nkechi', 'Adanna', 'Yetunde', 'Zahra', 'Bukola',
    'Grace', 'Chiamaka', 'Mercy', 'Faith', 'Omolara', 'Joy', 'Esther', 'Comfort', 'Peace'
];

$SURNAMES = [
    'Adeyemi', 'Okafor', 'Danjuma', 'Balogun', 'Eze', 'Bello', 'Nwosu', 'Adeleke',
    'Sanusi', 'Okonkwo', 'Alabi', 'Lawal', 'Ojo', 'Garba', 'Momoh', 'Akinyemi',
    'Chukwu', 'Babangida', 'Ogunleye', 'Nwachukwu', 'Abiola', 'Salami', 'Oladipo',
    'Igwe', 'Kalu', 'Mohammed', 'Sani', 'Mustapha', 'Adebayo', 'Okoro', 'Ajayi',
    'Aliyu', 'Umar', 'Soyinka', 'Achebe', 'Soludo', 'Obi', 'Tinubu', 'Akintola'
];

// Fetch target active tenants
$tenantSql = "SELECT * FROM tenants WHERE verification_status IN ('verified', 'pending_review', 'on_hold')";
$tenantParams = [];

if ($options['tenant'] !== null) {
    $tenantSql .= " AND (id = :tq1 OR subdomain = :tq2)";
    $tenantParams[':tq1'] = $options['tenant'];
    $tenantParams[':tq2'] = $options['tenant'];
}

$stmt = $pdo->prepare($tenantSql);
$stmt->execute($tenantParams);
$tenants = $stmt->fetchAll(PDO::FETCH_ASSOC);

if (empty($tenants) && $options['tenant'] === null) {
    // Fallback: look for all non-suspended tenants if none in verified/pending
    $fallbackStmt = $pdo->query("SELECT * FROM tenants WHERE verification_status != 'suspended'");
    $tenants = $fallbackStmt->fetchAll(PDO::FETCH_ASSOC);
}

if (empty($tenants)) {
    echo TermColor::warn() . " No matching school found in `tenants` for target: " . ($options['tenant'] ?? 'all active') . ".\n\n";
    exit(0);
}

// ============================================================================
// PHASE 1: TRUNCATION & PRESERVATION
// ============================================================================
echo TermColor::BOLD . "[PHASE 1] Truncation & Preservation Logic" . TermColor::RESET . "\n";
echo str_repeat("─", 80) . "\n";

// Ensure single-tenant Bursary schema before disabling FK checks or starting transactions
\Lobey\Database\Phase16SingleTenantBursaryMigrator::ensure($pdo);

// Disable foreign key checks
$pdo->exec("SET FOREIGN_KEY_CHECKS = 0;");
echo TermColor::info() . " Foreign key checks disabled (SET FOREIGN_KEY_CHECKS = 0)\n";

// Tables to CLEAR (Transactional & Audit Data)
$tablesToClear = [
    'attendance_logs',
    'assessments',
    'report_card_remarks',
    'student_subject_enrollments',
    'cbt_attempts',
    'cbt_exams',
    'result_checker_pins',
    'bursary_ledger_entries',
    'fee_structures',
    'students',
    'staff_academic_scopes',
    'subjects',
    'class_arms',
    'sync_mutations_log',
    'terminal_audit_logs',
    'support_impersonation_logs',
];

$clearedCount = 0;
if ($options['tenant'] !== null) {
    // Tenant-scoped truncation: only clear data belonging to target tenant(s)
    foreach ($tenants as $t) {
        $tid = $t['id'];
        foreach ($tablesToClear as $table) {
            $col = ($table === 'support_impersonation_logs') ? 'target_tenant_id' : 'tenant_id';
            try {
                if (!$options['dry-run']) {
                    $pdo->exec("DELETE FROM `{$table}` WHERE `{$col}` = '{$tid}'");
                }
                $clearedCount++;
            } catch (PDOException) {
                // Table might not have column or already empty
            }
        }
        if (!$options['dry-run']) {
            $pdo->exec("DELETE FROM `users` WHERE tenant_id = '{$tid}' AND role IN ('student', 'parent')");
        }
    }
    echo TermColor::check() . " Cleared transactional data for school: " . TermColor::WHITE . TermColor::BOLD . $tenants[0]['school_name'] . TermColor::RESET . "\n";
} else {
    // Global wipe: truncate transactional tables for all schools
    foreach ($tablesToClear as $table) {
        try {
            if (!$options['dry-run']) {
                $pdo->exec("TRUNCATE TABLE `{$table}`");
            }
            $clearedCount++;
        } catch (PDOException) {
            if (!$options['dry-run']) {
                $pdo->exec("DELETE FROM `{$table}`");
            }
            $clearedCount++;
        }
    }
    echo TermColor::check() . " Cleared " . TermColor::WHITE . TermColor::BOLD . $clearedCount . TermColor::RESET . " transactional tables (students, assessments, fees, ledgers, logs)\n";

    // Clean student/parent users while preserving superadmins, school owners, and root staff
    if (!$options['dry-run']) {
        $delUsersStmt = $pdo->exec("DELETE FROM `users` WHERE role IN ('student', 'parent')");
        echo TermColor::check() . " Preserved core platform users & removed transient student/parent user records\n";
    }
}

echo TermColor::check() . " Preserved core registries: " . TermColor::WHITE . "curriculum_presets, subscription_plans, marketplace_modules, tenants, tenant_modules, tenant_roles, users" . TermColor::RESET . "\n\n";

// ============================================================================
// PHASE 2: RELATIONAL DATA SEEDING
// ============================================================================
echo TermColor::BOLD . "[PHASE 2] Relational Data Seeding per Active Tenant" . TermColor::RESET . "\n";
echo str_repeat("─", 80) . "\n";

// Pre-load curriculum presets for scoring & assessment rules
$presetStmt = $pdo->query("SELECT * FROM curriculum_presets");
$presetsById = [];
while ($row = $presetStmt->fetch(PDO::FETCH_ASSOC)) {
    $row['assessment_parsed'] = json_decode((string)$row['assessment_schema'], true) ?: [];
    $row['grading_parsed'] = json_decode((string)$row['grading_scale'], true) ?: [];
    $presetsById[$row['id']] = $row;
}

// Global metrics collectors
$totalSeededStudents    = 0;
$totalSeededAssessments = 0;
$totalSeededAttendance  = 0;
$totalBilledAmount      = 0.0;
$totalCollectedAmount   = 0.0;
$totalLedgerEntries     = 0;

$studentsPerArm = $options['per-arm'];
$nowMs = (int)(microtime(true) * 1000);

// Generate 5 distinct past weekday dates for attendance
$attendanceDates = [];
$checkDate = new DateTime('now');
while (count($attendanceDates) < 5) {
    $dow = (int)$checkDate->format('N'); // 1 = Mon, 7 = Sun
    if ($dow <= 5) {
        $attendanceDates[] = $checkDate->format('Y-m-d');
    }
    $checkDate->modify('-1 day');
}
sort($attendanceDates); // Ascending order (Mon -> Fri)

$tenantCount = count($tenants);
$tenantIndex = 0;

foreach ($tenants as $tenant) {
    $tenantIndex++;
    $tenantId = $tenant['id'];
    $schoolName = $tenant['school_name'];
    $subdomain = $tenant['subdomain'];
    $tenantStart = microtime(true);

    echo TermColor::CYAN . TermColor::BOLD . "─── [{$tenantIndex}/{$tenantCount}] {$schoolName} (subdomain: {$subdomain}) " . str_repeat("─", max(2, 60 - strlen($schoolName) - strlen($subdomain))) . TermColor::RESET . "\n";

    // Locate school owner or administrator user ID for audit assignment
    $adminStmt = $pdo->prepare("SELECT id FROM users WHERE tenant_id = :tid AND role = 'school_owner' LIMIT 1");
    $adminStmt->execute([':tid' => $tenantId]);
    $schoolOwnerId = $adminStmt->fetchColumn();

    if (!$schoolOwnerId) {
        $anyUserStmt = $pdo->prepare("SELECT id FROM users WHERE tenant_id = :tid LIMIT 1");
        $anyUserStmt->execute([':tid' => $tenantId]);
        $schoolOwnerId = $anyUserStmt->fetchColumn();
    }
    if (!$schoolOwnerId) {
        $paStmt = $pdo->query("SELECT id FROM platform_admins LIMIT 1");
        $schoolOwnerId = $paStmt->fetchColumn() ?: generateUuid();
    }

    // Begin tenant transaction for atomic execution and memory optimization
    if (!$options['dry-run']) {
        $pdo->beginTransaction();
    }

    try {
        // -------------------------------------------------------------
        // Step 1: Academics Foundation (5 Class Arms & 8 Subjects)
        // -------------------------------------------------------------
        $classArmsDef = [
            ['stage' => 'Junior Secondary', 'level' => 'JSS 1', 'arm' => 'JSS 1A', 'cap' => 45],
            ['stage' => 'Junior Secondary', 'level' => 'JSS 1', 'arm' => 'JSS 1B', 'cap' => 45],
            ['stage' => 'Junior Secondary', 'level' => 'JSS 2', 'arm' => 'JSS 2A', 'cap' => 45],
            ['stage' => 'Senior Secondary', 'level' => 'SS 1',  'arm' => 'SS 1 Science', 'cap' => 40],
            ['stage' => 'Senior Secondary', 'level' => 'SS 1',  'arm' => 'SS 1 Commercial', 'cap' => 40],
        ];

        $classArmsRows = [];
        $classArmIds = [];
        foreach ($classArmsDef as $def) {
            $armId = generateUuid();
            $classArmIds[] = $armId;
            $classArmsRows[] = [
                'id'         => $armId,
                'tenant_id'  => $tenantId,
                'stage_name' => $def['stage'],
                'level_name' => $def['level'],
                'arm_label'  => $def['arm'],
                'capacity'   => $def['cap'],
                'updated_at' => $nowMs,
                'is_deleted' => 0,
            ];
        }

        if (!$options['dry-run']) {
            batchInsert($pdo, 'class_arms', ['id', 'tenant_id', 'stage_name', 'level_name', 'arm_label', 'capacity', 'updated_at', 'is_deleted'], $classArmsRows);
        }
        echo "  " . TermColor::check() . " Seeded 5 standard Class Arms (" . implode(', ', array_column($classArmsDef, 'arm')) . ")\n";

        $subjectsDef = [
            ['code' => 'MTH', 'name' => 'Mathematics',           'stage' => 'All'],
            ['code' => 'ENG', 'name' => 'English Language',      'stage' => 'All'],
            ['code' => 'SCI', 'name' => 'Basic Science',          'stage' => 'Junior Secondary'],
            ['code' => 'CIV', 'name' => 'Civic Education',       'stage' => 'All'],
            ['code' => 'BIO', 'name' => 'Biology',               'stage' => 'Senior Secondary'],
            ['code' => 'ECN', 'name' => 'Economics',             'stage' => 'Senior Secondary'],
            ['code' => 'AGR', 'name' => 'Agricultural Science',  'stage' => 'All'],
            ['code' => 'CMP', 'name' => 'Computer Studies',      'stage' => 'All'],
        ];

        $subjectsRows = [];
        $subjectIds = [];
        foreach ($subjectsDef as $sDef) {
            $sId = generateUuid();
            $subjectIds[] = $sId;
            $subjectsRows[] = [
                'id'          => $sId,
                'tenant_id'   => $tenantId,
                'code'        => $sDef['code'],
                'name'        => $sDef['name'],
                'stage_scope' => $sDef['stage'],
                'updated_at'  => $nowMs,
                'is_deleted'  => 0,
            ];
        }

        if (!$options['dry-run']) {
            batchInsert($pdo, 'subjects', ['id', 'tenant_id', 'code', 'name', 'stage_scope', 'updated_at', 'is_deleted'], $subjectsRows);
        }
        echo "  " . TermColor::check() . " Seeded 8 standard Subjects (" . implode(', ', array_column($subjectsDef, 'code')) . ")\n";

        // -------------------------------------------------------------
        // Step 2: Student Directory (30–50 students per class arm)
        // -------------------------------------------------------------
        $studentRows = [];
        $studentList = []; // in-memory cache for subsequent ledger and grade seeding
        $admCounter = 1;

        foreach ($classArmIds as $armIdx => $armId) {
            $armMeta = $classArmsDef[$armIdx];
            // Compute realistic birth year range based on grade level
            $birthYear = ($armMeta['level'] === 'JSS 1') ? 2014 : (($armMeta['level'] === 'JSS 2') ? 2013 : 2011);

            for ($i = 0; $i < $studentsPerArm; $i++) {
                $studentId = generateUuid();
                $admNo = sprintf('STD/2026/%03d', $admCounter++);
                $isFemale = ($i % 2 === 0);
                $firstName = $isFemale ? $FEMALE_NAMES[array_rand($FEMALE_NAMES)] : $MALE_NAMES[array_rand($MALE_NAMES)];
                $lastName = $SURNAMES[array_rand($SURNAMES)];
                $gender = $isFemale ? 'F' : 'M';
                $dobMonth = rand(1, 12);
                $dobDay = rand(1, 28);
                $dob = sprintf('%04d-%02d-%02d', $birthYear, $dobMonth, $dobDay);
                $guardianPrefix = ($i % 3 === 0) ? 'Chief' : (($i % 4 === 0) ? 'Dr.' : 'Mr.');
                $guardianName = "{$guardianPrefix} {$lastName}";
                $guardianPhone = '+234 80' . rand(2, 9) . ' ' . rand(100, 999) . ' ' . rand(1000, 9999);

                $studentRecord = [
                    'id'             => $studentId,
                    'tenant_id'      => $tenantId,
                    'admission_no'   => $admNo,
                    'first_name'     => $firstName,
                    'last_name'      => $lastName,
                    'gender'         => $gender,
                    'date_of_birth'  => $dob,
                    'class_arm_id'   => $armId,
                    'guardian_name'  => $guardianName,
                    'guardian_phone' => $guardianPhone,
                    'status'         => 'active',
                    'updated_at'     => $nowMs,
                    'is_deleted'     => 0,
                    // in-memory student talent factor (0.55 to 0.96) for realistic multi-subject scores
                    '_talent'        => mt_rand(58, 96) / 100,
                ];

                $studentRows[] = $studentRecord;
                $studentList[] = $studentRecord;
            }
        }

        if (!$options['dry-run']) {
            batchInsert($pdo, 'students', [
                'id', 'tenant_id', 'admission_no', 'first_name', 'last_name', 'gender',
                'date_of_birth', 'class_arm_id', 'guardian_name', 'guardian_phone',
                'status', 'updated_at', 'is_deleted'
            ], $studentRows, 200);
        }

        $tenantStudentCount = count($studentRows);
        $totalSeededStudents += $tenantStudentCount;
        echo "  " . TermColor::check() . " Seeded " . TermColor::WHITE . TermColor::BOLD . $tenantStudentCount . TermColor::RESET . " students across 5 class arms (sequential STD/2026/001 - STD/2026/" . sprintf('%03d', $tenantStudentCount) . ")\n";

        // Seed subject enrollments for portal readiness
        $enrollmentRows = [];
        $subjectIdsJson = json_encode($subjectIds);
        foreach ($studentList as $st) {
            $enrollmentRows[] = [
                'id'                    => generateUuid(),
                'tenant_id'             => $tenantId,
                'student_id'            => $st['id'],
                'class_arm_id'          => $st['class_arm_id'],
                'academic_year'         => '2025/2026',
                'term_label'            => 'First Term',
                'subject_ids_json'      => $subjectIdsJson,
                'configured_by_role'    => 'admin',
                'configured_by_user_id' => $schoolOwnerId,
                'approval_status'       => 'approved',
                'updated_at'            => $nowMs,
            ];
        }
        if (!$options['dry-run']) {
            batchInsert($pdo, 'student_subject_enrollments', [
                'id', 'tenant_id', 'student_id', 'class_arm_id', 'academic_year',
                'term_label', 'subject_ids_json', 'configured_by_role', 'configured_by_user_id',
                'approval_status', 'updated_at'
            ], $enrollmentRows, 200);
        }

        // -------------------------------------------------------------
        // Step 3: Bursary & Fee Ledgers (Tuition, 100% Debits, 70% Paid Credits)
        // -------------------------------------------------------------
        $feeStructureId = generateUuid();
        $tuitionFeeAmount = 75000.00;

        $feeStructureRow = [
            'id'              => $feeStructureId,
            'class_arm_id'    => null, // General for all arms
            'academic_year'   => '2025/2026',
            'term_label'      => 'First Term',
            'title'           => 'First Term Tuition: ₦75,000',
            'amount'          => $tuitionFeeAmount,
            'updated_at'      => $nowMs,
            'is_deleted'      => 0,
            'category'        => 'tuition',
            'fee_code'        => 'TUI-2026-T1',
            'is_mandatory'    => 1,
            'due_date'        => '2026-10-31',
            'late_fee_amount' => 5000.00,
            'discount_pct'    => 0.00,
            'notes'           => 'Compulsory institutional tuition & academic operations',
        ];

        if (!$options['dry-run']) {
            batchInsert($pdo, 'fee_structures', [
                'id', 'class_arm_id', 'academic_year', 'term_label',
                'title', 'amount', 'updated_at', 'is_deleted', 'category', 'fee_code',
                'is_mandatory', 'due_date', 'late_fee_amount', 'discount_pct', 'notes'
            ], [$feeStructureRow]);
        }

        $ledgerRows = [];
        $invoiceSeq = 1001;
        $receiptSeq = 10001;
        $tenantBilled = 0.0;
        $tenantCollected = 0.0;
        $channels = ['bank_transfer', 'paystack', 'cash'];

        foreach ($studentList as $st) {
            $invNo = 'INV-2026-' . $invoiceSeq++;
            $billedTime = $nowMs - (25 * 86400 * 1000); // 25 days ago

            // 1. Debit Entry: Billing tuition to student account
            $ledgerRows[] = [
                'id'                 => generateUuid(),
                'student_id'         => $st['id'],
                'entry_type'         => 'debit',
                'amount'             => $tuitionFeeAmount,
                'academic_year'      => '2025/2026',
                'term_label'         => 'First Term',
                'title'              => 'First Term Tuition: ₦75,000',
                'receipt_no'         => null,
                'payment_channel'    => 'invoice',
                'external_reference' => null,
                'recorded_by'        => $schoolOwnerId,
                'created_at_ms'      => $billedTime,
                'updated_at'         => $nowMs,
                'invoice_no'         => $invNo,
                'due_date'           => '2026-10-31',
                'fee_category'       => 'tuition',
            ];
            $tenantBilled += $tuitionFeeAmount;

            // 2. Credit Entry: 70% random payment collection
            if (mt_rand(1, 100) <= 70) {
                $channel = $channels[array_rand($channels)];
                $rctNo = sprintf('RCT-%05d-%s', $receiptSeq++, substr(bin2hex(random_bytes(2)), 0, 4));
                $extRef = $channel === 'paystack'
                    ? 'pstk_' . bin2hex(random_bytes(6))
                    : ($channel === 'bank_transfer' ? 'NIP/' . mt_rand(10000000, 99999999) : null);
                $paidTime = $nowMs - (mt_rand(1, 18) * 86400 * 1000);

                $ledgerRows[] = [
                    'id'                 => generateUuid(),
                    'student_id'         => $st['id'],
                    'entry_type'         => 'credit',
                    'amount'             => $tuitionFeeAmount,
                    'academic_year'      => '2025/2026',
                    'term_label'         => 'First Term',
                    'title'              => "Tuition Payment ({$channel}) — {$st['admission_no']}",
                    'receipt_no'         => $rctNo,
                    'payment_channel'    => $channel,
                    'external_reference' => $extRef,
                    'recorded_by'        => $schoolOwnerId,
                    'created_at_ms'      => $paidTime,
                    'updated_at'         => $nowMs,
                    'invoice_no'         => $invNo,
                    'due_date'           => null,
                    'fee_category'       => 'tuition',
                ];
                $tenantCollected += $tuitionFeeAmount;
            }
        }

        if (!$options['dry-run']) {
            batchInsert($pdo, 'bursary_ledger_entries', [
                'id', 'student_id', 'entry_type', 'amount', 'academic_year',
                'term_label', 'title', 'receipt_no', 'payment_channel', 'external_reference',
                'recorded_by', 'created_at_ms', 'updated_at', 'invoice_no', 'due_date', 'fee_category'
            ], $ledgerRows, 200);
        }

        $totalBilledAmount    += $tenantBilled;
        $totalCollectedAmount += $tenantCollected;
        $totalLedgerEntries   += count($ledgerRows);

        echo "  " . TermColor::check() . " Seeded Fee Structure & " . count($ledgerRows) . " Bursary Ledger entries (Billed: " . TermColor::WHITE . "₦" . number_format($tenantBilled, 2) . TermColor::RESET . " | Collected: " . TermColor::GREEN . "₦" . number_format($tenantCollected, 2) . TermColor::RESET . " [70% collection rate])\n";

        // -------------------------------------------------------------
        // Step 4: Assessment Grid (Curriculum-Aware Scores & Grades)
        // -------------------------------------------------------------
        $presetId = $tenant['curriculum_preset_id'] ?? 'curr-ng-nerdc-01';
        $preset = $presetsById[$presetId] ?? reset($presetsById);

        $assessmentColumns = $preset['assessment_parsed']['columns'] ?? [
            ['key' => 'ca1', 'label' => '1st CA', 'max' => 20],
            ['key' => 'ca2', 'label' => '2nd CA', 'max' => 20],
            ['key' => 'exam', 'label' => 'Exam', 'max' => 60],
        ];
        $gradingScale = $preset['grading_parsed'] ?? [
            ['min' => 75, 'max' => 100, 'grade' => 'A1', 'remark' => 'Excellent'],
            ['min' => 70, 'max' => 74.9, 'grade' => 'B2', 'remark' => 'Very Good'],
            ['min' => 65, 'max' => 69.9, 'grade' => 'B3', 'remark' => 'Good'],
            ['min' => 60, 'max' => 64.9, 'grade' => 'C4', 'remark' => 'Credit'],
            ['min' => 55, 'max' => 59.9, 'grade' => 'C5', 'remark' => 'Credit'],
            ['min' => 50, 'max' => 54.9, 'grade' => 'C6', 'remark' => 'Credit'],
            ['min' => 45, 'max' => 49.9, 'grade' => 'D7', 'remark' => 'Pass'],
            ['min' => 40, 'max' => 44.9, 'grade' => 'E8', 'remark' => 'Pass'],
            ['min' => 0,  'max' => 39.9, 'grade' => 'F9', 'remark' => 'Fail'],
        ];

        $assessmentRows = [];
        $remarksRows = [];

        foreach ($studentList as $st) {
            $studentTalent = $st['_talent'];
            $studentTotalSum = 0;
            $subjectCount = count($subjectIds);

            foreach ($subjectIds as $sId) {
                // Plausible score randomized around student talent (±8%)
                $scoresDict = [];
                $rowTotal = 0;

                foreach ($assessmentColumns as $col) {
                    $key = $col['key'];
                    $cMax = (int)($col['max'] ?? 20);
                    $jitter = (mt_rand(-8, 8)) / 100;
                    $scoreRatio = max(0.20, min(0.98, $studentTalent + $jitter));
                    $itemScore = (int)round($cMax * $scoreRatio);
                    $itemScore = max(0, min($cMax, $itemScore));
                    $scoresDict[$key] = $itemScore;
                    $rowTotal += $itemScore;
                }

                $scoresDict['total'] = $rowTotal;
                $studentTotalSum += $rowTotal;

                // Lookup grade letter and remark from curriculum preset scale
                $gradeLetter = 'C';
                $remark = 'Credit';
                foreach ($gradingScale as $scale) {
                    if ($rowTotal >= $scale['min'] && $rowTotal <= $scale['max']) {
                        $gradeLetter = (string)($scale['grade'] ?? 'C');
                        $remark = (string)($scale['remark'] ?? 'Good');
                        break;
                    }
                }

                $assessmentRows[] = [
                    'id'            => generateUuid(),
                    'tenant_id'     => $tenantId,
                    'student_id'    => $st['id'],
                    'class_arm_id'  => $st['class_arm_id'],
                    'subject_id'    => $sId,
                    'academic_year' => '2025/2026',
                    'term_label'    => 'First Term',
                    'scores_json'   => json_encode($scoresDict, JSON_UNESCAPED_SLASHES),
                    'total_score'   => number_format((float)$rowTotal, 2, '.', ''),
                    'grade_letter'  => $gradeLetter,
                    'remark'        => $remark,
                    'recorded_by'   => $schoolOwnerId,
                    'updated_at'    => $nowMs,
                    'is_deleted'    => 0,
                ];
            }

            // Generate overall report card remark for student broadsheet
            $avgScore = $studentTotalSum / max(1, $subjectCount);
            $tRemark = $avgScore >= 75 ? 'An exceptionally gifted and diligent pupil.' : ($avgScore >= 60 ? 'Good overall performance, capable of further growth.' : 'Needs closer monitoring in core foundational subjects.');
            $pRemark = $avgScore >= 75 ? 'Outstanding academic accomplishment. Keep it up.' : ($avgScore >= 50 ? 'Satisfactory term progress. Promoted on track.' : 'Parental conference recommended to review performance.');

            $remarksRows[] = [
                'id'               => generateUuid(),
                'tenant_id'        => $tenantId,
                'student_id'       => $st['id'],
                'class_arm_id'     => $st['class_arm_id'],
                'academic_year'    => '2025/2026',
                'term_label'       => 'First Term',
                'teacher_remark'   => $tRemark,
                'principal_remark' => $pRemark,
                'updated_by'       => $schoolOwnerId,
                'updated_at'       => $nowMs,
                'is_deleted'       => 0,
            ];
        }

        if (!$options['dry-run']) {
            batchInsert($pdo, 'assessments', [
                'id', 'tenant_id', 'student_id', 'class_arm_id', 'subject_id', 'academic_year',
                'term_label', 'scores_json', 'total_score', 'grade_letter', 'remark',
                'recorded_by', 'updated_at', 'is_deleted'
            ], $assessmentRows, 250);

            batchInsert($pdo, 'report_card_remarks', [
                'id', 'tenant_id', 'student_id', 'class_arm_id', 'academic_year', 'term_label',
                'teacher_remark', 'principal_remark', 'updated_by', 'updated_at', 'is_deleted'
            ], $remarksRows, 200);
        }

        $totalSeededAssessments += count($assessmentRows);
        echo "  " . TermColor::check() . " Seeded " . TermColor::WHITE . TermColor::BOLD . number_format(count($assessmentRows)) . TermColor::RESET . " Assessments (" . ($preset['code'] ?? 'WAEC') . " dynamic 20/20/60 scores & letter grades)\n";

        // -------------------------------------------------------------
        // Step 5: Attendance Logs (5 days per student: 90% present, 5% late, 5% absent)
        // -------------------------------------------------------------
        $attendanceRows = [];
        foreach ($studentList as $st) {
            foreach ($attendanceDates as $attDate) {
                $roll = mt_rand(1, 100);
                $status = ($roll <= 90) ? 'present' : (($roll <= 95) ? 'late' : 'absent');

                $attendanceRows[] = [
                    'id'              => generateUuid(),
                    'tenant_id'       => $tenantId,
                    'student_id'      => $st['id'],
                    'class_arm_id'    => $st['class_arm_id'],
                    'attendance_date' => $attDate,
                    'status'          => $status,
                    'recorded_by'     => $schoolOwnerId,
                    'updated_at'      => $nowMs,
                    'is_deleted'      => 0,
                ];
            }
        }

        if (!$options['dry-run']) {
            batchInsert($pdo, 'attendance_logs', [
                'id', 'tenant_id', 'student_id', 'class_arm_id', 'attendance_date',
                'status', 'recorded_by', 'updated_at', 'is_deleted'
            ], $attendanceRows, 250);
        }

        $totalSeededAttendance += count($attendanceRows);
        $tenantElapsed = number_format(microtime(true) - $tenantStart, 3);
        echo "  " . TermColor::check() . " Seeded " . TermColor::WHITE . TermColor::BOLD . number_format(count($attendanceRows)) . TermColor::RESET . " Attendance logs (5 weekdays: 90% present, 5% late, 5% absent)\n";

        // Commit tenant transaction
        if (!$options['dry-run']) {
            $pdo->commit();
        }
        echo "  " . TermColor::check() . " " . TermColor::GREEN . "Atomic transaction committed in {$tenantElapsed}s" . TermColor::RESET . "\n\n";

    } catch (Throwable $e) {
        if (!$options['dry-run'] && $pdo->inTransaction()) {
            $pdo->rollBack();
        }
        echo "  " . TermColor::fail() . " " . TermColor::RED . "Error seeding tenant: " . $e->getMessage() . TermColor::RESET . "\n\n";
    }
}

// Re-enable foreign key checks
$pdo->exec("SET FOREIGN_KEY_CHECKS = 1;");
echo TermColor::info() . " Foreign key checks safely re-enabled (SET FOREIGN_KEY_CHECKS = 1)\n";

$totalElapsed = number_format(microtime(true) - $startTime, 2);
$peakMemoryMb = number_format(memory_get_peak_usage(true) / (1024 * 1024), 2);

// ============================================================================
// FINAL EXECUTION SUMMARY
// ============================================================================
echo "\n" . TermColor::GREEN . TermColor::BOLD . "================================================================================" . TermColor::RESET . "\n";
echo "  " . TermColor::GREEN . TermColor::BOLD . "SUCCESS: DATABASE RESET & SMART SEEDING COMPLETED" . TermColor::RESET . "\n";
echo TermColor::GREEN . TermColor::BOLD . "================================================================================" . TermColor::RESET . "\n";
echo "  " . TermColor::bullet() . "Schools Processed:     " . TermColor::WHITE . TermColor::BOLD . $tenantCount . TermColor::RESET . "\n";
echo "  " . TermColor::bullet() . "Class Arms Provisioned: " . TermColor::WHITE . TermColor::BOLD . ($tenantCount * 5) . TermColor::RESET . "\n";
echo "  " . TermColor::bullet() . "Subjects Provisioned:   " . TermColor::WHITE . TermColor::BOLD . ($tenantCount * 8) . TermColor::RESET . "\n";
echo "  " . TermColor::bullet() . "Students Enrolled:      " . TermColor::WHITE . TermColor::BOLD . number_format($totalSeededStudents) . TermColor::RESET . "\n";
echo "  " . TermColor::bullet() . "Assessments Recorded:   " . TermColor::WHITE . TermColor::BOLD . number_format($totalSeededAssessments) . TermColor::RESET . "\n";
echo "  " . TermColor::bullet() . "Attendance Logs:        " . TermColor::WHITE . TermColor::BOLD . number_format($totalSeededAttendance) . TermColor::RESET . "\n";
echo "  " . TermColor::bullet() . "Bursary Ledger Entries: " . TermColor::WHITE . TermColor::BOLD . number_format($totalLedgerEntries) . TermColor::RESET . "\n";
echo "  " . TermColor::bullet() . "Total Tuition Billed:   " . TermColor::WHITE . TermColor::BOLD . "₦" . number_format($totalBilledAmount, 2) . TermColor::RESET . "\n";
echo "  " . TermColor::bullet() . "Total Funds Collected:  " . TermColor::GREEN . TermColor::BOLD . "₦" . number_format($totalCollectedAmount, 2) . TermColor::RESET . "\n";
echo "  " . TermColor::bullet() . "Total Execution Time:   " . TermColor::CYAN . TermColor::BOLD . "{$totalElapsed}s" . TermColor::RESET . "\n";
echo "  " . TermColor::bullet() . "Peak Memory Footprint:  " . TermColor::CYAN . TermColor::BOLD . "{$peakMemoryMb} MB" . TermColor::RESET . "\n";
echo TermColor::GREEN . TermColor::BOLD . "================================================================================" . TermColor::RESET . "\n\n";
