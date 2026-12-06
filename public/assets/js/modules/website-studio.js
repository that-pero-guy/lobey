// ============================================================================
// WEBSITE BUILDER STUDIO (Settings -> Public Website)
//
// Replaces renderWebsiteBuilder in website.js. Keep this file next to website.js.
// Imports only names website.js already exports, so no changes to website.js
// are needed beyond deleting its old renderWebsiteBuilder.
// ============================================================================
import { escapeHtml, setButtonLoading, triggerMicroBurst } from '../ui/components.js';
import { renderLongPressButton, bindLongPressButton, renderWindowBadge } from '../ui/shadcn-asanshay.js';
import { mountRichTextEditor } from '../ui/rich-editor.js';
import { bindSortableList, arrayMove, bindFileDropzone } from '../ui/drag-drop.js';
import { toast } from '../ui/notifications.js';
import { openMenu } from '../ui/overlays.js';
import {
    WEBSITE_PRESETS,
    CURATED_ACCENT_SWATCHES,
    CURATED_SECONDARY_SWATCHES,
    FONT_PAIRING_OPTIONS,
    COLOR_MODE_OPTIONS,
    SURFACE_SHADE_OPTIONS,
    BORDER_RADIUS_OPTIONS,
    HERO_LAYOUT_OPTIONS,
    HERO_PATTERN_OPTIONS,
    CARD_ELEVATION_OPTIONS,
    CARD_BORDER_STYLE_OPTIONS,
    CARD_HOVER_OPTIONS,
    CARD_PADDING_OPTIONS,
    CARD_ICON_STYLE_OPTIONS,
    SECTION_SPACING_OPTIONS,
    SECTION_DIVIDER_OPTIONS,
    SECTION_BG_OPTIONS,
    BUTTON_STYLE_OPTIONS,
    BUTTON_RADIUS_OPTIONS,
    HEADING_WEIGHT_OPTIONS,
    FOOTER_STYLE_OPTIONS,
    NAVBAR_STYLE_OPTIONS,
    PROGRAM_ICON_OPTIONS,
    getWebsitePreset,
    normalizeWebsiteConfig,
    buildWebsiteMarkup
} from './website.js';

const PREVIEW_DEBOUNCE_MS = 120;
const LIMITS = { stats: 6, features: 8, programs: 8, testimonials: 6, announcements: 6 };

const TABS = [
    { id: 'theme', label: 'Theme', icon: 'fa-swatchbook' },
    { id: 'hero', label: 'Hero & story', icon: 'fa-pen-nib' },
    { id: 'cards', label: 'Cards', icon: 'fa-shapes' },
    { id: 'layout', label: 'Layout', icon: 'fa-bars-staggered' },
    { id: 'contact', label: 'News & contact', icon: 'fa-bullhorn' }
];

const THEME_FILTERS = [
    { id: 'all', label: 'All' },
    { id: 'classic', label: 'Classic' },
    { id: 'contemporary', label: 'Contemporary' },
    { id: 'stem', label: 'STEM' },
    { id: 'montessori', label: 'Early years' },
    { id: 'arts', label: 'Arts' },
    { id: 'minimalist', label: 'Minimal' }
];

const FILTER_TERMS = {
    stem: ['stem', 'tech'],
    montessori: ['montessori', 'early'],
    arts: ['arts', 'lyceum', 'conservatory'],
    minimalist: ['minimal', 'architecture'],
    classic: ['classic', 'heritage', 'honors'],
    contemporary: ['contemporary', 'campus', 'coastal', 'collegiate']
};

const TEXT_SIZE_OPTIONS = [
    { id: 'compact', label: 'Compact' },
    { id: 'normal', label: 'Standard' },
    { id: 'generous', label: 'Generous' }
];

// Section toggles, in the same order as the normalizer's section_order.
const SECTION_LABELS = {
    stats: { key: 'show_stats', label: 'Highlights' },
    about: { key: 'show_about', label: 'About' },
    features: { key: 'show_features', label: 'Pillars' },
    programs: { key: 'show_programs', label: 'Programmes' },
    testimonials: { key: 'show_testimonials', label: 'Testimonials' },
    announcements: { key: 'show_announcements', label: 'News & notices' },
    contact: { key: 'show_contact', label: 'Contact card' }
};

const REPEATERS = {
    stats: {
        noun: 'Metric', max: LIMITS.stats, addLabel: 'Add metric', addId: 'stats',
        make: () => ({ value: '100%', label: 'Key achievement' })
    },
    features: {
        noun: 'Pillar', max: LIMITS.features, addLabel: 'Add pillar', addId: 'features',
        make: () => ({ icon: 'fa-solid fa-award', badge: 'Distinction', title: 'New campus strength', description: 'Describe what makes this facility or area stand out.' })
    },
    programs: {
        noun: 'Programme', max: LIMITS.programs, addLabel: 'Add programme', addId: 'programs',
        make: () => ({ icon: 'fa-solid fa-book-open', title: 'New programme', description: 'Describe the course of study or faculty approach.' })
    },
    testimonials: {
        noun: 'Quote', max: LIMITS.testimonials, addLabel: 'Add quote', addId: 'testimonials',
        make: () => ({ quote: 'Share a short quote from a parent, student or alumnus.', author: 'Name', role: 'Class of 2026', rating: 5 })
    },
    announcements: {
        noun: 'Notice', max: LIMITS.announcements, addLabel: 'Add notice', addId: 'announcements',
        make: () => ({ tag: 'Update', title: 'New campus announcement', summary: 'Share term dates, events or admissions reminders.' })
    }
};

function presetMatchesFilter(preset, filter) {
    if (filter === 'all') return true;
    const text = `${preset.category} ${preset.name} ${preset.description}`.toLowerCase();
    return (FILTER_TERMS[filter] || []).some((term) => text.includes(term));
}

function sameHex(a, b) {
    return String(a || '').toLowerCase() === String(b || '').toLowerCase();
}

// ----------------------------------------------------------------------------
// Markup helpers. Pure functions that return strings.
// ----------------------------------------------------------------------------
const section = (title, body, note = '') => `
    <section class="wb-section">
        <header class="wb-section__head">
            <h3 class="wb-section__title">${escapeHtml(title)}</h3>
            ${note ? `<p class="wb-section__note">${escapeHtml(note)}</p>` : ''}
        </header>
        <div class="wb-section__body">${body}</div>
    </section>`;

const emptyState = (text) => `<p class="wb-empty">${escapeHtml(text)}</p>`;

const field = (label, id, value, placeholder = '', hint = '') => `
    <label class="wb-field">
        <span class="wb-field__label">${escapeHtml(label)}</span>
        <input type="text" class="wb-input" data-field="${escapeHtml(id)}"
            value="${escapeHtml(value || '')}" placeholder="${escapeHtml(placeholder)}" />
        ${hint ? `<span class="wb-field__hint">${escapeHtml(hint)}</span>` : ''}
    </label>`;

