/**
 * ============================================================================
 * LOBEY OS - DISCLOSURE ARCHITECTURE CONTROLLER (Modals, Drawers, Collapsibles)
 * ============================================================================
 * Centralized Vanilla JS ES Module wrapping Bootstrap 5.3 Modals, Offcanvas,
 * and Collapse/Accordion with strict anti-clutter discipline:
 *   - Singleton DOM containers (zero DOM bloat across SPA route transitions)
 *   - Zero modal-on-modal stacking (drawers use inline two-step footer confirms)
 *   - Dirty-form unsaved-change protection inside slide-over drawers
 *   - Automatic focus management ([autofocus] on open, trigger restore on close)
 *   - Escape key dismissal & sticky header/footer ergonomics
 */
import {
    escapeHtml,
    normalizeMonochromeContent,
    setButtonLoading,
    setFieldError,
    clearFieldError,
    bindPasswordToggles,
    renderPinKeypad,
    bindPinKeypad,
    renderLongPressButton,
    bindLongPressButton
} from './components.js';
import { renderIcon } from './icons.js';

const MODAL_ID = 'lobey-singleton-modal';
const DRAWER_ID = 'lobey-singleton-drawer';

function getBootstrap() {
    return typeof window !== 'undefined' ? window.bootstrap : null;
}

function focusFirstInteractive(container) {
    if (!container) return;
    const target =
        container.querySelector('[autofocus]:not([disabled])') ||
        container.querySelector('input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled])') ||
        container.querySelector('button:not([data-bs-dismiss]):not([disabled])');
    target?.focus?.({ preventScroll: true });
}

function restoreFocusSafe(el) {
    if (el && typeof el.focus === 'function' && document.contains(el)) {
        try {
            el.focus({ preventScroll: true });
        } catch {
            /* noop */
        }
    }
}

// ============================================================================
// 1. SINGLETON CENTERED MODAL MANAGER (Bootstrap 5.3 Modal, max 460-560px)
// ============================================================================
class ModalManagerClass {
    constructor() {
        this._el = null;
        this._bsModal = null;
        this._state = null;
    }

    _ensureElement() {
        let el = document.getElementById(MODAL_ID);
        if (!el) {
            el = document.createElement('div');
            el.id = MODAL_ID;
            el.className = 'modal fade lobey-bs-modal';
            el.tabIndex = -1;
            el.setAttribute('aria-hidden', 'true');
            el.setAttribute('aria-labelledby', `${MODAL_ID}-title`);
            el.innerHTML = `
                <div class="modal-dialog modal-dialog-centered lobey-modal-dialog--md">
                    <div class="modal-content lobey-modal-surface">
                        <div class="modal-header lobey-modal-header">
                            <div class="d-flex align-items-center gap-3 min-w-0 flex-grow-1">
                                <span class="lobey-modal-icon-wrap d-none" id="${MODAL_ID}-icon" aria-hidden="true"></span>
                                <div class="min-w-0 flex-grow-1">
                                    <div class="lobey-modal-kicker d-none" id="${MODAL_ID}-kicker"></div>
                                    <div class="d-flex align-items-center gap-2">
                                        <h2 class="modal-title h6 fw-semibold text-white mb-0 text-truncate" id="${MODAL_ID}-title"></h2>
                                        <span class="lobey-pill d-none" id="${MODAL_ID}-badge"></span>
                                    </div>
                                    <div class="text-subtle-ink small text-truncate" id="${MODAL_ID}-subtitle"></div>
                                </div>
                            </div>
                            <button type="button" class="lobey-icon-btn lobey-modal-close-btn flex-shrink-0" data-bs-dismiss="modal" aria-label="Close dialog" title="Close dialog (Esc)">
                                ${renderIcon('x', { size: 16 })}
                            </button>
                        </div>
                        <div class="modal-body lobey-modal-body" id="${MODAL_ID}-body"></div>
                        <div class="modal-footer lobey-modal-footer d-none" id="${MODAL_ID}-footer"></div>
                    </div>
                </div>
            `;
            document.body.appendChild(el);

            el.addEventListener('shown.bs.modal', () => {
                el.scrollTop = 0;
                const b = el.querySelector(`#${MODAL_ID}-body`);
                if (b) b.scrollTop = 0;
                focusFirstInteractive(el.querySelector('.modal-content'));
                if (typeof this._state?.savedScrollY === 'number' && Math.abs(window.scrollY - this._state.savedScrollY) > 4) {
                    window.scrollTo({ top: this._state.savedScrollY, behavior: 'instant' });
                }
                this._state?.onShown?.(this._buildApi());
            });

            el.addEventListener('hidden.bs.modal', () => {
                if (this._pendingShow) {
                    this._pendingShow = false;
                    this._bsModal?.show();
                    return;
                }
                const prevState = this._state;
                this._state = null;
                if (!DrawerManager.isOpen()) {
                    document.body.classList.remove('lobey-overlay-lock');
                    restoreFocusSafe(prevState?.prevFocus);
                }
                prevState?.onClose?.();
            });
        }
        if (el.parentElement !== document.body) {
            document.body.appendChild(el);
        }
        this._el = el;
        const bs = getBootstrap();
        if (bs?.Modal && !this._bsModal) {
            this._bsModal = bs.Modal.getOrCreateInstance(el, {
                backdrop: true,
                keyboard: true,
                focus: true
            });
        }
        return el;
    }

    _buildApi() {
        const el = this._el;
        const bodyEl = el?.querySelector(`#${MODAL_ID}-body`);
        const footerEl = el?.querySelector(`#${MODAL_ID}-footer`);
        return {
            el,
            bodyEl,
            footerEl,
            setTitle(title, subtitle = null) {
                const tEl = el?.querySelector(`#${MODAL_ID}-title`);
                const sEl = el?.querySelector(`#${MODAL_ID}-subtitle`);
                const hEl = el?.querySelector('.lobey-modal-header');
                if (tEl && title != null) tEl.textContent = title;
                if (sEl && subtitle != null) {
                    sEl.textContent = subtitle;
                    sEl.classList.toggle('d-none', !subtitle);
                }
                if (hEl && tEl) {
                    const hasContent = Boolean(tEl.textContent || (sEl && !sEl.classList.contains('d-none')));
                    hEl.classList.toggle('lobey-modal-header--floating', !hasContent);
                }
            },
            setKicker(kicker) {
                const kEl = el?.querySelector(`#${MODAL_ID}-kicker`);
                if (kEl) {
                    kEl.textContent = kicker || '';
                    kEl.classList.toggle('d-none', !kicker);
                }
            },
            setBadge(badge, cls = '') {
                const bEl = el?.querySelector(`#${MODAL_ID}-badge`);
                if (bEl) {
                    bEl.textContent = badge || '';
                    bEl.className = `lobey-pill ${cls}`.trim();
                    bEl.classList.toggle('d-none', !badge);
                }
            },
            setBody(html) {
                if (!bodyEl) return;
                bodyEl.innerHTML = normalizeMonochromeContent(html);
                bindPasswordToggles(bodyEl);
                bindPinKeypad(bodyEl);
            },
            setFooter(html) {
                if (!footerEl) return;
                if (html) {
                    footerEl.innerHTML = html;
                    footerEl.classList.remove('d-none');
                } else {
                    footerEl.innerHTML = '';
                    footerEl.classList.add('d-none');
                }
            },
            close: () => this.close()
        };
    }

