-- ============================================================================
-- LOBEY OS — Phase 10 Schema: Smart Session Awareness, Active Status & Heartbeat
-- ============================================================================

USE lobey_os;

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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
