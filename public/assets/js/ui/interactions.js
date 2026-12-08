/**
 * ============================================================================
 * LOBEY OS - APP-WIDE MICRO-INTERACTIONS & MOTION DESIGN ENGINE
 * Tactile ripples, magnetic cursor spotlights, spring toggles, copy feedback,
 * number counter rollups, scroll reveals, particle bursts, and keyboard shortcuts.
 * Zero dependencies; automatically respects prefers-reduced-motion.
 * ============================================================================
 */

let interactionsInitialized = false;
let shortcutHandlerBound = false;
let shortcutCallbacks = { onNavigate: null, onToggleSidebar: null, onOpenNavigator: null, onStartPageTour: null };
let dynamicObserverBound = false;

/**
 * Check if the user's OS or browser requests reduced motion
 */
export function isReducedMotion() {
    return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
}

/**
 * 1. TACTILE LIQUID RIPPLE EFFECT
 * Spawns an expanding radial wave from pointer coordinates on buttons, tabs, links, and cards,
 * contained inside an isolated .micro-ripple-layer so element overflow/badges/indicators are never clipped.
 */
export function initTactileRipples() {
    if (typeof document === 'undefined') return;

    document.addEventListener('pointerdown', (e) => {
        // Do not spawn ripples for non-primary clicks, disabled elements, or reduced motion
        if (isReducedMotion()) return;
        if (e.button !== 0 && e.pointerType === 'mouse') return;

        const target = e.target?.closest?.(
            'button, .btn, [role="button"], [role="tab"], .os-dock-item, .os-sb-link, ' +
            '.nav-link, .wb-seg-btn, .wb-subtab, .wb-cat-btn, .wb-preset-card, .wb-accent-swatch, ' +
            '.wb-font-card, .role-pill-btn, .sb-tab-btn, .dropdown-item, .badge-action, ' +
            '.lp-chip-btn, .theme-option'
        );

        if (
            !target ||
            target.disabled ||
            target.classList.contains('disabled') ||
            target.getAttribute('aria-disabled') === 'true' ||
            target.classList.contains('btn-close') ||
            target.classList.contains('asanshay-long-press') ||
            target.hasAttribute('data-asanshay-longpress') ||
            target.dataset.noRipple !== undefined
        ) {
            return;
        }

        const rect = target.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;

        const diameter = Math.max(rect.width, rect.height) * 1.4;
        const radius = diameter / 2;

        if (getComputedStyle(target).position === 'static') {
            target.classList.add('micro-interactive-host');
        }

        let layer = target.querySelector(':scope > .micro-ripple-layer');
        if (!layer) {
            layer = document.createElement('span');
            layer.className = 'micro-ripple-layer';
            layer.setAttribute('aria-hidden', 'true');
            target.appendChild(layer);
        }

        const ripple = document.createElement('span');
        ripple.className = 'micro-ripple';
        ripple.style.width = `${diameter}px`;
        ripple.style.height = `${diameter}px`;
        ripple.style.left = `${e.clientX - rect.left - radius}px`;
        ripple.style.top = `${e.clientY - rect.top - radius}px`;
        ripple.setAttribute('aria-hidden', 'true');

        layer.appendChild(ripple);

        // Optional haptic vibration for mobile devices
        if (navigator?.vibrate && e.pointerType === 'touch') {
            try { navigator.vibrate(10); } catch { /* noop */ }
        }

        setTimeout(() => {
            ripple.remove();
            if (layer && layer.childElementCount === 0) {
                layer.remove();
            }
        }, 650);
    }, { passive: true });
}

/**
 * 2. CURSOR-FOLLOWING RADIAL SPOTLIGHT
 * Calculates pointer position relative to interactive cards, casting a calm, subtle illumination.
 */
