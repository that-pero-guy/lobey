/**
 * Lobey OS - Shared UI/UX Foundation Components & Form Helpers
 * Reusable across any modern multi-tenant SaaS web application.
 */
import { renderIcon } from './icons.js';
import { escapeHtml as _escapeHtml, TrustedHtml, rawHtml, isSafeUrl } from './html.js';
export function escapeHtml(str) { return _escapeHtml(str); }
export { TrustedHtml, rawHtml };

/**
 * Strip or normalize pasted inline white backgrounds / pure-black CMS text
 * on legal/changelog content without stripping chromatic theme swatches or accents.
 */
export function normalizeMonochromeContent(content) {
    if (!content) return '';
    const isLight = typeof document !== 'undefined' && document.documentElement?.getAttribute('data-theme') === 'light';
    const normalizeRoot = (rootEl) => {
        if (!rootEl?.querySelectorAll) return;
        rootEl.querySelectorAll('*').forEach((el) => {
            const tag = el.tagName?.toLowerCase();
            if (
                tag === 'textarea' ||
                tag === 'pre' ||
                tag === 'code' ||
                tag === 'script' ||
                tag === 'style' ||
                el.hasAttribute('data-preserve-style') ||
                el.classList.contains('theme-swatch') ||
                el.classList.contains('sys-nav-swatch') ||
                el.classList.contains('wb-swatch')
            ) {
                return;
            }
            if (!isLight) {
                const s = el.getAttribute('style');
                if (s) {
                    const cleaned = s
                        .replace(/(?<![a-z-])(background(?:-color)?)\s*:\s*(?:#fff(?:fff)?|white|rgb\(\s*255\s*,\s*255\s*,\s*255\s*\)|#f(?:8f9fa|9fafb|afafa|5f5f5))\s*;?/gi, '$1: transparent;')
                        .replace(/(?<![a-z-])(color)\s*:\s*(?:#000(?:000)?|black|rgb\(\s*0\s*,\s*0\s*,\s*0\s*\)|#(?:111111|212529|222222|333333))\s*;?/gi, '$1: inherit;');
                    el.setAttribute('style', cleaned);
                }
                if (el.classList.contains('bg-light') || el.classList.contains('bg-white')) {
                    el.classList.remove('bg-light', 'bg-white');
                    el.classList.add('surface-elevated');
                }
                if (el.classList.contains('text-dark')) {
                    el.classList.remove('text-dark');
                    el.classList.add('text-white');
                }
            }
        });
    };

    if (typeof content !== 'string') {
        normalizeRoot(content);
        return content;
    }
    if (isLight || typeof document === 'undefined') return content;
    const tpl = document.createElement('template');
    tpl.innerHTML = content;
    normalizeRoot(tpl.content);
    return tpl.innerHTML;
}

/**
 * Debounce a rapid-fire function call (e.g., search bars, subdomain availability checkers).
 * Prevents spamming the DOM, triggering expensive layout recalculations, or firing duplicate queries.
 */
export function debounce(fn, delayMs = 300) {
    let timer = null;
    const debounced = function (...args) {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
            timer = null;
            fn.apply(this, args);
        }, delayMs);
    };
    debounced.cancel = () => {
        if (timer) {
            clearTimeout(timer);
            timer = null;
        }
    };
    return debounced;
}

/**
 * Throttle a high-frequency function call (e.g., scroll, resize, continuous drag events).
 * Guarantees execution at most once per intervalMs.
 */
export function throttle(fn, intervalMs = 200) {
    let lastTime = 0;
    let timer = null;
    return function (...args) {
        const now = Date.now();
        const remaining = intervalMs - (now - lastTime);
        if (remaining <= 0) {
            if (timer) {
                clearTimeout(timer);
                timer = null;
            }
            lastTime = now;
            fn.apply(this, args);
        } else if (!timer) {
            timer = setTimeout(() => {
                lastTime = Date.now();
                timer = null;
                fn.apply(this, args);
            }, remaining);
        }
    };
}

/**
 * Efficient Event Delegation helper:
 * Attaches a single event listener to the parent container (e.g., <tbody>, #view-body)
 * and resolves matches via e.target.closest(selector).
 * Prevents memory leaks and ensures dynamically rendered UI elements work instantly
 * without re-binding listeners.
 */
export function delegateEvent(container, eventType, selector, handler) {
    if (!container) return () => {};
    const listener = (event) => {
        const target = event.target?.closest?.(selector);
        if (target && container.contains(target)) {
            handler.call(target, event, target);
        }
    };
    container.addEventListener(eventType, listener);
    return () => container.removeEventListener(eventType, listener);
}

/**
 * Safe DOM text injection helper:
 * Sets textContent directly to avoid raw innerHTML when rendering user-generated text
 * (like student names, school mottos, or remarks) to prevent DOM-based XSS.
 */
export function setSafeText(element, text) {
    if (!element) return;
    element.textContent = String(text ?? '');
}

/**
 * Tagged template literal for safe HTML interpolation:
 * Automatically escapes dynamic string values unless already marked safe.
 */
export function safeHtml(strings, ...values) {
    let result = '';
    for (let i = 0; i < strings.length; i++) {
        result += strings[i];
        if (i < values.length) {
            const val = values[i];
            if (val instanceof TrustedHtml) {
                result += val.html;
            } else if (Array.isArray(val)) {
                result += val.map((item) => (item instanceof TrustedHtml ? item.html : escapeHtml(item))).join('');
            } else {
                result += escapeHtml(val);
            }
        }
    }
    return result;
}

/**
 * Format monetary amounts in any ISO-4217 currency code cleanly
 */
export function formatCurrency(amount, currency = 'NGN') {
    const num = Number(amount) || 0;
    const rawCode = String(currency || 'NGN').trim().toUpperCase();
    const code = /^[A-Z]{3}$/.test(rawCode) ? rawCode : 'NGN';
    const locale = code === 'NGN' ? 'en-NG' : (code === 'GBP' ? 'en-GB' : 'en-US');
    try {
        return new Intl.NumberFormat(locale, {
            style: 'currency',
            currency: code,
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
        }).format(num);
    } catch {
        return `${code} ${num.toFixed(2)}`;
    }
}

export function formatRelativeTime(epochMs) {
    if (!epochMs) return 'Never';
    const diffSec = Math.max(0, Math.floor((Date.now() - Number(epochMs)) / 1000));
    if (diffSec < 10) return 'Just now';
    if (diffSec < 60) return `${diffSec}s ago`;
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin}m ago`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr}h ago`;
    return new Date(Number(epochMs)).toLocaleDateString();
}

/**
 * Normalize text into a clean DNS-safe subdomain slug (accent-safe)
 */
export function slugifySubdomain(raw) {
    return String(raw || '')
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, '-')
        .replace(/-{2,}/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40);
}

