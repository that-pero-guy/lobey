<?php
declare(strict_types=1);

namespace Lobey\Database;

use PDO;
use Throwable;

/**
 * Idempotent Phase 11 auto-migrator.
 * Provisions:
 *  - migration_batches (bulk import history + rollback manifests)
 *  - data_export_audit_logs (self-service export audit log)
 *  - ai_config_runs (AI Configuration Runner plan -> apply -> undo audit log)
 *  - Optional `ai_migration_copilot` entry in marketplace_modules for tenant BYOK
 */
class Phase11Migrator {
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
                CREATE TABLE IF NOT EXISTS migration_batches (
                    id CHAR(36) PRIMARY KEY,
                    tenant_id CHAR(36) NOT NULL,
                    source_format ENUM('csv', 'tsv', 'json', 'sql', 'xlsx', 'lobey_archive') NOT NULL DEFAULT 'csv',
                    source_filename VARCHAR(180) NOT NULL DEFAULT 'import',
                    entity_summary_json LONGTEXT NOT NULL,
                    rows_imported INT UNSIGNED NOT NULL DEFAULT 0,
                    rows_updated INT UNSIGNED NOT NULL DEFAULT 0,
                    rows_skipped INT UNSIGNED NOT NULL DEFAULT 0,
                    used_ai_mapping TINYINT(1) NOT NULL DEFAULT 0,
                    rollback_manifest_json LONGTEXT DEFAULT NULL,
                    status ENUM('committed', 'rolled_back') NOT NULL DEFAULT 'committed',
                    created_by CHAR(36) DEFAULT NULL,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    rolled_back_at TIMESTAMP NULL DEFAULT NULL,
                    updated_at BIGINT UNSIGNED NOT NULL,
                    INDEX idx_mb_tenant_time (tenant_id, created_at),
                    INDEX idx_mb_tenant_status (tenant_id, status),
                    CONSTRAINT fk_mb_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            ");

            // Ensure migration_batches has mapping_plan_json and session_context_json for AI memory & context retention
            $existingCols = $pdo->query("SHOW COLUMNS FROM migration_batches")->fetchAll(PDO::FETCH_COLUMN) ?: [];
            if (!in_array('mapping_plan_json', $existingCols, true)) {
                $pdo->exec("ALTER TABLE migration_batches ADD COLUMN mapping_plan_json LONGTEXT DEFAULT NULL AFTER rollback_manifest_json");
            }
            if (!in_array('session_context_json', $existingCols, true)) {
                $pdo->exec("ALTER TABLE migration_batches ADD COLUMN session_context_json LONGTEXT DEFAULT NULL AFTER mapping_plan_json");
            }

            $pdo->exec("
                CREATE TABLE IF NOT EXISTS data_export_audit_logs (
                    id CHAR(36) PRIMARY KEY,
                    tenant_id CHAR(36) NOT NULL,
                    exported_by CHAR(36) DEFAULT NULL,
                    format ENUM('csv', 'json', 'sql', 'csv_zip') NOT NULL DEFAULT 'json',
                    scope VARCHAR(64) NOT NULL DEFAULT 'full_workspace',
                    row_count INT UNSIGNED NOT NULL DEFAULT 0,
                    file_size_bytes INT UNSIGNED NOT NULL DEFAULT 0,
                    ip_address VARCHAR(64) DEFAULT NULL,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    INDEX idx_deal_tenant_time (tenant_id, created_at),
                    CONSTRAINT fk_deal_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            ");

            $pdo->exec("
                CREATE TABLE IF NOT EXISTS ai_config_runs (
                    id CHAR(36) PRIMARY KEY,
                    tenant_id CHAR(36) NOT NULL,
                    requested_by CHAR(36) DEFAULT NULL,
                    prompt_text TEXT NOT NULL,
                    provider VARCHAR(32) NOT NULL DEFAULT 'deterministic',
                    model_name VARCHAR(64) DEFAULT NULL,
                    planned_actions_json LONGTEXT NOT NULL,
                    applied_actions_json LONGTEXT DEFAULT NULL,
                    before_snapshot_json LONGTEXT DEFAULT NULL,
                    status ENUM('planned', 'applied', 'rolled_back', 'failed') NOT NULL DEFAULT 'planned',
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    applied_at TIMESTAMP NULL DEFAULT NULL,
                    rolled_back_at TIMESTAMP NULL DEFAULT NULL,
                    updated_at BIGINT UNSIGNED NOT NULL,
                    INDEX idx_acr_tenant_time (tenant_id, created_at),
                    INDEX idx_acr_tenant_status (tenant_id, status),
                    CONSTRAINT fk_acr_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            ");

            // Seed optional AI Migration & Config Copilot marketplace module (BYOK vault support)
            $fieldsSchema = json_encode([
                'public' => [
                    ['key' => 'provider', 'label' => 'AI Provider (gemini, openai, ollama)', 'placeholder' => 'gemini'],
                    ['key' => 'model', 'label' => 'Model Name', 'placeholder' => 'gemini-2.5-flash'],
                    ['key' => 'base_url', 'label' => 'Custom Base URL (Optional)', 'placeholder' => 'https://generativelanguage.googleapis.com'],
                ],
                'secret' => [
                    ['key' => 'api_key', 'label' => 'AI API Key (AES-256-GCM Vaulted)', 'placeholder' => 'AIza...'],
                ],
            ], JSON_UNESCAPED_SLASHES);

            $stmt = $pdo->prepare("
                INSERT IGNORE INTO marketplace_modules
                    (slug, name, category, description, is_core_mandatory, min_plan_slug, config_fields_schema, version)
                VALUES
                    ('ai_migration_copilot', 'AI Migration & Config Copilot', 'integrations',
                     'Optional Gemini/OpenAI/Ollama assistant for schema auto-mapping, onboarding setup, and natural-language workspace configuration.',
                     0, 'starter', :schema, '1.0.0')
            ");
            $stmt->execute([':schema' => $fieldsSchema]);

            MigrationStampCache::markFresh($pdo, self::class, __FILE__);
            return true;
        } catch (Throwable) {
            return false;
        }
    }
}