export function initCursorSpotlight() {
    if (typeof document === 'undefined' || isReducedMotion()) return;

    let rafPending = false;
    let lastEvent = null;

    const cardSelector = [
        '.surface-card',
        '.surface-card-interactive',
        '.os-app-tile',
        '.lobey-kpi-card',
        '.stat-card',
        '.appstore-card',
        '.lobey-hero-preview',
        '.wb-preset-card',
        '.wb-section-card',
        '.ss-feature-card',
        '.ss-program-card',
        '.ss-principal-card',
        '.ss-spotlight-card',
        '.ss-stat-cell',
        '.asanshay-tool-call',
        '.asanshay-reasoning',
        '.lobey-option-card',
        '.data-card',
        '.metric-card',
        '.ss-stage-chip'
    ].join(', ');

    document.addEventListener('pointermove', (e) => {
        if (e.pointerType === 'touch') return;
        lastEvent = e;
        if (rafPending) return;
        rafPending = true;

        requestAnimationFrame(() => {
            rafPending = false;
            if (!lastEvent) return;
            const card = lastEvent.target?.closest?.(cardSelector);
            if (!card) return;

            const rect = card.getBoundingClientRect();
            if (rect.width <= 0 || rect.height <= 0) return;

            const x = lastEvent.clientX - rect.left;
            const y = lastEvent.clientY - rect.top;

            card.style.setProperty('--mx', `${x.toFixed(1)}px`);
            card.style.setProperty('--my', `${y.toFixed(1)}px`);
            card.style.setProperty('--rx', `${Math.round((x / rect.width) * 100)}%`);
            card.style.setProperty('--ry', `${Math.round((y / rect.height) * 100)}%`);
        });
    }, { passive: true });
}

/**
 * 3. COPY-TO-CLIPBOARD WITH FLOATING MICRO TOOLTIP
 * Any element with [data-copy], [data-clipboard], [data-copy-text], or [data-copy-target]
 * automatically copies text and pops viewport-clamped feedback.
 */
export function initCopyToClipboardMicro() {
    if (typeof document === 'undefined') return;

    document.addEventListener('click', async (e) => {
        const btn = e.target?.closest?.('[data-copy], [data-clipboard], .btn-copy, .code-copy-btn, [data-copy-text], [data-copy-target]');
        if (!btn) return;

        let textToCopy = btn.dataset.copy || btn.dataset.clipboard || btn.dataset.copyText;
        if (!textToCopy && btn.dataset.copyTarget) {
            const targetEl = document.querySelector(btn.dataset.copyTarget);
            textToCopy = targetEl?.value ?? targetEl?.textContent ?? '';
        }
        // Only fall back to textContent for explicit non-generic copy buttons (avoid copying literal "Copy")
        if (!textToCopy && !btn.classList.contains('btn-copy') && !btn.classList.contains('code-copy-btn')) {
            textToCopy = btn.textContent?.trim() || '';
        }
        if (!textToCopy) return;

        try {
            if (navigator?.clipboard?.writeText) {
                await navigator.clipboard.writeText(textToCopy);
            } else {
                const ta = document.createElement('textarea');
                ta.value = textToCopy;
                ta.style.position = 'fixed';
                ta.style.opacity = '0';
                document.body.appendChild(ta);
                ta.select();
                const ok = document.execCommand('copy');
                ta.remove();
                if (!ok) throw new Error('Copy command failed');
            }

            // Haptic tap
            if (navigator?.vibrate) {
                try { navigator.vibrate(14); } catch { /* noop */ }
            }

            // Spawn floating pill above button (check icon is already rendered inside the pill)
            spawnCopyFeedbackPill(btn, 'Copied!');
        } catch {
            spawnCopyFeedbackPill(btn, 'Copy failed', false);
        }
    });
}

function spawnCopyFeedbackPill(targetEl, text = 'Copied!', ok = true) {
    const existing = document.querySelector('.micro-copy-pill');
    existing?.remove();

    const pill = document.createElement('span');
    pill.className = 'micro-copy-pill';
    const iconSpan = document.createElement('i');
    iconSpan.className = ok ? 'fa-solid fa-check' : 'fa-solid fa-circle-exclamation';
    iconSpan.setAttribute('aria-hidden', 'true');
    const textSpan = document.createElement('span');
    textSpan.textContent = text;
    pill.append(iconSpan, textSpan);
    document.body.appendChild(pill);

    const rect = targetEl.getBoundingClientRect();
    const pillRect = pill.getBoundingClientRect();
    const vw = window.innerWidth || document.documentElement.clientWidth;
    const vh = window.innerHeight || document.documentElement.clientHeight;

    // Position using fixed viewport coordinates and flip below if too close to top edge
    let top = rect.top - pillRect.height - 8;
    if (top < 8) {
        top = Math.min(vh - pillRect.height - 8, rect.bottom + 8);
    }
    const left = Math.max(8, Math.min(vw - pillRect.width - 8, rect.left + (rect.width / 2) - (pillRect.width / 2)));

    pill.style.top = `${Math.round(top)}px`;
    pill.style.left = `${Math.round(left)}px`;

    setTimeout(() => {
        pill.classList.add('is-exiting');
        setTimeout(() => pill.remove(), 200);
    }, 1400);
}

