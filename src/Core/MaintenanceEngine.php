<?php
declare(strict_types=1);

namespace Lobey\Core;

use PDO;
use Throwable;

/**
 * Lobey OS - Platform Maintenance & Hygiene Engine.
 * Executes scheduled platform maintenance tasks:
 *  1. Pruning stale sessions, support tokens, expired rate limits, and token tables.
 *  2. Cleaning orphaned temporary files older than 24 hours in lobey/storage/temp/.
 *  3. Truncating sync_mutations_log rows older than 30 days to maintain lookup speed.
 */
class MaintenanceEngine {
    private PDO $pdo;
    private string $storageTempDir;

    public function __construct(PDO $pdo, ?string $storageTempDir = null) {
        $this->pdo = $pdo;
        $this->storageTempDir = $storageTempDir !== null
            ? rtrim($storageTempDir, '/\\')
            : dirname(__DIR__, 2) . DIRECTORY_SEPARATOR . 'storage' . DIRECTORY_SEPARATOR . 'temp';

        $this->ensureTempDir();
    }

    public function getTempDir(): string {
        return $this->storageTempDir;
    }

    /**
     * Run all scheduled hygiene operations.
     */
    public function execute(array $options = []): array {
        $fileRetentionSec = (int)($options['file_retention_sec'] ?? 86400); // 24 hours
        $syncRetentionDays = (int)($options['sync_retention_days'] ?? 30);  // 30 days
        $sessionRetentionDays = (int)($options['session_retention_days'] ?? 30);

        return [
            'executed_at'              => date('c'),
            'stale_sessions'           => $this->pruneStaleSessionsAndTokens($sessionRetentionDays),
            'orphaned_files'           => $this->cleanupOrphanedFiles($fileRetentionSec),
            'sync_mutations_truncated' => $this->truncateSyncMutationsLog($syncRetentionDays),
        ];
    }