const listInput = (list, idx, prop, value, placeholder, label) => `
    <label class="wb-field">
        <span class="wb-field__label">${escapeHtml(label)}</span>
        <input type="text" class="wb-input" data-list="${list}" data-idx="${idx}" data-prop="${prop}"
            value="${escapeHtml(value || '')}" placeholder="${escapeHtml(placeholder)}" />
    </label>`;

const listArea = (list, idx, prop, value, placeholder, label) => `
    <label class="wb-field">
        <span class="wb-field__label">${escapeHtml(label)}</span>
        <textarea class="wb-input wb-input--area" rows="2" data-list="${list}" data-idx="${idx}" data-prop="${prop}"
            placeholder="${escapeHtml(placeholder)}">${escapeHtml(value || '')}</textarea>
    </label>`;

const listSelect = (list, idx, prop, value, options, label) => `
    <label class="wb-field">
        <span class="wb-field__label">${escapeHtml(label)}</span>
        <select class="wb-input" data-list="${list}" data-idx="${idx}" data-prop="${prop}">
            ${options.map((o) => `<option value="${escapeHtml(o.value ?? o)}" ${(o.value ?? o) === value ? 'selected' : ''}>${escapeHtml(o.label ?? o)}</option>`).join('')}
        </select>
    </label>`;

// Repeater item shell: drag handle, fields, and a menu button that opens the shared openMenu.
const repeatItem = (list, idx, noun, body, tall = true) => `
    <div class="lobey-sort-item wb-item ${tall ? 'wb-item--tall' : ''}" data-sort-item data-sort-index="${idx}">
        <button type="button" class="lobey-drag-handle wb-grip" data-drag-handle aria-label="Drag ${escapeHtml(noun)} ${idx + 1}">
            <i class="fa-solid fa-grip-vertical" aria-hidden="true"></i>
        </button>
        <div class="wb-item__fields">${body}</div>
        <button type="button" class="wb-icon-btn" data-menu-list="${list}" data-menu-idx="${idx}"
            aria-label="${escapeHtml(noun)} options" aria-haspopup="menu">
            <i class="fa-solid fa-ellipsis-vertical" aria-hidden="true"></i>
        </button>
    </div>`;

const repeatHeader = (title, note, addId, addLabel, count, max) => `
    <div class="wb-rep__head">
        <div>
            <h3 class="wb-section__title">${escapeHtml(title)}</h3>
            <p class="wb-section__note">${escapeHtml(note)}</p>
        </div>
        <button type="button" class="wb-btn wb-btn--ghost" data-add="${addId}" ${count >= max ? 'disabled' : ''}>
            ${escapeHtml(addLabel)}<span class="wb-count">${count}/${max}</span>
        </button>
    </div>`;

