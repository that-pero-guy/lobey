import { escapeHtml } from './components.js';
import { renderIcon } from './icons.js';
import { confirmAction } from './disclosure.js';

/**
 * ============================================================================
 * 1. ToastManager — Non-Blocking Accessible Toast Stack
 * ============================================================================
 * Features:
 * - Variants: success | warning | error | sync | info
 * - Accessible aria-live="polite" region (errors announce with role="alert")
 * - Auto-dismiss timer pausing on pointer hover or keyboard focus
 * - Deduplication via dedupeKey (updates existing toast in-place instead of stacking)
 */
export class ToastManager {
    constructor(rootId = 'lobey-toast-root', maxVisible = 5) {
        this.rootId = rootId;
        this.maxVisible = maxVisible;
        this.active = new Map(); // id -> { el, timer, dedupeKey, remaining, startedAt, duration }
        this._listeners = new Set();
    }

    onShow(listener) {
        if (typeof listener !== 'function') return () => {};
        this._listeners.add(listener);
        return () => this._listeners.delete(listener);
    }

    _emitShow(payload) {
        for (const fn of this._listeners) {
            try { fn(payload); } catch { /* noop */ }
        }
    }

    _getRoot() {
        let root = document.getElementById(this.rootId);
        if (!root) {
            root = document.createElement('div');
            root.id = this.rootId;
            root.className = 'lobey-toast-stack';
            root.setAttribute('role', 'region');
            root.setAttribute('aria-label', 'Notifications');
            root.setAttribute('aria-live', 'polite');
            root.setAttribute('aria-atomic', 'false');
            document.body.appendChild(root);
        }
        return root;
    }

    _buildIndicator(variant) {
        return variant === 'sync'
            ? `<span class="spinner-border spinner-border-sm mt-1 flex-shrink-0 lobey-toast-indicator" style="width:14px;height:14px;border-width:2px;color:var(--status-sync);" aria-hidden="true"></span>`
            : `<span class="lobey-toast-dot lobey-toast-indicator" aria-hidden="true"></span>`;
    }

    show({ title, message = '', variant = null, type = null, duration = 4500, dedupeKey = null, record = true, category = null, route = null, actionLabel = null }) {
        const resolvedVariant = variant || type || 'info';
        if (record !== false) {
            this._emitShow({ title, message, variant: resolvedVariant, dedupeKey, category, route, actionLabel });
        }
        const root = this._getRoot();

        // Deduplicate: update matching toast in place (including indicator + ARIA role) and reset timer
        if (dedupeKey) {
            for (const [existingId, item] of this.active.entries()) {
                if (item.dedupeKey === dedupeKey) {
                    const titleEl = item.el.querySelector('.lobey-toast-title');
                    const bodyEl = item.el.querySelector('.lobey-toast-body');
                    if (titleEl) titleEl.textContent = title;
                    if (bodyEl) {
                        bodyEl.textContent = message;
                        bodyEl.style.display = message ? '' : 'none';
                    }
                    const oldInd = item.el.querySelector('.lobey-toast-indicator, .spinner-border, .lobey-toast-dot');
                    if (oldInd) {
                        const tpl = document.createElement('template');
                        tpl.innerHTML = this._buildIndicator(resolvedVariant).trim();
                        if (tpl.content.firstElementChild) {
                            oldInd.replaceWith(tpl.content.firstElementChild);
                        }
                    }
                    item.el.setAttribute('role', resolvedVariant === 'error' ? 'alert' : 'status');
                    item.el.className = `lobey-toast lobey-toast--${resolvedVariant} visible`;
                    this._resetTimer(existingId, duration);
                    return existingId;
                }
            }
        }

        // Evict oldest toast if stack exceeds maxVisible
        while (this.active.size >= this.maxVisible) {
            const oldestKey = this.active.keys().next().value;
            this.dismiss(oldestKey);
        }

        const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const el = document.createElement('div');
        el.className = `lobey-toast lobey-toast--${resolvedVariant}`;
        el.setAttribute('role', resolvedVariant === 'error' ? 'alert' : 'status');
        const indicatorHtml = this._buildIndicator(resolvedVariant);
        el.innerHTML = `
            ${indicatorHtml}
            <div class="flex-grow-1 min-w-0">
                <div class="lobey-toast-title">${escapeHtml(title)}</div>
                <div class="lobey-toast-body" style="${message ? '' : 'display:none;'}">${escapeHtml(message)}</div>
            </div>
            <button type="button" class="lobey-toast-close" aria-label="Dismiss notification">
                ${renderIcon('x', { size: 14 })}
            </button>
        `;

        const toastEntry = {
            el,
            timer: null,
            dedupeKey,
            remaining: duration,
            startedAt: Date.now(),
            duration,
            hovered: false,
            focused: false
        };

        el.querySelector('.lobey-toast-close')?.addEventListener('click', () => this.dismiss(id));
        el.addEventListener('mouseenter', () => {
            toastEntry.hovered = true;
            this._pauseTimer(id);
        });
        el.addEventListener('mouseleave', () => {
            toastEntry.hovered = false;
            if (!toastEntry.focused) this._resumeTimer(id);
        });
        el.addEventListener('focusin', () => {
            toastEntry.focused = true;
            this._pauseTimer(id);
        });
        el.addEventListener('focusout', (e) => {
            if (e.relatedTarget && el.contains(e.relatedTarget)) return;
            toastEntry.focused = false;
            if (!toastEntry.hovered) this._resumeTimer(id);
        });

        root.appendChild(el);
        requestAnimationFrame(() => el.classList.add('visible'));

        this.active.set(id, toastEntry);
        if (duration > 0) {
            this._startTimer(id, duration);
        }
        return id;
    }

