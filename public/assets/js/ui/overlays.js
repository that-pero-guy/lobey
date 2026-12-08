import { escapeHtml } from './components.js';
import { renderIcon } from './icons.js';
import { DrawerManager, ModalManager } from './disclosure.js';

/**
 * ============================================================================
 * LOBEY OS - MENUS & OVERLAYS ENGINE
 * Reusable floating contextual menus, slide-over drawers, and app overlays
 * that keep dashboards and workspace layouts spacious and uncluttered.
 * ============================================================================
 */

let activeMenuState = null;
let activeSubmenuEl = null;
let activeSubmenuTrigger = null;
let submenuTimer = null;

function closeSubmenu() {
    if (submenuTimer) {
        clearTimeout(submenuTimer);
        submenuTimer = null;
    }
    if (activeSubmenuEl) {
        activeSubmenuEl.classList.remove('open');
        const elToRemove = activeSubmenuEl;
        setTimeout(() => elToRemove.remove(), 120);
        activeSubmenuEl = null;
    }
    if (activeSubmenuTrigger) {
        activeSubmenuTrigger.classList.remove('submenu-open');
        activeSubmenuTrigger.setAttribute('aria-expanded', 'false');
        activeSubmenuTrigger = null;
    }
}

// ============================================================================
// 1. FLOATING CONTEXTUAL DROPDOWN MENUS (Viewport-aware, never clipped)
// ============================================================================
export function closeActiveMenu() {
    closeSubmenu();
    if (!activeMenuState) return;
    const { el, trigger, cleanup, onClose } = activeMenuState;
    activeMenuState = null;
    cleanup?.();
    if (trigger) trigger.setAttribute('aria-expanded', 'false');
    if (el) {
        el.classList.remove('open');
        setTimeout(() => el.remove(), 140);
    }
    onClose?.();
}

/**
 * Open a viewport-aware floating contextual menu anchored to `trigger`.
 * Calling on the same trigger while open toggles it closed.
 */