    isOpen() {
        return Boolean(this._el?.classList.contains('show'));
    }

    close() {
        if (!this._el) return;
        this._pendingShow = false;
        if (this._bsModal) {
            this._bsModal.hide();
        } else {
            this._el.classList.remove('show');
            this._el.style.display = 'none';
            document.getElementById(`${MODAL_ID}-fallback-backdrop`)?.remove();
            document.body.classList.remove('lobey-overlay-lock');
            const prev = this._state;
            this._state = null;
            restoreFocusSafe(prev?.prevFocus);
            prev?.onClose?.();
        }
    }

    /**
     * Open centered modal inside the singleton Bootstrap 5 container.
     * Always viewport-pinned regardless of page scroll position.
     * Enforces zero modal-on-modal stacking.
     */
    open({
        title = '',
        subtitle = '',
        kicker = '',
        icon = '',
        iconTone = '', // '' | 'danger' | 'warning' | 'success' | 'sync'
        badge = '',
        bodyHtml = '',
        footerHtml = '',
        size = 'sm', // 'sm' (460px) | 'md' (520px) | 'lg' (560px) | 'xl' (680px)
        scrollable = false,
        staticBackdrop = false,
        hideHeader = false,
        trigger = null,
        onMount = null,
        onShown = null,
        onClose = null
    } = {}) {
        const el = this._ensureElement();
        const prevFocus = trigger || document.activeElement;
        const savedScrollY = window.scrollY;

        // Notify previous modal state if replacing an already-open singleton modal
        const replacedState = this._state;
        if (replacedState) {
            this._state = null;
            try { replacedState.onClose?.(); } catch {}
        }

        // Enforce zero modal-on-modal stacking: close any open drawer first if needed
        if (DrawerManager.isOpen() && !this.isOpen()) {
            DrawerManager.forceClose();
        }

        const dialog = el.querySelector('.modal-dialog');
        const sizeCls = size === 'xl'
            ? 'lobey-modal-dialog--xl'
            : (size === 'lg' ? 'lobey-modal-dialog--lg' : (size === 'md' ? 'lobey-modal-dialog--md' : 'lobey-modal-dialog--sm'));
        dialog.className = [
            'modal-dialog',
            'modal-dialog-centered',
            scrollable ? 'modal-dialog-scrollable' : '',
            sizeCls
        ].filter(Boolean).join(' ');

        const headerEl = el.querySelector('.lobey-modal-header');
        const iconEl = el.querySelector(`#${MODAL_ID}-icon`);
        const kickerEl = el.querySelector(`#${MODAL_ID}-kicker`);
        const titleEl = el.querySelector(`#${MODAL_ID}-title`);
        const badgeEl = el.querySelector(`#${MODAL_ID}-badge`);
        const subtitleEl = el.querySelector(`#${MODAL_ID}-subtitle`);
        const bodyEl = el.querySelector(`#${MODAL_ID}-body`);
        const footerEl = el.querySelector(`#${MODAL_ID}-footer`);
        const closeBtn = el.querySelector('[data-bs-dismiss="modal"]');

        if (kickerEl) {
            kickerEl.textContent = kicker || '';
            kickerEl.classList.toggle('d-none', !kicker);
        }

        if (iconEl) {
            if (icon) {
                iconEl.innerHTML = renderIcon(icon, { size: 17 });
                iconEl.className = `lobey-modal-icon-wrap ${iconTone ? `is-${escapeHtml(iconTone)}` : ''}`.trim();
            } else {
                iconEl.innerHTML = '';
                iconEl.className = 'lobey-modal-icon-wrap d-none';
            }
        }

        if (badgeEl) {
            badgeEl.textContent = badge || '';
            badgeEl.classList.toggle('d-none', !badge);
        }

        titleEl.textContent = title;
        subtitleEl.textContent = subtitle;
        subtitleEl.classList.toggle('d-none', !subtitle);

        const isFloatingHeader = Boolean(hideHeader || (!title && !subtitle && !kicker && !icon && !badge));
        if (headerEl) {
            headerEl.classList.toggle('lobey-modal-header--floating', isFloatingHeader);
        }

        if (closeBtn) {
            closeBtn.classList.toggle('d-none', Boolean(staticBackdrop));
            closeBtn.disabled = Boolean(staticBackdrop);
        }
        bodyEl.innerHTML = normalizeMonochromeContent(bodyHtml);
        el.scrollTop = 0;
        bodyEl.scrollTop = 0;

        if (footerHtml) {
            footerEl.innerHTML = footerHtml;
            footerEl.classList.remove('d-none');
        } else {
            footerEl.innerHTML = '';
            footerEl.classList.add('d-none');
        }

        // Update backdrop & keyboard Escape options strictly
        if (this._bsModal?._config) {
            this._bsModal._config.backdrop = staticBackdrop ? 'static' : true;
            this._bsModal._config.keyboard = !staticBackdrop;
        }

        this._state = { prevFocus, savedScrollY, staticBackdrop: Boolean(staticBackdrop), onShown, onClose };
        const api = this._buildApi();

        bindPasswordToggles(el);
        bindPinKeypad(el);
        onMount?.(api);

        if (this._bsModal) {
            if (this._bsModal._isTransitioning && !this.isOpen()) {
                this._pendingShow = true;
            } else {
                this._pendingShow = false;
                this._bsModal.show();
            }
        } else {
            document.getElementById(`${MODAL_ID}-fallback-backdrop`)?.remove();
            const bd = document.createElement('div');
            bd.id = `${MODAL_ID}-fallback-backdrop`;
            bd.className = 'modal-backdrop fade show';
            if (!staticBackdrop) bd.addEventListener('click', () => this.close());
            document.body.appendChild(bd);
            document.body.classList.add('lobey-overlay-lock');
            el.style.display = 'block';
            el.removeAttribute('aria-hidden');
            el.classList.add('show');
            focusFirstInteractive(el);
        }

        return api;
    }
}

export const ModalManager = new ModalManagerClass();

// ============================================================================
// 2. SINGLETON SLIDE-OVER DRAWER MANAGER (Bootstrap 5.3 Offcanvas, 420-540px)
// ============================================================================
class DrawerManagerClass {
    constructor() {
        this._el = null;
        this._bsOffcanvas = null;
        this._state = null;
        this._bypassDirtyCheck = false;
        this._docMenuBound = false;
    }

