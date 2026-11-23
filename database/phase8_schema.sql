-- ============================================================================
-- Lobey OS — Phase 8 Schema Migration
-- Office Superadmin Command Center + School-Level Custom Roles & Data Scopes
-- Compatible with MySQL 8.0+ and MariaDB 10.4+
-- ============================================================================

USE lobey_os;

-- 1. Platform Office Superadmins
CREATE TABLE IF NOT EXISTS platform_admins (
    id CHAR(36) PRIMARY KEY,
    full_name VARCHAR(120) NOT NULL,
    email VARCHAR(160) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    office_pin_hash CHAR(64) DEFAULT NULL,
    role ENUM('platform_superadmin', 'support_agent', 'billing_ops') NOT NULL DEFAULT 'platform_superadmin',
    is_active TINYINT(1) NOT NULL DEFAULT 1,
    last_login_at TIMESTAMP NULL DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at BIGINT UNSIGNED NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. Immutable Platform Office Audit Logs
CREATE TABLE IF NOT EXISTS platform_audit_logs (
    id CHAR(36) PRIMARY KEY,
    admin_id CHAR(36) DEFAULT NULL,
    admin_email VARCHAR(160) NOT NULL,
    action VARCHAR(80) NOT NULL,
    target_type VARCHAR(40) NOT NULL DEFAULT 'system',
    target_id VARCHAR(64) DEFAULT NULL,
    summary VARCHAR(255) NOT NULL,
    details_json LONGTEXT DEFAULT NULL,
    ip_address VARCHAR(64) DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_pal_created (created_at),
    INDEX idx_pal_action (action),
    INDEX idx_pal_target (target_type, target_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. Platform-Wide Broadcast Announcements / Maintenance Banners
CREATE TABLE IF NOT EXISTS platform_banners (
    id CHAR(36) PRIMARY KEY,
    title VARCHAR(160) NOT NULL,
    message TEXT NOT NULL,
    severity ENUM('info', 'warning', 'critical', 'release') NOT NULL DEFAULT 'info',
    target_plan VARCHAR(40) DEFAULT NULL,
    target_region VARCHAR(80) DEFAULT NULL,
    is_active TINYINT(1) NOT NULL DEFAULT 1,
    starts_at DATETIME DEFAULT NULL,
    ends_at DATETIME DEFAULT NULL,
    created_by VARCHAR(160) DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at BIGINT UNSIGNED NOT NULL,
    INDEX idx_pb_active (is_active, updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. Time-Limited, Logged Read-Only Support Impersonation Sessions
CREATE TABLE IF NOT EXISTS platform_support_sessions (
    id CHAR(36) PRIMARY KEY,
    token_hash CHAR(64) NOT NULL UNIQUE,
    admin_id CHAR(36) NOT NULL,
    admin_email VARCHAR(160) NOT NULL,
    tenant_id CHAR(36) NOT NULL,
    read_only TINYINT(1) NOT NULL DEFAULT 1,
    expires_at DATETIME NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_pss_tenant (tenant_id, expires_at),
    CONSTRAINT fk_pss_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. School-Level Custom Roles (Two-Tier Permissions Matrix)
CREATE TABLE IF NOT EXISTS tenant_roles (
    id CHAR(36) PRIMARY KEY,
    tenant_id CHAR(36) NOT NULL,
    name VARCHAR(100) NOT NULL,
    slug VARCHAR(80) NOT NULL,
    description VARCHAR(255) DEFAULT NULL,
    is_system_default TINYINT(1) NOT NULL DEFAULT 0,
    permissions_matrix_json LONGTEXT NOT NULL,
    updated_at BIGINT UNSIGNED NOT NULL,
    is_deleted TINYINT(1) NOT NULL DEFAULT 0,
    UNIQUE KEY uq_tenant_role_slug (tenant_id, slug),
    INDEX idx_tr_tenant_sync (tenant_id, updated_at),
    CONSTRAINT fk_tr_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6. Staff Academic Scopes (Class Arm & Subject Assignments for Data Scoping)
CREATE TABLE IF NOT EXISTS staff_academic_scopes (
    id CHAR(36) PRIMARY KEY,
    tenant_id CHAR(36) NOT NULL,
    user_id CHAR(36) NOT NULL,
    class_arm_id CHAR(36) DEFAULT NULL,
    subject_id CHAR(36) DEFAULT NULL,
    scope_role VARCHAR(40) NOT NULL DEFAULT 'teacher',
    updated_at BIGINT UNSIGNED NOT NULL,
    is_deleted TINYINT(1) NOT NULL DEFAULT 0,
    INDEX idx_sas_tenant_user (tenant_id, user_id),
    INDEX idx_sas_class_sub (tenant_id, class_arm_id, subject_id),
    CONSTRAINT fk_sas_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
    CONSTRAINT fk_sas_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 7. Sync Permission Rejection Audit Log
CREATE TABLE IF NOT EXISTS sync_audit_rejections (
    id CHAR(36) PRIMARY KEY,
    tenant_id CHAR(36) NOT NULL,
    user_id CHAR(36) DEFAULT NULL,
    mutation_id CHAR(36) NOT NULL,
    entity_table VARCHAR(64) NOT NULL,
    entity_id VARCHAR(64) DEFAULT NULL,
    reason VARCHAR(255) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_sar_tenant (tenant_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 8. Extend tenants & users (run idempotently via Phase8Migrator.php in PHP)
-- ALTER TABLE tenants ADD COLUMN suspension_reason VARCHAR(255) NULL;
-- ALTER TABLE tenants ADD COLUMN rejection_reason VARCHAR(255) NULL;
-- ALTER TABLE tenants ADD COLUMN plan_expires_at DATETIME NULL;
-- ALTER TABLE users ADD COLUMN role_id CHAR(36) NULL;
-- ALTER TABLE users ADD INDEX idx_users_role_id (tenant_id, role_id);
