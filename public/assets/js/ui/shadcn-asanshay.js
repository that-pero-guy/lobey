/**
 * ============================================================================
 * LOBEY OS — SHADCN ASANSHAY UI COMPONENTS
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
    const morphs = containerEl.querySelectorAll?.('[data-asanshay-morph]') || [];
    const timers = [];

    morphs.forEach((el) => {
        try {
            const texts = JSON.parse(el.dataset.texts || '[]');
            if (texts.length <= 1) return;
            const interval = Number(el.dataset.interval) || 3000;
            const morphTime = Number(el.dataset.morphTime) || 650;
            let curIdx = 0;
            const w1 = el.querySelector('.asanshay-morph-word--1');
            const w2 = el.querySelector('.asanshay-morph-word--2');
            if (!w1 || !w2) return;

            const timer = setInterval(() => {
                const nextIdx = (curIdx + 1) % texts.length;
                w2.textContent = texts[nextIdx];
                w1.style.opacity = '0';
                w2.style.opacity = '1';
                setTimeout(() => {
                    w1.textContent = texts[nextIdx];
                    w1.style.opacity = '1';
                    w2.style.opacity = '0';
                    curIdx = nextIdx;
                }, morphTime);
            }, interval);
            timers.push(timer);
        } catch {}
    });

    return () => timers.forEach(clearInterval);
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
    const cls = `asanshay-text-${mode}`;
    return `<${tag} class="${cls} ${escapeHtml(className)}">${escapeHtml(text || '')}</${tag}>`;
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

export function bindLongPressButton(btnEl, onComplete) {
    if (!btnEl) return () => {};
    let pressTimer = null;
    let tickerInterval = null;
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

    const start = (e) => {
        if (btnEl.disabled || btnEl.classList.contains('disabled') || isCompleted || isHolding) return;
        if (e && e.type === 'pointerdown' && e.button !== 0) return;
        if (e && e.type === 'mousedown' && e.button !== 0) return;

        isHolding = true;
        btnEl.classList.add('is-pressing');
        btnEl.setAttribute('aria-pressed', 'true');

        // Tactile micro-haptic for touch/mobile
        if (navigator?.vibrate) {
            try { navigator.vibrate(12); } catch { /* noop */ }
        }

        // Animate fill smoothly across duration
        if (fillEl) {
            fillEl.style.transformOrigin = 'left center';
            fillEl.style.transition = `transform ${duration}ms cubic-bezier(0.1, 0.7, 0.2, 1), width ${duration}ms cubic-bezier(0.1, 0.7, 0.2, 1)`;
            fillEl.style.width = '100%';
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
        }, duration);
    };

    const cancel = () => {
        if (!isHolding || isCompleted) return;
        isHolding = false;
        clearTimers();
        btnEl.classList.remove('is-pressing');
        btnEl.removeAttribute('aria-pressed');

        if (fillEl) {
            fillEl.style.transition = 'transform 0.18s ease-out, width 0.18s ease-out';
            fillEl.style.width = '0%';
            fillEl.style.transform = 'scaleX(0)';
        }
        if (timerEl) {
            timerEl.textContent = originalTimerText;
        }
    };

    const onKeyDown = (e) => {
        if (e.key === ' ' || e.key === 'Enter') {
            if (!e.repeat && !isHolding) {
                e.preventDefault();
                start(e);
            }
        } else if (e.key === 'Escape') {
            cancel();
        }
    };

    const onKeyUp = (e) => {
        if (e.key === ' ' || e.key === 'Enter') {
            e.preventDefault();
            cancel();
        }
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
    btnEl.addEventListener('contextmenu', (e) => {
        if (btnEl.classList.contains('is-pressing')) e.preventDefault();
    });

    return () => {
        cancel();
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
    };
}

export function bindHoldToDelete(btnEl, onComplete) {
    return bindLongPressButton(btnEl, onComplete);
}

// 7. NUMBER INPUT & DRAG SCRUBBER
export function renderNumberInput({ id = '', label = '', value = 0, min = 0, max = 100, step = 1, unit = '', className = '' } = {}) {
    return `<div class="asanshay-number-scrubber ${escapeHtml(className)}" id="${escapeHtml(id)}" data-asanshay-number data-min="${min}" data-max="${max}" data-step="${step}">
        ${label ? `<span class="asanshay-number-label small text-muted-ink">${escapeHtml(label)}</span>` : ''}
        <div class="asanshay-number-controls d-inline-flex align-items-center">
            <button type="button" class="asanshay-number-btn" data-step-down aria-label="Decrease value">−</button>
            <div class="asanshay-number-display" role="spinbutton" aria-valuenow="${value}" aria-valuemin="${min}" aria-valuemax="${max}" tabindex="0">
                <span class="asanshay-number-val">${value}</span>
                ${unit ? `<span class="asanshay-number-unit">${escapeHtml(unit)}</span>` : ''}
            </div>
            <button type="button" class="asanshay-number-btn" data-step-up aria-label="Increase value">+</button>
        </div>
    </div>`;
}