    _ensureElement() {
        let el = document.getElementById(DRAWER_ID);
        if (!el) {
            el = document.createElement('div');
            el.id = DRAWER_ID;
            el.className = 'offcanvas offcanvas-end lobey-bs-offcanvas lobey-offcanvas--md';
            el.tabIndex = -1;
            el.setAttribute('aria-labelledby', `${DRAWER_ID}-title`);
            el.innerHTML = `
                <div class="offcanvas-header lobey-offcanvas-header">
                    <div class="d-flex align-items-center gap-3 min-w-0 flex-grow-1">
                        <span class="lobey-drawer-icon-wrap d-none" id="${DRAWER_ID}-icon" aria-hidden="true"></span>
                        <div class="min-w-0 flex-grow-1">
                            <div class="lobey-drawer-kicker d-none" id="${DRAWER_ID}-kicker"></div>
                            <div class="d-flex align-items-center gap-2">
                                <h2 class="offcanvas-title h6 fw-semibold text-white mb-0 text-truncate" id="${DRAWER_ID}-title"></h2>
                                <span class="lobey-pill d-none" id="${DRAWER_ID}-badge"></span>
                            </div>
                            <div class="text-subtle-ink small text-truncate" id="${DRAWER_ID}-subtitle"></div>
                        </div>
                    </div>
                    <div class="lobey-drawer-actions d-flex align-items-center gap-1 flex-shrink-0">
                        <button type="button" class="lobey-icon-btn lobey-drawer-action-btn" id="${DRAWER_ID}-expand-btn" data-drawer-expand data-tooltip="Expand width" aria-label="Expand width">
                            ${renderIcon('arrows-left-right', { size: 15 })}
                        </button>
                        <div class="position-relative" id="${DRAWER_ID}-menu-wrap">
                            <button type="button" class="lobey-icon-btn lobey-drawer-action-btn" id="${DRAWER_ID}-menu-btn" data-drawer-menu data-tooltip="More actions" aria-label="More actions" aria-expanded="false">
                                ${renderIcon('more-vertical', { size: 15 })}
                            </button>
                            <div class="lobey-drawer-menu-dropdown d-none" id="${DRAWER_ID}-menu-dropdown" role="menu">
                                <div class="lobey-drawer-menu-header small text-subtle-ink px-3 py-1 font-mono" style="font-size:0.68rem;">DRAWER ACTIONS</div>
                                <div id="${DRAWER_ID}-menu-items" class="d-flex flex-column py-1"></div>
                            </div>
                        </div>
                        <button type="button" class="lobey-icon-btn lobey-drawer-close-btn flex-shrink-0" data-drawer-close aria-label="Close panel" data-tooltip="Close panel" data-tooltip-kbd="Esc">
                            ${renderIcon('x', { size: 16 })}
                        </button>
                    </div>
                </div>
                <div class="lobey-drawer-subnav d-none" id="${DRAWER_ID}-subnav" role="tablist" aria-label="Drawer navigation"></div>
                <div class="offcanvas-body lobey-offcanvas-body" id="${DRAWER_ID}-body"></div>
                <div class="lobey-offcanvas-footer d-none" id="${DRAWER_ID}-footer"></div>
            `;
            document.body.appendChild(el);

            el.addEventListener('shown.bs.offcanvas', () => {
                const b = el.querySelector(`#${DRAWER_ID}-body`);
                if (b) b.scrollTop = 0;
                focusFirstInteractive(b);
                if (typeof this._state?.savedScrollY === 'number' && Math.abs(window.scrollY - this._state.savedScrollY) > 4) {
                    window.scrollTo({ top: this._state.savedScrollY, behavior: 'instant' });
                }
                this._state?.onShown?.(this._buildApi());
            });

            // Intercept Bootstrap offcanvas hide when form inside is dirty
            el.addEventListener('hide.bs.offcanvas', (e) => {
                if (!this._bypassDirtyCheck && this._state?.dirty) {
                    e.preventDefault();
                    this._showUnsavedGuard();
                }
            });

            el.addEventListener('hidden.bs.offcanvas', () => {
                this._bypassDirtyCheck = false;
                el.classList.remove('lobey-offcanvas--expanded');
                const expandBtn = el.querySelector(`#${DRAWER_ID}-expand-btn`);
                if (expandBtn) {
                    expandBtn.innerHTML = renderIcon('arrows-left-right', { size: 15 });
                    expandBtn.setAttribute('data-tooltip', 'Expand width');
                    expandBtn.setAttribute('aria-label', 'Expand width');
                }
                el.querySelector(`#${DRAWER_ID}-menu-dropdown`)?.classList.add('d-none');
                el.querySelector(`#${DRAWER_ID}-menu-btn`)?.setAttribute('aria-expanded', 'false');
                if (this._pendingShow) {
                    this._pendingShow = false;
                    this._bsOffcanvas?.show();
                    return;
                }
                const prevState = this._state;
                this._state = null;
                if (!ModalManager.isOpen()) {
                    document.body.classList.remove('lobey-overlay-lock');
                    restoreFocusSafe(prevState?.prevFocus);
                }
                prevState?.cancelFooterConfirm?.();
                prevState?.onClose?.();
            });

            // Track form dirtiness passively without clearing any inputs
            el.addEventListener('input', (e) => {
                if (this._state?.trackDirty && e.target.closest('form')) {
                    this._state.dirty = true;
                }
            });
            el.addEventListener('change', (e) => {
                if (this._state?.trackDirty && e.target.closest('form')) {
                    this._state.dirty = true;
                }
            });

            el.addEventListener('click', (e) => {
                if (e.target.closest('[data-drawer-close]')) {
                    this.close();
                }
            });

            // Width expander toggle
            el.querySelector('[data-drawer-expand]')?.addEventListener('click', () => {
                this._toggleExpand();
            });

            // Menu toggle
            const menuBtn = el.querySelector('[data-drawer-menu]');
            const menuDropdown = el.querySelector(`#${DRAWER_ID}-menu-dropdown`);
            menuBtn?.addEventListener('click', (e) => {
                e.stopPropagation();
                const isHidden = menuDropdown?.classList.toggle('d-none');
                menuBtn.setAttribute('aria-expanded', String(!isHidden));
            });

            // Subnav tab click delegation
            el.querySelector(`#${DRAWER_ID}-subnav`)?.addEventListener('click', (e) => {
                const tabBtn = e.target.closest('[data-drawer-tab]');
                if (!tabBtn) return;
                const tabId = tabBtn.dataset.drawerTab;
                this._setActiveTab(tabId);
            });

            if (!this._docMenuBound) {
                this._docMenuBound = true;
                document.addEventListener('click', (e) => {
                    if (!e.target.closest(`#${DRAWER_ID}-menu-wrap`)) {
                        document.querySelector(`#${DRAWER_ID}-menu-dropdown`)?.classList.add('d-none');
                        document.querySelector(`#${DRAWER_ID}-menu-btn`)?.setAttribute('aria-expanded', 'false');
                    }
                });
            }
        }
        if (el.parentElement !== document.body) {
            document.body.appendChild(el);
        }
        this._el = el;
        const bs = getBootstrap();
        if (bs?.Offcanvas && !this._bsOffcanvas) {
            this._bsOffcanvas = bs.Offcanvas.getOrCreateInstance(el, {
                backdrop: true,
                keyboard: true,
                scroll: false
            });
        }
        return el;
    }

    _showUnsavedGuard() {
        const api = this._buildApi();
        api.confirmInFooter({
            prompt: 'You have unsaved changes.',
            cancelLabel: 'Keep Editing',
            confirmLabel: 'Discard & Close',
            destructive: true,
            onConfirm: () => this.forceClose()
        });
    }

    _toggleExpand(forceState = null) {
        if (!this._el) return;
        const willExpand = forceState !== null ? Boolean(forceState) : !this._el.classList.contains('lobey-offcanvas--expanded');
        this._el.classList.toggle('lobey-offcanvas--expanded', willExpand);
        const expandBtn = this._el.querySelector(`#${DRAWER_ID}-expand-btn`);
        if (expandBtn) {
            expandBtn.innerHTML = renderIcon(willExpand ? 'minimize' : 'arrows-left-right', { size: 15 });
            expandBtn.setAttribute('data-tooltip', willExpand ? 'Contract width' : 'Expand width');
            expandBtn.setAttribute('aria-label', willExpand ? 'Contract width' : 'Expand width');
        }
        this._state?.onExpandChange?.(willExpand);
    }