// ----------------------------------------------------------------------------
// Main studio
// ----------------------------------------------------------------------------
export function renderWebsiteBuilder(bodyEl, tenant, { onTenantUpdated = null, refreshTenantCache = null } = {}) {
    const draft = normalizeWebsiteConfig(tenant);
    let savedSnapshot = JSON.stringify(draft);
    let activeTab = 'theme';
    let themeFilter = 'all';
    let previewViewport = 'desktop';
    let previewTimer = 0;
    let confirmTimer = 0;
    let armedAction = null;
    let choices = {};          // key -> options, rebuilt on each panel render
    let editors = [];
    let closeFullscreen = null;

    const isDirty = () => JSON.stringify(draft) !== savedSnapshot;
    const preset = () => getWebsitePreset(draft.preset);
    const presetSecondary = () => {
        const p = preset();
        return p.defaultSecondaryAccent || p.swatches[2] || p.defaultAccent;
    };

    // ------------------------------------------------------------------
    // Refresh: chrome and preview update without rebuilding the panel,
    // so typing never loses focus.
    // ------------------------------------------------------------------
    function syncChrome() {
        const dirty = bodyEl.querySelector('[data-wb="dirty"]');
        if (dirty) dirty.hidden = !isDirty();

        const status = bodyEl.querySelector('[data-wb="status"]');
        if (status) {
            status.textContent = draft.is_published ? 'Live' : 'Draft';
            status.dataset.state = draft.is_published ? 'live' : 'draft';
        }

        const presetName = bodyEl.querySelector('[data-wb="preset-name"]');
        if (presetName) presetName.textContent = preset().name;

        const badgeSlot = bodyEl.querySelector('#wb-preview-badge');
        if (badgeSlot) {
            badgeSlot.innerHTML = renderWindowBadge({
                id: 'wb-preview-preset-badge',
                label: preset().name,
                dots: false,
                pip: true,
                status: draft.is_published ? 'live' : '',
                variant: 'glass'
            });
        }
    }

    function schedulePreview() {
        syncChrome();
        clearTimeout(previewTimer);
        previewTimer = setTimeout(renderPreview, PREVIEW_DEBOUNCE_MS);
    }

    function renderPreview() {
        const host = bodyEl.querySelector('#wb-live-preview-host');
        if (!host) return;
        const stage = bodyEl.querySelector('#wb-preview-stage');
        const scrollTop = stage ? stage.scrollTop : 0;

        host.innerHTML = buildWebsiteMarkup(tenant, draft, { isEmbedded: true });
        bindPreviewAnchors(host);
        if (stage) stage.scrollTop = scrollTop;
        syncChrome();
    }

    function bindPreviewAnchors(root) {
        root.querySelectorAll('[data-wb-scroll]').forEach((el) => {
            el.addEventListener('click', (e) => {
                e.preventDefault();
                const target = root.querySelector(`#${CSS.escape(el.dataset.wbScroll)}`);
                target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            });
        });
    }

    // ------------------------------------------------------------------
    // Two-click confirmation for destructive actions such as sample copy.
    // ------------------------------------------------------------------
    function armThen(id, btn, armedLabel, run) {
        if (armedAction === id) {
            clearTimeout(confirmTimer);
            armedAction = null;
            run();
            return;
        }
        const idleLabel = btn.textContent;
        armedAction = id;
        btn.textContent = armedLabel;
        btn.classList.add('is-armed');
        clearTimeout(confirmTimer);
        confirmTimer = setTimeout(() => {
            armedAction = null;
            btn.classList.remove('is-armed');
            btn.textContent = idleLabel;
        }, 3500);
    }

    // ------------------------------------------------------------------
    // Choice control: segmented for 2-3 options, menu trigger for 4+.
    // Every choice maps straight onto a draft field named by `key`.
    // ------------------------------------------------------------------
    function choice(label, key, options) {
        const current = draft[key];
        choices[key] = options;
        const selected = options.find((o) => o.id === current) || options[0];

        const control = options.length <= 3
            ? `<div class="wb-seg" role="radiogroup" aria-label="${escapeHtml(label)}">
                ${options.map((o) => `
                    <button type="button" role="radio" aria-checked="${o.id === current}"
                        class="wb-seg__item ${o.id === current ? 'is-on' : ''}"
                        data-choice-key="${key}" data-choice-id="${escapeHtml(o.id)}">${escapeHtml(o.label)}</button>`).join('')}
               </div>`
            : `<button type="button" class="wb-select" data-choice-key="${key}" data-choice-menu
                    aria-haspopup="menu" aria-expanded="false" aria-label="${escapeHtml(label)}: ${escapeHtml(selected.label)}">
                    <span class="wb-select__value">${escapeHtml(selected.label)}</span>
                    <i class="fa-solid fa-chevron-down wb-select__chevron" aria-hidden="true"></i>
               </button>`;

        return `<div class="wb-row"><span class="wb-field__label">${escapeHtml(label)}</span>${control}</div>`;
    }

    // ------------------------------------------------------------------
    // Theme tab
    // ------------------------------------------------------------------
    function colourRow(label, key, swatches, rawValue, fallback) {
        const isCustom = Boolean(rawValue);
        const current = rawValue || fallback;
        return `
            <div class="wb-colour">
                <div class="wb-colour__head">
                    <span class="wb-field__label">${escapeHtml(label)}</span>
                    ${isCustom
                        ? `<button type="button" class="wb-link" data-reset-colour="${key}">Use theme default</button>`
                        : `<span class="wb-field__hint">Theme default</span>`}
                </div>
                <div class="wb-swatches">
                    <label class="wb-swatch-picker" title="Custom ${escapeHtml(label.toLowerCase())} colour">
                        <input type="color" id="wb-${key}-picker" value="${escapeHtml(current)}"
                            aria-label="Custom ${escapeHtml(label.toLowerCase())} colour" />
                    </label>
                    ${swatches.map((sw) => `
                        <button type="button" class="wb-swatch ${sameHex(current, sw.hex) ? 'is-on' : ''}"
                            data-colour-key="${key}" data-hex="${sw.hex}" style="background:${sw.hex}"
                            title="${escapeHtml(sw.name)}" aria-label="${escapeHtml(sw.name)}"
                            aria-pressed="${sameHex(current, sw.hex)}"></button>`).join('')}
                </div>
            </div>`;
    }

    function renderThemeTab() {
        const p = preset();
        const renderMiniPresetCard = (item) => {
                const ps = item.previewStyle;
                const selected = draft.preset === item.id;
                return `
                    <button type="button" class="wb-theme ${selected ? 'is-selected' : ''}" data-preset-id="${escapeHtml(item.id)}"
                        aria-pressed="${selected}" aria-label="${escapeHtml(item.name)} theme">
                        <span class="wb-theme__swatch" style="background:${ps.bg}">
                            <span class="wb-theme__bar" style="background:${ps.heroBg}"></span>
                            <span class="wb-theme__ink" style="background:${ps.heroInk}"></span>
                            <span class="wb-theme__dot" style="background:${ps.accent}"></span>
                        </span>
                        <span class="wb-theme__name">${escapeHtml(item.name)}</span>
                        <span class="wb-theme__cat">${escapeHtml(item.category)}</span>
                    </button>`;
        };
        const presetCards = WEBSITE_PRESETS
            .filter((item) => presetMatchesFilter(item, themeFilter))
            .map(renderMiniPresetCard)
            .join('');

        const filters = THEME_FILTERS.map((c) => `
            <button type="button" class="wb-chip ${themeFilter === c.id ? 'is-on' : ''}" data-filter="${c.id}"
                aria-pressed="${themeFilter === c.id}">${escapeHtml(c.label)}</button>`).join('');

        const fonts = FONT_PAIRING_OPTIONS.map((o) => `
            <button type="button" class="wb-font ${draft.font_pairing === o.id ? 'is-selected' : ''}"
                data-font="${o.id}" aria-pressed="${draft.font_pairing === o.id}">
                <span class="wb-font__sample wb-font--${o.id}">${escapeHtml(o.sample)}</span>
                <span class="wb-font__name">${escapeHtml(o.name)}</span>
                <span class="wb-font__desc">${escapeHtml(o.desc)}</span>
            </button>`).join('');

        return `
            ${section('Theme', `
                <div class="wb-chips" aria-label="Theme categories">${filters}</div>
                <div class="wb-theme-grid">${presetCards || emptyState('No themes in this category.')}</div>
                <div class="wb-callout">
                    <div>
                        <strong>${escapeHtml(p.name)}</strong>
                        <span>${escapeHtml(p.description)}</span>
                    </div>
                    <button type="button" class="wb-btn wb-btn--ghost" id="wb-sample-copy" data-idle-label="Load sample copy">
                        Load sample copy
                    </button>
                </div>
            `, 'Start from a theme, then adjust anything below.')}

            ${section('Colour', `
                ${colourRow('Primary', 'accent', CURATED_ACCENT_SWATCHES, draft.accent_color, p.defaultAccent)}
                ${colourRow('Secondary', 'secondary', CURATED_SECONDARY_SWATCHES, draft.secondary_accent_color, presetSecondary())}
                ${choice('Contrast', 'color_mode', COLOR_MODE_OPTIONS)}
                ${choice('Surface', 'surface_shade', SURFACE_SHADE_OPTIONS)}
            `)}

            ${section('Typography', `
                <div class="wb-fonts">${fonts}</div>
                ${choice('Text size', 'font_scale', TEXT_SIZE_OPTIONS)}
                ${choice('Headings', 'heading_weight', HEADING_WEIGHT_OPTIONS)}
            `)}

            ${section('Shape & buttons', `
                ${choice('Corners', 'border_radius', BORDER_RADIUS_OPTIONS)}
                ${choice('Button style', 'button_style', BUTTON_STYLE_OPTIONS)}
                ${choice('Button shape', 'button_radius', BUTTON_RADIUS_OPTIONS)}
            `)}

            ${section('Cards', `
                ${choice('Depth', 'card_elevation', CARD_ELEVATION_OPTIONS)}
                ${choice('Border', 'card_border_style', CARD_BORDER_STYLE_OPTIONS)}
                ${choice('Hover', 'card_hover_effect', CARD_HOVER_OPTIONS)}
                ${choice('Padding', 'card_padding', CARD_PADDING_OPTIONS)}
                ${choice('Icons', 'card_icon_style', CARD_ICON_STYLE_OPTIONS)}
            `)}

            ${section('Rhythm & chrome', `
                ${choice('Spacing', 'section_spacing', SECTION_SPACING_OPTIONS)}
                ${choice('Dividers', 'section_divider', SECTION_DIVIDER_OPTIONS)}
                ${choice('Backgrounds', 'section_backgrounds', SECTION_BG_OPTIONS)}
                ${choice('Navigation', 'navbar_style', NAVBAR_STYLE_OPTIONS)}
                ${choice('Footer', 'footer_style', FOOTER_STYLE_OPTIONS)}
                <div class="wb-reset">
                    <span class="wb-field__hint">Resets colour, type, shape and card styling to this theme's defaults.</span>
                    ${renderLongPressButton({
                        id: 'wb-reset-theme',
                        label: 'Hold to reset',
                        icon: 'rotate-left',
                        durationMs: 1200,
                        variant: 'warning',
                        title: 'Hold for 1.2 seconds to reset theme styling'
                    })}
                </div>
            `)}`;
    }

    // ------------------------------------------------------------------
    // Hero & story tab
    // ------------------------------------------------------------------
    function renderHeroTab() {
        const photo = draft.hero_image_data_url
            ? `<img src="${escapeHtml(draft.hero_image_data_url)}" alt="Current cover photo" />`
            : `<i class="fa-regular fa-image" aria-hidden="true"></i>`;

        return `
            ${section('Layout', `
                ${choice('Arrangement', 'hero_layout', HERO_LAYOUT_OPTIONS)}
                ${choice('Texture', 'hero_pattern', HERO_PATTERN_OPTIONS)}
            `)}

            ${section('Cover photo', `
                <div class="wb-drop" id="wb-hero-drop" tabindex="0" role="button" aria-label="Upload cover photo">
                    <input type="file" id="wb-hero-file" accept="image/png,image/jpeg,image/webp" hidden />
                    <div class="wb-drop__thumb">${photo}</div>
                    <div class="wb-drop__text">
                        <span>${draft.hero_image_data_url ? 'Cover photo added' : 'Drop a photo or click to choose'}</span>
                        <span class="wb-field__hint">PNG, JPG or WebP. Resized automatically.</span>
                    </div>
                    ${draft.hero_image_data_url
                        ? `<button type="button" class="wb-btn wb-btn--ghost" id="wb-hero-remove">Remove</button>`
                        : ''}
                </div>
            `)}

            ${section('Headline', `
                ${field('Eyebrow label', 'hero_eyebrow', draft.hero_eyebrow, 'e.g. Est. 1998 · Excellence and character')}
                ${field('Headline', 'hero_title', draft.hero_title, 'e.g. Welcome to St Jude’s Academy', 'Required')}
                <div class="wb-field">
                    <span class="wb-field__label">Mission statement</span>
                    <div id="wb-rte-hero-subtitle"></div>
                </div>
                <div class="wb-grid-2">
                    ${field('Primary button', 'primary_cta_label', draft.primary_cta_label, 'School portal sign in')}
                    ${field('Secondary button', 'secondary_cta_label', draft.secondary_cta_label, 'Explore academics')}
                </div>
            `)}

            ${section('About', `
                ${field('About heading', 'about_heading', draft.about_heading, 'Rooted in tradition, prepared for tomorrow.')}
                <div class="wb-field">
                    <span class="wb-field__label">Story and values</span>
                    <div id="wb-rte-about-text"></div>
                </div>
            `)}

            ${section('Head of school', `
                <div class="wb-field">
                    <span class="wb-field__label">Welcome message</span>
                    <div id="wb-rte-principal-quote"></div>
                </div>
                <div class="wb-grid-2">
                    ${field('Name', 'principal_name', draft.principal_name, 'Dr Grace Danjuma')}
                    ${field('Title', 'principal_title', draft.principal_title, 'Head of school')}
                </div>
            `)}`;
    }

    // ------------------------------------------------------------------
    // Cards tab: repeaters
    // ------------------------------------------------------------------
    function renderCardsTab() {
        const statRows = draft.stats.map((st, idx) => repeatItem('stats', idx, 'metric', `
            <div class="wb-grid-stat">
                ${listInput('stats', idx, 'value', st.value, '99%', 'Value')}
                ${listInput('stats', idx, 'label', st.label, 'University placement rate', 'Label')}
            </div>`, false)).join('');

        const featureRows = draft.features.map((ft, idx) => repeatItem('features', idx, 'pillar', `
            <div class="wb-grid-3">
                ${listSelect('features', idx, 'icon', ft.icon, PROGRAM_ICON_OPTIONS, 'Icon')}
                ${listInput('features', idx, 'badge', ft.badge, 'STEM', 'Tag')}
                ${listInput('features', idx, 'title', ft.title, 'Olympic athletics pavilion', 'Title')}
            </div>
            ${listArea('features', idx, 'description', ft.description, 'One or two sentences about this facility or strength.', 'Description')}`)).join('');

        const programRows = draft.programs.map((p, idx) => repeatItem('programs', idx, 'programme', `
            <div class="wb-grid-2">
                ${listSelect('programs', idx, 'icon', p.icon, PROGRAM_ICON_OPTIONS, 'Icon')}
                ${listInput('programs', idx, 'title', p.title, 'Programme title', 'Title')}
            </div>
            ${listArea('programs', idx, 'description', p.description, 'What students learn here.', 'Description')}`)).join('');

        const quoteRows = draft.testimonials.map((t, idx) => repeatItem('testimonials', idx, 'quote', `
            ${listArea('testimonials', idx, 'quote', t.quote, 'What does this family say?', 'Quote')}
            <div class="wb-grid-3">
                ${listInput('testimonials', idx, 'author', t.author, 'Dr Sarah Al-Mansour', 'Name')}
                ${listInput('testimonials', idx, 'role', t.role, 'Parent, Class of 2025', 'Role')}
                <label class="wb-field">
                    <span class="wb-field__label">Stars</span>
                    <select class="wb-input" data-list="testimonials" data-idx="${idx}" data-prop="rating">
                        ${[5, 4, 3].map((n) => `<option value="${n}" ${t.rating === n ? 'selected' : ''}>${n} stars</option>`).join('')}
                    </select>
                </label>
            </div>`)).join('');

        return `
            ${section('Metrics', `
                ${repeatHeader('Highlight metrics', 'Shown in a bar under the hero. Drag to reorder.', 'stats', 'Add metric', draft.stats.length, LIMITS.stats)}
                <div class="lobey-sortable-list wb-list" data-sortable="stats">${statRows || emptyState('No metrics yet.')}</div>
            `)}
            ${section('Pillars', `
                ${repeatHeader('Campus pillars', 'Facilities and strengths families care about.', 'features', 'Add pillar', draft.features.length, LIMITS.features)}
                <div class="lobey-sortable-list wb-list" data-sortable="features">${featureRows || emptyState('No pillars yet.')}</div>
            `)}
            ${section('Programmes', `
                ${repeatHeader('Academic programmes', 'Subjects, divisions and departments.', 'programs', 'Add programme', draft.programs.length, LIMITS.programs)}
                <label class="wb-toggle">
                    <input type="checkbox" id="wb-show-stages" ${draft.sections.show_curriculum_stages ? 'checked' : ''} />
                    <span>Include the curriculum stages panel</span>
                </label>
                <div class="lobey-sortable-list wb-list" data-sortable="programs">${programRows || emptyState('No programmes yet.')}</div>
            `)}
            ${section('Testimonials', `
                ${repeatHeader('Voices', 'Quotes from parents, alumni and scholars.', 'testimonials', 'Add quote', draft.testimonials.length, LIMITS.testimonials)}
                <div class="lobey-sortable-list wb-list" data-sortable="testimonials">${quoteRows || emptyState('No quotes yet.')}</div>
            `)}`;
    }

    // ------------------------------------------------------------------
    // Layout tab
    // ------------------------------------------------------------------
    function renderLayoutTab() {
        const order = draft.section_order;
        const rows = order.map((id, idx) => {
            const meta = SECTION_LABELS[id];
            if (!meta) return '';
            const on = Boolean(draft.sections[meta.key]);
            return `
                <div class="lobey-sort-item wb-item wb-item--slim ${on ? '' : 'is-off'}" data-sort-item data-sort-index="${idx}">
                    <button type="button" class="lobey-drag-handle wb-grip" data-drag-handle aria-label="Drag ${escapeHtml(meta.label)}">
                        <i class="fa-solid fa-grip-vertical" aria-hidden="true"></i>
                    </button>
                    <span class="wb-item__label">${escapeHtml(meta.label)}</span>
                    <button type="button" class="wb-icon-btn" data-move="section_order" data-idx="${idx}" data-dir="-1"
                        ${idx === 0 ? 'disabled' : ''} aria-label="Move ${escapeHtml(meta.label)} up">
                        <i class="fa-solid fa-arrow-up" aria-hidden="true"></i>
                    </button>
                    <button type="button" class="wb-icon-btn" data-move="section_order" data-idx="${idx}" data-dir="1"
                        ${idx === order.length - 1 ? 'disabled' : ''} aria-label="Move ${escapeHtml(meta.label)} down">
                        <i class="fa-solid fa-arrow-down" aria-hidden="true"></i>
                    </button>
                    <label class="wb-switch">
                        <input type="checkbox" data-section-key="${meta.key}" ${on ? 'checked' : ''}
                            aria-label="Show ${escapeHtml(meta.label)}" />
                        <span></span>
                    </label>
                </div>`;
        }).join('');

        const toggle = (key, label, on) => `
            <div class="lobey-sort-item wb-item wb-item--slim ${on ? '' : 'is-off'}">
                <span class="wb-item__label">${escapeHtml(label)}</span>
                <label class="wb-switch">
                    <input type="checkbox" data-section-key="${key}" ${on ? 'checked' : ''} aria-label="Show ${escapeHtml(label)}" />
                    <span></span>
                </label>
            </div>`;

        return `
            ${section('Sections', `
                <div class="lobey-sortable-list wb-list" data-sortable="section_order" id="wb-section-list">${rows}</div>
            `, 'Drag or use the arrows to reorder. Switch off anything you don’t need.')}
            ${section('Extras', `
                ${toggle('show_admissions', 'Admissions banner', draft.sections.show_admissions)}
                ${toggle('show_principal', 'Head of school welcome', draft.sections.show_principal)}
                ${toggle('admissions_open', 'Admissions are open', draft.admissions_open)}
            `)}`;
    }

    // ------------------------------------------------------------------
    // News & contact tab
    // ------------------------------------------------------------------
    function renderContactTab() {
        const newsRows = draft.announcements.map((item, idx) => repeatItem('announcements', idx, 'notice', `
            <div class="wb-grid-3">
                ${listInput('announcements', idx, 'tag', item.tag, 'Admissions', 'Tag')}
                <label class="wb-field wb-field--span2">
                    <span class="wb-field__label">Headline</span>
                    <input type="text" class="wb-input" data-list="announcements" data-idx="${idx}" data-prop="title"
                        value="${escapeHtml(item.title)}" placeholder="Entrance assessment registration open" />
                </label>
            </div>
            <div class="wb-field">
                <span class="wb-field__label">Details</span>
                <div class="wb-rte-host" data-news-rte="${idx}"></div>
            </div>`)).join('');

        return `
            ${section('Notices', `
                ${repeatHeader('Campus news', 'Shown on the bulletin board. Drag to reorder.', 'announcements', 'Add notice', draft.announcements.length, LIMITS.announcements)}
                <div class="lobey-sortable-list wb-list" data-sortable="announcements">${newsRows || emptyState('No notices yet.')}</div>
            `)}

            ${section('Admissions', `
                ${field('Headline', 'admissions_title', draft.admissions_title, 'Admissions open for 2026/2027')}
                <div class="wb-field">
                    <span class="wb-field__label">Notice details</span>
                    <div id="wb-rte-admissions-note"></div>
                </div>
                ${field('Button label', 'admissions_cta', draft.admissions_cta, 'Apply for enrolment')}
            `)}

            ${section('Contact', `
                ${field('Heading', 'contact_heading', draft.contact_heading, 'Visit our campus')}
                ${field('Opening hours', 'contact_hours', draft.contact_hours, 'Monday – Friday, 7:30 AM – 4:00 PM')}
                ${field('Address', 'contact_address', draft.contact_address, 'Leave blank to use school branding')}
                <div class="wb-grid-2">
                    ${field('Phone', 'contact_phone', draft.contact_phone, 'Leave blank to use branding')}
                    ${field('Email', 'contact_email', draft.contact_email, 'Leave blank to use branding')}
                </div>
                <div class="wb-field">
                    <span class="wb-field__label">Footer note</span>
                    <div id="wb-rte-footer-note"></div>
                </div>
            `)}`;
    }

    // ------------------------------------------------------------------
    // Panel render and binding. Tab changes and structural edits rebuild
    // the panel; keystrokes never do.
    // ------------------------------------------------------------------
    function destroyEditors() {
        editors.forEach((ed) => ed?.destroy?.());
        editors = [];
    }

    function renderPanel() {
        const panel = bodyEl.querySelector('#wb-panel');
        if (!panel) return;

        destroyEditors();
        choices = {};

        bodyEl.querySelectorAll('[data-tab]').forEach((btn) => {
            const on = btn.dataset.tab === activeTab;
            btn.classList.toggle('is-on', on);
            btn.setAttribute('aria-selected', String(on));
            btn.tabIndex = on ? 0 : -1;
        });

        const renderers = {
            theme: renderThemeTab,
            hero: renderHeroTab,
            cards: renderCardsTab,
            layout: renderLayoutTab,
            contact: renderContactTab
        };
        panel.innerHTML = renderers[activeTab]();
        panel.scrollTop = 0;
        bindPanel(panel);
        mountEditors(panel);
    }

    function bindPanel(panel) {
        // Free-text fields
        panel.querySelectorAll('[data-field]').forEach((el) => {
            el.addEventListener('input', () => {
                draft[el.dataset.field] = el.value;
                schedulePreview();
            });
        });

        // List inputs (metrics, pillars, programmes, quotes, notices)
        panel.querySelectorAll('[data-list][data-prop]').forEach((el) => {
            const handler = () => {
                const item = draft[el.dataset.list]?.[Number(el.dataset.idx)];
                if (!item) return;
                item[el.dataset.prop] = el.dataset.prop === 'rating' ? parseInt(el.value, 10) : el.value;
                schedulePreview();
            };
            el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input', handler);
        });

        // Choices: segmented buttons update in place, menus open openMenu
        panel.querySelectorAll('[data-choice-id]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const key = btn.dataset.choiceKey;
                draft[key] = btn.dataset.choiceId;
                btn.parentElement.querySelectorAll('.wb-seg__item').forEach((b) => {
                    const on = b === btn;
                    b.classList.toggle('is-on', on);
                    b.setAttribute('aria-checked', String(on));
                });
                schedulePreview();
            });
        });

        panel.querySelectorAll('[data-choice-menu]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const key = btn.dataset.choiceKey;
                openMenu({
                    trigger: btn,
                    width: Math.max(btn.offsetWidth, 220),
                    items: choices[key].map((o) => ({
                        label: o.label,
                        icon: o.id === draft[key] ? 'check' : 'minus',
                        onSelect: () => {
                            draft[key] = o.id;
                            const selVal = btn.querySelector('.wb-select__value'); if (selVal) selVal.textContent = o.label;
                            schedulePreview();
                        }
                    }))
                });
            });
        });

        // Theme filter and theme cards
        panel.querySelectorAll('[data-filter]').forEach((btn) => {
            btn.addEventListener('click', () => {
                themeFilter = btn.dataset.filter;
                renderPanel();
            });
        });

        panel.querySelectorAll('[data-preset-id]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const nextId = btn.dataset.presetId;
                if (draft.preset === nextId) return;
                const next = getWebsitePreset(nextId);
                draft.preset = nextId;
                if (next.defaultRadius) draft.border_radius = next.defaultRadius;
                if (next.defaultFontPairing) draft.font_pairing = next.defaultFontPairing;
                if (next.defaultHeroLayout) draft.hero_layout = next.defaultHeroLayout;
                renderPanel();
                renderPreview();
            });
        });

        panel.querySelectorAll('[data-font]').forEach((btn) => {
            btn.addEventListener('click', () => {
                draft.font_pairing = btn.dataset.font;
                panel.querySelectorAll('[data-font]').forEach((b) => {
                    const on = b === btn;
                    b.classList.toggle('is-selected', on);
                    b.setAttribute('aria-pressed', String(on));
                });
                schedulePreview();
            });
        });

        // Colour
        panel.querySelectorAll('[data-colour-key]').forEach((btn) => {
            btn.addEventListener('click', () => {
                if (btn.dataset.colourKey === 'accent') draft.accent_color = btn.dataset.hex;
                else draft.secondary_accent_color = btn.dataset.hex;
                renderPanel();
                renderPreview();
            });
        });
        panel.querySelectorAll('[data-reset-colour]').forEach((btn) => {
            btn.addEventListener('click', () => {
                if (btn.dataset.resetColour === 'accent') draft.accent_color = '';
                else draft.secondary_accent_color = '';
                renderPanel();
                renderPreview();
            });
        });
        panel.querySelector('#wb-accent-picker')?.addEventListener('input', (e) => {
            draft.accent_color = e.target.value;
            schedulePreview();
        });
        panel.querySelector('#wb-secondary-picker')?.addEventListener('input', (e) => {
            draft.secondary_accent_color = e.target.value;
            schedulePreview();
        });

        // Destructive actions need a second click
        panel.querySelector('#wb-sample-copy')?.addEventListener('click', (e) => {
            armThen('sample', e.currentTarget, 'Click again to replace', loadSampleCopy);
        });
        const reset = panel.querySelector('#wb-reset-theme');
        if (reset) bindLongPressButton(reset, resetThemeStyling);

        // Section toggles, arrow moves and sortable lists
        panel.querySelectorAll('[data-section-key]').forEach((chk) => {
            chk.addEventListener('change', () => {
                const key = chk.dataset.sectionKey;
                if (key === 'admissions_open') draft.admissions_open = chk.checked;
                else draft.sections[key] = chk.checked;
                chk.closest('.wb-item')?.classList.toggle('is-off', !chk.checked);
                schedulePreview();
            });
        });

        panel.querySelectorAll('[data-move]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const idx = Number(btn.dataset.idx);
                const to = idx + Number(btn.dataset.dir);
                if (to < 0 || to >= draft.section_order.length) return;
                arrayMove(draft.section_order, idx, to);
                renderPanel();
                schedulePreview();
            });
        });

        panel.querySelector('#wb-show-stages')?.addEventListener('change', (e) => {
            draft.sections.show_curriculum_stages = e.target.checked;
            schedulePreview();
        });

        panel.querySelectorAll('[data-sortable]').forEach((root) => {
            const key = root.dataset.sortable;
            bindSortableList(root, {
                onReorder: (from, to) => {
                    arrayMove(draft[key], from, to);
                    renderPanel();
                    schedulePreview();
                }
            });
        });

        // Repeaters: add, and the per-item menu
        panel.querySelectorAll('[data-add]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const key = btn.dataset.add;
                const spec = REPEATERS[key];
                if (!spec || draft[key].length >= spec.max) return;
                draft[key].push(spec.make());
                renderPanel();
                schedulePreview();
                bodyEl.querySelector(`[data-list="${key}"][data-idx="${draft[key].length - 1}"]`)?.focus();
            });
        });

        panel.querySelectorAll('[data-menu-list]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const key = btn.dataset.menuList;
                const idx = Number(btn.dataset.menuIdx);
                const arr = draft[key];
                const noun = REPEATERS[key]?.noun || 'Item';
                openMenu({
                    trigger: btn,
                    width: 190,
                    items: [
                        { label: 'Move up', icon: 'arrow-up', disabled: idx === 0,
                            onSelect: () => { arrayMove(arr, idx, idx - 1); renderPanel(); schedulePreview(); } },
                        { label: 'Move down', icon: 'arrow-down', disabled: idx === arr.length - 1,
                            onSelect: () => { arrayMove(arr, idx, idx + 1); renderPanel(); schedulePreview(); } },
                        { type: 'divider' },
                        { label: `Remove ${noun.toLowerCase()}`, icon: 'trash-can', danger: true,
                            onSelect: () => { arr.splice(idx, 1); renderPanel(); schedulePreview(); } }
                    ]
                });
            });
        });

        // Cover photo
        const drop = panel.querySelector('#wb-hero-drop');
        const input = panel.querySelector('#wb-hero-file');
        if (drop && input) {
            bindFileDropzone(drop, {
                inputEl: input,
                acceptMime: ['image/png', 'image/jpeg', 'image/webp'],
                maxBytes: 900000,
                onFileAccepted: (file, dataUrl) => {
                    draft.hero_image_data_url = dataUrl;
                    renderPanel();
                    schedulePreview();
                },
                onError: (msg) => toast.warning('Photo not added', msg)
            });
        }
        panel.querySelector('#wb-hero-remove')?.addEventListener('click', (e) => {
            e.stopPropagation();
            draft.hero_image_data_url = '';
            renderPanel();
            schedulePreview();
        });

    }

    // Rich-text editors own their DOM. They report changes and never trigger a rebuild.
    function mountEditors(panel) {
        const mount = (selector, opts) => {
            const host = panel.querySelector(selector);
            if (host) editors.push(mountRichTextEditor(host, opts));
        };

        mount('#wb-rte-hero-subtitle', {
            value: draft.hero_subtitle, preset: 'compact', minHeight: '72px',
            placeholder: 'Share your school mission or tagline…', ariaLabel: 'Mission statement',
            onChange: (html) => { draft.hero_subtitle = html; schedulePreview(); }
        });
        mount('#wb-rte-about-text', {
            value: draft.about_text, preset: 'full', minHeight: '148px',
            placeholder: 'Tell families about your history, values and academic culture…', ariaLabel: 'Story and values',
            onChange: (html) => { draft.about_text = html; schedulePreview(); }
        });
        mount('#wb-rte-principal-quote', {
            value: draft.principal_quote, preset: 'full', minHeight: '112px',
            placeholder: 'A short welcome from school leadership…', ariaLabel: 'Welcome message',
            onChange: (html) => { draft.principal_quote = html; schedulePreview(); }
        });
        mount('#wb-rte-admissions-note', {
            value: draft.admissions_note, preset: 'compact', minHeight: '68px',
            placeholder: 'Dates, requirements or how to book a tour…', ariaLabel: 'Admissions notice',
            onChange: (html) => { draft.admissions_note = html; schedulePreview(); }
        });
        mount('#wb-rte-footer-note', {
            value: draft.footer_note, preset: 'inline', minHeight: '42px',
            placeholder: 'Accredited member · All rights reserved', ariaLabel: 'Footer note',
            onChange: (html) => { draft.footer_note = html; schedulePreview(); }
        });

        panel.querySelectorAll('[data-news-rte]').forEach((host) => {
            const idx = Number(host.dataset.newsRte);
            const item = draft.announcements[idx];
            if (!item) return;
            editors.push(mountRichTextEditor(host, {
                value: item.summary, preset: 'compact', minHeight: '72px',
                placeholder: 'Brief details…', ariaLabel: `Notice ${idx + 1} details`,
                onChange: (html) => { item.summary = html; schedulePreview(); }
            }));
        });
    }

    // ------------------------------------------------------------------
    // Actions
    // ------------------------------------------------------------------
    function loadSampleCopy() {
        const sample = preset().sampleContent(tenant.school_name || 'Our School');
        Object.assign(draft, {
            hero_eyebrow: sample.hero_eyebrow,
            hero_title: sample.hero_title,
            hero_subtitle: sample.hero_subtitle,
            primary_cta_label: sample.primary_cta_label,
            secondary_cta_label: sample.secondary_cta_label,
            about_heading: sample.about_heading,
            about_text: sample.about_text,
            principal_quote: sample.principal_quote,
            principal_name: sample.principal_name,
            principal_title: sample.principal_title,
            admissions_title: sample.admissions_title,
            admissions_note: sample.admissions_note,
            admissions_cta: sample.admissions_cta,
            contact_heading: sample.contact_heading,
            stats: sample.stats.map((s) => ({ ...s })),
            features: (sample.features || []).map((f) => ({ ...f })),
            programs: sample.programs.map((p) => ({ ...p })),
            testimonials: (sample.testimonials || []).map((t) => ({ ...t })),
            announcements: sample.announcements.map((a) => ({ ...a }))
        });
        renderPanel();
        renderPreview();
        toast.info('Sample copy loaded', `Replaced the text with copy for ${preset().name}.`);
    }

    function resetThemeStyling() {
        const p = preset();
        Object.assign(draft, {
            accent_color: '',
            secondary_accent_color: '',
            color_mode: 'auto',
            surface_shade: 'default',
            font_pairing: p.defaultFontPairing || 'system',
            font_scale: 'normal',
            heading_weight: 'bold',
            border_radius: p.defaultRadius || 'classic',
            card_elevation: 'subtle',
            card_border_style: 'default',
            card_hover_effect: 'lift',
            card_padding: 'comfortable',
            card_icon_style: 'soft_circle',
            section_spacing: 'normal',
            section_divider: 'clean',
            section_backgrounds: 'uniform',
            button_style: 'solid',
            button_radius: 'theme',
            navbar_style: 'sticky_glass',
            footer_style: 'institutional_4col'
        });
        renderPanel();
        renderPreview();
        toast.info('Theme reset', 'Styling is back to this theme’s defaults.');
    }

    async function saveWebsite(saveBtn) {
        if (!draft.hero_title.trim()) {
            toast.warning('Headline required', 'Add a headline before saving.');
            activeTab = 'hero';
            renderPanel();
            return;
        }

        setButtonLoading(saveBtn, true, draft.is_published ? 'Publishing…' : 'Saving…');
        try {
            const payload = {
                ...draft,
                stats: draft.stats.filter((s) => s.value.trim() || s.label.trim()),
                features: draft.features.filter((f) => f.title.trim() || f.description.trim()),
                programs: draft.programs.filter((p) => p.title.trim() || p.description.trim()),
                testimonials: draft.testimonials.filter((t) => t.quote.trim() || t.author.trim()),
                announcements: draft.announcements.filter((a) => a.title.trim() || a.summary.trim())
            };

            const res = await fetch('/api/v1/settings/save', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ website_config: payload })
            });
            if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                throw new Error(err.error || 'Could not save website settings.');
            }

            if (refreshTenantCache) await refreshTenantCache(tenant);
            else tenant.website_config = payload;

            savedSnapshot = JSON.stringify(draft);
            onTenantUpdated?.(tenant);
            syncChrome();
            triggerMicroBurst(saveBtn);

            toast.success(
                draft.is_published ? 'Website published' : 'Draft saved',
                draft.is_published
                    ? `${preset().name} is live at ${tenant.subdomain}.${tenant.base_domain || window.location.hostname.replace(/^[^.]+\./, '') || 'lobey.local'}.`
                    : `${preset().name} is saved and hidden until you publish.`
            );
        } catch (err) {
            toast.error('Save failed', err.message);
        } finally {
            setButtonLoading(saveBtn, false);
        }
    }

    // ------------------------------------------------------------------
    // Fullscreen preview (kept). Escape closes and returns focus.
    // ------------------------------------------------------------------
    function openFullscreenPreview(trigger) {
        if (closeFullscreen) return;

        const overlay = document.createElement('div');
        overlay.className = 'wb-fs';
        overlay.setAttribute('role', 'dialog');
        overlay.setAttribute('aria-modal', 'true');
        overlay.setAttribute('aria-label', 'Full-screen website preview');
        overlay.innerHTML = `
            <div class="wb-fs__bar">
                <div class="wb-fs__title">
                    <span class="wb-status" data-state="${draft.is_published ? 'live' : 'draft'}">${draft.is_published ? 'Live' : 'Draft'}</span>
                    <span class="wb-fs__name">${escapeHtml(preset().name)} · ${escapeHtml(tenant.subdomain)}.${escapeHtml(tenant.base_domain || window.location.hostname.replace(/^[^.]+\./, '') || 'lobey.local')}</span>
                    ${isDirty() ? `<span class="wb-fs__dirty">Unsaved changes</span>` : ''}
                </div>
                <div class="wb-fs__actions">
                    <div class="wb-seg" role="radiogroup" aria-label="Preview size">
                        <button type="button" role="radio" data-fs-vp="desktop" aria-checked="${previewViewport === 'desktop'}"
                            class="wb-seg__item ${previewViewport === 'desktop' ? 'is-on' : ''}">
                            <i class="fa-solid fa-desktop" aria-hidden="true"></i> Desktop
                        </button>
                        <button type="button" role="radio" data-fs-vp="mobile" aria-checked="${previewViewport === 'mobile'}"
                            class="wb-seg__item ${previewViewport === 'mobile' ? 'is-on' : ''}">
                            <i class="fa-solid fa-mobile-screen" aria-hidden="true"></i> Mobile
                        </button>
                    </div>
                    <button type="button" class="wb-btn wb-btn--primary" id="wb-fs-close">Close</button>
                </div>
            </div>
            <div class="wb-fs__stage">
                <div class="wb-fs__frame ${previewViewport === 'mobile' ? 'is-mobile' : ''}" id="wb-fs-frame">
                    ${buildWebsiteMarkup(tenant, draft, { isEmbedded: true })}
                </div>
            </div>`;

        document.body.appendChild(overlay);
        const frame = overlay.querySelector('#wb-fs-frame');
        bindPreviewAnchors(frame);

        const close = () => {
            document.removeEventListener('keydown', onKey);
            overlay.remove();
            closeFullscreen = null;
            trigger?.focus?.();
        };
        const onKey = (e) => { if (e.key === 'Escape') close(); };
        document.addEventListener('keydown', onKey);
        closeFullscreen = close;

        overlay.querySelector('#wb-fs-close').addEventListener('click', close);
        overlay.querySelector('#wb-fs-close').focus();

        overlay.querySelectorAll('[data-fs-vp]').forEach((btn) => {
            btn.addEventListener('click', () => {
                setViewport(btn.dataset.fsVp);
                overlay.querySelectorAll('[data-fs-vp]').forEach((b) => {
                    const on = b === btn;
                    b.classList.toggle('is-on', on);
                    b.setAttribute('aria-checked', String(on));
                });
                frame.classList.toggle('is-mobile', previewViewport === 'mobile');
            });
        });
    }

    function setViewport(viewport) {
        previewViewport = viewport;
        bodyEl.querySelectorAll('[data-vp]').forEach((b) => {
            const on = b.dataset.vp === viewport;
            b.classList.toggle('is-on', on);
            b.setAttribute('aria-checked', String(on));
        });
        bodyEl.querySelector('#wb-live-preview-host')?.classList.toggle('is-mobile', viewport === 'mobile');
    }

    // ------------------------------------------------------------------
    // Shell
    // ------------------------------------------------------------------
    bodyEl.innerHTML = `
        <div class="wb">
            <header class="wb-top">
                <div class="wb-top__title">
                    <h2 class="wb-h2">Website</h2>
                    <span class="wb-status" data-wb="status" data-state="${draft.is_published ? 'live' : 'draft'}">${draft.is_published ? 'Live' : 'Draft'}</span>
                    <span class="wb-dirty" data-wb="dirty" hidden>Unsaved changes</span>
                </div>
                <div class="wb-top__actions">
                    <label class="wb-toggle wb-toggle--inline">
                        <input type="checkbox" id="wbPublishSwitch" ${draft.is_published ? 'checked' : ''} />
                        <span>Publish</span>
                    </label>
                    <button type="button" class="wb-btn wb-btn--ghost" id="wb-open-fullscreen">Full preview</button>
                    <button type="button" class="wb-btn wb-btn--primary" id="wb-save-btn">Save</button>
                </div>
            </header>

            <div class="wb-body">
                <div class="wb-controls">
                    <nav class="wb-tabs" role="tablist" aria-label="Website sections">
                        ${TABS.map((t) => `
                            <button type="button" role="tab" class="wb-tab" data-tab="${t.id}"
                                aria-selected="${activeTab === t.id}" tabindex="${activeTab === t.id ? 0 : -1}">
                                <i class="fa-solid ${t.icon}" aria-hidden="true"></i><span>${escapeHtml(t.label)}</span>
                            </button>`).join('')}
                    </nav>
                    <div class="wb-panel" id="wb-panel" role="tabpanel"></div>
                </div>

                <div class="wb-preview">
                    <div class="wb-preview__bar">
                        <span class="wb-preview__url">${escapeHtml(tenant.subdomain)}.${escapeHtml(tenant.base_domain || window.location.hostname.replace(/^[^.]+\./, '') || 'lobey.local')}</span>
                        <span class="wb-preview__preset" data-wb="preset-name">${escapeHtml(preset().name)}</span>
                        <span id="wb-preview-badge"></span>
                        <div class="wb-seg" role="radiogroup" aria-label="Preview size">
                            <button type="button" role="radio" class="wb-seg__item is-on" data-vp="desktop" aria-checked="true" aria-label="Desktop preview">
                                <i class="fa-solid fa-desktop" aria-hidden="true"></i>
                            </button>
                            <button type="button" role="radio" class="wb-seg__item" data-vp="mobile" aria-checked="false" aria-label="Mobile preview">
                                <i class="fa-solid fa-mobile-screen" aria-hidden="true"></i>
                            </button>
                        </div>
                    </div>
                    <div class="wb-preview__stage" id="wb-preview-stage">
                        <div class="wb-preview__frame" id="wb-live-preview-host"></div>
                    </div>
                </div>
            </div>
        </div>`;

    // Shell bindings
    bodyEl.querySelector('#wbPublishSwitch')?.addEventListener('change', (e) => {
        draft.is_published = e.target.checked;
        schedulePreview();
    });
    bodyEl.querySelector('#wb-open-fullscreen')?.addEventListener('click', (e) => openFullscreenPreview(e.currentTarget));
    bodyEl.querySelector('#wb-save-btn')?.addEventListener('click', (e) => saveWebsite(e.currentTarget));

    bodyEl.querySelectorAll('[data-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
            activeTab = btn.dataset.tab;
            renderPanel();
        });
    });

    // Arrow keys move between tabs (WAI-ARIA tabs pattern)
    bodyEl.querySelector('.wb-tabs')?.addEventListener('keydown', (e) => {
        const ids = TABS.map((t) => t.id);
        const i = ids.indexOf(activeTab);
        const next = {
            ArrowRight: ids[(i + 1) % ids.length],
            ArrowLeft: ids[(i - 1 + ids.length) % ids.length],
            Home: ids[0],
            End: ids[ids.length - 1]
        }[e.key];
        if (!next) return;
        e.preventDefault();
        activeTab = next;
        renderPanel();
        bodyEl.querySelector(`[data-tab="${next}"]`)?.focus();
    });

    bodyEl.querySelectorAll('[data-vp]').forEach((btn) => {
        btn.addEventListener('click', () => setViewport(btn.dataset.vp));
    });

    // Ctrl/Cmd+S saves while the studio is mounted
    const onSaveShortcut = (e) => {
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's' && bodyEl.isConnected) {
            e.preventDefault();
            bodyEl.querySelector('#wb-save-btn')?.click();
        }
    };
    document.addEventListener('keydown', onSaveShortcut);

    // Warn before leaving with unsaved changes
    const onBeforeUnload = (e) => {
        if (!bodyEl.isConnected) {
            window.removeEventListener('beforeunload', onBeforeUnload);
            return;
        }
        if (isDirty()) {
            e.preventDefault();
            e.returnValue = '';
        }
    };
    window.addEventListener('beforeunload', onBeforeUnload);

    renderPanel();
    renderPreview();

    // Teardown for route changes
    return () => {
        clearTimeout(previewTimer);
        clearTimeout(confirmTimer);
        destroyEditors();
        closeFullscreen?.();
        document.removeEventListener('keydown', onSaveShortcut);
        window.removeEventListener('beforeunload', onBeforeUnload);
    };
}