export function openMenu({
    trigger,
    items = [],
    headerHtml = '',
    footerHtml = '',
    align = 'right',
    width = 240,
    onMount = null,
    onClose = null
} = {}) {
    if (!trigger) return null;

    if (activeMenuState && activeMenuState.trigger === trigger) {
        closeActiveMenu();
        return null;
    }
    closeActiveMenu();

    const menuEl = document.createElement('div');
    menuEl.className = 'lobey-menu';
    menuEl.setAttribute('role', 'menu');
    menuEl.style.width = `${Math.min(width, Math.max(200, window.innerWidth - 20))}px`;
    menuEl.style.maxWidth = 'calc(100vw - 20px)';

    let actionIndex = 0;
    const actionMap = new Map();
    const accordionActionMap = new Map();

    let hoverOpenTimer = null;
    let hoverCloseTimer = null;

    function clearHoverTimers() {
        if (hoverOpenTimer) {
            clearTimeout(hoverOpenTimer);
            hoverOpenTimer = null;
        }
        if (hoverCloseTimer) {
            clearTimeout(hoverCloseTimer);
            hoverCloseTimer = null;
        }
    }

    const itemsHtml = items.map((item) => {
        if (!item) return '';
        if (item.type === 'divider') {
            return `<div class="lobey-menu-divider" role="separator"></div>`;
        }
        if (item.type === 'label') {
            return `<div class="lobey-menu-label">${escapeHtml(item.label)}</div>`;
        }
        if (item.type === 'custom') {
            return `<div class="lobey-menu-custom">${item.html || ''}</div>`;
        }

        const hasSubmenu = Boolean(item.submenu && Array.isArray(item.submenu) && item.submenu.length > 0);
        const idx = actionIndex++;
        actionMap.set(idx, item);
        const cls = [
            'lobey-menu-item',
            hasSubmenu ? 'has-submenu' : '',
            item.active ? 'is-active' : '',
            item.danger ? 'is-danger' : '',
            item.disabled ? 'is-disabled' : ''
        ].filter(Boolean).join(' ');

        let accordionHtml = '';
        if (hasSubmenu) {
            accordionHtml = `
                <div class="lobey-menu-accordion-sub collapse d-lg-none" id="lobey-menu-acc-${idx}" role="group" aria-label="${escapeHtml(item.label)} sub-actions">
                    ${item.submenu.map((subItem) => {
                        if (!subItem) return '';
                        if (subItem.type === 'divider') return `<div class="lobey-menu-divider" role="separator"></div>`;
                        if (subItem.type === 'label') return `<div class="lobey-menu-label text-subtle-ink" style="font-size:0.64rem;">${escapeHtml(subItem.label)}</div>`;
                        const subIdx = actionIndex++;
                        accordionActionMap.set(subIdx, subItem);
                        const subCls = [
                            'lobey-menu-item',
                            'is-sub-item',
                            subItem.active ? 'is-active' : '',
                            subItem.danger ? 'is-danger' : '',
                            subItem.disabled ? 'is-disabled' : ''
                        ].filter(Boolean).join(' ');
                        return `
                            <button
                                type="button"
                                class="${subCls}"
                                role="menuitem"
                                data-accordion-sub-idx="${subIdx}"
                                ${subItem.disabled ? 'disabled' : ''}
                            >
                                ${subItem.icon ? `<span class="lobey-menu-icon">${renderIcon(subItem.icon, { size: 14 })}</span>` : ''}
                                <span class="lobey-menu-text">
                                    <span class="lobey-menu-title">${escapeHtml(subItem.label)}</span>
                                    ${subItem.subtitle ? `<span class="lobey-menu-sub">${escapeHtml(subItem.subtitle)}</span>` : ''}
                                </span>
                                ${subItem.badge ? `<span class="lobey-menu-badge">${escapeHtml(subItem.badge)}</span>` : ''}
                                ${subItem.active && !subItem.badge ? `<span class="lobey-menu-check">${renderIcon('check', { size: 13 })}</span>` : ''}
                            </button>
                        `;
                    }).join('')}
                </div>
            `;
        }

        return `
            <button
                type="button"
                class="${cls}"
                role="menuitem"
                data-menu-idx="${idx}"
                ${hasSubmenu ? 'data-has-submenu="true"' : ''}
                ${item.disabled ? 'disabled' : ''}
                ${hasSubmenu ? 'aria-haspopup="menu" aria-expanded="false"' : ''}
            >
                ${item.icon ? `<span class="lobey-menu-icon">${renderIcon(item.icon, { size: 15 })}</span>` : ''}
                <span class="lobey-menu-text">
                    <span class="lobey-menu-title">${escapeHtml(item.label)}</span>
                    ${item.subtitle ? `<span class="lobey-menu-sub">${escapeHtml(item.subtitle)}</span>` : ''}
                </span>
                ${item.badge ? `<span class="lobey-menu-badge">${escapeHtml(item.badge)}</span>` : ''}
                ${item.kbd ? `<span class="sys-nav-kbd">${escapeHtml(item.kbd)}</span>` : ''}
                ${item.active && !item.badge ? `<span class="lobey-menu-check">${renderIcon('check', { size: 14 })}</span>` : ''}
                ${hasSubmenu ? `<span class="lobey-menu-submenu-arrow ms-auto">${renderIcon('chevron-right', { size: 12 })}</span>` : ''}
            </button>
            ${accordionHtml}
        `;
    }).join('');

    menuEl.innerHTML = `
        ${headerHtml ? `<div class="lobey-menu-header">${headerHtml}</div>` : ''}
        <div class="lobey-menu-list">${itemsHtml}</div>
        ${footerHtml ? `<div class="lobey-menu-footer">${footerHtml}</div>` : ''}
    `;

    document.body.appendChild(menuEl);
    trigger.setAttribute('aria-expanded', 'true');

    // Position smartly within viewport bounds
    const positionMenu = () => {
        const rect = trigger.getBoundingClientRect();
        const menuW = menuEl.offsetWidth || menuEl.getBoundingClientRect().width;
        const menuH = menuEl.offsetHeight || menuEl.getBoundingClientRect().height;
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const gap = 8;
        const margin = 10;

        let left = align === 'left' ? rect.left : rect.right - menuW;
        left = Math.max(margin, Math.min(vw - menuW - margin, left));

        let top = rect.bottom + gap;
        if (top + menuH > vh - margin && rect.top - gap - menuH > margin) {
            top = rect.top - gap - menuH;
            menuEl.dataset.placement = 'top';
        } else {
            top = Math.max(margin, Math.min(vh - menuH - margin, top));
            menuEl.dataset.placement = 'bottom';
        }

        menuEl.style.left = `${Math.round(left)}px`;
        menuEl.style.top = `${Math.round(top)}px`;
    };

    positionMenu();
    requestAnimationFrame(() => menuEl.classList.add('open'));

    function toggleAccordionSubmenu(parentBtn, accordionEl) {
        if (!accordionEl) return;
        const isExpanded = parentBtn.getAttribute('aria-expanded') === 'true';
        const nextState = !isExpanded;
        parentBtn.setAttribute('aria-expanded', String(nextState));
        parentBtn.classList.toggle('accordion-open', nextState);
        accordionEl.classList.toggle('show', nextState);
        accordionEl.classList.toggle('is-open', nextState);
    }

    function triggerSubmenu(parentBtn, subItems) {
        if (activeSubmenuTrigger === parentBtn && activeSubmenuEl) return;
        closeSubmenu();

        const subEl = document.createElement('div');
        subEl.className = 'lobey-menu lobey-submenu';
        subEl.setAttribute('role', 'menu');
        subEl.style.zIndex = '1085';
        subEl.style.width = `${Math.min(width, Math.max(200, window.innerWidth - 20))}px`;

        let sIdx = 0;
        const sMap = new Map();
        subEl.innerHTML = `
            <div class="lobey-menu-list">
                ${subItems.map((s) => {
                    if (!s) return '';
                    if (s.type === 'divider') return `<div class="lobey-menu-divider" role="separator"></div>`;
                    if (s.type === 'label') return `<div class="lobey-menu-label">${escapeHtml(s.label)}</div>`;
                    if (s.type === 'custom') return `<div class="lobey-menu-custom">${s.html || ''}</div>`;
                    const id = sIdx++;
                    sMap.set(id, s);
                    const c = ['lobey-menu-item', s.active ? 'is-active' : '', s.danger ? 'is-danger' : '', s.disabled ? 'is-disabled' : ''].filter(Boolean).join(' ');
                    return `
                        <button type="button" class="${c}" role="menuitem" data-sub-idx="${id}" ${s.disabled ? 'disabled' : ''}>
                            ${s.icon ? `<span class="lobey-menu-icon">${renderIcon(s.icon, { size: 14 })}</span>` : ''}
                            <span class="lobey-menu-text">
                                <span class="lobey-menu-title">${escapeHtml(s.label)}</span>
                                ${s.subtitle ? `<span class="lobey-menu-sub">${escapeHtml(s.subtitle)}</span>` : ''}
                            </span>
                            ${s.badge ? `<span class="lobey-menu-badge">${escapeHtml(s.badge)}</span>` : ''}
                            ${s.active && !s.badge ? `<span class="lobey-menu-check">${renderIcon('check', { size: 13 })}</span>` : ''}
                        </button>
                    `;
                }).join('')}
            </div>
        `;

        document.body.appendChild(subEl);
        parentBtn.classList.add('submenu-open');
        parentBtn.setAttribute('aria-expanded', 'true');

        const bRect = parentBtn.getBoundingClientRect();
        const sWidth = subEl.offsetWidth || subEl.getBoundingClientRect().width;
        const sHeight = subEl.offsetHeight || subEl.getBoundingClientRect().height;
        const vw = window.innerWidth;
        const vh = window.innerHeight;

        let sLeft = bRect.right + 4;
        if (sLeft + sWidth > vw - 10) {
            sLeft = Math.max(10, bRect.left - sWidth - 4);
        }
        let sTop = bRect.top - 4;
        sTop = Math.max(10, Math.min(vh - sHeight - 10, sTop));

        subEl.style.left = `${Math.round(sLeft)}px`;
        subEl.style.top = `${Math.round(sTop)}px`;
        requestAnimationFrame(() => subEl.classList.add('open'));

        // Pointer Safety: Keep submenu open when pointer enters flyout; close with 150ms delay when leaving
        subEl.addEventListener('mouseenter', () => {
            clearTimeout(hoverCloseTimer);
        });
        subEl.addEventListener('mouseleave', () => {
            clearTimeout(hoverCloseTimer);
            hoverCloseTimer = setTimeout(() => {
                if (!parentBtn.matches(':hover')) {
                    closeSubmenu();
                }
            }, 150);
        });

        subEl.querySelectorAll('[data-sub-idx]').forEach((sBtn) => {
            sBtn.addEventListener('click', (ev) => {
                ev.stopPropagation();
                const subItem = sMap.get(Number(sBtn.dataset.subIdx));
                if (!subItem || subItem.disabled) return;
                if (subItem.closeOnClick !== false) {
                    closeSubmenu();
                    closeActiveMenu();
                }
                subItem.onSelect?.(ev);
            });
        });

        activeSubmenuEl = subEl;
        activeSubmenuTrigger = parentBtn;
    }

    // Bind Accordion Sub-Items on Mobile (< 992px)
    menuEl.querySelectorAll('[data-accordion-sub-idx]').forEach((sBtn) => {
        sBtn.addEventListener('click', (ev) => {
            ev.stopPropagation();
            const subItem = accordionActionMap.get(Number(sBtn.dataset.accordionSubIdx));
            if (!subItem || subItem.disabled) return;
            if (subItem.closeOnClick !== false) {
                closeSubmenu();
                closeActiveMenu();
            }
            subItem.onSelect?.(ev);
        });
    });

    // Bind Main Menu Items (with 150ms hover delay on desktop & accordion toggle on mobile)
    menuEl.querySelectorAll('[data-menu-idx]').forEach((btn) => {
        const item = actionMap.get(Number(btn.dataset.menuIdx));
        if (!item) return;

        const accordionEl = menuEl.querySelector(`#lobey-menu-acc-${btn.dataset.menuIdx}`);

        if (item.submenu && Array.isArray(item.submenu) && item.submenu.length > 0) {
            // Desktop Hover Intent (150ms delay prevents accidental closes during diagonal mouse transit)
            btn.addEventListener('mouseenter', () => {
                clearHoverTimers();
                if (window.innerWidth >= 992) {
                    hoverOpenTimer = setTimeout(() => {
                        triggerSubmenu(btn, item.submenu);
                    }, 150);
                }
            });
            btn.addEventListener('mouseleave', () => {
                clearTimeout(hoverOpenTimer);
                hoverOpenTimer = null;
                if (window.innerWidth >= 992) {
                    hoverCloseTimer = setTimeout(() => {
                        if (!activeSubmenuEl || !activeSubmenuEl.matches(':hover')) {
                            closeSubmenu();
                        }
                    }, 150);
                }
            });

            // Click: On desktop triggers/toggles flyout; on mobile toggles inline indented accordion
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                clearHoverTimers();
                if (window.innerWidth < 992) {
                    toggleAccordionSubmenu(btn, accordionEl);
                } else {
                    if (activeSubmenuTrigger === btn && activeSubmenuEl) {
                        closeSubmenu();
                    } else {
                        triggerSubmenu(btn, item.submenu);
                    }
                }
            });
        } else {
            btn.addEventListener('mouseenter', () => {
                clearTimeout(hoverOpenTimer);
                if (window.innerWidth >= 992) {
                    hoverCloseTimer = setTimeout(() => closeSubmenu(), 150);
                }
            });
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                clearHoverTimers();
                if (item.disabled) return;
                if (item.closeOnClick !== false) {
                    closeSubmenu();
                    closeActiveMenu();
                }
                item.onSelect?.(e);
            });
        }
    });

    const onDocClick = (e) => {
        if (!menuEl.contains(e.target) && !trigger.contains(e.target) && (!activeSubmenuEl || !activeSubmenuEl.contains(e.target))) {
            closeActiveMenu();
        }
    };

    const onKeyDown = (e) => {
        if (e.key === 'Escape') {
            e.preventDefault();
            if (activeSubmenuEl) {
                const prevTrigger = activeSubmenuTrigger;
                closeSubmenu();
                prevTrigger?.focus?.();
            } else {
                closeActiveMenu();
                trigger?.focus?.();
            }
            return;
        }

        // Arrow navigation & submenu controls
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            const inSub = activeSubmenuEl && activeSubmenuEl.contains(document.activeElement);
            const container = inSub ? activeSubmenuEl : menuEl;
            const buttons = Array.from(container.querySelectorAll('.lobey-menu-item:not(:disabled)')).filter((b) => {
                return b.offsetParent !== null; // Only currently visible items
            });
            if (buttons.length === 0) return;
            const cur = buttons.indexOf(document.activeElement);
            const next = e.key === 'ArrowDown'
                ? (cur + 1) % buttons.length
                : (cur <= 0 ? buttons.length - 1 : cur - 1);
            buttons[next]?.focus();
            return;
        }

        if (e.key === 'ArrowRight') {
            const activeBtn = document.activeElement;
            if (activeBtn && activeBtn.dataset?.hasSubmenu === 'true') {
                e.preventDefault();
                const item = actionMap.get(Number(activeBtn.dataset.menuIdx));
                if (item?.submenu) {
                    if (window.innerWidth >= 992) {
                        triggerSubmenu(activeBtn, item.submenu);
                        setTimeout(() => {
                            activeSubmenuEl?.querySelector('.lobey-menu-item:not(:disabled)')?.focus();
                        }, 50);
                    } else {
                        const accEl = menuEl.querySelector(`#lobey-menu-acc-${activeBtn.dataset.menuIdx}`);
                        toggleAccordionSubmenu(activeBtn, accEl);
                        accEl?.querySelector('.lobey-menu-item:not(:disabled)')?.focus();
                    }
                }
            }
            return;
        }

        if (e.key === 'ArrowLeft') {
            if (activeSubmenuEl && activeSubmenuEl.contains(document.activeElement)) {
                e.preventDefault();
                const prevTrigger = activeSubmenuTrigger;
                closeSubmenu();
                prevTrigger?.focus?.();
                return;
            }
            // If inside an expanded mobile accordion item, return focus to parent
            const activeBtn = document.activeElement;
            if (activeBtn && activeBtn.classList.contains('is-sub-item')) {
                const accParent = activeBtn.closest('.lobey-menu-accordion-sub');
                if (accParent) {
                    e.preventDefault();
                    const parentBtn = menuEl.querySelector(`[data-menu-idx="${accParent.id.replace('lobey-menu-acc-', '')}"]`);
                    parentBtn?.focus();
                }
            }
            return;
        }
    };

    const onResize = () => {
        closeSubmenu();
        positionMenu();
    };

    let listenersAttached = false;
    const bindTimer = setTimeout(() => {
        listenersAttached = true;
        document.addEventListener('click', onDocClick);
        document.addEventListener('keydown', onKeyDown);
        window.addEventListener('resize', onResize);
    }, 0);

    const cleanup = () => {
        clearTimeout(bindTimer);
        clearHoverTimers();
        if (listenersAttached) {
            document.removeEventListener('click', onDocClick);
            document.removeEventListener('keydown', onKeyDown);
            window.removeEventListener('resize', onResize);
            listenersAttached = false;
        }
    };

    activeMenuState = { el: menuEl, trigger, cleanup, onClose };
    onMount?.(menuEl, closeActiveMenu);
    return { el: menuEl, close: closeActiveMenu };
}

