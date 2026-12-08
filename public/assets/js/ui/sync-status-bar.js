import {
    flushSyncQueue,
    getOutboxItems,
    getSyncErrors,
    retrySyncError,
    dismissSyncError,
    getLastSyncTime,
    isSyncInProgress
} from '../sync.js';
import { escapeHtml, formatRelativeTime } from './components.js';
import { DrawerManager } from './disclosure.js';
import { renderIcon } from './icons.js';
import { toast } from './notifications.js';

/**
 * Persistent Connectivity & Sync Status Pill + Right-Hand Slide-Over Drawer Inspector
 * Calm, confidence-inspiring human language:
 *  - All changes saved (Saved to device -> Synced)
 *  - Syncing N changes...
 *  - Offline | Saved to device
 *  - Offline | N changes saved offline - will sync automatically
 *  - N changes need attention
 */
export class SyncStatusBar {
    constructor(mountEl, tenantId = null, { onNavigate = null } = {}) {
        this.mountEl = mountEl;
        this.tenantId = tenantId;
        this.onNavigate = onNavigate;
        this.drawerOpen = false;
        this.drawerApi = null;
        this.syncingCount = 0;
        this._boundEvents = [];
        this._renderShell();
        this._bindEvents();
        this.refresh();
    }

    _renderShell() {
        if (!this.mountEl) return;
        this.mountEl.innerHTML = `
            <div class="sync-status-wrapper">
                <button type="button" class="sync-status-pill" id="lobey-sync-pill" aria-haspopup="dialog" aria-expanded="false">
                    <span class="status-dot online" id="lobey-sync-dot" aria-hidden="true"></span>
                    <span id="lobey-sync-label">All changes saved</span>
                </button>
            </div>
        `;

        const pill = this.mountEl.querySelector('#lobey-sync-pill');
        pill?.addEventListener('click', (e) => {
            e.stopPropagation();
            this.openInspectorDrawer(pill);
        });
    }

    _bindEvents() {
        const onOnline = () => {
            toast.success('Connection restored', 'Syncing saved device changes automatically...', { dedupeKey: 'net-status' });
            this.refresh();
            if (this.tenantId) flushSyncQueue(this.tenantId);
        };
        const onOffline = () => {
            toast.warning('Working offline', 'Every change saves to this device automatically and will sync when you reconnect.', { dedupeKey: 'net-status' });
            this.refresh();
        };
        const onSyncStart = (e) => {
            this.syncingCount = e.detail?.count || 0;
            this.refresh();
        };
        const onChange = () => {
            this.syncingCount = 0;
            this.refresh();
        };

        const pairs = [
            [window, 'online', onOnline],
            [window, 'offline', onOffline],
            [window, 'lobey:sync-start', onSyncStart],
            [window, 'lobey:sync-complete', onChange],
            [window, 'lobey:sync-error', onChange],
            [window, 'lobey:outbox-changed', onChange]
        ];
        pairs.forEach(([target, evt, fn]) => {
            target.addEventListener(evt, fn);
            this._boundEvents.push([target, evt, fn]);
        });
    }

    async _getSnapshot() {
        const online = navigator.onLine;
        const outbox = this.tenantId ? await getOutboxItems(this.tenantId) : [];
        const errors = this.tenantId ? await getSyncErrors(this.tenantId) : [];
        const lastSync = this.tenantId ? await getLastSyncTime(this.tenantId) : null;
        const syncing = isSyncInProgress();
        return { online, outbox, errors, lastSync, syncing };
    }

    _buildHumanSummary({ online, outbox, errors, syncing }) {
        const n = outbox.length;
        const errN = errors.length;
        if (!online) {
            return {
                state: 'offline',
                pillText: n > 0 ? `Offline \u00b7 ${n} saved locally` : 'Offline \u00b7 Saved to device',
                headline: n > 0
                    ? `${n} change${n === 1 ? '' : 's'} saved offline \u2014 will sync automatically`
                    : 'All changes saved on this device',
                flowBadge: 'Saved to device'
            };
        }
        if (syncing) {
            const c = this.syncingCount || n || 1;
            return {
                state: 'syncing',
                pillText: `Syncing ${c} change${c === 1 ? '' : 's'}...`,
                headline: `Syncing ${c} saved change${c === 1 ? '' : 's'} to your school workspace...`,
                flowBadge: 'Saved to device \u2192 Syncing'
            };
        }
        if (errN > 0) {
            return {
                state: 'error',
                pillText: `${errN} change${errN === 1 ? ' needs' : 's need'} attention`,
                headline: `${errN} saved change${errN === 1 ? '' : 's'} could not finish syncing`,
                flowBadge: 'Saved to device \u00b7 Attention needed'
            };
        }
        if (n > 0) {
            return {
                state: 'pending',
                pillText: `${n} saved locally`,
                headline: `${n} change${n === 1 ? '' : 's'} saved on device \u2014 syncing automatically`,
                flowBadge: 'Saved to device \u2192 Syncing'
            };
        }
        return {
            state: 'synced',
            pillText: 'All changes saved',
            headline: 'All changes saved',
            flowBadge: 'Saved to device \u2192 Synced'
        };
    }