    _renderTabs(tabs = [], activeTab = '', onTabChange = null) {
        const subnav = this._el?.querySelector(`#${DRAWER_ID}-subnav`);
        if (!subnav) return;
        if (!Array.isArray(tabs) || tabs.length === 0) {
            subnav.innerHTML = '';
            subnav.classList.add('d-none');
            return;
        }

        const effectiveActive = activeTab || tabs[0].id;
        if (this._state) {
            this._state.tabs = tabs;
            this._state.activeTab = effectiveActive;
            this._state.onTabChange = onTabChange;
        }

        subnav.innerHTML = tabs.map((t) => {
            const isActive = t.id === effectiveActive;
            const iconHtml = t.icon ? renderIcon(t.icon, { size: 14 }) : '';
            const countHtml = t.count !== undefined ? `<span class="badge bg-secondary bg-opacity-25" style="font-size:0.68rem;">${escapeHtml(t.count)}</span>` : '';
            return `
                <button type="button" class="lobey-drawer-tab-btn ${isActive ? 'active' : ''}" data-drawer-tab="${escapeHtml(t.id)}" role="tab" aria-selected="${isActive}">
                    ${iconHtml}
                    <span>${escapeHtml(t.label || t.id)}</span>
                    ${countHtml}
                </button>
            `;
        }).join('');
        subnav.classList.remove('d-none');

        this._switchTabPanes(effectiveActive);
    }

    _setActiveTab(tabId) {
        if (!this._el || !tabId) return;
        const subnav = this._el.querySelector(`#${DRAWER_ID}-subnav`);
        if (subnav) {
            subnav.querySelectorAll('[data-drawer-tab]').forEach((btn) => {
                const isCur = btn.dataset.drawerTab === tabId;
                btn.classList.toggle('active', isCur);
                btn.setAttribute('aria-selected', String(isCur));
            });
        }
        if (this._state) {
            this._state.activeTab = tabId;
            this._state.onTabChange?.(tabId, this._buildApi());
        }
        this._switchTabPanes(tabId);
    }

    _switchTabPanes(tabId) {
        const bodyEl = this._el?.querySelector(`#${DRAWER_ID}-body`);
        if (!bodyEl) return;
        const panes = bodyEl.querySelectorAll('[data-drawer-tab-pane]');
        if (panes.length > 0) {
            panes.forEach((pane) => {
                const matches = pane.dataset.drawerTabPane === tabId;
                pane.classList.toggle('d-none', !matches);
            });
        }
    }