// ============================================================================
// 2. SLIDE-OVER DRAWER OVERLAY (Delegates to singleton Bootstrap 5 Offcanvas)
// ============================================================================
export function closeAllSlideOvers() {
    DrawerManager.forceClose();
    if (ModalManager.isOpen()) ModalManager.close();
    document.getElementById('lobey-launcher-overlay')?.remove();
    document.getElementById('lobey-shortcuts-overlay')?.remove();
    document.getElementById('asanshay-showcase-modal')?.remove();
    document.body.classList.remove('lobey-overlay-lock');
}

export function openSlideOver({
    title = '',
    subtitle = '',
    kicker = '',
    icon = '',
    badge = '',
    bodyHtml = '',
    footerHtml = '',
    size = 'md', // 'sm' (420px) | 'md' (480px) | 'lg' (540px) | 'xl' (740px) | 'full' (900px)
    expandable = true,
    menuItems = [],
    tabs = [],
    activeTab = null,
    onTabChange = null,
    onExpandChange = null,
    trackDirty = true,
    trigger = null,
    onMount = null,
    onShown = null,
    onClose = null,
    onFooterRestore = null
} = {}) {
    closeActiveMenu();
    return DrawerManager.open({
        title,
        subtitle,
        kicker,
        icon,
        badge,
        bodyHtml,
        footerHtml,
        size,
        expandable,
        menuItems,
        tabs,
        activeTab,
        onTabChange,
        onExpandChange,
        trackDirty,
        trigger,
        onMount,
        onShown,
        onClose,
        onFooterRestore
    });
}

