import { db } from '../db.js';
import { escapeHtml, buildMonogramFaviconUrl } from './components.js';
import { renderIcon } from './icons.js';
import { openDrawer } from './overlays.js';
import { toast } from './notifications.js';

const MAX_STORED_NOTIFICATIONS = 150;
const DESKTOP_PREF_KEY = 'lobey-desktop-notifications';
const SOUND_PREF_KEY = 'lobey-notif-sound';

const CATEGORY_META = {
    all:       { label: 'All',       icon: 'bell' },
    unread:    { label: 'Unread',    icon: 'sparkles' },
    academics: { label: 'Academics', icon: 'academics' },
    bursary:   { label: 'Bursary',   icon: 'bursary' },
    sync:      { label: 'Sync',      icon: 'sync' },
    security:  { label: 'Security',  icon: 'shield-check' },
    system:    { label: 'System',    icon: 'info' }
};

function inferCategory(title = '', message = '', variant = 'info') {
    const text = `${title} ${message}`.toLowerCase();
    if (variant === 'sync' || /sync|offline|outbox|connectivity|reconnect|queue|conflict/.test(text)) return 'sync';
    if (/receipt|fee|bursary|invoice|paystack|mono|ledger|payment|billing|plan/.test(text)) return 'bursary';
    if (/grade|score|report|broadsheet|exam|cbt|attendance|student|class|section|promot|result|pin checker/.test(text)) return 'academics';
    if (/pin|password|terminal|lock|security|rbac|staff|permission|login|sign/.test(text)) return 'security';
    return 'system';
}

function inferRoute(category, title = '', message = '') {
    const text = `${title} ${message}`.toLowerCase();
    if (/report card|broadsheet/.test(text)) return '/report-cards';
    if (/cbt|exam/.test(text)) return '/cbt';
    if (/bursary|receipt|ledger|fee/.test(text)) return '/bursary';
    if (/checkout|paystack|mono/.test(text)) return '/checkout';
    if (/csv|import|export|conflict|outbox/.test(text)) return '/data-tools';
    if (/profile|avatar|password/.test(text)) return '/profile';
    if (/staff|rbac|permission/.test(text)) return '/staff';
    if (/website|branding|crest|logo|plan/.test(text)) return '/settings';
    if (/student|directory|admit/.test(text)) return '/directory';
    if (/grade|score|attendance|academic/.test(text)) return '/academics';
    if (category === 'sync') return '/data-tools?tab=sync';
    return null;
}

function formatRelativeTime(ms) {
    const diff = Math.max(0, Date.now() - Number(ms || 0));
    const sec = Math.floor(diff / 1000);
    if (sec < 45) return 'Just now';
    const min = Math.floor(sec / 60);
    if (min < 60) return `${min}m ago`;
    const hr = Math.floor(min / 60);
    if (hr < 24) return `${hr}h ago`;
    const day = Math.floor(hr / 24);
    if (day < 7) return `${day}d ago`;
    return new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function playSubtleChime() {
    if (localStorage.getItem(SOUND_PREF_KEY) !== '1') return;
    try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(660, ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.09);
        gain.gain.setValueAtTime(0.0001, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.06, ctx.currentTime + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.22);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.24);
        setTimeout(() => ctx.close?.().catch?.(() => {}), 350);
    } catch {
        // Ignore audio context restrictions
    }
}

/**
 * ============================================================================
 * LOBEY OS — OFFLINE-FIRST NOTIFICATION SERVICE & NOTIFICATION CENTER
 * Persistent IndexedDB history, live unread badge sync, automatic toast capture,
 * desktop Browser Notifications (stamped with school crest), and slide-over UI.
 * ============================================================================
 */
class LobeyNotificationService {
    constructor() {
        this.tenant = null;
        this.operator = null;
        this.navigateTo = null;
        this.activeFilter = 'all';
        this._subscribers = new Set();
        this._drawerController = null;
        this._drawerRenderFn = null;
        this._toastHooked = false;
        this._recentDedupe = new Map();
    }

