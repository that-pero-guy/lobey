/**
 * ============================================================================
 * LOBEY OS - AUTHENTIC N8N WORKFLOW STUDIO MODULE
 * Visual Node-Based Automation Canvas:
 *  - Uniform 96x96 n8n node tiles (D-shaped triggers w/ bolt, centered icons)
 *  - Mathematical port coordinates & adaptive Bezier/loop SVG connectors
 *  - Magnetic snap-to-port wiring, trailing '+' connector stubs, midpoint
 *    insert/delete controls, drop-on-canvas auto-create & live flow animation
 *  - Deterministic topological DAG Tidy Up auto-layout + 20px grid snapping
 *  - Docked right-side Node Creator, 3-column Input|Parameters|Output NDV,
 *    collapsible Execution Output Dock, Executions tab, Minimap & Undo/Redo
 * ============================================================================
 */

import { escapeHtml, setButtonLoading } from '../ui/components.js';
import { renderIcon } from '../ui/icons.js';
import { toast, confirmDialog } from '../ui/notifications.js';
import { openSlideOver, openMenu, closeAllSlideOvers } from '../ui/overlays.js';
import { renderWorkflowStudioSkeleton } from '../ui/skeletons.js';
import { getAuthHeaders } from '../api-client.js';

// Lazily load workflow-studio.css only when the Workflow Studio module is imported
(function ensureWorkflowStudioStylesheet() {
    if (typeof document === 'undefined' || document.getElementById('lobey-workflow-studio-css')) return;
    const link = document.createElement('link');
    link.id = 'lobey-workflow-studio-css';
    link.rel = 'stylesheet';
    link.href = new URL('../../css/workflow-studio.css', import.meta.url).href;
    document.head.appendChild(link);
})();

// ============================================================================
// 0. CANVAS GEOMETRY & LAYOUT CONSTANTS (Even n8n Proportions)
// ============================================================================
const NODE_W = 96;
const NODE_H = 96;
const GRID_SIZE = 20;
const COL_STRIDE = 260; // 96px tile + 164px crisp connector wire span
const ROW_STRIDE = 180; // 96px tile + caption + clean vertical breathing room
const SNAP_RADIUS = 44; // World-space magnetic snap radius for wire dragging

function snapToGrid(val) {
    return Math.round(val / GRID_SIZE) * GRID_SIZE;
}

