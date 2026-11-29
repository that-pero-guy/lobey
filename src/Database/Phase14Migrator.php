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
        if (self::$attempted) {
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

            // Seed default starter templates if table is empty
            self::seedDefaultTemplates($pdo);

            return true;
        } catch (Throwable $e) {
            error_log('Phase14Migrator error: ' . $e->getMessage());
            return false;
        }
    }

    private static function seedDefaultTemplates(PDO $pdo): void {
        $count = (int)$pdo->query("SELECT COUNT(*) FROM platform_workflow_apps")->fetchColumn();
        if ($count > 0) {
            return;
        }

        $now = (int)(microtime(true) * 1000);

        $templates = [
            [
                'id' => '11111111-2222-3333-4444-555555555501',
                'name' => 'School Provisioning & Onboarding Automation',
                'slug' => 'school-onboarding-automation',
                'description' => 'Automated workflow triggered upon new tenant registration: sanitizes payload, generates AI academic calendar blueprint, logs audit trail and dispatches welcome alert.',
                'category' => 'automation',
                'icon' => 'zap',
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
                        'type' => 'ai_prompt',
                        'label' => 'AI Curriculum & Calendar Generator',
                        'category' => 'ai',
                        'icon' => 'sparkles',
                        'color' => '#8b5cf6',
                        'x' => 620,
                        'y' => 220,
                        'config' => [
                            'prompt' => 'Generate recommended 3-term academic dates, examination windows, and CA assessment weightings for school: {{$json.school_name}} in region: {{$json.region}} with plan {{$json.plan}}.',
                            'temperature' => 0.4,
                            'output_format' => 'json'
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
                            'notes' => 'Generated via N8N App Studio workflow'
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
                        'type' => 'schedule_trigger',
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
                        'type' => 'condition',
                        'label' => 'Evaluate Arrears Threshold',
                        'category' => 'logic',
                        'icon' => 'filter',
                        'color' => '#f59e0b',
                        'x' => 620,
                        'y' => 220,
                        'config' => [
                            'field' => '{{$json.total_debt}}',
                            'operator' => 'greater_than',
                            'value' => 50000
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
                        'x' => 80,
                        'y' => 180,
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
                        'x' => 380,
                        'y' => 180,
                        'config' => [
                            'entity' => 'grades',
                            'query' => 'SELECT s.full_name, g.subject_name, g.ca1, g.ca2, g.exam, g.total, g.grade_letter FROM broadsheet_grades g JOIN students s ON s.id = g.student_id LIMIT 50'
                        ]
                    ],
                    [
                        'id' => 'node_ai_analyze',
                        'type' => 'ai_prompt',
                        'label' => 'Gemini Pedagogical Risk Evaluator',
                        'category' => 'ai',
                        'icon' => 'sparkles',
                        'color' => '#8b5cf6',
                        'x' => 680,
                        'y' => 180,
                        'config' => [
                            'prompt' => 'Evaluate student score trajectory for {{$form.class_name}} during {{$form.term_label}}. Pinpoint students who experienced an academic drop > {{$form.drop_tolerance}}%. Provide concrete remedial actions for educators.',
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
                        'x' => 980,
                        'y' => 180,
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
                        'x' => 80,
                        'y' => 180,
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
                        'x' => 380,
                        'y' => 180,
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
                        'x' => 680,
                        'y' => 180,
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
                        'x' => 980,
                        'y' => 180,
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
