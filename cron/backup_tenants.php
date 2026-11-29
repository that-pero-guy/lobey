<?php
declare(strict_types=1);

/**
 * Lobey OS — Automated Daily Per-Tenant Backup Script (cPanel Cron)
 *
 * Usage (cPanel Cron Job — Daily at 02:30 AM):
 *   30 2 * * * /usr/local/bin/php /home/USER/lobey/cron/backup_tenants.php --retention=14 >> /home/USER/lobey/backups/cron.log 2>&1
 *
 * Exports gzipped JSON snapshots AND tenant-scoped SQL INSERT dumps per school.
 */

if (php_sapi_name() !== 'cli') {
    http_response_code(403);
    exit("Unauthorized\n");
}

require_once __DIR__ . '/../src/Core/Autoloader.php';

use Lobey\Core\Autoloader;
use Lobey\Core\Env;

Autoloader::register();
Env::load(__DIR__ . '/../.env');

// Parse CLI flags (--retention=14 --tenant=westwood --out=/custom/dir)
$retentionDays = 14;
$onlySubdomain = null;
$backupRoot = __DIR__ . '/../backups';

foreach (array_slice($argv, 1) as $arg) {
    if (str_starts_with($arg, '--retention=')) {
        $retentionDays = max(1, (int)substr($arg, 12));
    } elseif (str_starts_with($arg, '--tenant=')) {
        $onlySubdomain = strtolower(trim(substr($arg, 9)));
    } elseif (str_starts_with($arg, '--out=')) {
        $backupRoot = rtrim(substr($arg, 6), '/\\');
    }
}

$dsn = sprintf(
    'mysql:host=%s;dbname=%s;charset=utf8mb4',
    Env::get('DB_HOST', '127.0.0.1'),
    Env::get('DB_NAME', 'lobey_os')
);

try {
    $pdo = new PDO($dsn, Env::get('DB_USER', 'root'), Env::get('DB_PASS', ''), [
        PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES   => false,
    ]);
} catch (Throwable $e) {
    fwrite(STDERR, '[' . date('c') . '] DB connection failed: ' . $e->getMessage() . "\n");
    exit(1);
}

$dateFolder = date('Y-m-d');
$targetDir = $backupRoot . DIRECTORY_SEPARATOR . $dateFolder;
if (!is_dir($targetDir) && !mkdir($targetDir, 0750, true) && !is_dir($targetDir)) {
    fwrite(STDERR, '[' . date('c') . "] Could not create backup directory: {$targetDir}\n");
    exit(1);
}

$tenantTables = [
    'users',
    'tenant_roles',
    'staff_academic_scopes',
    'tenant_modules',
    'class_arms',
    'subjects',
    'students',
    'assessments',
    'attendance_logs',
    'report_card_remarks',
    'student_subject_enrollments',
    'cbt_exams',
    'cbt_attempts',
    'result_checker_pins',
    'fee_structures',
    'bursary_ledger_entries',
    'terminal_devices',
    'terminal_audit_logs',
    'payment_webhook_events',
    'migration_batches',
    'ai_config_runs',
    'data_export_audit_logs',
    'audit_log',
    'sync_audit_rejections',
];

$existingTables = $pdo->query('SHOW TABLES')->fetchAll(PDO::FETCH_COLUMN);
$activeTables = array_values(array_intersect($tenantTables, $existingTables));

$sql = "SELECT * FROM tenants WHERE verification_status IN ('verified', 'suspended')";
$params = [];
if ($onlySubdomain !== null && $onlySubdomain !== '') {
    $sql .= " AND subdomain = :sub";
    $params[':sub'] = $onlySubdomain;
}
$sql .= " ORDER BY subdomain ASC";
$tStmt = $pdo->prepare($sql);
$tStmt->execute($params);
$tenants = $tStmt->fetchAll();

echo '[' . date('c') . '] Starting Lobey OS tenant backup for ' . count($tenants) . " tenant(s)...\n";

