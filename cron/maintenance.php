<?php
declare(strict_types=1);

/**
 * Lobey OS — Platform Maintenance & Hygiene Cron Script
 *
 * Lightweight daily maintenance:
 *  1. Prunes expired support sessions, stale presence heartbeats, and rate limit counters.
 *  2. Unlinks temporary export files (CSV, PDF) older than 24 hours in lobey/storage/temp/.
 *  3. Truncates sync_mutations_log rows older than 30 days to keep sync lookups fast.
 *
 * cPanel Cron Configuration:
 *   0 3 * * * /usr/local/bin/php /home/username/lobey/cron/maintenance.php >/dev/null 2>&1
 */

// 1. Mandatory CLI Security Guard
if (php_sapi_name() !== 'cli') {
    http_response_code(403);
    exit("Unauthorized\n");
}

// 2. Safe Execution Time & Memory Management
if (function_exists('set_time_limit')) {
    @set_time_limit(0);
}
@ini_set('memory_limit', '512M');

require_once __DIR__ . '/../src/Core/Autoloader.php';

use Lobey\Core\Autoloader;
use Lobey\Core\Env;
use Lobey\Core\MaintenanceEngine;

Autoloader::register();
Env::load(__DIR__ . '/../.env');

// Parse optional CLI arguments
$options = [
    'file_retention_sec'    => 86400, // 24 hours
    'sync_retention_days'   => 30,    // 30 days
    'session_retention_days'=> 30,
];

foreach (array_slice($argv, 1) as $arg) {
    if (str_starts_with($arg, '--file-hours=')) {
        $options['file_retention_sec'] = max(1, (int)substr($arg, 13)) * 3600;
    } elseif (str_starts_with($arg, '--sync-days=')) {
        $options['sync_retention_days'] = max(1, (int)substr($arg, 12));
    }
}

$startTs = microtime(true);
echo "[" . date('Y-m-d H:i:s') . "] ====================================================\n";
echo "[" . date('Y-m-d H:i:s') . "] Lobey OS Platform Maintenance Starting...\n";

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
    $tempDir = __DIR__ . '/../storage/temp';
    $engine = new MaintenanceEngine($pdo, $tempDir);
    $report = $engine->execute($options);

    // 1. Report Stale Session & Token Pruning
    $sess = $report['stale_sessions'];
    echo "[" . date('Y-m-d H:i:s') . "] --- TASK 1: STALE SESSIONS & TOKENS PRUNED ---\n";
    echo "[" . date('Y-m-d H:i:s') . "]   - Expired support sessions: {$sess['support_sessions_expired']}\n";
    echo "[" . date('Y-m-d H:i:s') . "]   - Stale presence records:   {$sess['user_sessions_pruned']}\n";
    echo "[" . date('Y-m-d H:i:s') . "]   - Expired auth lockouts:    {$sess['auth_rate_limits_pruned']}\n";
    echo "[" . date('Y-m-d H:i:s') . "]   - Reset API rate limits:    {$sess['api_rate_limits_pruned']}\n";
    if (!empty($sess['password_resets_pruned'])) {
        echo "[" . date('Y-m-d H:i:s') . "]   - Expired password resets:  {$sess['password_resets_pruned']}\n";
    }

    // 2. Report Orphaned File Cleanup
    $files = $report['orphaned_files'];
    $freedKb = round($files['bytes_freed'] / 1024, 2);
    echo "[" . date('Y-m-d H:i:s') . "] --- TASK 2: ORPHANED TEMP FILES (storage/temp) ---\n";
    echo "[" . date('Y-m-d H:i:s') . "]   - Files unlinked (> 24h):   {$files['files_count']} ({$freedKb} KB freed)\n";
    if (!empty($files['unlinked'])) {
        foreach ($files['unlinked'] as $f) {
            echo "[" . date('Y-m-d H:i:s') . "]     -> Removed: {$f}\n";
        }
    }

    // 3. Report Idempotency Log Truncation
    $sync = $report['sync_mutations_truncated'];
    echo "[" . date('Y-m-d H:i:s') . "] --- TASK 3: IDEMPOTENCY LOG TRUNCATION ---\n";
    echo "[" . date('Y-m-d H:i:s') . "]   - sync_mutations_log pruned (> 30d): {$sync['deleted']} rows deleted\n";

    $elapsed = round(microtime(true) - $startTs, 2);
    $peakMb = round(memory_get_peak_usage(true) / (1024 * 1024), 2);
    echo "[" . date('Y-m-d H:i:s') . "] ====================================================\n";
    echo "[" . date('Y-m-d H:i:s') . "] Maintenance run completed in {$elapsed}s | Peak memory: {$peakMb} MB\n";
    echo "[" . date('Y-m-d H:i:s') . "] ====================================================\n";
    exit(0);
} catch (Throwable $e) {
    fwrite(STDERR, "[" . date('Y-m-d H:i:s') . "] FATAL ERROR: " . $e->getMessage() . "\n" . $e->getTraceAsString() . "\n");
    exit(1);
}