export function bindNumberInput(containerEl, onChange) {
    if (!containerEl) return () => {};
    const valEl = containerEl.querySelector('.asanshay-number-val');
    const spinEl = containerEl.querySelector('[role="spinbutton"]');
    const min = Number(containerEl.dataset.min ?? 0);
    const max = Number(containerEl.dataset.max ?? 100);
    const step = Number(containerEl.dataset.step ?? 1);

    const update = (newVal) => {
        const clamped = Math.max(min, Math.min(max, newVal));
        if (valEl) valEl.textContent = clamped;
        if (spinEl) spinEl.setAttribute('aria-valuenow', clamped);
        if (typeof onChange === 'function') onChange(clamped);
    };

    const downBtn = containerEl.querySelector('[data-step-down]');
    const upBtn = containerEl.querySelector('[data-step-up]');

    const onDown = () => update(Number(valEl?.textContent || 0) - step);
    const onUp = () => update(Number(valEl?.textContent || 0) + step);

    downBtn?.addEventListener('click', onDown);
    upBtn?.addEventListener('click', onUp);

    return () => {
        downBtn?.removeEventListener('click', onDown);
        upBtn?.removeEventListener('click', onUp);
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
                setTimeout(() => el.classList.add('is-revealed'), delay);
                observer.unobserve(el);
            }
        });
    }, { threshold: 0.12 });

    elements.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
}

// 9. AI REASONING BLOCK
export function renderReasoningBlock({ id = '', durationSec = 1.5, summary = 'Reasoning', steps = [], className = '' } = {}) {
    const idAttr = id ? ` id="${escapeHtml(id)}"` : '';
    return `<div${idAttr} class="asanshay-reasoning ${escapeHtml(className)} " data-asanshay-reasoning>
        <div class="asanshay-reasoning-header d-flex align-items-center justify-content-between p-3 cursor-pointer">
            <span class="d-flex align-items-center gap-2 small fw-semibold text-white">
                <span class="asanshay-reasoning-icon">${renderIcon('sparkles', { size: 14 })}</span>
                <span class="asanshay-reasoning-summary">${escapeHtml(summary)}</span>
            </span>
            <span class="asanshay-reasoning-timer">${durationSec}s</span>
        </div>
        <div class="asanshay-reasoning-body px-3 pb-3">
            <ul class="list-unstyled mb-0 d-flex flex-column gap-1 small text-muted-ink">
                ${steps.map((s) => `
                    <li class="d-flex align-items-center gap-2">
                        <span class="text-success">${renderIcon('check', { size: 12 })}</span>
                        <span>${escapeHtml(s.label || s)}</span>
                    </li>
                `).join('')}
            </ul>
        </div>
    </div>`;
}

export function bindReasoningBlock(containerEl) {
    if (!containerEl) return () => {};
    const blocks = containerEl.querySelectorAll?.('[data-asanshay-reasoning]') || [];
    blocks.forEach((b) => {
        const header = b.querySelector('.asanshay-reasoning-header');
        header?.addEventListener('click', () => b.classList.toggle('is-collapsed'));
    });
    return () => {};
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
            <pre class="surface-inset p-2 rounded small font-mono-subtle text-muted-ink mb-0">${inpStr}</pre>
        </div>
        ${outputJson ? `
            <div class="asanshay-tool-output">
                <span class="text-subtle-ink small d-block mb-1">Result:</span>
                <pre class="surface-inset p-2 rounded small font-mono-subtle text-success mb-0">${outStr}</pre>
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
                <button type="button" class="btn btn-ghost-minimal btn-sm p-1" data-action="attach">${renderIcon('paperclip', { size: 14 })}</button>
            </div>
            <button type="button" class="btn btn-primary-minimal btn-sm px-3" data-action="send">${renderIcon('arrow-up', { size: 14 })}</button>
        </div>
    </div>`;
}

export function bindChatInput(containerEl, onSend) {
    if (!containerEl) return () => {};
    const sendBtn = containerEl.querySelector('[data-action="send"]');
    const textarea = containerEl.querySelector('textarea');
    const send = () => {
        const val = textarea?.value?.trim() || '';
        if (val && typeof onSend === 'function') {
            onSend(val);
            if (textarea) textarea.value = '';
        }
    };
    sendBtn?.addEventListener('click', send);
    return () => sendBtn?.removeEventListener('click', send);
}

export function renderCommandPrompt({ id = 'cmd-bar', placeholder = 'Type a command or search...', shortcut = '⌘K', className = '' } = {}) {
    return `<button type="button" class="asanshay-command-bar" id="${escapeHtml(id)}">
        <span class="d-flex align-items-center gap-2">
            ${renderIcon('search', { size: 14 })}
            <span class="asanshay-command-placeholder text-muted-ink">${escapeHtml(placeholder)}</span>
        </span>
        <kbd class="asanshay-kbd">${escapeHtml(shortcut)}</kbd>
    </button>`;
}

export function openAsanshayShowcaseModal() {
    // Zero-dependency playground trigger
}

export function initShadcnAsanshay(root = document) {
    ensureAsanshaySvgFilters();
    bindMorphingText(root);
    bindReveal(root);
}