    _renderMenuItems(menuItems = []) {
        const listEl = this._el?.querySelector(`#${DRAWER_ID}-menu-items`);
        if (!listEl) return;

        const defaultItems = [
            {
                label: 'Toggle Wide View',
                icon: 'arrows-left-right',
                onClick: () => this._toggleExpand()
            },
            {
                label: 'Print Drawer View',
                icon: 'printer',
                shortcut: '\u2318P',
                onClick: () => window.print()
            },
            {
                label: 'Copy Details',
                icon: 'copy',
                onClick: async () => {
                    const title = (this._el.querySelector(`#${DRAWER_ID}-title`)?.textContent || '').trim();
                    const subtitle = (this._el.querySelector(`#${DRAWER_ID}-subtitle`)?.textContent || '').trim();
                    const headerLine = subtitle ? `${title} \u2014 ${subtitle}` : title;
                    const text = `${headerLine}\n${window.location.href}`;
                    try {
                        if (!navigator.clipboard?.writeText) {
                            throw new Error('Clipboard unavailable');
                        }
                        await navigator.clipboard.writeText(text);
                        const { toast } = await import('./notifications.js');
                        toast.success('Copied', 'Drawer summary copied to clipboard');
                    } catch {
                        const { toast } = await import('./notifications.js').catch(() => ({ toast: null }));
                        toast?.warning?.('Copy unavailable', 'Clipboard permission was denied by the browser.');
                    }
                }
            },
            {
                label: 'Close Drawer',
                icon: 'x',
                shortcut: 'Esc',
                destructive: true,
                onClick: () => this.close()
            }
        ];

        const allItems = (menuItems && menuItems.length > 0) ? [...menuItems, { divider: true }, ...defaultItems] : defaultItems;

        listEl.innerHTML = allItems.map((item, idx) => {
            if (item.divider) {
                return '<div class="dropdown-divider my-1 border-secondary border-opacity-10"></div>';
            }
            const isDanger = Boolean(item.destructive || item.danger);
            const iconHtml = item.icon
                ? `<span class="lobey-drawer-menu-icon text-subtle-ink d-inline-flex align-items-center justify-content-center flex-shrink-0" style="width:16px;">${renderIcon(item.icon, { size: 14 })}</span>`
                : '';
            const shortcutHtml = item.shortcut ? `<span class="sys-nav-kbd ms-auto">${escapeHtml(item.shortcut)}</span>` : '';
            const textCls = isDanger ? 'danger text-danger' : 'text-white';
            return `
                <button type="button" class="lobey-drawer-menu-item ${textCls}" role="menuitem" data-drawer-menu-idx="${idx}">
                    ${iconHtml}
                    <span class="flex-grow-1 text-truncate">${escapeHtml(item.label)}</span>
                    ${shortcutHtml}
                </button>
            `;
        }).join('');

        listEl.querySelectorAll('[data-drawer-menu-idx]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const idx = Number(btn.dataset.drawerMenuIdx);
                const item = allItems[idx];
                this._el?.querySelector(`#${DRAWER_ID}-menu-dropdown`)?.classList.add('d-none');
                this._el?.querySelector(`#${DRAWER_ID}-menu-btn`)?.setAttribute('aria-expanded', 'false');
                const api = this._buildApi();
                if (typeof item?.onSelect === 'function') {
                    item.onSelect(api);
                } else if (typeof item?.onClick === 'function') {
                    item.onClick(api);
                }
            });
        });
    }

    _buildApi() {
        const el = this._el;
        const bodyEl = el?.querySelector(`#${DRAWER_ID}-body`);
        const footerEl = el?.querySelector(`#${DRAWER_ID}-footer`);
        const self = this;

        return {
            el,
            bodyEl,
            footerEl,
            setTitle(title, subtitle = null) {
                const tEl = el?.querySelector(`#${DRAWER_ID}-title`);
                const sEl = el?.querySelector(`#${DRAWER_ID}-subtitle`);
                if (tEl && title != null) tEl.textContent = title;
                if (sEl && subtitle != null) {
                    sEl.textContent = subtitle;
                    sEl.classList.toggle('d-none', !subtitle);
                }
            },
            setKicker(kicker) {
                const kEl = el?.querySelector(`#${DRAWER_ID}-kicker`);
                if (kEl) {
                    kEl.textContent = kicker || '';
                    kEl.classList.toggle('d-none', !kicker);
                }
            },
            setBadge(badge, cls = '') {
                const bEl = el?.querySelector(`#${DRAWER_ID}-badge`);
                if (bEl) {
                    bEl.textContent = badge || '';
                    bEl.className = `lobey-pill ${cls}`.trim();
                    bEl.classList.toggle('d-none', !badge);
                }
            },
            setTabs(tabs = [], activeTab = '', onTabChange = null) {
                self._renderTabs(tabs, activeTab, onTabChange);
            },
            setActiveTab(tabId) {
                self._setActiveTab(tabId);
            },
            setMenuItems(items = []) {
                self._renderMenuItems(items);
            },
            toggleExpand(forceState = null) {
                self._toggleExpand(forceState);
            },
            setBody(html) {
                if (!bodyEl) return;
                bodyEl.innerHTML = normalizeMonochromeContent(html);
                bindPasswordToggles(bodyEl);
                bindPinKeypad(bodyEl);
            },
            setFooter(html) {
                if (!footerEl) return;
                if (self._state) self._state.savedFooterHtml = html;
                if (html) {
                    footerEl.innerHTML = html;
                    footerEl.classList.remove('d-none');
                } else {
                    footerEl.innerHTML = '';
                    footerEl.classList.add('d-none');
                }
            },
            markDirty(isDirty = true) {
                if (self._state) self._state.dirty = Boolean(isDirty);
            },
            confirmInFooter({
                prompt = 'Are you sure?',
                cancelLabel = 'Cancel',
                confirmLabel = 'Confirm',
                destructive = true,
                holdToConfirm = null,
                durationMs = 1400,
                onConfirm = null,
                onCancel = null
            } = {}) {
                if (!footerEl) return Promise.resolve(false);
                const prevHtml = self._state?.savedFooterHtml ?? (footerEl.classList.contains('d-none') ? '' : footerEl.innerHTML);
                if (self._state && self._state.savedFooterHtml === undefined) {
                    self._state.savedFooterHtml = prevHtml;
                }

                return new Promise((resolve) => {
                    let settled = false;
                    const settle = (val) => {
                        if (settled) return;
                        settled = true;
                        if (self._state) self._state.cancelFooterConfirm = null;
                        resolve(val);
                    };

                    if (self._state) {
                        self._state.cancelFooterConfirm = () => settle(false);
                    }

                    const restoreFooter = () => {
                        if (prevHtml) {
                            footerEl.innerHTML = prevHtml;
                            footerEl.classList.remove('d-none');
                        } else {
                            footerEl.innerHTML = '';
                            footerEl.classList.add('d-none');
                        }
                        self._state?.onFooterRestore?.(footerEl);
                    };

                    const isCritical = holdToConfirm === true || (holdToConfirm !== false && (destructive || /delete|uninstall|remove|discard/i.test(`${confirmLabel} ${prompt}`)));

                    let confirmBtnHtml = '';
                    if (isCritical) {
                        const rawLabel = confirmLabel.startsWith('Hold to')
                            ? confirmLabel
                            : `Hold to ${confirmLabel}`;
                        confirmBtnHtml = `
                            <button type="button" class="asanshay-long-press asanshay-long-press--danger lobey-hold-to-delete px-3 py-1" data-inline-confirm data-asanshay-longpress data-duration="${Number(durationMs)}">
                                <span class="asanshay-long-press-fill" aria-hidden="true"></span>
                                <span class="asanshay-long-press-content d-inline-flex align-items-center gap-2">
                                    <span class="asanshay-long-press-icon">${renderIcon('trash', { size: 13 })}</span>
                                    <span class="asanshay-long-press-label" style="font-size:0.75rem;">${escapeHtml(rawLabel)}</span>
                                    <span class="asanshay-long-press-timer small text-muted-ink" aria-hidden="true" style="font-size:0.68rem;">Hold</span>
                                </span>
                            </button>
                        `;
                    } else {
                        confirmBtnHtml = `<button type="button" class="btn btn-primary-minimal btn-sm px-3" data-inline-confirm>${escapeHtml(confirmLabel)}</button>`;
                    }

                    footerEl.classList.remove('d-none');
                    footerEl.innerHTML = `
                        <div class="lobey-inline-confirm w-100" role="alert">
                            <span class="small fw-medium text-white">${escapeHtml(prompt)}</span>
                            <div class="d-flex align-items-center gap-2 flex-shrink-0">
                                <button type="button" class="btn btn-ghost-minimal btn-sm px-3" data-inline-cancel>${escapeHtml(cancelLabel)}</button>
                                ${confirmBtnHtml}
                            </div>
                        </div>
                    `;

                    const cancelBtn = footerEl.querySelector('[data-inline-cancel]');
                    const confirmBtn = footerEl.querySelector('[data-inline-confirm]');

                    let unbindHold = null;
                    const origSettle = settle;
                    const safeSettle = (val) => {
                        unbindHold?.();
                        unbindHold = null;
                        origSettle(val);
                    };

                    cancelBtn?.addEventListener('click', () => {
                        restoreFooter();
                        onCancel?.();
                        safeSettle(false);
                    });

                    if (isCritical && confirmBtn) {
                        unbindHold = bindLongPressButton(confirmBtn, async () => {
                            try {
                                if (onConfirm) {
                                    await onConfirm(confirmBtn, restoreFooter);
                                }
                            } finally {
                                safeSettle(true);
                            }
                        });
                    } else {
                        confirmBtn?.addEventListener('click', async () => {
                            try {
                                if (onConfirm) {
                                    await onConfirm(confirmBtn, restoreFooter);
                                }
                            } finally {
                                safeSettle(true);
                            }
                        });
                    }

                    (isCritical ? cancelBtn : confirmBtn)?.focus?.({ preventScroll: true });
                });
            },
            close: (force = false) => (force ? self.forceClose() : self.close())
        };
    }

    isOpen() {
        return Boolean(this._el?.classList.contains('show'));
    }

    close() {
        if (!this._el || !this.isOpen()) return;
        if (this._bsOffcanvas) {
            this._bsOffcanvas.hide();
        } else {
            this.forceClose();
        }
    }

    forceClose() {
        if (!this._el) return;
        this._pendingShow = false;
        this._bypassDirtyCheck = true;
        if (this._state) this._state.dirty = false;
        if (this._bsOffcanvas && this.isOpen()) {
            this._bsOffcanvas.hide();
        } else {
            this._el.classList.remove('show');
            this._el.style.visibility = '';
            this._el.style.transform = '';
            document.getElementById(`${DRAWER_ID}-fallback-backdrop`)?.remove();
            document.body.classList.remove('lobey-overlay-lock');
            const prev = this._state;
            this._state = null;
            this._bypassDirtyCheck = false;
            restoreFocusSafe(prev?.prevFocus);
            prev?.onClose?.();
        }
    }

    /**
     * Open a right-hand slide-over drawer (420px-740px+) in the singleton Bootstrap Offcanvas.
     * Always viewport-pinned regardless of page scroll position.
     */
    open({
        title = '',
        subtitle = '',
        kicker = '',
        icon = '',
        badge = '',
        bodyHtml = '',
        footerHtml = '',
        size = 'md', // 'sm' (420px) | 'md' (500px) | 'lg' (600px) | 'xl' (740px) | 'full' (900px)
        expandable = true,
        menuItems = [],
        tabs = [],
        activeTab = '',
        onTabChange = null,
        trackDirty = true,
        trigger = null,
        onMount = null,
        onShown = null,
        onClose = null,
        onFooterRestore = null,
        onExpandChange = null
    } = {}) {
        const el = this._ensureElement();
        const prevFocus = trigger || document.activeElement;
        const savedScrollY = window.scrollY;

        // Notify previous drawer owner before replacing singleton state so stale drawers never hijack new ones
        const replacedState = this._state;
        if (replacedState) {
            this._state = null;
            try { replacedState.cancelFooterConfirm?.(); } catch {}
            try { replacedState.onClose?.(); } catch {}
        }

        // Close any centered modal before opening a drawer
        if (ModalManager.isOpen()) {
            ModalManager.close();
        }

        el.classList.remove('lobey-offcanvas--sm', 'lobey-offcanvas--md', 'lobey-offcanvas--lg', 'lobey-offcanvas--xl', 'lobey-offcanvas--full', 'lobey-offcanvas--expanded');
        el.classList.add(
            size === 'sm' ? 'lobey-offcanvas--sm' :
            (size === 'lg' ? 'lobey-offcanvas--lg' :
            (size === 'xl' ? 'lobey-offcanvas--xl' :
            (size === 'full' ? 'lobey-offcanvas--full' : 'lobey-offcanvas--md')))
        );

        const iconEl = el.querySelector(`#${DRAWER_ID}-icon`);
        const kickerEl = el.querySelector(`#${DRAWER_ID}-kicker`);
        const titleEl = el.querySelector(`#${DRAWER_ID}-title`);
        const badgeEl = el.querySelector(`#${DRAWER_ID}-badge`);
        const subtitleEl = el.querySelector(`#${DRAWER_ID}-subtitle`);
        const bodyEl = el.querySelector(`#${DRAWER_ID}-body`);
        const footerEl = el.querySelector(`#${DRAWER_ID}-footer`);
        const expandBtn = el.querySelector(`#${DRAWER_ID}-expand-btn`);

        if (expandBtn) {
            expandBtn.classList.toggle('d-none', !expandable);
            expandBtn.innerHTML = renderIcon('arrows-left-right', { size: 15 });
            expandBtn.setAttribute('data-tooltip', 'Expand width');
            expandBtn.setAttribute('aria-label', 'Expand width');
        }
        el.querySelector(`#${DRAWER_ID}-menu-dropdown`)?.classList.add('d-none');
        el.querySelector(`#${DRAWER_ID}-menu-btn`)?.setAttribute('aria-expanded', 'false');

        if (kicker) {
            kickerEl.textContent = kicker;
            kickerEl.classList.remove('d-none');
        } else {
            kickerEl.textContent = '';
            kickerEl.classList.add('d-none');
        }

        if (icon) {
            iconEl.innerHTML = renderIcon(icon, { size: 18 });
            iconEl.classList.remove('d-none');
        } else {
            iconEl.innerHTML = '';
            iconEl.classList.add('d-none');
        }

        titleEl.textContent = title;

        if (badge) {
            badgeEl.textContent = badge;
            badgeEl.classList.remove('d-none');
        } else {
            badgeEl.textContent = '';
            badgeEl.classList.add('d-none');
        }

        subtitleEl.textContent = subtitle;
        subtitleEl.classList.toggle('d-none', !subtitle);
        bodyEl.innerHTML = normalizeMonochromeContent(bodyHtml);
        el.scrollTop = 0;
        bodyEl.scrollTop = 0;

        if (footerHtml) {
            footerEl.innerHTML = footerHtml;
            footerEl.classList.remove('d-none');
        } else {
            footerEl.innerHTML = '';
            footerEl.classList.add('d-none');
        }

        this._bypassDirtyCheck = false;
        this._state = {
            prevFocus,
            savedScrollY,
            dirty: false,
            trackDirty,
            savedFooterHtml: footerHtml,
            tabs,
            activeTab,
            onTabChange,
            onExpandChange,
            onShown,
            onClose,
            onFooterRestore
        };

        const api = this._buildApi();

        // Render subtabs if provided
        this._renderTabs(tabs, activeTab, onTabChange);

        // Render menu items
        this._renderMenuItems(menuItems);

        bindPasswordToggles(el);
        bindPinKeypad(el);
        onMount?.(api);

        if (this._bsOffcanvas) {
            if (this._bsOffcanvas._isTransitioning && !this.isOpen()) {
                this._pendingShow = true;
            } else {
                this._pendingShow = false;
                this._bsOffcanvas.show();
            }
        } else {
            document.getElementById(`${DRAWER_ID}-fallback-backdrop`)?.remove();
            const bd = document.createElement('div');
            bd.id = `${DRAWER_ID}-fallback-backdrop`;
            bd.className = 'offcanvas-backdrop fade show';
            bd.addEventListener('click', () => this.close());
            document.body.appendChild(bd);
            document.body.classList.add('lobey-overlay-lock');
            el.style.visibility = 'visible';
            el.style.transform = 'none';
            el.classList.add('show');
            focusFirstInteractive(bodyEl);
        }

        return api;
    }
}

