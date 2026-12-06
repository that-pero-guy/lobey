import { escapeHtml } from './components.js';

/**
 * Lobey OS — Bootstrap 5.3 & Popper.js Tooltip Architecture
 *
 * Implements 6 core architectural pillars:
 * 1. Lazy Initialization & Memory Optimization (The "Zero-Lag" Rule)
 *    - Never pre-initializes tooltips on page load.
 *    - Uses a single global event-delegated listener for pointerover / mouseover and focusin.
 *    - Instantiates window.bootstrap.Tooltip on-demand only after hover intent delay.
 *    - Explicitly disposes instances (tooltipInstance.dispose()) on hidden.bs.tooltip.
 *    - Exports cleanTooltips(container) to purge lingering instances on route or view changes.
 *
 * 2. Visual Aesthetic & Monochrome Styling
 *    - Dark monochrome overrides (--bs-tooltip-bg: #121418, --bs-tooltip-color: #F3F2EE, hairline border).
 *    - Enforces Plus Jakarta Sans and tabular-nums for financial figures and grades.
 *    - Injects active theme classes (theme-default, theme-midnight, theme-ocean, etc.).
 *    - Micro-chip shortcut badges for data-tooltip-kbd.
 *
 * 3. Timing & Micro-Interactions (Hover Intent)
 *    - Configures delay: { show: 400, hide: 50 } to prevent strobe-light effect across broadsheets.
 *    - Subtle .fade animation with zero translational bounce.
 *
 * 4. Smart Positioning & Viewport Safety
 *    - Boundary detection via Popper.js: boundary: 'window', fallbackPlacements.
 *    - Edge collision avoidance: automatically switches to 'right' on extreme left edge (<90px),
 *      and 'left' on extreme right edge (> window.innerWidth - 90px). Defaults to 'top' for actions/cells.
 *
 * 5. Mobile & Touch Ergonomics
 *    - Disables non-critical informational tooltips on touch devices / screens < 992px.
 *    - Allows critical tooltips (data-tooltip-critical="true" / data-lobey-tooltip-touch="true")
 *      to trigger on tap/focus with auto-dismiss on outside tap.
 *
 * 6. Accessibility (a11y) Requirements
 *    - Mirrors tooltip text to aria-label on icon-only buttons if missing.
 *    - Fully supports keyboard focus via focusin.
 *    - Closes on Escape, Enter, or Space.
 */

export function patchBootstrapTooltip() {
    try {
        if (typeof window !== 'undefined' && window.bootstrap?.Tooltip?.prototype) {
            const proto = window.bootstrap.Tooltip.prototype;
            if (typeof proto._queueCallback === 'function' && !proto._patchedQueue) {
                const origQueue = proto._queueCallback;
                proto._queueCallback = function (callback, element, isAnimated) {
                    const safeCallback = () => {
                        if (!this || !this._element) return;
                        try {
                            callback.call(this);
                        } catch (_) {}
                    };
                    return origQueue.call(this, safeCallback, element, isAnimated);
                };
                proto._patchedQueue = true;
            }

            if (typeof proto._isWithActiveTrigger === 'function' && !proto._patchedActiveTrigger) {
                const orig = proto._isWithActiveTrigger;
                proto._isWithActiveTrigger = function () {
                    if (!this._activeTrigger || typeof this._activeTrigger !== 'object') {
                        return false;
                    }
                    try {
                        return orig.call(this);
                    } catch (_) {
                        return false;
                    }
                };
                proto._patchedActiveTrigger = true;
            }

            if (typeof proto._cleanUp === 'function' && !proto._patchedCleanUp) {
                const origCleanUp = proto._cleanUp;
                proto._cleanUp = function () {
                    if (!this._element) return;
                    try {
                        return origCleanUp.call(this);
                    } catch (_) {}
                };
                proto._patchedCleanUp = true;
            }

            if (typeof proto.hide === 'function' && !proto._patchedHide) {
                const origHide = proto.hide;
                proto.hide = function () {
                    if (!this._element) return;
                    try {
                        origHide.call(this);
                    } catch (_) {}
                };
                proto._patchedHide = true;
            }

            if (typeof proto.dispose === 'function' && !proto._patchedDispose) {
                const origDispose = proto.dispose;
                proto.dispose = function () {
                    if (!this._element) return;
                    try {
                        origDispose.call(this);
                    } catch (_) {}
                };
                proto._patchedDispose = true;
            }
        }
    } catch (_) {}
}