    init({ tenant, operator = null, navigateTo = null } = {}) {
        this.tenant = tenant || null;
        this.operator = operator || null;
        this.navigateTo = navigateTo || this.navigateTo;

        if (!this._toastHooked) {
            this._toastHooked = true;
            toast.onShow((payload) => {
                if (!this.tenant?.id) return;
                this.record({
                    title: payload.title,
                    message: payload.message,
                    variant: payload.variant || 'info',
                    category: payload.category || null,
                    route: payload.route || null,
                    actionLabel: payload.actionLabel || null,
                    dedupeKey: payload.dedupeKey || null,
                    showToast: false,
                    desktop: payload.variant === 'error' || payload.variant === 'warning'
                });
            });
        }

        this._ingestSystemFeeds().then(() => this.refreshBadges());
    }

    onChange(cb) {
        if (typeof cb !== 'function') return () => {};
        this._subscribers.add(cb);
        return () => this._subscribers.delete(cb);
    }

    _notifySubscribers() {
        this.refreshBadges();
        if (typeof this._drawerRenderFn === 'function') {
            this._drawerRenderFn();
        }
        for (const fn of this._subscribers) {
            try { fn(); } catch { /* noop */ }
        }
    }

    _getIconForDesktop() {
        const logo = this.tenant?.document_branding?.logo_data_url;
        if (logo && String(logo).startsWith('data:image/')) return logo;
        return buildMonogramFaviconUrl(
            this.tenant?.school_name || 'L',
            this.tenant?.document_branding?.accent_color || '#14171D'
        );
    }

    isDesktopSupported() {
        return typeof window !== 'undefined' && 'Notification' in window;
    }

    isDesktopEnabled() {
        return (
            this.isDesktopSupported() &&
            window.Notification.permission === 'granted' &&
            localStorage.getItem(DESKTOP_PREF_KEY) !== '0'
        );
    }

    async requestDesktopPermission() {
        if (!this.isDesktopSupported()) {
            toast.warning('Not supported', 'This browser does not support native desktop notifications.', { record: false });
            return false;
        }
        if (window.Notification.permission === 'denied') {
            toast.warning('Permission blocked', 'Browser notifications are blocked in site settings for this domain.', { record: false });
            return false;
        }
        const perm = window.Notification.permission === 'granted'
            ? 'granted'
            : await window.Notification.requestPermission();
        if (perm === 'granted') {
            localStorage.setItem(DESKTOP_PREF_KEY, '1');
            this._sendBrowserNotification('Desktop alerts enabled', `You will now receive important alerts for ${this.tenant?.school_name || 'Lobey OS'}.`);
            this._notifySubscribers();
            return true;
        }
        return false;
    }

    setDesktopEnabled(enabled) {
        localStorage.setItem(DESKTOP_PREF_KEY, enabled ? '1' : '0');
        this._notifySubscribers();
    }

    isSoundEnabled() {
        return localStorage.getItem(SOUND_PREF_KEY) === '1';
    }

    setSoundEnabled(enabled) {
        localStorage.setItem(SOUND_PREF_KEY, enabled ? '1' : '0');
        if (enabled) playSubtleChime();
        this._notifySubscribers();
    }

    _sendBrowserNotification(title, message = '', route = null) {
        if (!this.isDesktopEnabled()) return;
        try {
            const n = new window.Notification(title, {
                body: message || '',
                icon: this._getIconForDesktop(),
                badge: this._getIconForDesktop(),
                tag: `lobey-${this.tenant?.id || 'os'}-${title}`
            });
            n.onclick = () => {
                window.focus();
                if (route && typeof this.navigateTo === 'function') {
                    this.navigateTo(route);
                }
                n.close();
            };
        } catch {
            // Ignore browser notification exceptions on unsupported mobile webviews
        }
    }

