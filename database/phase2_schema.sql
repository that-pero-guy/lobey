USE lobey_os;

-- 1. Authorized Shared School Terminals (Desktops, Laptops, Front-Desk Tablets)
CREATE TABLE IF NOT EXISTS terminal_devices (
    id CHAR(36) PRIMARY KEY,
    tenant_id CHAR(36) NOT NULL,
    device_fingerprint VARCHAR(128) NOT NULL,
    device_label VARCHAR(100) NOT NULL,         -- e.g., 'Bursary Desk Laptop', 'Staff Room Tablet 1'
    is_authorized TINYINT(1) DEFAULT 1,         -- Set to 0 to remotely revoke offline PIN access on next sync
    registered_by CHAR(36) NOT NULL,
    last_seen_at BIGINT UNSIGNED NOT NULL,
    updated_at BIGINT UNSIGNED NOT NULL,
    is_deleted TINYINT(1) DEFAULT 0,
    UNIQUE KEY uq_tenant_device (tenant_id, device_fingerprint),
    INDEX idx_tenant_terminal_sync (tenant_id, updated_at),
    CONSTRAINT fk_terminal_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- 2. Offline Terminal Switch & PIN Unlock Audit Log
CREATE TABLE IF NOT EXISTS terminal_audit_logs (
    id CHAR(36) PRIMARY KEY,
    tenant_id CHAR(36) NOT NULL,
    terminal_device_id VARCHAR(64) DEFAULT NULL,
    user_id CHAR(36) NOT NULL,
    event_type ENUM('pin_unlock', 'password_login', 'terminal_lock', 'failed_pin') NOT NULL,
    occurred_at_ms BIGINT UNSIGNED NOT NULL,    -- Recorded offline on the client clock
    synced_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_tenant_audit_time (tenant_id, occurred_at_ms),
    CONSTRAINT fk_audit_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
    CONSTRAINT fk_audit_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;