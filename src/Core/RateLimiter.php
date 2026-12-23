<?php
declare(strict_types=1);

namespace Lobey\Core;

use Lobey\Database\Phase7Migrator;
use Lobey\Database\Phase12Migrator;
use PDO;
use PDOException;
use RuntimeException;

/**
 * Dual-Mode Database-Backed Rate Limiter:
 * 1. Sliding-Window DB Token Bucket for AI & Migration endpoints (table: rate_limits).
 * 2. Brute-Force Multi-Attempt Lockout Guard for Authentication & PIN endpoints (table: auth_rate_limits).
 */
class RateLimiter {
    private PDO $pdo;

    public function __construct(PDO $pdo) {
        $this->pdo = $pdo;
    }

    public static function clientIp(): string {
        $candidates = [
            $_SERVER['HTTP_CF_CONNECTING_IP'] ?? '',
            $_SERVER['HTTP_X_FORWARDED_FOR'] ?? '',
            $_SERVER['REMOTE_ADDR'] ?? '127.0.0.1',
        ];
        foreach ($candidates as $raw) {
            if ($raw !== '') {
                $first = trim(explode(',', $raw)[0]);
                if (filter_var($first, FILTER_VALIDATE_IP)) {
                    return $first;
                }
            }
        }
        return '127.0.0.1';
    }

    /**
     * Polymorphic rate limiter check:
     * - When called as check(string $key, int $max, int $seconds): throws RuntimeException on rate limit exceeded.
     * - When called as check(string $scope, string $identifier, int $maxAttempts = 5, int $windowSec = 900):
     *   returns ['blocked' => bool, 'retry_after_sec' => int, 'remaining' => int].
     */
    public function check(
        string $scopeOrKey,
        string|int $identifierOrMax = 5,
        int $maxAttemptsOrSeconds = 900,
        int $windowSec = 900
    ): mixed {
        if (is_int($identifierOrMax)) {
            // Sliding-window limiter on `rate_limits` table
            $this->enforce($scopeOrKey, $identifierOrMax, $maxAttemptsOrSeconds);
            return null;
        }

        // Auth lockout limiter on `auth_rate_limits` table
        return $this->checkAuthLockout($scopeOrKey, (string)$identifierOrMax, $maxAttemptsOrSeconds, $windowSec);
    }

    /**
     * Enforce sliding-window rate limit using `rate_limits` table.
     * Throws RuntimeException when limit is exceeded; records timestamp on success.
     */
    public function enforce(string $key, int $max, int $seconds): void {
        $key = substr($key, 0, 128);
        $now = time();
        $windowStart = $now - $seconds;

        try {
            $stmt = $this->pdo->prepare("SELECT COUNT(*) FROM rate_limits WHERE `key` = :k AND ts >= :ws");
            $stmt->execute([':k' => $key, ':ws' => $windowStart]);
            $count = (int)$stmt->fetchColumn();
        } catch (PDOException $e) {
            if ((string)$e->getCode() === '42S02') {
                Phase12Migrator::ensure($this->pdo);
                $stmt = $this->pdo->prepare("SELECT COUNT(*) FROM rate_limits WHERE `key` = :k AND ts >= :ws");
                $stmt->execute([':k' => $key, ':ws' => $windowStart]);
                $count = (int)$stmt->fetchColumn();
            } else {
                throw $e;
            }
        }

        if ($count >= $max) {
            throw new RuntimeException('Rate limit exceeded', 429);
        }

        try {
            $ins = $this->pdo->prepare("INSERT INTO rate_limits (`key`, ts) VALUES (:k, :t)");
            $ins->execute([':k' => $key, ':t' => $now]);
        } catch (PDOException $e) {
            if ((string)$e->getCode() === '42S02') {
                Phase12Migrator::ensure($this->pdo);
                $ins = $this->pdo->prepare("INSERT INTO rate_limits (`key`, ts) VALUES (:k, :t)");
                $ins->execute([':k' => $key, ':t' => $now]);
            } else {
                throw $e;
            }
        }

        // Re-count after recording to close the check-then-insert race window:
        // concurrent requests that all passed the pre-check are rejected here.
        $recheck = $this->pdo->prepare("SELECT COUNT(*) FROM rate_limits WHERE `key` = :k AND ts >= :ws");
        $recheck->execute([':k' => $key, ':ws' => $windowStart]);
        if ((int)$recheck->fetchColumn() > $max) {
            // Roll back the single rejected attempt so 429 retries do not extend lockout or bloat the table.
            $del = $this->pdo->prepare("DELETE FROM rate_limits WHERE `key` = :k AND ts = :t LIMIT 1");
            $del->execute([':k' => $key, ':t' => $now]);
            throw new RuntimeException('Rate limit exceeded', 429);
        }

        // Periodic probabilistic garbage collection to keep rate_limits table bounded
        if (random_int(1, 50) === 1) {
            $this->prune(86400);
        }
    }

    /**
     * Non-throwing sliding-window inspection.
     * Returns ['allowed' => bool, 'count' => int, 'remaining' => int].
     */
    public function checkSlidingWindow(string $key, int $max, int $seconds): array {
        $key = substr($key, 0, 128);
        $now = time();
        $windowStart = $now - $seconds;

        try {
            $stmt = $this->pdo->prepare("SELECT COUNT(*) FROM rate_limits WHERE `key` = :k AND ts >= :ws");
            $stmt->execute([':k' => $key, ':ws' => $windowStart]);
            $count = (int)$stmt->fetchColumn();
        } catch (PDOException $e) {
            if ((string)$e->getCode() === '42S02' && Phase12Migrator::ensure($this->pdo)) {
                $count = 0;
            } else {
                $count = 0;
            }
        }

        return [
            'allowed'   => $count < $max,
            'count'     => $count,
            'remaining' => max(0, $max - $count),
        ];
    }

