<?php
declare(strict_types=1);

namespace Lobey\Database;

use PDO;
use Throwable;

/**
 * Idempotent Phase 8 auto-migrator.
 * Provisions Office Superadmin tables (platform_admins, platform_audit_logs,
 * platform_banners, platform_support_sessions) and School-Level Custom Roles &
 * Data Scoping tables (tenant_roles, staff_academic_scopes, sync_audit_rejections),
 * plus tenants/users column extensions.
 */
class Phase8Migrator {
    private static bool $attempted = false;

    public static function ensure(PDO $pdo): bool {
        if (self::$attempted || MigrationStampCache::isFresh($pdo, self::class, __FILE__)) {
            self::$attempted = true;
            return true;
        }
        self::$attempted = true;

        // Extend max execution time for migrations to prevent fatal timeout on cold starts
        @set_time_limit(300);

        try {
            $pdo->exec("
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
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            ");

            $pdo->exec("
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
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            ");

            $pdo->exec("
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
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            ");

            $pdo->exec("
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
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            ");

            $pdo->exec("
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
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            ");

            $pdo->exec("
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
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            ");

            $pdo->exec("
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
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            ");

            $pdo->exec("
                CREATE TABLE IF NOT EXISTS support_tickets (
                    id CHAR(36) PRIMARY KEY,
                    ticket_no VARCHAR(24) NOT NULL UNIQUE,
                    tenant_id CHAR(36) NOT NULL,
                    created_by_user_id VARCHAR(64) DEFAULT NULL,
                    created_by_name VARCHAR(120) NOT NULL,
                    created_by_email VARCHAR(160) DEFAULT NULL,
                    created_by_role VARCHAR(40) NOT NULL DEFAULT 'staff',
                    category ENUM('technical','billing','sync','academics','bursary','onboarding','security','other') NOT NULL DEFAULT 'technical',
                    priority ENUM('low','normal','high','urgent') NOT NULL DEFAULT 'normal',
                    status ENUM('open','in_progress','waiting_school','resolved','closed') NOT NULL DEFAULT 'open',
                    subject VARCHAR(180) NOT NULL,
                    diagnostics_json LONGTEXT DEFAULT NULL,
                    assigned_admin_id CHAR(36) DEFAULT NULL,
                    assigned_admin_name VARCHAR(120) DEFAULT NULL,
                    unread_for_admin TINYINT(1) NOT NULL DEFAULT 1,
                    unread_for_school TINYINT(1) NOT NULL DEFAULT 0,
                    last_message_at BIGINT UNSIGNED NOT NULL,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    updated_at BIGINT UNSIGNED NOT NULL,
                    INDEX idx_st_tenant_status (tenant_id, status, last_message_at),
                    INDEX idx_st_office_queue (status, priority, last_message_at),
                    INDEX idx_st_unread_admin (unread_for_admin, last_message_at),
                    CONSTRAINT fk_st_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            ");

            $pdo->exec("
                CREATE TABLE IF NOT EXISTS support_messages (
                    id CHAR(36) PRIMARY KEY,
                    ticket_id CHAR(36) NOT NULL,
                    tenant_id CHAR(36) NOT NULL,
                    sender_type ENUM('school','superadmin','system') NOT NULL,
                    sender_id VARCHAR(64) DEFAULT NULL,
                    sender_name VARCHAR(120) NOT NULL,
                    sender_role VARCHAR(60) DEFAULT NULL,
                    body TEXT NOT NULL,
                    is_internal_note TINYINT(1) NOT NULL DEFAULT 0,
                    created_at_ms BIGINT UNSIGNED NOT NULL,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    INDEX idx_sm_ticket (ticket_id, created_at_ms),
                    INDEX idx_sm_tenant (tenant_id, created_at_ms),
                    CONSTRAINT fk_sm_ticket FOREIGN KEY (ticket_id) REFERENCES support_tickets(id) ON DELETE CASCADE
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            ");

            // Idempotent column extensions on tenants, users & tenant_modules
            self::addColumnIfMissing($pdo, 'tenants', 'suspension_reason', 'VARCHAR(255) DEFAULT NULL');
            self::addColumnIfMissing($pdo, 'tenants', 'rejection_reason', 'VARCHAR(255) DEFAULT NULL');
            self::addColumnIfMissing($pdo, 'tenants', 'plan_expires_at', 'DATETIME DEFAULT NULL');
            self::addColumnIfMissing($pdo, 'tenants', 'billing_cycle', "VARCHAR(16) NOT NULL DEFAULT 'termly'");
            self::addColumnIfMissing($pdo, 'users', 'role_id', 'CHAR(36) DEFAULT NULL');
            self::addColumnIfMissing($pdo, 'tenant_modules', 'revoked_reason', 'VARCHAR(64) DEFAULT NULL');
            self::addColumnIfMissing($pdo, 'tenant_modules', 'revoked_at', 'TIMESTAMP NULL DEFAULT NULL');

            // Ensure verification_status ENUM supports 'rejected' and 'on_hold' gracefully
            try {
                $colInfo = $pdo->query("SHOW COLUMNS FROM tenants LIKE 'verification_status'")->fetch(PDO::FETCH_ASSOC);
                $type = strtolower((string)($colInfo['Type'] ?? ''));
                if ($type !== '' && !str_contains($type, 'rejected')) {
                    $pdo->exec("
                        ALTER TABLE tenants
                        MODIFY COLUMN verification_status ENUM('pending_review', 'verified', 'suspended', 'rejected', 'on_hold')
                        NOT NULL DEFAULT 'pending_review'
                    ");
                }
            } catch (Throwable) {
                // Non-fatal if column is already VARCHAR or lacks ALTER privileges
            }

            // Extend subscription_plans with landing-page merchandising & billing controls
            self::addColumnIfMissing($pdo, 'subscription_plans', 'is_featured', 'TINYINT(1) NOT NULL DEFAULT 0');
            self::addColumnIfMissing($pdo, 'subscription_plans', 'badge_label', 'VARCHAR(40) DEFAULT NULL');
            self::addColumnIfMissing($pdo, 'subscription_plans', 'is_public', 'TINYINT(1) NOT NULL DEFAULT 1');
            self::addColumnIfMissing($pdo, 'subscription_plans', 'annual_discount_pct', 'TINYINT UNSIGNED NOT NULL DEFAULT 10');

            // Extend fee_structures & bursary_ledger_entries for termly fee engine, invoices & balance sheets
            self::addColumnIfMissing($pdo, 'fee_structures', 'category', "VARCHAR(40) NOT NULL DEFAULT 'tuition'");
            self::addColumnIfMissing($pdo, 'fee_structures', 'fee_code', 'VARCHAR(32) DEFAULT NULL');
            self::addColumnIfMissing($pdo, 'fee_structures', 'is_mandatory', 'TINYINT(1) NOT NULL DEFAULT 1');
            self::addColumnIfMissing($pdo, 'fee_structures', 'due_date', 'DATE DEFAULT NULL');
            self::addColumnIfMissing($pdo, 'fee_structures', 'late_fee_amount', 'DECIMAL(12,2) NOT NULL DEFAULT 0.00');
            self::addColumnIfMissing($pdo, 'fee_structures', 'discount_pct', 'DECIMAL(5,2) NOT NULL DEFAULT 0.00');
            self::addColumnIfMissing($pdo, 'fee_structures', 'notes', 'VARCHAR(255) DEFAULT NULL');
            self::addColumnIfMissing($pdo, 'bursary_ledger_entries', 'invoice_no', 'VARCHAR(48) DEFAULT NULL');
            self::addColumnIfMissing($pdo, 'bursary_ledger_entries', 'due_date', 'DATE DEFAULT NULL');
            self::addColumnIfMissing($pdo, 'bursary_ledger_entries', 'fee_category', 'VARCHAR(40) DEFAULT NULL');

            try {
                $featCount = (int)$pdo->query("SELECT COUNT(*) FROM subscription_plans WHERE is_featured = 1")->fetchColumn();
                if ($featCount === 0) {
                    $pdo->exec("UPDATE subscription_plans SET is_featured = 1, badge_label = COALESCE(badge_label, 'Most Popular') WHERE slug = 'growth'");
                }
            } catch (Throwable) {
                // Non-fatal if subscription_plans not yet seeded
            }

            // Seed default Office Superadmin account if none exists
            $count = (int)$pdo->query("SELECT COUNT(*) FROM platform_admins")->fetchColumn();
            if ($count === 0) {
                $adminId = sprintf(
                    '%04x%04x-%04x-%04x-%04x-%04x%04x%04x',
                    random_int(0, 0xffff), random_int(0, 0xffff),
                    random_int(0, 0xffff),
                    random_int(0, 0x0fff) | 0x4000,
                    random_int(0, 0x3fff) | 0x8000,
                    random_int(0, 0xffff), random_int(0, 0xffff), random_int(0, 0xffff)
                );
                $stmt = $pdo->prepare("
                    INSERT INTO platform_admins (id, full_name, email, password_hash, office_pin_hash, role, is_active, updated_at)
                    VALUES (:id, :name, :email, :pass, :pin, 'platform_superadmin', 1, :now)
                ");
                $stmt->execute([
                    ':id'    => $adminId,
                    ':name'  => 'Lobey Operations Admin',
                    ':email' => 'admin@lobey.app',
                    ':pass'  => password_hash('LobeyAdmin2026!', PASSWORD_BCRYPT),
                    ':pin'   => hash('sha256', 'platform_office:0000'),
                    ':now'   => (int)round(microtime(true) * 1000),
                ]);
            }

            MigrationStampCache::markFresh($pdo, self::class, __FILE__);
            return true;
        } catch (Throwable) {
            return false;
        }
    }

    private static function addColumnIfMissing(PDO $pdo, string $table, string $column, string $definition): void {
        try {
            $stmt = $pdo->prepare("
                SELECT COUNT(*)
                FROM information_schema.COLUMNS
                WHERE TABLE_SCHEMA = DATABASE()
                  AND TABLE_NAME = :tbl
                  AND COLUMN_NAME = :col
            ");
            $stmt->execute([':tbl' => $table, ':col' => $column]);
            if ((int)$stmt->fetchColumn() === 0) {
                $pdo->exec("ALTER TABLE `{$table}` ADD COLUMN `{$column}` {$definition}");
            }
        } catch (Throwable) {
            // Safe ignore if column already exists or restricted privileges
        }
    }
}
