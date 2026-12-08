import { db } from '../db.js';
import { flushSyncQueue, getPendingOutboxCount } from '../sync.js';
import { escapeHtml, formatCurrency } from './components.js';
import { renderIcon } from './icons.js';
import { toast } from './notifications.js';
import { shouldMaskFinance } from './permissions.js';

const THEMES = [
    { id: 'default',  label: 'Obsidian', swatch: 'linear-gradient(135deg, #F3F2EE 0%, #272B33 55%, #0B0C0E 100%)', meta: '#0B0C0E' },
    { id: 'midnight', label: 'Midnight', swatch: 'linear-gradient(135deg, #6EA0FF 0%, #1E293B 58%, #0d1117 100%)', meta: '#0d1117' },
    { id: 'ocean',    label: 'Ocean',    swatch: 'linear-gradient(135deg, #38BDF8 0%, #0F294A 58%, #0a1423 100%)', meta: '#0a1423' },
    { id: 'forest',   label: 'Forest',   swatch: 'linear-gradient(135deg, #34D399 0%, #143320 58%, #0b160d 100%)', meta: '#0b160d' },
    { id: 'sunset',   label: 'Sunset',   swatch: 'linear-gradient(135deg, #FB923C 0%, #3B1D12 58%, #160e0b 100%)', meta: '#160e0b' },
    { id: 'rose',     label: 'Rose',     swatch: 'linear-gradient(135deg, #FB7185 0%, #381526 58%, #150b11 100%)', meta: '#150b11' },
    { id: 'light',    label: 'Daylight', swatch: 'linear-gradient(135deg, #FFFFFF 0%, #E7E4DC 62%, #14161B 100%)', meta: '#F6F5F1' }
];

/**
 * Lobey OS - Global Quick-Jump Command Palette (Ctrl+K / Cmd+K)
 * Searches Installed Apps, Student Records, Class Arms, and Receipt Numbers
 * directly from local IndexedDB in under 10ms with zero input flicker.
 */