/**
 * 4. FORM CONTROLS & SPRING TOGGLES
 * Checkbox & toggle switch bounce and password peek wiggle.
 */
export function initFormControlsMicro() {
    if (typeof document === 'undefined') return;

    document.addEventListener('change', (e) => {
        const input = e.target;
        if (input?.matches?.('.form-check-input, input[type="checkbox"], input[type="radio"]')) {
            // Switches and role="switch" must slide smoothly without bouncy transform scaling
            if (input.closest?.('.form-switch') || input.getAttribute?.('role') === 'switch') {
                return;
            }
            input.classList.remove('micro-toggled');
            // Force reflow
            void input.offsetWidth;
            input.classList.add('micro-toggled');
            setTimeout(() => input.classList.remove('micro-toggled'), 220);

            if (navigator?.vibrate) {
                try { navigator.vibrate(8); } catch { /* noop */ }
            }
        }
    });

    document.addEventListener('click', (e) => {
        const toggleBtn = e.target?.closest?.('[data-toggle-password], [data-toggle-secret], .password-toggle-btn');
        if (toggleBtn) {
            const icon = toggleBtn.querySelector('i, svg.lobey-icon');
            if (icon) {
                icon.classList.remove('micro-icon-spin');
                void icon.offsetWidth;
                icon.classList.add('micro-icon-spin');
                setTimeout(() => icon.classList.remove('micro-icon-spin'), 350);
            }
        }
    });
}

/**
 * 5. NUMERIC COUNTER ROLLUP
 * Smoothly rolls up pure numeric KPIs on [data-count-to], .kpi-metric, .stat-val, .ss-stat-value, .lobey-kpi-val, .lobey-kpi-value.
 * Safely skips ratios ("14:1", "8/12"), text-unit metrics ("5 Days", "4 Pillars", "NGN 1.2M"), and elements containing child markup.
 */
export function animateCounters(root = document) {
    if (typeof document === 'undefined') return;
    const prefersReduced = isReducedMotion();

    const counterElements = Array.from(root.querySelectorAll('[data-count-to], .kpi-metric, .stat-val, .ss-stat-value, .lobey-kpi-val, .lobey-kpi-value'));

    counterElements.forEach((el) => {
        if (el.dataset.counterBound || el.dataset.noCounter !== undefined) return;

        const hasExplicitTarget = el.dataset.countTo !== undefined;
        const rawText = (el.textContent || '').trim();

        // Never overwrite elements with nested child markup unless explicitly opted in via data-count-to
        if (!hasExplicitTarget && el.children.length > 0) {
            el.dataset.counterBound = 'skip';
            return;
        }

        let target;
        let prefix = el.dataset.countPrefix ?? '';
        let suffix = el.dataset.countSuffix ?? '';
        let decimals = 0;

        if (hasExplicitTarget) {
            target = Number(el.dataset.countTo);
            if (!prefix) {
                const mPref = rawText.match(/^([\$\u20a6\u20ac\u00a3])/);
                if (mPref) prefix = mPref[1];
            }
            if (!suffix) {
                const mSuf = rawText.match(/(%|\+)$/);
                if (mSuf) suffix = mSuf[1];
            }
            const decMatch = String(el.dataset.countTo).match(/\.(\d+)$/);
            decimals = decMatch ? decMatch[1].length : 0;
        } else {
            // Match strictly a single formatted number: optional sign, optional currency symbol, digits with optional commas/decimals, optional % or +
            const match = rawText.match(/^(-?)\s*([\$\u20a6\u20ac\u00a3])?\s*(\d{1,3}(?:,\d{3})*|\d+)(?:\.(\d+))?\s*(%|\+)?$/);
            if (!match) {
                el.dataset.counterBound = 'skip';
                return;
            }
            const sign = match[1] || '';
            const cur = match[2] || '';
            const intPart = match[3].replace(/,/g, '');
            const decPart = match[4] || '';
            const trail = match[5] || '';

            prefix = prefix || (sign + cur);
            suffix = suffix || trail;
            decimals = decPart.length;
            target = Number(`${intPart}${decPart ? `.${decPart}` : ''}`);
        }

        if (Number.isNaN(target) || target === 0) return;

        el.dataset.counterBound = '1';
        el.dataset.countTo = String(target);

        const formatNum = (val) => val.toLocaleString(undefined, {
            minimumFractionDigits: decimals,
            maximumFractionDigits: decimals
        });

        const finalText = `${prefix}${formatNum(target)}${suffix}`;

        if (prefersReduced) {
            el.textContent = finalText;
            return;
        }

        const duration = 650;
        const start = performance.now();

        const step = (now) => {
            if (!el.isConnected) return;
            const progress = Math.min(1, (now - start) / duration);
            // Ease out cubic
            const eased = 1 - Math.pow(1 - progress, 3);
            const rawCurrent = target * eased;
            const factor = Math.pow(10, decimals);
            const current = decimals > 0 ? Math.round(rawCurrent * factor) / factor : Math.round(rawCurrent);
            el.textContent = `${prefix}${formatNum(current)}${suffix}`;

            if (progress < 1) {
                requestAnimationFrame(step);
            } else {
                el.textContent = finalText;
            }
        };

        requestAnimationFrame(step);
    });
}

