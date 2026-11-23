<?php
declare(strict_types=1);

/**
 * Lobey OS — Automated Enterprise Backup Engine (cPanel & Linux CLI Cron)
 *
 * Guarantees disaster recovery and tenant data portability across shared hosting
 * and dedicated infrastructure.
 *
 * Features:
 *  - CLI-Only execution enforcement
 *  - Dual-layer backup: Global mysqldump snapshot + Native PHP chunked per-tenant JSON fallback
 *  - GFS Retention rotation: 7 daily, 4 weekly (28 days), 3 monthly (90 days)
 *  - Automatic memory and execution time expansion for large databases
 *
 * cPanel Cron Configuration:
 *   0 2 * * * /usr/local/bin/php /home/username/lobey/cron/backup_engine.php >/dev/null 2>&1
 */

// 1. Mandatory CLI Security Guard
if (php_sapi_name() !== 'cli') {
    http_response_code(403);
    exit("Unauthorized\n");
}

// 2. Extended Execution Time & Safe Memory Management
if (function_exists('set_time_limit')) {
    @set_time_limit(0);
}
@ini_set('memory_limit', '512M');

require_once __DIR__ . '/../src/Core/Autoloader.php';

use Lobey\Core\Autoloader;
use Lobey\Core\BackupEngine;
use Lobey\Core\Env;

Autoloader::register();
Env::load(__DIR__ . '/../.env');

// Parse CLI flags
$options = [
    'retention_daily'   => 7,
    'retention_weekly'  => 28,
    'retention_monthly' => 90,
    'tenant'            => null,
    'force_php_only'    => false,
    'date'              => date('Y-m-d'),
    'chunk_size'        => 500,
];

$backupRoot = __DIR__ . '/../backups';

foreach (array_slice($argv, 1) as $arg) {
    if (str_starts_with($arg, '--retention-daily=')) {
        $options['retention_daily'] = max(1, (int)substr($arg, 18));
    } elseif (str_starts_with($arg, '--retention-weekly=')) {
        $options['retention_weekly'] = max(7, (int)substr($arg, 19));
    } elseif (str_starts_with($arg, '--retention-monthly=')) {
        $options['retention_monthly'] = max(30, (int)substr($arg, 20));
    } elseif (str_starts_with($arg, '--tenant=')) {
        $options['tenant'] = strtolower(trim(substr($arg, 9)));
    } elseif (str_starts_with($arg, '--out=')) {
        $backupRoot = rtrim(substr($arg, 6), '/\\');
    } elseif (str_starts_with($arg, '--date=')) {
        $options['date'] = trim(substr($arg, 7));
    } elseif ($arg === '--force-php' || $arg === '--no-mysqldump') {
        $options['force_php_only'] = true;
    }
}

$startTs = microtime(true);
echo "[" . date('Y-m-d H:i:s') . "] ====================================================\n";
echo "[" . date('Y-m-d H:i:s') . "] Lobey OS Enterprise Backup Engine Starting...\n";
echo "[" . date('Y-m-d H:i:s') . "] Destination: {$backupRoot}\n";
echo "[" . date('Y-m-d H:i:s') . "] Execution Date: {$options['date']}\n";
echo "[" . date('Y-m-d H:i:s') . "] Retention Rules: Daily ({$options['retention_daily']}d), Weekly ({$options['retention_weekly']}d), Monthly ({$options['retention_monthly']}d)\n";

try {
    $dsn = sprintf(
        'mysql:host=%s;dbname=%s;charset=utf8mb4',
        Env::get('DB_HOST', '127.0.0.1'),
        Env::get('DB_NAME', 'lobey_os')
    );
    $pdo = new PDO($dsn, Env::get('DB_USER', 'root'), Env::get('DB_PASS', ''), [
        PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES   => false,
    ]);
} catch (Throwable $e) {
    fwrite(STDERR, "[" . date('Y-m-d H:i:s') . "] FATAL: Database connection failed: " . $e->getMessage() . "\n");
    exit(1);
}

try {
    $engine = new BackupEngine($pdo, $backupRoot);
    $summary = $engine->execute($options);

    echo "[" . date('Y-m-d H:i:s') . "] --- LAYER 1: GLOBAL DATABASE SNAPSHOT ---\n";
    if (!empty($summary['global_dump']['success'])) {
        $szMb = round(($summary['global_dump']['size_bytes'] ?? 0) / (1024 * 1024), 2);
        echo "[" . date('Y-m-d H:i:s') . "] [SUCCESS] Generated mysqldump archive: " . basename($summary['global_dump']['file']) . " ({$szMb} MB)\n";
    } else {
        $reason = $summary['global_dump']['reason'] ?? 'Not executed';
        echo "[" . date('Y-m-d H:i:s') . "] [INFO] mysqldump omitted/fallback: {$reason}\n";
    }

    echo "[" . date('Y-m-d H:i:s') . "] --- LAYER 2: CHUNKED PER-TENANT JSON SNAPSHOTS ---\n";
    $tenantCount = count($summary['tenants_backed_up']);
    echo "[" . date('Y-m-d H:i:s') . "] Successfully exported {$tenantCount} verified school workspace(s):\n";
    foreach ($summary['tenants_backed_up'] as $tenantSlug) {
        echo "[" . date('Y-m-d H:i:s') . "]   -> {$tenantSlug}_backup.json.gz\n";
    }

    echo "[" . date('Y-m-d H:i:s') . "] --- LAYER 3: GFS RETENTION PRUNING ---\n";
    if (empty($summary['pruned'])) {
        echo "[" . date('Y-m-d H:i:s') . "] No expired backup archives required pruning.\n";
    } else {
        foreach ($summary['pruned'] as $p) {
            $filesStr = implode(', ', $p['files']);
            echo "[" . date('Y-m-d H:i:s') . "] [PRUNED] Tier [{$p['tier']}] folder {$p['folder']} ({$p['age_days']} days old): {$filesStr}\n";
        }
    }

    $elapsed = round(microtime(true) - $startTs, 2);
    $peakMb = round(memory_get_peak_usage(true) / (1024 * 1024), 2);
    $totalMb = round($summary['total_bytes'] / (1024 * 1024), 2);

    echo "[" . date('Y-m-d H:i:s') . "] ====================================================\n";
    echo "[" . date('Y-m-d H:i:s') . "] Backup completed successfully in {$elapsed}s!\n";
    echo "[" . date('Y-m-d H:i:s') . "] Total data written: {$totalMb} MB | Peak memory: {$peakMb} MB\n";
    echo "[" . date('Y-m-d H:i:s') . "] ====================================================\n";
    exit(0);
} catch (Throwable $e) {
    fwrite(STDERR, "[" . date('Y-m-d H:i:s') . "] FATAL ERROR: " . $e->getMessage() . "\n" . $e->getTraceAsString() . "\n");
    exit(1);
}
