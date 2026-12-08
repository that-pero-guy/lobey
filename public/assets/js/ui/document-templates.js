/**
 * Lobey OS - Unified Customizable Document Template Engine
 * Single source of truth for Document Branding, Fee Receipts, Termly Report Cards,
 * and Official Letterheads across Settings Preview, Bursary, Checkout, and Report Cards.
 */
import { escapeHtml, formatCurrency } from './components.js';
import { renderRichHtml, isRichTextEmpty } from './rich-editor.js';

export const DEFAULT_OFFICIAL_LETTER_HTML = `<p><strong>Date:</strong> {{date}}</p><p><strong>Dear Parents &amp; Guardians,</strong></p><p>We are pleased to share this official communication from <strong>{{school_name}}</strong> for the <strong>{{academic_year}} ({{term_label}})</strong> academic session.</p><ul><li>All academic and co-curricular schedules remain on track.</li><li>Please contact the administrative registry for any enquiries.</li></ul><p>Thank you for your continued partnership in your child's education.</p>`;

export const DEFAULT_RECEIPT_BLOCKS = [
    { id: 'header', type: 'header', label: 'School Letterhead & Crest', enabled: true },
    { id: 'title_bar', type: 'title_bar', label: 'Receipt Title & Serial Badge', enabled: true },
    { id: 'intro_notice', type: 'intro_notice', label: 'Payment Notice / Terms', enabled: true },
    { id: 'payer_meta', type: 'payer_meta', label: 'Student & Payment Details', enabled: true },
    { id: 'amount_box', type: 'amount_box', label: 'Amount Paid Highlight', enabled: true },
    { id: 'balance_row', type: 'balance_row', label: 'Outstanding Balance Row', enabled: true },
    { id: 'signatory', type: 'signatory', label: 'Footer & Authorized Signatory', enabled: true }
];

export const DEFAULT_REPORT_CARD_BLOCKS = [
    { id: 'header', type: 'header', label: 'School Letterhead & Crest', enabled: true },
    { id: 'banner', type: 'banner', label: 'Report Policy / Intro Banner', enabled: true },
    { id: 'student_profile', type: 'student_profile', label: 'Student Profile & Attendance Grid', enabled: true },
    { id: 'scores_table', type: 'scores_table', label: 'Subjects & Continuous Assessment Table', enabled: true },
    { id: 'grading_key', type: 'grading_key', label: 'Grading Scale Legend', enabled: true },
    { id: 'remarks', type: 'remarks', label: 'Teacher & Principal Remarks', enabled: true },
    { id: 'signatory', type: 'signatory', label: 'Footer & Authorized Signatory', enabled: true }
];

export const DOCUMENT_FONT_STACKS = {
    sans: "-apple-system, BlinkMacSystemFont, 'Plus Jakarta Sans', 'Segoe UI', sans-serif",
    serif: "Georgia, 'Instrument Serif', 'Times New Roman', serif",
    mono: "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace"
};

function mergeBlocks(savedBlocks, defaultBlocks) {
    if (!Array.isArray(savedBlocks) || savedBlocks.length === 0) {
        return defaultBlocks.map((b) => ({ ...b }));
    }
    const defaultById = new Map(defaultBlocks.map((b) => [b.id, b]));
    const seen = new Set();
    const out = [];

    for (const raw of savedBlocks) {
        if (!raw || typeof raw !== 'object') continue;
        const id = String(raw.id || '').trim();
        if (!id || seen.has(id)) continue;

        if (raw.type === 'custom') {
            seen.add(id);
            out.push({
                id,
                type: 'custom',
                label: String(raw.label || 'Custom Block'),
                html: String(raw.html || ''),
                enabled: raw.enabled !== false
            });
        } else if (defaultById.has(id)) {
            seen.add(id);
            const def = defaultById.get(id);
            out.push({
                ...def,
                enabled: raw.enabled !== false
            });
        }
    }

    // Ensure any newly introduced default block is appended
    for (const def of defaultBlocks) {
        if (!seen.has(def.id)) {
            out.push({ ...def });
        }
    }
    return out;
}

/**
 * Normalize a tenant's document_branding object with all receipt & report card defaults.
 */
export function normalizeDocumentBranding(raw = {}) {
    const src = (raw && typeof raw === 'object') ? raw : {};
    const rcRaw = (src.receipt_config && typeof src.receipt_config === 'object') ? src.receipt_config : {};
    const repRaw = (src.report_card_config && typeof src.report_card_config === 'object') ? src.report_card_config : {};

    return {
        motto: src.motto ?? '',
        address: src.address ?? '',
        phone: src.phone ?? '',
        email: src.email ?? '',
        logo_data_url: src.logo_data_url ?? '',
        signature_data_url: src.signature_data_url ?? '',
        logo_size: ['sm', 'md', 'lg'].includes(src.logo_size) ? src.logo_size : 'md',
        font_family: ['sans', 'serif', 'mono'].includes(src.font_family) ? src.font_family : 'sans',
        header_alignment: ['left', 'center', 'split'].includes(src.header_alignment) ? src.header_alignment : 'left',
        accent_color: /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(String(src.accent_color || '')) ? src.accent_color : '#111827',
        watermark_enabled: Boolean(src.watermark_enabled),
        watermark_text: String(src.watermark_text || 'OFFICIAL'),
        signatory_name: src.signatory_name ?? '',
        signatory_title: src.signatory_title ?? 'Principal / Bursar',
        letterhead_header_html: src.letterhead_header_html ?? '',
        receipt_intro_html: src.receipt_intro_html ?? '',
        receipt_footer: src.receipt_footer ?? 'Official computer-generated receipt. Valid without alteration.',
        report_card_header_html: src.report_card_header_html ?? '',
        report_card_principal_default_html: src.report_card_principal_default_html ?? '',
        report_card_footer_html: src.report_card_footer_html ?? '',
        official_letter_template_html: src.official_letter_template_html || DEFAULT_OFFICIAL_LETTER_HTML,

        receipt_config: {
            title: String(rcRaw.title || 'OFFICIAL FEE RECEIPT'),
            style: ['classic', 'minimal', 'executive', 'thermal'].includes(rcRaw.style) ? rcRaw.style : 'classic',
            fields: Object.assign({
                show_admission_no: true,
                show_class_arm: true,
                show_session_term: true,
                show_description: true,
                show_channel: true,
                show_reference: true,
                show_issued_date: true,
                show_balance_after: true,
                show_paid_stamp: true,
                show_signature_line: true
            }, rcRaw.fields || {}),
            blocks: mergeBlocks(rcRaw.blocks, DEFAULT_RECEIPT_BLOCKS)
        },

        report_card_config: {
            title: String(repRaw.title || 'TERMLY ACADEMIC REPORT CARD'),
            style: ['classic', 'minimal', 'executive', 'compact'].includes(repRaw.style) ? repRaw.style : 'classic',
            next_term_begins: String(repRaw.next_term_begins || ''),
            profile_fields: Object.assign({
                show_admission_no: true,
                show_class_arm: true,
                show_position: true,
                show_average: true,
                show_total_score: true,
                show_attendance: true,
                show_curriculum: true
            }, repRaw.profile_fields || {}),
            table_columns: Object.assign({
                show_ca_breakdown: true,
                show_class_avg: true,
                show_high_low: true,
                show_subject_pos: true,
                show_grade: true,
                show_subject_remark: true
            }, repRaw.table_columns || {}),
            extras: Object.assign({
                show_grading_key: true,
                show_teacher_remark: true,
                show_principal_remark: true,
                show_next_term_date: true,
                show_signature_line: true
            }, repRaw.extras || {}),
            blocks: mergeBlocks(repRaw.blocks, DEFAULT_REPORT_CARD_BLOCKS)
        }
    };
}