/**
 * 6. SCROLL REVEAL OBSERVER
 * Smoothly fades and slides in elements with [data-reveal] or .asanshay-reveal as they enter viewport.
 */
let _scrollRevealObserver = null;

export function observeScrollReveals(root = document) {
    if (typeof document === 'undefined') return;
    const nodes = Array.from(root.querySelectorAll('[data-reveal]:not([data-asanshay-reveal]), .asanshay-reveal:not([data-asanshay-reveal])'));
    if (nodes.length === 0) return;

    if (isReducedMotion() || typeof IntersectionObserver === 'undefined') {
        nodes.forEach((el) => {
            el.classList.add('is-revealed');
            el.classList.add('is-in-view');
        });
        return;
    }

    const winH = window.innerHeight || 800;
    nodes.forEach((el) => {
        const rect = el.getBoundingClientRect();
        if (rect.top < winH + 140 && rect.bottom > -140) {
            el.classList.add('is-revealed');
            el.classList.add('is-in-view');
        }
    });

    const pendingNodes = nodes.filter((el) => !el.classList.contains('is-revealed') && !el.classList.contains('is-in-view') && !el.dataset.revealObserved);
    if (pendingNodes.length === 0) return;

    if (!_scrollRevealObserver) {
        _scrollRevealObserver = new IntersectionObserver((entries) => {
            entries.forEach((entry) => {
                if (entry.isIntersecting || entry.intersectionRatio > 0) {
                    entry.target.classList.add('is-revealed');
                    entry.target.classList.add('is-in-view');
                    _scrollRevealObserver.unobserve(entry.target);
                }
            });
        }, { threshold: 0.1, rootMargin: '100px 0px 100px 0px' });
    }

    pendingNodes.forEach((el) => {
        el.dataset.revealObserved = '1';
        _scrollRevealObserver.observe(el);
    });
}

/**
 * 7. MICRO-CELEBRATION CONFETTI / PARTICLE BURST
 * Zero-dependency, lightweight DOM particle burst for primary operations (Save, Publish, Confirm).
 */
export function triggerMicroBurst(originEl, { particleCount = 16 } = {}) {
    if (!originEl || isReducedMotion()) return;

    const rect = originEl.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;

    const colors = ['#58B884', '#8FA8D6', '#D8A24A', '#F3F2EE', '#FF5F56', '#27C93F', '#FFFFFF'];
    const container = document.createElement('div');
    container.className = 'micro-particle-burst';
    container.setAttribute('aria-hidden', 'true');
    document.body.appendChild(container);

    for (let i = 0; i < particleCount; i++) {
        const particle = document.createElement('span');
        particle.className = 'micro-particle';

        const angle = (Math.PI * 2 * i) / particleCount + (Math.random() - 0.5) * 0.4;
        const velocity = 35 + Math.random() * 55;
        const dx = Math.cos(angle) * velocity;
        const dy = Math.sin(angle) * velocity - 15; // upward bias

        particle.style.left = `${centerX}px`;
        particle.style.top = `${centerY}px`;
        particle.style.backgroundColor = colors[i % colors.length];
        particle.style.setProperty('--dx', `${dx}px`);
        particle.style.setProperty('--dy', `${dy}px`);
        particle.style.animationDelay = `${Math.random() * 40}ms`;

        container.appendChild(particle);
    }

    if (navigator?.vibrate) {
        try { navigator.vibrate([20, 40, 20]); } catch { /* noop */ }
    }

    setTimeout(() => container.remove(), 750);
}