    _startTimer(id, ms) {
        const item = this.active.get(id);
        if (!item || ms <= 0) return;
        item.startedAt = Date.now();
        item.remaining = ms;
        item.timer = setTimeout(() => this.dismiss(id), ms);
    }

    _pauseTimer(id) {
        const item = this.active.get(id);
        if (!item || !item.timer) return;
        clearTimeout(item.timer);
        item.timer = null;
        item.remaining = Math.max(800, item.remaining - (Date.now() - item.startedAt));
    }

    _resumeTimer(id) {
        const item = this.active.get(id);
        if (!item || item.timer || item.duration <= 0) return;
        this._startTimer(id, item.remaining);
    }

    _resetTimer(id, duration) {
        const item = this.active.get(id);
        if (!item) return;
        if (item.timer) {
            clearTimeout(item.timer);
            item.timer = null;
        }
        item.duration = duration;
        item.remaining = duration;
        if (duration > 0 && !item.hovered && !item.focused) {
            this._startTimer(id, duration);
        }
    }

    dismiss(id) {
        const item = this.active.get(id);
        if (!item) return;
        if (item.timer) clearTimeout(item.timer);
        item.el.classList.remove('visible');
        item.el.classList.add('is-exiting');
        setTimeout(() => item.el.remove(), 240);
        this.active.delete(id);
    }

    _normalizeShorthand(title, message, opts, defaults) {
        let finalTitle = title;
        let finalMessage = message;
        let finalOpts = opts && typeof opts === 'object' ? opts : {};
        if (message && typeof message === 'object') {
            finalOpts = message;
            if (typeof finalOpts.title === 'string' && finalOpts.title.trim()) {
                finalTitle = finalOpts.title;
                finalMessage = typeof title === 'string' ? title : '';
            } else {
                finalMessage = typeof finalOpts.message === 'string' ? finalOpts.message : '';
            }
        }
        return { ...defaults, ...finalOpts, title: finalTitle, message: finalMessage };
    }

    info(title, message = '', opts = {}) {
        return this.show(this._normalizeShorthand(title, message, opts, { variant: 'info' }));
    }

    success(title, message = '', opts = {}) {
        return this.show(this._normalizeShorthand(title, message, opts, { variant: 'success' }));
    }

    warning(title, message = '', opts = {}) {
        return this.show(this._normalizeShorthand(title, message, opts, { variant: 'warning', duration: 5500 }));
    }

    error(title, message = '', opts = {}) {
        return this.show(this._normalizeShorthand(title, message, opts, { variant: 'error', duration: 6500 }));
    }

    sync(title, message = '', opts = {}) {
        const norm = this._normalizeShorthand(title, message, opts, { variant: 'sync' });
        return this.show({ dedupeKey: norm.dedupeKey || 'sync-batch-summary', ...norm });
    }
}

const toastManager = new ToastManager();

/**
 * Callable toast function that also exposes singleton methods (.info, .success, .warning, .error, .sync, .show).
 * Supports both toast("message", { type: "info" }) and toast.info("title", "message").
 */
function toastFn(titleOrOpts, message = '', opts = {}) {
    if (typeof titleOrOpts === 'object' && titleOrOpts !== null) {
        return toastManager.show(titleOrOpts);
    }
    const extraOpts = (typeof message === 'object' && message !== null) ? message : (opts || {});
    const variant = extraOpts?.variant || extraOpts?.type || 'info';
    return toastManager.show({
        ...extraOpts,
        title: String(extraOpts?.title || titleOrOpts || ''),
        message: typeof message === 'string' ? message : (extraOpts?.title ? String(titleOrOpts || '') : (extraOpts?.message || '')),
        variant
    });
}

