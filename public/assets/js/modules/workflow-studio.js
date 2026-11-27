/**
 * ============================================================================
 * LOBEY OS — N8N WORKFLOW APP STUDIO MODULE
 * Visual Node-Based Workflow Automation Canvas, Component Palette,
 * Bezier Connection Wires, Live Execution Runner & Interactive Mini-Apps.
 * ============================================================================
 */

import { escapeHtml, setButtonLoading, renderEmptyState } from '../ui/components.js';
import { renderIcon } from '../ui/icons.js';
import { toast, confirmDialog } from '../ui/notifications.js';
import { openSlideOver, openMenu, closeAllSlideOvers } from '../ui/overlays.js';

// ============================================================================
// 1. COMPONENT SPECIFICATIONS & REGISTRY
// ============================================================================
export const COMPONENT_TYPES = [
    // TRIGGERS
    {
        type: 'student_admitted',
        category: 'trigger',
        categoryLabel: 'Trigger',
        label: 'Student Admitted',
        subtitle: 'Fires when new student is registered or enrolled',
        icon: 'user-plus',
        color: '#10b981',
        defaultConfig: { target_status: 'active' },
        ports: { in: false, out: [{ id: 'out', label: 'Output' }] }
    },
    {
        type: 'fee_receipt_minted',
        category: 'trigger',
        categoryLabel: 'Trigger',
        label: 'Fee Receipt Minted',
        subtitle: 'Fires when official tuition fee receipt is minted',
        icon: 'receipt',
        color: '#10b981',
        defaultConfig: { min_amount: 0 },
        ports: { in: false, out: [{ id: 'out', label: 'Output' }] }
    },
    {
        type: 'paystack_webhook_verified',
        category: 'trigger',
        categoryLabel: 'Trigger',
        label: 'Paystack Webhook Verified',
        subtitle: 'Fires on verified Paystack charge.success webhook',
        icon: 'zap',
        color: '#10b981',
        defaultConfig: { event_type: 'charge.success' },
        ports: { in: false, out: [{ id: 'out', label: 'Output' }] }
    },
    {
        type: 'student_marked_absent',
        category: 'trigger',
        categoryLabel: 'Trigger',
        label: 'Student Marked Absent',
        subtitle: 'Fires on roll-call absence recorded in morning register',
        icon: 'alert-triangle',
        color: '#10b981',
        defaultConfig: { consecutive_days: 1 },
        ports: { in: false, out: [{ id: 'out', label: 'Output' }] }
    },
    {
        type: 'term_results_locked',
        category: 'trigger',
        categoryLabel: 'Trigger',
        label: 'Term Results Locked',
        subtitle: 'Fires when term grades and result sheets are approved',
        icon: 'lock',
        color: '#10b981',
        defaultConfig: { term: 'current' },
        ports: { in: false, out: [{ id: 'out', label: 'Output' }] }
    },
    {
        type: 'scheduled_cron',
        category: 'trigger',
        categoryLabel: 'Trigger',
        label: 'Scheduled Cron',
        subtitle: 'Cron schedule (daily morning, weekly roll call, term end)',
        icon: 'clock',
        color: '#10b981',
        defaultConfig: { cron_expression: '0 8 * * 1-5', preset: 'daily_morning' },
        ports: { in: false, out: [{ id: 'out', label: 'Output' }] }
    },
    {
        type: 'manual_trigger',
        category: 'trigger',
        categoryLabel: 'Trigger',
        label: 'Manual Trigger',
        subtitle: 'Run manually via button or API test payload',
        icon: 'play',
        color: '#10b981',
        defaultConfig: { mock_payload: '{\n  "student": {\n    "full_name": "Tunde Adebayo",\n    "admission_number": "BCA/2026/042",\n    "guardian_email": "parent@example.com"\n  }\n}' },
        ports: { in: false, out: [{ id: 'out', label: 'Output' }] }
    },
    {
        type: 'webhook_trigger',
        category: 'trigger',
        categoryLabel: 'Trigger',
        label: 'Inbound Webhook',
        subtitle: 'Listen for external inbound HTTP requests',
        icon: 'zap',
        color: '#10b981',
        defaultConfig: { path: '', method: 'POST', auth_required: true },
        ports: { in: false, out: [{ id: 'out', label: 'Output' }] }
    },
    {
        type: 'form_trigger',
        category: 'trigger',
        categoryLabel: 'Trigger',
        label: 'Interactive App Form',
        subtitle: 'User input form to build standalone apps',
        icon: 'file-text',
        color: '#10b981',
        defaultConfig: {
            fields: [
                { key: 'input_param', label: 'Parameter 1', type: 'text', default: '' }
            ]
        },
        ports: { in: false, out: [{ id: 'out', label: 'Output' }] }
    },

    // LOGIC & FLOW CONTROL
    {
        type: 'if_else_condition',
        category: 'logic',
        categoryLabel: 'Logic & Flow',
        label: 'If / Else Condition',
        subtitle: 'Branch flow based on field comparisons',
        icon: 'filter',
        color: '#f59e0b',
        defaultConfig: { field: '{{ $trigger.receipt.amount }}', operator: '>=', value: '50000' },
        ports: { in: true, out: [{ id: 'true', label: 'True' }, { id: 'false', label: 'False' }] }
    },
    {
        type: 'condition',
        category: 'logic',
        categoryLabel: 'Logic & Flow',
        label: 'IF Condition (Legacy)',
        subtitle: 'Branch flow based on field comparisons',
        icon: 'filter',
        color: '#f59e0b',
        defaultConfig: { field: '{{$json.count}}', operator: 'greater_than', value: 0 },
        ports: { in: true, out: [{ id: 'true', label: 'True' }, { id: 'false', label: 'False' }] }
    },
    {
        type: 'delay_wait',
        category: 'logic',
        categoryLabel: 'Logic & Flow',
        label: 'Delay / Wait',
        subtitle: 'Pause execution before next action step',
        icon: 'clock',
        color: '#f59e0b',
        defaultConfig: { delay_seconds: 2 },
        ports: { in: true, out: [{ id: 'out', label: 'Output' }] }
    },
    {
        type: 'delay',
        category: 'logic',
        categoryLabel: 'Logic & Flow',
        label: 'Wait / Delay (Legacy)',
        subtitle: 'Pause execution for specified duration',
        icon: 'clock',
        color: '#f59e0b',
        defaultConfig: { seconds: 1 },
        ports: { in: true, out: [{ id: 'out', label: 'Output' }] }
    },
    {
        type: 'filter_records',
        category: 'logic',
        categoryLabel: 'Logic & Flow',
        label: 'Filter Records',
        subtitle: 'Filter student or ledger arrays against criteria',
        icon: 'sliders',
        color: '#f59e0b',
        defaultConfig: { filter_field: 'status', match_value: 'active' },
        ports: { in: true, out: [{ id: 'out', label: 'Output' }] }
    },
    {
        type: 'transform_code',
        category: 'logic',
        categoryLabel: 'Logic & Flow',
        label: 'Code / Transform',
        subtitle: 'JavaScript data mapping and calculations',
        icon: 'code',
        color: '#f59e0b',
        defaultConfig: { code: "// Transform data\nreturn {\n  ...$input,\n  processed_at: Date.now()\n};" },
        ports: { in: true, out: [{ id: 'out', label: 'Output' }] }
    },

    // ACTIONS & INTEGRATIONS
    {
        type: 'send_school_email',
        category: 'action',
        categoryLabel: 'Actions & Integrations',
        label: 'Send School SMTP Email',
        subtitle: 'Dispatch custom branded email via school SMTP',
        icon: 'mail',
        color: '#3b82f6',
        defaultConfig: { to_email: '{{ $trigger.student.guardian_email }}', subject: 'Notification from School', body: 'Dear Parent,\n\nPlease note: {{ $trigger.student.full_name }} was admitted.' },
        ports: { in: true, out: [{ id: 'out', label: 'Output' }] }
    },
    {
        type: 'mint_official_receipt_pdf',
        category: 'action',
        categoryLabel: 'Actions & Integrations',
        label: 'Mint Official Receipt PDF',
        subtitle: 'Generate authenticated fee receipt document',
        icon: 'file-text',
        color: '#3b82f6',
        defaultConfig: { receipt_format: 'A4_duplex' },
        ports: { in: true, out: [{ id: 'out', label: 'Output' }] }
    },
    {
        type: 'assign_student_class_arm',
        category: 'action',
        categoryLabel: 'Actions & Integrations',
        label: 'Assign Student to Class Arm',
        subtitle: 'Update student classroom or arm placement',
        icon: 'users',
        color: '#3b82f6',
        defaultConfig: { student_id: '{{ $trigger.student.id }}', class_arm_id: '' },
        ports: { in: true, out: [{ id: 'out', label: 'Output' }] }
    },
    {
        type: 'post_ledger_adjustment',
        category: 'action',
        categoryLabel: 'Actions & Integrations',
        label: 'Post Ledger Adjustment',
        subtitle: 'Post debit or credit to student billing ledger',
        icon: 'bursary',
        color: '#3b82f6',
        defaultConfig: { student_id: '{{ $trigger.student.id }}', entry_type: 'credit', amount: 0, description: 'Tuition adjustment' },
        ports: { in: true, out: [{ id: 'out', label: 'Output' }] }
    },
    {
        type: 'call_external_webhook',
        category: 'action',
        categoryLabel: 'Actions & Integrations',
        label: 'Call External Webhook',
        subtitle: 'POST/GET JSON payload to external webhook or REST API',
        icon: 'globe',
        color: '#06b6d4',
        defaultConfig: { url: 'https://httpbin.org/post', method: 'POST', body: '{\n  "payload": {{ $json }}\n}' },
        ports: { in: true, out: [{ id: 'out', label: 'Output' }] }
    },
    {
        type: 'run_gemini_ai',
        category: 'ai',
        categoryLabel: 'AI Copilot',
        label: 'Run Gemini AI Summary',
        subtitle: 'Generate AI summary, recommendation or report draft',
        icon: 'sparkles',
        color: '#8b5cf6',
        defaultConfig: { prompt: 'Summarize {{ $trigger.student.full_name }}\'s attendance and academic standing.', output_key: 'ai_summary' },
        ports: { in: true, out: [{ id: 'out', label: 'Output' }] }
    },
    {
        type: 'http_request',
        category: 'action',
        categoryLabel: 'Actions & Integrations',
        label: 'HTTP Request (Legacy)',
        subtitle: 'Call external REST API or webhook',
        icon: 'globe',
        color: '#3b82f6',
        defaultConfig: { url: 'https://httpbin.org/post', method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '' },
        ports: { in: true, out: [{ id: 'out', label: 'Output' }] }
    },
    {
        type: 'db_query',
        category: 'database',
        categoryLabel: 'Database',
        label: 'Lobey DB Query',
        subtitle: 'Read schools, students, ledgers or grades',
        icon: 'data-tools',
        color: '#06b6d4',
        defaultConfig: { entity: 'tenants', query: 'SELECT * FROM tenants LIMIT 20' },
        ports: { in: true, out: [{ id: 'out', label: 'Output' }] }
    },
    {
        type: 'notification',
        category: 'action',
        categoryLabel: 'Actions & Integrations',
        label: 'Send Alert / Banner',
        subtitle: 'Push broadcast banner or operator alert',
        icon: 'megaphone',
        color: '#ec4899',
        defaultConfig: { channel: 'banner', severity: 'info', message: 'Automated notification' },
        ports: { in: true, out: [{ id: 'out', label: 'Output' }] }
    },
    {
        type: 'response_view',
        category: 'ui',
        categoryLabel: 'UI / View',
        label: 'Return App Card',
        subtitle: 'Render structured result in mini-app runner',
        icon: 'check',
        color: '#14b8a6',
        defaultConfig: { kicker: 'EXECUTION RESULT', title: 'Task Completed', badge: 'Finished', format: 'card' },
        ports: { in: true, out: [] }
    }
];

const COMPONENT_BY_TYPE = new Map(COMPONENT_TYPES.map((c) => [c.type, c]));

