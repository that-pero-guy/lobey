/**
 * Leaf HTML, URL & Storage safety helpers (zero internal dependencies).
 */

export function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

export class TrustedHtml {
    constructor(html) {
        this.html = String(html ?? '');
    }
    toString() {
        return this.html;
    }
}

export function rawHtml(html) {
    return new TrustedHtml(html);
}

export function isSafeUrl(url, { allowHash = true, allowRelative = true } = {}) {
    const val = String(url ?? '').trim();
    if (!val) return false;
    if (allowHash && val.startsWith('#')) return true;
    if (allowRelative && val.startsWith('/') && !val.startsWith('//')) return true;
    try {
        const parsed = new URL(val, 'https://lobey.invalid');
        return ['http:', 'https:', 'mailto:', 'tel:'].includes(parsed.protocol);
    } catch {
        return false;
    }
}

export function safeStorageGet(key, fallback = null, storage = 'local') {
    try {
        const store = storage === 'session' ? window.sessionStorage : window.localStorage;
        const val = store.getItem(key);
        return val === null ? fallback : val;
    } catch {
        return fallback;
    }
}

export function safeStorageSet(key, value, storage = 'local') {
    try {
        const store = storage === 'session' ? window.sessionStorage : window.localStorage;
        store.setItem(key, String(value));
        return true;
    } catch {
        return false;
    }
}

export function safeStorageRemove(key, storage = 'local') {
    try {
        const store = storage === 'session' ? window.sessionStorage : window.localStorage;
        store.removeItem(key);
        return true;
    } catch {
        return false;
    }
}
