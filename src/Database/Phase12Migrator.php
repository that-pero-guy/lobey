<?php
declare(strict_types=1);

namespace Lobey\Database;

use PDO;
use Throwable;

/**
 * Idempotent Phase 12 auto-migrator.
 * Provisions:
 *  - audit_log (immutable platform & tenant audit trail)
 *  - ai_usage (per-tenant monthly AI token consumption and purchases)
 *  - rate_limits (high-throughput sliding window rate limiter)
 *  - tenant_token_balance (view for current month's remaining balance)
 */
class Phase12Migrator {
    private static bool $attempted = false;

    public static function ensure(PDO $pdo): bool {
        if (self::$attempted || MigrationStampCache::isFresh($pdo, self::class, __FILE__)) {
            self::$attempted = true;
            return true;
        }
        self::$attempted = true;

        @set_time_limit(300);

        try {
            $pdo->exec("
                CREATE TABLE IF NOT EXISTS audit_log (
                    id CHAR(36) PRIMARY KEY,
                    tenant_id CHAR(36) NOT NULL,
                    actor VARCHAR(128) NOT NULL,
                    action VARCHAR(128) NOT NULL,
                    details JSON NOT NULL,
                    created_at BIGINT NOT NULL,
                    INDEX idx_al_tenant_time (tenant_id, created_at),
                    INDEX idx_al_tenant_action (tenant_id, action, created_at)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            ");

            $pdo->exec("
                CREATE TABLE IF NOT EXISTS ai_usage (
                    tenant_id CHAR(36) NOT NULL,
                    `year_month` CHAR(7) NOT NULL,
                    tokens_used BIGINT UNSIGNED NOT NULL DEFAULT 0,
                    tokens_purchased BIGINT UNSIGNED NOT NULL DEFAULT 0,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                    PRIMARY KEY (tenant_id, `year_month`),
                    INDEX idx_au_tenant (tenant_id)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            ");

            $pdo->exec("
                CREATE TABLE IF NOT EXISTS rate_limits (
                    `key` VARCHAR(128) NOT NULL,
                    ts INT NOT NULL,
                    INDEX idx_rl_key_ts (`key`, ts)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            ");

            $pdo->exec("
                CREATE TABLE IF NOT EXISTS token_purchases (
                    id CHAR(36) PRIMARY KEY,
                    tenant_id CHAR(36) NOT NULL,
                    order_id VARCHAR(128) NOT NULL UNIQUE,
                    tokens INT UNSIGNED NOT NULL,
                    amount_ngn DECIMAL(12, 2) NOT NULL,
                    payment_provider VARCHAR(40) NOT NULL DEFAULT 'company_paystack',
                    paystack_reference VARCHAR(128) DEFAULT NULL,
                    status ENUM('pending', 'success', 'failed') NOT NULL DEFAULT 'pending',
                    actor VARCHAR(128) NOT NULL,
                    raw_metadata JSON DEFAULT NULL,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                    INDEX idx_tp_tenant (tenant_id, created_at),
                    INDEX idx_tp_order (order_id),
                    INDEX idx_tp_ref (paystack_reference)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            ");

            $pdo->exec("
                CREATE OR REPLACE VIEW tenant_token_balance AS
                SELECT
                    u.tenant_id,
                    (CAST(COALESCE(SUM(u.tokens_purchased), 0) AS SIGNED) - CAST(COALESCE(SUM(u.tokens_used), 0) AS SIGNED)) AS tokens_remaining,
                    COALESCE(SUM(CASE WHEN u.`year_month` = DATE_FORMAT(NOW(), '%Y-%m') THEN u.tokens_used ELSE 0 END), 0) AS tokens_used,
                    COALESCE(SUM(CASE WHEN u.`year_month` = DATE_FORMAT(NOW(), '%Y-%m') THEN u.tokens_purchased ELSE 0 END), 0) AS tokens_purchased,
                    DATE_FORMAT(NOW(), '%Y-%m') AS `year_month`
                FROM ai_usage u
                GROUP BY u.tenant_id
            ");

            MigrationStampCache::markFresh($pdo, self::class, __FILE__);
            return true;
        } catch (Throwable) {
            return false;
        }
    }
}
