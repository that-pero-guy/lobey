/**
 * ============================================================================
 * COCONUT UI — MODERN MICRO-INTERACTION & OPTICAL POLISH ENGINE
 * Zero-dependency, fluid spring physics, magnetic specular lighting,
 * tactile haptics, floating toast pills, and modern optical centering.
 * Designed to work seamlessly hand-in-hand with Lobey OS design system.
 * ============================================================================
 */

import { isReducedMotion } from './interactions.js';

let coconutInitialized = false;
let coconutObserverBound = false;

/**
 * 1. SPRING PRESS & HOVER PHYSICS
 * Provides organic spring scaling and tactile feedback to buttons, pills,
 * and clickable elements with natural damping.
 */
export function initCoconutSpringPress() {
    if (typeof document === 'undefined') return;

    // Pointerdown spring scale
    document.addEventListener('pointerdown', (e) => {
        if (isReducedMotion()) return;

        const target = e.target?.closest?.(
            '.btn, button, [role="button"], .co-btn, .co-chip, .co-badge-action, ' +
            '.os-dock-item, .os-sb-link, .wb-preset-card, .wb-seg-btn, .wb-subtab, ' +
            '.role-pill-btn, .theme-option, .dropdown-item, .btn-icon-round'
        );

        if (!target || target.disabled || target.classList.contains('disabled')) return;

        // Apply spring compression
        target.classList.add('co-spring-pressed');

        // Tactile micro-haptic for mobile touch
        if (navigator?.vibrate && e.pointerType === 'touch') {
            try { navigator.vibrate(8); } catch { /* noop */ }
        }

        const release = () => {
            target.classList.remove('co-spring-pressed');
            window.removeEventListener('pointerup', release);
            window.removeEventListener('pointercancel', release);
        };

        window.addEventListener('pointerup', release, { once: true });
        window.addEventListener('pointercancel', release, { once: true });
    }, { passive: true });
}

/**
 * 2. MAGNETIC TILT & CURSOR SPECULAR SPOTLIGHT
 * Smooth 3D tilt and specular highlight follow for cards, tiles, and hero containers.
 */
export function initCoconutMagneticCards() {
    if (typeof document === 'undefined' || isReducedMotion()) return;

    let rafId = null;
    let pendingEvent = null;

    const targetSelector = [
        '.surface-card',
        '.surface-card-interactive',
        '.co-stat-card',
        '.co-card',
        '.os-app-tile',
        '.lobey-kpi-card',
        '.stat-card',
        '.appstore-card',
        '.wb-preset-card',
        '.wb-section-card',
        '.ss-feature-card',
        '.ss-program-card',
        '.ss-principal-card',
        '.ss-spotlight-card',
        '.data-card',
        '.metric-card',
        '.co-drop-target'
    ].join(', ');

    document.addEventListener('pointermove', (e) => {
        if (e.pointerType === 'touch') return;
        pendingEvent = e;

        if (rafId) return;
        rafId = requestAnimationFrame(() => {
            rafId = null;
            if (!pendingEvent) return;

            const card = pendingEvent.target?.closest?.(targetSelector);
            if (!card) return;

            const rect = card.getBoundingClientRect();
            const x = pendingEvent.clientX - rect.left;
            const y = pendingEvent.clientY - rect.top;

            const centerX = rect.width / 2;
            const centerY = rect.height / 2;

            // Normalized coordinates (-1 to 1)
            const normX = (x - centerX) / centerX;
            const normY = (y - centerY) / centerY;

            // Subtle 3D tilt angles (max ~3.5deg for calm sophistication)
            const tiltX = -(normY * 3.5).toFixed(2);
            const tiltY = (normX * 3.5).toFixed(2);

            card.style.setProperty('--co-mx', `${x.toFixed(1)}px`);
            card.style.setProperty('--co-my', `${y.toFixed(1)}px`);
            card.style.setProperty('--co-tilt-x', `${tiltX}deg`);
            card.style.setProperty('--co-tilt-y', `${tiltY}deg`);
        });
    }, { passive: true });

    // Reset tilt on pointer leave
    document.addEventListener('pointerout', (e) => {
        const card = e.target?.closest?.(targetSelector);
        if (!card) return;
        if (!e.relatedTarget || !card.contains(e.relatedTarget)) {
            card.style.removeProperty('--co-tilt-x');
            card.style.removeProperty('--co-tilt-y');
        }
    }, { passive: true });
}

/**
 * 3. ELASTIC FORM CONTROLS & FLOATING LABELS
 * Handles floating label field behavior, elastic checkboxes, and character counters.
 */