$sqlEscape = static function (PDO $pdo, mixed $val): string {
    if ($val === null) {
        return 'NULL';
    }
    if (is_int($val) || is_float($val)) {
        return (string)$val;
    }
    return $pdo->quote((string)$val);
};

$exportedCount = 0;
foreach ($tenants as $tenant) {
    $tid = (string)$tenant['id'];
    $sub = preg_replace('/[^a-z0-9_-]/', '_', strtolower((string)$tenant['subdomain']));
    $snapshot = [
        'exported_at' => date('c'),
        'schema_ver'  => 'phase7',
        'tenant'      => $tenant,
        'tables'      => [],
    ];

    $sqlLines = [
        '-- Lobey OS Tenant Snapshot',
        "-- Tenant: {$tenant['school_name']} ({$sub} / {$tid})",
        '-- Generated: ' . date('c'),
        'SET FOREIGN_KEY_CHECKS=0;',
        '',
    ];

    // Emit tenant row
    $tCols = array_keys($tenant);
    $tVals = array_map(static fn($v) => $sqlEscape($pdo, $v), array_values($tenant));
    $sqlLines[] = 'REPLACE INTO `tenants` (`' . implode('`, `', $tCols) . '`) VALUES (' . implode(', ', $tVals) . ');';

    foreach ($activeTables as $table) {
        if (\Lobey\Database\Phase16SingleTenantBursaryMigrator::columnExists($pdo, $table, 'tenant_id')) {
            $stmt = $pdo->prepare("SELECT * FROM `{$table}` WHERE tenant_id = :tid");
            $stmt->execute([':tid' => $tid]);
        } else {
            $stmt = $pdo->query("SELECT * FROM `{$table}`");
        }
        $rows = $stmt->fetchAll();
        $snapshot['tables'][$table] = $rows;

        if (!empty($rows)) {
            $sqlLines[] = "\n-- Table: {$table} (" . count($rows) . ' rows)';
            foreach ($rows as $row) {
                $cols = array_keys($row);
                $vals = array_map(static fn($v) => $sqlEscape($pdo, $v), array_values($row));
                $sqlLines[] = "REPLACE INTO `{$table}` (`" . implode('`, `', $cols) . '`) VALUES (' . implode(', ', $vals) . ');';
            }
        }
    }
    $sqlLines[] = "\nSET FOREIGN_KEY_CHECKS=1;\n";

    $jsonPayload = json_encode($snapshot, JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT);
    $sqlPayload = implode("\n", $sqlLines);

    $jsonPath = $targetDir . DIRECTORY_SEPARATOR . "{$sub}.json.gz";
    $sqlPath = $targetDir . DIRECTORY_SEPARATOR . "{$sub}.sql.gz";

    if (function_exists('gzencode')) {
        file_put_contents($jsonPath, gzencode((string)$jsonPayload, 6));
        file_put_contents($sqlPath, gzencode($sqlPayload, 6));
    } else {
        file_put_contents($targetDir . DIRECTORY_SEPARATOR . "{$sub}.json", (string)$jsonPayload);
        file_put_contents($targetDir . DIRECTORY_SEPARATOR . "{$sub}.sql", $sqlPayload);
    }

    $exportedCount++;
    echo '[' . date('c') . "] Backed up {$sub} (" . count($activeTables) . " tables)\n";
}

// Retention rotation: delete backup date folders older than $retentionDays
$cutoffTs = time() - ($retentionDays * 86400);
foreach (glob($backupRoot . DIRECTORY_SEPARATOR . '*', GLOB_ONLYDIR) ?: [] as $dir) {
    $base = basename($dir);
    if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $base)) {
        continue;
    }
    $folderTs = strtotime($base);
    if ($folderTs !== false && $folderTs < $cutoffTs) {
        foreach (glob($dir . DIRECTORY_SEPARATOR . '*') ?: [] as $file) {
            @unlink($file);
        }
        @rmdir($dir);
        echo '[' . date('c') . "] Pruned expired backup folder: {$base}\n";
    }
}

echo '[' . date('c') . "] Backup run complete. Exported {$exportedCount} tenant(s) to {$targetDir}.\n";
exit(0);
