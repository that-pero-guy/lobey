/**
 * ============================================================================
 * LOBEY OS - SHADCN ASANSHAY UI COMPONENTS
 * Zero-dependency modern reactive primitives: Morphing text, motion blur,
 * balanced wrap, glass window badges, hold-to-confirm buttons, number scrubbers,
 * reveals, AI reasoning blocks, tool call cards, chat inputs, and command prompts.
 * ============================================================================
 */

import { escapeHtml } from './components.js';
import { renderIcon } from './icons.js';

export function ensureAsanshaySvgFilters() {
    if (typeof document === 'undefined') return;
    if (document.getElementById('asanshay-svg-filters')) return;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.id = 'asanshay-svg-filters';
    svg.style.position = 'absolute';
    svg.style.width = '0';
    svg.style.height = '0';
    svg.style.pointerEvents = 'none';
    svg.innerHTML = `
        <defs>
            <filter id="asanshay-threshold">
                <feColorMatrix type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 255 -140" />
            </filter>
        </defs>
    `;
    document.body.appendChild(svg);
}

// 1. MORPHING TEXT
export function renderMorphingText(texts = [], { id = '', intervalMs = 3000, morphTimeMs = 650, className = '' } = {}) {
    const list = Array.isArray(texts) && texts.length ? texts : [''];
    const encoded = escapeHtml(JSON.stringify(list));
    const word1 = escapeHtml(list[0] || '');
    const word2 = escapeHtml(list[1] || list[0] || '');
    const idAttr = id ? ` id="${escapeHtml(id)}"` : '';
    return `<span${idAttr} class="asanshay-morphing-text-wrap ${escapeHtml(className)}" data-asanshay-morph data-texts="${encoded}" data-interval="${Number(intervalMs)}" data-morph-time="${Number(morphTimeMs)}">
        <span class="asanshay-morph-stage">
            <span class="asanshay-morph-word asanshay-morph-word--1">${word1}</span>
            <span class="asanshay-morph-word asanshay-morph-word--2">${word2}</span>
        </span>
    </span>`;
}

// 2. MORPHING TEXT IN STRING (Inline bracket parser)
export function renderMorphingTextInString(text, opts = {}) {
    if (!text) return '';
    const raw = String(text);
    const bracketRegex = /\[(.*?)\]/g;
    let match;
    let lastIndex = 0;
    let result = '';
    let found = false;

    while ((match = bracketRegex.exec(raw)) !== null) {
        found = true;
        const before = raw.slice(lastIndex, match.index);
        result += escapeHtml(before);
        const inner = match[1];
        if (inner.includes('|')) {
            const words = inner.split('|').map((w) => w.trim()).filter(Boolean);
            result += renderMorphingText(words, { ...opts, className: 'asanshay-morph-inline' });
        } else {
            result += escapeHtml(inner);
        }
        lastIndex = bracketRegex.lastIndex;
    }

    if (!found) {
        return escapeHtml(raw);
    }

    result += escapeHtml(raw.slice(lastIndex));
    return result;
}

export function bindMorphingText(containerEl) {
    if (!containerEl) return () => {};
    const reduced = typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
    const morphs = containerEl.querySelectorAll?.('[data-asanshay-morph]') || [];
    const timers = [];

    morphs.forEach((el) => {
        if (el.dataset.morphBound) return;
        try {
            const texts = JSON.parse(el.dataset.texts || '[]');
            const w1 = el.querySelector('.asanshay-morph-word--1');
            const w2 = el.querySelector('.asanshay-morph-word--2');
            if (!w1 || !w2) return;

            w1.style.opacity = '1';
            w2.style.opacity = '0';
            if (texts.length <= 1 || reduced) return;

            el.dataset.morphBound = '1';
            const interval = Number(el.dataset.interval) || 3000;
            const morphTime = Number(el.dataset.morphTime) || 650;
            let curIdx = 0;
            let swapTimeout = null;

            const timer = setInterval(() => {
                if (!el.isConnected) {
                    clearInterval(timer);
                    if (swapTimeout) clearTimeout(swapTimeout);
                    return;
                }
                const nextIdx = (curIdx + 1) % texts.length;
                const stage = el.querySelector('.asanshay-morph-stage') || el;
                w2.textContent = texts[nextIdx];
                stage.classList.add('is-morphing');
                w1.style.opacity = '0';
                w2.style.opacity = '1';
                if (swapTimeout) clearTimeout(swapTimeout);
                swapTimeout = setTimeout(() => {
                    if (!el.isConnected) return;
                    w1.textContent = texts[nextIdx];
                    w1.style.opacity = '1';
                    w2.style.opacity = '0';
                    stage.classList.remove('is-morphing');
                    curIdx = nextIdx;
                }, morphTime);
            }, interval);
            timers.push(() => {
                clearInterval(timer);
                if (swapTimeout) clearTimeout(swapTimeout);
                delete el.dataset.morphBound;
            });
        } catch {}
    });

    return () => timers.forEach((fn) => fn());
}

