import { getMeta, setMeta } from '../db.js';
import { getAuthHeaders } from '../api-client.js';
import { getPendingOutboxCount, getSyncErrors } from '../sync.js';
import {
    escapeHtml,
    formatRelativeTime,
    renderEmptyState,
    setButtonLoading,
    setFieldError,
    clearFieldError,
    renderOfflineGuardrail
} from '../ui/components.js';
import { DrawerManager, renderBsCollapse } from '../ui/disclosure.js';
import { renderIcon } from '../ui/icons.js';
import { toast } from '../ui/notifications.js';
import {
    renderSupportWorkspaceSkeleton,
    renderSupportThreadSkeleton
} from '../ui/skeletons.js';

const CATEGORY_META = {
    technical:  { label: 'Technical / Bug', icon: 'settings' },
    sync:       { label: 'Sync & Offline', icon: 'sync' },
    billing:    { label: 'Billing & Plan', icon: 'sparkles' },
    academics:  { label: 'Academics & Reports', icon: 'academics' },
    bursary:    { label: 'Bursary & Payments', icon: 'bursary' },
    onboarding: { label: 'Onboarding & Setup', icon: 'layers' },
    security:   { label: 'Account & Security', icon: 'shield-check' },
    other:      { label: 'General Inquiry', icon: 'help-circle' }
};

const PRIORITY_META = {
    low:    { label: 'Low', cls: 'text-subtle-ink' },
    normal: { label: 'Normal', cls: 'text-muted-ink' },
    high:   { label: 'High', cls: 'text-warning border-warning border-opacity-50' },
    urgent: { label: 'Urgent', cls: 'text-danger border-danger border-opacity-50' }
};

const STATUS_META = {
    open:           { label: 'Relayed to Superadmin', dot: 'syncing', cls: 'text-white' },
    in_progress:    { label: 'Superadmin Reviewing', dot: 'syncing', cls: 'text-white' },
    waiting_school: { label: 'Superadmin Replied', dot: 'offline', cls: 'text-warning' },
    resolved:       { label: 'Resolved', dot: 'online', cls: 'text-success' },
    closed:         { label: 'Closed', dot: 'online', cls: 'text-subtle-ink' }
};

function statusBadgeHtml(status) {
    const m = STATUS_META[status] || STATUS_META.open;
    return `<span class="lobey-pill ${m.cls}"><span class="status-dot ${m.dot}"></span><span>${escapeHtml(m.label)}</span></span>`;
}

function priorityBadgeHtml(priority) {
    const m = PRIORITY_META[priority] || PRIORITY_META.normal;
    return `<span class="lobey-pill ${m.cls}">${escapeHtml(m.label)}</span>`;
}

function getTenantAuthHeaders(tenantId, operator = null) {
    return getAuthHeaders(tenantId, operator, { 'Content-Type': 'application/json' });
}

/**
 * Flush any offline-queued school support tickets once connectivity returns.
 */
export async function flushOfflineSupportQueue(tenant, operator) {
    if (!navigator.onLine || !tenant?.id) return 0;
    const qKey = `support_offline_queue_${tenant.id}`;
    const queued = (await getMeta(qKey, [])) || [];
    if (!Array.isArray(queued) || queued.length === 0) return 0;

    const remaining = [];
    let relayed = 0;
    for (const draft of queued) {
        try {
            const res = await fetch('/api/v1/support/tickets/create', {
                method: 'POST',
                headers: getTenantAuthHeaders(tenant.id),
                body: JSON.stringify({
                    ...draft,
                    operator_id: operator?.id || 'terminal',
                    operator_name: operator?.full_name || 'School Staff',
                    operator_email: operator?.email || '',
                    operator_role: operator?.role || 'staff'
                })
            });
            if (res.ok) relayed++;
            else remaining.push(draft);
        } catch {
            remaining.push(draft);
        }
    }
    await setMeta(qKey, remaining);
    return relayed;
}

/**
 * ============================================================================
 * School Support Workspace (/support) - Direct Relay to Office Superadmins
 * ============================================================================
 */
