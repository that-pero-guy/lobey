/**
 * ============================================================================
 * LOBEY OS - GENUINE THINKING ORBS (Jakub Antalik 3D Particle Engine)
 * Features:
 * - High-DPI canvas particle orbits with 3D projection & depth cues
 * - 9 dynamic modes: working, searching, solving, listening, connecting,
 *   weaving, composing, breathing, shaping
 * - Ambient iridescent cyan/neon aura
 * - Automatic pause when tab is hidden or element is disconnected
 * ============================================================================
 */

import { MODE_FRAMES, STATE_TO_MODE, resolvePreset, paintFrame } from './thinking-orbs-core.js';
import { escapeHtml } from './components.js';

export const LABELS = Object.freeze({
    working: 'Working...',
    searching: 'Searching...',
    solving: 'Solving...',
    listening: 'Listening...',
    connecting: 'Connecting...',
    weaving: 'Weaving...',
    composing: 'Composing...',
    breathing: 'Ready',
    shaping: 'Shaping...'
});

export function normalizeState(state) {
    if (typeof state !== 'string') return 'working';
    const s = state.trim().toLowerCase();
    return (s in STATE_TO_MODE) ? s : 'working';
}

const BRAND_TINT_DARK = Object.freeze({ r: 56, g: 189, b: 248 }); // #38BDF8 Lobey Cyan
const BRAND_TINT_LIGHT = Object.freeze({ r: 29, g: 78, b: 216 });  // #1D4ED8 Deep Cobalt for Daylight theme

export class ThinkingOrb extends HTMLElement {
    static get observedAttributes() {
        return ['state', 'size', 'theme'];
    }

    constructor() {
        super();
        this._canvas = null;
        this._ctx = null;
        this._rafId = null;
        this._t = 0;
        this._lastTime = 0;
        this._currentState = 'working';
        this._currentSize = 32;
        this._themeAttr = 'auto';
        this._resolved = null;
        this._isVisible = true;
        this._observer = null;
        this._onVisibilityChange = this._onVisibilityChange.bind(this);
    }

    _resolveIsDark() {
        const attr = String(this._themeAttr || 'auto').trim().toLowerCase();
        if (attr === 'light') return false;
        if (attr === 'dark') return true;
        if (typeof document !== 'undefined') {
            const docTheme = document.documentElement.getAttribute('data-theme');
            const bsTheme = document.documentElement.getAttribute('data-bs-theme');
            if (docTheme === 'light' || bsTheme === 'light') return false;
        }
        return true;
    }

    connectedCallback() {
        this.style.display = 'inline-flex';
        this.style.alignItems = 'center';
        this.style.justifyContent = 'center';
        this.style.position = 'relative';
        this.style.verticalAlign = 'middle';
        this.style.lineHeight = '0';

        this._currentState = normalizeState(this.getAttribute('state') || 'working');
        const parsedSize = parseInt(this.getAttribute('size'), 10);
        this._currentSize = Number.isFinite(parsedSize) && parsedSize >= 8 ? parsedSize : 32;
        this._themeAttr = this.getAttribute('theme') || 'auto';
        this._updatePreset();

        this._setupCanvas();
        this._setupVisibilityObserver();
        document.addEventListener('visibilitychange', this._onVisibilityChange);
        this._startAnimation();
    }

    disconnectedCallback() {
        this._stopAnimation();
        document.removeEventListener('visibilitychange', this._onVisibilityChange);
        if (this._observer) {
            this._observer.disconnect();
            this._observer = null;
        }
    }

    attributeChangedCallback(name, oldVal, newVal) {
        if (oldVal === newVal) return;
        if (name === 'state') {
            this._currentState = normalizeState(newVal);
            this._updatePreset();
        } else if (name === 'size') {
            const parsedSize = parseInt(newVal, 10);
            this._currentSize = Number.isFinite(parsedSize) && parsedSize >= 8 ? parsedSize : 32;
            this._updatePreset();
            this._setupCanvas();
        } else if (name === 'theme') {
            this._themeAttr = newVal || 'auto';
        }
    }