    /**
     * Send a notification to the user: stores in IndexedDB, updates unread badges,
     * optionally fires an inline toast, plays subtle chime, and triggers desktop alert.
     */
    async notify({
        title,
        message = '',
        variant = 'info',
        category = null,
        route = null,
        actionLabel = null,
        dedupeKey = null,
        showToast = true,
        desktop = true,
        playSound = true
    } = {}) {
        if (!title) return null;
        if (showToast) {
            toast.show({
                title,
                message,
                variant,
                dedupeKey,
                record: false // recorded directly below with full metadata
            });
        }
        return this.record({
            title,
            message,
            variant,
            category,
            route,
            actionLabel,
            dedupeKey,
            desktop,
            playSound
        });
    }

    async record({
        title,
        message = '',
        variant = 'info',
        category = null,
        route = null,
        actionLabel = null,
        dedupeKey = null,
        desktop = false,
        playSound = false
    } = {}) {
        if (!title || !this.tenant?.id || !db.notifications) return null;

        // Avoid noisy duplicate logs within a 4-second burst window
        const burstKey = dedupeKey || `${variant}:${title}:${message}`;
        const lastTs = this._recentDedupe.get(burstKey) || 0;
        const now = Date.now();
        if (now - lastTs < 4000) return null;
        this._recentDedupe.set(burstKey, now);

        const resolvedCat = category || inferCategory(title, message, variant);
        const resolvedRoute = route !== undefined && route !== null ? route : inferRoute(resolvedCat, title, message);
        const id = dedupeKey ? `notif_${this.tenant.id}_${dedupeKey}` : `notif_${now}_${Math.random().toString(36).slice(2, 7)}`;

        const item = {
            id,
            tenant_id: this.tenant.id,
            user_id: this.operator?.id || 'all',
            title: String(title),
            message: String(message || ''),
            variant: String(variant || 'info'),
            category: resolvedCat,
            route: resolvedRoute,
            action_label: actionLabel || (resolvedRoute ? 'Open' : ''),
            read: 0,
            created_at: now
        };

        try {
            await db.notifications.put(item);
            await this._pruneOld();
        } catch {
            return null;
        }

        if (playSound && !item.read) playSubtleChime();
        if (desktop && !item.read) this._sendBrowserNotification(item.title, item.message, item.route);

        this._notifySubscribers();
        return item;
    }

    async _pruneOld() {
        if (!this.tenant?.id || !db.notifications) return;
        const all = await db.notifications.where('tenant_id').equals(this.tenant.id).sortBy('created_at');
        if (all.length > MAX_STORED_NOTIFICATIONS) {
            const toRemove = all.slice(0, all.length - MAX_STORED_NOTIFICATIONS).map((n) => n.id);
            await db.notifications.bulkDelete(toRemove);
        }
    }

    async _ingestSystemFeeds() {
        if (!this.tenant?.id || !db.notifications) return;

        // 1. Ingest active Platform Broadcast Banners once per banner ID
        const banners = Array.isArray(this.tenant.platform_banners) ? this.tenant.platform_banners : [];
        for (const b of banners) {
            if (!b?.id) continue;
            const key = `banner_${b.id}`;
            const id = `notif_${this.tenant.id}_${key}`;
            const exists = await db.notifications.get(id).catch(() => null);
            if (!exists) {
                await db.notifications.put({
                    id,
                    tenant_id: this.tenant.id,
                    user_id: 'all',
                    title: b.title || 'Platform Notice',
                    message: b.message || '',
                    variant: b.severity === 'danger' ? 'error' : (b.severity === 'warning' ? 'warning' : 'info'),
                    category: 'system',
                    route: b.cta_url && String(b.cta_url).startsWith('/') ? b.cta_url : null,
                    action_label: b.cta_label || '',
                    read: 0,
                    created_at: b.created_at ? Date.parse(b.created_at) || Date.now() : Date.now()
                });
            }
        }

        // 2. Surface unresolved sync errors if any exist
        try {
            const errs = await db.sync_errors.where('tenant_id').equals(this.tenant.id).toArray();
            if (errs.length > 0) {
                const errId = `notif_${this.tenant.id}_sync_errors_active`;
                const existing = await db.notifications.get(errId).catch(() => null);
                if (!existing) {
                    await db.notifications.put({
                        id: errId,
                        tenant_id: this.tenant.id,
                        user_id: 'all',
                        title: `${errs.length} sync item(s) need attention`,
                        message: 'Open Data & Sync Inspector to retry or resolve queued offline mutations.',
                        variant: 'warning',
                        category: 'sync',
                        route: '/data-tools?tab=sync',
                        action_label: 'Inspect Outbox',
                        read: 0,
                        created_at: Date.now()
                    });
                }
            }
        } catch { /* noop */ }
    }