/**
 * 8. DYNAMIC CONTENT OBSERVER
 * Uses a debounced MutationObserver so every dynamically mounted SPA page,
 * subtab change, or modal automatically inherits all micro-interactions!
 */
export function observeDynamicContent() {
    if (dynamicObserverBound || typeof MutationObserver === 'undefined') return;
    dynamicObserverBound = true;

    let debounceTimer = null;

    const observer = new MutationObserver((mutations) => {
        let hasRelevant = false;
        for (const m of mutations) {
            for (const node of m.addedNodes) {
                if (node.nodeType !== 1) continue;
                const cls = node.classList;
                if (
                    cls?.contains('micro-ripple') ||
                    cls?.contains('micro-ripple-layer') ||
                    cls?.contains('micro-copy-pill') ||
                    cls?.contains('micro-particle-burst') ||
                    cls?.contains('co-particle-burst') ||
                    cls?.contains('tooltip') ||
                    cls?.contains('co-toast')
                ) {
                    continue;
                }
                hasRelevant = true;
                break;
            }
            if (hasRelevant) break;
        }
        if (!hasRelevant) return;

        clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => {
            observeScrollReveals(document);
            animateCounters(document);
        }, 80);
    });

    observer.observe(document.body, { childList: true, subtree: true });
}

/**
 * 9. BIND WORKSPACE KEYBOARD SHORTCUTS
 * Always refreshes callbacks on subsequent calls (e.g. after workspace shell remount) without duplicating listeners.
 */
export function bindWorkspaceShortcuts({ onNavigate, onToggleSidebar, onOpenNavigator, onStartPageTour = null }) {
    shortcutCallbacks = {
        onNavigate: typeof onNavigate === 'function' ? onNavigate : shortcutCallbacks.onNavigate,
        onToggleSidebar: typeof onToggleSidebar === 'function' ? onToggleSidebar : shortcutCallbacks.onToggleSidebar,
        onOpenNavigator: typeof onOpenNavigator === 'function' ? onOpenNavigator : shortcutCallbacks.onOpenNavigator,
        onStartPageTour: typeof onStartPageTour === 'function' ? onStartPageTour : null
    };

    if (shortcutHandlerBound) return;
    shortcutHandlerBound = true;

    let chordPrefix = '';
    let chordTimer = null;

    document.addEventListener('keydown', (e) => {
        const tag = (e.target?.tagName || '').toLowerCase();
        const isTyping = tag === 'input' || tag === 'textarea' || tag === 'select' || e.target?.isContentEditable;
        if (isTyping || e.metaKey || e.ctrlKey || e.altKey) return;

        const hasOpenOverlay = Boolean(
            document.querySelector('.modal.show, .offcanvas.show, [aria-modal="true"], .lobey-menu.open, #lobey-launcher-overlay, #asanshay-showcase-modal')
        );
        const key = e.key.toLowerCase();

        if (key === '?') {
            if (hasOpenOverlay && !document.getElementById('lobey-shortcuts-overlay')) return;
            e.preventDefault();
            toggleShortcutsHelpModal();
            return;
        }
        if (hasOpenOverlay) return;

        if (key === '[') {
            e.preventDefault();
            shortcutCallbacks.onToggleSidebar?.();
            return;
        }

        if (key === '/') {
            e.preventDefault();
            shortcutCallbacks.onOpenNavigator?.();
            return;
        }

        if (chordPrefix === 'g') {
            clearTimeout(chordTimer);
            chordPrefix = '';
            if (key === 't' && typeof shortcutCallbacks.onStartPageTour === 'function') {
                e.preventDefault();
                shortcutCallbacks.onStartPageTour();
                return;
            }
            const map = {
                h: '/',
                o: '/overview',
                a: '/academics',
                d: '/directory',
                b: '/bursary',
                r: '/report-cards',
                m: '/marketplace',
                s: '/settings?tab=academics',
                u: '/staff'
            };
            if (map[key]) {
                e.preventDefault();
                shortcutCallbacks.onNavigate?.(map[key]);
            }
            return;
        }

        if (key === 'g') {
            chordPrefix = 'g';
            clearTimeout(chordTimer);
            chordTimer = setTimeout(() => { chordPrefix = ''; }, 900);
        }
    });
}

