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

    show({ title, message = '', variant = 'info', duration = 4500, dedupeKey = null, record = true, category = null, route = null, actionLabel = null }) {
        if (record !== false) {
            this._emitShow({ title, message, variant, dedupeKey, category, route, actionLabel });
        }
        const root = this._getRoot();

        // Deduplicate: update matching toast in place and reset timer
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
                    item.el.className = `lobey-toast lobey-toast--${variant} visible`;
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
        el.className = `lobey-toast lobey-toast--${variant}`;
        el.setAttribute('role', variant === 'error' ? 'alert' : 'status');
        const indicatorHtml = variant === 'sync'
            ? `<span class="spinner-border spinner-border-sm mt-1 flex-shrink-0" style="width:14px;height:14px;border-width:2px;color:#8FA8D6;" aria-hidden="true"></span>`
            : `<span class="lobey-toast-dot" aria-hidden="true"></span>`;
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

        el.querySelector('.lobey-toast-close')?.addEventListener('click', () => this.dismiss(id));
        el.addEventListener('mouseenter', () => this._pauseTimer(id));
        el.addEventListener('mouseleave', () => this._resumeTimer(id));
        el.addEventListener('focusin', () => this._pauseTimer(id));
        el.addEventListener('focusout', () => this._resumeTimer(id));

        root.appendChild(el);
        requestAnimationFrame(() => el.classList.add('visible'));

        const toastEntry = { el, timer: null, dedupeKey, remaining: duration, startedAt: Date.now(), duration };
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
        if (item.timer) clearTimeout(item.timer);
        item.duration = duration;
        if (duration > 0) this._startTimer(id, duration);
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

    info(title, message = '', opts = {}) {
        return this.show({ title, message, variant: 'info', ...opts });
    }

    success(title, message = '', opts = {}) {
        return this.show({ title, message, variant: 'success', ...opts });
    }

    warning(title, message = '', opts = {}) {
        return this.show({ title, message, variant: 'warning', duration: 5500, ...opts });
    }

    error(title, message = '', opts = {}) {
        return this.show({ title, message, variant: 'error', duration: 6500, ...opts });
    }

    sync(title, message = '', opts = {}) {
        return this.show({ title, message, variant: 'sync', dedupeKey: opts.dedupeKey || 'sync-batch-summary', ...opts });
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
    const variant = opts?.type || opts?.variant || 'info';
    return toastManager.show({
        title: String(titleOrOpts || ''),
        message: typeof message === 'string' ? message : '',
        variant,
        ...(typeof message === 'object' && message !== null ? message : opts)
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
    confirmLabel = 'Confirm',
    cancelLabel = 'Cancel',
    variant = 'danger', // 'danger' | 'primary'
    holdToConfirm = null,
    durationMs = 1400
} = {}) {
    return confirmAction({
        title,
        message,
        detail,
        confirmLabel,
        cancelLabel,
        destructive: variant === 'danger',
        holdToConfirm,
        durationMs
    });
}
