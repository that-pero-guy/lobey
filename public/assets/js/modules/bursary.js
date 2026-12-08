import { db, bulkUpsertBursarySnapshot } from '../db.js';
import { enqueueBulkMutations } from '../sync.js';
import { renderBursarySkeleton } from '../ui/skeletons.js';
import {
    normalizeDocumentBranding,
    buildSharedDocumentCss,
    buildReceiptSheetMarkup,
    buildTermInvoiceSheetMarkup,
    buildBalanceSheetMarkup
} from '../ui/document-templates.js';
import {
    paginateArray,
    renderPaginationBar,
    bindPaginationBar
} from '../ui/pagination.js';
import { toast, confirmDialog } from '../ui/notifications.js';
import {
    setButtonLoading,
    renderOfflineGuardrail,
    renderCollapsibleSection,
    bindCollapsibleSections,
    debounce,
    delegateEvent
} from '../ui/components.js';
import { DrawerManager } from '../ui/disclosure.js';
import {
    shouldMaskFinance,
    canPerformAction,
    filterScopedLedger,
    filterScopedStudents
} from '../ui/permissions.js';
import { renderIcon } from '../ui/icons.js';
import { openSlideOver } from '../ui/overlays.js';
import { openStudentFinancialStatementDrawer } from '../ui/financial-statement.js';
import { getAvailableSessions, fetchTermsForSession } from './academic-session.js';

const FEE_CATEGORIES = [
    { value: 'tuition',       label: 'Tuition Fee',          gl: '4010-TUI' },
    { value: 'levy',          label: 'Development Levy',     gl: '4020-DEV' },
    { value: 'exam',          label: 'Examination & CBT',    gl: '4030-EXM' },
    { value: 'ict_lab',       label: 'ICT & Science Lab',    gl: '4040-LAB' },
    { value: 'boarding',      label: 'Boarding & Hostel',    gl: '4050-BRD' },
    { value: 'transport',     label: 'School Bus / Transit', gl: '4060-TRN' },
    { value: 'uniform_books', label: 'Uniforms & Books',     gl: '4070-BKS' },
    { value: 'other',         label: 'Other / Sundry',       gl: '4090-OTH' }
];

const STANDARD_TERM_BUNDLES = [
    {
        id: 'k12_core',
        label: 'Standard K-12 Term Bundle',
        items: [
            { title: 'Tuition Fee', category: 'tuition', fee_code: '4010-TUI', amount: 65000, is_mandatory: 1 },
            { title: 'Development & Maintenance Levy', category: 'levy', fee_code: '4020-DEV', amount: 15000, is_mandatory: 1 },
            { title: 'Continuous Assessment & Exam Fee', category: 'exam', fee_code: '4030-EXM', amount: 8000, is_mandatory: 1 },
            { title: 'ICT & Laboratory Resource Fee', category: 'ict_lab', fee_code: '4040-LAB', amount: 7000, is_mandatory: 1 }
        ]
    },
    {
        id: 'boarding_addon',
        label: 'Boarding & Transit Add-Ons',
        items: [
            { title: 'Boarding & Hostel Fee', category: 'boarding', fee_code: '4050-BRD', amount: 85000, is_mandatory: 0 },
            { title: 'School Bus Transport (Termly)', category: 'transport', fee_code: '4060-TRN', amount: 30000, is_mandatory: 0 }
        ]
    }
];

const DEFAULT_RAW_TEMPLATES = {
    invoice: `<section class="doc-sheet">
    <header class="doc-hdr">
        <div class="doc-hdr-left">
            <div>
                <h1 class="doc-school">{{school_name}}</h1>
                <div class="doc-meta">{{academic_year}} &bull; {{term_label}}</div>
            </div>
        </div>
        <div class="doc-badge">{{invoice_no}}</div>
    </header>
    <div class="doc-title-bar">
        <span class="doc-title-label">TERMLY FEE INVOICE</span>
        <span class="doc-meta">Due: {{due_date}}</span>
    </div>
    <div class="doc-profile-grid">
        <div><div class="k">Student</div><div class="v">{{student_name}}</div></div>
        <div><div class="k">Admission No.</div><div class="v doc-mono">{{admission_no}}</div></div>
        <div><div class="k">Class Arm</div><div class="v">{{class_arm}}</div></div>
    </div>
    <div class="doc-total-box">
        <span>Net Balance Payable</span>
        <span class="doc-mono">{{net_balance}}</span>
    </div>
</section>`,
    receipt: `<section class="doc-sheet">
    <header class="doc-hdr">
        <div class="doc-hdr-left">
            <div>
                <h1 class="doc-school">{{school_name}}</h1>
                <div class="doc-meta">{{academic_year}} &bull; {{term_label}}</div>
            </div>
        </div>
        <div class="doc-badge">{{receipt_no}}</div>
    </header>
    <div class="doc-title-bar">
        <span class="doc-title-label">OFFICIAL FEE RECEIPT</span>
        <span class="doc-paid-stamp">PAID</span>
    </div>
    <div class="doc-kv-row"><span class="doc-kv-k">Student</span><span class="doc-kv-v">{{student_name}} ({{admission_no}})</span></div>
    <div class="doc-kv-row"><span class="doc-kv-k">Class Arm</span><span class="doc-kv-v">{{class_arm}}</span></div>
    <div class="doc-kv-row"><span class="doc-kv-k">Description</span><span class="doc-kv-v">{{title}}</span></div>
    <div class="doc-kv-row"><span class="doc-kv-k">Channel</span><span class="doc-kv-v">{{payment_channel}}</span></div>
    <div class="doc-total-box">
        <span>Amount Paid</span>
        <span class="doc-mono">{{amount}}</span>
    </div>
    <div class="doc-kv-row"><span class="doc-kv-k">Balance After Payment</span><span class="doc-kv-v doc-mono">{{balance_after}}</span></div>
</section>`,
    contract: `<section class="doc-sheet">
    <header class="doc-hdr">
        <div class="doc-hdr-left">
            <div>
                <h1 class="doc-school">{{school_name}}</h1>
                <div class="doc-meta">Tuition &amp; Fee Undertaking &bull; {{academic_year}}</div>
            </div>
        </div>
        <div class="doc-badge">TUITION CONTRACT</div>
    </header>
    <div class="doc-box">
        <div class="doc-box-title">1. Student &amp; Guardian Undertaking</div>
        <p>This enrollment and fee payment contract binds the parent/legal guardian of <strong>{{student_name}}</strong> (Admission No: <strong>{{admission_no}}</strong>, Class: <strong>{{class_arm}}</strong>) for <strong>{{academic_year}} ({{term_label}})</strong>.</p>
    </div>
    <div class="doc-box">
        <div class="doc-box-title">2. Payable Balance &amp; Settlement Terms</div>
        <p>Total net balance due of <strong>{{net_balance}}</strong> is payable on or before <strong>{{due_date}}</strong> via approved school settlement channels.</p>
    </div>
    <footer class="doc-sig-row">
        <div>
            <div class="doc-sig-line"></div>
            <div class="doc-sig-name">Parent / Guardian Signature</div>
            <div>Date: {{date}}</div>
        </div>
        <div class="doc-sig-box">
            <div class="doc-sig-line"></div>
            <div class="doc-sig-name">{{signatory_name}}</div>
            <div>Authorized Bursar</div>
        </div>
    </footer>
</section>`
};

// ============================================================================
// STRICT MINOR-UNIT CURRENCY PRECISION & RAW HTML TEMPLATE GUARDS
// ============================================================================

export function toMinorUnits(value) {
    const num = Number(value);
    if (!Number.isFinite(num)) return 0;
    return Math.round(num * 100);
}

export function toMajorUnits(minorUnits) {
    return Number((Math.round(Number(minorUnits) || 0) / 100).toFixed(2));
}

export function normalizeCurrency(value) {
    return toMajorUnits(toMinorUnits(value));
}

export function computeDiscountedAmount(baseAmount, discountPct) {
    const baseMinor = toMinorUnits(baseAmount);
    const pct = Math.max(0, Math.min(100, Number(discountPct) || 0));
    const netMinor = Math.round(baseMinor * (1 - pct / 100));
    return toMajorUnits(Math.max(0, netMinor));
}

export function sanitizeRawHtmlTemplate(rawHtml) {
    const str = String(rawHtml ?? '').trim();
    if (!str) {
        throw new Error('Template raw HTML cannot be empty.');
    }
    if (
        /<\s*\/?\s*(script|iframe|object|embed|applet|base|meta)\b/i.test(str) ||
        /\bon[a-z0-9_]+\s*=/i.test(str) ||
        /(?:javascript|vbscript)\s*:/i.test(str) ||
        /data\s*:\s*text\/html/i.test(str)
    ) {
        throw new Error('Security violation: JavaScript, event handlers, and executable embeds are prohibited in saved HTML templates.');
    }
    return str;
}

function interpolateRawTemplate(rawHtml, vars = {}) {
    return String(rawHtml || '').replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, key) => {
        if (key === 'line_items_html') return String(vars.line_items_html || '');
        return esc(vars[key] ?? '');
    });
}

