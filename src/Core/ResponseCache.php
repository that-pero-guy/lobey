<?php
declare(strict_types=1);

namespace Lobey\Core;

class ResponseCache {
    private static ?object $redis = null;
    private static bool $redisAttempted = false;

    public static function get(string $key, bool $allowStale = false, int $staleGraceSeconds = 300): mixed {
        $key = self::key($key);
        if (function_exists('apcu_fetch')) {
            $value = @apcu_fetch($key, $success);
            if ($success) return $value;
        }

        $redis = self::redis();
        if ($redis) {
            try {
                $value = $redis->get($key);
                if ($value !== false) {
                    $decoded = json_decode($value, true);
                    return json_last_error() === JSON_ERROR_NONE ? $decoded : null;
                }
            } catch (\Throwable) {}
        }

        $file = self::filePath($key);
        if (!is_file($file)) return null;
        $raw = @file_get_contents($file);
        if (!is_string($raw) || $raw === '') return null;
        $record = json_decode($raw, true);
        if (!is_array($record)) return null;
        $expires = (int)($record['expires'] ?? 0);
        $now = time();
        if ($expires < $now) {
            if ($allowStale && ($expires + max(0, $staleGraceSeconds)) >= $now) {
                return $record['value'] ?? null;
            }
            if (($expires + max(0, $staleGraceSeconds)) < $now) {
                @unlink($file);
            }
            return null;
        }
        return $record['value'] ?? null;
    }

    public static function set(string $key, mixed $value, int $ttlSeconds = 60): bool {
        $key = self::key($key);
        $ttlSeconds = max(1, $ttlSeconds);
        if (function_exists('apcu_store')) {
            @apcu_store($key, $value, $ttlSeconds);
        }

        $redis = self::redis();
        if ($redis) {
            try {
                $json = json_encode($value, JSON_UNESCAPED_SLASHES);
                if (is_string($json) && $redis->setex($key, $ttlSeconds, $json)) return true;
            } catch (\Throwable) {}
        }

        $file = self::filePath($key);
        $dir = dirname($file);
        if (!is_dir($dir) && !@mkdir($dir, 0775, true) && !is_dir($dir)) return false;
        $payload = json_encode([
            'expires' => time() + $ttlSeconds,
            'value' => $value,
        ], JSON_UNESCAPED_SLASHES);
        if (!is_string($payload)) return false;

        $tmp = $file . '.' . getmypid() . '.' . mt_rand(1000, 9999) . '.tmp';
        if (@file_put_contents($tmp, $payload, LOCK_EX) === false) {
            return false;
        }
        if (!@rename($tmp, $file)) {
            @unlink($tmp);
            return @file_put_contents($file, $payload, LOCK_EX) !== false;
        }
        return true;
    }

    /**
     * Single-flight cache helper with stale-while-revalidate fallback.
     * Prevents concurrent workers from stampeding expensive DB producers.
     */
    public static function remember(
        string $key,
        int $ttlSeconds,
        callable $producer,
        int $staleGraceSeconds = 300
    ): mixed {
        $fresh = self::get($key, false, $staleGraceSeconds);
        if ($fresh !== null) {
            return $fresh;
        }

        $hashedKey = self::key($key);
        $lockFile = self::filePath($hashedKey) . '.lock';
        $dir = dirname($lockFile);
        if (!is_dir($dir)) {
            @mkdir($dir, 0775, true);
        }

        $fp = @fopen($lockFile, 'c+');
        if (!$fp) {
            $value = $producer();
            self::set($key, $value, $ttlSeconds);
            return $value;
        }

        $gotLock = @flock($fp, LOCK_EX | LOCK_NB);
        if (!$gotLock) {
            // Another worker is refreshing: serve stale data immediately if available.
            $stale = self::get($key, true, $staleGraceSeconds);
            if ($stale !== null) {
                @fclose($fp);
                return $stale;
            }
            @flock($fp, LOCK_EX);
        }

        try {
            $afterLock = self::get($key, false, $staleGraceSeconds);
            if ($afterLock !== null) {
                return $afterLock;
            }
            $value = $producer();
            self::set($key, $value, $ttlSeconds);
            return $value;
        } finally {
            @flock($fp, LOCK_UN);
            @fclose($fp);
        }
    }

    public static function delete(string $key): void {
        $hashedKey = self::key($key);
        if (function_exists('apcu_delete')) {
            @apcu_delete($hashedKey);
        }
        $redis = self::redis();
        if ($redis) {
            try {
                $redis->del($hashedKey);
            } catch (\Throwable) {}
        }
        $file = self::filePath($hashedKey);
        if (is_file($file)) {
            @unlink($file);
        }
    }

    public static function flushLocalFiles(): int {
        $dir = dirname(__DIR__, 2) . '/storage/cache';
        if (!is_dir($dir)) return 0;
        $removed = 0;
        foreach (glob($dir . '/*.json') ?: [] as $f) {
            if (@unlink($f)) $removed++;
        }
        return $removed;
    }

    private static function key(string $key): string {
        return 'lobey:' . preg_replace('/[^a-zA-Z0-9:_.-]/', '_', $key);
    }

    private static function filePath(string $key): string {
        return dirname(__DIR__, 2) . '/storage/cache/' . hash('sha256', $key) . '.json';
    }

    private static function redis(): ?object {
        if (self::$redisAttempted) return self::$redis;
        self::$redisAttempted = true;

        $host = trim((string)Env::get('REDIS_HOST', ''));
        if ($host === '' || !class_exists('Redis')) return null;

        try {
            $redis = new \Redis();
            $port = (int)Env::get('REDIS_PORT', '6379');
            $timeout = (float)Env::get('REDIS_TIMEOUT', '0.5');
            if (!$redis->connect($host, $port, $timeout)) return null;
            $password = Env::get('REDIS_PASSWORD', '');
            if ($password !== '' && !$redis->auth($password)) return null;
            $database = (int)Env::get('REDIS_DATABASE', '0');
            if ($database > 0 && !$redis->select($database)) return null;
            self::$redis = $redis;
            return self::$redis;
        } catch (\Throwable) {
            return null;
        }
    }
}
