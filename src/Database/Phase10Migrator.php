<?php
declare(strict_types=1);

namespace Lobey\Database;

use PDO;
use Throwable;

/**
 * Idempotent Phase 10 auto-migrator.
 * Provisions:
 *  - user_sessions_presence table for live session, active status, and heartbeat tracking
 *  - users.active_status, users.last_heartbeat_at, users.last_login_at columns
 */
class Phase10Migrator {
    private static bool $attempted = false;

    public static function ensure(PDO $pdo): bool {
        if (self::$attempted || MigrationStampCache::isFresh($pdo, self::class, __FILE__)) {
            self::$attempted = true;
            return true;
        }
        self::$attempted = true;

        @set_time_limit(300);

        try {
            // 1. Create live sessions & heartbeat tracking table
            $pdo->exec("
                CREATE TABLE IF NOT EXISTS user_sessions_presence (
                    session_id CHAR(36) PRIMARY KEY,
                    tenant_id CHAR(36) NULL,
                    user_id CHAR(36) NOT NULL,
                    user_role VARCHAR(32) NOT NULL DEFAULT 'teacher',
                    auth_method ENUM('password', 'pin', 'superadmin') NOT NULL DEFAULT 'password',
                    active_status ENUM('online', 'away', 'busy', 'offline') NOT NULL DEFAULT 'online',
                    manual_status ENUM('auto', 'online', 'away', 'busy', 'offline') NOT NULL DEFAULT 'auto',
                    current_path VARCHAR(160) DEFAULT '/',
                    device_label VARCHAR(120) DEFAULT NULL,
                    ip_address VARCHAR(64) DEFAULT NULL,
                    user_agent VARCHAR(255) DEFAULT NULL,
                    is_logged_in TINYINT(1) NOT NULL DEFAULT 1,
                    logged_in_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    last_heartbeat_at BIGINT UNSIGNED NOT NULL,
                    last_activity_at BIGINT UNSIGNED NOT NULL,
                    logged_out_at TIMESTAMP NULL DEFAULT NULL,
                    revoked_at TIMESTAMP NULL DEFAULT NULL,
                    updated_at BIGINT UNSIGNED NOT NULL,
                    INDEX idx_usp_tenant_live (tenant_id, is_logged_in, last_heartbeat_at),
                    INDEX idx_usp_user_live (user_id, is_logged_in, last_heartbeat_at),
                    CONSTRAINT fk_usp_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            ");

            // 2. Add presence & login metadata columns to users table safely
            $userCols = [
                'active_status'     => "ALTER TABLE users ADD COLUMN active_status VARCHAR(20) NOT NULL DEFAULT 'offline'",
                'last_heartbeat_at' => "ALTER TABLE users ADD COLUMN last_heartbeat_at BIGINT UNSIGNED DEFAULT NULL",
                'last_login_at'     => "ALTER TABLE users ADD COLUMN last_login_at TIMESTAMP NULL DEFAULT NULL",
            ];

            $checkStmt = $pdo->prepare("
                SELECT COUNT(*)
                FROM information_schema.COLUMNS
                WHERE TABLE_SCHEMA = DATABASE()
                  AND TABLE_NAME = 'users'
                  AND COLUMN_NAME = :col
            ");

            foreach ($userCols as $col => $ddl) {
                $checkStmt->execute([':col' => $col]);
                if ((int)$checkStmt->fetchColumn() === 0) {
                    $pdo->exec($ddl);
                }
            }

            MigrationStampCache::markFresh($pdo, self::class, __FILE__);
            return true;
        } catch (Throwable) {
            return false;
        }
    }
}