export const DrawerManager = new DrawerManagerClass();

// ============================================================================
// 3. PROMISE-BASED DESTRUCTIVE / DECISION CONFIRMATION HELPER
// ============================================================================
/**
 * Trigger a consistent centered Bootstrap 5 confirmation dialog in 3 lines of code:
 *   const ok = await confirmAction({ title, message, confirmLabel, destructive: true });
 */
export function confirmAction({
    title = 'Confirm action',
    message = 'Are you sure you want to continue?',
    detail = '',
    confirmLabel = 'Confirm',
    cancelLabel = 'Cancel',
    destructive = false,
    holdToConfirm = null,
    durationMs = 1400,
    trigger = null
} = {}) {
    return new Promise((resolve) => {
        let settled = false;
        const finish = (val) => {
            if (settled) return;
            settled = true;
            resolve(val);
        };

        const isCritical = holdToConfirm === true || (holdToConfirm !== false && (destructive || /delete|uninstall|remove|purge|drop|destroy|reset|archive/i.test(`${confirmLabel} ${title}`)));

        const safeConfirmLabel = String(confirmLabel || 'Confirm');
        let confirmBtnHtml = '';
        if (isCritical) {
            const rawLabel = safeConfirmLabel.startsWith('Hold to')
                ? safeConfirmLabel
                : (/delete|uninstall|remove|purge|drop|destroy/i.test(`${safeConfirmLabel} ${title}`)
                    ? `Hold to ${safeConfirmLabel.replace(/^(Confirm|Yes,?\s*)/i, '').trim() || 'Delete'}`
                    : `Hold to ${safeConfirmLabel}`);

            confirmBtnHtml = `
                <button type="button" class="asanshay-long-press asanshay-long-press--danger lobey-hold-to-delete px-3 py-1" id="modal-confirm-destructive" data-confirm-ok data-asanshay-longpress data-duration="${Number(durationMs)}">
                    <span class="asanshay-long-press-fill" aria-hidden="true"></span>
                    <span class="asanshay-long-press-content d-inline-flex align-items-center gap-2">
                        <span class="asanshay-long-press-icon">${renderIcon('trash', { size: 14 })}</span>
                        <span class="asanshay-long-press-label">${escapeHtml(rawLabel)}</span>
                        <span class="asanshay-long-press-timer small text-muted-ink" aria-hidden="true">Hold</span>
                    </span>
                </button>
            `;
        } else {
            confirmBtnHtml = `<button type="button" class="btn ${destructive ? 'btn-danger-minimal' : 'btn-primary-minimal'} btn-sm px-3" data-confirm-ok ${destructive ? '' : 'autofocus'}>${escapeHtml(safeConfirmLabel)}</button>`;
        }

        let unbindHold = null;
        ModalManager.open({
            title,
            icon: isCritical || destructive ? 'alert-triangle' : 'info',
            iconTone: isCritical || destructive ? 'danger' : '',
            size: 'sm',
            trigger,
            bodyHtml: `
                <p class="small text-muted-ink mb-0" style="line-height: 1.65;">${escapeHtml(message)}</p>
                ${detail ? `<div class="surface-inset p-2 px-3 mt-3 font-mono-subtle text-white small">${escapeHtml(detail)}</div>` : ''}
                ${isCritical ? `<div class="lobey-modal-critical-hint mt-3"><span class="text-danger flex-shrink-0">${renderIcon('alert-triangle', { size: 13 })}</span><span>Press and hold button for ${(Number(durationMs) / 1000).toFixed(1)}s to permanently execute</span></div>` : ''}
            `,
            footerHtml: `
                <button type="button" class="btn btn-ghost-minimal btn-sm px-3" data-confirm-cancel ${(isCritical || destructive) ? 'autofocus' : ''}>${escapeHtml(cancelLabel)}</button>
                ${confirmBtnHtml}
            `,
            onMount: ({ footerEl, close }) => {
                footerEl.querySelector('[data-confirm-cancel]')?.addEventListener('click', () => {
                    finish(false);
                    close();
                });
                const okBtn = footerEl.querySelector('[data-confirm-ok]');
                if (isCritical && okBtn) {
                    unbindHold = bindLongPressButton(okBtn, () => {
                        finish(true);
                        close();
                    });
                } else {
                    okBtn?.addEventListener('click', () => {
                        finish(true);
                        close();
                    });
                }
            },
            onClose: () => {
                unbindHold?.();
                unbindHold = null;
                finish(false);
            }
        });
    });
}

