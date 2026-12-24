<?php
declare(strict_types=1);

namespace Lobey\Database;

use PDO;
use Throwable;

/**
 * Idempotent, MySQL 8 + MariaDB compatible Phase 5 schema migrator.
 * Automatically provisions subscription_plans, tenant plan/branding/website columns,
 * and marketplace module tier gating if phase5_schema.sql has not been manually imported yet.
 */
class Phase5Migrator {
    private static bool $attempted = false;

    public static function ensure(PDO $pdo): bool {
        if (self::$attempted || MigrationStampCache::isFresh($pdo, self::class, __FILE__)) {
            self::$attempted = true;
            return true;
        }
        self::$attempted = true;

        try {
            // 1. Create subscription_plans table if missing
            $pdo->exec("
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
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            ");

            // 2. Seed default subscription plans idempotently
            $pdo->exec("
                INSERT INTO subscription_plans (slug, name, tagline, price_termly, currency, max_students, allowed_modules_json, highlights_json, sort_order) VALUES
                (
                    'starter',
                    'Starter',
                    'Essential offline academic and directory operations for growing schools.',
                    0.00,
                    'NGN',
                    250,
                    '[\"core_directory\", \"core_academics\", \"custom_smtp_mailer\"]',
                    '[\"Up to 250 active students\", \"Offline PWA & Shared Terminal PINs\", \"Global Curriculum & Assessment Grid\", \"Custom School Website & Letterhead Branding\"]',
                    1
                ),
                (
                    'growth',
                    'Growth',
                    'Complete academic, bursary ledger, and online fee collection suite.',
                    75000.00,
                    'NGN',
                    1000,
                    '[\"core_directory\", \"core_academics\", \"custom_smtp_mailer\", \"bursary_ledger\", \"paystack_gateway\"]',
                    '[\"Up to 1,000 active students\", \"Append-Only Bursary & Fee Ledger\", \"Offline Receipt Minting\", \"Paystack Split-Subaccount Integration\"]',
                    2
                ),
                (
                    'enterprise',
                    'Enterprise',
                    'Unlimited capacity with automated direct debit mandates and priority support.',
                    180000.00,
                    'NGN',
                    NULL,
                    '[\"core_directory\", \"core_academics\", \"custom_smtp_mailer\", \"bursary_ledger\", \"paystack_gateway\", \"mono_direct_debit\"]',
                    '[\"Unlimited students & staff terminals\", \"All Growth modules included\", \"Mono Direct Debit Tuition Mandates\", \"Custom Domain & Dedicated Onboarding\"]',
                    3
                )
                ON DUPLICATE KEY UPDATE
                    name = VALUES(name),
                    tagline = VALUES(tagline),
                    price_termly = VALUES(price_termly),
                    max_students = VALUES(max_students),
                    allowed_modules_json = VALUES(allowed_modules_json),
                    highlights_json = VALUES(highlights_json),
                    sort_order = VALUES(sort_order)
            ");

            // 3. Extend tenants table with Phase 5 columns if missing
            $tenantCols = $pdo->query("SHOW COLUMNS FROM tenants")->fetchAll(PDO::FETCH_COLUMN);
            if (!in_array('plan_slug', $tenantCols, true)) {
                $pdo->exec("ALTER TABLE tenants ADD COLUMN plan_slug VARCHAR(32) NOT NULL DEFAULT 'starter' AFTER curriculum_preset_id");
            }
            if (!in_array('plan_updated_at', $tenantCols, true)) {
                $pdo->exec("ALTER TABLE tenants ADD COLUMN plan_updated_at TIMESTAMP NULL DEFAULT NULL AFTER plan_slug");
            }
            if (!in_array('document_branding_json', $tenantCols, true)) {
                $pdo->exec("ALTER TABLE tenants ADD COLUMN document_branding_json JSON DEFAULT NULL AFTER theme_config");
            }
            if (!in_array('website_config_json', $tenantCols, true)) {
                $pdo->exec("ALTER TABLE tenants ADD COLUMN website_config_json JSON DEFAULT NULL AFTER document_branding_json");
            }

            // 4. Add min_plan_slug & Phase 6 App Store metadata columns to marketplace_modules if missing
            $modCols = $pdo->query("SHOW COLUMNS FROM marketplace_modules")->fetchAll(PDO::FETCH_COLUMN);
            if (!in_array('min_plan_slug', $modCols, true)) {
                $pdo->exec("ALTER TABLE marketplace_modules ADD COLUMN min_plan_slug VARCHAR(32) NOT NULL DEFAULT 'starter' AFTER is_core_mandatory");
                $pdo->exec("UPDATE marketplace_modules SET min_plan_slug = 'starter' WHERE slug IN ('core_directory', 'core_academics', 'custom_smtp_mailer')");
                $pdo->exec("UPDATE marketplace_modules SET min_plan_slug = 'growth' WHERE slug IN ('bursary_ledger', 'paystack_gateway')");
                $pdo->exec("UPDATE marketplace_modules SET min_plan_slug = 'enterprise' WHERE slug IN ('mono_direct_debit')");
            }
            if (!in_array('icon_class', $modCols, true)) {
                $pdo->exec("ALTER TABLE marketplace_modules ADD COLUMN icon_class VARCHAR(64) NOT NULL DEFAULT 'fa-solid fa-cube' AFTER category");
            }
            if (!in_array('developer_name', $modCols, true)) {
                $pdo->exec("ALTER TABLE marketplace_modules ADD COLUMN developer_name VARCHAR(80) NOT NULL DEFAULT 'Lobey Core' AFTER icon_class");
            }
            if (!in_array('short_tagline', $modCols, true)) {
                $pdo->exec("ALTER TABLE marketplace_modules ADD COLUMN short_tagline VARCHAR(180) NOT NULL DEFAULT '' AFTER developer_name");
            }
            if (!in_array('long_description', $modCols, true)) {
                $pdo->exec("ALTER TABLE marketplace_modules ADD COLUMN long_description TEXT DEFAULT NULL AFTER short_tagline");
            }
            if (!in_array('features_json', $modCols, true)) {
                $pdo->exec("ALTER TABLE marketplace_modules ADD COLUMN features_json JSON DEFAULT NULL AFTER long_description");
            }
            if (!in_array('screenshots_json', $modCols, true)) {
                $pdo->exec("ALTER TABLE marketplace_modules ADD COLUMN screenshots_json JSON DEFAULT NULL AFTER features_json");
            }
            if (!in_array('offline_capable', $modCols, true)) {
                $pdo->exec("ALTER TABLE marketplace_modules ADD COLUMN offline_capable TINYINT(1) NOT NULL DEFAULT 1 AFTER screenshots_json");
            }
            $pdo->exec("
                UPDATE marketplace_modules
                SET config_fields_schema = '[{\"key\":\"allow_teacher_override\",\"label\":\"Allow Teacher Assessment Override\",\"type\":\"boolean\",\"secret\":false}]'
                WHERE slug = 'core_academics'
            ");

            // 5. Add fk_tenant_plan constraint if missing
            $fkCheck = $pdo->query("
                SELECT CONSTRAINT_NAME
                FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS
                WHERE TABLE_SCHEMA = DATABASE()
                  AND TABLE_NAME = 'tenants'
                  AND CONSTRAINT_NAME = 'fk_tenant_plan'
            ")->fetchColumn();
            if (!$fkCheck) {
                $pdo->exec("ALTER TABLE tenants ADD CONSTRAINT fk_tenant_plan FOREIGN KEY (plan_slug) REFERENCES subscription_plans(slug)");
            }

            MigrationStampCache::markFresh($pdo, self::class, __FILE__);
            return true;
        } catch (Throwable) {
            return false;
        }
    }
}
