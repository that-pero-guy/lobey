-- ============================================================================
-- LOBEY OS — Consolidated Multi-Tenant MySQL 8 / MariaDB Schema (Phases 1–5)
-- Shared-database, shared-schema architecture with CHAR(36) client UUIDs,
-- tenant_id leading composite indexes, Unix epoch ms cursors, and tombstones.
-- ============================================================================

CREATE DATABASE IF NOT EXISTS lobey_os CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE lobey_os;

-- 0. SaaS Subscription Plans (Phase 5)
CREATE TABLE IF NOT EXISTS subscription_plans (
    slug VARCHAR(32) PRIMARY KEY,
    name VARCHAR(80) NOT NULL,
    tagline VARCHAR(160) NOT NULL,
    price_termly DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    currency VARCHAR(8) NOT NULL DEFAULT 'NGN',
    max_students INT UNSIGNED DEFAULT NULL,
    allowed_modules_json JSON NOT NULL,
    highlights_json JSON NOT NULL,
    sort_order INT UNSIGNED DEFAULT 1
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 1. Global Curriculum Presets
CREATE TABLE IF NOT EXISTS curriculum_presets (
    id VARCHAR(36) PRIMARY KEY,
    code VARCHAR(32) NOT NULL UNIQUE,
    name VARCHAR(120) NOT NULL,
    region VARCHAR(64) NOT NULL,
    calendar_structure JSON NOT NULL,
    level_hierarchy JSON NOT NULL,
    assessment_schema JSON NOT NULL,
    grading_scale JSON NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. Tenants (Schools) with Subdomain & Superadmin Verification Gate
CREATE TABLE IF NOT EXISTS tenants (
    id CHAR(36) PRIMARY KEY,
    subdomain VARCHAR(63) NOT NULL UNIQUE,
    custom_domain VARCHAR(150) DEFAULT NULL UNIQUE,
    school_name VARCHAR(180) NOT NULL,
    curriculum_preset_id VARCHAR(36) NOT NULL,
    plan_slug VARCHAR(32) NOT NULL DEFAULT 'starter',
    plan_updated_at TIMESTAMP NULL DEFAULT NULL,
    custom_academic_config JSON DEFAULT NULL,
    theme_config JSON DEFAULT NULL,
    document_branding_json JSON DEFAULT NULL,
    website_config_json JSON DEFAULT NULL,
    verification_status ENUM('pending_review', 'verified', 'suspended') DEFAULT 'pending_review',
    verified_by_superadmin CHAR(36) DEFAULT NULL,
    verified_at TIMESTAMP NULL DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at BIGINT UNSIGNED NOT NULL,
    INDEX idx_subdomain_status (subdomain, verification_status),
    CONSTRAINT fk_tenant_curriculum FOREIGN KEY (curriculum_preset_id) REFERENCES curriculum_presets(id),
    CONSTRAINT fk_tenant_plan FOREIGN KEY (plan_slug) REFERENCES subscription_plans(slug)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. Marketplace Modules Catalog
CREATE TABLE IF NOT EXISTS marketplace_modules (
    slug VARCHAR(64) PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    category ENUM('core', 'finance', 'academics', 'communications', 'operations', 'integrations') NOT NULL,
    description TEXT NOT NULL,
    is_core_mandatory TINYINT(1) DEFAULT 0,
    min_plan_slug VARCHAR(32) NOT NULL DEFAULT 'starter',
    config_fields_schema JSON DEFAULT NULL,
    version VARCHAR(16) DEFAULT '1.0.0'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. Tenant Installed Modules & AES-256-GCM Encrypted Credentials Vault
CREATE TABLE IF NOT EXISTS tenant_modules (
    id CHAR(36) PRIMARY KEY,
    tenant_id CHAR(36) NOT NULL,
    module_slug VARCHAR(64) NOT NULL,
    is_enabled TINYINT(1) DEFAULT 1,
    public_settings JSON DEFAULT NULL,
    encrypted_credentials TEXT DEFAULT NULL,
    installed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at BIGINT UNSIGNED NOT NULL,
    UNIQUE KEY uq_tenant_module (tenant_id, module_slug),
    INDEX idx_tm_tenant_sync (tenant_id, updated_at),
    CONSTRAINT fk_tm_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
    CONSTRAINT fk_tm_module FOREIGN KEY (module_slug) REFERENCES marketplace_modules(slug) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. Users (Online Auth + Salted Offline Terminal PINs)
CREATE TABLE IF NOT EXISTS users (
    id CHAR(36) PRIMARY KEY,
    tenant_id CHAR(36) NULL,
    full_name VARCHAR(140) NOT NULL,
    email VARCHAR(150) NOT NULL,
    staff_or_student_code VARCHAR(50) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    offline_pin_hash VARCHAR(255) DEFAULT NULL,
    role ENUM('platform_superadmin', 'school_owner', 'principal', 'bursar', 'teacher', 'student', 'parent') NOT NULL,
    permissions_json JSON DEFAULT NULL,
    is_active TINYINT(1) DEFAULT 1,
    updated_at BIGINT UNSIGNED NOT NULL,
    is_deleted TINYINT(1) DEFAULT 0,
    UNIQUE KEY uq_tenant_email (tenant_id, email),
    UNIQUE KEY uq_tenant_code (tenant_id, staff_or_student_code),
    INDEX idx_tenant_sync (tenant_id, updated_at),
    CONSTRAINT fk_users_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6. Authorized Shared Terminals & PIN Audit Logs
CREATE TABLE IF NOT EXISTS terminal_devices (
    id CHAR(36) PRIMARY KEY,
    tenant_id CHAR(36) NOT NULL,
    device_fingerprint VARCHAR(128) NOT NULL,
    device_label VARCHAR(100) NOT NULL,
    is_authorized TINYINT(1) DEFAULT 1,
    registered_by CHAR(36) NOT NULL,
    last_seen_at BIGINT UNSIGNED NOT NULL,
    updated_at BIGINT UNSIGNED NOT NULL,
    is_deleted TINYINT(1) DEFAULT 0,
    UNIQUE KEY uq_tenant_device (tenant_id, device_fingerprint),
    INDEX idx_tenant_terminal_sync (tenant_id, updated_at),
    CONSTRAINT fk_terminal_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS terminal_audit_logs (
    id CHAR(36) PRIMARY KEY,
    tenant_id CHAR(36) NOT NULL,
    terminal_device_id VARCHAR(64) DEFAULT NULL,
    user_id CHAR(36) NOT NULL,
    event_type ENUM('pin_unlock', 'password_login', 'terminal_lock', 'failed_pin') NOT NULL,
    occurred_at_ms BIGINT UNSIGNED NOT NULL,
    synced_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_tenant_audit_time (tenant_id, occurred_at_ms),
    CONSTRAINT fk_audit_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
    CONSTRAINT fk_audit_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 7. Academics & Student Directory
CREATE TABLE IF NOT EXISTS class_arms (
    id CHAR(36) PRIMARY KEY,
    tenant_id CHAR(36) NOT NULL,
    stage_name VARCHAR(64) NOT NULL,
    level_name VARCHAR(64) NOT NULL,
    arm_label VARCHAR(40) NOT NULL DEFAULT 'A',
    capacity INT UNSIGNED DEFAULT 40,
    updated_at BIGINT UNSIGNED NOT NULL,
    is_deleted TINYINT(1) DEFAULT 0,
    UNIQUE KEY uq_tenant_level_arm (tenant_id, level_name, arm_label),
    INDEX idx_tenant_class_sync (tenant_id, updated_at),
    CONSTRAINT fk_class_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS subjects (
    id CHAR(36) PRIMARY KEY,
    tenant_id CHAR(36) NOT NULL,
    code VARCHAR(24) NOT NULL,
    name VARCHAR(120) NOT NULL,
    stage_scope VARCHAR(64) DEFAULT 'ALL',
    updated_at BIGINT UNSIGNED NOT NULL,
    is_deleted TINYINT(1) DEFAULT 0,
    UNIQUE KEY uq_tenant_subject_code (tenant_id, code),
    INDEX idx_tenant_subject_sync (tenant_id, updated_at),
    CONSTRAINT fk_subject_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS students (
    id CHAR(36) PRIMARY KEY,
    tenant_id CHAR(36) NOT NULL,
    admission_no VARCHAR(50) NOT NULL,
    first_name VARCHAR(80) NOT NULL,
    last_name VARCHAR(80) NOT NULL,
    gender ENUM('M', 'F') NOT NULL,
    date_of_birth DATE DEFAULT NULL,
    class_arm_id CHAR(36) NOT NULL,
    guardian_name VARCHAR(120) DEFAULT NULL,
    guardian_phone VARCHAR(40) DEFAULT NULL,
    status ENUM('active', 'graduated', 'withdrawn', 'suspended') DEFAULT 'active',
    updated_at BIGINT UNSIGNED NOT NULL,
    is_deleted TINYINT(1) DEFAULT 0,
    UNIQUE KEY uq_tenant_admission (tenant_id, admission_no),
    INDEX idx_tenant_student_class (tenant_id, class_arm_id),
    INDEX idx_tenant_student_sync (tenant_id, updated_at),
    CONSTRAINT fk_student_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
    CONSTRAINT fk_student_class FOREIGN KEY (class_arm_id) REFERENCES class_arms(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS assessments (
    id CHAR(36) PRIMARY KEY,
    tenant_id CHAR(36) NOT NULL,
    student_id CHAR(36) NOT NULL,
    class_arm_id CHAR(36) NOT NULL,
    subject_id CHAR(36) NOT NULL,
    academic_year VARCHAR(20) NOT NULL,
    term_label VARCHAR(40) NOT NULL,
    scores_json JSON NOT NULL,
    total_score DECIMAL(5,2) NOT NULL DEFAULT 0.00,
    grade_letter VARCHAR(10) DEFAULT NULL,
    remark VARCHAR(40) DEFAULT NULL,
    recorded_by CHAR(36) NOT NULL,
    updated_at BIGINT UNSIGNED NOT NULL,
    is_deleted TINYINT(1) DEFAULT 0,
    UNIQUE KEY uq_assessment_entry (tenant_id, student_id, subject_id, academic_year, term_label),
    INDEX idx_tenant_assess_sync (tenant_id, updated_at),
    CONSTRAINT fk_assess_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
    CONSTRAINT fk_assess_student FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
    CONSTRAINT fk_assess_subject FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS attendance_logs (
    id CHAR(36) PRIMARY KEY,
    tenant_id CHAR(36) NOT NULL,
    student_id CHAR(36) NOT NULL,
    class_arm_id CHAR(36) NOT NULL,
    attendance_date DATE NOT NULL,
    status ENUM('present', 'absent', 'late', 'excused') NOT NULL DEFAULT 'present',
    recorded_by CHAR(36) NOT NULL,
    updated_at BIGINT UNSIGNED NOT NULL,
    is_deleted TINYINT(1) DEFAULT 0,
    UNIQUE KEY uq_student_date_att (tenant_id, student_id, attendance_date),
    INDEX idx_tenant_att_sync (tenant_id, updated_at),
    CONSTRAINT fk_att_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
    CONSTRAINT fk_att_student FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 8. Termly Fee Structures & Append-Only Bursary Ledger (Strictly Single-Tenant)
CREATE TABLE IF NOT EXISTS fee_structures (
    id CHAR(36) PRIMARY KEY,
    class_arm_id CHAR(36) NULL,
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
    is_deleted TINYINT(1) DEFAULT 0,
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

-- 9. Offline Sync Idempotency Log
CREATE TABLE IF NOT EXISTS sync_mutations_log (
    mutation_id CHAR(36) PRIMARY KEY,
    tenant_id CHAR(36) NOT NULL,
    user_id CHAR(36) NOT NULL,
    module_slug VARCHAR(64) NOT NULL,
    entity_table VARCHAR(64) NOT NULL,
    entity_id CHAR(36) NOT NULL,
    client_timestamp BIGINT UNSIGNED NOT NULL,
    processed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_tenant_mutation (tenant_id, processed_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================================
-- IDEMPOTENT SEED DATA: Global Curriculum Presets & Marketplace Modules
-- ============================================================================
INSERT IGNORE INTO curriculum_presets (id, code, name, region, calendar_structure, level_hierarchy, assessment_schema, grading_scale) VALUES
(
    'curr-ng-nerdc-01',
    'NG_NERDC_WAEC',
    'Nigerian National Curriculum (NERDC / WAEC / NECO 6-3-3-4)',
    'West Africa / Nigeria',
    '{"type": "terms", "count": 3, "labels": ["First Term", "Second Term", "Third Term"]}',
    '{"stages": [{"stage": "Primary", "classes": ["Primary 1","Primary 2","Primary 3","Primary 4","Primary 5","Primary 6"]}, {"stage": "Junior Secondary", "classes": ["JSS 1","JSS 2","JSS 3"]}, {"stage": "Senior Secondary", "classes": ["SSS 1","SSS 2","SSS 3"]}]}',
    '{"columns": [{"key": "ca1", "label": "1st CA", "max": 20}, {"key": "ca2", "label": "2nd CA", "max": 20}, {"key": "exam", "label": "Exam", "max": 60}], "total": 100}',
    '[{"min":75,"max":100,"grade":"A1","remark":"Excellent"},{"min":70,"max":74.9,"grade":"B2","remark":"Very Good"},{"min":65,"max":69.9,"grade":"B3","remark":"Good"},{"min":60,"max":64.9,"grade":"C4","remark":"Credit"},{"min":55,"max":59.9,"grade":"C5","remark":"Credit"},{"min":50,"max":54.9,"grade":"C6","remark":"Credit"},{"min":45,"max":49.9,"grade":"D7","remark":"Pass"},{"min":40,"max":44.9,"grade":"E8","remark":"Pass"},{"min":0,"max":39.9,"grade":"F9","remark":"Fail"}]'
),
(
    'curr-uk-igcse-02',
    'UK_NATIONAL_IGCSE',
    'British National Curriculum (Key Stages 1-4 / Cambridge IGCSE & A-Level)',
    'United Kingdom / International',
    '{"type": "terms", "count": 3, "labels": ["Autumn Term", "Spring Term", "Summer Term"]}',
    '{"stages": [{"stage": "Key Stage 1-2", "classes": ["Year 1","Year 2","Year 3","Year 4","Year 5","Year 6"]}, {"stage": "Key Stage 3-4", "classes": ["Year 7","Year 8","Year 9","Year 10","Year 11"]}, {"stage": "Sixth Form", "classes": ["Year 12","Year 13"]}]}',
    '{"columns": [{"key": "coursework", "label": "Coursework", "max": 30}, {"key": "mock", "label": "Mock/Midterm", "max": 20}, {"key": "final", "label": "Final Assessment", "max": 50}], "total": 100}',
    '[{"min":90,"max":100,"grade":"A*","remark":"Outstanding"},{"min":80,"max":89.9,"grade":"A","remark":"Distinction"},{"min":70,"max":79.9,"grade":"B","remark":"Merit"},{"min":60,"max":69.9,"grade":"C","remark":"Pass"},{"min":50,"max":59.9,"grade":"D","remark":"Borderline"},{"min":40,"max":49.9,"grade":"E","remark":"Foundation"},{"min":0,"max":39.9,"grade":"U","remark":"Ungraded"}]'
),
(
    'curr-us-k12-03',
    'US_COMMON_CORE_K12',
    'American Standard K-12 (Semesters, Credits & 4.0 GPA)',
    'North America / International',
    '{"type": "semesters", "count": 2, "labels": ["Fall Semester", "Spring Semester"]}',
    '{"stages": [{"stage": "Elementary", "classes": ["Grade 1","Grade 2","Grade 3","Grade 4","Grade 5"]}, {"stage": "Middle School", "classes": ["Grade 6","Grade 7","Grade 8"]}, {"stage": "High School", "classes": ["Grade 9","Grade 10","Grade 11","Grade 12"]}]}',
    '{"columns": [{"key": "homework", "label": "Assignments", "max": 25}, {"key": "quizzes", "label": "Quizzes/Labs", "max": 25}, {"key": "midterm", "label": "Midterm", "max": 20}, {"key": "final", "label": "Final Exam", "max": 30}], "total": 100}',
    '[{"min":93,"max":100,"grade":"A","gpa":4.0},{"min":90,"max":92.9,"grade":"A-","gpa":3.7},{"min":87,"max":89.9,"grade":"B+","gpa":3.3},{"min":83,"max":86.9,"grade":"B","gpa":3.0},{"min":70,"max":82.9,"grade":"C","gpa":2.0},{"min":60,"max":69.9,"grade":"D","gpa":1.0},{"min":0,"max":59.9,"grade":"F","gpa":0.0}]'
),
(
    'curr-ib-world-04',
    'IB_CONTINUUM',
    'International Baccalaureate (PYP / MYP / Diploma Programme 1-7 Scale)',
    'Global / IB World Schools',
    '{"type": "semesters", "count": 2, "labels": ["Semester 1", "Semester 2"]}',
    '{"stages": [{"stage": "PYP", "classes": ["PYP 1","PYP 2","PYP 3","PYP 4","PYP 5"]}, {"stage": "MYP", "classes": ["MYP 1","MYP 2","MYP 3","MYP 4","MYP 5"]}, {"stage": "Diploma", "classes": ["DP 1","DP 2"]}]}',
    '{"columns": [{"key": "crit_a", "label": "Criterion A", "max": 25}, {"key": "crit_b", "label": "Criterion B", "max": 25}, {"key": "crit_c", "label": "Criterion C", "max": 25}, {"key": "crit_d", "label": "Criterion D", "max": 25}], "total": 100}',
    '[{"min":85,"max":100,"grade":"7","remark":"Excellent"},{"min":72,"max":84.9,"grade":"6","remark":"Very Good"},{"min":60,"max":71.9,"grade":"5","remark":"Good"},{"min":48,"max":59.9,"grade":"4","remark":"Satisfactory"},{"min":36,"max":47.9,"grade":"3","remark":"Mediocre"},{"min":24,"max":35.9,"grade":"2","remark":"Poor"},{"min":0,"max":23.9,"grade":"1","remark":"Very Poor"}]'
);

INSERT INTO subscription_plans (slug, name, tagline, price_termly, currency, max_students, allowed_modules_json, highlights_json, sort_order) VALUES
(
    'starter',
    'Starter',
    'Essential offline academic and directory operations for growing schools.',
    0.00,
    'NGN',
    250,
    '["core_directory", "core_academics", "custom_smtp_mailer"]',
    '["Up to 250 active students", "Offline PWA & Shared Terminal PINs", "Global Curriculum & Assessment Grid", "Custom School Website & Letterhead Branding"]',
    1
),
(
    'growth',
    'Growth',
    'Complete academic, bursary ledger, and online fee collection suite.',
    75000.00,
    'NGN',
    1000,
    '["core_directory", "core_academics", "custom_smtp_mailer", "bursary_ledger", "paystack_gateway"]',
    '["Up to 1,000 active students", "Append-Only Bursary & Fee Ledger", "Offline Receipt Minting", "Paystack Split-Subaccount Integration"]',
    2
),
(
    'enterprise',
    'Enterprise',
    'Unlimited capacity with automated direct debit mandates and priority support.',
    180000.00,
    'NGN',
    NULL,
    '["core_directory", "core_academics", "custom_smtp_mailer", "bursary_ledger", "paystack_gateway", "mono_direct_debit"]',
    '["Unlimited students & staff terminals", "All Growth modules included", "Mono Direct Debit Tuition Mandates", "Custom Domain & Dedicated Onboarding"]',
    3
)
ON DUPLICATE KEY UPDATE
    name = VALUES(name),
    tagline = VALUES(tagline),
    price_termly = VALUES(price_termly),
    max_students = VALUES(max_students),
    allowed_modules_json = VALUES(allowed_modules_json),
    highlights_json = VALUES(highlights_json),
    sort_order = VALUES(sort_order);

INSERT INTO marketplace_modules (slug, name, category, description, is_core_mandatory, min_plan_slug, config_fields_schema) VALUES
('core_directory', 'Student & Staff Directory', 'core', 'Core student bio-data, class arms, and shared terminal staff profiles.', 1, 'starter', '[]'),
('core_academics', 'Curriculum & Continuous Assessment Engine', 'academics', 'Dynamic gradebooks, attendance roll-call, and report card engine.', 1, 'starter', '[{"key":"allow_teacher_override","label":"Allow Teacher Assessment Override","type":"boolean","secret":false}]'),
('bursary_ledger', 'Bursary, Fee Invoicing & Budget Allocator', 'finance', 'Append-only fee ledgers, offline receipt minting, and departmental budget tracking.', 0, 'growth', '[{"key":"currency","label":"Currency Code (e.g. NGN, USD, GBP)","type":"text","secret":false},{"key":"receipt_prefix","label":"Receipt Prefix (e.g. RCT)","type":"text","secret":false}]'),
('paystack_gateway', 'Paystack Collections & Split Subaccounts', 'integrations', 'Accept online fee payments and split settlements directly to the school bank account.', 0, 'growth', '[{"key":"public_key","label":"Paystack Public Key","type":"text","secret":false},{"key":"secret_key","label":"Paystack Secret Key","type":"password","secret":true},{"key":"subaccount_code","label":"Split Subaccount Code (Optional)","type":"text","secret":false},{"key":"webhook_secret","label":"Webhook Secret (Optional)","type":"password","secret":true}]'),
('mono_direct_debit', 'Mono Direct Debit & Tuition Mandates', 'integrations', 'Automated installment fee recovery and account lookup via Mono API.', 0, 'enterprise', '[{"key":"mono_public_key","label":"Mono Public Key","type":"text","secret":false},{"key":"mono_secret_key","label":"Mono Secret Key","type":"password","secret":true}]'),
('custom_smtp_mailer', 'Custom School SMTP & Transactional Dispatch', 'communications', 'Send fee receipts and report cards from the school domain.', 0, 'starter', '[{"key":"smtp_host","label":"SMTP Host","type":"text","secret":false},{"key":"smtp_port","label":"SMTP Port","type":"number","secret":false},{"key":"smtp_user","label":"SMTP Username","type":"text","secret":false},{"key":"smtp_pass","label":"SMTP Password","type":"password","secret":true}]')
ON DUPLICATE KEY UPDATE
    name = VALUES(name),
    description = VALUES(description),
    min_plan_slug = VALUES(min_plan_slug),
    config_fields_schema = VALUES(config_fields_schema);