function esc(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function fmtMoney(amount, currency = 'NGN') {
    const val = normalizeCurrency(amount);
    return `${currency} ${val.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function getCategoryMeta(val) {
    return FEE_CATEGORIES.find((c) => c.value === val) || FEE_CATEGORIES[0];
}

function defaultDueDateStr(daysAhead = 21) {
    const d = new Date(Date.now() + daysAhead * 86400000);
    return d.toISOString().slice(0, 10);
}

function resolveBearerHeaders(tenantId) {
    const token = (tenantId && localStorage.getItem(`lobey_jwt_${tenantId}`)) || '';
    return {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {})
    };
}

function closeContainingDropdown(el) {
    const dropdownRoot = el?.closest('.dropdown');
    if (!dropdownRoot) return;
    const toggle = dropdownRoot.querySelector('[data-bs-toggle="dropdown"]');
    if (toggle && window.bootstrap?.Dropdown) {
        try {
            window.bootstrap.Dropdown.getInstance(toggle)?.hide();
        } catch (_) {}
    }
    dropdownRoot.querySelectorAll('.dropdown-submenu.is-open').forEach((sub) => {
        sub.classList.remove('is-open');
        sub.querySelector('.lobey-submenu-toggle')?.setAttribute('aria-expanded', 'false');
    });
}

function downloadCsv(filename, headers, rows) {
    const escCsv = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [
        headers.map(escCsv).join(','),
        ...rows.map((r) => r.map(escCsv).join(','))
    ];
    const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
}

/**
 * Opens a pure raw-HTML print sheet window with zero inline JavaScript or <script> tags.
 */
function openPrintWindow({ title, maxWidth = '760px', isThermal = false, branding = {}, markup }) {
    const win = window.open('', '_blank', 'width=820,height=900');
    if (!win) {
        toast.warning('Popup blocked', 'Allow browser popups to print official financial documents.');
        return;
    }
    const normBrand = normalizeDocumentBranding(branding);
    const accent = normBrand.accent_color || '#111827';
    const sheetCss = buildSharedDocumentCss(normBrand, { maxWidth, isThermal });

    win.document.write(`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<title>${esc(title)}</title>
<style>
    @page { size: ${isThermal ? '80mm auto' : 'A4 portrait'}; margin: ${isThermal ? '4mm' : '12mm'}; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; color: #111; margin: 0; padding: 24px; background: #f4f4f5; }
    .actions { max-width: ${isThermal ? '340px' : maxWidth}; margin: 16px auto 0; text-align: center; }
    .actions button { padding: 8px 20px; border: 1px solid ${esc(accent)}; background: ${esc(accent)}; color: #fff; border-radius: 6px; cursor: pointer; font-size: 13px; font-weight: 600; }
    ${sheetCss}
    @media print { .actions { display: none; } body { padding: 0; background: #fff; } .doc-sheet { border: none; max-width: 100%; } }
</style>
</head>
<body>
    ${markup}
    <div class="actions">
        <button type="button" id="lobey-doc-print-btn">Print ${esc(title)}</button>
    </div>
</body>
</html>`);
    win.document.close();
    win.document.getElementById('lobey-doc-print-btn')?.addEventListener('click', () => win.print());
}

/**
 * Compute GAAP Balance Sheet & A/R Aging strictly in integer minor units (kobo/cents).
 */
export function computeBalanceSheet({ entries, students, classArms, feeStructures, periodMode, academicYear, termLabel }) {
    const scopedEntries = periodMode === 'term'
        ? entries.filter((e) => e.academic_year === academicYear && e.term_label === termLabel)
        : entries;

    const fsById = new Map(feeStructures.map((f) => [f.id, f]));
    const channelLabels = {
        cash: 'Cash in Hand (Bursary Desk)',
        bank_transfer: 'Bank Transfers & Deposits',
        pos: 'POS Terminal Settlements',
        paystack: 'Paystack Online Settlements',
        mono: 'Mono Direct Debit Mandates',
        mono_direct_debit: 'Mono Direct Debit Mandates'
    };

    const cashByChannelMinor = new Map();
    let totalCashMinor = 0;
    let waiversGrantedMinor = 0;
    let grossBilledMinor = 0;

    const stuBalMinor = new Map();
    const stuEarliestDue = new Map();
    const catTotalsMinor = new Map();

    for (const e of scopedEntries) {
        const amtMinor = toMinorUnits(e.amount);
        const cur = stuBalMinor.get(e.student_id) || { debit: 0, credit: 0 };
        if (e.entry_type === 'debit') {
            cur.debit += amtMinor;
            grossBilledMinor += amtMinor;
            const linkedFs = e.external_reference ? fsById.get(e.external_reference) : null;
            const cat = e.fee_category || linkedFs?.category || 'tuition';
            catTotalsMinor.set(cat, (catTotalsMinor.get(cat) || 0) + amtMinor);

            const dueMs = e.due_date
                ? new Date(`${e.due_date}T23:59:59`).getTime()
                : (linkedFs?.due_date ? new Date(`${linkedFs.due_date}T23:59:59`).getTime() : Number(e.created_at_ms || Date.now()));
            const prevDue = stuEarliestDue.get(e.student_id);
            if (!prevDue || dueMs < prevDue) {
                stuEarliestDue.set(e.student_id, dueMs);
            }
        } else {
            cur.credit += amtMinor;
            if (e.payment_channel === 'waiver') {
                waiversGrantedMinor += amtMinor;
            } else {
                totalCashMinor += amtMinor;
                const ch = e.payment_channel || 'cash';
                cashByChannelMinor.set(ch, (cashByChannelMinor.get(ch) || 0) + amtMinor);
            }
        }
        stuBalMinor.set(e.student_id, cur);
    }

    const nowMs = Date.now();
    const agingBuckets = [
        { key: 'current', label: 'Current (Not Yet Due)', count: 0, amountMinor: 0 },
        { key: 'd1_30',   label: '1-30 Days Overdue',     count: 0, amountMinor: 0 },
        { key: 'd31_60',  label: '31-60 Days Overdue',    count: 0, amountMinor: 0 },
        { key: 'd61_90',  label: '61-90 Days Overdue',    count: 0, amountMinor: 0 },
        { key: 'd90p',    label: '90+ Days Overdue',      count: 0, amountMinor: 0 }
    ];

    let arCurrentMinor = 0;
    let arOverdueMinor = 0;
    let unearnedPrepaymentsMinor = 0;

    for (const [sid, b] of stuBalMinor.entries()) {
        const netMinor = b.debit - b.credit;
        if (netMinor > 0) {
            const dueMs = stuEarliestDue.get(sid) || nowMs;
            const daysPast = Math.floor((nowMs - dueMs) / 86400000);
            if (daysPast <= 0) {
                arCurrentMinor += netMinor;
                agingBuckets[0].count++;
                agingBuckets[0].amountMinor += netMinor;
            } else {
                arOverdueMinor += netMinor;
                const idx = daysPast <= 30 ? 1 : (daysPast <= 60 ? 2 : (daysPast <= 90 ? 3 : 4));
                agingBuckets[idx].count++;
                agingBuckets[idx].amountMinor += netMinor;
            }
        } else if (netMinor < 0) {
            unearnedPrepaymentsMinor += Math.abs(netMinor);
        }
    }

    const totalReceivablesMinor = arCurrentMinor + arOverdueMinor;
    const totalAssetsMinor = totalCashMinor + totalReceivablesMinor;
    const netFundEquityMinor = grossBilledMinor - waiversGrantedMinor;
    const totalLiabilitiesAndEquityMinor = unearnedPrepaymentsMinor + netFundEquityMinor;

    const cashChannels = Array.from(cashByChannelMinor.entries())
        .map(([ch, minor]) => ({
            key: ch,
            label: channelLabels[ch] || ch.replace(/_/g, ' '),
            amount: toMajorUnits(minor)
        }))
        .sort((a, b) => b.amount - a.amount);

    const aging = agingBuckets.map((bk) => ({
        key: bk.key,
        label: bk.label,
        count: bk.count,
        amount: toMajorUnits(bk.amountMinor),
        pct: totalReceivablesMinor > 0 ? Math.round((bk.amountMinor / totalReceivablesMinor) * 100) : 0
    }));

    const categoryBreakdown = Array.from(catTotalsMinor.entries())
        .map(([cat, minor]) => ({
            key: cat,
            label: getCategoryMeta(cat).label,
            gl: getCategoryMeta(cat).gl,
            amount: toMajorUnits(minor),
            pct: grossBilledMinor > 0 ? Math.round((minor / grossBilledMinor) * 100) : 0
        }))
        .sort((a, b) => b.amount - a.amount);

    const classBreakdown = classArms.map((arm) => {
        const armStudents = students.filter((s) => s.class_arm_id === arm.id);
        let billedMinor = 0;
        let paidMinor = 0;
        let owingCount = 0;
        for (const st of armStudents) {
            const b = stuBalMinor.get(st.id) || { debit: 0, credit: 0 };
            billedMinor += b.debit;
            paidMinor += b.credit;
            if (b.debit - b.credit > 0) owingCount++;
        }
        const outstandingMinor = Math.max(0, billedMinor - paidMinor);
        const rate = billedMinor > 0 ? Math.min(100, Math.round((paidMinor / billedMinor) * 100)) : 0;
        return {
            id: arm.id,
            label: `${arm.level_name} ${arm.arm_label}`,
            studentCount: armStudents.length,
            owingCount,
            billed: toMajorUnits(billedMinor),
            paid: toMajorUnits(paidMinor),
            outstanding: toMajorUnits(outstandingMinor),
            rate
        };
    }).sort((a, b) => b.outstanding - a.outstanding);

    return {
        scopedEntriesCount: scopedEntries.length,
        assets: {
            cashChannels,
            totalCash: toMajorUnits(totalCashMinor),
            arCurrent: toMajorUnits(arCurrentMinor),
            arOverdue: toMajorUnits(arOverdueMinor),
            totalReceivables: toMajorUnits(totalReceivablesMinor),
            totalAssets: toMajorUnits(totalAssetsMinor)
        },
        liabilitiesAndEquity: {
            unearnedPrepayments: toMajorUnits(unearnedPrepaymentsMinor),
            grossBilledRevenue: toMajorUnits(grossBilledMinor),
            waiversGranted: toMajorUnits(waiversGrantedMinor),
            netFundEquity: toMajorUnits(netFundEquityMinor),
            totalLiabilitiesAndEquity: toMajorUnits(totalLiabilitiesAndEquityMinor)
        },
        aging,
        categoryBreakdown,
        classBreakdown,
        variance: toMajorUnits(Math.abs(totalAssetsMinor - totalLiabilitiesAndEquityMinor))
    };
}

export async function renderBursaryModule(container, { tenant, operator, initialReceipt = '', initialSubtab = '', onOpenMarketplace }) {
    const installedSlugs = new Set((tenant.modules || []).map((m) => m.module_slug));
    const bursaryMod = (tenant.modules || []).find((m) => m.module_slug === 'bursary_ledger');
    const paystackMod = (tenant.modules || []).find((m) => m.module_slug === 'paystack_gateway');
    const monoMod = (tenant.modules || []).find((m) => m.module_slug === 'mono_direct_debit');

    // Clean up any prior container-level delegation from previous visits to /bursary
    if (Array.isArray(container.__bursaryDelegationCleanups)) {
        container.__bursaryDelegationCleanups.forEach((fn) => { try { fn(); } catch {} });
    }
    container.__bursaryDelegationCleanups = [];

    if (!installedSlugs.has('bursary_ledger')) {
        container.innerHTML = `
            <div class="surface-card p-5 text-center mx-auto lobey-empty-card">
                <div class="lobey-empty-icon mb-3">${renderIcon('bursary', { size: 26 })}</div>
                <h2 class="font-editorial h3 text-white mb-2">Bursary &amp; Fee Ledger Not Enabled</h2>
                <p class="text-muted-ink small mb-4">
                    Install the <strong>Bursary, Fee Invoicing &amp; Budget Allocator</strong> module from the Marketplace to activate termly fee schedules, official invoices, balance sheets, and offline receipt minting.
                </p>
                <button type="button" id="go-marketplace-btn" class="btn btn-primary-minimal px-4 py-2 d-inline-flex align-items-center gap-2">
                    <span>Open App Store</span> ${renderIcon('arrow-right', { size: 15 })}
                </button>
            </div>
        `;
        container.__bursaryDelegationCleanups.push(
            delegateEvent(container, 'click', '#go-marketplace-btn', () => {
                if (onOpenMarketplace) onOpenMarketplace();
            })
        );
        return;
    }

    const currency = bursaryMod?.public_settings?.currency || tenant.general_config?.default_currency || 'NGN';
    const receiptPrefix = bursaryMod?.public_settings?.receipt_prefix || tenant.general_config?.receipt_prefix || 'RCT';
    const paystackReady = Boolean(paystackMod);
    const monoReady = Boolean(monoMod);
    const defaultSession = tenant.curriculum?.calendar?.current_session || '2026/2027';
    const defaultTerm = tenant.curriculum?.calendar?.active_term || tenant.curriculum?.calendar?.labels?.[0] || 'First Term';

    const state = {
        subtab: (initialSubtab && ['ledger', 'structures', 'statements', 'templates', 'paystack'].includes(initialSubtab)) ? initialSubtab : 'ledger',
        ledgerView: initialReceipt ? 'timeline' : 'balances',
        highlightReceipt: initialReceipt || '',
        academicYear: defaultSession,
        termLabel: defaultTerm,
        search: '',
        balanceStatusFilter: 'all',
        balanceClassFilter: 'all',
        timelineTypeFilter: 'all',
        timelineTermFilter: 'all',
        statementPeriodMode: 'term',
        gatewayMode: paystackReady ? 'paystack' : (monoReady ? 'mono' : 'paystack'),
        selectedStudentId: '',
        banner: null,
        balancesPage: 1,
        balancesPageSize: 15,
        timelinePage: 1,
        timelinePageSize: 20,
        structuresPage: 1,
        structuresPageSize: 12,
        classBsPage: 1,
        classBsPageSize: 10
    };

    // Handle Paystack callback verification (?reference=... or ?trxref=...)
    const urlParams = new URLSearchParams(window.location.search);
    const paystackRef = urlParams.get('reference') || urlParams.get('trxref');
    if (paystackRef && navigator.onLine) {
        container.innerHTML = renderBursarySkeleton();
        try {
            const res = await fetch('/api/v1/bursary/paystack/verify', {
                method: 'POST',
                headers: resolveBearerHeaders(tenant.id),
                body: JSON.stringify({ reference: paystackRef, recorded_by: operator.id })
            });
            const verified = await res.json();
            if (res.ok && verified.entry) {
                const cleanEntry = {
                    ...verified.entry,
                    amount: normalizeCurrency(verified.entry.amount),
                    created_at_ms: Number(verified.entry.created_at_ms) || Date.now(),
                    updated_at: Number(verified.entry.updated_at) || Date.now()
                };
                delete cleanEntry.tenant_id;
                await db.bursary_ledger_entries.bulkPut([cleanEntry]);
                state.banner = {
                    type: 'success',
                    text: `Paystack payment verified! Receipt ${verified.receipt_no} for ${fmtMoney(verified.amount, verified.currency || currency)} credited to the immutable ledger.`
                };
            } else {
                state.banner = { type: 'danger', text: verified.error || 'Could not verify Paystack transaction.' };
            }
        } catch {
            state.banner = { type: 'danger', text: 'Network error verifying Paystack transaction.' };
        }
        window.history.replaceState({}, '', '/bursary');
    }

    // Asynchronous background sync hydration into Dexie via bulkPut() (0ms IndexedDB-first UI)
    if (navigator.onLine) {
        fetch(`/api/v1/bursary/snapshot?currency=${encodeURIComponent(currency)}`, {
            method: 'GET',
            headers: resolveBearerHeaders(tenant.id)
        })
            .then((r) => (r.ok ? r.json() : null))
            .then(async (snap) => {
                if (snap && snap.status === 'ok') {
                    await bulkUpsertBursarySnapshot(snap);
                }
            })
            .catch(() => {});
    }

    async function loadData() {
        // Strictly single-tenant IndexedDB reads on Bursary tables (zero tenant_id scoping)
        const [rawArms, rawStudents, rawStructs, rawEntries, rawTemplates] = await Promise.all([
            db.class_arms.toArray(),
            db.students.toArray(),
            db.fee_structures.toArray(),
            db.bursary_ledger_entries.toArray(),
            db.bursary_document_templates.toArray()
        ]);

        const classArms = rawArms.filter((r) => !r.is_deleted);
        const students = filterScopedStudents(
            rawStudents.filter((r) => !r.is_deleted).sort((a, b) =>
                `${a.last_name} ${a.first_name}`.localeCompare(`${b.last_name} ${b.first_name}`)
            ),
            operator
        );
        const feeStructures = rawStructs
            .filter((r) => !r.is_deleted)
            .sort((a, b) => (Number(b.updated_at) || 0) - (Number(a.updated_at) || 0));
        const entries = filterScopedLedger(
            rawEntries.sort((a, b) => (Number(b.created_at_ms) || 0) - (Number(a.created_at_ms) || 0)),
            operator
        );
        const templates = rawTemplates
            .filter((t) => !t.is_deleted)
            .sort((a, b) => (Number(b.is_default) || 0) - (Number(a.is_default) || 0));

        if (!state.selectedStudentId && students.length > 0) {
            state.selectedStudentId = students[0].id;
        }
        return { classArms, students, feeStructures, entries, templates };
    }

    function openPrintableReceipt({ schoolName, branding = {}, student, className, entry, balanceAfter, templates = [] }) {
        const normBrand = normalizeDocumentBranding(branding);
        const isThermal = normBrand.receipt_config.style === 'thermal';
        const studentFullName = student ? `${student.first_name} ${student.last_name}` : entry.student_id;
        const customReceiptTpl = templates.find((t) => t.template_type === 'receipt' && Number(t.is_default) === 1);

        const sheetMarkup = customReceiptTpl
            ? interpolateRawTemplate(customReceiptTpl.raw_html, {
                school_name: schoolName,
                student_name: studentFullName,
                admission_no: student?.admission_no || '\u2014',
                class_arm: className || '\u2014',
                academic_year: entry.academic_year || '',
                term_label: entry.term_label || '',
                receipt_no: entry.receipt_no || entry.id,
                title: entry.title || 'Fee Payment',
                payment_channel: String(entry.payment_channel || 'cash').toUpperCase(),
                amount: fmtMoney(entry.amount, currency),
                balance_after: fmtMoney(Math.max(0, balanceAfter), currency),
                date: new Date(Number(entry.created_at_ms) || Date.now()).toLocaleDateString(),
                signatory_name: normBrand.signatory_name || 'Authorized Bursar'
            })
            : buildReceiptSheetMarkup({
                schoolName,
                branding: normBrand,
                studentName: studentFullName,
                admissionNo: student?.admission_no || '\u2014',
                className: className || '\u2014',
                entry,
                currency,
                balanceAfter
            });

        openPrintWindow({
            title: `Receipt ${entry.receipt_no || entry.id}`,
            maxWidth: '540px',
            isThermal,
            branding: normBrand,
            markup: sheetMarkup
        });
    }

    async function openStudentInvoicePrinter({ student, classMap, entries, feeStructures, templates = [] }) {
        if (!student) return;
        const cachedTenantRec = await db.tenants.get(tenant.id);
        const branding = cachedTenantRec?.document_branding || tenant.document_branding || {};
        const normBrand = normalizeDocumentBranding(branding);
        const fsById = new Map(feeStructures.map((f) => [f.id, f]));

        const stuEntries = entries.filter((e) => e.student_id === student.id);
        const termDebits = stuEntries.filter((e) => e.entry_type === 'debit' && e.academic_year === state.academicYear && e.term_label === state.termLabel);
        const termCreditsMinor = stuEntries
            .filter((e) => e.entry_type === 'credit' && e.academic_year === state.academicYear && e.term_label === state.termLabel)
            .reduce((s, e) => s + toMinorUnits(e.amount), 0);

        const priorEntries = stuEntries.filter((e) => !(e.academic_year === state.academicYear && e.term_label === state.termLabel));
        const openingArrearsMinor = priorEntries.reduce(
            (s, e) => s + (e.entry_type === 'debit' ? toMinorUnits(e.amount) : -toMinorUnits(e.amount)),
            0
        );

        const lineItems = termDebits.map((d) => {
            const linked = d.external_reference ? fsById.get(d.external_reference) : null;
            const cat = d.fee_category || linked?.category || 'tuition';
            return {
                fee_code: linked?.fee_code || getCategoryMeta(cat).gl,
                title: d.title,
                category: cat,
                due_date: d.due_date || linked?.due_date || '',
                amount: normalizeCurrency(d.amount)
            };
        });

        const isProForma = lineItems.length === 0;
        if (isProForma) {
            const scheduled = feeStructures.filter((f) =>
                f.academic_year === state.academicYear &&
                f.term_label === state.termLabel &&
                (!f.class_arm_id || f.class_arm_id === student.class_arm_id) &&
                Number(f.is_mandatory ?? 1) === 1
            );
            for (const f of scheduled) {
                lineItems.push({
                    fee_code: f.fee_code || getCategoryMeta(f.category).gl,
                    title: `${f.title} (Scheduled)`,
                    category: f.category || 'tuition',
                    due_date: f.due_date || '',
                    amount: computeDiscountedAmount(f.amount, f.discount_pct || 0)
                });
            }
        }

        const termChargesMinor = lineItems.reduce((s, li) => s + toMinorUnits(li.amount), 0);
        const netBalance = toMajorUnits(openingArrearsMinor + termChargesMinor - termCreditsMinor);
        const firstInv = termDebits.find((d) => d.invoice_no)?.invoice_no || `INV-${state.academicYear.slice(0, 4)}-${student.admission_no || student.id.slice(0, 6)}`;
        const dueDate = lineItems.find((li) => li.due_date)?.due_date || defaultDueDateStr(14);
        const customInvoiceTpl = templates.find((t) => t.template_type === 'invoice' && Number(t.is_default) === 1);

        const lineItemsTableHtml = `<table class="doc-table"><thead><tr><th>GL</th><th>Description</th><th>Amount</th></tr></thead><tbody>${lineItems.map((li) => `<tr><td class="doc-mono">${esc(li.fee_code)}</td><td>${esc(li.title)}</td><td class="doc-mono">${esc(fmtMoney(li.amount, currency))}</td></tr>`).join('')}</tbody></table>`;

        const markup = customInvoiceTpl
            ? interpolateRawTemplate(customInvoiceTpl.raw_html, {
                school_name: tenant.school_name,
                student_name: `${student.first_name} ${student.last_name}`,
                admission_no: student.admission_no || '\u2014',
                class_arm: classMap.get(student.class_arm_id) || '\u2014',
                academic_year: state.academicYear,
                term_label: state.termLabel,
                invoice_no: isProForma ? `${firstInv} (PRO-FORMA)` : firstInv,
                due_date: dueDate,
                line_items_html: lineItemsTableHtml,
                net_balance: fmtMoney(netBalance, currency),
                date: new Date().toLocaleDateString(),
                signatory_name: normBrand.signatory_name || 'Authorized Bursar'
            })
            : buildTermInvoiceSheetMarkup({
                schoolName: tenant.school_name,
                branding,
                invoiceNo: isProForma ? `${firstInv} (PRO-FORMA)` : firstInv,
                issueDate: new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }),
                dueDate,
                academicYear: state.academicYear,
                termLabel: state.termLabel,
                student,
                className: classMap.get(student.class_arm_id) || '\u2014',
                currency,
                lineItems,
                openingArrears: toMajorUnits(openingArrearsMinor),
                termCredits: toMajorUnits(termCreditsMinor),
                netBalance,
                paymentNotes: `Please quote Admission No. ${student.admission_no || ''} when paying via bank transfer or Paystack.`
            });

        openPrintWindow({
            title: `Fee Invoice \u2014 ${student.first_name} ${student.last_name}`,
            maxWidth: '720px',
            branding,
            markup
        });
    }

    async function openStudentContractPrinter({ student, classMap, balances, templates = [] }) {
        if (!student) return;
        const cachedTenantRec = await db.tenants.get(tenant.id);
        const branding = normalizeDocumentBranding(cachedTenantRec?.document_branding || tenant.document_branding || {});
        const b = balances.get(student.id) || { debitMinor: 0, creditMinor: 0 };
        const netMajor = toMajorUnits(Math.max(0, b.debitMinor - b.creditMinor));
        const tpl = templates.find((t) => t.template_type === 'contract' && Number(t.is_default) === 1);
        const rawHtml = tpl ? tpl.raw_html : DEFAULT_RAW_TEMPLATES.contract;

        const markup = interpolateRawTemplate(rawHtml, {
            school_name: tenant.school_name,
            student_name: `${student.first_name} ${student.last_name}`,
            admission_no: student.admission_no || '\u2014',
            class_arm: classMap.get(student.class_arm_id) || '\u2014',
            academic_year: state.academicYear,
            term_label: state.termLabel,
            net_balance: fmtMoney(netMajor, currency),
            due_date: defaultDueDateStr(21),
            date: new Date().toLocaleDateString(),
            signatory_name: branding.signatory_name || 'Authorized Bursar'
        });

        openPrintWindow({
            title: `Tuition Contract \u2014 ${student.first_name} ${student.last_name}`,
            maxWidth: '720px',
            branding,
            markup
        });
    }

    // Bind container-level event delegation ONCE per module mount (cleaned up on revisit)
    let containerDelegated = false;
    function ensureContainerDelegation() {
        if (containerDelegated) return;
        containerDelegated = true;

        container.__bursaryDelegationCleanups.push(
            delegateEvent(container, 'click', '#dismiss-burs-banner', () => {
                state.banner = null;
                render();
            }),
            delegateEvent(container, 'click', '[data-burs-tab]', (e, btn) => {
                state.subtab = btn.dataset.bursTab;
                render();
            }),
            // Bootstrap Popper.js Dropdown Submenu Toggle Delegation
            delegateEvent(container, 'click', '.lobey-submenu-toggle', (e, btn) => {
                e.preventDefault();
                e.stopPropagation();
                const subLi = btn.closest('.dropdown-submenu');
                if (!subLi) return;
                const parentMenu = subLi.closest('.dropdown-menu');
                parentMenu?.querySelectorAll('.dropdown-submenu.is-open').forEach((other) => {
                    if (other !== subLi) {
                        other.classList.remove('is-open');
                        other.querySelector('.lobey-submenu-toggle')?.setAttribute('aria-expanded', 'false');
                    }
                });
                const nextOpen = !subLi.classList.contains('is-open');
                subLi.classList.toggle('is-open', nextOpen);
                btn.setAttribute('aria-expanded', String(nextOpen));
            })
        );
    }

    async function render() {
        ensureContainerDelegation();
        const { classArms, students, feeStructures, entries, templates } = await loadData();
        const classMap = new Map(classArms.map((c) => [c.id, `${c.level_name} ${c.arm_label}`]));
        const studentMap = new Map(students.map((s) => [s.id, s]));
        const sessions = getAvailableSessions(tenant);

        let terms = [];
        if (state.academicYear) {
            terms = await fetchTermsForSession(tenant, state.academicYear);
            const termLabels = terms.map((t) => (typeof t === 'object' ? (t.id || t.label) : t));
            if (!termLabels.includes(state.termLabel) && termLabels.length > 0) {
                const active = terms.find((t) => t.is_active);
                state.termLabel = active ? (active.id || active.label) : termLabels[0];
            }
        }

        // Exact integer minor-unit ledger summation
        let totalBilledMinor = 0;
        let totalCollectedMinor = 0;
        const balances = new Map();
        for (const e of entries) {
            const amtMinor = toMinorUnits(e.amount);
            const cur = balances.get(e.student_id) || { debitMinor: 0, creditMinor: 0 };
            if (e.entry_type === 'debit') {
                cur.debitMinor += amtMinor;
                totalBilledMinor += amtMinor;
            } else {
                cur.creditMinor += amtMinor;
                totalCollectedMinor += amtMinor;
            }
            balances.set(e.student_id, cur);
        }

        const totalBilled = toMajorUnits(totalBilledMinor);
        const totalCollected = toMajorUnits(totalCollectedMinor);
        const totalReceivables = toMajorUnits(Math.max(0, totalBilledMinor - totalCollectedMinor));
        const collectionRate = totalBilledMinor > 0
            ? Math.min(100, Math.round((totalCollectedMinor / totalBilledMinor) * 100))
            : 0;

        // Automatic KPI masking for non-bursary roles from JWT permissions_matrix_json
        const maskFinance = shouldMaskFinance(operator);
        const dispMoney = (val) => (maskFinance ? '\u2022\u2022\u2022\u2022\u2022\u2022' : fmtMoney(val, currency));

        container.innerHTML = `
            <div class="lobey-bursary-shell">
                <div class="d-flex flex-wrap justify-content-between align-items-end gap-3 mb-4 lobey-minw-children">
                    <div>
                        <p class="text-subtle-ink small mb-1">${esc(state.academicYear)} &middot; ${esc(state.termLabel)} &middot; Single-Tenant Accrual (${esc(currency)})</p>
                        <h1 class="font-editorial display-6 text-white mb-0">Bursary &amp; Fee Ledger</h1>
                    </div>
                    <div class="lobey-subtabs" role="tablist" aria-label="Bursary modules">
                        <button type="button" class="lobey-subtab ${state.subtab === 'ledger' ? 'active' : ''}" data-burs-tab="ledger" data-tooltip="Ledger &amp; Student Invoices" data-tooltip-pos="bottom" aria-label="Ledger and Student Invoices">
                            ${renderIcon('receipt', { size: 15 })}<span>Ledger</span>
                        </button>
                        <button type="button" class="lobey-subtab ${state.subtab === 'structures' ? 'active' : ''}" data-burs-tab="structures" data-tooltip="Per-Term Fee Configuration Engine" data-tooltip-pos="bottom" aria-label="Term Fee Configuration">
                            ${renderIcon('sliders', { size: 15 })}<span>Fees</span>
                        </button>
                        <button type="button" class="lobey-subtab ${state.subtab === 'statements' ? 'active' : ''}" data-burs-tab="statements" data-tooltip="GAAP Balance Sheet &amp; A/R Aging" data-tooltip-pos="bottom" aria-label="Balance Sheet">
                            ${renderIcon('analytics', { size: 15 })}<span>Balance</span>
                        </button>
                        <button type="button" class="lobey-subtab ${state.subtab === 'templates' ? 'active' : ''}" data-burs-tab="templates" data-tooltip="Raw HTML Contract, Invoice &amp; Receipt Templates" data-tooltip-pos="bottom" aria-label="Document Templates">
                            ${renderIcon('file-invoice', { size: 15 })}<span>Templates</span>
                        </button>
                        <button type="button" class="lobey-subtab ${state.subtab === 'paystack' ? 'active' : ''}" data-burs-tab="paystack" data-tooltip="Paystack &amp; Mono Direct Debit Gateways" data-tooltip-pos="bottom" aria-label="Gateways">
                            ${renderIcon('checkout', { size: 15 })}<span>Gateways</span>
                        </button>
                    </div>
                </div>

                ${state.banner ? `
                    <div class="alert alert-${esc(state.banner.type)} py-2 small d-flex justify-content-between align-items-center mb-4 lobey-minw-children">
                        <span>${esc(state.banner.text)}</span>
                        <button type="button" class="btn-close btn-sm" id="dismiss-burs-banner" aria-label="Dismiss alert"></button>
                    </div>
                ` : ''}

                <div class="row g-3 mb-4 lp-hscroll-row lp-hscroll-row--compact lobey-minw-children">
                    <div class="col-sm-6 col-xl-3">
                        <div class="lobey-kpi-card">
                            <div class="d-flex justify-content-between align-items-center mb-2 lobey-minw-children">
                                <span class="text-subtle-ink small text-truncate">Gross Billed (Debits)</span>
                                <span class="lobey-kpi-icon">${renderIcon('file-invoice', { size: 17 })}</span>
                            </div>
                            <div class="h4 fw-semibold text-white font-mono-subtle tabular-nums mb-0 text-truncate">${esc(dispMoney(totalBilled))}</div>
                        </div>
                    </div>
                    <div class="col-sm-6 col-xl-3">
                        <div class="lobey-kpi-card">
                            <div class="d-flex justify-content-between align-items-center mb-2 lobey-minw-children">
                                <span class="text-subtle-ink small text-truncate">Total Collected (Credits)</span>
                                <span class="lobey-kpi-icon text-status-success">${renderIcon('check-circle', { size: 17 })}</span>
                            </div>
                            <div class="h4 fw-semibold font-mono-subtle tabular-nums mb-0 text-status-success text-truncate">${esc(dispMoney(totalCollected))}</div>
                        </div>
                    </div>
                    <div class="col-sm-6 col-xl-3">
                        <div class="lobey-kpi-card">
                            <div class="d-flex justify-content-between align-items-center mb-2 lobey-minw-children">
                                <span class="text-subtle-ink small text-truncate">Accounts Receivable</span>
                                <span class="lobey-kpi-icon text-status-warning">${renderIcon('clock', { size: 17 })}</span>
                            </div>
                            <div class="h4 fw-semibold font-mono-subtle tabular-nums mb-0 text-status-warning text-truncate">${esc(dispMoney(totalReceivables))}</div>
                        </div>
                    </div>
                    <div class="col-sm-6 col-xl-3">
                        <div class="lobey-kpi-card">
                            <div class="d-flex justify-content-between align-items-center mb-2 lobey-minw-children">
                                <span class="text-subtle-ink small text-truncate">Collection Efficiency</span>
                                <span class="lobey-kpi-icon">${renderIcon('analytics', { size: 17 })}</span>
                            </div>
                            <div class="d-flex align-items-baseline justify-content-between gap-2 mb-1 lobey-minw-children">
                                <div class="h4 fw-semibold text-white font-mono-subtle tabular-nums mb-0">${maskFinance ? '\u2022\u2022%' : `${collectionRate}%`}</div>
                                <span class="small text-subtle-ink tabular-nums">${entries.length} entries</span>
                            </div>
                            <progress class="lobey-progress lobey-progress--success" value="${maskFinance ? 0 : collectionRate}" max="100"></progress>
                        </div>
                    </div>
                </div>

                <div id="burs-view-body" class="lobey-minw-children"></div>
            </div>
        `;

        const body = container.querySelector('#burs-view-body');
        if (state.subtab === 'ledger') {
            renderLedgerTab(body, { students, classArms, feeStructures, entries, templates, balances, studentMap, classMap, terms, sessions, maskFinance });
        } else if (state.subtab === 'structures') {
            renderStructuresTab(body, { classArms, students, feeStructures, entries, classMap, terms, sessions, maskFinance });
        } else if (state.subtab === 'statements') {
            renderBalanceSheetTab(body, { classArms, students, feeStructures, entries, terms, sessions, maskFinance });
        } else if (state.subtab === 'templates') {
            renderTemplatesTab(body, { templates, students, classMap, balances });
        } else {
            renderGatewaysTab(body, { students, balances, terms, sessions });
        }
    }

    // =========================================================================
    // SUB-TAB 1: LEDGER, STUDENT BALANCES & UNIFIED *** POPPER DROPDOWN MENUS
    // =========================================================================
    function renderLedgerTab(body, ctx) {
        const { students, classArms, feeStructures, entries, templates, balances, studentMap, classMap, terms, sessions, maskFinance } = ctx;
        const ledgerView = state.ledgerView || 'balances';
        const q = state.search.trim().toLowerCase();
        const canCreate = canPerformAction(operator, 'can_create');
        const canExport = canPerformAction(operator, 'can_export_print');

        const filteredStudents = students.filter((s) => {
            if (state.balanceClassFilter !== 'all' && s.class_arm_id !== state.balanceClassFilter) return false;
            const b = balances.get(s.id) || { debitMinor: 0, creditMinor: 0 };
            const balMinor = b.debitMinor - b.creditMinor;
            if (state.balanceStatusFilter === 'owing' && balMinor <= 0) return false;
            if (state.balanceStatusFilter === 'cleared' && balMinor !== 0) return false;
            if (state.balanceStatusFilter === 'credit' && balMinor >= 0) return false;
            if (q && !`${s.first_name} ${s.last_name} ${s.admission_no || ''}`.toLowerCase().includes(q)) return false;
            return true;
        });

        const filteredEntries = entries.filter((e) => {
            if (state.timelineTypeFilter !== 'all' && e.entry_type !== state.timelineTypeFilter) return false;
            if (state.timelineTermFilter !== 'all' && e.term_label !== state.timelineTermFilter) return false;
            if (q) {
                const st = studentMap.get(e.student_id);
                const hay = `${st?.first_name || ''} ${st?.last_name || ''} ${st?.admission_no || ''} ${e.title || ''} ${e.receipt_no || ''} ${e.invoice_no || ''}`.toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });

        const balPaged = paginateArray(filteredStudents, state.balancesPage, state.balancesPageSize);
        state.balancesPage = balPaged.page;

        const tlPaged = paginateArray(filteredEntries, state.timelinePage, state.timelinePageSize);
        state.timelinePage = tlPaged.page;

        const openMintReceiptDrawer = (preselectedStudentId = state.selectedStudentId) => {
            DrawerManager.open({
                title: 'Record Payment & Mint Receipt',
                subtitle: 'Appends an immutable credit entry \u00b7 Instant 0ms IndexedDB write',
                kicker: 'CASH OFFICE',
                icon: 'receipt',
                size: 'md',
                expandable: true,
                menuItems: [
                    {
                        label: 'Auto-Fill Balance Due',
                        icon: 'dollar-sign',
                        onSelect: () => {
                            const sel = document.querySelector('#offline-receipt-form select[name="student_id"]');
                            const amtInput = document.querySelector('#offline-receipt-form input[name="amount"]');
                            if (sel && amtInput) {
                                const b = balances.get(sel.value) || { debitMinor: 0, creditMinor: 0 };
                                const owe = toMajorUnits(Math.max(0, b.debitMinor - b.creditMinor));
                                amtInput.value = owe.toFixed(2);
                                toast.info('Applied', `Amount set to balance due: ${fmtMoney(owe, currency)}`);
                            }
                        }
                    },
                    {
                        label: 'Auto-Calculate 10% Waiver',
                        icon: 'percent',
                        onSelect: () => {
                            const sel = document.querySelector('#offline-receipt-form select[name="student_id"]');
                            const amtInput = document.querySelector('#offline-receipt-form input[name="amount"]');
                            const chanSel = document.querySelector('#offline-receipt-form select[name="payment_channel"]');
                            if (sel && amtInput) {
                                const b = balances.get(sel.value) || { debitMinor: 0, creditMinor: 0 };
                                const oweMinor = Math.max(0, b.debitMinor - b.creditMinor);
                                const discount = toMajorUnits(Math.round(oweMinor * 0.1));
                                amtInput.value = discount.toFixed(2);
                                if (chanSel) chanSel.value = 'waiver';
                                toast.info('Discount Applied', `10% waiver calculated: ${fmtMoney(discount, currency)}`);
                            }
                        }
                    }
                ],
                bodyHtml: `
                    <form id="offline-receipt-form">
                        <div class="mb-3">
                            <label class="lobey-label">Student</label>
                            <select name="student_id" required class="form-select lobey-input">
                                ${students.map((s) => {
                                    const b = balances.get(s.id) || { debitMinor: 0, creditMinor: 0 };
                                    const owe = toMajorUnits(Math.max(0, b.debitMinor - b.creditMinor));
                                    return `<option value="${esc(s.id)}" ${s.id === preselectedStudentId ? 'selected' : ''}>${esc(s.first_name)} ${esc(s.last_name)} (${esc(s.admission_no)}) \u2014 Due: ${maskFinance ? '\u2022\u2022\u2022\u2022' : esc(fmtMoney(owe, currency))}</option>`;
                                }).join('') || '<option value="">No students admitted</option>'}
                            </select>
                        </div>
                        <div class="row g-2 mb-3 lobey-minw-children">
                            <div class="col-6">
                                <label class="lobey-label">Amount (${esc(currency)})</label>
                                <input name="amount" type="number" step="0.01" min="0.01" required autofocus placeholder="50000.00" class="form-control lobey-input font-mono-subtle tabular-nums" />
                            </div>
                            <div class="col-6">
                                <label class="lobey-label">Payment Channel</label>
                                <select name="payment_channel" class="form-select lobey-input">
                                    <option value="cash">Cash</option>
                                    <option value="bank_transfer">Bank Transfer</option>
                                    <option value="pos">POS Terminal</option>
                                    <option value="waiver">Scholarship / Waiver</option>
                                </select>
                            </div>
                        </div>
                        <div class="row g-2 mb-3 lobey-minw-children">
                            <div class="col-6">
                                <label class="lobey-label">Academic Session</label>
                                <select name="academic_year" id="rcpt-session-select" class="form-select lobey-input font-mono-subtle tabular-nums" required>
                                    ${sessions.map((s) => `
                                        <option value="${esc(s.id)}" ${s.id === state.academicYear ? 'selected' : ''}>
                                            ${esc(s.name)}${s.is_current ? ' (Current)' : ''}
                                        </option>
                                    `).join('')}
                                </select>
                            </div>
                            <div class="col-6">
                                <label class="lobey-label">Term</label>
                                <select name="term_label" id="rcpt-term-select" class="form-select lobey-input" required ${!state.academicYear ? 'disabled' : ''}>
                                    ${!state.academicYear
                                        ? '<option value="">Select session first...</option>'
                                        : terms.map((t) => {
                                            const val = typeof t === 'object' ? (t.id || t.label) : t;
                                            const lbl = typeof t === 'object' ? (t.label || t.id) : t;
                                            return `<option value="${esc(val)}" ${val === state.termLabel ? 'selected' : ''}>${esc(lbl)}</option>`;
                                        }).join('')}
                                </select>
                            </div>
                        </div>
                        <div class="mb-3">
                            <label class="lobey-label">Description</label>
                            <input name="title" required value="Tuition Fee Payment" class="form-control lobey-input" />
                        </div>
                        <div class="surface-inset p-3">
                            <div class="form-check form-switch mb-0">
                                <input class="form-check-input" type="checkbox" role="switch" id="burs-keep-open-next" name="keep_open" />
                                <label class="form-check-label small text-muted-ink" for="burs-keep-open-next">
                                    Keep drawer open to mint consecutive receipts
                                </label>
                            </div>
                        </div>
                    </form>
                `,
                footerHtml: `
                    <button type="button" class="btn btn-ghost-minimal btn-sm px-3" data-drawer-close>Cancel</button>
                    <button type="submit" form="offline-receipt-form" id="burs-mint-submit-btn" class="btn btn-primary-minimal btn-sm px-4 d-inline-flex align-items-center justify-content-center gap-2" ${students.length === 0 ? 'disabled' : ''}>
                        ${renderIcon('printer', { size: 15 })}<span>Record &amp; Mint Receipt</span>
                    </button>
                `,
                onMount: ({ bodyEl, footerEl, markDirty, close }) => {
                    const form = bodyEl.querySelector('#offline-receipt-form');
                    delegateEvent(bodyEl, 'change', '#rcpt-session-select', async (e, selEl) => {
                        const sId = selEl.value.trim();
                        const tSel = bodyEl.querySelector('#rcpt-term-select');
                        if (!tSel) return;
                        tSel.disabled = true;
                        tSel.innerHTML = '<option value="">Loading terms...</option>';
                        try {
                            const fetched = await fetchTermsForSession(tenant, sId);
                            tSel.disabled = false;
                            tSel.innerHTML = fetched.map((t) => {
                                const val = typeof t === 'object' ? (t.id || t.label) : t;
                                const lbl = typeof t === 'object' ? (t.label || t.id) : t;
                                return `<option value="${esc(val)}">${esc(lbl)}</option>`;
                            }).join('');
                        } catch {
                            tSel.innerHTML = '<option value="">Error loading terms</option>';
                        }
                    });
                    form?.addEventListener('submit', async (e) => {
                        e.preventDefault();
                        const submitBtn = footerEl.querySelector('#burs-mint-submit-btn');
                        const fd = new FormData(form);
                        const studentId = String(fd.get('student_id') || '');
                        const amountMinor = toMinorUnits(fd.get('amount'));
                        const keepOpen = Boolean(bodyEl.querySelector('#burs-keep-open-next')?.checked);
                        if (!studentId || amountMinor <= 0) return;

                        const amount = toMajorUnits(amountMinor);
                        setButtonLoading(submitBtn, true, 'Recording...');

                        const now = Date.now();
                        const randCode = Math.random().toString(36).substring(2, 6).toUpperCase();
                        const receiptNo = `${receiptPrefix}-${new Date().getFullYear()}-${randCode}`;

                        const entry = {
                            id: crypto.randomUUID(),
                            student_id: studentId,
                            entry_type: 'credit',
                            amount,
                            academic_year: String(fd.get('academic_year') || state.academicYear),
                            term_label: String(fd.get('term_label') || state.termLabel),
                            title: String(fd.get('title') || 'Tuition Fee Payment').trim(),
                            receipt_no: receiptNo,
                            invoice_no: null,
                            due_date: null,
                            fee_category: null,
                            payment_channel: String(fd.get('payment_channel') || 'cash'),
                            external_reference: null,
                            recorded_by: operator.id,
                            created_at_ms: now,
                            updated_at: now
                        };

                        await db.bursary_ledger_entries.bulkPut([entry]);
                        await enqueueBulkMutations([{
                            tenantId: tenant.id,
                            userId: operator.id,
                            moduleSlug: 'bursary_ledger',
                            entityTable: 'bursary_ledger_entries',
                            entityId: entry.id,
                            action: 'insert',
                            payload: entry,
                            label: `Receipt ${receiptNo}`
                        }]);

                        const st = studentMap.get(studentId);
                        const prevBal = balances.get(studentId) || { debitMinor: 0, creditMinor: 0 };
                        const balanceAfter = toMajorUnits(prevBal.debitMinor - (prevBal.creditMinor + amountMinor));
                        const cachedTenantRec = await db.tenants.get(tenant.id);
                        markDirty(false);

                        if (!keepOpen) {
                            close(true);
                        } else {
                            setButtonLoading(submitBtn, false);
                            const amtInput = form.querySelector('input[name="amount"]');
                            if (amtInput) { amtInput.value = ''; amtInput.focus(); }
                        }

                        openPrintableReceipt({
                            schoolName: tenant.school_name,
                            branding: cachedTenantRec?.document_branding || tenant.document_branding || {},
                            student: st,
                            className: st ? classMap.get(st.class_arm_id) : '',
                            entry,
                            balanceAfter,
                            templates
                        });
                        toast.success('Receipt minted', `${receiptNo} saved offline (${fmtMoney(amount, currency)}).`);
                        render();
                    });
                }
            });
        };

        const hasActiveFilter = ledgerView === 'balances'
            ? (state.balanceStatusFilter !== 'all' || state.balanceClassFilter !== 'all')
            : (state.timelineTypeFilter !== 'all' || state.timelineTermFilter !== 'all');

        const termOptionsList = terms.map((t) => (typeof t === 'object' ? (t.id || t.label) : t));

        body.innerHTML = `
            <div class="surface-card p-3 p-md-4 lobey-minw-children">
                <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3 lobey-minw-children">
                    <div class="d-flex flex-wrap align-items-center gap-2 lobey-minw-children">
                        <div class="lobey-subtabs" role="tablist">
                            <button type="button" class="lobey-subtab ${ledgerView === 'balances' ? 'active' : ''}" data-ledger-view="balances">
                                Student Balances <span class="tabular-nums">(${filteredStudents.length})</span>
                            </button>
                            <button type="button" class="lobey-subtab ${ledgerView === 'timeline' ? 'active' : ''}" data-ledger-view="timeline">
                                Ledger Journal <span class="tabular-nums">(${filteredEntries.length})</span>
                            </button>
                        </div>
                        <div class="lobey-search-pill lobey-search-pill--bursary">
                            ${renderIcon('search', { size: 14, className: 'text-subtle-ink' })}
                            <input id="burs-student-search" type="search" value="${esc(state.search)}" placeholder="Search student, receipt..." aria-label="Search fee ledger" />
                        </div>
                        ${hasActiveFilter ? `<span class="lobey-pill lobey-pill--active">Filtered</span>` : ''}
                    </div>

                    <div class="d-flex align-items-center gap-2 lobey-minw-children">
                        ${canCreate ? `
                            <button type="button" id="burs-open-mint-btn" class="btn btn-primary-minimal btn-sm px-3 py-2 d-inline-flex align-items-center gap-2" ${students.length === 0 ? 'disabled' : ''}>
                                ${renderIcon('plus', { size: 15 })}<span>Record Payment</span>
                            </button>
                        ` : ''}

                        <div class="dropdown lobey-action-dropdown">
                            <button
                                type="button"
                                class="lobey-dots-trigger"
                                data-bs-toggle="dropdown"
                                data-bs-boundary="viewport"
                                data-bs-auto-close="outside"
                                aria-expanded="false"
                                data-tooltip="Filters, Exports &amp; Ledger Tools"
                                aria-label="Filters, Exports and Ledger Tools"
                            >&bull;&bull;&bull;</button>
                            <ul class="dropdown-menu dropdown-menu-end lobey-mono-dropdown">
                                <li><h6 class="dropdown-header lobey-dropdown-header">Ledger Tools &amp; Filters</h6></li>
                                ${ledgerView === 'balances' ? `
                                    <li class="dropstart dropdown-submenu">
                                        <button type="button" class="dropdown-item lobey-submenu-toggle d-flex justify-content-between align-items-center gap-2" aria-expanded="false">
                                            <span>Filter by Balance Status</span>
                                            <span class="lobey-submenu-caret">&rsaquo;</span>
                                        </button>
                                        <ul class="dropdown-menu lobey-mono-dropdown lobey-mono-submenu">
                                            ${[
                                                ['all', 'All Statuses'],
                                                ['owing', 'Owing Balance'],
                                                ['cleared', 'Cleared (0.00)'],
                                                ['credit', 'Prepaid Credit']
                                            ].map(([k, lbl]) => `
                                                <li>
                                                    <button type="button" class="dropdown-item d-flex justify-content-between align-items-center ${state.balanceStatusFilter === k ? 'active' : ''}" data-burs-status-filter="${k}">
                                                        <span>${lbl}</span>
                                                        ${state.balanceStatusFilter === k ? renderIcon('check', { size: 13 }) : ''}
                                                    </button>
                                                </li>
                                            `).join('')}
                                        </ul>
                                    </li>
                                    <li class="dropstart dropdown-submenu">
                                        <button type="button" class="dropdown-item lobey-submenu-toggle d-flex justify-content-between align-items-center gap-2" aria-expanded="false">
                                            <span>Filter by Class Arm</span>
                                            <span class="lobey-submenu-caret">&rsaquo;</span>
                                        </button>
                                        <ul class="dropdown-menu lobey-mono-dropdown lobey-mono-submenu">
                                            <li>
                                                <button type="button" class="dropdown-item d-flex justify-content-between align-items-center ${state.balanceClassFilter === 'all' ? 'active' : ''}" data-burs-class-filter="all">
                                                    <span>All Class Arms</span>
                                                    ${state.balanceClassFilter === 'all' ? renderIcon('check', { size: 13 }) : ''}
                                                </button>
                                            </li>
                                            ${classArms.map((c) => `
                                                <li>
                                                    <button type="button" class="dropdown-item d-flex justify-content-between align-items-center ${state.balanceClassFilter === c.id ? 'active' : ''}" data-burs-class-filter="${esc(c.id)}">
                                                        <span>${esc(c.level_name)} ${esc(c.arm_label)}</span>
                                                        ${state.balanceClassFilter === c.id ? renderIcon('check', { size: 13 }) : ''}
                                                    </button>
                                                </li>
                                            `).join('')}
                                        </ul>
                                    </li>
                                ` : `
                                    <li class="dropstart dropdown-submenu">
                                        <button type="button" class="dropdown-item lobey-submenu-toggle d-flex justify-content-between align-items-center gap-2" aria-expanded="false">
                                            <span>Filter by Entry Type</span>
                                            <span class="lobey-submenu-caret">&rsaquo;</span>
                                        </button>
                                        <ul class="dropdown-menu lobey-mono-dropdown lobey-mono-submenu">
                                            ${[
                                                ['all', 'All Journal Entries'],
                                                ['debit', 'Invoices (Debits)'],
                                                ['credit', 'Receipts (Credits)']
                                            ].map(([k, lbl]) => `
                                                <li>
                                                    <button type="button" class="dropdown-item d-flex justify-content-between align-items-center ${state.timelineTypeFilter === k ? 'active' : ''}" data-burs-type-filter="${k}">
                                                        <span>${lbl}</span>
                                                        ${state.timelineTypeFilter === k ? renderIcon('check', { size: 13 }) : ''}
                                                    </button>
                                                </li>
                                            `).join('')}
                                        </ul>
                                    </li>
                                    <li class="dropstart dropdown-submenu">
                                        <button type="button" class="dropdown-item lobey-submenu-toggle d-flex justify-content-between align-items-center gap-2" aria-expanded="false">
                                            <span>Filter by Term</span>
                                            <span class="lobey-submenu-caret">&rsaquo;</span>
                                        </button>
                                        <ul class="dropdown-menu lobey-mono-dropdown lobey-mono-submenu">
                                            <li>
                                                <button type="button" class="dropdown-item d-flex justify-content-between align-items-center ${state.timelineTermFilter === 'all' ? 'active' : ''}" data-burs-term-filter="all">
                                                    <span>All Terms</span>
                                                    ${state.timelineTermFilter === 'all' ? renderIcon('check', { size: 13 }) : ''}
                                                </button>
                                            </li>
                                            ${termOptionsList.map((tl) => `
                                                <li>
                                                    <button type="button" class="dropdown-item d-flex justify-content-between align-items-center ${state.timelineTermFilter === tl ? 'active' : ''}" data-burs-term-filter="${esc(tl)}">
                                                        <span>${esc(tl)}</span>
                                                        ${state.timelineTermFilter === tl ? renderIcon('check', { size: 13 }) : ''}
                                                    </button>
                                                </li>
                                            `).join('')}
                                        </ul>
                                    </li>
                                `}
                                ${canExport ? `
                                    <li><hr class="dropdown-divider lobey-dropdown-divider" /></li>
                                    <li class="dropstart dropdown-submenu">
                                        <button type="button" class="dropdown-item lobey-submenu-toggle d-flex justify-content-between align-items-center gap-2" aria-expanded="false">
                                            <span>Reports &amp; CSV Export</span>
                                            <span class="lobey-submenu-caret">&rsaquo;</span>
                                        </button>
                                        <ul class="dropdown-menu lobey-mono-dropdown lobey-mono-submenu">
                                            <li>
                                                <button type="button" class="dropdown-item" data-burs-export="${ledgerView === 'balances' ? 'balances-csv' : 'journal-csv'}">
                                                    Export ${ledgerView === 'balances' ? 'Balances' : 'Journal'} CSV
                                                </button>
                                            </li>
                                            <li>
                                                <button type="button" class="dropdown-item" data-burs-export="print-view">
                                                    Print Active Ledger View
                                                </button>
                                            </li>
                                        </ul>
                                    </li>
                                ` : ''}
                                ${hasActiveFilter ? `
                                    <li><hr class="dropdown-divider lobey-dropdown-divider" /></li>
                                    <li>
                                        <button type="button" class="dropdown-item text-status-danger" id="burs-clear-filters-btn">
                                            Reset Active Filters
                                        </button>
                                    </li>
                                ` : ''}
                            </ul>
                        </div>
                    </div>
                </div>

                ${ledgerView === 'balances' ? `
                    <div class="lobey-grid-scroll">
                        <table class="table lobey-table align-middle mb-0">
                            <thead>
                                <tr>
                                    <th class="sticky-col lobey-col-student">Student</th>
                                    <th class="text-end">Billed (Dr)</th>
                                    <th class="text-end">Paid (Cr)</th>
                                    <th class="text-end">Net Balance</th>
                                    <th class="text-end">Status</th>
                                    <th class="text-end">Actions</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${balPaged.items.map((s) => {
                                    const b = balances.get(s.id) || { debitMinor: 0, creditMinor: 0 };
                                    const balMinor = b.debitMinor - b.creditMinor;
                                    const debitMajor = toMajorUnits(b.debitMinor);
                                    const creditMajor = toMajorUnits(b.creditMinor);
                                    const balMajor = toMajorUnits(balMinor);
                                    const statusBadge = balMinor > 0
                                        ? `<span class="lobey-status-icon is-warning" data-tooltip="Balance Owing" aria-label="Balance Owing">${renderIcon('alert-triangle', { size: 13 })}</span>`
                                        : (balMinor < 0
                                            ? `<span class="lobey-status-icon is-info" data-tooltip="Prepaid Credit" aria-label="Prepaid Credit">${renderIcon('sparkles', { size: 13 })}</span>`
                                            : `<span class="lobey-status-icon is-success" data-tooltip="Account Cleared" aria-label="Account Cleared">${renderIcon('check-circle', { size: 13 })}</span>`);
                                    return `
                                        <tr>
                                            <td class="sticky-col">
                                                <button type="button" class="btn btn-link p-0 text-white fw-medium text-decoration-none text-start burs-open-stmt-btn" data-stu-id="${esc(s.id)}">
                                                    ${esc(s.first_name)} ${esc(s.last_name)}
                                                </button>
                                                <div class="text-subtle-ink font-mono-subtle tabular-nums lobey-micro-meta">${esc(s.admission_no)} &bull; ${esc(classMap.get(s.class_arm_id) || '')}</div>
                                            </td>
                                            <td class="text-end font-mono-subtle tabular-nums text-muted-ink">${maskFinance ? '\u2022\u2022\u2022\u2022' : esc(fmtMoney(debitMajor, currency))}</td>
                                            <td class="text-end font-mono-subtle tabular-nums text-status-success">${maskFinance ? '\u2022\u2022\u2022\u2022' : esc(fmtMoney(creditMajor, currency))}</td>
                                            <td class="text-end font-mono-subtle tabular-nums fw-semibold ${balMinor > 0 ? 'text-status-warning' : 'text-white'}">${maskFinance ? '\u2022\u2022\u2022\u2022' : esc(fmtMoney(balMajor, currency))}</td>
                                            <td class="text-end">${statusBadge}</td>
                                            <td class="text-end">
                                                <div class="dropdown lobey-action-dropdown d-inline-block">
                                                    <button
                                                        type="button"
                                                        class="lobey-dots-trigger"
                                                        data-bs-toggle="dropdown"
                                                        data-bs-boundary="viewport"
                                                        data-bs-auto-close="outside"
                                                        aria-expanded="false"
                                                        data-tooltip="Student Bursary Actions"
                                                        aria-label="Actions for ${esc(s.first_name)} ${esc(s.last_name)}"
                                                    >&bull;&bull;&bull;</button>
                                                    <ul class="dropdown-menu dropdown-menu-end lobey-mono-dropdown">
                                                        <li>
                                                            <button type="button" class="dropdown-item burs-open-stmt-btn" data-stu-id="${esc(s.id)}">
                                                                Financial Statement (Waterfall)
                                                            </button>
                                                        </li>
                                                        ${canCreate ? `
                                                            <li>
                                                                <button type="button" class="dropdown-item burs-mint-stu-btn" data-stu-id="${esc(s.id)}">
                                                                    Record Offline Payment
                                                                </button>
                                                            </li>
                                                        ` : ''}
                                                        <li class="dropstart dropdown-submenu">
                                                            <button type="button" class="dropdown-item lobey-submenu-toggle d-flex justify-content-between align-items-center gap-2" aria-expanded="false">
                                                                <span>Documents &amp; Gateways</span>
                                                                <span class="lobey-submenu-caret">&rsaquo;</span>
                                                            </button>
                                                            <ul class="dropdown-menu lobey-mono-dropdown lobey-mono-submenu">
                                                                <li>
                                                                    <button type="button" class="dropdown-item burs-print-inv-btn" data-stu-id="${esc(s.id)}">
                                                                        Print Termly Fee Invoice
                                                                    </button>
                                                                </li>
                                                                <li>
                                                                    <button type="button" class="dropdown-item burs-contract-stu-btn" data-stu-id="${esc(s.id)}">
                                                                        Print Tuition Contract
                                                                    </button>
                                                                </li>
                                                                <li><hr class="dropdown-divider lobey-dropdown-divider" /></li>
                                                                <li>
                                                                    <button type="button" class="dropdown-item burs-pay-stu-btn" data-stu-id="${esc(s.id)}">
                                                                        Online Gateway / Mandate
                                                                    </button>
                                                                </li>
                                                            </ul>
                                                        </li>
                                                    </ul>
                                                </div>
                                            </td>
                                        </tr>
                                    `;
                                }).join('') || '<tr><td colspan="6" class="text-center text-muted-ink small py-4">No students match the current filters.</td></tr>'}
                            </tbody>
                        </table>
                    </div>
                    ${renderPaginationBar({
                        ...balPaged,
                        pageSizeOptions: [10, 15, 30, 50],
                        idPrefix: 'burs-bal',
                        itemLabel: 'students'
                    })}
                ` : `
                    <div class="lobey-grid-scroll">
                        <table class="table lobey-table align-middle mb-0">
                            <thead>
                                <tr>
                                    <th class="sticky-col lobey-col-student">Student</th>
                                    <th>Journal Entry</th>
                                    <th>Channel / Serial</th>
                                    <th class="text-end">Amount</th>
                                    <th class="text-end">Actions</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${tlPaged.items.map((e) => {
                                    const st = studentMap.get(e.student_id);
                                    const isCredit = e.entry_type === 'credit';
                                    const isHighlighted = state.highlightReceipt && e.receipt_no === state.highlightReceipt;
                                    const serial = e.receipt_no || e.invoice_no || '';
                                    return `
                                        <tr class="${isHighlighted ? 'lobey-row-highlight' : ''}">
                                            <td class="sticky-col small">
                                                <div class="text-white fw-medium">${st ? esc(`${st.first_name} ${st.last_name}`) : esc(e.student_id)}</div>
                                                <div class="text-subtle-ink tabular-nums">${new Date(Number(e.created_at_ms) || Date.now()).toLocaleDateString()}</div>
                                            </td>
                                            <td class="small">
                                                <div class="text-white">${esc(e.title)}</div>
                                                <div class="text-subtle-ink">${esc(e.academic_year)} &bull; ${esc(e.term_label)}${e.due_date ? ` &middot; Due ${esc(e.due_date)}` : ''}</div>
                                            </td>
                                            <td class="small">
                                                <span class="lobey-pill text-uppercase">${esc(e.payment_channel)}</span>
                                                ${serial ? `<div class="font-mono-subtle tabular-nums text-muted-ink mt-1">${esc(serial)}</div>` : ''}
                                            </td>
                                            <td class="text-end font-mono-subtle tabular-nums fw-semibold ${isCredit ? 'text-status-success' : 'text-status-warning'}">
                                                ${maskFinance ? '\u2022\u2022\u2022\u2022' : `${isCredit ? '+' : '-'}${esc(fmtMoney(e.amount, currency))}`}
                                            </td>
                                            <td class="text-end">
                                                <div class="dropdown lobey-action-dropdown d-inline-block">
                                                    <button
                                                        type="button"
                                                        class="lobey-dots-trigger"
                                                        data-bs-toggle="dropdown"
                                                        data-bs-boundary="viewport"
                                                        aria-expanded="false"
                                                        data-tooltip="Entry Actions"
                                                        aria-label="Journal entry actions"
                                                    >&bull;&bull;&bull;</button>
                                                    <ul class="dropdown-menu dropdown-menu-end lobey-mono-dropdown">
                                                        ${isCredit ? `
                                                            <li>
                                                                <button type="button" class="dropdown-item print-receipt-btn" data-entry-id="${esc(e.id)}">
                                                                    Print Official Receipt
                                                                </button>
                                                            </li>
                                                        ` : `
                                                            <li>
                                                                <button type="button" class="dropdown-item burs-print-inv-btn" data-stu-id="${esc(e.student_id)}">
                                                                    Print Term Invoice
                                                                </button>
                                                            </li>
                                                        `}
                                                        <li>
                                                            <button type="button" class="dropdown-item burs-open-stmt-btn" data-stu-id="${esc(e.student_id)}">
                                                                Open Waterfall Statement
                                                            </button>
                                                        </li>
                                                    </ul>
                                                </div>
                                            </td>
                                        </tr>
                                    `;
                                }).join('') || '<tr><td colspan="5" class="text-center text-muted-ink small py-4">No ledger journal entries found.</td></tr>'}
                            </tbody>
                        </table>
                    </div>
                    ${renderPaginationBar({
                        ...tlPaged,
                        pageSizeOptions: [15, 20, 50, 100],
                        idPrefix: 'burs-tl',
                        itemLabel: 'entries'
                    })}
                `}
            </div>
        `;

        // Debounced search input (300ms)
        const debouncedBursarySearch = debounce((query) => {
            state.search = query;
            state.balancesPage = 1;
            state.timelinePage = 1;
            renderLedgerTab(body, ctx);
            const el = body.querySelector('#burs-student-search');
            if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
        }, 300);

        delegateEvent(body, 'input', '#burs-student-search', (e, inp) => {
            debouncedBursarySearch(inp.value);
        });

        delegateEvent(body, 'click', '#burs-open-mint-btn', () => openMintReceiptDrawer());

        delegateEvent(body, 'click', '[data-ledger-view]', (e, btn) => {
            state.ledgerView = btn.dataset.ledgerView;
            renderLedgerTab(body, ctx);
        });

        delegateEvent(body, 'click', '[data-burs-status-filter]', (e, btn) => {
            closeContainingDropdown(btn);
            state.balanceStatusFilter = btn.dataset.bursStatusFilter;
            state.balancesPage = 1;
            renderLedgerTab(body, ctx);
        });

        delegateEvent(body, 'click', '[data-burs-class-filter]', (e, btn) => {
            closeContainingDropdown(btn);
            state.balanceClassFilter = btn.dataset.bursClassFilter;
            state.balancesPage = 1;
            renderLedgerTab(body, ctx);
        });

        delegateEvent(body, 'click', '[data-burs-type-filter]', (e, btn) => {
            closeContainingDropdown(btn);
            state.timelineTypeFilter = btn.dataset.bursTypeFilter;
            state.timelinePage = 1;
            renderLedgerTab(body, ctx);
        });

        delegateEvent(body, 'click', '[data-burs-term-filter]', (e, btn) => {
            closeContainingDropdown(btn);
            state.timelineTermFilter = btn.dataset.bursTermFilter;
            state.timelinePage = 1;
            renderLedgerTab(body, ctx);
        });

        delegateEvent(body, 'click', '#burs-clear-filters-btn', (e, btn) => {
            closeContainingDropdown(btn);
            state.balanceStatusFilter = 'all';
            state.balanceClassFilter = 'all';
            state.timelineTypeFilter = 'all';
            state.timelineTermFilter = 'all';
            state.balancesPage = 1;
            state.timelinePage = 1;
            renderLedgerTab(body, ctx);
        });

        delegateEvent(body, 'click', '[data-burs-export]', (e, btn) => {
            closeContainingDropdown(btn);
            const mode = btn.dataset.bursExport;
            if (mode === 'print-view') {
                window.print();
                return;
            }
            if (mode === 'balances-csv') {
                const rows = filteredStudents.map((s) => {
                    const b = balances.get(s.id) || { debitMinor: 0, creditMinor: 0 };
                    const balMinor = b.debitMinor - b.creditMinor;
                    return [
                        s.admission_no || '',
                        `${s.first_name} ${s.last_name}`,
                        classMap.get(s.class_arm_id) || '',
                        toMajorUnits(b.debitMinor).toFixed(2),
                        toMajorUnits(b.creditMinor).toFixed(2),
                        toMajorUnits(balMinor).toFixed(2),
                        balMinor > 0 ? 'Owing' : (balMinor < 0 ? 'Credit' : 'Cleared')
                    ];
                });
                downloadCsv(
                    `balances-${new Date().toISOString().slice(0, 10)}.csv`,
                    ['Admission No', 'Student Name', 'Class Arm', `Billed (${currency})`, `Paid (${currency})`, `Balance (${currency})`, 'Status'],
                    rows
                );
                toast.success('CSV Exported', `${rows.length} student balances exported.`);
            } else if (mode === 'journal-csv') {
                const rows = filteredEntries.map((ent) => {
                    const st = studentMap.get(ent.student_id);
                    return [
                        ent.receipt_no || ent.invoice_no || '',
                        new Date(Number(ent.created_at_ms) || Date.now()).toLocaleDateString(),
                        st ? `${st.first_name} ${st.last_name}` : ent.student_id,
                        st?.admission_no || '',
                        ent.entry_type === 'credit' ? 'Receipt' : 'Invoice',
                        ent.title || '',
                        ent.academic_year || '',
                        ent.term_label || '',
                        normalizeCurrency(ent.amount).toFixed(2),
                        ent.payment_channel || ''
                    ];
                });
                downloadCsv(
                    `journal-${new Date().toISOString().slice(0, 10)}.csv`,
                    ['Ref No', 'Date', 'Student', 'Adm No', 'Type', 'Title', 'Year', 'Term', `Amount (${currency})`, 'Channel'],
                    rows
                );
                toast.success('CSV Exported', `${rows.length} journal entries exported.`);
            }
        });

        const launchStudentStatement = (stu) => {
            if (!stu) return;
            openStudentFinancialStatementDrawer({
                tenant,
                student: stu,
                className: classMap.get(stu.class_arm_id) || '\u2014',
                entries,
                feeStructures,
                currency,
                maskFinance,
                onRecordPayment: (sid) => openMintReceiptDrawer(sid),
                onPrintInvoice: (st) => openStudentInvoicePrinter({ student: st, classMap, entries, feeStructures, templates })
            });
        };

        delegateEvent(body, 'click', '.burs-open-stmt-btn', (e, btn) => {
            closeContainingDropdown(btn);
            const st = studentMap.get(btn.dataset.stuId);
            if (st) launchStudentStatement(st);
        });

        delegateEvent(body, 'click', '.burs-mint-stu-btn', (e, btn) => {
            closeContainingDropdown(btn);
            openMintReceiptDrawer(btn.dataset.stuId);
        });

        delegateEvent(body, 'click', '.burs-print-inv-btn', (e, btn) => {
            closeContainingDropdown(btn);
            const st = studentMap.get(btn.dataset.stuId);
            if (st) openStudentInvoicePrinter({ student: st, classMap, entries, feeStructures, templates });
        });

        delegateEvent(body, 'click', '.burs-contract-stu-btn', (e, btn) => {
            closeContainingDropdown(btn);
            const st = studentMap.get(btn.dataset.stuId);
            if (st) openStudentContractPrinter({ student: st, classMap, balances, templates });
        });

        delegateEvent(body, 'click', '.burs-pay-stu-btn', (e, btn) => {
            closeContainingDropdown(btn);
            state.selectedStudentId = btn.dataset.stuId;
            state.subtab = 'paystack';
            render();
        });

        delegateEvent(body, 'click', '.print-receipt-btn', async (e, btn) => {
            closeContainingDropdown(btn);
            const entry = entries.find((x) => x.id === btn.dataset.entryId);
            if (!entry) return;
            const st = studentMap.get(entry.student_id);
            const bal = balances.get(entry.student_id) || { debitMinor: 0, creditMinor: 0 };
            const cachedTenantRec = await db.tenants.get(tenant.id);
            openPrintableReceipt({
                schoolName: tenant.school_name,
                branding: cachedTenantRec?.document_branding || tenant.document_branding || {},
                student: st,
                className: st ? classMap.get(st.class_arm_id) : '',
                entry,
                balanceAfter: toMajorUnits(bal.debitMinor - bal.creditMinor),
                templates
            });
        });

        bindPaginationBar(body, {
            idPrefix: 'burs-bal',
            onPageChange: (p) => { state.balancesPage = p; renderLedgerTab(body, ctx); },
            onPageSizeChange: (sz) => { state.balancesPageSize = sz; state.balancesPage = 1; renderLedgerTab(body, ctx); }
        });

        bindPaginationBar(body, {
            idPrefix: 'burs-tl',
            onPageChange: (p) => { state.timelinePage = p; renderLedgerTab(body, ctx); },
            onPageSizeChange: (sz) => { state.timelinePageSize = sz; state.timelinePage = 1; renderLedgerTab(body, ctx); }
        });
    }

    // =========================================================================
    // SUB-TAB 2: TERMLY FEE SCHEDULE & DEXIE bulkPut() BULK INVOICE GENERATOR
    // =========================================================================
    function renderStructuresTab(body, ctx) {
        const { classArms, students, feeStructures, entries, classMap, terms, sessions, maskFinance } = ctx;
        const termLabelsList = terms.map((t) => (typeof t === 'object' ? (t.id || t.label) : t));
        const termStructs = feeStructures.filter((f) =>
            f.academic_year === state.academicYear && f.term_label === state.termLabel
        );

        const structPaged = paginateArray(termStructs, state.structuresPage, state.structuresPageSize);
        state.structuresPage = structPaged.page;

        const termCards = termLabelsList.map((tLabel) => {
            const list = feeStructures.filter((f) => f.academic_year === state.academicYear && f.term_label === tLabel);
            const sumMandatoryMinor = list
                .filter((f) => Number(f.is_mandatory ?? 1) === 1)
                .reduce((s, f) => s + toMinorUnits(f.amount), 0);
            const billedDebits = entries.filter((e) => e.entry_type === 'debit' && e.academic_year === state.academicYear && e.term_label === tLabel);
            const billedSumMinor = billedDebits.reduce((s, e) => s + toMinorUnits(e.amount), 0);
            return {
                term: tLabel,
                count: list.length,
                sumMandatory: toMajorUnits(sumMandatoryMinor),
                billedSum: toMajorUnits(billedSumMinor),
                billedCount: billedDebits.length
            };
        });

        const existingBilledKeys = new Set(
            entries
                .filter((e) => e.entry_type === 'debit' && e.academic_year === state.academicYear && e.term_label === state.termLabel)
                .map((e) => `${e.student_id}::${e.title}`)
        );

        let pendingInvoicesCount = 0;
        let pendingInvoicesMinor = 0;
        for (const fs of termStructs) {
            if (Number(fs.is_mandatory ?? 1) !== 1) continue;
            const matched = students.filter((st) => !fs.class_arm_id || st.class_arm_id === fs.class_arm_id);
            const unitNetMinor = toMinorUnits(computeDiscountedAmount(fs.amount, fs.discount_pct || 0));
            for (const st of matched) {
                if (!existingBilledKeys.has(`${st.id}::${fs.title}`)) {
                    pendingInvoicesCount++;
                    pendingInvoicesMinor += unitNetMinor;
                }
            }
        }
        const pendingInvoicesAmount = toMajorUnits(pendingInvoicesMinor);

        const openFeeEditorDrawer = (existing = null) => {
            const isEdit = Boolean(existing);
            const catVal = existing?.category || 'tuition';
            const catMeta = getCategoryMeta(catVal);
            DrawerManager.open({
                title: isEdit ? 'Edit Fee Item' : 'Configure Termly Fee Item',
                subtitle: `${state.academicYear} \u00b7 ${state.termLabel} \u00b7 Chart of Accounts & Invoice Due Policy`,
                kicker: 'FEE SCHEDULE',
                icon: 'sliders',
                size: 'md',
                expandable: true,
                bodyHtml: `
                    <form id="fee-struct-form">
                        <div class="lobey-collapsible-stack">
                            ${renderCollapsibleSection({
                                id: 'fee-sec-core',
                                title: 'Core Fee Item & Chart of Accounts',
                                subtitle: `${catMeta.label} \u00b7 ${existing ? fmtMoney(existing.amount, currency) : 'Set item amount'}`,
                                icon: 'receipt',
                                open: true,
                                bodyHtml: `
                                    <div class="row g-2 mb-3 lobey-minw-children">
                                        <div class="col-6">
                                            <label class="lobey-label">Academic Session</label>
                                            <select name="academic_year" id="fee-session-select" class="form-select lobey-input font-mono-subtle tabular-nums" required>
                                                ${sessions.map((s) => `
                                                    <option value="${esc(s.id)}" ${s.id === (existing?.academic_year || state.academicYear) ? 'selected' : ''}>
                                                        ${esc(s.name)}${s.is_current ? ' (Current)' : ''}
                                                    </option>
                                                `).join('')}
                                            </select>
                                        </div>
                                        <div class="col-6">
                                            <label class="lobey-label">Term</label>
                                            <select name="term_label" id="fee-term-select" class="form-select lobey-input" required>
                                                ${termLabelsList.map((lbl) => `
                                                    <option value="${esc(lbl)}" ${lbl === (existing?.term_label || state.termLabel) ? 'selected' : ''}>${esc(lbl)}</option>
                                                `).join('')}
                                            </select>
                                        </div>
                                    </div>

                                    <div class="row g-2 mb-3 lobey-minw-children">
                                        <div class="col-7">
                                            <label class="lobey-label">Revenue Category (GL)</label>
                                            <select id="fs-cat-sel" name="category" class="form-select lobey-input">
                                                ${FEE_CATEGORIES.map((c) => `<option value="${c.value}" ${c.value === catVal ? 'selected' : ''}>${esc(c.label)} (${c.gl})</option>`).join('')}
                                            </select>
                                        </div>
                                        <div class="col-5">
                                            <label class="lobey-label">GL Account Code</label>
                                            <input id="fs-code-inp" name="fee_code" value="${esc(existing?.fee_code || catMeta.gl)}" placeholder="4010-TUI" class="form-control lobey-input font-mono-subtle" />
                                        </div>
                                    </div>

                                    <div class="mb-3">
                                        <label class="lobey-label">Fee Line-Item Title</label>
                                        <input name="title" required autofocus value="${esc(existing?.title || '')}" placeholder="e.g. First Term Tuition Fee" class="form-control lobey-input" />
                                    </div>

                                    <div class="row g-2 lobey-minw-children">
                                        <div class="col-7">
                                            <label class="lobey-label">Target Scope</label>
                                            <select name="class_arm_id" class="form-select lobey-input">
                                                <option value="">All Class Arms (Whole School)</option>
                                                ${classArms.map((c) => `<option value="${esc(c.id)}" ${existing?.class_arm_id === c.id ? 'selected' : ''}>${esc(c.level_name)} ${esc(c.arm_label)}</option>`).join('')}
                                            </select>
                                        </div>
                                        <div class="col-5">
                                            <label class="lobey-label">Amount (${esc(currency)})</label>
                                            <input name="amount" type="number" step="0.01" min="0.01" required value="${existing ? normalizeCurrency(existing.amount).toFixed(2) : ''}" placeholder="75000.00" class="form-control lobey-input font-mono-subtle tabular-nums" />
                                        </div>
                                    </div>
                                `
                            })}

                            ${renderCollapsibleSection({
                                id: 'fee-sec-policy',
                                title: 'Due Dates, Late Surcharges & Discounts',
                                subtitle: 'Mandatory status, deadline & sibling relief',
                                icon: 'sliders',
                                open: true,
                                bodyHtml: `
                                    <div class="row g-2 mb-3 lobey-minw-children">
                                        <div class="col-4">
                                            <label class="lobey-label">Invoice Due Date</label>
                                            <input name="due_date" type="date" value="${esc(existing?.due_date || defaultDueDateStr(21))}" class="form-control lobey-input font-mono-subtle" />
                                        </div>
                                        <div class="col-4">
                                            <label class="lobey-label">Late Fee (${esc(currency)})</label>
                                            <input name="late_fee_amount" type="number" step="0.01" min="0" value="${normalizeCurrency(existing?.late_fee_amount || 0).toFixed(2)}" class="form-control lobey-input font-mono-subtle" />
                                        </div>
                                        <div class="col-4">
                                            <label class="lobey-label">Discount (%)</label>
                                            <input name="discount_pct" type="number" step="0.5" min="0" max="100" value="${Number(existing?.discount_pct || 0)}" class="form-control lobey-input font-mono-subtle" />
                                        </div>
                                    </div>

                                    <div class="mb-3">
                                        <label class="lobey-label">Invoice Note / Terms <span class="text-subtle-ink fw-normal">(Optional)</span></label>
                                        <input name="notes" value="${esc(existing?.notes || '')}" placeholder="e.g. Payable within 3 weeks of resumption" class="form-control lobey-input" />
                                    </div>

                                    <div class="surface-inset p-3">
                                        <div class="form-check form-switch mb-0">
                                            <input class="form-check-input" type="checkbox" role="switch" id="fs-mandatory-chk" name="is_mandatory" ${Number(existing?.is_mandatory ?? 1) === 1 ? 'checked' : ''} />
                                            <label class="form-check-label small text-white" for="fs-mandatory-chk">
                                                Mandatory Term Charge <span class="text-subtle-ink">(auto-included in Bulk Term Invoicing)</span>
                                            </label>
                                        </div>
                                    </div>
                                `
                            })}
                        </div>
                    </form>
                `,
                footerHtml: `
                    <button type="button" class="btn btn-ghost-minimal btn-sm px-3" data-drawer-close>Cancel</button>
                    <button type="submit" form="fee-struct-form" id="fee-struct-submit-btn" class="btn btn-primary-minimal btn-sm px-4 d-inline-flex align-items-center justify-content-center gap-2">
                        ${renderIcon(isEdit ? 'check' : 'plus', { size: 15 })}<span>${isEdit ? 'Update Fee Item' : 'Save Fee Item'}</span>
                    </button>
                `,
                onMount: ({ bodyEl, footerEl, markDirty, close }) => {
                    bindCollapsibleSections(bodyEl);
                    delegateEvent(bodyEl, 'change', '#fs-cat-sel', (ev, selEl) => {
                        const codeInp = bodyEl.querySelector('#fs-code-inp');
                        if (codeInp) codeInp.value = getCategoryMeta(selEl.value).gl;
                    });
                    bodyEl.querySelector('#fee-struct-form')?.addEventListener('submit', async (e) => {
                        e.preventDefault();
                        const submitBtn = footerEl.querySelector('#fee-struct-submit-btn');
                        setButtonLoading(submitBtn, true, 'Saving...');
                        const fd = new FormData(e.target);
                        const cat = String(fd.get('category') || 'tuition');
                        const item = {
                            id: existing?.id || crypto.randomUUID(),
                            class_arm_id: String(fd.get('class_arm_id') || '') || null,
                            academic_year: String(fd.get('academic_year') || state.academicYear).trim(),
                            term_label: String(fd.get('term_label') || state.termLabel),
                            title: String(fd.get('title') || '').trim(),
                            amount: normalizeCurrency(fd.get('amount') || 0),
                            category: cat,
                            fee_code: String(fd.get('fee_code') || getCategoryMeta(cat).gl).trim(),
                            is_mandatory: bodyEl.querySelector('#fs-mandatory-chk')?.checked ? 1 : 0,
                            due_date: String(fd.get('due_date') || '').trim() || null,
                            late_fee_amount: Math.max(0, normalizeCurrency(fd.get('late_fee_amount') || 0)),
                            discount_pct: Math.max(0, Math.min(100, Number(fd.get('discount_pct') || 0))),
                            notes: String(fd.get('notes') || '').trim() || null,
                            updated_at: Date.now(),
                            is_deleted: 0
                        };
                        await db.fee_structures.bulkPut([item]);
                        await enqueueBulkMutations([{
                            tenantId: tenant.id,
                            userId: operator.id,
                            moduleSlug: 'bursary_ledger',
                            entityTable: 'fee_structures',
                            entityId: item.id,
                            action: 'upsert',
                            payload: item,
                            label: `Fee item ${item.title}`
                        }]);
                        state.academicYear = item.academic_year;
                        state.termLabel = item.term_label;
                        markDirty(false);
                        toast.success(isEdit ? 'Fee item updated' : 'Fee item saved', `${item.title} (${fmtMoney(item.amount, currency)}) ready for ${item.term_label}.`);
                        close(true);
                        render();
                    });
                }
            });
        };

        const openCloneTermDrawer = () => {
            const otherTerms = termLabelsList.filter((t) => t !== state.termLabel);
            openSlideOver({
                title: 'Clone Term Fee Schedule',
                subtitle: `Copy fee items from ${state.termLabel} (${state.academicYear}) into another term`,
                kicker: 'FEE ENGINE',
                icon: 'copy',
                size: 'sm',
                bodyHtml: `
                    <form id="clone-term-form">
                        <div class="mb-3">
                            <label class="lobey-label">Target Academic Year</label>
                            <input name="target_year" required value="${esc(state.academicYear)}" class="form-control lobey-input font-mono-subtle" />
                        </div>
                        <div class="mb-3">
                            <label class="lobey-label">Target Term</label>
                            <select name="target_term" class="form-select lobey-input">
                                ${(otherTerms.length ? otherTerms : termLabelsList).map((t) => `<option value="${esc(t)}">${esc(t)}</option>`).join('')}
                            </select>
                        </div>
                        <div class="mb-3">
                            <label class="lobey-label">Fee Adjustment % <span class="text-subtle-ink fw-normal">(Optional, e.g. 5 or -10)</span></label>
                            <input name="adjust_pct" type="number" step="0.5" value="0" class="form-control lobey-input font-mono-subtle" />
                        </div>
                        <div class="mb-3">
                            <label class="lobey-label">New Invoice Due Date</label>
                            <input name="due_date" type="date" value="${esc(defaultDueDateStr(60))}" class="form-control lobey-input font-mono-subtle" />
                        </div>
                        <p class="small text-subtle-ink mb-0">
                            Clones <strong>${termStructs.length}</strong> line item${termStructs.length === 1 ? '' : 's'} atomically via Dexie <code>bulkPut()</code>.
                        </p>
                    </form>
                `,
                footerHtml: `
                    <button type="button" class="btn btn-ghost-minimal btn-sm px-3" data-drawer-close>Cancel</button>
                    <button type="submit" form="clone-term-form" class="btn btn-primary-minimal btn-sm px-4">Clone Schedule</button>
                `,
                onMount: ({ bodyEl, close }) => {
                    bodyEl.querySelector('#clone-term-form')?.addEventListener('submit', async (e) => {
                        e.preventDefault();
                        const fd = new FormData(e.target);
                        const targetYear = String(fd.get('target_year') || state.academicYear).trim();
                        const targetTerm = String(fd.get('target_term') || termLabelsList[0]);
                        const adjPct = Number(fd.get('adjust_pct') || 0);
                        const dueDate = String(fd.get('due_date') || '').trim() || null;
                        const now = Date.now();

                        const clones = termStructs.map((src) => {
                            const nextMinor = Math.max(100, Math.round(toMinorUnits(src.amount) * (1 + adjPct / 100)));
                            const copy = {
                                ...src,
                                id: crypto.randomUUID(),
                                academic_year: targetYear,
                                term_label: targetTerm,
                                amount: toMajorUnits(nextMinor),
                                due_date: dueDate || src.due_date || null,
                                updated_at: now,
                                is_deleted: 0
                            };
                            delete copy.tenant_id;
                            return copy;
                        });

                        if (clones.length > 0) {
                            await db.fee_structures.bulkPut(clones);
                            await enqueueBulkMutations(clones.map((copy) => ({
                                tenantId: tenant.id,
                                userId: operator.id,
                                moduleSlug: 'bursary_ledger',
                                entityTable: 'fee_structures',
                                entityId: copy.id,
                                action: 'upsert',
                                payload: copy
                            })));
                        }

                        state.academicYear = targetYear;
                        state.termLabel = targetTerm;
                        toast.success('Term schedule cloned', `Copied ${clones.length} fee items into ${targetTerm} (${targetYear}).`);
                        close();
                        render();
                    });
                }
            });
        };

        body.innerHTML = `
            <div class="lobey-collapsible-stack mb-4">
                ${renderCollapsibleSection({
                    id: 'burs-sec-term-matrix',
                    title: 'Academic Year Term Fee Matrix',
                    subtitle: `${termLabelsList.length} terms \u00b7 Mandatory schedules & billing progress for ${esc(state.academicYear)}`,
                    icon: 'receipt',
                    badgeHtml: `<span class="lobey-pill text-white">${esc(state.termLabel)}</span>`,
                    open: true,
                    bodyHtml: `
                        <div class="row g-3 lp-hscroll-row lp-hscroll-row--compact lobey-minw-children">
                            ${termCards.map((tc) => {
                                const active = tc.term === state.termLabel;
                                return `
                                    <div class="col-md-4">
                                        <button type="button" class="surface-card surface-card-interactive lp-liquid-glass p-3 w-100 text-start term-matrix-card ${active ? 'border-light border-opacity-50' : ''}" data-pick-term="${esc(tc.term)}">
                                            <div class="d-flex justify-content-between align-items-center mb-2 lobey-minw-children">
                                                <span class="fw-semibold text-white">${esc(tc.term)}</span>
                                                <span class="lobey-pill font-mono-subtle ${active ? 'lobey-pill--active fw-semibold' : 'text-subtle-ink'}">${tc.count} item${tc.count === 1 ? '' : 's'}</span>
                                            </div>
                                            <div class="d-flex justify-content-between align-items-baseline small lobey-minw-children">
                                                <span class="text-subtle-ink">Base Mandatory</span>
                                                <span class="font-mono-subtle text-white fw-semibold">${maskFinance ? '\u2022\u2022\u2022\u2022\u2022\u2022' : esc(fmtMoney(tc.sumMandatory, currency))}</span>
                                            </div>
                                            <div class="d-flex justify-content-between align-items-baseline mt-1 lobey-micro-meta lobey-minw-children">
                                                <span class="text-subtle-ink">Billed to Ledger</span>
                                                <span class="font-mono-subtle text-muted-ink">${maskFinance ? '\u2022\u2022\u2022\u2022\u2022\u2022' : `${esc(fmtMoney(tc.billedSum, currency))} (${tc.billedCount})`}</span>
                                            </div>
                                        </button>
                                    </div>
                                `;
                            }).join('')}
                        </div>
                    `
                })}
            </div>

            <div class="surface-card p-4 lobey-minw-children">
                <div class="d-flex flex-wrap justify-content-between align-items-center gap-3 mb-3 lobey-minw-children">
                    <div>
                        <h3 class="h6 fw-semibold text-white mb-0">Fee Schedule \u2014 ${esc(state.academicYear)} &middot; ${esc(state.termLabel)}</h3>
                        <p class="text-subtle-ink small mb-0">
                            ${pendingInvoicesCount > 0
                                ? `<span class="text-status-warning fw-medium">${pendingInvoicesCount} unbilled student line-item${pendingInvoicesCount === 1 ? '' : 's'}</span> (${maskFinance ? '\u2022\u2022\u2022\u2022' : esc(fmtMoney(pendingInvoicesAmount, currency))} projected) ready to invoice.`
                                : 'All active students are billed for mandatory items in this term.'}
                        </p>
                    </div>
                    <div class="d-flex align-items-center gap-2 flex-wrap lobey-minw-children">
                        <select id="struct-session-select" class="form-select form-select-sm lobey-input lobey-select-compact font-mono-subtle tabular-nums" aria-label="Academic session">
                            ${(sessions || []).map((s) => `
                                <option value="${esc(s.id)}" ${s.id === state.academicYear ? 'selected' : ''}>
                                    ${esc(s.name)}${s.is_current ? ' (Current)' : ''}
                                </option>
                            `).join('')}
                        </select>
                        <button type="button" id="bulk-bill-btn" class="btn btn-primary-minimal btn-sm px-3 py-2 d-inline-flex align-items-center gap-2" data-tooltip="Generate Term Invoices for Matching Students" ${termStructs.length === 0 || students.length === 0 ? 'disabled' : ''}>
                            ${renderIcon('zap', { size: 14 })}<span>Invoice${pendingInvoicesCount > 0 ? ` (${pendingInvoicesCount})` : ''}</span>
                        </button>

                        <div class="dropdown lobey-action-dropdown">
                            <button
                                type="button"
                                class="lobey-dots-trigger"
                                data-bs-toggle="dropdown"
                                data-bs-boundary="viewport"
                                data-bs-auto-close="outside"
                                aria-expanded="false"
                                data-tooltip="Schedule Actions, Bundles &amp; Cloning"
                                aria-label="Fee schedule actions"
                            >&bull;&bull;&bull;</button>
                            <ul class="dropdown-menu dropdown-menu-end lobey-mono-dropdown">
                                <li>
                                    <button type="button" class="dropdown-item" id="burs-open-add-fee-btn">
                                        Add Fee Line Item
                                    </button>
                                </li>
                                <li class="dropstart dropdown-submenu">
                                    <button type="button" class="dropdown-item lobey-submenu-toggle d-flex justify-content-between align-items-center gap-2" aria-expanded="false">
                                        <span>Load Standard Fee Bundle</span>
                                        <span class="lobey-submenu-caret">&rsaquo;</span>
                                    </button>
                                    <ul class="dropdown-menu lobey-mono-dropdown lobey-mono-submenu">
                                        ${STANDARD_TERM_BUNDLES.map((b) => `
                                            <li>
                                                <button type="button" class="dropdown-item" data-load-bundle="${esc(b.id)}">
                                                    ${esc(b.label)} (${b.items.length})
                                                </button>
                                            </li>
                                        `).join('')}
                                    </ul>
                                </li>
                                ${termStructs.length > 0 ? `
                                    <li><hr class="dropdown-divider lobey-dropdown-divider" /></li>
                                    <li>
                                        <button type="button" class="dropdown-item" id="burs-clone-term-btn">
                                            Clone Schedule to Another Term
                                        </button>
                                    </li>
                                ` : ''}
                            </ul>
                        </div>
                    </div>
                </div>

                ${termStructs.length === 0 ? `
                    <div class="surface-inset p-5 text-center">
                        <div class="mb-2 text-muted-ink">${renderIcon('file-invoice', { size: 24 })}</div>
                        <div class="fw-semibold text-white small mb-1">No fee schedule configured for ${esc(state.termLabel)}</div>
                        <p class="text-muted-ink small mb-3">Add line items individually or load a standard K-12 fee template in one click.</p>
                        <div class="d-flex justify-content-center gap-2 flex-wrap">
                            <button type="button" data-load-bundle="k12_core" class="btn btn-ghost-minimal btn-sm px-3">Load Standard K-12 Bundle</button>
                            <button type="button" id="empty-add-fee-btn" class="btn btn-primary-minimal btn-sm px-3">Add First Fee Item</button>
                        </div>
                    </div>
                ` : `
                    <div class="table-responsive">
                        <table class="table lobey-table align-middle mb-0">
                            <thead>
                                <tr>
                                    <th>GL / Fee Line Item</th>
                                    <th>Scope</th>
                                    <th>Due Date &amp; Terms</th>
                                    <th class="text-end">Amount</th>
                                    <th class="text-end">Actions</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${structPaged.items.map((fs) => {
                                    const cat = getCategoryMeta(fs.category);
                                    const isMand = Number(fs.is_mandatory ?? 1) === 1;
                                    const targetCount = students.filter((st) => !fs.class_arm_id || st.class_arm_id === fs.class_arm_id).length;
                                    return `
                                        <tr>
                                            <td>
                                                <div class="d-flex align-items-center gap-2 flex-wrap lobey-minw-children">
                                                    <span class="font-mono-subtle text-subtle-ink lobey-micro-meta">${esc(fs.fee_code || cat.gl)}</span>
                                                    <span class="fw-medium text-white">${esc(fs.title)}</span>
                                                    <span class="lobey-pill">${esc(cat.label)}</span>
                                                    ${!isMand ? '<span class="lobey-pill text-subtle-ink">Optional</span>' : ''}
                                                </div>
                                                ${fs.notes ? `<div class="text-subtle-ink lobey-micro-meta">${esc(fs.notes)}</div>` : ''}
                                            </td>
                                            <td class="small">
                                                <div class="text-white">${fs.class_arm_id ? esc(classMap.get(fs.class_arm_id) || 'Specific Class') : 'All Classes'}</div>
                                                <div class="text-subtle-ink lobey-micro-meta">${targetCount} active student${targetCount === 1 ? '' : 's'}</div>
                                            </td>
                                            <td class="small">
                                                <div class="font-mono-subtle text-muted-ink">${esc(fs.due_date || 'Upon Receipt')}</div>
                                                <div class="text-subtle-ink lobey-micro-meta">
                                                    ${Number(fs.discount_pct || 0) > 0 ? `-${Number(fs.discount_pct)}% disc` : ''}
                                                    ${Number(fs.late_fee_amount || 0) > 0 ? `${Number(fs.discount_pct || 0) > 0 ? ' \u00b7 ' : ''}Late +${esc(fmtMoney(fs.late_fee_amount, currency))}` : (Number(fs.discount_pct || 0) > 0 ? '' : 'Standard net terms')}
                                                </div>
                                            </td>
                                            <td class="text-end font-mono-subtle text-white fw-semibold tabular-nums">
                                                ${maskFinance ? '\u2022\u2022\u2022\u2022\u2022\u2022' : esc(fmtMoney(fs.amount, currency))}
                                            </td>
                                            <td class="text-end">
                                                <div class="dropdown lobey-action-dropdown d-inline-block">
                                                    <button
                                                        type="button"
                                                        class="lobey-dots-trigger"
                                                        data-bs-toggle="dropdown"
                                                        data-bs-boundary="viewport"
                                                        aria-expanded="false"
                                                        data-tooltip="Fee Item Actions"
                                                        aria-label="Actions for ${esc(fs.title)}"
                                                    >&bull;&bull;&bull;</button>
                                                    <ul class="dropdown-menu dropdown-menu-end lobey-mono-dropdown">
                                                        <li>
                                                            <button type="button" class="dropdown-item edit-fs-btn" data-id="${esc(fs.id)}">
                                                                Edit Fee Line Item
                                                            </button>
                                                        </li>
                                                        <li><hr class="dropdown-divider lobey-dropdown-divider" /></li>
                                                        <li>
                                                            <button type="button" class="dropdown-item text-status-danger delete-fs-btn" data-id="${esc(fs.id)}">
                                                                Remove Fee Item
                                                            </button>
                                                        </li>
                                                    </ul>
                                                </div>
                                            </td>
                                        </tr>
                                    `;
                                }).join('')}
                            </tbody>
                        </table>
                    </div>
                    ${renderPaginationBar({
                        ...structPaged,
                        pageSizeOptions: [8, 12, 25, 50],
                        idPrefix: 'burs-fs',
                        itemLabel: 'fee items'
                    })}
                `}
            </div>
        `;

        const loadBundle = async (bundleId) => {
            const bundle = STANDARD_TERM_BUNDLES.find((b) => b.id === bundleId);
            if (!bundle) return;
            const due = defaultDueDateStr(21);
            const now = Date.now();
            const items = bundle.items.map((tpl) => ({
                id: crypto.randomUUID(),
                class_arm_id: null,
                academic_year: state.academicYear,
                term_label: state.termLabel,
                title: tpl.title,
                amount: normalizeCurrency(tpl.amount),
                category: tpl.category,
                fee_code: tpl.fee_code,
                is_mandatory: tpl.is_mandatory,
                due_date: due,
                late_fee_amount: 0,
                discount_pct: 0,
                notes: null,
                updated_at: now,
                is_deleted: 0
            }));

            await db.fee_structures.bulkPut(items);
            await enqueueBulkMutations(items.map((item) => ({
                tenantId: tenant.id,
                userId: operator.id,
                moduleSlug: 'bursary_ledger',
                entityTable: 'fee_structures',
                entityId: item.id,
                action: 'upsert',
                payload: item
            })));

            toast.success('Bundle loaded', `Added ${items.length} fee items to ${state.termLabel} (${state.academicYear}).`);
            render();
        };

        delegateEvent(body, 'click', '[data-pick-term]', (e, btn) => {
            state.termLabel = btn.dataset.pickTerm;
            state.structuresPage = 1;
            render();
        });

        delegateEvent(body, 'change', '#struct-session-select', async (e, selEl) => {
            state.academicYear = selEl.value.trim() || defaultSession;
            state.structuresPage = 1;
            render();
        });

        delegateEvent(body, 'click', '#burs-open-add-fee-btn, #empty-add-fee-btn', (e, btn) => {
            closeContainingDropdown(btn);
            openFeeEditorDrawer(null);
        });

        delegateEvent(body, 'click', '[data-load-bundle]', (e, btn) => {
            closeContainingDropdown(btn);
            loadBundle(btn.dataset.loadBundle);
        });

        delegateEvent(body, 'click', '#burs-clone-term-btn', (e, btn) => {
            closeContainingDropdown(btn);
            openCloneTermDrawer();
        });

        delegateEvent(body, 'click', '.edit-fs-btn', (e, btn) => {
            closeContainingDropdown(btn);
            const fs = feeStructures.find((x) => x.id === btn.dataset.id);
            if (fs) openFeeEditorDrawer(fs);
        });

        delegateEvent(body, 'click', '.delete-fs-btn', async (e, btn) => {
            closeContainingDropdown(btn);
            const fs = feeStructures.find((x) => x.id === btn.dataset.id);
            if (!fs) return;
            const ok = await confirmDialog({
                title: `Remove "${fs.title}"?`,
                message: 'Existing ledger invoices already issued remain immutable. This removes the item from future term billing.',
                confirmLabel: 'Remove Fee Item',
                variant: 'danger'
            });
            if (!ok) return;
            const tomb = { ...fs, is_deleted: 1, updated_at: Date.now() };
            delete tomb.tenant_id;
            await db.fee_structures.bulkPut([tomb]);
            await enqueueBulkMutations([{
                tenantId: tenant.id,
                userId: operator.id,
                moduleSlug: 'bursary_ledger',
                entityTable: 'fee_structures',
                entityId: tomb.id,
                action: 'delete',
                payload: tomb
            }]);
            toast.info('Fee item removed', fs.title);
            render();
        });

        delegateEvent(body, 'click', '#bulk-bill-btn', async () => {
            const mandatoryItems = termStructs.filter((f) => Number(f.is_mandatory ?? 1) === 1);
            if (mandatoryItems.length === 0) {
                toast.warning('No mandatory items', 'Mark at least one fee item as Mandatory to bulk generate term invoices.');
                return;
            }
            if (pendingInvoicesCount === 0) {
                toast.info('Already billed', `All matching active students have already been invoiced for ${state.termLabel}.`);
                return;
            }
            const ok = await confirmDialog({
                title: `Generate ${state.termLabel} Invoices?`,
                message: `Appends ${pendingInvoicesCount} immutable debit invoice entries (${fmtMoney(pendingInvoicesAmount, currency)}) in a single Dexie bulkPut() transaction.`,
                detail: `${state.academicYear} \u00b7 ${state.termLabel}`,
                confirmLabel: 'Generate Invoices'
            });
            if (!ok) return;

            const termIdx = Math.max(1, termLabelsList.indexOf(state.termLabel) + 1);
            const yrShort = state.academicYear.replace(/[^0-9]/g, '').slice(0, 4) || String(new Date().getFullYear());
            const now = Date.now();
            const debitsToInsert = [];

            for (const fs of mandatoryItems) {
                const targetStudents = students.filter((st) => !fs.class_arm_id || st.class_arm_id === fs.class_arm_id);
                const netAmt = computeDiscountedAmount(fs.amount, fs.discount_pct || 0);

                for (const st of targetStudents) {
                    const key = `${st.id}::${fs.title}`;
                    if (existingBilledKeys.has(key)) continue;
                    const invNo = `INV-${yrShort}-T${termIdx}-${(st.admission_no || st.id.slice(0, 4)).replace(/[^A-Z0-9]/gi, '').slice(-6).toUpperCase()}`;
                    debitsToInsert.push({
                        id: crypto.randomUUID(),
                        student_id: st.id,
                        entry_type: 'debit',
                        amount: netAmt,
                        academic_year: state.academicYear,
                        term_label: state.termLabel,
                        title: fs.title,
                        receipt_no: null,
                        invoice_no: invNo,
                        due_date: fs.due_date || defaultDueDateStr(21),
                        fee_category: fs.category || 'tuition',
                        payment_channel: 'invoice',
                        external_reference: fs.id,
                        recorded_by: operator.id,
                        created_at_ms: now + debitsToInsert.length,
                        updated_at: now + debitsToInsert.length
                    });
                    existingBilledKeys.add(key);
                }
            }

            if (debitsToInsert.length > 0) {
                await db.bursary_ledger_entries.bulkPut(debitsToInsert);
                await enqueueBulkMutations(debitsToInsert.map((debit) => ({
                    tenantId: tenant.id,
                    userId: operator.id,
                    moduleSlug: 'bursary_ledger',
                    entityTable: 'bursary_ledger_entries',
                    entityId: debit.id,
                    action: 'insert',
                    payload: debit,
                    label: `Invoice ${debit.invoice_no}`
                })));
            }

            toast.success('Term invoices generated', `Appended ${debitsToInsert.length} immutable invoice entries for ${state.termLabel} (${state.academicYear}).`);
            render();
        });

        bindPaginationBar(body, {
            idPrefix: 'burs-fs',
            onPageChange: (p) => { state.structuresPage = p; renderStructuresTab(body, ctx); },
            onPageSizeChange: (sz) => { state.structuresPageSize = sz; state.structuresPage = 1; renderStructuresTab(body, ctx); }
        });
        bindCollapsibleSections(body);
    }

    // =========================================================================
    // SUB-TAB 3: GAAP BALANCE SHEET & A/R AGING STATEMENTS
    // =========================================================================
    function renderBalanceSheetTab(body, ctx) {
        const { classArms, students, feeStructures, entries, terms, sessions, maskFinance } = ctx;
        const bs = computeBalanceSheet({
            entries,
            students,
            classArms,
            feeStructures,
            periodMode: state.statementPeriodMode,
            academicYear: state.academicYear,
            termLabel: state.termLabel
        });
        const periodLabel = state.statementPeriodMode === 'term'
            ? `${state.academicYear} \u00b7 ${state.termLabel}`
            : 'Cumulative (All Sessions & Terms)';
        const asOfDate = new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
        const disp = (v) => (maskFinance ? '\u2022\u2022\u2022\u2022\u2022\u2022' : fmtMoney(v, currency));
        const balanced = bs.variance === 0;

        const classPaged = paginateArray(bs.classBreakdown, state.classBsPage, state.classBsPageSize);
        state.classBsPage = classPaged.page;

        body.innerHTML = `
            <div class="surface-card lp-liquid-glass p-3 p-md-4 mb-4 lobey-minw-children">
                <div class="d-flex flex-wrap justify-content-between align-items-center gap-3 lobey-minw-children">
                    <div>
                        <div class="d-flex align-items-center gap-2 flex-wrap mb-1 lobey-minw-children">
                            <h2 class="h6 fw-semibold text-white mb-0">Statement of Financial Position (Balance Sheet)</h2>
                            <span class="lobey-status-icon is-sm ${balanced ? 'is-success' : 'is-warning'}" data-tooltip="${balanced ? 'Balanced: Assets = Liabilities + Equity (0.00 drift)' : `Variance: ${esc(fmtMoney(bs.variance, currency))}`}" aria-label="${balanced ? 'Balance sheet balanced' : 'Balance sheet variance'}">
                                ${renderIcon(balanced ? 'check-circle' : 'alert-triangle', { size: 13 })}
                            </span>
                        </div>
                        <div class="small text-subtle-ink">${esc(periodLabel)} &middot; As of ${esc(asOfDate)} &middot; ${bs.scopedEntriesCount} ledger entries</div>
                    </div>

                    <div class="d-flex flex-wrap align-items-center gap-2 lobey-minw-children">
                        <div class="lobey-subtabs">
                            <button type="button" class="lobey-subtab ${state.statementPeriodMode === 'term' ? 'active' : ''}" data-bs-mode="term">${esc(state.termLabel)}</button>
                            <button type="button" class="lobey-subtab ${state.statementPeriodMode === 'cumulative' ? 'active' : ''}" data-bs-mode="cumulative">All-Time</button>
                        </div>
                        ${state.statementPeriodMode === 'term' ? `
                            <select id="bs-session-sel" class="form-select form-select-sm lobey-input lobey-select-compact font-mono-subtle tabular-nums" aria-label="Academic session">
                                ${(sessions || []).map((s) => `
                                    <option value="${esc(s.id)}" ${s.id === state.academicYear ? 'selected' : ''}>
                                        ${esc(s.name)}${s.is_current ? ' (Current)' : ''}
                                    </option>
                                `).join('')}
                            </select>
                            <select id="bs-term-sel" class="form-select form-select-sm lobey-input lobey-select-compact" aria-label="Term">
                                ${terms.map((t) => {
                                    const val = typeof t === 'object' ? (t.id || t.label) : t;
                                    const lbl = typeof t === 'object' ? (t.label || t.id) : t;
                                    return `<option value="${esc(val)}" ${val === state.termLabel ? 'selected' : ''}>${esc(lbl)}</option>`;
                                }).join('')}
                            </select>
                        ` : ''}

                        <div class="dropdown lobey-action-dropdown">
                            <button
                                type="button"
                                class="lobey-dots-trigger"
                                data-bs-toggle="dropdown"
                                data-bs-boundary="viewport"
                                aria-expanded="false"
                                data-tooltip="Statement Export &amp; Print Actions"
                                aria-label="Balance sheet actions"
                            >&bull;&bull;&bull;</button>
                            <ul class="dropdown-menu dropdown-menu-end lobey-mono-dropdown">
                                <li>
                                    <button type="button" class="dropdown-item" id="bs-print-btn">
                                        Print Formal A4 Balance Sheet
                                    </button>
                                </li>
                                <li>
                                    <button type="button" class="dropdown-item" id="bs-export-csv-btn">
                                        Export GAAP Balance Sheet CSV
                                    </button>
                                </li>
                            </ul>
                        </div>
                    </div>
                </div>
            </div>

            <div class="row g-4 mb-4 lobey-minw-children">
                <div class="col-lg-6">
                    <div class="surface-card p-4 h-100 d-flex flex-column justify-content-between lobey-minw-children">
                        <div>
                            <div class="d-flex justify-content-between align-items-center mb-3 lobey-minw-children">
                                <h3 class="h6 fw-semibold text-white mb-0">Assets (Current Assets)</h3>
                                <span class="lobey-pill font-mono-subtle text-subtle-ink">1000-1299</span>
                            </div>

                            <div class="lobey-bs-section">
                                <div class="lobey-label mb-2">Cash &amp; Bank Equivalents</div>
                                ${bs.assets.cashChannels.map((c) => `
                                    <div class="lobey-bs-row">
                                        <span class="text-muted-ink">${esc(c.label)}</span>
                                        <span class="font-mono-subtle text-white tabular-nums">${esc(disp(c.amount))}</span>
                                    </div>
                                `).join('') || '<div class="lobey-bs-row"><span class="text-subtle-ink">No cash/bank collections in period</span><span class="font-mono-subtle text-subtle-ink">0.00</span></div>'}
                                <div class="lobey-bs-row fw-semibold">
                                    <span class="text-white">Total Cash &amp; Bank</span>
                                    <span class="font-mono-subtle text-status-success tabular-nums">${esc(disp(bs.assets.totalCash))}</span>
                                </div>
                            </div>

                            <div class="lobey-bs-section mt-3">
                                <div class="lobey-label mb-2">Accounts Receivable (Student Debtors)</div>
                                <div class="lobey-bs-row">
                                    <span class="text-muted-ink">Current Receivables (Not Yet Due)</span>
                                    <span class="font-mono-subtle text-white tabular-nums">${esc(disp(bs.assets.arCurrent))}</span>
                                </div>
                                <div class="lobey-bs-row">
                                    <span class="text-muted-ink">Overdue Tuition Receivables</span>
                                    <span class="font-mono-subtle text-status-warning tabular-nums">${esc(disp(bs.assets.arOverdue))}</span>
                                </div>
                                <div class="lobey-bs-row fw-semibold">
                                    <span class="text-white">Total Accounts Receivable</span>
                                    <span class="font-mono-subtle text-white tabular-nums">${esc(disp(bs.assets.totalReceivables))}</span>
                                </div>
                            </div>
                        </div>

                        <div class="lobey-bs-total mt-4">
                            <span>TOTAL ASSETS</span>
                            <span class="font-mono-subtle tabular-nums">${esc(disp(bs.assets.totalAssets))}</span>
                        </div>
                    </div>
                </div>

                <div class="col-lg-6">
                    <div class="surface-card p-4 h-100 d-flex flex-column justify-content-between lobey-minw-children">
                        <div>
                            <div class="d-flex justify-content-between align-items-center mb-3 lobey-minw-children">
                                <h3 class="h6 fw-semibold text-white mb-0">Liabilities &amp; Institutional Equity</h3>
                                <span class="lobey-pill font-mono-subtle text-subtle-ink">2000-4099</span>
                            </div>

                            <div class="lobey-bs-section">
                                <div class="lobey-label mb-2">Current Liabilities</div>
                                <div class="lobey-bs-row">
                                    <span class="text-muted-ink">Unearned Fee Revenue (Student Prepayments)</span>
                                    <span class="font-mono-subtle text-white tabular-nums">${esc(disp(bs.liabilitiesAndEquity.unearnedPrepayments))}</span>
                                </div>
                            </div>

                            <div class="lobey-bs-section mt-3">
                                <div class="lobey-label mb-2">Institutional Fund Equity &amp; Revenue</div>
                                <div class="lobey-bs-row">
                                    <span class="text-muted-ink">Recognized Gross Fee Revenue (Billed)</span>
                                    <span class="font-mono-subtle text-white tabular-nums">${esc(disp(bs.liabilitiesAndEquity.grossBilledRevenue))}</span>
                                </div>
                                <div class="lobey-bs-row">
                                    <span class="text-muted-ink">Less: Scholarships &amp; Fee Waivers (Contra-Rev)</span>
                                    <span class="font-mono-subtle text-status-warning tabular-nums">(${esc(disp(bs.liabilitiesAndEquity.waiversGranted))})</span>
                                </div>
                                <div class="lobey-bs-row fw-semibold">
                                    <span class="text-white">Net Institutional Fund Equity</span>
                                    <span class="font-mono-subtle text-white tabular-nums">${esc(disp(bs.liabilitiesAndEquity.netFundEquity))}</span>
                                </div>
                            </div>
                        </div>

                        <div class="lobey-bs-total mt-4">
                            <span>TOTAL LIABILITIES &amp; EQUITY</span>
                            <span class="font-mono-subtle tabular-nums">${esc(disp(bs.liabilitiesAndEquity.totalLiabilitiesAndEquity))}</span>
                        </div>
                    </div>
                </div>
            </div>

            <div class="lobey-collapsible-stack mb-4">
                ${renderCollapsibleSection({
                    id: 'bs-sec-aging',
                    title: 'A/R Aging Schedule & GL Revenue Breakdown',
                    subtitle: 'Receivables aging analysis & Chart of Accounts distribution',
                    icon: 'chart-bar',
                    badgeHtml: `<span class="lobey-pill text-white">${bs.aging.length} tiers</span>`,
                    open: true,
                    bodyHtml: `
                        <div class="row g-4 lobey-minw-children">
                            <div class="col-lg-6">
                                <h4 class="small fw-semibold text-white mb-1">Accounts Receivable Aging Schedule</h4>
                                <p class="small text-subtle-ink mb-3">Receivables bucketed by invoice due date</p>
                                <div class="d-flex flex-column gap-3">
                                    ${bs.aging.map((row, idx) => `
                                        <div>
                                            <div class="d-flex justify-content-between align-items-baseline small mb-1 lobey-minw-children">
                                                <span class="text-white">${esc(row.label)} <span class="text-subtle-ink">(${row.count})</span></span>
                                                <span class="font-mono-subtle text-muted-ink tabular-nums">${esc(disp(row.amount))} &middot; ${maskFinance ? '\u2022\u2022%' : `${row.pct}%`}</span>
                                            </div>
                                            <progress class="lobey-progress ${idx === 0 ? 'lobey-progress--success' : (idx >= 3 ? 'lobey-progress--warning' : '')}" value="${maskFinance ? 0 : row.pct}" max="100"></progress>
                                        </div>
                                    `).join('')}
                                </div>
                            </div>

                            <div class="col-lg-6">
                                <h4 class="small fw-semibold text-white mb-1">Revenue Schedule by GL Category</h4>
                                <p class="small text-subtle-ink mb-3">Billed fee revenue grouped by Chart of Accounts</p>
                                ${bs.categoryBreakdown.length === 0 ? `
                                    <div class="surface-inset p-4 text-center small text-muted-ink">No billed charges recorded for this reporting period yet.</div>
                                ` : `
                                    <div class="d-flex flex-column gap-3">
                                        ${bs.categoryBreakdown.map((c) => `
                                            <div>
                                                <div class="d-flex justify-content-between align-items-baseline small mb-1 lobey-minw-children">
                                                    <span class="text-white"><span class="font-mono-subtle text-subtle-ink me-2">${esc(c.gl)}</span>${esc(c.label)}</span>
                                                    <span class="font-mono-subtle text-white tabular-nums">${esc(disp(c.amount))} <span class="text-subtle-ink">(${maskFinance ? '\u2022\u2022%' : `${c.pct}%`})</span></span>
                                                </div>
                                                <progress class="lobey-progress" value="${maskFinance ? 0 : c.pct}" max="100"></progress>
                                            </div>
                                        `).join('')}
                                    </div>
                                `}
                            </div>
                        </div>
                    `
                })}

                ${renderCollapsibleSection({
                    id: 'bs-sec-class-ledger',
                    title: 'Class Arm Billing & Collection Ledger',
                    subtitle: `Billed revenue, collections, and receivables by class \u00b7 ${bs.classBreakdown.length} arms`,
                    icon: 'layers',
                    open: false,
                    bodyHtml: `
                        <div class="table-responsive">
                            <table class="table lobey-table align-middle mb-0">
                                <thead>
                                    <tr>
                                        <th>Class Arm</th>
                                        <th class="text-end">Students (Owing)</th>
                                        <th class="text-end">Billed (Dr)</th>
                                        <th class="text-end">Collected (Cr)</th>
                                        <th class="text-end">Outstanding</th>
                                        <th class="text-end">Collection %</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    ${classPaged.items.map((c) => `
                                        <tr>
                                            <td class="fw-medium text-white">${esc(c.label)}</td>
                                            <td class="text-end font-mono-subtle small">${c.studentCount} <span class="${c.owingCount > 0 ? 'text-status-warning' : 'text-subtle-ink'}">(${c.owingCount})</span></td>
                                            <td class="text-end font-mono-subtle text-muted-ink">${esc(disp(c.billed))}</td>
                                            <td class="text-end font-mono-subtle text-status-success">${esc(disp(c.paid))}</td>
                                            <td class="text-end font-mono-subtle fw-semibold ${c.outstanding > 0 ? 'text-status-warning' : 'text-white'}">${esc(disp(c.outstanding))}</td>
                                            <td class="text-end font-mono-subtle text-white">${maskFinance ? '\u2022\u2022%' : `${c.rate}%`}</td>
                                        </tr>
                                    `).join('') || '<tr><td colspan="6" class="text-center small text-muted-ink py-4">No class arms configured.</td></tr>'}
                                </tbody>
                            </table>
                        </div>
                        ${renderPaginationBar({
                            ...classPaged,
                            pageSizeOptions: [10, 20, 50],
                            idPrefix: 'burs-bs-cls',
                            itemLabel: 'class arms'
                        })}
                    `
                })}
            </div>
        `;

        delegateEvent(body, 'click', '[data-bs-mode]', (e, btn) => {
            state.statementPeriodMode = btn.dataset.bsMode;
            state.classBsPage = 1;
            renderBalanceSheetTab(body, ctx);
        });

        delegateEvent(body, 'change', '#bs-session-sel', (e, selEl) => {
            state.academicYear = selEl.value.trim() || defaultSession;
            state.classBsPage = 1;
            render();
        });

        delegateEvent(body, 'change', '#bs-term-sel', (e, selEl) => {
            state.termLabel = selEl.value;
            state.classBsPage = 1;
            render();
        });

        delegateEvent(body, 'click', '#bs-print-btn', async (e, btn) => {
            closeContainingDropdown(btn);
            const cachedTenantRec = await db.tenants.get(tenant.id);
            const branding = cachedTenantRec?.document_branding || tenant.document_branding || {};
            const markup = buildBalanceSheetMarkup({
                schoolName: tenant.school_name,
                branding,
                asOfDate,
                periodLabel,
                currency,
                assets: bs.assets,
                liabilitiesAndEquity: bs.liabilitiesAndEquity,
                aging: bs.aging,
                categoryBreakdown: bs.categoryBreakdown
            });
            openPrintWindow({
                title: `Balance Sheet \u2014 ${periodLabel}`,
                maxWidth: '760px',
                branding,
                markup
            });
        });

        delegateEvent(body, 'click', '#bs-export-csv-btn', (e, btn) => {
            closeContainingDropdown(btn);
            const rows = [
                ['ASSETS', 'Cash & Bank Collections', bs.assets.totalCash.toFixed(2), currency],
                ['ASSETS', 'Accounts Receivable (Current)', bs.assets.arCurrent.toFixed(2), currency],
                ['ASSETS', 'Accounts Receivable (Overdue)', bs.assets.arOverdue.toFixed(2), currency],
                ['ASSETS', 'TOTAL ASSETS', bs.assets.totalAssets.toFixed(2), currency],
                ['LIABILITIES', 'Unearned Fee Revenue (Prepayments)', bs.liabilitiesAndEquity.unearnedPrepayments.toFixed(2), currency],
                ['EQUITY', 'Recognized Gross Fee Revenue', bs.liabilitiesAndEquity.grossBilledRevenue.toFixed(2), currency],
                ['EQUITY', 'Less: Scholarships & Waivers', (-bs.liabilitiesAndEquity.waiversGranted).toFixed(2), currency],
                ['EQUITY', 'Net Institutional Fund Equity', bs.liabilitiesAndEquity.netFundEquity.toFixed(2), currency],
                ['TOTAL', 'TOTAL LIABILITIES & EQUITY', bs.liabilitiesAndEquity.totalLiabilitiesAndEquity.toFixed(2), currency]
            ];
            downloadCsv(`balance-sheet-${state.academicYear.replace(/[^0-9]/g, '')}-${state.statementPeriodMode}.csv`, ['Section', 'Account Line', 'Amount', 'Currency'], rows);
            toast.success('Balance Sheet exported', 'Downloaded GAAP-structured CSV statement.');
        });

        bindPaginationBar(body, {
            idPrefix: 'burs-bs-cls',
            onPageChange: (p) => { state.classBsPage = p; renderBalanceSheetTab(body, ctx); },
            onPageSizeChange: (sz) => { state.classBsPageSize = sz; state.classBsPage = 1; renderBalanceSheetTab(body, ctx); }
        });
        bindCollapsibleSections(body);
    }

    // =========================================================================
    // SUB-TAB 4: STRICT RAW-HTML DOCUMENT TEMPLATES (CONTRACT, INVOICE, RECEIPT)
    // =========================================================================
    function renderTemplatesTab(body, { templates, students, classMap, balances }) {
        const canEdit = canPerformAction(operator, 'can_edit');

        const openTemplateEditor = (existing = null) => {
            const isEdit = Boolean(existing);
            const initType = existing?.template_type || 'receipt';
            const initHtml = existing?.raw_html || DEFAULT_RAW_TEMPLATES[initType];

            DrawerManager.open({
                title: isEdit ? 'Edit Raw HTML Template' : 'New Raw HTML Document Template',
                subtitle: 'Strictly pure HTML markup \u00b7 Executable JavaScript & inline event handlers are blocked',
                kicker: 'DOCUMENT TEMPLATES',
                icon: 'file-invoice',
                size: 'lg',
                expandable: true,
                bodyHtml: `
                    <form id="burs-raw-tpl-form">
                        <div class="row g-2 mb-3 lobey-minw-children">
                            <div class="col-5">
                                <label class="lobey-label">Template Type</label>
                                <select name="template_type" id="burs-tpl-type-sel" class="form-select lobey-input">
                                    <option value="receipt" ${initType === 'receipt' ? 'selected' : ''}>Fee Receipt</option>
                                    <option value="invoice" ${initType === 'invoice' ? 'selected' : ''}>Termly Invoice</option>
                                    <option value="contract" ${initType === 'contract' ? 'selected' : ''}>Tuition Contract</option>
                                </select>
                            </div>
                            <div class="col-7">
                                <label class="lobey-label">Template Name</label>
                                <input name="name" required value="${esc(existing?.name || '')}" placeholder="e.g. Executive Termly Fee Receipt" class="form-control lobey-input" />
                            </div>
                        </div>
                        <div class="mb-2">
                            <label class="lobey-label">Raw HTML Markup <span class="text-subtle-ink fw-normal">(No &lt;script&gt; or on* attributes permitted)</span></label>
                            <textarea name="raw_html" id="burs-tpl-html-area" rows="12" required class="form-control lobey-input font-mono-subtle">${esc(initHtml)}</textarea>
                        </div>
                        <div class="small text-subtle-ink mb-3">
                            Merge placeholders: <code>{{school_name}}</code>, <code>{{student_name}}</code>, <code>{{admission_no}}</code>, <code>{{class_arm}}</code>, <code>{{academic_year}}</code>, <code>{{term_label}}</code>, <code>{{amount}}</code>, <code>{{net_balance}}</code>, <code>{{receipt_no}}</code>, <code>{{invoice_no}}</code>, <code>{{due_date}}</code>, <code>{{date}}</code>.
                        </div>
                        <div class="surface-inset p-3">
                            <div class="form-check form-switch mb-0">
                                <input class="form-check-input" type="checkbox" role="switch" id="burs-tpl-default-chk" name="is_default" ${Number(existing?.is_default ?? 1) === 1 ? 'checked' : ''} />
                                <label class="form-check-label small text-white" for="burs-tpl-default-chk">
                                    Set as active default for this document type
                                </label>
                            </div>
                        </div>
                    </form>
                `,
                footerHtml: `
                    <button type="button" class="btn btn-ghost-minimal btn-sm px-3" data-drawer-close>Cancel</button>
                    <button type="submit" form="burs-raw-tpl-form" id="burs-tpl-save-btn" class="btn btn-primary-minimal btn-sm px-4">Save Raw HTML Template</button>
                `,
                onMount: ({ bodyEl, footerEl, markDirty, close }) => {
                    if (!isEdit) {
                        delegateEvent(bodyEl, 'change', '#burs-tpl-type-sel', (e, selEl) => {
                            const area = bodyEl.querySelector('#burs-tpl-html-area');
                            if (area) area.value = DEFAULT_RAW_TEMPLATES[selEl.value] || DEFAULT_RAW_TEMPLATES.receipt;
                        });
                    }

                    bodyEl.querySelector('#burs-raw-tpl-form')?.addEventListener('submit', async (e) => {
                        e.preventDefault();
                        const fd = new FormData(e.target);
                        const saveBtn = footerEl.querySelector('#burs-tpl-save-btn');
                        try {
                            const cleanHtml = sanitizeRawHtmlTemplate(fd.get('raw_html'));
                            setButtonLoading(saveBtn, true, 'Saving...');
                            const now = Date.now();
                            const tType = String(fd.get('template_type') || 'receipt');
                            const isDefault = bodyEl.querySelector('#burs-tpl-default-chk')?.checked ? 1 : 0;
                            const rec = {
                                id: existing?.id || crypto.randomUUID(),
                                template_type: tType,
                                name: String(fd.get('name') || 'Custom Template').trim(),
                                raw_html: cleanHtml,
                                is_default: isDefault,
                                updated_by: operator.id,
                                updated_at: now,
                                is_deleted: 0
                            };

                            const batchToWrite = [rec];
                            if (isDefault === 1) {
                                for (const t of templates) {
                                    if (t.template_type === tType && t.id !== rec.id && Number(t.is_default) === 1) {
                                        batchToWrite.push({ ...t, is_default: 0, updated_at: now });
                                    }
                                }
                            }

                            await db.bursary_document_templates.bulkPut(batchToWrite);
                            await enqueueBulkMutations(batchToWrite.map((r) => ({
                                tenantId: tenant.id,
                                userId: operator.id,
                                moduleSlug: 'bursary_ledger',
                                entityTable: 'bursary_document_templates',
                                entityId: r.id,
                                action: 'upsert',
                                payload: r,
                                label: `Template ${r.name}`
                            })));

                            markDirty(false);
                            toast.success('Template saved', `${rec.name} stored strictly as raw HTML.`);
                            close(true);
                            render();
                        } catch (err) {
                            setButtonLoading(saveBtn, false);
                            toast.error('Template rejected', err.message || 'Invalid HTML template.');
                        }
                    });
                }
            });
        };

        body.innerHTML = `
            <div class="surface-card p-4 lobey-minw-children">
                <div class="d-flex flex-wrap justify-content-between align-items-center gap-3 mb-3 lobey-minw-children">
                    <div>
                        <h3 class="h6 fw-semibold text-white mb-0">Raw HTML Financial Document Templates</h3>
                        <p class="text-subtle-ink small mb-0">Saved strictly as raw HTML in IndexedDB &amp; MySQL \u2014 zero JavaScript permitted.</p>
                    </div>
                    ${canEdit ? `
                        <button type="button" id="burs-new-tpl-btn" class="btn btn-primary-minimal btn-sm px-3 py-2 d-inline-flex align-items-center gap-2">
                            ${renderIcon('plus', { size: 15 })}<span>New HTML Template</span>
                        </button>
                    ` : ''}
                </div>

                ${templates.length === 0 ? `
                    <div class="surface-inset p-5 text-center">
                        <div class="fw-semibold text-white small mb-1">Using Built-In Default Raw HTML Templates</div>
                        <p class="text-muted-ink small mb-3">Create custom raw-HTML templates for Fee Invoices, Official Receipts, or Tuition Contracts.</p>
                        ${canEdit ? `<button type="button" id="burs-empty-tpl-btn" class="btn btn-primary-minimal btn-sm px-3">Create First Template</button>` : ''}
                    </div>
                ` : `
                    <div class="table-responsive">
                        <table class="table lobey-table align-middle mb-0">
                            <thead>
                                <tr>
                                    <th>Template Name</th>
                                    <th>Document Type</th>
                                    <th>Status</th>
                                    <th class="text-end">Actions</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${templates.map((t) => `
                                    <tr>
                                        <td class="fw-medium text-white">${esc(t.name)}</td>
                                        <td><span class="lobey-pill text-uppercase">${esc(t.template_type)}</span></td>
                                        <td>
                                            ${Number(t.is_default) === 1
                                                ? '<span class="lobey-pill lobey-pill--active">Active Default</span>'
                                                : '<span class="text-subtle-ink small">Saved</span>'}
                                        </td>
                                        <td class="text-end">
                                            <div class="dropdown lobey-action-dropdown d-inline-block">
                                                <button
                                                    type="button"
                                                    class="lobey-dots-trigger"
                                                    data-bs-toggle="dropdown"
                                                    data-bs-boundary="viewport"
                                                    aria-expanded="false"
                                                    data-tooltip="Template Actions"
                                                    aria-label="Actions for ${esc(t.name)}"
                                                >&bull;&bull;&bull;</button>
                                                <ul class="dropdown-menu dropdown-menu-end lobey-mono-dropdown">
                                                    <li>
                                                        <button type="button" class="dropdown-item preview-tpl-btn" data-id="${esc(t.id)}">
                                                            Preview &amp; Print Sample
                                                        </button>
                                                    </li>
                                                    ${canEdit ? `
                                                        <li>
                                                            <button type="button" class="dropdown-item edit-tpl-btn" data-id="${esc(t.id)}">
                                                                Edit Raw HTML
                                                            </button>
                                                        </li>
                                                        <li><hr class="dropdown-divider lobey-dropdown-divider" /></li>
                                                        <li>
                                                            <button type="button" class="dropdown-item text-status-danger delete-tpl-btn" data-id="${esc(t.id)}">
                                                                Delete Template
                                                            </button>
                                                        </li>
                                                    ` : ''}
                                                </ul>
                                            </div>
                                        </td>
                                    </tr>
                                `).join('')}
                            </tbody>
                        </table>
                    </div>
                `}
            </div>
        `;

        delegateEvent(body, 'click', '#burs-new-tpl-btn, #burs-empty-tpl-btn', () => openTemplateEditor(null));

        delegateEvent(body, 'click', '.edit-tpl-btn', (e, btn) => {
            closeContainingDropdown(btn);
            const tpl = templates.find((x) => x.id === btn.dataset.id);
            if (tpl) openTemplateEditor(tpl);
        });

        delegateEvent(body, 'click', '.preview-tpl-btn', async (e, btn) => {
            closeContainingDropdown(btn);
            const tpl = templates.find((x) => x.id === btn.dataset.id);
            if (!tpl) return;
            const sampleStu = students[0] || { id: 'stu-sample', first_name: 'Amina', last_name: 'Bello', admission_no: 'STD-0001', class_arm_id: '' };
            const b = balances.get(sampleStu.id) || { debitMinor: 9500000, creditMinor: 5000000 };
            const cachedTenantRec = await db.tenants.get(tenant.id);
            const branding = cachedTenantRec?.document_branding || tenant.document_branding || {};
            const markup = interpolateRawTemplate(tpl.raw_html, {
                school_name: tenant.school_name,
                student_name: `${sampleStu.first_name} ${sampleStu.last_name}`,
                admission_no: sampleStu.admission_no || 'STD-0001',
                class_arm: classMap.get(sampleStu.class_arm_id) || 'JSS 1 A',
                academic_year: state.academicYear,
                term_label: state.termLabel,
                receipt_no: `${receiptPrefix}-SAMPLE-01`,
                invoice_no: `INV-SAMPLE-01`,
                title: 'Termly Tuition Settlement',
                payment_channel: 'BANK TRANSFER',
                amount: fmtMoney(toMajorUnits(b.creditMinor || 5000000), currency),
                balance_after: fmtMoney(toMajorUnits(Math.max(0, b.debitMinor - b.creditMinor)), currency),
                net_balance: fmtMoney(toMajorUnits(Math.max(0, b.debitMinor - b.creditMinor)), currency),
                due_date: defaultDueDateStr(21),
                date: new Date().toLocaleDateString(),
                signatory_name: branding.signatory_name || 'Authorized Bursar'
            });
            openPrintWindow({ title: tpl.name, maxWidth: '720px', branding, markup });
        });

        delegateEvent(body, 'click', '.delete-tpl-btn', async (e, btn) => {
            closeContainingDropdown(btn);
            const tpl = templates.find((x) => x.id === btn.dataset.id);
            if (!tpl) return;
            const ok = await confirmDialog({
                title: `Delete "${tpl.name}"?`,
                message: 'Removes this custom raw-HTML template from local and server storage.',
                confirmLabel: 'Delete Template',
                variant: 'danger'
            });
            if (!ok) return;
            const tomb = { ...tpl, is_deleted: 1, updated_at: Date.now() };
            await db.bursary_document_templates.bulkPut([tomb]);
            await enqueueBulkMutations([{
                tenantId: tenant.id,
                userId: operator.id,
                moduleSlug: 'bursary_ledger',
                entityTable: 'bursary_document_templates',
                entityId: tomb.id,
                action: 'delete',
                payload: tomb
            }]);
            toast.info('Template deleted', tpl.name);
            render();
        });
    }

    // =========================================================================
    // SUB-TAB 5: SECURE PAYSTACK SPLIT CHECKOUT & MONO DIRECT DEBIT MANDATES
    // =========================================================================
    function renderGatewaysTab(body, { students, balances, terms, sessions }) {
        const activeGateway = state.gatewayMode || 'paystack';
        const subaccountCode = paystackMod?.public_settings?.subaccount_code || '';

        body.innerHTML = `
            <div class="surface-card p-4 lobey-reading-width lobey-minw-children">
                <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-4 lobey-minw-children">
                    <div>
                        <h3 class="h6 fw-semibold text-white mb-1">Online Settlement &amp; Direct Debit Gateways</h3>
                        <p class="text-subtle-ink small mb-0">Server-vaulted AES-256-GCM credentials with TLS verification &amp; HMAC webhook reconciliation.</p>
                    </div>
                    <div class="lobey-subtabs">
                        <button type="button" class="lobey-subtab ${activeGateway === 'paystack' ? 'active' : ''}" data-gateway-mode="paystack">Paystack</button>
                        <button type="button" class="lobey-subtab ${activeGateway === 'mono' ? 'active' : ''}" data-gateway-mode="mono">Mono Mandate</button>
                    </div>
                </div>

                ${activeGateway === 'paystack' ? (
                    !paystackReady ? `
                        <div class="surface-inset p-4 text-center">
                            <h4 class="h6 fw-semibold text-white mb-2">Paystack Gateway Not Configured</h4>
                            <p class="text-muted-ink small mb-3">
                                Enable <strong>Paystack Collections &amp; Split Subaccounts</strong> in the App Store to accept online card and transfer settlements.
                            </p>
                            <button type="button" id="open-mkt-gateway-btn" class="btn btn-primary-minimal btn-sm px-4">Configure Paystack in App Store</button>
                        </div>
                    ` : `
                        ${subaccountCode ? `<div class="mb-3"><span class="lobey-pill font-mono-subtle">Split Subaccount: ${esc(subaccountCode)}</span></div>` : ''}
                        <form id="paystack-init-form">
                            <div class="mb-3">
                                <label class="lobey-label">Student</label>
                                <select name="student_id" required class="form-select lobey-input">
                                    ${students.map((s) => {
                                        const b = balances.get(s.id) || { debitMinor: 0, creditMinor: 0 };
                                        const owe = toMajorUnits(Math.max(0, b.debitMinor - b.creditMinor));
                                        return `<option value="${esc(s.id)}" ${s.id === state.selectedStudentId ? 'selected' : ''}>${esc(s.first_name)} ${esc(s.last_name)} (${esc(s.admission_no)}) \u2014 Due: ${esc(fmtMoney(owe, currency))}</option>`;
                                    }).join('') || '<option value="">No students admitted</option>'}
                                </select>
                            </div>
                            <div class="mb-3">
                                <label class="lobey-label">Payer / Parent Email</label>
                                <input name="email" type="email" required value="${esc(operator.email || '')}" placeholder="parent@example.com" class="form-control lobey-input" />
                            </div>
                            <div class="row g-2 mb-3 lobey-minw-children">
                                <div class="col-4">
                                    <label class="lobey-label">Amount (${esc(currency)})</label>
                                    <input name="amount" type="number" step="0.01" min="100" required placeholder="50000.00" class="form-control lobey-input font-mono-subtle tabular-nums" />
                                </div>
                                <div class="col-4">
                                    <label class="lobey-label">Session</label>
                                    <select name="academic_year" class="form-select lobey-input font-mono-subtle tabular-nums" required>
                                        ${(sessions || []).map((s) => `
                                            <option value="${esc(s.id)}" ${s.id === state.academicYear ? 'selected' : ''}>${esc(s.name)}</option>
                                        `).join('')}
                                    </select>
                                </div>
                                <div class="col-4">
                                    <label class="lobey-label">Term</label>
                                    <select name="term_label" class="form-select lobey-input" required>
                                        ${terms.map((t) => {
                                            const val = typeof t === 'object' ? (t.id || t.label) : t;
                                            const lbl = typeof t === 'object' ? (t.label || t.id) : t;
                                            return `<option value="${esc(val)}" ${val === state.termLabel ? 'selected' : ''}>${esc(lbl)}</option>`;
                                        }).join('')}
                                    </select>
                                </div>
                            </div>
                            <div class="mb-4">
                                <label class="lobey-label">Payment Title</label>
                                <input name="title" required value="Online Tuition Settlement" class="form-control lobey-input" />
                            </div>
                            <div id="gateway-error" class="alert alert-danger py-2 small d-none"></div>
                            ${!navigator.onLine
                                ? renderOfflineGuardrail({
                                    message: 'Connect to the internet to launch live Paystack checkout',
                                    actionLabel: 'Use Offline Receipting',
                                    actionId: 'gateway-switch-offline-btn'
                                })
                                : `
                                    <button type="submit" id="paystack-init-btn" class="btn btn-primary-minimal w-100 py-2 d-inline-flex align-items-center justify-content-center gap-2" ${students.length === 0 ? 'disabled' : ''}>
                                        ${renderIcon('lock', { size: 14 })}<span>Launch Paystack Checkout</span>
                                    </button>
                                `}
                        </form>
                    `
                ) : (
                    !monoReady ? `
                        <div class="surface-inset p-4 text-center">
                            <h4 class="h6 fw-semibold text-white mb-2">Mono Direct Debit Not Configured</h4>
                            <p class="text-muted-ink small mb-3">
                                Enable <strong>Mono Direct Debit &amp; Tuition Mandates</strong> in the App Store to schedule automated installment debits.
                            </p>
                            <button type="button" id="open-mkt-gateway-btn" class="btn btn-primary-minimal btn-sm px-4">Configure Mono in App Store</button>
                        </div>
                    ` : `
                        <form id="mono-init-form">
                            <div class="mb-3">
                                <label class="lobey-label">Student</label>
                                <select name="student_id" required class="form-select lobey-input">
                                    ${students.map((s) => {
                                        const b = balances.get(s.id) || { debitMinor: 0, creditMinor: 0 };
                                        const owe = toMajorUnits(Math.max(0, b.debitMinor - b.creditMinor));
                                        return `<option value="${esc(s.id)}" ${s.id === state.selectedStudentId ? 'selected' : ''}>${esc(s.first_name)} ${esc(s.last_name)} (${esc(s.admission_no)}) \u2014 Due: ${esc(fmtMoney(owe, currency))}</option>`;
                                    }).join('') || '<option value="">No students admitted</option>'}
                                </select>
                            </div>
                            <div class="row g-2 mb-3 lobey-minw-children">
                                <div class="col-6">
                                    <label class="lobey-label">Total Mandate Amount (${esc(currency)})</label>
                                    <input name="amount" type="number" step="0.01" min="100" required placeholder="150000.00" class="form-control lobey-input font-mono-subtle tabular-nums" />
                                </div>
                                <div class="col-6">
                                    <label class="lobey-label">Installments</label>
                                    <select name="installments" class="form-select lobey-input font-mono-subtle">
                                        <option value="2">2 Monthly Installments</option>
                                        <option value="3" selected>3 Monthly Installments</option>
                                        <option value="4">4 Monthly Installments</option>
                                    </select>
                                </div>
                            </div>
                            <div id="gateway-error" class="alert alert-danger py-2 small d-none"></div>
                            <div id="mono-mandate-result" class="surface-inset p-3 small d-none mb-3"></div>
                            ${!navigator.onLine
                                ? renderOfflineGuardrail({
                                    message: 'Connect to the internet to initialize Mono Direct Debit mandates',
                                    actionLabel: 'Use Offline Receipting',
                                    actionId: 'gateway-switch-offline-btn'
                                })
                                : `
                                    <button type="submit" id="mono-init-btn" class="btn btn-primary-minimal w-100 py-2 d-inline-flex align-items-center justify-content-center gap-2" ${students.length === 0 ? 'disabled' : ''}>
                                        ${renderIcon('lock', { size: 14 })}<span>Initialize Mono Mandate</span>
                                    </button>
                                `}
                        </form>
                    `
                )}
            </div>
        `;

        delegateEvent(body, 'click', '[data-gateway-mode]', (e, btn) => {
            state.gatewayMode = btn.dataset.gatewayMode;
            renderGatewaysTab(body, { students, balances, terms, sessions });
        });

        delegateEvent(body, 'click', '#open-mkt-gateway-btn', () => {
            if (onOpenMarketplace) onOpenMarketplace();
        });

        delegateEvent(body, 'click', '#gateway-switch-offline-btn', () => {
            state.subtab = 'ledger';
            render();
        });

        body.querySelector('#paystack-init-form')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            if (!navigator.onLine) return;
            const errEl = body.querySelector('#gateway-error');
            const submitBtn = body.querySelector('#paystack-init-btn');
            errEl?.classList.add('d-none');
            const fd = new FormData(e.target);
            const payload = {
                student_id: String(fd.get('student_id') || ''),
                email: String(fd.get('email') || ''),
                amount: normalizeCurrency(fd.get('amount') || 0),
                academic_year: String(fd.get('academic_year') || state.academicYear),
                term_label: String(fd.get('term_label') || state.termLabel),
                title: String(fd.get('title') || 'Online Tuition Settlement'),
                callback_url: `${window.location.origin}/bursary`
            };

            setButtonLoading(submitBtn, true, 'Connecting...');
            try {
                const res = await fetch('/api/v1/bursary/paystack/initialize', {
                    method: 'POST',
                    headers: resolveBearerHeaders(tenant.id),
                    body: JSON.stringify(payload)
                });
                const data = await res.json();
                if (!res.ok || !data.authorization_url) {
                    if (errEl) {
                        errEl.textContent = data.error || 'Could not initialize Paystack checkout.';
                        errEl.classList.remove('d-none');
                    }
                    setButtonLoading(submitBtn, false);
                    return;
                }
                window.location.href = data.authorization_url;
            } catch {
                if (errEl) {
                    errEl.textContent = 'Could not reach payment server. Check your internet connection.';
                    errEl.classList.remove('d-none');
                }
                setButtonLoading(submitBtn, false);
            }
        });

        body.querySelector('#mono-init-form')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            if (!navigator.onLine) return;
            const errEl = body.querySelector('#gateway-error');
            const resBox = body.querySelector('#mono-mandate-result');
            const submitBtn = body.querySelector('#mono-init-btn');
            errEl?.classList.add('d-none');
            resBox?.classList.add('d-none');

            const fd = new FormData(e.target);
            const payload = {
                student_id: String(fd.get('student_id') || ''),
                amount: normalizeCurrency(fd.get('amount') || 0),
                installments: Number(fd.get('installments') || 3),
                academic_year: state.academicYear,
                term_label: state.termLabel,
                callback_url: `${window.location.origin}/bursary`
            };

            setButtonLoading(submitBtn, true, 'Preparing Mandate...');
            try {
                const res = await fetch('/api/v1/bursary/mono/initialize', {
                    method: 'POST',
                    headers: resolveBearerHeaders(tenant.id),
                    body: JSON.stringify(payload)
                });
                const data = await res.json();
                setButtonLoading(submitBtn, false);
                if (!res.ok || data.status !== 'mandate_ready') {
                    if (errEl) {
                        errEl.textContent = data.error || 'Could not initialize Mono mandate.';
                        errEl.classList.remove('d-none');
                    }
                    return;
                }
                if (resBox) {
                    resBox.innerHTML = `
                        <div class="fw-semibold text-white mb-1">Mandate Staged: <span class="font-mono-subtle">${esc(data.mandate_ref)}</span></div>
                        <div class="text-muted-ink">${esc(String(data.installments))} installments of <span class="font-mono-subtle text-white">${esc(fmtMoney(data.installment_amount, currency))}</span> (Total: ${esc(fmtMoney(data.amount, currency))}).</div>
                    `;
                    resBox.classList.remove('d-none');
                }
                toast.success('Mono mandate ready', `Reference ${data.mandate_ref} staged.`);
            } catch {
                setButtonLoading(submitBtn, false);
                if (errEl) {
                    errEl.textContent = 'Network error reaching Mono initialization endpoint.';
                    errEl.classList.remove('d-none');
                }
            }
        });
    }

    await render();
}