export async function renderSupportWorkspace(container, { tenant, operator }) {
    const cacheKey = `support_tickets_cache_${tenant.id}`;
    const queueKey = `support_offline_queue_${tenant.id}`;

    let tickets = [];
    let summary = { total: 0, active_count: 0, awaiting_school: 0, resolved_count: 0, unread_count: 0 };
    let offlineQueued = [];
    let statusFilter = 'all';
    let searchQuery = '';
    let activeThreadId = null;
    let pollTimer = null;

    async function collectDiagnostics() {
        const [pendingCount, syncErrs] = await Promise.all([
            getPendingOutboxCount(tenant.id).catch(() => 0),
            getSyncErrors(tenant.id).catch(() => [])
        ]);
        return {
            school_name: tenant.school_name,
            subdomain: tenant.subdomain,
            plan: tenant.plan?.name || tenant.plan?.slug || 'starter',
            curriculum: tenant.curriculum?.code || tenant.curriculum?.name || 'default',
            operator_role: operator?.role_name || operator?.role || 'staff',
            pending_local_changes: pendingCount,
            sync_errors_count: Array.isArray(syncErrs) ? syncErrs.length : 0,
            online: navigator.onLine,
            viewport: `${window.innerWidth}\u00d7${window.innerHeight}`,
            captured_at: new Date().toISOString()
        };
    }

    async function fetchTickets({ silent = false } = {}) {
        offlineQueued = (await getMeta(queueKey, [])) || [];

        if (navigator.onLine && offlineQueued.length > 0) {
            const sent = await flushOfflineSupportQueue(tenant, operator);
            offlineQueued = (await getMeta(queueKey, [])) || [];
            if (sent > 0 && !silent) {
                toast.success('Support requests relayed', `${sent} offline support ticket${sent === 1 ? '' : 's'} delivered to Lobey Superadmins.`);
            }
        }

        if (navigator.onLine) {
            try {
                const res = await fetch('/api/v1/support/tickets', {
                    headers: getTenantAuthHeaders(tenant.id)
                });
                if (res.ok) {
                    const data = await res.json();
                    tickets = Array.isArray(data.tickets) ? data.tickets : [];
                    summary = data.summary || summary;
                    await setMeta(cacheKey, { tickets, summary, cached_at: Date.now() });
                    return;
                }
            } catch {
                // Fall back to local cache gracefully
            }
        }

        const cached = await getMeta(cacheKey, null);
        if (cached && Array.isArray(cached.tickets)) {
            tickets = cached.tickets;
            summary = cached.summary || summary;
        }
    }

    async function openNewTicketDrawer(triggerEl = null) {
        const diag = await collectDiagnostics();
        const isOffline = !navigator.onLine;

        DrawerManager.open({
            title: 'New Support Request',
            subtitle: 'Relays directly to Lobey Office Superadmins',
            kicker: 'SUPPORT DESK',
            icon: 'help-circle',
            badge: isOffline ? 'Offline Queue' : 'Direct Relay',
            size: 'md',
            expandable: true,
            trigger: triggerEl,
            bodyHtml: `
                ${isOffline ? `
                    <div class="mb-3">
                        ${renderOfflineGuardrail({ message: 'You are offline \u2014 your request will be saved to this device and relayed automatically once connected.' })}
                    </div>
                ` : ''}
                <form id="sup-new-ticket-form" novalidate>
                    <div class="row g-2 mb-3">
                        <div class="col-sm-7">
                            <label for="sup-cat" class="lobey-label">Category</label>
                            <select id="sup-cat" name="category" class="form-select lobey-input">
                                ${Object.entries(CATEGORY_META).map(([k, v]) => `
                                    <option value="${k}">${escapeHtml(v.label)}</option>
                                `).join('')}
                            </select>
                        </div>
                        <div class="col-sm-5">
                            <label for="sup-prio" class="lobey-label">Priority</label>
                            <select id="sup-prio" name="priority" class="form-select lobey-input">
                                <option value="low">Low</option>
                                <option value="normal" selected>Normal</option>
                                <option value="high">High</option>
                                <option value="urgent">Urgent</option>
                            </select>
                        </div>
                    </div>

                    <div class="mb-3">
                        <label for="sup-subj" class="lobey-label">Subject</label>
                        <input id="sup-subj" name="subject" required autofocus maxlength="180" placeholder="e.g. Unable to verify Paystack receipt or sync assessment scores" class="form-control lobey-input" />
                    </div>

                    <div class="mb-3">
                        <label for="sup-msg" class="lobey-label">Details for Superadmin Team</label>
                        <textarea id="sup-msg" name="message" required rows="5" placeholder="Describe what happened, affected class arm or receipt number, and how we can help..." class="form-control lobey-input"></textarea>
                    </div>

                    ${renderBsCollapse({
                        id: 'sup-diag-collapse',
                        title: 'Attached Device Diagnostics',
                        subtitle: `${diag.plan} \u00b7 ${diag.curriculum} \u00b7 ${diag.pending_local_changes} local pending`,
                        badge: 'Included',
                        expanded: false,
                        bodyHtml: `
                            <div class="form-check form-switch mb-3">
                                <input class="form-check-input" type="checkbox" role="switch" id="sup-include-diag" name="include_diag" checked />
                                <label class="form-check-label small text-white" for="sup-include-diag">Include workspace diagnostics snapshot</label>
                            </div>
                            <div class="d-flex flex-column gap-1 small font-mono-subtle text-muted-ink">
                                <div class="d-flex justify-content-between"><span>School</span><span class="text-white">${escapeHtml(diag.subdomain)}</span></div>
                                <div class="d-flex justify-content-between"><span>Plan / Curriculum</span><span class="text-white">${escapeHtml(diag.plan)} \u00b7 ${escapeHtml(diag.curriculum)}</span></div>
                                <div class="d-flex justify-content-between"><span>Local Saved Queue</span><span class="text-white tabular-nums">${diag.pending_local_changes} pending \u00b7 ${diag.sync_errors_count} errors</span></div>
                                <div class="d-flex justify-content-between"><span>Viewport</span><span class="text-white tabular-nums">${escapeHtml(diag.viewport)}</span></div>
                            </div>
                        `
                    })}
                </form>
            `,
            footerHtml: `
                <button type="button" class="btn btn-ghost-minimal btn-sm px-3" data-drawer-close>Cancel</button>
                <button type="submit" form="sup-new-ticket-form" id="sup-create-btn" class="btn btn-primary-minimal btn-sm px-4 d-inline-flex align-items-center gap-2">
                    ${renderIcon('arrow-right', { size: 14 })}
                    <span>${isOffline ? 'Save Offline & Relay Later' : 'Relay to Superadmins'}</span>
                </button>
            `,
            onMount: ({ bodyEl, footerEl, markDirty, close }) => {
                const form = bodyEl.querySelector('#sup-new-ticket-form');
                form?.addEventListener('submit', async (e) => {
                    e.preventDefault();
                    const subjEl = bodyEl.querySelector('#sup-subj');
                    const msgEl = bodyEl.querySelector('#sup-msg');
                    const btn = footerEl.querySelector('#sup-create-btn');
                    clearFieldError(subjEl);
                    clearFieldError(msgEl);

                    const subject = subjEl.value.trim();
                    const message = msgEl.value.trim();
                    let ok = true;
                    if (subject.length < 4) { setFieldError(subjEl, 'Enter a subject (at least 4 characters).'); ok = false; }
                    if (message.length < 8) { setFieldError(msgEl, 'Provide a brief description (at least 8 characters).'); ok = false; }
                    if (!ok) return;

                    const includeDiag = Boolean(bodyEl.querySelector('#sup-include-diag')?.checked);
                    const payload = {
                        category: bodyEl.querySelector('#sup-cat')?.value ?? 'technical',
                        priority: bodyEl.querySelector('#sup-prio')?.value ?? 'normal',
                        subject,
                        message,
                        diagnostics: includeDiag ? diag : null,
                        operator_id: operator?.id || 'terminal',
                        operator_name: operator?.full_name || 'School Staff',
                        operator_email: operator?.email || '',
                        operator_role: operator?.role || 'staff'
                    };

                    if (!navigator.onLine) {
                        const existingQueue = (await getMeta(queueKey, [])) || [];
                        existingQueue.unshift({ ...payload, local_id: crypto.randomUUID(), queued_at: Date.now() });
                        await setMeta(queueKey, existingQueue);
                        markDirty(false);
                        toast.warning('Saved on device', 'Your request will relay to Lobey Superadmins automatically once online.');
                        close(true);
                        await fetchTickets({ silent: true });
                        draw();
                        return;
                    }

                    setButtonLoading(btn, true, 'Relaying...');
                    try {
                        const res = await fetch('/api/v1/support/tickets/create', {
                            method: 'POST',
                            headers: getTenantAuthHeaders(tenant.id),
                            body: JSON.stringify(payload)
                        });
                        const data = await res.json();
                        if (!res.ok) throw new Error(data.error || 'Could not submit request.');
                        markDirty(false);
                        toast.success('Relayed to Superadmins', `Ticket ${data.ticket?.ticket_no || ''} is now in the Office Support Desk.`);
                        close(true);
                        await fetchTickets({ silent: true });
                        draw();
                        if (data.ticket?.id) {
                            setTimeout(() => openTicketThreadDrawer(data.ticket.id), 180);
                        }
                    } catch (err) {
                        toast.error('Relay failed', err.message);
                        setButtonLoading(btn, false);
                    }
                });
            }
        });
    }

    async function openTicketThreadDrawer(ticketId, triggerEl = null) {
        activeThreadId = ticketId;
        const localMatch = tickets.find((t) => t.id === ticketId);

        const api = DrawerManager.open({
            title: localMatch ? `${localMatch.ticket_no} \u00b7 ${localMatch.subject}` : 'Support Conversation',
            subtitle: 'Direct relay with Lobey Office Superadmins',
            kicker: 'SUPPORT CONVERSATION',
            icon: 'help-circle',
            badge: localMatch ? (PRIORITY_META[localMatch.priority]?.label || localMatch.priority) : '',
            size: 'lg',
            expandable: true,
            trackDirty: false,
            trigger: triggerEl,
            bodyHtml: renderSupportThreadSkeleton({ isOffice: false }),
            footerHtml: `<button type="button" class="btn btn-ghost-minimal btn-sm px-3" data-drawer-close>Close</button>`,
            onClose: () => {
                activeThreadId = null;
            }
        });

        async function hydrateThread() {
            if (!navigator.onLine) {
                api.setBody(`
                    <div class="mb-3">${renderOfflineGuardrail({ message: 'Connect to the internet to load live Superadmin replies or post a follow-up.' })}</div>
                    ${localMatch ? `
                        <div class="surface-inset p-3 small">
                            <div class="fw-semibold text-white mb-1">${escapeHtml(localMatch.subject)}</div>
                            <div class="text-muted-ink">${escapeHtml(localMatch.last_message_preview || '')}</div>
                        </div>
                    ` : ''}
                `);
                return;
            }

            try {
                const res = await fetch(`/api/v1/support/tickets/thread?id=${encodeURIComponent(ticketId)}`, {
                    headers: getTenantAuthHeaders(tenant.id)
                });
                const data = await res.json();
                if (!res.ok) throw new Error(data.error || 'Could not load conversation.');

                const tk = data.ticket;
                const messages = Array.isArray(data.messages) ? data.messages : [];
                const isResolved = tk.status === 'resolved' || tk.status === 'closed';

                api.setTitle(`${tk.ticket_no} \u00b7 ${tk.subject}`, `${CATEGORY_META[tk.category]?.label || tk.category} \u00b7 ${tk.assigned_admin_name ? `Handled by ${tk.assigned_admin_name}` : 'Relayed to Office Superadmins'}`);

                api.setBody(`
                    <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 pb-3 mb-3 border-bottom border-secondary border-opacity-10">
                        <div class="d-flex align-items-center gap-2 flex-wrap">
                            ${statusBadgeHtml(tk.status)}
                            ${priorityBadgeHtml(tk.priority)}
                        </div>
                        <button type="button" id="sup-toggle-resolve-btn" class="btn btn-ghost-minimal btn-sm px-3">
                            ${isResolved ? 'Reopen Ticket' : 'Mark Resolved'}
                        </button>
                    </div>

                    ${tk.diagnostics ? `
                        <div class="mb-3">
                            ${renderBsCollapse({
                                id: `sup-tk-diag-${tk.id}`,
                                title: 'Attached Diagnostics Snapshot',
                                subtitle: `${tk.diagnostics.plan || ''} \u00b7 ${tk.diagnostics.curriculum || ''}`,
                                expanded: false,
                                bodyHtml: `
                                    <div class="d-flex flex-column gap-1 small font-mono-subtle text-muted-ink">
                                        ${Object.entries(tk.diagnostics).map(([k, v]) => `
                                            <div class="d-flex justify-content-between gap-2">
                                                <span>${escapeHtml(k.replace(/_/g, ' '))}</span>
                                                <span class="text-white text-end">${escapeHtml(String(v))}</span>
                                            </div>
                                        `).join('')}
                                    </div>
                                `
                            })}
                        </div>
                    ` : ''}

                    <div class="lobey-support-thread" id="sup-thread-list">
                        ${messages.map((m) => {
                            if (m.sender_type === 'system') {
                                return `
                                    <div class="lobey-thread-system">
                                        <span>${escapeHtml(m.body)}</span>
                                        <span class="tabular-nums opacity-75">\u00b7 ${escapeHtml(formatRelativeTime(m.created_at_ms))}</span>
                                    </div>
                                `;
                            }
                            const isSuperadmin = m.sender_type === 'superadmin';
                            return `
                                <article class="lobey-thread-msg ${isSuperadmin ? 'is-superadmin' : 'is-school'}">
                                    <div class="d-flex justify-content-between align-items-center gap-2 mb-2">
                                        <div class="d-flex align-items-center gap-2 min-w-0">
                                            <span class="small fw-semibold text-white text-truncate">${escapeHtml(m.sender_name)}</span>
                                            ${isSuperadmin
                                                ? `<span class="lobey-pill text-white" style="font-size:0.66rem;">Lobey Superadmin</span>`
                                                : `<span class="text-subtle-ink text-capitalize" style="font-size:0.7rem;">${escapeHtml(String(m.sender_role || 'staff').replace(/_/g, ' '))}</span>`}
                                        </div>
                                        <span class="text-subtle-ink tabular-nums flex-shrink-0" style="font-size:0.72rem;">${escapeHtml(formatRelativeTime(m.created_at_ms))}</span>
                                    </div>
                                    <div class="small text-muted-ink" style="white-space: pre-wrap; line-height: 1.62;">${escapeHtml(m.body)}</div>
                                </article>
                            `;
                        }).join('')}
                    </div>
                `);

                api.setFooter(navigator.onLine ? `
                    <form id="sup-reply-form" class="w-100 d-flex flex-column gap-2">
                        <textarea id="sup-reply-input" rows="2" required placeholder="Reply to Lobey Superadmins..." class="form-control lobey-input"></textarea>
                        <div class="d-flex justify-content-between align-items-center gap-2">
                            <span class="text-subtle-ink" style="font-size:0.74rem;">Delivered directly to Office Support Relay</span>
                            <div class="d-flex gap-2">
                                <button type="button" class="btn btn-ghost-minimal btn-sm px-3" data-drawer-close>Close</button>
                                <button type="submit" id="sup-reply-submit-btn" class="btn btn-primary-minimal btn-sm px-4">Send Reply</button>
                            </div>
                        </div>
                    </form>
                ` : `<div class="w-100">${renderOfflineGuardrail({ message: 'Connect to the internet to send a reply to Lobey Superadmins' })}</div>`);

                // Scroll thread to newest message
                requestAnimationFrame(() => {
                    api.bodyEl.scrollTop = api.bodyEl.scrollHeight;
                });

                api.bodyEl.querySelector('#sup-toggle-resolve-btn')?.addEventListener('click', async (ev) => {
                    const btn = ev.currentTarget;
                    const nextSt = isResolved ? 'open' : 'resolved';
                    setButtonLoading(btn, true, 'Updating...');
                    try {
                        const r = await fetch('/api/v1/support/tickets/status', {
                            method: 'POST',
                            headers: getTenantAuthHeaders(tenant.id),
                            body: JSON.stringify({
                                ticket_id: ticketId,
                                status: nextSt,
                                operator_id: operator?.id || 'terminal',
                                operator_name: operator?.full_name || 'School Staff'
                            })
                        });
                        if (!r.ok) throw new Error('Could not update ticket status.');
                        toast.success(nextSt === 'resolved' ? 'Ticket resolved' : 'Ticket reopened', `${tk.ticket_no} updated.`);
                        await fetchTickets({ silent: true });
                        draw();
                        await hydrateThread();
                    } catch (err) {
                        toast.error('Update failed', err.message);
                        setButtonLoading(btn, false);
                    }
                });

                api.footerEl.querySelector('#sup-reply-form')?.addEventListener('submit', async (ev) => {
                    ev.preventDefault();
                    const inp = api.footerEl.querySelector('#sup-reply-input');
                    const btn = api.footerEl.querySelector('#sup-reply-submit-btn');
                    const text = inp?.value.trim() || '';
                    if (text.length < 2) return;

                    setButtonLoading(btn, true, 'Sending...');
                    try {
                        const r = await fetch('/api/v1/support/tickets/reply', {
                            method: 'POST',
                            headers: getTenantAuthHeaders(tenant.id),
                            body: JSON.stringify({
                                ticket_id: ticketId,
                                body: text,
                                operator_id: operator?.id || 'terminal',
                                operator_name: operator?.full_name || 'School Staff',
                                operator_role: operator?.role || 'staff'
                            })
                        });
                        const out = await r.json();
                        if (!r.ok) throw new Error(out.error || 'Could not send reply.');
                        toast.success('Reply relayed', 'Your message has been delivered to Lobey Superadmins.');
                        await fetchTickets({ silent: true });
                        draw();
                        await hydrateThread();
                    } catch (err) {
                        toast.error('Reply failed', err.message);
                        setButtonLoading(btn, false);
                    }
                });

                // Refresh parent list badge cleanly since unread_for_school was cleared
                fetchTickets({ silent: true }).then(() => draw());
            } catch (err) {
                api.setBody(`<div class="lobey-banner lobey-banner--danger"><div class="small text-muted-ink">${escapeHtml(err.message)}</div></div>`);
            }
        }

        await hydrateThread();
    }

    function draw() {
        const q = searchQuery.trim().toLowerCase();
        const filtered = tickets.filter((t) => {
            if (statusFilter === 'active' && !['open', 'in_progress', 'waiting_school'].includes(t.status)) return false;
            if (statusFilter !== 'all' && statusFilter !== 'active' && t.status !== statusFilter) return false;
            if (!q) return true;
            return `${t.ticket_no} ${t.subject} ${t.category} ${t.created_by_name}`.toLowerCase().includes(q);
        });

        container.innerHTML = `<div id="support-workspace-root">
            <div class="d-flex flex-wrap justify-content-between align-items-end gap-3 mb-4">
                <div>
                    <h1 class="font-editorial display-6 text-white mb-0">Support Workspace</h1>
                </div>
                <div class="d-flex align-items-center gap-2 flex-wrap">
                    <button type="button" id="sup-refresh-btn" class="btn btn-ghost-minimal btn-sm px-3 py-2 d-inline-flex align-items-center gap-2" ${!navigator.onLine ? 'disabled' : ''}>
                        ${renderIcon('sync', { size: 14 })}<span>Refresh</span>
                    </button>
                    <button type="button" id="sup-new-ticket-btn" class="btn btn-primary-minimal btn-sm px-3 py-2 d-inline-flex align-items-center gap-2">
                        ${renderIcon('plus', { size: 15 })}<span>New Support Request</span>
                    </button>
                </div>
            </div>

            ${offlineQueued.length > 0 ? `
                <div class="mb-4">
                    ${renderOfflineGuardrail({
                        message: `${offlineQueued.length} support request${offlineQueued.length === 1 ? '' : 's'} saved on this device \u2014 will relay to Lobey Superadmins automatically when online`,
                        actionLabel: navigator.onLine ? 'Relay Now' : '',
                        actionId: 'sup-flush-queue-btn'
                    })}
                </div>
            ` : ''}

            <!-- Support Relay KPI Strip -->
            <div class="row g-3 mb-4 lobey-dashboard-grid">
                <div class="col-6 col-md-3">
                    <div class="lobey-kpi-card">
                        <div class="d-flex justify-content-between align-items-center gap-2 mb-1">
                            <span class="text-subtle-ink small">Active Relay</span>
                            <span class="lobey-kpi-icon">${renderIcon('sync', { size: 17 })}</span>
                        </div>
                        <div class="h4 fw-semibold text-white font-mono-subtle tabular-nums mb-0">${summary.active_count + summary.awaiting_school}</div>
                    </div>
                </div>
                <div class="col-6 col-md-3">
                    <div class="lobey-kpi-card">
                        <div class="d-flex justify-content-between align-items-center gap-2 mb-1">
                            <span class="text-subtle-ink small">Superadmin Replies</span>
                            <span class="lobey-kpi-icon">${renderIcon('message', { size: 17 })}</span>
                        </div>
                        <div class="h4 fw-semibold ${summary.unread_count > 0 ? 'text-warning' : 'text-white'} font-mono-subtle tabular-nums mb-0">${summary.unread_count} unread</div>
                    </div>
                </div>
                <div class="col-6 col-md-3">
                    <div class="lobey-kpi-card">
                        <div class="d-flex justify-content-between align-items-center gap-2 mb-1">
                            <span class="text-subtle-ink small">Awaiting School</span>
                            <span class="lobey-kpi-icon">${renderIcon('clock', { size: 17 })}</span>
                        </div>
                        <div class="h4 fw-semibold text-white font-mono-subtle tabular-nums mb-0">${summary.awaiting_school}</div>
                    </div>
                </div>
                <div class="col-6 col-md-3">
                    <div class="lobey-kpi-card">
                        <div class="d-flex justify-content-between align-items-center gap-2 mb-1">
                            <span class="text-subtle-ink small">Resolved</span>
                            <span class="lobey-kpi-icon">${renderIcon('check-circle', { size: 17 })}</span>
                        </div>
                        <div class="h4 fw-semibold text-success font-mono-subtle tabular-nums mb-0">${summary.resolved_count}</div>
                    </div>
                </div>
            </div>

            <!-- Tickets Ledger Card -->
            <div class="surface-card p-3 p-md-4">
                <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
                    <div class="d-flex flex-wrap align-items-center gap-2 flex-grow-1">
                        <div class="lobey-search-pill flex-grow-1" style="max-width: 300px;">
                            ${renderIcon('search', { size: 15, className: 'text-subtle-ink' })}
                            <input id="sup-search-input" type="search" value="${escapeHtml(searchQuery)}" placeholder="Search ticket #, subject..." />
                        </div>
                        <button type="button" class="btn btn-ghost-minimal btn-sm d-md-none d-inline-flex align-items-center gap-2 lobey-filter-toggle-btn" data-bs-toggle="collapse" data-bs-target="#sup-filters-col" aria-expanded="false" aria-controls="sup-filters-col">
                            <span>Filters</span>
                            <i class="fa-solid fa-chevron-down lobey-chevron" aria-hidden="true"></i>
                        </button>
                        <div class="collapse d-md-block" id="sup-filters-col">
                            <div class="lobey-subtabs mt-2 mt-md-0" role="tablist">
                                ${[
                                    ['all', 'All'],
                                    ['active', 'Active'],
                                    ['waiting_school', 'Replied'],
                                    ['resolved', 'Resolved']
                                ].map(([id, lbl]) => `
                                    <button type="button" class="lobey-subtab ${statusFilter === id ? 'active' : ''}" data-sup-filter="${id}">${lbl}</button>
                                `).join('')}
                            </div>
                        </div>
                    </div>
                    <span class="small text-subtle-ink tabular-nums">${filtered.length} request${filtered.length === 1 ? '' : 's'}</span>
                </div>

                ${filtered.length === 0 ? renderEmptyState({
                    icon: 'help-circle',
                    title: tickets.length === 0 ? 'No support requests yet' : 'No matching support requests',
                    description: tickets.length === 0
                        ? 'Need help with billing, offline sync, report cards, or terminal PINs? Open a request to relay directly to the Lobey Superadmin team.'
                        : 'Try clearing your search or switching status filters.',
                    ctaLabel: tickets.length === 0 ? 'New Support Request' : '',
                    ctaId: tickets.length === 0 ? 'sup-empty-new-btn' : ''
                }) : `
                    <div class="lobey-grid-scroll">
                        <table class="lobey-table">
                            <thead>
                                <tr>
                                    <th class="sticky-col" style="min-width: 220px;">Ticket &amp; Subject</th>
                                    <th>Category</th>
                                    <th>Priority</th>
                                    <th>Status</th>
                                    <th class="text-end">Last Activity</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${filtered.map((t) => `
                                    <tr class="sup-ticket-row" data-ticket-id="${escapeHtml(t.id)}" style="cursor:pointer;">
                                        <td class="sticky-col">
                                            <div class="d-flex align-items-center gap-2">
                                                ${t.unread_for_school ? `<span class="status-dot offline" title="New Superadmin reply"></span>` : ''}
                                                <span class="font-mono-subtle tabular-nums text-muted-ink">${escapeHtml(t.ticket_no)}</span>
                                                <span class="small fw-semibold text-white text-truncate" style="max-width: 240px;">${escapeHtml(t.subject)}</span>
                                            </div>
                                            <div class="text-subtle-ink text-truncate mt-1" style="font-size:0.74rem; max-width: 320px;">
                                                ${escapeHtml(t.last_message_preview || `Opened by ${t.created_by_name}`)}
                                            </div>
                                        </td>
                                        <td class="small text-muted-ink">${escapeHtml(CATEGORY_META[t.category]?.label || t.category)}</td>
                                        <td>${priorityBadgeHtml(t.priority)}</td>
                                        <td>${statusBadgeHtml(t.status)}</td>
                                        <td class="text-end font-mono-subtle tabular-nums text-subtle-ink">${escapeHtml(formatRelativeTime(t.last_message_at))}</td>
                                    </tr>
                                `).join('')}
                            </tbody>
                        </table>
                    </div>
                `}
            </div>
        </div>
        `;

        container.querySelector('#sup-new-ticket-btn')?.addEventListener('click', (e) => openNewTicketDrawer(e.currentTarget));
        container.querySelector('#sup-empty-new-btn')?.addEventListener('click', (e) => openNewTicketDrawer(e.currentTarget));
        container.querySelector('#sup-refresh-btn')?.addEventListener('click', async (e) => {
            const btn = e.currentTarget;
            setButtonLoading(btn, true, 'Refreshing...');
            await fetchTickets();
            draw();
        });
        container.querySelector('#sup-flush-queue-btn')?.addEventListener('click', async () => {
            await fetchTickets();
            draw();
        });

        container.querySelector('#sup-search-input')?.addEventListener('input', (e) => {
            searchQuery = e.target.value;
            draw();
            const el = container.querySelector('#sup-search-input');
            if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
        });

        container.querySelectorAll('[data-sup-filter]').forEach((btn) => {
            btn.addEventListener('click', () => {
                statusFilter = btn.dataset.supFilter;
                draw();
            });
        });

        container.querySelectorAll('.sup-ticket-row').forEach((row) => {
            row.addEventListener('click', () => openTicketThreadDrawer(row.dataset.ticketId, row));
        });
    }

    if (container.__supportPollTimer) {
        clearInterval(container.__supportPollTimer);
        container.__supportPollTimer = null;
    }

    container.innerHTML = renderSupportWorkspaceSkeleton();
    await fetchTickets({ silent: true });
    draw();

    // Gentle auto-relay poll strictly while #support-workspace-root stays connected
    pollTimer = setInterval(async () => {
        const rootEl = container.querySelector('#support-workspace-root');
        if (!rootEl || !rootEl.isConnected) {
            clearInterval(pollTimer);
            if (container.__supportPollTimer === pollTimer) container.__supportPollTimer = null;
            return;
        }
        if (navigator.onLine && !activeThreadId) {
            await fetchTickets({ silent: true });
            const stillMounted = container.querySelector('#support-workspace-root');
            if (stillMounted && stillMounted.isConnected && !activeThreadId) draw();
        }
    }, 20000);
    container.__supportPollTimer = pollTimer;
}
