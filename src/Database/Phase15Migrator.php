<?php
declare(strict_types=1);

namespace Lobey\Database;

use PDO;
use Throwable;

/**
 * Idempotent Phase 15 auto-migrator.
 * Provisions:
 *  - users.must_change_password (TINYINT(1) DEFAULT 0 for initial credential lifecycle)
 *  - tenant_workflows (n8n-style visual node-based automation graphs scoped to school tenants)
 *  - workflow_execution_logs (Trace history, duration, step-by-step node execution results)
 */
class Phase15Migrator {
    private static bool $attempted = false;

    public static function ensure(PDO $pdo): bool {
        if (self::$attempted || MigrationStampCache::isFresh($pdo, self::class, __FILE__)) {
            self::$attempted = true;
            return true;
        }
        self::$attempted = true;

        @set_time_limit(300);

        try {
            // 1. Add must_change_password to users
            self::addColumnIfMissing($pdo, 'users', 'must_change_password', 'TINYINT(1) NOT NULL DEFAULT 0');

            // 2. Create tenant_workflows table
            $pdo->exec("
                CREATE TABLE IF NOT EXISTS tenant_workflows (
                    id CHAR(36) PRIMARY KEY,
                    tenant_id CHAR(36) NOT NULL,
                    name VARCHAR(128) NOT NULL,
                    slug VARCHAR(128) NOT NULL,
                    description TEXT NULL,
                    category VARCHAR(64) NOT NULL DEFAULT 'automation',
                    status ENUM('active', 'draft', 'archived') NOT NULL DEFAULT 'draft',
                    definition_json LONGTEXT NOT NULL,
                    created_by VARCHAR(64) NULL,
                    created_at BIGINT UNSIGNED NOT NULL,
                    updated_at BIGINT UNSIGNED NOT NULL,
                    is_deleted TINYINT(1) NOT NULL DEFAULT 0,
                    INDEX idx_tw_tenant_status (tenant_id, is_deleted, status),
                    INDEX idx_tw_tenant_updated (tenant_id, updated_at),
                    UNIQUE KEY uq_tw_slug (tenant_id, slug),
                    CONSTRAINT fk_tw_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            ");

            // 3. Create workflow_execution_logs table
            $pdo->exec("
                CREATE TABLE IF NOT EXISTS workflow_execution_logs (
                    id CHAR(36) PRIMARY KEY,
                    tenant_id CHAR(36) NOT NULL,
                    workflow_id CHAR(36) NOT NULL,
                    trigger_event VARCHAR(64) NOT NULL,
                    status ENUM('success', 'error', 'running', 'dry_run') NOT NULL DEFAULT 'running',
                    started_at BIGINT UNSIGNED NOT NULL,
                    finished_at BIGINT UNSIGNED NULL DEFAULT NULL,
                    duration_ms INT NOT NULL DEFAULT 0,
                    initial_payload_json LONGTEXT NULL,
                    node_trace_json LONGTEXT NOT NULL,
                    error_message TEXT NULL,
                    triggered_by VARCHAR(64) NULL,
                    INDEX idx_wel_tenant_started (tenant_id, started_at),
                    INDEX idx_wel_workflow (workflow_id, started_at),
                    CONSTRAINT fk_wel_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
                    CONSTRAINT fk_wel_workflow FOREIGN KEY (workflow_id) REFERENCES tenant_workflows(id) ON DELETE CASCADE
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            ");

            MigrationStampCache::markFresh($pdo, self::class, __FILE__);
            return true;
        } catch (Throwable $e) {
            error_log('Phase15Migrator failed: ' . $e->getMessage());
            return false;
        }
    }

    private static function addColumnIfMissing(PDO $pdo, string $table, string $column, string $definition): void {
        try {
            $stmt = $pdo->prepare("SHOW COLUMNS FROM `{$table}` LIKE :col");
            $stmt->execute([':col' => $column]);
            if (!$stmt->fetch()) {
                $pdo->exec("ALTER TABLE `{$table}` ADD COLUMN `{$column}` {$definition}");
            }
        } catch (Throwable) {
            // Ignore if column already exists or table does not yet exist
        }
    }
}