let activeShortcutsCleanup = null;

/**
 * 10. SHORTCUTS HELP MODAL
 */
export function toggleShortcutsHelpModal() {
    const existing = document.getElementById('lobey-shortcuts-overlay');
    if (existing) {
        activeShortcutsCleanup?.();
        existing.remove();
        return;
    }

    const overlay = document.createElement('div');
    overlay.id = 'lobey-shortcuts-overlay';
    overlay.className = 'os-sheet-backdrop d-flex align-items-center justify-content-center p-3';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Workspace Shortcuts');
    const canLaunchTour = typeof shortcutCallbacks.onStartPageTour === 'function';
    overlay.innerHTML = `
        <div class="surface-card p-4 w-100" style="max-width: 480px; border-color: var(--lobey-border-strong); box-shadow: 0 24px 60px rgba(0,0,0,0.75);">
            <div class="d-flex justify-content-between align-items-center mb-3">
                <div>
                    <div class="small text-subtle-ink">Keyboard Power Controls</div>
                    <h2 class="h5 fw-semibold text-white mb-0">Workspace Shortcuts</h2>
                </div>
                <button type="button" id="sc-close-btn" class="lobey-icon-btn" aria-label="Close shortcuts">
                    <i class="fa-solid fa-xmark" aria-hidden="true"></i>
                </button>
            </div>
            <div class="d-flex flex-column gap-2 small">
                ${[
                    ['Ctrl K / /', 'Open System Navigator'],
                    ['[', 'Collapse or expand left sidebar'],
                    ['G then H', 'All Apps Launcher Home'],
                    ['G then O', 'Executive Analytics'],
                    ['G then A', 'Academics & Gradebook'],
                    ['G then D', 'Students & Directory'],
                    ['G then B', 'Bursary & Fee Ledger'],
                    ['G then R', 'Report Cards & Broadsheets'],
                    ['G then M', 'App Store Marketplace'],
                    ['G then U', 'Custom Roles & Staff RBAC'],
                    ['G then S', 'System Configuration & Matrix'],
                    ['G then T', 'Start Current Page Guide & Tour'],
                    ['?', 'Toggle this shortcuts guide']
                ].map(([kbd, desc]) => `
                    <div class="d-flex justify-content-between align-items-center py-1 border-bottom border-secondary border-opacity-10">
                        <span class="text-muted-ink">${desc}</span>
                        <span class="sys-nav-kbd">${kbd}</span>
                    </div>
                `).join('')}
            </div>
            ${canLaunchTour ? `
                <div class="mt-3 pt-2 d-flex justify-content-end">
                    <button type="button" id="sc-launch-tour-btn" class="btn btn-ghost-minimal btn-sm px-3">
                        <i class="fa-solid fa-compass" aria-hidden="true"></i>
                        <span>Open Current Page Guide</span>
                    </button>
                </div>
            ` : ''}
        </div>
    `;

    document.body.appendChild(overlay);
    const onEsc = (e) => {
        if (e.key === 'Escape') {
            close();
        }
    };
    const close = () => {
        document.removeEventListener('keydown', onEsc);
        activeShortcutsCleanup = null;
        overlay.remove();
    };
    activeShortcutsCleanup = () => {
        document.removeEventListener('keydown', onEsc);
        activeShortcutsCleanup = null;
    };
    overlay.querySelector('#sc-close-btn')?.addEventListener('click', close);
    overlay.querySelector('#sc-launch-tour-btn')?.addEventListener('click', () => {
        close();
        shortcutCallbacks.onStartPageTour?.();
    });
    overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
    document.addEventListener('keydown', onEsc);
    overlay.querySelector('#sc-close-btn')?.focus();
}

import { initCoconutUI, showCoconutToast, triggerCoconutBurst } from './coconut-ui.js';
export { initCoconutUI, showCoconutToast, triggerCoconutBurst };

/**
 * GLOBAL MASTER INITIALIZER
 * Mounts all micro-interactions across every page and feature.
 */
export function initGlobalInteractions() {
    if (interactionsInitialized) return;
    interactionsInitialized = true;

    initTactileRipples();
    initCursorSpotlight();
    initCopyToClipboardMicro();
    initFormControlsMicro();
    observeScrollReveals(document);
    animateCounters(document);
    observeDynamicContent();
    initCoconutUI();
}