// Bind all methods of toastManager to toastFn
for (const key of Object.getOwnPropertyNames(ToastManager.prototype)) {
    if (key !== 'constructor' && typeof toastManager[key] === 'function') {
        toastFn[key] = toastManager[key].bind(toastManager);
    }
}
toastFn.manager = toastManager;

export const toast = toastFn;

/**
 * ============================================================================
 * 2. Contextual Action Banners (Inline & Dismissible)
 * ============================================================================
 */
export function isBannerDismissed(persistKey) {
    if (!persistKey) return false;
    try {
        return sessionStorage.getItem(`lobey_banner_dismissed_${persistKey}`) === '1';
    } catch {
        return false;
    }
}

export function renderActionBanner({
    id = '',
    variant = 'info',
    title = '',
    message = '',
    actionLabel = '',
    actionHref = '',
    actionId = '',
    actionSpa = true,
    dismissible = true,
    persistDismissKey = ''
}) {
    if (persistDismissKey && isBannerDismissed(persistDismissKey)) {
        return '';
    }

    const iconMap = {
        warning: { name: 'alert-triangle', cls: 'text-warning' },
        danger: { name: 'alert-circle', cls: 'text-danger' },
        success: { name: 'check-circle', cls: 'text-success' },
        info: { name: 'info', cls: 'text-muted-ink' }
    };
    const ic = iconMap[variant] || iconMap.info;

    const actionHtml = actionLabel
        ? (actionHref
            ? `<a href="${escapeHtml(actionHref)}" ${actionSpa ? 'data-spa-link' : ''} ${actionId ? `id="${escapeHtml(actionId)}"` : ''} class="btn btn-ghost-minimal btn-sm px-3 text-nowrap">${escapeHtml(actionLabel)}</a>`
            : `<button type="button" ${actionId ? `id="${escapeHtml(actionId)}"` : ''} class="btn btn-ghost-minimal btn-sm px-3 text-nowrap">${escapeHtml(actionLabel)}</button>`)
        : '';

    return `
        <div class="lobey-banner lobey-banner--${escapeHtml(variant)} mb-3" ${id ? `id="${escapeHtml(id)}"` : ''} role="region" aria-label="${escapeHtml(title || 'Notice')}">
            <div class="d-flex align-items-start gap-3">
                <span class="${ic.cls} mt-1 flex-shrink-0">${renderIcon(ic.name, { size: 17 })}</span>
                <div>
                    ${title ? `<div class="fw-semibold text-white mb-1">${escapeHtml(title)}</div>` : ''}
                    ${message ? `<div class="text-muted-ink small" style="line-height: 1.55;">${escapeHtml(message)}</div>` : ''}
                </div>
            </div>
            <div class="d-flex align-items-center gap-2 flex-shrink-0">
                ${actionHtml}
                ${dismissible ? `
                    <button type="button" class="btn btn-link p-1 text-subtle-ink lobey-banner-dismiss" data-dismiss-key="${escapeHtml(persistDismissKey)}" aria-label="Dismiss notice">
                        ${renderIcon('x', { size: 15 })}
                    </button>
                ` : ''}
            </div>
        </div>
    `;
}

export function bindActionBanners(root = document) {
    root.querySelectorAll('.lobey-banner-dismiss').forEach((btn) => {
        if (btn.dataset.boundDismiss) return;
        btn.dataset.boundDismiss = '1';
        btn.addEventListener('click', () => {
            const key = btn.dataset.dismissKey;
            if (key) {
                try { sessionStorage.setItem(`lobey_banner_dismissed_${key}`, '1'); } catch { /* noop */ }
            }
            btn.closest('.lobey-banner')?.remove();
        });
    });
}

/**
 * ============================================================================
 * 3. ConfirmDialog — Promise-based Confirmation Modal for Destructive Actions
 * Delegates to singleton ModalManager via confirmAction (ui/disclosure.js)
 * ============================================================================
 */
export function confirmDialog({
    title = 'Confirm action',
    message = 'Are you sure you want to continue?',
    detail = '',
    confirmLabel = null,
    confirmText = null,
    cancelLabel = null,
    cancelText = null,
    variant = null, // 'danger' | 'primary'
    danger = null,
    holdToConfirm = null,
    durationMs = 1400,
    onConfirm = null,
    onCancel = null
} = {}) {
    const isDestructive = danger !== null ? Boolean(danger) : (variant !== 'primary');
    return confirmAction({
        title,
        message,
        detail,
        confirmLabel: confirmLabel || confirmText || 'Confirm',
        cancelLabel: cancelLabel || cancelText || 'Cancel',
        destructive: isDestructive,
        holdToConfirm,
        durationMs
    }).then(async (ok) => {
        if (ok && typeof onConfirm === 'function') {
            await onConfirm();
        } else if (!ok && typeof onCancel === 'function') {
            await onCancel();
        }
        return ok;
    });
}