// 3. MOTION BLUR TEXT
export function renderMotionBlurText(text, { staggerMs = 40, className = '' } = {}) {
    const words = String(text || '').trim().split(/\s+/).filter(Boolean);
    return `<span class="asanshay-motion-blur-wrap ${escapeHtml(className)}">${words.map((w, idx) => `<span class="asanshay-motion-token" style="animation-delay: ${idx * staggerMs}ms;">${escapeHtml(w)}</span>`).join(' ')}</span>`;
}

export function updateMotionBlurText(el, nextText) {
    if (!el) return;
    el.innerHTML = renderMotionBlurText(nextText);
}

// 4. TEXT WRAP UTILITIES
export function renderTextWrap(text, { mode = 'balance', tag = 'span', className = '' } = {}) {
    const safeTag = ['span', 'p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'small'].includes(tag) ? tag : 'span';
    const safeMode = ['balance', 'pretty', 'fluid'].includes(mode) ? mode : 'balance';
    const cls = `asanshay-text-${safeMode}`;
    return `<${safeTag} class="${cls} ${escapeHtml(className)}">${escapeHtml(text || '')}</${safeTag}>`;
}

// 5. WINDOW BADGE
export function renderWindowBadge({ label = '', dots = true, pip = false, status = 'live', variant = 'glass', className = '' } = {}) {
    const dotHtml = dots ? `
        <span class="asanshay-window-badge-dots" aria-hidden="true">
            <span class="asanshay-dot asanshay-dot--red"></span>
            <span class="asanshay-dot asanshay-dot--yellow"></span>
            <span class="asanshay-dot asanshay-dot--green"></span>
        </span>
    ` : '';
    const pipHtml = pip ? `<span class="asanshay-window-badge-pip is-${escapeHtml(status)}" aria-hidden="true"></span>` : '';
    const variantCls = `asanshay-window-badge--${escapeHtml(variant)}`;
    const statusCls = pip ? `asanshay-window-badge--${escapeHtml(status)}` : '';
    return `<span class="asanshay-window-badge ${variantCls} ${statusCls} ${escapeHtml(className)}">
        ${dotHtml}
        ${pipHtml}
        <span class="asanshay-window-badge-label">${escapeHtml(label)}</span>
    </span>`;
}

// 6. LONG PRESS BUTTON & HOLD-TO-DELETE
export function renderLongPressButton({ id = '', label = 'Confirm', icon = '', durationMs = 1200, variant = 'primary', className = '' } = {}) {
    const variantCls = `asanshay-long-press--${escapeHtml(variant)}`;
    return `<button type="button" class="asanshay-long-press ${variantCls} ${escapeHtml(className)}" id="${escapeHtml(id)}" data-asanshay-longpress data-duration="${Number(durationMs)}">
        <span class="asanshay-long-press-fill" aria-hidden="true"></span>
        <span class="asanshay-long-press-content d-inline-flex align-items-center gap-2">
            ${icon ? `<span class="asanshay-long-press-icon">${renderIcon(icon, { size: 14 })}</span>` : ''}
            <span class="asanshay-long-press-label">${escapeHtml(label)}</span>
            <span class="asanshay-long-press-timer small text-muted-ink" aria-hidden="true">Hold</span>
        </span>
    </button>`;
}

export function renderHoldToDeleteButton({ id = '', label = 'Hold to Delete', icon = 'trash', durationMs = 1500, variant = 'danger', className = '' } = {}) {
    return renderLongPressButton({
        id,
        label,
        icon,
        durationMs,
        variant,
        className: `lobey-hold-to-delete ${className}`.trim()
    });
}

export function bindLongPressButton(btnEl, onComplete, { resetAfterMs = 1400 } = {}) {
    if (!btnEl) return () => {};
    let pressTimer = null;
    let tickerInterval = null;
    let resetTimer = null;
    let isCompleted = false;
    let isHolding = false;
    const duration = Number(btnEl.dataset.duration) || 1200;
    const fillEl = btnEl.querySelector('.asanshay-long-press-fill');
    const timerEl = btnEl.querySelector('.asanshay-long-press-timer');
    const originalTimerText = timerEl ? timerEl.textContent : 'Hold';

    const clearTimers = () => {
        if (pressTimer) {
            clearTimeout(pressTimer);
            pressTimer = null;
        }
        if (tickerInterval) {
            clearInterval(tickerInterval);
            tickerInterval = null;
        }
    };

    const resetVisual = () => {
        isCompleted = false;
        isHolding = false;
        btnEl.classList.remove('is-pressing', 'is-completed', 'is-triggered');
        btnEl.removeAttribute('aria-pressed');
        if (fillEl) {
            fillEl.style.transition = 'transform 0.18s ease-out';
            fillEl.style.transform = 'scaleX(0)';
        }
        if (timerEl) {
            timerEl.textContent = originalTimerText;
        }
    };

    const start = (e) => {
        if (btnEl.disabled || btnEl.classList.contains('disabled') || isCompleted || isHolding) return;
        if (e && (e.type === 'pointerdown' || e.type === 'mousedown') && e.button !== 0) return;

        isHolding = true;
        btnEl.classList.add('is-pressing');
        btnEl.setAttribute('aria-pressed', 'true');

        // Tactile micro-haptic for touch/mobile
        if (navigator?.vibrate) {
            try { navigator.vibrate(12); } catch { /* noop */ }
        }

        // Single-axis GPU transform scaleX (avoids quadratic width * scaleX compounding)
        if (fillEl) {
            fillEl.style.transformOrigin = 'left center';
            fillEl.style.width = '100%';
            fillEl.style.transition = `transform ${duration}ms linear`;
            fillEl.style.transform = 'scaleX(1)';
        }

        const startTime = Date.now();
        tickerInterval = setInterval(() => {
            if (!isHolding || isCompleted) return;
            const elapsed = Date.now() - startTime;
            const remaining = Math.max(0, (duration - elapsed) / 1000);
            if (timerEl) {
                timerEl.textContent = `${remaining.toFixed(1)}s`;
            }
        }, 50);

        pressTimer = setTimeout(() => {
            clearTimers();
            isHolding = false;
            isCompleted = true;
            btnEl.classList.remove('is-pressing');
            btnEl.classList.add('is-completed', 'is-triggered');
            if (timerEl) timerEl.textContent = 'Done!';

            if (navigator?.vibrate) {
                try { navigator.vibrate([15, 40, 20]); } catch { /* noop */ }
            }

            if (typeof onComplete === 'function') {
                onComplete(btnEl);
            }

            // Allow non-destructive repeatable long-press actions to reset cleanly if still mounted
            if (resetAfterMs > 0 && !btnEl.classList.contains('lobey-hold-to-delete')) {
                resetTimer = setTimeout(() => {
                    if (btnEl.isConnected) resetVisual();
                }, resetAfterMs);
            }
        }, duration);
    };

    const cancel = () => {
        if (!isHolding || isCompleted) return;
        isHolding = false;
        clearTimers();
        btnEl.classList.remove('is-pressing');
        btnEl.removeAttribute('aria-pressed');

        if (fillEl) {
            fillEl.style.transition = 'transform 0.18s ease-out';
            fillEl.style.transform = 'scaleX(0)';
        }
        if (timerEl) {
            timerEl.textContent = originalTimerText;
        }
    };

    const onKeyDown = (e) => {
        if (e.key === ' ' || e.key === 'Enter') {
            e.preventDefault();
            if (!e.repeat && !isHolding) {
                start(e);
            }
        } else if (e.key === 'Escape' && isHolding) {
            e.stopPropagation();
            cancel();
        }
    };

    const onKeyUp = (e) => {
        if ((e.key === ' ' || e.key === 'Enter') && isHolding) {
            e.preventDefault();
            cancel();
        }
    };

    const onContextMenu = (e) => {
        if (btnEl.classList.contains('is-pressing')) e.preventDefault();
    };

    // Pointer events (modern unified mouse/touch)
    if (typeof window !== 'undefined' && window.PointerEvent) {
        btnEl.addEventListener('pointerdown', start);
        btnEl.addEventListener('pointerup', cancel);
        btnEl.addEventListener('pointercancel', cancel);
        btnEl.addEventListener('pointerleave', cancel);
    } else {
        btnEl.addEventListener('mousedown', start);
        btnEl.addEventListener('touchstart', start, { passive: true });
        btnEl.addEventListener('mouseup', cancel);
        btnEl.addEventListener('mouseleave', cancel);
        btnEl.addEventListener('touchend', cancel);
        btnEl.addEventListener('touchcancel', cancel);
    }

    btnEl.addEventListener('keydown', onKeyDown);
    btnEl.addEventListener('keyup', onKeyUp);
    btnEl.addEventListener('contextmenu', onContextMenu);
    const onBlurCheck = () => {
        if (isHolding || !btnEl.isConnected) {
            cancel();
        }
    };
    if (typeof window !== 'undefined') {
        window.addEventListener('blur', onBlurCheck);
    }

    return () => {
        cancel();
        if (resetTimer) clearTimeout(resetTimer);
        if (typeof window !== 'undefined') {
            window.removeEventListener('blur', onBlurCheck);
        }
        if (typeof window !== 'undefined' && window.PointerEvent) {
            btnEl.removeEventListener('pointerdown', start);
            btnEl.removeEventListener('pointerup', cancel);
            btnEl.removeEventListener('pointercancel', cancel);
            btnEl.removeEventListener('pointerleave', cancel);
        } else {
            btnEl.removeEventListener('mousedown', start);
            btnEl.removeEventListener('touchstart', start);
            btnEl.removeEventListener('mouseup', cancel);
            btnEl.removeEventListener('mouseleave', cancel);
            btnEl.removeEventListener('touchend', cancel);
            btnEl.removeEventListener('touchcancel', cancel);
        }
        btnEl.removeEventListener('keydown', onKeyDown);
        btnEl.removeEventListener('keyup', onKeyUp);
        btnEl.removeEventListener('contextmenu', onContextMenu);
        if (typeof window !== 'undefined') {
            window.removeEventListener('blur', cancel);
        }
    };
}

export function bindHoldToDelete(btnEl, onComplete) {
    return bindLongPressButton(btnEl, onComplete, { resetAfterMs: 0 });
}

// 7. NUMBER INPUT & DRAG SCRUBBER
export function renderNumberInput({ id = '', label = '', value = 0, min = 0, max = 100, step = 1, unit = '', className = '' } = {}) {
    return `<div class="asanshay-number-input asanshay-number-scrubber ${escapeHtml(className)}" id="${escapeHtml(id)}" data-asanshay-number data-min="${min}" data-max="${max}" data-step="${step}">
        ${label ? `<span class="asanshay-number-label small text-muted-ink">${escapeHtml(label)}</span>` : ''}
        <div class="asanshay-number-controls d-inline-flex align-items-center">
            <button type="button" class="asanshay-number-btn" data-step-down aria-label="Decrease value">-</button>
            <div class="asanshay-number-display" role="spinbutton" aria-valuenow="${value}" aria-valuemin="${min}" aria-valuemax="${max}" tabindex="0">
                <span class="asanshay-number-val">${value}</span>
                ${unit ? `<span class="asanshay-number-unit">${escapeHtml(unit)}</span>` : ''}
            </div>
            <button type="button" class="asanshay-number-btn" data-step-up aria-label="Increase value">+</button>
        </div>
    </div>`;
}

export function bindNumberInput(containerEl, onChange) {
    if (!containerEl || containerEl.dataset.numberBound) return () => {};
    containerEl.dataset.numberBound = '1';
    const valEl = containerEl.querySelector('.asanshay-number-val');
    const spinEl = containerEl.querySelector('[role="spinbutton"]');
    const min = Number(containerEl.dataset.min ?? 0);
    const max = Number(containerEl.dataset.max ?? 100);
    const step = Number(containerEl.dataset.step ?? 1) || 1;

    const normalize = (v) => {
        const clamped = Math.max(min, Math.min(max, v));
        return Math.round(clamped * 1e6) / 1e6;
    };

    const getVal = () => Number(valEl?.textContent || 0);

    const update = (newVal) => {
        const clamped = normalize(newVal);
        if (valEl) valEl.textContent = String(clamped);
        if (spinEl) spinEl.setAttribute('aria-valuenow', String(clamped));
        if (typeof onChange === 'function') onChange(clamped);
    };

    const downBtn = containerEl.querySelector('[data-step-down]');
    const upBtn = containerEl.querySelector('[data-step-up]');

    const onDown = () => update(getVal() - step);
    const onUp = () => update(getVal() + step);

    const onSpinKeyDown = (e) => {
        if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
            e.preventDefault();
            update(getVal() + (e.shiftKey ? step * 10 : step));
        } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
            e.preventDefault();
            update(getVal() - (e.shiftKey ? step * 10 : step));
        } else if (e.key === 'PageUp') {
            e.preventDefault();
            update(getVal() + step * 10);
        } else if (e.key === 'PageDown') {
            e.preventDefault();
            update(getVal() - step * 10);
        } else if (e.key === 'Home') {
            e.preventDefault();
            update(min);
        } else if (e.key === 'End') {
            e.preventDefault();
            update(max);
        }
    };

    // Horizontal pointer drag scrubbing on spinbutton readout
    let scrubbing = false;
    let startX = 0;
    let startVal = 0;
    const onScrubDown = (e) => {
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        scrubbing = true;
        startX = e.clientX;
        startVal = getVal();
        spinEl?.classList.add('is-scrubbing');
        try { spinEl?.setPointerCapture?.(e.pointerId); } catch {}
    };
    const onScrubMove = (e) => {
        if (!scrubbing) return;
        const deltaSteps = Math.round((e.clientX - startX) / 8);
        update(startVal + deltaSteps * step);
    };
    const onScrubUp = (e) => {
        if (!scrubbing) return;
        scrubbing = false;
        spinEl?.classList.remove('is-scrubbing');
        try { spinEl?.releasePointerCapture?.(e.pointerId); } catch {}
    };

    downBtn?.addEventListener('click', onDown);
    upBtn?.addEventListener('click', onUp);
    spinEl?.addEventListener('keydown', onSpinKeyDown);
    spinEl?.addEventListener('pointerdown', onScrubDown);
    spinEl?.addEventListener('pointermove', onScrubMove);
    spinEl?.addEventListener('pointerup', onScrubUp);
    spinEl?.addEventListener('pointercancel', onScrubUp);

    return () => {
        delete containerEl.dataset.numberBound;
        downBtn?.removeEventListener('click', onDown);
        upBtn?.removeEventListener('click', onUp);
        spinEl?.removeEventListener('keydown', onSpinKeyDown);
        spinEl?.removeEventListener('pointerdown', onScrubDown);
        spinEl?.removeEventListener('pointermove', onScrubMove);
        spinEl?.removeEventListener('pointerup', onScrubUp);
        spinEl?.removeEventListener('pointercancel', onScrubUp);
    };
}

