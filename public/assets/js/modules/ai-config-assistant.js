/**
 * ============================================================================
 * LOBEY OS — SLEEK CONVERSATIONAL AI CONFIGURATION COCKPIT
 * Features:
 * - Powered by Jakub Antalik's genuine 'thinking-orbs' engine (as in STACK-ED-INFRA)
 * - Clean, sleek glassmorphic cockpit with ambient orbs and dynamic reasoning
 * - Interactive Before → After split diff cards with granular action selection
 * - 1-Click Rollback snapshot history inspection with cryptographically safe undo
 * - Multi-format spreadsheet & schema staging (CSV, TSV, JSON, SQL, XLSX)
 * - Live token balance integration with Paystack recharge drawer
 * ============================================================================
 */

import { cacheTenantBootstrap } from '../db.js';
import { flushSyncQueue } from '../sync.js';
import { escapeHtml, setButtonLoading } from '../ui/components.js';
import { renderIcon } from '../ui/icons.js';
import { toast, confirmDialog } from '../ui/notifications.js';
import { parseUploadedFile, buildFileConfigurationPayload } from './migration-engine.js';
import { getActiveTerminalOperator } from '../terminal-switcher.js';
import { renderThinkingOrb } from '../ui/thinking-orb.js';
import { openSlideOver, openMenu } from '../ui/overlays.js';
import { playTactileCue } from '../ui/audio-tactile.js';
import { showPurchaseModal, getTokenBalance } from './ai-token-manager.js';

const QUICK_PROMPTS = [
    // Institutional Reports, AI Pedagogy & CBT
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
        id: 'fee_schedule',
        group: 'reports',
        category: 'Bursary Ledger',
        icon: 'coins',
        label: 'Tuition & Fee Schedules',
        prompt: 'Review our tuition fee schedule and bursary collections.'
    },

    // Actionable Workspace Configurations
    {
        id: 'weights_waec',
        group: 'configs',
        category: 'Grading Policy',
        icon: 'sliders',
        label: '30/70 CA-Exam + WAEC Scale',
        prompt: 'Switch assessment weights to 30% CA and 70% Exam, and apply the WAEC A1–F9 grading scale.'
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
    { text: 'Analyzing curriculum policy, grading scale & fee structures...', state: 'searching' },
    { text: 'Validating RBAC clearances & 100% total assessment constraint...', state: 'solving' },
    { text: 'Formulating cryptographic Before → After diff snapshot...', state: 'connecting' }
];