// Execute patch immediately at module import time
patchBootstrapTooltip();

class TooltipManager {
    constructor() {
        this.initialized = false;
        this.activeElement = null;
        this.pendingElement = null;
        this.showTimer = null;
        this.activeInstances = new Map(); // Map<Element, bootstrap.Tooltip>
        this.disposeTimers = new WeakMap();
    }

    _isTouchOnlyDevice() {
        if (typeof window === 'undefined') return false;
        const coarseNoHover = Boolean(window.matchMedia?.('(hover: none) and (pointer: coarse)')?.matches);
        return coarseNoHover || window.innerWidth < 992;
    }

    init() {
        if (this.initialized) return;
        this.initialized = true;

        patchBootstrapTooltip();

        // Delegated pointer events (fallback to mouseover/mouseout only when PointerEvent is unavailable)
        if (typeof window !== 'undefined' && window.PointerEvent) {
            document.addEventListener('pointerover', (e) => {
                if (e.pointerType === 'touch') return;
                this._handlePointerEnter(e);
            }, { passive: true });

            document.addEventListener('pointerout', (e) => {
                if (e.pointerType === 'touch') return;
                this._handlePointerLeave(e);
            }, { passive: true });
        } else {
            document.addEventListener('mouseover', (e) => {
                this._handlePointerEnter(e);
            }, { passive: true });

            document.addEventListener('mouseout', (e) => {
                this._handlePointerLeave(e);
            }, { passive: true });
        }

        // Delegated keyboard focusin
        document.addEventListener('focusin', (e) => {
            this._handleFocusIn(e);
        }, { passive: true });

        // Delegated keyboard focusout
        document.addEventListener('focusout', (e) => {
            this._handleFocusOut(e);
        }, { passive: true });

        // Mobile touch tap trigger for critical tooltips
        document.addEventListener('click', (e) => {
            this._handleClick(e);
        }, { passive: true });

        // Dismiss active tooltip on scroll or resize
        const dismissInstant = () => {
            this.dismissActive();
        };

        window.addEventListener('scroll', dismissInstant, { capture: true, passive: true });
        window.addEventListener('resize', dismissInstant, { passive: true });

        // Escape, Enter or Space closes tooltip
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') {
                dismissInstant();
            }
        });

        // Purge on custom SPA view / route events
        window.addEventListener('lobey:route-change', () => this.cleanAll());
        window.addEventListener('lobey:view-unmount', () => this.cleanAll());
    }

    /**
     * Finds the nearest tooltip trigger target from an event target.
     */
    _findTarget(el) {
        if (!el || !el.closest) return null;
        const found = el.closest('[data-lobey-tooltip="true"], [data-tooltip], [data-bs-toggle="tooltip"], [data-tip], [title]');
        if (!found) return null;
        const tag = (found.tagName || '').toLowerCase();
        // Never hijack accessible title attributes on embedded frames or SVG title elements
        if (tag === 'iframe' || tag === 'object' || tag === 'embed' || tag === 'title') {
            return null;
        }
        return found;
    }

    /**
     * Cleans up native OS title attributes and sets accessible labels if missing.
     */
    _upgradeTarget(target) {
        if (!target || !target.getAttribute) return;
        const tag = (target.tagName || '').toLowerCase();
        if (tag === 'title' || tag === 'iframe' || tag === 'object' || tag === 'embed') return;

        if (target.hasAttribute('title')) {
            const rawTitle = target.getAttribute('title')?.trim();
            if (rawTitle) {
                if (!target.getAttribute('data-tooltip')) {
                    target.setAttribute('data-tooltip', rawTitle);
                }
                // Screen reader context: mirror to aria-label if button lacks visible text
                if (!target.getAttribute('aria-label') && !target.innerText?.trim()) {
                    target.setAttribute('aria-label', rawTitle);
                }
            }
            target.removeAttribute('title');
        }

        if (target.hasAttribute('data-tip') && !target.getAttribute('data-tooltip')) {
            target.setAttribute('data-tooltip', target.getAttribute('data-tip'));
        }
    }

    /**
     * Checks if tooltip should be skipped (e.g. mobile non-critical, open dropdown, expanded sidebar).
     */
    _shouldSkip(target, isTouchInteraction = false) {
        if (!target || !document.contains(target)) return true;

        const text = target.getAttribute('data-tooltip') || target.getAttribute('data-bs-title') || target.getAttribute('data-tip');
        if (!text || !text.trim()) return true;

        // Skip if trigger element is currently an expanded dropdown
        if (target.getAttribute('aria-expanded') === 'true') return true;

        // Skip redundant tooltips on expanded desktop sidebar links where text is already visible
        if (target.classList.contains('os-sb-link')) {
            const sidebar = target.closest('#os-sidebar');
            if (sidebar && !sidebar.classList.contains('collapsed') && window.innerWidth >= 992) {
                return true;
            }
        }

        // Mobile / Touch-only check (does not disable mouse hover tooltips on touchscreen laptops!)
        const isTouchScreen = this._isTouchOnlyDevice();
        const isCritical = target.hasAttribute('data-tooltip-critical') ||
                           target.getAttribute('data-tooltip-critical') === 'true' ||
                           target.hasAttribute('data-lobey-tooltip-touch') ||
                           target.classList.contains('tooltip-critical');

        // On small / touch-only screens, disable informational tooltips entirely unless marked critical
        if (isTouchScreen && !isCritical && !isTouchInteraction) {
            return true;
        }

        return false;
    }

    /**
     * Determines the optimal Popper placement based on screen position and explicit hints.
     */
    _determinePlacement(target) {
        const preferred = target.getAttribute('data-bs-placement') || target.getAttribute('data-tooltip-pos');
        if (preferred && ['top', 'bottom', 'left', 'right'].includes(preferred)) {
            return preferred;
        }

        const rect = target.getBoundingClientRect();
        const vw = window.innerWidth;
        const vh = window.innerHeight;

        // Contextual defaults based on parent components
        if (target.closest('.os-dock, #os-dock')) return 'top';
        if (target.closest('.os-sidebar, #os-sidebar')) return 'right';
        if (target.closest('.topbar, #os-topbar, .os-topbar, .navbar, .minimal-nav')) return 'bottom';

        // Viewport edge collision guards for unhinted elements
        if (rect.top < 60) return 'bottom';
        if (rect.bottom > vh - 60) return 'top';
        if (rect.left < 90) return 'right';
        if (rect.right > vw - 90) return 'left';

        // Default to top for action buttons, table cells, and controls
        return 'top';
    }

    /**
     * Builds the formatted HTML content for the tooltip inner.
     */
    _formatContent(target) {
        const text = (target.getAttribute('data-tooltip') || target.getAttribute('data-bs-title') || target.getAttribute('data-tip') || '').trim();
        if (!text) return '';

        // Check if tabular numbers should be applied (finances, grades, scores, percentages, or explicit flag)
        const isTabular = target.hasAttribute('data-tooltip-tabular') ||
            /[\$₦€£%]|(\b\d+[\.,]\d+\b)|(\b\d+\/\d+\b)|\b(marks?|pts?|score|grade|bal|fee|debt|total|max)\b/i.test(text);

        const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
        const bodyHtml = lines.map(line => {
            const escaped = escapeHtml(line);
            return isTabular ? `<span class="tabular-nums">${escaped}</span>` : escaped;
        }).join('<br>');

        const kbd = target.getAttribute('data-tooltip-kbd');
        const kbdHtml = kbd ? ` <kbd class="tooltip-kbd">${escapeHtml(kbd)}</kbd>` : '';

        return `${bodyHtml}${kbdHtml}`;
    }

    /**
     * Resolves theme and semantic variant classes.
     */
    _buildCustomClass(target) {
        const curTheme = document.documentElement.getAttribute('data-theme') || localStorage.getItem('lobey-theme') || 'default';
        const variant = target.getAttribute('data-tooltip-variant') ||
            (target.matches('.btn-danger, .text-danger, .lobey-ai-btn-icon--danger, [data-action*="delete"], [data-action*="rollback"]') ? 'danger' :
             target.matches('.btn-warning, .text-warning, .lobey-ai-btn-icon--warning') ? 'warning' :
             target.matches('.lobey-badge--success') ? 'success' :
             target.matches('.text-info, .lobey-ai-btn-icon--primary') ? 'info' : '');

        return `lobey-bs-tooltip theme-${curTheme} ${variant ? `lobey-tooltip--${variant}` : ''}`.trim();
    }

    /**
     * Handles pointer enter / mouseover with hover-intent delay.
     */
    _handlePointerEnter(e) {
        const target = this._findTarget(e.target);
        if (!target) return;

        this._upgradeTarget(target);
        if (this._shouldSkip(target)) return;

        if (target === this.activeElement || target === this.pendingElement) return;

        this._clearPending();
        this.pendingElement = target;

        // Hover intent delay: 400ms prevents chaotic strobe-light on dense broadsheet grids
        this.showTimer = setTimeout(() => {
            if (this.pendingElement === target && document.contains(target)) {
                this._instantiateAndShow(target);
            }
        }, 400);
    }

    /**
     * Handles pointer leave / mouseleave.
     */
    _handlePointerLeave(e) {
        const target = this._findTarget(e.target);
        if (!target) return;

        if (target === this.pendingElement) {
            this._clearPending();
        }

        if (target === this.activeElement) {
            // Check if cursor moved to a descendant of the target
            if (e.relatedTarget && target.contains(e.relatedTarget)) {
                return;
            }
            this.dismissActive();
        }
    }

    /**
     * Handles keyboard focusin.
     */
    _handleFocusIn(e) {
        const target = this._findTarget(e.target);
        if (!target) return;

        this._upgradeTarget(target);
        if (this._shouldSkip(target)) return;

        this._clearPending();
        this.pendingElement = target;

        // Keyboard navigation delay: 300ms for responsive tabbing without visual clutter
        this.showTimer = setTimeout(() => {
            if (this.pendingElement === target && document.contains(target)) {
                this._instantiateAndShow(target);
            }
        }, 300);
    }

    /**
     * Handles keyboard focusout.
     */
    _handleFocusOut(e) {
        const target = this._findTarget(e.target);
        if (!target) return;

        if (target === this.pendingElement) {
            this._clearPending();
        }

        if (target === this.activeElement) {
            this.dismissActive();
        }
    }

    /**
     * Handles tap interactions for mobile / touch ergonomics.
     */
    _handleClick(e) {
        const target = this._findTarget(e.target);
        const isTouchScreen = this._isTouchOnlyDevice();

        if (target) {
            this._upgradeTarget(target);
            const isCritical = target.hasAttribute('data-tooltip-critical') ||
                               target.getAttribute('data-tooltip-critical') === 'true' ||
                               target.hasAttribute('data-lobey-tooltip-touch') ||
                               target.classList.contains('tooltip-critical');

            if (isTouchScreen && isCritical) {
                if (this.activeElement === target) {
                    this.dismissActive();
                } else {
                    this.dismissActive();
                    this._instantiateAndShow(target);
                }
                return;
            }
        }

        // Tap outside dismisses active tooltip
        if (this.activeElement && (!target || target !== this.activeElement)) {
            this.dismissActive();
        }
    }

    /**
     * Lazy instantiation and display via Bootstrap 5.3 + Popper.js.
     */
    _instantiateAndShow(target) {
        if (!target || !document.contains(target)) return;

        // Cancel any pending disposal for this target before re-showing
        const pendingDispose = this.disposeTimers.get(target);
        if (pendingDispose) {
            clearTimeout(pendingDispose);
            this.disposeTimers.delete(target);
        }

        // Dismiss any existing active tooltip
        if (this.activeElement && this.activeElement !== target) {
            this.dismissActive();
        }

        const contentHtml = this._formatContent(target);
        if (!contentHtml) return;

        const placement = this._determinePlacement(target);
        const customClass = this._buildCustomClass(target);

        if (typeof window === 'undefined' || !window.bootstrap?.Tooltip) {
            return;
        }

        // Always rebuild cleanly if an existing instance had stale theme/title
        const existing = window.bootstrap.Tooltip.getInstance(target);
        if (existing) {
            try { existing.dispose(); } catch (_) {}
        }

        let instance;
        try {
            instance = new window.bootstrap.Tooltip(target, {
                title: contentHtml,
                html: true,
                placement: placement,
                fallbackPlacements: ['top', 'bottom', 'right', 'left'],
                container: 'body',
                trigger: 'manual', // Controlled explicitly for zero-lag and zero-leak lifecycle
                delay: { show: 400, hide: 50 },
                animation: true,
                customClass: customClass,
                offset: [0, 8],
                popperConfig(defaultConfig) {
                    return {
                        ...(defaultConfig && typeof defaultConfig === 'object' ? defaultConfig : {}),
                        strategy: 'fixed'
                    };
                }
            });
        } catch (err) {
            console.warn('[TooltipManager] Failed to instantiate Bootstrap Tooltip:', err);
            return;
        }

        this.activeElement = target;
        this.activeInstances.set(target, instance);

        // Attach one-time garbage collection on hidden event (scoped to this exact instance)
        const onHidden = () => {
            target.removeEventListener('hidden.bs.tooltip', onHidden);
            if (this.activeInstances.get(target) === instance) {
                try {
                    instance.dispose();
                } catch (_) {}
                this.activeInstances.delete(target);
                if (this.activeElement === target) {
                    this.activeElement = null;
                }
            }
        };

        target.addEventListener('hidden.bs.tooltip', onHidden, { once: true });

        try {
            instance.show();
        } catch (_) {}
    }

    /**
     * Clears pending hover-intent timer.
     */
    _clearPending() {
        if (this.showTimer) {
            clearTimeout(this.showTimer);
            this.showTimer = null;
        }
        this.pendingElement = null;
    }

    /**
     * Hides and triggers garbage disposal of active tooltip.
     */
    dismissActive() {
        this._clearPending();
        if (this.activeElement) {
            const target = this.activeElement;
            this.activeElement = null;
            const instance = this.activeInstances.get(target) || window.bootstrap?.Tooltip?.getInstance(target);
            if (instance) {
                try {
                    if (!document.contains(target)) {
                        try {
                            instance.dispose();
                        } catch (_) {}
                        this.activeInstances.delete(target);
                    } else {
                        instance.hide();
                        const prevTimer = this.disposeTimers.get(target);
                        if (prevTimer) clearTimeout(prevTimer);
                        const timer = setTimeout(() => {
                            this.disposeTimers.delete(target);
                            if (this.activeElement === target) return;
                            if (this.activeInstances.get(target) === instance || !this.activeInstances.has(target)) {
                                try {
                                    instance.dispose();
                                } catch (_) {}
                                if (this.activeInstances.get(target) === instance) {
                                    this.activeInstances.delete(target);
                                }
                            }
                        }, 250);
                        this.disposeTimers.set(target, timer);
                    }
                } catch (_) {}
            }
        }
    }

    /**
     * Cleans and disposes tooltips within a specific container or the entire document.
     */
    cleanAll(container = document) {
        this._clearPending();
        this.dismissActive();

        // Dispose all tracked instances in scope (or any detached trigger anywhere)
        this.activeInstances.forEach((instance, target) => {
            if (!container || container === document || !document.contains(target) || container.contains(target)) {
                const pending = this.disposeTimers.get(target);
                if (pending) {
                    clearTimeout(pending);
                    this.disposeTimers.delete(target);
                }
                try {
                    instance.dispose();
                } catch (_) {}
                this.activeInstances.delete(target);
            }
        });

        // Search container for any lingering Bootstrap tooltip instances
        if (container && container.querySelectorAll) {
            try {
                const candidates = container.querySelectorAll('[data-lobey-tooltip="true"], [data-tooltip], [data-bs-toggle="tooltip"], [data-tip]');
                candidates.forEach((el) => {
                    try {
                        if (!el || !document.contains(el)) return;
                        const inst = window.bootstrap?.Tooltip?.getInstance(el);
                        if (inst && typeof inst.dispose === 'function') {
                            inst.dispose();
                        }
                    } catch (_) {}
                });
            } catch (_) {}
        }

        // Clean any zombie .tooltip DOM elements left in body (including orphaned ones after partial re-render)
        try {
            document.querySelectorAll('.tooltip').forEach((tip) => {
                if (container === document || container === document.body) {
                    tip.remove();
                    return;
                }
                const tipId = tip.id;
                const owner = tipId ? document.querySelector(`[aria-describedby~="${CSS.escape(tipId)}"]`) : null;
                if (!owner || !document.contains(owner) || container?.contains?.(owner)) {
                    tip.remove();
                }
            });
        } catch (_) {}
    }

    /**
     * Scans and upgrades [title] attributes on newly mounted DOM subtrees.
     */
    scanAndUpgrade(root = document.body) {
        if (!root || !root.querySelectorAll) return;
        const targets = root.querySelectorAll('[title], [data-tip]');
        targets.forEach((el) => this._upgradeTarget(el));
    }
}

export const tooltipManager = new TooltipManager();

export function initTooltips() {
    tooltipManager.init();
}

export function scanTooltips(root) {
    tooltipManager.scanAndUpgrade(root);
}

export function cleanTooltips(container = document) {
    tooltipManager.cleanAll(container);
}
