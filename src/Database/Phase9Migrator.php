<?php
declare(strict_types=1);

namespace Lobey\Database;

use PDO;
use Throwable;

/**
 * Idempotent Phase 9 auto-migrator.
 * Provisions:
 *  - marketplace_modules.dependencies_json column
 *  - result_checker_pins table
 *  - Portal & Result Checker marketplace apps:
 *      teacher_portal, student_portal, parent_portal, result_pin_checker
 *  - Module dependency declarations:
 *      cbt_exams          -> requires_all: [student_portal]
 *      paystack_gateway   -> requires_all: [bursary_ledger], requires_any: [parent_portal, student_portal]
 *      mono_direct_debit  -> requires_all: [bursary_ledger], requires_any: [parent_portal, student_portal]
 *      teacher_portal     -> requires_all: [core_academics]
 *      student_portal     -> requires_all: [core_academics]
 *      parent_portal      -> requires_all: [core_directory]
 *      result_pin_checker -> requires_all: [core_academics]
 */
class Phase9Migrator {
    private static bool $attempted = false;

    public static function ensure(PDO $pdo): bool {
        if (self::$attempted || MigrationStampCache::isFresh($pdo, self::class, __FILE__)) {
            self::$attempted = true;
            return true;
        }
        self::$attempted = true;

        @set_time_limit(300);

        try {
            // 1. Add dependencies_json column to marketplace_modules safely
            $colStmt = $pdo->prepare("
                SELECT COUNT(*)
                FROM information_schema.COLUMNS
                WHERE TABLE_SCHEMA = DATABASE()
                  AND TABLE_NAME = 'marketplace_modules'
                  AND COLUMN_NAME = 'dependencies_json'
            ");
            $colStmt->execute();
            if ((int)$colStmt->fetchColumn() === 0) {
                $pdo->exec("ALTER TABLE marketplace_modules ADD COLUMN dependencies_json LONGTEXT DEFAULT NULL");
            }

            // 1b. Widen marketplace_modules.category from ENUM to VARCHAR(40) so 'portals' & future categories store cleanly
            $catTypeStmt = $pdo->prepare("
                SELECT DATA_TYPE
                FROM information_schema.COLUMNS
                WHERE TABLE_SCHEMA = DATABASE()
                  AND TABLE_NAME = 'marketplace_modules'
                  AND COLUMN_NAME = 'category'
                LIMIT 1
            ");
            $catTypeStmt->execute();
            if (strtolower((string)$catTypeStmt->fetchColumn()) === 'enum') {
                $pdo->exec("ALTER TABLE marketplace_modules MODIFY COLUMN category VARCHAR(40) NOT NULL DEFAULT 'core'");
            }

            // 2. Create result_checker_pins table
            $pdo->exec("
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
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            ");

            // 3. Seed new Portal & Result Checker apps into marketplace_modules
            $newApps = [
                [
                    'slug'            => 'teacher_portal',
                    'name'            => 'Teacher Portal & Dashboard',
                    'category'        => 'portals',
                    'icon_class'      => 'fa-solid fa-chalkboard-user',
                    'developer_name'  => 'Lobey Portals',
                    'short_tagline'   => 'Dedicated teacher workspace for assigned classes, daily roll-call, and grade entry.',
                    'long_description'=> 'Give form teachers and subject teachers a clean, focused daily dashboard scoped strictly to their assigned class arms and subjects-with instant shortcuts to attendance, continuous assessment grids, CBT banks, and report card remarks.',
                    'features_json'   => json_encode([
                        'Class-scoped and subject-scoped teacher dashboard',
                        'One-tap daily attendance and continuous assessment shortcuts',
                        'Live grading completion tracker per assigned subject',
                        'Works 100% offline with shared staffroom terminal PIN switching',
                    ], JSON_UNESCAPED_SLASHES),
                    'screenshots_json'=> json_encode([
                        ['title' => 'Teacher Home', 'caption' => 'Assigned classes, subjects, and grading progress at a glance'],
                    ], JSON_UNESCAPED_SLASHES),
                    'offline_capable' => 1,
                    'description'     => 'Dedicated Teacher Portal & Dashboard scoped to assigned classes and subjects.',
                    'is_core_mandatory'=> 0,
                    'min_plan_slug'   => 'starter',
                    'config_fields_schema' => json_encode([
                        ['key' => 'allow_remark_editing', 'label' => 'Allow Teachers to Submit Report Card Remarks', 'type' => 'boolean', 'secret' => false],
                        ['key' => 'portal_notice', 'label' => 'Staffroom Announcement Banner', 'type' => 'text', 'secret' => false],
                    ], JSON_UNESCAPED_SLASHES),
                    'dependencies_json' => json_encode(['requires_all' => ['core_academics']], JSON_UNESCAPED_SLASHES),
                ],
                [
                    'slug'            => 'student_portal',
                    'name'            => 'Student Dashboard & Portal',
                    'category'        => 'portals',
                    'icon_class'      => 'fa-solid fa-user-graduate',
                    'developer_name'  => 'Lobey Portals',
                    'short_tagline'   => 'Student self-service dashboard for grades, attendance, fees, and toggleable CBT access.',
                    'long_description'=> 'Empower students with a clean read-only dashboard to view termly grades, attendance logs, printable report cards, and fee invoices. Administrators can activate or deactivate the integrated CBT Exam Portal inside the Student Portal at any moment.',
                    'features_json'   => json_encode([
                        'Student self-service login using Admission Number or email',
                        'Live Activate / Deactivate switch for Student CBT Exam Portal',
                        'Termly report card viewer and attendance summary',
                        'Required prerequisite for CBT & Offline Exams (and Paystack student checkout)',
                    ], JSON_UNESCAPED_SLASHES),
                    'screenshots_json'=> json_encode([
                        ['title' => 'Student Dashboard', 'caption' => 'Grades, attendance, fees, and live CBT exam access'],
                    ], JSON_UNESCAPED_SLASHES),
                    'offline_capable' => 1,
                    'description'     => 'Student Dashboard & Portal with live CBT portal activation controls.',
                    'is_core_mandatory'=> 0,
                    'min_plan_slug'   => 'starter',
                    'config_fields_schema' => json_encode([
                        ['key' => 'cbt_portal_enabled', 'label' => 'Activate CBT Portal Inside Student Portal', 'type' => 'boolean', 'secret' => false],
                        ['key' => 'allow_report_download', 'label' => 'Allow Students to Print Report Cards', 'type' => 'boolean', 'secret' => false],
                        ['key' => 'show_class_rank', 'label' => 'Display Class Position to Students', 'type' => 'boolean', 'secret' => false],
                        ['key' => 'portal_welcome_note', 'label' => 'Student Portal Welcome Message', 'type' => 'text', 'secret' => false],
                    ], JSON_UNESCAPED_SLASHES),
                    'dependencies_json' => json_encode(['requires_all' => ['core_academics']], JSON_UNESCAPED_SLASHES),
                ],
                [
                    'slug'            => 'parent_portal',
                    'name'            => 'Parent Portal & Guardian Dashboard',
                    'category'        => 'portals',
                    'icon_class'      => 'fa-solid fa-people-roof',
                    'developer_name'  => 'Lobey Portals',
                    'short_tagline'   => 'Multi-child guardian dashboard for report cards, attendance tracking, and online fee payments.',
                    'long_description'=> 'Connect parents and guardians directly to their linked children across class arms. Monitor daily attendance, inspect termly report cards, review append-only fee ledgers, and settle tuition online via Paystack.',
                    'features_json'   => json_encode([
                        'Single guardian account linked to multiple siblings seamlessly',
                        'Real-time fee ledger, payment receipts, and online checkout support',
                        'Instant attendance visibility and printable term report cards',
                        'Satisfies portal prerequisite for Paystack Collections & Mono Direct Debit',
                    ], JSON_UNESCAPED_SLASHES),
                    'screenshots_json'=> json_encode([
                        ['title' => 'Guardian Dashboard', 'caption' => 'Switch between linked children for academics and fee receipts'],
                    ], JSON_UNESCAPED_SLASHES),
                    'offline_capable' => 1,
                    'description'     => 'Parent Portal & Guardian Dashboard supporting multi-child linking and fee checkout.',
                    'is_core_mandatory'=> 0,
                    'min_plan_slug'   => 'starter',
                    'config_fields_schema' => json_encode([
                        ['key' => 'allow_online_fee_payment', 'label' => 'Allow Online Fee Payments in Parent Portal', 'type' => 'boolean', 'secret' => false],
                        ['key' => 'show_attendance_alerts', 'label' => 'Display Daily Attendance Logs to Parents', 'type' => 'boolean', 'secret' => false],
                        ['key' => 'guardian_welcome_note', 'label' => 'Parent Portal Notice / Announcement', 'type' => 'text', 'secret' => false],
                    ], JSON_UNESCAPED_SLASHES),
                    'dependencies_json' => json_encode(['requires_all' => ['core_directory']], JSON_UNESCAPED_SLASHES),
                ],
                [
                    'slug'            => 'result_pin_checker',
                    'name'            => 'Result PIN Checker',
                    'category'        => 'portals',
                    'icon_class'      => 'fa-solid fa-ticket',
                    'developer_name'  => 'Lobey Academics',
                    'short_tagline'   => 'Scratch-card style Result PIN generator, usage-capped verifier, and instant report card lookup.',
                    'long_description'=> 'Mint batch termly Result Checker PINs with serial numbers and configurable usage limits (e.g., 5 checks per card). Students and parents enter Admission No., Session/Term, and their unique Result PIN to unlock and print verified report cards.',
                    'features_json'   => json_encode([
                        'Batch generate scratch-card Result PINs with unique serial numbers',
                        'Automatic first-use binding to student admission number with usage cap',
                        'Printable A4 scratch-card sheet for school bursary distribution',
                        'Instant PIN revocation and audit tracking',
                    ], JSON_UNESCAPED_SLASHES),
                    'screenshots_json'=> json_encode([
                        ['title' => 'Result PIN Verifier', 'caption' => 'Secure Admission No. + Term + PIN lookup with instant A4 print'],
                    ], JSON_UNESCAPED_SLASHES),
                    'offline_capable' => 0,
                    'description'     => 'Scratch-card style Result PIN generator and termly report card verification portal.',
                    'is_core_mandatory'=> 0,
                    'min_plan_slug'   => 'starter',
                    'config_fields_schema' => json_encode([
                        ['key' => 'pin_prefix', 'label' => 'PIN Code Prefix (e.g. PIN)', 'type' => 'text', 'secret' => false],
                        ['key' => 'default_max_uses', 'label' => 'Default Max Checks Per PIN', 'type' => 'number', 'secret' => false],
                        ['key' => 'require_pin_in_student_portal', 'label' => 'Require PIN to Unlock Results in Student Portal', 'type' => 'boolean', 'secret' => false],
                    ], JSON_UNESCAPED_SLASHES),
                    'dependencies_json' => json_encode(['requires_all' => ['core_academics']], JSON_UNESCAPED_SLASHES),
                ],
            ];

            $ins = $pdo->prepare("
                INSERT INTO marketplace_modules (
                    slug, name, category, icon_class, developer_name, short_tagline, long_description,
                    features_json, screenshots_json, offline_capable, description, is_core_mandatory,
                    min_plan_slug, config_fields_schema, dependencies_json
                ) VALUES (
                    :slug, :name, :cat, :icon, :dev, :tag, :longd,
                    :feat, :shots, :off, :desc, :core,
                    :minp, :cfg, :deps
                ) ON DUPLICATE KEY UPDATE
                    name = VALUES(name),
                    category = VALUES(category),
                    icon_class = VALUES(icon_class),
                    developer_name = VALUES(developer_name),
                    short_tagline = VALUES(short_tagline),
                    long_description = VALUES(long_description),
                    features_json = VALUES(features_json),
                    screenshots_json = VALUES(screenshots_json),
                    offline_capable = VALUES(offline_capable),
                    min_plan_slug = VALUES(min_plan_slug),
                    config_fields_schema = VALUES(config_fields_schema),
                    dependencies_json = VALUES(dependencies_json)
            ");

            foreach ($newApps as $app) {
                $ins->execute([
                    ':slug'  => $app['slug'],
                    ':name'  => $app['name'],
                    ':cat'   => $app['category'],
                    ':icon'  => $app['icon_class'],
                    ':dev'   => $app['developer_name'],
                    ':tag'   => $app['short_tagline'],
                    ':longd' => $app['long_description'],
                    ':feat'  => $app['features_json'],
                    ':shots' => $app['screenshots_json'],
                    ':off'   => $app['offline_capable'],
                    ':desc'  => $app['description'],
                    ':core'  => $app['is_core_mandatory'],
                    ':minp'  => $app['min_plan_slug'],
                    ':cfg'   => $app['config_fields_schema'],
                    ':deps'  => $app['dependencies_json'],
                ]);
            }

            // 4. Attach dependency graphs onto existing apps
            $depUpdates = [
                'cbt_exams'         => ['requires_all' => ['student_portal']],
                'paystack_gateway'  => ['requires_all' => ['bursary_ledger'], 'requires_any' => ['parent_portal', 'student_portal']],
                'mono_direct_debit' => ['requires_all' => ['bursary_ledger'], 'requires_any' => ['parent_portal', 'student_portal']],
            ];
            $depStmt = $pdo->prepare("UPDATE marketplace_modules SET dependencies_json = :deps WHERE slug = :slug");
            foreach ($depUpdates as $slug => $deps) {
                $depStmt->execute([
                    ':deps' => json_encode($deps, JSON_UNESCAPED_SLASHES),
                    ':slug' => $slug,
                ]);
            }

            // 5. Ensure all 4 new starter-tier apps are included in all subscription plans
            $starterPortalSlugs = ['teacher_portal', 'student_portal', 'parent_portal', 'result_pin_checker'];
            $plans = $pdo->query("SELECT slug, allowed_modules_json FROM subscription_plans")->fetchAll(PDO::FETCH_ASSOC);
            $updPlan = $pdo->prepare("UPDATE subscription_plans SET allowed_modules_json = :mods WHERE slug = :slug");
            foreach ($plans as $plan) {
                $mods = json_decode((string)$plan['allowed_modules_json'], true);
                if (!is_array($mods)) $mods = [];
                $changed = false;
                foreach ($starterPortalSlugs as $ps) {
                    if (!in_array($ps, $mods, true)) {
                        $mods[] = $ps;
                        $changed = true;
                    }
                }
                if ($changed) {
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