// 8. REVEAL WRAPPER
export function renderReveal(contentHtml, { delayMs = 100, direction = 'up', className = '' } = {}) {
    return `<div class="asanshay-reveal asanshay-reveal--${escapeHtml(direction)} ${escapeHtml(className)}" data-asanshay-reveal data-reveal-delay="${Number(delayMs)}">${contentHtml}</div>`;
}

export function bindReveal(containerEl) {
    if (!containerEl || typeof IntersectionObserver === 'undefined') return () => {};
    const elements = containerEl.querySelectorAll?.('[data-asanshay-reveal]') || [];
    const observer = new IntersectionObserver((entries) => {
        entries.forEach((e) => {
            if (e.isIntersecting) {
                const el = e.target;
                const delay = Number(el.dataset.revealDelay) || 0;
                setTimeout(() => {
                    el.classList.add('is-revealed', 'is-in-view');
                }, delay);
                observer.unobserve(el);
            }
        });
    }, { threshold: 0.12 });

    elements.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
}

// 9. AI REASONING BLOCK
export function renderReasoningBlock({ id = '', durationSec = 1.5, summary = 'Reasoning', steps = [], open = false, className = '' } = {}) {
    const idAttr = id ? ` id="${escapeHtml(id)}"` : '';
    const stateCls = open ? 'is-open' : '';
    const safeSteps = Array.isArray(steps) ? steps.filter(Boolean) : [];
    return `<div${idAttr} class="asanshay-reasoning ${stateCls} ${escapeHtml(className)}" data-asanshay-reasoning>
        <button type="button" class="asanshay-reasoning-header asanshay-reasoning-head d-flex align-items-center justify-content-between p-3 w-100 border-0 bg-transparent text-start" aria-expanded="${open ? 'true' : 'false'}">
            <span class="d-flex align-items-center gap-2 small fw-semibold text-white">
                <span class="asanshay-reasoning-icon">${renderIcon('sparkles', { size: 14 })}</span>
                <span class="asanshay-reasoning-summary">${escapeHtml(summary)}</span>
            </span>
            <span class="d-inline-flex align-items-center gap-2">
                <span class="asanshay-reasoning-timer">${escapeHtml(String(durationSec))}s</span>
                <span class="asanshay-reasoning-chevron" aria-hidden="true">${renderIcon('chevron-down', { size: 13 })}</span>
            </span>
        </button>
        <div class="asanshay-reasoning-body">
            <div class="asanshay-reasoning-inner px-3 pb-3">
                <ul class="list-unstyled mb-0 d-flex flex-column gap-1 small text-muted-ink">
                    ${safeSteps.map((s) => `
                        <li class="d-flex align-items-center gap-2">
                            <span class="text-success">${renderIcon('check', { size: 12 })}</span>
                            <span>${escapeHtml(s.label || s)}</span>
                        </li>
                    `).join('')}
                </ul>
            </div>
        </div>
    </div>`;
}

