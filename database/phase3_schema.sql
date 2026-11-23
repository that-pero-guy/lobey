USE lobey_os;

-- 1. Class Arms (e.g., level_name='JSS 1', arm_label='Gold' -> 'JSS 1 Gold')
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
) ENGINE=InnoDB;

-- 2. School Subjects Catalog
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
) ENGINE=InnoDB;

-- 3. Student Directory & Admissions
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
) ENGINE=InnoDB;

-- 4. Dynamic Curriculum Continuous Assessments & Exam Scores
CREATE TABLE IF NOT EXISTS assessments (
    id CHAR(36) PRIMARY KEY,
    tenant_id CHAR(36) NOT NULL,
    student_id CHAR(36) NOT NULL,
    class_arm_id CHAR(36) NOT NULL,
    subject_id CHAR(36) NOT NULL,
    academic_year VARCHAR(20) NOT NULL,
    term_label VARCHAR(40) NOT NULL,
    scores_json JSON NOT NULL,                  -- Dynamic keys from curriculum_presets.assessment_schema (e.g. {"ca1":18,"ca2":17,"exam":54})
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
) ENGINE=InnoDB;

-- 5. Daily Student Attendance Logs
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
) ENGINE=InnoDB;