    _onVisibilityChange() {
        if (document.hidden) {
            this._stopAnimation();
        } else if (this._isVisible) {
            this._startAnimation();
        }
    }

    _updatePreset() {
        const size = this._currentSize;
        const bucket = size <= 26 ? 20 : (size <= 48 ? 32 : 64);
        try {
            this._resolved = resolvePreset(this._currentState, bucket);
        } catch {
            this._resolved = resolvePreset('working', 32);
        }
    }

    _setupCanvas() {
        const size = this._currentSize;
        const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;

        if (!this._canvas) {
            this._canvas = document.createElement('canvas');
            this._canvas.setAttribute('aria-hidden', 'true');
            this.replaceChildren(this._canvas);
        }

        this._canvas.width = Math.round(size * dpr);
        this._canvas.height = Math.round(size * dpr);
        this._canvas.style.width = `${size}px`;
        this._canvas.style.height = `${size}px`;
        this._canvas.style.display = 'block';
        this._canvas.style.pointerEvents = 'none';

        this._ctx = this._canvas.getContext('2d');
    }

    _setupVisibilityObserver() {
        if (typeof IntersectionObserver !== 'undefined') {
            this._observer = new IntersectionObserver((entries) => {
                const entry = entries[0];
                this._isVisible = entry ? entry.isIntersecting : true;
                if (this._isVisible && !this._rafId && !document.hidden) {
                    this._startAnimation();
                } else if (!this._isVisible) {
                    this._stopAnimation();
                }
            }, { threshold: 0.05 });
            this._observer.observe(this);
        }
    }

    _startAnimation() {
        if (this._rafId || typeof requestAnimationFrame === 'undefined') return;
        this._lastTime = performance.now();

        const tick = (now) => {
            if (!this.isConnected) return;
            if (!this._isVisible || document.hidden) {
                this._rafId = null;
                return;
            }

            const dt = Math.min((now - this._lastTime) / 1000, 0.08);
            this._lastTime = now;

            const res = this._resolved;
            if (res && this._ctx && this._canvas) {
                this._t += dt * (res.speed || 1.8);
                const size = this._currentSize;
                const dpr = Math.min(window.devicePixelRatio || 1, 2);

                this._ctx.save();
                this._ctx.scale(dpr, dpr);
                this._ctx.clearRect(0, 0, size, size);

                const frameGen = MODE_FRAMES[res.mode];
                if (frameGen) {
                    const frame = frameGen(size, this._t, res.opts);
                    const isDark = this._resolveIsDark();
                    paintFrame(this._ctx, frame, isDark, isDark ? BRAND_TINT_DARK : BRAND_TINT_LIGHT);
                }

                this._ctx.restore();
            }

            this._rafId = requestAnimationFrame(tick);
        };

        this._rafId = requestAnimationFrame(tick);
    }

    _stopAnimation() {
        if (this._rafId && typeof cancelAnimationFrame !== 'undefined') {
            cancelAnimationFrame(this._rafId);
            this._rafId = null;
        }
    }
}

if (typeof customElements !== 'undefined' && !customElements.get('thinking-orb')) {
    customElements.define('thinking-orb', ThinkingOrb);
}

export function renderThinkingOrb({
    state = 'working',
    size = 32,
    label = '',
    className = '',
    style = '',
    theme = 'auto'
} = {}) {
    const safeSize = Math.max(8, parseInt(size, 10) || 32);
    return `<span class="lobey-thinking-orb-host d-inline-flex align-items-center gap-2 ${escapeHtml(className)}" style="${escapeHtml(style)}">
        <thinking-orb state="${escapeHtml(normalizeState(state))}" size="${safeSize}" theme="${escapeHtml(theme)}"></thinking-orb>
        ${label ? `<span class="lobey-thinking-orb-label small font-mono-subtle">${escapeHtml(label)}</span>` : ''}
    </span>`;
}

export default ThinkingOrb;