// ============================================================================
// 4. OFFLINE TERMINAL PIN QUICK-SWITCH MODAL (< 2s Staff Operator Switch)
// ============================================================================
export function openTerminalPinSwitchModal({
    tenant,
    staffList = [],
    selectedStaffId = null,
    currentOperator = null,
    unlockFn,
    onSwitched = null,
    trigger = null
} = {}) {
    if (!staffList || staffList.length === 0) return;

    const initialStaffId = selectedStaffId || currentOperator?.id || staffList[0]?.id;
    const initialStaff = staffList.find(s => s.id === initialStaffId) || staffList[0];
    const formId = 'lobey-quick-switch-pin-form';

    ModalManager.open({
        title: initialStaff ? `Unlock ${initialStaff.full_name}` : 'Switch Staff Operator',
        subtitle: `${tenant?.school_name || 'Shared Terminal'} \u00b7 0ms Offline PIN unlock`,
        kicker: 'SHARED TERMINAL',
        icon: 'lock',
        size: 'sm',
        trigger,
        bodyHtml: `
            <form id="${formId}" novalidate>
                <div class="mb-3">
                    <label for="qs-staff-select" class="lobey-label">Staff Profile</label>
                    <select id="qs-staff-select" class="form-select lobey-input">
                        ${staffList.map((s) => `
                            <option value="${escapeHtml(s.id)}" ${s.id === initialStaffId ? 'selected' : ''}>
                                ${escapeHtml(s.full_name)} (${escapeHtml(String(s.role_name || s.role || 'staff').replace(/_/g, ' '))})
                            </option>
                        `).join('')}
                    </select>
                </div>
                <div class="mb-3">
                    <label for="qs-pin-input" class="lobey-label">Terminal PIN (4-6 digits)</label>
                    <div class="input-group">
                        <input
                            id="qs-pin-input"
                            type="password"
                            inputmode="numeric"
                            maxlength="6"
                            autofocus
                            required
                            placeholder="\u2022\u2022\u2022\u2022"
                            class="form-control lobey-input text-center font-mono-subtle fs-5"
                            style="letter-spacing: 0.45em;"
                        />
                        <button type="button" class="btn btn-ghost-minimal px-3" data-toggle-secret="#qs-pin-input" aria-label="Show PIN">
                            ${renderIcon('eye', { size: 16 })}
                        </button>
                    </div>
                </div>
                ${renderPinKeypad('#qs-pin-input')}
            </form>
        `,
        footerHtml: `
            <button type="button" class="btn btn-ghost-minimal btn-sm px-3" data-bs-dismiss="modal">Cancel</button>
            <button type="submit" form="${formId}" id="qs-pin-submit-btn" class="btn btn-primary-minimal btn-sm px-4">
                Unlock Session
            </button>
        `,
        onMount: ({ el, close }) => {
            const form = el.querySelector(`#${formId}`);
            const staffSelect = el.querySelector('#qs-staff-select');
            const pinInput = el.querySelector('#qs-pin-input');
            const submitBtn = el.querySelector('#qs-pin-submit-btn');

            staffSelect?.addEventListener('change', () => {
                clearFieldError(pinInput);
                pinInput.value = '';
                pinInput.focus();
                const sel = staffList.find(s => s.id === staffSelect.value);
                const titleEl = el.querySelector('.modal-title');
                if (titleEl && sel) titleEl.textContent = `Unlock ${sel.full_name}`;
            });

            form?.addEventListener('submit', async (e) => {
                e.preventDefault();
                clearFieldError(pinInput);
                const staffId = staffSelect.value;
                const pin = pinInput.value.trim();

                if (!/^\d{4,6}$/.test(pin)) {
                    setFieldError(pinInput, 'Enter your 4 to 6 digit numeric PIN.');
                    return;
                }

                setButtonLoading(submitBtn, true, 'Verifying...');
                try {
                    const op = await unlockFn(tenant.id, staffId, pin);
                    close();
                    onSwitched?.(op);
                } catch (err) {
                    setFieldError(pinInput, err.message || 'Incorrect PIN.');
                    pinInput.select();
                    setButtonLoading(submitBtn, false);
                }
            });
        }
    });
}

/**
 * First-Login Security Setup Modal (forces permanent password & offline PIN configuration).
 */
