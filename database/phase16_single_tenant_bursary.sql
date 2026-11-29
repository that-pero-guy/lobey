-- ============================================================================
-- LOBEY OS — PHASE 16: SINGLE-TENANT BURSARY & RAW HTML TEMPLATE SCHEMA
-- Strictly single-tenant per school deployment: isolated per institution.
-- ============================================================================

CREATE TABLE IF NOT EXISTS fee_structures (
    id CHAR(36) PRIMARY KEY,
    class_arm_id CHAR(36) DEFAULT NULL,
    academic_year VARCHAR(20) NOT NULL,
    term_label VARCHAR(40) NOT NULL,
    title VARCHAR(120) NOT NULL,
    amount DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    category VARCHAR(40) NOT NULL DEFAULT 'tuition',
    fee_code VARCHAR(32) DEFAULT NULL,
    is_mandatory TINYINT(1) NOT NULL DEFAULT 1,
    due_date DATE DEFAULT NULL,
    late_fee_amount DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    discount_pct DECIMAL(5, 2) NOT NULL DEFAULT 0.00,
    notes VARCHAR(255) DEFAULT NULL,
    updated_at BIGINT UNSIGNED NOT NULL,
    is_deleted TINYINT(1) NOT NULL DEFAULT 0,
    INDEX idx_fee_struct_period (academic_year, term_label),
    INDEX idx_fee_struct_class (class_arm_id, academic_year, term_label),
    INDEX idx_fee_struct_sync (updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS bursary_ledger_entries (
    id CHAR(36) PRIMARY KEY,
    student_id CHAR(36) NOT NULL,
    entry_type ENUM('debit', 'credit') NOT NULL,
    amount DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    academic_year VARCHAR(20) NOT NULL,
    term_label VARCHAR(40) NOT NULL,
    title VARCHAR(140) NOT NULL,
    receipt_no VARCHAR(64) DEFAULT NULL,
    invoice_no VARCHAR(48) DEFAULT NULL,
    due_date DATE DEFAULT NULL,
    fee_category VARCHAR(40) DEFAULT NULL,
    payment_channel VARCHAR(32) NOT NULL DEFAULT 'cash',
    external_reference VARCHAR(120) DEFAULT NULL,
    recorded_by VARCHAR(64) NOT NULL,
    created_at_ms BIGINT UNSIGNED NOT NULL,
    updated_at BIGINT UNSIGNED NOT NULL,
    UNIQUE KEY uq_receipt_no (receipt_no),
    INDEX idx_external_reference (external_reference),
    INDEX idx_student_ledger (student_id, created_at_ms),
    INDEX idx_ledger_period (academic_year, term_label),
    INDEX idx_ledger_sync (updated_at),
    CONSTRAINT fk_ledger_student FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS bursary_document_templates (
    id CHAR(36) PRIMARY KEY,
    template_type ENUM('invoice', 'receipt', 'contract') NOT NULL,
    name VARCHAR(120) NOT NULL,
    raw_html LONGTEXT NOT NULL,
    is_default TINYINT(1) NOT NULL DEFAULT 0,
    updated_by VARCHAR(64) NOT NULL DEFAULT 'system',
    updated_at BIGINT UNSIGNED NOT NULL,
    is_deleted TINYINT(1) NOT NULL DEFAULT 0,
    INDEX idx_bdt_type_default (template_type, is_default, is_deleted),
    INDEX idx_bdt_sync (updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