export function initCoconutFormControls() {
    if (typeof document === 'undefined') return;

    // Interactive character counters
    document.addEventListener('input', (e) => {
        const input = e.target;
        if (!input) return;

        // Character counter
        const counterTarget = input.dataset.coCounter;
        if (counterTarget) {
            const counterEl = document.querySelector(counterTarget);
            if (counterEl) {
                const max = parseInt(input.getAttribute('maxlength') || '0', 10);
                const current = input.value.length;
                counterEl.textContent = max > 0 ? `${current} / ${max}` : `${current}`;
                if (max > 0) {
                    counterEl.classList.toggle('is-near-limit', current >= max * 0.85 && current < max);
                    counterEl.classList.toggle('is-at-limit', current >= max);
                }
            }
        }
    }, { passive: true });

    // Smooth focus ripple outline on text inputs
    document.addEventListener('focusin', (e) => {
        const input = e.target;
        if (input?.matches?.('.co-input, .form-control, .lobey-input, .form-select')) {
            const field = input.closest('.co-field');
            if (field) field.classList.add('is-focused');
        }
    });

    document.addEventListener('focusout', (e) => {
        const input = e.target;
        if (input?.matches?.('.co-input, .form-control, .lobey-input, .form-select')) {
            const field = input.closest('.co-field');
            if (field) field.classList.remove('is-focused');
        }
    });
}

/**
 * 4. COCONUT SPRING DISCLOSURE / ACCORDION
 * Smooth expansion and collapse with grid template rows interpolation.
 */
export function initCoconutDisclosures() {
    if (typeof document === 'undefined') return;

    document.addEventListener('click', (e) => {
        const trigger = e.target?.closest?.('.co-disclosure-trigger, [data-co-toggle="disclosure"]');
        if (!trigger) return;

        const disclosure = trigger.closest('.co-disclosure') || document.querySelector(trigger.dataset.coTarget);
        if (!disclosure) return;

        const isOpen = disclosure.classList.contains('is-open');
        disclosure.classList.toggle('is-open', !isOpen);
        trigger.setAttribute('aria-expanded', !isOpen ? 'true' : 'false');

        // Tactile tap
        if (navigator?.vibrate) {
            try { navigator.vibrate(6); } catch { /* noop */ }
        }
    });
}

/**
 * 5. COCONUT SCROLL REVEALS & STAGGER OBSERVER
 * Smooth viewport entrance for elements marked with [data-co-reveal] or .co-reveal.
 */
export function observeCoconutReveals(root = document) {
    if (typeof document === 'undefined') return;
    const items = Array.from(root.querySelectorAll('[data-co-reveal], .co-reveal'));
    if (items.length === 0) return;

    if (isReducedMotion() || typeof IntersectionObserver === 'undefined') {
        items.forEach((el) => el.classList.add('is-visible'));
        return;
    }

    const winH = window.innerHeight || 800;
    items.forEach((el) => {
        const rect = el.getBoundingClientRect();
        if (rect.top < winH + 80 && rect.bottom > -80) {
            el.classList.add('is-visible');
        }
    });

    const pending = items.filter((el) => !el.classList.contains('is-visible'));
    if (pending.length === 0) return;

    const observer = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
            if (entry.isIntersecting || entry.intersectionRatio > 0) {
                entry.target.classList.add('is-visible');
                observer.unobserve(entry.target);
            }
        });
    }, { threshold: 0.08, rootMargin: '80px 0px 80px 0px' });

    pending.forEach((el) => observer.observe(el));
}

/**
 * 6. CELEBRATORY COCONUT PARTICLE BURST
 * Enhanced colorful micro-spark burst with gravity and velocity arcs.
 */
export function triggerCoconutBurst(originEl, { particleCount = 20, colors = null } = {}) {
    if (!originEl || isReducedMotion()) return;

    const rect = originEl.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;

    const palette = colors || [
        '#58B884', '#8FA8D6', '#D8A24A', '#F3F2EE',
        '#DF6C6C', '#FFFFFF', '#63E2B7', '#70C0E8'
    ];

    const container = document.createElement('div');
    container.className = 'co-particle-burst';
    container.setAttribute('aria-hidden', 'true');
    document.body.appendChild(container);

    for (let i = 0; i < particleCount; i++) {
        const particle = document.createElement('span');
        particle.className = 'co-particle';

        const angle = (Math.PI * 2 * i) / particleCount + (Math.random() - 0.5) * 0.45;
        const velocity = 35 + Math.random() * 65;
        const dx = Math.cos(angle) * velocity;
        const dy = Math.sin(angle) * velocity - 22; // upward bias

        particle.style.left = `${centerX}px`;
        particle.style.top = `${centerY}px`;
        particle.style.backgroundColor = palette[i % palette.length];
        particle.style.setProperty('--co-p-dx', `${dx.toFixed(1)}px`);
        particle.style.setProperty('--co-p-dy', `${dy.toFixed(1)}px`);
        particle.style.animationDelay = `${(Math.random() * 35).toFixed(0)}ms`;

        container.appendChild(particle);
    }

    if (navigator?.vibrate) {
        try { navigator.vibrate([16, 32, 16]); } catch { /* noop */ }
    }

    setTimeout(() => container.remove(), 800);
}

