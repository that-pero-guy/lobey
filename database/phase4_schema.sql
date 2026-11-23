USE lobey_os;

-- 1. Termly Fee Structures (Configured per Class Arm or Whole School)
CREATE TABLE IF NOT EXISTS fee_structures (
    id CHAR(36) PRIMARY KEY,
    tenant_id CHAR(36) NOT NULL,
    class_arm_id CHAR(36) NULL,                 -- NULL applies to all class arms
    academic_year VARCHAR(20) NOT NULL,
    term_label VARCHAR(40) NOT NULL,
    title VARCHAR(120) NOT NULL,                -- e.g., 'Tuition Fee', 'PTA & Lab Levy'
    amount DECIMAL(12, 2) NOT NULL,
    updated_at BIGINT UNSIGNED NOT NULL,
    is_deleted TINYINT(1) DEFAULT 0,
    INDEX idx_tenant_fee_struct (tenant_id, academic_year, term_label),
    INDEX idx_tenant_fee_sync (tenant_id, updated_at),
    CONSTRAINT fk_fee_struct_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- 2. Append-Only Bursary Fee Ledger (Immutable Debits & Credits)
CREATE TABLE IF NOT EXISTS bursary_ledger_entries (
    id CHAR(36) PRIMARY KEY,
    tenant_id CHAR(36) NOT NULL,
    student_id CHAR(36) NOT NULL,
    entry_type ENUM('debit', 'credit') NOT NULL, -- 'debit' = Fee Billed, 'credit' = Payment / Waiver
    amount DECIMAL(12, 2) NOT NULL,
    academic_year VARCHAR(20) NOT NULL,
    term_label VARCHAR(40) NOT NULL,
    title VARCHAR(140) NOT NULL,
    receipt_no VARCHAR(64) DEFAULT NULL,
    payment_channel ENUM('invoice', 'cash', 'bank_transfer', 'pos', 'paystack', 'mono', 'waiver') NOT NULL DEFAULT 'cash',
    external_reference VARCHAR(120) DEFAULT NULL,
    recorded_by CHAR(36) NOT NULL,
    created_at_ms BIGINT UNSIGNED NOT NULL,
    updated_at BIGINT UNSIGNED NOT NULL,
    UNIQUE KEY uq_tenant_receipt (tenant_id, receipt_no),
    INDEX idx_tenant_student_ledger (tenant_id, student_id, created_at_ms),
    INDEX idx_tenant_ledger_sync (tenant_id, updated_at),
    CONSTRAINT fk_ledger_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
    CONSTRAINT fk_ledger_student FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Normalize Marketplace Config Schemas into clean JSON Field Definitions
UPDATE marketplace_modules
SET config_fields_schema = '[{"key":"allow_teacher_override","label":"Allow Teacher Assessment Override","type":"boolean","secret":false}]'
WHERE slug = 'core_academics';

UPDATE marketplace_modules
SET config_fields_schema = '[{"key":"currency","label":"Currency Code (e.g. NGN, USD, GBP)","type":"text","secret":false},{"key":"receipt_prefix","label":"Receipt Prefix (e.g. RCT)","type":"text","secret":false}]'
WHERE slug = 'bursary_ledger';

UPDATE marketplace_modules
SET config_fields_schema = '[{"key":"public_key","label":"Paystack Public Key","type":"text","secret":false},{"key":"secret_key","label":"Paystack Secret Key","type":"password","secret":true},{"key":"subaccount_code","label":"Split Subaccount Code (Optional)","type":"text","secret":false},{"key":"webhook_secret","label":"Webhook Secret (Optional)","type":"password","secret":true}]'
WHERE slug = 'paystack_gateway';

UPDATE marketplace_modules
SET config_fields_schema = '[{"key":"mono_public_key","label":"Mono Public Key","type":"text","secret":false},{"key":"mono_secret_key","label":"Mono Secret Key","type":"password","secret":true}]'
WHERE slug = 'mono_direct_debit';

UPDATE marketplace_modules
SET config_fields_schema = '[{"key":"smtp_host","label":"SMTP Host","type":"text","secret":false},{"key":"smtp_port","label":"SMTP Port","type":"number","secret":false},{"key":"smtp_user","label":"SMTP Username","type":"text","secret":false},{"key":"smtp_pass","label":"SMTP Password","type":"password","secret":true}]'
WHERE slug = 'custom_smtp_mailer';