-- ============================================================================
-- LOBEY OS — Phase 11 Schema:
-- Hybrid Data Migration Engine, AI Configuration Runner & Self-Service Exports
-- ============================================================================

USE lobey_os;

-- 1. Migration Batches (Bulk Import Audit + One-Click Rollback Manifest)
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. Self-Service Data Export Audit Logs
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. AI Configuration Runner Runs (Plan -> Diff Preview -> Apply -> Undo)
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