    _renderDrawerContent(snap) {
        const { online, outbox, errors, lastSync, syncing } = snap;
        const summary = this._buildHumanSummary(snap);

        const bodyHtml = `
            <div class="surface-inset p-3 mb-4">
                <div class="d-flex justify-content-between align-items-center gap-2 mb-2">
                    <span class="lobey-pill ${summary.state === 'synced' ? 'text-white' : (summary.state === 'offline' ? 'text-warning' : '')}">
                        <span class="status-dot ${summary.state === 'synced' ? 'online' : (summary.state === 'offline' ? 'offline' : (summary.state === 'error' ? 'error' : 'syncing'))}" aria-hidden="true"></span>
                        <span>${escapeHtml(summary.flowBadge)}</span>
                    </span>
                    <span class="text-subtle-ink tabular-nums" style="font-size: 0.74rem;">
                        ${online ? 'Connected' : 'Offline Mode'}
                    </span>
                </div>
                <div class="small fw-medium text-white mb-1">${escapeHtml(summary.headline)}</div>
                <div class="text-subtle-ink" style="font-size: 0.75rem;">
                    Last synced: <span class="tabular-nums">${escapeHtml(formatRelativeTime(lastSync))}</span>
                </div>
            </div>

            ${errors.length > 0 ? `
                <div class="mb-4">
                    <div class="small fw-semibold text-danger mb-2">Needs Attention (${errors.length})</div>
                    <div class="d-flex flex-column gap-2">
                        ${errors.map((err) => `
                            <div class="surface-inset p-3 small">
                                <div class="d-flex justify-content-between align-items-start gap-2">
                                    <div class="min-w-0">
                                        <div class="text-white fw-medium">${escapeHtml(err.label)}</div>
                                        <div class="text-danger mt-1" style="font-size:0.75rem;">${escapeHtml(err.message)}</div>
                                    </div>
                                    <div class="d-flex gap-1 flex-shrink-0">
                                        <button type="button" class="btn btn-ghost-minimal btn-sm py-1 px-2" data-retry-err="${escapeHtml(err.mutation_id)}">Retry</button>
                                        <button type="button" class="lobey-icon-btn" style="width:30px;height:30px;" data-dismiss-err="${escapeHtml(err.mutation_id)}" aria-label="Dismiss issue">
                                            <i class="fa-solid fa-xmark" aria-hidden="true"></i>
                                        </button>
                                    </div>
                                </div>
                            </div>
                        `).join('')}
                    </div>
                </div>
            ` : ''}

            <div>
                <div class="d-flex justify-content-between align-items-center mb-2">
                    <span class="small fw-semibold text-muted-ink">Saved on This Device</span>
                    <span class="small text-subtle-ink tabular-nums">${outbox.length} waiting to sync</span>
                </div>
                ${outbox.length === 0 ? `
                    <div class="surface-inset p-4 text-center small text-muted-ink">
                        All changes are safely stored and synchronized with your school workspace.
                    </div>
                ` : `
                    <div class="d-flex flex-column gap-2">
                        ${outbox.map((item) => `
                            <div class="surface-inset p-3 d-flex justify-content-between align-items-center gap-2 small">
                                <div class="min-w-0">
                                    <div class="text-white fw-medium text-truncate">${escapeHtml(item.label || item.entity_table)}</div>
                                    <div class="text-subtle-ink tabular-nums" style="font-size: 0.73rem;">Saved ${escapeHtml(formatRelativeTime(item.client_timestamp))}</div>
                                </div>
                                <span class="lobey-pill flex-shrink-0">Saved locally</span>
                            </div>
                        `).join('')}
                    </div>
                `}
            </div>
        `;

        const syncDisabled = !online || syncing || !this.tenantId ? 'disabled' : '';
        const footerHtml = `
            <button type="button" class="btn btn-ghost-minimal btn-sm px-3" id="lobey-open-sync-inspector">
                Full Inspector
            </button>
            ${this.tenantId ? `
                <button type="button" id="lobey-sync-now-btn" class="btn btn-primary-minimal btn-sm px-3 d-inline-flex align-items-center gap-2" ${syncDisabled}>
                    ${syncing
                        ? `<span class="spinner-border spinner-border-sm" style="width:13px;height:13px;border-width:2px;" aria-hidden="true"></span><span>Syncing...</span>`
                        : `${renderIcon('sync', { size: 13 })}<span>${online ? 'Sync Now' : 'Waiting for Internet'}</span>`}
                </button>
            ` : `<button type="button" class="btn btn-primary-minimal btn-sm px-3" data-drawer-close>Done</button>`}
        `;

        return { bodyHtml, footerHtml };
    }

