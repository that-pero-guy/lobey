<?php
declare(strict_types=1);

namespace Lobey\Core;

class ResponseCache {
    private static ?object $redis = null;
    private static bool $redisAttempted = false;

    public static function get(string $key): mixed {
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
        if ((int)($record['expires'] ?? 0) < time()) {
            @unlink($file);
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
        return is_string($payload) && @file_put_contents($file, $payload, LOCK_EX) !== false;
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