    /**
     * Check if an authentication key is currently locked out in `auth_rate_limits`.
     * Returns ['blocked' => bool, 'retry_after_sec' => int, 'remaining' => int].
     */
    public function checkAuthLockout(string $scope, string $identifier, int $maxAttempts = 5, int $windowSec = 900): array {
        $keyHash = hash('sha256', strtolower($scope . '|' . $identifier));
        $nowMs = (int)round(microtime(true) * 1000);

        $row = $this->fetchAuthRow($keyHash);
        if (!$row) {
            return ['blocked' => false, 'retry_after_sec' => 0, 'remaining' => $maxAttempts];
        }

        $lockedUntil = (int)$row['locked_until_ms'];
        if ($lockedUntil > $nowMs) {
            return [
                'blocked'         => true,
                'retry_after_sec' => (int)ceil(($lockedUntil - $nowMs) / 1000),
                'remaining'       => 0,
            ];
        }

        $windowStart = (int)$row['window_start_ms'];
        if (($nowMs - $windowStart) > ($windowSec * 1000)) {
            return ['blocked' => false, 'retry_after_sec' => 0, 'remaining' => $maxAttempts];
        }

        $attempts = (int)$row['attempts'];
        return [
            'blocked'         => false,
            'retry_after_sec' => 0,
            'remaining'       => max(0, $maxAttempts - $attempts),
        ];
    }

    /**
     * Record a failed auth attempt; applies lockout when attempts reach $maxAttempts.
     */
    public function hit(string $scope, string $identifier, int $maxAttempts = 5, int $windowSec = 900, int $lockoutSec = 900): array {
        $keyHash = hash('sha256', strtolower($scope . '|' . $identifier));
        $nowMs = (int)round(microtime(true) * 1000);
        $winMs  = $windowSec * 1000;
        $lockMs = $lockoutSec * 1000;
        $sql = "
            INSERT INTO auth_rate_limits (key_hash, scope, attempts, window_start_ms, locked_until_ms, updated_at_ms)
            VALUES (:kh, :sc, 1, :now1, :lu1, :now2)
            ON DUPLICATE KEY UPDATE
                attempts        = IF(:now3 - window_start_ms <= :win1, attempts + 1, 1),
                window_start_ms = IF(:now4 - window_start_ms <= :win2, window_start_ms, :now5),
                locked_until_ms = IF(attempts >= :max1, :now6 + :lock1, 0),
                updated_at_ms   = :now7
        ";
        $params = [
            ':kh' => $keyHash, ':sc' => $scope,
            ':now1' => $nowMs, ':now2' => $nowMs, ':now3' => $nowMs, ':now4' => $nowMs,
            ':now5' => $nowMs, ':now6' => $nowMs, ':now7' => $nowMs,
            ':lu1' => $maxAttempts <= 1 ? ($nowMs + $lockMs) : 0,
            ':win1' => $winMs, ':win2' => $winMs, ':max1' => $maxAttempts, ':lock1' => $lockMs,
        ];
        // Atomic upsert: concurrent failed attempts can no longer overwrite each other's counts.
        try {
            $this->pdo->prepare($sql)->execute($params);
        } catch (PDOException $e) {
            if ((string)$e->getCode() === '42S02') {
                Phase7Migrator::ensure($this->pdo);
                try { $this->pdo->prepare($sql)->execute($params); } catch (PDOException) {}
            }
        }
        $row = $this->fetchAuthRow($keyHash);
        $attempts    = $row ? (int)$row['attempts'] : 1;
        $lockedUntil = $row ? (int)$row['locked_until_ms'] : 0;
        return [
            'blocked'         => $lockedUntil > $nowMs,
            'attempts'        => $attempts,
            'remaining'       => max(0, $maxAttempts - $attempts),
            'retry_after_sec' => $lockedUntil > $nowMs ? $lockoutSec : 0,
        ];
    }

    public function clear(string $scope, string $identifier): void {
        $keyHash = hash('sha256', strtolower($scope . '|' . $identifier));
        try {
            $stmt = $this->pdo->prepare("DELETE FROM auth_rate_limits WHERE key_hash = :kh");
            $stmt->execute([':kh' => $keyHash]);
        } catch (PDOException) {
            // Safe no-op
        }
    }

    public function clearKey(string $key): void {
        $key = substr($key, 0, 128);
        try {
            $stmt = $this->pdo->prepare("DELETE FROM rate_limits WHERE `key` = :k");
            $stmt->execute([':k' => $key]);
        } catch (PDOException) {
            // Safe no-op
        }
    }

    public function prune(int $olderThanSeconds = 86400): void {
        $cutoff = time() - $olderThanSeconds;
        try {
            $stmt = $this->pdo->prepare("DELETE FROM rate_limits WHERE ts < :cutoff");
            $stmt->execute([':cutoff' => $cutoff]);
        } catch (PDOException) {
            // Safe no-op
        }
    }

    private function fetchAuthRow(string $keyHash): ?array {
        try {
            $stmt = $this->pdo->prepare("SELECT * FROM auth_rate_limits WHERE key_hash = :kh LIMIT 1");
            $stmt->execute([':kh' => $keyHash]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);
            return $row ?: null;
        } catch (PDOException $e) {
            if ((string)$e->getCode() === '42S02' && Phase7Migrator::ensure($this->pdo)) {
                return null;
            }
            return null;
        }
    }
}