    _bindDrawerActions(api) {
        if (!api?.el) return;
        api.footerEl?.querySelector('#lobey-sync-now-btn')?.addEventListener('click', () => {
            if (this.tenantId) flushSyncQueue(this.tenantId);
        });
        api.footerEl?.querySelector('#lobey-open-sync-inspector')?.addEventListener('click', () => {
            api.close(true);
            if (this.onNavigate) {
                this.onNavigate('/data-tools?tab=sync');
            } else {
                window.history.pushState({}, '', '/data-tools?tab=sync');
                window.dispatchEvent(new PopStateEvent('popstate'));
            }
        });
        api.bodyEl?.querySelectorAll('[data-retry-err]').forEach((btn) => {
            btn.addEventListener('click', () => retrySyncError(this.tenantId, btn.dataset.retryErr));
        });
        api.bodyEl?.querySelectorAll('[data-dismiss-err]').forEach((btn) => {
            btn.addEventListener('click', () => dismissSyncError(this.tenantId, btn.dataset.dismissErr));
        });
    }

    async openInspectorDrawer(triggerEl = null) {
        const snap = await this._getSnapshot();
        const { bodyHtml, footerHtml } = this._renderDrawerContent(snap);
        const pill = this.mountEl?.querySelector('#lobey-sync-pill');
        pill?.setAttribute('aria-expanded', 'true');

        this.drawerOpen = true;
        this.drawerApi = DrawerManager.open({
            title: 'Device Save & Sync',
            subtitle: 'Local IndexedDB persistence & automatic cloud sync',
            kicker: 'OFFLINE ENGINE',
            icon: 'sync',
            size: 'sm',
            expandable: true,
            trackDirty: false,
            menuItems: [
                {
                    label: 'Sync Now',
                    icon: 'sync',
                    onSelect: () => {
                        if (this.tenantId) flushSyncQueue(this.tenantId);
                    }
                },
                {
                    label: 'Open Full Sync Inspector',
                    icon: 'layers',
                    onSelect: () => {
                        this.drawerApi?.close(true);
                        if (this.onNavigate) {
                            this.onNavigate('/data-tools?tab=sync');
                        } else {
                            window.history.pushState({}, '', '/data-tools?tab=sync');
                            window.dispatchEvent(new PopStateEvent('popstate'));
                        }
                    }
                }
            ],
            trigger: triggerEl || pill,
            bodyHtml,
            footerHtml,
            onMount: (api) => {
                this._bindDrawerActions(api);
            },
            onClose: () => {
                this.drawerOpen = false;
                this.drawerApi = null;
                pill?.setAttribute('aria-expanded', 'false');
            }
        });
    }

    async refresh() {
        if (!this.mountEl) return;
        const pill = this.mountEl.querySelector('#lobey-sync-pill');
        const dot = this.mountEl.querySelector('#lobey-sync-dot');
        const label = this.mountEl.querySelector('#lobey-sync-label');
        if (!pill || !dot || !label) return;

        const snap = await this._getSnapshot();
        const summary = this._buildHumanSummary(snap);

        pill.className = 'sync-status-pill';
        dot.className = 'status-dot';
        dot.style.display = '';
        pill.title = summary.headline;

        if (summary.state === 'offline') {
            pill.classList.add('is-offline');
            dot.classList.add('offline');
            label.textContent = summary.pillText;
        } else if (summary.state === 'syncing') {
            pill.classList.add('is-syncing');
            dot.style.display = 'none';
            label.innerHTML = `<span class="d-inline-flex align-items-center gap-2"><span class="spinner-border spinner-border-sm" style="width:12px;height:12px;border-width:2px;" aria-hidden="true"></span><span>${escapeHtml(summary.pillText)}</span></span>`;
        } else if (summary.state === 'error') {
            pill.classList.add('is-error');
            dot.classList.add('error');
            label.textContent = summary.pillText;
        } else if (summary.state === 'pending') {
            dot.classList.add('syncing');
            label.textContent = summary.pillText;
        } else {
            dot.classList.add('online');
            label.textContent = summary.pillText;
        }

        if (this.drawerOpen && this.drawerApi && DrawerManager.isOpen()) {
            const { bodyHtml, footerHtml } = this._renderDrawerContent(snap);
            this.drawerApi.setBody(bodyHtml);
            this.drawerApi.setFooter(footerHtml);
            this._bindDrawerActions(this.drawerApi);
        }
    }

    destroy() {
        this._boundEvents.forEach(([target, evt, fn]) => target.removeEventListener(evt, fn));
        this._boundEvents = [];
    }
}