// ============================================================================
// 3. FLOATING APP LAUNCHER OVERLAY (Quick App Switcher from any page)
// ============================================================================
let activeLauncherClose = null;

export function openAppLauncherOverlay({
    tenant,
    schoolApps = [],
    systemApps = [],
    activePath = '/',
    onNavigate,
    onOpenNavigator = null
} = {}) {
    closeActiveMenu();
    const existing = document.getElementById('lobey-launcher-overlay');
    if (existing) {
        if (typeof activeLauncherClose === 'function') {
            activeLauncherClose();
        } else {
            existing.remove();
        }
        return;
    }

    let filterTab = 'all'; // 'all' | 'school' | 'system'
    let query = '';

    const overlay = document.createElement('div');
    overlay.id = 'lobey-launcher-overlay';
    overlay.className = 'lobey-launcher-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'All Apps Overlay');

    const prevFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.body.classList.add('lobey-overlay-lock');

    const close = () => {
        document.removeEventListener('keydown', onKeyDown);
        document.body.classList.remove('lobey-overlay-lock');
        activeLauncherClose = null;
        overlay.removeAttribute('id');
        overlay.classList.add('closing');
        prevFocus?.focus?.();
        setTimeout(() => overlay.remove(), 160);
    };
    activeLauncherClose = close;

    const onKeyDown = (e) => {
        if (e.key === 'Escape') {
            e.preventDefault();
            close();
        }
    };

    const renderAppCard = (app) => {
        const baseHref = String(app?.href || '').split('?')[0];
        const isCurrent = activePath === baseHref;
        return `
            <button type="button" class="lobey-ov-app-card ${isCurrent ? 'is-current' : ''}" data-ov-href="${escapeHtml(app.href)}">
                <span class="lobey-ov-app-icon">${renderIcon(app.icon, { size: 22 })}</span>
                <span class="min-w-0 text-start flex-grow-1">
                    <span class="d-block small fw-semibold text-white text-truncate">${escapeHtml(app.name)}</span>
                    <span class="d-block text-subtle-ink text-truncate" style="font-size:0.72rem;">${escapeHtml(app.caption || '')}</span>
                </span>
                ${isCurrent ? `<span class="lobey-pill text-white" style="font-size:0.65rem;">Active</span>` : ''}
                ${!isCurrent && app.badge ? `<span class="section-badge-code">${escapeHtml(app.badge)}</span>` : ''}
            </button>
        `;
    };

    overlay.innerHTML = `
        <div class="lobey-launcher-modal">
            <div class="lobey-launcher-modal-head">
                <div class="d-flex align-items-center justify-content-between gap-2 mb-3">
                    <div class="d-flex align-items-center gap-2">
                        <span class="lobey-drawer-icon" style="width:32px;height:32px;">${renderIcon('app-launcher', { size: 17 })}</span>
                        <div>
                            <div class="small fw-semibold text-white">${escapeHtml(tenant?.school_name || 'Workspace Apps')}</div>
                            <div class="text-subtle-ink" style="font-size:0.72rem;">Switch workspace modules instantly</div>
                        </div>
                    </div>
                    <div class="d-flex align-items-center gap-2">
                        ${onOpenNavigator ? `
                            <button type="button" class="btn btn-ghost-minimal btn-sm px-2 py-1 d-none d-sm-inline-flex align-items-center gap-1" id="ov-open-cmd">
                                ${renderIcon('compass', { size: 14 })} <span>Command Palette</span> <span class="sys-nav-kbd">Ctrl K</span>
                            </button>
                        ` : ''}
                        <button type="button" class="lobey-icon-btn lobey-modal-close-btn" id="ov-close-btn" aria-label="Close app launcher" title="Close (Esc)">
                            ${renderIcon('x', { size: 16 })}
                        </button>
                    </div>
                </div>

                <div class="d-flex flex-wrap align-items-center justify-content-between gap-2">
                    <div class="lobey-search-pill flex-grow-1" style="max-width:340px;">
                        ${renderIcon('search', { size: 15, className: 'text-subtle-ink' })}
                        <input id="ov-app-search" type="search" value="" placeholder="Filter apps..." autocomplete="off" />
                    </div>
                    <div class="lobey-subtabs" role="tablist">
                        <button type="button" class="lobey-subtab active" role="tab" aria-selected="true" data-ov-tab="all">All (${schoolApps.length + systemApps.length})</button>
                        <button type="button" class="lobey-subtab" role="tab" aria-selected="false" data-ov-tab="school">School (${schoolApps.length})</button>
                        ${systemApps.length > 0 ? `<button type="button" class="lobey-subtab" role="tab" aria-selected="false" data-ov-tab="system">System (${systemApps.length})</button>` : ''}
                    </div>
                </div>
            </div>

            <div class="lobey-launcher-modal-body" id="ov-app-grid-body"></div>
        </div>
    `;

    const drawGrid = () => {
        const body = overlay.querySelector('#ov-app-grid-body');
        if (!body) return;
        const q = query.trim().toLowerCase();
        const match = (app) => !q || `${app.name} ${app.caption || ''}`.toLowerCase().includes(q);
        const visibleSchool = (filterTab === 'all' || filterTab === 'school') ? schoolApps.filter(match) : [];
        const visibleSystem = (filterTab === 'all' || filterTab === 'system') ? systemApps.filter(match) : [];

        body.innerHTML = `
            ${visibleSchool.length === 0 && visibleSystem.length === 0 ? `
                <div class="text-center py-5 text-muted-ink small">No apps match "${escapeHtml(query)}".</div>
            ` : ''}

            ${visibleSchool.length > 0 ? `
                <div class="mb-4">
                    <div class="lobey-menu-label px-0 mb-2">School Modules</div>
                    <div class="lobey-ov-app-grid">
                        ${visibleSchool.map(renderAppCard).join('')}
                    </div>
                </div>
            ` : ''}

            ${visibleSystem.length > 0 ? `
                <div>
                    <div class="lobey-menu-label px-0 mb-2">System &amp; Studio</div>
                    <div class="lobey-ov-app-grid">
                        ${visibleSystem.map(renderAppCard).join('')}
                    </div>
                </div>
            ` : ''}
        `;

        body.querySelectorAll('[data-ov-href]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const href = btn.dataset.ovHref;
                close();
                onNavigate?.(href);
            });
        });
    };

    overlay.querySelector('#ov-close-btn')?.addEventListener('click', close);
    overlay.querySelector('#ov-open-cmd')?.addEventListener('click', () => {
        close();
        onOpenNavigator?.();
    });
    overlay.querySelectorAll('[data-ov-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
            filterTab = btn.dataset.ovTab;
            overlay.querySelectorAll('[data-ov-tab]').forEach((b) => {
                const isAct = b === btn;
                b.classList.toggle('active', isAct);
                b.setAttribute('aria-selected', String(isAct));
            });
            drawGrid();
        });
    });
    overlay.querySelector('#ov-app-search')?.addEventListener('input', (e) => {
        query = e.target.value;
        drawGrid();
    });

    overlay.addEventListener('click', (e) => {
        if (e.target === overlay) close();
    });
    document.addEventListener('keydown', onKeyDown);
    document.body.appendChild(overlay);
    drawGrid();
    requestAnimationFrame(() => overlay.querySelector('#ov-app-search')?.focus());
}
