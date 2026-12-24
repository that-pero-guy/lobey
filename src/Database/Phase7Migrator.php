<?php
declare(strict_types=1);

namespace Lobey\Database;

use PDO;
use Throwable;

/**
 * Idempotent Phase 7 auto-migrator.
 * Automatically provisions report_card_remarks, cbt_exams, cbt_attempts,
 * auth_rate_limits, payment_webhook_events, and the cbt_exams App Store entry.
 */
class Phase7Migrator {
    private static bool $attempted = false;

    public static function ensure(PDO $pdo): bool {
        if (self::$attempted || MigrationStampCache::isFresh($pdo, self::class, __FILE__)) {
            self::$attempted = true;
            return true;
        }
        self::$attempted = true;

        @set_time_limit(300);

        try {
            $pdo->exec("
                CREATE TABLE IF NOT EXISTS report_card_remarks (
                    id CHAR(36) PRIMARY KEY,
                    tenant_id CHAR(36) NOT NULL,
                    student_id CHAR(36) NOT NULL,
                    class_arm_id CHAR(36) NOT NULL,
                    academic_year VARCHAR(20) NOT NULL,
                    term_label VARCHAR(40) NOT NULL,
                    teacher_remark TEXT DEFAULT NULL,
                    principal_remark TEXT DEFAULT NULL,
                    updated_by CHAR(36) DEFAULT NULL,
                    updated_at BIGINT UNSIGNED NOT NULL,
                    is_deleted TINYINT(1) DEFAULT 0,
                    UNIQUE KEY uq_rc_remark (tenant_id, student_id, academic_year, term_label),
                    INDEX idx_rc_tenant_sync (tenant_id, updated_at),
                    CONSTRAINT fk_rc_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            ");

            $pdo->exec("
                CREATE TABLE IF NOT EXISTS cbt_exams (
                    id CHAR(36) PRIMARY KEY,
                    tenant_id CHAR(36) NOT NULL,
                    title VARCHAR(180) NOT NULL,
                    class_arm_id CHAR(36) NOT NULL,
                    subject_id CHAR(36) NOT NULL,
                    academic_year VARCHAR(20) NOT NULL,
                    term_label VARCHAR(40) NOT NULL,
                    assessment_column_key VARCHAR(32) NOT NULL DEFAULT 'exam',
                    max_gradebook_score DECIMAL(6,2) NOT NULL DEFAULT 60.00,
                    duration_minutes INT UNSIGNED NOT NULL DEFAULT 30,
                    randomize_questions TINYINT(1) NOT NULL DEFAULT 1,
                    status ENUM('draft', 'published', 'closed') NOT NULL DEFAULT 'draft',
                    questions_json LONGTEXT NOT NULL,
                    created_by CHAR(36) DEFAULT NULL,
                    updated_at BIGINT UNSIGNED NOT NULL,
                    is_deleted TINYINT(1) DEFAULT 0,
                    INDEX idx_cbt_exam_sync (tenant_id, updated_at),
                    CONSTRAINT fk_cbt_exam_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            ");

            $pdo->exec("
                CREATE TABLE IF NOT EXISTS cbt_attempts (
                    id CHAR(36) PRIMARY KEY,
                    tenant_id CHAR(36) NOT NULL,
                    exam_id CHAR(36) NOT NULL,
                    student_id CHAR(36) NOT NULL,
                    answers_json LONGTEXT NOT NULL,
                    objective_score DECIMAL(6,2) NOT NULL DEFAULT 0.00,
                    manual_score DECIMAL(6,2) NOT NULL DEFAULT 0.00,
                    max_score DECIMAL(6,2) NOT NULL DEFAULT 100.00,
                    scaled_score DECIMAL(6,2) NOT NULL DEFAULT 0.00,
                    started_at_ms BIGINT UNSIGNED NOT NULL,
                    submitted_at_ms BIGINT UNSIGNED DEFAULT NULL,
                    status ENUM('in_progress', 'submitted', 'synced_to_gradebook') NOT NULL DEFAULT 'in_progress',
                    updated_at BIGINT UNSIGNED NOT NULL,
                    is_deleted TINYINT(1) DEFAULT 0,
                    UNIQUE KEY uq_cbt_attempt (tenant_id, exam_id, student_id),
                    INDEX idx_cbt_attempt_sync (tenant_id, updated_at),
                    CONSTRAINT fk_cbt_attempt_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            ");

            $pdo->exec("
                CREATE TABLE IF NOT EXISTS auth_rate_limits (
                    key_hash CHAR(64) PRIMARY KEY,
                    scope VARCHAR(32) NOT NULL,
                    attempts INT UNSIGNED NOT NULL DEFAULT 0,
                    window_start_ms BIGINT UNSIGNED NOT NULL,
                    locked_until_ms BIGINT UNSIGNED NOT NULL DEFAULT 0,
                    updated_at_ms BIGINT UNSIGNED NOT NULL
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            ");

            $pdo->exec("
                CREATE TABLE IF NOT EXISTS payment_webhook_events (
                    id CHAR(36) PRIMARY KEY,
                    tenant_id CHAR(36) DEFAULT NULL,
                    provider VARCHAR(32) NOT NULL,
                    event_type VARCHAR(80) NOT NULL,
                    reference VARCHAR(120) DEFAULT NULL,
                    signature_valid TINYINT(1) NOT NULL DEFAULT 0,
                    payload_json LONGTEXT NOT NULL,
                    processed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    INDEX idx_wh_ref (provider, reference),
                    INDEX idx_wh_tenant (tenant_id, processed_at)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            ");

            // Ensure cbt_exams module exists in marketplace_modules
            $pdo->exec("
                INSERT INTO marketplace_modules (
                    slug, name, category, icon_class, developer_name, short_tagline, long_description,
                    features_json, screenshots_json, offline_capable, description, is_core_mandatory, min_plan_slug
                ) VALUES (
                    'cbt_exams',
                    'CBT & Offline Exams',
                    'academics',
                    'fa-solid fa-laptop-code',
                    'Lobey Academics',
                    'Offline-resilient computer-based exams with timers, randomized banks, and instant grading.',
                    'Run timed multiple-choice, true/false, and short-answer assessments across school computer labs even when internet drops mid-exam. Papers cache locally in IndexedDB, survive page reloads, auto-grade objective responses, and push scaled scores straight into the main gradebook.',
                    '[\"Encrypted local exam paper caching in Dexie.js\",\"Randomized question order and crash-safe countdown timer\",\"Instant objective grading for MCQ and True/False items\",\"One-click score sync directly into Assessments gradebook\"]',
                    '[{\"title\":\"Question Bank Studio\",\"caption\":\"Build timed CBT exams mapped to any CA or Exam column\"},{\"title\":\"Offline Exam Runner\",\"caption\":\"Zero-lag test taking that survives refreshes and outages\"}]',
                    1,
                    'Offline-first Computer-Based Testing (CBT) & exam runner for computer labs.',
                    0,
                    'starter'
                ) ON DUPLICATE KEY UPDATE
                    name = VALUES(name),
                    icon_class = VALUES(icon_class),
                    short_tagline = VALUES(short_tagline),
                    long_description = VALUES(long_description),
                    features_json = VALUES(features_json),
                    screenshots_json = VALUES(screenshots_json),
                    offline_capable = VALUES(offline_capable),
                    min_plan_slug = VALUES(min_plan_slug)
            ");

            // Ensure cbt_exams is allowed on all plans (compatible with MariaDB & MySQL 8)
            $plans = $pdo->query("SELECT slug, allowed_modules_json FROM subscription_plans")->fetchAll(PDO::FETCH_ASSOC);
            $updPlan = $pdo->prepare("UPDATE subscription_plans SET allowed_modules_json = :mods WHERE slug = :slug");
            foreach ($plans as $plan) {
                $mods = json_decode((string)$plan['allowed_modules_json'], true);
                if (!is_array($mods)) {
                    $mods = [];
                }
                if (!in_array('cbt_exams', $mods, true)) {
                    $mods[] = 'cbt_exams';
                    $updPlan->execute([
                        ':mods' => json_encode(array_values($mods), JSON_UNESCAPED_SLASHES),
                        ':slug' => $plan['slug'],
                    ]);
                }
            }

            MigrationStampCache::markFresh($pdo, self::class, __FILE__);
            return true;
        } catch (Throwable) {
            return false;
        }
    }
}
