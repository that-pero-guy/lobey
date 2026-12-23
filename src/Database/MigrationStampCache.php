<?php
declare(strict_types=1);

namespace Lobey\Database;

use PDO;

/**
 * Cross-request schema migration stamp cache.
 * Eliminates repeated MySQL DDL / INFORMATION_SCHEMA metadata locks on hot HTTP requests
 * by caching verified migrator completion per (database, migrator class, file mtime).
 */
final class MigrationStampCache {
    public static function isFresh(PDO $pdo, string $migratorClass, string $migratorFile): bool {
        if (PHP_SAPI === 'cli') {
            return false;
        }
        $key = self::buildKey($pdo, $migratorClass, $migratorFile);
        if (function_exists('apcu_fetch')) {
            $ok = false;
            $val = @apcu_fetch($key, $ok);
            if ($ok && $val === true) {
                return true;
            }
        }
        return is_file(self::stampPath($key));
    }

    public static function markFresh(PDO $pdo, string $migratorClass, string $migratorFile): void {
        if (PHP_SAPI === 'cli') {
            return;
        }
        $key = self::buildKey($pdo, $migratorClass, $migratorFile);
        if (function_exists('apcu_store')) {
            @apcu_store($key, true, 3600);
        }
        @file_put_contents(self::stampPath($key), '1');
    }

    private static function buildKey(PDO $pdo, string $migratorClass, string $migratorFile): string {
        static $dbName = null;
        if ($dbName === null) {
            try {
                $dbName = (string)($pdo->query('SELECT DATABASE()')->fetchColumn() ?: 'default');
            } catch (\Throwable) {
                $dbName = 'default';
            }
        }
        $mtime = @filemtime($migratorFile) ?: 0;
        return 'lobey_mig_' . md5($dbName . '|' . $migratorClass . '|' . $mtime);
    }

    private static function stampPath(string $key): string {
        return rtrim(sys_get_temp_dir(), '/\\') . DIRECTORY_SEPARATOR . $key . '.stamp';
    }
}