export function bindReasoningBlock(containerEl) {
    if (!containerEl) return () => {};
    const blocks = containerEl.querySelectorAll?.('[data-asanshay-reasoning]') || [];
    const cleanups = [];
    blocks.forEach((b) => {
        if (b.dataset.reasoningBound) return;
        b.dataset.reasoningBound = '1';
        const header = b.querySelector('.asanshay-reasoning-header, .asanshay-reasoning-head');
        if (!header) return;
        const toggle = () => {
            const nextOpen = !b.classList.contains('is-open');
            b.classList.toggle('is-open', nextOpen);
            b.classList.toggle('is-collapsed', !nextOpen);
            header.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
        };
        const onKey = (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                toggle();
            }
        };
        header.addEventListener('click', toggle);
        header.addEventListener('keydown', onKey);
        cleanups.push(() => {
            delete b.dataset.reasoningBound;
            header.removeEventListener('click', toggle);
            header.removeEventListener('keydown', onKey);
        });
    });
    return () => cleanups.forEach((fn) => fn());
}

// 10. AI TOOL CALL CARD
export function renderToolCallCard({ toolName = '', status = 'running', inputJson = {}, outputJson = null, className = '' } = {}) {
    const inpStr = escapeHtml(JSON.stringify(inputJson, null, 2));
    const outStr = outputJson ? escapeHtml(JSON.stringify(outputJson, null, 2)) : '';
    return `<div class="asanshay-tool-call ${escapeHtml(className)}">
        <div class="d-flex align-items-center justify-content-between mb-2">
            <span class="font-mono-subtle small fw-semibold text-white">${escapeHtml(toolName)}</span>
            <span class="badge bg-secondary bg-opacity-25 text-white small">${escapeHtml(status)}</span>
        </div>
        <div class="asanshay-tool-input mb-2">
            <span class="text-subtle-ink small d-block mb-1">Input Arguments:</span>
            <pre class="asanshay-tool-pre surface-inset p-2 rounded small font-mono-subtle text-muted-ink mb-0">${inpStr}</pre>
        </div>
        ${outputJson ? `
            <div class="asanshay-tool-output">
                <span class="text-subtle-ink small d-block mb-1">Result:</span>
                <pre class="asanshay-tool-pre surface-inset p-2 rounded small font-mono-subtle text-success mb-0">${outStr}</pre>
            </div>
        ` : ''}
    </div>`;
}