// ============================================================================
// 2. MAIN WORKFLOW STUDIO CONTROLLER
// ============================================================================
export function renderWorkflowStudio(container, { tenant, operator, navigateTo, officeFetch } = {}) {
    let activeView = 'catalog'; // 'catalog' | 'canvas'
    let apps = [];
    let kpis = { total_apps: 0, active_apps: 0, draft_apps: 0, total_runs: 0, success_rate: 100 };
    let currentApp = null;
    let selectedCategory = 'all';
    let searchQuery = '';

    const isTenantWorkspace = Boolean(tenant?.id || !officeFetch);

    async function apiCall(endpoint, opts = {}) {
        if (typeof officeFetch === 'function' && endpoint.includes('/superadmin/')) {
            return officeFetch(endpoint, opts);
        }
        const tid = tenant?.id || '';
        const token = localStorage.getItem(`lobey_jwt_${tid}`) || '';
        const res = await fetch(endpoint, {
            method: opts.method || 'GET',
            headers: {
                'Content-Type': 'application/json',
                ...(token ? { Authorization: `Bearer ${token}` } : {}),
                ...(opts.headers || {})
            },
            body: opts.body ? (typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body)) : undefined
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Workflow request failed.');
        return data;
    }

    // Canvas Engine State
    let canvasPan = { x: 0, y: 0 };
    let canvasZoom = 1;
    let isPanning = false;
    let panStart = { x: 0, y: 0 };
    let isDraggingNode = false;
    let dragNodeId = null;
    let dragStartPos = { x: 0, y: 0 };
    let selectedNodeId = null;
    let activeWireDrag = null; // { fromNode, fromPort, startX, startY, currentX, currentY }
    let lastExecutionResult = null;
    let isDirty = false;

    // Load Initial Data
    async function init() {
        container.innerHTML = `<div class="p-5 text-center text-muted"><div class="spinner-border spinner-border-sm text-primary mb-2"></div><div>Loading Workflow Studio...</div></div>`;
        try {
            const endpoint = isTenantWorkspace ? '/api/v1/workflows/list' : '/api/v1/superadmin/workflows';
            const res = await apiCall(endpoint);
            apps = (res.workflows || res.apps || []).map((w) => {
                if (typeof w.definition_json === 'string') {
                    try {
                        const parsed = JSON.parse(w.definition_json);
                        return { ...w, ...parsed };
                    } catch {}
                }
                return w;
            });
            kpis = {
                total_apps: apps.length,
                active_apps: apps.filter((a) => a.status === 'active').length,
                draft_apps: apps.filter((a) => a.status === 'draft').length,
                total_runs: apps.reduce((acc, a) => acc + (a.run_count || 0), 0),
                success_rate: 100
            };
            renderView();
        } catch (err) {
            container.innerHTML = `<div class="p-5 text-center text-danger">Failed to load apps: ${escapeHtml(err.message)}</div>`;
        }
    }

    function renderView() {
        if (activeView === 'catalog') {
            renderCatalogView();
        } else if (activeView === 'canvas' && currentApp) {
            renderCanvasView();
        }
    }

    // ========================================================================
    // 3. CATALOG VIEW (APP STORE & AUTOMATION DASHBOARD)
    // ========================================================================
    function renderCatalogView() {
        const filtered = apps.filter((app) => {
            const matchesCat = selectedCategory === 'all' || app.category === selectedCategory;
            const matchesQ = !searchQuery || app.name.toLowerCase().includes(searchQuery.toLowerCase()) || (app.description || '').toLowerCase().includes(searchQuery.toLowerCase());
            return matchesCat && matchesQ;
        });

        container.innerHTML = `
            <div class="wf-catalog-wrap">
                <!-- Top Header -->
                <div class="d-flex flex-wrap align-items-center justify-content-between gap-3 mb-4">
                    <div>
                        <div class="d-flex align-items-center gap-2 mb-1">
                            <span class="badge bg-primary bg-opacity-20 text-primary border border-primary border-opacity-25 px-2.5 py-1 font-mono-subtle" style="font-size:0.7rem;">N8N WORKSPACE</span>
                            <span class="text-subtle-ink small">· Visual Component Builder</span>
                        </div>
                        <h3 class="fw-bold text-white mb-1">Workflow App Studio</h3>
                        <p class="text-subtle-ink small mb-0">Build automated apps, AI agents, multi-step triggers, and integrations using modular visual components.</p>
                    </div>

                    <div class="d-flex align-items-center gap-2">
                        <button type="button" id="wf-btn-templates" class="btn btn-ghost-minimal btn-sm px-3 d-flex align-items-center gap-2">
                            ${renderIcon('sparkles', { size: 15 })}
                            <span>Starter Blueprints</span>
                        </button>
                        <button type="button" id="wf-btn-create-app" class="btn btn-primary-minimal btn-sm px-3.5 d-flex align-items-center gap-2">
                            ${renderIcon('plus', { size: 15 })}
                            <span>New Workflow App</span>
                        </button>
                    </div>
                </div>

                <!-- KPI Metrics Bar -->
                <div class="row g-3 mb-4">
                    <div class="col-6 col-md-3">
                        <div class="wf-kpi-card">
                            <div class="d-flex align-items-center justify-content-between mb-2">
                                <span class="text-subtle-ink small">Total Apps</span>
                                <span class="text-primary">${renderIcon('zap', { size: 16 })}</span>
                            </div>
                            <div class="fs-4 fw-bold text-white">${apps.length}</div>
                            <div class="text-subtle-ink font-mono-subtle" style="font-size:0.72rem;">${kpis.active_apps} Active · ${kpis.draft_apps} Draft</div>
                        </div>
                    </div>
                    <div class="col-6 col-md-3">
                        <div class="wf-kpi-card">
                            <div class="d-flex align-items-center justify-content-between mb-2">
                                <span class="text-subtle-ink small">Active Automations</span>
                                <span class="text-success">${renderIcon('check', { size: 16 })}</span>
                            </div>
                            <div class="fs-4 fw-bold text-success">${kpis.active_apps}</div>
                            <div class="text-subtle-ink font-mono-subtle" style="font-size:0.72rem;">Live in background</div>
                        </div>
                    </div>
                    <div class="col-6 col-md-3">
                        <div class="wf-kpi-card">
                            <div class="d-flex align-items-center justify-content-between mb-2">
                                <span class="text-subtle-ink small">Total Executions</span>
                                <span class="text-warning">${renderIcon('play', { size: 16 })}</span>
                            </div>
                            <div class="fs-4 fw-bold text-white">${kpis.total_runs}</div>
                            <div class="text-subtle-ink font-mono-subtle" style="font-size:0.72rem;">All-time workflow runs</div>
                        </div>
                    </div>
                    <div class="col-6 col-md-3">
                        <div class="wf-kpi-card">
                            <div class="d-flex align-items-center justify-content-between mb-2">
                                <span class="text-subtle-ink small">Success Rate</span>
                                <span class="text-info">${renderIcon('analytics', { size: 16 })}</span>
                            </div>
                            <div class="fs-4 fw-bold text-info">${kpis.success_rate}%</div>
                            <div class="text-subtle-ink font-mono-subtle" style="font-size:0.72rem;">Zero execution faults</div>
                        </div>
                    </div>
                </div>

                <!-- Filter & Search Bar -->
                <div class="d-flex flex-wrap align-items-center justify-content-between gap-3 mb-4">
                    <div class="d-flex align-items-center gap-1.5 p-1 bg-surface-2 rounded-3 border border-secondary border-opacity-15">
                        ${['all', 'automation', 'integration', 'ai_assistant'].map((cat) => `
                            <button type="button" class="btn btn-sm ${selectedCategory === cat ? 'btn-primary-minimal' : 'btn-ghost-minimal'} px-3 py-1 text-capitalize" data-cat="${cat}">
                                ${cat === 'all' ? 'All Apps' : cat.replace('_', ' ')}
                            </button>
                        `).join('')}
                    </div>

                    <div class="d-flex align-items-center gap-2">
                        <div class="position-relative" style="width:260px;">
                            <input type="text" id="wf-search-input" class="form-control form-control-sm bg-surface-2 border-secondary border-opacity-25 text-white ps-4" placeholder="Search workflow apps..." value="${escapeHtml(searchQuery)}" />
                            <span class="position-absolute start-0 top-50 translate-middle-y ps-2 text-subtle-ink" style="pointer-events:none;">${renderIcon('search', { size: 13 })}</span>
                        </div>
                    </div>
                </div>

                <!-- App Cards Grid -->
                ${filtered.length === 0 ? `
                    <div class="p-5 text-center bg-surface-1 rounded-4 border border-secondary border-opacity-15">
                        <div class="mb-3 text-subtle-ink">${renderIcon('zap', { size: 40 })}</div>
                        <h5 class="text-white">No Workflow Apps Found</h5>
                        <p class="text-subtle-ink small mb-3">Create your first modular visual app or load a starter template.</p>
                        <button type="button" class="btn btn-primary-minimal btn-sm px-4" id="wf-empty-create-btn">Create Workflow App</button>
                    </div>
                ` : `
                    <div class="row g-3">
                        ${filtered.map((app) => {
                            const nodes = Array.isArray(app.nodes_json) ? app.nodes_json : (JSON.parse(app.nodes_json || '[]'));
                            const edges = Array.isArray(app.edges_json) ? app.edges_json : (JSON.parse(app.edges_json || '[]'));
                            const isActive = app.status === 'active';
                            return `
                                <div class="col-12 col-md-6 col-lg-4">
                                    <div class="wf-app-card" data-app-id="${app.id}">
                                        <div>
                                            <div class="d-flex align-items-start justify-content-between gap-2 mb-3">
                                                <div class="d-flex align-items-center gap-2.5">
                                                    <div class="wf-app-icon-badge" style="background:${app.color || '#6366f1'}; color:#fff;">
                                                        ${renderIcon(app.icon || 'zap', { size: 20 })}
                                                    </div>
                                                    <div>
                                                        <h6 class="fw-bold text-white mb-0 text-truncate" style="max-width:200px;">${escapeHtml(app.name)}</h6>
                                                        <span class="text-subtle-ink font-mono-subtle" style="font-size:0.68rem;">/${escapeHtml(app.slug)}</span>
                                                    </div>
                                                </div>

                                                <div class="d-flex align-items-center gap-1.5">
                                                    <span class="badge ${isActive ? 'bg-success bg-opacity-20 text-success border border-success border-opacity-25' : 'bg-secondary bg-opacity-20 text-muted border border-secondary border-opacity-25'} px-2 py-0.5 font-mono-subtle" style="font-size:0.65rem;">
                                                        ${isActive ? 'Active' : 'Draft'}
                                                    </span>
                                                    <button type="button" class="btn btn-ghost-minimal btn-sm p-1 wf-card-menu-btn" data-aid="${app.id}">
                                                        ${renderIcon('more-vertical', { size: 14 })}
                                                    </button>
                                                </div>
                                            </div>

                                            <p class="text-subtle-ink small mb-3 text-clamp-2" style="font-size:0.78rem; min-height:2.4em;">
                                                ${escapeHtml(app.description || 'Custom multi-component automation.')}
                                            </p>
                                        </div>

                                        <div>
                                            <div class="d-flex align-items-center justify-content-between py-2 border-top border-secondary border-opacity-15 mb-3" style="font-size:0.72rem;">
                                                <span class="text-subtle-ink font-mono-subtle">${nodes.length} Components · ${edges.length} Connections</span>
                                                <span class="text-subtle-ink font-mono-subtle">${app.total_runs || 0} runs</span>
                                            </div>

                                            <div class="d-flex align-items-center gap-2">
                                                <button type="button" class="btn btn-primary-minimal btn-sm flex-grow-1 d-flex align-items-center justify-content-center gap-1.5 wf-open-canvas-btn" data-aid="${app.id}">
                                                    ${renderIcon('workflow', { size: 14 })}
                                                    <span>Open Canvas</span>
                                                </button>
                                                <button type="button" class="btn btn-ghost-minimal btn-sm px-2.5 wf-run-app-btn" data-aid="${app.id}" data-tooltip="Run App" data-tooltip-pos="top">
                                                    ${renderIcon('play', { size: 14, className: 'text-warning' })}
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            `;
                        }).join('')}
                    </div>
                `}
            </div>
        `;

        // Bind Catalog Events
        container.querySelectorAll('[data-cat]').forEach((btn) => {
            btn.addEventListener('click', () => {
                selectedCategory = btn.dataset.cat;
                renderCatalogView();
            });
        });

        const searchInput = container.querySelector('#wf-search-input');
        if (searchInput) {
            searchInput.addEventListener('input', (e) => {
                searchQuery = e.target.value.trim();
                renderCatalogView();
            });
        }

        container.querySelector('#wf-btn-create-app')?.addEventListener('click', openCreateAppModal);
        container.querySelector('#wf-empty-create-btn')?.addEventListener('click', openCreateAppModal);
        container.querySelector('#wf-btn-templates')?.addEventListener('click', openTemplatesDrawer);

        container.querySelectorAll('.wf-open-canvas-btn').forEach((btn) => {
            btn.addEventListener('click', () => openAppCanvas(btn.dataset.aid));
        });

        container.querySelectorAll('.wf-run-app-btn').forEach((btn) => {
            btn.addEventListener('click', () => openInteractiveAppRunner(btn.dataset.aid));
        });

        container.querySelectorAll('.wf-card-menu-btn').forEach((btn) => {
            btn.addEventListener('click', (e) => {
                const aid = btn.dataset.aid;
                const targetApp = apps.find((a) => a.id === aid);
                if (!targetApp) return;

                openMenu({
                    trigger: e.currentTarget,
                    width: 200,
                    items: [
                        { label: 'Open in Canvas', icon: 'workflow', onSelect: () => openAppCanvas(aid) },
                        { label: 'Run Mini-App', icon: 'play', onSelect: () => openInteractiveAppRunner(aid) },
                        { label: 'Duplicate App', icon: 'copy', onSelect: () => duplicateApp(aid) },
                        { label: 'Export JSON', icon: 'download', onSelect: () => exportAppJson(targetApp) },
                        { type: 'divider' },
                        {
                            label: targetApp.status === 'active' ? 'Set as Draft' : 'Activate Workflow',
                            icon: targetApp.status === 'active' ? 'pause' : 'check',
                            onSelect: () => toggleAppStatus(targetApp)
                        },
                        { label: 'Delete App', icon: 'trash', danger: true, onSelect: () => deleteApp(aid) }
                    ]
                });
            });
        });
    }

    // ========================================================================
    // 4. CANVAS VIEW (N8N INFINITE GRAPH WORKSPACE)
    // ========================================================================
    function renderCanvasView() {
        if (!currentApp) return;
        const nodes = currentApp.nodes || [];
        const edges = currentApp.edges || [];
        const isActive = currentApp.status === 'active';

        // Check if there's a webhook trigger to show webhook URL pill
        const webhookNode = nodes.find((n) => n.type === 'webhook_trigger');
        const webhookUrl = webhookNode ? `${window.location.origin}/api/v1/webhook/app/${currentApp.slug}` : null;

        container.innerHTML = `
            <div class="workflow-studio-root">
                <!-- Top Floating Workspace Chrome -->
                <header class="wf-canvas-topbar">
                    <!-- Left: Navigation & App Metadata -->
                    <div class="wf-glass-pill d-flex align-items-center gap-2.5">
                        <button type="button" id="wf-canvas-back-btn" class="wf-canvas-btn" data-tooltip="Back to Catalog" data-tooltip-pos="bottom">
                            ${renderIcon('arrow-left', { size: 16 })}
                        </button>
                        <span class="text-subtle-ink">/</span>
                        <div class="d-flex align-items-center gap-2">
                            <span class="wf-app-icon-badge" style="width:28px;height:28px;background:${currentApp.color || '#6366f1'};font-size:0.9rem;">
                                ${renderIcon(currentApp.icon || 'zap', { size: 14 })}
                            </span>
                            <span class="fw-bold text-white small" id="wf-canvas-title">${escapeHtml(currentApp.name)}</span>
                        </div>
                        <button type="button" id="wf-canvas-settings-btn" class="wf-canvas-btn" data-tooltip="App Settings" data-tooltip-pos="bottom">
                            ${renderIcon('sliders', { size: 14 })}
                        </button>
                        <div class="form-check form-switch m-0 d-flex align-items-center gap-1.5 ms-1">
                            <input class="form-check-input" type="checkbox" id="wf-canvas-active-switch" ${isActive ? 'checked' : ''} style="cursor:pointer;">
                            <label class="form-check-label small font-mono-subtle" for="wf-canvas-active-switch" style="cursor:pointer; color: ${isActive ? '#10b981' : 'var(--ink-secondary)'}; font-size: 0.72rem;">${isActive ? 'Active' : 'Draft'}</label>
                        </div>
                        ${isDirty ? `<span class="badge badge-warning font-mono-subtle" style="font-size:0.65rem;">Unsaved</span>` : ''}
                    </div>

                    <!-- Center: Inbound Webhook Link (if active) -->
                    ${webhookUrl ? `
                        <div class="wf-glass-pill d-none d-lg-flex align-items-center gap-2" style="font-size:0.75rem;">
                            <span class="status-dot ${isActive ? 'online' : 'offline'}"></span>
                            <span class="text-subtle-ink font-mono-subtle">Webhook:</span>
                            <code class="text-info font-mono-subtle" style="font-size:0.7rem;">/api/v1/webhook/app/${escapeHtml(currentApp.slug)}</code>
                            <button type="button" id="wf-copy-webhook-btn" class="btn btn-ghost-minimal btn-sm p-1" data-tooltip="Copy Full URL" data-tooltip-pos="bottom">
                                ${renderIcon('copy', { size: 13 })}
                            </button>
                        </div>
                    ` : '<div></div>'}

                    <!-- Right: Actions & Execution Button -->
                    <div class="wf-glass-pill d-flex align-items-center gap-2">
                        <button type="button" id="wf-add-component-btn" class="btn btn-ghost-minimal btn-sm px-3 d-flex align-items-center gap-1.5">
                            ${renderIcon('plus', { size: 14 })}
                            <span>Add Node</span>
                        </button>

                        <button type="button" id="wf-save-app-btn" class="btn btn-ghost-minimal btn-sm px-3 d-flex align-items-center gap-1.5 ${isDirty ? 'text-warning' : ''}">
                            ${renderIcon('save', { size: 14 })}
                            <span>Save</span>
                        </button>

                        <button type="button" id="wf-history-btn" class="btn btn-ghost-minimal btn-sm px-2.5" data-tooltip="Execution Logs" data-tooltip-pos="bottom">
                            ${renderIcon('clock', { size: 15 })}
                        </button>

                        <button type="button" id="wf-execute-btn" class="btn btn-sm px-3.5 d-flex align-items-center gap-1.5 shadow-sm text-white border-0" style="background:#ff6d5a;font-weight:600;border-radius:8px;">
                            ${renderIcon('play', { size: 13 })}
                            <span>Test workflow</span>
                            <span class="sys-nav-kbd d-none d-xl-inline ms-1" style="font-size:0.65rem;background:rgba(0,0,0,0.25);color:#fff;border-color:rgba(255,255,255,0.2);">Ctrl ↵</span>
                        </button>
                    </div>
                </header>

                <!-- Zoom & Viewport Controls -->
                <nav class="wf-canvas-nav-controls">
                    <button type="button" id="wf-zoom-in" class="wf-canvas-btn" data-tooltip="Zoom In" data-tooltip-pos="top">${renderIcon('plus', { size: 14 })}</button>
                    <button type="button" id="wf-zoom-out" class="wf-canvas-btn" data-tooltip="Zoom Out" data-tooltip-pos="top">${renderIcon('minus', { size: 14 })}</button>
                    <button type="button" id="wf-zoom-reset" class="wf-canvas-btn font-mono-subtle" style="font-size:0.7rem;width:40px;" data-tooltip="Reset Zoom" data-tooltip-pos="top">100%</button>
                    <button type="button" id="wf-zoom-fit" class="wf-canvas-btn" data-tooltip="Fit to Screen" data-tooltip-pos="top">${renderIcon('maximize', { size: 14 })}</button>
                </nav>

                <!-- Infinite Canvas Container -->
                <div class="wf-canvas-container" id="wf-canvas">
                    <div class="wf-canvas-world" id="wf-world">
                        <!-- SVG Wire Layer -->
                        <svg class="wf-svg-layer" id="wf-svg-layer"></svg>

                        <!-- Nodes Layer -->
                        <div id="wf-nodes-layer"></div>
                    </div>
                </div>
            </div>
        `;

        setupCanvasInteraction();
        renderCanvasElements();
    }

    // ========================================================================
    // 5. CANVAS INTERACTIVITY (PAN, ZOOM, DRAG & WIRE)
    // ========================================================================
    function setupCanvasInteraction() {
        const canvasEl = container.querySelector('#wf-canvas');
        const worldEl = container.querySelector('#wf-world');
        if (!canvasEl || !worldEl) return;

        // Panning Canvas via Background Drag
        canvasEl.addEventListener('mousedown', (e) => {
            // Only pan if clicking on canvas background or SVG
            if (e.target === canvasEl || e.target.tagName === 'svg' || e.target.classList.contains('wf-canvas-world')) {
                isPanning = true;
                panStart = { x: e.clientX - canvasPan.x, y: e.clientY - canvasPan.y };
                canvasEl.classList.add('panning');
            }
        });

        window.addEventListener('mousemove', (e) => {
            if (isPanning) {
                canvasPan.x = e.clientX - panStart.x;
                canvasPan.y = e.clientY - panStart.y;
                applyWorldTransform();
            } else if (isDraggingNode && dragNodeId) {
                const node = currentApp.nodes.find((n) => n.id === dragNodeId);
                if (node) {
                    const dx = (e.clientX - dragStartPos.x) / canvasZoom;
                    const dy = (e.clientY - dragStartPos.y) / canvasZoom;
                    node.x = Math.round(dragStartPos.nodeX + dx);
                    node.y = Math.round(dragStartPos.nodeY + dy);
                    isDirty = true;
                    updateNodePosition(node);
                    renderWires();
                }
            } else if (activeWireDrag) {
                const rect = canvasEl.getBoundingClientRect();
                activeWireDrag.currentX = (e.clientX - rect.left - canvasPan.x) / canvasZoom;
                activeWireDrag.currentY = (e.clientY - rect.top - canvasPan.y) / canvasZoom;
                renderActiveWire();
            }
        });

        window.addEventListener('mouseup', (e) => {
            if (isPanning) {
                isPanning = false;
                canvasEl.classList.remove('panning');
            }
            if (isDraggingNode) {
                isDraggingNode = false;
                dragNodeId = null;
            }
            if (activeWireDrag) {
                finishWireDrag(e);
            }
        });

        // Zooming via Wheel
        canvasEl.addEventListener('wheel', (e) => {
            e.preventDefault();
            const zoomFactor = e.deltaY < 0 ? 1.1 : 0.9;
            const newZoom = Math.min(2.5, Math.max(0.3, canvasZoom * zoomFactor));

            const rect = canvasEl.getBoundingClientRect();
            const mouseX = e.clientX - rect.left;
            const mouseY = e.clientY - rect.top;

            canvasPan.x = mouseX - (mouseX - canvasPan.x) * (newZoom / canvasZoom);
            canvasPan.y = mouseY - (mouseY - canvasPan.y) * (newZoom / canvasZoom);
            canvasZoom = newZoom;

            applyWorldTransform();
            updateZoomLabel();
        }, { passive: false });

        // Controls Toolbar
        container.querySelector('#wf-zoom-in')?.addEventListener('click', () => {
            canvasZoom = Math.min(2.5, canvasZoom * 1.2);
            applyWorldTransform();
            updateZoomLabel();
        });
        container.querySelector('#wf-zoom-out')?.addEventListener('click', () => {
            canvasZoom = Math.max(0.3, canvasZoom / 1.2);
            applyWorldTransform();
            updateZoomLabel();
        });
        container.querySelector('#wf-zoom-reset')?.addEventListener('click', () => {
            canvasZoom = 1;
            canvasPan = { x: 40, y: 40 };
            applyWorldTransform();
            updateZoomLabel();
        });
        container.querySelector('#wf-zoom-fit')?.addEventListener('click', fitViewToNodes);

        // Header Buttons
        container.querySelector('#wf-canvas-back-btn')?.addEventListener('click', () => {
            if (isDirty) {
                confirmDialog({
                    title: 'Unsaved Changes',
                    message: 'You have unsaved changes in this workflow. Do you want to save before leaving?',
                    confirmText: 'Save & Exit',
                    cancelText: 'Discard',
                    onConfirm: async () => {
                        await saveCurrentApp();
                        activeView = 'catalog';
                        renderView();
                    },
                    onCancel: () => {
                        isDirty = false;
                        activeView = 'catalog';
                        renderView();
                    }
                });
            } else {
                activeView = 'catalog';
                renderView();
            }
        });

        container.querySelector('#wf-add-component-btn')?.addEventListener('click', openComponentPalette);
        container.querySelector('#wf-save-app-btn')?.addEventListener('click', saveCurrentApp);
        container.querySelector('#wf-history-btn')?.addEventListener('click', openExecutionHistoryDrawer);
        container.querySelector('#wf-execute-btn')?.addEventListener('click', runWorkflowExecution);
        container.querySelector('#wf-canvas-settings-btn')?.addEventListener('click', openAppSettingsModal);

        container.querySelector('#wf-canvas-active-switch')?.addEventListener('change', async (e) => {
            const nextStatus = e.target.checked ? 'active' : 'draft';
            currentApp.status = nextStatus;
            isDirty = true;
            await saveCurrentApp({ silent: true });
            toast.success('Status Changed', `Workflow is now ${nextStatus}.`);
            const lbl = container.querySelector('label[for="wf-canvas-active-switch"]');
            if (lbl) {
                lbl.textContent = nextStatus === 'active' ? 'Active' : 'Inactive';
                lbl.style.color = nextStatus === 'active' ? '#10b981' : 'var(--ink-secondary)';
            }
        });

        const copyWhBtn = container.querySelector('#wf-copy-webhook-btn');
        if (copyWhBtn) {
            copyWhBtn.addEventListener('click', () => {
                const url = `${window.location.origin}/api/v1/webhook/app/${currentApp.slug}`;
                navigator.clipboard?.writeText(url);
                toast.success('Webhook Copied', 'Full inbound webhook URL copied to clipboard.');
            });
        }

        // Global Keyboard Shortcut: Ctrl + Enter to Execute
        const keyHandler = (e) => {
            if (activeView === 'canvas' && (e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                e.preventDefault();
                runWorkflowExecution();
            }
        };
        window.addEventListener('keydown', keyHandler);

        applyWorldTransform();
    }

    function applyWorldTransform() {
        const worldEl = container.querySelector('#wf-world');
        if (worldEl) {
            worldEl.style.transform = `translate3d(${canvasPan.x}px, ${canvasPan.y}px, 0) scale(${canvasZoom})`;
        }
    }

    function updateZoomLabel() {
        const lbl = container.querySelector('#wf-zoom-reset');
        if (lbl) lbl.textContent = `${Math.round(canvasZoom * 100)}%`;
    }

    function fitViewToNodes() {
        if (!currentApp?.nodes?.length) return;
        const xs = currentApp.nodes.map((n) => n.x);
        const ys = currentApp.nodes.map((n) => n.y);
        const minX = Math.min(...xs);
        const maxX = Math.max(...xs) + 260;
        const minY = Math.min(...ys);
        const maxY = Math.max(...ys) + 160;

        const canvasEl = container.querySelector('#wf-canvas');
        if (!canvasEl) return;
        const rect = canvasEl.getBoundingClientRect();

        const graphW = maxX - minX;
        const graphH = maxY - minY;

        const zoomX = (rect.width - 160) / graphW;
        const zoomY = (rect.height - 160) / graphH;
        canvasZoom = Math.min(1.5, Math.max(0.4, Math.min(zoomX, zoomY)));

        canvasPan.x = (rect.width - graphW * canvasZoom) / 2 - minX * canvasZoom;
        canvasPan.y = (rect.height - graphH * canvasZoom) / 2 - minY * canvasZoom;

        applyWorldTransform();
        updateZoomLabel();
    }

    // ========================================================================
    // 6. NODE CARDS & CONNECTOR WIRES RENDERING
    // ========================================================================
    function renderCanvasElements() {
        const nodesLayer = container.querySelector('#wf-nodes-layer');
        if (!nodesLayer || !currentApp) return;

        nodesLayer.innerHTML = currentApp.nodes.map((node) => {
            const spec = COMPONENT_BY_TYPE.get(node.type) || {
                label: node.label || 'Component',
                categoryLabel: 'Custom',
                icon: node.icon || 'zap',
                color: node.color || '#6366f1',
                ports: { in: true, out: [{ id: 'out', label: 'Output' }] }
            };

            const isSelected = selectedNodeId === node.id;
            const nodeResult = lastExecutionResult?.node_results?.[node.id];

            let statusBadge = '';
            let statusClass = '';
            if (nodeResult) {
                if (nodeResult.status === 'success') {
                    statusClass = 'node-success';
                    const itemsText = Array.isArray(nodeResult.output) ? `${nodeResult.output.length} items` : '1 item';
                    statusBadge = `
                        <div class="wf-node-exec-badge is-success">
                            <span>✓</span>
                            <span>${itemsText}</span>
                            <span>(${nodeResult.duration_ms}ms)</span>
                        </div>
                    `;
                } else if (nodeResult.status === 'error') {
                    statusClass = 'node-error';
                    statusBadge = `
                        <div class="wf-node-exec-badge is-error">
                            <span>✕</span>
                            <span>Error (${nodeResult.duration_ms}ms)</span>
                        </div>
                    `;
                }
            }

            // Port configuration
            const hasInput = spec.ports.in;
            const outPorts = spec.ports.out || [];
            const isCondition = node.type === 'condition' || node.type === 'if_else_condition';

            return `
                <div class="wf-node-card ${isSelected ? 'selected' : ''} ${statusClass}"
                     id="node-${node.id}"
                     data-nid="${node.id}"
                     style="left:${node.x}px; top:${node.y}px;">
                    ${statusBadge}

                    <!-- Input Port -->
                    ${hasInput ? `
                        <div class="wf-port input-port" data-nid="${node.id}" data-port="in" data-tooltip="Input" data-tooltip-pos="left"></div>
                    ` : ''}

                    <!-- Node Header -->
                    <div class="wf-node-header" data-drag-handle="true">
                        <div class="d-flex align-items-center min-w-0 flex-grow-1">
                            <div class="wf-node-icon" style="background:${spec.color};">
                                ${renderIcon(spec.icon, { size: 14 })}
                            </div>
                            <span class="wf-node-title">${escapeHtml(node.label || spec.label)}</span>
                        </div>
                        <button type="button" class="btn btn-ghost-minimal btn-sm p-1 wf-node-menu-btn" data-nid="${node.id}">
                            ${renderIcon('more-vertical', { size: 13 })}
                        </button>
                    </div>

                    <!-- Node Body (Config summary) -->
                    <div class="wf-node-body">
                        ${getNodeSummaryHtml(node, spec)}
                    </div>

                    <!-- Output Ports -->
                    ${isCondition ? `
                        <div class="wf-port output-port port-true" data-nid="${node.id}" data-port="true" data-tooltip="True Branch" data-tooltip-pos="right"></div>
                        <span class="wf-port-label wf-label-true">True</span>
                        <div class="wf-port output-port port-false" data-nid="${node.id}" data-port="false" data-tooltip="False Branch" data-tooltip-pos="right"></div>
                        <span class="wf-port-label wf-label-false">False</span>
                    ` : outPorts.map((p) => `
                        <div class="wf-port output-port" data-nid="${node.id}" data-port="${p.id}" data-tooltip="${escapeHtml(p.label)}" data-tooltip-pos="right"></div>
                    `).join('')}

                    <!-- Quick Add '+' Button (N8N Style) -->
                    <button type="button" class="wf-quick-add-btn" data-from-nid="${node.id}" data-tooltip="Add Next Step" data-tooltip-pos="right">
                        ${renderIcon('plus', { size: 11 })}
                    </button>
                </div>
            `;
        }).join('');

        bindNodeEvents();
        renderWires();
    }

    function getNodeSummaryHtml(node, spec) {
        const c = node.config || {};
        if (node.type === 'webhook_trigger') {
            return `Method: <strong class="text-white">${c.method || 'POST'}</strong> · /${escapeHtml(c.path || currentApp.slug)}`;
        }
        if (node.type === 'schedule_trigger') {
            return `Cron: <code class="text-warning font-mono-subtle">${c.cron_expression || '0 8 * * *'}</code>`;
        }
        if (node.type === 'http_request') {
            return `<span class="badge bg-primary bg-opacity-25 text-primary py-0 px-1 font-mono-subtle">${c.method || 'GET'}</span> <span class="text-truncate d-inline-block align-middle" style="max-width:160px;">${escapeHtml(c.url || 'https://...')}</span>`;
        }
        if (node.type === 'condition') {
            return `Test: <code class="text-info font-mono-subtle">${escapeHtml(c.field || '$json')}</code> ${escapeHtml(c.operator || '>')} ${escapeHtml(String(c.value ?? ''))}`;
        }
        if (node.type === 'ai_prompt') {
            return `Model: <span class="text-white">Gemini</span> · Prompt template configured`;
        }
        if (node.type === 'db_query') {
            return `Query entity: <strong class="text-white">${escapeHtml(c.entity || 'records')}</strong>`;
        }
        if (node.type === 'notification') {
            return `Dispatch: <span class="text-white">${c.severity || 'info'}</span> alert notice`;
        }
        if (node.type === 'form_trigger') {
            const count = (c.fields || []).length;
            return `Form fields: <strong class="text-white">${count} input parameters</strong>`;
        }
        return escapeHtml(spec.subtitle || 'Configured step');
    }

    function updateNodePosition(node) {
        const el = container.querySelector(`#node-${node.id}`);
        if (el) {
            el.style.left = `${node.x}px`;
            el.style.top = `${node.y}px`;
        }
    }

    function bindNodeEvents() {
        // Node selection & dragging
        container.querySelectorAll('.wf-node-card').forEach((card) => {
            const nid = card.dataset.nid;

            // Header drag handle
            const handle = card.querySelector('[data-drag-handle="true"]');
            handle?.addEventListener('mousedown', (e) => {
                if (e.target.closest('.wf-node-menu-btn')) return;
                e.stopPropagation();
                isDraggingNode = true;
                dragNodeId = nid;
                const node = currentApp.nodes.find((n) => n.id === nid);
                dragStartPos = {
                    x: e.clientX,
                    y: e.clientY,
                    nodeX: node.x,
                    nodeY: node.y
                };
                selectNode(nid);
            });

            // Card click to select & inspect
            card.addEventListener('click', (e) => {
                if (e.target.closest('.wf-node-menu-btn') || e.target.closest('.wf-port')) return;
                selectNode(nid);
                openNodeInspector(nid);
            });

            // Card three-dots context menu
            card.querySelector('.wf-node-menu-btn')?.addEventListener('click', (e) => {
                e.stopPropagation();
                openMenu({
                    trigger: e.currentTarget,
                    width: 180,
                    items: [
                        { label: 'Configure Node', icon: 'sliders', onSelect: () => openNodeInspector(nid) },
                        { label: 'Test Step Solo', icon: 'play', onSelect: () => testNodeSolo(nid) },
                        { label: 'Duplicate Node', icon: 'copy', onSelect: () => duplicateNode(nid) },
                        { type: 'divider' },
                        { label: 'Delete Node', icon: 'trash', danger: true, onSelect: () => deleteNode(nid) }
                    ]
                });
            });
        });

        // Quick Add '+' Button Click
        container.querySelectorAll('.wf-quick-add-btn').forEach((btn) => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                selectNode(btn.dataset.fromNid);
                openComponentPalette();
            });
        });

        // Port Wire Dragging
        container.querySelectorAll('.wf-port.output-port').forEach((portEl) => {
            portEl.addEventListener('mousedown', (e) => {
                e.stopPropagation();
                const fromNode = portEl.dataset.nid;
                const fromPort = portEl.dataset.port;
                const portRect = portEl.getBoundingClientRect();
                const canvasRect = container.querySelector('#wf-canvas').getBoundingClientRect();

                const startX = (portRect.left + portRect.width / 2 - canvasRect.left - canvasPan.x) / canvasZoom;
                const startY = (portRect.top + portRect.height / 2 - canvasRect.top - canvasPan.y) / canvasZoom;

                activeWireDrag = {
                    fromNode,
                    fromPort,
                    startX,
                    startY,
                    currentX: startX,
                    currentY: startY
                };
            });
        });
    }

    function selectNode(nid) {
        selectedNodeId = nid;
        container.querySelectorAll('.wf-node-card').forEach((c) => {
            c.classList.toggle('selected', c.dataset.nid === nid);
        });
    }

    // ========================================================================
    // 7. BEZIER CONNECTOR WIRES (SVG CALCULATIONS & RENDERING)
    // ========================================================================
    function renderWires() {
        const svgLayer = container.querySelector('#wf-svg-layer');
        if (!svgLayer || !currentApp) return;

        const canvasEl = container.querySelector('#wf-canvas');
        if (!canvasEl) return;
        const canvasRect = canvasEl.getBoundingClientRect();

        const pathsHtml = (currentApp.edges || []).map((edge) => {
            const fromId = edge.from_node || edge.from;
            const toId = edge.to_node || edge.to;
            const fromCard = container.querySelector(`#node-${fromId}`);
            const toCard = container.querySelector(`#node-${toId}`);
            if (!fromCard || !toCard) return '';

            const fromPort = edge.from_port || edge.fromPort || 'out';
            const toPort = edge.to_port || edge.toPort || 'in';
            const outPortEl = fromCard.querySelector(`.wf-port.output-port[data-port="${fromPort}"]`) || fromCard.querySelector('.wf-port.output-port');
            const inPortEl = toCard.querySelector(`.wf-port.input-port[data-port="${toPort}"]`) || toCard.querySelector('.wf-port.input-port');
            if (!outPortEl || !inPortEl) return '';

            const p1 = getPortCenter(outPortEl, canvasRect);
            const p2 = getPortCenter(inPortEl, canvasRect);

            if (isNaN(p1.x) || isNaN(p1.y) || isNaN(p2.x) || isNaN(p2.y)) return '';

            const d = computeBezierPath(p1.x, p1.y, p2.x, p2.y);
            const isBranchTrue = fromPort === 'true';
            const isBranchFalse = fromPort === 'false';
            const branchClass = isBranchTrue ? 'wire-branch-true' : (isBranchFalse ? 'wire-branch-false' : '');

            return `
                <path d="${d}"
                      class="wf-wire-path ${branchClass}"
                      data-edge-id="${edge.id || `${fromId}_${toId}`}"
                      data-tooltip="Click to remove connection" />
            `;
        }).join('');

        svgLayer.innerHTML = pathsHtml;

        // Click wire to remove
        svgLayer.querySelectorAll('.wf-wire-path').forEach((wire) => {
            wire.addEventListener('click', (e) => {
                e.stopPropagation();
                const edgeId = wire.dataset.edgeId;
                currentApp.edges = currentApp.edges.filter((ed) => ed.id !== edgeId);
                isDirty = true;
                renderWires();
                toast.info('Connection Removed', 'Wire disconnected.');
            });
        });
    }

    function renderActiveWire() {
        const svgLayer = container.querySelector('#wf-svg-layer');
        if (!svgLayer || !activeWireDrag) return;

        let activePath = svgLayer.querySelector('#wf-dragging-wire');
        if (!activePath) {
            activePath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
            activePath.setAttribute('id', 'wf-dragging-wire');
            activePath.setAttribute('class', 'wf-wire-path wire-dragging');
            svgLayer.appendChild(activePath);
        }

        const d = computeBezierPath(activeWireDrag.startX, activeWireDrag.startY, activeWireDrag.currentX, activeWireDrag.currentY);
        activePath.setAttribute('d', d);
    }

    function finishWireDrag(e) {
        const svgLayer = container.querySelector('#wf-svg-layer');
        svgLayer?.querySelector('#wf-dragging-wire')?.remove();

        // Check if released over an input port
        const targetPort = document.elementFromPoint(e.clientX, e.clientY)?.closest('.wf-port.input-port');
        if (targetPort && activeWireDrag) {
            const toNode = targetPort.dataset.nid;
            const toPort = targetPort.dataset.port || 'in';

            if (toNode !== activeWireDrag.fromNode) {
                // Ensure edge does not already exist
                const exists = currentApp.edges.some((ed) => ed.from_node === activeWireDrag.fromNode && ed.from_port === activeWireDrag.fromPort && ed.to_node === toNode);
                if (!exists) {
                    const edgeId = `edge_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`;
                    currentApp.edges.push({
                        id: edgeId,
                        from_node: activeWireDrag.fromNode,
                        from_port: activeWireDrag.fromPort,
                        to_node: toNode,
                        to_port: toPort
                    });
                    isDirty = true;
                    renderWires();
                    toast.success('Connected', 'Component nodes connected successfully.');
                }
            }
        }
        activeWireDrag = null;
    }

    function getPortCenter(portEl, canvasRect) {
        const rect = portEl.getBoundingClientRect();
        return {
            x: (rect.left + rect.width / 2 - canvasRect.left - canvasPan.x) / canvasZoom,
            y: (rect.top + rect.height / 2 - canvasRect.top - canvasPan.y) / canvasZoom
        };
    }

    function computeBezierPath(x1, y1, x2, y2) {
        const dx = Math.max(40, Math.abs(x2 - x1) * 0.5);
        return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
    }

    // ========================================================================
    // 8. COMPONENT PALETTE DRAWER ("+ ADD NODE")
    // ========================================================================
    function openComponentPalette() {
        const categories = [
            { key: 'trigger', label: '1. Triggers (Entry Points)' },
            { key: 'action', label: '2. Actions & Webhooks' },
            { key: 'ai', label: '3. AI & Educational Intelligence' },
            { key: 'database', label: '4. Lobey OS Database' },
            { key: 'logic', label: '5. Logic & Control Flow' },
            { key: 'ui', label: '6. Output & Response Cards' }
        ];

        let paletteFilter = '';

        openSlideOver({
            title: 'Add Component',
            subtitle: 'Choose a component to append to your workflow',
            kicker: 'COMPONENT PALETTE',
            icon: 'plus',
            size: 'md',
            bodyHtml: `
                <div class="mb-3">
                    <input type="text" id="wf-palette-search" class="form-control form-control-sm bg-surface-2 border-secondary border-opacity-25 text-white" placeholder="Search components (e.g. webhook, AI, if, query)..." autofocus />
                </div>
                <div id="wf-palette-list"></div>
            `,
            onMount: ({ bodyEl }) => {
                const listEl = bodyEl.querySelector('#wf-palette-list');
                const searchEl = bodyEl.querySelector('#wf-palette-search');

                function renderList() {
                    const q = paletteFilter.toLowerCase();
                    const filtered = COMPONENT_TYPES.filter((c) => !q || c.label.toLowerCase().includes(q) || c.subtitle.toLowerCase().includes(q));

                    listEl.innerHTML = categories.map((cat) => {
                        const items = filtered.filter((i) => i.category === cat.key);
                        if (!items.length) return '';
                        return `
                            <div class="wf-palette-category">${escapeHtml(cat.label)}</div>
                            <div class="d-flex flex-column gap-1">
                                ${items.map((item) => `
                                    <div class="wf-palette-item" data-type="${item.type}">
                                        <div class="wf-node-icon" style="background:${item.color};">
                                            ${renderIcon(item.icon, { size: 16 })}
                                        </div>
                                        <div class="min-w-0 flex-grow-1">
                                            <div class="small fw-semibold text-white">${escapeHtml(item.label)}</div>
                                            <div class="text-subtle-ink" style="font-size:0.72rem;">${escapeHtml(item.subtitle)}</div>
                                        </div>
                                        <span class="text-subtle-ink">${renderIcon('plus', { size: 14 })}</span>
                                    </div>
                                `).join('')}
                            </div>
                        `;
                    }).join('');

                    listEl.querySelectorAll('.wf-palette-item').forEach((item) => {
                        item.addEventListener('click', () => {
                            addComponentToCanvas(item.dataset.type);
                            closeAllSlideOvers();
                        });
                    });
                }

                renderList();
                searchEl?.addEventListener('input', (e) => {
                    paletteFilter = e.target.value.trim();
                    renderList();
                });
            }
        });
    }

    function addComponentToCanvas(type) {
        const spec = COMPONENT_BY_TYPE.get(type);
        if (!spec || !currentApp) return;

        // Position in viewport center
        const canvasEl = container.querySelector('#wf-canvas');
        const rect = canvasEl ? canvasEl.getBoundingClientRect() : { width: 800, height: 600 };

        const centerX = Math.round((rect.width / 2 - canvasPan.x) / canvasZoom) - 120;
        const centerY = Math.round((rect.height / 2 - canvasPan.y) / canvasZoom) - 40;

        const newNodeId = `node_${Date.now().toString(36)}_${Math.random().toString(36).substr(2, 3)}`;
        const newNode = {
            id: newNodeId,
            type: spec.type,
            label: spec.label,
            category: spec.category,
            icon: spec.icon,
            color: spec.color,
            x: centerX,
            y: centerY,
            config: JSON.parse(JSON.stringify(spec.defaultConfig))
        };

        // If another node is currently selected, auto-connect to it
        if (selectedNodeId) {
            const prevNode = currentApp.nodes.find((n) => n.id === selectedNodeId);
            if (prevNode && spec.ports.in) {
                const prevSpec = COMPONENT_BY_TYPE.get(prevNode.type);
                const outPort = prevSpec?.ports?.out?.[0]?.id || 'out';
                currentApp.edges.push({
                    id: `edge_${Date.now()}`,
                    from_node: prevNode.id,
                    from_port: outPort,
                    to_node: newNodeId,
                    to_port: 'in'
                });
            }
        }

        currentApp.nodes.push(newNode);
        isDirty = true;
        renderCanvasElements();
        selectNode(newNodeId);
        openNodeInspector(newNodeId);
        toast.success('Component Added', `${spec.label} placed on canvas.`);
    }

    // ========================================================================
    // 9. NODE CONFIGURATION INSPECTOR (SLIDE-OVER DRAWER)
    // ========================================================================
    function openNodeInspector(nid, { activeTab = 'params' } = {}) {
        const node = currentApp.nodes.find((n) => n.id === nid);
        if (!node) return;

        const spec = COMPONENT_BY_TYPE.get(node.type) || { label: 'Node', subtitle: '', color: '#6366f1', icon: 'zap' };
        const config = node.config || {};
        const nodeResult = lastExecutionResult?.node_results?.[nid];

        // Find available variables from preceding nodes
        const variables = getAvailableVariables(nid);

        openSlideOver({
            title: node.label || spec.label,
            subtitle: spec.subtitle,
            kicker: spec.categoryLabel.toUpperCase(),
            icon: spec.icon,
            size: 'md',
            bodyHtml: `
                <!-- N8N Dual Inspector Tab Bar -->
                <div class="d-flex align-items-center gap-1.5 p-1 bg-surface-1 rounded-3 border border-secondary border-opacity-15 mb-3" id="wf-inspector-tabs">
                    <button type="button" class="btn btn-sm ${activeTab === 'params' ? 'btn-primary-minimal' : 'btn-ghost-minimal'} px-3 py-1 flex-grow-1 wf-insp-tab" data-tab="params">
                        ${renderIcon('sliders', { size: 13 })} <span class="ms-1">Parameters</span>
                    </button>
                    <button type="button" class="btn btn-sm ${activeTab === 'data' ? 'btn-primary-minimal' : 'btn-ghost-minimal'} px-3 py-1 flex-grow-1 wf-insp-tab" data-tab="data">
                        ${renderIcon('file-text', { size: 13 })} <span class="ms-1">Input &amp; Output</span>
                        ${nodeResult ? `<span class="badge bg-success bg-opacity-20 text-success ms-1" style="font-size:0.6rem;">${nodeResult.duration_ms}ms</span>` : ''}
                    </button>
                </div>

                <!-- Pane 1: Parameters -->
                <div id="wf-pane-params" class="${activeTab === 'params' ? '' : 'd-none'}">
                    <div class="mb-3">
                        <label class="lobey-label mb-1">Node Title</label>
                        <input type="text" id="wf-node-label-input" class="form-control form-control-sm bg-surface-2 border-secondary border-opacity-25 text-white" value="${escapeHtml(node.label || spec.label)}" />
                    </div>

                    <!-- Dynamic Config Fields Specific to Component Type -->
                    <div id="wf-node-config-mount" class="mb-4">
                        ${renderNodeConfigFields(node, config)}
                    </div>

                    <!-- Available Variable Chips from Preceding Nodes -->
                    ${variables.length > 0 ? `
                        <div class="mb-4">
                            <div class="lobey-label mb-1.5 d-flex align-items-center justify-content-between">
                                <span>Available Dynamic Variables</span>
                                <span class="text-subtle-ink font-mono-subtle" style="font-size:0.65rem;">Click to insert</span>
                            </div>
                            <div class="d-flex flex-wrap gap-1.5">
                                ${variables.map((v) => `
                                    <span class="wf-var-chip" data-var-token="${escapeHtml(v.token)}" data-tooltip="${escapeHtml(v.desc)}">
                                        ${escapeHtml(v.token)}
                                    </span>
                                `).join('')}
                            </div>
                        </div>
                    ` : ''}
                </div>

                <!-- Pane 2: Input / Output Data (N8N Style) -->
                <div id="wf-pane-data" class="${activeTab === 'data' ? '' : 'd-none'}">
                    ${nodeResult ? `
                        <div class="mb-3">
                            <div class="d-flex align-items-center justify-content-between mb-1.5">
                                <span class="lobey-label mb-0">Step Output Data</span>
                                <span class="badge ${nodeResult.status === 'success' ? 'bg-success bg-opacity-20 text-success' : 'bg-danger bg-opacity-20 text-danger'} font-mono-subtle" style="font-size:0.65rem;">
                                    ${nodeResult.status === 'success' ? `✓ Executed in ${nodeResult.duration_ms}ms` : `✕ Error`}
                                </span>
                            </div>
                            <pre class="wf-json-viewer">${escapeHtml(JSON.stringify(nodeResult.output, null, 2))}</pre>
                        </div>

                        <div class="mb-3">
                            <div class="d-flex align-items-center justify-content-between mb-1.5">
                                <span class="lobey-label mb-0">Step Input Data</span>
                                <span class="text-subtle-ink font-mono-subtle" style="font-size:0.68rem;">Received from predecessor</span>
                            </div>
                            <pre class="wf-json-viewer">${escapeHtml(JSON.stringify(nodeResult.input, null, 2))}</pre>
                        </div>
                    ` : `
                        <div class="p-4 text-center bg-surface-1 rounded-3 border border-secondary border-opacity-15 mb-3">
                            <div class="text-subtle-ink mb-2">${renderIcon('play', { size: 28 })}</div>
                            <div class="small fw-semibold text-white mb-1">Step Not Executed Yet</div>
                            <div class="text-subtle-ink small mb-3">Run "Test This Step" below to view live input and output payloads.</div>
                            <button type="button" class="btn btn-primary-minimal btn-sm px-3" id="wf-tab-run-step-btn">
                                Test This Step Solo
                            </button>
                        </div>
                    `}
                </div>
            `,
            footerHtml: `
                <button type="button" id="wf-solo-test-btn" class="btn btn-ghost-minimal btn-sm px-3 d-flex align-items-center gap-1.5">
                    ${renderIcon('play', { size: 13, className: 'text-warning' })}
                    <span>Test This Step</span>
                </button>
                <button type="button" class="btn btn-primary-minimal btn-sm px-4" data-drawer-close>Done</button>
            `,
            onMount: ({ bodyEl, footerEl }) => {
                // Tab Switching
                bodyEl.querySelectorAll('.wf-insp-tab').forEach((tabBtn) => {
                    tabBtn.addEventListener('click', () => {
                        const targetTab = tabBtn.dataset.tab;
                        bodyEl.querySelectorAll('.wf-insp-tab').forEach((b) => {
                            b.classList.toggle('btn-primary-minimal', b.dataset.tab === targetTab);
                            b.classList.toggle('btn-ghost-minimal', b.dataset.tab !== targetTab);
                        });
                        bodyEl.querySelector('#wf-pane-params')?.classList.toggle('d-none', targetTab !== 'params');
                        bodyEl.querySelector('#wf-pane-data')?.classList.toggle('d-none', targetTab !== 'data');
                    });
                });

                bodyEl.querySelector('#wf-tab-run-step-btn')?.addEventListener('click', () => testNodeSolo(nid));

                // Update Node Label
                bodyEl.querySelector('#wf-node-label-input')?.addEventListener('input', (e) => {
                    node.label = e.target.value.trim();
                    isDirty = true;
                    const cardTitle = container.querySelector(`#node-${node.id} .wf-node-title`);
                    if (cardTitle) cardTitle.textContent = node.label || spec.label;
                });

                // Bind Config Fields Change
                bindNodeConfigFields(node, bodyEl);

                // Insert variable token into last focused input
                let lastFocusedInput = null;
                bodyEl.querySelectorAll('input, textarea').forEach((input) => {
                    input.addEventListener('focus', () => { lastFocusedInput = input; });
                });

                bodyEl.querySelectorAll('.wf-var-chip').forEach((chip) => {
                    chip.addEventListener('click', () => {
                        const token = chip.dataset.varToken;
                        if (lastFocusedInput) {
                            const start = lastFocusedInput.selectionStart || 0;
                            const end = lastFocusedInput.selectionEnd || 0;
                            const val = lastFocusedInput.value;
                            lastFocusedInput.value = val.substring(0, start) + token + val.substring(end);
                            lastFocusedInput.dispatchEvent(new Event('input', { bubbles: true }));
                            lastFocusedInput.focus();
                        } else {
                            navigator.clipboard?.writeText(token);
                            toast.info('Copied Variable', `${token} copied to clipboard.`);
                        }
                    });
                });

                // Solo Test Button
                footerEl.querySelector('#wf-solo-test-btn')?.addEventListener('click', () => testNodeSolo(nid));
            }
        });
    }

    function renderNodeConfigFields(node, config) {
        switch (node.type) {
            case 'student_admitted':
                return `
                    <div class="mb-3">
                        <label class="lobey-label mb-1">Target Student Status</label>
                        <select class="form-select form-select-sm bg-surface-2 border-secondary border-opacity-25 text-white" data-config-key="target_status">
                            <option value="active" ${config.target_status === 'active' ? 'selected' : ''}>Active (Enrolled)</option>
                            <option value="admitted" ${config.target_status === 'admitted' ? 'selected' : ''}>Admitted (Provisional)</option>
                        </select>
                    </div>
                    <div class="mb-3">
                        <label class="lobey-label mb-1">Class Arm Filter (Optional)</label>
                        <input type="text" class="form-control form-control-sm bg-surface-2 border-secondary border-opacity-25 text-white font-mono-subtle" data-config-key="class_arm_id" placeholder="Leave blank for all classes" value="${escapeHtml(config.class_arm_id || '')}" />
                    </div>
                `;

            case 'fee_receipt_minted':
                return `
                    <div class="mb-3">
                        <label class="lobey-label mb-1">Minimum Receipt Amount (₦)</label>
                        <input type="number" class="form-control form-control-sm bg-surface-2 border-secondary border-opacity-25 text-white tabular-nums font-mono-subtle" data-config-key="min_amount" placeholder="0" value="${config.min_amount ?? 0}" />
                    </div>
                `;

            case 'paystack_webhook_verified':
                return `
                    <div class="mb-3">
                        <label class="lobey-label mb-1">Paystack Event Type</label>
                        <input type="text" class="form-control form-control-sm bg-surface-2 border-secondary border-opacity-25 text-white font-mono-subtle" data-config-key="event_type" value="${escapeHtml(config.event_type || 'charge.success')}" />
                    </div>
                `;

            case 'student_marked_absent':
                return `
                    <div class="mb-3">
                        <label class="lobey-label mb-1">Consecutive Absent Days Threshold</label>
                        <input type="number" min="1" max="30" class="form-control form-control-sm bg-surface-2 border-secondary border-opacity-25 text-white tabular-nums font-mono-subtle" data-config-key="consecutive_days" value="${config.consecutive_days ?? 1}" />
                    </div>
                `;

            case 'term_results_locked':
                return `
                    <div class="mb-3">
                        <label class="lobey-label mb-1">Target Term</label>
                        <select class="form-select form-select-sm bg-surface-2 border-secondary border-opacity-25 text-white" data-config-key="term">
                            <option value="current" ${config.term === 'current' ? 'selected' : ''}>Active Current Term</option>
                            <option value="all" ${config.term === 'all' ? 'selected' : ''}>Any Term Finalization</option>
                        </select>
                    </div>
                `;

            case 'scheduled_cron':
                return `
                    <div class="mb-3">
                        <label class="lobey-label mb-1">Interval Preset</label>
                        <select class="form-select form-select-sm bg-surface-2 border-secondary border-opacity-25 text-white" id="wf-cfg-cron-preset">
                            <option value="0 8 * * 1-5" ${config.cron_expression === '0 8 * * 1-5' ? 'selected' : ''}>Monday to Friday at 08:00 AM</option>
                            <option value="0 8 * * *" ${config.cron_expression === '0 8 * * *' ? 'selected' : ''}>Every morning at 08:00 AM</option>
                            <option value="0 14 * * 5" ${config.cron_expression === '0 14 * * 5' ? 'selected' : ''}>Every Friday at 02:00 PM</option>
                            <option value="custom" ${!['0 8 * * 1-5', '0 8 * * *', '0 14 * * 5'].includes(config.cron_expression) ? 'selected' : ''}>Custom Cron</option>
                        </select>
                    </div>
                    <div class="mb-3">
                        <label class="lobey-label mb-1">Cron Expression</label>
                        <input type="text" class="form-control form-control-sm bg-surface-2 border-secondary border-opacity-25 text-white font-mono-subtle" data-config-key="cron_expression" value="${escapeHtml(config.cron_expression || '0 8 * * 1-5')}" />
                    </div>
                `;

            case 'if_else_condition':
                return `
                    <div class="mb-3">
                        <label class="lobey-label mb-1">Field Expression</label>
                        <input type="text" class="form-control form-control-sm bg-surface-2 border-secondary border-opacity-25 text-white font-mono-subtle" data-config-key="field" placeholder="{{ $trigger.receipt.amount }}" value="${escapeHtml(config.field || '{{ $trigger.receipt.amount }}')}" />
                    </div>
                    <div class="row g-2 mb-3">
                        <div class="col-6">
                            <label class="lobey-label mb-1">Operator</label>
                            <select class="form-select form-select-sm bg-surface-2 border-secondary border-opacity-25 text-white font-mono-subtle" data-config-key="operator">
                                <option value=">=" ${config.operator === '>=' ? 'selected' : ''}>&gt;= Greater or Equal</option>
                                <option value=">" ${config.operator === '>' ? 'selected' : ''}>&gt; Greater Than</option>
                                <option value="==" ${config.operator === '==' ? 'selected' : ''}>== Equal</option>
                                <option value="!=" ${config.operator === '!=' ? 'selected' : ''}>!= Not Equal</option>
                                <option value="<=" ${config.operator === '<=' ? 'selected' : ''}>&lt;= Less or Equal</option>
                                <option value="<" ${config.operator === '<' ? 'selected' : ''}>&lt; Less Than</option>
                                <option value="contains" ${config.operator === 'contains' ? 'selected' : ''}>Contains</option>
                            </select>
                        </div>
                        <div class="col-6">
                            <label class="lobey-label mb-1">Comparison Value</label>
                            <input type="text" class="form-control form-control-sm bg-surface-2 border-secondary border-opacity-25 text-white font-mono-subtle" data-config-key="value" value="${escapeHtml(String(config.value ?? '50000'))}" />
                        </div>
                    </div>
                `;

            case 'delay_wait':
                return `
                    <div class="mb-3">
                        <label class="lobey-label mb-1">Delay Duration (Seconds)</label>
                        <input type="number" min="0" max="600" class="form-control form-control-sm bg-surface-2 border-secondary border-opacity-25 text-white tabular-nums font-mono-subtle" data-config-key="delay_seconds" value="${config.delay_seconds ?? 2}" />
                    </div>
                `;

            case 'filter_records':
                return `
                    <div class="row g-2 mb-3">
                        <div class="col-6">
                            <label class="lobey-label mb-1">Match Field</label>
                            <input type="text" class="form-control form-control-sm bg-surface-2 border-secondary border-opacity-25 text-white font-mono-subtle" data-config-key="filter_field" value="${escapeHtml(config.filter_field || 'status')}" />
                        </div>
                        <div class="col-6">
                            <label class="lobey-label mb-1">Expected Value</label>
                            <input type="text" class="form-control form-control-sm bg-surface-2 border-secondary border-opacity-25 text-white font-mono-subtle" data-config-key="match_value" value="${escapeHtml(config.match_value || 'active')}" />
                        </div>
                    </div>
                `;

            case 'send_school_email':
                return `
                    <div class="mb-3">
                        <label class="lobey-label mb-1">Recipient Email Expression</label>
                        <input type="text" class="form-control form-control-sm bg-surface-2 border-secondary border-opacity-25 text-white font-mono-subtle" data-config-key="to_email" placeholder="{{ $trigger.student.guardian_email }}" value="${escapeHtml(config.to_email || '{{ $trigger.student.guardian_email }}')}" />
                    </div>
                    <div class="mb-3">
                        <label class="lobey-label mb-1">Email Subject</label>
                        <input type="text" class="form-control form-control-sm bg-surface-2 border-secondary border-opacity-25 text-white" data-config-key="subject" placeholder="Important School Notice" value="${escapeHtml(config.subject || 'Notice from Bethany Christian Academy')}" />
                    </div>
                    <div class="mb-3">
                        <label class="lobey-label mb-1">Email Body Template</label>
                        <textarea class="form-control form-control-sm bg-surface-2 border-secondary border-opacity-25 text-white" data-config-key="body" rows="4">${escapeHtml(config.body || 'Dear Parent,\n\nPlease be informed that {{ $trigger.student.full_name }} has a school notification.')}</textarea>
                    </div>
                `;

            case 'mint_official_receipt_pdf':
                return `
                    <div class="mb-3">
                        <label class="lobey-label mb-1">Receipt Paper Format</label>
                        <select class="form-select form-select-sm bg-surface-2 border-secondary border-opacity-25 text-white" data-config-key="receipt_format">
                            <option value="A4_duplex" ${config.receipt_format === 'A4_duplex' ? 'selected' : ''}>A4 Official Duplex (Digital Seal)</option>
                            <option value="pos_thermal" ${config.receipt_format === 'pos_thermal' ? 'selected' : ''}>80mm POS Thermal Slip</option>
                        </select>
                    </div>
                `;

            case 'assign_student_class_arm':
                return `
                    <div class="mb-3">
                        <label class="lobey-label mb-1">Student ID Expression</label>
                        <input type="text" class="form-control form-control-sm bg-surface-2 border-secondary border-opacity-25 text-white font-mono-subtle" data-config-key="student_id" placeholder="{{ $trigger.student.id }}" value="${escapeHtml(config.student_id || '{{ $trigger.student.id }}')}" />
                    </div>
                    <div class="mb-3">
                        <label class="lobey-label mb-1">Target Class Arm ID</label>
                        <input type="text" class="form-control form-control-sm bg-surface-2 border-secondary border-opacity-25 text-white font-mono-subtle" data-config-key="class_arm_id" placeholder="arm_id or {{ $trigger.class_arm_id }}" value="${escapeHtml(config.class_arm_id || '')}" />
                    </div>
                `;

            case 'post_ledger_adjustment':
                return `
                    <div class="mb-3">
                        <label class="lobey-label mb-1">Student ID Expression</label>
                        <input type="text" class="form-control form-control-sm bg-surface-2 border-secondary border-opacity-25 text-white font-mono-subtle" data-config-key="student_id" placeholder="{{ $trigger.student.id }}" value="${escapeHtml(config.student_id || '{{ $trigger.student.id }}')}" />
                    </div>
                    <div class="row g-2 mb-3">
                        <div class="col-6">
                            <label class="lobey-label mb-1">Adjustment Type</label>
                            <select class="form-select form-select-sm bg-surface-2 border-secondary border-opacity-25 text-white" data-config-key="entry_type">
                                <option value="credit" ${config.entry_type === 'credit' ? 'selected' : ''}>Credit (Reduce Debt)</option>
                                <option value="debit" ${config.entry_type === 'debit' ? 'selected' : ''}>Debit (Bill Fee)</option>
                            </select>
                        </div>
                        <div class="col-6">
                            <label class="lobey-label mb-1">Amount (₦)</label>
                            <input type="text" class="form-control form-control-sm bg-surface-2 border-secondary border-opacity-25 text-white font-mono-subtle tabular-nums" data-config-key="amount" placeholder="5000" value="${escapeHtml(String(config.amount ?? 0))}" />
                        </div>
                    </div>
                    <div class="mb-3">
                        <label class="lobey-label mb-1">Adjustment Description</label>
                        <input type="text" class="form-control form-control-sm bg-surface-2 border-secondary border-opacity-25 text-white" data-config-key="description" placeholder="Scholarship / Waiver" value="${escapeHtml(config.description || '')}" />
                    </div>
                `;

            case 'call_external_webhook':
                return `
                    <div class="row g-2 mb-3">
                        <div class="col-4">
                            <label class="lobey-label mb-1">Method</label>
                            <select class="form-select form-select-sm bg-surface-2 border-secondary border-opacity-25 text-white font-mono-subtle" data-config-key="method">
                                <option value="POST" ${config.method === 'POST' ? 'selected' : ''}>POST</option>
                                <option value="GET" ${config.method === 'GET' ? 'selected' : ''}>GET</option>
                                <option value="PUT" ${config.method === 'PUT' ? 'selected' : ''}>PUT</option>
                            </select>
                        </div>
                        <div class="col-8">
                            <label class="lobey-label mb-1">Webhook URL</label>
                            <input type="text" class="form-control form-control-sm bg-surface-2 border-secondary border-opacity-25 text-white font-mono-subtle" data-config-key="url" placeholder="https://webhook.site/endpoint" value="${escapeHtml(config.url || '')}" />
                        </div>
                    </div>
                    <div class="mb-3">
                        <label class="lobey-label mb-1">Payload JSON</label>
                        <textarea class="form-control form-control-sm bg-surface-2 border-secondary border-opacity-25 text-white font-mono-subtle" data-config-key="body" rows="4">${escapeHtml(typeof config.body === 'object' ? JSON.stringify(config.body, null, 2) : (config.body || '{\n  "event": "lobey_workflow",\n  "data": {{ $json }}\n}'))}</textarea>
                    </div>
                `;

            case 'run_gemini_ai':
                return `
                    <div class="mb-3">
                        <label class="lobey-label mb-1">Gemini AI Prompt Template</label>
                        <textarea class="form-control form-control-sm bg-surface-2 border-secondary border-opacity-25 text-white" data-config-key="prompt" rows="4">${escapeHtml(config.prompt || 'Draft a warm commendation message for {{ $trigger.student.full_name }} who achieved high honors.')}</textarea>
                        <div class="text-subtle-ink mt-1" style="font-size:0.68rem;">Insert dynamic data pills like {{ $trigger.student.full_name }} or {{ $json.data }}</div>
                    </div>
                    <div class="mb-3">
                        <label class="lobey-label mb-1">Output Key</label>
                        <input type="text" class="form-control form-control-sm bg-surface-2 border-secondary border-opacity-25 text-white font-mono-subtle" data-config-key="output_key" value="${escapeHtml(config.output_key || 'ai_summary')}" />
                    </div>
                `;

            case 'webhook_trigger':
                return `
                    <div class="mb-3">
                        <label class="lobey-label mb-1">HTTP Method</label>
                        <select class="form-select form-select-sm bg-surface-2 border-secondary border-opacity-25 text-white" data-config-key="method">
                            <option value="POST" ${config.method === 'POST' ? 'selected' : ''}>POST (Standard Webhook)</option>
                            <option value="GET" ${config.method === 'GET' ? 'selected' : ''}>GET</option>
                            <option value="PUT" ${config.method === 'PUT' ? 'selected' : ''}>PUT</option>
                        </select>
                    </div>
                    <div class="mb-3">
                        <label class="lobey-label mb-1">Webhook Path</label>
                        <div class="input-group input-group-sm">
                            <span class="input-group-text bg-surface-2 border-secondary border-opacity-25 text-subtle-ink font-mono-subtle" style="font-size:0.75rem;">/api/v1/webhook/app/</span>
                            <input type="text" class="form-control bg-surface-2 border-secondary border-opacity-25 text-white font-mono-subtle" data-config-key="path" value="${escapeHtml(config.path || currentApp.slug)}" />
                        </div>
                    </div>
                `;

            case 'schedule_trigger':
                return `
                    <div class="mb-3">
                        <label class="lobey-label mb-1">Interval Preset</label>
                        <select class="form-select form-select-sm bg-surface-2 border-secondary border-opacity-25 text-white" id="wf-cfg-cron-preset">
                            <option value="0 8 * * *" ${config.cron_expression === '0 8 * * *' ? 'selected' : ''}>Every morning at 08:00 AM</option>
                            <option value="0 * * * *" ${config.cron_expression === '0 * * * *' ? 'selected' : ''}>Every hour at :00</option>
                            <option value="*/15 * * * *" ${config.cron_expression === '*/15 * * * *' ? 'selected' : ''}>Every 15 minutes</option>
                            <option value="0 7 * * 1" ${config.cron_expression === '0 7 * * 1' ? 'selected' : ''}>Every Monday at 07:00 AM</option>
                            <option value="custom" ${!['0 8 * * *', '0 * * * *', '*/15 * * * *', '0 7 * * 1'].includes(config.cron_expression) ? 'selected' : ''}>Custom Cron Expression</option>
                        </select>
                    </div>
                    <div class="mb-3">
                        <label class="lobey-label mb-1">Cron Expression</label>
                        <input type="text" class="form-control form-control-sm bg-surface-2 border-secondary border-opacity-25 text-white font-mono-subtle" data-config-key="cron_expression" value="${escapeHtml(config.cron_expression || '0 8 * * *')}" />
                    </div>
                `;

            case 'condition':
                return `
                    <div class="mb-3">
                        <label class="lobey-label mb-1">Field to Compare</label>
                        <input type="text" class="form-control form-control-sm bg-surface-2 border-secondary border-opacity-25 text-white font-mono-subtle" data-config-key="field" placeholder="{{$json.amount}}" value="${escapeHtml(config.field || '{{$json.count}}')}" />
                    </div>
                    <div class="row g-2 mb-3">
                        <div class="col-6">
                            <label class="lobey-label mb-1">Operator</label>
                            <select class="form-select form-select-sm bg-surface-2 border-secondary border-opacity-25 text-white" data-config-key="operator">
                                <option value="greater_than" ${config.operator === 'greater_than' ? 'selected' : ''}>&gt; Greater Than</option>
                                <option value="less_than" ${config.operator === 'less_than' ? 'selected' : ''}>&lt; Less Than</option>
                                <option value="equals" ${config.operator === 'equals' ? 'selected' : ''}>== Equals</option>
                                <option value="not_equals" ${config.operator === 'not_equals' ? 'selected' : ''}>!= Not Equals</option>
                                <option value="contains" ${config.operator === 'contains' ? 'selected' : ''}>Contains String</option>
                                <option value="is_not_empty" ${config.operator === 'is_not_empty' ? 'selected' : ''}>Is Not Empty</option>
                            </select>
                        </div>
                        <div class="col-6">
                            <label class="lobey-label mb-1">Compare Value</label>
                            <input type="text" class="form-control form-control-sm bg-surface-2 border-secondary border-opacity-25 text-white" data-config-key="value" value="${escapeHtml(String(config.value ?? ''))}" />
                        </div>
                    </div>
                `;

            case 'http_request':
                return `
                    <div class="row g-2 mb-3">
                        <div class="col-4">
                            <label class="lobey-label mb-1">Method</label>
                            <select class="form-select form-select-sm bg-surface-2 border-secondary border-opacity-25 text-white font-mono-subtle" data-config-key="method">
                                <option value="GET" ${config.method === 'GET' ? 'selected' : ''}>GET</option>
                                <option value="POST" ${config.method === 'POST' ? 'selected' : ''}>POST</option>
                                <option value="PUT" ${config.method === 'PUT' ? 'selected' : ''}>PUT</option>
                                <option value="DELETE" ${config.method === 'DELETE' ? 'selected' : ''}>DELETE</option>
                            </select>
                        </div>
                        <div class="col-8">
                            <label class="lobey-label mb-1">Endpoint URL</label>
                            <input type="text" class="form-control form-control-sm bg-surface-2 border-secondary border-opacity-25 text-white font-mono-subtle" data-config-key="url" placeholder="https://api.external.com/endpoint" value="${escapeHtml(config.url || '')}" />
                        </div>
                    </div>
                    <div class="mb-3">
                        <label class="lobey-label mb-1">Request Body (JSON)</label>
                        <textarea class="form-control form-control-sm bg-surface-2 border-secondary border-opacity-25 text-white font-mono-subtle" data-config-key="body" rows="4" placeholder='{"school": "{{$json.school_name}}"}'>${escapeHtml(typeof config.body === 'object' ? JSON.stringify(config.body, null, 2) : (config.body || ''))}</textarea>
                    </div>
                `;

            case 'ai_prompt':
                return `
                    <div class="mb-3">
                        <label class="lobey-label mb-1">Gemini AI Prompt Template</label>
                        <textarea class="form-control form-control-sm bg-surface-2 border-secondary border-opacity-25 text-white" data-config-key="prompt" rows="5" placeholder="Analyze {{$json.data}} and determine academic interventions...">${escapeHtml(config.prompt || '')}</textarea>
                        <div class="text-subtle-ink mt-1" style="font-size:0.68rem;">Insert variables like {{$json.field}} or {{$form.param}} to interpolate dynamically.</div>
                    </div>
                    <div class="mb-3">
                        <label class="lobey-label mb-1">Temperature (${config.temperature || 0.4})</label>
                        <input type="range" class="form-range" min="0" max="1" step="0.1" data-config-key="temperature" value="${config.temperature || 0.4}" />
                    </div>
                `;

            case 'db_query':
                return `
                    <div class="mb-3">
                        <label class="lobey-label mb-1">Target Entity Model</label>
                        <select class="form-select form-select-sm bg-surface-2 border-secondary border-opacity-25 text-white" data-config-key="entity">
                            <option value="tenants" ${config.entity === 'tenants' ? 'selected' : ''}>Tenants & Schools Directory</option>
                            <option value="invoices" ${config.entity === 'invoices' ? 'selected' : ''}>Bursary Invoices & Arrears</option>
                            <option value="grades" ${config.entity === 'grades' ? 'selected' : ''}>Academic Grades & Broadsheets</option>
                        </select>
                    </div>
                    <div class="mb-3">
                        <label class="lobey-label mb-1">Custom SQL Filter / Query</label>
                        <textarea class="form-control form-control-sm bg-surface-2 border-secondary border-opacity-25 text-white font-mono-subtle" data-config-key="query" rows="3">${escapeHtml(config.query || 'SELECT * FROM tenants LIMIT 20')}</textarea>
                    </div>
                `;

            case 'transform_code':
                return `
                    <div class="mb-3">
                        <label class="lobey-label mb-1">JavaScript Code Function</label>
                        <textarea class="form-control form-control-sm bg-surface-2 border-secondary border-opacity-25 text-white font-mono-subtle" data-config-key="code" rows="8">${escapeHtml(config.code || '// Transform $input\nreturn { ...$input };')}</textarea>
                        <div class="text-subtle-ink mt-1" style="font-size:0.68rem;">Receives <code class="text-white">$input</code> and returns transformed JSON object.</div>
                    </div>
                `;

            case 'notification':
                return `
                    <div class="row g-2 mb-3">
                        <div class="col-6">
                            <label class="lobey-label mb-1">Channel</label>
                            <select class="form-select form-select-sm bg-surface-2 border-secondary border-opacity-25 text-white" data-config-key="channel">
                                <option value="banner" ${config.channel === 'banner' ? 'selected' : ''}>Superadmin Broadcast Banner</option>
                                <option value="broadcast" ${config.channel === 'broadcast' ? 'selected' : ''}>School Alert Notice</option>
                            </select>
                        </div>
                        <div class="col-6">
                            <label class="lobey-label mb-1">Severity</label>
                            <select class="form-select form-select-sm bg-surface-2 border-secondary border-opacity-25 text-white" data-config-key="severity">
                                <option value="info" ${config.severity === 'info' ? 'selected' : ''}>Info (Blue)</option>
                                <option value="success" ${config.severity === 'success' ? 'selected' : ''}>Success (Green)</option>
                                <option value="urgent" ${config.severity === 'urgent' ? 'selected' : ''}>Urgent (Red)</option>
                            </select>
                        </div>
                    </div>
                    <div class="mb-3">
                        <label class="lobey-label mb-1">Notice Template</label>
                        <textarea class="form-control form-control-sm bg-surface-2 border-secondary border-opacity-25 text-white" data-config-key="message" rows="3">${escapeHtml(config.message || '')}</textarea>
                    </div>
                `;

            case 'form_trigger':
                const fields = config.fields || [];
                return `
                    <div class="mb-3">
                        <div class="lobey-label mb-1.5">Interactive App Form Fields</div>
                        <div class="d-flex flex-column gap-2" id="wf-cfg-fields-wrap">
                            ${fields.map((f, idx) => `
                                <div class="p-2.5 bg-surface-1 rounded-3 border border-secondary border-opacity-15 d-flex align-items-center gap-2">
                                    <input type="text" class="form-control form-control-sm bg-surface-2 border-secondary border-opacity-25 text-white font-mono-subtle wf-f-key" value="${escapeHtml(f.key)}" placeholder="Key" style="width:110px;" data-fidx="${idx}" />
                                    <input type="text" class="form-control form-control-sm bg-surface-2 border-secondary border-opacity-25 text-white wf-f-lbl" value="${escapeHtml(f.label)}" placeholder="Label" data-fidx="${idx}" />
                                    <input type="text" class="form-control form-control-sm bg-surface-2 border-secondary border-opacity-25 text-white wf-f-def" value="${escapeHtml(String(f.default ?? ''))}" placeholder="Default" style="width:110px;" data-fidx="${idx}" />
                                    <button type="button" class="btn btn-ghost-minimal btn-sm p-1 text-danger wf-del-field-btn" data-fidx="${idx}">${renderIcon('trash', { size: 13 })}</button>
                                </div>
                            `).join('')}
                        </div>
                        <button type="button" id="wf-add-form-field-btn" class="btn btn-ghost-minimal btn-sm px-2.5 mt-2 d-flex align-items-center gap-1">
                            ${renderIcon('plus', { size: 13 })}
                            <span>Add Input Field</span>
                        </button>
                    </div>
                `;

            case 'response_view':
                return `
                    <div class="mb-3">
                        <label class="lobey-label mb-1">Kicker Header</label>
                        <input type="text" class="form-control form-control-sm bg-surface-2 border-secondary border-opacity-25 text-white" data-config-key="kicker" value="${escapeHtml(config.kicker || 'APP OUTPUT')}" />
                    </div>
                    <div class="mb-3">
                        <label class="lobey-label mb-1">Result Card Title</label>
                        <input type="text" class="form-control form-control-sm bg-surface-2 border-secondary border-opacity-25 text-white" data-config-key="title" value="${escapeHtml(config.title || 'Workflow Completed')}" />
                    </div>
                `;

            default:
                return `<div class="text-subtle-ink small">No additional parameters required.</div>`;
        }
    }

    function bindNodeConfigFields(node, bodyEl) {
        node.config = node.config || {};

        bodyEl.querySelectorAll('[data-config-key]').forEach((input) => {
            const key = input.dataset.configKey;
            input.addEventListener('input', () => {
                node.config[key] = input.value;
                isDirty = true;
                const bodyPreview = container.querySelector(`#node-${node.id} .wf-node-body`);
                if (bodyPreview) {
                    const spec = COMPONENT_BY_TYPE.get(node.type);
                    bodyPreview.innerHTML = getNodeSummaryHtml(node, spec);
                }
            });
        });

        // Cron preset
        const cronPreset = bodyEl.querySelector('#wf-cfg-cron-preset');
        if (cronPreset) {
            cronPreset.addEventListener('change', () => {
                if (cronPreset.value !== 'custom') {
                    const cronInput = bodyEl.querySelector('[data-config-key="cron_expression"]');
                    if (cronInput) {
                        cronInput.value = cronPreset.value;
                        cronInput.dispatchEvent(new Event('input', { bubbles: true }));
                    }
                }
            });
        }

        // Form Fields Builder
        const addFBtn = bodyEl.querySelector('#wf-add-form-field-btn');
        if (addFBtn) {
            addFBtn.addEventListener('click', () => {
                node.config.fields = node.config.fields || [];
                node.config.fields.push({
                    key: `field_${node.config.fields.length + 1}`,
                    label: `Field ${node.config.fields.length + 1}`,
                    type: 'text',
                    default: ''
                });
                isDirty = true;
                openNodeInspector(node.id);
            });
        }

        bodyEl.querySelectorAll('.wf-f-key').forEach((input) => {
            input.addEventListener('input', () => {
                node.config.fields[Number(input.dataset.fidx)].key = input.value.trim();
                isDirty = true;
            });
        });
        bodyEl.querySelectorAll('.wf-f-lbl').forEach((input) => {
            input.addEventListener('input', () => {
                node.config.fields[Number(input.dataset.fidx)].label = input.value;
                isDirty = true;
            });
        });
        bodyEl.querySelectorAll('.wf-f-def').forEach((input) => {
            input.addEventListener('input', () => {
                node.config.fields[Number(input.dataset.fidx)].default = input.value;
                isDirty = true;
            });
        });
        bodyEl.querySelectorAll('.wf-del-field-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                node.config.fields.splice(Number(btn.dataset.fidx), 1);
                isDirty = true;
                openNodeInspector(node.id);
            });
        });
    }

    function getAvailableVariables(targetNid) {
        if (!currentApp) return [];
        const vars = [
            { token: '{{ $trigger.student.full_name }}', desc: 'Full Name of student' },
            { token: '{{ $trigger.student.admission_number }}', desc: 'Student admission number' },
            { token: '{{ $trigger.student.guardian_email }}', desc: 'Guardian contact email' },
            { token: '{{ $trigger.student.guardian_phone }}', desc: 'Guardian mobile number' },
            { token: '{{ $trigger.receipt.amount }}', desc: 'Fee receipt payment amount (₦)' },
            { token: '{{ $trigger.receipt.receipt_number }}', desc: 'Official receipt voucher code' },
            { token: '{{ $trigger.attendance.date }}', desc: 'Roll-call date' },
            { token: '{{ $json.data }}', desc: 'Preceding step output data' },
            { token: '{{ $json.result }}', desc: 'Output of preceding action' }
        ];

        // Check if there is a form trigger in the workflow
        const formTrigger = currentApp.nodes.find((n) => n.type === 'form_trigger');
        if (formTrigger?.config?.fields) {
            formTrigger.config.fields.forEach((f) => {
                vars.push({ token: `{{$form.${f.key}}}`, desc: `Form input: ${f.label}` });
            });
        }

        // Add tokens from all other nodes
        currentApp.nodes.forEach((n) => {
            if (n.id !== targetNid) {
                vars.push({ token: `{{$node['${n.id}'].output}}`, desc: `Full output of ${n.label || n.type}` });
            }
        });

        return vars;
    }

    // ========================================================================
    // 10. LIVE EXECUTION ENGINE & STEP INSPECTOR
    // ========================================================================
    async function runWorkflowExecution() {
        if (!currentApp) return;

        // Check if app has form_trigger: if so, prompt for test form values
        const formTrigger = currentApp.nodes.find((n) => n.type === 'form_trigger');
        let executionPayload = {};

        if (formTrigger?.config?.fields?.length) {
            promptFormInputs(formTrigger, (submittedPayload) => {
                executeWorkflowPayload(submittedPayload);
            });
            return;
        }

        executeWorkflowPayload(executionPayload);
    }

    function promptFormInputs(formTrigger, onProceed) {
        const fields = formTrigger.config.fields || [];
        openSlideOver({
            title: 'Run Test Workflow',
            subtitle: 'Provide input parameters for the form trigger',
            kicker: 'TEST EXECUTION',
            icon: 'play',
            size: 'sm',
            bodyHtml: `
                <div class="mb-3">
                    ${fields.map((f) => `
                        <div class="mb-3">
                            <label class="lobey-label mb-1">${escapeHtml(f.label)}</label>
                            ${f.options ? `
                                <select class="form-select form-select-sm bg-surface-2 border-secondary border-opacity-25 text-white wf-form-run-val" data-fkey="${f.key}">
                                    ${f.options.map((opt) => `<option value="${escapeHtml(opt)}" ${opt === f.default ? 'selected' : ''}>${escapeHtml(opt)}</option>`).join('')}
                                </select>
                            ` : `
                                <input type="${f.type === 'number' ? 'number' : 'text'}" class="form-control form-control-sm bg-surface-2 border-secondary border-opacity-25 text-white wf-form-run-val" data-fkey="${f.key}" value="${escapeHtml(String(f.default ?? ''))}" />
                            `}
                        </div>
                    `).join('')}
                </div>
            `,
            footerHtml: `
                <button type="button" class="btn btn-ghost-minimal btn-sm px-3" data-drawer-close>Cancel</button>
                <button type="button" id="wf-confirm-run-btn" class="btn btn-primary-minimal btn-sm px-4">Execute Now</button>
            `,
            onMount: ({ bodyEl, footerEl }) => {
                footerEl.querySelector('#wf-confirm-run-btn')?.addEventListener('click', () => {
                    const payload = {};
                    bodyEl.querySelectorAll('.wf-form-run-val').forEach((input) => {
                        payload[input.dataset.fkey] = input.value;
                    });
                    closeAllSlideOvers();
                    onProceed(payload);
                });
            }
        });
    }

    async function executeWorkflowPayload(payload) {
        const execBtn = container.querySelector('#wf-execute-btn');
        if (execBtn) setButtonLoading(execBtn, true);

        // Animate nodes to running state
        container.querySelectorAll('.wf-node-card').forEach((card) => {
            card.classList.remove('node-success', 'node-error');
            card.classList.add('node-running');
        });
        container.querySelectorAll('.wf-wire-path').forEach((wire) => {
            wire.classList.add('wire-active');
        });

        try {
            // First save any pending changes if dirty
            if (isDirty) {
                await saveCurrentApp({ silent: true });
            }

            const endpoint = isTenantWorkspace ? '/api/v1/workflows/dry-run' : '/api/v1/superadmin/workflows/execute';
            const res = await apiCall(endpoint, {
                method: 'POST',
                body: isTenantWorkspace ? {
                    workflow: currentApp,
                    mock_payload: payload
                } : {
                    id: currentApp.id,
                    payload,
                    trigger_type: 'test_run'
                }
            });

            lastExecutionResult = res.result || res;

            // Apply results to nodes
            container.querySelectorAll('.wf-node-card').forEach((card) => {
                card.classList.remove('node-running');
                const nid = card.dataset.nid;
                const nodeRes = (res.result?.node_results || res.node_results)?.[nid];
                if (nodeRes) {
                    if (nodeRes.status === 'success') {
                        card.classList.add('node-success');
                    } else {
                        card.classList.add('node-error');
                    }
                }
            });

            container.querySelectorAll('.wf-wire-path').forEach((wire) => {
                wire.classList.remove('wire-active');
            });

            renderCanvasElements();

            const execStatus = res.result?.status || res.status;
            const stepsCount = res.result?.steps_executed || res.steps_executed || 0;
            const durMs = res.result?.duration_ms || res.duration_ms || 1;

            if (execStatus === 'success' || execStatus === 'ok') {
                toast.success('Execution Finished', `Workflow executed ${stepsCount} steps in ${durMs}ms.`);
            } else {
                toast.error('Execution Failed', res.error || res.result?.error || 'One or more nodes returned an error.');
            }
        } catch (err) {
            container.querySelectorAll('.wf-node-card').forEach((card) => {
                card.classList.remove('node-running');
            });
            container.querySelectorAll('.wf-wire-path').forEach((wire) => {
                wire.classList.remove('wire-active');
            });
            toast.error('Execution Failed', err.message);
        } finally {
            if (execBtn) setButtonLoading(execBtn, false);
        }
    }

    async function testNodeSolo(nid) {
        if (!currentApp) return;
        toast.info('Testing Step', `Executing step [${nid}]...`);
        try {
            if (isDirty) await saveCurrentApp({ silent: true });
            const endpoint = isTenantWorkspace ? '/api/v1/workflows/dry-run' : '/api/v1/superadmin/workflows/execute';
            const res = await apiCall(endpoint, {
                method: 'POST',
                body: isTenantWorkspace ? {
                    workflow: currentApp,
                    mock_payload: { solo_node_id: nid }
                } : {
                    id: currentApp.id,
                    payload: {},
                    trigger_type: 'solo_step'
                }
            });
            lastExecutionResult = res.result || res;
            renderCanvasElements();
            selectNode(nid);
            openNodeInspector(nid, { activeTab: 'data' });
            toast.success('Step Completed', `Node executed successfully (${(res.result || res).duration_ms || 1}ms).`);
        } catch (err) {
            toast.error('Test Failed', err.message);
        }
    }

    // ========================================================================
    // 11. INTERACTIVE MINI-APP RUNNER MODAL
    // ========================================================================
    async function openInteractiveAppRunner(aid) {
        let app = apps.find((a) => a.id === aid);
        if (!app) {
            try {
                const endpoint = isTenantWorkspace ? `/api/v1/workflows/get?id=${encodeURIComponent(aid)}` : `/api/v1/superadmin/workflows/get?id=${encodeURIComponent(aid)}`;
                const res = await apiCall(endpoint);
                app = res.workflow || res.app;
            } catch (err) {
                toast.error('App Load Error', err.message);
                return;
            }
        }

        const nodes = Array.isArray(app.nodes_json) ? app.nodes_json : (JSON.parse(app.nodes_json || '[]'));
        const formTrigger = nodes.find((n) => n.type === 'form_trigger');
        const fields = formTrigger?.config?.fields || [];

        openSlideOver({
            title: app.name,
            subtitle: app.description || 'Interactive Superadmin Mini-App',
            kicker: 'MINI-APP RUNNER',
            icon: app.icon || 'zap',
            size: 'md',
            bodyHtml: `
                <div id="wf-runner-body">
                    <!-- Form Controls -->
                    ${fields.length > 0 ? `
                        <div class="mb-4">
                            <div class="lobey-label mb-2">Input Parameters</div>
                            <div class="d-flex flex-column gap-3">
                                ${fields.map((f) => `
                                    <div>
                                        <label class="form-label small text-white mb-1">${escapeHtml(f.label)}</label>
                                        ${f.options ? `
                                            <select class="form-select form-select-sm bg-surface-2 border-secondary border-opacity-25 text-white wf-runner-field" data-fkey="${f.key}">
                                                ${f.options.map((opt) => `<option value="${escapeHtml(opt)}" ${opt === f.default ? 'selected' : ''}>${escapeHtml(opt)}</option>`).join('')}
                                            </select>
                                        ` : `
                                            <input type="${f.type === 'number' ? 'number' : 'text'}" class="form-control form-control-sm bg-surface-2 border-secondary border-opacity-25 text-white wf-runner-field" data-fkey="${f.key}" value="${escapeHtml(String(f.default ?? ''))}" />
                                        `}
                                    </div>
                                `).join('')}
                            </div>
                        </div>
                    ` : `
                        <div class="p-3 bg-surface-1 rounded-3 border border-secondary border-opacity-15 text-subtle-ink small mb-4">
                            This app executes automatically with platform defaults. Click "Run Now" below.
                        </div>
                    `}

                    <!-- Live Result Mount -->
                    <div id="wf-runner-output-mount" class="d-none"></div>
                </div>
            `,
            footerHtml: `
                <button type="button" class="btn btn-ghost-minimal btn-sm px-3" data-drawer-close>Close</button>
                <button type="button" id="wf-runner-run-btn" class="btn btn-primary-minimal btn-sm px-4 d-flex align-items-center gap-1.5">
                    ${renderIcon('play', { size: 14 })}
                    <span>Run Now</span>
                </button>
            `,
            onMount: ({ bodyEl, footerEl }) => {
                const runBtn = footerEl.querySelector('#wf-runner-run-btn');
                const outMount = bodyEl.querySelector('#wf-runner-output-mount');

                runBtn?.addEventListener('click', async () => {
                    setButtonLoading(runBtn, true);
                    const payload = {};
                    bodyEl.querySelectorAll('.wf-runner-field').forEach((input) => {
                        payload[input.dataset.fkey] = input.value;
                    });

                    try {
                        const endpoint = isTenantWorkspace ? '/api/v1/workflows/dry-run' : '/api/v1/superadmin/workflows/execute';
                        const res = await apiCall(endpoint, {
                            method: 'POST',
                            body: isTenantWorkspace ? {
                                workflow: app,
                                mock_payload: payload
                            } : {
                                id: app.id,
                                payload,
                                trigger_type: 'app_runner'
                            }
                        });

                        const runRes = res.result || res;
                        outMount.classList.remove('d-none');
                        outMount.innerHTML = `
                            <div class="mt-4 pt-3 border-top border-secondary border-opacity-25">
                                <div class="d-flex align-items-center justify-content-between mb-2">
                                    <span class="lobey-label mb-0">Result (${runRes.duration_ms || 1}ms)</span>
                                    <span class="badge ${runRes.status === 'success' || runRes.status === 'ok' ? 'bg-success bg-opacity-20 text-success' : 'bg-danger bg-opacity-20 text-danger'} px-2 py-0.5 font-mono-subtle" style="font-size:0.65rem;">
                                        ${runRes.status}
                                    </span>
                                </div>
                                <pre class="wf-json-viewer">${escapeHtml(JSON.stringify(runRes.final_payload || runRes.final_output || runRes.node_results || runRes, null, 2))}</pre>
                            </div>
                        `;
                        toast.success('App Finished', `Execution completed in ${runRes.duration_ms || 1}ms.`);
                    } catch (err) {
                        toast.error('Execution Failed', err.message);
                    } finally {
                        setButtonLoading(runBtn, false);
                    }
                });
            }
        });
    }

    // ========================================================================
    // 12. EXECUTION HISTORY DRAWER
    // ========================================================================
    async function openExecutionHistoryDrawer() {
        if (!currentApp) return;

        openSlideOver({
            title: 'Execution Trace History',
            subtitle: `Past automated runs for ${currentApp.name}`,
            kicker: 'EXECUTION LOGS',
            icon: 'clock',
            size: 'md',
            bodyHtml: `
                <div class="p-4 text-center text-subtle-ink">
                    <div class="spinner-border spinner-border-sm text-primary mb-2"></div>
                    <div>Loading run traces...</div>
                </div>
            `,
            onMount: async ({ bodyEl }) => {
                try {
                    const endpoint = isTenantWorkspace ? `/api/v1/workflows/logs?workflow_id=${encodeURIComponent(currentApp.id)}` : `/api/v1/superadmin/workflows/runs?app_id=${encodeURIComponent(currentApp.id)}`;
                    const res = await apiCall(endpoint);
                    const runs = res.logs || res.runs || [];

                    if (runs.length === 0) {
                        bodyEl.innerHTML = `<div class="p-4 text-center text-subtle-ink small">No past executions recorded for this app yet.</div>`;
                        return;
                    }

                    bodyEl.innerHTML = `
                        <div class="d-flex flex-column gap-2">
                            ${runs.map((r) => {
                                const isSuccess = r.status === 'success' || r.status === 'ok';
                                const d = r.created_at ? new Date(r.created_at) : new Date(Number(r.started_at || Date.now()));
                                return `
                                    <div class="p-2.5 bg-surface-1 rounded-3 border border-secondary border-opacity-15 d-flex align-items-center justify-content-between gap-2 wf-run-row" data-rid="${r.id}" style="cursor:pointer;">
                                        <div class="d-flex align-items-center gap-2.5 min-w-0">
                                            <span class="status-dot ${isSuccess ? 'online' : 'offline'}"></span>
                                            <div class="min-w-0">
                                                <div class="small fw-semibold text-white">${escapeHtml((r.trigger_event || r.trigger_type || 'automated').toUpperCase())} Execution</div>
                                                <div class="text-subtle-ink font-mono-subtle" style="font-size:0.68rem;">${d.toLocaleDateString()} ${d.toLocaleTimeString()} · ${r.duration_ms || 1}ms</div>
                                            </div>
                                        </div>
                                        <span class="badge ${isSuccess ? 'bg-success bg-opacity-20 text-success' : 'bg-danger bg-opacity-20 text-danger'} px-2 py-0.5 font-mono-subtle" style="font-size:0.65rem;">
                                            ${r.status}
                                        </span>
                                    </div>
                                `;
                            }).join('')}
                        </div>
                    `;

                    bodyEl.querySelectorAll('.wf-run-row').forEach((row) => {
                        row.addEventListener('click', () => openRunDetailModal(row.dataset.rid, runs));
                    });
                } catch (err) {
                    bodyEl.innerHTML = `<div class="p-4 text-center text-danger small">Failed to load runs: ${escapeHtml(err.message)}</div>`;
                }
            }
        });
    }

    async function openRunDetailModal(runId, cachedRuns = []) {
        try {
            let run = cachedRuns.find((r) => r.id === runId);
            if (!run) {
                if (isTenantWorkspace) {
                    const res = await apiCall(`/api/v1/workflows/logs?workflow_id=${encodeURIComponent(currentApp.id)}`);
                    run = (res.logs || []).find((l) => l.id === runId);
                } else {
                    const res = await apiCall(`/api/v1/superadmin/workflows/run-detail?run_id=${encodeURIComponent(runId)}`);
                    run = res.run;
                }
            }
            if (!run) return;

            let parsedTrace = run.node_trace || run.node_results;
            if (!parsedTrace && typeof run.node_trace_json === 'string') {
                try { parsedTrace = JSON.parse(run.node_trace_json); } catch {}
            }

            openSlideOver({
                title: `Run ${(run.id || '').substring(0, 8)}...`,
                subtitle: `Executed via ${run.trigger_event || run.trigger_type || 'run'} (${run.duration_ms || 1}ms)`,
                kicker: 'RUN DETAILS',
                icon: 'file-text',
                size: 'lg',
                bodyHtml: `
                    <div class="mb-3">
                        <div class="lobey-label mb-1">Status</div>
                        <span class="badge ${run.status === 'success' || run.status === 'ok' ? 'bg-success' : 'bg-danger'} mb-3">${run.status}</span>

                        <div class="lobey-label mb-1">Step-by-Step Node Traces</div>
                        <pre class="wf-json-viewer">${escapeHtml(JSON.stringify(parsedTrace || {}, null, 2))}</pre>
                    </div>
                `
            });
        } catch (err) {
            toast.error('Error', err.message);
        }
    }

    // ========================================================================
    // 13. TEMPLATES & BLUEPRINTS DRAWER
    // ========================================================================
    function openTemplatesDrawer() {
        const blueprints = [
            {
                name: 'Student Admission & Guardian Welcome Dispatch',
                category: 'automation',
                description: 'Automatically triggers on student enrollment, dispatches customized welcome email via school SMTP, and mints an official provisional invoice.',
                icon: 'user-plus',
                color: '#10b981',
                trigger_event: 'student_admitted',
                nodes: [
                    { id: 'node_trigger', type: 'student_admitted', label: 'Student Admitted', category: 'trigger', icon: 'user-plus', color: '#10b981', x: 80, y: 180, config: { target_status: 'active' } },
                    { id: 'node_email', type: 'send_school_email', label: 'Send Welcome Email', category: 'action', icon: 'mail', color: '#3b82f6', x: 380, y: 180, config: { to_email: '{{ $trigger.student.guardian_email }}', subject: 'Welcome to Bethany Christian Academy', body: 'Dear Parent,\n\nWe are delighted to welcome {{ $trigger.student.full_name }} to Bethany Christian Academy.\n\nYour child has been enrolled with Admission No: {{ $trigger.student.admission_number }}.' } },
                    { id: 'node_pdf', type: 'mint_official_receipt_pdf', label: 'Mint Official Slip', category: 'action', icon: 'file-text', color: '#3b82f6', x: 680, y: 180, config: { receipt_format: 'A4_duplex' } }
                ],
                edges: [
                    { from: 'node_trigger', fromPort: 'out', to: 'node_email', toPort: 'in' },
                    { from: 'node_email', fromPort: 'out', to: 'node_pdf', toPort: 'in' }
                ]
            },
            {
                name: 'High-Value Tuition Fee Receipt & Alerts',
                category: 'automation',
                description: 'Triggers on fee payment, checks if amount exceeds ₦50,000, generates official digital seal PDF, and emails the guardian.',
                icon: 'receipt',
                color: '#f59e0b',
                trigger_event: 'fee_receipt_minted',
                nodes: [
                    { id: 'node_trigger', type: 'fee_receipt_minted', label: 'Fee Receipt Minted', category: 'trigger', icon: 'receipt', color: '#10b981', x: 80, y: 180, config: { min_amount: 1000 } },
                    { id: 'node_cond', type: 'if_else_condition', label: 'Is Amount >= ₦50k?', category: 'logic', icon: 'filter', color: '#f59e0b', x: 360, y: 180, config: { field: '{{ $trigger.receipt.amount }}', operator: '>=', value: 50000 } },
                    { id: 'node_receipt', type: 'mint_official_receipt_pdf', label: 'Mint Official PDF', category: 'action', icon: 'file-text', color: '#3b82f6', x: 660, y: 120, config: { receipt_format: 'A4_duplex' } },
                    { id: 'node_email', type: 'send_school_email', label: 'Email Payment Notice', category: 'action', icon: 'mail', color: '#3b82f6', x: 660, y: 260, config: { to_email: '{{ $trigger.receipt.guardian_email }}', subject: 'Official Payment Receipt', body: 'Tuition payment of ₦{{ $trigger.receipt.amount }} confirmed.' } }
                ],
                edges: [
                    { from: 'node_trigger', fromPort: 'out', to: 'node_cond', toPort: 'in' },
                    { from: 'node_cond', fromPort: 'true', to: 'node_receipt', toPort: 'in' },
                    { from: 'node_cond', fromPort: 'false', to: 'node_email', toPort: 'in' }
                ]
            },
            {
                name: 'Morning Attendance Roll-Call Guardian Alert',
                category: 'automation',
                description: 'Fires when form teacher marks a student absent during roll-call register, waits 5s buffer, and alerts parent.',
                icon: 'alert-triangle',
                color: '#ec4899',
                trigger_event: 'student_marked_absent',
                nodes: [
                    { id: 'node_trigger', type: 'student_marked_absent', label: 'Student Marked Absent', category: 'trigger', icon: 'alert-triangle', color: '#10b981', x: 80, y: 180, config: { consecutive_days: 1 } },
                    { id: 'node_wait', type: 'delay_wait', label: 'Wait 5s Buffer', category: 'logic', icon: 'clock', color: '#f59e0b', x: 380, y: 180, config: { delay_seconds: 5 } },
                    { id: 'node_email', type: 'send_school_email', label: 'Notify Guardian', category: 'action', icon: 'mail', color: '#3b82f6', x: 680, y: 180, config: { to_email: '{{ $trigger.student.guardian_email }}', subject: 'Morning Roll-Call Absence Alert', body: 'Dear Parent,\n\nPlease note {{ $trigger.student.full_name }} was recorded absent from morning assembly.' } }
                ],
                edges: [
                    { from: 'node_trigger', fromPort: 'out', to: 'node_wait', toPort: 'in' },
                    { from: 'node_wait', fromPort: 'out', to: 'node_email', toPort: 'in' }
                ]
            }
        ];

        openSlideOver({
            title: 'Starter Workflow Blueprints',
            subtitle: '1-click clone production school automations into your workspace',
            kicker: 'LOBEY BLUEPRINTS',
            icon: 'sparkles',
            size: 'md',
            bodyHtml: `
                <div class="d-flex flex-column gap-3">
                    ${blueprints.map((bp, idx) => `
                        <div class="p-3 bg-surface-1 rounded-3 border border-secondary border-opacity-15 d-flex flex-column justify-content-between gap-2">
                            <div class="d-flex align-items-center gap-2.5">
                                <span class="wf-app-icon-badge" style="width:36px;height:36px;background:${bp.color || '#6366f1'};font-size:1rem;">
                                    ${renderIcon(bp.icon || 'zap', { size: 16 })}
                                </span>
                                <div>
                                    <div class="small fw-bold text-white">${escapeHtml(bp.name)}</div>
                                    <div class="text-subtle-ink text-capitalize" style="font-size:0.72rem;">${escapeHtml(bp.category)}</div>
                                </div>
                            </div>
                            <p class="text-subtle-ink small mb-2 text-clamp-2" style="font-size:0.75rem;">
                                ${escapeHtml(bp.description || '')}
                            </p>
                            <button type="button" class="btn btn-primary-minimal btn-sm w-100 wf-clone-blueprint-btn" data-bpidx="${idx}">
                                Clone Blueprint &amp; Open Canvas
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
                        const normalizedNodes = (bp.nodes || []).map((n, nidx) => ({
                            ...n,
                            x: typeof n.x === 'number' ? n.x : (nidx * 300 + 80),
                            y: typeof n.y === 'number' ? n.y : 180
                        }));
                        const normalizedEdges = (bp.edges || []).map((e, eidx) => ({
                            id: e.id || `edge_${Date.now()}_${eidx}`,
                            from_node: e.from_node || e.from,
                            to_node: e.to_node || e.to,
                            from_port: e.from_port || e.fromPort || 'out',
                            to_port: e.to_port || e.toPort || 'in'
                        }));
                        const newAppObj = {
                            id: crypto.randomUUID(),
                            name: bp.name,
                            category: bp.category,
                            description: bp.description,
                            status: 'draft',
                            icon: bp.icon,
                            color: bp.color,
                            trigger_event: bp.trigger_event,
                            nodes: normalizedNodes,
                            edges: normalizedEdges,
                            nodes_json: normalizedNodes,
                            edges_json: normalizedEdges
                        };
                        try {
                            const endpoint = isTenantWorkspace ? '/api/v1/workflows/save' : '/api/v1/superadmin/workflows/save';
                            const res = await apiCall(endpoint, {
                                method: 'POST',
                                body: isTenantWorkspace ? {
                                    id: newAppObj.id,
                                    name: newAppObj.name,
                                    category: newAppObj.category,
                                    description: newAppObj.description,
                                    status: newAppObj.status,
                                    trigger_event: newAppObj.trigger_event,
                                    nodes: normalizedNodes,
                                    edges: normalizedEdges,
                                    nodes_json: normalizedNodes,
                                    edges_json: normalizedEdges,
                                    definition_json: JSON.stringify(newAppObj)
                                } : {
                                    ...newAppObj,
                                    nodes_json: newAppObj.nodes,
                                    edges_json: newAppObj.edges
                                }
                            });
                            const created = res.workflow || res.app || newAppObj;
                            apps.unshift(created);
                            openAppCanvas(created.id);
                            toast.success('Blueprint Cloned', `${bp.name} opened on canvas.`);
                        } catch (err) {
                            toast.error('Clone Failed', err.message);
                        }
                    });
                });
            }
        });
    }

    // ========================================================================
    // 14. CRUD & APP LIFECYCLE CONTROLLERS
    // ========================================================================
    async function openAppCanvas(aid) {
        try {
            const endpoint = isTenantWorkspace ? `/api/v1/workflows/get?id=${encodeURIComponent(aid)}` : `/api/v1/superadmin/workflows/get?id=${encodeURIComponent(aid)}`;
            const res = await apiCall(endpoint);
            let app = res.workflow || res.app;
            if (typeof app.definition_json === 'string') {
                try {
                    const parsed = JSON.parse(app.definition_json);
                    app = { ...app, ...parsed };
                } catch {}
            }
            currentApp = app;
            currentApp.nodes = Array.isArray(currentApp.nodes) ? currentApp.nodes : (Array.isArray(currentApp.nodes_json) ? currentApp.nodes_json : (JSON.parse(currentApp.nodes_json || '[]')));
            currentApp.edges = Array.isArray(currentApp.edges) ? currentApp.edges : (Array.isArray(currentApp.edges_json) ? currentApp.edges_json : (JSON.parse(currentApp.edges_json || '[]')));
            currentApp.settings = currentApp.settings || (Array.isArray(currentApp.settings_json) ? currentApp.settings_json : (JSON.parse(currentApp.settings_json || '{}')));

            isDirty = false;
            activeView = 'canvas';
            canvasPan = { x: 40, y: 40 };
            canvasZoom = 1;
            selectedNodeId = null;
            lastExecutionResult = null;
            renderView();
        } catch (err) {
            toast.error('App Load Error', err.message);
        }
    }

    async function saveCurrentApp({ silent = false } = {}) {
        if (!currentApp) return;

        const saveBtn = container.querySelector('#wf-save-app-btn');
        if (saveBtn) setButtonLoading(saveBtn, true);

        try {
            const payload = {
                id: currentApp.id,
                name: currentApp.name,
                slug: currentApp.slug,
                description: currentApp.description,
                category: currentApp.category,
                icon: currentApp.icon,
                color: currentApp.color,
                status: currentApp.status,
                nodes_json: currentApp.nodes,
                edges_json: currentApp.edges,
                settings_json: currentApp.settings
            };

            const endpoint = isTenantWorkspace ? '/api/v1/workflows/save' : '/api/v1/superadmin/workflows/save';
            const res = await apiCall(endpoint, {
                method: 'POST',
                body: isTenantWorkspace ? {
                    id: currentApp.id,
                    name: currentApp.name,
                    slug: currentApp.slug,
                    description: currentApp.description || '',
                    category: currentApp.category || 'automation',
                    status: currentApp.status || 'draft',
                    trigger_event: currentApp.trigger_event || currentApp.nodes?.find(n => n.type?.includes('trigger') || n.type?.includes('admitted') || n.type?.includes('receipt'))?.type || 'manual_trigger',
                    definition_json: JSON.stringify(currentApp)
                } : payload
            });

            const saved = res.workflow || res.app || currentApp;
            currentApp.updated_at = saved.updated_at;
            isDirty = false;

            // Update app in catalog list
            const idx = apps.findIndex((a) => a.id === currentApp.id);
            if (idx >= 0) apps[idx] = saved;
            else apps.unshift(saved);

            if (!silent) {
                toast.success('Workflow Saved', `${currentApp.name} updated successfully.`);
            }

            renderCanvasElements();
        } catch (err) {
            toast.error('Save Failed', err.message);
        } finally {
            if (saveBtn) setButtonLoading(saveBtn, false);
        }
    }

    function openCreateAppModal() {
        openSlideOver({
            title: 'Create Workflow App',
            subtitle: 'Start with a blank canvas or from a template',
            kicker: 'NEW APP',
            icon: 'plus',
            size: 'sm',
            bodyHtml: `
                <div class="mb-3">
                    <label class="lobey-label mb-1">App Name</label>
                    <input type="text" id="wf-create-name" class="form-control form-control-sm bg-surface-2 border-secondary border-opacity-25 text-white" placeholder="e.g. Student Registration Bot" autofocus />
                </div>
                <div class="mb-3">
                    <label class="lobey-label mb-1">Category</label>
                    <select id="wf-create-cat" class="form-select form-select-sm bg-surface-2 border-secondary border-opacity-25 text-white">
                        <option value="automation">Automation</option>
                        <option value="integration">Integration</option>
                        <option value="ai_assistant">AI Assistant</option>
                        <option value="utility">Utility</option>
                    </select>
                </div>
                <div class="mb-3">
                    <label class="lobey-label mb-1">Description</label>
                    <textarea id="wf-create-desc" class="form-control form-control-sm bg-surface-2 border-secondary border-opacity-25 text-white" rows="2" placeholder="Briefly describe what this workflow accomplishes..."></textarea>
                </div>
            `,
            footerHtml: `
                <button type="button" class="btn btn-ghost-minimal btn-sm px-3" data-drawer-close>Cancel</button>
                <button type="button" id="wf-confirm-create-btn" class="btn btn-primary-minimal btn-sm px-4">Create &amp; Open Canvas</button>
            `,
            onMount: ({ bodyEl, footerEl }) => {
                footerEl.querySelector('#wf-confirm-create-btn')?.addEventListener('click', async () => {
                    const name = bodyEl.querySelector('#wf-create-name')?.value.trim();
                    if (!name) {
                        toast.error('Name Required', 'Please enter a workflow app name.');
                        return;
                    }
                    const category = bodyEl.querySelector('#wf-create-cat')?.value || 'automation';
                    const description = bodyEl.querySelector('#wf-create-desc')?.value.trim() || '';

                    try {
                        const newAppObj = {
                            id: crypto.randomUUID(),
                            name,
                            category,
                            description,
                            status: 'draft',
                            icon: 'workflow',
                            color: '#6366f1',
                            nodes: [
                                {
                                    id: 'node_trigger',
                                    type: 'student_admitted',
                                    label: 'Student Admitted',
                                    category: 'trigger',
                                    icon: 'user-plus',
                                    color: '#10b981',
                                    x: 100,
                                    y: 200,
                                    config: { target_status: 'active' }
                                }
                            ],
                            edges: []
                        };

                        const endpoint = isTenantWorkspace ? '/api/v1/workflows/save' : '/api/v1/superadmin/workflows/save';
                        const res = await apiCall(endpoint, {
                            method: 'POST',
                            body: isTenantWorkspace ? {
                                id: newAppObj.id,
                                name: newAppObj.name,
                                category: newAppObj.category,
                                description: newAppObj.description,
                                status: newAppObj.status,
                                trigger_event: 'student_admitted',
                                definition_json: JSON.stringify(newAppObj)
                            } : {
                                ...newAppObj,
                                nodes_json: newAppObj.nodes,
                                edges_json: newAppObj.edges
                            }
                        });

                        const created = res.workflow || res.app || newAppObj;
                        apps.unshift(created);
                        closeAllSlideOvers();
                        openAppCanvas(created.id);
                        toast.success('App Created', 'Workflow canvas initialized.');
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
            subtitle: 'Metadata, URL slugs & status',
            kicker: 'SETTINGS',
            icon: 'sliders',
            size: 'sm',
            bodyHtml: `
                <div class="mb-3">
                    <label class="lobey-label mb-1">App Name</label>
                    <input type="text" id="wf-set-name" class="form-control form-control-sm bg-surface-2 border-secondary border-opacity-25 text-white" value="${escapeHtml(currentApp.name)}" />
                </div>
                <div class="mb-3">
                    <label class="lobey-label mb-1">URL Webhook Slug</label>
                    <input type="text" id="wf-set-slug" class="form-control form-control-sm bg-surface-2 border-secondary border-opacity-25 text-white font-mono-subtle" value="${escapeHtml(currentApp.slug || '')}" />
                </div>
                <div class="mb-3">
                    <label class="lobey-label mb-1">Status</label>
                    <select id="wf-set-status" class="form-select form-select-sm bg-surface-2 border-secondary border-opacity-25 text-white">
                        <option value="active" ${currentApp.status === 'active' ? 'selected' : ''}>Active (Live &amp; Running)</option>
                        <option value="draft" ${currentApp.status === 'draft' ? 'selected' : ''}>Draft (Editing)</option>
                        <option value="paused" ${currentApp.status === 'paused' ? 'selected' : ''}>Paused</option>
                    </select>
                </div>
                <div class="mb-3">
                    <label class="lobey-label mb-1">Description</label>
                    <textarea id="wf-set-desc" class="form-control form-control-sm bg-surface-2 border-secondary border-opacity-25 text-white" rows="2">${escapeHtml(currentApp.description || '')}</textarea>
                </div>
            `,
            footerHtml: `
                <button type="button" class="btn btn-ghost-minimal btn-sm px-3" data-drawer-close>Cancel</button>
                <button type="button" id="wf-save-settings-btn" class="btn btn-primary-minimal btn-sm px-4">Apply Settings</button>
            `,
            onMount: ({ bodyEl, footerEl }) => {
                footerEl.querySelector('#wf-save-settings-btn')?.addEventListener('click', async () => {
                    currentApp.name = bodyEl.querySelector('#wf-set-name')?.value.trim() || currentApp.name;
                    currentApp.slug = bodyEl.querySelector('#wf-set-slug')?.value.trim() || currentApp.slug;
                    currentApp.status = bodyEl.querySelector('#wf-set-status')?.value || currentApp.status;
                    currentApp.description = bodyEl.querySelector('#wf-set-desc')?.value.trim() || '';

                    isDirty = true;
                    closeAllSlideOvers();
                    await saveCurrentApp();
                    renderCanvasView();
                });
            }
        });
    }

    async function duplicateApp(aid) {
        try {
            const original = apps.find((a) => a.id === aid);
            if (!original) throw new Error('Original workflow not found.');
            const dupId = crypto.randomUUID();
            const copy = JSON.parse(JSON.stringify(original));
            copy.id = dupId;
            copy.name = `${original.name} (Copy)`;
            copy.status = 'draft';

            const endpoint = isTenantWorkspace ? '/api/v1/workflows/save' : '/api/v1/superadmin/workflows/duplicate';
            const res = await apiCall(endpoint, {
                method: 'POST',
                body: isTenantWorkspace ? {
                    id: copy.id,
                    name: copy.name,
                    category: copy.category || 'automation',
                    description: copy.description || '',
                    status: 'draft',
                    trigger_event: copy.trigger_event || 'manual_trigger',
                    definition_json: JSON.stringify(copy)
                } : { id: aid }
            });
            const dupApp = res.workflow || res.app || copy;
            apps.unshift(dupApp);
            toast.success('App Duplicated', `Created copy: ${dupApp.name}`);
            openAppCanvas(dupApp.id);
        } catch (err) {
            toast.error('Duplicate Failed', err.message);
        }
    }

    function exportAppJson(app) {
        const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(app, null, 2));
        const dlAnchor = document.createElement('a');
        dlAnchor.setAttribute('href', dataStr);
        dlAnchor.setAttribute('download', `${app.slug || 'workflow-app'}.json`);
        dlAnchor.click();
        toast.info('Exported', 'Workflow JSON downloaded.');
    }

    async function toggleAppStatus(app) {
        const nextStatus = app.status === 'active' ? 'draft' : 'active';
        try {
            const endpoint = isTenantWorkspace ? '/api/v1/workflows/save' : '/api/v1/superadmin/workflows/save';
            await apiCall(endpoint, {
                method: 'POST',
                body: isTenantWorkspace ? {
                    id: app.id,
                    name: app.name,
                    status: nextStatus,
                    definition_json: app.definition_json || JSON.stringify(app)
                } : {
                    id: app.id,
                    name: app.name,
                    status: nextStatus
                }
            });
            app.status = nextStatus;
            toast.success('Status Updated', `Workflow set to ${nextStatus}.`);
            renderCatalogView();
        } catch (err) {
            toast.error('Update Failed', err.message);
        }
    }

    async function deleteApp(aid) {
        confirmDialog({
            title: 'Delete Workflow App?',
            message: 'Are you sure you want to delete this workflow app? All executions and connection graphs will be permanently erased.',
            confirmText: 'Delete Permanently',
            danger: true,
            onConfirm: async () => {
                try {
                    const endpoint = isTenantWorkspace ? '/api/v1/workflows/delete' : '/api/v1/superadmin/workflows/delete';
                    await apiCall(endpoint, {
                        method: 'POST',
                        body: { id: aid }
                    });
                    apps = apps.filter((a) => a.id !== aid);
                    toast.success('App Deleted', 'Workflow app removed.');
                    activeView = 'catalog';
                    renderView();
                } catch (err) {
                    toast.error('Delete Failed', err.message);
                }
            }
        });
    }

    function duplicateNode(nid) {
        const node = currentApp.nodes.find((n) => n.id === nid);
        if (!node) return;

        const cloneId = `node_${Date.now().toString(36)}_${Math.random().toString(36).substr(2, 3)}`;
        const clone = JSON.parse(JSON.stringify(node));
        clone.id = cloneId;
        clone.label = `${node.label} (Copy)`;
        clone.x += 40;
        clone.y += 40;

        currentApp.nodes.push(clone);
        isDirty = true;
        renderCanvasElements();
        selectNode(cloneId);
        toast.info('Node Duplicated', 'Component copy placed on canvas.');
    }

    function deleteNode(nid) {
        currentApp.nodes = currentApp.nodes.filter((n) => n.id !== nid);
        currentApp.edges = currentApp.edges.filter((e) => e.from_node !== nid && e.to_node !== nid);
        if (selectedNodeId === nid) selectedNodeId = null;
        isDirty = true;
        closeAllSlideOvers();
        renderCanvasElements();
        toast.info('Node Removed', 'Component removed from workflow.');
    }

    // Start Controller
    init();
}