export function openFirstLoginPasswordResetModal({
    tenant,
    token,
    user,
    onSuccess = null
} = {}) {
    const formId = 'lobey-first-login-reset-form';

    ModalManager.open({
        title: 'First-Login Security Setup',
        subtitle: `Welcome ${user?.full_name || 'Staff'} \u00b7 Please configure your permanent credentials`,
        kicker: 'SECURITY SETUP',
        icon: 'shield-check',
        iconTone: 'warning',
        size: 'sm',
        staticBackdrop: true,
        bodyHtml: `
            <div class="mb-3 p-2 rounded bg-warning bg-opacity-10 border border-warning border-opacity-25 text-warning small d-flex align-items-start gap-2">
                <span class="flex-shrink-0 mt-1" aria-hidden="true">${renderIcon('shield-check', { size: 14 })}</span>
                <span>You were assigned a temporary password. Please set your own private password and a 4-6 digit offline terminal PIN.</span>
            </div>
            <form id="${formId}" novalidate>
                <div class="mb-3">
                    <label for="fl-new-pass" class="lobey-label">New Password (6+ chars)</label>
                    <div class="input-group">
                        <input id="fl-new-pass" type="password" required minlength="6" autocomplete="new-password" placeholder="\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022" class="form-control lobey-input" />
                        <button type="button" class="btn btn-ghost-minimal px-3" data-toggle-secret="#fl-new-pass" aria-label="Show password">
                            ${renderIcon('eye', { size: 16 })}
                        </button>
                    </div>
                </div>
                <div class="mb-3">
                    <label for="fl-confirm-pass" class="lobey-label">Confirm New Password</label>
                    <div class="input-group">
                        <input id="fl-confirm-pass" type="password" required minlength="6" autocomplete="new-password" placeholder="\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022" class="form-control lobey-input" />
                        <button type="button" class="btn btn-ghost-minimal px-3" data-toggle-secret="#fl-confirm-pass" aria-label="Show password">
                            ${renderIcon('eye', { size: 16 })}
                        </button>
                    </div>
                </div>
                <div class="mb-3">
                    <label for="fl-pin" class="lobey-label">Personal Offline Terminal PIN (4-6 digits)</label>
                    <div class="input-group">
                        <input id="fl-pin" type="password" inputmode="numeric" maxlength="6" placeholder="\u2022\u2022\u2022\u2022" class="form-control lobey-input text-center font-mono-subtle fs-5" style="letter-spacing: 0.35em;" />
                        <button type="button" class="btn btn-ghost-minimal px-3" data-toggle-secret="#fl-pin" aria-label="Show PIN">
                            ${renderIcon('eye', { size: 16 })}
                        </button>
                    </div>
                    <div class="form-text text-subtle-ink" style="font-size:0.7rem;">Used to switch into your account on shared offline school terminals in 0ms.</div>
                </div>
                ${renderPinKeypad('#fl-pin')}
            </form>
        `,
        footerHtml: `
            <button type="submit" form="${formId}" id="fl-submit-btn" class="btn btn-primary-minimal btn-sm w-100 py-2">
                Save &amp; Enter Workspace
            </button>
        `,
        onMount: ({ el, close }) => {
            const form = el.querySelector(`#${formId}`);
            const newPassEl = el.querySelector('#fl-new-pass');
            const confirmPassEl = el.querySelector('#fl-confirm-pass');
            const pinEl = el.querySelector('#fl-pin');
            const submitBtn = el.querySelector('#fl-submit-btn');

            bindPasswordToggles(el);
            bindPinKeypad(el);

            form?.addEventListener('submit', async (e) => {
                e.preventDefault();
                clearFieldError(newPassEl);
                clearFieldError(confirmPassEl);
                clearFieldError(pinEl);

                const newPass = newPassEl.value;
                const confirmPass = confirmPassEl.value;
                const pin = pinEl.value.trim();

                if (newPass.length < 6) {
                    setFieldError(newPassEl, 'Password must be at least 6 characters long.');
                    return;
                }
                if (newPass !== confirmPass) {
                    setFieldError(confirmPassEl, 'Passwords do not match.');
                    return;
                }
                if (pin !== '' && !/^\d{4,6}$/.test(pin)) {
                    setFieldError(pinEl, 'Offline PIN must be 4 to 6 digits.');
                    return;
                }

                setButtonLoading(submitBtn, true, 'Updating credentials...');
                try {
                    const res = await fetch('/api/v1/auth/change-initial-password', {
                        method: 'POST',
                        credentials: 'same-origin',
                        headers: {
                            'Content-Type': 'application/json',
                            'Authorization': `Bearer ${token}`
                        },
                        body: JSON.stringify({
                            token,
                            new_password: newPass,
                            offline_pin: pin
                        })
                    });
                    const data = await res.json();
                    if (!res.ok) {
                        setFieldError(newPassEl, data.error || 'Failed to update credentials.');
                        setButtonLoading(submitBtn, false);
                        return;
                    }

                    close();
                    onSuccess?.(data.user, data.token);
                } catch (err) {
                    setFieldError(newPassEl, err.message || 'Server error.');
                    setButtonLoading(submitBtn, false);
                }
            });
        }
    });
}

// ============================================================================
// 5. INLINE COLLAPSIBLE & ACCORDION MARKUP HELPERS (Bootstrap 5 Collapse)
// ============================================================================

/**
 * Render an inline Bootstrap 5 collapsible section with a smoothly rotating chevron.
 * Preserves form state when toggled closed.
 */
export function renderBsCollapse({
    id,
    title,
    subtitle = '',
    badge = '',
    expanded = false,
    bodyHtml = '',
    className = ''
} = {}) {
    const safeId = String(id || `lobey-col-${Math.random().toString(36).slice(2, 8)}`).replace(/[^a-zA-Z0-9_-]/g, '');
    return `
        <div class="lobey-bs-collapse-card ${escapeHtml(className)}">
            <button
                type="button"
                class="lobey-collapse-trigger ${expanded ? '' : 'collapsed'}"
                data-bs-toggle="collapse"
                data-bs-target="#${safeId}"
                aria-expanded="${expanded ? 'true' : 'false'}"
                aria-controls="${safeId}"
            >
                <span class="min-w-0 text-start flex-grow-1">
                    <span class="d-flex align-items-center gap-2">
                        <span class="small fw-semibold text-white">${escapeHtml(title)}</span>
                        ${badge ? `<span class="lobey-pill">${escapeHtml(badge)}</span>` : ''}
                    </span>
                    ${subtitle ? `<span class="d-block text-subtle-ink" style="font-size:0.75rem;">${escapeHtml(subtitle)}</span>` : ''}
                </span>
                ${renderIcon('chevron-down', { size: 15, className: 'lobey-chevron' })}
            </button>
            <div class="collapse ${expanded ? 'show' : ''}" id="${safeId}">
                <div class="lobey-collapse-body">
                    ${bodyHtml}
                </div>
            </div>
        </div>
    `;
}

/**
 * Render a flush Bootstrap 5 accordion for checklists, FAQs, and onboarding steps.
 */
export function renderFlushAccordion({ id = 'lobey-accordion', items = [] } = {}) {
    const accId = escapeHtml(id);
    return `
        <div class="accordion accordion-flush lobey-accordion-flush" id="${accId}">
            ${items.map((item, idx) => {
                const itemId = `${accId}-item-${idx}`;
                const expanded = Boolean(item.expanded);
                return `
                    <div class="accordion-item">
                        <h3 class="accordion-header">
                            <button
                                class="accordion-button lobey-collapse-trigger ${expanded ? '' : 'collapsed'}"
                                type="button"
                                data-bs-toggle="collapse"
                                data-bs-target="#${itemId}"
                                aria-expanded="${expanded ? 'true' : 'false'}"
                                aria-controls="${itemId}"
                            >
                                <span class="min-w-0 flex-grow-1 text-start">
                                    <span class="d-flex align-items-center gap-2">
                                        <span class="small fw-semibold text-white">${escapeHtml(cleanDisclosureText(item.title))}</span>
                                        ${item.badge ? `<span class="lobey-pill">${escapeHtml(cleanDisclosureText(item.badge))}</span>` : ''}
                                    </span>
                                    ${item.subtitle ? `<span class="d-block text-subtle-ink fw-normal" style="font-size:0.75rem;">${escapeHtml(cleanDisclosureText(item.subtitle))}</span>` : ''}
                                </span>
                                ${renderIcon('chevron-down', { size: 15, className: 'lobey-chevron' })}
                            </button>
                        </h3>
                        <div id="${itemId}" class="accordion-collapse collapse ${expanded ? 'show' : ''}" data-bs-parent="#${accId}">
                            <div class="accordion-body">
                                ${item.bodyHtml || ''}
                            </div>
                        </div>
                    </div>
                `;
            }).join('')}
        </div>
    `;
}