/**
 * 7. COCONUT EPHEMERAL TOAST NOTIFICATION
 * Displays modern floating glassmorphic pill toasts centered at the bottom of the viewport.
 */
export function showCoconutToast(message, { type = 'neutral', duration = 3200, icon = null } = {}) {
    if (typeof document === 'undefined') return;

    let region = document.querySelector('.co-toast-region');
    if (!region) {
        region = document.createElement('div');
        region.className = 'co-toast-region';
        region.setAttribute('role', 'region');
        region.setAttribute('aria-label', 'Alert notifications');
        region.setAttribute('aria-live', 'polite');
        document.body.appendChild(region);
    }

    const toast = document.createElement('div');
    toast.className = `co-toast co-toast-${type}`;

    let iconHtml = '';
    if (icon) {
        iconHtml = `<span class="co-toast-icon">${icon}</span>`;
    } else {
        const defaultIcons = {
            success: '<i class="fa-solid fa-check" aria-hidden="true"></i>',
            warning: '<i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i>',
            danger: '<i class="fa-solid fa-circle-xmark" aria-hidden="true"></i>',
            sync: '<i class="fa-solid fa-rotate" aria-hidden="true"></i>',
            neutral: '<i class="fa-solid fa-circle-info" aria-hidden="true"></i>'
        };
        iconHtml = `<span class="co-toast-icon">${defaultIcons[type] || defaultIcons.neutral}</span>`;
    }

    toast.innerHTML = `${iconHtml}<span>${message}</span>`;
    region.appendChild(toast);

    if (navigator?.vibrate && (type === 'success' || type === 'danger')) {
        try { navigator.vibrate(10); } catch { /* noop */ }
    }

    const dismiss = () => {
        if (toast.classList.contains('is-exiting')) return;
        toast.classList.add('is-exiting');
        setTimeout(() => toast.remove(), 200);
    };

    const timer = setTimeout(dismiss, duration);
    toast.addEventListener('click', () => {
        clearTimeout(timer);
        dismiss();
    });

    return { dismiss };
}

/**
 * 8. OPTICAL CENTERING & ALIGNMENT ENHANCER
 * Scans the active DOM view for icon + text pairings and centered components,
 * ensuring baseline alignment, zero-jitter centering, and proper typography ragging.
 */
export function enhanceOpticalCentering(root = document) {
    if (typeof document === 'undefined') return;

    // Center icon-text alignment on buttons and links
    const iconButtons = root.querySelectorAll('.btn, button, .nav-link, .os-sb-link, .co-btn');
    iconButtons.forEach((btn) => {
        const icon = btn.querySelector('i, svg');
        if (icon && !btn.classList.contains('co-icon-aligned')) {
            btn.classList.add('co-icon-aligned');
        }
    });

    // Optical centering for empty states
    const emptyStates = root.querySelectorAll('.empty-state, .lobey-empty-state, .co-empty');
    emptyStates.forEach((box) => {
        if (!box.classList.contains('co-center-col')) {
            box.classList.add('co-center-col');
        }
    });

    // Ensure modals have proper centered dialog class if flagged
    const modals = root.querySelectorAll('.modal-dialog');
    modals.forEach((modal) => {
        if (!modal.classList.contains('modal-dialog-centered') && !modal.dataset.noCenter) {
            modal.classList.add('modal-dialog-centered');
        }
    });
}

/**
 * 9. DYNAMIC MUTATION OBSERVER
 * Automatically attaches Coconut microinteractions and optical centering
 * as views and components are dynamically rendered in the single-page application.
 */
export function observeCoconutDynamicContent() {
    if (coconutObserverBound || typeof MutationObserver === 'undefined') return;
    coconutObserverBound = true;

    let debounceTimer = null;

    const observer = new MutationObserver(() => {
        clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => {
            observeCoconutReveals(document);
            enhanceOpticalCentering(document);
        }, 90);
    });

    observer.observe(document.body, { childList: true, subtree: true });
}

/**
 * 10. GLOBAL COCONUT UI MASTER INITIALIZER
 * Initializes all Coconut UI microinteractions and optical centering.
 */
export function initCoconutUI() {
    if (coconutInitialized) return;
    coconutInitialized = true;

    initCoconutSpringPress();
    initCoconutMagneticCards();
    initCoconutFormControls();
    initCoconutDisclosures();
    observeCoconutReveals(document);
    enhanceOpticalCentering(document);
    observeCoconutDynamicContent();

    // Universal celebratory click listener
    document.addEventListener('click', (e) => {
        const target = e.target?.closest?.('[data-co-celebrate="true"], .btn-celebrate, [data-celebrate="true"]');
        if (target) {
            triggerCoconutBurst(target);
        }
    });
}
