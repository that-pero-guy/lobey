/**
 * ============================================================================
 * LOBEY OS - SLEEK CONVERSATIONAL AI CONFIGURATION COCKPIT
 * Features:
 * - Self-contained n8n Autonomous Co-Pilot client (migrations, financial reports,
 *   A4 student report cards, executive audits & AI token balance gating)
 * - Interactive Before -> After split diff cards with granular action selection
 * - 1-Click Rollback snapshot history inspection with cryptographically safe undo
 * - Multi-format spreadsheet & SQL dump staging (CSV, TSV, JSON, SQL, XLSX)
 * - Live token balance integration with Paystack recharge drawer
 * ============================================================================
 */

import { cacheTenantBootstrap, applyServerDeltas, getMeta, setMeta } from '../db.js';
import { flushSyncQueue } from '../sync.js';
import { escapeHtml, setButtonLoading } from '../ui/components.js';
import { renderIcon } from '../ui/icons.js';
import { toast, confirmDialog } from '../ui/notifications.js';
import { parseUploadedFile, buildFileConfigurationPayload } from './migration-engine.js';
import { getActiveTerminalOperator } from '../terminal-switcher.js';
import { renderThinkingOrb } from '../ui/thinking-orb.js';
import { openSlideOver, openMenu } from '../ui/overlays.js';
import { showPurchaseModal, getTokenBalance } from './ai-token-manager.js';
import { cleanTooltips } from '../ui/tooltip.js';

export const COPILOT_PROD_URL = 'https://flow.stac.ink/webhook/3907604a-f802-4ae6-bb1d-1bf341b22fef';
export const COPILOT_TEST_URL = 'https://flow.stac.ink/webhook-test/3907604a-f802-4ae6-bb1d-1bf341b22fef';

export function detectAutonomousIntent(prompt = '', hasFile = false) {
    const text = String(prompt || '').trim();
    if (hasFile || /\b(onboard|migrate|migration|bulk\s*import|provision\s*students)\b/i.test(text)) {
        return 'onboard_migration';
    }
    if (/\b(report\s*card|result\s*sheet|student\s*result|transcript|print\s*result)\b/i.test(text)) {
        return 'student_report_card';
    }
    if (/\b(financial\s*report|bursary\s*report|debtors?|arrears|fee\s*collection|revenue\s*report|collection\s*rate)\b/i.test(text)) {
        return 'financial_report';
    }
    if (/\b(executive\s*audit|swot|school\s*health\s*audit|diagnostic\s*audit)\b/i.test(text)) {
        return 'executive_audit';
    }
    return null;
}

export function extractStudentTarget(prompt = '') {
    const text = String(prompt || '').trim();
    const admMatch = text.match(/\b([A-Z]{2,10}[\/\-](?:\d{2,4}[\/\-])?\d{2,6})\b/i);
    const forMatch = text.match(/\bfor\s+([A-Za-z]+(?:\s+[A-Za-z]+){1,2})\b/i);
    return {
        admissionNo: admMatch ? admMatch[1].toUpperCase() : '',
        studentName: !admMatch && forMatch ? forMatch[1].trim() : ''
    };
}

async function resolveCopilotJwt(tenantId) {
    if (tenantId) {
        const stored = localStorage.getItem(`lobey_jwt_${tenantId}`);
        if (stored) return stored;
    }
    try {
        const res = await fetch('/api/v1/auth/session-status', {
            method: 'GET',
            credentials: 'same-origin',
            headers: { Accept: 'application/json' }
        });
        if (!res.ok) return '';
        const data = await res.json();
        return data?.authenticated && data?.token ? data.token : '';
    } catch {
        return '';
    }
}

async function pullTenantDeltasFromServer(tenant, token) {
    if (!tenant?.id || !tenant?.subdomain) return;
    const cursorKey = `cursor_${tenant.id}`;
    const lastSyncMs = Number(await getMeta(cursorKey, 0)) || 0;

    const res = await fetch('/api/v1/sync', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
            'Content-Type': 'application/json',
            'X-Tenant-Subdomain': tenant.subdomain,
            ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        body: JSON.stringify({ mutations: [], last_sync_ms: lastSyncMs })
    });
    if (!res.ok) return;

    const data = await res.json();
    if (data?.deltas) await applyServerDeltas(data.deltas);
    if (data?.server_time_ms) await setMeta(cursorKey, Number(data.server_time_ms));
}

export async function runAutonomousCopilot({
    tenant,
    prompt = '',
    intent = '',
    file = null,
    academicYear = '2026/2027',
    termLabel = 'First Term',
    duplicatePolicy = 'update',
    defaultStudentPassword = 'student123',
    useTestWebhook = false
} = {}) {
    const subdomain = (tenant?.subdomain || document.body?.dataset?.subdomain || '').trim().toLowerCase();
    if (!subdomain) {
        throw new Error('Active school subdomain could not be resolved.');
    }

    const token = await resolveCopilotJwt(tenant?.id);
    if (!token) {
        throw new Error('Please sign in with an active password session before launching Autonomous Co-Pilot.');
    }

    const lobeyBaseUrl = (
        localStorage.getItem('lobey_public_base_url') || window.location.origin
    ).replace(/\/$/, '');

    const resolvedIntent = intent || detectAutonomousIntent(prompt, file instanceof File) || 'executive_audit';
    const studentTarget = resolvedIntent === 'student_report_card'
        ? extractStudentTarget(prompt)
        : { admissionNo: '', studentName: '' };

    const webhookUrl = useTestWebhook ? COPILOT_TEST_URL : COPILOT_PROD_URL;
    const headers = {
        Authorization: `Bearer ${token}`,
        'X-Tenant-Subdomain': subdomain
    };

    let fetchOpts;
    if (file instanceof File) {
        const form = new FormData();
        form.append('file', file, file.name);
        form.append('lobey_base_url', lobeyBaseUrl);
        form.append('tenant_subdomain', subdomain);
        form.append('lobey_token', token);
        form.append('action', resolvedIntent);
        if (prompt) form.append('prompt', prompt);
        form.append('academic_year', academicYear);
        form.append('term_label', termLabel);
        form.append('duplicate_policy', duplicatePolicy);
        form.append('default_student_password', defaultStudentPassword);
        fetchOpts = { method: 'POST', headers, body: form };
    } else {
        headers['Content-Type'] = 'application/json';
        fetchOpts = {
            method: 'POST',
            headers,
            body: JSON.stringify({
                lobey_base_url: lobeyBaseUrl,
                tenant_subdomain: subdomain,
                lobey_token: token,
                action: resolvedIntent,
                prompt,
                admission_no: studentTarget.admissionNo,
                student_name: studentTarget.studentName,
                academic_year: academicYear,
                term_label: termLabel
            })
        };
    }

    const res = await fetch(webhookUrl, fetchOpts);
    const result = await res.json().catch(() => ({}));

    if (!res.ok) {
        const err = new Error(result.message || result.error || `Co-Pilot returned HTTP ${res.status}`);
        err.status = res.status;
        err.code = result.error_code || 'COPILOT_ERROR';
        err.details = result;
        throw err;
    }

    if (result.intent === 'onboard_migration' && result.status === 'completed') {
        await pullTenantDeltasFromServer(tenant, token);
    }

    return result;
}

const QUICK_PROMPTS = [
    {
        id: 'school_overview',
        group: 'reports',
        category: 'Executive Telemetry',
        icon: 'school',
        label: 'Tell me about our school',
        prompt: 'Tell me about my school and give me an executive operational report.'
    },
    {
        id: 'executive_audit',
        group: 'reports',
        category: 'Executive Telemetry',
        icon: 'chart-pie',
        label: 'Executive School Audit',
        prompt: 'Perform a comprehensive executive SWOT diagnostic and financial health audit for our school.'
    },
    {
        id: 'financial_report',
        group: 'reports',
        category: 'Bursary Ledger',
        icon: 'coins',
        label: 'Financial & Debtor Report',
        prompt: 'Generate a financial report of our fee collections, arrears, and top debtors.'
    },
    {
        id: 'cbt_generator',
        group: 'reports',
        category: 'Academics & CBT',
        icon: 'file-lines',
        label: 'Generate CBT Questions',
        prompt: 'Generate 5 curriculum-standard multiple-choice CBT questions for JSS 1 Mathematics on Fractions with explanations.'
    },
    {
        id: 'report_remarks',
        group: 'reports',
        category: 'Pedagogy & Reports',
        icon: 'award',
        label: 'Report Card Remarks',
        prompt: 'Generate exemplary form teacher and principal report card remarks for a student scoring 82% average in JSS 2.'
    },
    {
        id: 'audit_weights',
        group: 'reports',
        category: 'Academic Matrix',
        icon: 'check-double',
        label: 'Audit Assessment & Grading',
        prompt: 'Audit our continuous assessment weights and grading scale.'
    },
    {
        id: 'student_census',
        group: 'reports',
        category: 'Enrollment',
        icon: 'users',
        label: 'Student Census & Levels',
        prompt: 'Give me a student census report and class distribution breakdown.'
    },
    {
        id: 'weights_waec',
        group: 'configs',
        category: 'Grading Policy',
        icon: 'sliders',
        label: '30/70 CA-Exam + WAEC Scale',
        prompt: 'Switch assessment weights to 30% CA and 70% Exam, and apply the WAEC A1-F9 grading scale.'
    },
    {
        id: 'class_arms_subjects',
        group: 'configs',
        category: 'Curriculum & Classes',
        icon: 'graduation-cap',
        label: 'JSS/SSS Arms + Science Core',
        prompt: 'Create JSS 1-3 and SSS 1-3 with Arms A and B, and add WAEC Science subjects.'
    },
    {
        id: 'term_lock_cbt',
        group: 'configs',
        category: 'Governance & Security',
        icon: 'shield-check',
        label: 'Lock Past Terms + Signoff',
        prompt: 'Lock past terms, require Principal report card signoff, and enable CBT Exams.'
    },
    {
        id: 'session_tuition',
        group: 'configs',
        category: 'Bursary & Billing',
        icon: 'credit-card',
        label: '2026/2027 Session + Tuition',
        prompt: 'Set active session to 2026/2027 First Term and configure NGN 85,000 tuition fee.'
    }
];

const REASONING_STEPS = [
    { text: 'Verifying tenant identity, RBAC permissions & AI token balance...', state: 'searching' },
    { text: 'Analyzing curriculum policy, grading scale & relational records...', state: 'solving' },
    { text: 'Synthesizing verified execution & audit output...', state: 'connecting' }
];

function buildAuthHeaders(tenantId, operator) {
    const token = localStorage.getItem(`lobey_jwt_${tenantId}`) || '';
    const sid = operator?.session_id || sessionStorage.getItem(`lobey_sid_${tenantId}_${operator?.id || ''}`) || '';
    return {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(operator?.id ? { 'X-Lobey-Operator': operator.id } : {}),
        ...(sid ? { 'X-Lobey-Session': sid } : {})
    };
}

/**
 * Rich, executive-grade Markdown parser for tables, headings, callouts, lists, and formatting.
 */