export class SystemNavigator {
    constructor({ tenant, operator, apps = [], activePath = '/', onNavigate, onLockTerminal, onQuickSwitchPin = null, onStartTour = null, onStartPageTour = null, onOpenNotifications = null, onToggleFullscreen = null }) {
        this.tenant = tenant;
        this.operator = operator;
        this.apps = apps;
        this.activePath = activePath;
        this.onNavigate = onNavigate;
        this.onLockTerminal = onLockTerminal;
        this.onQuickSwitchPin = onQuickSwitchPin;
        this.onStartTour = onStartTour;
        this.onStartPageTour = onStartPageTour;
        this.onOpenNotifications = onOpenNotifications;
        this.onToggleFullscreen = onToggleFullscreen;

        this.isOpen = false;
        this.query = '';
        this.highlightIndex = 0;
        this.studentsCache = [];
        this.armsCache = [];
        this.receiptsCache = [];
        this.studentNameMap = new Map();
        this.armNameMap = new Map();
        this.pendingOutbox = 0;
        this.currentResults = [];
        this.rootEl = null;
        this._prevFocus = null;

        this._onKeyDown = (e) => {
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
                e.preventDefault();
                this.toggle();
            } else if (this.isOpen && e.key === 'Escape') {
                e.preventDefault();
                this.close();
            }
        };
        document.addEventListener('keydown', this._onKeyDown);
    }

    updateContext({ tenant, operator, apps, activePath, onStartPageTour }) {
        if (tenant) this.tenant = tenant;
        if (operator) this.operator = operator;
        if (apps) this.apps = apps;
        if (activePath) this.activePath = activePath;
        if (onStartPageTour !== undefined) this.onStartPageTour = onStartPageTour;
    }

    async open(initialQuery = '') {
        if (this._closeTimer) {
            clearTimeout(this._closeTimer);
            this._closeTimer = null;
        }
        if (this._closingNode) {
            this._closingNode.remove();
            this._closingNode = null;
        }
        this._prevFocus = document.activeElement;
        this.query = initialQuery;
        this.highlightIndex = 0;
        this.isOpen = true;

        // Render shell immediately for 0ms perceived latency, then hydrate local IndexedDB index
        this._renderShell();

        try {
            const [rawStudents, rawArms, rawLedger, pending] = await Promise.all([
                db.students.where('tenant_id').equals(this.tenant.id).toArray(),
                db.class_arms.where('tenant_id').equals(this.tenant.id).toArray(),
                db.bursary_ledger_entries.toArray(),
                getPendingOutboxCount(this.tenant.id)
            ]);

            this.armsCache = rawArms
                .filter((a) => !a.is_deleted)
                .sort((a, b) => `${a.level_name || ''} ${a.arm_label || ''}`.localeCompare(`${b.level_name || ''} ${b.arm_label || ''}`));
            this.armNameMap = new Map(this.armsCache.map((a) => [a.id, `${a.level_name || ''} ${a.arm_label || ''}`.trim()]));

            this.studentsCache = rawStudents.filter((s) => !s.is_deleted);
            this.studentNameMap = new Map(this.studentsCache.map((s) => [s.id, `${s.first_name || ''} ${s.last_name || ''}`.trim() || 'Student']));

            this.receiptsCache = rawLedger
                .filter((e) => Boolean(e.receipt_no))
                .sort((a, b) => (Number(b.created_at_ms) || 0) - (Number(a.created_at_ms) || 0))
                .slice(0, 400);

            this.pendingOutbox = pending;
        } catch {
            this.studentsCache = [];
            this.armsCache = [];
            this.receiptsCache = [];
            this.pendingOutbox = 0;
        }

        if (this.isOpen) {
            this._renderResultsOnly();
        }
    }

    close() {
        if (!this.isOpen && !this.rootEl) return;
        this.isOpen = false;
        const node = this.rootEl;
        const prev = this._prevFocus;
        this.rootEl = null;
        this._prevFocus = null;
        if (!node) return;
        const overlay = node.querySelector('#sys-nav-overlay');
        const finish = () => {
            this._closeTimer = null;
            if (this._closingNode === node) this._closingNode = null;
            node.remove();
            if (!this.isOpen && prev && typeof prev.focus === 'function' && document.contains(prev)) {
                try { prev.focus({ preventScroll: true }); } catch { /* noop */ }
            }
        };
        if (overlay) {
            this._closingNode = node;
            overlay.classList.add('closing');
            this._closeTimer = setTimeout(finish, 145);
        } else {
            finish();
        }
    }

    toggle() {
        if (this.isOpen) this.close();
        else this.open();
    }

    destroy() {
        document.removeEventListener('keydown', this._onKeyDown);
        this.close();
    }

    _buildResults() {
        const q = this.query.trim().toLowerCase();
        const isAdmin = ['school_owner', 'principal'].includes(this.operator?.role);
        const isBursar = this.operator?.role === 'bursar';
        const installedSlugs = new Set((this.tenant?.modules || []).map((m) => m.module_slug));
        const currency = (this.tenant?.modules || []).find((m) => m.module_slug === 'bursary_ledger')?.public_settings?.currency || 'NGN';

        const syncSubtitle = !navigator.onLine
            ? (this.pendingOutbox > 0
                ? `${this.pendingOutbox} change${this.pendingOutbox === 1 ? '' : 's'} saved offline \u2014 will sync automatically`
                : 'All changes saved on this device')
            : (this.pendingOutbox > 0
                ? `${this.pendingOutbox} change${this.pendingOutbox === 1 ? '' : 's'} saved locally \u2014 ready to sync`
                : 'All changes saved');

        const quickActions = [
            {
                id: 'act-home',
                group: 'Quick Actions',
                label: 'All Apps Launcher',
                subtitle: 'Return to school app grid',
                icon: 'fa-solid fa-grip',
                run: () => this.onNavigate('/')
            },
            {
                id: 'act-admit',
                group: 'Quick Actions',
                label: 'Admit New Student',
                subtitle: 'Open Student Directory & offline admissions',
                icon: 'fa-solid fa-user-plus',
                run: () => this.onNavigate('/directory')
            },
            ...((isAdmin || isBursar) && (installedSlugs.has('bursary_ledger') || installedSlugs.has('paystack_gateway')) ? [{
                id: 'act-fee',
                group: 'Quick Actions',
                label: 'Record Fee Payment / Mint Receipt',
                subtitle: 'Open Bursary Ledger & instant receipts',
                icon: 'fa-solid fa-receipt',
                run: () => this.onNavigate('/bursary')
            }] : []),
            ...(isAdmin ? [
                {
                    id: 'act-config-matrix',
                    group: 'Quick Actions',
                    label: 'Assessment Weights & Grading Matrix',
                    subtitle: 'Configure CA/Exam weights, grade bands & pass marks',
                    icon: 'fa-solid fa-sliders',
                    run: () => this.onNavigate('/settings?tab=academics')
                },
                {
                    id: 'act-config-vault',
                    group: 'Quick Actions',
                    label: 'Credentials & API Vault (AES-256)',
                    subtitle: 'Manage Paystack, Mono, SMTP & Bursary credentials',
                    icon: 'fa-solid fa-key',
                    run: () => this.onNavigate('/settings?tab=credentials')
                },
                {
                    id: 'act-user-suite',
                    group: 'Quick Actions',
                    label: 'User Configuration Suite (Parents & Students)',
                    subtitle: 'Link parents to children, provision students & toggle CBT',
                    icon: 'fa-solid fa-users-gear',
                    run: () => this.onNavigate('/users')
                },
                ...(installedSlugs.has('result_pin_checker') ? [{
                    id: 'act-result-pins',
                    group: 'Quick Actions',
                    label: 'Result PIN Checker & Scratch Cards',
                    subtitle: 'Mint termly result PINs and verify student results',
                    icon: 'fa-solid fa-key',
                    run: () => this.onNavigate('/result-checker')
                }] : [])
            ] : []),
            {
                id: 'act-support',
                group: 'Quick Actions',
                label: 'Contact Lobey Superadmins (Support Desk)',
                subtitle: 'Open a support ticket or view Superadmin replies',
                icon: 'help-circle',
                run: () => this.onNavigate('/support')
            },
            ...(this.onStartPageTour ? [{
                id: 'act-page-tour',
                group: 'Quick Actions',
                label: 'Current Page Guide (Icons & Controls)',
                subtitle: 'Explain icons without text and active page workflows',
                icon: 'help-circle',
                run: () => this.onStartPageTour()
            }] : []),
            ...(this.onStartTour ? [{
                id: 'act-app-tour',
                group: 'Quick Actions',
                label: 'Complete Lobey OS Workspace Tour',
                subtitle: 'Full walkthrough of all modules and features',
                icon: 'compass',
                run: () => this.onStartTour()
            }] : []),
            {
                id: 'act-sync',
                group: 'System',
                label: navigator.onLine ? 'Sync Saved Changes Now' : 'Offline Mode Active',
                subtitle: syncSubtitle,
                icon: 'fa-solid fa-rotate',
                run: () => {
                    if (!navigator.onLine) {
                        toast.warning('Working offline', 'Saved changes will sync automatically once reconnected.');
                        return;
                    }
                    flushSyncQueue(this.tenant.id);
                    toast.sync('Syncing workspace', 'Syncing saved device changes with your school server...');
                }
            },
            ...(this.onOpenNotifications ? [{
                id: 'act-notifications',
                group: 'System',
                label: 'Open Notification Center',
                subtitle: 'View recent alerts, sync history & desktop alert settings',
                icon: 'fa-solid fa-bell',
                run: () => this.onOpenNotifications()
            }] : []),
            ...(this.onToggleFullscreen ? [{
                id: 'act-fullscreen',
                group: 'System',
                label: document.fullscreenElement ? 'Exit Fullscreen Mode' : 'Enter Fullscreen Mode',
                subtitle: 'Expand Lobey OS to fill your entire display',
                icon: document.fullscreenElement ? 'fa-solid fa-compress' : 'fa-solid fa-expand',
                run: () => this.onToggleFullscreen()
            }] : []),
            ...(this.onQuickSwitchPin ? [{
                id: 'act-switch-pin',
                group: 'System',
                label: 'Quick-Switch Staff Profile (PIN)',
                subtitle: `Current operator: ${this.operator?.full_name || 'Staff'}`,
                icon: 'fa-solid fa-user-shield',
                run: () => this.onQuickSwitchPin()
            }] : []),
            {
                id: 'act-lock',
                group: 'System',
                label: 'Lock Terminal',
                subtitle: 'Return to shared terminal sign-in screen',
                icon: 'fa-solid fa-right-from-bracket',
                run: () => this.onLockTerminal?.()
            }
        ];

        const appItems = this.apps.map((app) => ({
            id: `app-${app.id}`,
            group: 'Installed Apps',
            label: app.name,
            subtitle: app.caption || app.href,
            icon: app.icon,
            active: this.activePath === app.href.split('?')[0],
            badge: app.badge || '',
            run: () => this.onNavigate(app.href)
        }));

        // Class Arms (instant local match when query >= 1 char, or top 4 when searching)
        const armItems = q.length >= 1
            ? this.armsCache
                .filter((a) => `${a.level_name} ${a.arm_label} ${a.stage_name || ''}`.toLowerCase().includes(q))
                .slice(0, 5)
                .map((a) => ({
                    id: `arm-${a.id}`,
                    group: 'Class Arms',
                    label: `${a.level_name} ${a.arm_label}`,
                    subtitle: `${a.stage_name || 'Class Arm'} \u00b7 Open Gradebook`,
                    icon: 'layers',
                    badge: 'Gradebook',
                    run: () => this.onNavigate(`/academics?arm=${encodeURIComponent(a.id)}`)
                }))
            : [];

        // Students (instant local match when query >= 2 chars)
        const studentItems = q.length >= 2
            ? this.studentsCache
                .filter((s) =>
                    `${s.first_name || ''} ${s.last_name || ''}`.toLowerCase().includes(q) ||
                    (s.admission_no || '').toLowerCase().includes(q)
                )
                .slice(0, 6)
                .map((s) => {
                    const fullName = `${s.first_name || ''} ${s.last_name || ''}`.trim() || 'Unnamed Student';
                    const adm = s.admission_no || '';
                    const armName = this.armNameMap.get(s.class_arm_id) || 'Directory';
                    return {
                        id: `stu-${s.id}`,
                        group: 'Students',
                        label: fullName,
                        subtitle: adm ? `${adm} \u00b7 ${armName}` : armName,
                        icon: 'students',
                        badge: adm,
                        monoBadge: true,
                        run: () => this.onNavigate(`/directory?student=${encodeURIComponent(s.id)}`)
                    };
                })
            : [];

        // Receipt Numbers (strictly gated by finance role & mask policy)
        const canViewReceipts = (isAdmin || isBursar || this.operator?.is_support_override) && !shouldMaskFinance(this.operator);
        const receiptItems = (q.length >= 2 && canViewReceipts)
            ? this.receiptsCache
                .filter((r) => {
                    const stuName = this.studentNameMap.get(r.student_id) || '';
                    return (
                        (r.receipt_no || '').toLowerCase().includes(q) ||
                        (r.external_reference || '').toLowerCase().includes(q) ||
                        `${r.receipt_no || ''} ${stuName}`.toLowerCase().includes(q)
                    );
                })
                .slice(0, 5)
                .map((r) => {
                    const stuName = this.studentNameMap.get(r.student_id) || 'Student';
                    const amt = formatCurrency(r.amount, currency);
                    const subParts = [stuName, amt, r.term_label].filter(Boolean);
                    return {
                        id: `rct-${r.id}`,
                        group: 'Receipts',
                        label: r.receipt_no,
                        subtitle: subParts.join(' \u00b7 '),
                        icon: 'receipt',
                        badge: amt,
                        monoBadge: true,
                        run: () => this.onNavigate(`/bursary?receipt=${encodeURIComponent(r.receipt_no)}`)
                    };
                })
            : [];

        if (!q) {
            return [...appItems, ...quickActions];
        }

        const matchedApps = appItems.filter((item) => `${item.label} ${item.subtitle}`.toLowerCase().includes(q));
        const matchedActions = quickActions.filter((item) => `${item.label} ${item.subtitle}`.toLowerCase().includes(q));

        return [...matchedApps, ...studentItems, ...armItems, ...receiptItems, ...matchedActions];
    }

    _renderShell() {
        if (!this.rootEl) {
            this.rootEl = document.createElement('div');
            this.rootEl.id = 'lobey-system-navigator-root';
            document.body.appendChild(this.rootEl);
        }

        const currentTheme = localStorage.getItem('lobey-theme') || 'default';

        this.rootEl.innerHTML = `
            <div class="sys-nav-overlay" id="sys-nav-overlay" role="dialog" aria-modal="true" aria-label="Quick-Jump Command Palette">
                <div class="sys-nav-panel">
                    <div class="sys-nav-header">
                        <span class="text-subtle-ink d-inline-flex" aria-hidden="true">${renderIcon('search', { size: 17 })}</span>
                        <input
                            id="sys-nav-search"
                            type="search"
                            autocomplete="off"
                            spellcheck="false"
                            value="${escapeHtml(this.query)}"
                            placeholder="Search apps, students, class arms, or receipt numbers..."
                            class="sys-nav-input"
                        />
                        <span class="sys-nav-kbd d-none d-sm-inline">ESC</span>
                        <button type="button" id="sys-nav-close-btn" class="lobey-icon-btn d-sm-none" aria-label="Close palette">
                            <i class="fa-solid fa-xmark" aria-hidden="true"></i>
                        </button>
                    </div>

                    <div class="sys-nav-body" id="sys-nav-body"></div>

                    <div class="sys-nav-footer">
                        <div class="d-flex align-items-center gap-2 flex-wrap">
                            <span class="text-subtle-ink" style="font-size:0.72rem;">Theme:</span>
                            ${THEMES.map((t) => `
                                <button
                                    type="button"
                                    class="sys-nav-swatch ${t.id === currentTheme ? 'active' : ''}"
                                    data-nav-theme="${t.id}"
                                    title="${t.label}"
                                    aria-label="Switch theme to ${t.label}"
                                    style="background:${t.swatch};"
                                ></button>
                            `).join('')}
                        </div>
                        <div class="d-none d-sm-flex align-items-center gap-2 text-subtle-ink" style="font-size:0.72rem;">
                            <span><span class="sys-nav-kbd">\u2191</span> <span class="sys-nav-kbd">\u2193</span> navigate</span>
                            <span><span class="sys-nav-kbd">\u21b5</span> open</span>
                        </div>
                    </div>
                </div>
            </div>
        `;

        const overlay = this.rootEl.querySelector('#sys-nav-overlay');
        const input = this.rootEl.querySelector('#sys-nav-search');

        overlay?.addEventListener('click', (e) => {
            if (e.target === overlay) this.close();
        });
        this.rootEl.querySelector('#sys-nav-close-btn')?.addEventListener('click', () => this.close());

        input?.addEventListener('input', (e) => {
            this.query = e.target.value;
            this.highlightIndex = 0;
            this._renderResultsOnly();
        });

        // Bind keyboard navigation & Tab focus trap on the modal overlay (works even after clicking theme swatches)
        overlay?.addEventListener('keydown', (e) => {
            const results = this.currentResults;
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                if (results.length > 0) {
                    this.highlightIndex = (this.highlightIndex + 1) % results.length;
                    this._updateHighlightDOM();
                }
            } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                if (results.length > 0) {
                    this.highlightIndex = (this.highlightIndex - 1 + results.length) % results.length;
                    this._updateHighlightDOM();
                }
            } else if (e.key === 'Enter' && !e.isComposing && (e.target === input || !e.target?.closest?.('[data-nav-theme], #sys-nav-close-btn'))) {
                e.preventDefault();
                const chosen = results[this.highlightIndex];
                if (chosen) {
                    this.close();
                    chosen.run();
                }
            } else if (e.key === 'Tab') {
                const focusables = Array.from(overlay.querySelectorAll('input, button:not(:disabled), [tabindex]:not([tabindex="-1"])')).filter((el) => el.offsetParent !== null);
                if (focusables.length > 0) {
                    const first = focusables[0];
                    const last = focusables[focusables.length - 1];
                    if (e.shiftKey && document.activeElement === first) {
                        e.preventDefault();
                        last.focus();
                    } else if (!e.shiftKey && document.activeElement === last) {
                        e.preventDefault();
                        first.focus();
                    }
                }
            }
        });

        this.rootEl.querySelectorAll('[data-nav-theme]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const theme = btn.dataset.navTheme;
                const found = THEMES.find((t) => t.id === theme) || THEMES[0];
                document.documentElement.setAttribute('data-theme', found.id);
                document.documentElement.setAttribute('data-bs-theme', found.id === 'light' ? 'light' : 'dark');
                localStorage.setItem('lobey-theme', found.id);
                const metaTheme = document.querySelector('meta[name="theme-color"]');
                if (metaTheme) metaTheme.setAttribute('content', found.meta || '#0B0C0E');
                this.rootEl.querySelectorAll('[data-nav-theme]').forEach((b) => b.classList.toggle('active', b === btn));
                document.querySelectorAll('.theme-option').forEach((b) => {
                    const act = b.dataset.theme === found.id;
                    b.classList.toggle('active', act);
                    b.setAttribute('aria-checked', String(act));
                });
            });
        });

        this._renderResultsOnly();

        requestAnimationFrame(() => {
            if (input) {
                input.focus();
                input.setSelectionRange(input.value.length, input.value.length);
            }
        });
    }

    _renderResultsOnly() {
        const bodyEl = this.rootEl?.querySelector('#sys-nav-body');
        if (!bodyEl) return;

        const results = this._buildResults();
        this.currentResults = results;
        if (this.highlightIndex >= results.length) {
            this.highlightIndex = Math.max(0, results.length - 1);
        }

        if (results.length === 0) {
            bodyEl.innerHTML = `
                <div class="text-center py-5 px-3">
                    <div class="text-muted-ink small mb-1">No matching apps, students, class arms, or receipts</div>
                    <div class="text-subtle-ink" style="font-size:0.76rem;">Try searching "Academics", "JSS 1", a student name, or a receipt number like "RCT-".</div>
                </div>
            `;
            return;
        }

        const grouped = new Map();
        results.forEach((item, flatIdx) => {
            if (!grouped.has(item.group)) grouped.set(item.group, []);
            grouped.get(item.group).push({ ...item, flatIdx });
        });

        bodyEl.innerHTML = Array.from(grouped.entries()).map(([groupName, items]) => `
            <div class="sys-nav-group">
                <div class="sys-nav-group-title">${escapeHtml(groupName)}</div>
                ${items.map((item) => `
                    <button
                        type="button"
                        class="sys-nav-item ${item.flatIdx === this.highlightIndex ? 'highlighted' : ''}"
                        data-flat-idx="${item.flatIdx}"
                    >
                        <span class="sys-nav-item-icon">${renderIcon(item.icon, { size: 16 })}</span>
                        <span class="min-w-0 flex-grow-1 text-start">
                            <span class="d-block small fw-medium text-white text-truncate tabular-nums">${escapeHtml(item.label)}</span>
                            <span class="d-block text-subtle-ink text-truncate tabular-nums" style="font-size:0.74rem;">${escapeHtml(item.subtitle)}</span>
                        </span>
                        ${item.active ? `<span class="lobey-pill text-white" style="font-size:0.68rem;">Open</span>` : ''}
                        ${item.badge && !item.active ? `<span class="${item.monoBadge ? 'font-mono-subtle text-muted-ink' : 'section-badge-code'} tabular-nums flex-shrink-0">${escapeHtml(item.badge)}</span>` : ''}
                    </button>
                `).join('')}
            </div>
        `).join('');

        bodyEl.querySelectorAll('.sys-nav-item').forEach((btn) => {
            btn.addEventListener('mouseenter', () => {
                this.highlightIndex = Number(btn.dataset.flatIdx);
                this._updateHighlightDOM();
            });
            btn.addEventListener('click', () => {
                const chosen = this.currentResults[Number(btn.dataset.flatIdx)];
                if (chosen) {
                    this.close();
                    chosen.run();
                }
            });
        });
    }

    _updateHighlightDOM() {
        if (!this.rootEl) return;
        this.rootEl.querySelectorAll('.sys-nav-item').forEach((btn) => {
            const active = Number(btn.dataset.flatIdx) === this.highlightIndex;
            btn.classList.toggle('highlighted', active);
            if (active) btn.scrollIntoView({ block: 'nearest' });
        });
    }
}
