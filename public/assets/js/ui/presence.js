import { db } from '../db.js';
import { escapeHtml } from './components.js';

const HEARTBEAT_INTERVAL_MS = 30_000; // 30s server heartbeat
const IDLE_AWAY_MS = 5 * 60 * 1000;   // 5m without interaction -> away
const SYNC_CHANNEL_NAME = 'lobey_session_sync';
const RECENT_WORKSPACES_KEY = 'lobey_recent_workspaces';
const OFFICE_TOKEN_KEY = 'lobey_office_jwt';

export const PRESENCE_META = {
    online:  { label: 'Online',  dotClass: 'is-online',  pillClass: 'is-online',  desc: 'Active and reachable' },
    away:    { label: 'Away',    dotClass: 'is-away',    pillClass: 'is-away',    desc: 'Idle or background tab' },
    busy:    { label: 'Busy',    dotClass: 'is-busy',    pillClass: 'is-busy',    desc: 'Do not disturb' },
    offline: { label: 'Offline', dotClass: 'is-offline', pillClass: 'is-offline', desc: 'Not connected' }
};

export function normalizePresenceStatus(status) {
    const s = String(status || 'offline').toLowerCase().trim();
    return PRESENCE_META[s] ? s : 'offline';
}

export function formatHeartbeatAgo(tsMs) {
    const ts = Number(tsMs || 0);
    if (!ts) return 'No heartbeat yet';
    const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (diffSec < 10) return 'just now';
    if (diffSec < 60) return `${diffSec}s ago`;
    const mins = Math.floor(diffSec / 60);
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    const days = Math.floor(hrs / 24);
    return `${days}d ago`;
}

export function renderPresenceDot(status = 'offline', extraClass = '') {
    const s = normalizePresenceStatus(status);
    const meta = PRESENCE_META[s];
    return `<span class="lobey-presence-dot ${meta.dotClass} ${extraClass}" role="img" title="${escapeHtml(meta.label)}" aria-label="${escapeHtml(meta.label)}"></span>`;
}

export function renderPresenceBadge(status = 'offline', { heartbeatMs = null, showHeartbeat = false } = {}) {
    const s = normalizePresenceStatus(status);
    const meta = PRESENCE_META[s];
    const hbText = showHeartbeat && heartbeatMs ? ` \u00b7 ${formatHeartbeatAgo(heartbeatMs)}` : '';
    return `
        <span class="lobey-presence-pill ${meta.pillClass}">
            <span class="lobey-presence-dot ${meta.dotClass}" aria-hidden="true"></span>
            <span>${escapeHtml(meta.label)}${escapeHtml(hbText)}</span>
        </span>
    `;
}