function getCrestPx(logoSize) {
    if (logoSize === 'sm') return 38;
    if (logoSize === 'lg') return 68;
    return 52;
}

function ordinalNum(n) {
    if (!n || Number.isNaN(Number(n))) return '\u2014';
    const s = ['th', 'st', 'nd', 'rd'];
    const v = n % 100;
    return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

function fmtScoreVal(n) {
    const v = Number(n);
    if (Number.isNaN(v)) return '\u2014';
    return v.toFixed(1).replace(/\.0$/, '');
}

/**
 * Shared printable white-paper CSS for Receipts, Report Cards, and Letters
 */
export function buildSharedDocumentCss(branding, { maxWidth = '760px', isThermal = false, isCompact = false } = {}) {
    const accent = branding.accent_color || '#111827';
    const fontStack = DOCUMENT_FONT_STACKS[branding.font_family] || DOCUMENT_FONT_STACKS.sans;
    const crestPx = getCrestPx(branding.logo_size);
    const pad = isThermal ? '16px' : (isCompact ? '18px' : '26px');

    return `
    .doc-sheet {
        position: relative;
        width: 100%;
        max-width: ${isThermal ? '340px' : maxWidth};
        margin: 0 auto;
        background: #fff;
        color: #111827;
        font-family: ${fontStack};
        border: 1px solid #d4d4d8;
        border-radius: ${isThermal ? '4px' : '8px'};
        padding: ${pad};
        overflow: hidden;
        box-sizing: border-box;
        overflow-wrap: break-word;
    }
    .doc-sheet--minimal { border-color: #e4e4e7; }
    .doc-sheet--executive .doc-hdr {
        background: ${escapeHtml(accent)};
        color: #fff;
        margin: -${pad} -${pad} 16px;
        padding: ${isCompact ? '16px 18px' : '20px 26px'};
        border-bottom: none;
    }
    .doc-sheet--executive .doc-school { color: #fff; }
    .doc-sheet--executive .doc-motto,
    .doc-sheet--executive .doc-meta { color: rgba(255,255,255,0.82); }
    .doc-sheet--executive .doc-badge { background: rgba(255,255,255,0.14); border-color: rgba(255,255,255,0.28); color: #fff; }
    .doc-sheet--thermal { font-size: 11.5px; }
    .doc-sheet--compact { font-size: 11px; }

    .doc-watermark {
        position: absolute;
        inset: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        pointer-events: none;
        user-select: none;
        font-size: ${isThermal ? '32px' : '58px'};
        font-weight: 800;
        letter-spacing: 0.16em;
        text-transform: uppercase;
        color: ${escapeHtml(accent)};
        opacity: 0.055;
        transform: rotate(-28deg);
        z-index: 0;
    }
    .doc-content { position: relative; z-index: 1; min-width: 0; max-width: 100%; }

    .doc-hdr {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 12px 14px;
        border-bottom: 2px solid ${escapeHtml(accent)};
        padding-bottom: 14px;
        margin-bottom: 16px;
    }
    .doc-hdr--center {
        flex-direction: column;
        text-align: center;
    }
    .doc-hdr--center .doc-hdr-left {
        flex-direction: column;
        text-align: center;
    }
    .doc-hdr-left {
        display: flex;
        align-items: center;
        gap: 12px;
        min-width: 0;
        flex: 1 1 200px;
    }
    .doc-hdr-left > div {
        min-width: 0;
        max-width: 100%;
    }
    .doc-crest {
        width: ${crestPx}px;
        height: ${crestPx}px;
        max-width: 100%;
        object-fit: contain;
        flex-shrink: 0;
    }
    .doc-school {
        font-size: ${isThermal ? '15px' : '19px'};
        font-weight: 700;
        color: ${escapeHtml(accent)};
        margin: 0 0 2px;
        line-height: 1.2;
        overflow-wrap: break-word;
    }
    .doc-motto {
        font-style: italic;
        font-size: 11.5px;
        color: #52525b;
        margin-bottom: 2px;
        overflow-wrap: break-word;
    }
    .doc-meta {
        font-size: 11px;
        color: #52525b;
        line-height: 1.4;
        overflow-wrap: anywhere;
    }
    .doc-badge {
        font-family: 'JetBrains Mono', ui-monospace, monospace;
        font-size: 11.5px;
        padding: 4px 10px;
        border: 1px solid #d4d4d8;
        border-radius: 4px;
        background: #f8f8fa;
        color: #111827;
        max-width: 100%;
        overflow-wrap: anywhere;
        flex-shrink: 0;
    }
    .doc-title-bar {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 10px;
        margin-bottom: 14px;
        flex-wrap: wrap;
    }
    .doc-title-label {
        font-size: ${isThermal ? '12px' : '13px'};
        font-weight: 700;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        color: ${escapeHtml(accent)};
    }
    .doc-paid-stamp {
        display: inline-block;
        padding: 2px 9px;
        border: 1.5px solid #15803d;
        color: #15803d;
        border-radius: 4px;
        font-size: 10.5px;
        font-weight: 700;
        letter-spacing: 0.1em;
        text-transform: uppercase;
    }
    .doc-box {
        background: #f8f8fa;
        border: 1px solid #e4e4e7;
        border-radius: 6px;
        padding: 10px 12px;
        margin-bottom: 14px;
        font-size: 12px;
        line-height: 1.55;
        color: #27272a;
    }
    .doc-box-title {
        font-size: 10.5px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: ${escapeHtml(accent)};
        margin-bottom: 4px;
    }
    .doc-rich { min-width: 0; max-width: 100%; overflow-wrap: break-word; }
    .doc-rich p { margin: 0 0 6px; }
    .doc-rich p:last-child { margin-bottom: 0; }
    .doc-rich ul, .doc-rich ol { margin: 4px 0 6px; padding-left: 18px; }
    .doc-rich blockquote { border-left: 3px solid ${escapeHtml(accent)}; padding-left: 10px; margin: 6px 0; font-style: italic; color: #3f3f46; }
    .doc-rich a { color: ${escapeHtml(accent)}; text-decoration: underline; overflow-wrap: anywhere; }
    .doc-rich img { max-width: 100%; height: auto; }

    .doc-kv-row {
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        gap: 4px 12px;
        padding: ${isThermal ? '5px 0' : '7px 0'};
        border-bottom: 1px dashed #e4e4e7;
        font-size: ${isThermal ? '11.5px' : '12.5px'};
    }
    .doc-kv-row:last-child { border-bottom: none; }
    .doc-kv-k { color: #52525b; }
    .doc-kv-v { font-weight: 600; text-align: right; color: #111827; min-width: 0; max-width: 100%; overflow-wrap: anywhere; }

    .doc-total-box {
        margin: 14px 0;
        padding: ${isThermal ? '10px 12px' : '13px 15px'};
        background: #f4f4f5;
        border-left: 4px solid ${escapeHtml(accent)};
        border-radius: 6px;
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        align-items: center;
        gap: 6px 12px;
        font-size: ${isThermal ? '14px' : '16px'};
        font-weight: 700;
        color: ${escapeHtml(accent)};
        overflow-wrap: anywhere;
    }
    .doc-profile-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(125px, 1fr));
        gap: 8px;
        margin-bottom: 14px;
        font-size: 11.5px;
        background: #f8f8fa;
        padding: 10px 12px;
        border-radius: 6px;
        border: 1px solid #e4e4e7;
    }
    .doc-profile-grid > div { min-width: 0; }
    .doc-profile-grid .k { color: #71717a; font-size: 9.5px; text-transform: uppercase; letter-spacing: 0.04em; }
    .doc-profile-grid .v { font-weight: 600; color: #111827; margin-top: 2px; overflow-wrap: anywhere; }
    .doc-mono { font-family: 'JetBrains Mono', ui-monospace, monospace; }

    .doc-table-wrap {
        width: 100%;
        max-width: 100%;
        overflow-x: auto;
        -webkit-overflow-scrolling: touch;
        margin-bottom: 14px;
    }
    .doc-table { width: 100%; border-collapse: collapse; font-size: ${isCompact ? '10.5px' : '11.5px'}; margin-bottom: 0; }
    .doc-table th {
        text-align: left;
        padding: ${isCompact ? '5px 5px' : '7px 6px'};
        background: #f4f4f5;
        border-bottom: 1px solid #d4d4d8;
        font-size: 9.5px;
        text-transform: uppercase;
        color: #52525b;
    }
    .doc-table td {
        padding: ${isCompact ? '5px 5px' : '7px 6px'};
        border-bottom: 1px solid #e4e4e7;
        color: #111827;
    }
    .doc-table .num { text-align: center; font-family: 'JetBrains Mono', ui-monospace, monospace; }

    .doc-grade-key {
        display: flex;
        flex-wrap: wrap;
        gap: 8px 14px;
        padding: 8px 12px;
        background: #f8f8fa;
        border: 1px solid #e4e4e7;
        border-radius: 6px;
        font-size: 10.5px;
        color: #52525b;
        margin-bottom: 14px;
    }
    .doc-grade-key strong { color: #111827; }

    .doc-remarks {
        background: #f8f8fa;
        border: 1px solid #e4e4e7;
        border-radius: 6px;
        padding: 10px 12px;
        font-size: 12px;
        display: flex;
        flex-direction: column;
        gap: 6px;
        margin-bottom: 16px;
        overflow-wrap: break-word;
    }
    .doc-remark-inline p { display: inline; }

    .doc-sig-row {
        margin-top: 18px;
        padding-top: 14px;
        border-top: 1px solid #d4d4d8;
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        align-items: flex-end;
        gap: 12px 18px;
        font-size: 11px;
        color: #52525b;
    }
    .doc-sig-row > .doc-rich { flex: 1 1 180px; min-width: 0; }
    .doc-sig-box { text-align: right; max-width: 100%; margin-left: auto; overflow-wrap: break-word; }
    .doc-sig-img { max-height: 40px; max-width: 140px; object-fit: contain; display: block; margin-left: auto; margin-bottom: 4px; }
    .doc-sig-line { width: 136px; max-width: 100%; border-top: 1px solid #71717a; margin-left: auto; margin-bottom: 4px; }
    .doc-sig-name { font-weight: 600; color: #111827; }
    @media print {
        .doc-table-wrap { overflow: visible !important; }
    }
    `;
}

function renderSharedLetterheadBlock({ schoolName, branding, mergeVars, badgeText = '' }) {
    const contactLine = [branding.address, branding.phone, branding.email].filter(Boolean).join(' \u2022 ');
    const mottoHtml = renderRichHtml(branding.motto || '', mergeVars);
    const headerNoteHtml = renderRichHtml(branding.letterhead_header_html || '', mergeVars);
    const isCenter = branding.header_alignment === 'center';

    return `
        <div class="doc-hdr ${isCenter ? 'doc-hdr--center' : ''}">
            <div class="doc-hdr-left">
                ${branding.logo_data_url ? `<img src="${escapeHtml(branding.logo_data_url)}" alt="School Crest" class="doc-crest" />` : ''}
                <div>
                    <h1 class="doc-school">${escapeHtml(schoolName)}</h1>
                    ${mottoHtml ? `<div class="doc-motto doc-rich">${mottoHtml}</div>` : ''}
                    ${contactLine ? `<div class="doc-meta">${escapeHtml(contactLine)}</div>` : ''}
                    ${headerNoteHtml ? `<div class="doc-meta doc-rich" style="margin-top:2px;">${headerNoteHtml}</div>` : ''}
                </div>
            </div>
            ${badgeText ? `<div class="doc-badge">${escapeHtml(badgeText)}</div>` : ''}
        </div>
    `;
}

function renderSharedSignatoryBlock({ branding, footerHtml, showSignatureLine = true }) {
    return `
        <div class="doc-sig-row">
            <div class="doc-rich">${footerHtml || ''}</div>
            <div class="doc-sig-box">
                ${showSignatureLine && branding.signature_data_url
                    ? `<img src="${escapeHtml(branding.signature_data_url)}" alt="Authorized Signature" class="doc-sig-img" />`
                    : (showSignatureLine ? `<div class="doc-sig-line"></div>` : '')}
                <div class="doc-sig-name">${escapeHtml(branding.signatory_name || 'Authorized Officer')}</div>
                <div>${escapeHtml(branding.signatory_title || 'Principal / Bursar')}</div>
            </div>
        </div>
    `;
}

/**
 * Render a fully customized Fee Receipt sheet (used in Settings Preview, Bursary Print, and Checkout)
 */
export function buildReceiptSheetMarkup({
    schoolName,
    branding: rawBranding,
    studentName,
    admissionNo = '\u2014',
    className = '\u2014',
    entry,
    currency = 'NGN',
    balanceAfter = 0,
    isOfflineQueued = false
}) {
    const branding = normalizeDocumentBranding(rawBranding);
    const cfg = branding.receipt_config;
    const f = cfg.fields;
    const issuedDate = new Date(Number(entry.created_at_ms) || Date.now()).toLocaleString();
    const amountFormatted = formatCurrency(entry.amount, currency);

    const mergeVars = {
        school_name: schoolName,
        school_motto: (branding.motto || '').replace(/<[^>]+>/g, '').trim(),
        student_name: studentName || 'Registered Student',
        admission_no: admissionNo || '\u2014',
        class_arm: className || '\u2014',
        receipt_no: entry.receipt_no || 'RECEIPT',
        amount: amountFormatted,
        term_label: entry.term_label || '',
        academic_year: entry.academic_year || '',
        date: issuedDate,
        signatory_name: branding.signatory_name || 'Authorized Officer',
        signatory_title: branding.signatory_title || 'Principal / Bursar'
    };

    const introHtml = renderRichHtml(branding.receipt_intro_html || '', mergeVars);
    const footerHtml = renderRichHtml(
        branding.receipt_footer || `Official payment receipt \u2022 ${entry.receipt_no || ''}`,
        mergeVars
    );

    const blockHtml = cfg.blocks.filter((b) => b.enabled !== false).map((block) => {
        if (block.type === 'header') {
            return renderSharedLetterheadBlock({
                schoolName,
                branding,
                mergeVars,
                badgeText: branding.header_alignment === 'split' ? (entry.receipt_no || 'RECEIPT') : ''
            });
        }
        if (block.type === 'title_bar') {
            return `
                <div class="doc-title-bar">
                    <span class="doc-title-label">${escapeHtml(cfg.title || 'OFFICIAL FEE RECEIPT')}</span>
                    <div style="display:flex;align-items:center;gap:8px;">
                        ${f.show_paid_stamp ? `<span class="doc-paid-stamp">${isOfflineQueued ? 'QUEUED' : 'PAID'}</span>` : ''}
                        <span class="doc-badge">${escapeHtml(entry.receipt_no || 'RECEIPT')}</span>
                    </div>
                </div>
            `;
        }
        if (block.type === 'intro_notice') {
            if (!introHtml) return '';
            return `<div class="doc-box doc-rich">${introHtml}</div>`;
        }
        if (block.type === 'payer_meta') {
            const rows = [
                ['Student / Payer', escapeHtml(studentName || 'Registered Student')],
                f.show_admission_no ? ['Admission No.', `<span class="doc-mono">${escapeHtml(admissionNo || '\u2014')}</span>`] : null,
                f.show_class_arm ? ['Class Arm', escapeHtml(className || '\u2014')] : null,
                f.show_session_term ? ['Academic Session', escapeHtml(`${entry.academic_year || ''} \u2022 ${entry.term_label || ''}`)] : null,
                f.show_description ? ['Description', escapeHtml(entry.title || 'School Fee Payment')] : null,
                f.show_channel ? ['Payment Channel', `<span style="text-transform:uppercase;">${escapeHtml(String(entry.payment_channel || 'cash').replace(/_/g, ' '))}</span>`] : null,
                (f.show_reference && entry.external_reference) ? ['Reference', `<span class="doc-mono">${escapeHtml(entry.external_reference)}</span>`] : null,
                f.show_issued_date ? ['Issued On', escapeHtml(issuedDate)] : null
            ].filter(Boolean);

            return `
                <div style="margin-bottom:8px;">
                    ${rows.map(([k, v]) => `<div class="doc-kv-row"><span class="doc-kv-k">${k}</span><span class="doc-kv-v">${v}</span></div>`).join('')}
                </div>
            `;
        }
        if (block.type === 'amount_box') {
            return `
                <div class="doc-total-box">
                    <span>Amount Paid</span>
                    <span>${escapeHtml(amountFormatted)}</span>
                </div>
            `;
        }
        if (block.type === 'balance_row') {
            if (!f.show_balance_after) return '';
            return `
                <div class="doc-kv-row" style="border-bottom:none;">
                    <span class="doc-kv-k">Outstanding Balance</span>
                    <span class="doc-kv-v">${escapeHtml(formatCurrency(Math.max(0, Number(balanceAfter) || 0), currency))}</span>
                </div>
            `;
        }
        if (block.type === 'signatory') {
            return renderSharedSignatoryBlock({
                branding,
                footerHtml,
                showSignatureLine: f.show_signature_line
            });
        }
        if (block.type === 'custom') {
            const customHtml = renderRichHtml(block.html || '', mergeVars);
            if (!customHtml) return '';
            return `
                <div class="doc-box">
                    ${block.label ? `<div class="doc-box-title">${escapeHtml(block.label)}</div>` : ''}
                    <div class="doc-rich">${customHtml}</div>
                </div>
            `;
        }
        return '';
    }).join('');

    const styleClass = `doc-sheet doc-sheet--${escapeHtml(cfg.style)}`;
    return `
        <div class="${styleClass}">
            ${branding.watermark_enabled && branding.watermark_text ? `<div class="doc-watermark">${escapeHtml(branding.watermark_text)}</div>` : ''}
            <div class="doc-content">
                ${blockHtml}
            </div>
        </div>
    `;
}

/**
 * Render a single fully customized Report Card sheet (used in Settings Preview & Report Cards Print)
 */
export function buildSingleReportCardSheetMarkup({
    tenant,
    branding: rawBranding,
    columns = [],
    academicYear,
    termLabel,
    report
}) {
    const branding = normalizeDocumentBranding(rawBranding);
    const cfg = branding.report_card_config;
    const pf = cfg.profile_fields;
    const tc = cfg.table_columns;
    const ex = cfg.extras;
    const gradingScale = tenant.curriculum?.grading || [];
    const currCode = tenant.curriculum?.code || 'STANDARD';

    const mergeVars = {
        school_name: tenant.school_name || 'School',
        school_motto: (branding.motto || '').replace(/<[^>]+>/g, '').trim(),
        student_name: `${report.student.first_name} ${report.student.last_name}`,
        admission_no: report.student.admission_no || '',
        class_arm: report.classLabel || '',
        average: `${Number(report.average || 0).toFixed(1)}%`,
        position: `${ordinalNum(report.rank)} of ${report.classSize}`,
        term_label: termLabel || '',
        academic_year: academicYear || '',
        date: new Date().toLocaleDateString(),
        signatory_name: branding.signatory_name || 'Authorized Signatory',
        signatory_title: branding.signatory_title || 'Principal / Head of School'
    };

    const bannerHtml = renderRichHtml(branding.report_card_header_html || '', mergeVars);
    const teacherRemarkHtml = renderRichHtml(report.teacherRemark || report.overallGrade?.remark || '', mergeVars);
    const principalRemarkHtml = renderRichHtml(
        report.principalRemark || branding.report_card_principal_default_html || 'Keep up the good effort and maintain consistent study habits.',
        mergeVars
    );
    const footerHtml = renderRichHtml(
        branding.report_card_footer_html || branding.receipt_footer || 'Official Academic Report Card generated by Lobey OS.',
        mergeVars
    );

    const blocksHtml = cfg.blocks.filter((b) => b.enabled !== false).map((block) => {
        if (block.type === 'header') {
            return `
                ${renderSharedLetterheadBlock({
                    schoolName: tenant.school_name || 'School',
                    branding,
                    mergeVars,
                    badgeText: `${academicYear} \u00b7 ${termLabel}`
                })}
                <div class="doc-title-bar" style="margin-bottom:10px;">
                    <span class="doc-title-label">${escapeHtml(cfg.title || 'TERMLY ACADEMIC REPORT CARD')}</span>
                    ${ex.show_next_term_date && cfg.next_term_begins
                        ? `<span style="font-size:11px;color:#52525b;">Next Term Begins: <strong style="color:#111827;">${escapeHtml(cfg.next_term_begins)}</strong></span>`
                        : ''}
                </div>
            `;
        }
        if (block.type === 'banner') {
            if (!bannerHtml) return '';
            return `<div class="doc-box doc-rich">${bannerHtml}</div>`;
        }
        if (block.type === 'student_profile') {
            const cells = [
                ['Student Name', escapeHtml(`${report.student.first_name} ${report.student.last_name}`)],
                pf.show_admission_no ? ['Admission No.', `<span class="doc-mono">${escapeHtml(report.student.admission_no)}</span>`] : null,
                pf.show_class_arm ? ['Class Arm', escapeHtml(report.classLabel)] : null,
                pf.show_position ? ['Class Position', `${ordinalNum(report.rank)} of ${report.classSize}`] : null,
                pf.show_average ? ['Overall Average', `${Number(report.average || 0).toFixed(1)}% (${escapeHtml(report.overallGrade?.grade || '\u2014')})`] : null,
                pf.show_total_score ? ['Total Score', `${fmtScoreVal(report.totalPoints)} / ${report.rows.length * 100}`] : null,
                pf.show_attendance ? ['Attendance', `${report.attPresent} Present \u00b7 ${report.attAbsent} Absent`] : null,
                pf.show_curriculum ? ['Curriculum', escapeHtml(currCode)] : null
            ].filter(Boolean);

            return `
                <div class="doc-profile-grid">
                    ${cells.map(([k, v]) => `<div><div class="k">${k}</div><div class="v">${v}</div></div>`).join('')}
                </div>
            `;
        }
        if (block.type === 'scores_table') {
            const colCount = 2
                + (tc.show_ca_breakdown ? columns.length : 0)
                + (tc.show_class_avg ? 1 : 0)
                + (tc.show_high_low ? 1 : 0)
                + (tc.show_subject_pos ? 1 : 0)
                + (tc.show_grade ? 1 : 0)
                + (tc.show_subject_remark ? 1 : 0);

            return `
                <div class="doc-table-wrap">
                <table class="doc-table">
                    <thead>
                        <tr>
                            <th>Subject</th>
                            ${tc.show_ca_breakdown ? columns.map((c) => `<th class="num">${escapeHtml(c.label)} (${c.max})</th>`).join('') : ''}
                            <th class="num">Total</th>
                            ${tc.show_class_avg ? '<th class="num">Class Avg</th>' : ''}
                            ${tc.show_high_low ? '<th class="num">High / Low</th>' : ''}
                            ${tc.show_subject_pos ? '<th class="num">Pos</th>' : ''}
                            ${tc.show_grade ? '<th class="num">Grade</th>' : ''}
                            ${tc.show_subject_remark ? '<th>Remark</th>' : ''}
                        </tr>
                    </thead>
                    <tbody>
                        ${report.rows.length === 0 ? `
                            <tr><td colspan="${colCount}" style="text-align:center;color:#71717a;padding:16px;">No assessments recorded for this term.</td></tr>
                        ` : report.rows.map((row) => `
                            <tr>
                                <td><strong>${escapeHtml(row.subjectName)}</strong></td>
                                ${tc.show_ca_breakdown ? columns.map((c) => `<td class="num">${row.scores[c.key] ?? '\u2014'}</td>`).join('') : ''}
                                <td class="num"><strong>${fmtScoreVal(row.total)}</strong></td>
                                ${tc.show_class_avg ? `<td class="num">${Number(row.classAvg || 0).toFixed(1)}</td>` : ''}
                                ${tc.show_high_low ? `<td class="num">${fmtScoreVal(row.highest)} / ${fmtScoreVal(row.lowest)}</td>` : ''}
                                ${tc.show_subject_pos ? `<td class="num">${ordinalNum(row.subjectPosition)}</td>` : ''}
                                ${tc.show_grade ? `<td class="num"><strong>${escapeHtml(row.grade)}</strong></td>` : ''}
                                ${tc.show_subject_remark ? `<td>${escapeHtml(row.remark)}</td>` : ''}
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
                </div>
            `;
        }
        if (block.type === 'grading_key') {
            if (!ex.show_grading_key || gradingScale.length === 0) return '';
            return `
                <div class="doc-grade-key">
                    <strong>Grading Scale:</strong>
                    ${gradingScale.map((g) => `<span><strong>${escapeHtml(g.grade)}</strong> (${g.min}-${g.max}%)</span>`).join('')}
                </div>
            `;
        }
        if (block.type === 'remarks') {
            if (!ex.show_teacher_remark && !ex.show_principal_remark) return '';
            return `
                <div class="doc-remarks">
                    ${ex.show_teacher_remark ? `<div><strong>Class Teacher's Remark:</strong> <span class="doc-rich doc-remark-inline">${teacherRemarkHtml}</span></div>` : ''}
                    ${ex.show_principal_remark ? `<div><strong>Principal's Remark:</strong> <span class="doc-rich doc-remark-inline">${principalRemarkHtml}</span></div>` : ''}
                </div>
            `;
        }
        if (block.type === 'signatory') {
            return renderSharedSignatoryBlock({
                branding,
                footerHtml,
                showSignatureLine: ex.show_signature_line
            });
        }
        if (block.type === 'custom') {
            const customHtml = renderRichHtml(block.html || '', mergeVars);
            if (!customHtml) return '';
            return `
                <div class="doc-box">
                    ${block.label ? `<div class="doc-box-title">${escapeHtml(block.label)}</div>` : ''}
                    <div class="doc-rich">${customHtml}</div>
                </div>
            `;
        }
        return '';
    }).join('');

    const styleClass = `doc-sheet doc-sheet--${escapeHtml(cfg.style)}`;
    return `
        <div class="${styleClass}">
            ${branding.watermark_enabled && branding.watermark_text ? `<div class="doc-watermark">${escapeHtml(branding.watermark_text)}</div>` : ''}
            <div class="doc-content">
                ${blocksHtml}
            </div>
        </div>
    `;
}

/**
 * Render an Official Letter / Circular sheet (used in Settings Preview & Print)
 */
export function buildOfficialLetterSheetMarkup({ schoolName, branding: rawBranding, mergeVars }) {
    const branding = normalizeDocumentBranding(rawBranding);
    const letterBodyHtml = renderRichHtml(branding.official_letter_template_html || DEFAULT_OFFICIAL_LETTER_HTML, mergeVars);
    const footerHtml = renderRichHtml(branding.receipt_footer || '', mergeVars);

    return `
        <div class="doc-sheet">
            ${branding.watermark_enabled && branding.watermark_text ? `<div class="doc-watermark">${escapeHtml(branding.watermark_text)}</div>` : ''}
            <div class="doc-content">
                ${renderSharedLetterheadBlock({ schoolName, branding, mergeVars })}
                <div class="doc-rich" style="font-size:13px;line-height:1.7;min-height:220px;margin-bottom:20px;">
                    ${letterBodyHtml}
                </div>
                ${renderSharedSignatoryBlock({ branding, footerHtml, showSignatureLine: true })}
            </div>
        </div>
    `;
}

/**
 * Render a Standard Institutional Termly Student Fee Invoice (Accrual / Statement Standard)
 */
export function buildTermInvoiceSheetMarkup({
    schoolName,
    branding: rawBranding,
    invoiceNo,
    issueDate,
    dueDate,
    academicYear,
    termLabel,
    student,
    className,
    currency = 'NGN',
    lineItems = [],
    openingArrears = 0,
    termCredits = 0,
    netBalance = 0,
    paymentNotes = ''
}) {
    const branding = normalizeDocumentBranding(rawBranding);
    const studentName = student ? `${student.first_name} ${student.last_name}` : 'Student';
    const termSubtotal = lineItems.reduce((s, li) => s + (Number(li.amount) || 0), 0);
    const isPaid = netBalance <= 0.01;
    const isOverdue = !isPaid && dueDate && new Date(`${dueDate}T23:59:59`).getTime() < Date.now();
    const statusLabel = isPaid ? 'PAID IN FULL' : (isOverdue ? 'OVERDUE' : (termCredits > 0 ? 'PARTIALLY PAID' : 'UNPAID'));
    const statusColor = isPaid ? '#15803d' : (isOverdue ? '#b91c1c' : '#b45309');

    const mergeVars = {
        school_name: schoolName || '',
        student_name: studentName,
        admission_no: student?.admission_no || '\u2014',
        class_arm: className || '\u2014',
        academic_year: academicYear || '',
        term_label: termLabel || '',
        date: issueDate || new Date().toLocaleDateString()
    };
    const footerHtml = renderRichHtml(branding.receipt_footer || 'Official school fee invoice. Please quote the invoice number or admission number on all bank transfers.', mergeVars);

    return `
        <div class="doc-sheet">
            ${branding.watermark_enabled && branding.watermark_text ? `<div class="doc-watermark">${escapeHtml(branding.watermark_text)}</div>` : ''}
            <div class="doc-content">
                ${renderSharedLetterheadBlock({ schoolName, branding, badgeText: invoiceNo || 'INVOICE', mergeVars })}

                <div class="doc-title-bar">
                    <span class="doc-title-label">OFFICIAL TERMLY FEE INVOICE</span>
                    <span class="doc-paid-stamp" style="border-color:${statusColor}; color:${statusColor};">${statusLabel}</span>
                </div>

                <div class="doc-profile-grid">
                    <div><div class="k">Billed To</div><div class="v">${escapeHtml(studentName)}</div></div>
                    <div><div class="k">Admission No.</div><div class="v doc-mono">${escapeHtml(student?.admission_no || '\u2014')}</div></div>
                    <div><div class="k">Class Arm</div><div class="v">${escapeHtml(className || '\u2014')}</div></div>
                    <div><div class="k">Guardian</div><div class="v">${escapeHtml(student?.guardian_name || '\u2014')}</div></div>
                    <div><div class="k">Session &amp; Term</div><div class="v">${escapeHtml(academicYear || '')} \u00b7 ${escapeHtml(termLabel || '')}</div></div>
                    <div><div class="k">Invoice Date</div><div class="v doc-mono">${escapeHtml(issueDate || new Date().toLocaleDateString())}</div></div>
                    <div><div class="k">Payment Due Date</div><div class="v doc-mono">${escapeHtml(dueDate || 'Upon Receipt')}</div></div>
                    <div><div class="k">Currency</div><div class="v doc-mono">${escapeHtml(currency)}</div></div>
                </div>

                <div class="doc-table-wrap">
                    <table class="doc-table">
                        <thead>
                            <tr>
                                <th style="width:90px;">GL / Code</th>
                                <th>Fee Description</th>
                                <th>Category</th>
                                <th style="text-align:right;">Amount (${escapeHtml(currency)})</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${lineItems.map((li) => `
                                <tr>
                                    <td class="doc-mono">${escapeHtml(li.fee_code || '4010')}</td>
                                    <td>
                                        <strong>${escapeHtml(li.title)}</strong>
                                        ${li.due_date ? `<div style="font-size:10px;color:#71717a;">Due ${escapeHtml(li.due_date)}</div>` : ''}
                                    </td>
                                    <td style="text-transform:capitalize;">${escapeHtml(String(li.category || li.fee_category || 'tuition').replace(/_/g, ' '))}</td>
                                    <td class="doc-mono" style="text-align:right;">${escapeHtml(formatCurrency(li.amount, currency))}</td>
                                </tr>
                            `).join('') || `
                                <tr><td colspan="4" style="text-align:center;color:#71717a;padding:12px;">No itemized termly charges billed for this period.</td></tr>
                            `}
                        </tbody>
                    </table>
                </div>

                <div class="doc-box">
                    <div class="doc-kv-row">
                        <span class="doc-kv-k">Opening Arrears / Credit Brought Forward</span>
                        <span class="doc-kv-v doc-mono">${escapeHtml(formatCurrency(openingArrears, currency))}</span>
                    </div>
                    <div class="doc-kv-row">
                        <span class="doc-kv-k">Current Term Fee Charges (${escapeHtml(termLabel)})</span>
                        <span class="doc-kv-v doc-mono">${escapeHtml(formatCurrency(termSubtotal, currency))}</span>
                    </div>
                    <div class="doc-kv-row">
                        <span class="doc-kv-k">Less: Term Payments &amp; Waivers Received</span>
                        <span class="doc-kv-v doc-mono" style="color:#15803d;">(${escapeHtml(formatCurrency(termCredits, currency))})</span>
                    </div>
                </div>

                <div class="doc-total-box">
                    <span>${netBalance < 0 ? 'Credit Balance Carried Forward' : 'Net Balance Payable'}</span>
                    <span class="doc-mono">${escapeHtml(formatCurrency(Math.abs(netBalance), currency))}</span>
                </div>

                ${paymentNotes ? `
                    <div class="doc-box">
                        <div class="doc-box-title">Payment Instructions</div>
                        <div>${escapeHtml(paymentNotes)}</div>
                    </div>
                ` : ''}

                ${renderSharedSignatoryBlock({ branding, footerHtml, showSignatureLine: true })}
            </div>
        </div>
    `;
}

/**
 * Render a Standard Statement of Financial Position (Balance Sheet) & A/R Aging Report
 */
export function buildBalanceSheetMarkup({
    schoolName,
    branding: rawBranding,
    asOfDate,
    periodLabel,
    currency = 'NGN',
    assets = {},
    liabilitiesAndEquity = {},
    aging = [],
    categoryBreakdown = []
}) {
    const branding = normalizeDocumentBranding(rawBranding);
    const mergeVars = {
        school_name: schoolName || '',
        date: asOfDate || new Date().toLocaleDateString()
    };
    const footerHtml = renderRichHtml(
        branding.receipt_footer || 'Generated from immutable append-only bursary ledger records (Accrual Basis).',
        mergeVars
    );

    const cashRows = assets.cashChannels || [];
    const totalAssets = Number(assets.totalAssets || 0);
    const totalLiabEq = Number(liabilitiesAndEquity.totalLiabilitiesAndEquity || 0);
    const balanced = Math.abs(totalAssets - totalLiabEq) < 0.02;

    return `
        <div class="doc-sheet">
            ${branding.watermark_enabled && branding.watermark_text ? `<div class="doc-watermark">${escapeHtml(branding.watermark_text)}</div>` : ''}
            <div class="doc-content">
                ${renderSharedLetterheadBlock({ schoolName, branding, badgeText: 'BALANCE SHEET', mergeVars })}

                <div class="doc-title-bar">
                    <div>
                        <div class="doc-title-label">STATEMENT OF FINANCIAL POSITION (BALANCE SHEET)</div>
                        <div style="font-size:11px;color:#52525b;margin-top:2px;">Period: ${escapeHtml(periodLabel)} \u00b7 As of ${escapeHtml(asOfDate)} \u00b7 Reporting Currency: ${escapeHtml(currency)}</div>
                    </div>
                    <span class="doc-paid-stamp" style="border-color:${balanced ? '#15803d' : '#b45309'}; color:${balanced ? '#15803d' : '#b45309'};">
                        ${balanced ? 'BALANCED \u2713' : 'VARIANCE'}
                    </span>
                </div>

                <!-- ASSETS -->
                <div class="doc-box">
                    <div class="doc-box-title">1. Assets \u2014 Current Assets</div>
                    ${cashRows.map((c) => `
                        <div class="doc-kv-row">
                            <span class="doc-kv-k">Cash &amp; Bank Equivalents \u2014 ${escapeHtml(c.label)}</span>
                            <span class="doc-kv-v doc-mono">${escapeHtml(formatCurrency(c.amount, currency))}</span>
                        </div>
                    `).join('')}
                    <div class="doc-kv-row">
                        <span class="doc-kv-k"><strong>Total Cash &amp; Bank Collections</strong></span>
                        <span class="doc-kv-v doc-mono"><strong>${escapeHtml(formatCurrency(assets.totalCash || 0, currency))}</strong></span>
                    </div>
                    <div class="doc-kv-row">
                        <span class="doc-kv-k">Accounts Receivable \u2014 Student Fee Debtors (Current)</span>
                        <span class="doc-kv-v doc-mono">${escapeHtml(formatCurrency(assets.arCurrent || 0, currency))}</span>
                    </div>
                    <div class="doc-kv-row">
                        <span class="doc-kv-k">Accounts Receivable \u2014 Overdue Tuition Debtors</span>
                        <span class="doc-kv-v doc-mono">${escapeHtml(formatCurrency(assets.arOverdue || 0, currency))}</span>
                    </div>
                </div>

                <div class="doc-total-box" style="margin-top:0;">
                    <span>TOTAL ASSETS</span>
                    <span class="doc-mono">${escapeHtml(formatCurrency(totalAssets, currency))}</span>
                </div>

                <!-- LIABILITIES & EQUITY -->
                <div class="doc-box">
                    <div class="doc-box-title">2. Liabilities &amp; Institutional Fund Equity</div>
                    <div class="doc-kv-row">
                        <span class="doc-kv-k">Current Liabilities \u2014 Unearned Fee Revenue (Student Credit Prepayments)</span>
                        <span class="doc-kv-v doc-mono">${escapeHtml(formatCurrency(liabilitiesAndEquity.unearnedPrepayments || 0, currency))}</span>
                    </div>
                    <div class="doc-kv-row">
                        <span class="doc-kv-k">Recognized Gross Fee Revenue (Term &amp; Cumulative Billed)</span>
                        <span class="doc-kv-v doc-mono">${escapeHtml(formatCurrency(liabilitiesAndEquity.grossBilledRevenue || 0, currency))}</span>
                    </div>
                    <div class="doc-kv-row">
                        <span class="doc-kv-k">Less: Contra-Revenue \u2014 Scholarships &amp; Fee Waivers</span>
                        <span class="doc-kv-v doc-mono">(${escapeHtml(formatCurrency(liabilitiesAndEquity.waiversGranted || 0, currency))})</span>
                    </div>
                    <div class="doc-kv-row">
                        <span class="doc-kv-k"><strong>Net Institutional Fund Equity</strong></span>
                        <span class="doc-kv-v doc-mono"><strong>${escapeHtml(formatCurrency(liabilitiesAndEquity.netFundEquity || 0, currency))}</strong></span>
                    </div>
                </div>

                <div class="doc-total-box" style="margin-top:0;">
                    <span>TOTAL LIABILITIES &amp; EQUITY</span>
                    <span class="doc-mono">${escapeHtml(formatCurrency(totalLiabEq, currency))}</span>
                </div>

                <!-- A/R AGING SCHEDULE -->
                ${aging.length > 0 ? `
                    <div class="doc-box-title" style="margin-top:14px;">3. Accounts Receivable Aging Schedule</div>
                    <div class="doc-table-wrap">
                        <table class="doc-table">
                            <thead>
                                <tr>
                                    <th>Aging Bucket</th>
                                    <th style="text-align:right;">Accounts</th>
                                    <th style="text-align:right;">Receivable Balance</th>
                                    <th style="text-align:right;">Share</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${aging.map((row) => `
                                    <tr>
                                        <td><strong>${escapeHtml(row.label)}</strong></td>
                                        <td class="doc-mono" style="text-align:right;">${Number(row.count || 0)}</td>
                                        <td class="doc-mono" style="text-align:right;">${escapeHtml(formatCurrency(row.amount || 0, currency))}</td>
                                        <td class="doc-mono" style="text-align:right;">${Number(row.pct || 0)}%</td>
                                    </tr>
                                `).join('')}
                            </tbody>
                        </table>
                    </div>
                ` : ''}

                <!-- REVENUE BY CATEGORY -->
                ${categoryBreakdown.length > 0 ? `
                    <div class="doc-box-title" style="margin-top:14px;">4. Revenue Schedule by Fee Category</div>
                    <div class="doc-table-wrap">
                        <table class="doc-table">
                            <thead>
                                <tr>
                                    <th>GL Category</th>
                                    <th style="text-align:right;">Billed Charges</th>
                                    <th style="text-align:right;">Share</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${categoryBreakdown.map((c) => `
                                    <tr>
                                        <td style="text-transform:capitalize;"><strong>${escapeHtml(c.label)}</strong></td>
                                        <td class="doc-mono" style="text-align:right;">${escapeHtml(formatCurrency(c.amount || 0, currency))}</td>
                                        <td class="doc-mono" style="text-align:right;">${Number(c.pct || 0)}%</td>
                                    </tr>
                                `).join('')}
                            </tbody>
                        </table>
                    </div>
                ` : ''}

                ${renderSharedSignatoryBlock({ branding, footerHtml, showSignatureLine: true })}
            </div>
        </div>
    `;
}

/**
 * Render an Official A4 Student Financial Statement with Waterfall Payment Allocation
 * and Chronological Running-Balance Statement of Account (SOA).
 */
export function buildStudentStatementSheetMarkup({
    schoolName,
    branding: rawBranding,
    student,
    className,
    currency = 'NGN',
    asOfDate,
    statement
}) {
    const branding = normalizeDocumentBranding(rawBranding);
    const studentName = student ? `${student.first_name} ${student.last_name}` : 'Student';
    const mergeVars = {
        school_name: schoolName || '',
        student_name: studentName,
        admission_no: student?.admission_no || '\u2014',
        class_arm: className || '\u2014',
        date: asOfDate || new Date().toLocaleDateString()
    };
    const footerHtml = renderRichHtml(
        branding.receipt_footer || 'Official student financial statement generated from the immutable append-only bursary ledger using FIFO / Priority Waterfall allocation.',
        mergeVars
    );

    const { summary, waterfallItems = [], journal = [], modeLabel = 'FIFO Waterfall (Oldest Arrears First)' } = statement || {};
    const netBal = Number(summary?.netBalance || 0);
    const statusLabel = netBal <= 0.01 ? (netBal < -0.01 ? 'CREDIT BALANCE' : 'SETTLED IN FULL') : 'BALANCE OUTSTANDING';
    const statusColor = netBal <= 0.01 ? '#15803d' : '#b45309';

    return `
        <div class="doc-sheet">
            ${branding.watermark_enabled && branding.watermark_text ? `<div class="doc-watermark">${escapeHtml(branding.watermark_text)}</div>` : ''}
            <div class="doc-content">
                ${renderSharedLetterheadBlock({ schoolName, branding, badgeText: 'STATEMENT OF ACCOUNT', mergeVars })}

                <div class="doc-title-bar">
                    <div>
                        <div class="doc-title-label">STUDENT FINANCIAL STATEMENT &amp; WATERFALL ALLOCATION</div>
                        <div style="font-size:11px;color:#52525b;margin-top:2px;">Allocation Method: ${escapeHtml(modeLabel)} \u00b7 As of ${escapeHtml(asOfDate || new Date().toLocaleDateString())}</div>
                    </div>
                    <span class="doc-paid-stamp" style="border-color:${statusColor}; color:${statusColor};">${statusLabel}</span>
                </div>

                <div class="doc-profile-grid">
                    <div><div class="k">Student Name</div><div class="v">${escapeHtml(studentName)}</div></div>
                    <div><div class="k">Admission No.</div><div class="v doc-mono">${escapeHtml(student?.admission_no || '\u2014')}</div></div>
                    <div><div class="k">Class Arm</div><div class="v">${escapeHtml(className || '\u2014')}</div></div>
                    <div><div class="k">Guardian</div><div class="v">${escapeHtml(student?.guardian_name || '\u2014')}</div></div>
                    <div><div class="k">Total Billed (Dr)</div><div class="v doc-mono">${escapeHtml(formatCurrency(summary?.totalDebits || 0, currency))}</div></div>
                    <div><div class="k">Total Paid / Waived (Cr)</div><div class="v doc-mono" style="color:#15803d;">${escapeHtml(formatCurrency(summary?.totalCredits || 0, currency))}</div></div>
                    <div><div class="k">Settlement Rate</div><div class="v doc-mono">${Number(summary?.settlementPct || 0)}%</div></div>
                    <div><div class="k">Unapplied Credit</div><div class="v doc-mono">${escapeHtml(formatCurrency(summary?.unappliedCredit || 0, currency))}</div></div>
                </div>

                <!-- 1. WATERFALL ALLOCATION SCHEDULE -->
                <div class="doc-box-title" style="margin-top:6px;">1. Payment Waterfall Allocation Schedule</div>
                <div class="doc-table-wrap">
                    <table class="doc-table">
                        <thead>
                            <tr>
                                <th style="width:42px;">#</th>
                                <th>Term &amp; Fee Obligation</th>
                                <th style="text-align:right;">Billed</th>
                                <th style="text-align:right;">Allocated</th>
                                <th style="text-align:right;">Remaining</th>
                                <th>Status / Funded By</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${waterfallItems.map((item) => `
                                <tr>
                                    <td class="doc-mono">${item.step}</td>
                                    <td>
                                        <strong>${escapeHtml(item.title)}</strong>
                                        <div style="font-size:10px;color:#71717a;">${escapeHtml(item.academicYear)} \u00b7 ${escapeHtml(item.termLabel)} \u00b7 ${escapeHtml(item.feeCode)}${item.dueDate ? ` \u00b7 Due ${escapeHtml(item.dueDate)}` : ''}</div>
                                    </td>
                                    <td class="doc-mono" style="text-align:right;">${escapeHtml(formatCurrency(item.originalAmount, currency))}</td>
                                    <td class="doc-mono" style="text-align:right;color:#15803d;">${escapeHtml(formatCurrency(item.allocatedAmount, currency))}</td>
                                    <td class="doc-mono" style="text-align:right;font-weight:700;color:${item.remainingAmount > 0.01 ? '#b45309' : '#111827'};">${escapeHtml(formatCurrency(item.remainingAmount, currency))}</td>
                                    <td style="font-size:10px;">
                                        <strong>${escapeHtml(item.statusLabel)}</strong>
                                        ${item.allocations.length > 0 ? `<div style="color:#71717a;">${item.allocations.map((a) => `${escapeHtml(a.ref)} (${escapeHtml(formatCurrency(a.amount, currency))})`).join(', ')}</div>` : ''}
                                    </td>
                                </tr>
                            `).join('') || `
                                <tr><td colspan="6" style="text-align:center;color:#71717a;padding:12px;">No debit obligations posted yet.</td></tr>
                            `}
                        </tbody>
                    </table>
                </div>

                <!-- 2. CHRONOLOGICAL STATEMENT OF ACCOUNT -->
                <div class="doc-box-title" style="margin-top:12px;">2. Chronological Statement of Account (Running Balance)</div>
                <div class="doc-table-wrap">
                    <table class="doc-table">
                        <thead>
                            <tr>
                                <th>Date</th>
                                <th>Ref / Serial</th>
                                <th>Description</th>
                                <th style="text-align:right;">Debit (Dr)</th>
                                <th style="text-align:right;">Credit (Cr)</th>
                                <th style="text-align:right;">Running Bal</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${journal.map((row) => `
                                <tr>
                                    <td class="doc-mono" style="white-space:nowrap;">${escapeHtml(row.dateLabel)}</td>
                                    <td class="doc-mono">${escapeHtml(row.ref)}</td>
                                    <td>
                                        <div>${escapeHtml(row.title)}</div>
                                        <div style="font-size:10px;color:#71717a;">${escapeHtml(row.academicYear)} \u00b7 ${escapeHtml(row.termLabel)}</div>
                                    </td>
                                    <td class="doc-mono" style="text-align:right;">${row.debit > 0 ? escapeHtml(formatCurrency(row.debit, currency)) : '\u2014'}</td>
                                    <td class="doc-mono" style="text-align:right;color:#15803d;">${row.credit > 0 ? escapeHtml(formatCurrency(row.credit, currency)) : '\u2014'}</td>
                                    <td class="doc-mono" style="text-align:right;font-weight:700;">${escapeHtml(formatCurrency(row.runningBalance, currency))}</td>
                                </tr>
                            `).join('') || `
                                <tr><td colspan="6" style="text-align:center;color:#71717a;padding:12px;">No ledger transactions recorded.</td></tr>
                            `}
                        </tbody>
                    </table>
                </div>

                <div class="doc-total-box">
                    <span>${netBal < -0.01 ? 'Net Credit Balance Carried Forward' : 'Closing Balance Payable'}</span>
                    <span class="doc-mono">${escapeHtml(formatCurrency(Math.abs(netBal), currency))}</span>
                </div>

                ${renderSharedSignatoryBlock({ branding, footerHtml, showSignatureLine: true })}
            </div>
        </div>
    `;
}
