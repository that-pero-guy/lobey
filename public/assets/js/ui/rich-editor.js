/**
 * Lobey OS - Offline-First Rich Text Editor & Strict HTML Sanitizer
 * Zero external dependencies. Designed for Document Templates, School Website
 * Templates, Letterheads, Receipts, and Report Card Branding.
 */
import { escapeHtml } from './components.js';

const ALLOWED_TAGS = new Set([
    'p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'strike',
    'h2', 'h3', 'h4', 'ul', 'ol', 'li', 'blockquote', 'hr',
    'a', 'span', 'div', 'small', 'sub', 'sup', 'mark'
]);

const STRIP_WITH_CONTENT_TAGS = new Set([
    'script', 'style', 'iframe', 'object', 'embed', 'svg', 'math', 'noscript', 'template'
]);

const STYLE_ALLOWED_TAGS = new Set([
    'span', 'p', 'div', 'h2', 'h3', 'h4', 'blockquote', 'li', 'mark', 'strong', 'em'
]);

const SAFE_COLOR_RE = /^(#[0-9a-f]{3,6}|rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\)|rgba\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*(0|1|0?\.\d+)\s*\)|inherit|transparent)$/i;
const SAFE_ALIGN_RE = /^(left|center|right|justify)$/i;
const SAFE_URL_RE = /^(https?:\/\/|mailto:|tel:|#)/i;

const TEXT_COLOR_SWATCHES = [
    { label: 'Default', value: '' },
    { label: 'Ivory', value: '#F3F2EE' },
    { label: 'Muted Slate', value: '#9296A0' },
    { label: 'Charcoal', value: '#111827' },
    { label: 'Oxford Navy', value: '#1E3A8A' },
    { label: 'Royal Cobalt', value: '#1D4ED8' },
    { label: 'Forest Emerald', value: '#047857' },
    { label: 'Antique Gold', value: '#9A7432' },
    { label: 'Crimson', value: '#991B1B' }
];

const HIGHLIGHT_SWATCHES = [
    { label: 'None', value: '' },
    { label: 'Warm Sand', value: 'rgba(216, 162, 74, 0.24)' },
    { label: 'Soft Cobalt', value: 'rgba(59, 130, 246, 0.22)' },
    { label: 'Sage Tint', value: 'rgba(16, 185, 129, 0.22)' },
    { label: 'Rose Tint', value: 'rgba(239, 68, 68, 0.20)' }
];

export const DOCUMENT_MERGE_TOKENS = {
    receipt: [
        { token: '{{school_name}}', label: 'School Name' },
        { token: '{{student_name}}', label: 'Student Name' },
        { token: '{{admission_no}}', label: 'Admission No.' },
        { token: '{{class_arm}}', label: 'Class Arm' },
        { token: '{{receipt_no}}', label: 'Receipt No.' },
        { token: '{{amount}}', label: 'Amount Paid' },
        { token: '{{term_label}}', label: 'Term / Semester' },
        { token: '{{academic_year}}', label: 'Academic Year' },
        { token: '{{date}}', label: 'Issue Date' }
    ],
    report_card: [
        { token: '{{school_name}}', label: 'School Name' },
        { token: '{{student_name}}', label: 'Student Name' },
        { token: '{{admission_no}}', label: 'Admission No.' },
        { token: '{{class_arm}}', label: 'Class Arm' },
        { token: '{{average}}', label: 'Overall Average' },
        { token: '{{position}}', label: 'Class Position' },
        { token: '{{term_label}}', label: 'Term / Semester' },
        { token: '{{academic_year}}', label: 'Academic Year' }
    ],
    letter: [
        { token: '{{school_name}}', label: 'School Name' },
        { token: '{{school_motto}}', label: 'School Motto' },
        { token: '{{date}}', label: 'Current Date' },
        { token: '{{academic_year}}', label: 'Academic Year' },
        { token: '{{term_label}}', label: 'Current Term' },
        { token: '{{signatory_name}}', label: 'Signatory Name' },
        { token: '{{signatory_title}}', label: 'Signatory Title' }
    ]
};

function sanitizeStyleAttr(rawStyle) {
    if (!rawStyle) return '';
    const kept = [];
    for (const part of String(rawStyle).split(';')) {
        const colonIdx = part.indexOf(':');
        if (colonIdx === -1) continue;
        const prop = part.slice(0, colonIdx).trim().toLowerCase();
        const val = part.slice(colonIdx + 1).trim();
        if (!val) continue;
        if ((prop === 'color' || prop === 'background-color') && SAFE_COLOR_RE.test(val)) {
            kept.push(`${prop}:${val}`);
        } else if (prop === 'text-align' && SAFE_ALIGN_RE.test(val)) {
            kept.push(`${prop}:${val.toLowerCase()}`);
        }
    }
    return kept.join(';');
}

function cleanDomNode(node, doc) {
    const children = Array.from(node.childNodes);
    for (const child of children) {
        if (child.nodeType === 8) {
            // Comment node
            child.remove();
            continue;
        }
        if (child.nodeType !== 1) continue;

        const tag = child.tagName.toLowerCase();
        if (STRIP_WITH_CONTENT_TAGS.has(tag)) {
            child.remove();
            continue;
        }

        if (!ALLOWED_TAGS.has(tag)) {
            cleanDomNode(child, doc);
            const frag = doc.createDocumentFragment();
            while (child.firstChild) frag.appendChild(child.firstChild);
            child.replaceWith(frag);
            continue;
        }

        // Normalize deprecated tags
        let targetEl = child;
        if (tag === 'b' || tag === 'i' || tag === 'strike') {
            const mapped = tag === 'b' ? 'strong' : (tag === 'i' ? 'em' : 's');
            const replacement = doc.createElement(mapped);
            while (child.firstChild) replacement.appendChild(child.firstChild);
            for (const attr of Array.from(child.attributes)) {
                replacement.setAttribute(attr.name, attr.value);
            }
            child.replaceWith(replacement);
            targetEl = replacement;
        }

        const cleanTag = targetEl.tagName.toLowerCase();
        for (const attr of Array.from(targetEl.attributes)) {
            const name = attr.name.toLowerCase();
            if (cleanTag === 'a' && name === 'href') {
                const href = attr.value.trim();
                if (!SAFE_URL_RE.test(href)) {
                    targetEl.removeAttribute('href');
                    targetEl.removeAttribute('target');
                    targetEl.removeAttribute('rel');
                } else {
                    targetEl.setAttribute('href', href);
                    if (/^https?:\/\//i.test(href)) {
                        targetEl.setAttribute('target', '_blank');
                        targetEl.setAttribute('rel', 'noopener noreferrer');
                    } else {
                        targetEl.removeAttribute('target');
                        targetEl.removeAttribute('rel');
                    }
                }
            } else if (cleanTag === 'a' && (name === 'target' || name === 'rel')) {
                const href = (targetEl.getAttribute('href') || '').trim();
                if (!SAFE_URL_RE.test(href) || !/^https?:\/\//i.test(href)) {
                    targetEl.removeAttribute(attr.name);
                } else {
                    targetEl.setAttribute('target', '_blank');
                    targetEl.setAttribute('rel', 'noopener noreferrer');
                }
            } else if (name === 'style' && STYLE_ALLOWED_TAGS.has(cleanTag)) {
                const safeStyle = sanitizeStyleAttr(attr.value);
                if (safeStyle) targetEl.setAttribute('style', safeStyle);
                else targetEl.removeAttribute('style');
            } else {
                targetEl.removeAttribute(attr.name);
            }
        }

        cleanDomNode(targetEl, doc);
    }
}

/**
 * Strictly sanitize rich HTML on the client using the browser's DOM parser.
 */
export function sanitizeRichHtml(raw) {
    const str = String(raw ?? '').trim();
    if (!str) return '';

    if (typeof document === 'undefined' || typeof DOMParser === 'undefined') {
        // Fallback for non-DOM environments (Node tests)
        return str
            .replace(/<(script|style|iframe|object|embed|svg)[\s\S]*?<\/\1>/gi, '')
            .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
            .replace(/javascript:/gi, '');
    }

    const parser = new DOMParser();
    const doc = parser.parseFromString(`<div>${str}</div>`, 'text/html');
    const wrapper = doc.body.firstElementChild;
    if (!wrapper) return '';

    cleanDomNode(wrapper, doc);

    let out = wrapper.innerHTML.trim();
    // Collapse empty boilerplate contenteditable markup
    const plain = (wrapper.textContent || '').replace(/\u00a0/g, ' ').trim();
    if (!plain && !/<(hr|br)\b/i.test(out)) {
        return '';
    }
    if (out === '<br>' || out === '<p><br></p>' || out === '<div><br></div>') {
        return '';
    }
    return out;
}

/**
 * Check if a string already contains recognized HTML tags (avoids treating math like "a<b and b>c" as HTML).
 */
function looksLikeHtml(str) {
    return /<\/?(?:p|div|br|hr|span|strong|b|em|i|u|s|strike|del|a|ul|ol|li|h[1-6]|blockquote|font|mark|code|pre|sub|sup)\b[^>]*>/i.test(str);
}

/**
 * Render rich text safely for previews, public school websites, receipts, and report cards.
 * - Backward-compatible with legacy plain text (auto-escapes and preserves newlines).
 * - Replaces optional {{merge_token}} placeholders with escaped values.
 */
export function renderRichHtml(value, variables = null) {
    const raw = String(value ?? '').trim();
    if (!raw) return '';

    let html = looksLikeHtml(raw)
        ? sanitizeRichHtml(raw)
        : escapeHtml(raw).replace(/\r?\n/g, '<br>');

    if (variables && typeof variables === 'object') {
        html = html.replace(/\{\{\s*([a-z0-9_]+)\s*\}\}/gi, (match, key) => {
            const k = key.toLowerCase();
            if (Object.prototype.hasOwnProperty.call(variables, k) && variables[k] != null && variables[k] !== '') {
                return escapeHtml(String(variables[k]));
            }
            return match;
        });
    }

    return html;
}

/**
 * Extract clean plain text from a rich HTML string.
 */
export function richTextToPlain(html) {
    const str = String(html ?? '');
    if (!str) return '';
    if (typeof document !== 'undefined') {
        const el = document.createElement('div');
        el.innerHTML = sanitizeRichHtml(str);
        return (el.textContent || '').replace(/\s+/g, ' ').trim();
    }
    return str.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

export function isRichTextEmpty(html) {
    return richTextToPlain(html).length === 0;
}

function getInitialEditorMarkup(value, preset) {
    const raw = String(value ?? '').trim();
    if (!raw) return '';
    if (looksLikeHtml(raw)) return sanitizeRichHtml(raw);
    const escaped = escapeHtml(raw);
    if (preset === 'full') {
        return escaped
            .split(/\r?\n{2,}/)
            .map((p) => `<p>${p.replace(/\r?\n/g, '<br>')}</p>`)
            .join('');
    }
    return escaped.replace(/\r?\n/g, '<br>');
}

/**
 * Mount a calm, offline-first Lobey Rich Text Editor into hostEl.
 */
export function mountRichTextEditor(hostEl, {
    value = '',
    name = '',
    placeholder = 'Write formatted content...',
    preset = 'compact', // 'inline' | 'compact' | 'full'
    minHeight = null,
    mergeTokens = [],
    ariaLabel = 'Rich text editor',
    onChange = null
} = {}) {
    if (!hostEl) return null;

    const resolvedMinHeight = minHeight || (preset === 'inline' ? '44px' : (preset === 'full' ? '156px' : '84px'));
    let sourceMode = false;
    let savedRange = null;
    let currentHtml = sanitizeRichHtml(getInitialEditorMarkup(value, preset));

    const showBlockSelect = preset === 'full';
    const showStrike = preset === 'full';
    const showAlign = preset === 'full';
    const showLists = preset !== 'inline';
    const showHighlight = preset === 'full';
    const showHr = preset === 'full';
    const showSource = preset === 'full';
    const hasTokens = Array.isArray(mergeTokens) && mergeTokens.length > 0;

    hostEl.innerHTML = `
        <div class="lobey-rte lobey-rte--${escapeHtml(preset)}">
            <div class="lobey-rte-toolbar" role="toolbar" aria-label="${escapeHtml(ariaLabel)} formatting">
                ${showBlockSelect ? `
                    <select class="lobey-rte-select" data-rte-block aria-label="Text style" title="Block style">
                        <option value="P">Paragraph</option>
                        <option value="H2">Heading</option>
                        <option value="H3">Subheading</option>
                        <option value="BLOCKQUOTE">Quote</option>
                    </select>
                    <span class="lobey-rte-sep" aria-hidden="true"></span>
                ` : ''}

                <button type="button" class="lobey-rte-btn" data-rte-cmd="bold" title="Bold (Ctrl+B)" aria-label="Bold"><i class="fa-solid fa-bold" aria-hidden="true"></i></button>
                <button type="button" class="lobey-rte-btn" data-rte-cmd="italic" title="Italic (Ctrl+I)" aria-label="Italic"><i class="fa-solid fa-italic" aria-hidden="true"></i></button>
                <button type="button" class="lobey-rte-btn" data-rte-cmd="underline" title="Underline (Ctrl+U)" aria-label="Underline"><i class="fa-solid fa-underline" aria-hidden="true"></i></button>
                ${showStrike ? `<button type="button" class="lobey-rte-btn" data-rte-cmd="strikeThrough" title="Strikethrough" aria-label="Strikethrough"><i class="fa-solid fa-strikethrough" aria-hidden="true"></i></button>` : ''}

                <span class="lobey-rte-sep" aria-hidden="true"></span>

                <!-- Text Color Picker -->
                <div class="lobey-rte-dropdown">
                    <button type="button" class="lobey-rte-btn" data-rte-toggle="color" title="Text color" aria-label="Text color" aria-expanded="false">
                        <i class="fa-solid fa-font" aria-hidden="true"></i>
                    </button>
                    <div class="lobey-rte-popover lobey-rte-popover--swatches" data-rte-pop="color">
                        <div class="lobey-rte-pop-label">Text Color</div>
                        <div class="lobey-rte-swatches">
                            ${TEXT_COLOR_SWATCHES.map((sw) => `
                                <button type="button" class="lobey-rte-swatch ${!sw.value ? 'is-reset' : ''}" data-rte-color="${escapeHtml(sw.value)}" title="${escapeHtml(sw.label)}" aria-label="${escapeHtml(sw.label)}" style="${sw.value ? `background:${sw.value};` : ''}">
                                    ${!sw.value ? '<i class="fa-solid fa-ban" aria-hidden="true"></i>' : ''}
                                </button>
                            `).join('')}
                        </div>
                    </div>
                </div>

                ${showHighlight ? `
                    <div class="lobey-rte-dropdown">
                        <button type="button" class="lobey-rte-btn" data-rte-toggle="hilite" title="Highlight" aria-label="Highlight color" aria-expanded="false">
                            <i class="fa-solid fa-highlighter" aria-hidden="true"></i>
                        </button>
                        <div class="lobey-rte-popover lobey-rte-popover--swatches" data-rte-pop="hilite">
                            <div class="lobey-rte-pop-label">Highlight</div>
                            <div class="lobey-rte-swatches">
                                ${HIGHLIGHT_SWATCHES.map((sw) => `
                                    <button type="button" class="lobey-rte-swatch ${!sw.value ? 'is-reset' : ''}" data-rte-hilite="${escapeHtml(sw.value)}" title="${escapeHtml(sw.label)}" aria-label="${escapeHtml(sw.label)}" style="${sw.value ? `background:${sw.value};` : ''}">
                                        ${!sw.value ? '<i class="fa-solid fa-ban" aria-hidden="true"></i>' : ''}
                                    </button>
                                `).join('')}
                            </div>
                        </div>
                    </div>
                ` : ''}

                ${showLists ? `
                    <span class="lobey-rte-sep" aria-hidden="true"></span>
                    <button type="button" class="lobey-rte-btn" data-rte-cmd="insertUnorderedList" title="Bullet list" aria-label="Bullet list"><i class="fa-solid fa-list-ul" aria-hidden="true"></i></button>
                    <button type="button" class="lobey-rte-btn" data-rte-cmd="insertOrderedList" title="Numbered list" aria-label="Numbered list"><i class="fa-solid fa-list-ol" aria-hidden="true"></i></button>
                ` : ''}

                ${showAlign ? `
                    <span class="lobey-rte-sep" aria-hidden="true"></span>
                    <button type="button" class="lobey-rte-btn" data-rte-cmd="justifyLeft" title="Align left" aria-label="Align left"><i class="fa-solid fa-align-left" aria-hidden="true"></i></button>
                    <button type="button" class="lobey-rte-btn" data-rte-cmd="justifyCenter" title="Align center" aria-label="Align center"><i class="fa-solid fa-align-center" aria-hidden="true"></i></button>
                    <button type="button" class="lobey-rte-btn" data-rte-cmd="justifyRight" title="Align right" aria-label="Align right"><i class="fa-solid fa-align-right" aria-hidden="true"></i></button>
                ` : ''}

                <span class="lobey-rte-sep" aria-hidden="true"></span>

                <!-- Inline Link Popover -->
                <div class="lobey-rte-dropdown">
                    <button type="button" class="lobey-rte-btn" data-rte-toggle="link" title="Insert link" aria-label="Insert link" aria-expanded="false">
                        <i class="fa-solid fa-link" aria-hidden="true"></i>
                    </button>
                    <div class="lobey-rte-popover lobey-rte-popover--link" data-rte-pop="link">
                        <div class="lobey-rte-pop-label">Insert Link</div>
                        <div class="d-flex gap-1">
                            <input type="url" class="form-control form-control-sm lobey-input" data-rte-link-url placeholder="https:// or mailto:" />
                            <button type="button" class="btn btn-primary-minimal btn-sm px-2 text-nowrap" data-rte-link-apply>Apply</button>
                        </div>
                        <button type="button" class="btn btn-link btn-sm p-0 mt-1 text-muted-ink text-decoration-none" data-rte-link-remove>Remove link</button>
                    </div>
                </div>

                ${showHr ? `<button type="button" class="lobey-rte-btn" data-rte-cmd="insertHorizontalRule" title="Divider line" aria-label="Insert divider"><i class="fa-solid fa-minus" aria-hidden="true"></i></button>` : ''}

                <button type="button" class="lobey-rte-btn" data-rte-cmd="removeFormat" title="Clear formatting" aria-label="Clear formatting"><i class="fa-solid fa-eraser" aria-hidden="true"></i></button>

                ${hasTokens ? `
                    <span class="lobey-rte-sep" aria-hidden="true"></span>
                    <div class="lobey-rte-dropdown">
                        <button type="button" class="lobey-rte-btn lobey-rte-btn--text" data-rte-toggle="tokens" title="Insert dynamic template field" aria-expanded="false">
                            <i class="fa-solid fa-code me-1" aria-hidden="true"></i>Fields
                        </button>
                        <div class="lobey-rte-popover lobey-rte-popover--tokens" data-rte-pop="tokens">
                            <div class="lobey-rte-pop-label">Insert Merge Field</div>
                            <div class="lobey-rte-token-list">
                                ${mergeTokens.map((t) => `
                                    <button type="button" class="lobey-rte-token-item" data-rte-token="${escapeHtml(t.token)}">
                                        <span>${escapeHtml(t.label)}</span>
                                        <code>${escapeHtml(t.token)}</code>
                                    </button>
                                `).join('')}
                            </div>
                        </div>
                    </div>
                ` : ''}

                <div class="ms-auto d-flex align-items-center gap-1">
                    ${preset !== 'inline' ? `
                        <button type="button" class="lobey-rte-btn" data-rte-cmd="undo" title="Undo (Ctrl+Z)" aria-label="Undo"><i class="fa-solid fa-rotate-left" aria-hidden="true"></i></button>
                        <button type="button" class="lobey-rte-btn" data-rte-cmd="redo" title="Redo (Ctrl+Y)" aria-label="Redo"><i class="fa-solid fa-rotate-right" aria-hidden="true"></i></button>
                    ` : ''}
                    ${showSource ? `
                        <button type="button" class="lobey-rte-btn" data-rte-source title="Toggle HTML source" aria-label="Toggle HTML source" aria-pressed="false">
                            <i class="fa-solid fa-file-code" aria-hidden="true"></i>
                        </button>
                    ` : ''}
                </div>
            </div>

            <div
                class="lobey-rte-surface"
                contenteditable="true"
                role="textbox"
                aria-multiline="${preset === 'inline' ? 'false' : 'true'}"
                aria-label="${escapeHtml(ariaLabel)}"
                data-placeholder="${escapeHtml(placeholder)}"
                style="min-height:${escapeHtml(resolvedMinHeight)};"
            >${currentHtml}</div>

            ${showSource ? `<textarea class="lobey-rte-source d-none" spellcheck="false" aria-label="${escapeHtml(ariaLabel)} HTML source" style="min-height:${escapeHtml(resolvedMinHeight)};"></textarea>` : ''}
            ${name ? `<textarea name="${escapeHtml(name)}" class="d-none" data-rte-hidden-input>${escapeHtml(currentHtml)}</textarea>` : ''}
        </div>
    `;

    const rteRoot = hostEl.querySelector('.lobey-rte');
    const surface = hostEl.querySelector('.lobey-rte-surface');
    const sourceEl = hostEl.querySelector('.lobey-rte-source');
    const hiddenInput = hostEl.querySelector('[data-rte-hidden-input]');
    const blockSel = hostEl.querySelector('[data-rte-block]');

    function saveSelection() {
        const sel = window.getSelection();
        if (sel && sel.rangeCount > 0 && surface.contains(sel.anchorNode)) {
            savedRange = sel.getRangeAt(0).cloneRange();
        }
    }

    function restoreSelection() {
        surface.focus();
        if (!savedRange) return;
        const sel = window.getSelection();
        if (sel) {
            sel.removeAllRanges();
            sel.addRange(savedRange);
        }
    }

    function closeAllPopovers() {
        rteRoot.querySelectorAll('.lobey-rte-popover.open').forEach((p) => {
            p.classList.remove('open');
            p.style.left = '';
            p.style.right = '';
            p.style.transform = '';
        });
        rteRoot.querySelectorAll('[data-rte-toggle]').forEach((b) => b.setAttribute('aria-expanded', 'false'));
    }

    function positionPopover(pop) {
        if (!pop) return;
        pop.style.left = '0';
        pop.style.right = 'auto';
        pop.style.transform = '';

        const margin = 12;
        const vw = window.innerWidth || document.documentElement.clientWidth || 1024;
        const container = pop.closest('.wb-editor-scroll, .surface-card, .modal-content, .lobey-drawer, .lobey-bs-offcanvas, .offcanvas');
        const cRect = container ? container.getBoundingClientRect() : null;
        const maxRight = cRect ? Math.min(vw - margin, cRect.right - 8) : (vw - margin);
        const minLeft = cRect ? Math.max(margin, cRect.left + 8) : margin;

        let rect = pop.getBoundingClientRect();
        if (rect.right > maxRight) {
            pop.style.left = 'auto';
            pop.style.right = '0';
            rect = pop.getBoundingClientRect();
        }
        if (rect.left < minLeft) {
            const shiftX = Math.round(minLeft - rect.left);
            pop.style.transform = `translateX(${shiftX}px)`;
            rect = pop.getBoundingClientRect();
            if (rect.right > vw - margin) {
                const pullBack = Math.round(rect.right - (vw - margin));
                pop.style.transform = `translateX(${shiftX - pullBack}px)`;
            }
        }
    }

    function syncValue(emit = true) {
        const raw = sourceMode && sourceEl ? sourceEl.value : surface.innerHTML;
        currentHtml = sanitizeRichHtml(raw);
        if (hiddenInput) hiddenInput.value = currentHtml;
        if (emit) onChange?.(currentHtml);
    }

    function updateToolbarStates() {
        if (sourceMode) return;
        const sel = window.getSelection();
        if (!sel || !sel.anchorNode || !surface.contains(sel.anchorNode)) return;

        ['bold', 'italic', 'underline', 'strikeThrough', 'insertUnorderedList', 'insertOrderedList', 'justifyLeft', 'justifyCenter', 'justifyRight'].forEach((cmd) => {
            const btn = rteRoot.querySelector(`[data-rte-cmd="${cmd}"]`);
            if (!btn) return;
            try {
                const active = document.queryCommandState(cmd);
                btn.classList.toggle('active', Boolean(active));
                btn.setAttribute('aria-pressed', String(Boolean(active)));
            } catch { /* noop */ }
        });

        if (blockSel) {
            try {
                const val = String(document.queryCommandValue('formatBlock') || 'p').replace(/[<>]/g, '').toUpperCase();
                blockSel.value = ['H2', 'H3', 'BLOCKQUOTE'].includes(val) ? val : 'P';
            } catch { /* noop */ }
        }
    }

    function execCmd(cmd, arg = null) {
        if (sourceMode) return;
        restoreSelection();
        try {
            document.execCommand('styleWithCSS', false, cmd === 'foreColor' || cmd === 'hiliteColor' || cmd === 'backColor');
        } catch { /* noop */ }
        try {
            document.execCommand(cmd, false, arg);
        } catch { /* noop */ }
        saveSelection();
        syncValue(true);
        updateToolbarStates();
    }

    // Prevent toolbar buttons from stealing selection before command runs
    rteRoot.querySelectorAll('.lobey-rte-btn').forEach((btn) => {
        btn.addEventListener('mousedown', (e) => {
            e.preventDefault();
            saveSelection();
        });
    });

    // Standard formatting buttons
    rteRoot.querySelectorAll('[data-rte-cmd]').forEach((btn) => {
        btn.addEventListener('click', () => {
            closeAllPopovers();
            execCmd(btn.dataset.rteCmd);
        });
    });

    // Block heading/paragraph selector
    blockSel?.addEventListener('change', () => {
        if (sourceMode) return;
        const tag = blockSel.value;
        execCmd('formatBlock', tag === 'P' ? '<p>' : `<${tag.toLowerCase()}>`);
    });

    // Popover toggles (Color, Highlight, Link, Merge Tokens)
    rteRoot.querySelectorAll('[data-rte-toggle]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const key = btn.dataset.rteToggle;
            const pop = rteRoot.querySelector(`[data-rte-pop="${key}"]`);
            const wasOpen = pop?.classList.contains('open');
            closeAllPopovers();
            if (!wasOpen && pop) {
                saveSelection();
                pop.classList.add('open');
                positionPopover(pop);
                btn.setAttribute('aria-expanded', 'true');
                if (key === 'link') {
                    const urlInput = pop.querySelector('[data-rte-link-url]');
                    // Pre-fill if cursor is inside an existing link
                    const sel = window.getSelection();
                    const anchor = sel?.anchorNode?.parentElement?.closest('a');
                    if (urlInput) {
                        urlInput.value = anchor?.getAttribute('href') || '';
                        setTimeout(() => urlInput.focus(), 10);
                    }
                }
            }
        });
    });

    // Color swatches (Default resets text color without wiping bold/italic/underline formatting)
    rteRoot.querySelectorAll('[data-rte-color]').forEach((btn) => {
        btn.addEventListener('mousedown', (e) => e.preventDefault());
        btn.addEventListener('click', () => {
            const hex = btn.dataset.rteColor;
            closeAllPopovers();
            if (!hex) {
                const defaultColor = getComputedStyle(surface).color || 'inherit';
                execCmd('foreColor', defaultColor);
            } else {
                execCmd('foreColor', hex);
            }
        });
    });

    // Highlight swatches
    rteRoot.querySelectorAll('[data-rte-hilite]').forEach((btn) => {
        btn.addEventListener('mousedown', (e) => e.preventDefault());
        btn.addEventListener('click', () => {
            const color = btn.dataset.rteHilite;
            closeAllPopovers();
            execCmd('hiliteColor', color || 'transparent');
        });
    });

    // Inline link apply & remove (also supports inserting a link when selection is collapsed)
    const applyLink = () => {
        const urlInput = rteRoot.querySelector('[data-rte-link-url]');
        const rawUrl = (urlInput?.value || '').trim();
        closeAllPopovers();
        if (!rawUrl) return;
        const safeUrl = SAFE_URL_RE.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
        restoreSelection();
        const sel = window.getSelection();
        if (sel && sel.isCollapsed) {
            const safeLinkHtml = `<a href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(rawUrl)}</a>`;
            execCmd('insertHTML', safeLinkHtml);
        } else {
            execCmd('createLink', safeUrl);
        }
    };
    rteRoot.querySelector('[data-rte-link-apply]')?.addEventListener('click', applyLink);
    rteRoot.querySelector('[data-rte-link-url]')?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            applyLink();
        } else if (e.key === 'Escape') {
            e.preventDefault();
            closeAllPopovers();
            surface.focus();
        }
    });
    rteRoot.querySelector('[data-rte-link-remove]')?.addEventListener('click', () => {
        closeAllPopovers();
        execCmd('unlink');
    });

    // Merge token insertion
    rteRoot.querySelectorAll('[data-rte-token]').forEach((btn) => {
        btn.addEventListener('mousedown', (e) => e.preventDefault());
        btn.addEventListener('click', () => {
            const token = btn.dataset.rteToken;
            closeAllPopovers();
            if (sourceMode && sourceEl) {
                const start = sourceEl.selectionStart ?? sourceEl.value.length;
                const end = sourceEl.selectionEnd ?? sourceEl.value.length;
                sourceEl.value = sourceEl.value.slice(0, start) + token + sourceEl.value.slice(end);
                syncValue(true);
                return;
            }
            restoreSelection();
            execCmd('insertText', token);
        });
    });

    // HTML Source Toggle
    const sourceBtn = rteRoot.querySelector('[data-rte-source]');
    sourceBtn?.addEventListener('click', () => {
        closeAllPopovers();
        sourceMode = !sourceMode;
        sourceBtn.classList.toggle('active', sourceMode);
        sourceBtn.setAttribute('aria-pressed', String(sourceMode));
        if (sourceMode) {
            sourceEl.value = sanitizeRichHtml(surface.innerHTML);
            surface.classList.add('d-none');
            sourceEl.classList.remove('d-none');
            sourceEl.focus();
        } else {
            const clean = sanitizeRichHtml(sourceEl.value);
            surface.innerHTML = clean;
            sourceEl.classList.add('d-none');
            surface.classList.remove('d-none');
            syncValue(true);
            surface.focus();
        }
    });

    sourceEl?.addEventListener('input', () => syncValue(true));

    // Surface editing events
    surface.addEventListener('input', () => {
        saveSelection();
        syncValue(true);
        updateToolbarStates();
    });

    surface.addEventListener('keyup', () => {
        saveSelection();
        updateToolbarStates();
    });

    surface.addEventListener('mouseup', () => {
        saveSelection();
        updateToolbarStates();
    });

    surface.addEventListener('blur', () => {
        saveSelection();
        syncValue(false);
    });

    // Inline preset: Enter inserts line break or prevents unwanted div soup
    surface.addEventListener('keydown', (e) => {
        if (preset === 'inline' && e.key === 'Enter') {
            e.preventDefault();
        }
    });

    // Sanitized paste (keeps safe formatting, strips scripts & messy external styles)
    surface.addEventListener('paste', (e) => {
        e.preventDefault();
        const htmlData = e.clipboardData?.getData('text/html') || '';
        const textData = e.clipboardData?.getData('text/plain') || '';
        if (htmlData) {
            const clean = sanitizeRichHtml(htmlData);
            if (clean) {
                document.execCommand('insertHTML', false, clean);
            } else if (textData) {
                document.execCommand('insertText', false, textData);
            }
        } else if (textData) {
            document.execCommand('insertText', false, textData);
        }
        saveSelection();
        syncValue(true);
    });

    // Close popovers on outside click / Escape and auto-cleanup listeners when detached from DOM
    const cleanupListeners = () => {
        document.removeEventListener('click', onDocClick);
        document.removeEventListener('keydown', onDocKeyDown);
        document.removeEventListener('selectionchange', onSelectionChange);
    };

    const onDocClick = (e) => {
        if (!rteRoot.isConnected) {
            cleanupListeners();
            return;
        }
        if (!rteRoot.contains(e.target)) closeAllPopovers();
    };
    const onDocKeyDown = (e) => {
        if (!rteRoot.isConnected) {
            cleanupListeners();
            return;
        }
        if (e.key === 'Escape' && rteRoot.querySelector('.lobey-rte-popover.open')) {
            e.preventDefault();
            closeAllPopovers();
            surface.focus();
        }
    };
    const onSelectionChange = () => {
        if (!rteRoot.isConnected) {
            cleanupListeners();
            return;
        }
        updateToolbarStates();
    };

    document.addEventListener('click', onDocClick);
    document.addEventListener('keydown', onDocKeyDown);
    document.addEventListener('selectionchange', onSelectionChange);

    return {
        getHtml() {
            syncValue(false);
            return currentHtml;
        },
        setHtml(nextHtml, { emit = false } = {}) {
            currentHtml = sanitizeRichHtml(getInitialEditorMarkup(nextHtml, preset));
            surface.innerHTML = currentHtml;
            if (sourceEl) sourceEl.value = currentHtml;
            if (hiddenInput) hiddenInput.value = currentHtml;
            if (emit) onChange?.(currentHtml);
        },
        focus() {
            if (sourceMode && sourceEl) sourceEl.focus();
            else surface.focus();
        },
        destroy() {
            cleanupListeners();
        }
    };
}