// Inline crisp micro-icons not in icons.js (power, redo, magic tidy-up)
const MICRO_SVG = {
    power: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2v10"/><path d="M18.4 6.6a9 9 0 1 1-12.77.04"/></svg>`,
    redo: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 7v6h-6"/><path d="M3 17a9 9 0 0 1 9-9 9 9 0 0 1 6 2.3l3 2.7"/></svg>`,
    tidy: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="6" height="6" rx="1.5"/><rect x="15" y="4" width="6" height="6" rx="1.5"/><rect x="15" y="14" width="6" height="6" rx="1.5"/><path d="M9 7h6"/><path d="M12 7v10h3"/></svg>`,
    map: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><rect x="6" y="8" width="4" height="4" rx="1"/><rect x="14" y="12" width="4" height="4" rx="1"/><path d="M10 10h4v4"/></svg>`,
    minus: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="5" y1="12" x2="19" y2="12"/></svg>`,
    bolt: `<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><path d="M13 2L4.5 13.5H11L10 22L19.5 10.5H13L13 2Z"/></svg>`
};

// ============================================================================
// 1. COMPONENT SPECIFICATIONS & REGISTRY
// ============================================================================
export const COMPONENT_TYPES = [
    // TRIGGERS
    {
        type: 'manual_trigger',
        category: 'trigger',
        categoryLabel: 'Trigger',
        label: 'Manual Trigger',
        subtitle: 'Start workflow manually or with custom test JSON',
        icon: 'play',
        color: '#ff6d5a',
        defaultConfig: {
            mock_payload: '{\n  "student": {\n    "full_name": "Tunde Adebayo",\n    "admission_number": "BCA/2026/042",\n    "guardian_email": "parent@example.com"\n  },\n  "receipt": {\n    "amount": 75000,\n    "receipt_number": "REC-2026-0814"\n  }\n}'
        },
        ports: { in: false, out: [{ id: 'out', label: 'Output' }] }
    },
    {
        type: 'webhook_trigger',
        category: 'trigger',
        categoryLabel: 'Trigger',
        label: 'Webhook',
        subtitle: 'Trigger via inbound HTTP POST / GET request',
        icon: 'zap',
        color: '#10b981',
        defaultConfig: { path: '', method: 'POST', auth_required: true },
        ports: { in: false, out: [{ id: 'out', label: 'Output' }] }
    },
    {
        type: 'scheduled_cron',
        category: 'trigger',
        categoryLabel: 'Trigger',
        label: 'Schedule Trigger',
        subtitle: 'Run on a recurring cron schedule (daily, weekly)',
        icon: 'clock',
        color: '#10b981',
        defaultConfig: { cron_expression: '0 8 * * 1-5', preset: 'daily_morning' },
        ports: { in: false, out: [{ id: 'out', label: 'Output' }] }
    },
    {
        type: 'schedule_trigger',
        category: 'trigger',
        categoryLabel: 'Trigger',
        label: 'Cron Schedule (Platform)',
        subtitle: 'Recurring cron trigger for platform automation jobs',
        icon: 'clock',
        color: '#10b981',
        hiddenInPalette: true,
        defaultConfig: { cron_expression: '0 7 * * *', preset: 'daily_morning' },
        ports: { in: false, out: [{ id: 'out', label: 'Output' }] }
    },
    {
        type: 'form_trigger',
        category: 'trigger',
        categoryLabel: 'Trigger',
        label: 'App Form Trigger',
        subtitle: 'Interactive user input form for runnable mini-apps',
        icon: 'file-text',
        color: '#10b981',
        defaultConfig: {
            fields: [
                { key: 'input_param', label: 'Parameter 1', type: 'text', default: '' }
            ]
        },
        ports: { in: false, out: [{ id: 'out', label: 'Output' }] }
    },
    {
        type: 'student_admitted',
        category: 'trigger',
        categoryLabel: 'Trigger',
        label: 'Student Admitted',
        subtitle: 'Fires when a new student is enrolled in school',
        icon: 'user-plus',
        color: '#10b981',
        defaultConfig: { target_status: 'active', class_arm_id: '' },
        ports: { in: false, out: [{ id: 'out', label: 'Output' }] }
    },
    {
        type: 'fee_receipt_minted',
        category: 'trigger',
        categoryLabel: 'Trigger',
        label: 'Fee Receipt Minted',
        subtitle: 'Fires when an official tuition receipt is issued',
        icon: 'receipt',
        color: '#10b981',
        defaultConfig: { min_amount: 0 },
        ports: { in: false, out: [{ id: 'out', label: 'Output' }] }
    },
    {
        type: 'paystack_webhook_verified',
        category: 'trigger',
        categoryLabel: 'Trigger',
        label: 'Paystack Verified',
        subtitle: 'Fires on verified Paystack charge.success event',
        icon: 'zap',
        color: '#06b6d4',
        defaultConfig: { event_type: 'charge.success' },
        ports: { in: false, out: [{ id: 'out', label: 'Output' }] }
    },
    {
        type: 'student_marked_absent',
        category: 'trigger',
        categoryLabel: 'Trigger',
        label: 'Student Marked Absent',
        subtitle: 'Fires when morning roll-call records an absence',
        icon: 'alert-triangle',
        color: '#f59e0b',
        defaultConfig: { consecutive_days: 1 },
        ports: { in: false, out: [{ id: 'out', label: 'Output' }] }
    },
    {
        type: 'term_results_locked',
        category: 'trigger',
        categoryLabel: 'Trigger',
        label: 'Term Results Locked',
        subtitle: 'Fires when term grades and broadsheets finalize',
        icon: 'lock',
        color: '#10b981',
        defaultConfig: { term: 'current' },
        ports: { in: false, out: [{ id: 'out', label: 'Output' }] }
    },

    // LOGIC & FLOW CONTROL
    {
        type: 'if_else_condition',
        category: 'logic',
        categoryLabel: 'Flow',
        label: 'IF',
        subtitle: 'Route items to True or False branch by condition',
        icon: 'filter',
        color: '#f59e0b',
        defaultConfig: { field: '{{ $trigger.receipt.amount }}', operator: '>=', value: '50000' },
        ports: { in: true, out: [{ id: 'true', label: 'True' }, { id: 'false', label: 'False' }] }
    },
    {
        type: 'condition',
        category: 'logic',
        categoryLabel: 'Flow',
        label: 'IF Condition',
        subtitle: 'Branch execution flow on comparison expression',
        icon: 'filter',
        color: '#f59e0b',
        hiddenInPalette: true,
        defaultConfig: { field: '{{$json.total_debt}}', operator: 'greater_than', value: 50000 },
        ports: { in: true, out: [{ id: 'true', label: 'True' }, { id: 'false', label: 'False' }] }
    },
    {
        type: 'filter_records',
        category: 'logic',
        categoryLabel: 'Flow',
        label: 'Filter',
        subtitle: 'Keep only records matching field criteria',
        icon: 'sliders',
        color: '#f59e0b',
        defaultConfig: { filter_field: 'status', match_value: 'active' },
        ports: { in: true, out: [{ id: 'out', label: 'Output' }] }
    },
    {
        type: 'transform_code',
        category: 'logic',
        categoryLabel: 'Data Transform',
        label: 'Code',
        subtitle: 'Run custom JavaScript mapping & enrichment',
        icon: 'code',
        color: '#f59e0b',
        defaultConfig: { code: '// Transform $input\nreturn {\n  ...$input,\n  processed_at: Date.now()\n};' },
        ports: { in: true, out: [{ id: 'out', label: 'Output' }] }
    },
    {
        type: 'delay_wait',
        category: 'logic',
        categoryLabel: 'Flow',
        label: 'Wait',
        subtitle: 'Pause execution for a configured delay window',
        icon: 'clock',
        color: '#f59e0b',
        defaultConfig: { delay_seconds: 2 },
        ports: { in: true, out: [{ id: 'out', label: 'Output' }] }
    },
    {
        type: 'delay',
        category: 'logic',
        categoryLabel: 'Flow',
        label: 'Wait / Delay',
        subtitle: 'Pause execution before continuing',
        icon: 'clock',
        color: '#f59e0b',
        hiddenInPalette: true,
        defaultConfig: { seconds: 1 },
        ports: { in: true, out: [{ id: 'out', label: 'Output' }] }
    },

    // ACTIONS & INTEGRATIONS
    {
        type: 'call_external_webhook',
        category: 'action',
        categoryLabel: 'Core Action',
        label: 'HTTP Request',
        subtitle: 'Call external REST API or outbound webhook',
        icon: 'globe',
        color: '#3b82f6',
        defaultConfig: { url: 'https://httpbin.org/post', method: 'POST', body: '{\n  "event": "lobey_workflow",\n  "data": {{ $json }}\n}' },
        ports: { in: true, out: [{ id: 'out', label: 'Output' }] }
    },
    {
        type: 'http_request',
        category: 'action',
        categoryLabel: 'Core Action',
        label: 'HTTP Request',
        subtitle: 'Send HTTP request to external endpoint',
        icon: 'globe',
        color: '#3b82f6',
        hiddenInPalette: true,
        defaultConfig: { url: 'https://httpbin.org/post', method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '' },
        ports: { in: true, out: [{ id: 'out', label: 'Output' }] }
    },
    {
        type: 'send_school_email',
        category: 'action',
        categoryLabel: 'Communication',
        label: 'Send Email (SMTP)',
        subtitle: 'Dispatch branded email via school SMTP mailer',
        icon: 'mail',
        color: '#3b82f6',
        defaultConfig: {
            to_email: '{{ $trigger.student.guardian_email }}',
            subject: 'Notification from School',
            body: 'Dear Parent,\n\nPlease note: {{ $trigger.student.full_name }} has a new school update.'
        },
        ports: { in: true, out: [{ id: 'out', label: 'Output' }] }
    },
    {
        type: 'notification',
        category: 'action',
        categoryLabel: 'Communication',
        label: 'Send Alert Banner',
        subtitle: 'Broadcast notification banner or operator notice',
        icon: 'megaphone',
        color: '#ec4899',
        defaultConfig: { channel: 'banner', severity: 'info', message: 'Automated notification dispatched' },
        ports: { in: true, out: [{ id: 'out', label: 'Output' }] }
    },
    {
        type: 'mint_official_receipt_pdf',
        category: 'action',
        categoryLabel: 'School Action',
        label: 'Mint Receipt PDF',
        subtitle: 'Generate digitally sealed fee receipt document',
        icon: 'file-text',
        color: '#3b82f6',
        defaultConfig: { receipt_format: 'A4_duplex' },
        ports: { in: true, out: [{ id: 'out', label: 'Output' }] }
    },
    {
        type: 'assign_student_class_arm',
        category: 'action',
        categoryLabel: 'School Action',
        label: 'Assign Class Arm',
        subtitle: 'Place student into a target classroom / arm',
        icon: 'users',
        color: '#3b82f6',
        defaultConfig: { student_id: '{{ $trigger.student.id }}', class_arm_id: '' },
        ports: { in: true, out: [{ id: 'out', label: 'Output' }] }
    },
    {
        type: 'post_ledger_adjustment',
        category: 'action',
        categoryLabel: 'School Action',
        label: 'Ledger Adjustment',
        subtitle: 'Post credit or debit to student billing ledger',
        icon: 'bursary',
        color: '#3b82f6',
        defaultConfig: { student_id: '{{ $trigger.student.id }}', entry_type: 'credit', amount: 0, description: 'Tuition adjustment' },
        ports: { in: true, out: [{ id: 'out', label: 'Output' }] }
    },

    // AI
    {
        type: 'run_gemini_ai',
        category: 'ai',
        categoryLabel: 'AI Agent',
        label: 'Gemini AI',
        subtitle: 'Generate summaries, diagnostics & insights with AI',
        icon: 'sparkles',
        color: '#8b5cf6',
        defaultConfig: { prompt: 'Summarize {{ $trigger.student.full_name }}\'s attendance and academic standing.', output_key: 'ai_summary', temperature: 0.4 },
        ports: { in: true, out: [{ id: 'out', label: 'Output' }] }
    },
    {
        type: 'ai_prompt',
        category: 'ai',
        categoryLabel: 'AI Agent',
        label: 'Gemini AI Prompt',
        subtitle: 'Prompt Gemini AI with interpolated workflow data',
        icon: 'sparkles',
        color: '#8b5cf6',
        hiddenInPalette: true,
        defaultConfig: { prompt: 'Analyze {{$json.data}} and summarize recommendations.', temperature: 0.4 },
        ports: { in: true, out: [{ id: 'out', label: 'Output' }] }
    },

    // DATABASE
    {
        type: 'db_query',
        category: 'database',
        categoryLabel: 'Database',
        label: 'Lobey DB Query',
        subtitle: 'Query schools, students, invoices or grade records',
        icon: 'data-tools',
        color: '#06b6d4',
        defaultConfig: { entity: 'tenants', query: 'SELECT * FROM tenants LIMIT 20' },
        ports: { in: true, out: [{ id: 'out', label: 'Output' }] }
    },
    {
        type: 'db_action',
        category: 'database',
        categoryLabel: 'Database',
        label: 'Record Audit Log',
        subtitle: 'Write an audit trail record or DB mutation',
        icon: 'data-tools',
        color: '#06b6d4',
        defaultConfig: { action: 'create_audit_log', event: 'workflow_action_executed', notes: 'Executed via Workflow Studio' },
        ports: { in: true, out: [{ id: 'out', label: 'Output' }] }
    },

    // UI / OUTPUT
    {
        type: 'response_view',
        category: 'ui',
        categoryLabel: 'Output',
        label: 'Respond to App',
        subtitle: 'Return structured result card to mini-app runner',
        icon: 'check',
        color: '#14b8a6',
        defaultConfig: { kicker: 'EXECUTION RESULT', title: 'Workflow Completed', badge: 'Finished', format: 'card' },
        ports: { in: true, out: [] }
    }
];

// ============================================================================
// 1B. ALL 20 SCHOOL MODULES AS N8N WORKFLOW STUDIO INTEGRATIONS
// ============================================================================
export const SCHOOL_MODULE_INTEGRATIONS = [
    {
        module_slug: 'core_directory',
        app_id: 'directory',
        name: 'Students & Directory',
        route: '/directory',
        category: 'core',
        icon: 'directory',
        color: '#10b981',
        description: 'Offline-first student admissions, guardian contacts, and class arm rosters.',
        default_resource: 'student',
        default_operation: 'admit_student',
        trigger_event: 'student_admitted',
        resources: ['student', 'guardian', 'roster'],
        operations: ['admit_student', 'get_student', 'update_status', 'list_class_roster', 'link_guardian']
    },
    {
        module_slug: 'core_academics',
        app_id: 'academics',
        name: 'Academics & Gradebook',
        route: '/academics',
        category: 'academics',
        icon: 'academics',
        color: '#3b82f6',
        description: 'Continuous assessment CA/Exam score pipelines, daily attendance roll-call, and GPA calculation.',
        default_resource: 'assessment',
        default_operation: 'record_scores',
        trigger_event: 'term_results_locked',
        resources: ['assessment', 'attendance', 'broadsheet', 'subject'],
        operations: ['record_scores', 'mark_attendance', 'compute_grades', 'fetch_broadsheet']
    },
    {
        module_slug: 'report_cards',
        app_id: 'report_cards',
        name: 'Report Cards Studio',
        route: '/report-cards',
        category: 'academics',
        icon: 'report-cards',
        color: '#8b5cf6',
        description: 'Automated termly report card compilation, AI teacher/principal remarks, and digital seal stamping.',
        default_resource: 'report_card',
        default_operation: 'generate_term_sheet',
        trigger_event: 'term_results_locked',
        resources: ['report_card', 'remarks', 'broadsheet_seal'],
        operations: ['generate_term_sheet', 'attach_ai_remarks', 'publish_to_portal', 'export_duplex_pdf']
    },
    {
        module_slug: 'sections',
        app_id: 'sections',
        name: 'Sections & Promotions',
        route: '/sections',
        category: 'academics',
        icon: 'sections',
        color: '#f59e0b',
        description: 'Class arm promotion mapping matrix, session cutoff evaluation, and automated arm progression.',
        default_resource: 'promotion_matrix',
        default_operation: 'evaluate_promotions',
        trigger_event: 'term_results_locked',
        resources: ['promotion_matrix', 'class_arm', 'cutoff_rule'],
        operations: ['evaluate_promotions', 'execute_arm_transfer', 'map_next_class']
    },
    {
        module_slug: 'bursary_ledger',
        app_id: 'bursary',
        name: 'Bursary & Fee Ledger',
        route: '/bursary',
        category: 'finance',
        icon: 'bursary',
        color: '#10b981',
        description: 'Append-only debit/credit student fee ledgers, bulk termly billing, and instant receipt minting.',
        default_resource: 'ledger_entry',
        default_operation: 'post_credit_receipt',
        trigger_event: 'fee_receipt_minted',
        resources: ['ledger_entry', 'invoice', 'receipt', 'debtor_list'],
        operations: ['post_credit_receipt', 'post_debit_invoice', 'bulk_term_billing', 'check_balance']
    },
    {
        module_slug: 'paystack_gateway',
        app_id: 'checkout',
        name: 'Paystack Collections',
        route: '/checkout',
        category: 'finance',
        icon: 'checkout',
        color: '#06b6d4',
        description: 'Online tuition checkout, Paystack split-subaccount settlement verification, and ledger reconciliation.',
        default_resource: 'transaction',
        default_operation: 'verify_webhook_charge',
        trigger_event: 'paystack_webhook_verified',
        resources: ['transaction', 'split_subaccount', 'checkout_session'],
        operations: ['verify_webhook_charge', 'initialize_checkout', 'reconcile_settlement']
    },
    {
        module_slug: 'mono_direct_debit',
        app_id: 'mono',
        name: 'Mono Direct Debit',
        route: '/checkout',
        category: 'finance',
        icon: 'direct-debit',
        color: '#3b82f6',
        description: 'Automated 2, 3, or 4-month installment tuition direct debit mandates and scheduled collections.',
        default_resource: 'mandate',
        default_operation: 'execute_installment_debit',
        trigger_event: 'scheduled_cron',
        resources: ['mandate', 'installment_schedule', 'bank_lookup'],
        operations: ['create_mandate', 'execute_installment_debit', 'check_mandate_status']
    },
    {
        module_slug: 'custom_smtp_mailer',
        app_id: 'smtp',
        name: 'School Mailer (SMTP)',
        route: '/settings?tab=credentials',
        category: 'communications',
        icon: 'mailer',
        color: '#ec4899',
        description: 'Custom school domain SMTP dispatch for fee receipts, absence alerts, and report card notices.',
        default_resource: 'email',
        default_operation: 'send_transactional_email',
        trigger_event: 'manual_trigger',
        resources: ['email', 'broadcast_campaign', 'smtp_transport'],
        operations: ['send_transactional_email', 'dispatch_bulk_notice', 'verify_smtp_vault']
    },
    {
        module_slug: 'cbt_exams',
        app_id: 'cbt',
        name: 'CBT & Offline Exams',
        route: '/cbt',
        category: 'academics',
        icon: 'cbt',
        color: '#8b5cf6',
        description: 'Timed computer-based testing question banks, AI question generation, and auto-grading pipelines.',
        default_resource: 'cbt_attempt',
        default_operation: 'auto_grade_and_push',
        trigger_event: 'manual_trigger',
        resources: ['question_bank', 'exam_paper', 'cbt_attempt'],
        operations: ['auto_grade_and_push', 'generate_ai_questions', 'publish_exam_window']
    },
    {
        module_slug: 'teacher_portal',
        app_id: 'teacher_portal',
        name: 'Teacher Portal',
        route: '/teacher-portal',
        category: 'portals',
        icon: 'academics',
        color: '#14b8a6',
        description: 'Assigned class arm & subject teacher desk workflows, morning registers, and grading progress.',
        default_resource: 'teacher_desk',
        default_operation: 'sync_grading_progress',
        trigger_event: 'scheduled_cron',
        resources: ['teacher_desk', 'roll_call_sheet', 'subject_assignment'],
        operations: ['sync_grading_progress', 'submit_morning_register', 'notify_ungraded_subjects']
    },
    {
        module_slug: 'student_portal',
        app_id: 'portal',
        name: 'Student Self-Service Portal',
        route: '/portal',
        category: 'portals',
        icon: 'students',
        color: '#3b82f6',
        description: 'Student dashboard provisioning, live CBT exam portal toggle, and termly result visibility.',
        default_resource: 'student_session',
        default_operation: 'toggle_cbt_access',
        trigger_event: 'student_admitted',
        resources: ['student_session', 'cbt_gate', 'result_view'],
        operations: ['toggle_cbt_access', 'provision_student_login', 'publish_term_dashboard']
    },
    {
        module_slug: 'parent_portal',
        app_id: 'parent_portal',
        name: 'Parent & Guardian Portal',
        route: '/portal',
        category: 'portals',
        icon: 'users',
        color: '#10b981',
        description: 'Multi-child sibling linkage, real-time guardian attendance & fee alerts, and family checkout.',
        default_resource: 'family_account',
        default_operation: 'dispatch_family_statement',
        trigger_event: 'fee_receipt_minted',
        resources: ['family_account', 'sibling_link', 'guardian_alert'],
        operations: ['dispatch_family_statement', 'link_sibling_profile', 'send_absence_alert']
    },
    {
        module_slug: 'result_pin_checker',
        app_id: 'result_checker',
        name: 'Result PIN Checker',
        route: '/result-checker',
        category: 'academics',
        icon: 'ticket',
        color: '#f59e0b',
        description: 'Batch scratch-card Result PIN minting, student first-use binding, and usage cap verification.',
        default_resource: 'result_pin',
        default_operation: 'mint_pin_batch',
        trigger_event: 'term_results_locked',
        resources: ['result_pin', 'verification_log', 'pin_batch'],
        operations: ['mint_pin_batch', 'verify_and_bind_pin', 'revoke_pin_serial']
    },
    {
        module_slug: 'ai_migration_copilot',
        app_id: 'ai_copilot',
        name: 'AI Copilot & Migration',
        route: '/data-tools',
        category: 'integrations',
        icon: 'sparkles',
        color: '#8b5cf6',
        description: 'Privacy-safe CSV schema mapping, natural-language config diffs, and pedagogical insights.',
        default_resource: 'ai_planner',
        default_operation: 'synthesize_school_insights',
        trigger_event: 'manual_trigger',
        resources: ['ai_planner', 'schema_mapper', 'token_ledger'],
        operations: ['synthesize_school_insights', 'map_legacy_columns', 'generate_config_diff']
    },
    {
        module_slug: 'overview_analytics',
        app_id: 'overview',
        name: 'Executive Analytics',
        route: '/overview',
        category: 'operations',
        icon: 'analytics',
        color: '#06b6d4',
        description: 'School-wide enrollment, attendance, collection velocity, and subject performance telemetry.',
        default_resource: 'kpi_snapshot',
        default_operation: 'compile_executive_digest',
        trigger_event: 'scheduled_cron',
        resources: ['kpi_snapshot', 'revenue_trend', 'attendance_pulse'],
        operations: ['compile_executive_digest', 'detect_revenue_anomalies', 'broadcast_owner_report']
    },
    {
        module_slug: 'website_builder',
        app_id: 'website',
        name: 'School Website Builder',
        route: '/settings?tab=website',
        category: 'communications',
        icon: 'website',
        color: '#3b82f6',
        description: 'Public school website theme publishing, admission inquiry capture, and event syndication.',
        default_resource: 'cms_page',
        default_operation: 'capture_admission_lead',
        trigger_event: 'webhook_trigger',
        resources: ['cms_page', 'admission_inquiry', 'theme_preset'],
        operations: ['capture_admission_lead', 'publish_announcement', 'sync_calendar_events']
    },
    {
        module_slug: 'branding_studio',
        app_id: 'branding',
        name: 'Brand & Doc Studio',
        route: '/settings?tab=branding',
        category: 'operations',
        icon: 'branding',
        color: '#ec4899',
        description: 'School crest, digital watermark seal, principal signature stamp, and letterhead templates.',
        default_resource: 'document_template',
        default_operation: 'stamp_official_document',
        trigger_event: 'fee_receipt_minted',
        resources: ['document_template', 'crest_asset', 'signatory_seal'],
        operations: ['stamp_official_document', 'render_duplex_header', 'rotate_verification_qr']
    },
    {
        module_slug: 'staff_rbac',
        app_id: 'staff',
        name: 'User Config & Roles (RBAC)',
        route: '/users',
        category: 'operations',
        icon: 'staff-rbac',
        color: '#14b8a6',
        description: 'Staff onboarding, granular role-based permission guards, and class/subject scoping.',
        default_resource: 'staff_member',
        default_operation: 'provision_role_scope',
        trigger_event: 'manual_trigger',
        resources: ['staff_member', 'role_policy', 'parent_account'],
        operations: ['provision_role_scope', 'audit_capability_grants', 'enforce_password_rotation']
    },
    {
        module_slug: 'data_sync_tools',
        app_id: 'datatools',
        name: 'Data & Sync Tools',
        route: '/data-tools',
        category: 'operations',
        icon: 'data-tools',
        color: '#06b6d4',
        description: 'Bulk CSV student/ledger import pipelines, offline outbox delta sync, and snapshot exports.',
        default_resource: 'sync_outbox',
        default_operation: 'flush_delta_batch',
        trigger_event: 'webhook_trigger',
        resources: ['sync_outbox', 'csv_importer', 'tenant_archive'],
        operations: ['flush_delta_batch', 'import_roster_csv', 'export_portable_snapshot']
    },
    {
        module_slug: 'shared_terminals',
        app_id: 'terminals',
        name: 'Shared Terminals',
        route: '/terminals',
        category: 'operations',
        icon: 'terminals',
        color: '#f59e0b',
        description: 'Offline Web-Crypto PIN device provisioning, fast operator terminal switching, and device locks.',
        default_resource: 'terminal_device',
        default_operation: 'verify_terminal_pin',
        trigger_event: 'manual_trigger',
        resources: ['terminal_device', 'operator_pin', 'device_session'],
        operations: ['verify_terminal_pin', 'register_kiosk_device', 'revoke_offline_token']
    }
];

SCHOOL_MODULE_INTEGRATIONS.forEach((mod) => {
    COMPONENT_TYPES.push({
        type: `module_${mod.module_slug}`,
        moduleSlug: mod.module_slug,
        appId: mod.app_id,
        route: mod.route,
        category: 'school_module',
        categoryLabel: 'School Module',
        label: mod.name,
        subtitle: mod.description,
        icon: mod.icon,
        color: mod.color,
        resources: mod.resources,
        operations: mod.operations,
        defaultConfig: {
            module_slug: mod.module_slug,
            resource: mod.default_resource,
            operation: mod.default_operation,
            target_id: '{{ $json.id }}',
            auto_sync: true,
            audit_trail: true,
            params_json: '{}'
        },
        ports: { in: true, out: [{ id: 'out', label: 'Output' }] }
    });
});

const COMPONENT_BY_TYPE = new Map(COMPONENT_TYPES.map((c) => [c.type, c]));

function getComponentSpec(node) {
    const known = COMPONENT_BY_TYPE.get(node.type);
    if (known) return known;
    const isTrig = node.category === 'trigger' || String(node.type || '').endsWith('_trigger');
    return {
        type: node.type || 'custom',
        category: isTrig ? 'trigger' : (node.category || 'action'),
        categoryLabel: isTrig ? 'Trigger' : 'Action',
        label: node.label || 'Node',
        subtitle: 'Custom workflow component',
        icon: node.icon || 'zap',
        color: node.color || '#6366f1',
        ports: { in: !isTrig, out: [{ id: 'out', label: 'Output' }] }
    };
}

function isTriggerNode(node) {
    const spec = getComponentSpec(node);
    return spec.category === 'trigger' || !spec.ports?.in;
}

// ============================================================================
// 2. DETERMINISTIC PORT COORDINATES & SMOOTH BEZIER / LOOP ROUTING
// ============================================================================
function getOutputPorts(node) {
    const spec = getComponentSpec(node);
    return Array.isArray(spec.ports?.out) ? spec.ports.out : [];
}

function getOutputPortLocalY(node, portId) {
    const outs = getOutputPorts(node);
    if (outs.length <= 1) return NODE_H / 2;
    const idx = Math.max(0, outs.findIndex((p) => p.id === portId));
    if (outs.length === 2) return idx === 0 ? 30 : 66;
    const span = NODE_H - 40;
    return 20 + (span * idx) / (outs.length - 1);
}

function getInputPortWorld(node) {
    return { x: node.x, y: node.y + NODE_H / 2 };
}

function getOutputPortWorld(node, portId = 'out') {
    return { x: node.x + NODE_W, y: node.y + getOutputPortLocalY(node, portId) };
}

/**
 * Computes an authentic n8n SVG connector path:
 * - Forward connections: crisp smooth horizontal cubic Bezier
 * - Backward / loop connections: clean rounded bypass routed under nodes
 * Returns { d, midX, midY }
 */
function computeConnectorGeometry(x1, y1, x2, y2) {
    const dxRaw = x2 - x1;
    const dyRaw = y2 - y1;

    if (dxRaw >= 28) {
        const handle = Math.min(180, Math.max(54, dxRaw * 0.46));
        const d = `M ${x1} ${y1} C ${x1 + handle} ${y1}, ${x2 - handle} ${y2}, ${x2} ${y2}`;
        return {
            d,
            midX: (x1 + x2) / 2,
            midY: (y1 + y2) / 2
        };
    }

    // Backward or tightly stacked connection: smooth rounded bottom/top loop
    const outStub = 44;
    const r = 18;
    const goBelow = dyRaw >= -40;
    const loopY = goBelow
        ? Math.max(y1, y2) + 126
        : Math.min(y1, y2) - 96;
    const dirY = loopY > y1 ? 1 : -1;
    const endDirY = y2 > loopY ? 1 : -1;

    const rightX = x1 + outStub;
    const leftX = x2 - outStub;

    const d = [
        `M ${x1} ${y1}`,
        `L ${rightX - r} ${y1}`,
        `Q ${rightX} ${y1}, ${rightX} ${y1 + dirY * r}`,
        `L ${rightX} ${loopY - dirY * r}`,
        `Q ${rightX} ${loopY}, ${rightX - r} ${loopY}`,
        `L ${leftX + r} ${loopY}`,
        `Q ${leftX} ${loopY}, ${leftX} ${loopY + endDirY * r}`,
        `L ${leftX} ${y2 - endDirY * r}`,
        `Q ${leftX} ${y2}, ${leftX + r} ${y2}`,
        `L ${x2} ${y2}`
    ].join(' ');

    return {
        d,
        midX: (rightX + leftX) / 2,
        midY: loopY
    };
}

// ============================================================================
// 3. NORMALIZATION & DETERMINISTIC DAG AUTO-LAYOUT ("TIDY UP")
// ============================================================================
function normalizeEdges(rawEdges, validNodeIds = null) {
    const seen = new Set();
    const out = [];
    (Array.isArray(rawEdges) ? rawEdges : []).forEach((e, idx) => {
        if (!e || typeof e !== 'object') return;
        const from_node = String(e.from_node || e.from || e.source || e.source_node || '');
        const to_node = String(e.to_node || e.to || e.target || e.target_node || '');
        if (!from_node || !to_node || from_node === to_node) return;
        if (validNodeIds && (!validNodeIds.has(from_node) || !validNodeIds.has(to_node))) return;
        const from_port = String(e.from_port || e.fromPort || e.sourceHandle || e.source_port || 'out');
        const to_port = String(e.to_port || e.toPort || e.targetHandle || e.target_port || 'in');
        const key = `${from_node}:${from_port}->${to_node}:${to_port}`;
        if (seen.has(key)) return;
        seen.add(key);
        out.push({
            id: e.id ? String(e.id) : `edge_${idx}_${from_node}_${to_node}`,
            from_node,
            from_port,
            to_node,
            to_port
        });
    });
    return out;
}

function normalizeNodes(rawNodes) {
    return (Array.isArray(rawNodes) ? rawNodes : []).map((n, idx) => {
        const spec = getComponentSpec(n);
        return {
            ...n,
            id: String(n.id || `node_${idx}_${Date.now().toString(36)}`),
            type: String(n.type || spec.type),
            label: n.label || spec.label,
            category: n.category || spec.category,
            icon: n.icon || spec.icon,
            color: n.color || spec.color,
            x: typeof n.x === 'number' && !Number.isNaN(n.x) ? n.x : (100 + idx * COL_STRIDE),
            y: typeof n.y === 'number' && !Number.isNaN(n.y) ? n.y : 220,
            disabled: Boolean(n.disabled),
            notes: n.notes || '',
            config: (n.config && typeof n.config === 'object') ? n.config : {}
        };
    });
}

/**
 * Deterministic Sugiyama-style topological layered DAG layout.
 * Guarantees crisp, even horizontal & vertical spacing and branch symmetry.
 */
function computeTidyLayout(nodes, edges) {
    if (!nodes.length) return;
    const nodeById = new Map(nodes.map((n) => [n.id, n]));
    const outMap = new Map(nodes.map((n) => [n.id, []]));
    const inMap = new Map(nodes.map((n) => [n.id, []]));

    edges.forEach((e) => {
        if (nodeById.has(e.from_node) && nodeById.has(e.to_node)) {
            outMap.get(e.from_node).push(e);
            inMap.get(e.to_node).push(e);
        }
    });

    // 1. Assign topological layers via longest path from roots (cycle-safe)
    const layer = new Map();
    const roots = nodes.filter((n) => inMap.get(n.id).length === 0 || isTriggerNode(n));
    const seeds = roots.length ? roots : [nodes[0]];
    seeds.forEach((r) => layer.set(r.id, 0));

    const queue = seeds.map((r) => r.id);
    let relaxGuard = nodes.length * nodes.length + 32;
    while (queue.length && relaxGuard-- > 0) {
        const uid = queue.shift();
        const uLayer = layer.get(uid) ?? 0;
        for (const e of outMap.get(uid) || []) {
            const vid = e.to_node;
            const candidate = uLayer + 1;
            const prev = layer.get(vid);
            if (prev === undefined || (candidate > prev && candidate < nodes.length)) {
                layer.set(vid, candidate);
                queue.push(vid);
            }
        }
    }

    // Place any disconnected cycles / unvisited nodes at col 0
    nodes.forEach((n) => {
        if (!layer.has(n.id)) layer.set(n.id, 0);
    });

    // 2. Group nodes by layer column
    const cols = new Map();
    nodes.forEach((n) => {
        const c = layer.get(n.id) ?? 0;
        if (!cols.has(c)) cols.set(c, []);
        cols.get(c).push(n);
    });

    const sortedCols = Array.from(cols.keys()).sort((a, b) => a - b);
    const rankY = new Map();

    // 3. Order nodes inside each column by parent barycenter (true above false!)
    sortedCols.forEach((c) => {
        const colNodes = cols.get(c);
        if (c === 0) {
            colNodes.sort((a, b) => {
                const ta = isTriggerNode(a) ? 0 : 1;
                const tb = isTriggerNode(b) ? 0 : 1;
                if (ta !== tb) return ta - tb;
                return a.y - b.y;
            });
        } else {
            colNodes.sort((a, b) => {
                const score = (node) => {
                    const parents = inMap.get(node.id) || [];
                    if (!parents.length) return node.y;
                    let sum = 0;
                    parents.forEach((pe) => {
                        const py = rankY.get(pe.from_node) ?? (nodeById.get(pe.from_node)?.y ?? 0);
                        const portBias = pe.from_port === 'true' ? -45 : (pe.from_port === 'false' ? 45 : 0);
                        sum += py + portBias;
                    });
                    return sum / parents.length;
                };
                return score(a) - score(b);
            });
        }

        // Vertically center this column around CENTER_Y = 240 with uniform ROW_STRIDE
        const centerY = 240;
        const count = colNodes.length;
        const startY = centerY - ((count - 1) * ROW_STRIDE) / 2;
        colNodes.forEach((n, idx) => {
            const yPos = snapToGrid(startY + idx * ROW_STRIDE);
            rankY.set(n.id, yPos);
            n.x = snapToGrid(100 + c * COL_STRIDE);
            n.y = yPos;
        });
    });

    // 4. Second pass: if a single-child column follows a single parent, align it straight horizontally!
    for (let i = 1; i < sortedCols.length; i++) {
        const colNodes = cols.get(sortedCols[i]);
        if (colNodes.length === 1) {
            const n = colNodes[0];
            const parents = inMap.get(n.id) || [];
            if (parents.length === 1) {
                const pNode = nodeById.get(parents[0].from_node);
                if (pNode && (outMap.get(pNode.id) || []).length === 1) {
                    n.y = pNode.y;
                }
            }
        }
    }
}

function hasCrampedOrOverlappingNodes(nodes) {
    for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
            const dx = Math.abs(nodes[i].x - nodes[j].x);
            const dy = Math.abs(nodes[i].y - nodes[j].y);
            if (dx < 120 && dy < 120) return true;
        }
    }
    return false;
}

function findNonOverlappingSlot(nodes, desiredX, desiredY) {
    let x = snapToGrid(desiredX);
    let y = snapToGrid(desiredY);
    const isTaken = (cx, cy) => nodes.some((n) => Math.abs(n.x - cx) < 120 && Math.abs(n.y - cy) < 120);
    let attempts = 0;
    while (isTaken(x, y) && attempts < 24) {
        y += ROW_STRIDE;
        attempts++;
    }
    return { x, y };
}

// ============================================================================
// 4. MAIN WORKFLOW STUDIO CONTROLLER
// ============================================================================
export function renderWorkflowStudio(container, {
    tenant,
    operator,
    navigateTo,
    officeFetch,
    initialModuleSlug = '',
    initialCategory = '',
    onOpenStandaloneApp = null
} = {}) {
    let activeView = 'catalog'; // 'catalog' | 'canvas'
    let editorSubTab = 'editor'; // 'editor' | 'executions'
    let apps = [];
    let moduleIntegrations = SCHOOL_MODULE_INTEGRATIONS.map((m) => ({
        ...m,
        runtime_mode: 'workflow_integration',
        allow_native_fallback: true
    }));
    let kpis = { total_apps: 0, active_apps: 0, draft_apps: 0, total_runs: 0, success_rate: 100 };
    let currentApp = null;
    let selectedCategory = initialCategory || 'all';
    let selectedModuleGroup = 'all';
    let searchQuery = '';

    const isTenantWorkspace = Boolean(tenant?.id || !officeFetch);
    const isSuperadminMode = Boolean(typeof officeFetch === 'function');

    // Canvas Viewport & Interaction State
    let canvasPan = { x: 80, y: 60 };
    let canvasZoom = 1;
    let isPanning = false;
    let spacePressed = false;
    let panStart = { x: 0, y: 0 };

    // Node Selection & Dragging State
    let selectedNodeIds = new Set();
    let selectedEdgeId = null;
    let hoveredEdgeId = null;
    let isDraggingNodes = false;
    let dragMoved = false;
    let dragOriginClient = { x: 0, y: 0 };
    let dragStartPositions = new Map(); // nid -> { x, y }

    // Marquee Selection State
    let marqueeStart = null; // { clientX, clientY, x, y }

    // Real Connector Wire Drag State
    // { direction: 'out'|'in', fromNode, fromPort, startX, startY, currentX, currentY, snapTarget: { nodeId, portId, x, y } | null }
    let activeWireDrag = null;

    // Docked Node Creator Drawer State
    let creatorOpen = false;
    let creatorFilter = '';
    let creatorCategory = 'all';
    let pendingConnection = null; // { fromNode, fromPort, dropX?, dropY? } | { insertEdgeId } | null

    // NDV Modal Inspector State
    let inspectorNodeId = null;
    let inspectorSection = 'params'; // 'params' | 'settings'

    // Execution & Bottom Output Dock State
    let lastExecutionResult = null;
    let isExecuting = false;
    let execDockOpen = false;
    let execDockSelectedNodeId = null;

    // Executions History Tab State
    let runsCache = [];
    let selectedRunId = null;
    let selectedRunDetail = null;

    // Minimap & Dirty / Undo-Redo Stack
    let showMinimap = typeof window !== 'undefined' ? window.innerWidth >= 1120 : true;
    let isDirty = false;
    let undoStack = [];
    let redoStack = [];

    // Lifecycle AbortController so global window listeners NEVER leak
    let canvasAbortController = null;

    function cleanupCanvasListeners() {
        if (canvasAbortController) {
            canvasAbortController.abort();
            canvasAbortController = null;
        }
    }

    function pushUndoSnapshot() {
        if (!currentApp) return;
        undoStack.push({
            nodes: JSON.parse(JSON.stringify(currentApp.nodes)),
            edges: JSON.parse(JSON.stringify(currentApp.edges))
        });
        if (undoStack.length > 40) undoStack.shift();
        redoStack = [];
        updateUndoRedoButtons();
    }

    function performUndo() {
        if (!currentApp || !undoStack.length) return;
        redoStack.push({
            nodes: JSON.parse(JSON.stringify(currentApp.nodes)),
            edges: JSON.parse(JSON.stringify(currentApp.edges))
        });
        const prev = undoStack.pop();
        currentApp.nodes = prev.nodes;
        currentApp.edges = prev.edges;
        markDirty();
        renderCanvasElements();
        updateUndoRedoButtons();
        toast.info('Undone', 'Reverted last canvas change.');
    }

    function performRedo() {
        if (!currentApp || !redoStack.length) return;
        undoStack.push({
            nodes: JSON.parse(JSON.stringify(currentApp.nodes)),
            edges: JSON.parse(JSON.stringify(currentApp.edges))
        });
        const next = redoStack.pop();
        currentApp.nodes = next.nodes;
        currentApp.edges = next.edges;
        markDirty();
        renderCanvasElements();
        updateUndoRedoButtons();
        toast.info('Redone', 'Re-applied canvas change.');
    }

    function updateUndoRedoButtons() {
        const undoBtn = container.querySelector('#wf-undo-btn');
        const redoBtn = container.querySelector('#wf-redo-btn');
        if (undoBtn) undoBtn.disabled = undoStack.length === 0;
        if (redoBtn) redoBtn.disabled = redoStack.length === 0;
    }

    function markDirty(flag = true) {
        isDirty = flag;
        const saveBtn = container.querySelector('#wf-save-app-btn');
        if (saveBtn) {
            saveBtn.classList.toggle('is-dirty', isDirty);
            saveBtn.innerHTML = isDirty
                ? `<span class="wf-save-dot"></span><span>Save</span>`
                : `${renderIcon('check', { size: 13 })}<span>Saved</span>`;
        }
    }

    async function apiCall(endpoint, opts = {}) {
        const serializedBody = (opts.body !== undefined && opts.body !== null)
            ? (typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body))
            : undefined;
        if (typeof officeFetch === 'function' && endpoint.includes('/superadmin/')) {
            return officeFetch(endpoint, { ...opts, body: serializedBody });
        }
        const tid = tenant?.id || '';
        const res = await fetch(endpoint, {
            method: opts.method || 'GET',
            headers: getAuthHeaders(tid, operator, {
                'Content-Type': 'application/json',
                ...(opts.headers || {})
            }),
            body: serializedBody
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Workflow request failed.');
        return data;
    }

    function hydrateAppRecord(raw) {
        const app = { ...raw };
        let parsedDef = null;
        if (typeof app.definition_json === 'string' && app.definition_json.trim().startsWith('{')) {
            try { parsedDef = JSON.parse(app.definition_json); } catch {}
        } else if (app.definition && typeof app.definition === 'object') {
            parsedDef = app.definition;
        }

        const rawNodes = Array.isArray(app.nodes)
            ? app.nodes
            : (Array.isArray(app.nodes_json)
                ? app.nodes_json
                : (typeof app.nodes_json === 'string'
                    ? (JSON.parse(app.nodes_json || '[]'))
                    : (parsedDef?.nodes || parsedDef?.nodes_json || [])));

        const rawEdges = Array.isArray(app.edges)
            ? app.edges
            : (Array.isArray(app.edges_json)
                ? app.edges_json
                : (typeof app.edges_json === 'string'
                    ? (JSON.parse(app.edges_json || '[]'))
                    : (parsedDef?.edges || parsedDef?.edges_json || [])));

        const nodes = normalizeNodes(rawNodes);
        const validIds = new Set(nodes.map((n) => n.id));
        const edges = normalizeEdges(rawEdges, validIds);

        let settings = {};
        if (app.settings && typeof app.settings === 'object' && !Array.isArray(app.settings)) {
            settings = app.settings;
        } else if (typeof app.settings_json === 'string') {
            try { settings = JSON.parse(app.settings_json) || {}; } catch {}
        } else if (parsedDef?.settings && typeof parsedDef.settings === 'object') {
            settings = parsedDef.settings;
        }

        return {
            id: app.id,
            name: app.name || parsedDef?.name || 'Untitled Workflow',
            slug: app.slug || '',
            description: app.description ?? parsedDef?.description ?? '',
            category: app.category || parsedDef?.category || 'automation',
            icon: app.icon || parsedDef?.icon || 'workflow',
            color: app.color || parsedDef?.color || '#ff6d5a',
            status: app.status || 'draft',
            trigger_event: app.trigger_event || parsedDef?.trigger_event || '',
            total_runs: Number(app.total_runs ?? app.run_count ?? 0),
            last_run_status: app.last_run_status || null,
            last_run_at: app.last_run_at || null,
            updated_at: app.updated_at || Date.now(),
            nodes,
            edges,
            settings
        };
    }

    function buildSaveBody(app, { isNew = false } = {}) {
        const cleanNodes = app.nodes.map((n) => ({
            id: n.id,
            type: n.type,
            label: n.label,
            category: n.category,
            icon: n.icon,
            color: n.color,
            x: Math.round(n.x),
            y: Math.round(n.y),
            disabled: Boolean(n.disabled),
            notes: n.notes || '',
            config: n.config || {}
        }));
        const cleanEdges = normalizeEdges(app.edges, new Set(cleanNodes.map((n) => n.id)));
        const trigNode = cleanNodes.find((n) => isTriggerNode(n));
        const triggerEvent = app.trigger_event || trigNode?.type || 'manual_trigger';

        if (isTenantWorkspace) {
            const cleanDef = {
                nodes: cleanNodes,
                edges: cleanEdges,
                settings: app.settings || {},
                icon: app.icon || 'workflow',
                color: app.color || '#ff6d5a',
                trigger_event: triggerEvent
            };
            return {
                id: isNew ? '' : (app.id || ''),
                name: app.name,
                slug: app.slug || '',
                description: app.description || '',
                category: app.category || 'automation',
                icon: app.icon || 'workflow',
                color: app.color || '#ff6d5a',
                status: app.status === 'active' ? 'active' : 'draft',
                trigger_event: triggerEvent,
                nodes: cleanNodes,
                edges: cleanEdges,
                settings: app.settings || {},
                definition: cleanDef,
                definition_json: JSON.stringify(cleanDef)
            };
        }

        return {
            id: isNew ? '' : (app.id || ''),
            name: app.name,
            slug: app.slug || '',
            description: app.description || '',
            category: app.category || 'automation',
            icon: app.icon || 'workflow',
            color: app.color || '#ff6d5a',
            status: ['active', 'draft', 'paused'].includes(app.status) ? app.status : 'draft',
            nodes_json: cleanNodes,
            edges_json: cleanEdges,
            settings_json: app.settings || {}
        };
    }

    function recomputeKpis(serverKpis = null) {
        if (serverKpis && typeof serverKpis === 'object') {
            kpis = {
                total_apps: Number(serverKpis.total_apps ?? apps.length),
                active_apps: Number(serverKpis.active_apps ?? apps.filter((a) => a.status === 'active').length),
                draft_apps: Number(serverKpis.draft_apps ?? apps.filter((a) => a.status !== 'active').length),
                total_runs: Number(serverKpis.total_runs ?? 0),
                success_rate: Number(serverKpis.success_rate ?? 100)
            };
            return;
        }
        kpis = {
            total_apps: apps.length,
            active_apps: apps.filter((a) => a.status === 'active').length,
            draft_apps: apps.filter((a) => a.status !== 'active').length,
            total_runs: apps.reduce((acc, a) => acc + Number(a.total_runs || 0), 0),
            success_rate: 100
        };
    }

    // ========================================================================
    // 5. INITIALIZATION & VIEW ROUTER
    // ========================================================================
    function findWorkflowAppForModule(modSlug) {
        const target = String(modSlug || '').trim();
        if (!target) return null;
        const expectedWfSlug = `integration-${target.replace(/_/g, '-')}`;
        return apps.find((a) =>
            a.settings?.module_slug === target
            || a.slug === expectedWfSlug
            || a.settings?.app_id === target
        ) || null;
    }

    function syncModuleIntegrationsFromServer(list) {
        if (!Array.isArray(list) || !list.length) return;
        const bySlug = new Map(list.map((m) => [m.module_slug, m]));
        moduleIntegrations = SCHOOL_MODULE_INTEGRATIONS.map((base) => {
            const ov = bySlug.get(base.module_slug) || {};
            return {
                ...base,
                ...ov,
                runtime_mode: ov.runtime_mode || 'workflow_integration',
                allow_native_fallback: ov.allow_native_fallback !== false
            };
        });
    }

    function refreshCatalogGridDom() {
        const grid = container.querySelector('#wf-catalog-grid');
        if (grid) {
            grid.innerHTML = renderCatalogGridHtml();
            bindCatalogGridEvents();
        }
    }

    async function init() {
        cleanupCanvasListeners();
        if (!container.querySelector('.wf-catalog-wrap')) {
            container.innerHTML = renderWorkflowStudioSkeleton();
        }
        try {
            const endpoint = isTenantWorkspace ? '/api/v1/workflows/list' : '/api/v1/superadmin/workflows';
            const res = await apiCall(endpoint);
            apps = (res.workflows || res.apps || []).map(hydrateAppRecord);
            syncModuleIntegrationsFromServer(res.module_integrations);
            recomputeKpis(res.kpis || null);

            if (initialModuleSlug) {
                const matchedApp = findWorkflowAppForModule(initialModuleSlug);
                if (matchedApp) {
                    await openAppCanvas(matchedApp.id);
                    return;
                }
                const targetSlug = String(initialModuleSlug);
                const fallbackMod = moduleIntegrations.find((m) => m.module_slug === targetSlug || m.app_id === targetSlug);
                if (fallbackMod) {
                    await openOrCreateModuleWorkflow(fallbackMod.module_slug);
                    return;
                }
            }
            renderView();
        } catch (err) {
            container.innerHTML = `<div class="p-5 text-center text-danger">Failed to load workflows: ${escapeHtml(err.message)}</div>`;
        }
    }

    function renderView() {
        cleanupCanvasListeners();
        if (activeView === 'catalog') {
            renderCatalogView();
        } else if (activeView === 'canvas' && currentApp) {
            renderCanvasView();
        }
    }

    // ========================================================================
    // 6. CATALOG VIEW (WORKFLOWS DASHBOARD)
    // ========================================================================
    function getFilteredApps() {
        const q = searchQuery.toLowerCase();
        return apps.filter((app) => {
            const matchesCat = selectedCategory === 'all' || app.category === selectedCategory;
            const matchesQ = !q
                || (app.name || '').toLowerCase().includes(q)
                || (app.description || '').toLowerCase().includes(q)
                || (app.slug || '').toLowerCase().includes(q);
            return matchesCat && matchesQ;
        });
    }

    function renderModuleIntegrationsHubHtml() {
        const q = searchQuery.toLowerCase();
        const groups = [
            { key: 'all', label: `All (${moduleIntegrations.length})` },
            { key: 'core', label: 'Core & Directory' },
            { key: 'academics', label: 'Academics & CBT' },
            { key: 'finance', label: 'Bursary & Finance' },
            { key: 'portals', label: 'Portals' },
            { key: 'communications', label: 'Comms & Mailer' },
            { key: 'operations', label: 'Operations' },
            { key: 'integrations', label: 'AI & Data Sync' }
        ];
        const filteredMods = moduleIntegrations.filter((m) => {
            const matchesGroup = selectedModuleGroup === 'all' || m.category === selectedModuleGroup;
            const matchesQuery = !q
                || (m.name || '').toLowerCase().includes(q)
                || (m.module_slug || '').toLowerCase().includes(q)
                || (m.description || '').toLowerCase().includes(q)
                || (m.route || '').toLowerCase().includes(q);
            return matchesGroup && matchesQuery;
        });
        const integrationCount = moduleIntegrations.filter((m) => m.runtime_mode !== 'standalone').length;
        const standaloneCount = moduleIntegrations.length - integrationCount;

        return `
            <div class="p-3 rounded-3 mb-3 d-flex flex-wrap align-items-center justify-content-between gap-3" style="background:var(--n8n-chrome-bg); border:1px solid var(--n8n-border-strong);">
                <div>
                    <div class="d-flex align-items-center gap-2 mb-1">
                        <span class="wf-brand-pill">${MICRO_SVG.bolt}<span>SCHOOL MODULE INTEGRATIONS REGISTRY</span></span>
                        <span class="wf-mono small" style="color:var(--n8n-ink-muted);">${integrationCount} Workflow Integrations \u00b7 ${standaloneCount} Standalone Native</span>
                    </div>
                    <div class="small" style="color:var(--n8n-ink-muted);">
                        All 20 school modules are available as configurable n8n Workflow Studio integrations while retaining 100% of their standalone native code for instant 1-click revert.
                    </div>
                </div>
                ${isSuperadminMode ? `
                    <div class="d-flex flex-wrap align-items-center gap-2">
                        <button type="button" id="wf-bulk-convert-all-btn" class="wf-btn-n8n" style="padding:0.4rem 0.85rem;">
                            ${renderIcon('workflow', { size: 14 })}
                            <span>Convert All to Integrations</span>
                        </button>
                        <button type="button" id="wf-bulk-revert-all-btn" class="wf-btn-ghost" style="padding:0.4rem 0.85rem;">
                            ${renderIcon('undo', { size: 14 })}
                            <span>Revert All to Standalone Code</span>
                        </button>
                    </div>
                ` : `
                    <span class="wf-mono small px-3 py-1 rounded-2" style="background:var(--n8n-panel-inset); border:1px solid var(--n8n-border); color:var(--n8n-ink-muted);">
                        ${renderIcon('lock', { size: 12 })} Runtime Mode Managed by Superadmin
                    </span>
                `}
            </div>

            <div class="d-flex flex-wrap align-items-center gap-2 mb-3">
                ${groups.map((grp) => `
                    <button type="button" class="wf-filter-pill wf-mod-group-pill ${selectedModuleGroup === grp.key ? 'is-active' : ''}" data-mod-group="${grp.key}" style="padding:0.28rem 0.72rem; font-size:0.74rem;">
                        ${escapeHtml(grp.label)}
                    </button>
                `).join('')}
            </div>

            <div class="row g-3">
                ${filteredMods.map((mod) => {
                    const isIntegration = mod.runtime_mode !== 'standalone';
                    const linkedApp = findWorkflowAppForModule(mod.module_slug);
                    return `
                        <div class="col-12 col-md-6 col-lg-4">
                            <div class="wf-app-card" data-mod-card="${escapeHtml(mod.module_slug)}">
                                <div>
                                    <div class="d-flex align-items-start justify-content-between gap-2 mb-2">
                                        <div class="d-flex align-items-center gap-2 min-w-0">
                                            <div class="wf-app-icon-badge" style="background:${escapeHtml(mod.color || '#ff6d5a')};">
                                                ${renderIcon(mod.icon || 'workflow', { size: 19 })}
                                            </div>
                                            <div class="min-w-0">
                                                <h6 class="fw-bold mb-0 text-truncate" style="color:var(--n8n-ink); max-width:205px;">${escapeHtml(mod.name)}</h6>
                                                <span class="wf-mono" style="font-size:0.68rem; color:var(--n8n-ink-faint);">${escapeHtml(mod.route)} \u00b7 ${escapeHtml(mod.module_slug)}</span>
                                            </div>
                                        </div>

                                        <span class="badge ${isIntegration ? 'bg-success bg-opacity-25 text-success border border-success border-opacity-25' : 'bg-warning bg-opacity-25 text-warning border border-warning border-opacity-25'} px-2 py-1 wf-mono flex-shrink-0" style="font-size:0.62rem;">
                                            ${isIntegration ? 'N8N INTEGRATION' : 'STANDALONE CODE'}
                                        </span>
                                    </div>

                                    <p class="small mb-3" style="color:var(--n8n-ink-muted); font-size:0.76rem; min-height:2.3em;">
                                        ${escapeHtml(mod.description)}
                                    </p>

                                    <div class="p-2 rounded-2 mb-3 d-flex flex-wrap align-items-center justify-content-between gap-1 wf-mono" style="background:var(--n8n-panel-inset); border:1px solid var(--n8n-border); font-size:0.68rem;">
                                        <span style="color:var(--n8n-ink);">${escapeHtml(mod.default_resource)} \u2192 <strong>${escapeHtml(mod.default_operation)}</strong></span>
                                        <span style="color:var(--n8n-brand);">${escapeHtml(mod.trigger_event)}</span>
                                    </div>
                                </div>

                                <div>
                                    <div class="d-flex align-items-center justify-content-between py-2 mb-3 wf-mono" style="border-top:1px solid var(--n8n-border); font-size:0.69rem; color:var(--n8n-ink-muted);">
                                        <span>${(mod.resources || []).length} resources \u00b7 ${(mod.operations || []).length} ops</span>
                                        <span>${mod.allow_native_fallback !== false ? 'Native fallback: ON' : 'Strict workflow'}</span>
                                    </div>

                                    <div class="d-flex align-items-center gap-2">
                                        <button type="button" class="wf-btn-n8n flex-grow-1 wf-open-mod-canvas-btn" data-mslug="${escapeHtml(mod.module_slug)}" data-wfid="${escapeHtml(linkedApp?.id || mod.workflow_app_id || '')}" style="padding:0.38rem 0.65rem; font-size:0.76rem;">
                                            ${renderIcon('workflow', { size: 13 })}
                                            <span>${linkedApp ? 'Open Canvas' : 'Build Flow'}</span>
                                        </button>
                                        <button type="button" class="wf-btn-ghost wf-config-mod-btn" data-mslug="${escapeHtml(mod.module_slug)}" title="${isSuperadminMode ? 'Superadmin Configure Integration' : 'Inspect Integration Config'}" style="padding:0.38rem 0.6rem;">
                                            ${renderIcon('sliders', { size: 13 })}
                                        </button>
                                        ${isSuperadminMode ? `
                                            <button type="button" class="wf-btn-ghost wf-toggle-mod-mode-btn" data-mslug="${escapeHtml(mod.module_slug)}" title="${isIntegration ? 'Revert to Standalone Native Code' : 'Convert to Workflow Studio Integration'}" style="padding:0.38rem 0.6rem;">
                                                ${renderIcon(isIntegration ? 'undo' : 'zap', { size: 13 })}
                                            </button>
                                        ` : ''}
                                    </div>
                                </div>
                            </div>
                        </div>
                    `;
                }).join('')}
            </div>
        `;
    }

    function renderCatalogGridHtml() {
        if (selectedCategory === 'school_modules_hub') {
            return renderModuleIntegrationsHubHtml();
        }
        const filtered = getFilteredApps();
        if (filtered.length === 0) {
            return `
                <div class="p-5 text-center rounded-4" style="background:var(--n8n-chrome-bg); border:1px dashed var(--n8n-border-strong);">
                    <div class="mb-3" style="color:var(--n8n-brand);">${renderIcon('workflow', { size: 38 })}</div>
                    <h5 class="fw-bold mb-1" style="color:var(--n8n-ink);">No Workflows Found</h5>
                    <p class="small mb-3" style="color:var(--n8n-ink-muted);">Create a blank visual workflow or clone one of the starter n8n blueprints.</p>
                    <div class="d-flex align-items-center justify-content-center gap-2">
                        <button type="button" class="wf-btn-ghost" id="wf-empty-templates-btn">
                            ${renderIcon('sparkles', { size: 14 })}
                            <span>Starter Blueprints</span>
                        </button>
                        <button type="button" class="wf-btn-n8n" id="wf-empty-create-btn">
                            ${renderIcon('plus', { size: 14 })}
                            <span>Create Workflow</span>
                        </button>
                    </div>
                </div>
            `;
        }

        return `
            <div class="row g-3">
                ${filtered.map((app) => {
                    const isActive = app.status === 'active';
                    const previewNodes = (app.nodes || []).slice(0, 5);
                    return `
                        <div class="col-12 col-md-6 col-lg-4">
                            <div class="wf-app-card" data-open-aid="${escapeHtml(app.id)}">
                                <div>
                                    <div class="d-flex align-items-start justify-content-between gap-2 mb-2">
                                        <div class="d-flex align-items-center gap-2 min-w-0">
                                            <div class="wf-app-icon-badge" style="background:${escapeHtml(app.color || '#ff6d5a')};">
                                                ${renderIcon(app.icon || 'workflow', { size: 19 })}
                                            </div>
                                            <div class="min-w-0">
                                                <h6 class="fw-bold mb-0 text-truncate" style="color:var(--n8n-ink); max-width:210px;">${escapeHtml(app.name)}</h6>
                                                <span class="wf-mono" style="font-size:0.68rem; color:var(--n8n-ink-faint);">/${escapeHtml(app.slug || 'workflow')}</span>
                                            </div>
                                        </div>

                                        <div class="d-flex align-items-center gap-1 flex-shrink-0">
                                            <span class="badge ${isActive ? 'bg-success bg-opacity-25 text-success border border-success border-opacity-25' : 'bg-secondary bg-opacity-25 border border-secondary border-opacity-25'} px-2 py-1 wf-mono" style="font-size:0.64rem; ${isActive ? '' : 'color:var(--n8n-ink-muted);'}">
                                                ${isActive ? 'Active' : 'Draft'}
                                            </span>
                                            <button type="button" class="wf-canvas-btn wf-card-menu-btn" data-aid="${escapeHtml(app.id)}" aria-label="Workflow options">
                                                ${renderIcon('more-vertical', { size: 14 })}
                                            </button>
                                        </div>
                                    </div>

                                    <p class="small mb-3" style="color:var(--n8n-ink-muted); font-size:0.78rem; min-height:2.4em; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden;">
                                        ${escapeHtml(app.description || 'Visual node-based automation workflow.')}
                                    </p>

                                    ${previewNodes.length ? `
                                        <div class="wf-mini-flow-preview">
                                            ${previewNodes.map((n, i) => {
                                                const sp = getComponentSpec(n);
                                                return `
                                                    ${i > 0 ? `<span class="wf-mini-wire-seg"></span>` : ''}
                                                    <span class="wf-mini-node-dot ${isTriggerNode(n) ? 'is-trigger' : ''}" style="background:${escapeHtml(sp.color)};" title="${escapeHtml(n.label || sp.label)}">
                                                        ${renderIcon(sp.icon, { size: 12 })}
                                                    </span>
                                                `;
                                            }).join('')}
                                            ${app.nodes.length > 5 ? `<span class="wf-mono ms-1" style="font-size:0.66rem; color:var(--n8n-ink-faint);">+${app.nodes.length - 5}</span>` : ''}
                                        </div>
                                    ` : ''}
                                </div>

                                <div>
                                    <div class="d-flex align-items-center justify-content-between py-2 mb-3 wf-mono" style="border-top:1px solid var(--n8n-border); font-size:0.7rem; color:var(--n8n-ink-muted);">
                                        <span>${app.nodes.length} nodes \u00b7 ${app.edges.length} connectors</span>
                                        <span>${app.total_runs || 0} runs</span>
                                    </div>

                                    <div class="d-flex align-items-center gap-2">
                                        <button type="button" class="wf-btn-n8n flex-grow-1 wf-open-canvas-btn" data-aid="${escapeHtml(app.id)}" style="padding:0.4rem 0.75rem;">
                                            ${renderIcon('workflow', { size: 14 })}
                                            <span>Open Editor</span>
                                        </button>
                                        <button type="button" class="wf-btn-ghost wf-run-app-btn" data-aid="${escapeHtml(app.id)}" data-tooltip="Run Mini-App" data-tooltip-pos="top" style="padding:0.4rem 0.65rem;">
                                            ${renderIcon('play', { size: 14 })}
                                        </button>
                                    </div>
                                </div>
                            </div>
                        </div>
                    `;
                }).join('')}
            </div>
        `;
    }

    function openModuleIntegrationConfigDrawer(moduleSlug) {
        const mod = moduleIntegrations.find((m) => m.module_slug === moduleSlug);
        if (!mod) return;
        const cfg = mod.config || {};
        const resources = Array.isArray(mod.resources) && mod.resources.length ? mod.resources : ['record'];
        const operations = Array.isArray(mod.operations) && mod.operations.length ? mod.operations : ['sync'];
        const triggers = [
            'student_admitted',
            'fee_receipt_minted',
            'paystack_webhook_verified',
            'student_marked_absent',
            'term_results_locked',
            'scheduled_cron',
            'webhook_trigger',
            'manual_trigger'
        ];

        openSlideOver({
            title: `${mod.name} \u2014 Integration Config`,
            subtitle: `Configure n8n workflow integration parameters or revert to standalone module code`,
            kicker: 'SUPERADMIN MODULE INTEGRATION',
            icon: mod.icon || 'sliders',
            size: 'md',
            bodyHtml: `
                <div class="p-3 rounded-3 mb-3" style="background:var(--lobey-bg-elevated); border:1px solid var(--lobey-border-subtle);">
                    <div class="wf-field-label mb-1">Execution Runtime Mode</div>
                    <select id="wf-mod-cfg-mode" class="wf-select mb-2" ${isSuperadminMode ? '' : 'disabled'}>
                        <option value="workflow_integration" ${mod.runtime_mode !== 'standalone' ? 'selected' : ''}>N8N Workflow Studio Integration (Active)</option>
                        <option value="standalone" ${mod.runtime_mode === 'standalone' ? 'selected' : ''}>Standalone Native App Code (Instant Revert)</option>
                    </select>
                    <label class="d-flex align-items-center gap-2 small" style="color:var(--lobey-text-secondary); cursor:pointer;">
                        <input type="checkbox" id="wf-mod-cfg-fallback" ${mod.allow_native_fallback !== false ? 'checked' : ''} ${isSuperadminMode ? '' : 'disabled'} />
                        <span>Retain "Switch to Classic Native View" button for school operators</span>
                    </label>
                </div>

                <div class="row g-2">
                    <div class="col-6">
                        <div class="wf-field-group">
                            <label class="wf-field-label">Default Resource</label>
                            <select id="wf-mod-cfg-resource" class="wf-select wf-mono">
                                ${resources.map((r) => `<option value="${escapeHtml(r)}" ${mod.default_resource === r ? 'selected' : ''}>${escapeHtml(r)}</option>`).join('')}
                            </select>
                        </div>
                    </div>
                    <div class="col-6">
                        <div class="wf-field-group">
                            <label class="wf-field-label">Default Operation</label>
                            <select id="wf-mod-cfg-operation" class="wf-select wf-mono">
                                ${operations.map((op) => `<option value="${escapeHtml(op)}" ${mod.default_operation === op ? 'selected' : ''}>${escapeHtml(op)}</option>`).join('')}
                            </select>
                        </div>
                    </div>
                </div>

                <div class="wf-field-group">
                    <label class="wf-field-label">Primary Trigger Event</label>
                    <select id="wf-mod-cfg-trigger" class="wf-select wf-mono">
                        ${triggers.map((t) => `<option value="${t}" ${mod.trigger_event === t ? 'selected' : ''}>${t}</option>`).join('')}
                    </select>
                </div>

                <div class="row g-2">
                    <div class="col-6">
                        <div class="wf-field-group">
                            <label class="wf-field-label">Rate Limit (req/min)</label>
                            <input type="number" id="wf-mod-cfg-rate" class="wf-input wf-mono" value="${cfg.rate_limit_per_min ?? 120}" />
                        </div>
                    </div>
                    <div class="col-6">
                        <div class="wf-field-group">
                            <label class="wf-field-label">Timeout (seconds)</label>
                            <input type="number" id="wf-mod-cfg-timeout" class="wf-input wf-mono" value="${cfg.timeout_seconds ?? 15}" />
                        </div>
                    </div>
                </div>

                <div class="wf-field-group">
                    <label class="d-flex align-items-center gap-2 small mb-2" style="cursor:pointer;">
                        <input type="checkbox" id="wf-mod-cfg-autosync" ${cfg.auto_sync !== false ? 'checked' : ''} />
                        <span>Auto-sync mutations with offline Dexie outbox &amp; tenant ledger</span>
                    </label>
                    <label class="d-flex align-items-center gap-2 small" style="cursor:pointer;">
                        <input type="checkbox" id="wf-mod-cfg-audit" ${cfg.audit_trail !== false ? 'checked' : ''} />
                        <span>Record immutable execution audit trail</span>
                    </label>
                </div>
            `,
            footerHtml: `
                <button type="button" class="wf-btn-ghost" data-drawer-close>Cancel</button>
                <button type="button" id="wf-mod-cfg-open-canvas" class="wf-btn-ghost">Open in Canvas</button>
                <button type="button" id="wf-mod-cfg-save" class="wf-btn-n8n">Save Integration Config</button>
            `,
            onMount: ({ bodyEl, footerEl }) => {
                footerEl.querySelector('#wf-mod-cfg-open-canvas')?.addEventListener('click', () => {
                    closeAllSlideOvers();
                    openOrCreateModuleWorkflow(mod.module_slug);
                });

                footerEl.querySelector('#wf-mod-cfg-save')?.addEventListener('click', async () => {
                    const saveBtn = footerEl.querySelector('#wf-mod-cfg-save');
                    setButtonLoading(saveBtn, true);
                    const nextMode = bodyEl.querySelector('#wf-mod-cfg-mode')?.value || 'workflow_integration';
                    const allowFallback = bodyEl.querySelector('#wf-mod-cfg-fallback')?.checked ?? true;
                    const defaultResource = bodyEl.querySelector('#wf-mod-cfg-resource')?.value || mod.default_resource;
                    const defaultOperation = bodyEl.querySelector('#wf-mod-cfg-operation')?.value || mod.default_operation;
                    const triggerEvent = bodyEl.querySelector('#wf-mod-cfg-trigger')?.value || mod.trigger_event;
                    const nextCfg = {
                        ...cfg,
                        rate_limit_per_min: Number(bodyEl.querySelector('#wf-mod-cfg-rate')?.value || 120),
                        timeout_seconds: Number(bodyEl.querySelector('#wf-mod-cfg-timeout')?.value || 15),
                        auto_sync: Boolean(bodyEl.querySelector('#wf-mod-cfg-autosync')?.checked),
                        audit_trail: Boolean(bodyEl.querySelector('#wf-mod-cfg-audit')?.checked)
                    };

                    try {
                        if (isSuperadminMode) {
                            const res = await apiCall('/api/v1/superadmin/module-integrations/save', {
                                method: 'POST',
                                body: {
                                    module_slug: mod.module_slug,
                                    runtime_mode: nextMode,
                                    allow_native_fallback: allowFallback,
                                    default_resource: defaultResource,
                                    default_operation: defaultOperation,
                                    trigger_event: triggerEvent,
                                    config: nextCfg
                                }
                            });
                            syncModuleIntegrationsFromServer(res.integrations);
                        } else {
                            Object.assign(mod, {
                                runtime_mode: nextMode,
                                allow_native_fallback: allowFallback,
                                default_resource: defaultResource,
                                default_operation: defaultOperation,
                                trigger_event: triggerEvent,
                                config: nextCfg
                            });
                        }

                        const moduleNodeType = `module_${mod.module_slug}`;
                        const syncAppSettings = (targetApp) => {
                            if (!targetApp) return;
                            targetApp.settings = {
                                ...(targetApp.settings || {}),
                                runtime_mode: nextMode,
                                allow_native_fallback: allowFallback,
                                default_resource: defaultResource,
                                default_operation: defaultOperation,
                                trigger_event: triggerEvent,
                                module_config: nextCfg
                            };
                            (targetApp.nodes || []).forEach((n) => {
                                if (n.type === moduleNodeType) {
                                    n.config = {
                                        ...(n.config || {}),
                                        resource: defaultResource,
                                        operation: defaultOperation,
                                        rate_limit_per_min: nextCfg.rate_limit_per_min,
                                        timeout_seconds: nextCfg.timeout_seconds
                                    };
                                }
                            });
                        };
                        apps.forEach((a) => {
                            if (a.settings?.module_slug === mod.module_slug || a.slug === `integration-${mod.module_slug.replace(/_/g, '-')}`) {
                                syncAppSettings(a);
                            }
                        });
                        if (currentApp && (currentApp.settings?.module_slug === mod.module_slug || currentApp.slug === `integration-${mod.module_slug.replace(/_/g, '-')}`)) {
                            syncAppSettings(currentApp);
                        }

                        closeAllSlideOvers();
                        toast.success('Integration Saved', `${mod.name} updated (${nextMode === 'standalone' ? 'Standalone Native App' : 'n8n Workflow Integration'}).`);
                        if (activeView === 'canvas' && currentApp) {
                            renderCanvasView();
                        } else {
                            refreshCatalogGridDom();
                        }
                    } catch (err) {
                        toast.error('Save Failed', err.message);
                    } finally {
                        setButtonLoading(saveBtn, false);
                    }
                });
            }
        });
    }

    async function openOrCreateModuleWorkflow(moduleSlug) {
        const existing = findWorkflowAppForModule(moduleSlug);
        if (existing) {
            await openAppCanvas(existing.id);
            return;
        }
        const mod = moduleIntegrations.find((m) => m.module_slug === moduleSlug) || SCHOOL_MODULE_INTEGRATIONS[0];
        const trigType = mod.trigger_event || 'manual_trigger';
        const trigSpec = COMPONENT_BY_TYPE.get(trigType) || COMPONENT_TYPES[0];
        const modSpec = COMPONENT_BY_TYPE.get(`module_${mod.module_slug}`);
        const auditSpec = COMPONENT_BY_TYPE.get('db_action');
        const respSpec = COMPONENT_BY_TYPE.get('response_view');

        const n1 = createNodeObj('node_trigger', trigSpec, 100, 220);
        const n2 = createNodeObj('node_module', modSpec, 360, 220);
        n2.config.resource = mod.default_resource;
        n2.config.operation = mod.default_operation;
        const n3 = createNodeObj('node_audit', auditSpec, 620, 220);
        const n4 = createNodeObj('node_resp', respSpec, 880, 220);

        const draft = hydrateAppRecord({
            id: '',
            name: `${mod.name} Integration`,
            slug: `integration-${mod.module_slug.replace(/_/g, '-')}`,
            description: mod.description,
            category: 'school_module',
            icon: mod.icon,
            color: mod.color,
            status: 'active',
            nodes: [n1, n2, n3, n4],
            edges: [
                { id: 'e_m1', from_node: 'node_trigger', from_port: 'out', to_node: 'node_module', to_port: 'in' },
                { id: 'e_m2', from_node: 'node_module', from_port: 'out', to_node: 'node_audit', to_port: 'in' },
                { id: 'e_m3', from_node: 'node_audit', from_port: 'out', to_node: 'node_resp', to_port: 'in' }
            ],
            settings: {
                is_module_integration: true,
                module_slug: mod.module_slug,
                app_id: mod.app_id,
                route: mod.route
            }
        });

        try {
            const endpoint = isTenantWorkspace ? '/api/v1/workflows/save' : '/api/v1/superadmin/workflows/save';
            const res = await apiCall(endpoint, {
                method: 'POST',
                body: buildSaveBody(draft, { isNew: true })
            });
            const created = hydrateAppRecord(res.workflow || res.app || draft);
            apps.unshift(created);
            await openAppCanvas(created.id);
        } catch (err) {
            toast.error('Failed to initialize integration workflow', err.message);
        }
    }

    function bindCatalogGridEvents() {
        container.querySelector('#wf-empty-create-btn')?.addEventListener('click', openCreateAppModal);
        container.querySelector('#wf-empty-templates-btn')?.addEventListener('click', openTemplatesDrawer);

        container.querySelectorAll('.wf-app-card').forEach((card) => {
            card.addEventListener('click', (e) => {
                if (e.target.closest('button')) return;
                if (card.dataset.modCard) {
                    openOrCreateModuleWorkflow(card.dataset.modCard);
                    return;
                }
                if (card.dataset.openAid) {
                    openAppCanvas(card.dataset.openAid);
                }
            });
        });

        container.querySelectorAll('.wf-mod-group-pill').forEach((btn) => {
            btn.addEventListener('click', () => {
                selectedModuleGroup = btn.dataset.modGroup || 'all';
                refreshCatalogGridDom();
            });
        });

        container.querySelectorAll('.wf-open-canvas-btn').forEach((btn) => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                openAppCanvas(btn.dataset.aid);
            });
        });

        container.querySelectorAll('.wf-run-app-btn').forEach((btn) => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                openInteractiveAppRunner(btn.dataset.aid);
            });
        });

        container.querySelectorAll('.wf-card-menu-btn').forEach((btn) => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const aid = btn.dataset.aid;
                const targetApp = apps.find((a) => a.id === aid);
                if (!targetApp) return;

                openMenu({
                    trigger: e.currentTarget,
                    width: 205,
                    items: [
                        { label: 'Open in Editor', icon: 'workflow', onSelect: () => openAppCanvas(aid) },
                        { label: 'Run Mini-App', icon: 'play', onSelect: () => openInteractiveAppRunner(aid) },
                        { label: 'Duplicate Workflow', icon: 'copy', onSelect: () => duplicateApp(aid) },
                        { label: 'Export JSON', icon: 'download', onSelect: () => exportAppJson(targetApp) },
                        { type: 'divider' },
                        {
                            label: targetApp.status === 'active' ? 'Deactivate (Draft)' : 'Activate Workflow',
                            icon: targetApp.status === 'active' ? 'pause' : 'check',
                            onSelect: () => toggleAppStatus(targetApp)
                        },
                        { label: 'Delete Workflow', icon: 'trash', danger: true, onSelect: () => deleteApp(aid) }
                    ]
                });
            });
        });

        container.querySelectorAll('.wf-open-mod-canvas-btn').forEach((btn) => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                openOrCreateModuleWorkflow(btn.dataset.mslug);
            });
        });

        container.querySelectorAll('.wf-config-mod-btn').forEach((btn) => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                openModuleIntegrationConfigDrawer(btn.dataset.mslug);
            });
        });

        container.querySelectorAll('.wf-toggle-mod-mode-btn').forEach((btn) => {
            btn.addEventListener('click', async (e) => {
                e.stopPropagation();
                const slug = btn.dataset.mslug;
                const mod = moduleIntegrations.find((m) => m.module_slug === slug);
                if (!mod) return;
                const nextMode = mod.runtime_mode === 'standalone' ? 'workflow_integration' : 'standalone';
                try {
                    if (isSuperadminMode) {
                        const res = await apiCall('/api/v1/superadmin/module-integrations/save', {
                            method: 'POST',
                            body: { module_slug: slug, runtime_mode: nextMode }
                        });
                        syncModuleIntegrationsFromServer(res.integrations);
                    } else {
                        mod.runtime_mode = nextMode;
                    }
                    toast.success(
                        nextMode === 'standalone' ? 'Reverted to Standalone Native App' : 'Converted to Workflow Integration',
                        `${mod.name} is now running in ${nextMode === 'standalone' ? 'Standalone Native Code' : 'n8n Workflow Studio'} mode.`
                    );
                    refreshCatalogGridDom();
                } catch (err) {
                    toast.error('Mode Switch Failed', err.message);
                }
            });
        });

        container.querySelector('#wf-bulk-convert-all-btn')?.addEventListener('click', async () => {
            try {
                const res = await apiCall('/api/v1/superadmin/module-integrations/bulk-mode', {
                    method: 'POST',
                    body: { runtime_mode: 'workflow_integration', allow_native_fallback: true }
                });
                syncModuleIntegrationsFromServer(res.integrations);
                toast.success('All Modules Converted', 'All 20 school modules are now active n8n Workflow Studio integrations.');
                refreshCatalogGridDom();
            } catch (err) {
                toast.error('Bulk Convert Failed', err.message);
            }
        });

        container.querySelector('#wf-bulk-revert-all-btn')?.addEventListener('click', async () => {
            try {
                const res = await apiCall('/api/v1/superadmin/module-integrations/bulk-mode', {
                    method: 'POST',
                    body: { runtime_mode: 'standalone', allow_native_fallback: true }
                });
                syncModuleIntegrationsFromServer(res.integrations);
                toast.info('All Modules Reverted', 'All 20 school modules reverted to their original standalone native code.');
                refreshCatalogGridDom();
            } catch (err) {
                toast.error('Bulk Revert Failed', err.message);
            }
        });
    }

    function renderCatalogView() {
        recomputeKpis();
        container.innerHTML = `
            <div class="wf-catalog-wrap">
                <div class="wf-catalog-header">
                    <div>
                        <div class="d-flex align-items-center gap-2 mb-1">
                            <span class="wf-brand-pill">${MICRO_SVG.bolt}<span>N8N WORKFLOW ENGINE</span></span>
                            <span class="small" style="color:var(--n8n-ink-muted);">Visual Node Automation Studio</span>
                        </div>
                        <h3 class="fw-bold mb-1" style="color:var(--n8n-ink);">Workflows</h3>
                        <p class="small mb-0" style="color:var(--n8n-ink-muted);">Design event-driven school automations, AI pipelines, webhooks, and runnable apps with real visual connectors.</p>
                    </div>

                    <div class="d-flex flex-wrap align-items-center gap-2">
                        <button type="button" id="wf-btn-module-hub" class="wf-btn-ghost">
                            ${renderIcon('sliders', { size: 14 })}
                            <span>School Module Integrations (${moduleIntegrations.length})</span>
                        </button>
                        <button type="button" id="wf-btn-import" class="wf-btn-ghost">
                            ${renderIcon('upload', { size: 14 })}
                            <span>Import JSON</span>
                        </button>
                        <button type="button" id="wf-btn-templates" class="wf-btn-ghost">
                            ${renderIcon('sparkles', { size: 14 })}
                            <span>Starter Blueprints</span>
                        </button>
                        <button type="button" id="wf-btn-create-app" class="wf-btn-n8n">
                            ${renderIcon('plus', { size: 15 })}
                            <span>Add workflow</span>
                        </button>
                        <input type="file" id="wf-import-file-input" accept=".json,application/json" class="d-none" />
                    </div>
                </div>

                <!-- KPI Strip -->
                <div class="row g-3 mb-4">
                    <div class="col-6 col-md-3">
                        <div class="wf-kpi-card">
                            <div class="d-flex align-items-center justify-content-between mb-1">
                                <span class="small" style="color:var(--n8n-ink-muted);">Total Workflows</span>
                                <span style="color:var(--n8n-brand);">${renderIcon('workflow', { size: 15 })}</span>
                            </div>
                            <div class="wf-kpi-value">${kpis.total_apps}</div>
                            <div class="wf-kpi-sub">${kpis.active_apps} active \u00b7 ${kpis.draft_apps} draft</div>
                        </div>
                    </div>
                    <div class="col-6 col-md-3">
                        <div class="wf-kpi-card">
                            <div class="d-flex align-items-center justify-content-between mb-1">
                                <span class="small" style="color:var(--n8n-ink-muted);">Active Pipelines</span>
                                <span style="color:var(--n8n-success);">${renderIcon('check-circle', { size: 15 })}</span>
                            </div>
                            <div class="wf-kpi-value" style="color:var(--n8n-success);">${kpis.active_apps}</div>
                            <div class="wf-kpi-sub">Listening for triggers</div>
                        </div>
                    </div>
                    <div class="col-6 col-md-3">
                        <div class="wf-kpi-card">
                            <div class="d-flex align-items-center justify-content-between mb-1">
                                <span class="small" style="color:var(--n8n-ink-muted);">Total Executions</span>
                                <span style="color:var(--n8n-warning);">${renderIcon('play', { size: 15 })}</span>
                            </div>
                            <div class="wf-kpi-value">${kpis.total_runs}</div>
                            <div class="wf-kpi-sub">Recorded workflow runs</div>
                        </div>
                    </div>
                    <div class="col-6 col-md-3">
                        <div class="wf-kpi-card">
                            <div class="d-flex align-items-center justify-content-between mb-1">
                                <span class="small" style="color:var(--n8n-ink-muted);">Success Rate</span>
                                <span style="color:#38bdf8;">${renderIcon('analytics', { size: 15 })}</span>
                            </div>
                            <div class="wf-kpi-value" style="color:#38bdf8;">${kpis.success_rate}%</div>
                            <div class="wf-kpi-sub">Execution reliability</div>
                        </div>
                    </div>
                </div>

                <!-- Filter & Search -->
                <div class="wf-filter-bar">
                    <div class="wf-filter-pills">
                        ${[
                            { key: 'all', label: 'All Workflows' },
                            { key: 'school_modules_hub', label: `School Apps Config (${moduleIntegrations.length})` },
                            { key: 'school_module', label: 'Module Workflows' },
                            { key: 'automation', label: 'Automation' },
                            { key: 'integration', label: 'Integration' },
                            { key: 'ai_assistant', label: 'AI Assistant' }
                        ].map((cat) => `
                            <button type="button" class="wf-filter-pill ${selectedCategory === cat.key ? 'is-active' : ''}" data-cat="${cat.key}">
                                ${escapeHtml(cat.label)}
                            </button>
                        `).join('')}
                    </div>

                    <div class="wf-search-box">
                        <span class="wf-search-ico">${renderIcon('search', { size: 14 })}</span>
                        <input type="text" id="wf-search-input" placeholder="Search workflows..." value="${escapeHtml(searchQuery)}" />
                    </div>
                </div>

                <!-- Grid Mount (patched independently so search NEVER loses focus!) -->
                <div id="wf-catalog-grid">${renderCatalogGridHtml()}</div>
            </div>
        `;

        container.querySelectorAll('.wf-filter-pill').forEach((btn) => {
            btn.addEventListener('click', () => {
                selectedCategory = btn.dataset.cat;
                container.querySelectorAll('.wf-filter-pill').forEach((b) => b.classList.toggle('is-active', b.dataset.cat === selectedCategory));
                const grid = container.querySelector('#wf-catalog-grid');
                if (grid) {
                    grid.innerHTML = renderCatalogGridHtml();
                    bindCatalogGridEvents();
                }
            });
        });

        const searchInput = container.querySelector('#wf-search-input');
        searchInput?.addEventListener('input', (e) => {
            searchQuery = e.target.value.trim();
            const grid = container.querySelector('#wf-catalog-grid');
            if (grid) {
                grid.innerHTML = renderCatalogGridHtml();
                bindCatalogGridEvents();
            }
        });

        container.querySelector('#wf-btn-module-hub')?.addEventListener('click', () => {
            selectedCategory = 'school_modules_hub';
            container.querySelectorAll('.wf-filter-pill').forEach((b) => b.classList.toggle('is-active', b.dataset.cat === 'school_modules_hub'));
            refreshCatalogGridDom();
            container.querySelector('#wf-catalog-grid')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
        container.querySelector('#wf-btn-create-app')?.addEventListener('click', openCreateAppModal);
        container.querySelector('#wf-btn-templates')?.addEventListener('click', openTemplatesDrawer);

        const importInput = container.querySelector('#wf-import-file-input');
        container.querySelector('#wf-btn-import')?.addEventListener('click', () => importInput?.click());
        importInput?.addEventListener('change', handleImportWorkflowJson);

        bindCatalogGridEvents();
    }

    function slugifyWorkflowName(value) {
        return String(value || 'workflow')
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '')
            .slice(0, 80) || 'workflow';
    }

    function mapN8nNodeType(n8nType, parameters = {}) {
        const type = String(n8nType || '').toLowerCase();
        if (type.includes('webhook')) return 'webhook_trigger';
        if (type.includes('schedule') || type.includes('cron')) return 'scheduled_cron';
        if (type.includes('manualtrigger') || type.includes('manual')) return 'manual_trigger';
        if (type.includes('httprequest') || type.includes('http')) return 'call_external_webhook';
        if (type.includes('if')) return 'if_else_condition';
        if (type.includes('set')) return 'set_values';
        if (type.includes('code') || type.includes('function')) return 'code';
        if (type.includes('email') || type.includes('send')) return 'send_email';
        if (type.includes('form')) return 'form_trigger';
        return 'custom_action';
    }

    function importWorkflowJson(parsed, filename = 'workflow.json') {
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            throw new Error('The selected JSON file must contain a workflow object.');
        }

        const isN8nExport = Array.isArray(parsed.nodes) && parsed.nodes.every((node) =>
            node && typeof node === 'object' && typeof node.name === 'string'
        );

        if (!isN8nExport) {
            return hydrateAppRecord({
                ...parsed,
                id: '',
                name: parsed.name ? `${parsed.name} (Imported)` : 'Imported Workflow',
                status: 'draft'
            });
        }

        const n8nNodes = parsed.nodes || [];
        const nameToId = new Map();
        const nodes = n8nNodes.map((node, index) => {
            const id = crypto.randomUUID();
            nameToId.set(String(node.name || `Node ${index + 1}`), id);
            const position = Array.isArray(node.position) ? node.position : [index * 260, 240];
            const parameters = node.parameters && typeof node.parameters === 'object' ? node.parameters : {};
            const lobeyType = mapN8nNodeType(node.type, parameters);
            let config = { ...parameters, n8n_type: node.type || lobeyType };

            if (lobeyType === 'webhook_trigger') {
                config = {
                    method: String(parameters.httpMethod || parameters.method || 'POST').toUpperCase(),
                    path: slugifyWorkflowName(parameters.path || parsed.name || filename),
                    auth_required: false,
                    n8n_type: node.type
                };
            } else if (lobeyType === 'call_external_webhook') {
                config = {
                    url: parameters.url || '',
                    method: String(parameters.method || 'POST').toUpperCase(),
                    headers: parameters.headers || {},
                    body: parameters.body || null,
                    n8n_type: node.type
                };
            } else if (lobeyType === 'scheduled_cron') {
                config = {
                    cron_expression: parameters.rule?.interval?.[0]?.field && parameters.rule?.interval?.[0]?.expression
                        ? parameters.rule.interval[0].expression
                        : '0 8 * * 1-5',
                    n8n_type: node.type
                };
            }

            return {
                id,
                type: lobeyType,
                label: node.name || 'n8n Node',
                category: lobeyType.includes('trigger') ? 'trigger' : 'action',
                icon: lobeyType === 'webhook_trigger' ? 'zap' : (lobeyType === 'call_external_webhook' ? 'globe' : 'workflow'),
                color: lobeyType === 'webhook_trigger' ? '#10b981' : '#6366f1',
                x: snapToGrid(Number(position[0]) || index * 260),
                y: snapToGrid(Number(position[1]) || 240),
                disabled: Boolean(node.disabled),
                notes: 'Imported from n8n JSON',
                config
            };
        });

        const edges = [];
        const connections = parsed.connections && typeof parsed.connections === 'object' ? parsed.connections : {};
        Object.entries(connections).forEach(([sourceName, sourceOutputs]) => {
            const source = nameToId.get(sourceName);
            if (!source) return;
            const main = sourceOutputs?.main || [];
            main.forEach((branch, branchIndex) => {
                (Array.isArray(branch) ? branch : []).forEach((connection) => {
                    const target = nameToId.get(String(connection?.node || ''));
                    if (!target) return;
                    edges.push({
                        id: crypto.randomUUID(),
                        from_node: source,
                        to_node: target,
                        from_port: branchIndex === 0 ? 'out' : `branch_${branchIndex}`,
                        to_port: 'in'
                    });
                });
            });
        });

        const productionWebhook = parsed.settings?.lobeyProductionWebhook
            || parsed.settings?.productionWebhook
            || parsed.webhookUrl
            || '';
        const baseName = parsed.name || filename.replace(/\.n8n\.json$/i, '').replace(/\.json$/i, '') || 'Imported n8n Workflow';
        return hydrateAppRecord({
            id: '',
            name: `${baseName} (Imported)`,
            slug: slugifyWorkflowName(parsed.name || baseName),
            description: parsed.description || 'Imported from n8n workflow JSON',
            category: 'automation',
            icon: 'workflow',
            color: '#ff6d5a',
            status: 'draft',
            nodes,
            edges,
            settings: {
                ...(parsed.settings && typeof parsed.settings === 'object' ? parsed.settings : {}),
                n8n_import: true,
                lobeyProductionWebhook: productionWebhook
            }
        });
    }

    async function handleImportWorkflowJson(e) {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
            const text = await file.text();
            const parsed = JSON.parse(text);
            const imported = importWorkflowJson(parsed, file.name);
            if (hasCrampedOrOverlappingNodes(imported.nodes)) {
                computeTidyLayout(imported.nodes, imported.edges);
            }
            const endpoint = isTenantWorkspace ? '/api/v1/workflows/save' : '/api/v1/superadmin/workflows/save';
            const res = await apiCall(endpoint, {
                method: 'POST',
                body: buildSaveBody(imported, { isNew: true })
            });
            const created = hydrateAppRecord(res.workflow || res.app || imported);
            apps.unshift(created);
            toast.success('Workflow Imported', `${created.name} is ready on canvas.`);
            openAppCanvas(created.id);
        } catch (err) {
            toast.error('Import Failed', err.message || 'Invalid workflow JSON file.');
        } finally {
            e.target.value = '';
        }
    }

    // ========================================================================
    // 7. AUTHENTIC N8N CANVAS VIEW
    // ========================================================================
    function renderCanvasView() {
        if (!currentApp) return;
        const isActive = currentApp.status === 'active';
        const webhookNode = currentApp.nodes.find((n) => n.type === 'webhook_trigger');
        const webhookSlug = webhookNode?.config?.path || currentApp.slug || 'hook';

        container.innerHTML = `
            <div class="workflow-studio-root" id="wf-studio-root">
                <!-- Docked Top n8n Editor Header -->
                <header class="wf-editor-header">
                    <div class="wf-header-left">
                        <button type="button" id="wf-canvas-back-btn" class="wf-canvas-btn" data-tooltip="Back to Workflows" data-tooltip-pos="bottom">
                            ${renderIcon('arrow-left', { size: 16 })}
                        </button>
                        <span class="wf-app-icon-badge" style="width:28px;height:28px;border-radius:7px;background:${escapeHtml(currentApp.color || '#ff6d5a')};">
                            ${renderIcon(currentApp.icon || 'workflow', { size: 14 })}
                        </span>
                        <input type="text" id="wf-canvas-title-input" class="wf-title-input" value="${escapeHtml(currentApp.name)}" aria-label="Workflow name" />
                    </div>

                    <div class="wf-header-center">
                        <div class="wf-mode-tabs" role="tablist">
                            <button type="button" class="wf-mode-tab ${editorSubTab === 'editor' ? 'is-active' : ''}" data-subtab="editor">
                                ${renderIcon('workflow', { size: 13 })}
                                <span>Editor</span>
                            </button>
                            <button type="button" class="wf-mode-tab ${editorSubTab === 'executions' ? 'is-active' : ''}" data-subtab="executions">
                                ${renderIcon('clock', { size: 13 })}
                                <span>Executions</span>
                            </button>
                        </div>
                    </div>

                    <div class="wf-header-right">
                        ${isSuperadminMode && currentApp?.settings?.module_slug ? `
                            <button type="button" id="wf-canvas-mod-cfg-btn" class="wf-btn-ghost" style="padding:0.3rem 0.7rem; font-size:0.74rem;" title="Configure linked school module integration & revert mode">
                                ${renderIcon('sliders', { size: 13 })}
                                <span>Configure Module</span>
                            </button>
                        ` : ''}
                        ${typeof onOpenStandaloneApp === 'function' ? `
                            <button type="button" id="wf-open-native-app-btn" class="wf-btn-ghost" style="padding:0.3rem 0.7rem; font-size:0.74rem;" title="Switch to retained standalone native module UI">
                                ${renderIcon('undo', { size: 13 })}
                                <span>Open Classic Native App</span>
                            </button>
                        ` : ''}
                        ${webhookNode ? `
                            <div class="wf-webhook-chip d-none d-xl-inline-flex" title="${escapeHtml(`${window.location.origin}/api/v1/webhook/app/${webhookSlug}`)}">
                                <span>POST</span>
                                <code>/webhook/${escapeHtml(webhookSlug)}</code>
                                <button type="button" id="wf-copy-webhook-btn" class="wf-canvas-btn" style="width:22px;height:22px;" data-tooltip="Copy Webhook URL" data-tooltip-pos="bottom">
                                    ${renderIcon('copy', { size: 12 })}
                                </button>
                            </div>
                        ` : ''}

                        <button type="button" id="wf-canvas-active-toggle" class="wf-active-toggle ${isActive ? 'is-active' : ''}" aria-pressed="${isActive}">
                            <span id="wf-active-label">${isActive ? 'Active' : 'Inactive'}</span>
                            <span class="wf-switch-track"><span class="wf-switch-thumb"></span></span>
                        </button>

                        <button type="button" id="wf-save-app-btn" class="wf-save-btn ${isDirty ? 'is-dirty' : ''}">
                            ${isDirty ? `<span class="wf-save-dot"></span><span>Save</span>` : `${renderIcon('check', { size: 13 })}<span>Saved</span>`}
                        </button>

                        <button type="button" id="wf-header-more-btn" class="wf-canvas-btn" data-tooltip="More Options" data-tooltip-pos="bottom">
                            ${renderIcon('more-vertical', { size: 15 })}
                        </button>
                    </div>
                </header>

                <!-- Editor Body -->
                <div class="wf-editor-body">
                    ${editorSubTab === 'editor' ? renderEditorStageHtml() : renderExecutionsViewShellHtml()}
                </div>

                <!-- NDV Modal Mount (3-column Input | Parameters | Output) -->
                <div id="wf-ndv-mount"></div>
            </div>
        `;

        bindHeaderEvents();

        if (editorSubTab === 'editor') {
            setupCanvasInteraction();
            renderCanvasElements();
            renderCreatorDrawer();
            renderExecDock();
            updateUndoRedoButtons();
            if (inspectorNodeId) {
                renderNdvModal();
            }
        } else {
            loadAndRenderExecutionsTab();
        }
    }

    function renderEditorStageHtml() {
        return `
            <div class="wf-stage-wrap">
                <!-- Infinite Dotted Canvas -->
                <div class="wf-canvas-container" id="wf-canvas">
                    <div class="wf-canvas-world" id="wf-world">
                        <svg class="wf-svg-layer" id="wf-svg-layer" viewBox="-5000 -5000 10000 10000" width="10000" height="10000"></svg>
                        <div id="wf-nodes-layer"></div>
                        <div class="wf-edges-overlay" id="wf-edges-overlay"></div>
                    </div>

                    <!-- Empty Canvas Trigger Placeholder -->
                    <div class="wf-empty-first-step ${currentApp.nodes.length ? 'd-none' : ''}" id="wf-empty-step">
                        <button type="button" class="wf-empty-step-box" id="wf-empty-add-trigger">
                            ${renderIcon('plus', { size: 30 })}
                        </button>
                        <div class="fw-semibold small" style="color:var(--n8n-ink);">Add first step...</div>
                        <div class="wf-mono" style="font-size:0.7rem; color:var(--n8n-ink-muted);">Click + or press Tab to pick a trigger</div>
                    </div>

                    <!-- Top-Right Floating '+' Add Node FAB (Exact n8n Position) -->
                    <button type="button" id="wf-fab-add-node" class="wf-fab-add ${creatorOpen ? 'is-open' : ''}" data-tooltip="Add Node (Tab)" data-tooltip-pos="left">
                        ${renderIcon('plus', { size: 18 })}
                    </button>

                    <!-- Bottom-Right Minimap -->
                    <div class="wf-minimap ${showMinimap ? '' : 'is-hidden'}" id="wf-minimap" title="Click to pan canvas"></div>

                    <!-- Collision-Proof Bottom HUD: Left Zoom/Tidy Bar + Center Coral 'Test workflow' CTA -->
                    <div class="wf-bottom-hud">
                        <nav class="wf-canvas-nav-controls" aria-label="Canvas controls">
                            <button type="button" id="wf-zoom-fit" class="wf-canvas-btn" data-tooltip="Fit to Screen (1)" data-tooltip-pos="top">${renderIcon('expand', { size: 14 })}</button>
                            <button type="button" id="wf-zoom-in" class="wf-canvas-btn" data-tooltip="Zoom In (+)" data-tooltip-pos="top">${renderIcon('plus', { size: 14 })}</button>
                            <button type="button" id="wf-zoom-reset" class="wf-canvas-btn wf-zoom-readout" data-tooltip="Reset Zoom (0)" data-tooltip-pos="top">${Math.round(canvasZoom * 100)}%</button>
                            <button type="button" id="wf-zoom-out" class="wf-canvas-btn" data-tooltip="Zoom Out (-)" data-tooltip-pos="top">${MICRO_SVG.minus}</button>
                            <span class="wf-nav-divider"></span>
                            <button type="button" id="wf-tidy-btn" class="wf-canvas-btn" data-tooltip="Tidy Up Workflow (Shift+Alt+F)" data-tooltip-pos="top">${MICRO_SVG.tidy}</button>
                            <button type="button" id="wf-undo-btn" class="wf-canvas-btn" data-tooltip="Undo (Ctrl+Z)" data-tooltip-pos="top">${renderIcon('undo', { size: 14 })}</button>
                            <button type="button" id="wf-redo-btn" class="wf-canvas-btn" data-tooltip="Redo (Ctrl+Y)" data-tooltip-pos="top">${MICRO_SVG.redo}</button>
                            <span class="wf-nav-divider"></span>
                            <button type="button" id="wf-minimap-toggle" class="wf-canvas-btn ${showMinimap ? 'is-active' : ''}" data-tooltip="Toggle Minimap" data-tooltip-pos="top">${MICRO_SVG.map}</button>
                        </nav>

                        <div class="wf-execute-bar">
                            <button type="button" id="wf-execute-btn" class="wf-execute-cta" ${isExecuting ? 'disabled' : ''}>
                                ${renderIcon('play', { size: 14 })}
                                <span>${isExecuting ? 'Executing...' : 'Test workflow'}</span>
                                <span class="wf-kbd-chip d-none d-xl-inline">Ctrl \u21b5</span>
                            </button>
                            ${lastExecutionResult ? `
                                <button type="button" id="wf-toggle-dock-btn" class="wf-btn-ghost" style="background:var(--n8n-chrome-bg); box-shadow:0 6px 18px rgba(0,0,0,0.35);">
                                    ${renderIcon('file-text', { size: 14 })}
                                    <span>${execDockOpen ? 'Hide Output' : 'Output'}</span>
                                </button>
                            ` : ''}
                        </div>

                        <div class="wf-hud-spacer d-none d-lg-block"></div>
                    </div>
                </div>

                <!-- Docked Right-Side n8n Node Creator Drawer -->
                <aside class="wf-creator-drawer ${creatorOpen ? 'is-open' : ''}" id="wf-creator-drawer" aria-label="Node Creator"></aside>
            </div>

            <!-- Collapsible Bottom Execution Output Dock -->
            <section class="wf-exec-dock ${execDockOpen && lastExecutionResult ? '' : 'is-collapsed'}" id="wf-exec-dock"></section>
        `;
    }

    function bindHeaderEvents() {
        container.querySelector('#wf-canvas-back-btn')?.addEventListener('click', () => {
            if (isDirty) {
                confirmDialog({
                    title: 'Unsaved Changes',
                    message: 'Save changes to this workflow before returning to the list?',
                    confirmLabel: 'Save & Exit',
                    cancelLabel: 'Discard',
                    variant: 'primary',
                    onConfirm: async () => {
                        await saveCurrentApp();
                        activeView = 'catalog';
                        creatorOpen = false;
                        inspectorNodeId = null;
                        renderView();
                    },
                    onCancel: () => {
                        isDirty = false;
                        activeView = 'catalog';
                        creatorOpen = false;
                        inspectorNodeId = null;
                        renderView();
                    }
                });
            } else {
                activeView = 'catalog';
                creatorOpen = false;
                inspectorNodeId = null;
                renderView();
            }
        });

        const titleInput = container.querySelector('#wf-canvas-title-input');
        titleInput?.addEventListener('input', (e) => {
            currentApp.name = e.target.value;
            markDirty(true);
        });
        titleInput?.addEventListener('blur', () => {
            if (!currentApp.name.trim()) {
                currentApp.name = 'Untitled Workflow';
                titleInput.value = currentApp.name;
            }
        });

        container.querySelectorAll('.wf-mode-tab').forEach((tab) => {
            tab.addEventListener('click', () => {
                const next = tab.dataset.subtab;
                if (next === editorSubTab) return;
                editorSubTab = next;
                renderCanvasView();
            });
        });

        container.querySelector('#wf-canvas-active-toggle')?.addEventListener('click', async () => {
            const nextStatus = currentApp.status === 'active' ? 'draft' : 'active';
            currentApp.status = nextStatus;
            const btn = container.querySelector('#wf-canvas-active-toggle');
            const lbl = container.querySelector('#wf-active-label');
            btn?.classList.toggle('is-active', nextStatus === 'active');
            btn?.setAttribute('aria-pressed', String(nextStatus === 'active'));
            if (lbl) lbl.textContent = nextStatus === 'active' ? 'Active' : 'Inactive';
            await saveCurrentApp({ silent: true });
            toast.success('Workflow Status', nextStatus === 'active' ? 'Workflow activated.' : 'Workflow set to inactive draft.');
        });

        container.querySelector('#wf-save-app-btn')?.addEventListener('click', () => saveCurrentApp());
        container.querySelector('#wf-canvas-mod-cfg-btn')?.addEventListener('click', () => {
            if (currentApp?.settings?.module_slug) {
                openModuleIntegrationConfigDrawer(currentApp.settings.module_slug);
            }
        });
        container.querySelector('#wf-open-native-app-btn')?.addEventListener('click', () => {
            if (typeof onOpenStandaloneApp === 'function') onOpenStandaloneApp();
        });

        container.querySelector('#wf-copy-webhook-btn')?.addEventListener('click', () => {
            const wh = currentApp.nodes.find((n) => n.type === 'webhook_trigger');
            const slug = wh?.config?.path || currentApp.slug;
            const url = `${window.location.origin}/api/v1/webhook/app/${slug}`;
            navigator.clipboard?.writeText(url);
            toast.success('Webhook Copied', url);
        });

        container.querySelector('#wf-header-more-btn')?.addEventListener('click', (e) => {
            openMenu({
                trigger: e.currentTarget,
                width: 210,
                items: [
                    { label: 'Workflow Settings', icon: 'sliders', onSelect: openAppSettingsModal },
                    { label: 'Tidy Up Layout', icon: 'layers', onSelect: tidyUpWorkflow },
                    { label: 'Run as Mini-App', icon: 'play', onSelect: () => openInteractiveAppRunner(currentApp.id) },
                    { label: 'Duplicate Workflow', icon: 'copy', onSelect: () => duplicateApp(currentApp.id) },
                    { label: 'Export JSON', icon: 'download', onSelect: () => exportAppJson(currentApp) },
                    { type: 'divider' },
                    { label: 'Delete Workflow', icon: 'trash', danger: true, onSelect: () => deleteApp(currentApp.id) }
                ]
            });
        });
    }

    // ========================================================================
    // 8. CANVAS INTERACTION ENGINE (PAN, ZOOM, MULTI-DRAG, MARQUEE, REAL WIRES)
    // ========================================================================
    function clientToWorld(clientX, clientY) {
        const canvasEl = container.querySelector('#wf-canvas');
        if (!canvasEl) return { x: 0, y: 0 };
        const rect = canvasEl.getBoundingClientRect();
        return {
            x: (clientX - rect.left - canvasPan.x) / canvasZoom,
            y: (clientY - rect.top - canvasPan.y) / canvasZoom
        };
    }

    function applyWorldTransform() {
        const worldEl = container.querySelector('#wf-world');
        const canvasEl = container.querySelector('#wf-canvas');
        if (worldEl) {
            worldEl.style.transform = `translate3d(${canvasPan.x}px, ${canvasPan.y}px, 0) scale(${canvasZoom})`;
        }
        if (canvasEl) {
            const scaledGrid = Math.max(10, GRID_SIZE * canvasZoom);
            canvasEl.style.setProperty('--wf-grid-size', `${scaledGrid}px`);
            canvasEl.style.setProperty('--wf-grid-x', `${canvasPan.x}px`);
            canvasEl.style.setProperty('--wf-grid-y', `${canvasPan.y}px`);
        }
        renderMinimap();
    }

    function updateZoomLabel() {
        const lbl = container.querySelector('#wf-zoom-reset');
        if (lbl) lbl.textContent = `${Math.round(canvasZoom * 100)}%`;
    }

    function zoomAroundPoint(newZoom, clientX, clientY) {
        const canvasEl = container.querySelector('#wf-canvas');
        if (!canvasEl) return;
        const clamped = Math.min(2.2, Math.max(0.28, newZoom));
        const rect = canvasEl.getBoundingClientRect();
        const mx = clientX !== undefined ? (clientX - rect.left) : rect.width / 2;
        const my = clientY !== undefined ? (clientY - rect.top) : rect.height / 2;

        canvasPan.x = mx - (mx - canvasPan.x) * (clamped / canvasZoom);
        canvasPan.y = my - (my - canvasPan.y) * (clamped / canvasZoom);
        canvasZoom = clamped;
        applyWorldTransform();
        updateZoomLabel();
    }

    function fitViewToNodes() {
        const canvasEl = container.querySelector('#wf-canvas');
        if (!canvasEl || !currentApp?.nodes?.length) {
            canvasZoom = 1;
            canvasPan = { x: 80, y: 60 };
            applyWorldTransform();
            updateZoomLabel();
            return;
        }

        const rect = canvasEl.getBoundingClientRect();
        if (rect.width < 40 || rect.height < 40) return;

        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        currentApp.nodes.forEach((n) => {
            minX = Math.min(minX, n.x - 36);
            minY = Math.min(minY, n.y - 44);
            maxX = Math.max(maxX, n.x + NODE_W + 76);
            maxY = Math.max(maxY, n.y + NODE_H + 62);
        });

        const graphW = Math.max(200, maxX - minX);
        const graphH = Math.max(180, maxY - minY);

        const padX = creatorOpen ? 420 : 120;
        const availW = Math.max(260, rect.width - padX);
        const availH = Math.max(200, rect.height - 175);

        canvasZoom = Math.min(1.15, Math.max(0.35, Math.min(availW / graphW, availH / graphH)));
        const usableCenterX = creatorOpen ? (rect.width - 360) / 2 : rect.width / 2;
        const usableCenterY = rect.height / 2 - 26;

        canvasPan.x = usableCenterX - ((minX + maxX) / 2) * canvasZoom;
        canvasPan.y = usableCenterY - ((minY + maxY) / 2) * canvasZoom;

        applyWorldTransform();
        updateZoomLabel();
    }

    function tidyUpWorkflow() {
        if (!currentApp?.nodes?.length) return;
        pushUndoSnapshot();
        computeTidyLayout(currentApp.nodes, currentApp.edges);
        markDirty(true);
        renderCanvasElements();
        requestAnimationFrame(() => fitViewToNodes());
        toast.success('Workflow Tidied', 'Nodes aligned with uniform n8n spacing.');
    }

    function setupCanvasInteraction() {
        cleanupCanvasListeners();
        canvasAbortController = new AbortController();
        const { signal } = canvasAbortController;

        const canvasEl = container.querySelector('#wf-canvas');
        if (!canvasEl) return;

        // Canvas background mousedown -> Pan (or Shift+drag Marquee Select)
        canvasEl.addEventListener('mousedown', (e) => {
            const isBg = e.target === canvasEl
                || e.target.id === 'wf-world'
                || e.target.id === 'wf-svg-layer'
                || e.target.id === 'wf-nodes-layer';
            if (!isBg && e.button !== 1) return;

            // Deselect active selections on empty click
            if (!e.shiftKey) {
                selectedNodeIds.clear();
                selectedEdgeId = null;
                syncSelectionClasses();
            }

            if (e.shiftKey && e.button === 0 && !spacePressed) {
                const rect = canvasEl.getBoundingClientRect();
                marqueeStart = {
                    clientX: e.clientX,
                    clientY: e.clientY,
                    x: e.clientX - rect.left,
                    y: e.clientY - rect.top
                };
                return;
            }

            if (e.button === 0 || e.button === 1) {
                if (e.button === 1) e.preventDefault();
                isPanning = true;
                panStart = { x: e.clientX - canvasPan.x, y: e.clientY - canvasPan.y };
                canvasEl.classList.add('panning');
            }
        });

        // Wheel -> Smooth zoom at cursor (pinch/scroll)
        canvasEl.addEventListener('wheel', (e) => {
            e.preventDefault();
            const factor = e.deltaY < 0 ? 1.09 : 0.91;
            zoomAroundPoint(canvasZoom * factor, e.clientX, e.clientY);
        }, { passive: false });

        // Drag-and-drop from Node Creator directly onto canvas
        canvasEl.addEventListener('dragover', (e) => {
            if (e.dataTransfer?.types?.includes('application/x-lobey-node-type')) {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'copy';
            }
        });

        canvasEl.addEventListener('drop', (e) => {
            const nodeType = e.dataTransfer?.getData('application/x-lobey-node-type');
            if (!nodeType) return;
            e.preventDefault();
            const worldPt = clientToWorld(e.clientX, e.clientY);
            addComponentToCanvas(nodeType, {
                atX: snapToGrid(worldPt.x - NODE_W / 2),
                atY: snapToGrid(worldPt.y - NODE_H / 2),
                autoConnect: false
            });
        });

        // Window MouseMove
        window.addEventListener('mousemove', (e) => {
            if (!container.isConnected || !canvasEl.isConnected) {
                cleanupCanvasListeners();
                return;
            }

            if (isPanning) {
                canvasPan.x = e.clientX - panStart.x;
                canvasPan.y = e.clientY - panStart.y;
                applyWorldTransform();
                return;
            }

            if (marqueeStart) {
                updateMarqueeSelection(e, canvasEl);
                return;
            }

            if (isDraggingNodes && dragStartPositions.size > 0) {
                const rawDx = e.clientX - dragOriginClient.x;
                const rawDy = e.clientY - dragOriginClient.y;
                if (!dragMoved && Math.hypot(rawDx, rawDy) > 4) {
                    dragMoved = true;
                    pushUndoSnapshot();
                    dragStartPositions.forEach((_, nid) => {
                        container.querySelector(`#node-${CSS.escape(nid)}`)?.classList.add('is-dragging');
                    });
                }
                if (dragMoved) {
                    const dx = rawDx / canvasZoom;
                    const dy = rawDy / canvasZoom;
                    const freeDrag = e.altKey;
                    dragStartPositions.forEach((orig, nid) => {
                        const node = currentApp.nodes.find((n) => n.id === nid);
                        if (!node) return;
                        node.x = freeDrag ? Math.round(orig.x + dx) : snapToGrid(orig.x + dx);
                        node.y = freeDrag ? Math.round(orig.y + dy) : snapToGrid(orig.y + dy);
                        const el = container.querySelector(`#node-${CSS.escape(nid)}`);
                        if (el) {
                            el.style.left = `${node.x}px`;
                            el.style.top = `${node.y}px`;
                        }
                    });
                    markDirty(true);
                    renderWires();
                    renderMinimap();
                }
                return;
            }

            if (activeWireDrag) {
                const worldPt = clientToWorld(e.clientX, e.clientY);
                activeWireDrag.currentX = worldPt.x;
                activeWireDrag.currentY = worldPt.y;
                activeWireDrag.snapTarget = findSnapPort(worldPt.x, worldPt.y, activeWireDrag, e.clientX, e.clientY);
                highlightSnapTarget(activeWireDrag.snapTarget);
                renderActiveWire();
            }
        }, { signal });

        // Window MouseUp
        window.addEventListener('mouseup', (e) => {
            if (!container.isConnected || !canvasEl.isConnected) {
                cleanupCanvasListeners();
                return;
            }
            if (isPanning) {
                isPanning = false;
                canvasEl.classList.remove('panning');
            }
            if (marqueeStart) {
                finishMarqueeSelection(canvasEl);
            }
            if (isDraggingNodes) {
                dragStartPositions.forEach((_, nid) => {
                    container.querySelector(`#node-${CSS.escape(nid)}`)?.classList.remove('is-dragging');
                });
                isDraggingNodes = false;
                dragStartPositions.clear();
            }
            if (activeWireDrag) {
                finishWireDrag(e);
            }
        }, { signal });

        // Global Keyboard Shortcuts (scoped to canvas, disabled while typing in inputs)
        window.addEventListener('keydown', (e) => {
            if (!container.isConnected || !canvasEl.isConnected) {
                cleanupCanvasListeners();
                return;
            }
            if (activeView !== 'canvas' || editorSubTab !== 'editor') return;

            const tag = document.activeElement?.tagName;
            const isTyping = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || document.activeElement?.isContentEditable;

            if (e.key === 'Escape') {
                if (activeWireDrag) {
                    cancelWireDrag();
                    return;
                }
                if (inspectorNodeId) {
                    closeNdvModal();
                    return;
                }
                if (creatorOpen) {
                    closeCreatorDrawer();
                    return;
                }
                selectedNodeIds.clear();
                selectedEdgeId = null;
                syncSelectionClasses();
                return;
            }

            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
                e.preventDefault();
                saveCurrentApp();
                return;
            }

            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                e.preventDefault();
                runWorkflowExecution();
                return;
            }

            if (isTyping || inspectorNodeId) return;

            if (e.code === 'Space') {
                spacePressed = true;
                canvasEl.style.cursor = 'grab';
                return;
            }

            if (e.key === 'N' && e.shiftKey) {
                e.preventDefault();
                toggleCreatorDrawer();
                return;
            }

            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
                e.preventDefault();
                if (e.shiftKey) performRedo();
                else performUndo();
                return;
            }

            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
                e.preventDefault();
                performRedo();
                return;
            }

            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
                if (selectedNodeIds.size === 1) {
                    e.preventDefault();
                    duplicateNode(Array.from(selectedNodeIds)[0]);
                }
                return;
            }

            if (e.shiftKey && e.altKey && e.key.toLowerCase() === 'f') {
                e.preventDefault();
                tidyUpWorkflow();
                return;
            }

            if (e.key === 'Delete' || e.key === 'Backspace') {
                if (selectedEdgeId) {
                    e.preventDefault();
                    deleteEdge(selectedEdgeId);
                } else if (selectedNodeIds.size > 0) {
                    e.preventDefault();
                    deleteNodes(Array.from(selectedNodeIds));
                }
                return;
            }

            if (e.key === 'Enter' && selectedNodeIds.size === 1) {
                e.preventDefault();
                openNodeInspector(Array.from(selectedNodeIds)[0]);
                return;
            }

            if (e.key === '1') {
                fitViewToNodes();
            } else if (e.key === '0') {
                canvasZoom = 1;
                applyWorldTransform();
                updateZoomLabel();
            } else if (e.key === '+' || e.key === '=') {
                zoomAroundPoint(canvasZoom * 1.18);
            } else if (e.key === '-') {
                zoomAroundPoint(canvasZoom / 1.18);
            }
        }, { signal });

        window.addEventListener('keyup', (e) => {
            if (!container.isConnected || !canvasEl.isConnected) {
                cleanupCanvasListeners();
                return;
            }
            if (e.code === 'Space') {
                spacePressed = false;
                if (!isPanning) canvasEl.style.cursor = '';
            }
        }, { signal });

        // Floating Canvas Toolbar Buttons
        container.querySelector('#wf-fab-add-node')?.addEventListener('click', () => {
            if (creatorOpen) closeCreatorDrawer();
            else openCreatorDrawer(null);
        });
        container.querySelector('#wf-empty-add-trigger')?.addEventListener('click', () => {
            creatorCategory = 'trigger';
            openCreatorDrawer(null);
        });
        container.querySelector('#wf-execute-btn')?.addEventListener('click', runWorkflowExecution);
        container.querySelector('#wf-toggle-dock-btn')?.addEventListener('click', () => {
            execDockOpen = !execDockOpen;
            renderExecDock();
            const btn = container.querySelector('#wf-toggle-dock-btn span');
            if (btn) btn.textContent = execDockOpen ? 'Hide Output' : 'Output';
        });
        container.querySelector('#wf-zoom-in')?.addEventListener('click', () => zoomAroundPoint(canvasZoom * 1.18));
        container.querySelector('#wf-zoom-out')?.addEventListener('click', () => zoomAroundPoint(canvasZoom / 1.18));
        container.querySelector('#wf-zoom-reset')?.addEventListener('click', () => {
            canvasZoom = 1;
            applyWorldTransform();
            updateZoomLabel();
        });
        container.querySelector('#wf-zoom-fit')?.addEventListener('click', fitViewToNodes);
        container.querySelector('#wf-tidy-btn')?.addEventListener('click', tidyUpWorkflow);
        container.querySelector('#wf-undo-btn')?.addEventListener('click', performUndo);
        container.querySelector('#wf-redo-btn')?.addEventListener('click', performRedo);
        container.querySelector('#wf-minimap-toggle')?.addEventListener('click', () => {
            showMinimap = !showMinimap;
            container.querySelector('#wf-minimap')?.classList.toggle('is-hidden', !showMinimap);
            container.querySelector('#wf-minimap-toggle')?.classList.toggle('is-active', showMinimap);
            if (showMinimap) renderMinimap();
        });

        applyWorldTransform();
    }

    function updateMarqueeSelection(e, canvasEl) {
        const rect = canvasEl.getBoundingClientRect();
        const curX = e.clientX - rect.left;
        const curY = e.clientY - rect.top;
        const left = Math.min(marqueeStart.x, curX);
        const top = Math.min(marqueeStart.y, curY);
        const width = Math.abs(curX - marqueeStart.x);
        const height = Math.abs(curY - marqueeStart.y);

        let box = canvasEl.querySelector('.wf-marquee-box');
        if (!box) {
            box = document.createElement('div');
            box.className = 'wf-marquee-box';
            canvasEl.appendChild(box);
        }
        box.style.left = `${left}px`;
        box.style.top = `${top}px`;
        box.style.width = `${width}px`;
        box.style.height = `${height}px`;

        const wLeft = (left - canvasPan.x) / canvasZoom;
        const wTop = (top - canvasPan.y) / canvasZoom;
        const wRight = (left + width - canvasPan.x) / canvasZoom;
        const wBottom = (top + height - canvasPan.y) / canvasZoom;

        selectedNodeIds.clear();
        currentApp.nodes.forEach((n) => {
            if (n.x + NODE_W >= wLeft && n.x <= wRight && n.y + NODE_H >= wTop && n.y <= wBottom) {
                selectedNodeIds.add(n.id);
            }
        });
        syncSelectionClasses();
    }

    function finishMarqueeSelection(canvasEl) {
        canvasEl.querySelector('.wf-marquee-box')?.remove();
        marqueeStart = null;
    }

    function syncSelectionClasses() {
        container.querySelectorAll('.wf-node').forEach((el) => {
            el.classList.toggle('selected', selectedNodeIds.has(el.dataset.nid));
        });
        container.querySelectorAll('.wf-wire-group').forEach((g) => {
            g.classList.toggle('is-selected', g.dataset.edgeId === selectedEdgeId);
        });
    }

    // ========================================================================
    // 9. AUTHENTIC N8N NODE TILES & TRAILING '+' STUBS RENDERING
    // ========================================================================
    function renderCanvasElements() {
        const nodesLayer = container.querySelector('#wf-nodes-layer');
        const emptyStep = container.querySelector('#wf-empty-step');
        if (!nodesLayer || !currentApp) return;

        emptyStep?.classList.toggle('d-none', currentApp.nodes.length > 0);

        // Track which output ports already have outgoing connections
        const connectedPorts = new Set();
        currentApp.edges.forEach((e) => {
            connectedPorts.add(`${e.from_node}:${e.from_port || 'out'}`);
        });

        nodesLayer.innerHTML = currentApp.nodes.map((node) => {
            const spec = getComponentSpec(node);
            const trigger = isTriggerNode(node);
            const isSelected = selectedNodeIds.has(node.id);
            const nodeResult = lastExecutionResult?.node_results?.[node.id];

            let statusClass = '';
            let cornerBadge = '';
            let timingPill = '';

            if (isExecuting) {
                statusClass = 'node-running';
            } else if (nodeResult) {
                if (nodeResult.status === 'success') {
                    statusClass = 'node-success';
                    cornerBadge = `<span class="wf-tile-status-badge is-success" title="Succeeded in ${nodeResult.duration_ms || 1}ms">\u2713</span>`;
                    const outData = nodeResult.output ?? nodeResult.output_payload;
                    const count = Array.isArray(outData?.rows) ? outData.rows.length : (Array.isArray(outData) ? outData.length : 1);
                    timingPill = `<div class="wf-node-timing is-success">${count} ${count === 1 ? 'item' : 'items'} \u00b7 ${nodeResult.duration_ms || 1}ms</div>`;
                } else if (nodeResult.status === 'error') {
                    statusClass = 'node-error';
                    cornerBadge = `<span class="wf-tile-status-badge is-error" title="${escapeHtml(nodeResult.error || 'Error')}">!</span>`;
                    timingPill = `<div class="wf-node-timing is-error">Error</div>`;
                } else if (nodeResult.status === 'skipped') {
                    cornerBadge = `<span class="wf-tile-status-badge is-skipped" title="Deactivated \u2014 skipped">-</span>`;
                }
            }

            const hasInput = !trigger;
            const outPorts = getOutputPorts(node);
            const isMultiOut = outPorts.length > 1;

            const outputPortsHtml = outPorts.map((p) => {
                const py = getOutputPortLocalY(node, p.id);
                const portClass = p.id === 'true' ? 'port-true' : (p.id === 'false' ? 'port-false' : '');
                const isConnected = connectedPorts.has(`${node.id}:${p.id}`);

                return `
                    <div class="wf-port output-port ${portClass}"
                         style="top:${py}px;"
                         data-nid="${escapeHtml(node.id)}"
                         data-port="${escapeHtml(p.id)}"
                         data-tooltip="Drag to connect (${escapeHtml(p.label)})"
                         data-tooltip-pos="top"></div>
                    ${isMultiOut ? `
                        <span class="wf-out-port-tag ${p.id === 'true' ? 'is-true' : 'is-false'}" style="top:${p.id === 'false' ? (py + 15) : (py - 15)}px;">
                            ${escapeHtml(p.id)}
                        </span>
                    ` : ''}
                    ${!isConnected ? `
                        <div class="wf-port-stub ${isMultiOut ? 'is-branch' : ''}" style="top:${py}px;">
                            <span class="wf-port-stub-line"></span>
                            <button type="button" class="wf-port-stub-btn" data-from-nid="${escapeHtml(node.id)}" data-from-port="${escapeHtml(p.id)}" title="Add next node">
                                ${renderIcon('plus', { size: 12 })}
                            </button>
                        </div>
                    ` : ''}
                `;
            }).join('');

            return `
                <div class="wf-node ${trigger ? 'is-trigger' : ''} ${isSelected ? 'selected' : ''} ${statusClass} ${node.disabled ? 'is-disabled' : ''}"
                     id="node-${escapeHtml(node.id)}"
                     data-nid="${escapeHtml(node.id)}"
                     style="left:${node.x}px; top:${node.y}px;">

                    <!-- Iconic Trigger Bolt -->
                    ${trigger ? `<span class="wf-trigger-bolt" title="Trigger Node">${MICRO_SVG.bolt}</span>` : ''}

                    <!-- Floating Hover Action Bar Above Node -->
                    <div class="wf-node-actions">
                        <button type="button" class="wf-node-act-btn is-play wf-act-run" data-nid="${escapeHtml(node.id)}" title="Test step">
                            ${renderIcon('play', { size: 12 })}
                        </button>
                        <button type="button" class="wf-node-act-btn wf-act-toggle" data-nid="${escapeHtml(node.id)}" title="${node.disabled ? 'Activate node' : 'Deactivate node'}">
                            ${MICRO_SVG.power}
                        </button>
                        <button type="button" class="wf-node-act-btn wf-act-edit" data-nid="${escapeHtml(node.id)}" title="Configure node (Double-click)">
                            ${renderIcon('sliders', { size: 12 })}
                        </button>
                        <button type="button" class="wf-node-act-btn is-danger wf-act-del" data-nid="${escapeHtml(node.id)}" title="Delete node">
                            ${renderIcon('trash', { size: 12 })}
                        </button>
                        <button type="button" class="wf-node-act-btn wf-node-menu-btn" data-nid="${escapeHtml(node.id)}" title="More actions">
                            ${renderIcon('more-vertical', { size: 12 })}
                        </button>
                    </div>

                    <!-- Uniform 96x96 Square / D-Shape Tile -->
                    <div class="wf-node-tile" data-nid="${escapeHtml(node.id)}">
                        <div class="wf-node-icon-wrap" style="background:${escapeHtml(spec.color)}22; color:${escapeHtml(spec.color)}; border:1px solid ${escapeHtml(spec.color)}44;">
                            ${renderIcon(spec.icon, { size: 26 })}
                        </div>
                        ${node.disabled ? `<span class="wf-node-disabled-tag">OFF</span>` : ''}
                        ${cornerBadge}
                    </div>

                    <!-- Input Handle (Vertical n8n Capsule Bar) -->
                    ${hasInput ? `
                        <div class="wf-port input-port"
                             data-nid="${escapeHtml(node.id)}"
                             data-port="in"
                             data-tooltip="Input"
                             data-tooltip-pos="left"></div>
                    ` : ''}

                    <!-- Output Sockets & Trailing '+' Stubs -->
                    ${outputPortsHtml}

                    <!-- Centered Caption Below Tile -->
                    <div class="wf-node-caption" data-nid="${escapeHtml(node.id)}">
                        <div class="wf-node-name">${escapeHtml(node.label || spec.label)}</div>
                        <div class="wf-node-sub">${escapeHtml(getNodeCompactSummary(node, spec))}</div>
                        ${timingPill}
                    </div>
                </div>
            `;
        }).join('');

        bindNodeEvents();
        renderWires();
        renderMinimap();
    }

    function getNodeCompactSummary(node, spec) {
        const c = node.config || {};
        switch (node.type) {
            case 'webhook_trigger':
                return `${c.method || 'POST'} /${c.path || currentApp?.slug || 'hook'}`;
            case 'scheduled_cron':
            case 'schedule_trigger':
                return `cron: ${c.cron_expression || '0 8 * * 1-5'}`;
            case 'manual_trigger':
                return 'Click Test workflow';
            case 'form_trigger':
                return `${(c.fields || []).length} form field(s)`;
            case 'student_admitted':
                return `status: ${c.target_status || 'active'}`;
            case 'fee_receipt_minted':
                return Number(c.min_amount) > 0 ? `min \u20a6${Number(c.min_amount).toLocaleString()}` : 'any receipt';
            case 'paystack_webhook_verified':
                return c.event_type || 'charge.success';
            case 'student_marked_absent':
                return `${c.consecutive_days || 1}+ absent day(s)`;
            case 'term_results_locked':
                return `term: ${c.term || 'current'}`;
            case 'if_else_condition':
            case 'condition':
                return `${c.operator || '>='} ${c.value ?? ''}`;
            case 'filter_records':
                return `${c.filter_field || 'status'} = ${c.match_value || 'active'}`;
            case 'delay_wait':
            case 'delay':
                return `wait ${c.delay_seconds ?? c.seconds ?? 1}s`;
            case 'transform_code':
                return 'JavaScript';
            case 'send_school_email':
                return c.subject || 'SMTP email';
            case 'call_external_webhook':
            case 'http_request': {
                const urlShort = String(c.url || '').replace(/^https?:\/\//, '');
                return `${c.method || 'POST'} ${urlShort || 'endpoint'}`;
            }
            case 'run_gemini_ai':
            case 'ai_prompt':
                return 'Gemini AI';
            case 'db_query':
                return `SELECT ${c.entity || 'records'}`;
            case 'db_action':
                return c.action || 'audit log';
            case 'notification':
                return `${c.severity || 'info'} \u00b7 ${c.channel || 'banner'}`;
            case 'mint_official_receipt_pdf':
                return c.receipt_format || 'A4_duplex';
            case 'post_ledger_adjustment':
                return `${c.entry_type || 'credit'} \u20a6${c.amount || 0}`;
            case 'response_view':
                return c.title || 'App card';
            default:
                if (String(node.type || '').startsWith('module_')) {
                    return `${c.resource || 'record'} : ${c.operation || 'sync'}`;
                }
                return spec.categoryLabel || 'Step';
        }
    }

    function bindNodeEvents() {
        container.querySelectorAll('.wf-node').forEach((nodeEl) => {
            const nid = nodeEl.dataset.nid;
            const tile = nodeEl.querySelector('.wf-node-tile');
            const caption = nodeEl.querySelector('.wf-node-caption');

            // Dragging anywhere on tile
            tile?.addEventListener('mousedown', (e) => {
                if (e.button !== 0 || spacePressed) return;
                e.stopPropagation();

                selectedEdgeId = null;
                if (e.shiftKey || e.ctrlKey || e.metaKey) {
                    if (selectedNodeIds.has(nid)) selectedNodeIds.delete(nid);
                    else selectedNodeIds.add(nid);
                } else if (!selectedNodeIds.has(nid)) {
                    selectedNodeIds.clear();
                    selectedNodeIds.add(nid);
                }
                syncSelectionClasses();

                isDraggingNodes = true;
                dragMoved = false;
                dragOriginClient = { x: e.clientX, y: e.clientY };
                dragStartPositions.clear();
                selectedNodeIds.forEach((id) => {
                    const n = currentApp.nodes.find((item) => item.id === id);
                    if (n) dragStartPositions.set(id, { x: n.x, y: n.y });
                });
            });

            // Double-click tile OR caption opens authentic 3-column NDV inspector
            tile?.addEventListener('dblclick', (e) => {
                e.stopPropagation();
                openNodeInspector(nid);
            });
            caption?.addEventListener('dblclick', (e) => {
                e.stopPropagation();
                openNodeInspector(nid);
            });
            caption?.addEventListener('click', (e) => {
                e.stopPropagation();
                selectedNodeIds.clear();
                selectedNodeIds.add(nid);
                syncSelectionClasses();
            });

            // Hover Action Bar Buttons
            nodeEl.querySelector('.wf-act-run')?.addEventListener('click', (e) => {
                e.stopPropagation();
                testNodeSolo(nid);
            });

            nodeEl.querySelector('.wf-act-toggle')?.addEventListener('click', (e) => {
                e.stopPropagation();
                toggleNodeDisabled(nid);
            });

            nodeEl.querySelector('.wf-act-edit')?.addEventListener('click', (e) => {
                e.stopPropagation();
                openNodeInspector(nid);
            });

            nodeEl.querySelector('.wf-act-del')?.addEventListener('click', (e) => {
                e.stopPropagation();
                deleteNodes([nid]);
            });

            nodeEl.querySelector('.wf-node-menu-btn')?.addEventListener('click', (e) => {
                e.stopPropagation();
                const node = currentApp.nodes.find((n) => n.id === nid);
                openMenu({
                    trigger: e.currentTarget,
                    width: 195,
                    items: [
                        { label: 'Open Parameters', icon: 'sliders', onSelect: () => openNodeInspector(nid) },
                        { label: 'Test Step', icon: 'play', onSelect: () => testNodeSolo(nid) },
                        { label: node?.disabled ? 'Activate Node' : 'Deactivate Node', icon: node?.disabled ? 'eye' : 'eye-off', onSelect: () => toggleNodeDisabled(nid) },
                        { label: 'Duplicate Node', icon: 'copy', onSelect: () => duplicateNode(nid) },
                        { label: 'Disconnect Wires', icon: 'x', onSelect: () => disconnectNodeWires(nid) },
                        { type: 'divider' },
                        { label: 'Delete Node', icon: 'trash', danger: true, onSelect: () => deleteNodes([nid]) }
                    ]
                });
            });
        });

        // Trailing '+' Stub Buttons -> Open Creator pre-wired to exact output port!
        container.querySelectorAll('.wf-port-stub-btn').forEach((btn) => {
            btn.addEventListener('mousedown', (e) => e.stopPropagation());
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                openCreatorDrawer({
                    fromNode: btn.dataset.fromNid,
                    fromPort: btn.dataset.fromPort || 'out'
                });
            });
        });

        // Real Connector Drag: Start from Output Port
        container.querySelectorAll('.wf-port.output-port').forEach((portEl) => {
            portEl.addEventListener('mousedown', (e) => {
                if (e.button !== 0) return;
                e.stopPropagation();
                const fromNode = portEl.dataset.nid;
                const fromPort = portEl.dataset.port || 'out';
                const node = currentApp.nodes.find((n) => n.id === fromNode);
                if (!node) return;
                const pos = getOutputPortWorld(node, fromPort);
                startWireDrag({ direction: 'out', fromNode, fromPort, startX: pos.x, startY: pos.y });
            });
        });

        // Real Connector Drag: Reverse Start from Input Port
        container.querySelectorAll('.wf-port.input-port').forEach((portEl) => {
            portEl.addEventListener('mousedown', (e) => {
                if (e.button !== 0) return;
                e.stopPropagation();
                const toNode = portEl.dataset.nid;
                const toPort = portEl.dataset.port || 'in';
                const node = currentApp.nodes.find((n) => n.id === toNode);
                if (!node) return;
                const pos = getInputPortWorld(node);
                startWireDrag({ direction: 'in', fromNode: toNode, fromPort: toPort, startX: pos.x, startY: pos.y });
            });
        });
    }

    // ========================================================================
    // 10. REAL SVG CONNECTOR WIRES, ARROWHEADS, MAGNETIC SNAP & EDGE CONTROLS
    // ========================================================================
    function getEdgeExecutionMeta(edge) {
        if (!lastExecutionResult?.node_results) return { executed: false, count: 0 };
        const srcRes = lastExecutionResult.node_results[edge.from_node];
        const dstRes = lastExecutionResult.node_results[edge.to_node];
        if (!srcRes || srcRes.status !== 'success' || !dstRes) return { executed: false, count: 0 };

        const activePort = srcRes.active_port || 'out';
        const edgePort = edge.from_port || 'out';
        if (activePort !== 'out' && edgePort !== 'out' && activePort !== edgePort) {
            return { executed: false, count: 0 };
        }
        const outData = srcRes.output ?? srcRes.output_payload;
        const count = Array.isArray(outData?.rows) ? outData.rows.length : (Array.isArray(outData) ? outData.length : 1);
        return { executed: true, count };
    }

    function renderWires() {
        const svgLayer = container.querySelector('#wf-svg-layer');
        const overlayLayer = container.querySelector('#wf-edges-overlay');
        if (!svgLayer || !overlayLayer || !currentApp) return;

        const nodeMap = new Map(currentApp.nodes.map((n) => [n.id, n]));

        const defsHtml = `
            <defs>
                <marker id="wf-arrow-default" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
                    <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="#828899" />
                </marker>
                <marker id="wf-arrow-hover" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                    <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="#ff6d5a" />
                </marker>
                <marker id="wf-arrow-success" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
                    <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="#22c55e" />
                </marker>
                <marker id="wf-arrow-true" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
                    <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="#3f9c67" />
                </marker>
                <marker id="wf-arrow-false" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
                    <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="#b98331" />
                </marker>
            </defs>
        `;

        const svgGroups = [];
        const overlayControls = [];

        currentApp.edges.forEach((edge) => {
            const fromNode = nodeMap.get(edge.from_node);
            const toNode = nodeMap.get(edge.to_node);
            if (!fromNode || !toNode) return;

            const p1 = getOutputPortWorld(fromNode, edge.from_port || 'out');
            const p2 = getInputPortWorld(toNode);
            // Pull endpoint back by 4px so arrowhead kisses the input handle crisply
            const geom = computeConnectorGeometry(p1.x, p1.y, p2.x - 4, p2.y);

            const execMeta = getEdgeExecutionMeta(edge);
            const isTrue = edge.from_port === 'true';
            const isFalse = edge.from_port === 'false';
            const isSelected = selectedEdgeId === edge.id;
            const isHovered = hoveredEdgeId === edge.id;

            let pathClass = 'wf-wire-path';
            let markerUrl = 'url(#wf-arrow-default)';

            if (isExecuting) {
                pathClass += ' wire-active';
                markerUrl = 'url(#wf-arrow-hover)';
            } else if (execMeta.executed) {
                pathClass += ' wire-executed';
                markerUrl = 'url(#wf-arrow-success)';
            } else if (isTrue) {
                pathClass += ' wire-branch-true';
                markerUrl = 'url(#wf-arrow-true)';
            } else if (isFalse) {
                pathClass += ' wire-branch-false';
                markerUrl = 'url(#wf-arrow-false)';
            }

            if (isHovered || isSelected) {
                markerUrl = 'url(#wf-arrow-hover)';
            }

            svgGroups.push(`
                <g class="wf-wire-group ${isSelected ? 'is-selected' : ''} ${isHovered ? 'is-hovered' : ''}" data-edge-id="${escapeHtml(edge.id)}">
                    <path d="${geom.d}" class="wf-wire-hit" />
                    <path d="${geom.d}" class="${pathClass}" marker-end="${markerUrl}" />
                </g>
            `);

            overlayControls.push(`
                <div class="wf-edge-midpoint ${isHovered || isSelected ? 'is-visible' : ''}"
                     data-edge-mid="${escapeHtml(edge.id)}"
                     style="left:${geom.midX}px; top:${geom.midY}px;">
                    <div class="wf-edge-actions">
                        <button type="button" class="wf-edge-btn is-insert" data-insert-edge="${escapeHtml(edge.id)}" title="Insert node here">
                            ${renderIcon('plus', { size: 12 })}
                        </button>
                        <button type="button" class="wf-edge-btn is-delete" data-del-edge="${escapeHtml(edge.id)}" title="Disconnect wire">
                            ${renderIcon('trash', { size: 11 })}
                        </button>
                    </div>
                    ${execMeta.executed ? `
                        <span class="wf-edge-item-pill">${execMeta.count} ${execMeta.count === 1 ? 'item' : 'items'}</span>
                    ` : ''}
                </div>
            `);
        });

        svgLayer.innerHTML = defsHtml + svgGroups.join('');
        overlayLayer.innerHTML = overlayControls.join('');

        // Wire hover/select bindings (synchronized between SVG wire & midpoint toolbar)
        svgLayer.querySelectorAll('.wf-wire-group').forEach((g) => {
            const eid = g.dataset.edgeId;
            g.addEventListener('mouseenter', () => setHoveredEdge(eid));
            g.addEventListener('mouseleave', () => {
                if (hoveredEdgeId === eid) setHoveredEdge(null);
            });
            g.addEventListener('click', (e) => {
                e.stopPropagation();
                selectedNodeIds.clear();
                selectedEdgeId = selectedEdgeId === eid ? null : eid;
                syncSelectionClasses();
                renderWires();
            });
        });

        overlayLayer.querySelectorAll('.wf-edge-midpoint').forEach((mid) => {
            const eid = mid.dataset.edgeMid;
            mid.addEventListener('mouseenter', () => setHoveredEdge(eid));
            mid.addEventListener('mouseleave', () => {
                if (hoveredEdgeId === eid) setHoveredEdge(null);
            });
        });

        overlayLayer.querySelectorAll('[data-insert-edge]').forEach((btn) => {
            btn.addEventListener('mousedown', (e) => e.stopPropagation());
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                openCreatorDrawer({ insertEdgeId: btn.dataset.insertEdge });
            });
        });

        overlayLayer.querySelectorAll('[data-del-edge]').forEach((btn) => {
            btn.addEventListener('mousedown', (e) => e.stopPropagation());
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                deleteEdge(btn.dataset.delEdge);
            });
        });

        if (activeWireDrag) {
            renderActiveWire();
        }
    }

    function setHoveredEdge(eid) {
        hoveredEdgeId = eid;
        container.querySelectorAll('.wf-wire-group').forEach((g) => {
            const match = g.dataset.edgeId === eid;
            g.classList.toggle('is-hovered', match);
            const path = g.querySelector('.wf-wire-path');
            if (path && match) path.setAttribute('marker-end', 'url(#wf-arrow-hover)');
        });
        container.querySelectorAll('.wf-edge-midpoint').forEach((m) => {
            const id = m.dataset.edgeMid;
            m.classList.toggle('is-visible', id === eid || id === selectedEdgeId);
        });
    }

    function startWireDrag(dragInit) {
        activeWireDrag = {
            ...dragInit,
            currentX: dragInit.startX,
            currentY: dragInit.startY,
            snapTarget: null
        };
        const canvasEl = container.querySelector('#wf-canvas');
        canvasEl?.classList.add('wiring');

        // Highlight all valid drop candidate ports
        if (dragInit.direction === 'out') {
            container.querySelectorAll('.wf-port.input-port').forEach((p) => {
                if (p.dataset.nid !== dragInit.fromNode) {
                    p.classList.add('is-drop-candidate');
                }
            });
        } else {
            container.querySelectorAll('.wf-port.output-port').forEach((p) => {
                if (p.dataset.nid !== dragInit.fromNode) {
                    p.classList.add('is-drop-candidate');
                }
            });
        }
        renderActiveWire();
    }

    function findSnapPort(worldX, worldY, drag, clientX, clientY) {
        let best = null;
        let bestDist = SNAP_RADIUS;

        if (drag.direction === 'out') {
            // 1. Magnetic snap to nearest input port
            currentApp.nodes.forEach((n) => {
                if (n.id === drag.fromNode || isTriggerNode(n)) return;
                const pos = getInputPortWorld(n);
                const d = Math.hypot(worldX - pos.x, worldY - pos.y);
                if (d < bestDist) {
                    bestDist = d;
                    best = { nodeId: n.id, portId: 'in', x: pos.x, y: pos.y };
                }
            });
            // 2. Also snap if cursor is directly over any valid non-trigger node tile!
            if (!best) {
                const overTile = document.elementFromPoint(clientX, clientY)?.closest('.wf-node-tile');
                const targetId = overTile?.dataset.nid;
                if (targetId && targetId !== drag.fromNode) {
                    const targetNode = currentApp.nodes.find((n) => n.id === targetId);
                    if (targetNode && !isTriggerNode(targetNode)) {
                        const pos = getInputPortWorld(targetNode);
                        best = { nodeId: targetNode.id, portId: 'in', x: pos.x, y: pos.y };
                    }
                }
            }
        } else {
            // Reverse drag: snap to nearest output port
            currentApp.nodes.forEach((n) => {
                if (n.id === drag.fromNode) return;
                getOutputPorts(n).forEach((p) => {
                    const pos = getOutputPortWorld(n, p.id);
                    const d = Math.hypot(worldX - pos.x, worldY - pos.y);
                    if (d < bestDist) {
                        bestDist = d;
                        best = { nodeId: n.id, portId: p.id, x: pos.x, y: pos.y };
                    }
                });
            });
        }
        return best;
    }

    function highlightSnapTarget(snap) {
        container.querySelectorAll('.wf-port.is-snap-target').forEach((p) => p.classList.remove('is-snap-target'));
        if (!snap) return;
        const selector = activeWireDrag?.direction === 'out'
            ? `.wf-port.input-port[data-nid="${CSS.escape(snap.nodeId)}"]`
            : `.wf-port.output-port[data-nid="${CSS.escape(snap.nodeId)}"][data-port="${CSS.escape(snap.portId)}"]`;
        container.querySelector(selector)?.classList.add('is-snap-target');
    }

    function renderActiveWire() {
        const svgLayer = container.querySelector('#wf-svg-layer');
        if (!svgLayer || !activeWireDrag) return;

        let activePath = svgLayer.querySelector('#wf-dragging-wire');
        if (!activePath) {
            activePath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
            activePath.setAttribute('id', 'wf-dragging-wire');
            svgLayer.appendChild(activePath);
        }

        const snapped = Boolean(activeWireDrag.snapTarget);
        activePath.setAttribute('class', `wf-wire-path wire-dragging ${snapped ? 'is-snapped' : ''}`);
        activePath.setAttribute('marker-end', snapped ? 'url(#wf-arrow-success)' : 'url(#wf-arrow-hover)');

        const endX = snapped ? activeWireDrag.snapTarget.x : activeWireDrag.currentX;
        const endY = snapped ? activeWireDrag.snapTarget.y : activeWireDrag.currentY;

        const geom = activeWireDrag.direction === 'out'
            ? computeConnectorGeometry(activeWireDrag.startX, activeWireDrag.startY, endX, endY)
            : computeConnectorGeometry(endX, endY, activeWireDrag.startX, activeWireDrag.startY);

        activePath.setAttribute('d', geom.d);
    }

    function cancelWireDrag() {
        container.querySelector('#wf-svg-layer #wf-dragging-wire')?.remove();
        container.querySelector('#wf-canvas')?.classList.remove('wiring');
        container.querySelectorAll('.wf-port.is-drop-candidate, .wf-port.is-snap-target').forEach((p) => {
            p.classList.remove('is-drop-candidate', 'is-snap-target');
        });
        activeWireDrag = null;
    }

    function finishWireDrag(e) {
        const drag = activeWireDrag;
        cancelWireDrag();
        if (!drag || !currentApp) return;

        if (drag.snapTarget) {
            const from_node = drag.direction === 'out' ? drag.fromNode : drag.snapTarget.nodeId;
            const from_port = drag.direction === 'out' ? drag.fromPort : drag.snapTarget.portId;
            const to_node = drag.direction === 'out' ? drag.snapTarget.nodeId : drag.fromNode;
            const to_port = drag.direction === 'out' ? drag.snapTarget.portId : drag.fromPort;

            if (from_node !== to_node) {
                const exists = currentApp.edges.some(
                    (ed) => ed.from_node === from_node && ed.from_port === from_port && ed.to_node === to_node && ed.to_port === to_port
                );
                if (!exists) {
                    pushUndoSnapshot();
                    currentApp.edges.push({
                        id: `edge_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
                        from_node,
                        from_port,
                        to_node,
                        to_port
                    });
                    markDirty(true);
                    renderCanvasElements();
                    toast.success('Connected', 'Nodes linked with a live connector.');
                }
            }
            return;
        }

        // Signature n8n drop-on-empty-canvas: open Node Creator to create & auto-connect right at drop point!
        const dragDist = Math.hypot(drag.currentX - drag.startX, drag.currentY - drag.startY);
        if (drag.direction === 'out' && dragDist > 34) {
            const worldPt = clientToWorld(e.clientX, e.clientY);
            openCreatorDrawer({
                fromNode: drag.fromNode,
                fromPort: drag.fromPort,
                dropX: snapToGrid(worldPt.x),
                dropY: snapToGrid(worldPt.y - NODE_H / 2)
            });
        }
    }

    function deleteEdge(edgeId) {
        if (!currentApp) return;
        const before = currentApp.edges.length;
        pushUndoSnapshot();
        currentApp.edges = currentApp.edges.filter((e) => e.id !== edgeId);
        if (currentApp.edges.length !== before) {
            if (selectedEdgeId === edgeId) selectedEdgeId = null;
            if (hoveredEdgeId === edgeId) hoveredEdgeId = null;
            markDirty(true);
            renderCanvasElements();
            toast.info('Disconnected', 'Connector removed.');
        }
    }

    function disconnectNodeWires(nid) {
        pushUndoSnapshot();
        currentApp.edges = currentApp.edges.filter((e) => e.from_node !== nid && e.to_node !== nid);
        markDirty(true);
        renderCanvasElements();
        toast.info('Disconnected', 'Removed all connectors on this node.');
    }

    function toggleNodeDisabled(nid) {
        const node = currentApp.nodes.find((n) => n.id === nid);
        if (!node) return;
        pushUndoSnapshot();
        node.disabled = !node.disabled;
        markDirty(true);
        renderCanvasElements();
        toast.info(node.disabled ? 'Node Deactivated' : 'Node Activated', `${node.label} is now ${node.disabled ? 'disabled' : 'active'}.`);
    }

    function duplicateNode(nid) {
        const node = currentApp.nodes.find((n) => n.id === nid);
        if (!node) return;
        pushUndoSnapshot();
        const cloneId = `node_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
        const slot = findNonOverlappingSlot(currentApp.nodes, node.x + 40, node.y + ROW_STRIDE);
        const clone = JSON.parse(JSON.stringify(node));
        clone.id = cloneId;
        clone.label = `${node.label} (Copy)`;
        clone.x = slot.x;
        clone.y = slot.y;
        currentApp.nodes.push(clone);
        selectedNodeIds.clear();
        selectedNodeIds.add(cloneId);
        markDirty(true);
        renderCanvasElements();
        toast.info('Node Duplicated', `${clone.label} added.`);
    }

    function deleteNodes(nids) {
        if (!nids.length) return;
        const set = new Set(nids);
        pushUndoSnapshot();
        currentApp.nodes = currentApp.nodes.filter((n) => !set.has(n.id));
        currentApp.edges = currentApp.edges.filter((e) => !set.has(e.from_node) && !set.has(e.to_node));
        nids.forEach((id) => selectedNodeIds.delete(id));
        if (set.has(inspectorNodeId)) closeNdvModal();
        markDirty(true);
        renderCanvasElements();
        toast.info('Removed', `${nids.length} node${nids.length === 1 ? '' : 's'} deleted.`);
    }

    // ========================================================================
    // 11. INTERACTIVE MINIMAP
    // ========================================================================
    function renderMinimap() {
        const mm = container.querySelector('#wf-minimap');
        const canvasEl = container.querySelector('#wf-canvas');
        if (!mm || !showMinimap || !canvasEl || !currentApp) return;

        const nodes = currentApp.nodes;
        const rect = canvasEl.getBoundingClientRect();
        if (!nodes.length || rect.width < 10) {
            mm.innerHTML = `<div class="d-flex align-items-center justify-content-center h-100 wf-mono" style="font-size:0.65rem;color:var(--n8n-ink-faint);">Empty canvas</div>`;
            return;
        }

        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        nodes.forEach((n) => {
            minX = Math.min(minX, n.x - 100);
            minY = Math.min(minY, n.y - 100);
            maxX = Math.max(maxX, n.x + NODE_W + 140);
            maxY = Math.max(maxY, n.y + NODE_H + 140);
        });

        // Also include viewport rect in bounds
        const vpX = -canvasPan.x / canvasZoom;
        const vpY = -canvasPan.y / canvasZoom;
        const vpW = rect.width / canvasZoom;
        const vpH = rect.height / canvasZoom;

        minX = Math.min(minX, vpX);
        minY = Math.min(minY, vpY);
        maxX = Math.max(maxX, vpX + vpW);
        maxY = Math.max(maxY, vpY + vpH);

        const vbW = Math.max(400, maxX - minX);
        const vbH = Math.max(260, maxY - minY);
        const nodeMap = new Map(nodes.map((n) => [n.id, n]));

        const wireLines = currentApp.edges.map((e) => {
            const a = nodeMap.get(e.from_node);
            const b = nodeMap.get(e.to_node);
            if (!a || !b) return '';
            const p1 = getOutputPortWorld(a, e.from_port);
            const p2 = getInputPortWorld(b);
            return `<line x1="${p1.x}" y1="${p1.y}" x2="${p2.x}" y2="${p2.y}" stroke="var(--n8n-wire)" stroke-width="${Math.max(4, vbW * 0.004)}" opacity="0.65" />`;
        }).join('');

        const nodeRects = nodes.map((n) => {
            const sp = getComponentSpec(n);
            const isSel = selectedNodeIds.has(n.id);
            return `<rect x="${n.x}" y="${n.y}" width="${NODE_W}" height="${NODE_H}" rx="${isTriggerNode(n) ? 32 : 16}" fill="${isSel ? '#ff6d5a' : escapeHtml(sp.color)}" opacity="${n.disabled ? 0.35 : 0.9}" />`;
        }).join('');

        mm.innerHTML = `
            <svg viewBox="${minX} ${minY} ${vbW} ${vbH}" preserveAspectRatio="xMidYMid meet">
                ${wireLines}
                ${nodeRects}
                <rect x="${vpX}" y="${vpY}" width="${vpW}" height="${vpH}" fill="rgba(255,109,90,0.08)" stroke="#ff6d5a" stroke-width="${Math.max(6, vbW * 0.008)}" rx="12" />
            </svg>
        `;

        mm.onclick = (e) => {
            const mmRect = mm.getBoundingClientRect();
            const nx = (e.clientX - mmRect.left) / mmRect.width;
            const ny = (e.clientY - mmRect.top) / mmRect.height;
            const worldTargetX = minX + nx * vbW;
            const worldTargetY = minY + ny * vbH;
            canvasPan.x = rect.width / 2 - worldTargetX * canvasZoom;
            canvasPan.y = rect.height / 2 - worldTargetY * canvasZoom;
            applyWorldTransform();
        };
    }

    // ========================================================================
    // 12. DOCKED RIGHT-SIDE N8N NODE CREATOR ("WHAT HAPPENS NEXT?")
    // ========================================================================
    function toggleCreatorDrawer() {
        if (creatorOpen) closeCreatorDrawer();
        else openCreatorDrawer(null);
    }

    function openCreatorDrawer(connectionCtx = null) {
        pendingConnection = connectionCtx;
        creatorOpen = true;
        creatorFilter = '';
        if (connectionCtx && (connectionCtx.fromNode || connectionCtx.insertEdgeId)) {
            if (creatorCategory === 'trigger') creatorCategory = 'all';
        }
        renderCreatorDrawer();
        container.querySelector('#wf-creator-drawer')?.classList.add('is-open');
        container.querySelector('#wf-fab-add-node')?.classList.add('is-open');
        setTimeout(() => container.querySelector('#wf-creator-search')?.focus(), 40);
    }

    function closeCreatorDrawer() {
        creatorOpen = false;
        pendingConnection = null;
        container.querySelector('#wf-creator-drawer')?.classList.remove('is-open');
        container.querySelector('#wf-fab-add-node')?.classList.remove('is-open');
    }

    function renderCreatorDrawer() {
        const drawer = container.querySelector('#wf-creator-drawer');
        if (!drawer) return;

        const isInserting = Boolean(pendingConnection?.insertEdgeId);
        const isAppending = Boolean(pendingConnection?.fromNode);
        const isFirstStep = !currentApp?.nodes?.length;

        const heading = isFirstStep
            ? 'What triggers this workflow?'
            : (isInserting ? 'Insert node on connector' : (isAppending ? 'What happens next?' : 'Add a node'));

        const cats = [
            { key: 'all', label: 'All' },
            { key: 'school_module', label: 'School Apps' },
            { key: 'trigger', label: 'Triggers' },
            { key: 'action', label: 'Actions' },
            { key: 'logic', label: 'Flow' },
            { key: 'ai', label: 'AI' },
            { key: 'database', label: 'Database' },
            { key: 'ui', label: 'Output' }
        ];

        drawer.innerHTML = `
            <div class="wf-creator-header">
                <div class="wf-creator-title-row">
                    <div>
                        <div class="fw-bold small" style="color:var(--n8n-ink);">${escapeHtml(heading)}</div>
                        <div style="font-size:0.7rem; color:var(--n8n-ink-muted);">Click to add or drag directly onto canvas</div>
                    </div>
                    <button type="button" id="wf-creator-close" class="wf-canvas-btn" aria-label="Close Node Creator">
                        ${renderIcon('x', { size: 15 })}
                    </button>
                </div>

                <div class="wf-search-box" style="width:100%;">
                    <span class="wf-search-ico">${renderIcon('search', { size: 13 })}</span>
                    <input type="text" id="wf-creator-search" placeholder="Search nodes (HTTP, IF, Email, Gemini...)" value="${escapeHtml(creatorFilter)}" />
                </div>

                <div class="wf-creator-cats">
                    ${cats.map((c) => `
                        <button type="button" class="wf-creator-cat-btn ${creatorCategory === c.key ? 'is-active' : ''}" data-ccat="${c.key}">
                            ${escapeHtml(c.label)}
                        </button>
                    `).join('')}
                </div>
            </div>
            <div class="wf-creator-list" id="wf-creator-list"></div>
        `;

        drawer.querySelector('#wf-creator-close')?.addEventListener('click', closeCreatorDrawer);
        drawer.querySelector('#wf-creator-search')?.addEventListener('input', (e) => {
            creatorFilter = e.target.value.trim();
            renderCreatorItems();
        });
        drawer.querySelectorAll('.wf-creator-cat-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                creatorCategory = btn.dataset.ccat;
                drawer.querySelectorAll('.wf-creator-cat-btn').forEach((b) => b.classList.toggle('is-active', b.dataset.ccat === creatorCategory));
                renderCreatorItems();
            });
        });

        renderCreatorItems();
    }

    function renderCreatorItems() {
        const listEl = container.querySelector('#wf-creator-list');
        if (!listEl) return;

        const q = creatorFilter.toLowerCase();
        const needsInput = Boolean(pendingConnection?.fromNode || pendingConnection?.insertEdgeId);

        const groups = [
            { key: 'school_module', label: 'School Module Integrations (20 Apps)' },
            { key: 'trigger', label: 'Triggers' },
            { key: 'logic', label: 'Flow & Data Transform' },
            { key: 'action', label: 'Core Actions & School Integrations' },
            { key: 'ai', label: 'AI Copilot' },
            { key: 'database', label: 'Database & Audit' },
            { key: 'ui', label: 'App Output' }
        ];

        const visibleSpecs = COMPONENT_TYPES.filter((c) => {
            if (c.hiddenInPalette) return false;
            if (needsInput && !c.ports?.in) return false;
            if (creatorCategory !== 'all' && c.category !== creatorCategory) return false;
            if (!q) return true;
            return c.label.toLowerCase().includes(q)
                || c.subtitle.toLowerCase().includes(q)
                || c.categoryLabel.toLowerCase().includes(q)
                || c.type.toLowerCase().includes(q);
        });

        if (!visibleSpecs.length) {
            listEl.innerHTML = `<div class="p-4 text-center small" style="color:var(--n8n-ink-muted);">No matching nodes found.</div>`;
            return;
        }

        listEl.innerHTML = groups.map((g) => {
            const items = visibleSpecs.filter((i) => i.category === g.key);
            if (!items.length) return '';
            return `
                <div class="wf-palette-category">${escapeHtml(g.label)}</div>
                ${items.map((item) => `
                    <div class="wf-palette-item" draggable="true" data-type="${escapeHtml(item.type)}">
                        <div class="wf-palette-ico ${item.category === 'trigger' ? 'is-trigger' : ''}" style="background:${escapeHtml(item.color)}22; color:${escapeHtml(item.color)}; border:1px solid ${escapeHtml(item.color)}44;">
                            ${renderIcon(item.icon, { size: 17 })}
                        </div>
                        <div class="min-w-0 flex-grow-1">
                            <div class="small fw-semibold" style="color:var(--n8n-ink);">${escapeHtml(item.label)}</div>
                            <div style="font-size:0.71rem; color:var(--n8n-ink-muted); line-height:1.3;">${escapeHtml(item.subtitle)}</div>
                        </div>
                        <span style="color:var(--n8n-ink-faint);">${renderIcon('chevron-right', { size: 14 })}</span>
                    </div>
                `).join('')}
            `;
        }).join('');

        listEl.querySelectorAll('.wf-palette-item').forEach((el) => {
            el.addEventListener('click', () => {
                addComponentToCanvas(el.dataset.type);
                closeCreatorDrawer();
            });
            el.addEventListener('dragstart', (e) => {
                e.dataTransfer.setData('application/x-lobey-node-type', el.dataset.type);
                e.dataTransfer.effectAllowed = 'copy';
            });
        });
    }

    function addComponentToCanvas(type, { atX = null, atY = null, autoConnect = true } = {}) {
        const spec = COMPONENT_BY_TYPE.get(type);
        if (!spec || !currentApp) return;

        pushUndoSnapshot();
        const newNodeId = `node_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;

        // Case A: Inserting node directly in the middle of an existing connector wire!
        if (autoConnect && pendingConnection?.insertEdgeId) {
            const edgeIdx = currentApp.edges.findIndex((e) => e.id === pendingConnection.insertEdgeId);
            if (edgeIdx >= 0) {
                const oldEdge = currentApp.edges[edgeIdx];
                const srcNode = currentApp.nodes.find((n) => n.id === oldEdge.from_node);
                const dstNode = currentApp.nodes.find((n) => n.id === oldEdge.to_node);

                const newX = srcNode ? snapToGrid(srcNode.x + COL_STRIDE) : 360;
                const newY = srcNode ? srcNode.y : 220;

                // Push destination & its downstream nodes right by COL_STRIDE if they'd collide
                if (dstNode && dstNode.x < newX + COL_STRIDE - 40) {
                    const shiftDelta = newX + COL_STRIDE - dstNode.x;
                    shiftSubgraphRight(dstNode.id, shiftDelta);
                }

                const newNode = createNodeObj(newNodeId, spec, newX, newY);
                currentApp.nodes.push(newNode);
                currentApp.edges.splice(edgeIdx, 1);

                const outPort = spec.ports?.out?.[0]?.id || 'out';
                currentApp.edges.push(
                    {
                        id: `edge_${Date.now().toString(36)}_a`,
                        from_node: oldEdge.from_node,
                        from_port: oldEdge.from_port,
                        to_node: newNodeId,
                        to_port: 'in'
                    },
                    ...(spec.ports?.out?.length ? [{
                        id: `edge_${Date.now().toString(36)}_b`,
                        from_node: newNodeId,
                        from_port: outPort,
                        to_node: oldEdge.to_node,
                        to_port: oldEdge.to_port
                    }] : [])
                );

                selectedNodeIds.clear();
                selectedNodeIds.add(newNodeId);
                markDirty(true);
                renderCanvasElements();
                toast.success('Node Inserted', `${spec.label} spliced into connector.`);
                return;
            }
        }

        // Case B: Appending from '+' stub, dropped wire, or currently selected node
        let srcNode = null;
        let srcPort = 'out';
        if (autoConnect && pendingConnection?.fromNode) {
            srcNode = currentApp.nodes.find((n) => n.id === pendingConnection.fromNode) || null;
            srcPort = pendingConnection.fromPort || 'out';
        } else if (autoConnect && selectedNodeIds.size === 1 && spec.ports?.in) {
            const candidate = currentApp.nodes.find((n) => n.id === Array.from(selectedNodeIds)[0]);
            if (candidate && getOutputPorts(candidate).length > 0) {
                srcNode = candidate;
                srcPort = getOutputPorts(candidate)[0].id;
            }
        }

        let targetX, targetY;
        if (typeof atX === 'number' && typeof atY === 'number') {
            targetX = atX;
            targetY = atY;
        } else if (typeof pendingConnection?.dropX === 'number' && typeof pendingConnection?.dropY === 'number') {
            targetX = pendingConnection.dropX;
            targetY = pendingConnection.dropY;
        } else if (srcNode) {
            const branchOffset = srcPort === 'true' ? -Math.round(ROW_STRIDE / 2) : (srcPort === 'false' ? Math.round(ROW_STRIDE / 2) : 0);
            const slot = findNonOverlappingSlot(currentApp.nodes, srcNode.x + COL_STRIDE, srcNode.y + branchOffset);
            targetX = slot.x;
            targetY = slot.y;
        } else if (currentApp.nodes.length === 0) {
            targetX = 100;
            targetY = 220;
        } else {
            const rightmost = Math.max(...currentApp.nodes.map((n) => n.x));
            const avgY = currentApp.nodes.reduce((s, n) => s + n.y, 0) / currentApp.nodes.length;
            const slot = findNonOverlappingSlot(currentApp.nodes, rightmost + COL_STRIDE, avgY);
            targetX = slot.x;
            targetY = slot.y;
        }

        const newNode = createNodeObj(newNodeId, spec, targetX, targetY);
        currentApp.nodes.push(newNode);

        if (srcNode && spec.ports?.in) {
            currentApp.edges.push({
                id: `edge_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
                from_node: srcNode.id,
                from_port: srcPort,
                to_node: newNodeId,
                to_port: 'in'
            });
        }

        selectedNodeIds.clear();
        selectedNodeIds.add(newNodeId);
        markDirty(true);
        renderCanvasElements();
        toast.success('Node Added', `${spec.label} placed on canvas.`);
    }

    function createNodeObj(id, spec, x, y) {
        return {
            id,
            type: spec.type,
            label: spec.label,
            category: spec.category,
            icon: spec.icon,
            color: spec.color,
            x: snapToGrid(x),
            y: snapToGrid(y),
            disabled: false,
            notes: '',
            config: JSON.parse(JSON.stringify(spec.defaultConfig || {}))
        };
    }

    function shiftSubgraphRight(startNodeId, deltaX) {
        const visited = new Set();
        const queue = [startNodeId];
        while (queue.length) {
            const curr = queue.shift();
            if (visited.has(curr)) continue;
            visited.add(curr);
            const node = currentApp.nodes.find((n) => n.id === curr);
            if (node) node.x = snapToGrid(node.x + deltaX);
            currentApp.edges.forEach((e) => {
                if (e.from_node === curr && !visited.has(e.to_node)) {
                    queue.push(e.to_node);
                }
            });
        }
    }

    // ========================================================================
    // 13. AUTHENTIC 3-COLUMN N8N NODE DETAIL VIEW (INPUT | PARAMETERS | OUTPUT)
    // ========================================================================
    function openNodeInspector(nid) {
        inspectorNodeId = nid;
        inspectorSection = 'params';
        renderNdvModal();
    }

    function closeNdvModal() {
        inspectorNodeId = null;
        const mount = container.querySelector('#wf-ndv-mount');
        if (mount) mount.innerHTML = '';
        renderCanvasElements();
    }

    function renderNdvModal() {
        const mount = container.querySelector('#wf-ndv-mount');
        if (!mount || !inspectorNodeId || !currentApp) return;

        const node = currentApp.nodes.find((n) => n.id === inspectorNodeId);
        if (!node) {
            closeNdvModal();
            return;
        }

        const spec = getComponentSpec(node);
        const config = node.config || {};
        const nodeResult = lastExecutionResult?.node_results?.[node.id];

        // Resolve input payload (from nodeResult or directly from an executed predecessor)
        let inputData = nodeResult?.input ?? nodeResult?.input_payload ?? null;
        if (inputData === null && lastExecutionResult?.node_results) {
            const incomingEdge = currentApp.edges.find((e) => e.to_node === node.id);
            if (incomingEdge) {
                const pred = lastExecutionResult.node_results[incomingEdge.from_node];
                inputData = pred?.output ?? pred?.output_payload ?? null;
            }
        }
        const outputData = nodeResult?.output ?? nodeResult?.output_payload ?? null;
        const variables = getAvailableVariables(node.id, inputData);

        mount.innerHTML = `
            <div class="wf-ndv-backdrop" id="wf-ndv-backdrop">
                <div class="wf-ndv-shell" role="dialog" aria-modal="true" aria-label="${escapeHtml(node.label || spec.label)}">
                    <!-- Top Bar -->
                    <div class="wf-ndv-topbar">
                        <div class="d-flex align-items-center gap-2 min-w-0">
                            <span class="wf-palette-ico ${isTriggerNode(node) ? 'is-trigger' : ''}" style="background:${escapeHtml(spec.color)}22; color:${escapeHtml(spec.color)}; border:1px solid ${escapeHtml(spec.color)}44;">
                                ${renderIcon(spec.icon, { size: 17 })}
                            </span>
                            <div class="min-w-0">
                                <input type="text" id="wf-ndv-title" class="wf-title-input p-0" style="font-size:0.95rem;" value="${escapeHtml(node.label || spec.label)}" />
                                <div style="font-size:0.7rem; color:var(--n8n-ink-muted);">${escapeHtml(spec.categoryLabel)} \u00b7 ${escapeHtml(spec.subtitle)}</div>
                            </div>
                        </div>

                        <div class="d-flex align-items-center gap-2">
                            <div class="wf-mode-tabs">
                                <button type="button" class="wf-mode-tab ${inspectorSection === 'params' ? 'is-active' : ''}" data-ndv-sec="params">Parameters</button>
                                <button type="button" class="wf-mode-tab ${inspectorSection === 'settings' ? 'is-active' : ''}" data-ndv-sec="settings">Settings</button>
                            </div>
                            <button type="button" id="wf-ndv-test-btn" class="wf-btn-n8n" style="padding:0.38rem 0.85rem;">
                                ${renderIcon('play', { size: 13 })}
                                <span>Test step</span>
                            </button>
                            <button type="button" id="wf-ndv-close-btn" class="wf-canvas-btn" aria-label="Back to canvas">
                                ${renderIcon('x', { size: 16 })}
                            </button>
                        </div>
                    </div>

                    <!-- 3-Column n8n Layout: INPUT | PARAMETERS | OUTPUT -->
                    <div class="wf-ndv-grid">
                        <!-- Column 1: INPUT & VARIABLES -->
                        <div class="wf-ndv-col">
                            <div class="wf-ndv-col-head">
                                <span>Input</span>
                                <span class="wf-mono" style="font-size:0.66rem; color:var(--n8n-ink-faint);">${inputData ? 'Live payload' : 'Variables'}</span>
                            </div>
                            <div class="wf-ndv-col-body">
                                ${inputData !== null ? `
                                    <div class="mb-3">
                                        <div class="d-flex align-items-center justify-content-between mb-1">
                                            <span class="wf-field-label mb-0">Upstream JSON</span>
                                            <button type="button" class="wf-canvas-btn wf-copy-json-btn" data-copy-target="input" style="width:24px;height:24px;" title="Copy Input JSON">${renderIcon('copy', { size: 12 })}</button>
                                        </div>
                                        <pre class="wf-json-viewer" style="max-height:220px;">${escapeHtml(JSON.stringify(inputData, null, 2))}</pre>
                                    </div>
                                ` : `
                                    <div class="p-3 rounded-3 mb-3 small" style="background:var(--n8n-panel-inset); border:1px dashed var(--n8n-border-strong); color:var(--n8n-ink-muted);">
                                        No live input captured yet. Run <strong>Test step</strong> or <strong>Test workflow</strong> to see real data flow here.
                                    </div>
                                `}

                                <div class="wf-field-label d-flex align-items-center justify-content-between">
                                    <span>Expression Tokens</span>
                                    <span class="wf-mono" style="font-size:0.65rem; color:var(--n8n-ink-faint);">Click to insert</span>
                                </div>
                                <div class="d-flex flex-wrap gap-2">
                                    ${variables.map((v) => `
                                        <button type="button" class="wf-var-chip" data-var-token="${escapeHtml(v.token)}" title="${escapeHtml(v.desc)}">
                                            ${escapeHtml(v.token)}
                                        </button>
                                    `).join('')}
                                </div>
                            </div>
                        </div>

                        <!-- Column 2: PARAMETERS / SETTINGS -->
                        <div class="wf-ndv-col is-params">
                            <div class="wf-ndv-col-head">
                                <span>${inspectorSection === 'params' ? 'Parameters' : 'Node Settings'}</span>
                                <span class="wf-mono" style="font-size:0.66rem; color:var(--n8n-ink-faint);">${escapeHtml(node.type)}</span>
                            </div>
                            <div class="wf-ndv-col-body" id="wf-ndv-params-body">
                                ${inspectorSection === 'params' ? renderNodeConfigFields(node, config) : `
                                    <div class="wf-field-group">
                                        <label class="wf-field-label">Node ID</label>
                                        <input type="text" class="wf-input wf-mono" value="${escapeHtml(node.id)}" readonly />
                                    </div>
                                    <div class="wf-field-group">
                                        <label class="d-flex align-items-center gap-2 small" style="cursor:pointer; color:var(--n8n-ink);">
                                            <input type="checkbox" id="wf-ndv-disabled-chk" ${node.disabled ? 'checked' : ''} />
                                            <span>Deactivate node (bypass cleanly during workflow execution)</span>
                                        </label>
                                    </div>
                                    <div class="wf-field-group">
                                        <label class="wf-field-label">Notes</label>
                                        <textarea id="wf-ndv-notes" class="wf-textarea" rows="4" placeholder="Add documentation notes for this step...">${escapeHtml(node.notes || '')}</textarea>
                                    </div>
                                    <div class="pt-3" style="border-top:1px solid var(--n8n-border);">
                                        <button type="button" id="wf-ndv-delete-node" class="wf-btn-ghost text-danger" style="border-color:rgba(239,68,68,0.35);">
                                            ${renderIcon('trash', { size: 13 })}
                                            <span>Delete This Node</span>
                                        </button>
                                    </div>
                                `}
                            </div>
                        </div>

                        <!-- Column 3: OUTPUT -->
                        <div class="wf-ndv-col">
                            <div class="wf-ndv-col-head">
                                <span>Output</span>
                                ${nodeResult ? `
                                    <span class="badge ${nodeResult.status === 'success' ? 'bg-success bg-opacity-25 text-success' : (nodeResult.status === 'skipped' ? 'bg-secondary bg-opacity-25 text-muted' : 'bg-danger bg-opacity-25 text-danger')} wf-mono" style="font-size:0.64rem;">
                                        ${nodeResult.status === 'success' ? `\u2713 ${nodeResult.duration_ms || 1}ms` : nodeResult.status}
                                    </span>
                                ` : `<span class="wf-mono" style="font-size:0.66rem; color:var(--n8n-ink-faint);">Not executed</span>`}
                            </div>
                            <div class="wf-ndv-col-body">
                                ${nodeResult ? `
                                    ${nodeResult.error ? `
                                        <div class="p-2 rounded-3 mb-3 small text-danger" style="background:rgba(239,68,68,0.1); border:1px solid rgba(239,68,68,0.3);">
                                            <strong>Execution Error:</strong> ${escapeHtml(nodeResult.error)}
                                        </div>
                                    ` : ''}
                                    ${nodeResult.notes ? `
                                        <div class="small mb-2" style="color:var(--n8n-ink-muted);">${escapeHtml(nodeResult.notes)}</div>
                                    ` : ''}
                                    <div class="d-flex align-items-center justify-content-between mb-1">
                                        <span class="wf-field-label mb-0">Output JSON</span>
                                        <button type="button" class="wf-canvas-btn wf-copy-json-btn" data-copy-target="output" style="width:24px;height:24px;" title="Copy Output JSON">${renderIcon('copy', { size: 12 })}</button>
                                    </div>
                                    <pre class="wf-json-viewer">${escapeHtml(JSON.stringify(outputData ?? {}, null, 2))}</pre>
                                ` : `
                                    <div class="p-4 text-center rounded-3" style="background:var(--n8n-panel-inset); border:1px dashed var(--n8n-border-strong);">
                                        <div class="mb-2" style="color:var(--n8n-brand);">${renderIcon('play', { size: 24 })}</div>
                                        <div class="small fw-semibold mb-1" style="color:var(--n8n-ink);">No Output Data Yet</div>
                                        <div class="small mb-3" style="color:var(--n8n-ink-muted);">Click <strong>Test step</strong> to execute this node and inspect its live JSON output.</div>
                                        <button type="button" id="wf-ndv-empty-test-btn" class="wf-btn-n8n" style="padding:0.38rem 0.85rem;">
                                            ${renderIcon('play', { size: 13 })}
                                            <span>Test step</span>
                                        </button>
                                    </div>
                                `}
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        `;

        // Bind NDV events
        mount.querySelector('#wf-ndv-backdrop')?.addEventListener('click', (e) => {
            if (e.target.id === 'wf-ndv-backdrop') closeNdvModal();
        });
        mount.querySelector('#wf-ndv-close-btn')?.addEventListener('click', closeNdvModal);

        mount.querySelectorAll('[data-ndv-sec]').forEach((btn) => {
            btn.addEventListener('click', () => {
                inspectorSection = btn.dataset.ndvSec;
                renderNdvModal();
            });
        });

        mount.querySelector('#wf-ndv-title')?.addEventListener('input', (e) => {
            node.label = e.target.value;
            markDirty(true);
            const nameEl = container.querySelector(`#node-${CSS.escape(node.id)} .wf-node-name`);
            if (nameEl) nameEl.textContent = node.label || spec.label;
        });

        mount.querySelector('#wf-ndv-test-btn')?.addEventListener('click', () => testNodeSolo(node.id));
        mount.querySelector('#wf-ndv-empty-test-btn')?.addEventListener('click', () => testNodeSolo(node.id));

        mount.querySelector('#wf-ndv-disabled-chk')?.addEventListener('change', (e) => {
            pushUndoSnapshot();
            node.disabled = e.target.checked;
            markDirty(true);
            renderCanvasElements();
        });

        mount.querySelector('#wf-ndv-notes')?.addEventListener('input', (e) => {
            node.notes = e.target.value;
            markDirty(true);
        });

        mount.querySelector('#wf-ndv-delete-node')?.addEventListener('click', () => {
            deleteNodes([node.id]);
        });

        mount.querySelectorAll('.wf-copy-json-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                const payload = btn.dataset.copyTarget === 'input' ? inputData : outputData;
                navigator.clipboard?.writeText(JSON.stringify(payload ?? {}, null, 2));
                toast.success('Copied JSON', 'Payload copied to clipboard.');
            });
        });

        const paramsBody = mount.querySelector('#wf-ndv-params-body');
        if (inspectorSection === 'params' && paramsBody) {
            bindNodeConfigFields(node, paramsBody);

            let lastFocusedInput = null;
            paramsBody.querySelectorAll('input, textarea').forEach((inp) => {
                inp.addEventListener('focus', () => { lastFocusedInput = inp; });
            });

            mount.querySelectorAll('.wf-var-chip').forEach((chip) => {
                chip.addEventListener('click', () => {
                    const token = chip.dataset.varToken;
                    if (lastFocusedInput && !lastFocusedInput.readOnly) {
                        const start = lastFocusedInput.selectionStart ?? lastFocusedInput.value.length;
                        const end = lastFocusedInput.selectionEnd ?? lastFocusedInput.value.length;
                        lastFocusedInput.value = lastFocusedInput.value.slice(0, start) + token + lastFocusedInput.value.slice(end);
                        lastFocusedInput.dispatchEvent(new Event('input', { bubbles: true }));
                        lastFocusedInput.focus();
                        lastFocusedInput.setSelectionRange(start + token.length, start + token.length);
                    } else {
                        navigator.clipboard?.writeText(token);
                        toast.info('Token Copied', `${token} copied \u2014 focus any parameter field to insert directly.`);
                    }
                });
            });
        }
    }

    function renderNodeConfigFields(node, config) {
        switch (node.type) {
            case 'manual_trigger':
                return `
                    <div class="wf-field-group">
                        <label class="wf-field-label">Mock Test Payload (JSON)</label>
                        <textarea class="wf-textarea wf-mono" data-config-key="mock_payload" rows="8">${escapeHtml(typeof config.mock_payload === 'object' ? JSON.stringify(config.mock_payload, null, 2) : (config.mock_payload || '{\n  "event": "manual_test"\n}'))}</textarea>
                        <div class="mt-1" style="font-size:0.7rem; color:var(--n8n-ink-muted);">Emitted as trigger input when you click <strong>Test workflow</strong>.</div>
                    </div>
                `;

            case 'student_admitted':
                return `
                    <div class="wf-field-group">
                        <label class="wf-field-label">Target Student Status</label>
                        <select class="wf-select" data-config-key="target_status">
                            <option value="active" ${config.target_status === 'active' ? 'selected' : ''}>Active (Enrolled)</option>
                            <option value="admitted" ${config.target_status === 'admitted' ? 'selected' : ''}>Admitted (Provisional)</option>
                        </select>
                    </div>
                    <div class="wf-field-group">
                        <label class="wf-field-label">Class Arm Filter (Optional)</label>
                        <input type="text" class="wf-input wf-mono" data-config-key="class_arm_id" placeholder="Leave blank for all classes" value="${escapeHtml(config.class_arm_id || '')}" />
                    </div>
                `;

            case 'fee_receipt_minted':
                return `
                    <div class="wf-field-group">
                        <label class="wf-field-label">Minimum Receipt Amount (\u20a6)</label>
                        <input type="number" class="wf-input wf-mono" data-config-key="min_amount" value="${config.min_amount ?? 0}" />
                    </div>
                `;

            case 'paystack_webhook_verified':
                return `
                    <div class="wf-field-group">
                        <label class="wf-field-label">Paystack Event Type</label>
                        <input type="text" class="wf-input wf-mono" data-config-key="event_type" value="${escapeHtml(config.event_type || 'charge.success')}" />
                    </div>
                `;

            case 'student_marked_absent':
                return `
                    <div class="wf-field-group">
                        <label class="wf-field-label">Consecutive Absent Days Threshold</label>
                        <input type="number" min="1" max="30" class="wf-input wf-mono" data-config-key="consecutive_days" value="${config.consecutive_days ?? 1}" />
                    </div>
                `;

            case 'term_results_locked':
                return `
                    <div class="wf-field-group">
                        <label class="wf-field-label">Target Term</label>
                        <select class="wf-select" data-config-key="term">
                            <option value="current" ${config.term === 'current' ? 'selected' : ''}>Active Current Term</option>
                            <option value="all" ${config.term === 'all' ? 'selected' : ''}>Any Term Finalization</option>
                        </select>
                    </div>
                `;

            case 'scheduled_cron':
            case 'schedule_trigger':
                return `
                    <div class="wf-field-group">
                        <label class="wf-field-label">Schedule Preset</label>
                        <select class="wf-select" id="wf-cfg-cron-preset">
                            <option value="0 8 * * 1-5" ${config.cron_expression === '0 8 * * 1-5' ? 'selected' : ''}>Weekdays at 08:00 AM</option>
                            <option value="0 7 * * *" ${config.cron_expression === '0 7 * * *' ? 'selected' : ''}>Daily at 07:00 AM</option>
                            <option value="0 8 * * *" ${config.cron_expression === '0 8 * * *' ? 'selected' : ''}>Daily at 08:00 AM</option>
                            <option value="0 * * * *" ${config.cron_expression === '0 * * * *' ? 'selected' : ''}>Every Hour (:00)</option>
                            <option value="0 14 * * 5" ${config.cron_expression === '0 14 * * 5' ? 'selected' : ''}>Every Friday at 02:00 PM</option>
                            <option value="custom" ${!['0 8 * * 1-5', '0 7 * * *', '0 8 * * *', '0 * * * *', '0 14 * * 5'].includes(config.cron_expression) ? 'selected' : ''}>Custom Cron Expression</option>
                        </select>
                    </div>
                    <div class="wf-field-group">
                        <label class="wf-field-label">Cron Expression</label>
                        <input type="text" class="wf-input wf-mono" data-config-key="cron_expression" value="${escapeHtml(config.cron_expression || '0 8 * * 1-5')}" />
                    </div>
                `;

            case 'webhook_trigger':
                return `
                    <div class="wf-field-group">
                        <label class="wf-field-label">HTTP Method</label>
                        <select class="wf-select wf-mono" data-config-key="method">
                            <option value="POST" ${config.method === 'POST' ? 'selected' : ''}>POST</option>
                            <option value="GET" ${config.method === 'GET' ? 'selected' : ''}>GET</option>
                            <option value="PUT" ${config.method === 'PUT' ? 'selected' : ''}>PUT</option>
                        </select>
                    </div>
                    <div class="wf-field-group">
                        <label class="wf-field-label">Webhook Path Slug</label>
                        <input type="text" class="wf-input wf-mono" data-config-key="path" placeholder="${escapeHtml(currentApp?.slug || 'my-webhook')}" value="${escapeHtml(config.path || currentApp?.slug || '')}" />
                        <div class="mt-1 wf-mono" style="font-size:0.68rem; color:#38bdf8;">${escapeHtml(`${window.location.origin}/api/v1/webhook/app/${config.path || currentApp?.slug || ''}`)}</div>
                    </div>
                `;

            case 'form_trigger': {
                const fields = Array.isArray(config.fields) ? config.fields : [];
                return `
                    <div class="wf-field-group">
                        <label class="wf-field-label">Form Input Fields</label>
                        <div class="d-flex flex-column gap-2" id="wf-cfg-fields-wrap">
                            ${fields.map((f, idx) => `
                                <div class="p-2 rounded-3 d-flex align-items-center gap-2" style="background:var(--n8n-panel-inset); border:1px solid var(--n8n-border);">
                                    <input type="text" class="wf-input wf-mono wf-f-key" value="${escapeHtml(f.key)}" placeholder="key" style="width:95px;" data-fidx="${idx}" />
                                    <input type="text" class="wf-input wf-f-lbl" value="${escapeHtml(f.label)}" placeholder="Label" data-fidx="${idx}" />
                                    <input type="text" class="wf-input wf-f-def" value="${escapeHtml(String(f.default ?? ''))}" placeholder="Default" style="width:95px;" data-fidx="${idx}" />
                                    <button type="button" class="wf-canvas-btn text-danger wf-del-field-btn" data-fidx="${idx}">${renderIcon('trash', { size: 13 })}</button>
                                </div>
                            `).join('')}
                        </div>
                        <button type="button" id="wf-add-form-field-btn" class="wf-btn-ghost mt-2" style="padding:0.32rem 0.65rem; font-size:0.75rem;">
                            ${renderIcon('plus', { size: 13 })}
                            <span>Add Form Field</span>
                        </button>
                    </div>
                `;
            }

            case 'if_else_condition':
            case 'condition':
                return `
                    <div class="wf-field-group">
                        <label class="wf-field-label">Value 1 (Expression)</label>
                        <input type="text" class="wf-input wf-mono" data-config-key="field" placeholder="{{ $trigger.receipt.amount }}" value="${escapeHtml(config.field || '{{ $trigger.receipt.amount }}')}" />
                    </div>
                    <div class="row g-2">
                        <div class="col-6">
                            <div class="wf-field-group">
                                <label class="wf-field-label">Operation</label>
                                <select class="wf-select wf-mono" data-config-key="operator">
                                    <option value=">=" ${['>=', 'greater_than_or_equal'].includes(config.operator) ? 'selected' : ''}>&gt;= Greater or Equal</option>
                                    <option value=">" ${['>', 'greater_than'].includes(config.operator) ? 'selected' : ''}>&gt; Greater Than</option>
                                    <option value="==" ${['==', 'equals'].includes(config.operator) ? 'selected' : ''}>== Equal</option>
                                    <option value="!=" ${['!=', 'not_equals'].includes(config.operator) ? 'selected' : ''}>!= Not Equal</option>
                                    <option value="<=" ${['<=', 'less_than_or_equal'].includes(config.operator) ? 'selected' : ''}>&lt;= Less or Equal</option>
                                    <option value="<" ${['<', 'less_than'].includes(config.operator) ? 'selected' : ''}>&lt; Less Than</option>
                                    <option value="contains" ${config.operator === 'contains' ? 'selected' : ''}>Contains</option>
                                    <option value="is_not_empty" ${config.operator === 'is_not_empty' ? 'selected' : ''}>Is Not Empty</option>
                                </select>
                            </div>
                        </div>
                        <div class="col-6">
                            <div class="wf-field-group">
                                <label class="wf-field-label">Value 2</label>
                                <input type="text" class="wf-input wf-mono" data-config-key="value" value="${escapeHtml(String(config.value ?? ''))}" />
                            </div>
                        </div>
                    </div>
                `;

            case 'filter_records':
                return `
                    <div class="row g-2">
                        <div class="col-6">
                            <div class="wf-field-group">
                                <label class="wf-field-label">Field Name</label>
                                <input type="text" class="wf-input wf-mono" data-config-key="filter_field" value="${escapeHtml(config.filter_field || 'status')}" />
                            </div>
                        </div>
                        <div class="col-6">
                            <div class="wf-field-group">
                                <label class="wf-field-label">Match Value</label>
                                <input type="text" class="wf-input wf-mono" data-config-key="match_value" value="${escapeHtml(config.match_value || 'active')}" />
                            </div>
                        </div>
                    </div>
                `;

            case 'delay_wait':
            case 'delay':
                return `
                    <div class="wf-field-group">
                        <label class="wf-field-label">Wait Duration (Seconds)</label>
                        <input type="number" min="0" max="600" class="wf-input wf-mono" data-config-key="${node.type === 'delay' ? 'seconds' : 'delay_seconds'}" value="${config.delay_seconds ?? config.seconds ?? 2}" />
                    </div>
                `;

            case 'transform_code':
                return `
                    <div class="wf-field-group">
                        <label class="wf-field-label">JavaScript Function Body</label>
                        <textarea class="wf-textarea wf-mono" data-config-key="code" rows="9">${escapeHtml(config.code || '// Transform $input\nreturn { ...$input };')}</textarea>
                    </div>
                `;

            case 'send_school_email':
                return `
                    <div class="wf-field-group">
                        <label class="wf-field-label">To Email</label>
                        <input type="text" class="wf-input wf-mono" data-config-key="to_email" value="${escapeHtml(config.to_email || '{{ $trigger.student.guardian_email }}')}" />
                    </div>
                    <div class="wf-field-group">
                        <label class="wf-field-label">Subject</label>
                        <input type="text" class="wf-input" data-config-key="subject" value="${escapeHtml(config.subject || 'Notification from School')}" />
                    </div>
                    <div class="wf-field-group">
                        <label class="wf-field-label">Body Template</label>
                        <textarea class="wf-textarea" data-config-key="body" rows="5">${escapeHtml(config.body || '')}</textarea>
                    </div>
                `;

            case 'call_external_webhook':
            case 'http_request':
                return `
                    <div class="row g-2">
                        <div class="col-4">
                            <div class="wf-field-group">
                                <label class="wf-field-label">Method</label>
                                <select class="wf-select wf-mono" data-config-key="method">
                                    ${['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].map((m) => `<option value="${m}" ${config.method === m ? 'selected' : ''}>${m}</option>`).join('')}
                                </select>
                            </div>
                        </div>
                        <div class="col-8">
                            <div class="wf-field-group">
                                <label class="wf-field-label">URL</label>
                                <input type="text" class="wf-input wf-mono" data-config-key="url" placeholder="https://api.example.com/hook" value="${escapeHtml(config.url || '')}" />
                            </div>
                        </div>
                    </div>
                    <div class="wf-field-group">
                        <label class="wf-field-label">JSON Body</label>
                        <textarea class="wf-textarea wf-mono" data-config-key="body" rows="5">${escapeHtml(typeof config.body === 'object' ? JSON.stringify(config.body, null, 2) : (config.body || ''))}</textarea>
                    </div>
                `;

            case 'run_gemini_ai':
            case 'ai_prompt':
                return `
                    <div class="wf-field-group">
                        <label class="wf-field-label">Gemini AI Prompt</label>
                        <textarea class="wf-textarea" data-config-key="prompt" rows="6">${escapeHtml(config.prompt || '')}</textarea>
                    </div>
                    <div class="row g-2">
                        <div class="col-6">
                            <div class="wf-field-group">
                                <label class="wf-field-label">Output Key</label>
                                <input type="text" class="wf-input wf-mono" data-config-key="output_key" value="${escapeHtml(config.output_key || 'ai_summary')}" />
                            </div>
                        </div>
                        <div class="col-6">
                            <div class="wf-field-group">
                                <label class="wf-field-label">Temperature (<span id="wf-temp-val">${config.temperature ?? 0.4}</span>)</label>
                                <input type="range" class="form-range mt-1" min="0" max="1" step="0.1" data-config-key="temperature" value="${config.temperature ?? 0.4}" />
                            </div>
                        </div>
                    </div>
                `;

            case 'db_query':
                return `
                    <div class="wf-field-group">
                        <label class="wf-field-label">Entity Model</label>
                        <select class="wf-select" data-config-key="entity">
                            <option value="tenants" ${config.entity === 'tenants' ? 'selected' : ''}>Tenants & Schools</option>
                            <option value="invoices" ${config.entity === 'invoices' ? 'selected' : ''}>Bursary Invoices & Arrears</option>
                            <option value="grades" ${config.entity === 'grades' ? 'selected' : ''}>Academic Broadsheet Grades</option>
                            <option value="students" ${config.entity === 'students' ? 'selected' : ''}>Students Directory</option>
                        </select>
                    </div>
                    <div class="wf-field-group">
                        <label class="wf-field-label">SQL Query / Filter</label>
                        <textarea class="wf-textarea wf-mono" data-config-key="query" rows="4">${escapeHtml(config.query || 'SELECT * FROM tenants LIMIT 20')}</textarea>
                    </div>
                `;

            case 'db_action':
                return `
                    <div class="wf-field-group">
                        <label class="wf-field-label">Database Action</label>
                        <select class="wf-select" data-config-key="action">
                            <option value="create_audit_log" ${config.action === 'create_audit_log' ? 'selected' : ''}>Create Audit Log Entry</option>
                            <option value="sync_record" ${config.action === 'sync_record' ? 'selected' : ''}>Sync Entity State</option>
                        </select>
                    </div>
                    <div class="wf-field-group">
                        <label class="wf-field-label">Event Identifier</label>
                        <input type="text" class="wf-input wf-mono" data-config-key="event" value="${escapeHtml(config.event || 'workflow_action_executed')}" />
                    </div>
                    <div class="wf-field-group">
                        <label class="wf-field-label">Audit Notes</label>
                        <textarea class="wf-textarea" data-config-key="notes" rows="3">${escapeHtml(config.notes || '')}</textarea>
                    </div>
                `;

            case 'notification':
                return `
                    <div class="row g-2">
                        <div class="col-6">
                            <div class="wf-field-group">
                                <label class="wf-field-label">Channel</label>
                                <select class="wf-select" data-config-key="channel">
                                    <option value="banner" ${config.channel === 'banner' ? 'selected' : ''}>Banner Notice</option>
                                    <option value="broadcast" ${config.channel === 'broadcast' ? 'selected' : ''}>School Broadcast</option>
                                </select>
                            </div>
                        </div>
                        <div class="col-6">
                            <div class="wf-field-group">
                                <label class="wf-field-label">Severity</label>
                                <select class="wf-select" data-config-key="severity">
                                    <option value="info" ${config.severity === 'info' ? 'selected' : ''}>Info</option>
                                    <option value="success" ${config.severity === 'success' ? 'selected' : ''}>Success</option>
                                    <option value="urgent" ${config.severity === 'urgent' ? 'selected' : ''}>Urgent</option>
                                </select>
                            </div>
                        </div>
                    </div>
                    <div class="wf-field-group">
                        <label class="wf-field-label">Message</label>
                        <textarea class="wf-textarea" data-config-key="message" rows="4">${escapeHtml(config.message || '')}</textarea>
                    </div>
                `;

            case 'mint_official_receipt_pdf':
                return `
                    <div class="wf-field-group">
                        <label class="wf-field-label">Receipt Format</label>
                        <select class="wf-select" data-config-key="receipt_format">
                            <option value="A4_duplex" ${config.receipt_format === 'A4_duplex' ? 'selected' : ''}>A4 Official Duplex (Digital Seal)</option>
                            <option value="pos_thermal" ${config.receipt_format === 'pos_thermal' ? 'selected' : ''}>80mm POS Thermal Slip</option>
                        </select>
                    </div>
                `;

            case 'assign_student_class_arm':
                return `
                    <div class="wf-field-group">
                        <label class="wf-field-label">Student ID Expression</label>
                        <input type="text" class="wf-input wf-mono" data-config-key="student_id" value="${escapeHtml(config.student_id || '{{ $trigger.student.id }}')}" />
                    </div>
                    <div class="wf-field-group">
                        <label class="wf-field-label">Target Class Arm ID</label>
                        <input type="text" class="wf-input wf-mono" data-config-key="class_arm_id" value="${escapeHtml(config.class_arm_id || '')}" />
                    </div>
                `;

            case 'post_ledger_adjustment':
                return `
                    <div class="wf-field-group">
                        <label class="wf-field-label">Student ID Expression</label>
                        <input type="text" class="wf-input wf-mono" data-config-key="student_id" value="${escapeHtml(config.student_id || '{{ $trigger.student.id }}')}" />
                    </div>
                    <div class="row g-2">
                        <div class="col-6">
                            <div class="wf-field-group">
                                <label class="wf-field-label">Entry Type</label>
                                <select class="wf-select" data-config-key="entry_type">
                                    <option value="credit" ${config.entry_type === 'credit' ? 'selected' : ''}>Credit (Waiver/Payment)</option>
                                    <option value="debit" ${config.entry_type === 'debit' ? 'selected' : ''}>Debit (Fee Charge)</option>
                                </select>
                            </div>
                        </div>
                        <div class="col-6">
                            <div class="wf-field-group">
                                <label class="wf-field-label">Amount (\u20a6)</label>
                                <input type="text" class="wf-input wf-mono" data-config-key="amount" value="${escapeHtml(String(config.amount ?? 0))}" />
                            </div>
                        </div>
                    </div>
                    <div class="wf-field-group">
                        <label class="wf-field-label">Description</label>
                        <input type="text" class="wf-input" data-config-key="description" value="${escapeHtml(config.description || '')}" />
                    </div>
                `;

            case 'response_view':
                return `
                    <div class="wf-field-group">
                        <label class="wf-field-label">Kicker</label>
                        <input type="text" class="wf-input wf-mono" data-config-key="kicker" value="${escapeHtml(config.kicker || 'EXECUTION RESULT')}" />
                    </div>
                    <div class="wf-field-group">
                        <label class="wf-field-label">Card Title</label>
                        <input type="text" class="wf-input" data-config-key="title" value="${escapeHtml(config.title || 'Workflow Completed')}" />
                    </div>
                    <div class="wf-field-group">
                        <label class="wf-field-label">Status Badge</label>
                        <input type="text" class="wf-input" data-config-key="badge" value="${escapeHtml(config.badge || 'Finished')}" />
                    </div>
                `;

            default: {
                if (String(node.type || '').startsWith('module_')) {
                    const spec = getComponentSpec(node);
                    const resources = Array.isArray(spec.resources) && spec.resources.length ? spec.resources : ['record', 'config', 'sync'];
                    const operations = Array.isArray(spec.operations) && spec.operations.length ? spec.operations : ['execute', 'sync', 'query'];
                    return `
                        <div class="p-2 rounded-3 mb-3 d-flex align-items-center justify-content-between" style="background:var(--n8n-panel-inset); border:1px solid var(--n8n-border);">
                            <div>
                                <div class="small fw-semibold" style="color:var(--n8n-ink);">${escapeHtml(spec.label)} Integration</div>
                                <div class="wf-mono" style="font-size:0.68rem; color:var(--n8n-ink-muted);">Route: ${escapeHtml(spec.route || '/')} \u00b7 Module: ${escapeHtml(spec.moduleSlug || node.type)}</div>
                            </div>
                            <span class="wf-brand-pill">N8N MODULE</span>
                        </div>
                        <div class="row g-2">
                            <div class="col-6">
                                <div class="wf-field-group">
                                    <label class="wf-field-label">Resource</label>
                                    <select class="wf-select wf-mono" data-config-key="resource">
                                        ${resources.map((r) => `<option value="${escapeHtml(r)}" ${config.resource === r ? 'selected' : ''}>${escapeHtml(r)}</option>`).join('')}
                                    </select>
                                </div>
                            </div>
                            <div class="col-6">
                                <div class="wf-field-group">
                                    <label class="wf-field-label">Operation</label>
                                    <select class="wf-select wf-mono" data-config-key="operation">
                                        ${operations.map((op) => `<option value="${escapeHtml(op)}" ${config.operation === op ? 'selected' : ''}>${escapeHtml(op)}</option>`).join('')}
                                    </select>
                                </div>
                            </div>
                        </div>
                        <div class="wf-field-group">
                            <label class="wf-field-label">Target Entity / Record Expression</label>
                            <input type="text" class="wf-input wf-mono" data-config-key="target_id" placeholder="{{ $json.id }} or {{ $trigger.student.id }}" value="${escapeHtml(config.target_id || '{{ $json.id }}')}" />
                        </div>
                        <div class="wf-field-group">
                            <label class="wf-field-label">Integration Parameters (JSON / Expressions)</label>
                            <textarea class="wf-textarea wf-mono" data-config-key="params_json" rows="4">${escapeHtml(typeof config.params_json === 'object' ? JSON.stringify(config.params_json, null, 2) : (config.params_json || '{\n  "sync_immediately": true\n}'))}</textarea>
                        </div>
                    `;
                }
                return `<div class="small" style="color:var(--n8n-ink-muted);">No extra parameters required for this component.</div>`;
            }
        }
    }

    function bindNodeConfigFields(node, bodyEl) {
        node.config = node.config || {};
        const spec = getComponentSpec(node);

        bodyEl.querySelectorAll('[data-config-key]').forEach((input) => {
            const key = input.dataset.configKey;
            const evt = input.tagName === 'SELECT' ? 'change' : 'input';
            input.addEventListener(evt, () => {
                node.config[key] = input.value;
                markDirty(true);
                if (key === 'temperature') {
                    const tVal = bodyEl.querySelector('#wf-temp-val');
                    if (tVal) tVal.textContent = input.value;
                }
                const subEl = container.querySelector(`#node-${CSS.escape(node.id)} .wf-node-sub`);
                if (subEl) subEl.textContent = getNodeCompactSummary(node, spec);
            });
        });

        const cronPreset = bodyEl.querySelector('#wf-cfg-cron-preset');
        cronPreset?.addEventListener('change', () => {
            if (cronPreset.value !== 'custom') {
                const cronInput = bodyEl.querySelector('[data-config-key="cron_expression"]');
                if (cronInput) {
                    cronInput.value = cronPreset.value;
                    cronInput.dispatchEvent(new Event('input', { bubbles: true }));
                }
            }
        });

        bodyEl.querySelector('#wf-add-form-field-btn')?.addEventListener('click', () => {
            node.config.fields = Array.isArray(node.config.fields) ? node.config.fields : [];
            node.config.fields.push({
                key: `field_${node.config.fields.length + 1}`,
                label: `Field ${node.config.fields.length + 1}`,
                type: 'text',
                default: ''
            });
            markDirty(true);
            renderNdvModal();
        });

        bodyEl.querySelectorAll('.wf-f-key').forEach((inp) => {
            inp.addEventListener('input', () => {
                node.config.fields[Number(inp.dataset.fidx)].key = inp.value.trim();
                markDirty(true);
            });
        });
        bodyEl.querySelectorAll('.wf-f-lbl').forEach((inp) => {
            inp.addEventListener('input', () => {
                node.config.fields[Number(inp.dataset.fidx)].label = inp.value;
                markDirty(true);
            });
        });
        bodyEl.querySelectorAll('.wf-f-def').forEach((inp) => {
            inp.addEventListener('input', () => {
                node.config.fields[Number(inp.dataset.fidx)].default = inp.value;
                markDirty(true);
            });
        });
        bodyEl.querySelectorAll('.wf-del-field-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                node.config.fields.splice(Number(btn.dataset.fidx), 1);
                markDirty(true);
                renderNdvModal();
            });
        });
    }

    function getAvailableVariables(targetNid, liveInput = null) {
        const vars = [];
        // Dynamic keys from actual live input data first!
        if (liveInput && typeof liveInput === 'object' && !Array.isArray(liveInput)) {
            Object.keys(liveInput).slice(0, 8).forEach((k) => {
                vars.push({ token: `{{ $json.${k} }}`, desc: `Live input field: ${k}` });
            });
        }
        vars.push(
            { token: '{{ $trigger.student.full_name }}', desc: 'Student full name' },
            { token: '{{ $trigger.student.admission_number }}', desc: 'Admission number' },
            { token: '{{ $trigger.student.guardian_email }}', desc: 'Guardian email' },
            { token: '{{ $trigger.receipt.amount }}', desc: 'Fee receipt amount' },
            { token: '{{ $json.total_debt }}', desc: 'Upstream total debt' }
        );

        const formTrigger = currentApp?.nodes?.find((n) => n.type === 'form_trigger');
        (formTrigger?.config?.fields || []).forEach((f) => {
            if (f.key) vars.push({ token: `{{$form.${f.key}}}`, desc: `Form field: ${f.label}` });
        });

        return vars;
    }

    // ========================================================================
    // 14. LIVE EXECUTION ENGINE & BOTTOM OUTPUT DOCK
    // ========================================================================
    function runWorkflowExecution() {
        if (!currentApp || isExecuting) return;
        if (!currentApp.nodes.length) {
            toast.info('Empty Canvas', 'Add at least one trigger node before testing.');
            return;
        }

        const formTrigger = currentApp.nodes.find((n) => n.type === 'form_trigger');
        if (formTrigger?.config?.fields?.length) {
            promptFormInputs(formTrigger, (submitted) => executeWorkflowPayload(submitted));
            return;
        }

        // Parse manual_trigger mock_payload if present
        let payload = {};
        const manualTrig = currentApp.nodes.find((n) => n.type === 'manual_trigger');
        if (manualTrig?.config?.mock_payload) {
            try {
                payload = typeof manualTrig.config.mock_payload === 'string'
                    ? JSON.parse(manualTrig.config.mock_payload)
                    : manualTrig.config.mock_payload;
            } catch {
                payload = {};
            }
        }
        executeWorkflowPayload(payload);
    }

    function promptFormInputs(formTrigger, onProceed) {
        const fields = formTrigger.config.fields || [];
        openSlideOver({
            title: 'Test Workflow Parameters',
            subtitle: 'Supply form inputs for the App Form Trigger',
            kicker: 'TEST EXECUTION',
            icon: 'play',
            size: 'sm',
            bodyHtml: `
                <div>
                    ${fields.map((f) => `
                        <div class="wf-field-group">
                            <label class="wf-field-label">${escapeHtml(f.label)}</label>
                            ${Array.isArray(f.options) && f.options.length ? `
                                <select class="wf-select wf-form-run-val" data-fkey="${escapeHtml(f.key)}">
                                    ${f.options.map((opt) => `<option value="${escapeHtml(opt)}" ${opt === f.default ? 'selected' : ''}>${escapeHtml(opt)}</option>`).join('')}
                                </select>
                            ` : `
                                <input type="${f.type === 'number' ? 'number' : 'text'}" class="wf-input wf-form-run-val" data-fkey="${escapeHtml(f.key)}" value="${escapeHtml(String(f.default ?? ''))}" />
                            `}
                        </div>
                    `).join('')}
                </div>
            `,
            footerHtml: `
                <button type="button" class="wf-btn-ghost" data-drawer-close>Cancel</button>
                <button type="button" id="wf-confirm-run-btn" class="wf-btn-n8n">Execute Workflow</button>
            `,
            onMount: ({ bodyEl, footerEl }) => {
                footerEl.querySelector('#wf-confirm-run-btn')?.addEventListener('click', () => {
                    const payload = {};
                    bodyEl.querySelectorAll('.wf-form-run-val').forEach((inp) => {
                        payload[inp.dataset.fkey] = inp.value;
                    });
                    closeAllSlideOvers();
                    onProceed(payload);
                });
            }
        });
    }

    async function executeWorkflowPayload(payload, { soloNodeId = null } = {}) {
        isExecuting = true;
        renderCanvasElements();
        const execBtn = container.querySelector('#wf-execute-btn');
        if (execBtn) {
            execBtn.disabled = true;
            const span = execBtn.querySelector('span');
            if (span) span.textContent = 'Executing...';
        }

        try {
            if (isDirty) {
                await saveCurrentApp({ silent: true });
            }

            const runPayload = soloNodeId ? { ...payload, solo_node_id: soloNodeId } : payload;
            const endpoint = isTenantWorkspace ? '/api/v1/workflows/dry-run' : '/api/v1/superadmin/workflows/execute';
            const res = await apiCall(endpoint, {
                method: 'POST',
                body: isTenantWorkspace ? {
                    workflow: currentApp,
                    mock_payload: runPayload
                } : {
                    id: currentApp.id,
                    workflow: currentApp,
                    payload: runPayload,
                    mock_payload: runPayload,
                    trigger_type: soloNodeId ? 'solo_step' : 'test_run'
                }
            });

            const result = res.result || res;
            lastExecutionResult = result;
            isExecuting = false;

            const executedIds = Object.keys(result.node_results || {});
            execDockSelectedNodeId = soloNodeId || executedIds[executedIds.length - 1] || null;
            execDockOpen = !inspectorNodeId;

            const execStatus = result.status || res.status;
            const isOk = ['success', 'ok', 'dry_run', 'executed'].includes(execStatus) && !result.error;
            const stepsCount = result.steps_executed ?? executedIds.length;
            const durMs = result.duration_ms || 1;

            if (isOk) {
                toast.success('Workflow Executed', `${stepsCount} step${stepsCount === 1 ? '' : 's'} completed in ${durMs}ms.`);
            } else {
                toast.error('Execution Error', result.error || res.error || 'A node returned an error.');
            }

            // Refresh UI cleanly
            renderCanvasElements();
            renderExecDock();
            ensureOutputToggleBtn();
            if (inspectorNodeId) {
                renderNdvModal();
            }
        } catch (err) {
            isExecuting = false;
            renderCanvasElements();
            toast.error('Execution Failed', err.message);
        } finally {
            const btn = container.querySelector('#wf-execute-btn');
            if (btn) {
                btn.disabled = false;
                const span = btn.querySelector('span');
                if (span) span.textContent = 'Test workflow';
            }
        }
    }

    function ensureOutputToggleBtn() {
        const bar = container.querySelector('.wf-execute-bar');
        if (!bar || !lastExecutionResult) return;
        let btn = bar.querySelector('#wf-toggle-dock-btn');
        if (!btn) {
            btn = document.createElement('button');
            btn.type = 'button';
            btn.id = 'wf-toggle-dock-btn';
            btn.className = 'wf-btn-ghost';
            btn.style.cssText = 'background:var(--n8n-chrome-bg); box-shadow:0 6px 18px rgba(0,0,0,0.35);';
            btn.innerHTML = `${renderIcon('file-text', { size: 14 })}<span>${execDockOpen ? 'Hide Output' : 'Output'}</span>`;
            btn.addEventListener('click', () => {
                execDockOpen = !execDockOpen;
                renderExecDock();
                const s = btn.querySelector('span');
                if (s) s.textContent = execDockOpen ? 'Hide Output' : 'Output';
            });
            bar.appendChild(btn);
        } else {
            const s = btn.querySelector('span');
            if (s) s.textContent = execDockOpen ? 'Hide Output' : 'Output';
        }
    }

    async function testNodeSolo(nid) {
        if (!currentApp || isExecuting) return;
        let payload = {};
        const manualTrig = currentApp.nodes.find((n) => n.type === 'manual_trigger');
        if (manualTrig?.config?.mock_payload) {
            try {
                payload = typeof manualTrig.config.mock_payload === 'string'
                    ? JSON.parse(manualTrig.config.mock_payload)
                    : manualTrig.config.mock_payload;
            } catch {}
        }
        await executeWorkflowPayload(payload, { soloNodeId: nid });
    }

    function renderExecDock() {
        const dock = container.querySelector('#wf-exec-dock');
        if (!dock) return;

        if (!execDockOpen || !lastExecutionResult) {
            dock.classList.add('is-collapsed');
            dock.innerHTML = '';
            return;
        }

        dock.classList.remove('is-collapsed');
        const resultsMap = lastExecutionResult.node_results || {};
        const executedNids = Object.keys(resultsMap);
        if (!execDockSelectedNodeId || !resultsMap[execDockSelectedNodeId]) {
            execDockSelectedNodeId = executedNids[executedNids.length - 1] || null;
        }

        const activeRes = execDockSelectedNodeId ? resultsMap[execDockSelectedNodeId] : null;
        const ok = ['success', 'ok', 'dry_run', 'executed'].includes(lastExecutionResult.status) && !lastExecutionResult.error;

        dock.innerHTML = `
            <div class="wf-exec-dock-head">
                <div class="d-flex align-items-center gap-2">
                    <span class="badge ${ok ? 'bg-success bg-opacity-25 text-success' : 'bg-danger bg-opacity-25 text-danger'} wf-mono" style="font-size:0.66rem;">
                        ${ok ? '\u2713 SUCCEEDED' : '\u2715 FAILED'}
                    </span>
                    <span class="fw-semibold" style="color:var(--n8n-ink);">${executedNids.length} steps executed</span>
                    <span class="wf-mono" style="color:var(--n8n-ink-muted); font-size:0.7rem;">${lastExecutionResult.duration_ms || 1}ms</span>
                </div>
                <div class="d-flex align-items-center gap-1">
                    <button type="button" id="wf-dock-clear-btn" class="wf-canvas-btn" title="Clear execution state">${renderIcon('trash', { size: 13 })}</button>
                    <button type="button" id="wf-dock-close-btn" class="wf-canvas-btn" title="Close output panel">${renderIcon('x', { size: 14 })}</button>
                </div>
            </div>
            <div class="wf-exec-dock-body">
                <div class="wf-exec-steps-list">
                    ${executedNids.map((nid) => {
                        const r = resultsMap[nid];
                        const node = currentApp.nodes.find((n) => n.id === nid);
                        const label = node?.label || r.node_label || nid;
                        const badgeColor = r.status === 'success' ? '#22c55e' : (r.status === 'skipped' ? '#64748b' : '#ef4444');
                        return `
                            <button type="button" class="wf-exec-step-row ${execDockSelectedNodeId === nid ? 'is-active' : ''}" data-dock-nid="${escapeHtml(nid)}">
                                <span class="d-flex align-items-center gap-2 min-w-0">
                                    <span style="width:7px;height:7px;border-radius:50%;background:${badgeColor};flex-shrink:0;"></span>
                                    <span class="text-truncate">${escapeHtml(label)}</span>
                                </span>
                                <span class="wf-mono" style="font-size:0.68rem; color:var(--n8n-ink-muted);">${r.duration_ms || 1}ms</span>
                            </button>
                        `;
                    }).join('')}
                </div>
                <div class="wf-exec-step-detail">
                    ${activeRes ? `
                        <pre class="wf-json-viewer" style="max-height:150px;">${escapeHtml(JSON.stringify(activeRes.output ?? activeRes.output_payload ?? activeRes, null, 2))}</pre>
                    ` : `<div class="small" style="color:var(--n8n-ink-muted);">Select a step on the left to inspect its JSON output.</div>`}
                </div>
            </div>
        `;

        dock.querySelector('#wf-dock-close-btn')?.addEventListener('click', () => {
            execDockOpen = false;
            renderExecDock();
            ensureOutputToggleBtn();
        });
        dock.querySelector('#wf-dock-clear-btn')?.addEventListener('click', () => {
            lastExecutionResult = null;
            execDockOpen = false;
            container.querySelector('#wf-toggle-dock-btn')?.remove();
            renderExecDock();
            renderCanvasElements();
        });
        dock.querySelectorAll('[data-dock-nid]').forEach((row) => {
            row.addEventListener('click', () => {
                execDockSelectedNodeId = row.dataset.dockNid;
                selectedNodeIds.clear();
                selectedNodeIds.add(execDockSelectedNodeId);
                syncSelectionClasses();
                renderExecDock();
            });
        });
    }

    // ========================================================================
    // 15. FULL EXECUTIONS HISTORY TAB (N8N TWO-PANE RUN EXPLORER)
    // ========================================================================
    function renderExecutionsViewShellHtml() {
        return `
            <div class="wf-executions-view" id="wf-executions-view">
                <div class="wf-executions-sidebar" id="wf-runs-sidebar">
                    <div class="p-4 text-center small" style="color:var(--n8n-ink-muted);">
                        <div class="spinner-border spinner-border-sm mb-2" style="color:#ff6d5a;"></div>
                        <div>Loading executions...</div>
                    </div>
                </div>
                <div class="wf-executions-detail" id="wf-runs-detail">
                    <div class="p-4 small" style="color:var(--n8n-ink-muted);">Select an execution run to inspect node-by-node traces.</div>
                </div>
            </div>
        `;
    }

    async function loadAndRenderExecutionsTab() {
        const sidebar = container.querySelector('#wf-runs-sidebar');
        const detail = container.querySelector('#wf-runs-detail');
        if (!sidebar || !detail || !currentApp) return;

        try {
            const endpoint = isTenantWorkspace
                ? `/api/v1/workflows/logs?workflow_id=${encodeURIComponent(currentApp.id)}`
                : `/api/v1/superadmin/workflows/runs?app_id=${encodeURIComponent(currentApp.id)}`;
            const res = await apiCall(endpoint);
            runsCache = res.logs || res.runs || [];

            if (!runsCache.length) {
                sidebar.innerHTML = `<div class="p-4 text-center small" style="color:var(--n8n-ink-muted);">No executions recorded yet. Run <strong>Test workflow</strong> from the Editor tab.</div>`;
                detail.innerHTML = `<div class="p-5 text-center small" style="color:var(--n8n-ink-muted);">Execution traces will appear here after your first run.</div>`;
                return;
            }

            if (!selectedRunId || !runsCache.some((r) => r.id === selectedRunId)) {
                selectedRunId = runsCache[0].id;
            }

            renderRunsSidebar();
            await selectRunForInspection(selectedRunId);
        } catch (err) {
            sidebar.innerHTML = `<div class="p-4 text-danger small">${escapeHtml(err.message)}</div>`;
        }
    }

    function renderRunsSidebar() {
        const sidebar = container.querySelector('#wf-runs-sidebar');
        if (!sidebar) return;

        sidebar.innerHTML = `
            <div class="d-flex align-items-center justify-content-between px-1 pb-2" style="border-bottom:1px solid var(--n8n-border);">
                <span class="small fw-bold" style="color:var(--n8n-ink);">Recent Runs (${runsCache.length})</span>
                <button type="button" id="wf-refresh-runs-btn" class="wf-canvas-btn" title="Refresh runs">${renderIcon('refresh', { size: 13 })}</button>
            </div>
            ${runsCache.map((r) => {
                const ok = ['success', 'ok', 'dry_run'].includes(r.status);
                const ts = r.started_at ? new Date(Number(r.started_at)) : new Date(r.created_at || Date.now());
                return `
                    <div class="wf-run-list-item ${r.id === selectedRunId ? 'is-selected' : ''}" data-rid="${escapeHtml(r.id)}">
                        <div class="d-flex align-items-center justify-content-between mb-1">
                            <span class="small fw-semibold" style="color:var(--n8n-ink);">${escapeHtml((r.trigger_event || r.trigger_type || 'manual').toUpperCase())}</span>
                            <span class="badge ${ok ? 'bg-success bg-opacity-25 text-success' : 'bg-danger bg-opacity-25 text-danger'} wf-mono" style="font-size:0.64rem;">${escapeHtml(r.status)}</span>
                        </div>
                        <div class="wf-mono" style="font-size:0.69rem; color:var(--n8n-ink-muted);">${ts.toLocaleString()} \u00b7 ${r.duration_ms || 1}ms</div>
                    </div>
                `;
            }).join('')}
        `;

        sidebar.querySelector('#wf-refresh-runs-btn')?.addEventListener('click', loadAndRenderExecutionsTab);
        sidebar.querySelectorAll('.wf-run-list-item').forEach((item) => {
            item.addEventListener('click', () => {
                selectedRunId = item.dataset.rid;
                renderRunsSidebar();
                selectRunForInspection(selectedRunId);
            });
        });
    }

    async function selectRunForInspection(runId) {
        const detail = container.querySelector('#wf-runs-detail');
        if (!detail) return;
        detail.innerHTML = `<div class="p-4 small" style="color:var(--n8n-ink-muted);">Loading trace...</div>`;

        try {
            let run = runsCache.find((r) => r.id === runId);
            if (!isTenantWorkspace) {
                const res = await apiCall(`/api/v1/superadmin/workflows/run-detail?run_id=${encodeURIComponent(runId)}`);
                run = res.run || run;
            }
            selectedRunDetail = run;
            if (!run) return;

            let trace = run.node_results || run.node_trace;
            if (!trace && typeof run.node_results_json === 'string') {
                try { trace = JSON.parse(run.node_results_json); } catch {}
            }
            if (!trace && typeof run.node_trace_json === 'string') {
                try { trace = JSON.parse(run.node_trace_json); } catch {}
            }

            const ok = ['success', 'ok', 'dry_run'].includes(run.status);

            detail.innerHTML = `
                <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 pb-3 mb-3" style="border-bottom:1px solid var(--n8n-border);">
                    <div>
                        <div class="d-flex align-items-center gap-2 mb-1">
                            <span class="badge ${ok ? 'bg-success bg-opacity-25 text-success' : 'bg-danger bg-opacity-25 text-danger'} wf-mono">${escapeHtml(run.status)}</span>
                            <span class="fw-bold" style="color:var(--n8n-ink);">Run ${escapeHtml(String(run.id || '').slice(0, 8))}</span>
                        </div>
                        <div class="wf-mono small" style="color:var(--n8n-ink-muted);">Trigger: ${escapeHtml(run.trigger_event || run.trigger_type || 'manual')} \u00b7 Duration: ${run.duration_ms || 1}ms</div>
                    </div>
                    <button type="button" id="wf-replay-run-canvas" class="wf-btn-n8n">
                        ${renderIcon('workflow', { size: 14 })}
                        <span>Inspect on Canvas</span>
                    </button>
                </div>

                ${run.error_message ? `
                    <div class="p-3 rounded-3 mb-3 small text-danger" style="background:rgba(239,68,68,0.1); border:1px solid rgba(239,68,68,0.3);">
                        ${escapeHtml(run.error_message)}
                    </div>
                ` : ''}

                <div class="wf-field-label">Step-by-Step Node Traces</div>
                <pre class="wf-json-viewer" style="max-height:520px;">${escapeHtml(JSON.stringify(trace || {}, null, 2))}</pre>
            `;

            detail.querySelector('#wf-replay-run-canvas')?.addEventListener('click', () => {
                // Normalize trace into node_results map so canvas displays exact badges & green wires
                const map = {};
                if (Array.isArray(trace)) {
                    trace.forEach((t) => { if (t?.node_id) map[t.node_id] = t; });
                } else if (trace && typeof trace === 'object') {
                    Object.assign(map, trace);
                }
                lastExecutionResult = {
                    status: run.status,
                    duration_ms: run.duration_ms || 1,
                    node_results: map,
                    error: run.error_message || null
                };
                execDockOpen = true;
                editorSubTab = 'editor';
                renderCanvasView();
            });
        } catch (err) {
            detail.innerHTML = `<div class="p-4 text-danger small">${escapeHtml(err.message)}</div>`;
        }
    }

    // ========================================================================
    // 16. INTERACTIVE MINI-APP RUNNER & STARTER BLUEPRINTS
    // ========================================================================
    async function openInteractiveAppRunner(aid) {
        let app = apps.find((a) => a.id === aid);
        if (!app) {
            try {
                const endpoint = isTenantWorkspace
                    ? `/api/v1/workflows/get?id=${encodeURIComponent(aid)}`
                    : `/api/v1/superadmin/workflows/get?id=${encodeURIComponent(aid)}`;
                const res = await apiCall(endpoint);
                app = hydrateAppRecord(res.workflow || res.app);
            } catch (err) {
                toast.error('Load Error', err.message);
                return;
            }
        }

        const formTrigger = app.nodes.find((n) => n.type === 'form_trigger');
        const fields = formTrigger?.config?.fields || [];

        openSlideOver({
            title: app.name,
            subtitle: app.description || 'Interactive Workflow Mini-App',
            kicker: 'MINI-APP RUNNER',
            icon: app.icon || 'zap',
            size: 'md',
            bodyHtml: `
                <div>
                    ${fields.length ? `
                        <div class="mb-3">
                            ${fields.map((f) => `
                                <div class="wf-field-group">
                                    <label class="wf-field-label">${escapeHtml(f.label)}</label>
                                    ${Array.isArray(f.options) && f.options.length ? `
                                        <select class="wf-select wf-runner-field" data-fkey="${escapeHtml(f.key)}">
                                            ${f.options.map((opt) => `<option value="${escapeHtml(opt)}" ${opt === f.default ? 'selected' : ''}>${escapeHtml(opt)}</option>`).join('')}
                                        </select>
                                    ` : `
                                        <input type="${f.type === 'number' ? 'number' : 'text'}" class="wf-input wf-runner-field" data-fkey="${escapeHtml(f.key)}" value="${escapeHtml(String(f.default ?? ''))}" />
                                    `}
                                </div>
                            `).join('')}
                        </div>
                    ` : `
                        <div class="p-3 rounded-3 small mb-3" style="background:var(--lobey-bg-elevated); border:1px solid var(--lobey-border-subtle); color:var(--lobey-text-secondary);">
                            This workflow runs with its configured trigger defaults. Click <strong>Run Now</strong> below.
                        </div>
                    `}
                    <div id="wf-runner-output-mount" class="d-none"></div>
                </div>
            `,
            footerHtml: `
                <button type="button" class="wf-btn-ghost" data-drawer-close>Close</button>
                <button type="button" id="wf-runner-run-btn" class="wf-btn-n8n">
                    ${renderIcon('play', { size: 13 })}
                    <span>Run Now</span>
                </button>
            `,
            onMount: ({ bodyEl, footerEl }) => {
                const runBtn = footerEl.querySelector('#wf-runner-run-btn');
                const outMount = bodyEl.querySelector('#wf-runner-output-mount');

                runBtn?.addEventListener('click', async () => {
                    setButtonLoading(runBtn, true);
                    const payload = {};
                    bodyEl.querySelectorAll('.wf-runner-field').forEach((inp) => {
                        payload[inp.dataset.fkey] = inp.value;
                    });

                    try {
                        const endpoint = isTenantWorkspace ? '/api/v1/workflows/dry-run' : '/api/v1/superadmin/workflows/execute';
                        const res = await apiCall(endpoint, {
                            method: 'POST',
                            body: isTenantWorkspace
                                ? { workflow: app, mock_payload: payload }
                                : { id: app.id, workflow: app, payload, mock_payload: payload, trigger_type: 'app_runner' }
                        });
                        const runRes = res.result || res;
                        const ok = ['success', 'ok', 'dry_run', 'executed'].includes(runRes.status) && !runRes.error;
                        outMount.classList.remove('d-none');
                        outMount.innerHTML = `
                            <div class="mt-3 pt-3" style="border-top:1px solid var(--lobey-border-subtle);">
                                <div class="d-flex align-items-center justify-content-between mb-2">
                                    <span class="wf-field-label mb-0">Execution Result (${runRes.duration_ms || 1}ms)</span>
                                    <span class="badge ${ok ? 'bg-success bg-opacity-25 text-success' : 'bg-danger bg-opacity-25 text-danger'} wf-mono" style="font-size:0.65rem;">${escapeHtml(runRes.status)}</span>
                                </div>
                                <pre class="wf-json-viewer">${escapeHtml(JSON.stringify(runRes.final_output ?? runRes.node_results ?? runRes, null, 2))}</pre>
                            </div>
                        `;
                        toast.success('Run Finished', `Completed in ${runRes.duration_ms || 1}ms.`);
                    } catch (err) {
                        toast.error('Execution Failed', err.message);
                    } finally {
                        setButtonLoading(runBtn, false);
                    }
                });
            }
        });
    }

    function openTemplatesDrawer() {
        const blueprints = [
            {
                name: 'Student Admission & Guardian Welcome Dispatch',
                category: 'automation',
                description: 'Triggers on student admission, sends a branded SMTP welcome email to the guardian, and mints the official admission slip PDF.',
                icon: 'user-plus',
                color: '#10b981',
                trigger_event: 'student_admitted',
                nodes: [
                    { id: 'node_trigger', type: 'student_admitted', label: 'Student Admitted', category: 'trigger', icon: 'user-plus', color: '#10b981', x: 100, y: 220, config: { target_status: 'active' } },
                    { id: 'node_email', type: 'send_school_email', label: 'Welcome Email', category: 'action', icon: 'mail', color: '#3b82f6', x: 360, y: 220, config: { to_email: '{{ $trigger.student.guardian_email }}', subject: 'Welcome to Our School', body: 'Dear Parent,\n\nWe are delighted to welcome {{ $trigger.student.full_name }} (Admission No: {{ $trigger.student.admission_number }}).' } },
                    { id: 'node_pdf', type: 'mint_official_receipt_pdf', label: 'Mint Admission Slip', category: 'action', icon: 'file-text', color: '#3b82f6', x: 620, y: 220, config: { receipt_format: 'A4_duplex' } }
                ],
                edges: [
                    { id: 'bp_e1', from_node: 'node_trigger', from_port: 'out', to_node: 'node_email', to_port: 'in' },
                    { id: 'bp_e2', from_node: 'node_email', from_port: 'out', to_node: 'node_pdf', to_port: 'in' }
                ]
            },
            {
                name: 'High-Value Tuition Receipt Router (IF Branch)',
                category: 'automation',
                description: 'Fires on fee receipt minting, branches via IF (>= \u20a650,000) to generate an official sealed PDF or send a standard guardian receipt email.',
                icon: 'receipt',
                color: '#f59e0b',
                trigger_event: 'fee_receipt_minted',
                nodes: [
                    { id: 'node_trigger', type: 'fee_receipt_minted', label: 'Fee Receipt Minted', category: 'trigger', icon: 'receipt', color: '#10b981', x: 100, y: 220, config: { min_amount: 1000 } },
                    { id: 'node_cond', type: 'if_else_condition', label: 'Amount >= \u20a650k?', category: 'logic', icon: 'filter', color: '#f59e0b', x: 360, y: 220, config: { field: '{{ $trigger.receipt.amount }}', operator: '>=', value: '50000' } },
                    { id: 'node_receipt', type: 'mint_official_receipt_pdf', label: 'Mint Sealed PDF', category: 'action', icon: 'file-text', color: '#3b82f6', x: 620, y: 120, config: { receipt_format: 'A4_duplex' } },
                    { id: 'node_email', type: 'send_school_email', label: 'Email Confirmation', category: 'action', icon: 'mail', color: '#3b82f6', x: 620, y: 320, config: { to_email: '{{ $trigger.student.guardian_email }}', subject: 'Official Payment Receipt', body: 'Tuition payment of \u20a6{{ $trigger.receipt.amount }} confirmed.' } }
                ],
                edges: [
                    { id: 'bp_f1', from_node: 'node_trigger', from_port: 'out', to_node: 'node_cond', to_port: 'in' },
                    { id: 'bp_f2', from_node: 'node_cond', from_port: 'true', to_node: 'node_receipt', to_port: 'in' },
                    { id: 'bp_f3', from_node: 'node_cond', from_port: 'false', to_node: 'node_email', to_port: 'in' }
                ]
            },
            {
                name: 'AI Attendance Absence Alert & Summary',
                category: 'ai_assistant',
                description: 'Monitors roll-call absences, pauses a brief verification buffer, drafts a caring Gemini AI parent note, and emails the guardian.',
                icon: 'sparkles',
                color: '#8b5cf6',
                trigger_event: 'student_marked_absent',
                nodes: [
                    { id: 'node_trigger', type: 'student_marked_absent', label: 'Marked Absent', category: 'trigger', icon: 'alert-triangle', color: '#f59e0b', x: 100, y: 220, config: { consecutive_days: 1 } },
                    { id: 'node_wait', type: 'delay_wait', label: 'Wait Buffer', category: 'logic', icon: 'clock', color: '#f59e0b', x: 360, y: 220, config: { delay_seconds: 2 } },
                    { id: 'node_ai', type: 'run_gemini_ai', label: 'Draft AI Message', category: 'ai', icon: 'sparkles', color: '#8b5cf6', x: 620, y: 220, config: { prompt: 'Draft a polite attendance check-in for {{ $trigger.student.full_name }}.', output_key: 'ai_summary' } },
                    { id: 'node_email', type: 'send_school_email', label: 'Notify Guardian', category: 'action', icon: 'mail', color: '#3b82f6', x: 880, y: 220, config: { to_email: '{{ $trigger.student.guardian_email }}', subject: 'Morning Attendance Check-In', body: 'Dear Parent,\n\n{{ $trigger.student.full_name }} was marked absent this morning.' } }
                ],
                edges: [
                    { id: 'bp_a1', from_node: 'node_trigger', from_port: 'out', to_node: 'node_wait', to_port: 'in' },
                    { id: 'bp_a2', from_node: 'node_wait', from_port: 'out', to_node: 'node_ai', to_port: 'in' },
                    { id: 'bp_a3', from_node: 'node_ai', from_port: 'out', to_node: 'node_email', to_port: 'in' }
                ]
            }
        ];

        openSlideOver({
            title: 'Starter Blueprints',
            subtitle: 'Clone a neatly spaced production workflow directly onto your canvas',
            kicker: 'N8N BLUEPRINTS',
            icon: 'sparkles',
            size: 'md',
            bodyHtml: `
                <div class="d-flex flex-column gap-3">
                    ${blueprints.map((bp, idx) => `
                        <div class="p-3 rounded-3 d-flex flex-column gap-2" style="background:var(--lobey-bg-elevated); border:1px solid var(--lobey-border-subtle);">
                            <div class="d-flex align-items-center gap-2">
                                <span class="wf-app-icon-badge" style="width:36px;height:36px;background:${bp.color};">
                                    ${renderIcon(bp.icon, { size: 16 })}
                                </span>
                                <div>
                                    <div class="small fw-bold" style="color:var(--lobey-text-primary);">${escapeHtml(bp.name)}</div>
                                    <div class="wf-mono" style="font-size:0.68rem; color:var(--lobey-text-secondary);">${bp.nodes.length} nodes \u00b7 ${bp.edges.length} connectors</div>
                                </div>
                            </div>
                            <p class="small mb-2" style="color:var(--lobey-text-secondary); font-size:0.76rem;">${escapeHtml(bp.description)}</p>
                            <button type="button" class="wf-btn-n8n w-100 wf-clone-blueprint-btn" data-bpidx="${idx}">
                                Clone &amp; Open in Editor
                            </button>
                        </div>
                    `).join('')}
                </div>
            `,
            onMount: ({ bodyEl }) => {
                bodyEl.querySelectorAll('.wf-clone-blueprint-btn').forEach((btn) => {
                    btn.addEventListener('click', async () => {
                        const bp = blueprints[Number(btn.dataset.bpidx)];
                        if (!bp) return;
                        closeAllSlideOvers();
                        const hydrated = hydrateAppRecord({ ...bp, id: '', status: 'draft' });
                        try {
                            const endpoint = isTenantWorkspace ? '/api/v1/workflows/save' : '/api/v1/superadmin/workflows/save';
                            const res = await apiCall(endpoint, {
                                method: 'POST',
                                body: buildSaveBody(hydrated, { isNew: true })
                            });
                            const created = hydrateAppRecord(res.workflow || res.app || hydrated);
                            apps.unshift(created);
                            toast.success('Blueprint Cloned', `${created.name} opened on canvas.`);
                            openAppCanvas(created.id);
                        } catch (err) {
                            toast.error('Clone Failed', err.message);
                        }
                    });
                });
            }
        });
    }

    // ========================================================================
    // 17. CRUD & APP LIFECYCLE CONTROLLERS
    // ========================================================================
    async function openAppCanvas(aid) {
        try {
            const endpoint = isTenantWorkspace
                ? `/api/v1/workflows/get?id=${encodeURIComponent(aid)}`
                : `/api/v1/superadmin/workflows/get?id=${encodeURIComponent(aid)}`;
            const res = await apiCall(endpoint);
            currentApp = hydrateAppRecord(res.workflow || res.app);

            // Auto-space legacy workflows ONLY if nodes actually overlap
            if (hasCrampedOrOverlappingNodes(currentApp.nodes)) {
                computeTidyLayout(currentApp.nodes, currentApp.edges);
            }

            isDirty = false;
            activeView = 'canvas';
            editorSubTab = 'editor';
            creatorOpen = false;
            inspectorNodeId = null;
            selectedNodeIds.clear();
            selectedEdgeId = null;
            hoveredEdgeId = null;
            lastExecutionResult = null;
            execDockOpen = false;
            undoStack = [];
            redoStack = [];

            renderView();
            const vp = container.closest('.os-viewport');
            if (vp) vp.scrollTop = 0;
            if (window.scrollY > 0) window.scrollTo({ top: 0, behavior: 'instant' });
            requestAnimationFrame(() => fitViewToNodes());
        } catch (err) {
            toast.error('Load Error', err.message);
        }
    }

    async function saveCurrentApp({ silent = false } = {}) {
        if (!currentApp) return;
        const saveBtn = container.querySelector('#wf-save-app-btn');
        if (saveBtn) saveBtn.disabled = true;

        try {
            const endpoint = isTenantWorkspace ? '/api/v1/workflows/save' : '/api/v1/superadmin/workflows/save';
            const res = await apiCall(endpoint, {
                method: 'POST',
                body: buildSaveBody(currentApp, { isNew: false })
            });
            const saved = hydrateAppRecord(res.workflow || res.app || currentApp);
            currentApp.id = saved.id;
            currentApp.slug = saved.slug;
            currentApp.updated_at = saved.updated_at;
            markDirty(false);

            const idx = apps.findIndex((a) => a.id === currentApp.id);
            if (idx >= 0) apps[idx] = saved;
            else apps.unshift(saved);

            if (!silent) {
                toast.success('Workflow Saved', `${currentApp.name} saved.`);
            }
        } catch (err) {
            toast.error('Save Failed', err.message);
        } finally {
            if (saveBtn) saveBtn.disabled = false;
        }
    }

    function openCreateAppModal() {
        openSlideOver({
            title: 'New Workflow',
            subtitle: 'Initialize an authentic n8n visual canvas',
            kicker: 'CREATE WORKFLOW',
            icon: 'plus',
            size: 'sm',
            bodyHtml: `
                <div class="wf-field-group">
                    <label class="wf-field-label">Workflow Name</label>
                    <input type="text" id="wf-create-name" class="wf-input" placeholder="e.g. Fee Payment Notification Flow" autofocus />
                </div>
                <div class="wf-field-group">
                    <label class="wf-field-label">Category</label>
                    <select id="wf-create-cat" class="wf-select">
                        <option value="automation">Automation</option>
                        <option value="school_module">Module Workflow</option>
                        <option value="integration">Integration</option>
                        <option value="ai_assistant">AI Assistant</option>
                    </select>
                </div>
                <div class="wf-field-group">
                    <label class="wf-field-label">Starter Trigger</label>
                    <select id="wf-create-trigger" class="wf-select">
                        <option value="manual_trigger">Manual Trigger (Test with JSON)</option>
                        <option value="webhook_trigger">Inbound Webhook (HTTP POST)</option>
                        <option value="scheduled_cron">Schedule Trigger (Cron)</option>
                        <option value="student_admitted">Student Admitted</option>
                        <option value="fee_receipt_minted">Fee Receipt Minted</option>
                        <option value="empty">Blank Canvas (Add first step manually)</option>
                    </select>
                </div>
                <div class="wf-field-group">
                    <label class="wf-field-label">Description</label>
                    <textarea id="wf-create-desc" class="wf-textarea" rows="2" placeholder="Describe what this workflow automates..."></textarea>
                </div>
            `,
            footerHtml: `
                <button type="button" class="wf-btn-ghost" data-drawer-close>Cancel</button>
                <button type="button" id="wf-confirm-create-btn" class="wf-btn-n8n">Create &amp; Open Editor</button>
            `,
            onMount: ({ bodyEl, footerEl }) => {
                footerEl.querySelector('#wf-confirm-create-btn')?.addEventListener('click', async () => {
                    const name = bodyEl.querySelector('#wf-create-name')?.value.trim();
                    if (!name) {
                        toast.error('Name Required', 'Enter a workflow name.');
                        return;
                    }
                    const category = bodyEl.querySelector('#wf-create-cat')?.value || 'automation';
                    const description = bodyEl.querySelector('#wf-create-desc')?.value.trim() || '';
                    const trigType = bodyEl.querySelector('#wf-create-trigger')?.value || 'manual_trigger';

                    const initNodes = [];
                    if (trigType !== 'empty') {
                        const spec = COMPONENT_BY_TYPE.get(trigType) || COMPONENT_TYPES[0];
                        initNodes.push(createNodeObj('node_trigger', spec, 100, 220));
                    }

                    const draftApp = hydrateAppRecord({
                        id: '',
                        name,
                        category,
                        description,
                        status: 'draft',
                        icon: 'workflow',
                        color: '#ff6d5a',
                        nodes: initNodes,
                        edges: []
                    });

                    try {
                        const endpoint = isTenantWorkspace ? '/api/v1/workflows/save' : '/api/v1/superadmin/workflows/save';
                        const res = await apiCall(endpoint, {
                            method: 'POST',
                            body: buildSaveBody(draftApp, { isNew: true })
                        });
                        const created = hydrateAppRecord(res.workflow || res.app || draftApp);
                        apps.unshift(created);
                        closeAllSlideOvers();
                        toast.success('Workflow Created', 'Canvas initialized.');
                        openAppCanvas(created.id);
                    } catch (err) {
                        toast.error('Create Failed', err.message);
                    }
                });
            }
        });
    }

    function openAppSettingsModal() {
        if (!currentApp) return;
        openSlideOver({
            title: 'Workflow Settings',
            subtitle: 'Name, webhook slug, category & description',
            kicker: 'SETTINGS',
            icon: 'sliders',
            size: 'sm',
            bodyHtml: `
                <div class="wf-field-group">
                    <label class="wf-field-label">Workflow Name</label>
                    <input type="text" id="wf-set-name" class="wf-input" value="${escapeHtml(currentApp.name)}" />
                </div>
                <div class="wf-field-group">
                    <label class="wf-field-label">Webhook Slug</label>
                    <input type="text" id="wf-set-slug" class="wf-input wf-mono" value="${escapeHtml(currentApp.slug || '')}" />
                </div>
                <div class="wf-field-group">
                    <label class="wf-field-label">N8N Production Webhook URL</label>
                    <input type="url" id="wf-set-production-webhook" class="wf-input wf-mono" value="${escapeHtml(currentApp.settings?.lobeyProductionWebhook || '')}" placeholder="https://n8n.example.com/webhook/..." autocomplete="url" />
                    <div class="wf-field-help">Paste the production webhook for this imported or exported workflow.</div>
                </div>
                <div class="wf-field-group">
                    <label class="wf-field-label">Category</label>
                    <select id="wf-set-cat" class="wf-select">
                        <option value="automation" ${currentApp.category === 'automation' ? 'selected' : ''}>Automation</option>
                        <option value="school_module" ${currentApp.category === 'school_module' ? 'selected' : ''}>Module Workflow</option>
                        <option value="integration" ${currentApp.category === 'integration' ? 'selected' : ''}>Integration</option>
                        <option value="ai_assistant" ${currentApp.category === 'ai_assistant' ? 'selected' : ''}>AI Assistant</option>
                    </select>
                </div>
                <div class="wf-field-group">
                    <label class="wf-field-label">Description</label>
                    <textarea id="wf-set-desc" class="wf-textarea" rows="3">${escapeHtml(currentApp.description || '')}</textarea>
                </div>
            `,
            footerHtml: `
                <button type="button" class="wf-btn-ghost" data-drawer-close>Cancel</button>
                <button type="button" id="wf-save-settings-btn" class="wf-btn-n8n">Save Settings</button>
            `,
            onMount: ({ bodyEl, footerEl }) => {
                footerEl.querySelector('#wf-save-settings-btn')?.addEventListener('click', async () => {
                    const productionWebhook = bodyEl.querySelector('#wf-set-production-webhook')?.value.trim() || '';
                    if (productionWebhook && !/^https?:\/\/[^\s]+$/i.test(productionWebhook)) {
                        toast.error('Invalid webhook', 'Enter a complete HTTP or HTTPS production webhook URL.');
                        bodyEl.querySelector('#wf-set-production-webhook')?.focus();
                        return;
                    }
                    currentApp.name = bodyEl.querySelector('#wf-set-name')?.value.trim() || currentApp.name;
                    currentApp.slug = bodyEl.querySelector('#wf-set-slug')?.value.trim() || currentApp.slug;
                    currentApp.category = bodyEl.querySelector('#wf-set-cat')?.value || currentApp.category;
                    currentApp.description = bodyEl.querySelector('#wf-set-desc')?.value.trim() || '';
                    currentApp.settings = {
                        ...(currentApp.settings && typeof currentApp.settings === 'object' ? currentApp.settings : {}),
                        lobeyProductionWebhook: productionWebhook
                    };
                    closeAllSlideOvers();
                    await saveCurrentApp();
                    renderCanvasView();
                });
            }
        });
    }

    async function duplicateApp(aid) {
        try {
            const endpoint = isTenantWorkspace ? '/api/v1/workflows/duplicate' : '/api/v1/superadmin/workflows/duplicate';
            const res = await apiCall(endpoint, {
                method: 'POST',
                body: { id: aid }
            });
            const dup = hydrateAppRecord(res.workflow || res.app);
            apps.unshift(dup);
            toast.success('Workflow Duplicated', `Created ${dup.name}.`);
            openAppCanvas(dup.id);
        } catch (err) {
            toast.error('Duplicate Failed', err.message);
        }
    }

    function exportAppJson(app) {
        const cleanExport = {
            name: app.name,
            slug: app.slug,
            description: app.description,
            category: app.category,
            icon: app.icon,
            color: app.color,
            nodes: app.nodes,
            edges: app.edges,
            settings: app.settings || {}
        };
        const blob = new Blob([JSON.stringify(cleanExport, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${app.slug || 'workflow'}.n8n.json`;
        a.click();
        URL.revokeObjectURL(url);
        toast.info('Exported', 'Workflow JSON downloaded.');
    }

    async function toggleAppStatus(app) {
        const nextStatus = app.status === 'active' ? 'draft' : 'active';
        try {
            const updated = { ...app, status: nextStatus };
            const endpoint = isTenantWorkspace ? '/api/v1/workflows/save' : '/api/v1/superadmin/workflows/save';
            const res = await apiCall(endpoint, {
                method: 'POST',
                body: buildSaveBody(updated, { isNew: false })
            });
            const saved = hydrateAppRecord(res.workflow || res.app || updated);
            const idx = apps.findIndex((a) => a.id === app.id);
            if (idx >= 0) apps[idx] = saved;
            toast.success('Status Updated', `Workflow is now ${nextStatus}.`);
            renderCatalogView();
        } catch (err) {
            toast.error('Update Failed', err.message);
        }
    }

    async function deleteApp(aid) {
        confirmDialog({
            title: 'Delete Workflow?',
            message: 'Are you sure you want to permanently delete this workflow and its execution history?',
            confirmLabel: 'Delete Permanently',
            variant: 'danger',
            onConfirm: async () => {
                try {
                    const endpoint = isTenantWorkspace ? '/api/v1/workflows/delete' : '/api/v1/superadmin/workflows/delete';
                    await apiCall(endpoint, { method: 'POST', body: { id: aid } });
                    apps = apps.filter((a) => a.id !== aid);
                    toast.success('Deleted', 'Workflow removed.');
                    activeView = 'catalog';
                    currentApp = null;
                    renderView();
                } catch (err) {
                    toast.error('Delete Failed', err.message);
                }
            }
        });
    }

    // Start Studio
    init();
}