/**
 * Bind IME-safe real-time slug sanitization to an input element.
 * Prevents breaking CJK / dead-key / mobile keyboard composition mid-stroke.
 */
export function bindImeSafeSlugInput(inputEl, onCleanValue) {
    if (!inputEl) return;
    let isComposing = false;

    const sanitize = (trimEdges = false) => {
        const raw = inputEl.value
            .normalize('NFKD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .replace(/[^a-z0-9-]/g, '')
            .replace(/-{2,}/g, '-')
            .slice(0, 40);
        const cleaned = trimEdges ? raw.replace(/^-+|-+$/g, '') : raw;
        if (inputEl.value !== cleaned) {
            const pos = inputEl.selectionStart;
            inputEl.value = cleaned;
            if (typeof pos === 'number') {
                const nextPos = Math.min(pos, cleaned.length);
                try { inputEl.setSelectionRange(nextPos, nextPos); } catch { /* noop */ }
            }
        }
        onCleanValue?.(cleaned);
    };

    inputEl.addEventListener('compositionstart', () => { isComposing = true; });
    inputEl.addEventListener('compositionend', () => {
        isComposing = false;
        sanitize(false);
    });
    inputEl.addEventListener('input', () => {
        if (isComposing) return;
        sanitize(false);
    });
    inputEl.addEventListener('blur', () => sanitize(true));
}

/**
 * Intentional Empty-State Component with a single clear CTA
 */
export function renderEmptyState({
    icon = 'folder-open',
    title = 'Nothing here yet',
    description = '',
    ctaLabel = '',
    ctaHref = '',
    ctaId = '',
    ctaSpa = true
}) {
    const ctaHtml = ctaLabel
        ? (ctaHref
            ? `<a href="${escapeHtml(ctaHref)}" ${ctaSpa ? 'data-spa-link' : ''} ${ctaId ? `id="${escapeHtml(ctaId)}"` : ''} class="btn btn-primary-minimal btn-sm px-4 py-2">${escapeHtml(ctaLabel)}</a>`
            : `<button type="button" ${ctaId ? `id="${escapeHtml(ctaId)}"` : ''} class="btn btn-primary-minimal btn-sm px-4 py-2">${escapeHtml(ctaLabel)}</button>`)
        : '';

    return `
        <div class="lobey-empty-state">
            <div class="lobey-empty-icon" aria-hidden="true">
                ${renderIcon(icon, { size: 22 })}
            </div>
            <h3 class="h6 fw-semibold text-white mb-2">${escapeHtml(title)}</h3>
            ${description ? `<p class="text-muted-ink small mx-auto mb-4" style="max-width: 380px; line-height: 1.6;">${escapeHtml(description)}</p>` : ''}
            ${ctaHtml}
        </div>
    `;
}

/**
 * Subtle dark monochrome skeleton card loaders
 */
export function renderSkeletonCards(count = 3, colClass = 'col-md-4') {
    return Array.from({ length: count }).map(() => `
        <div class="${colClass}" aria-hidden="true">
            <div class="surface-card p-4 h-100">
                <div class="lobey-skeleton mb-3" style="height: 12px; width: 35%;"></div>
                <div class="lobey-skeleton mb-2" style="height: 20px; width: 70%;"></div>
                <div class="lobey-skeleton lobey-skeleton--subtle" style="height: 14px; width: 90%;"></div>
            </div>
        </div>
    `).join('');
}

export function renderSkeletonRows(count = 4) {
    return Array.from({ length: count }).map(() => `
        <div class="list-row-item d-flex justify-content-between align-items-center gap-3" aria-hidden="true">
            <div class="flex-grow-1">
                <div class="lobey-skeleton mb-2" style="height: 16px; width: 45%;"></div>
                <div class="lobey-skeleton lobey-skeleton--subtle" style="height: 12px; width: 30%;"></div>
            </div>
            <div class="lobey-skeleton lobey-skeleton--btn" style="height: 30px; width: 96px;"></div>
        </div>
    `).join('');
}

/**
 * Toggle submit button loading state & prevent double-submission with a clean spinner
 */
export function setButtonLoading(btn, isLoading, loadingText = 'Working...') {
    if (!btn) return;
    if (isLoading) {
        if (!btn.dataset.originalHtml) {
            const clone = btn.cloneNode(true);
            clone.querySelectorAll('.micro-ripple-layer').forEach((n) => n.remove());
            btn.dataset.originalHtml = clone.innerHTML;
        }
        btn.disabled = true;
        btn.classList.add('lobey-btn-loading');
        btn.setAttribute('aria-busy', 'true');
        btn.innerHTML = `<span class="lobey-btn-loading-inner"><span class="spinner-border spinner-border-sm" aria-hidden="true"></span><span>${escapeHtml(loadingText)}</span></span>`;
    } else {
        btn.disabled = false;
        btn.classList.remove('lobey-btn-loading');
        btn.removeAttribute('aria-busy');
        if (btn.dataset.originalHtml) {
            btn.innerHTML = btn.dataset.originalHtml;
            delete btn.dataset.originalHtml;
        }
    }
}

/**
 * Field-level inline validation helpers
 */
export function clearFieldError(inputEl) {
    if (!inputEl) return;
    inputEl.classList.remove('is-invalid');
    inputEl.removeAttribute('aria-invalid');
    const errId = inputEl.getAttribute('aria-describedby');
    if (errId) {
        const linked = document.getElementById(errId);
        if (linked?.classList.contains('lobey-field-error')) {
            linked.remove();
        }
        inputEl.removeAttribute('aria-describedby');
    }
}

export function setFieldError(inputEl, message) {
    if (!inputEl) return;
    clearFieldError(inputEl);
    inputEl.classList.add('is-invalid');
    inputEl.setAttribute('aria-invalid', 'true');
    const errId = `lobey-err-${Math.random().toString(36).slice(2, 9)}`;
    const err = document.createElement('div');
    err.id = errId;
    err.className = 'lobey-field-error';
    err.setAttribute('role', 'alert');
    err.innerHTML = `${renderIcon('alert-circle', { size: 14 })}<span>${escapeHtml(message)}</span>`;
    inputEl.setAttribute('aria-describedby', errId);

    const group = inputEl.closest('.input-group');
    if (group && group.parentElement) {
        group.insertAdjacentElement('afterend', err);
    } else {
        inputEl.insertAdjacentElement('afterend', err);
    }
}

export function clearFormErrors(container) {
    if (!container) return;
    container.querySelectorAll('.is-invalid').forEach((el) => {
        el.classList.remove('is-invalid');
        el.removeAttribute('aria-invalid');
    });
    container.querySelectorAll('.lobey-field-error').forEach((el) => el.remove());
}

/**
 * Bind password / PIN visibility toggle buttons ([data-toggle-secret="#targetId"])
 */
export function bindPasswordToggles(root = document) {
    root.querySelectorAll('[data-toggle-secret]').forEach((btn) => {
        if (btn.dataset.boundToggle) return;
        btn.dataset.boundToggle = '1';
        btn.addEventListener('click', () => {
            const target = document.querySelector(btn.dataset.toggleSecret);
            if (!target) return;
            const showing = target.type === 'text';
            target.type = showing ? 'password' : 'text';
            btn.setAttribute('aria-label', showing ? 'Show password' : 'Hide password');
            btn.setAttribute('aria-pressed', String(!showing));
            btn.innerHTML = renderIcon(showing ? 'eye' : 'eye-off', { size: 16 });
        });
    });
}

/**
 * Render an accessible, smoothly animated collapsible section card.
 */
export function renderCollapsibleSection({
    id,
    title,
    subtitle = '',
    icon = '',
    badgeHtml = '',
    open = false,
    bodyHtml = '',
    extraClass = ''
} = {}) {
    const safeId = escapeHtml(id || `col-${Math.random().toString(36).slice(2, 8)}`);
    const panelId = `${safeId}-panel`;
    return `
        <section class="lobey-collapsible ${open ? 'is-open' : ''} ${escapeHtml(extraClass)}" data-collapsible-id="${safeId}">
            <button
                type="button"
                class="lobey-collapsible-trigger"
                aria-expanded="${open ? 'true' : 'false'}"
                aria-controls="${panelId}"
            >
                ${icon ? `<span class="lobey-collapsible-icon">${renderIcon(icon, { size: 16 })}</span>` : ''}
                <span class="lobey-collapsible-meta">
                    <span class="lobey-collapsible-title">${escapeHtml(title)}</span>
                    ${subtitle ? `<span class="lobey-collapsible-sub">${escapeHtml(subtitle)}</span>` : ''}
                </span>
                ${badgeHtml ? `<span class="lobey-collapsible-badge">${badgeHtml}</span>` : ''}
                <span class="lobey-collapsible-chevron" aria-hidden="true">${renderIcon('chevron-down', { size: 16 })}</span>
            </button>
            <div id="${panelId}" class="lobey-collapsible-body">
                <div class="lobey-collapsible-inner">
                    <div class="lobey-collapsible-content">
                        ${bodyHtml}
                    </div>
                </div>
            </div>
        </section>
    `;
}

/**
 * Bind click toggle behavior on all `.lobey-collapsible` cards inside `root`.
 * Automatically expands a collapsed section if a form field inside fails native validation.
 */
export function bindCollapsibleSections(root = document, { onToggle = null } = {}) {
    if (!root) return;
    root.querySelectorAll('.lobey-collapsible').forEach((section) => {
        const trigger = section.querySelector(':scope > .lobey-collapsible-trigger');
        const body = section.querySelector(':scope > .lobey-collapsible-body');
        if (!trigger || !body || trigger.dataset.boundCollapsible) return;
        trigger.dataset.boundCollapsible = '1';

        const setOpen = (nextOpen) => {
            section.classList.toggle('is-open', nextOpen);
            trigger.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
            onToggle?.(section.dataset.collapsibleId, nextOpen, section);
        };

        trigger.addEventListener('click', () => {
            setOpen(!section.classList.contains('is-open'));
        });

        body.addEventListener('invalid', () => {
            if (!section.classList.contains('is-open')) setOpen(true);
        }, true);
    });
}

/**
 * Generate a crisp inline SVG data-URL favicon monogram as a clean fallback
 * when a school has not uploaded a crest image yet.
 */
export function buildMonogramFaviconUrl(letter = 'L', accent = '#14171D') {
    const ch = String(letter || 'L').trim().charAt(0).toUpperCase().replace(/[^A-Z0-9]/g, '') || 'L';
    const bg = /^#[0-9a-fA-F]{3,8}$/.test(String(accent || '')) ? accent : '#14171D';
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="${bg}"/><rect x="2" y="2" width="60" height="60" rx="14" fill="none" stroke="rgba(255,255,255,0.22)" stroke-width="2"/><text x="32" y="42" text-anchor="middle" font-family="Georgia,serif" font-size="34" font-weight="700" fill="#F3F2EE">${ch}</text></svg>`;
    return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

/**
 * Synchronize the browser tab favicon & Apple touch icon with the school's uploaded crest
 * (falling back to the Lobey app icon outside tenant workspaces).
 */
export function applySchoolFavicon(tenantOrLogo = null, fallbackName = 'Lobey') {
    if (typeof document === 'undefined') return;
    let logoUrl = '';
    let initial = 'L';
    let accent = '#14171D';

    if (typeof tenantOrLogo === 'string') {
        logoUrl = tenantOrLogo.trim();
        initial = String(fallbackName || 'L').trim().charAt(0) || 'L';
    } else if (tenantOrLogo && typeof tenantOrLogo === 'object') {
        const branding = tenantOrLogo.document_branding || {};
        logoUrl = String(branding.logo_data_url || '').trim();
        initial = String(tenantOrLogo.school_name || fallbackName || 'L').trim().charAt(0) || 'L';
        if (branding.accent_color) accent = branding.accent_color;
    }

    const href = (logoUrl && logoUrl.startsWith('data:image/'))
        ? logoUrl
        : tenantOrLogo == null
            ? '/assets/images/lobey-icon.png'
            : buildMonogramFaviconUrl(initial, accent);

    const setOrCreateLink = (id, rel) => {
        let el = document.getElementById(id) || document.querySelector(`link[rel="${rel}"]`);
        if (!el) {
            el = document.createElement('link');
            el.id = id;
            el.rel = rel;
            document.head.appendChild(el);
        }
        el.href = href;
    };

    setOrCreateLink('lobey-favicon', 'icon');
    setOrCreateLink('lobey-apple-icon', 'apple-touch-icon');
}

/**
 * Fullscreen API helpers (with Safari webkit fallback & live state sync)
 */
export function isFullscreenSupported() {
    if (typeof document === 'undefined') return false;
    const el = document.documentElement;
    return Boolean(
        document.fullscreenEnabled ||
        document.webkitFullscreenEnabled ||
        el?.requestFullscreen ||
        el?.webkitRequestFullscreen
    );
}

export function isFullscreenActive() {
    if (typeof document === 'undefined') return false;
    return Boolean(document.fullscreenElement || document.webkitFullscreenElement);
}

export async function toggleFullscreen(targetEl = document.documentElement) {
    if (!isFullscreenSupported()) return false;
    try {
        if (isFullscreenActive()) {
            if (document.exitFullscreen) await document.exitFullscreen();
            else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
            return false;
        }
        const el = targetEl || document.documentElement;
        if (el.requestFullscreen) await el.requestFullscreen();
        else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
        return true;
    } catch {
        return isFullscreenActive();
    }
}

export function bindFullscreenButton(btnEl) {
    if (!btnEl) return () => {};
    if (!isFullscreenSupported()) {
        btnEl.classList.add('d-none');
        return () => {};
    }

    const syncUi = () => {
        const active = isFullscreenActive();
        btnEl.setAttribute('aria-pressed', active ? 'true' : 'false');
        btnEl.setAttribute('aria-label', active ? 'Exit fullscreen mode' : 'Enter fullscreen mode');
        btnEl.setAttribute('data-tooltip', active ? 'Exit Fullscreen' : 'Fullscreen');
        btnEl.classList.toggle('is-active', active);
        btnEl.innerHTML = renderIcon(active ? 'minimize' : 'expand', { size: 17 });
    };

    const onClick = () => {
        toggleFullscreen().then(syncUi);
    };

    btnEl.addEventListener('click', onClick);
    document.addEventListener('fullscreenchange', syncUi);
    document.addEventListener('webkitfullscreenchange', syncUi);
    syncUi();

    return () => {
        btnEl.removeEventListener('click', onClick);
        document.removeEventListener('fullscreenchange', syncUi);
        document.removeEventListener('webkitfullscreenchange', syncUi);
    };
}

/**
 * Calm inline offline guardrail notice for online-only features (Paystack Checkout,
 * Plan Upgrades, App Store Credential Vault). Keeps surrounding UI visible & inspectable.
 */
export function renderOfflineGuardrail({
    message = 'Connect to the internet to complete online payment or update gateway keys',
    actionLabel = '',
    actionId = ''
} = {}) {
    return `
        <div class="lobey-offline-guardrail" role="status" aria-live="polite">
            <span class="lobey-offline-guardrail-icon" aria-hidden="true">${renderIcon('wifi', { size: 15 })}</span>
            <div class="flex-grow-1 min-w-0">
                <div class="small text-white fw-medium">${escapeHtml(message)}</div>
            </div>
            ${actionLabel ? `
                <button type="button" ${actionId ? `id="${escapeHtml(actionId)}"` : ''} class="btn btn-ghost-minimal btn-sm px-3 flex-shrink-0">
                    ${escapeHtml(actionLabel)}
                </button>
            ` : ''}
        </div>
    `;
}

/**
 * Tactile monochrome numeric PIN keypad (>= 48x48px hit areas) for touch terminals & mobile phones.
 */
export function renderPinKeypad(targetSelector) {
    const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'clear', '0', 'back'];
    return `
        <div class="lobey-pin-keypad" data-pin-keypad="${escapeHtml(targetSelector)}" role="group" aria-label="Numeric PIN keypad">
            ${keys.map((k) => {
                if (k === 'clear') {
                    return `<button type="button" class="lobey-pin-key lobey-pin-key--util" data-pin-key="clear" aria-label="Clear PIN">Clear</button>`;
                }
                if (k === 'back') {
                    return `<button type="button" class="lobey-pin-key lobey-pin-key--util" data-pin-key="back" aria-label="Delete last digit">${renderIcon('arrow-left', { size: 16 })}</button>`;
                }
                return `<button type="button" class="lobey-pin-key" data-pin-key="${k}">${k}</button>`;
            }).join('')}
        </div>
    `;
}

/**
 * Bind click interactions on all `.lobey-pin-keypad` widgets within `root`.
 */
export function bindPinKeypad(root = document) {
    if (!root) return;
    root.querySelectorAll('[data-pin-keypad]').forEach((pad) => {
        if (pad.dataset.boundPinpad) return;
        pad.dataset.boundPinpad = '1';
        const selector = pad.dataset.pinKeypad;
        delegateEvent(pad, 'click', '[data-pin-key]', (e, btn) => {
            let input = null;
            try {
                input = root.querySelector(selector) || document.querySelector(selector);
            } catch {
                return;
            }
            if (!input || input.disabled) return;
            const key = btn.dataset.pinKey;
            const maxLen = Number(input.getAttribute('maxlength')) || 6;
            if (key === 'clear') {
                input.value = '';
            } else if (key === 'back') {
                input.value = input.value.slice(0, -1);
            } else if (input.value.length < maxLen) {
                input.value += key;
            }
            input.dispatchEvent(new Event('input', { bubbles: true }));
        });
    });
}

// Re-export Asanshay's shadcn/ui component suite (ds.asanshay.com)
export * from './shadcn-asanshay.js';

// Re-export App-wide micro-interactions & motion engine
export * from './interactions.js';


