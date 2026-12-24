<?php
declare(strict_types=1);

namespace Lobey\Database;

use PDO;
use Throwable;

/**
 * Idempotent Phase 14 auto-migrator.
 * Provisions:
 *  - platform_workflow_apps (N8N-style visual app builder canvas definitions)
 *  - platform_workflow_runs (Execution trace history, node results, and audit trails)
 */
class Phase14Migrator {
    private static bool $attempted = false;

    public static function ensure(PDO $pdo): bool {
        if (self::$attempted || MigrationStampCache::isFresh($pdo, self::class, __FILE__)) {
            self::$attempted = true;
            return true;
        }
        self::$attempted = true;

        @set_time_limit(300);

        try {
            // 1. platform_workflow_apps
            $pdo->exec("
                CREATE TABLE IF NOT EXISTS platform_workflow_apps (
                    id CHAR(36) PRIMARY KEY,
                    name VARCHAR(128) NOT NULL,
                    slug VARCHAR(128) NOT NULL UNIQUE,
                    description TEXT NULL,
                    category VARCHAR(64) NOT NULL DEFAULT 'automation',
                    icon VARCHAR(64) NOT NULL DEFAULT 'zap',
                    color VARCHAR(32) NOT NULL DEFAULT '#6366f1',
                    status VARCHAR(32) NOT NULL DEFAULT 'draft',
                    nodes_json LONGTEXT NOT NULL,
                    edges_json LONGTEXT NOT NULL,
                    settings_json LONGTEXT NULL,
                    created_by VARCHAR(64) NULL,
                    created_at BIGINT NOT NULL,
                    updated_at BIGINT NOT NULL,
                    INDEX idx_pwa_status (status),
                    INDEX idx_pwa_category (category),
                    INDEX idx_pwa_slug (slug)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            ");

            // 2. platform_workflow_runs
            $pdo->exec("
                CREATE TABLE IF NOT EXISTS platform_workflow_runs (
                    id CHAR(36) PRIMARY KEY,
                    app_id CHAR(36) NOT NULL,
                    trigger_type VARCHAR(64) NOT NULL DEFAULT 'manual',
                    status VARCHAR(32) NOT NULL DEFAULT 'running',
                    started_at BIGINT NOT NULL,
                    finished_at BIGINT NULL DEFAULT NULL,
                    duration_ms INT NOT NULL DEFAULT 0,
                    initial_payload_json LONGTEXT NULL,
                    node_results_json LONGTEXT NULL,
                    error_message TEXT NULL,
                    triggered_by VARCHAR(64) NULL,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    INDEX idx_pwr_app (app_id, started_at),
                    INDEX idx_pwr_status (status)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            ");

            // 3. platform_module_integrations (All School Apps converted to N8N Workflow Integrations with instant Standalone Revert)
            $pdo->exec("
                CREATE TABLE IF NOT EXISTS platform_module_integrations (
                    module_slug VARCHAR(64) PRIMARY KEY,
                    app_id VARCHAR(64) NOT NULL,
                    name VARCHAR(128) NOT NULL,
                    route VARCHAR(128) NOT NULL,
                    category VARCHAR(64) NOT NULL DEFAULT 'academics',
                    icon VARCHAR(64) NOT NULL DEFAULT 'workflow',
                    color VARCHAR(32) NOT NULL DEFAULT '#ff6d5a',
                    description TEXT NULL,
                    runtime_mode VARCHAR(32) NOT NULL DEFAULT 'workflow_integration',
                    allow_native_fallback TINYINT(1) NOT NULL DEFAULT 1,
                    default_resource VARCHAR(64) NOT NULL DEFAULT 'record',
                    default_operation VARCHAR(64) NOT NULL DEFAULT 'sync',
                    trigger_event VARCHAR(64) NOT NULL DEFAULT 'manual_trigger',
                    resources_json LONGTEXT NULL,
                    operations_json LONGTEXT NULL,
                    config_json LONGTEXT NULL,
                    workflow_app_id CHAR(36) NULL,
                    updated_by VARCHAR(64) NULL,
                    updated_at BIGINT NOT NULL,
                    INDEX idx_pmi_mode (runtime_mode),
                    INDEX idx_pmi_category (category)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            ");

            self::addColumnIfMissing($pdo, 'marketplace_modules', 'runtime_mode', "VARCHAR(32) NOT NULL DEFAULT 'workflow_integration'");
            self::addColumnIfMissing($pdo, 'marketplace_modules', 'workflow_integration_config', 'LONGTEXT NULL');

            // Seed default starter templates if table is empty
            self::seedDefaultTemplates($pdo);
            // Normalize legacy system-seeded templates to uniform n8n grid & visible node types
            self::normalizeSeededPlatformTemplates($pdo);
            // Seed all 20 school module integrations & their corresponding n8n workflow apps
            self::seedSchoolModuleIntegrations($pdo);

            MigrationStampCache::markFresh($pdo, self::class, __FILE__);
            return true;
        } catch (Throwable $e) {
            error_log('Phase14Migrator error: ' . $e->getMessage());
            return false;
        }
    }

    private static function addColumnIfMissing(PDO $pdo, string $table, string $column, string $definition): void {
        try {
            $stmt = $pdo->prepare("SHOW COLUMNS FROM `{$table}` LIKE :col");
            $stmt->execute([':col' => $column]);
            if (!$stmt->fetch()) {
                $pdo->exec("ALTER TABLE `{$table}` ADD COLUMN `{$column}` {$definition}");
            }
        } catch (Throwable) {
        }
    }

    public static function getCanonicalSchoolModuleCatalog(): array {
        return [
            [
                'module_slug' => 'core_directory',
                'app_id' => 'directory',
                'name' => 'Students & Directory Integration',
                'route' => '/directory',
                'category' => 'core',
                'icon' => 'directory',
                'color' => '#10b981',
                'description' => 'Offline-first student admissions, guardian directory lookups, class arm roster sync, and enrollment lifecycle triggers.',
                'default_resource' => 'student',
                'default_operation' => 'admit_student',
                'trigger_event' => 'student_admitted',
                'resources' => ['student', 'guardian', 'roster'],
                'operations' => ['admit_student', 'get_student', 'update_status', 'list_class_roster', 'link_guardian'],
                'workflow_app_id' => '22222222-3333-4444-5555-666666666601',
            ],
            [
                'module_slug' => 'core_academics',
                'app_id' => 'academics',
                'name' => 'Academics & Gradebook Integration',
                'route' => '/academics',
                'category' => 'academics',
                'icon' => 'academics',
                'color' => '#3b82f6',
                'description' => 'Continuous assessment CA/Exam score pipelines, daily attendance roll-call triggers, GPA/grade computation, and broadsheet sync.',
                'default_resource' => 'assessment',
                'default_operation' => 'record_scores',
                'trigger_event' => 'term_results_locked',
                'resources' => ['assessment', 'attendance', 'broadsheet', 'subject'],
                'operations' => ['record_scores', 'mark_attendance', 'compute_grades', 'fetch_broadsheet'],
                'workflow_app_id' => '22222222-3333-4444-5555-666666666602',
            ],
            [
                'module_slug' => 'report_cards',
                'app_id' => 'report_cards',
                'name' => 'Report Cards Studio Integration',
                'route' => '/report-cards',
                'category' => 'academics',
                'icon' => 'report-cards',
                'color' => '#8b5cf6',
                'description' => 'Automated termly report card compilation, AI teacher/principal remark synthesis, digital seal stamping, and guardian dispatch.',
                'default_resource' => 'report_card',
                'default_operation' => 'generate_term_sheet',
                'trigger_event' => 'term_results_locked',
                'resources' => ['report_card', 'remarks', 'broadsheet_seal'],
                'operations' => ['generate_term_sheet', 'attach_ai_remarks', 'publish_to_portal', 'export_duplex_pdf'],
                'workflow_app_id' => '22222222-3333-4444-5555-666666666603',
            ],
            [
                'module_slug' => 'sections',
                'app_id' => 'sections',
                'name' => 'Sections & Promotions Integration',
                'route' => '/sections',
                'category' => 'academics',
                'icon' => 'sections',
                'color' => '#f59e0b',
                'description' => 'Class arm promotion mapping matrix, session transition cutoff evaluation, and automated student arm progression.',
                'default_resource' => 'promotion_matrix',
                'default_operation' => 'evaluate_promotions',
                'trigger_event' => 'term_results_locked',
                'resources' => ['promotion_matrix', 'class_arm', 'cutoff_rule'],
                'operations' => ['evaluate_promotions', 'execute_arm_transfer', 'map_next_class'],
                'workflow_app_id' => '22222222-3333-4444-5555-666666666604',
            ],
            [
                'module_slug' => 'bursary_ledger',
                'app_id' => 'bursary',
                'name' => 'Bursary & Fee Ledger Integration',
                'route' => '/bursary',
                'category' => 'finance',
                'icon' => 'bursary',
                'color' => '#10b981',
                'description' => 'Append-only debit/credit student fee ledgers, bulk termly invoice billing, instant receipt minting, and arrears alerts.',
                'default_resource' => 'ledger_entry',
                'default_operation' => 'post_credit_receipt',
                'trigger_event' => 'fee_receipt_minted',
                'resources' => ['ledger_entry', 'invoice', 'receipt', 'debtor_list'],
                'operations' => ['post_credit_receipt', 'post_debit_invoice', 'bulk_term_billing', 'check_balance'],
                'workflow_app_id' => '22222222-3333-4444-5555-666666666605',
            ],
            [
                'module_slug' => 'paystack_gateway',
                'app_id' => 'checkout',
                'name' => 'Paystack Collections Integration',
                'route' => '/checkout',
                'category' => 'finance',
                'icon' => 'checkout',
                'color' => '#06b6d4',
                'description' => 'Online tuition checkout, Paystack split-subaccount settlement verification, and automatic ledger credit reconciliation.',
                'default_resource' => 'transaction',
                'default_operation' => 'verify_webhook_charge',
                'trigger_event' => 'paystack_webhook_verified',
                'resources' => ['transaction', 'split_subaccount', 'checkout_session'],
                'operations' => ['verify_webhook_charge', 'initialize_checkout', 'reconcile_settlement'],
                'workflow_app_id' => '22222222-3333-4444-5555-666666666606',
            ],
            [
                'module_slug' => 'mono_direct_debit',
                'app_id' => 'mono',
                'name' => 'Mono Direct Debit Integration',
                'route' => '/checkout',
                'category' => 'finance',
                'icon' => 'direct-debit',
                'color' => '#3b82f6',
                'description' => 'Automated 2, 3, or 4-month installment tuition direct debit mandates, bank authorization tracking, and scheduled collections.',
                'default_resource' => 'mandate',
                'default_operation' => 'execute_installment_debit',
                'trigger_event' => 'scheduled_cron',
                'resources' => ['mandate', 'installment_schedule', 'bank_lookup'],
                'operations' => ['create_mandate', 'execute_installment_debit', 'check_mandate_status'],
                'workflow_app_id' => '22222222-3333-4444-5555-666666666607',
            ],
            [
                'module_slug' => 'custom_smtp_mailer',
                'app_id' => 'smtp',
                'name' => 'School Mailer (SMTP) Integration',
                'route' => '/settings?tab=credentials',
                'category' => 'communications',
                'icon' => 'mailer',
                'color' => '#ec4899',
                'description' => 'Custom school domain SMTP dispatch for fee receipts, absence alerts, report card notices, and broadcast circulars.',
                'default_resource' => 'email',
                'default_operation' => 'send_transactional_email',
                'trigger_event' => 'manual_trigger',
                'resources' => ['email', 'broadcast_campaign', 'smtp_transport'],
                'operations' => ['send_transactional_email', 'dispatch_bulk_notice', 'verify_smtp_vault'],
                'workflow_app_id' => '22222222-3333-4444-5555-666666666608',
            ],
            [
                'module_slug' => 'cbt_exams',
                'app_id' => 'cbt',
                'name' => 'CBT & Offline Exams Integration',
                'route' => '/cbt',
                'category' => 'academics',
                'icon' => 'cbt',
                'color' => '#8b5cf6',
                'description' => 'Timed computer-based testing question banks, AI question generation, auto-grading pipelines, and gradebook score push.',
                'default_resource' => 'cbt_attempt',
                'default_operation' => 'auto_grade_and_push',
                'trigger_event' => 'manual_trigger',
                'resources' => ['question_bank', 'exam_paper', 'cbt_attempt'],
                'operations' => ['auto_grade_and_push', 'generate_ai_questions', 'publish_exam_window'],
                'workflow_app_id' => '22222222-3333-4444-5555-666666666609',
            ],
            [
                'module_slug' => 'teacher_portal',
                'app_id' => 'teacher_portal',
                'name' => 'Teacher Portal Integration',
                'route' => '/teacher-portal',
                'category' => 'portals',
                'icon' => 'academics',
                'color' => '#14b8a6',
                'description' => 'Assigned class arm & subject teacher desk workflows, morning register submissions, and grading completion reminders.',
                'default_resource' => 'teacher_desk',
                'default_operation' => 'sync_grading_progress',
                'trigger_event' => 'scheduled_cron',
                'resources' => ['teacher_desk', 'roll_call_sheet', 'subject_assignment'],
                'operations' => ['sync_grading_progress', 'submit_morning_register', 'notify_ungraded_subjects'],
                'workflow_app_id' => '22222222-3333-4444-5555-666666666610',
            ],
            [
                'module_slug' => 'student_portal',
                'app_id' => 'portal',
                'name' => 'Student Self-Service Portal Integration',
                'route' => '/portal',
                'category' => 'portals',
                'icon' => 'students',
                'color' => '#3b82f6',
                'description' => 'Student dashboard provisioning, live CBT exam portal activation toggle, termly result visibility, and fee statement sync.',
                'default_resource' => 'student_session',
                'default_operation' => 'toggle_cbt_access',
                'trigger_event' => 'student_admitted',
                'resources' => ['student_session', 'cbt_gate', 'result_view'],
                'operations' => ['toggle_cbt_access', 'provision_student_login', 'publish_term_dashboard'],
                'workflow_app_id' => '22222222-3333-4444-5555-666666666611',
            ],
            [
                'module_slug' => 'parent_portal',
                'app_id' => 'parent_portal',
                'name' => 'Parent & Guardian Portal Integration',
                'route' => '/portal',
                'category' => 'portals',
                'icon' => 'users',
                'color' => '#10b981',
                'description' => 'Multi-child sibling linkage, real-time guardian attendance & fee alerts, and one-tap family checkout dispatch.',
                'default_resource' => 'family_account',
                'default_operation' => 'dispatch_family_statement',
                'trigger_event' => 'fee_receipt_minted',
                'resources' => ['family_account', 'sibling_link', 'guardian_alert'],
                'operations' => ['dispatch_family_statement', 'link_sibling_profile', 'send_absence_alert'],
                'workflow_app_id' => '22222222-3333-4444-5555-666666666612',
            ],
            [
                'module_slug' => 'result_pin_checker',
                'app_id' => 'result_checker',
                'name' => 'Result PIN Checker Integration',
                'route' => '/result-checker',
                'category' => 'academics',
                'icon' => 'ticket',
                'color' => '#f59e0b',
                'description' => 'Batch scratch-card Result PIN minting, student first-use serial binding, usage counter enforcement, and instant revocation.',
                'default_resource' => 'result_pin',
                'default_operation' => 'mint_pin_batch',
                'trigger_event' => 'term_results_locked',
                'resources' => ['result_pin', 'verification_log', 'pin_batch'],
                'operations' => ['mint_pin_batch', 'verify_and_bind_pin', 'revoke_pin_serial'],
                'workflow_app_id' => '22222222-3333-4444-5555-666666666613',
            ],
            [
                'module_slug' => 'ai_migration_copilot',
                'app_id' => 'ai_copilot',
                'name' => 'AI Copilot & Migration Integration',
                'route' => '/data-tools',
                'category' => 'integrations',
                'icon' => 'sparkles',
                'color' => '#8b5cf6',
                'description' => 'Privacy-safe CSV schema mapping, natural-language workspace configuration diffs, and autonomous pedagogical insights.',
                'default_resource' => 'ai_planner',
                'default_operation' => 'synthesize_school_insights',
                'trigger_event' => 'manual_trigger',
                'resources' => ['ai_planner', 'schema_mapper', 'token_ledger'],
                'operations' => ['synthesize_school_insights', 'map_legacy_columns', 'generate_config_diff'],
                'workflow_app_id' => '22222222-3333-4444-5555-666666666614',
            ],
            [
                'module_slug' => 'overview_analytics',
                'app_id' => 'overview',
                'name' => 'Executive Analytics Integration',
                'route' => '/overview',
                'category' => 'operations',
                'icon' => 'analytics',
                'color' => '#06b6d4',
                'description' => 'School-wide enrollment, attendance, collection velocity, and subject performance telemetry aggregation pipelines.',
                'default_resource' => 'kpi_snapshot',
                'default_operation' => 'compile_executive_digest',
                'trigger_event' => 'scheduled_cron',
                'resources' => ['kpi_snapshot', 'revenue_trend', 'attendance_pulse'],
                'operations' => ['compile_executive_digest', 'detect_revenue_anomalies', 'broadcast_owner_report'],
                'workflow_app_id' => '22222222-3333-4444-5555-666666666615',
            ],
            [
                'module_slug' => 'website_builder',
                'app_id' => 'website',
                'name' => 'School Website Builder Integration',
                'route' => '/settings?tab=website',
                'category' => 'communications',
                'icon' => 'website',
                'color' => '#3b82f6',
                'description' => 'Public school website theme publishing, admission inquiry webhook capture, and live news/event syndication.',
                'default_resource' => 'cms_page',
                'default_operation' => 'capture_admission_lead',
                'trigger_event' => 'webhook_trigger',
                'resources' => ['cms_page', 'admission_inquiry', 'theme_preset'],
                'operations' => ['capture_admission_lead', 'publish_announcement', 'sync_calendar_events'],
                'workflow_app_id' => '22222222-3333-4444-5555-666666666616',
            ],
            [
                'module_slug' => 'branding_studio',
                'app_id' => 'branding',
                'name' => 'Brand & Doc Studio Integration',
                'route' => '/settings?tab=branding',
                'category' => 'operations',
                'icon' => 'branding',
                'color' => '#ec4899',
                'description' => 'School crest, digital watermark seal, principal signature stamp, and A4/Thermal receipt letterhead template rendering.',
                'default_resource' => 'document_template',
                'default_operation' => 'stamp_official_document',
                'trigger_event' => 'fee_receipt_minted',
                'resources' => ['document_template', 'crest_asset', 'signatory_seal'],
                'operations' => ['stamp_official_document', 'render_duplex_header', 'rotate_verification_qr'],
                'workflow_app_id' => '22222222-3333-4444-5555-666666666617',
            ],
            [
                'module_slug' => 'staff_rbac',
                'app_id' => 'staff',
                'name' => 'User Config & Roles (RBAC) Integration',
                'route' => '/users',
                'category' => 'operations',
                'icon' => 'staff-rbac',
                'color' => '#14b8a6',
                'description' => 'Staff onboarding, granular role-based permission guards, class/subject scoping, and credential lifecycle automation.',
                'default_resource' => 'staff_member',
                'default_operation' => 'provision_role_scope',
                'trigger_event' => 'manual_trigger',
                'resources' => ['staff_member', 'role_policy', 'parent_account'],
                'operations' => ['provision_role_scope', 'audit_capability_grants', 'enforce_password_rotation'],
                'workflow_app_id' => '22222222-3333-4444-5555-666666666618',
            ],
            [
                'module_slug' => 'data_sync_tools',
                'app_id' => 'datatools',
                'name' => 'Data & Sync Tools Integration',
                'route' => '/data-tools',
                'category' => 'operations',
                'icon' => 'data-tools',
                'color' => '#06b6d4',
                'description' => 'Bulk CSV student/ledger import pipelines, Dexie offline outbox delta sync flushing, and full tenant portability exports.',
                'default_resource' => 'sync_outbox',
                'default_operation' => 'flush_delta_batch',
                'trigger_event' => 'webhook_trigger',
                'resources' => ['sync_outbox', 'csv_importer', 'tenant_archive'],
                'operations' => ['flush_delta_batch', 'import_roster_csv', 'export_portable_snapshot'],
                'workflow_app_id' => '22222222-3333-4444-5555-666666666619',
            ],
            [
                'module_slug' => 'shared_terminals',
                'app_id' => 'terminals',
                'name' => 'Shared Terminals Integration',
                'route' => '/terminals',
                'category' => 'operations',
                'icon' => 'terminals',
                'color' => '#f59e0b',
                'description' => 'Offline Web-Crypto PIN device provisioning, fast operator terminal switching, and remote device lock/revocation.',
                'default_resource' => 'terminal_device',
                'default_operation' => 'verify_terminal_pin',
                'trigger_event' => 'manual_trigger',
                'resources' => ['terminal_device', 'operator_pin', 'device_session'],
                'operations' => ['verify_terminal_pin', 'register_kiosk_device', 'revoke_offline_token'],
                'workflow_app_id' => '22222222-3333-4444-5555-666666666620',
            ],
        ];
    }

    public static function buildModuleIntegrationWorkflowGraph(array $mod, array $customConfig = []): array {
        $slug = $mod['module_slug'];
        $trigType = $customConfig['trigger_event'] ?? $mod['trigger_event'] ?? 'manual_trigger';
        $resource = $customConfig['default_resource'] ?? $mod['default_resource'] ?? 'record';
        $operation = $customConfig['default_operation'] ?? $mod['default_operation'] ?? 'sync';

        $nodes = [
            [
                'id' => 'node_trigger',
                'type' => $trigType,
                'label' => ucwords(str_replace('_', ' ', $trigType)),
                'category' => 'trigger',
                'icon' => $trigType === 'scheduled_cron' ? 'clock' : ($trigType === 'webhook_trigger' ? 'zap' : 'play'),
                'color' => '#10b981',
                'x' => 100,
                'y' => 220,
                'config' => [
                    'path' => 'module-' . str_replace('_', '-', $slug),
                    'method' => 'POST',
                    'cron_expression' => '0 8 * * 1-5',
                ],
            ],
            [
                'id' => 'node_module',
                'type' => 'module_' . $slug,
                'label' => str_replace(' Integration', '', $mod['name']),
                'category' => 'school_module',
                'icon' => $mod['icon'],
                'color' => $mod['color'],
                'x' => 360,
                'y' => 220,
                'config' => array_merge([
                    'module_slug' => $slug,
                    'resource' => $resource,
                    'operation' => $operation,
                    'auto_sync' => true,
                    'audit_trail' => true,
                ], $customConfig),
            ],
            [
                'id' => 'node_audit',
                'type' => 'db_action',
                'label' => 'Record Module Audit Log',
                'category' => 'database',
                'icon' => 'data-tools',
                'color' => '#06b6d4',
                'x' => 620,
                'y' => 220,
                'config' => [
                    'action' => 'create_audit_log',
                    'event' => "module_integration.{$slug}.{$operation}",
                    'notes' => "Executed {$mod['name']} ({$resource}: {$operation})",
                ],
            ],
            [
                'id' => 'node_resp',
                'type' => 'response_view',
                'label' => 'Return Integration Output',
                'category' => 'ui',
                'icon' => 'check',
                'color' => '#14b8a6',
                'x' => 880,
                'y' => 220,
                'config' => [
                    'kicker' => strtoupper($slug) . ' INTEGRATION',
                    'title' => str_replace(' Integration', '', $mod['name']) . ' Completed',
                    'badge' => 'Synced',
                    'format' => 'card',
                ],
            ],
        ];

        $edges = [
            ['id' => 'e_m1', 'from_node' => 'node_trigger', 'from_port' => 'out', 'to_node' => 'node_module', 'to_port' => 'in'],
            ['id' => 'e_m2', 'from_node' => 'node_module', 'from_port' => 'out', 'to_node' => 'node_audit', 'to_port' => 'in'],
            ['id' => 'e_m3', 'from_node' => 'node_audit', 'from_port' => 'out', 'to_node' => 'node_resp', 'to_port' => 'in'],
        ];

        return ['nodes' => $nodes, 'edges' => $edges];
    }

    public static function seedSchoolModuleIntegrations(PDO $pdo): void {
        $now = (int)(microtime(true) * 1000);
        $catalog = self::getCanonicalSchoolModuleCatalog();

        $insMod = $pdo->prepare("
            INSERT IGNORE INTO platform_module_integrations (
                module_slug, app_id, name, route, category, icon, color, description,
                runtime_mode, allow_native_fallback, default_resource, default_operation,
                trigger_event, resources_json, operations_json, config_json,
                workflow_app_id, updated_by, updated_at
            ) VALUES (
                :slug, :app_id, :name, :route, :cat, :icon, :color, :desc,
                'workflow_integration', 1, :res, :op,
                :trig, :res_json, :ops_json, :cfg_json,
                :wf_id, 'system_seed', :now
            )
        ");

        $insWf = $pdo->prepare("
            INSERT IGNORE INTO platform_workflow_apps (
                id, name, slug, description, category, icon, color, status,
                nodes_json, edges_json, settings_json, created_by, created_at, updated_at
            ) VALUES (
                :id, :name, :slug, :description, 'school_module', :icon, :color, 'active',
                :nodes, :edges, :settings, 'system_seed', :created_at, :updated_at
            )
        ");

        foreach ($catalog as $mod) {
            $defaultCfg = [
                'module_slug' => $mod['module_slug'],
                'app_id' => $mod['app_id'],
                'route' => $mod['route'],
                'resource' => $mod['default_resource'],
                'operation' => $mod['default_operation'],
                'trigger_event' => $mod['trigger_event'],
                'auto_sync' => true,
                'audit_trail' => true,
                'rate_limit_per_min' => 120,
                'timeout_seconds' => 15,
                'allow_native_fallback' => true,
            ];

            $insMod->execute([
                ':slug' => $mod['module_slug'],
                ':app_id' => $mod['app_id'],
                ':name' => $mod['name'],
                ':route' => $mod['route'],
                ':cat' => $mod['category'],
                ':icon' => $mod['icon'],
                ':color' => $mod['color'],
                ':desc' => $mod['description'],
                ':res' => $mod['default_resource'],
                ':op' => $mod['default_operation'],
                ':trig' => $mod['trigger_event'],
                ':res_json' => json_encode($mod['resources'], JSON_UNESCAPED_SLASHES),
                ':ops_json' => json_encode($mod['operations'], JSON_UNESCAPED_SLASHES),
                ':cfg_json' => json_encode($defaultCfg, JSON_UNESCAPED_SLASHES),
                ':wf_id' => $mod['workflow_app_id'],
                ':now' => $now,
            ]);

            $graph = self::buildModuleIntegrationWorkflowGraph($mod, $defaultCfg);
            $insWf->execute([
                ':id' => $mod['workflow_app_id'],
                ':name' => $mod['name'],
                ':slug' => 'integration-' . str_replace('_', '-', $mod['module_slug']),
                ':description' => $mod['description'],
                ':icon' => $mod['icon'],
                ':color' => $mod['color'],
                ':nodes' => json_encode($graph['nodes'], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
                ':edges' => json_encode($graph['edges'], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
                ':settings' => json_encode([
                    'is_module_integration' => true,
                    'module_slug' => $mod['module_slug'],
                    'app_id' => $mod['app_id'],
                    'route' => $mod['route'],
                    'runtime_mode' => 'workflow_integration',
                ], JSON_UNESCAPED_SLASHES),
                ':created_at' => $now,
                ':updated_at' => $now,
            ]);
        }
    }

    private static function getCanonicalPlatformTemplates(): array {
        return [
            [
                'id' => '11111111-2222-3333-4444-555555555501',
                'name' => 'School Provisioning & Onboarding Automation',
                'slug' => 'school-onboarding-automation',
                'description' => 'Automated workflow triggered upon new tenant registration: sanitizes payload, generates AI academic calendar blueprint, logs audit trail and dispatches welcome alert.',
                'category' => 'automation',
                'icon' => 'workflow',
                'color' => '#10b981',
                'status' => 'active',
                'nodes' => [
                    [
                        'id' => 'node_trigger',
                        'type' => 'webhook_trigger',
                        'label' => 'New Tenant Inbound Webhook',
                        'category' => 'trigger',
                        'icon' => 'zap',
                        'color' => '#10b981',
                        'x' => 100,
                        'y' => 220,
                        'config' => [
                            'path' => 'school-onboarding-automation',
                            'method' => 'POST',
                            'description' => 'Listens for tenant provisioning requests'
                        ]
                    ],
                    [
                        'id' => 'node_transform',
                        'type' => 'transform_code',
                        'label' => 'Sanitize & Enrich Payload',
                        'category' => 'logic',
                        'icon' => 'code',
                        'color' => '#f59e0b',
                        'x' => 360,
                        'y' => 220,
                        'config' => [
                            'code' => '// Clean and normalize input parameters' . "\n" . 'return {' . "\n" . '  school_name: $input.school_name || \'Apex Model Academy\',' . "\n" . '  slug: ($input.slug || \'apex-model\').toLowerCase(),' . "\n" . '  admin_email: $input.admin_email || \'principal@apex.edu\',' . "\n" . '  plan: $input.plan || \'growth\',' . "\n" . '  region: $input.region || \'West Africa\',' . "\n" . '  timestamp: Date.now()' . "\n" . '};'
                        ]
                    ],
                    [
                        'id' => 'node_ai',
                        'type' => 'run_gemini_ai',
                        'label' => 'AI Curriculum & Calendar Generator',
                        'category' => 'ai',
                        'icon' => 'sparkles',
                        'color' => '#8b5cf6',
                        'x' => 620,
                        'y' => 220,
                        'config' => [
                            'prompt' => 'Generate recommended 3-term academic dates, examination windows, and CA assessment weightings for school: {{$json.school_name}} in region: {{$json.region}} with plan {{$json.plan}}.',
                            'output_key' => 'ai_calendar',
                            'temperature' => 0.4
                        ]
                    ],
                    [
                        'id' => 'node_audit',
                        'type' => 'db_action',
                        'label' => 'Record Platform Audit Trail',
                        'category' => 'database',
                        'icon' => 'data-tools',
                        'color' => '#06b6d4',
                        'x' => 880,
                        'y' => 220,
                        'config' => [
                            'action' => 'create_audit_log',
                            'table' => 'platform_audit_logs',
                            'event' => 'automated_school_provisioning',
                            'notes' => 'Generated via Workflow Studio'
                        ]
                    ],
                    [
                        'id' => 'node_notify',
                        'type' => 'notification',
                        'label' => 'Superadmin Alert Banner',
                        'category' => 'action',
                        'icon' => 'megaphone',
                        'color' => '#ec4899',
                        'x' => 1140,
                        'y' => 220,
                        'config' => [
                            'channel' => 'banner',
                            'severity' => 'success',
                            'message' => 'New school onboarding pipeline completed for {{$json.school_name}}'
                        ]
                    ],
                    [
                        'id' => 'node_ui_resp',
                        'type' => 'response_view',
                        'label' => 'Return Structured Summary Card',
                        'category' => 'ui',
                        'icon' => 'check',
                        'color' => '#14b8a6',
                        'x' => 1400,
                        'y' => 220,
                        'config' => [
                            'kicker' => 'ONBOARDING STATUS',
                            'title' => 'School Workspace Ready',
                            'badge' => 'Provisioned'
                        ]
                    ]
                ],
                'edges' => [
                    ['id' => 'edge_1', 'from_node' => 'node_trigger', 'from_port' => 'out', 'to_node' => 'node_transform', 'to_port' => 'in'],
                    ['id' => 'edge_2', 'from_node' => 'node_transform', 'from_port' => 'out', 'to_node' => 'node_ai', 'to_port' => 'in'],
                    ['id' => 'edge_3', 'from_node' => 'node_ai', 'from_port' => 'out', 'to_node' => 'node_audit', 'to_port' => 'in'],
                    ['id' => 'edge_4', 'from_node' => 'node_audit', 'from_port' => 'out', 'to_node' => 'node_notify', 'to_port' => 'in'],
                    ['id' => 'edge_5', 'from_node' => 'node_notify', 'from_port' => 'out', 'to_node' => 'node_ui_resp', 'to_port' => 'in']
                ],
                'settings' => [
                    'auth_required' => true,
                    'retry_on_failure' => false,
                    'timeout_seconds' => 30
                ]
            ],
            [
                'id' => '11111111-2222-3333-4444-555555555502',
                'name' => 'Overdue Fee Defaulter Watchdog',
                'slug' => 'fee-defaulter-watchdog',
                'description' => 'Scheduled recurring job: inspects outstanding bursary ledgers, filters accounts with arrears exceeding NGN 50,000, and routes urgent vs gentle reminder alerts.',
                'category' => 'automation',
                'icon' => 'clock',
                'color' => '#f59e0b',
                'status' => 'active',
                'nodes' => [
                    [
                        'id' => 'node_cron',
                        'type' => 'scheduled_cron',
                        'label' => 'Daily 07:00 AM Cron Watchdog',
                        'category' => 'trigger',
                        'icon' => 'clock',
                        'color' => '#10b981',
                        'x' => 100,
                        'y' => 220,
                        'config' => [
                            'cron_expression' => '0 7 * * *',
                            'preset' => 'daily_morning'
                        ]
                    ],
                    [
                        'id' => 'node_db_query',
                        'type' => 'db_query',
                        'label' => 'Query Unsettled Ledger Balances',
                        'category' => 'database',
                        'icon' => 'data-tools',
                        'color' => '#06b6d4',
                        'x' => 360,
                        'y' => 220,
                        'config' => [
                            'entity' => 'invoices',
                            'query' => 'SELECT tenant_id, COUNT(*) as overdue_count, SUM(balance) as total_debt FROM invoices WHERE status = "overdue" GROUP BY tenant_id HAVING total_debt > 0 LIMIT 20'
                        ]
                    ],
                    [
                        'id' => 'node_cond',
                        'type' => 'if_else_condition',
                        'label' => 'Evaluate Arrears Threshold',
                        'category' => 'logic',
                        'icon' => 'filter',
                        'color' => '#f59e0b',
                        'x' => 620,
                        'y' => 220,
                        'config' => [
                            'field' => '{{ $json.total_debt }}',
                            'operator' => '>=',
                            'value' => '50000'
                        ]
                    ],
                    [
                        'id' => 'node_urgent_alert',
                        'type' => 'notification',
                        'label' => 'Send Urgent Overdue Warning',
                        'category' => 'action',
                        'icon' => 'megaphone',
                        'color' => '#ef4444',
                        'x' => 880,
                        'y' => 120,
                        'config' => [
                            'channel' => 'broadcast',
                            'severity' => 'urgent',
                            'message' => 'CRITICAL ARREARS: Balances exceed NGN 50,000 threshold. Account review required.'
                        ]
                    ],
                    [
                        'id' => 'node_gentle_digest',
                        'type' => 'notification',
                        'label' => 'Send Routine Billing Digest',
                        'category' => 'action',
                        'icon' => 'megaphone',
                        'color' => '#3b82f6',
                        'x' => 880,
                        'y' => 320,
                        'config' => [
                            'channel' => 'broadcast',
                            'severity' => 'info',
                            'message' => 'Routine Ledger Digest: Outstanding balances remain below high-priority threshold.'
                        ]
                    ]
                ],
                'edges' => [
                    ['id' => 'e1', 'from_node' => 'node_cron', 'from_port' => 'out', 'to_node' => 'node_db_query', 'to_port' => 'in'],
                    ['id' => 'e2', 'from_node' => 'node_db_query', 'from_port' => 'out', 'to_node' => 'node_cond', 'to_port' => 'in'],
                    ['id' => 'e3_true', 'from_node' => 'node_cond', 'from_port' => 'true', 'to_node' => 'node_urgent_alert', 'to_port' => 'in'],
                    ['id' => 'e3_false', 'from_node' => 'node_cond', 'from_port' => 'false', 'to_node' => 'node_gentle_digest', 'to_port' => 'in']
                ],
                'settings' => [
                    'auth_required' => true,
                    'schedule_enabled' => true
                ]
            ],
            [
                'id' => '11111111-2222-3333-4444-555555555503',
                'name' => 'AI Student Broadsheet Risk Scanner',
                'slug' => 'ai-student-risk-scanner',
                'description' => 'Interactive runnable tool: superadmins provide class and term parameters to analyze broadsheet score drops with Gemini AI and generate diagnostic pedagogical interventions.',
                'category' => 'ai_assistant',
                'icon' => 'sparkles',
                'color' => '#8b5cf6',
                'status' => 'active',
                'nodes' => [
                    [
                        'id' => 'node_form',
                        'type' => 'form_trigger',
                        'label' => 'App Parameter Form',
                        'category' => 'trigger',
                        'icon' => 'file-text',
                        'color' => '#10b981',
                        'x' => 100,
                        'y' => 220,
                        'config' => [
                            'fields' => [
                                ['key' => 'class_name', 'label' => 'Target Class Arm', 'type' => 'text', 'default' => 'SS2 Diamond'],
                                ['key' => 'term_label', 'label' => 'Academic Term', 'type' => 'select', 'options' => ['First Term', 'Second Term', 'Third Term'], 'default' => 'Second Term'],
                                ['key' => 'drop_tolerance', 'label' => 'Drop Sensitivity (%)', 'type' => 'number', 'default' => 20]
                            ]
                        ]
                    ],
                    [
                        'id' => 'node_fetch_grades',
                        'type' => 'db_query',
                        'label' => 'Retrieve Broadsheet Scores',
                        'category' => 'database',
                        'icon' => 'data-tools',
                        'color' => '#06b6d4',
                        'x' => 360,
                        'y' => 220,
                        'config' => [
                            'entity' => 'grades',
                            'query' => 'SELECT s.full_name, g.subject_name, g.ca1, g.ca2, g.exam, g.total, g.grade_letter FROM broadsheet_grades g JOIN students s ON s.id = g.student_id LIMIT 50'
                        ]
                    ],
                    [
                        'id' => 'node_ai_analyze',
                        'type' => 'run_gemini_ai',
                        'label' => 'Gemini Pedagogical Risk Evaluator',
                        'category' => 'ai',
                        'icon' => 'sparkles',
                        'color' => '#8b5cf6',
                        'x' => 620,
                        'y' => 220,
                        'config' => [
                            'prompt' => 'Evaluate student score trajectory for {{$form.class_name}} during {{$form.term_label}}. Pinpoint students who experienced an academic drop > {{$form.drop_tolerance}}%. Provide concrete remedial actions for educators.',
                            'output_key' => 'ai_risk_report',
                            'temperature' => 0.3
                        ]
                    ],
                    [
                        'id' => 'node_summary_card',
                        'type' => 'response_view',
                        'label' => 'Diagnostic Intervention Output Card',
                        'category' => 'ui',
                        'icon' => 'check',
                        'color' => '#14b8a6',
                        'x' => 880,
                        'y' => 220,
                        'config' => [
                            'kicker' => 'AI RISK SCAN REPORT',
                            'title' => 'Class Intervention Assessment',
                            'format' => 'diagnostic_card'
                        ]
                    ]
                ],
                'edges' => [
                    ['id' => 'e10', 'from_node' => 'node_form', 'from_port' => 'out', 'to_node' => 'node_fetch_grades', 'to_port' => 'in'],
                    ['id' => 'e11', 'from_node' => 'node_fetch_grades', 'from_port' => 'out', 'to_node' => 'node_ai_analyze', 'to_port' => 'in'],
                    ['id' => 'e12', 'from_node' => 'node_ai_analyze', 'from_port' => 'out', 'to_node' => 'node_summary_card', 'to_port' => 'in']
                ],
                'settings' => [
                    'interactive_app' => true,
                    'exportable_pdf' => true
                ]
            ],
            [
                'id' => '11111111-2222-3333-4444-555555555504',
                'name' => 'External Webhook & Observability Relay',
                'slug' => 'external-webhook-relay',
                'description' => 'Real-time telemetry pipeline: accepts inbound webhook telemetry packets, formats payload headers, and relays via secure HTTP POST to third-party endpoints.',
                'category' => 'integration',
                'icon' => 'globe',
                'color' => '#3b82f6',
                'status' => 'draft',
                'nodes' => [
                    [
                        'id' => 'node_wh',
                        'type' => 'webhook_trigger',
                        'label' => 'Inbound Metric Webhook',
                        'category' => 'trigger',
                        'icon' => 'zap',
                        'color' => '#10b981',
                        'x' => 100,
                        'y' => 220,
                        'config' => [
                            'path' => 'external-webhook-relay',
                            'method' => 'POST'
                        ]
                    ],
                    [
                        'id' => 'node_transform_telemetry',
                        'type' => 'transform_code',
                        'label' => 'Format & Attach HMAC Signature',
                        'category' => 'logic',
                        'icon' => 'code',
                        'color' => '#f59e0b',
                        'x' => 360,
                        'y' => 220,
                        'config' => [
                            'code' => '// Attach system signature and timestamp' . "\n" . 'return {' . "\n" . '  relay_source: \'Lobey OS Superadmin\',' . "\n" . '  event: $input.event || \'telemetry.heartbeat\',' . "\n" . '  payload: $input,' . "\n" . '  dispatched_at: Date.now()' . "\n" . '};'
                        ]
                    ],
                    [
                        'id' => 'node_http_post',
                        'type' => 'http_request',
                        'label' => 'HTTP POST to Observability Hook',
                        'category' => 'action',
                        'icon' => 'globe',
                        'color' => '#3b82f6',
                        'x' => 620,
                        'y' => 220,
                        'config' => [
                            'url' => 'https://httpbin.org/post',
                            'method' => 'POST',
                            'headers' => ['Content-Type' => 'application/json', 'User-Agent' => 'Lobey-Workflow-Runner/1.0']
                        ]
                    ],
                    [
                        'id' => 'node_audit_relay',
                        'type' => 'db_action',
                        'label' => 'Record Event Audit Trail',
                        'category' => 'database',
                        'icon' => 'data-tools',
                        'color' => '#06b6d4',
                        'x' => 880,
                        'y' => 220,
                        'config' => [
                            'action' => 'create_audit_log',
                            'table' => 'platform_audit_logs',
                            'event' => 'observability_relay_dispatched'
                        ]
                    ]
                ],
                'edges' => [
                    ['id' => 'e20', 'from_node' => 'node_wh', 'from_port' => 'out', 'to_node' => 'node_transform_telemetry', 'to_port' => 'in'],
                    ['id' => 'e21', 'from_node' => 'node_transform_telemetry', 'from_port' => 'out', 'to_node' => 'node_http_post', 'to_port' => 'in'],
                    ['id' => 'e22', 'from_node' => 'node_http_post', 'from_port' => 'out', 'to_node' => 'node_audit_relay', 'to_port' => 'in']
                ],
                'settings' => [
                    'retry_on_failure' => true,
                    'max_retries' => 3
                ]
            ]
        ];
    }

    private static function normalizeSeededPlatformTemplates(PDO $pdo): void {
        try {
            $upd = $pdo->prepare("
                UPDATE platform_workflow_apps
                SET icon = :icon, color = :color, nodes_json = :nodes
                WHERE id = :id AND created_by = 'system_seed'
                  AND (nodes_json LIKE '%\"x\":80%' OR nodes_json LIKE '%\"ai_prompt\"%' OR nodes_json LIKE '%\"schedule_trigger\"%' OR nodes_json LIKE '%\"type\":\"condition\"%' OR icon = 'zap')
            ");
            foreach (self::getCanonicalPlatformTemplates() as $t) {
                $upd->execute([
                    ':id' => $t['id'],
                    ':icon' => $t['icon'],
                    ':color' => $t['color'],
                    ':nodes' => json_encode($t['nodes'], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
                ]);
            }
        } catch (Throwable) {
        }
    }

    private static function seedDefaultTemplates(PDO $pdo): void {
        $count = (int)$pdo->query("SELECT COUNT(*) FROM platform_workflow_apps")->fetchColumn();
        if ($count > 0) {
            return;
        }

        $now = (int)(microtime(true) * 1000);
        $templates = self::getCanonicalPlatformTemplates();

        $stmt = $pdo->prepare("
            INSERT INTO platform_workflow_apps (id, name, slug, description, category, icon, color, status, nodes_json, edges_json, settings_json, created_by, created_at, updated_at)
            VALUES (:id, :name, :slug, :description, :category, :icon, :color, :status, :nodes, :edges, :settings, 'system_seed', :created_at, :updated_at)
        ");

        foreach ($templates as $t) {
            $stmt->execute([
                ':id'          => $t['id'],
                ':name'        => $t['name'],
                ':slug'        => $t['slug'],
                ':description' => $t['description'],
                ':category'    => $t['category'],
                ':icon'        => $t['icon'],
                ':color'       => $t['color'],
                ':status'      => $t['status'],
                ':nodes'       => json_encode($t['nodes'], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
                ':edges'       => json_encode($t['edges'], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
                ':settings'    => json_encode($t['settings'] ?? [], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
                ':created_at'  => $now,
                ':updated_at'  => $now
            ]);
        }
    }
}