function buildAuthHeaders(tenantId, operator) {
    const token = localStorage.getItem(`lobey_jwt_${tenantId}`) || '';
    const sid = operator?.session_id || sessionStorage.getItem(`lobey_sid_${tenantId}_${operator?.id || ''}`) || '';
    return {
        'Content-Type': 'application/json',
        ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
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
            .replace(/`([^`]+)`/g, '<code class="font-mono-subtle px-1.5 py-0.5 rounded bg-black bg-opacity-40 text-info" style="font-size:0.8em;">$1</code>');
    }

    while (i < lines.length) {
        const line = lines[i];
        const trimmed = line.trim();

        // Empty line
        if (!trimmed) {
            i++;
            continue;
        }

        // Horizontal divider
        if (/^---{2,}$/.test(trimmed)) {
            htmlPieces.push('<hr class="border-secondary border-opacity-10 my-3" />');
            i++;
            continue;
        }

        // Headings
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

        // Markdown Table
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

        // Blockquote / Callout
        if (trimmed.startsWith('>')) {
            const bqLines = [];
            while (i < lines.length && lines[i].trim().startsWith('>')) {
                bqLines.push(lines[i].trim().replace(/^>\s*/, ''));
                i++;
            }
            htmlPieces.push(`<div class="lobey-ai-callout">${bqLines.map(formatInline).join('<br/>')}</div>`);
            continue;
        }

        // Bullet list
        if (/^[-*•]\s+/.test(trimmed)) {
            const listItems = [];
            while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
                listItems.push(lines[i].trim().replace(/^[-*•]\s+/, ''));
                i++;
            }
            htmlPieces.push(`<ul class="lobey-ai-list">${listItems.map((item) => `<li>${formatInline(item)}</li>`).join('')}</ul>`);
            continue;
        }

        // Numbered list
        if (/^\d+\.\s+/.test(trimmed)) {
            const listItems = [];
            while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
                listItems.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
                i++;
            }
            htmlPieces.push(`<ol class="lobey-ai-list">${listItems.map((item) => `<li>${formatInline(item)}</li>`).join('')}</ol>`);
            continue;
        }

        // Regular paragraph
        const paraLines = [];
        while (
            i < lines.length &&
            lines[i].trim() &&
            !lines[i].trim().startsWith('|') &&
            !lines[i].trim().startsWith('>') &&
            !lines[i].trim().startsWith('#') &&
            !/^[-*•]\s+/.test(lines[i].trim()) &&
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
    const activeSession = tenant?.active_session || '2026/2027';
    const activeTerm = tenant?.active_term || 'First Term';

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
                text: `Hello! I am your **Lobey AI Workspace Copilot** for **${schoolName}**.\n\nI can configure your academic terms, CA/Exam weight ratios, grading systems, class hierarchies, and tuition fees—or synthesize institutional settings directly from an uploaded file.\n\nHow would you like to configure your workspace today?`,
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
        playTactileCue('pop');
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
        session.messages = messages;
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
        playTactileCue('click');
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

    // Initialize session state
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

    function openHistorySlideOver() {
        playTactileCue('click');
        openSlideOver({
            title: 'Configuration History & Undo',
            subtitle: `${schoolName} · ${recentRuns.length} logged run(s)`,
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
                                            ${actions.length} action(s) · ${escapeHtml(run.created_at || 'Recently')}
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
                        setButtonLoading(btn, true);
                        try {
                            const res = await fetch('/api/v1/ai/configure/rollback', {
                                method: 'POST',
                                headers: headers(),
                                body: JSON.stringify({ run_id: runId })
                            });
                            const result = await res.json();
                            if (!res.ok) throw new Error(result.error || 'Rollback failed');
                            toast.success('Run Rolled Back', `Reverted ${result.rolled_back_count} change(s).`);
                            playTactileCue('success');
                            await refreshWorkspaceAfterChange();
                            close();
                            await loadMeta();
                            draw();
                        } catch (err) {
                            toast.error('Rollback Error', err.message);
                            playTactileCue('warn');
                            setButtonLoading(btn, false);
                        }
                    });
                });
            }
        });
    }

    function openPastChatsSlideOver() {
        playTactileCue('click');
        openSlideOver({
            title: 'Saved Conversations',
            subtitle: `${schoolName} · ${chatSessions.length} conversation(s)`,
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
                                    <div class="d-flex justify-content-between align-items-start gap-2 mb-1.5">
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
                                        <div class="d-flex align-items-center gap-1.5 text-subtle-ink font-mono-subtle" style="font-size:0.7rem;">
                                            <span>${msgCount} msg${msgCount === 1 ? '' : 's'}</span>
                                            <span>·</span>
                                            <span>${escapeHtml(dateStr)}</span>
                                        </div>
                                    </div>
                                    <div class="text-subtle-ink small text-truncate mb-2.5 font-mono-subtle" style="font-size:0.72rem; line-height: 1.4;">
                                        ${escapeHtml(snippet)}
                                    </div>
                                    <div class="d-flex justify-content-between align-items-center pt-1 border-top border-secondary border-opacity-10">
                                        <span class="text-subtle-ink font-mono-subtle" style="font-size:0.7rem;">
                                            ${isActive ? '<span class="text-success fw-medium"><span class="lobey-ai-pulse-dot me-1"></span>Active Thread</span>' : 'Saved Thread'}
                                        </span>
                                        <div class="d-flex align-items-center gap-1.5">
                                            <button type="button" class="btn btn-primary-minimal btn-sm py-1 px-2.5 ai-drawer-load-session-btn d-inline-flex align-items-center gap-1.5" data-session-id="${s.id}" style="font-size:0.75rem;">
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
                    <button type="button" class="btn btn-primary-minimal btn-sm py-1.5 px-3 d-inline-flex align-items-center gap-1.5" id="ai-drawer-new-chat-btn">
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
        if (!text && !stagedFilePayload) return;

        if (inputEl) {
            inputEl.value = '';
            inputEl.style.height = 'auto';
        }
        playTactileCue('click');

        // Add user prompt to thread
        messages.push({
            id: `msg_u_${Date.now()}`,
            sender: 'user',
            time: 'Just now',
            text: text || (stagedFileName ? `Configured from attached file: **${stagedFileName}**` : 'Configuration Request')
        });

        isThinking = true;
        thinkingStepIdx = 0;
        draw();

        // Cycle through reasoning steps and states
        thinkingTimer = setInterval(() => {
            thinkingStepIdx = (thinkingStepIdx + 1) % REASONING_STEPS.length;
            const step = REASONING_STEPS[thinkingStepIdx];
            // Progressive reasoning text & orb state morphing
            const textEl = container.querySelector('#ai-thinking-step-text');
            if (textEl) textEl.textContent = step.text;
            const orbEl = container.querySelector('#ai-thinking-orb-slot thinking-orb');
            if (orbEl && step.state) {
                orbEl.setAttribute('state', step.state);
            }
        }, 1250);

        try {
            // Gather prior dialogue history (excluding the user turn just added)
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

            // Live synchronization of token balance and deduction toast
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
                        toast.info('AI Tokens Consumed', `Used ${consumedTokens} token(s) · ${tokenBalance?.remaining?.toLocaleString() ?? 0} remaining`, { duration: 3500 });
                    } else if (typeof toast === 'function') {
                        toast(`Used ${consumedTokens} AI token(s) · ${tokenBalance?.remaining?.toLocaleString() ?? 0} remaining`);
                    }
                } catch {
                    // Non-critical toast indicator
                }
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

            stagedFilePayload = null;
            stagedFileName = '';
            playTactileCue('pop');
        } catch (err) {
            clearInterval(thinkingTimer);
            messages.push({
                id: `msg_err_${Date.now()}`,
                sender: 'assistant',
                time: 'Just now',
                text: `I encountered an issue generating the plan: **${escapeHtml(err.message)}**.\n\nPlease refine your prompt or inspect system connectivity.`,
                isError: true
            });
            playTactileCue('warn');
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
        playTactileCue('click');

        try {
            const runIdentifier = activePlan.id || activePlan.run_id;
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
            playTactileCue('success');
            toast.success('Configuration Applied', `Executed ${appliedCount} change(s). Rollback snapshot logged.`);

            messages.push({
                id: `msg_success_${Date.now()}`,
                sender: 'assistant',
                time: 'Just now',
                text: `Successfully executed **${appliedCount} change(s)** to your workspace.\n\nAll academic weights, curriculum structures, and tenant settings are live. A cryptographic rollback snapshot has been created in case you need to undo.`,
                runId: result.run_id
            });

            activePlan = null;
            selectedIndices.clear();
            persistActiveSession();
            await refreshWorkspaceAfterChange();
            await loadMeta();
        } catch (err) {
            playTactileCue('warn');
            toast.error('Execution Failed', err.message);
            messages.push({
                id: `msg_apply_err_${Date.now()}`,
                sender: 'assistant',
                time: 'Just now',
                text: `Execution failed: **${escapeHtml(err.message)}**`,
                isError: true
            });
        } finally {
            isApplying = false;
            setButtonLoading(btn, false);
            persistActiveSession();
            draw();
        }
    }

    function resetThread() {
        playTactileCue('click');
        const newSession = createNewSession();
        enterSession(newSession.id);
    }

    const handleEscKey = (e) => {
        if (e.key === 'Escape' && isDetached) {
            isDetached = false;
            draw();
        }
    };
    window.addEventListener('keydown', handleEscKey);

    function draw() {
        const isAiConfigured = Boolean(aiStatus?.configured);
        const providerTitle = isAiConfigured
            ? `${String(aiStatus.provider || 'gemini').toUpperCase()} · ${aiStatus.model || '2.5 Flash'}`
            : 'LOCAL RULES ENGINE (0ms)';

        const remainingTokens = tokenBalance?.remaining ?? 0;
        const isUnlimited = Boolean(tokenBalance?.is_unlimited);

        const appliedCount = recentRuns.filter((r) => r.status === 'applied' && !r.rolled_back_at).length;
        const rolledBackCount = recentRuns.filter((r) => r.status === 'rolled_back' || Boolean(r.rolled_back_at)).length;

        const filteredRuns = recentRuns.filter((r) => {
            if (historyFilter === 'applied') return r.status === 'applied' && !r.rolled_back_at;
            if (historyFilter === 'rolled_back') return r.status === 'rolled_back' || Boolean(r.rolled_back_at);
            return true;
        });

        const activeSessionObj = chatSessions.find((s) => s.id === activeSessionId) || chatSessions[0];

        const cockpitHtml = `
            <div class="lobey-ai-cockpit ${isCollapsed ? 'is-collapsed' : ''} ${isDetached ? 'is-detached' : ''}">
                <!-- AI Cockpit Header -->
                <div class="lobey-ai-header">
                    <div class="lobey-ai-brand cursor-pointer ai-header-brand-click" ${isCollapsed ? 'data-tooltip="Click to expand" aria-label="Click to expand"' : ''}>
                        <div class="lobey-ai-avatar-shell">
                            ${renderThinkingOrb({
                                state: isThinking ? 'solving' : 'working',
                                size: 26,
                                theme: 'auto',
                                label: ''
                            })}
                        </div>
                        <div class="lobey-ai-title-wrap">
                            <div class="d-flex align-items-center gap-2 flex-wrap">
                                <span class="fw-semibold text-white small">Lobey AI Copilot</span>
                                <span class="lobey-ai-status-pill ${isAiConfigured ? 'is-active' : ''}">
                                    <span class="lobey-ai-pulse-dot"></span>
                                    <span>${escapeHtml(providerTitle)}</span>
                                </span>
                            </div>
                            <div class="text-subtle-ink font-mono-subtle text-truncate" style="font-size:0.7rem; max-width: 240px;">
                                ${escapeHtml(schoolName)} · ${escapeHtml(activeSession)} ${escapeHtml(activeTerm)}
                            </div>
                        </div>
                    </div>

                    <!-- Segmented Switcher Tabs (Copilot, Past Chats, Audit History Log) -->
                    <div class="lobey-ai-tabs-nav ${isCollapsed ? 'd-none' : ''}">
                        <button type="button" class="lobey-ai-tab-btn ${activeView === 'chat' ? 'is-active' : ''}" data-view="chat" data-tooltip="Interactive Copilot&#10;Natural language chat and configurations" data-tooltip-pos="bottom" aria-label="Current Chat Conversation">
                            <i class="fa-solid fa-comments"></i>
                            <span>Copilot</span>
                        </button>
                        <button type="button" class="lobey-ai-tab-btn ${activeView === 'chats' ? 'is-active' : ''}" data-view="chats" data-tooltip="Saved Chat Threads&#10;${chatSessions.length} available conversations" data-tooltip-pos="bottom" aria-label="View and Enter Past Chats">
                            <i class="fa-solid fa-clock-rotate-left"></i>
                            <span>Past Chats (${chatSessions.length})</span>
                        </button>
                        <button type="button" class="lobey-ai-tab-btn ${activeView === 'history' ? 'is-active' : ''}" data-view="history" data-tooltip="Audit Log &amp; History&#10;${recentRuns.length} cryptographic records" data-tooltip-pos="bottom" aria-label="Audit Log of Configuration Runs">
                            <i class="fa-solid fa-list-check"></i>
                            <span>Audit Log (${recentRuns.length})</span>
                        </button>
                    </div>

                    <div class="text-subtle-ink font-mono-subtle small cursor-pointer ai-header-brand-click ai-header-brand-click-hint ${isCollapsed ? 'd-none d-md-inline' : 'd-none'}">
                        <i class="fa-solid fa-circle-info me-1 text-info opacity-75"></i>Copilot docked · Click to expand
                    </div>

                    <!-- Header Tools -->
                    <div class="d-flex align-items-center gap-1.5">
                        <!-- Start New Chat Button -->
                        <button type="button" id="ai-new-chat-btn" class="lobey-ai-btn-icon lobey-ai-btn-icon--primary ${isCollapsed ? 'd-none' : ''}" data-tooltip="Start New Chat" data-tooltip-pos="bottom" aria-label="Start New Chat">
                            <i class="fa-solid fa-plus"></i>
                        </button>

                        <!-- Token Balance Pill -->
                        <button type="button" id="ai-token-balance-btn" class="lobey-ai-token-chip d-none d-lg-inline-flex" data-tooltip="AI Tokens Balance — Click to recharge" data-tooltip-pos="bottom" aria-label="AI Tokens Balance — Click to recharge">
                            <i class="fa-solid fa-bolt-lightning text-warning"></i>
                            <span>${isUnlimited ? 'Unlimited' : `${remainingTokens.toLocaleString()} tokens`}</span>
                        </button>

                        <!-- Header More Options Menu (Collapses secondary actions: Detach, Reset, Balance, Logs) -->
                        <button type="button" id="ai-header-more-btn" class="lobey-ai-btn-icon ${isCollapsed ? 'd-none' : ''}" data-tooltip="More Options" data-tooltip-pos="bottom" aria-label="More Options" aria-haspopup="menu" aria-expanded="false">
                            <i class="fa-solid fa-ellipsis-vertical"></i>
                        </button>

                        <!-- Collapse / Expand Toggle Button -->
                        <button type="button" id="ai-toggle-collapse-btn" class="lobey-ai-btn-icon" data-tooltip="${isCollapsed ? 'Expand Copilot' : 'Collapse Copilot'}" data-tooltip-pos="bottom" aria-label="${isCollapsed ? 'Expand Copilot' : 'Collapse Copilot'}">
                            <i class="fa-solid ${isCollapsed ? 'fa-chevron-down' : 'fa-chevron-up'}"></i>
                        </button>
                    </div>
                </div>

                ${(activeView === 'chat' ? `
                    <!-- Chat Thread -->
                    <div class="lobey-ai-chat-thread" id="ai-chat-thread">
                        <!-- Active Session Banner -->
                        <div class="lobey-ai-session-banner d-flex justify-content-between align-items-center">
                            <div class="d-flex align-items-center gap-2 text-truncate font-mono-subtle">
                                <span class="lobey-ai-pulse-dot" style="background: var(--brand-cyan, #06b6d4);"></span>
                                <span class="text-white fw-medium text-truncate" style="max-width: 320px;">${escapeHtml(activeSessionObj?.title || 'Current Conversation')}</span>
                                <span class="text-subtle-ink d-none d-sm-inline" style="font-size:0.68rem;">(${messages.length} msg${messages.length === 1 ? '' : 's'})</span>
                            </div>
                            <div class="d-flex align-items-center gap-1.5 flex-shrink-0">
                                <button type="button" class="lobey-ai-btn-icon ai-switch-to-chats-btn" data-tooltip="View past chats (${chatSessions.length})" data-tooltip-pos="bottom" aria-label="View past chats (${chatSessions.length})">
                                    <i class="fa-solid fa-clock-rotate-left text-info"></i>
                                </button>
                                <button type="button" class="lobey-ai-btn-icon lobey-ai-btn-icon--primary ai-new-chat-inline-btn" data-tooltip="Start new chat" data-tooltip-pos="bottom" aria-label="Start new chat">
                                    <i class="fa-solid fa-plus"></i>
                                </button>
                            </div>
                        </div>

                        ${messages.map((msg) => {
                            const isUser = msg.sender === 'user';
                            return `
                                <div class="lobey-ai-msg ${isUser ? 'lobey-ai-msg--user' : 'lobey-ai-msg--assistant'}">
                                    ${!isUser ? `
                                        <div class="lobey-ai-msg-avatar">
                                            <i class="fa-solid fa-wand-magic-sparkles text-info" style="font-size:0.82rem;"></i>
                                        </div>
                                    ` : ''}

                                    <div class="lobey-ai-bubble">
                                        <div class="lobey-ai-bubble-meta d-flex justify-content-between align-items-center">
                                            <div class="d-flex align-items-center gap-1.5">
                                                <span>${isUser ? (escapeHtml(operator?.name || 'Admin')) : 'Lobey Copilot'}</span>
                                                <span>·</span>
                                                <span>${escapeHtml(msg.time || 'Just now')}</span>
                                            </div>
                                            ${!isUser ? `
                                                <button type="button" class="lobey-ai-btn-icon ai-copy-msg-btn lobey-ai-copy-btn" data-msg-id="${msg.id}" data-tooltip="Copy response" aria-label="Copy response">
                                                    <i class="fa-regular fa-copy"></i>
                                                </button>
                                            ` : ''}
                                        </div>

                                        <div>${formatMarkdown(msg.text)}</div>

                                        ${msg.showQuickGrid ? `
                                            <div class="mt-3">
                                                <div class="lobey-ai-chip-group-title">
                                                    <i class="fa-solid fa-chart-pie text-info"></i>
                                                    <span>Institutional Intelligence &amp; Audits</span>
                                                </div>
                                                <div class="lobey-ai-prompt-grid mb-3">
                                                    ${QUICK_PROMPTS.filter((p) => p.group === 'reports').map((qp) => `
                                                        <button type="button" class="lobey-ai-prompt-card ai-quick-card" data-prompt-id="${qp.id}" data-tooltip="Generate Report&#10;${escapeHtml(qp.prompt)}" data-tooltip-pos="top" aria-label="${escapeHtml(qp.label)}">
                                                            <div class="lobey-ai-prompt-card-header">
                                                                ${renderIcon(qp.icon, { size: 14 })}
                                                                <span>${escapeHtml(qp.label)}</span>
                                                            </div>
                                                            <div class="lobey-ai-prompt-card-desc">${escapeHtml(qp.prompt)}</div>
                                                        </button>
                                                    `).join('')}
                                                </div>

                                                <div class="lobey-ai-chip-group-title">
                                                    <i class="fa-solid fa-sliders text-warning"></i>
                                                    <span>Actionable Configurations</span>
                                                </div>
                                                <div class="lobey-ai-prompt-grid">
                                                    ${QUICK_PROMPTS.filter((p) => p.group === 'configs').map((qp) => `
                                                        <button type="button" class="lobey-ai-prompt-card ai-quick-card" data-prompt-id="${qp.id}" data-tooltip="Generate Report&#10;${escapeHtml(qp.prompt)}" data-tooltip-pos="top" aria-label="${escapeHtml(qp.label)}">
                                                            <div class="lobey-ai-prompt-card-header">
                                                                ${renderIcon(qp.icon, { size: 14 })}
                                                                <span>${escapeHtml(qp.label)}</span>
                                                            </div>
                                                            <div class="lobey-ai-prompt-card-desc">${escapeHtml(qp.prompt)}</div>
                                                        </button>
                                                    `).join('')}
                                                </div>
                                            </div>
                                        ` : ''}

                                        ${msg.hasPlan && msg.plan && Array.isArray(msg.plan.actions) && msg.plan.actions.length > 0 ? `
                                            <!-- Embedded Before -> After Diff Card -->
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
                                                    <button type="button" class="btn btn-primary-minimal btn-sm py-1 px-3.5 ai-execute-plan-btn d-inline-flex align-items-center gap-1.5" data-tooltip="Apply ${selectedIndices.size} verified configuration action(s)" data-tooltip-variant="success" data-tooltip-pos="top" style="font-size:0.78rem;" ${selectedIndices.size === 0 ? 'disabled' : ''}>
                                                        <i class="fa-solid fa-bolt"></i>
                                                        <span>Approve &amp; Execute (${selectedIndices.size})</span>
                                                    </button>
                                                </div>
                                            </div>
                                        ` : ''}

                                        ${msg.runId ? `
                                            <div class="mt-2.5 pt-2 border-top border-secondary border-opacity-10 d-flex justify-content-between align-items-center">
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

                        <!-- Live Thinking Reasoning Card -->
                        ${isThinking ? `
                            <div class="lobey-ai-msg lobey-ai-msg--assistant">
                                <div class="lobey-ai-msg-avatar">
                                    <i class="fa-solid fa-wand-magic-sparkles text-info" style="font-size:0.85rem;"></i>
                                </div>
                                <div class="lobey-ai-bubble p-0 bg-transparent border-0 shadow-none">
                                    <div class="lobey-ai-thinking-card">
                                        <div id="ai-thinking-orb-slot">
                                            ${renderThinkingOrb({
                                                state: REASONING_STEPS[thinkingStepIdx]?.state || 'searching',
                                                size: 44,
                                                theme: 'auto',
                                                label: ''
                                            })}
                                        </div>
                                        <div class="lobey-ai-reasoning-wrap">
                                            <div class="lobey-ai-reasoning-title">
                                                <span class="text-white fw-semibold">Lobey AI is reasoning...</span>
                                                <span class="lobey-ai-pulse-dot ms-1"></span>
                                            </div>
                                            <div class="lobey-ai-reasoning-step" id="ai-thinking-step-text">
                                                ${escapeHtml(REASONING_STEPS[thinkingStepIdx]?.text || 'Inspecting curriculum weights & grading matrices...')}
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        ` : ''}
                    </div>

                    <!-- Staged File Bar -->
                    ${stagedFileName ? `
                        <div class="lobey-ai-staging-bar">
                            <span class="d-inline-flex align-items-center gap-1.5 font-mono-subtle">
                                <i class="fa-solid fa-file-lines text-info"></i>
                                <span>Staged file:</span>
                                <strong class="text-white">${escapeHtml(stagedFileName)}</strong>
                            </span>
                            <button type="button" id="ai-remove-file" class="lobey-ai-btn-icon lobey-ai-btn-icon--sm lobey-ai-btn-icon--danger" data-tooltip="Remove staged file" aria-label="Remove staged file">
                                <i class="fa-solid fa-xmark"></i>
                            </button>
                        </div>
                    ` : ''}

                    <!-- Composer -->
                    <div class="lobey-ai-composer">
                        <form id="ai-composer-form" class="lobey-ai-input-wrap">
                            <label for="ai-file-upload-input" class="lobey-ai-btn-icon" data-tooltip="Attach file (CSV, JSON, SQL, Excel)" aria-label="Attach file (CSV, JSON, SQL, Excel)" style="cursor:pointer; margin:0;">
                                <i class="fa-solid fa-paperclip"></i>
                                <input type="file" id="ai-file-upload-input" accept=".csv,.tsv,.txt,.json,.ndjson,.sql,.xlsx" class="d-none" />
                            </label>

                            <textarea id="ai-chat-input" rows="1" class="lobey-ai-textarea" placeholder="Ask AI to configure weights, grading, arms, or subjects... (Enter to send)"></textarea>

                            <button type="submit" id="ai-chat-submit" class="lobey-ai-send-btn" data-tooltip="Send message (Enter)" data-tooltip-pos="left" aria-label="Send message (Enter)">
                                <i class="fa-solid fa-arrow-up" style="font-size:0.85rem;"></i>
                            </button>
                        </form>
                    </div>
                ` : (activeView === 'chats' ? `
                    <!-- Past Chats Session List View -->
                    <div class="lobey-ai-history-panel" id="ai-past-chats-panel">
                        <!-- Header Bar -->
                        <div class="d-flex align-items-center justify-content-between flex-wrap gap-2 pb-2 border-bottom border-secondary border-opacity-10">
                            <div class="d-flex align-items-center gap-2">
                                <span class="fw-semibold text-white small"><i class="fa-solid fa-clock-rotate-left text-info me-1.5"></i>Saved Chat Threads</span>
                                <span class="lobey-pill text-info font-mono-subtle" style="font-size:0.68rem;">${chatSessions.length} Available</span>
                            </div>
                            <button type="button" class="lobey-ai-btn-icon lobey-ai-btn-icon--primary ai-new-chat-inline-btn" data-tooltip="Start New Chat" aria-label="Start New Chat">
                                <i class="fa-solid fa-plus"></i>
                            </button>
                        </div>

                        <!-- Sessions List -->
                        ${chatSessions.length === 0 ? `
                            <div class="text-center py-5 text-subtle-ink my-auto">
                                <div class="mb-2"><i class="fa-solid fa-comments fa-2x opacity-40"></i></div>
                                <div class="small fw-medium text-white mb-1">No past chat threads found</div>
                                <div class="font-mono-subtle" style="font-size:0.75rem;">All your conversations and configuration runs are automatically preserved here.</div>
                            </div>
                        ` : `
                            <div class="d-flex flex-column gap-2.5">
                                ${chatSessions.map((s) => {
                                    const isActive = s.id === activeSessionId;
                                    const msgCount = (s.messages || []).length;
                                    const dateStr = formatSessionDate(s.updated_at);
                                    const lastMsg = (s.messages || []).slice(-1)[0]?.text || 'Empty conversation';
                                    const snippet = lastMsg.replace(/[#*`_]/g, '').trim().slice(0, 95) + (lastMsg.length > 95 ? '...' : '');

                                    return `
                                        <div class="lobey-ai-session-card ${isActive ? 'is-active' : ''}">
                                            <div class="d-flex justify-content-between align-items-start gap-2 mb-1.5">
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
                                                <div class="d-flex align-items-center gap-1.5 text-subtle-ink font-mono-subtle" style="font-size:0.7rem;">
                                                    <span>${msgCount} msg${msgCount === 1 ? '' : 's'}</span>
                                                    <span>·</span>
                                                    <span>${escapeHtml(dateStr)}</span>
                                                </div>
                                            </div>

                                            <div class="text-subtle-ink small text-truncate mb-2.5 font-mono-subtle" style="font-size:0.72rem; line-height: 1.4;">
                                                ${escapeHtml(snippet)}
                                            </div>

                                            <div class="d-flex justify-content-between align-items-center flex-wrap gap-2 pt-1 border-top border-secondary border-opacity-10">
                                                <span class="text-subtle-ink font-mono-subtle" style="font-size:0.7rem;">
                                                    ${isActive ? '<span class="text-success fw-medium"><span class="lobey-ai-pulse-dot me-1"></span>Active Thread</span>' : 'Saved Thread'}
                                                </span>
                                                <div class="d-flex align-items-center gap-1.5">
                                                    <button type="button" class="lobey-ai-btn-icon ${isActive ? 'lobey-ai-btn-icon--primary is-active' : ''} ai-load-session-btn" data-session-id="${s.id}" data-tooltip="${isActive ? 'Continue in Copilot' : 'Enter past chat'}" aria-label="${isActive ? 'Continue in Copilot' : 'Enter past chat'}">
                                                        <i class="fa-solid ${isActive ? 'fa-comments' : 'fa-arrow-right-to-bracket'} text-info"></i>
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
                    <!-- Detailed History Log View -->
                    <div class="lobey-ai-history-panel" id="ai-history-panel">
                        <!-- Filter Bar -->
                        <div class="d-flex align-items-center justify-content-between flex-wrap gap-2 pb-2 border-bottom border-secondary border-opacity-10">
                            <div class="d-flex align-items-center gap-1.5 flex-wrap">
                                <span class="text-subtle-ink font-mono-subtle small me-1">Filter:</span>
                                <button type="button" class="lobey-ai-tab-btn ${historyFilter === 'all' ? 'is-active' : ''} ai-hist-filter-btn" data-filter="all">
                                    All (${recentRuns.length})
                                </button>
                                <button type="button" class="lobey-ai-tab-btn ${historyFilter === 'applied' ? 'is-active' : ''} ai-hist-filter-btn" data-filter="applied">
                                    Applied (${appliedCount})
                                </button>
                                <button type="button" class="lobey-ai-tab-btn ${historyFilter === 'rolled_back' ? 'is-active' : ''} ai-hist-filter-btn" data-filter="rolled_back">
                                    Rolled Back (${rolledBackCount})
                                </button>
                            </div>
                            <div class="text-subtle-ink font-mono-subtle small d-none d-md-inline" style="font-size:0.7rem;">
                                Cryptographically logged audit trail
                            </div>
                        </div>

                        <!-- Runs List -->
                        ${filteredRuns.length === 0 ? `
                            <div class="text-center py-5 text-subtle-ink my-auto">
                                <div class="mb-2"><i class="fa-solid fa-clock-rotate-left fa-2x opacity-40"></i></div>
                                <div class="small fw-medium text-white mb-1">No execution logs found</div>
                                <div class="font-mono-subtle" style="font-size:0.75rem;">Run configuration prompts or apply plans to populate this history log.</div>
                            </div>
                        ` : `
                            <div class="d-flex flex-column gap-2.5">
                                ${filteredRuns.map((run) => {
                                    const isRolledBack = run.status === 'rolled_back' || Boolean(run.rolled_back_at);
                                    const isApplied = run.status === 'applied';
                                    const actions = Array.isArray(run.applied_actions) && run.applied_actions.length > 0
                                        ? run.applied_actions
                                        : (Array.isArray(run.planned_actions) ? run.planned_actions : []);
                                    const promptText = run.prompt_text || run.prompt || 'Configuration adjustment';
                                    const isExpanded = expandedRunIds.has(run.id);
                                    const runDate = run.created_at ? new Date(run.created_at).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' }) : 'Unknown date';

                                    return `
                                        <div class="lobey-ai-history-card ${isRolledBack ? 'is-rolled-back' : ''}">
                                            <!-- Top Row: Badge, Status, Model, Operator, Timestamp -->
                                            <div class="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-2">
                                                <div class="d-flex align-items-center gap-2">
                                                    <span class="font-mono-subtle fw-semibold text-white small">#${escapeHtml(run.id.slice(0, 8))}</span>
                                                    <span class="lobey-pill ${isRolledBack ? 'text-subtle-ink' : (isApplied ? 'text-success' : 'text-warning')}" style="font-size:0.68rem;">
                                                        ${isRolledBack ? '<i class="fa-solid fa-rotate-left me-1"></i>Rolled Back' : (isApplied ? '<i class="fa-solid fa-check me-1"></i>Applied' : '<i class="fa-solid fa-clock me-1"></i>Planned')}
                                                    </span>
                                                    <span class="lobey-pill text-muted-ink d-none d-md-inline" style="font-size:0.65rem;">
                                                        ${escapeHtml(run.provider || 'gemini')} · ${escapeHtml(run.model_name || run.model || '2.5 Flash')}
                                                    </span>
                                                </div>
                                                <div class="d-flex align-items-center gap-2 text-subtle-ink font-mono-subtle" style="font-size:0.7rem;">
                                                    <span><i class="fa-regular fa-user me-1 opacity-70"></i>${escapeHtml(run.requested_by_name || 'Admin')}</span>
                                                    <span>·</span>
                                                    <span>${escapeHtml(runDate)}</span>
                                                </div>
                                            </div>

                                            <!-- Prompt Block -->
                                            <div class="p-2 rounded bg-black bg-opacity-35 border border-secondary border-opacity-10 mb-2 small text-white font-mono-subtle text-break" style="line-height: 1.45;">
                                                "${escapeHtml(promptText)}"
                                            </div>

                                            <!-- Summary of Actions & Accordion -->
                                            <div class="d-flex justify-content-between align-items-center flex-wrap gap-2">
                                                <button type="button" class="btn btn-ghost-minimal btn-sm p-0 text-muted-ink d-inline-flex align-items-center gap-1.5 ai-toggle-hist-details" data-run-id="${run.id}" data-tooltip="${isExpanded ? 'Collapse changes breakdown' : 'View before / after changes breakdown'}" data-tooltip-pos="top" style="font-size:0.75rem;">
                                                    <i class="fa-solid ${isExpanded ? 'fa-chevron-up' : 'fa-chevron-down'} text-info" style="font-size:0.68rem;"></i>
                                                    <span>${actions.length} action(s) ${isApplied ? 'applied' : 'planned'}</span>
                                                </button>

                                                <div class="d-flex align-items-center gap-1.5 flex-wrap">
                                                    ${isApplied && !isRolledBack ? `
                                                        <button type="button" class="lobey-ai-btn-icon ai-hist-more-menu-btn" data-run-id="${run.id}" data-tooltip="More Actions" data-tooltip-pos="left" aria-label="More Actions" aria-haspopup="menu" aria-expanded="false">
                                                            <i class="fa-solid fa-ellipsis"></i>
                                                        </button>
                                                    ` : `
                                                        <button type="button" class="lobey-ai-btn-icon lobey-ai-btn-icon--primary ai-enter-past-chat-btn" data-run-id="${run.id}" data-tooltip="Enter and resume this chat" data-tooltip-variant="info" data-tooltip-pos="top" aria-label="Enter past chat">
                                                            <i class="fa-solid fa-arrow-right-to-bracket"></i>
                                                        </button>
                                                        <button type="button" class="lobey-ai-btn-icon ai-reuse-prompt-btn" data-prompt="${escapeHtml(promptText)}" data-tooltip="Load prompt into composer" data-tooltip-variant="primary" data-tooltip-pos="top" aria-label="Reuse prompt in chat">
                                                            <i class="fa-solid fa-reply"></i>
                                                        </button>
                                                    `}
                                                </div>
                                            </div>

                                            <!-- Expandable Actions Diff Details -->
                                            ${actions.length > 0 ? `
                                                <div class="lobey-ai-hist-details ${isExpanded ? 'is-open' : ''}" id="ai-hist-details-${run.id}">
                                                    <div class="mt-2.5 pt-2 border-top border-secondary border-opacity-10 d-flex flex-column gap-1.5">
                                                        ${actions.map((act) => `
                                                            <div class="lobey-ai-history-action-row">
                                                                <div class="d-flex justify-content-between align-items-center mb-1">
                                                                    <strong class="text-white small">${escapeHtml(act.title || act.type || 'Action')}</strong>
                                                                    <span class="font-mono-subtle text-subtle-ink" style="font-size:0.65rem;">${escapeHtml(act.target_table || act.entity || '')}</span>
                                                                </div>
                                                                <div class="lobey-ai-split-diff">
                                                                    <div class="lobey-ai-diff-col lobey-ai-diff-col--before">
                                                                        <span class="opacity-75">BEFORE:</span> ${escapeHtml(typeof act.before === 'object' ? JSON.stringify(act.before) : (act.before || 'None'))}
                                                                    </div>
                                                                    <div class="lobey-ai-diff-col lobey-ai-diff-col--after">
                                                                        <span class="opacity-75">AFTER:</span> ${escapeHtml(typeof act.after === 'object' ? JSON.stringify(act.after) : (act.after || 'None'))}
                                                                    </div>
                                                                </div>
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
                `))}
            </div>
        `;

        // Render to container (with portal backdrop when detached)
        container.innerHTML = isDetached
            ? `<div class="lobey-ai-portal-backdrop" id="ai-portal-backdrop">${cockpitHtml}</div>`
            : cockpitHtml;

        // Tab switcher buttons
        container.querySelectorAll('.lobey-ai-tab-btn[data-view]').forEach((btn) => {
            btn.addEventListener('click', () => {
                playTactileCue('click');
                activeView = btn.dataset.view;
                draw();
            });
        });

        // Switch to Past Chats shortcut button in session banner
        container.querySelectorAll('.ai-switch-to-chats-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                playTactileCue('click');
                activeView = 'chats';
                draw();
            });
        });

        // Start New Chat button (header + inline)
        container.querySelectorAll('#ai-new-chat-btn, .ai-new-chat-inline-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                playTactileCue('click');
                const session = createNewSession();
                enterSession(session.id);
            });
        });

        // Load & Enter past chat session
        container.querySelectorAll('.ai-load-session-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                const sessionId = btn.dataset.sessionId;
                enterSession(sessionId);
            });
        });

        // Delete past chat session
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

        // Enter past run as chat from History Log
        container.querySelectorAll('.ai-enter-past-chat-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                const runId = btn.dataset.runId;
                enterPastRunAsChat(runId);
            });
        });

        // Toggle Collapse / Expand
        const toggleCollapse = () => {
            playTactileCue('click');
            isCollapsed = !isCollapsed;
            const cockpit = container.querySelector('.lobey-ai-cockpit');
            const collapseBtn = container.querySelector('#ai-toggle-collapse-btn');
            const navTabs = container.querySelector('.lobey-ai-tabs-nav');
            const dockedHint = container.querySelector('.ai-header-brand-click-hint');
            const newChatBtn = container.querySelector('#ai-new-chat-btn');
            const moreBtn = container.querySelector('#ai-header-more-btn');

            if (cockpit) {
                cockpit.classList.toggle('is-collapsed', isCollapsed);
            }
            if (collapseBtn) {
                collapseBtn.setAttribute('data-tooltip', isCollapsed ? 'Expand Copilot' : 'Collapse Copilot');
                collapseBtn.setAttribute('aria-label', isCollapsed ? 'Expand Copilot' : 'Collapse Copilot');
                collapseBtn.innerHTML = `<i class="fa-solid ${isCollapsed ? 'fa-chevron-down' : 'fa-chevron-up'}"></i>`;
            }
            if (navTabs) navTabs.classList.toggle('d-none', isCollapsed);
            if (dockedHint) dockedHint.classList.toggle('d-none', !isCollapsed);
            if (newChatBtn) newChatBtn.classList.toggle('d-none', isCollapsed);
            if (moreBtn) moreBtn.classList.toggle('d-none', isCollapsed);
        };
        container.querySelector('#ai-toggle-collapse-btn')?.addEventListener('click', toggleCollapse);
        container.querySelectorAll('.ai-header-brand-click').forEach((el) => {
            el.addEventListener('click', () => {
                if (isCollapsed) toggleCollapse();
            });
        });

        // Header More Options Menu (Hosts Detach, Reset Thread, Recharge, Past Chats & Audit Log)
        container.querySelector('#ai-header-more-btn')?.addEventListener('click', (e) => {
            playTactileCue('click');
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
                        onSelect: () => {
                            showPurchaseModal({
                                tenant,
                                operator,
                                currentBalance: remainingTokens,
                                onSuccess: (newBalance) => {
                                    remainingTokens = newBalance;
                                    draw();
                                }
                            });
                        }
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

        // Backdrop click to close detached mode
        const backdrop = container.querySelector('#ai-portal-backdrop');
        if (backdrop) {
            backdrop.addEventListener('click', (e) => {
                if (e.target === backdrop) {
                    playTactileCue('click');
                    isDetached = false;
                    draw();
                }
            });
        }

        // History Filters
        container.querySelectorAll('.ai-hist-filter-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                playTactileCue('click');
                historyFilter = btn.dataset.filter;
                draw();
            });
        });

        // History Details Accordion Toggle
        container.querySelectorAll('.ai-toggle-hist-details').forEach((btn) => {
            btn.addEventListener('click', () => {
                playTactileCue('click');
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
                if (icon) {
                    icon.classList.toggle('fa-chevron-up', willExpand);
                    icon.classList.toggle('fa-chevron-down', !willExpand);
                }
                btn.setAttribute('data-tooltip', willExpand ? 'Collapse changes breakdown' : 'View before / after changes breakdown');
            });
        });

        // Reusable Run Rollback execution
        const executeRollback = async (runId, triggerBtn = null) => {
            if (triggerBtn) setButtonLoading(triggerBtn, true);
            try {
                const res = await fetch('/api/v1/ai/configure/rollback', {
                    method: 'POST',
                    headers: headers(),
                    body: JSON.stringify({ run_id: runId })
                });
                const result = await res.json();
                if (!res.ok) throw new Error(result.error || 'Rollback failed');
                toast.success('Run Rolled Back', `Reverted ${result.rolled_back_count} change(s).`);
                playTactileCue('success');
                messages.push({
                    id: `msg_undo_${Date.now()}`,
                    sender: 'assistant',
                    time: 'Just now',
                    text: `Run **#${runId.slice(0, 8)}** has been successfully rolled back.`
                });
                persistActiveSession();
                await refreshWorkspaceAfterChange();
                await loadMeta();
            } catch (err) {
                toast.error('Rollback Error', err.message);
                playTactileCue('warn');
            } finally {
                if (triggerBtn) setButtonLoading(triggerBtn, false);
                draw();
            }
        };

        // History More Actions Menu (For runs with > 2 actions)
        container.querySelectorAll('.ai-hist-more-menu-btn').forEach((btn) => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                playTactileCue('click');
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

        // Reuse prompt from history
        container.querySelectorAll('.ai-reuse-prompt-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                playTactileCue('pop');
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

        // History Rollback button (direct)
        container.querySelectorAll('.ai-hist-rollback-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                const runId = btn.dataset.runId;
                executeRollback(runId, btn);
            });
        });

        // Scroll chat thread to latest message
        const thread = container.querySelector('#ai-chat-thread');
        if (thread) {
            thread.scrollTop = thread.scrollHeight;
        }

        // Textarea auto-resize & keyboard submission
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

        // Form submission
        container.querySelector('#ai-composer-form')?.addEventListener('submit', (e) => {
            e.preventDefault();
            handleSendPrompt();
        });

        // Quick prompt cards
        container.querySelectorAll('.ai-quick-card').forEach((card) => {
            card.addEventListener('click', () => {
                const qp = QUICK_PROMPTS.find((p) => p.id === card.dataset.promptId);
                if (qp) handleSendPrompt(qp.prompt);
            });
        });

        // Token balance purchase modal
        container.querySelector('#ai-token-balance-btn')?.addEventListener('click', () => {
            playTactileCue('click');
            showPurchaseModal({
                tenant,
                operator,
                onPurchased: async () => {
                    await loadMeta();
                    draw();
                }
            });
        });

        // File upload handling
        container.querySelector('#ai-file-upload-input')?.addEventListener('change', async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            try {
                const parsed = await parseUploadedFile(file);
                stagedFilePayload = buildFileConfigurationPayload(parsed);
                stagedFileName = file.name;
                toast.info('File Staged', `${file.name} ready for configuration analysis.`);
                playTactileCue('pop');
                draw();
            } catch (err) {
                toast.error('File Error', err.message);
                playTactileCue('warn');
            }
        });

        container.querySelector('#ai-remove-file')?.addEventListener('click', () => {
            stagedFilePayload = null;
            stagedFileName = '';
            playTactileCue('click');
            draw();
        });

        // Diff action checkboxes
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

        // Toggle all checkboxes
        container.querySelector('#ai-toggle-all-btn')?.addEventListener('click', () => {
            playTactileCue('click');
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

        // Execute plan button
        container.querySelector('.ai-execute-plan-btn')?.addEventListener('click', (e) => {
            handleApplyPlan(e.currentTarget);
        });

        // Dismiss plan button
        container.querySelector('.ai-dismiss-plan-btn')?.addEventListener('click', () => {
            activePlan = null;
            selectedIndices.clear();
            playTactileCue('click');
            draw();
        });

        // History slide-over toggle
        container.querySelector('#ai-history-toggle-btn')?.addEventListener('click', openHistorySlideOver);

        // Reset thread button
        container.querySelector('#ai-reset-thread-btn')?.addEventListener('click', resetThread);

        // Inline undo button in messages
        container.querySelectorAll('.ai-msg-undo-btn').forEach((btn) => {
            btn.addEventListener('click', async () => {
                const runId = btn.dataset.runId;
                setButtonLoading(btn, true);
                try {
                    const res = await fetch('/api/v1/ai/configure/rollback', {
                        method: 'POST',
                        headers: headers(),
                        body: JSON.stringify({ run_id: runId })
                    });
                    const result = await res.json();
                    if (!res.ok) throw new Error(result.error || 'Rollback failed');
                    toast.success('Run Rolled Back', `Reverted ${result.rolled_back_count} change(s).`);
                    playTactileCue('success');
                    messages.push({
                        id: `msg_undo_${Date.now()}`,
                        sender: 'assistant',
                        time: 'Just now',
                        text: `Run **#${runId.slice(0, 8)}** has been successfully rolled back.`
                    });
                    persistActiveSession();
                    await refreshWorkspaceAfterChange();
                    await loadMeta();
                } catch (err) {
                    toast.error('Rollback Error', err.message);
                    playTactileCue('warn');
                } finally {
                    setButtonLoading(btn, false);
                    draw();
                }
            });
        });

        // Copy assistant message to clipboard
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
                    playTactileCue('pop');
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

        // Visual Drag & Drop file staging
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
                if (!file) return;
                try {
                    const parsed = await parseUploadedFile(file);
                    stagedFilePayload = buildFileConfigurationPayload(parsed);
                    stagedFileName = file.name;
                    toast.info('File Staged', `${file.name} ready for configuration analysis.`);
                    playTactileCue('pop');
                    draw();
                } catch (err) {
                    toast.error('File Error', err.message);
                    playTactileCue('warn');
                }
            });
        }
    }

    draw();
    await loadMeta();
    draw();
}