function formatMarkdown(text) {
    if (!text) return '';
    const lines = text.split(/\r?\n/);
    const htmlPieces = [];
    let i = 0;

    function formatInline(str) {
        if (!str) return '';
        return escapeHtml(str)
            .replace(/\*\*(.*?)\*\*/g, '<strong class="text-white fw-semibold">$1</strong>')
            .replace(/\*(.*?)\*/g, '<em class="text-light opacity-75">$1</em>')
            .replace(/`([^`]+)`/g, '<code class="font-mono-subtle px-2 py-1 rounded bg-black bg-opacity-50 text-info" style="font-size:0.8em;">$1</code>');
    }

    while (i < lines.length) {
        const line = lines[i];
        const trimmed = line.trim();

        if (!trimmed) {
            i++;
            continue;
        }

        if (/^---{2,}$/.test(trimmed)) {
            htmlPieces.push('<hr class="border-secondary border-opacity-10 my-3" />');
            i++;
            continue;
        }

        if (trimmed.startsWith('#### ')) {
            htmlPieces.push(`<h6 class="fw-semibold text-white mt-3 mb-2">${formatInline(trimmed.slice(5))}</h6>`);
            i++;
            continue;
        }
        if (trimmed.startsWith('### ')) {
            htmlPieces.push(`<h5 class="fw-bold text-white mt-3 mb-2 d-flex align-items-center gap-2">${formatInline(trimmed.slice(4))}</h5>`);
            i++;
            continue;
        }
        if (trimmed.startsWith('## ')) {
            htmlPieces.push(`<h4 class="fw-bold text-white mt-3 mb-2">${formatInline(trimmed.slice(3))}</h4>`);
            i++;
            continue;
        }

        if (trimmed.startsWith('|') && trimmed.endsWith('|')) {
            const tableLines = [];
            while (i < lines.length && lines[i].trim().startsWith('|') && lines[i].trim().endsWith('|')) {
                tableLines.push(lines[i].trim());
                i++;
            }
            if (tableLines.length >= 2) {
                const parseRow = (r) => r.slice(1, -1).split('|').map((c) => c.trim());
                const headerCells = parseRow(tableLines[0]);
                const isSep = /^[:\s\-|]+$/.test(tableLines[1]);
                const bodyRows = (isSep ? tableLines.slice(2) : tableLines.slice(1)).map(parseRow);

                let tblHtml = '<div class="lobey-ai-table-wrap table-responsive"><table class="lobey-table w-100">';
                tblHtml += '<thead><tr>' + headerCells.map((c) => `<th>${formatInline(c)}</th>`).join('') + '</tr></thead>';
                tblHtml += '<tbody>';
                for (const row of bodyRows) {
                    tblHtml += '<tr>' + row.map((c) => `<td>${formatInline(c)}</td>`).join('') + '</tr>';
                }
                tblHtml += '</tbody></table></div>';
                htmlPieces.push(tblHtml);
                continue;
            }
        }

        if (trimmed.startsWith('>')) {
            const bqLines = [];
            while (i < lines.length && lines[i].trim().startsWith('>')) {
                bqLines.push(lines[i].trim().replace(/^>\s*/, ''));
                i++;
            }
            htmlPieces.push(`<div class="lobey-ai-callout">${bqLines.map(formatInline).join('<br/>')}</div>`);
            continue;
        }

        if (/^[-*\u2022]\s+/.test(trimmed)) {
            const listItems = [];
            while (i < lines.length && /^[-*\u2022]\s+/.test(lines[i].trim())) {
                listItems.push(lines[i].trim().replace(/^[-*\u2022]\s+/, ''));
                i++;
            }
            htmlPieces.push(`<ul class="lobey-ai-list">${listItems.map((item) => `<li>${formatInline(item)}</li>`).join('')}</ul>`);
            continue;
        }

        if (/^\d+\.\s+/.test(trimmed)) {
            const listItems = [];
            while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
                listItems.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
                i++;
            }
            htmlPieces.push(`<ol class="lobey-ai-list">${listItems.map((item) => `<li>${formatInline(item)}</li>`).join('')}</ol>`);
            continue;
        }

        const paraLines = [];
        while (
            i < lines.length &&
            lines[i].trim() &&
            !lines[i].trim().startsWith('|') &&
            !lines[i].trim().startsWith('>') &&
            !lines[i].trim().startsWith('#') &&
            !/^[-*\u2022]\s+/.test(lines[i].trim()) &&
            !/^\d+\.\s+/.test(lines[i].trim()) &&
            !/^---{2,}$/.test(lines[i].trim())
        ) {
            paraLines.push(lines[i].trim());
            i++;
        }
        htmlPieces.push(`<p class="mb-2">${paraLines.map(formatInline).join('<br/>')}</p>`);
    }

    return htmlPieces.join('\n');
}

/**
 * Modern Conversational AI Workspace Configuration Cockpit
 */
export async function renderAiConfigAssistant(container, { tenant, operator, onConfigured = null } = {}) {
    if (!container) return;

    if (operator && typeof operator.then === 'function') {
        operator = await operator;
    }
    if (!operator?.id && tenant?.id) {
        try {
            operator = await getActiveTerminalOperator(tenant.id);
        } catch {}
    }

    let aiStatus = null;
    let tokenBalance = null;
    let stagedRawFile = null;
    let stagedFilePayload = null;
    let stagedFileName = '';
    let recentRuns = [];
    let isThinking = false;
    let thinkingStepIdx = 0;
    let thinkingTimer = null;
    let activePlan = null;
    let isApplying = false;
    let selectedIndices = new Set();
    let isCollapsed = false;
    let isDetached = false;
    let activeView = 'chat'; // 'chat' | 'chats' | 'history'
    let historyFilter = 'all'; // 'all' | 'applied' | 'rolled_back'
    let expandedRunIds = new Set();

    const schoolName = tenant?.school_name || 'Your School';
    const activeSession = tenant?.curriculum?.calendar?.current_session || tenant?.active_session || '2026/2027';
    const activeTerm = tenant?.curriculum?.calendar?.active_term || tenant?.active_term || 'First Term';

    const SESSIONS_STORAGE_KEY = `lobey_ai_chat_sessions_${tenant?.id || 'default'}`;
    let chatSessions = [];
    let activeSessionId = null;
    let messages = [];

    function formatSessionDate(ts) {
        if (!ts) return 'Earlier';
        const d = new Date(ts);
        if (isNaN(d.getTime())) return 'Earlier';
        const now = Date.now();
        const diffMs = now - d.getTime();
        if (diffMs < 60000) return 'Just now';
        if (diffMs < 3600000) return `${Math.floor(diffMs / 60000)}m ago`;
        if (diffMs < 86400000) return `${Math.floor(diffMs / 3600000)}h ago`;
        return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    }

    function createDefaultWelcomeMessages() {
        return [
            {
                id: `msg_welcome_${Date.now()}`,
                sender: 'assistant',
                time: 'Just now',
                text: `Hello! I am your **Lobey AI Workspace Copilot** for **${schoolName}**.\n\nI can onboard entire school databases (**.sql**, **.xlsx**, **.csv**, **.json**), configure your grading weights and terms, audit bursary collections, or generate branded A4 student report cards.\n\nHow would you like to configure or inspect your workspace today?`,
                showQuickGrid: true
            }
        ];
    }

    function loadStoredSessions() {
        try {
            const raw = localStorage.getItem(SESSIONS_STORAGE_KEY);
            if (raw) {
                const parsed = JSON.parse(raw);
                if (Array.isArray(parsed) && parsed.length > 0) {
                    chatSessions = parsed;
                }
            }
        } catch {}
    }

    function saveSessionsToStorage() {
        try {
            localStorage.setItem(SESSIONS_STORAGE_KEY, JSON.stringify(chatSessions));
        } catch {}
    }

    function createNewSession(title = 'New Configuration Chat') {
        const newSession = {
            id: `session_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            title,
            created_at: Date.now(),
            updated_at: Date.now(),
            messages: createDefaultWelcomeMessages(),
            activePlan: null,
            selectedIndices: []
        };
        chatSessions.unshift(newSession);
        saveSessionsToStorage();
        return newSession;
    }

    function syncPastRunsWithSessions() {
        if (!Array.isArray(recentRuns) || recentRuns.length === 0) return;
        let modified = false;

        for (const run of recentRuns) {
            const exists = chatSessions.some((s) => s.runId === run.id || s.id === `session_run_${run.id}`);
            if (exists) continue;

            const promptText = run.prompt_text || run.prompt || 'Configuration adjustment';
            const isRolledBack = run.status === 'rolled_back' || Boolean(run.rolled_back_at);
            const isApplied = run.status === 'applied';
            const actions = Array.isArray(run.applied_actions) && run.applied_actions.length > 0
                ? run.applied_actions
                : (Array.isArray(run.planned_actions) ? run.planned_actions : []);
            const runDate = run.created_at ? new Date(run.created_at).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' }) : 'Earlier';

            const synthMessages = [
                {
                    id: `msg_u_${run.id}`,
                    sender: 'user',
                    time: runDate,
                    text: promptText
                },
                {
                    id: `msg_a_${run.id}`,
                    sender: 'assistant',
                    time: runDate,
                    text: actions.length > 0
                        ? `I analyzed your request and prepared a verified configuration plan with **${actions.length} action(s)** for ${schoolName}.`
                        : `I inspected your request for **${schoolName}**.`,
                    hasPlan: actions.length > 0,
                    plan: {
                        id: run.id,
                        run_id: run.id,
                        actions: actions.map((a, i) => ({
                            index: a.index ?? i,
                            title: a.title || a.type || 'Action',
                            allowed: a.allowed ?? true,
                            before: a.before,
                            after: a.after
                        }))
                    },
                    runId: isApplied ? run.id : undefined
                }
            ];

            if (isApplied) {
                synthMessages.push({
                    id: `msg_app_${run.id}`,
                    sender: 'assistant',
                    time: run.applied_at ? new Date(run.applied_at).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' }) : runDate,
                    text: `Configuration execution completed successfully.\n\nAll academic weights and settings were applied live to **${schoolName}**.`,
                    runId: run.id
                });
            }

            if (isRolledBack) {
                synthMessages.push({
                    id: `msg_rb_${run.id}`,
                    sender: 'assistant',
                    time: run.rolled_back_at ? new Date(run.rolled_back_at).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' }) : 'Reverted',
                    text: `Run **#${run.id.slice(0, 8)}** has been rolled back. Prior workspace settings restored.`
                });
            }

            const cleanTitle = promptText.length > 48 ? `${promptText.slice(0, 45)}...` : promptText;

            chatSessions.push({
                id: `session_run_${run.id}`,
                runId: run.id,
                title: cleanTitle,
                created_at: run.created_at ? new Date(run.created_at).getTime() : Date.now(),
                updated_at: run.created_at ? new Date(run.created_at).getTime() : Date.now(),
                messages: synthMessages,
                activePlan: null,
                selectedIndices: []
            });
            modified = true;
        }

        if (modified) {
            chatSessions.sort((a, b) => (b.updated_at || 0) - (a.updated_at || 0));
            saveSessionsToStorage();
        }
    }

    function enterSession(sessionId) {
        const session = chatSessions.find((s) => s.id === sessionId);
        if (!session) return;
        activeSessionId = session.id;
        messages = session.messages || [];
        activePlan = session.activePlan || null;
        selectedIndices = new Set(session.selectedIndices || []);
        activeView = 'chat';
        draw();
        toast.info('Chat Entered', `Resumed: ${session.title}`);
        setTimeout(() => {
            const input = container.querySelector('#ai-chat-input');
            if (input) input.focus();
            const thread = container.querySelector('#ai-chat-thread');
            if (thread) thread.scrollTop = thread.scrollHeight;
        }, 80);
    }

    function enterPastRunAsChat(runId) {
        let session = chatSessions.find((s) => s.runId === runId || s.id === `session_run_${runId}`);
        if (!session) {
            syncPastRunsWithSessions();
            session = chatSessions.find((s) => s.runId === runId || s.id === `session_run_${runId}`);
        }
        if (session) {
            enterSession(session.id);
        } else {
            toast.warning('Chat Session', 'Could not locate conversation session for this run.');
        }
    }

    function persistActiveSession() {
        let session = chatSessions.find((s) => s.id === activeSessionId);
        if (!session) {
            session = createNewSession();
            activeSessionId = session.id;
        }
        session.messages = messages
            .filter((m) => !m.isOptimistic)
            .map(({ reportCardHtml, ...rest }) => rest);
        session.activePlan = activePlan;
        session.selectedIndices = Array.from(selectedIndices);
        session.updated_at = Date.now();

        if (session.title === 'New Configuration Chat' || session.title.startsWith('Conversation')) {
            const firstUserMsg = messages.find((m) => m.sender === 'user');
            if (firstUserMsg?.text) {
                const trimmed = firstUserMsg.text.replace(/[*_#`]/g, '').trim();
                session.title = trimmed.length > 48 ? `${trimmed.slice(0, 45)}...` : trimmed;
            }
        }
        saveSessionsToStorage();
    }

    function deleteSession(sessionId) {
        chatSessions = chatSessions.filter((s) => s.id !== sessionId);
        saveSessionsToStorage();
        if (activeSessionId === sessionId) {
            if (chatSessions.length > 0) {
                enterSession(chatSessions[0].id);
            } else {
                const fresh = createNewSession();
                enterSession(fresh.id);
            }
        } else {
            draw();
        }
        toast.info('Chat Deleted', 'Chat session removed.');
    }

    loadStoredSessions();
    if (chatSessions.length === 0) {
        const firstSession = createNewSession();
        activeSessionId = firstSession.id;
        messages = firstSession.messages;
    } else {
        activeSessionId = chatSessions[0].id;
        messages = chatSessions[0].messages || [];
        activePlan = chatSessions[0].activePlan || null;
        selectedIndices = new Set(chatSessions[0].selectedIndices || []);
    }

    const headers = () => buildAuthHeaders(tenant?.id, operator);

    async function loadMeta() {
        if (!navigator.onLine || !tenant?.id) return;
        try {
            const [stRes, runsRes, tok] = await Promise.all([
                fetch('/api/v1/ai/status', { credentials: 'same-origin', headers: headers() }).then((r) => r.ok ? r.json() : null).catch(() => null),
                fetch('/api/v1/ai/configure/runs', { credentials: 'same-origin', headers: headers() }).then((r) => r.ok ? r.json() : null).catch(() => null),
                getTokenBalance(tenant.id).catch(() => null)
            ]);
            if (stRes?.ai) aiStatus = stRes.ai;
            if (Array.isArray(runsRes?.runs)) {
                recentRuns = runsRes.runs;
                syncPastRunsWithSessions();
            }
            if (tok) tokenBalance = tok;
        } catch {}
    }

    async function refreshWorkspaceAfterChange() {
        try {
            const bootRes = await fetch('/api/v1/bootstrap', { credentials: 'same-origin' });
            if (bootRes.ok) {
                const boot = await bootRes.json();
                await cacheTenantBootstrap(boot.tenant, boot.server_time_ms);
                Object.assign(tenant, boot.tenant);
            }
            await flushSyncQueue(tenant.id, { silent: true }).catch(() => null);
            onConfigured?.(tenant);
        } catch {}
    }

    async function stageAttachedFile(file) {
        if (!file) return;
        stagedRawFile = file;
        stagedFileName = file.name;
        try {
            const parsed = await parseUploadedFile(file);
            stagedFilePayload = buildFileConfigurationPayload(parsed);
        } catch {
            // Retain stagedRawFile so n8n Co-Pilot can parse complex .sql / .xlsx dumps directly
            stagedFilePayload = null;
        }
        toast.info('File Staged', `${file.name} ready for Co-Pilot processing.`);
        draw();
    }

    function openHistorySlideOver() {
        openSlideOver({
            title: 'Configuration History & Undo',
            subtitle: `${schoolName} \u00b7 ${recentRuns.length} logged run(s)`,
            kicker: 'AI AUDIT TRAIL',
            icon: 'vault',
            size: 'md',
            expandable: true,
            bodyHtml: `
                <div class="small text-muted-ink mb-3">
                    Every AI configuration execution is cryptographically logged with a complete rollback snapshot. You can revert changes cleanly at any time.
                </div>
                ${recentRuns.length === 0 ? `
                    <div class="text-center py-5 text-subtle-ink">
                        <div class="mb-2"><i class="fa-solid fa-clock-rotate-left fa-2x text-muted-ink"></i></div>
                        <div class="small">No previous configuration runs logged yet.</div>
                    </div>
                ` : `
                    <div class="d-flex flex-column gap-2" id="ai-history-list">
                        ${recentRuns.map((run) => {
                            const isRolledBack = run.status === 'rolled_back' || Boolean(run.rolled_back_at);
                            const isApplied = run.status === 'applied';
                            const actions = Array.isArray(run.applied_actions) && run.applied_actions.length > 0
                                ? run.applied_actions
                                : (Array.isArray(run.planned_actions) ? run.planned_actions : []);
                            const promptText = run.prompt_text || run.prompt || 'Configuration execution';
                            return `
                                <div class="surface-inset p-3 rounded-3 ${isRolledBack ? 'opacity-60' : ''}" style="border: 1px solid rgba(255, 255, 255, 0.08);">
                                    <div class="d-flex justify-content-between align-items-center mb-1">
                                        <span class="small fw-semibold text-white font-mono-subtle">#${escapeHtml(run.id.slice(0, 8))}</span>
                                        <span class="lobey-pill ${isRolledBack ? 'text-subtle-ink' : (isApplied ? 'text-success' : 'text-warning')}" style="font-size:0.68rem;">
                                            ${isRolledBack ? 'Rolled Back' : (isApplied ? 'Applied' : escapeHtml(run.status || 'Planned'))}
                                        </span>
                                    </div>
                                    <div class="small text-white mb-2" style="line-height:1.45;">${escapeHtml(promptText)}</div>
                                    <div class="d-flex justify-content-between align-items-center">
                                        <span class="text-subtle-ink font-mono-subtle" style="font-size:0.7rem;">
                                            ${actions.length} action(s) \u00b7 ${escapeHtml(run.created_at || 'Recently')}
                                        </span>
                                        ${(isApplied && !isRolledBack) ? `
                                            <button type="button" class="lobey-ai-btn-icon lobey-ai-btn-icon--warning ai-rollback-btn" data-run-id="${escapeHtml(run.id)}" data-tooltip="Undo Run #${escapeHtml(run.id.slice(0, 8))}" aria-label="Undo Run #${escapeHtml(run.id.slice(0, 8))}">
                                                <i class="fa-solid fa-rotate-left"></i>
                                            </button>
                                        ` : ''}
                                    </div>
                                </div>
                            `;
                        }).join('')}
                    </div>
                `}
            `,
            footerHtml: `<button type="button" class="btn btn-ghost-minimal btn-sm px-3" data-drawer-close>Close</button>`,
            onMount: ({ el, close }) => {
                el.querySelectorAll('.ai-rollback-btn').forEach((btn) => {
                    btn.addEventListener('click', async () => {
                        const runId = btn.dataset.runId;
                        const cardEl = btn.closest('.surface-inset');
                        if (cardEl) {
                            cardEl.classList.add('opacity-60');
                            const pill = cardEl.querySelector('.lobey-pill');
                            if (pill) {
                                pill.className = 'lobey-pill text-subtle-ink';
                                pill.style.fontSize = '0.68rem';
                                pill.textContent = 'Rolling back...';
                            }
                        }
                        btn.remove();
                        close();

                        const run = recentRuns.find((r) => r.id === runId);
                        const origStatus = run?.status;
                        const origRolledBackAt = run?.rolled_back_at;
                        const optimisticId = `msg_opt_hist_undo_${Date.now()}`;

                        if (run) {
                            run.status = 'rolled_back';
                            run.rolled_back_at = new Date().toISOString();
                        }
                        messages.push({
                            id: optimisticId,
                            sender: 'assistant',
                            time: 'Just now',
                            text: `Rolling back run **#${runId.slice(0, 8)}**...`,
                            isOptimistic: true
                        });
                        draw();

                        try {
                            const res = await fetch('/api/v1/ai/configure/rollback', {
                                method: 'POST',
                                headers: headers(),
                                body: JSON.stringify({ run_id: runId })
                            });
                            const result = await res.json();
                            if (!res.ok) throw new Error(result.error || 'Rollback failed');
                            toast.success('Run Rolled Back', `Reverted ${result.rolled_back_count} change(s).`);

                            const optIdx = messages.findIndex((m) => m.id === optimisticId);
                            if (optIdx !== -1) {
                                messages[optIdx] = {
                                    id: `msg_undo_${Date.now()}`,
                                    sender: 'assistant',
                                    time: 'Just now',
                                    text: `Run **#${runId.slice(0, 8)}** has been successfully rolled back.`
                                };
                            }
                            persistActiveSession();
                            await refreshWorkspaceAfterChange();
                            await loadMeta();
                            draw();
                        } catch (err) {
                            toast.error('Rollback Error', err.message);

                            if (run) {
                                run.status = origStatus;
                                if (origRolledBackAt === undefined) {
                                    delete run.rolled_back_at;
                                } else {
                                    run.rolled_back_at = origRolledBackAt;
                                }
                            }
                            const optIdx = messages.findIndex((m) => m.id === optimisticId);
                            if (optIdx !== -1) {
                                messages[optIdx] = {
                                    id: `msg_hist_undo_err_${Date.now()}`,
                                    sender: 'assistant',
                                    time: 'Just now',
                                    text: `Rollback failed for run **#${runId.slice(0, 8)}**: **${escapeHtml(err.message)}**`,
                                    isError: true
                                };
                            }
                            draw();
                        }
                    });
                });
            }
        });
    }

    function openPastChatsSlideOver() {
        openSlideOver({
            title: 'Saved Conversations',
            subtitle: `${schoolName} \u00b7 ${chatSessions.length} conversation(s)`,
            kicker: 'AI ARCHIVE',
            icon: 'clock-rotate-left',
            size: 'md',
            expandable: true,
            bodyHtml: `
                <div class="small text-muted-ink mb-3">
                    All your AI configuration sessions and discussions are preserved. You can resume any conversation or start a new thread.
                </div>
                ${chatSessions.length === 0 ? `
                    <div class="text-center py-5 text-subtle-ink">
                        <div class="mb-2"><i class="fa-solid fa-comments fa-2x text-muted-ink"></i></div>
                        <div class="small">No past conversations saved yet.</div>
                    </div>
                ` : `
                    <div class="d-flex flex-column gap-2" id="ai-slide-sessions-list">
                        ${chatSessions.map((s) => {
                            const isActive = s.id === activeSessionId;
                            const msgCount = (s.messages || []).length;
                            const dateStr = formatSessionDate(s.updated_at);
                            const lastMsg = (s.messages || []).slice(-1)[0]?.text || 'Empty conversation';
                            const snippet = lastMsg.replace(/[#*`_]/g, '').trim().slice(0, 110) + (lastMsg.length > 110 ? '...' : '');

                            return `
                                <div class="surface-inset p-3 rounded-3" style="border: 1px solid ${isActive ? 'rgba(56, 189, 248, 0.45)' : 'rgba(255, 255, 255, 0.08)'}; background: ${isActive ? 'rgba(14, 28, 44, 0.7)' : 'rgba(18, 20, 24, 0.85)'};">
                                    <div class="d-flex justify-content-between align-items-start gap-2 mb-2">
                                        <div class="d-flex align-items-center gap-2 flex-wrap">
                                            <span class="small fw-semibold text-white">${escapeHtml(s.title || 'Conversation')}</span>
                                            ${isActive ? `
                                                <span class="lobey-pill text-success" style="font-size:0.65rem;">
                                                    <span class="lobey-ai-pulse-dot"></span> Active Now
                                                </span>
                                            ` : ''}
                                            ${s.runId ? `
                                                <span class="lobey-pill text-muted-ink font-mono-subtle" style="font-size:0.65rem;">
                                                    Run #${escapeHtml(s.runId.slice(0, 8))}
                                                </span>
                                            ` : ''}
                                        </div>
                                        <div class="d-flex align-items-center gap-2 text-subtle-ink font-mono-subtle" style="font-size:0.7rem;">
                                            <span>${msgCount} msg${msgCount === 1 ? '' : 's'}</span>
                                            <span>\u00b7</span>
                                            <span>${escapeHtml(dateStr)}</span>
                                        </div>
                                    </div>
                                    <div class="text-subtle-ink small text-truncate mb-3 font-mono-subtle" style="font-size:0.72rem; line-height: 1.4;">
                                        ${escapeHtml(snippet)}
                                    </div>
                                    <div class="d-flex justify-content-between align-items-center pt-1 border-top border-secondary border-opacity-10">
                                        <span class="text-subtle-ink font-mono-subtle" style="font-size:0.7rem;">
                                            ${isActive ? '<span class="text-success fw-medium"><span class="lobey-ai-pulse-dot me-1"></span>Active Thread</span>' : 'Saved Thread'}
                                        </span>
                                        <div class="d-flex align-items-center gap-2">
                                            <button type="button" class="btn btn-primary-minimal btn-sm py-1 px-3 ai-drawer-load-session-btn d-inline-flex align-items-center gap-2" data-session-id="${s.id}" style="font-size:0.75rem;">
                                                <i class="fa-solid ${isActive ? 'fa-comments' : 'fa-arrow-right-to-bracket'}"></i>
                                                <span>${isActive ? 'Active' : 'Resume'}</span>
                                            </button>
                                            <button type="button" class="lobey-ai-btn-icon lobey-ai-btn-icon--danger ai-drawer-delete-session-btn" data-session-id="${s.id}" data-tooltip="Delete conversation" aria-label="Delete conversation">
                                                <i class="fa-regular fa-trash-can"></i>
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            `;
                        }).join('')}
                    </div>
                `}
            `,
            footerHtml: `
                <div class="d-flex justify-content-between align-items-center w-100">
                    <button type="button" class="btn btn-primary-minimal btn-sm py-2 px-3 d-inline-flex align-items-center gap-2" id="ai-drawer-new-chat-btn">
                        <i class="fa-solid fa-plus"></i>
                        <span>Start New Chat</span>
                    </button>
                    <button type="button" class="btn btn-ghost-minimal btn-sm px-3" data-drawer-close>Close</button>
                </div>
            `,
            onMount: ({ el, close }) => {
                el.querySelectorAll('.ai-drawer-load-session-btn').forEach((btn) => {
                    btn.addEventListener('click', () => {
                        const sessionId = btn.dataset.sessionId;
                        enterSession(sessionId);
                        close();
                    });
                });
                el.querySelectorAll('.ai-drawer-delete-session-btn').forEach((btn) => {
                    btn.addEventListener('click', (e) => {
                        e.stopPropagation();
                        const sessionId = btn.dataset.sessionId;
                        deleteSession(sessionId);
                        close();
                        openPastChatsSlideOver();
                    });
                });
                el.querySelector('#ai-drawer-new-chat-btn')?.addEventListener('click', () => {
                    const session = createNewSession();
                    enterSession(session.id);
                    close();
                });
            }
        });
    }

    async function handleSendPrompt(customPrompt = '') {
        const inputEl = container.querySelector('#ai-chat-input');
        const text = (customPrompt || inputEl?.value || '').trim();
        if (!text && !stagedRawFile && !stagedFilePayload) return;

        if (inputEl) {
            inputEl.value = '';
            inputEl.style.height = 'auto';
        }

        messages.push({
            id: `msg_u_${Date.now()}`,
            sender: 'user',
            time: 'Just now',
            text: text || (stagedFileName ? `Onboard & configure from attached file: **${stagedFileName}**` : 'Configuration Request')
        });

        isThinking = true;
        thinkingStepIdx = 0;
        draw();

        const threadElScroll = container.querySelector('#ai-chat-thread');
        if (threadElScroll) threadElScroll.scrollTop = threadElScroll.scrollHeight;

        thinkingTimer = setInterval(() => {
            thinkingStepIdx = (thinkingStepIdx + 1) % REASONING_STEPS.length;
            const step = REASONING_STEPS[thinkingStepIdx];
            const textEl = container.querySelector('#ai-thinking-step-text');
            if (textEl) textEl.textContent = step.text;
            const orbEl = container.querySelector('#ai-thinking-orb-slot thinking-orb');
            if (orbEl && step.state) {
                orbEl.setAttribute('state', step.state);
            }
        }, 1250);

        try {
            const autonomousIntent = detectAutonomousIntent(text, Boolean(stagedRawFile));

            // Route migrations, financial reports, student report cards & audits to n8n Co-Pilot
            if (autonomousIntent) {
                const copilotRes = await runAutonomousCopilot({
                    tenant,
                    prompt: text,
                    intent: autonomousIntent,
                    file: stagedRawFile,
                    academicYear: activeSession,
                    termLabel: activeTerm,
                    useTestWebhook: localStorage.getItem('lobey_copilot_test_mode') === '1'
                });

                clearInterval(thinkingTimer);

                if (copilotRes.intent === 'onboard_migration') {
                    const m = copilotRes.migration || {};
                    const s = copilotRes.student_accounts || {};
                    const warnList = Array.isArray(copilotRes.warnings) && copilotRes.warnings.length > 0
                        ? `\n\n**Warnings:**\n${copilotRes.warnings.map((w) => `- ${w}`).join('\n')}`
                        : '';

                    messages.push({
                        id: `msg_a_${Date.now()}`,
                        sender: 'assistant',
                        time: 'Just now',
                        text: `### Autonomous School Onboarding Complete\n\n` +
                              `- **Migration Batch ID:** \`${m.batch_id || 'committed'}\`\n` +
                              `- **Grading Structure:** ${copilotRes.grading_configured ? 'Auto-detected & applied' : 'Preserved existing weights'}\n` +
                              `- **Records Imported:** **${m.rows_imported ?? 0}** \u00b7 **Updated:** **${m.rows_updated ?? 0}** \u00b7 **Skipped:** **${m.rows_skipped ?? 0}**\n` +
                              `- **Student Portal Logins Created:** **${s.created_count ?? 0}** (Default Password: \`${s.default_password || 'student123'}\`)${warnList}`
                    });
                    await refreshWorkspaceAfterChange();
                    await loadMeta();
                } else if (copilotRes.intent === 'student_report_card') {
                    if (copilotRes.status === 'not_found' || !copilotRes.student) {
                        messages.push({
                            id: `msg_a_${Date.now()}`,
                            sender: 'assistant',
                            time: 'Just now',
                            text: 'I could not locate that student in the active roster. Include their exact **Admission Number** (e.g. `Generate report card for WPS/2024/0192`).',
                            isError: true
                        });
                    } else {
                        const stu = copilotRes.student;
                        messages.push({
                            id: `msg_a_${Date.now()}`,
                            sender: 'assistant',
                            time: 'Just now',
                            text: `### Branded Report Card Ready\n\nGenerated official A4 result sheet for **${stu.full_name}** (\`${stu.admission_no}\` \u00b7 ${stu.class_name || 'Assigned Class'}) for **${activeSession} (${activeTerm})**.`,
                            reportCardHtml: copilotRes.report_card_html || '',
                            reportCardPrintUrl: copilotRes.print_url || ''
                        });
                    }
                } else if (copilotRes.intent === 'financial_report') {
                    const fx = copilotRes.metrics || {};
                    const debtors = Array.isArray(fx.top_15_debtors) ? fx.top_15_debtors.slice(0, 5) : [];
                    const debtorTable = debtors.length > 0
                        ? `\n\n| Admission No | Student | Class | Arrears (NGN) |\n| --- | --- | --- | --- |\n` +
                          debtors.map((d) => `| ${d.admission_no} | ${d.name} | ${d.class_name} | ${Number(d.arrears || 0).toLocaleString()} |`).join('\n')
                        : '';

                    messages.push({
                        id: `msg_a_${Date.now()}`,
                        sender: 'assistant',
                        time: 'Just now',
                        text: `### Bursary & Financial Health Report\n\n` +
                              `- **Total Billed:** NGN ${Number(fx.total_billed || 0).toLocaleString()}\n` +
                              `- **Total Collected:** NGN ${Number(fx.total_collected || 0).toLocaleString()} (**${fx.collection_rate_pct ?? 0}%**)\n` +
                              `- **Outstanding Arrears:** NGN ${Number(fx.outstanding_arrears || 0).toLocaleString()} across **${fx.debtor_count ?? 0}** student(s)\n\n` +
                              `${copilotRes.executive_report || ''}${debtorTable}`
                    });
                } else {
                    const auditBody = copilotRes.insights?.summary || copilotRes.insights?.report || JSON.stringify(copilotRes.insights || copilotRes, null, 2);
                    messages.push({
                        id: `msg_a_${Date.now()}`,
                        sender: 'assistant',
                        time: 'Just now',
                        text: `### Executive School Audit\n\n${auditBody}`
                    });
                }

                stagedRawFile = null;
                stagedFilePayload = null;
                stagedFileName = '';
                await loadMeta();
                return;
            }

            // Standard workspace configuration dry-run planner
            const priorMessages = messages.slice(0, -1);
            const history = priorMessages
                .slice(-8)
                .filter((m) => m && m.text && !m.isError)
                .map((m) => ({
                    role: m.sender === 'user' ? 'user' : 'model',
                    text: m.text
                }));

            const bodyPayload = {
                prompt: text,
                operator_id: operator?.id,
                history,
                ...(stagedFilePayload ? { file_data: stagedFilePayload, file_payload: stagedFilePayload } : {})
            };

            const res = await fetch('/api/v1/ai/configure/plan', {
                method: 'POST',
                headers: headers(),
                body: JSON.stringify(bodyPayload)
            });

            clearInterval(thinkingTimer);
            const data = await res.json();

            if (!res.ok) {
                if (data.error && data.error.includes('quota exhausted')) {
                    showPurchaseModal({ tenant, operator });
                }
                throw new Error(data.error || 'Failed to generate configuration plan');
            }

            activePlan = data.plan || data;
            if (activePlan && !activePlan.id && activePlan.run_id) {
                activePlan.id = activePlan.run_id;
            }

            const remainingTokens = data.tokens_remaining ?? activePlan?.tokens_remaining;
            const consumedTokens = data.tokens_consumed ?? activePlan?.tokens_consumed;
            if (remainingTokens !== undefined && remainingTokens !== null) {
                if (!tokenBalance) tokenBalance = {};
                tokenBalance.remaining = Number(remainingTokens);
                window.dispatchEvent(new CustomEvent('lobey:tokens-updated', { detail: { remaining: tokenBalance.remaining } }));
            }
            if (consumedTokens) {
                try {
                    if (typeof toast?.info === 'function') {
                        toast.info('AI Tokens Consumed', `Used ${consumedTokens} token(s) \u00b7 ${tokenBalance?.remaining?.toLocaleString() ?? 0} remaining`, { duration: 3500 });
                    } else if (typeof toast === 'function') {
                        toast(`Used ${consumedTokens} AI token(s) \u00b7 ${tokenBalance?.remaining?.toLocaleString() ?? 0} remaining`);
                    }
                } catch {}
            }

            selectedIndices = new Set(
                (activePlan.actions || [])
                    .filter((a) => a.allowed)
                    .map((a) => a.index)
            );

            const actionsCount = (activePlan.actions || []).length;
            const allowedCount = (activePlan.actions || []).filter((a) => a.allowed).length;
            let explanation = activePlan.response_text || activePlan.summary || `I have formulated a verified dry-run plan with **${actionsCount} proposed action(s)** for ${schoolName}.`;
            if (allowedCount < actionsCount) {
                explanation += `\n\n*Note: ${actionsCount - allowedCount} action(s) require higher administrative privileges and are safely gated.*`;
            }

            messages.push({
                id: `msg_a_${Date.now()}`,
                sender: 'assistant',
                time: 'Just now',
                text: explanation,
                hasPlan: actionsCount > 0,
                plan: activePlan
            });

            stagedRawFile = null;
            stagedFilePayload = null;
            stagedFileName = '';
        } catch (err) {
            clearInterval(thinkingTimer);
            if (err.status === 402 || (err.message && err.message.includes('AI tokens'))) {
                showPurchaseModal({
                    tenant,
                    operator,
                    currentBalance: err.details?.tokens_remaining ?? (tokenBalance?.remaining ?? 0),
                    onPurchased: async () => {
                        await loadMeta();
                        draw();
                    }
                });
            }
            messages.push({
                id: `msg_err_${Date.now()}`,
                sender: 'assistant',
                time: 'Just now',
                text: `I encountered an issue: **${escapeHtml(err.message)}**.\n\nPlease refine your prompt or inspect system connectivity.`,
                isError: true
            });
        } finally {
            isThinking = false;
            persistActiveSession();
            draw();
        }
    }

    async function handleApplyPlan(btn) {
        if (!activePlan || isApplying) return;
        const toExecute = Array.from(selectedIndices);
        if (toExecute.length === 0) {
            toast.warning('No Actions Selected', 'Please select at least one authorized change to apply.');
            return;
        }

        isApplying = true;
        setButtonLoading(btn, true);

        const savedPlan = activePlan;
        const savedIndices = new Set(selectedIndices);
        const optimisticId = `msg_opt_apply_${Date.now()}`;

        messages.push({
            id: optimisticId,
            sender: 'assistant',
            time: 'Just now',
            text: `Applying **${toExecute.length} change(s)** to your workspace...\n\nYour configuration is being committed.`,
            isOptimistic: true
        });
        activePlan = null;
        selectedIndices.clear();
        draw();

        const threadEl = container.querySelector('#ai-chat-thread');
        if (threadEl) threadEl.scrollTop = threadEl.scrollHeight;

        try {
            const runIdentifier = savedPlan.id || savedPlan.run_id;
            const res = await fetch('/api/v1/ai/configure/apply', {
                method: 'POST',
                headers: headers(),
                body: JSON.stringify({
                    run_id: runIdentifier,
                    plan_id: runIdentifier,
                    selected_indices: toExecute,
                    selected_action_indices: toExecute,
                    operator_id: operator?.id
                })
            });

            const result = await res.json();
            if (!res.ok) throw new Error(result.error || 'Failed to apply configuration');

            const appliedCount = result.executed_count ?? result.applied_count ?? (Array.isArray(result.results) ? result.results.length : 0);
            toast.success('Configuration Applied', `Executed ${appliedCount} change(s). Rollback snapshot logged.`);

            const optIdx = messages.findIndex((m) => m.id === optimisticId);
            if (optIdx !== -1) {
                messages[optIdx] = {
                    id: `msg_success_${Date.now()}`,
                    sender: 'assistant',
                    time: 'Just now',
                    text: `Successfully executed **${appliedCount} change(s)** to your workspace.\n\nAll academic weights, curriculum structures, and tenant settings are live. A cryptographic rollback snapshot has been created in case you need to undo.`,
                    runId: result.run_id
                };
            }

            persistActiveSession();
            await refreshWorkspaceAfterChange();
            await loadMeta();
        } catch (err) {
            toast.error('Execution Failed', err.message);

            activePlan = savedPlan;
            selectedIndices = savedIndices;
            const optIdx = messages.findIndex((m) => m.id === optimisticId);
            if (optIdx !== -1) {
                messages[optIdx] = {
                    id: `msg_apply_err_${Date.now()}`,
                    sender: 'assistant',
                    time: 'Just now',
                    text: `Execution failed: **${escapeHtml(err.message)}**\n\nYour plan has been restored \u2014 you can retry or modify it.`,
                    isError: true
                };
            }
        } finally {
            isApplying = false;
            setButtonLoading(btn, false);
            persistActiveSession();
            draw();
        }
    }

    function resetThread() {
        const newSession = createNewSession();
        enterSession(newSession.id);
    }

    if (container.__aiEscHandler) {
        window.removeEventListener('keydown', container.__aiEscHandler);
    }
    const handleEscKey = (e) => {
        if (!container.isConnected) {
            window.removeEventListener('keydown', handleEscKey);
            return;
        }
        if (e.key === 'Escape' && isDetached) {
            isDetached = false;
            draw();
        }
    };
    container.__aiEscHandler = handleEscKey;
    window.addEventListener('keydown', handleEscKey);

    function draw() {
        const isAiConfigured = Boolean(aiStatus?.configured);
        let providerShortTitle = 'Local Rules';
        let providerTooltip = 'Local Rules Engine \u00b7 0ms latency';
        if (isAiConfigured) {
            const rawModel = String(aiStatus.model || '').toLowerCase();
            const rawProvider = String(aiStatus.provider || 'Gemini').toUpperCase();
            if (rawModel.includes('flash')) {
                providerShortTitle = 'Gemini Flash';
            } else if (rawModel.includes('pro')) {
                providerShortTitle = 'Gemini Pro';
            } else if (aiStatus.model) {
                providerShortTitle = String(aiStatus.model);
            } else {
                providerShortTitle = 'Gemini AI';
            }
            providerTooltip = `${rawProvider} \u00b7 ${aiStatus.model || 'Flash'} \u00b7 Autonomous reasoning active`;
        }

        const remainingTokens = tokenBalance?.remaining ?? 0;
        const isUnlimited = Boolean(tokenBalance?.is_unlimited);

        const appliedCount = recentRuns.filter((r) => r.status === 'applied' && !r.rolled_back_at).length;
        const rolledBackCount = recentRuns.filter((r) => r.status === 'rolled_back' || Boolean(r.rolled_back_at)).length;

        const filteredRuns = recentRuns.filter((r) => {
            if (historyFilter === 'applied') return r.status === 'applied' && !r.rolled_back_at;
            if (historyFilter === 'rolled_back') return r.status === 'rolled_back' || Boolean(r.rolled_back_at);
            return true;
        });

        const cockpitHtml = `
            <div class="lobey-ai-cockpit gemini-cockpit ${isCollapsed ? 'is-collapsed' : ''} ${isDetached ? 'is-detached' : ''}">
                <!-- Minimalist Header -->
                <div class="gemini-header lobey-ai-header">
                    <div class="gemini-header-left lobey-ai-header-left">
                        <div class="gemini-brand lobey-ai-brand cursor-pointer ai-header-brand-click" ${isCollapsed ? 'data-tooltip="Click to expand" aria-label="Click to expand"' : ''}>
                            <div class="lobey-ai-brand-badge gemini-sparkle-badge">
                                ${renderIcon('sparkles', { size: 14 })}
                            </div>
                            <div class="gemini-title-wrap">
                                <div class="d-flex align-items-center gap-2">
                                    <span class="gemini-brand-name">Lobey AI Copilot</span>
                                    <span class="gemini-model-pill lobey-ai-status-pill is-active font-mono-subtle" data-tooltip="${escapeHtml(providerTooltip)}" data-tooltip-pos="bottom">
                                        <span class="lobey-ai-pulse-dot me-1" style="width:5px; height:5px; background:#10B981; border-radius:50%; display:inline-block;"></span>
                                        <span>${escapeHtml(providerShortTitle)}</span>
                                    </span>
                                </div>
                                <div class="gemini-subtitle lobey-ai-subtitle" data-tooltip="${escapeHtml(schoolName)} \u00b7 ${escapeHtml(activeSession)} (${escapeHtml(activeTerm)})" data-tooltip-pos="bottom">
                                    <span class="lobey-ai-subtitle-school">${escapeHtml(schoolName)}</span>
                                    <span class="opacity-40">\u00b7</span>
                                    <span class="lobey-ai-subtitle-term">${escapeHtml(activeSession)} (${escapeHtml(activeTerm)})</span>
                                </div>
                            </div>
                        </div>
                    </div>

                    <div class="text-subtle-ink font-mono-subtle small cursor-pointer ai-header-brand-click ai-header-brand-click-hint ${isCollapsed ? 'd-inline' : 'd-none'}">
                        <i class="fa-solid fa-circle-info me-1 text-info opacity-75"></i>Copilot docked \u00b7 Click to expand
                    </div>

                    <div class="gemini-header-center lobey-ai-header-center ${isCollapsed ? 'd-none' : ''}">
                        <nav class="gemini-views-pill lobey-ai-tabs-nav" role="tablist" aria-label="Gemini views">
                            <button type="button" class="gemini-view-tab lobey-ai-tab-btn ${activeView === 'chat' ? 'is-active' : ''}" data-view="chat" role="tab" aria-selected="${activeView === 'chat'}" data-tooltip="Interactive Chat&#10;Natural language chat and configurations" data-tooltip-pos="bottom" aria-label="Current Chat Conversation">
                                <i class="fa-regular fa-message"></i>
                                <span>Chat</span>
                            </button>
                            <button type="button" class="gemini-view-tab lobey-ai-tab-btn ${activeView === 'chats' ? 'is-active' : ''}" data-view="chats" role="tab" aria-selected="${activeView === 'chats'}" data-tooltip="Saved Chat Threads&#10;${chatSessions.length} available conversations" data-tooltip-pos="bottom" aria-label="View and Enter Past Chats">
                                <i class="fa-solid fa-clock-rotate-left"></i>
                                <span>Past Chats</span>
                                <span class="gemini-view-count lobey-ai-tab-badge">${chatSessions.length}</span>
                            </button>
                            <button type="button" class="gemini-view-tab lobey-ai-tab-btn ${activeView === 'history' ? 'is-active' : ''}" data-view="history" role="tab" aria-selected="${activeView === 'history'}" data-tooltip="Audit Log &amp; History&#10;${recentRuns.length} cryptographic records" data-tooltip-pos="bottom" aria-label="Audit Log of Configuration Runs">
                                <i class="fa-solid fa-shield-halved"></i>
                                <span>Audit Log</span>
                                <span class="gemini-view-count lobey-ai-tab-badge">${recentRuns.length}</span>
                            </button>
                        </nav>
                    </div>

                    <div class="gemini-header-right lobey-ai-header-right">
                        <button type="button" id="ai-new-chat-btn" class="gemini-icon-btn lobey-ai-btn-icon ${isCollapsed ? 'd-none' : ''}" data-tooltip="Start New Chat" data-tooltip-pos="bottom" aria-label="Start New Chat">
                            <i class="fa-solid fa-plus"></i>
                        </button>

                        <button type="button" id="ai-token-balance-btn" class="gemini-token-chip lobey-ai-token-chip ${isCollapsed ? 'd-none' : ''}" data-tooltip="AI Tokens Balance \u2014 Click to recharge" data-tooltip-pos="bottom" aria-label="AI Tokens Balance \u2014 Click to recharge">
                            <i class="fa-solid fa-bolt-lightning text-warning"></i>
                            <span>${isUnlimited ? 'Unlimited' : `${remainingTokens.toLocaleString()} tokens`}</span>
                        </button>

                        <button type="button" id="ai-header-more-btn" class="gemini-icon-btn lobey-ai-btn-icon ${isCollapsed ? 'd-none' : ''}" data-tooltip="More Options" data-tooltip-pos="bottom" aria-label="More Options" aria-haspopup="menu" aria-expanded="false">
                            <i class="fa-solid fa-ellipsis-vertical"></i>
                        </button>

                        <button type="button" id="ai-toggle-collapse-btn" class="gemini-icon-btn lobey-ai-btn-icon" data-tooltip="${isCollapsed ? 'Expand Copilot' : 'Collapse Copilot'}" data-tooltip-pos="bottom" aria-label="${isCollapsed ? 'Expand Copilot' : 'Collapse Copilot'}">
                            <i class="fa-solid ${isCollapsed ? 'fa-chevron-down' : 'fa-chevron-up'}"></i>
                        </button>
                    </div>
                </div>

                ${activeView === 'chat' ? `
                <div class="gemini-chat-thread lobey-ai-chat-thread" id="ai-chat-thread">
                    ${messages.length <= 1 ? `
                        <div class="gemini-hero-box lobey-ai-hero-box p-3 mb-2 bg-surface-2 rounded-3 border border-secondary border-opacity-25">
                            <div class="d-flex align-items-center justify-content-between gap-2 mb-2">
                                <div class="d-flex align-items-center gap-2">
                                    <span class="text-white fw-semibold small">What would you like to configure today?</span>
                                    <span class="badge bg-secondary bg-opacity-25 text-muted font-mono-subtle" style="font-size:0.65rem;">Copilot Ready</span>
                                </div>
                                <span class="text-subtle-ink font-mono-subtle" style="font-size:0.68rem;">NERDC / WAEC Compliant</span>
                            </div>
                            <p class="text-subtle-ink small mb-0" style="font-size:0.78rem; line-height:1.5;">
                                Attach a <strong>.sql</strong>, <strong>.xlsx</strong>, <strong>.csv</strong>, or <strong>.json</strong> file for autonomous school onboarding, request bursary &amp; student report cards, or describe workspace configuration adjustments in plain English.
                            </p>
                        </div>
                    ` : ''}

                    ${messages.map((msg) => {
                        const isUser = msg.sender === 'user';
                        const cleanText = isUser ? msg.text : (msg.text || '').replace(/\s+([.,!?;:])/g, '$1');
                        return `
                            <div class="gemini-msg ${isUser ? 'gemini-msg--user' : 'gemini-msg--assistant'} lobey-ai-msg ${isUser ? 'lobey-ai-msg--user' : 'lobey-ai-msg--assistant'} ${msg.isOptimistic ? 'is-optimistic' : ''}">
                                ${isUser ? `
                                    <div class="d-flex align-items-center justify-content-end gap-2 mb-1 font-mono-subtle text-subtle-ink" style="font-size:0.7rem;">
                                        <span class="text-white fw-medium">${escapeHtml(operator?.name?.split(' ')[0] || 'Admin')}</span>
                                        <span>\u00b7</span>
                                        <span>${escapeHtml(msg.time || 'Just now')}</span>
                                    </div>
                                ` : `
                                    <div class="d-flex align-items-center justify-content-start gap-2 mb-1 font-mono-subtle text-subtle-ink" style="font-size:0.7rem;">
                                        <i class="fa-solid fa-sparkles text-info" style="font-size:0.65rem;"></i>
                                        <span class="text-white fw-medium">Lobey Copilot</span>
                                        <span>\u00b7</span>
                                        <span>${escapeHtml(msg.time || 'Just now')}</span>
                                    </div>
                                `}

                                <div class="${isUser ? 'gemini-user-bubble lobey-ai-bubble' : 'gemini-assistant-body lobey-ai-bubble'}">
                                    ${isUser ? `
                                        <div class="gemini-user-text">${escapeHtml(cleanText)}</div>
                                    ` : `
                                        <div class="gemini-prose">${formatMarkdown(cleanText)}</div>

                                        ${(msg.reportCardHtml || msg.reportCardPrintUrl) ? `
                                            <div class="mt-3 pt-2 border-top border-secondary border-opacity-10 d-flex align-items-center gap-2">
                                                <button type="button" class="btn btn-primary-minimal btn-sm py-1 px-3 ai-open-report-card-btn d-inline-flex align-items-center gap-2" data-msg-id="${msg.id}" style="font-size:0.78rem;">
                                                    <i class="fa-solid fa-print"></i>
                                                    <span>Open &amp; Print A4 Report Card</span>
                                                </button>
                                            </div>
                                        ` : ''}

                                        <div class="gemini-msg-actions pt-2 d-flex align-items-center gap-2">
                                            <button type="button" class="gemini-icon-btn ai-copy-msg-btn lobey-ai-btn-icon lobey-ai-copy-btn" data-msg-id="${msg.id}" data-tooltip="Copy response" aria-label="Copy response">
                                                <i class="fa-regular fa-copy"></i>
                                            </button>
                                            ${msg.runId ? `
                                                <button type="button" class="gemini-icon-btn ai-msg-undo-btn lobey-ai-btn-icon lobey-ai-btn-icon--warning" data-run-id="${escapeHtml(msg.runId)}" data-tooltip="Undo Run #${escapeHtml(msg.runId.slice(0, 8))}" aria-label="Undo">
                                                    <i class="fa-solid fa-rotate-left"></i>
                                                </button>
                                            ` : ''}
                                        </div>
                                    `}

                                    ${msg.showQuickGrid ? `
                                        <div class="gemini-cards-section mt-4">
                                            <div class="gemini-cards-title">Suggested Prompts</div>
                                            <div class="gemini-cards-grid lobey-ai-prompt-grid">
                                                ${QUICK_PROMPTS.slice(0, 4).map((qp) => `
                                                    <button type="button" class="gemini-card lobey-ai-prompt-card ai-quick-card" data-prompt-id="${qp.id}" data-tooltip="${escapeHtml(qp.prompt)}" data-tooltip-pos="top" aria-label="${escapeHtml(qp.label)}">
                                                        <div class="gemini-card-header lobey-ai-prompt-card-header">
                                                            <div class="gemini-card-icon">${renderIcon(qp.icon, { size: 16 })}</div>
                                                            <span class="gemini-card-title">${escapeHtml(qp.label)}</span>
                                                        </div>
                                                        <div class="gemini-card-desc lobey-ai-prompt-card-desc">${escapeHtml(qp.prompt)}</div>
                                                    </button>
                                                `).join('')}
                                            </div>
                                        </div>
                                    ` : ''}

                                    ${msg.hasPlan && msg.plan && Array.isArray(msg.plan.actions) && msg.plan.actions.length > 0 ? `
                                        <div class="lobey-ai-diff-card">
                                            <div class="lobey-ai-diff-header">
                                                <span class="small fw-semibold text-white d-flex align-items-center gap-2">
                                                    <i class="fa-solid fa-code-compare text-info"></i>
                                                    <span>Verified Dry-Run Plan</span>
                                                </span>
                                                <div class="d-flex align-items-center gap-2">
                                                    <span class="lobey-pill text-info font-mono-subtle" style="font-size:0.68rem;">
                                                        ${(msg.plan.actions || []).length} Proposed Change(s)
                                                    </span>
                                                    <button type="button" id="ai-toggle-all-btn" class="lobey-ai-btn-icon lobey-ai-btn-icon--sm" data-tooltip="Toggle all actions" aria-label="Toggle all actions">
                                                        <i class="fa-solid fa-check-double"></i>
                                                    </button>
                                                </div>
                                            </div>

                                            <div class="lobey-ai-diff-list">
                                                ${(msg.plan.actions || []).map((act) => {
                                                    const isChecked = selectedIndices.has(act.index);
                                                    return `
                                                        <div class="lobey-ai-diff-action-item">
                                                            <div class="d-flex justify-content-between align-items-start gap-2 mb-1">
                                                                <label class="d-flex align-items-center gap-2 m-0 cursor-pointer text-white fw-medium small">
                                                                    <input type="checkbox" class="form-check-input ai-act-cb m-0" data-act-idx="${act.index}" ${isChecked ? 'checked' : ''} ${act.allowed ? '' : 'disabled'} />
                                                                    <span>${escapeHtml(act.title)}</span>
                                                                </label>
                                                                <span class="lobey-pill ${act.allowed ? 'text-success' : 'text-danger'}" style="font-size:0.65rem;">
                                                                    ${act.allowed ? 'Authorized' : 'Permission Required'}
                                                                </span>
                                                            </div>
                                                            <div class="lobey-ai-split-diff">
                                                                <div class="lobey-ai-diff-col lobey-ai-diff-col--before">
                                                                    <span class="opacity-75">BEFORE:</span> ${escapeHtml(act.before || 'None (Initial Setup)')}
                                                                </div>
                                                                <div class="lobey-ai-diff-col lobey-ai-diff-col--after">
                                                                    <span class="opacity-75">AFTER:</span> ${escapeHtml(act.after || 'None')}
                                                                </div>
                                                            </div>
                                                        </div>
                                                    `;
                                                }).join('')}
                                            </div>

                                            <div class="lobey-ai-diff-footer">
                                                <button type="button" class="lobey-ai-btn-icon lobey-ai-btn-icon--sm ai-dismiss-plan-btn" data-tooltip="Dismiss verified plan" data-tooltip-variant="danger" data-tooltip-pos="top" aria-label="Dismiss plan">
                                                    <i class="fa-solid fa-xmark"></i>
                                                </button>
                                                <button type="button" class="btn btn-primary-minimal btn-sm py-1 px-3 ai-execute-plan-btn d-inline-flex align-items-center gap-2" data-tooltip="Apply ${selectedIndices.size} verified configuration action(s)" data-tooltip-variant="success" data-tooltip-pos="top" style="font-size:0.78rem;" ${selectedIndices.size === 0 ? 'disabled' : ''}>
                                                    <i class="fa-solid fa-bolt"></i>
                                                    <span>Approve &amp; Execute (${selectedIndices.size})</span>
                                                </button>
                                            </div>
                                        </div>
                                    ` : ''}

                                    ${msg.runId ? `
                                        <div class="mt-3 pt-2 border-top border-secondary border-opacity-10 d-flex justify-content-between align-items-center">
                                            <span class="text-subtle-ink font-mono-subtle" style="font-size:0.7rem;">Run #${escapeHtml(msg.runId.slice(0, 8))}</span>
                                            <button type="button" class="lobey-ai-btn-icon lobey-ai-btn-icon--sm lobey-ai-btn-icon--warning ai-msg-undo-btn" data-run-id="${escapeHtml(msg.runId)}" data-tooltip="Undo / Rollback Run #${escapeHtml(msg.runId.slice(0, 8))}" data-tooltip-variant="warning" data-tooltip-pos="top" aria-label="Undo Run #${escapeHtml(msg.runId.slice(0, 8))}">
                                                <i class="fa-solid fa-rotate-left"></i>
                                            </button>
                                        </div>
                                    ` : ''}
                                </div>
                            </div>
                        `;
                    }).join('')}

                    ${isThinking ? `
                        <div class="gemini-msg gemini-msg--assistant lobey-ai-msg lobey-ai-msg--assistant">
                            <div class="d-flex align-items-center justify-content-start gap-2 mb-1 font-mono-subtle text-subtle-ink" style="font-size:0.7rem;">
                                <i class="fa-solid fa-sparkles text-info" style="font-size:0.65rem;"></i>
                                <span class="text-white fw-medium">Lobey Copilot</span>
                                <span>\u00b7</span>
                                <span>Analyzing</span>
                            </div>
                            <div class="gemini-assistant-body lobey-ai-bubble">
                                <div class="gemini-thinking-wrap">
                                    <div class="gemini-thinking-shimmer">
                                        <i class="fa-solid fa-circle-notch fa-spin me-2" style="font-size:0.8rem;"></i>
                                        <span>Synthesizing plan...</span>
                                    </div>
                                    <div class="gemini-thinking-step text-subtle-ink font-mono-subtle" id="ai-thinking-step-text">
                                        ${escapeHtml(REASONING_STEPS[thinkingStepIdx]?.text || 'Inspecting curriculum weights & grading matrices...')}
                                    </div>
                                </div>
                            </div>
                        </div>
                    ` : ''}
                </div>

                ${stagedFileName ? `
                    <div class="lobey-ai-staging-bar">
                        <span class="d-inline-flex align-items-center gap-2 font-mono-subtle">
                            <i class="fa-solid fa-file-lines text-info"></i>
                            <span>Staged file:</span>
                            <strong class="text-white">${escapeHtml(stagedFileName)}</strong>
                        </span>
                        <button type="button" id="ai-remove-file" class="lobey-ai-btn-icon lobey-ai-btn-icon--sm lobey-ai-btn-icon--danger" data-tooltip="Remove staged file" aria-label="Remove staged file">
                            <i class="fa-solid fa-xmark"></i>
                        </button>
                    </div>
                ` : ''}

                <div class="gemini-composer-wrap lobey-ai-composer">
                    <form id="ai-composer-form" class="gemini-capsule lobey-ai-input-wrap">
                        <label for="ai-file-upload-input" class="gemini-capsule-btn lobey-ai-btn-icon" data-tooltip="Attach file (CSV, JSON, SQL, Excel)" aria-label="Attach file" style="cursor:pointer; margin:0;">
                            <i class="fa-solid fa-plus"></i>
                            <input type="file" id="ai-file-upload-input" accept=".csv,.tsv,.txt,.json,.ndjson,.sql,.xlsx,.xls" class="d-none" />
                        </label>

                        <textarea id="ai-chat-input" rows="1" class="gemini-textarea lobey-ai-textarea" placeholder="Ask Lobey AI Copilot to onboard files, generate reports, or configure settings..."></textarea>

                        <button type="submit" id="ai-chat-submit" class="gemini-send-btn lobey-ai-send-btn" data-tooltip="Send message" data-tooltip-pos="left" aria-label="Send message">
                            <i class="fa-solid fa-arrow-up" style="font-size: 0.85rem;"></i>
                        </button>
                    </form>
                    <div class="gemini-footer-disclaimer">
                        Lobey AI verifies dry-run diffs before applying changes. Institutional audit logs are cryptographically sealed.
                    </div>
                </div>
                ` : activeView === 'chats' ? `
                <div class="lobey-ai-history-panel" id="ai-past-chats-panel">
                    <div class="d-flex align-items-center justify-content-between flex-wrap gap-2 pb-2 border-bottom border-secondary border-opacity-10">
                        <div class="d-flex align-items-center gap-2">
                            <span class="fw-semibold text-white small"><i class="fa-solid fa-clock-rotate-left text-info me-2"></i>Saved Chat Threads</span>
                            <span class="lobey-pill text-info font-mono-subtle" style="font-size:0.68rem;">${chatSessions.length} Available</span>
                        </div>
                        <button type="button" class="lobey-ai-btn-icon lobey-ai-btn-icon--primary ai-new-chat-inline-btn" data-tooltip="Start New Chat" aria-label="Start New Chat">
                            <i class="fa-solid fa-plus"></i>
                        </button>
                    </div>

                    ${chatSessions.length === 0 ? `
                        <div class="text-center py-5 text-subtle-ink my-auto">
                            <div class="mb-2"><i class="fa-solid fa-comments fa-2x opacity-40"></i></div>
                            <div class="small fw-medium text-white mb-1">No past chat threads found</div>
                            <div class="font-mono-subtle" style="font-size:0.75rem;">All your conversations and configuration runs are automatically preserved here.</div>
                        </div>
                    ` : `
                        <div class="d-flex flex-column gap-2">
                            ${chatSessions.map((s) => {
                                const isActive = s.id === activeSessionId;
                                const msgCount = (s.messages || []).length;
                                const dateStr = formatSessionDate(s.updated_at);
                                const lastMsg = (s.messages || []).slice(-1)[0]?.text || 'Empty conversation';
                                const snippet = lastMsg.replace(/[#*`_]/g, '').trim().slice(0, 95) + (lastMsg.length > 95 ? '...' : '');

                                return `
                                    <div class="lobey-ai-session-card ${isActive ? 'is-active' : ''}">
                                        <div class="d-flex justify-content-between align-items-start gap-2 mb-2">
                                            <div class="d-flex align-items-center gap-2 flex-wrap">
                                                <span class="fw-semibold text-white small">${escapeHtml(s.title || 'Conversation')}</span>
                                                ${isActive ? `
                                                    <span class="lobey-pill text-success" style="font-size:0.65rem;">
                                                        <span class="lobey-ai-pulse-dot"></span> Active Now
                                                    </span>
                                                ` : ''}
                                                ${s.runId ? `
                                                    <span class="lobey-pill text-muted-ink font-mono-subtle" style="font-size:0.65rem;">
                                                        Run #${escapeHtml(s.runId.slice(0, 8))}
                                                    </span>
                                                ` : ''}
                                            </div>
                                            <div class="d-flex align-items-center gap-2 text-subtle-ink font-mono-subtle" style="font-size:0.7rem;">
                                                <span>${msgCount} msg${msgCount === 1 ? '' : 's'}</span>
                                                <span>\u00b7</span>
                                                <span>${escapeHtml(dateStr)}</span>
                                            </div>
                                        </div>
                                        <div class="text-subtle-ink small text-truncate mb-3 font-mono-subtle" style="font-size:0.72rem; line-height: 1.4;">
                                            ${escapeHtml(snippet)}
                                        </div>
                                        <div class="d-flex justify-content-between align-items-center pt-1 border-top border-secondary border-opacity-10">
                                            <span class="text-subtle-ink font-mono-subtle" style="font-size:0.7rem;">
                                                ${isActive ? '<span class="text-success fw-medium"><span class="lobey-ai-pulse-dot me-1"></span>Active Thread</span>' : 'Saved Thread'}
                                            </span>
                                            <div class="d-flex align-items-center gap-2">
                                                <button type="button" class="btn btn-primary-minimal btn-sm py-1 px-3 ai-load-session-btn d-inline-flex align-items-center gap-2" data-session-id="${s.id}" style="font-size:0.75rem;">
                                                    <i class="fa-solid ${isActive ? 'fa-comments' : 'fa-arrow-right-to-bracket'}"></i>
                                                    <span>${isActive ? 'Active' : 'Resume'}</span>
                                                </button>
                                                <button type="button" class="lobey-ai-btn-icon lobey-ai-btn-icon--danger ai-delete-session-btn" data-session-id="${s.id}" data-tooltip="Delete conversation" aria-label="Delete conversation">
                                                    <i class="fa-regular fa-trash-can"></i>
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                `;
                            }).join('')}
                        </div>
                    `}
                </div>
                ` : `
                <div class="lobey-ai-history-panel" id="ai-history-panel">
                    <div class="d-flex align-items-center justify-content-between flex-wrap gap-2 pb-2 border-bottom border-secondary border-opacity-10">
                        <div class="d-flex align-items-center gap-2">
                            <span class="fw-semibold text-white small"><i class="fa-solid fa-shield-halved text-info me-2"></i>Cryptographic Execution Log</span>
                            <span class="lobey-pill text-info font-mono-subtle" style="font-size:0.68rem;">${recentRuns.length} Total Runs</span>
                        </div>
                        <div class="d-flex align-items-center gap-2">
                            <button type="button" class="btn btn-sm ${historyFilter === 'all' ? 'btn-primary-minimal' : 'btn-ghost-minimal'} py-1 px-3 ai-hist-filter-btn" data-filter="all" style="font-size:0.72rem;">All (${recentRuns.length})</button>
                            <button type="button" class="btn btn-sm ${historyFilter === 'applied' ? 'btn-primary-minimal' : 'btn-ghost-minimal'} py-1 px-3 ai-hist-filter-btn" data-filter="applied" style="font-size:0.72rem;">Applied (${appliedCount})</button>
                            <button type="button" class="btn btn-sm ${historyFilter === 'rolled_back' ? 'btn-primary-minimal' : 'btn-ghost-minimal'} py-1 px-3 ai-hist-filter-btn" data-filter="rolled_back" style="font-size:0.72rem;">Rolled Back (${rolledBackCount})</button>
                        </div>
                    </div>

                    ${filteredRuns.length === 0 ? `
                        <div class="text-center py-5 text-subtle-ink my-auto">
                            <div class="mb-2"><i class="fa-solid fa-list-check fa-2x opacity-40"></i></div>
                            <div class="small fw-medium text-white mb-1">No execution history found</div>
                            <div class="font-mono-subtle" style="font-size:0.75rem;">Executed AI configuration plans and audit rollbacks will appear here.</div>
                        </div>
                    ` : `
                        <div class="d-flex flex-column gap-2">
                            ${filteredRuns.map((run) => {
                                const isRolledBack = run.status === 'rolled_back' || Boolean(run.rolled_back_at);
                                const isApplied = run.status === 'applied';
                                const isExpanded = expandedRunIds.has(run.id);
                                const actions = Array.isArray(run.applied_actions) && run.applied_actions.length > 0
                                    ? run.applied_actions
                                    : (Array.isArray(run.planned_actions) ? run.planned_actions : []);
                                const promptText = run.prompt_text || run.prompt || 'Autonomous system configuration';

                                return `
                                    <div class="lobey-ai-history-card ${isRolledBack ? 'is-rolled-back' : ''}">
                                        <div class="d-flex justify-content-between align-items-start gap-2 mb-2">
                                            <div class="d-flex align-items-center gap-2 flex-wrap">
                                                <span class="font-mono-subtle text-white fw-bold small">#${escapeHtml(run.id.slice(0, 8))}</span>
                                                <span class="lobey-pill ${isRolledBack ? 'text-subtle-ink' : (isApplied ? 'text-success' : 'text-warning')}" style="font-size:0.65rem;">
                                                    ${isRolledBack ? 'Rolled Back' : (isApplied ? 'Applied' : escapeHtml(run.status || 'Planned'))}
                                                </span>
                                            </div>
                                            <div class="d-flex align-items-center gap-2 text-subtle-ink font-mono-subtle" style="font-size:0.7rem;">
                                                <i class="fa-regular fa-clock"></i>
                                                <span>${escapeHtml(run.created_at || 'Recently')}</span>
                                            </div>
                                        </div>
                                        <div class="small text-white mb-2 font-mono-subtle" style="font-size:0.76rem; line-height: 1.45;">
                                            ${escapeHtml(promptText)}
                                        </div>
                                        <div class="d-flex justify-content-between align-items-center pt-1 border-top border-secondary border-opacity-10">
                                            <div class="d-flex align-items-center gap-2 text-subtle-ink font-mono-subtle" style="font-size:0.7rem;">
                                                <span>${actions.length} action(s)</span>
                                                <span>\u00b7</span>
                                                <span>${escapeHtml(run.model_used || 'gemini')}</span>
                                            </div>
                                            <div class="d-flex align-items-center gap-2">
                                                ${actions.length > 0 ? `
                                                    <button type="button" class="lobey-ai-btn-icon ai-toggle-hist-details" data-run-id="${run.id}" data-tooltip="${isExpanded ? 'Collapse changes breakdown' : 'View before / after changes breakdown'}" aria-label="Toggle changes breakdown">
                                                        <i class="fa-solid ${isExpanded ? 'fa-chevron-up' : 'fa-chevron-down'}"></i>
                                                    </button>
                                                ` : ''}
                                                <button type="button" class="lobey-ai-btn-icon ai-hist-more-menu-btn" data-run-id="${run.id}" data-tooltip="More options" aria-label="More options">
                                                    <i class="fa-solid fa-ellipsis-vertical"></i>
                                                </button>
                                                ${(isApplied && !isRolledBack) ? `
                                                    <button type="button" class="btn btn-warning-minimal btn-sm py-1 px-3 ai-hist-rollback-btn d-inline-flex align-items-center gap-2" data-run-id="${run.id}" style="font-size:0.75rem;">
                                                        <i class="fa-solid fa-rotate-left"></i>
                                                        <span>Undo</span>
                                                    </button>
                                                ` : ''}
                                            </div>
                                        </div>
                                        ${actions.length > 0 ? `
                                            <div class="lobey-ai-hist-details ${isExpanded ? 'is-open' : ''}" id="ai-hist-details-${run.id}">
                                                <div class="pt-2 mt-1">
                                                    ${actions.map((act) => `
                                                        <div class="lobey-ai-history-action-row">
                                                            <div class="text-white fw-medium mb-1">${escapeHtml(act.title || act.name || 'Action')}</div>
                                                            <div class="text-subtle-ink opacity-90"><span class="opacity-60">Before:</span> ${escapeHtml(act.before || 'None')} \u2192 <span class="text-info">After:</span> ${escapeHtml(act.after || 'Configured')}</div>
                                                        </div>
                                                    `).join('')}
                                                </div>
                                            </div>
                                        ` : ''}
                                    </div>
                                `;
                            }).join('')}
                        </div>
                    `}
                </div>
                `}
            </div>
        `;

        try {
            cleanTooltips(container);
        } catch (_) {}

        container.innerHTML = isDetached
            ? `<div class="lobey-ai-portal-backdrop" id="ai-portal-backdrop">${cockpitHtml}</div>`
            : cockpitHtml;

        container.querySelectorAll('.lobey-ai-tab-btn[data-view]').forEach((btn) => {
            btn.addEventListener('click', () => {
                activeView = btn.dataset.view;
                draw();
            });
        });

        container.querySelectorAll('.ai-switch-to-chats-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                activeView = 'chats';
                draw();
            });
        });

        container.querySelectorAll('.ai-load-session-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                const sessionId = btn.dataset.sessionId;
                enterSession(sessionId);
            });
        });

        container.querySelectorAll('.ai-delete-session-btn').forEach((btn) => {
            btn.addEventListener('click', async (e) => {
                e.stopPropagation();
                const sessionId = btn.dataset.sessionId;
                const ok = await confirmDialog({
                    title: 'Delete Chat Session?',
                    message: 'Are you sure you want to permanently delete this AI conversation and its staged drafts?',
                    confirmLabel: 'Delete Chat',
                    variant: 'danger'
                });
                if (ok) deleteSession(sessionId);
            });
        });

        container.querySelectorAll('#ai-new-chat-btn, .ai-new-chat-inline-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                const session = createNewSession();
                enterSession(session.id);
            });
        });

        const handleTokenTopUp = () => {
            showPurchaseModal({
                tenant,
                operator,
                currentBalance: remainingTokens,
                onPurchased: async () => {
                    await loadMeta();
                    draw();
                }
            });
        };
        container.querySelector('#ai-token-balance-btn')?.addEventListener('click', handleTokenTopUp);

        const toggleCollapse = () => {
            isCollapsed = !isCollapsed;
            const cockpit = container.querySelector('.lobey-ai-cockpit');
            const collapseBtn = container.querySelector('#ai-toggle-collapse-btn');
            const dockedHint = container.querySelector('.ai-header-brand-click-hint');
            const newChatBtn = container.querySelector('#ai-new-chat-btn');
            const tokenBtn = container.querySelector('#ai-token-balance-btn');
            const centerNav = container.querySelector('.lobey-ai-header-center');
            const moreBtn = container.querySelector('#ai-header-more-btn');

            if (cockpit) {
                cockpit.classList.toggle('is-collapsed', isCollapsed);
            }
            if (collapseBtn) {
                collapseBtn.setAttribute('data-tooltip', isCollapsed ? 'Expand Copilot' : 'Collapse Copilot');
                collapseBtn.setAttribute('aria-label', isCollapsed ? 'Expand Copilot' : 'Collapse Copilot');
                collapseBtn.innerHTML = `<i class="fa-solid ${isCollapsed ? 'fa-chevron-down' : 'fa-chevron-up'}"></i>`;
            }
            if (dockedHint) dockedHint.classList.toggle('d-none', !isCollapsed);
            if (newChatBtn) newChatBtn.classList.toggle('d-none', isCollapsed);
            if (tokenBtn) tokenBtn.classList.toggle('d-none', isCollapsed);
            if (centerNav) centerNav.classList.toggle('d-none', isCollapsed);
            if (moreBtn) moreBtn.classList.toggle('d-none', isCollapsed);
        };
        container.querySelector('#ai-toggle-collapse-btn')?.addEventListener('click', toggleCollapse);
        container.querySelectorAll('.ai-header-brand-click').forEach((el) => {
            el.addEventListener('click', () => {
                if (isCollapsed) toggleCollapse();
            });
        });

        container.querySelector('#ai-header-more-btn')?.addEventListener('click', (e) => {
            openMenu({
                trigger: e.currentTarget,
                align: 'right',
                width: 250,
                items: [
                    {
                        label: isDetached ? 'Dock to Page (Esc)' : 'Detach Floating Window',
                        icon: isDetached ? 'compress' : 'up-right-and-down-left-from-center',
                        onSelect: () => {
                            isDetached = !isDetached;
                            if (isDetached) isCollapsed = false;
                            draw();
                        }
                    },
                    {
                        label: 'Reset Thread / Clear Chat',
                        icon: 'arrow-rotate-right',
                        onSelect: () => {
                            const newSess = createNewSession();
                            enterSession(newSess.id);
                        }
                    },
                    { type: 'divider' },
                    {
                        label: `Recharge Tokens (${isUnlimited ? 'Unlimited' : `${remainingTokens.toLocaleString()} left`})`,
                        icon: 'bolt',
                        onSelect: () => handleTokenTopUp()
                    },
                    {
                        label: `Saved Chat Threads (${chatSessions.length})`,
                        icon: 'clock-rotate-left',
                        onSelect: () => {
                            activeView = 'chats';
                            draw();
                        }
                    },
                    {
                        label: `Audit History Log (${recentRuns.length})`,
                        icon: 'list-check',
                        onSelect: () => {
                            activeView = 'history';
                            draw();
                        }
                    }
                ]
            });
        });

        const backdrop = container.querySelector('#ai-portal-backdrop');
        if (backdrop) {
            backdrop.addEventListener('click', (e) => {
                if (e.target === backdrop) {
                    isDetached = false;
                    draw();
                }
            });
        }

        container.querySelectorAll('.ai-hist-filter-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                historyFilter = btn.dataset.filter;
                draw();
            });
        });

        container.querySelectorAll('.ai-toggle-hist-details').forEach((btn) => {
            btn.addEventListener('click', () => {
                const runId = btn.dataset.runId;
                const detailsEl = container.querySelector(`#ai-hist-details-${runId}`);
                const icon = btn.querySelector('i');
                const willExpand = !expandedRunIds.has(runId);
                if (willExpand) {
                    expandedRunIds.add(runId);
                } else {
                    expandedRunIds.delete(runId);
                }
                if (detailsEl) {
                    detailsEl.classList.toggle('is-open', willExpand);
                }
                btn.classList.toggle('is-expanded', willExpand);
                btn.setAttribute('aria-expanded', String(willExpand));
                if (icon) {
                    icon.classList.toggle('fa-chevron-up', willExpand);
                    icon.classList.toggle('fa-chevron-down', !willExpand);
                }
                btn.setAttribute('data-tooltip', willExpand ? 'Collapse changes breakdown' : 'View before / after changes breakdown');
            });
        });

        const executeRollback = async (runId, triggerBtn = null) => {
            if (triggerBtn) setButtonLoading(triggerBtn, true);

            const run = recentRuns.find((r) => r.id === runId);
            const origStatus = run?.status;
            const origRolledBackAt = run?.rolled_back_at;
            const optimisticId = `msg_opt_undo_${Date.now()}`;

            if (run) {
                run.status = 'rolled_back';
                run.rolled_back_at = new Date().toISOString();
            }
            messages.push({
                id: optimisticId,
                sender: 'assistant',
                time: 'Just now',
                text: `Rolling back run **#${runId.slice(0, 8)}**...`,
                isOptimistic: true
            });
            draw();

            try {
                const res = await fetch('/api/v1/ai/configure/rollback', {
                    method: 'POST',
                    headers: headers(),
                    body: JSON.stringify({ run_id: runId })
                });
                const result = await res.json();
                if (!res.ok) throw new Error(result.error || 'Rollback failed');
                toast.success('Run Rolled Back', `Reverted ${result.rolled_back_count} change(s).`);

                const optIdx = messages.findIndex((m) => m.id === optimisticId);
                if (optIdx !== -1) {
                    messages[optIdx] = {
                        id: `msg_undo_${Date.now()}`,
                        sender: 'assistant',
                        time: 'Just now',
                        text: `Run **#${runId.slice(0, 8)}** has been successfully rolled back.`
                    };
                }
                persistActiveSession();
                await refreshWorkspaceAfterChange();
                await loadMeta();
            } catch (err) {
                toast.error('Rollback Error', err.message);

                if (run) {
                    run.status = origStatus;
                    if (origRolledBackAt === undefined) {
                        delete run.rolled_back_at;
                    } else {
                        run.rolled_back_at = origRolledBackAt;
                    }
                }
                const optIdx = messages.findIndex((m) => m.id === optimisticId);
                if (optIdx !== -1) {
                    messages[optIdx] = {
                        id: `msg_undo_err_${Date.now()}`,
                        sender: 'assistant',
                        time: 'Just now',
                        text: `Rollback failed for run **#${runId.slice(0, 8)}**: **${escapeHtml(err.message)}**`,
                        isError: true
                    };
                }
            } finally {
                if (triggerBtn) setButtonLoading(triggerBtn, false);
                draw();
            }
        };

        container.querySelectorAll('.ai-hist-more-menu-btn').forEach((btn) => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const runId = btn.dataset.runId;
                const run = recentRuns.find((r) => r.id === runId);
                const promptText = run?.prompt_text || run?.prompt || '';
                const isRolledBack = run?.status === 'rolled_back' || Boolean(run?.rolled_back_at);
                const isApplied = run?.status === 'applied';

                openMenu({
                    trigger: e.currentTarget,
                    align: 'right',
                    width: 230,
                    items: [
                        {
                            label: 'Enter & Resume Chat',
                            icon: 'arrow-right-to-bracket',
                            onSelect: () => enterPastRunAsChat(runId)
                        },
                        {
                            label: 'Reuse Prompt in Composer',
                            icon: 'reply',
                            onSelect: () => {
                                activeView = 'chat';
                                draw();
                                setTimeout(() => {
                                    const input = container.querySelector('#ai-chat-input');
                                    if (input && promptText) {
                                        input.value = promptText;
                                        input.focus();
                                        input.style.height = 'auto';
                                        input.style.height = `${Math.min(130, input.scrollHeight)}px`;
                                    }
                                }, 80);
                            }
                        },
                        ...(isApplied && !isRolledBack ? [
                            { type: 'divider' },
                            {
                                label: `Undo Run #${runId.slice(0, 8)}`,
                                icon: 'rotate-left',
                                danger: true,
                                onSelect: () => executeRollback(runId)
                            }
                        ] : [])
                    ]
                });
            });
        });

        container.querySelectorAll('.ai-reuse-prompt-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                const prompt = btn.dataset.prompt;
                activeView = 'chat';
                draw();
                const input = container.querySelector('#ai-chat-input');
                if (input && prompt) {
                    input.value = prompt;
                    input.focus();
                    input.style.height = 'auto';
                    input.style.height = `${Math.min(130, input.scrollHeight)}px`;
                }
            });
        });

        container.querySelectorAll('.ai-hist-rollback-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                executeRollback(btn.dataset.runId, btn);
            });
        });

        const thread = container.querySelector('#ai-chat-thread');
        if (thread) {
            thread.scrollTop = thread.scrollHeight;
        }

        const ta = container.querySelector('#ai-chat-input');
        if (ta) {
            ta.addEventListener('input', () => {
                ta.style.height = 'auto';
                ta.style.height = `${Math.min(130, ta.scrollHeight)}px`;
            });
            ta.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSendPrompt();
                }
            });
        }

        container.querySelector('#ai-composer-form')?.addEventListener('submit', (e) => {
            e.preventDefault();
            handleSendPrompt();
        });

        container.querySelectorAll('.ai-quick-card').forEach((card) => {
            card.addEventListener('click', () => {
                if (card.classList.contains('is-loading')) return;
                card.classList.add('is-loading', 'opacity-50');
                card.style.pointerEvents = 'none';
                const qp = QUICK_PROMPTS.find((p) => p.id === card.dataset.promptId);
                if (qp) handleSendPrompt(qp.prompt);
            });
        });

        container.querySelector('#ai-file-upload-input')?.addEventListener('change', async (e) => {
            const file = e.target.files?.[0];
            if (file) await stageAttachedFile(file);
        });

        container.querySelector('#ai-remove-file')?.addEventListener('click', () => {
            stagedRawFile = null;
            stagedFilePayload = null;
            stagedFileName = '';
            draw();
        });

        container.querySelectorAll('.ai-act-cb').forEach((cb) => {
            cb.addEventListener('change', () => {
                const idx = Number(cb.dataset.actIdx);
                if (cb.checked) selectedIndices.add(idx);
                else selectedIndices.delete(idx);
                const btn = container.querySelector('.ai-execute-plan-btn');
                if (btn) {
                    btn.disabled = selectedIndices.size === 0;
                    btn.innerHTML = `<i class="fa-solid fa-bolt"></i><span>Approve &amp; Execute (${selectedIndices.size})</span>`;
                }
            });
        });

        container.querySelector('#ai-toggle-all-btn')?.addEventListener('click', () => {
            const cbs = container.querySelectorAll('.ai-act-cb:not(:disabled)');
            const allChecked = Array.from(cbs).every((cb) => cb.checked);
            cbs.forEach((cb) => {
                cb.checked = !allChecked;
                const idx = Number(cb.dataset.actIdx);
                if (!allChecked) selectedIndices.add(idx);
                else selectedIndices.delete(idx);
            });
            const btn = container.querySelector('.ai-execute-plan-btn');
            if (btn) {
                btn.disabled = selectedIndices.size === 0;
                btn.innerHTML = `<i class="fa-solid fa-bolt"></i><span>Approve &amp; Execute (${selectedIndices.size})</span>`;
            }
        });

        container.querySelector('.ai-execute-plan-btn')?.addEventListener('click', (e) => {
            handleApplyPlan(e.currentTarget);
        });

        container.querySelector('.ai-dismiss-plan-btn')?.addEventListener('click', () => {
            activePlan = null;
            selectedIndices.clear();
            draw();
        });

        container.querySelector('#ai-reset-thread-btn')?.addEventListener('click', resetThread);

        container.querySelectorAll('.ai-msg-undo-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                executeRollback(btn.dataset.runId, btn);
            });
        });

        container.querySelectorAll('.ai-open-report-card-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                const msg = messages.find((m) => m.id === btn.dataset.msgId);
                if (!msg) return;
                if (msg.reportCardHtml) {
                    const win = window.open('', '_blank');
                    if (win) {
                        win.document.open();
                        win.document.write(msg.reportCardHtml);
                        win.document.close();
                    }
                } else if (msg.reportCardPrintUrl) {
                    window.open(msg.reportCardPrintUrl, '_blank', 'noopener');
                }
            });
        });

        container.querySelectorAll('.ai-copy-msg-btn').forEach((btn) => {
            btn.addEventListener('click', async () => {
                const msgId = btn.dataset.msgId;
                const msg = messages.find((m) => m.id === msgId);
                if (!msg?.text) return;
                let copied = false;
                if (navigator.clipboard && window.isSecureContext) {
                    try {
                        await navigator.clipboard.writeText(msg.text);
                        copied = true;
                    } catch {}
                }
                if (!copied) {
                    try {
                        const ta = document.createElement('textarea');
                        ta.value = msg.text;
                        ta.style.position = 'fixed';
                        ta.style.opacity = '0';
                        document.body.appendChild(ta);
                        ta.focus();
                        ta.select();
                        copied = document.execCommand('copy');
                        ta.remove();
                    } catch {}
                }
                if (copied) {
                    const origHtml = btn.innerHTML;
                    const origTooltip = btn.getAttribute('data-tooltip') || 'Copy response';
                    btn.innerHTML = '<i class="fa-solid fa-check text-success"></i>';
                    btn.setAttribute('data-tooltip', 'Copied to clipboard!');
                    setTimeout(() => {
                        btn.innerHTML = origHtml;
                        btn.setAttribute('data-tooltip', origTooltip);
                    }, 1800);
                } else {
                    toast.warning('Copy Notice', 'Please manually select and copy text from the report.');
                }
            });
        });

        const composer = container.querySelector('.lobey-ai-composer');
        if (composer) {
            composer.addEventListener('dragover', (e) => {
                e.preventDefault();
                composer.classList.add('is-dragover');
            });
            composer.addEventListener('dragleave', (e) => {
                if (!composer.contains(e.relatedTarget)) {
                    composer.classList.remove('is-dragover');
                }
            });
            composer.addEventListener('drop', async (e) => {
                e.preventDefault();
                composer.classList.remove('is-dragover');
                const file = e.dataTransfer?.files?.[0];
                if (file) await stageAttachedFile(file);
            });
        }
    }

    draw();
    await loadMeta();
    draw();
}