    async list({ filter = 'all' } = {}) {
        if (!this.tenant?.id || !db.notifications) return [];
        const rows = await db.notifications
            .where('tenant_id')
            .equals(this.tenant.id)
            .toArray();
        const opId = this.operator?.id || 'all';
        const scoped = rows
            .filter((r) => r.user_id === 'all' || r.user_id === opId)
            .sort((a, b) => Number(b.created_at || 0) - Number(a.created_at || 0));

        if (filter === 'unread') return scoped.filter((r) => !r.read);
        if (filter && filter !== 'all') return scoped.filter((r) => r.category === filter);
        return scoped;
    }

    async getUnreadCount() {
        const items = await this.list({ filter: 'unread' });
        return items.length;
    }

    async markRead(id) {
        if (!id || !db.notifications) return;
        await db.notifications.update(id, { read: 1 });
        this._notifySubscribers();
    }

    async markAllRead() {
        const unread = await this.list({ filter: 'unread' });
        if (unread.length === 0) return;
        await Promise.all(unread.map((n) => db.notifications.update(n.id, { read: 1 })));
        this._notifySubscribers();
    }

    async remove(id) {
        if (!id || !db.notifications) return;
        await db.notifications.delete(id);
        this._notifySubscribers();
    }

    async clearAll() {
        const items = await this.list({ filter: 'all' });
        if (items.length === 0) return;
        await db.notifications.bulkDelete(items.map((n) => n.id));
        this._notifySubscribers();
    }

    async refreshBadges() {
        const count = await this.getUnreadCount();
        document.querySelectorAll('[data-notif-badge]').forEach((badge) => {
            if (count > 0) {
                badge.textContent = count > 99 ? '99+' : String(count);
                badge.classList.remove('d-none');
            } else {
                badge.textContent = '';
                badge.classList.add('d-none');
            }
        });
        document.querySelectorAll('#os-notif-btn').forEach((btn) => {
            btn.setAttribute('aria-label', count > 0 ? `Notifications (${count} unread)` : 'Notifications');
        });
    }

