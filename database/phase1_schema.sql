CREATE DATABASE IF NOT EXISTS lobey_os CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE lobey_os;

-- 1. Global Curriculum Presets (Nigerian 6-3-3-4, British IGCSE, US K-12, IB, WAEC, etc.)
CREATE TABLE IF NOT EXISTS curriculum_presets (
    id VARCHAR(36) PRIMARY KEY,
    code VARCHAR(32) NOT NULL UNIQUE,           -- e.g., 'NG_NERDC', 'UK_IGCSE', 'US_K12', 'IB_DP'
    name VARCHAR(120) NOT NULL,
    region VARCHAR(64) NOT NULL,
    calendar_structure JSON NOT NULL,           -- Terms/Semesters/Quarters blueprint
    level_hierarchy JSON NOT NULL,              -- Classes/Grades/Years blueprint
    assessment_schema JSON NOT NULL,            -- Default CA/Exam weights (customizable by school)
    grading_scale JSON NOT NULL,                -- A1-F9, A*-U, GPA 4.0, or IB 1-7
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- 2. Tenants (Schools) with Subdomain & Superadmin Verification Gate
CREATE TABLE IF NOT EXISTS tenants (
    id CHAR(36) PRIMARY KEY,
    subdomain VARCHAR(63) NOT NULL UNIQUE,      -- e.g., 'westwood' -> westwood.lobey.app
    custom_domain VARCHAR(150) DEFAULT NULL UNIQUE,
    school_name VARCHAR(180) NOT NULL,
    curriculum_preset_id VARCHAR(36) NOT NULL,
    custom_academic_config JSON DEFAULT NULL,   -- Overrides preset grading/CA weights if customized
    theme_config JSON DEFAULT NULL,             -- Logo, accent color, monochrome/dark preference
    verification_status ENUM('pending_review', 'verified', 'suspended') DEFAULT 'pending_review',
    verified_by_superadmin CHAR(36) DEFAULT NULL,
    verified_at TIMESTAMP NULL DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at BIGINT UNSIGNED NOT NULL,        -- Epoch ms for offline sync
    INDEX idx_subdomain_status (subdomain, verification_status),
    CONSTRAINT fk_tenant_curriculum FOREIGN KEY (curriculum_preset_id) REFERENCES curriculum_presets(id)
) ENGINE=InnoDB;

-- 3. Installable System Modules Catalog (The Marketplace Registry)
CREATE TABLE IF NOT EXISTS marketplace_modules (
    slug VARCHAR(64) PRIMARY KEY,               -- e.g., 'core_academics', 'bursary_ledger', 'paystack_gateway', 'cbt_exams'
    name VARCHAR(100) NOT NULL,
    category ENUM('core', 'finance', 'academics', 'communications', 'operations', 'integrations') NOT NULL,
    description TEXT NOT NULL,
    is_core_mandatory TINYINT(1) DEFAULT 0,     -- 1 = Installed automatically on every tenant
    config_fields_schema JSON DEFAULT NULL,     -- Defines required inputs (e.g., public_key, secret_key, subaccount_code)
    version VARCHAR(16) DEFAULT '1.0.0'
) ENGINE=InnoDB;

-- 4. Tenant Installed Modules & Encrypted Credentials Vault
CREATE TABLE IF NOT EXISTS tenant_modules (
    id CHAR(36) PRIMARY KEY,
    tenant_id CHAR(36) NOT NULL,
    module_slug VARCHAR(64) NOT NULL,
    is_enabled TINYINT(1) DEFAULT 1,
    public_settings JSON DEFAULT NULL,          -- Non-sensitive settings synced to offline PWA
    encrypted_credentials TEXT DEFAULT NULL,    -- AES-256-GCM / Sodium encrypted JSON (API secrets, webhook keys)
    installed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at BIGINT UNSIGNED NOT NULL,
    UNIQUE KEY uq_tenant_module (tenant_id, module_slug),
    CONSTRAINT fk_tm_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
    CONSTRAINT fk_tm_module FOREIGN KEY (module_slug) REFERENCES marketplace_modules(slug) ON DELETE CASCADE
) ENGINE=InnoDB;

-- 5. Users (Supports Both Personal Devices & Shared Administrative Terminals)
CREATE TABLE IF NOT EXISTS users (
    id CHAR(36) PRIMARY KEY,
    tenant_id CHAR(36) NULL,                    -- NULL only for platform-wide Superadmins
    full_name VARCHAR(140) NOT NULL,
    email VARCHAR(150) NOT NULL,
    staff_or_student_code VARCHAR(50) NOT NULL, -- Used for rapid offline login on shared terminals
    password_hash VARCHAR(255) NOT NULL,
    offline_pin_hash VARCHAR(255) DEFAULT NULL, -- SHA-256 salted hash for fast offline terminal switching
    role ENUM('platform_superadmin', 'school_owner', 'principal', 'bursar', 'teacher', 'student', 'parent') NOT NULL,
    permissions_json JSON DEFAULT NULL,
    is_active TINYINT(1) DEFAULT 1,
    updated_at BIGINT UNSIGNED NOT NULL,
    is_deleted TINYINT(1) DEFAULT 0,
    UNIQUE KEY uq_tenant_email (tenant_id, email),
    UNIQUE KEY uq_tenant_code (tenant_id, staff_or_student_code),
    INDEX idx_tenant_sync (tenant_id, updated_at),
    CONSTRAINT fk_users_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- 6. Offline Sync Idempotency Log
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
) ENGINE=InnoDB;

-- ============================================================================
-- SEED DATA: Global Curriculum Presets & Core Marketplace Modules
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

INSERT IGNORE INTO marketplace_modules (slug, name, category, description, is_core_mandatory, config_fields_schema) VALUES
('core_directory', 'Student & Staff Directory', 'core', 'Core student bio-data, class arms, and shared terminal staff profiles.', 1, '[]'),
('core_academics', 'Curriculum & Continuous Assessment Engine', 'academics', 'Dynamic gradebooks, attendance roll-call, and report card engine.', 1, '{"allow_teacher_override": "boolean"}'),
('bursary_ledger', 'Bursary, Fee Invoicing & Budget Allocator', 'finance', 'Append-only fee ledgers, offline receipt minting, and departmental budget tracking.', 0, '{"currency": "string", "receipt_prefix": "string"}'),
('paystack_gateway', 'Paystack Collections & Split Subaccounts', 'integrations', 'Accept online fee payments and split settlements directly to the school bank account.', 0, '[{"key":"public_key","type":"text"},{"key":"secret_key","type":"secret"},{"key":"subaccount_code","type":"text"},{"key":"webhook_secret","type":"secret"}]'),
('mono_direct_debit', 'Mono Direct Debit & Tuition Mandates', 'integrations', 'Automated installment fee recovery and account lookup via Mono API.', 0, '[{"key":"mono_public_key","type":"text"},{"key":"mono_secret_key","type":"secret"}]'),
('custom_smtp_mailer', 'Custom School SMTP & Transactional Dispatch', 'communications', 'Send fee receipts and report cards from the school domain.', 0, '[{"key":"smtp_host","type":"text"},{"key":"smtp_port","type":"number"},{"key":"smtp_user","type":"text"},{"key":"smtp_pass","type":"secret"}]');