    /**
     * Prune expired and stale sessions, tokens, and rate limit counters across all tables.
     */
    public function pruneStaleSessionsAndTokens(int $staleDays = 30): array {
        $nowMs = (int)(microtime(true) * 1000);
        $staleCutoffMs = $nowMs - ($staleDays * 86400 * 1000);
        $results = [
            'support_sessions_expired' => 0,
            'user_sessions_pruned'     => 0,
            'auth_rate_limits_pruned'  => 0,
            'api_rate_limits_pruned'   => 0,
            'password_resets_pruned'   => 0,
            'jwt_refresh_pruned'       => 0,
        ];

        // 1. Time-limited support impersonation tokens (platform_support_sessions)
        try {
            $stmt = $this->pdo->prepare("DELETE FROM platform_support_sessions WHERE expires_at < NOW()");
            $stmt->execute();
            $results['support_sessions_expired'] = $stmt->rowCount();
        } catch (Throwable) {
            // Table may not exist in lightweight test environments
        }

        // 2. Inactive/logged-out presence sessions older than $staleDays
        try {
            $stmt = $this->pdo->prepare("
                DELETE FROM user_sessions_presence 
                WHERE (is_logged_in = 0 AND updated_at < :cutoff1)
                   OR (last_heartbeat_at < :cutoff2)
            ");
            $stmt->execute([':cutoff1' => $staleCutoffMs, ':cutoff2' => $staleCutoffMs]);
            $results['user_sessions_pruned'] = $stmt->rowCount();
        } catch (Throwable) {
            // Table may not exist
        }

        // 3. Stale auth brute-force lockout records (auth_rate_limits)
        try {
            $cutoff7DaysMs = $nowMs - (7 * 86400 * 1000);
            $stmt = $this->pdo->prepare("
                DELETE FROM auth_rate_limits 
                WHERE locked_until_ms < :nowMs 
                  AND updated_at_ms < :cutoffMs
            ");
            $stmt->execute([':nowMs' => $nowMs, ':cutoffMs' => $cutoff7DaysMs]);
            $results['auth_rate_limits_pruned'] = $stmt->rowCount();
        } catch (Throwable) {
            // Table may not exist
        }

        // 4. Stale sliding-window rate limit buckets (rate_limits)
        try {
            $stmt = $this->pdo->prepare("DELETE FROM rate_limits WHERE reset_at < (UNIX_TIMESTAMP() - 86400)");
            $stmt->execute();
            $results['api_rate_limits_pruned'] = $stmt->rowCount();
        } catch (Throwable) {
            // Table may not exist
        }

        // 5. Password reset tokens table (if provisioned)
        try {
            $tables = $this->pdo->query("SHOW TABLES LIKE 'password_reset_tokens'")->fetchAll();
            if (!empty($tables)) {
                $stmt = $this->pdo->prepare("DELETE FROM password_reset_tokens WHERE expires_at < NOW()");
                $stmt->execute();
                $results['password_resets_pruned'] = $stmt->rowCount();
            }
        } catch (Throwable) {
            // Optional table
        }

        // 6. JWT refresh tokens table (if tracked in DB)
        try {
            $tables = $this->pdo->query("SHOW TABLES LIKE 'jwt_refresh_tokens'")->fetchAll();
            if (!empty($tables)) {
                $stmt = $this->pdo->prepare("DELETE FROM jwt_refresh_tokens WHERE expires_at < NOW()");
                $stmt->execute();
                $results['jwt_refresh_pruned'] = $stmt->rowCount();
            }
        } catch (Throwable) {
            // Optional table
        }

        return $results;
    }

    /**
     * Scan lobey/storage/temp/ and unlink() any CSV or PDF files older than 24 hours.
     */
    public function cleanupOrphanedFiles(int $maxAgeSec = 86400): array {
        $this->ensureTempDir();
        $cutoffTs = time() - $maxAgeSec;
        $unlinked = [];
        $bytesFreed = 0;

        $files = glob($this->storageTempDir . DIRECTORY_SEPARATOR . '*') ?: [];
        foreach ($files as $file) {
            if (!is_file($file)) {
                continue;
            }

            // Do not delete .gitignore or directory markers
            if (basename($file) === '.gitignore' || basename($file) === '.gitkeep') {
                continue;
            }

            $mtime = filemtime($file);
            if ($mtime !== false && $mtime < $cutoffTs) {
                $size = filesize($file) ?: 0;
                if (@unlink($file)) {
                    $unlinked[] = basename($file);
                    $bytesFreed += $size;
                }
            }
        }

        return [
            'temp_dir'    => $this->storageTempDir,
            'files_count' => count($unlinked),
            'bytes_freed' => $bytesFreed,
            'unlinked'    => $unlinked,
            'cutoff_time' => date('c', $cutoffTs),
        ];
    }

    /**
     * Truncate rows in sync_mutations_log older than 30 days.
     */
    public function truncateSyncMutationsLog(int $retentionDays = 30): array {
        $cutoffDays = max(1, $retentionDays);
        $deleted = 0;

        try {
            $stmt = $this->pdo->prepare("
                DELETE FROM sync_mutations_log 
                WHERE processed_at < DATE_SUB(NOW(), INTERVAL :days DAY)
            ");
            $stmt->bindValue(':days', $cutoffDays, PDO::PARAM_INT);
            $stmt->execute();
            $deleted = $stmt->rowCount();
        } catch (Throwable $e) {
            return [
                'success' => false,
                'error'   => $e->getMessage(),
                'deleted' => 0,
            ];
        }

        return [
            'success'        => true,
            'retention_days' => $cutoffDays,
            'deleted'        => $deleted,
        ];
    }

    private function ensureTempDir(): void {
        if (!is_dir($this->storageTempDir)) {
            @mkdir($this->storageTempDir, 0750, true);
        }
        $gitIgnore = $this->storageTempDir . DIRECTORY_SEPARATOR . '.gitignore';
        if (!is_file($gitIgnore)) {
            @file_put_contents($gitIgnore, "*\n!.gitignore\n");
        }
    }
}