    /**
     * Open the slide-over / mobile bottom-sheet Notification Center Drawer
     */
    async openCenter() {
        if (this._drawerController) {
            this._drawerController.close();
            this._drawerController = null;
            this._drawerRenderFn = null;
            return;
        }

        const schoolName = this.tenant?.school_name || 'Lobey OS';
        const isAdmin = ['school_owner', 'principal'].includes(String(this.operator?.role || ''));

        const drawer = openDrawer({
            title: 'Notification Center',
            subtitle: `${schoolName} · Live & Offline Activity Feed`,
            kicker: 'ACTIVITY & ALERTS',
            icon: 'bell',
            size: 'md',
            expandable: true,
            menuItems: [
                {
                    label: 'Mark All as Read',
                    icon: 'check',
                    onSelect: () => {
                        this.markAllRead();
                    }
                },
                {
                    label: 'Clear History',
                    icon: 'trash',
                    danger: true,
                    onSelect: () => {
                        this.clearAll();
                    }
                }
            ],
            bodyHtml: `<div id="lobey-notif-center-host"></div>`,
            footerHtml: `
                <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 w-100">
                    <button type="button" id="notif-mark-all-btn" class="btn btn-ghost-minimal btn-sm px-3">Mark all read</button>
                    <button type="button" id="notif-clear-all-btn" class="btn btn-ghost-minimal btn-sm px-3 text-danger">Clear history</button>
                </div>
            `,
            onClose: () => {
                this._drawerController = null;
                this._drawerRenderFn = null;
            },
            onMount: (drawerEl, ctrl) => {
                const host = drawerEl.querySelector('#lobey-notif-center-host');

                const renderFeed = async () => {
                    if (!host || !host.isConnected) return;
                    // Preserve any open composer draft across background live feed refreshes
                    const prevComposer = host.querySelector('.lobey-notif-composer');
                    const composerWasOpen = Boolean(prevComposer?.open);
                    const prevForm = host.querySelector('#notif-compose-form');
                    const draftTitle = prevForm?.querySelector('[name="title"]')?.value || '';
                    const draftMsg = prevForm?.querySelector('[name="message"]')?.value || '';
                    const draftCat = prevForm?.querySelector('[name="category"]')?.value || 'system';
                    const focusedFieldName = document.activeElement?.closest?.('#notif-compose-form')
                        ? document.activeElement.getAttribute('name')
                        : null;
                    const selStart = focusedFieldName ? document.activeElement?.selectionStart : null;
                    const selEnd = focusedFieldName ? document.activeElement?.selectionEnd : null;

                    const [allItems, visibleItems] = await Promise.all([
                        this.list({ filter: 'all' }),
                        this.list({ filter: this.activeFilter })
                    ]);
                    const unreadCount = allItems.filter((i) => !i.read).length;
                    const desktopSupported = this.isDesktopSupported();
                    const desktopOn = this.isDesktopEnabled();
                    const soundOn = this.isSoundEnabled();

                    const filters = ['all', 'unread', 'academics', 'bursary', 'sync', 'security', 'system'];

                    host.innerHTML = `
                        <!-- Quick Preferences Strip -->
                        <div class="surface-inset p-3 mb-3">
                            <div class="d-flex flex-wrap align-items-center justify-content-between gap-2">
                                <div class="d-flex flex-wrap align-items-center gap-2">
                                    ${desktopSupported ? `
                                        <button type="button" id="notif-desktop-toggle" class="lobey-pill ${desktopOn ? 'text-success' : 'text-muted-ink'}" style="cursor:pointer;">
                                            ${renderIcon('bell', { size: 13 })}
                                            <span>Desktop Alerts: ${desktopOn ? 'On' : 'Off'}</span>
                                        </button>
                                    ` : ''}
                                    <button type="button" id="notif-sound-toggle" class="lobey-pill ${soundOn ? 'text-white' : 'text-muted-ink'}" style="cursor:pointer;">
                                        ${renderIcon('music', { size: 13 })}
                                        <span>Chime: ${soundOn ? 'On' : 'Muted'}</span>
                                    </button>
                                </div>
                                <button type="button" id="notif-test-btn" class="btn btn-ghost-minimal btn-sm py-1 px-2" style="font-size:0.72rem;">
                                    Test Alert
                                </button>
                            </div>
                        </div>

                        ${isAdmin ? `
                            <details class="lobey-notif-composer mb-3" ${composerWasOpen ? 'open' : ''}>
                                <summary class="small fw-medium text-white d-flex align-items-center justify-content-between">
                                    <span class="d-inline-flex align-items-center gap-2">
                                        ${renderIcon('megaphone', { size: 14 })}
                                        <span>Post Terminal Reminder / Notice</span>
                                    </span>
                                    <span class="text-subtle-ink">${renderIcon('chevron-down', { size: 13 })}</span>
                                </summary>
                                <form id="notif-compose-form" class="mt-3 d-flex flex-column gap-2">
                                    <input name="title" required maxlength="100" value="${escapeHtml(draftTitle)}" class="form-control form-control-sm lobey-input" placeholder="Reminder title (e.g. Staff briefing at 2:00 PM)" />
                                    <textarea name="message" rows="2" maxlength="260" class="form-control form-control-sm lobey-input" placeholder="Optional details for operators on this terminal...">${escapeHtml(draftMsg)}</textarea>
                                    <div class="d-flex align-items-center justify-content-between gap-2">
                                        <select name="category" class="form-select form-select-sm lobey-input" style="max-width:160px;">
                                            <option value="system" ${draftCat === 'system' ? 'selected' : ''}>System</option>
                                            <option value="academics" ${draftCat === 'academics' ? 'selected' : ''}>Academics</option>
                                            <option value="bursary" ${draftCat === 'bursary' ? 'selected' : ''}>Bursary</option>
                                            <option value="security" ${draftCat === 'security' ? 'selected' : ''}>Security</option>
                                        </select>
                                        <button type="submit" class="btn btn-primary-minimal btn-sm px-3">Send Notice</button>
                                    </div>
                                </form>
                            </details>
                        ` : ''}

                        <!-- Category Filter Pills -->
                        <div class="lobey-subtabs mb-3" role="tablist" aria-label="Filter notifications">
                            ${filters.map((key) => {
                                const meta = CATEGORY_META[key];
                                const cnt = key === 'unread' ? unreadCount : (key === 'all' ? allItems.length : 0);
                                const isActive = this.activeFilter === key;
                                return `
                                    <button type="button" class="lobey-subtab notif-filter-btn ${isActive ? 'active' : ''}" role="tab" aria-selected="${isActive}" data-nfilter="${key}">
                                        ${escapeHtml(meta.label)}${cnt > 0 && (key === 'unread' || key === 'all') ? ` (${cnt})` : ''}
                                    </button>
                                `;
                            }).join('')}
                        </div>

                        <!-- Notification Feed -->
                        ${visibleItems.length === 0 ? `
                            <div class="text-center py-5 px-3">
                                <div class="lobey-empty-icon mx-auto mb-3">${renderIcon('bell', { size: 22 })}</div>
                                <div class="fw-semibold text-white mb-1">${this.activeFilter === 'unread' ? 'All caught up' : 'No notifications yet'}</div>
                                <div class="small text-muted-ink">
                                    ${this.activeFilter === 'unread'
                                        ? 'You have no unread notifications in this workspace.'
                                        : 'Sync updates, bursary receipts, academic milestones, and system notices will appear here.'}
                                </div>
                            </div>
                        ` : `
                            <div class="lobey-notif-list">
                                ${visibleItems.map((n) => `
                                    <article class="lobey-notif-item ${n.read ? 'is-read' : 'is-unread'}" data-nid="${escapeHtml(n.id)}">
                                        <div class="lobey-notif-dot lobey-notif-dot--${escapeHtml(n.variant || 'info')}" aria-hidden="true"></div>
                                        <div class="flex-grow-1 min-w-0">
                                            <div class="d-flex align-items-start justify-content-between gap-2 mb-1">
                                                <div class="small fw-semibold text-white">${escapeHtml(n.title)}</div>
                                                <span class="text-subtle-ink font-mono-subtle flex-shrink-0" style="font-size:0.68rem;">${escapeHtml(formatRelativeTime(n.created_at))}</span>
                                            </div>
                                            ${n.message ? `<div class="small text-muted-ink mb-2" style="line-height:1.48;">${escapeHtml(n.message)}</div>` : ''}
                                            <div class="d-flex flex-wrap align-items-center justify-content-between gap-2">
                                                <span class="lobey-pill text-capitalize" style="font-size:0.66rem;padding:0.08rem 0.45rem;">${escapeHtml(n.category || 'system')}</span>
                                                <div class="d-flex align-items-center gap-2">
                                                    ${n.route && typeof this.navigateTo === 'function' ? `
                                                        <button type="button" class="btn btn-link p-0 small text-white text-decoration-none notif-open-route" data-nid="${escapeHtml(n.id)}" data-route="${escapeHtml(n.route)}" style="font-size:0.74rem;">
                                                            ${escapeHtml(n.action_label || 'Open')} →
                                                        </button>
                                                    ` : ''}
                                                    ${!n.read ? `
                                                        <button type="button" class="btn btn-link p-0 small text-subtle-ink text-decoration-none notif-mark-one" data-nid="${escapeHtml(n.id)}" style="font-size:0.72rem;">
                                                            Mark read
                                                        </button>
                                                    ` : ''}
                                                    <button type="button" class="btn btn-link p-0 text-subtle-ink notif-del-one" data-nid="${escapeHtml(n.id)}" aria-label="Remove notification" title="Dismiss">
                                                        ${renderIcon('x', { size: 13 })}
                                                    </button>
                                                </div>
                                            </div>
                                        </div>
                                    </article>
                                `).join('')}
                            </div>
                        `}
                    `;

                    if (focusedFieldName) {
                        const restored = host.querySelector(`#notif-compose-form [name="${CSS.escape(focusedFieldName)}"]`);
                        if (restored) {
                            restored.focus({ preventScroll: true });
                            if (typeof selStart === 'number' && typeof restored.setSelectionRange === 'function') {
                                try { restored.setSelectionRange(selStart, selEnd ?? selStart); } catch {}
                            }
                        }
                    }

                    host.querySelector('#notif-desktop-toggle')?.addEventListener('click', async () => {
                        if (this.isDesktopEnabled()) {
                            this.setDesktopEnabled(false);
                        } else {
                            await this.requestDesktopPermission();
                        }
                    });

                    host.querySelector('#notif-sound-toggle')?.addEventListener('click', () => {
                        this.setSoundEnabled(!this.isSoundEnabled());
                    });

                    host.querySelector('#notif-test-btn')?.addEventListener('click', () => {
                        this.notify({
                            title: 'Notification service active',
                            message: `Live alerts and offline notification logging are working for ${schoolName}.`,
                            variant: 'success',
                            category: 'system',
                            showToast: true,
                            desktop: true,
                            playSound: true
                        });
                    });

                    host.querySelector('#notif-compose-form')?.addEventListener('submit', async (e) => {
                        e.preventDefault();
                        const submitForm = e.currentTarget;
                        if (submitForm.dataset.submitting === '1') return;
                        submitForm.dataset.submitting = '1';
                        const submitBtn = submitForm.querySelector('[type="submit"]');
                        if (submitBtn) submitBtn.disabled = true;
                        try {
                        const fd = new FormData(e.target);
                        const title = String(fd.get('title') || '').trim();
                        const message = String(fd.get('message') || '').trim();
                        const category = String(fd.get('category') || 'system');
                        if (!title) return;
                        await this.notify({
                            title,
                            message,
                            variant: 'info',
                            category,
                            showToast: true,
                            desktop: true,
                            playSound: true
                        });
                        e.target.reset();
                        } finally {
                            delete submitForm.dataset.submitting;
                            if (submitBtn) submitBtn.disabled = false;
                        }
                    });

                    host.querySelectorAll('.notif-filter-btn').forEach((btn) => {
                        btn.addEventListener('click', () => {
                            this.activeFilter = btn.dataset.nfilter || 'all';
                            renderFeed();
                        });
                    });

                    host.querySelectorAll('.notif-mark-one').forEach((btn) => {
                        btn.addEventListener('click', () => this.markRead(btn.dataset.nid));
                    });

                    host.querySelectorAll('.notif-del-one').forEach((btn) => {
                        btn.addEventListener('click', () => this.remove(btn.dataset.nid));
                    });

                    host.querySelectorAll('.notif-open-route').forEach((btn) => {
                        btn.addEventListener('click', async () => {
                            const route = btn.dataset.route;
                            await this.markRead(btn.dataset.nid);
                            ctrl.close();
                            if (route) this.navigateTo?.(route);
                        });
                    });
                };

                this._drawerRenderFn = renderFeed;
                renderFeed();

                drawerEl.querySelector('#notif-mark-all-btn')?.addEventListener('click', () => this.markAllRead());
                drawerEl.querySelector('#notif-clear-all-btn')?.addEventListener('click', () => this.clearAll());
            }
        });

        this._drawerController = drawer;
    }
}

export const notificationService = new LobeyNotificationService();
