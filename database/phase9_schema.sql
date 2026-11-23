-- ============================================================================
-- Lobey OS — Phase 9 Schema Migration
-- Marketplace Portals (Teacher, Student, Parent, Result PIN Checker),
-- Module Dependency Graph & Result Checker Scratch-Card PINs
-- ============================================================================

USE lobey_os;

-- 0. Widen marketplace_modules.category so 'portals' & future categories store cleanly
ALTER TABLE marketplace_modules
    MODIFY COLUMN category VARCHAR(40) NOT NULL DEFAULT 'core';

-- 1. Result Checker PINs (Scratch-Card Style Termly Access)
CREATE TABLE IF NOT EXISTS result_checker_pins (
    id CHAR(36) PRIMARY KEY,
    tenant_id CHAR(36) NOT NULL,
    pin_code VARCHAR(24) NOT NULL,
    serial_no VARCHAR(24) NOT NULL,
    academic_year VARCHAR(20) NOT NULL,
    term_label VARCHAR(40) NOT NULL,
    student_id CHAR(36) DEFAULT NULL,
    max_uses INT UNSIGNED NOT NULL DEFAULT 5,
    uses_count INT UNSIGNED NOT NULL DEFAULT 0,
    status ENUM('active', 'exhausted', 'revoked') NOT NULL DEFAULT 'active',
    created_by CHAR(36) DEFAULT NULL,
    last_used_at TIMESTAMP NULL DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at BIGINT UNSIGNED NOT NULL,
    UNIQUE KEY uq_rcp_tenant_pin (tenant_id, pin_code),
    INDEX idx_rcp_tenant_term (tenant_id, academic_year, term_label),
    INDEX idx_rcp_student (tenant_id, student_id),
    CONSTRAINT fk_rcp_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. marketplace_modules.dependencies_json is added idempotently by Phase9Migrator.php
-- ALTER TABLE marketplace_modules ADD COLUMN dependencies_json LONGTEXT NULL;