// 11. CHAT INPUT & COMMAND PROMPT
export function renderChatInput({ id = 'chat-input', placeholder = 'Type a message...', className = '' } = {}) {
    return `<div class="asanshay-chat-input-shell ${escapeHtml(className)}" id="${escapeHtml(id)}">
        <textarea class="asanshay-chat-textarea" placeholder="${escapeHtml(placeholder)}" rows="1"></textarea>
        <div class="asanshay-chat-actions d-flex align-items-center justify-content-between p-2">
            <div class="d-flex gap-1">
                <button type="button" class="btn btn-ghost-minimal btn-sm p-1" data-action="attach" aria-label="Attach file">${renderIcon('paperclip', { size: 14 })}</button>
            </div>
            <button type="button" class="btn btn-primary-minimal btn-sm px-3" data-action="send" aria-label="Send message">${renderIcon('arrow-up', { size: 14 })}</button>
        </div>
    </div>`;
}

export function bindChatInput(containerEl, onSend) {
    if (!containerEl || containerEl.dataset.chatBound) return () => {};
    containerEl.dataset.chatBound = '1';
    const sendBtn = containerEl.querySelector('[data-action="send"]');
    const textarea = containerEl.querySelector('textarea');
    const autoResize = () => {
        if (!textarea) return;
        textarea.style.height = 'auto';
        textarea.style.height = `${Math.min(180, textarea.scrollHeight)}px`;
    };
    const send = () => {
        const val = textarea?.value?.trim() || '';
        if (val && typeof onSend === 'function') {
            onSend(val);
            if (textarea) {
                textarea.value = '';
                textarea.style.height = 'auto';
            }
        }
    };
    const onKeyDown = (e) => {
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
            e.preventDefault();
            send();
        }
    };
    sendBtn?.addEventListener('click', send);
    textarea?.addEventListener('keydown', onKeyDown);
    textarea?.addEventListener('input', autoResize);
    return () => {
        delete containerEl.dataset.chatBound;
        sendBtn?.removeEventListener('click', send);
        textarea?.removeEventListener('keydown', onKeyDown);
        textarea?.removeEventListener('input', autoResize);
    };
}