export function getOrCreateSessionId(tenantId, operatorId) {
    const key = `lobey_sid_${tenantId || 'platform'}_${operatorId || 'anon'}`;
    let sid = sessionStorage.getItem(key);
    if (!sid) {
        sid = (typeof crypto !== 'undefined' && crypto.randomUUID)
            ? crypto.randomUUID()
            : `sid-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
        sessionStorage.setItem(key, sid);
    }
    return sid;
}

export function setSessionId(tenantId, operatorId, sessionId) {
    if (!sessionId) return;
    const key = `lobey_sid_${tenantId || 'platform'}_${operatorId || 'anon'}`;
    sessionStorage.setItem(key, sessionId);
}

export function clearSessionId(tenantId, operatorId) {
    const key = `lobey_sid_${tenantId || 'platform'}_${operatorId || 'anon'}`;
    sessionStorage.removeItem(key);
}

export function rememberRecentWorkspace({ subdomain, schoolName, workspaceUrl }) {
    if (!subdomain) return;
    try {
        const list = getRecentWorkspaces().filter((w) => w.subdomain !== subdomain);
        list.unshift({
            subdomain,
            school_name: schoolName || subdomain,
            workspace_url: workspaceUrl || '',
            visited_at: Date.now()
        });
        localStorage.setItem(RECENT_WORKSPACES_KEY, JSON.stringify(list.slice(0, 4)));
    } catch { /* ignore storage quota errors */ }
}

export function getRecentWorkspaces() {
    try {
        const raw = localStorage.getItem(RECENT_WORKSPACES_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

// ============================================================================
// CROSS-TAB SESSION SYNC (BroadcastChannel + localStorage fallback)
// ============================================================================
let syncChannel = null;
try {
    if (typeof BroadcastChannel !== 'undefined') {
        syncChannel = new BroadcastChannel(SYNC_CHANNEL_NAME);
    }
} catch {
    syncChannel = null;
}

export function broadcastSessionEvent(type, payload = {}) {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const msg = { id, type, payload, ts: Date.now() };
    try {
        syncChannel?.postMessage(msg);
    } catch { /* noop */ }
    try {
        localStorage.setItem('lobey_session_broadcast', JSON.stringify(msg));
    } catch { /* noop */ }
}

export function subscribeCrossTabSession(handler) {
    const seenIds = new Set();
    const dispatchOnce = (msg) => {
        if (!msg?.type) return;
        const key = msg.id || `${msg.type}:${msg.ts || 0}`;
        if (seenIds.has(key)) return;
        seenIds.add(key);
        if (seenIds.size > 64) {
            const first = seenIds.values().next().value;
            seenIds.delete(first);
        }
        handler(msg);
    };
    const onMsg = (ev) => {
        dispatchOnce(ev?.data);
    };
    const onStorage = (ev) => {
        if (ev.key === 'lobey_session_broadcast' && ev.newValue) {
            try {
                dispatchOnce(JSON.parse(ev.newValue));
            } catch { /* noop */ }
        }
    };
    syncChannel?.addEventListener('message', onMsg);
    window.addEventListener('storage', onStorage);
    return () => {
        syncChannel?.removeEventListener('message', onMsg);
        window.removeEventListener('storage', onStorage);
    };
}

// ============================================================================
// SMART SESSION PROBES (For Tenant /login & Platform Root /login)
// ============================================================================
export async function probeTenantSession(tenant) {
    if (!tenant?.id) {
        return { authenticated: false, reason: 'no_tenant', operator: null, session: null, onlineStaffCount: 0 };
    }

    const localRec = await db.meta.get(`active_operator_${tenant.id}`);
    let localOperator = localRec?.value || null;
    const localJwt = localStorage.getItem(`lobey_jwt_${tenant.id}`) || '';
    const localSid = localOperator?.session_id
        || (localOperator?.id ? sessionStorage.getItem(`lobey_sid_${tenant.id}_${localOperator.id}`) : '')
        || '';

    // Offline-first: honor local cached operator session when browser is offline
    if (!navigator.onLine) {
        if (localOperator) {
            return {
                authenticated: true,
                source: 'offline_cache',
                authMethod: localOperator.auth_method || (localJwt ? 'password' : 'pin'),
                operator: localOperator,
                session: {
                    session_id: localSid || getOrCreateSessionId(tenant.id, localOperator.id),
                    active_status: 'offline',
                    manual_status: 'auto',
                    auth_method: localOperator.auth_method || (localJwt ? 'password' : 'pin'),
                    last_heartbeat_at: localOperator.last_heartbeat_at || localOperator.unlocked_at || Date.now(),
                    offline_mode: true
                },
                onlineStaffCount: 0
            };
        }
        return { authenticated: false, reason: 'offline_not_signed_in', operator: null, session: null, onlineStaffCount: 0 };
    }

    try {
        const headers = {};
        if (localJwt) headers.Authorization = `Bearer ${localJwt}`;
        if (localOperator?.id && !String(localOperator.id).startsWith('support_')) {
            headers['X-Lobey-Operator'] = localOperator.id;
        }
        if (localSid) headers['X-Lobey-Session'] = localSid;

        const res = await fetch('/api/v1/auth/session-status', {
            method: 'GET',
            credentials: 'same-origin',
            headers
        });
        const data = await res.json().catch(() => ({}));
        const onlineStaffCount = Number(data.online_staff_count || 0);

        if (res.ok && data.authenticated) {
            // If server hydrated full user (from Bearer JWT or HttpOnly cookie), sync into IndexedDB!
            if (data.user) {
                const hydrated = {
                    id: data.user.id,
                    tenant_id: tenant.id,
                    full_name: data.user.full_name,
                    email: data.user.email,
                    code: data.user.staff_or_student_code,
                    role: data.user.role,
                    role_id: data.user.role_id || null,
                    role_name: data.user.role_name || null,
                    permissions: data.user.resolved_permissions || {},
                    permissions_matrix: data.user.permissions_matrix || null,
                    assigned_class_arms: data.user.assigned_class_arms || [],
                    assigned_subjects: data.user.assigned_subjects || [],
                    academic_scopes: data.user.academic_scopes || [],
                    linked_student_ids: data.user.linked_student_ids || [],
                    profile: data.user.profile || {},
                    auth_method: data.auth_method || 'password',
                    session_id: data.session?.session_id || localSid || getOrCreateSessionId(tenant.id, data.user.id),
                    last_heartbeat_at: data.session?.last_heartbeat_at || Date.now(),
                    unlocked_at: localOperator?.unlocked_at || Date.now()
                };
                if (data.token && !localJwt) {
                    localStorage.setItem(`lobey_jwt_${tenant.id}`, data.token);
                }
                setSessionId(tenant.id, hydrated.id, hydrated.session_id);
                await db.meta.put({ key: `active_operator_${tenant.id}`, value: hydrated });
                localOperator = hydrated;
            } else if (localOperator && data.session) {
                localOperator = {
                    ...localOperator,
                    session_id: data.session.session_id || localSid,
                    last_heartbeat_at: data.session.last_heartbeat_at || Date.now()
                };
                await db.meta.put({ key: `active_operator_${tenant.id}`, value: localOperator });
            }

            return {
                authenticated: Boolean(localOperator),
                source: 'server_verified',
                authMethod: data.auth_method || localOperator?.auth_method || 'password',
                operator: localOperator,
                session: data.session || null,
                onlineStaffCount
            };
        }

        // Server explicitly told us session is expired / disabled / revoked
        const reason = data.reason || 'not_signed_in';
        if (['account_disabled', 'session_revoked', 'session_expired'].includes(reason)) {
            localStorage.removeItem(`lobey_jwt_${tenant.id}`);
            if (localOperator && (reason !== 'session_expired' || localOperator.auth_method !== 'pin')) {
                await db.meta.delete(`active_operator_${tenant.id}`);
                localOperator = null;
            }
        }

        // Support read-only impersonation or offline PIN session not yet synced
        if (localOperator && String(localOperator.id).startsWith('support_')) {
            return {
                authenticated: true,
                source: 'support_audit',
                authMethod: 'support',
                operator: localOperator,
                session: { active_status: 'online', auth_method: 'support', last_heartbeat_at: Date.now() },
                onlineStaffCount
            };
        }

        if (localOperator && localOperator.auth_method === 'pin' && reason === 'not_signed_in') {
            return {
                authenticated: true,
                source: 'local_pin',
                authMethod: 'pin',
                operator: localOperator,
                session: {
                    session_id: localSid || getOrCreateSessionId(tenant.id, localOperator.id),
                    active_status: 'online',
                    auth_method: 'pin',
                    last_heartbeat_at: localOperator.last_heartbeat_at || localOperator.unlocked_at || Date.now()
                },
                onlineStaffCount
            };
        }

        return {
            authenticated: false,
            reason,
            operator: null,
            session: null,
            onlineStaffCount
        };
    } catch {
        // Network error fallback -> trust local session if present
        if (localOperator) {
            return {
                authenticated: true,
                source: 'local_fallback',
                authMethod: localOperator.auth_method || (localJwt ? 'password' : 'pin'),
                operator: localOperator,
                session: {
                    session_id: localSid || getOrCreateSessionId(tenant.id, localOperator.id),
                    active_status: navigator.onLine ? 'online' : 'offline',
                    auth_method: localOperator.auth_method || 'password',
                    last_heartbeat_at: localOperator.last_heartbeat_at || localOperator.unlocked_at || Date.now()
                },
                onlineStaffCount: 0
            };
        }
        return { authenticated: false, reason: 'network_error', operator: null, session: null, onlineStaffCount: 0 };
    }
}

export async function probePlatformSession() {
    const officeJwt = localStorage.getItem(OFFICE_TOKEN_KEY) || '';
    if (!navigator.onLine) {
        return { authenticated: false, reason: 'offline', admin: null, session: null, recentWorkspaces: getRecentWorkspaces() };
    }
    try {
        const res = await fetch('/api/v1/auth/session-status', {
            method: 'GET',
            credentials: 'same-origin',
            headers: officeJwt ? { Authorization: `Bearer ${officeJwt}` } : {}
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.authenticated && data.scope === 'platform_superadmin') {
            if (data.token && !officeJwt) {
                localStorage.setItem(OFFICE_TOKEN_KEY, data.token);
            }
            return {
                authenticated: true,
                scope: 'platform_superadmin',
                admin: data.admin || null,
                session: data.session || null,
                recentWorkspaces: getRecentWorkspaces()
            };
        }
        if (officeJwt && res.ok && !data.authenticated) {
            localStorage.removeItem(OFFICE_TOKEN_KEY);
        }
    } catch { /* ignore */ }
    return { authenticated: false, reason: 'not_signed_in', admin: null, session: null, recentWorkspaces: getRecentWorkspaces() };
}

// ============================================================================
// GRACEFUL REMOTE LOGOUT
// ============================================================================
export async function logoutRemoteSession({ mode = 'tenant', tenantId = null, operatorId = null, sessionId = null } = {}) {
    const sid = sessionId || (operatorId ? sessionStorage.getItem(`lobey_sid_${tenantId || 'platform'}_${operatorId}`) : '');
    const token = mode === 'superadmin'
        ? (localStorage.getItem(OFFICE_TOKEN_KEY) || '')
        : (tenantId ? (localStorage.getItem(`lobey_jwt_${tenantId}`) || '') : '');

    const endpoint = mode === 'superadmin' ? '/api/v1/superadmin/auth/logout' : '/api/v1/auth/logout';
    if (navigator.onLine) {
        try {
            await fetch(endpoint, {
                method: 'POST',
                credentials: 'same-origin',
                headers: {
                    'Content-Type': 'application/json',
                    ...(token ? { Authorization: `Bearer ${token}` } : {}),
                    ...(operatorId ? { 'X-Lobey-Operator': operatorId } : {}),
                    ...(sid ? { 'X-Lobey-Session': sid } : {})
                },
                body: JSON.stringify({ session_id: sid || null, operator_id: operatorId || null })
            });
        } catch { /* best-effort remote logout */ }
    }

    if (mode === 'superadmin') {
        localStorage.removeItem(OFFICE_TOKEN_KEY);
    } else if (tenantId) {
        localStorage.removeItem(`lobey_jwt_${tenantId}`);
    }
    if (operatorId) {
        clearSessionId(tenantId, operatorId);
    }
    // Clear any cached API responses in Service Worker Cache Storage to prevent cross-user leakage on shared terminals
    try {
        if ('caches' in window) {
            const keys = await caches.keys();
            await Promise.all(keys.filter((k) => k.startsWith('lobey-os-api-')).map((k) => caches.delete(k)));
        }
        navigator.serviceWorker?.controller?.postMessage({ type: 'CLEAR_API_CACHE' });
    } catch { /* ignore cache cleanup errors */ }
    broadcastSessionEvent('logout', { mode, tenantId, operatorId });
}

// ============================================================================
// LIVE HEARTBEAT & ACTIVE STATUS TRACKER SINGLETON
// ============================================================================
class LobeyPresenceTracker {
    constructor() {
        this.running = false;
        this.mode = 'tenant';
        this.tenantId = null;
        this.operator = null;
        this.sessionId = '';
        this.authMethod = 'password';
        this.manualStatus = 'auto';
        this.activeStatus = 'offline';
        this.lastActivityAt = Date.now();
        this.lastHeartbeatAt = 0;
        this.onlineCount = 1;
        this.heartbeatTimer = null;
        this.idleCheckTimer = null;
        this.onSessionInvalid = null;
        this.onUpdate = null;
        this._boundActivity = this._handleUserActivity.bind(this);
        this._boundVisibility = this._handleVisibilityChange.bind(this);
        this._boundOnline = this._handleOnlineChange.bind(this);
        this._boundUnload = this._handlePageHide.bind(this);
        this._lastActivityThrottle = 0;
    }

    getState() {
        return {
            running: this.running,
            mode: this.mode,
            tenantId: this.tenantId,
            operatorId: this.operator?.id || null,
            sessionId: this.sessionId,
            authMethod: this.authMethod,
            activeStatus: this.activeStatus,
            manualStatus: this.manualStatus,
            lastHeartbeatAt: this.lastHeartbeatAt,
            lastActivityAt: this.lastActivityAt,
            onlineCount: this.onlineCount
        };
    }

    _manualKey() {
        return `lobey_manual_status_${this.tenantId || 'platform'}_${this.operator?.id || 'anon'}`;
    }

    _computeDesiredClientStatus() {
        if (!navigator.onLine) return 'offline';
        if (this.manualStatus && this.manualStatus !== 'auto') {
            return this.manualStatus;
        }
        if (document.visibilityState === 'hidden') return 'away';
        if ((Date.now() - this.lastActivityAt) > IDLE_AWAY_MS) return 'away';
        return 'online';
    }

    start({ mode = 'tenant', tenantId = null, operator = null, sessionId = null, authMethod = null, onSessionInvalid = null, onUpdate = null } = {}) {
        if (!operator?.id) {
            this.stop();
            return;
        }

        const sameTarget = this.running
            && this.mode === mode
            && this.tenantId === tenantId
            && this.operator?.id === operator.id;

        this.mode = mode;
        this.tenantId = tenantId;
        this.operator = operator;
        this.authMethod = authMethod || operator.auth_method || (mode === 'superadmin' ? 'superadmin' : (localStorage.getItem(`lobey_jwt_${tenantId}`) ? 'password' : 'pin'));
        this.sessionId = sessionId || operator.session_id || getOrCreateSessionId(tenantId, operator.id);
        setSessionId(tenantId, operator.id, this.sessionId);
        this.onSessionInvalid = onSessionInvalid;
        this.onUpdate = onUpdate;

        const savedManual = localStorage.getItem(this._manualKey());
        if (savedManual && ['auto', 'online', 'away', 'busy', 'offline'].includes(savedManual)) {
            this.manualStatus = savedManual;
        } else {
            this.manualStatus = 'auto';
        }

        if (sameTarget) {
            this._emitUpdate();
            return;
        }

        this.stop({ silent: true });
        this.running = true;
        this.lastActivityAt = Date.now();
        this.activeStatus = this._computeDesiredClientStatus();

        ['pointerdown', 'keydown', 'scroll', 'touchstart'].forEach((evt) => {
            window.addEventListener(evt, this._boundActivity, { passive: true });
        });
        document.addEventListener('visibilitychange', this._boundVisibility);
        window.addEventListener('online', this._boundOnline);
        window.addEventListener('offline', this._boundOnline);
        window.addEventListener('pagehide', this._boundUnload);

        // Immediate initial heartbeat + periodic 30s heartbeat
        this.pingNow({ reason: 'start' });
        this.heartbeatTimer = setInterval(() => this.pingNow({ reason: 'interval' }), HEARTBEAT_INTERVAL_MS);
        this.idleCheckTimer = setInterval(() => {
            const next = this._computeDesiredClientStatus();
            if (next !== this.activeStatus) {
                this.activeStatus = next;
                this._emitUpdate();
                this.pingNow({ reason: 'idle_transition' });
            }
        }, 15_000);

        this._emitUpdate();
    }

    stop({ silent = false } = {}) {
        if (this.heartbeatTimer) {
            clearInterval(this.heartbeatTimer);
            this.heartbeatTimer = null;
        }
        if (this.idleCheckTimer) {
            clearInterval(this.idleCheckTimer);
            this.idleCheckTimer = null;
        }
        ['pointerdown', 'keydown', 'scroll', 'touchstart'].forEach((evt) => {
            window.removeEventListener(evt, this._boundActivity);
        });
        document.removeEventListener('visibilitychange', this._boundVisibility);
        window.removeEventListener('online', this._boundOnline);
        window.removeEventListener('offline', this._boundOnline);
        window.removeEventListener('pagehide', this._boundUnload);

        this.running = false;
        this.activeStatus = 'offline';
        if (!silent) this._emitUpdate();
    }

    setManualStatus(nextManual) {
        const clean = ['auto', 'online', 'away', 'busy', 'offline'].includes(nextManual) ? nextManual : 'auto';
        this.manualStatus = clean;
        try {
            localStorage.setItem(this._manualKey(), clean);
        } catch { /* noop */ }
        this.activeStatus = this._computeDesiredClientStatus();
        this._emitUpdate();
        return this.pingNow({ reason: 'manual_status' });
    }

    _handleUserActivity() {
        const now = Date.now();
        if (now - this._lastActivityThrottle < 5000) return;
        this._lastActivityThrottle = now;
        const wasAway = this.activeStatus === 'away';
        this.lastActivityAt = now;
        const next = this._computeDesiredClientStatus();
        if (wasAway && next === 'online') {
            this.activeStatus = 'online';
            this._emitUpdate();
            this.pingNow({ reason: 'activity_resume' });
        }
    }

    _handleVisibilityChange() {
        if (!this.running) return;
        if (document.visibilityState === 'visible') {
            this.lastActivityAt = Date.now();
        }
        const next = this._computeDesiredClientStatus();
        if (next !== this.activeStatus) {
            this.activeStatus = next;
            this._emitUpdate();
        }
        this.pingNow({ reason: document.visibilityState === 'visible' ? 'tab_visible' : 'tab_hidden' });
    }

    _handleOnlineChange() {
        if (!this.running) return;
        this.activeStatus = this._computeDesiredClientStatus();
        this._emitUpdate();
        if (navigator.onLine) {
            this.pingNow({ reason: 'reconnected' });
        }
    }

    _handlePageHide() {
        if (!this.running || !navigator.onLine || typeof navigator.sendBeacon !== 'function') return;
        try {
            const payload = JSON.stringify({
                session_id: this.sessionId,
                operator_id: this.operator?.id || '',
                role: this.operator?.role || '',
                auth_method: this.authMethod,
                status: 'away',
                manual_status: this.manualStatus,
                current_path: window.location.pathname || '/',
                last_activity_at: this.lastActivityAt,
                terminal_device_id: this.tenantId ? (localStorage.getItem(`lobey_device_fp_${this.tenantId}`) || '') : ''
            });
            const blob = new Blob([payload], { type: 'application/json' });
            navigator.sendBeacon('/api/v1/auth/heartbeat', blob);
        } catch { /* ignore */ }
    }

    async pingNow({ reason = 'manual' } = {}) {
        if (!this.running || !this.operator?.id) return null;

        const desired = this._computeDesiredClientStatus();
        if (!navigator.onLine) {
            this.activeStatus = 'offline';
            this._emitUpdate();
            return null;
        }

        const token = this.mode === 'superadmin'
            ? (localStorage.getItem(OFFICE_TOKEN_KEY) || '')
            : (this.tenantId ? (localStorage.getItem(`lobey_jwt_${this.tenantId}`) || '') : '');

        try {
            const res = await fetch('/api/v1/auth/heartbeat', {
                method: 'POST',
                credentials: 'same-origin',
                headers: {
                    'Content-Type': 'application/json',
                    ...(token ? { Authorization: `Bearer ${token}` } : {}),
                    ...(this.operator?.id ? { 'X-Lobey-Operator': this.operator.id } : {}),
                    ...(this.sessionId ? { 'X-Lobey-Session': this.sessionId } : {})
                },
                body: JSON.stringify({
                    session_id: this.sessionId,
                    operator_id: this.operator.id,
                    role: this.operator.role || '',
                    auth_method: this.authMethod,
                    status: desired,
                    manual_status: this.manualStatus,
                    current_path: window.location.pathname || '/',
                    last_activity_at: this.lastActivityAt,
                    terminal_device_id: this.tenantId ? (localStorage.getItem(`lobey_device_fp_${this.tenantId}`) || '') : '',
                    reason
                })
            });

            const data = await res.json().catch(() => ({}));
            if (!this.running) return data;
            if (res.status === 401 || data.session_valid === false) {
                const invalidReason = data.reason || 'session_expired';
                this.stop();
                this.onSessionInvalid?.(invalidReason);
                return data;
            }

            if (res.ok) {
                this.activeStatus = normalizePresenceStatus(data.active_status || desired);
                this.lastHeartbeatAt = Number(data.last_heartbeat_at || Date.now());
                if (typeof data.online_count === 'number') {
                    this.onlineCount = data.online_count;
                }
                if (data.session_id) {
                    this.sessionId = data.session_id;
                    setSessionId(this.tenantId, this.operator.id, this.sessionId);
                }
                // Persist latest heartbeat locally in IndexedDB for instant smart /login awareness
                if (this.mode === 'tenant' && this.tenantId) {
                    try {
                        const cur = (await db.meta.get(`active_operator_${this.tenantId}`))?.value;
                        if (cur && cur.id === this.operator.id) {
                            await db.meta.put({
                                key: `active_operator_${this.tenantId}`,
                                value: {
                                    ...cur,
                                    session_id: this.sessionId,
                                    active_status: this.activeStatus,
                                    last_heartbeat_at: this.lastHeartbeatAt
                                }
                            });
                        }
                    } catch { /* ignore */ }
                }
                this._emitUpdate();
            }
            return data;
        } catch {
            // Transient network blip - keep running, retry next cycle
            return null;
        }
    }

    _emitUpdate() {
        const snapshot = this.getState();
        this.onUpdate?.(snapshot);
        window.dispatchEvent(new CustomEvent('lobey:presence-updated', { detail: snapshot }));
    }
}

export const presenceTracker = new LobeyPresenceTracker();