export function renderCommandPrompt({ id = 'cmd-bar', placeholder = 'Type a command or search...', shortcut = '\u2318K', className = '' } = {}) {
    const cls = className ? `asanshay-command-bar ${escapeHtml(className)}` : 'asanshay-command-bar';
    return `<button type="button" class="${cls}" id="${escapeHtml(id)}">
        <span class="d-flex align-items-center gap-2">
            ${renderIcon('search', { size: 14 })}
            <span class="asanshay-command-placeholder text-muted-ink">${escapeHtml(placeholder)}</span>
        </span>
        <kbd class="asanshay-kbd">${escapeHtml(shortcut)}</kbd>
    </button>`;
}

let activeShowcaseClose = null;

export function openAsanshayShowcaseModal() {
    if (typeof document === 'undefined') return;
    if (typeof activeShowcaseClose === 'function') {
        activeShowcaseClose();
        return;
    }
    const existing = document.getElementById('asanshay-showcase-modal');
    if (existing) {
        existing.remove();
        return;
    }

    ensureAsanshaySvgFilters();
    const overlay = document.createElement('div');
    overlay.id = 'asanshay-showcase-modal';
    overlay.className = 'asanshay-showcase-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Lobey OS UI Primitives Playground');
    overlay.innerHTML = `
        <div class="surface-card lobey-popup-modal p-4 w-100" style="max-width: 680px; max-height: 88dvh; overflow-y: auto;">
            <div class="d-flex align-items-center justify-content-between gap-3 mb-3 pb-2 border-bottom border-secondary border-opacity-25">
                <div class="d-flex align-items-center gap-3 min-w-0">
                    <span class="lobey-modal-icon-wrap">${renderIcon('sparkles', { size: 17 })}</span>
                    <div>
                        <div class="lobey-modal-kicker">INTERACTIVE COMPONENT PRIMITIVES</div>
                        <h2 class="h5 fw-semibold text-white mb-0">UI Micro-Interaction Playground</h2>
                    </div>
                </div>
                <button type="button" id="asanshay-showcase-close" class="lobey-icon-btn lobey-modal-close-btn flex-shrink-0" aria-label="Close playground" title="Close playground (Esc)">
                    ${renderIcon('x', { size: 16 })}
                </button>
            </div>
            <div class="d-flex flex-column gap-3">
                <div class="surface-inset p-3 rounded">
                    <div class="small text-subtle-ink mb-2">Morphing Headline &amp; Window Badges</div>
                    <div class="d-flex flex-wrap align-items-center justify-content-between gap-2">
                        <div class="h5 mb-0 text-white">${renderMorphingTextInString('Built for [Clarity|Speed|Precision|Excellence]')}</div>
                        ${renderWindowBadge({ label: 'Live Preview', dots: true, pip: true, status: 'live' })}
                    </div>
                </div>
                <div class="row g-3">
                    <div class="col-md-6">
                        <div class="surface-inset p-3 rounded h-100 d-flex flex-column justify-content-between gap-2">
                            <div class="small text-subtle-ink">Hold-to-Confirm Button</div>
                            ${renderLongPressButton({ id: 'asanshay-demo-hold', label: 'Hold to Confirm', icon: 'check', durationMs: 900, variant: 'primary' })}
                        </div>
                    </div>
                    <div class="col-md-6">
                        <div class="surface-inset p-3 rounded h-100 d-flex flex-column justify-content-between gap-2">
                            <div class="small text-subtle-ink">Drag / Keyboard Number Scrubber</div>
                            ${renderNumberInput({ id: 'asanshay-demo-num', label: 'Spacing', value: 16, min: 4, max: 64, step: 2, unit: 'px' })}
                        </div>
                    </div>
                </div>
                ${renderReasoningBlock({
                    id: 'asanshay-demo-reasoning',
                    durationSec: 1.2,
                    summary: 'Inspecting monochrome tokens & contrast',
                    steps: ['Verified WCAG contrast across 7 themes', 'Validated spring timing curves', 'Confirmed keyboard accessibility']
                })}
            </div>
        </div>
    `;

    document.body.appendChild(overlay);
    const stopMorph = bindMorphingText(overlay);
    const stopReasoning = bindReasoningBlock(overlay);
    const holdBtn = overlay.querySelector('#asanshay-demo-hold');
    const stopHold = bindLongPressButton(holdBtn, () => {});
    const numEl = overlay.querySelector('#asanshay-demo-num');
    const stopNum = bindNumberInput(numEl, () => {});

    const onKeyDown = (e) => {
        if (e.key === 'Escape') close();
    };
    const close = () => {
        document.removeEventListener('keydown', onKeyDown);
        stopMorph();
        stopReasoning();
        stopHold();
        stopNum();
        overlay.remove();
    };

    overlay.querySelector('#asanshay-showcase-close')?.addEventListener('click', close);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
    document.addEventListener('keydown', onKeyDown);
    overlay.querySelector('#asanshay-showcase-close')?.focus();
}

export function initShadcnAsanshay(root = document) {
    ensureAsanshaySvgFilters();
    bindMorphingText(root);
    bindReveal(root);
    bindReasoningBlock(root);
}
