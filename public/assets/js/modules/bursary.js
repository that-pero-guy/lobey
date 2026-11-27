import { db } from '../db.js';
import { enqueueMutation } from '../sync.js';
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
import { setButtonLoading, renderOfflineGuardrail, renderCollapsibleSection, bindCollapsibleSections, debounce, delegateEvent } from '../ui/components.js';
import { DrawerManager } from '../ui/disclosure.js';
import {
    shouldMaskFinance,
    filterScopedLedger,
    filterScopedStudents
} from '../ui/permissions.js';
import { renderIcon } from '../ui/icons.js';
import { openMenu, openSlideOver } from '../ui/overlays.js';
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
        label: 'Standard K–12 Term Bundle',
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

function esc(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function fmtMoney(amount, currency = 'NGN') {
    const val = Number(amount) || 0;
    return `${currency} ${val.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function getCategoryMeta(val) {
    return FEE_CATEGORIES.find((c) => c.value === val) || FEE_CATEGORIES[0];
}

function defaultDueDateStr(daysAhead = 21) {
    const d = new Date(Date.now() + daysAhead * 86400000);
    return d.toISOString().slice(0, 10);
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
        <button onclick="window.print()">Print ${esc(title)}</button>
    </div>
</body>
</html>`);
    win.document.close();
}

function openPrintableReceipt({ schoolName, branding = {}, student, className, entry, currency, balanceAfter }) {
    const normBrand = normalizeDocumentBranding(branding);
    const isThermal = normBrand.receipt_config.style === 'thermal';
    const studentFullName = student ? `${student.first_name} ${student.last_name}` : entry.student_id;
    const sheetMarkup = buildReceiptSheetMarkup({
        schoolName,
        branding: normBrand,
        studentName: studentFullName,
        admissionNo: student?.admission_no || '—',
        className: className || '—',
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

function computeBalanceSheet({ entries, students, classArms, feeStructures, periodMode, academicYear, termLabel }) {
    const scopedEntries = periodMode === 'term'
        ? entries.filter((e) => e.academic_year === academicYear && e.term_label === termLabel)
        : entries;

    const fsById = new Map(feeStructures.map((f) => [f.id, f]));
    const channelLabels = {
        cash: 'Cash in Hand (Bursary Desk)',
        bank_transfer: 'Bank Transfers & Deposits',
        pos: 'POS Terminal Settlements',
        paystack: 'Paystack Online Settlements',
        mono: 'Mono Direct Debit Mandates'
    };

    const cashByChannel = new Map();
    let totalCash = 0;
    let waiversGranted = 0;
    let grossBilledRevenue = 0;

    // Per-student balances + earliest unpaid debit date for A/R aging
    const stuBal = new Map();
    const stuEarliestDue = new Map();
    const catTotals = new Map();

    for (const e of scopedEntries) {
        const amt = Number(e.amount) || 0;
        const cur = stuBal.get(e.student_id) || { debit: 0, credit: 0 };
        if (e.entry_type === 'debit') {
            cur.debit += amt;
            grossBilledRevenue += amt;
            const linkedFs = e.external_reference ? fsById.get(e.external_reference) : null;
            const cat = e.fee_category || linkedFs?.category || 'tuition';
            catTotals.set(cat, (catTotals.get(cat) || 0) + amt);

            const dueMs = e.due_date
                ? new Date(`${e.due_date}T23:59:59`).getTime()
                : (linkedFs?.due_date ? new Date(`${linkedFs.due_date}T23:59:59`).getTime() : Number(e.created_at_ms || Date.now()));
            const prevDue = stuEarliestDue.get(e.student_id);
            if (!prevDue || dueMs < prevDue) {
                stuEarliestDue.set(e.student_id, dueMs);
            }
        } else {
            cur.credit += amt;
            if (e.payment_channel === 'waiver') {
                waiversGranted += amt;
            } else {
                totalCash += amt;
                const ch = e.payment_channel || 'cash';
                cashByChannel.set(ch, (cashByChannel.get(ch) || 0) + amt);
            }
        }
        stuBal.set(e.student_id, cur);
    }

    const nowMs = Date.now();
    const agingBuckets = [
        { key: 'current', label: 'Current (Not Yet Due)', count: 0, amount: 0 },
        { key: 'd1_30',   label: '1–30 Days Overdue',     count: 0, amount: 0 },
        { key: 'd31_60',  label: '31–60 Days Overdue',    count: 0, amount: 0 },
        { key: 'd61_90',  label: '61–90 Days Overdue',    count: 0, amount: 0 },
        { key: 'd90p',    label: '90+ Days Overdue',      count: 0, amount: 0 }
    ];

    let arCurrent = 0;
    let arOverdue = 0;
    let unearnedPrepayments = 0;

    for (const [sid, b] of stuBal.entries()) {
        const net = b.debit - b.credit;
        if (net > 0.005) {
            const dueMs = stuEarliestDue.get(sid) || nowMs;
            const daysPast = Math.floor((nowMs - dueMs) / 86400000);
            if (daysPast <= 0) {
                arCurrent += net;
                agingBuckets[0].count++;
                agingBuckets[0].amount += net;
            } else {
                arOverdue += net;
                const idx = daysPast <= 30 ? 1 : (daysPast <= 60 ? 2 : (daysPast <= 90 ? 3 : 4));
                agingBuckets[idx].count++;
                agingBuckets[idx].amount += net;
            }
        } else if (net < -0.005) {
            unearnedPrepayments += Math.abs(net);
        }
    }

    const totalReceivables = arCurrent + arOverdue;
    const totalAssets = totalCash + totalReceivables;
    const netFundEquity = grossBilledRevenue - waiversGranted;
    const totalLiabilitiesAndEquity = unearnedPrepayments + netFundEquity;

    const cashChannels = Array.from(cashByChannel.entries())
        .map(([ch, amount]) => ({
            key: ch,
            label: channelLabels[ch] || ch.replace(/_/g, ' '),
            amount
        }))
        .sort((a, b) => b.amount - a.amount);

    const aging = agingBuckets.map((bk) => ({
        ...bk,
        pct: totalReceivables > 0 ? Math.round((bk.amount / totalReceivables) * 100) : 0
    }));

    const categoryBreakdown = Array.from(catTotals.entries())
        .map(([cat, amount]) => ({
            key: cat,
            label: getCategoryMeta(cat).label,
            gl: getCategoryMeta(cat).gl,
            amount,
            pct: grossBilledRevenue > 0 ? Math.round((amount / grossBilledRevenue) * 100) : 0
        }))
        .sort((a, b) => b.amount - a.amount);

    // Per-class receivables breakdown
    const classBreakdown = classArms.map((arm) => {
        const armStudents = students.filter((s) => s.class_arm_id === arm.id);
        let billed = 0;
        let paid = 0;
        let owingCount = 0;
        for (const st of armStudents) {
            const b = stuBal.get(st.id) || { debit: 0, credit: 0 };
            billed += b.debit;
            paid += b.credit;
            if (b.debit - b.credit > 0.005) owingCount++;
        }
        const outstanding = Math.max(0, billed - paid);
        const rate = billed > 0 ? Math.min(100, Math.round((paid / billed) * 100)) : 0;
        return {
            id: arm.id,
            label: `${arm.level_name} ${arm.arm_label}`,
            studentCount: armStudents.length,
            owingCount,
            billed,
            paid,
            outstanding,
            rate
        };
    }).sort((a, b) => b.outstanding - a.outstanding);

    return {
        scopedEntriesCount: scopedEntries.length,
        assets: {
            cashChannels,
            totalCash,
            arCurrent,
            arOverdue,
            totalReceivables,
            totalAssets
        },
        liabilitiesAndEquity: {
            unearnedPrepayments,
            grossBilledRevenue,
            waiversGranted,
            netFundEquity,
            totalLiabilitiesAndEquity
        },
        aging,
        categoryBreakdown,
        classBreakdown,
        variance: Math.abs(totalAssets - totalLiabilitiesAndEquity)
    };
}

export async function renderBursaryModule(container, { tenant, operator, initialReceipt = '', initialSubtab = '', onOpenMarketplace }) {
    const installedSlugs = new Set((tenant.modules || []).map((m) => m.module_slug));
    const bursaryMod = (tenant.modules || []).find((m) => m.module_slug === 'bursary_ledger');
    const paystackMod = (tenant.modules || []).find((m) => m.module_slug === 'paystack_gateway');

    if (!installedSlugs.has('bursary_ledger')) {
        container.innerHTML = `
            <div class="surface-card p-5 text-center mx-auto" style="max-width: 520px;">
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
        container.querySelector('#go-marketplace-btn')?.addEventListener('click', () => {
            if (onOpenMarketplace) onOpenMarketplace();
        });
        return;
    }

    const currency = bursaryMod?.public_settings?.currency || tenant.general_config?.default_currency || 'NGN';
    const receiptPrefix = bursaryMod?.public_settings?.receipt_prefix || tenant.general_config?.receipt_prefix || 'RCT';
    const paystackReady = Boolean(paystackMod);
    const defaultSession = tenant.curriculum?.calendar?.current_session || '2026/2027';
    const defaultTerm = tenant.curriculum?.calendar?.active_term || tenant.curriculum?.calendar?.labels?.[0] || 'First Term';

    const state = {
        subtab: (initialSubtab && ['ledger', 'structures', 'statements', 'paystack'].includes(initialSubtab)) ? initialSubtab : 'ledger', // ledger | structures | statements | paystack
        ledgerView: initialReceipt ? 'timeline' : 'balances',
        highlightReceipt: initialReceipt || '',
        academicYear: defaultSession,
        termLabel: defaultTerm,
        search: '',
        balanceStatusFilter: 'all', // all | owing | cleared | credit
        balanceClassFilter: 'all',
        timelineTypeFilter: 'all',  // all | debit | credit
        timelineTermFilter: 'all',
        statementPeriodMode: 'term', // term | cumulative
        selectedStudentId: '',
        banner: null,
        // Pagination states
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
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ reference: paystackRef, recorded_by: operator.id })
            });
            const verified = await res.json();
            if (res.ok && verified.entry) {
                const entry = {
                    ...verified.entry,
                    amount: Number(verified.entry.amount) || 0,
                    created_at_ms: Number(verified.entry.created_at_ms) || Date.now(),
                    updated_at: Number(verified.entry.updated_at) || Date.now()
                };
                await db.bursary_ledger_entries.put(entry);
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

    async function loadData() {
        const [rawArms, rawStudents, rawStructs, rawEntries] = await Promise.all([
            db.class_arms.where('tenant_id').equals(tenant.id).toArray(),
            db.students.where('tenant_id').equals(tenant.id).toArray(),
            db.fee_structures.where('tenant_id').equals(tenant.id).toArray(),
            db.bursary_ledger_entries.where('tenant_id').equals(tenant.id).toArray()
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

        if (!state.selectedStudentId && students.length > 0) {
            state.selectedStudentId = students[0].id;
        }
        return { classArms, students, feeStructures, entries };
    }

    async function openStudentInvoicePrinter({ student, classMap, entries, feeStructures }) {
        if (!student) return;
        const cachedTenantRec = await db.tenants.get(tenant.id);
        const branding = cachedTenantRec?.document_branding || tenant.document_branding || {};
        const fsById = new Map(feeStructures.map((f) => [f.id, f]));

        const stuEntries = entries.filter((e) => e.student_id === student.id);
        const termDebits = stuEntries.filter((e) => e.entry_type === 'debit' && e.academic_year === state.academicYear && e.term_label === state.termLabel);
        const termCredits = stuEntries
            .filter((e) => e.entry_type === 'credit' && e.academic_year === state.academicYear && e.term_label === state.termLabel)
            .reduce((s, e) => s + (Number(e.amount) || 0), 0);

        const priorEntries = stuEntries.filter((e) => !(e.academic_year === state.academicYear && e.term_label === state.termLabel));
        const openingArrears = priorEntries.reduce((s, e) => s + (e.entry_type === 'debit' ? Number(e.amount) : -Number(e.amount)), 0);

        const lineItems = termDebits.map((d) => {
            const linked = d.external_reference ? fsById.get(d.external_reference) : null;
            const cat = d.fee_category || linked?.category || 'tuition';
            return {
                fee_code: linked?.fee_code || getCategoryMeta(cat).gl,
                title: d.title,
                category: cat,
                due_date: d.due_date || linked?.due_date || '',
                amount: Number(d.amount) || 0
            };
        });

        // If student hasn't been bulk-billed for this term yet, show scheduled items as Pro-Forma Invoice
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
                    amount: Number(f.amount) || 0
                });
            }
        }

        const termChargesSum = lineItems.reduce((s, li) => s + li.amount, 0);
        const netBalance = openingArrears + termChargesSum - termCredits;
        const firstInv = termDebits.find((d) => d.invoice_no)?.invoice_no || `INV-${state.academicYear.slice(0, 4)}-${student.admission_no || student.id.slice(0, 6)}`;
        const dueDate = lineItems.find((li) => li.due_date)?.due_date || defaultDueDateStr(14);

        const markup = buildTermInvoiceSheetMarkup({
            schoolName: tenant.school_name,
            branding,
            invoiceNo: isProForma ? `${firstInv} (PRO-FORMA)` : firstInv,
            issueDate: new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }),
            dueDate,
            academicYear: state.academicYear,
            termLabel: state.termLabel,
            student,
            className: classMap.get(student.class_arm_id) || '—',
            currency,
            lineItems,
            openingArrears,
            termCredits,
            netBalance,
            paymentNotes: `Please quote Admission No. ${student.admission_no || ''} when paying via bank transfer or Paystack.`
        });

        openPrintWindow({
            title: `Fee Invoice — ${student.first_name} ${student.last_name}`,
            maxWidth: '720px',
            branding,
            markup
        });
    }

    async function render() {
        const { classArms, students, feeStructures, entries } = await loadData();
        const classMap = new Map(classArms.map((c) => [c.id, `${c.level_name} ${c.arm_label}`]));
        const studentMap = new Map(students.map((s) => [s.id, s]));
        const sessions = getAvailableSessions(tenant);

        // Ensure session is selected before terms are fetched
        let terms = [];
        if (state.academicYear) {
            terms = await fetchTermsForSession(tenant, state.academicYear);
            const termLabels = terms.map((t) => typeof t === 'object' ? (t.id || t.label) : t);
            if (!termLabels.includes(state.termLabel) && termLabels.length > 0) {
                const active = terms.find((t) => t.is_active);
                state.termLabel = active ? (active.id || active.label) : termLabels[0];
            }
        }

        // Compute per-student & global totals from append-only ledger
        let totalBilled = 0;
        let totalCollected = 0;
        const balances = new Map();
        for (const e of entries) {
            const amt = Number(e.amount) || 0;
            const cur = balances.get(e.student_id) || { debit: 0, credit: 0 };
            if (e.entry_type === 'debit') {
                cur.debit += amt;
                totalBilled += amt;
            } else {
                cur.credit += amt;
                totalCollected += amt;
            }
            balances.set(e.student_id, cur);
        }

        const maskFinance = shouldMaskFinance(operator);
        const dispMoney = (val) => (maskFinance ? '••••••' : fmtMoney(val, currency));
        const collectionRate = totalBilled > 0 ? Math.min(100, Math.round((totalCollected / totalBilled) * 100)) : 0;

        container.innerHTML = `
            <div class="d-flex flex-wrap justify-content-between align-items-end gap-3 mb-4">
                <div>
                    <p class="text-subtle-ink small mb-1">${esc(state.academicYear)} · ${esc(state.termLabel)} · Accrual Basis (${esc(currency)})</p>
                    <h1 class="font-editorial display-6 text-white mb-0">Bursary, Invoicing &amp; Balance Sheet</h1>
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
                    <button type="button" class="lobey-subtab ${state.subtab === 'paystack' ? 'active' : ''}" data-burs-tab="paystack" data-tooltip="Online Payment Checkout" data-tooltip-pos="bottom" aria-label="Online Payment">
                        ${renderIcon('checkout', { size: 15 })}<span>Pay</span>
                    </button>
                </div>
            </div>

            ${state.banner ? `
                <div class="alert alert-${state.banner.type} py-2 small d-flex justify-content-between align-items-center mb-4">
                    <span>${esc(state.banner.text)}</span>
                    <button type="button" class="btn-close btn-sm" id="dismiss-burs-banner"></button>
                </div>
            ` : ''}

            <div class="row g-3 mb-4 lp-hscroll-row lp-hscroll-row--compact">
                <div class="col-sm-6 col-xl-3">
                    <div class="lobey-kpi-card">
                        <div class="d-flex justify-content-between align-items-center mb-2">
                            <span class="text-subtle-ink small">Gross Billed (Debits)</span>
                            <span class="lobey-kpi-icon">${renderIcon('file-invoice', { size: 17 })}</span>
                        </div>
                        <div class="h4 fw-semibold text-white font-mono-subtle tabular-nums mb-0">${esc(dispMoney(totalBilled))}</div>
                    </div>
                </div>
                <div class="col-sm-6 col-xl-3">
                    <div class="lobey-kpi-card">
                        <div class="d-flex justify-content-between align-items-center mb-2">
                            <span class="text-subtle-ink small">Total Collected (Credits)</span>
                            <span class="lobey-kpi-icon" style="color:var(--status-success);">${renderIcon('check-circle', { size: 17 })}</span>
                        </div>
                        <div class="h4 fw-semibold font-mono-subtle tabular-nums mb-0" style="color:var(--status-success);">${esc(dispMoney(totalCollected))}</div>
                    </div>
                </div>
                <div class="col-sm-6 col-xl-3">
                    <div class="lobey-kpi-card">
                        <div class="d-flex justify-content-between align-items-center mb-2">
                            <span class="text-subtle-ink small">Accounts Receivable</span>
                            <span class="lobey-kpi-icon" style="color:var(--status-warning);">${renderIcon('clock', { size: 17 })}</span>
                        </div>
                        <div class="h4 fw-semibold font-mono-subtle tabular-nums mb-0" style="color:var(--status-warning);">${esc(dispMoney(Math.max(0, totalBilled - totalCollected)))}</div>
                    </div>
                </div>
                <div class="col-sm-6 col-xl-3">
                    <div class="lobey-kpi-card">
                        <div class="d-flex justify-content-between align-items-center mb-2">
                            <span class="text-subtle-ink small">Collection Efficiency</span>
                            <span class="lobey-kpi-icon">${renderIcon('analytics', { size: 17 })}</span>
                        </div>
                        <div class="d-flex align-items-baseline justify-content-between gap-2 mb-1">
                            <div class="h4 fw-semibold text-white font-mono-subtle tabular-nums mb-0">${maskFinance ? '••%' : `${collectionRate}%`}</div>
                            <span class="small text-subtle-ink tabular-nums">${entries.length} entries</span>
                        </div>
                        <div class="lobey-progress-track">
                            <div class="lobey-progress-fill is-success" style="width:${collectionRate}%;"></div>
                        </div>
                    </div>
                </div>
            </div>

            <div id="burs-view-body"></div>
        `;

        container.querySelector('#dismiss-burs-banner')?.addEventListener('click', () => {
            state.banner = null;
            render();
        });

        container.querySelectorAll('[data-burs-tab]').forEach((btn) => {
            btn.addEventListener('click', () => {
                state.subtab = btn.dataset.bursTab;
                render();
            });
        });

        const body = container.querySelector('#burs-view-body');
        if (state.subtab === 'ledger') {
            renderLedgerTab(body, { students, classArms, feeStructures, entries, balances, studentMap, classMap, terms, sessions, maskFinance });
        } else if (state.subtab === 'structures') {
            renderStructuresTab(body, { classArms, students, feeStructures, entries, classMap, terms, sessions });
        } else if (state.subtab === 'statements') {
            renderBalanceSheetTab(body, { classArms, students, feeStructures, entries, terms, sessions, maskFinance });
        } else {
            renderPaystackTab(body, { students, balances, classMap, terms, sessions });
        }
    }

    // ------------------------------------------------------------------------
    // SUB-TAB 1: APPEND-ONLY LEDGER, STUDENT INVOICES & PAGINATED TABLES
    // ------------------------------------------------------------------------
    function renderLedgerTab(body, { students, classArms, feeStructures, entries, balances, studentMap, classMap, terms, sessions, maskFinance }) {
        const ledgerView = state.ledgerView || 'balances';
        const q = state.search.trim().toLowerCase();

        const filteredStudents = students.filter((s) => {
            if (state.balanceClassFilter !== 'all' && s.class_arm_id !== state.balanceClassFilter) return false;
            const b = balances.get(s.id) || { debit: 0, credit: 0 };
            const bal = b.debit - b.credit;
            if (state.balanceStatusFilter === 'owing' && bal <= 0.005) return false;
            if (state.balanceStatusFilter === 'cleared' && (bal > 0.005 || bal < -0.005)) return false;
            if (state.balanceStatusFilter === 'credit' && bal >= -0.005) return false;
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
                subtitle: 'Appends an immutable credit entry · Saved to device immediately',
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
                                const b = balances.get(sel.value) || { debit: 0, credit: 0 };
                                const owe = Math.max(0, b.debit - b.credit);
                                amtInput.value = owe > 0 ? owe.toFixed(2) : '0.00';
                                toast.info('Applied', `Amount set to current balance due: ${fmtMoney(owe, currency)}`);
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
                                const b = balances.get(sel.value) || { debit: 0, credit: 0 };
                                const owe = Math.max(0, b.debit - b.credit);
                                const discount = Math.round(owe * 0.1);
                                amtInput.value = discount.toFixed(2);
                                if (chanSel) chanSel.value = 'waiver';
                                toast.info('Discount Applied', `10% waiver calculated: ${fmtMoney(discount, currency)}`);
                            }
                        }
                    },
                    { divider: true },
                    {
                        label: 'Clear Form',
                        icon: 'trash-2',
                        danger: true,
                        onSelect: () => {
                            const form = document.querySelector('#offline-receipt-form');
                            form?.reset();
                            toast.info('Cleared', 'Receipt form cleared.');
                        }
                    }
                ],
                bodyHtml: `
                    <form id="offline-receipt-form">
                        <div class="mb-3">
                            <label class="lobey-label">Student</label>
                            <select name="student_id" required class="form-select lobey-input">
                                ${students.map((s) => {
                                    const b = balances.get(s.id) || { debit: 0, credit: 0 };
                                    const owe = Math.max(0, b.debit - b.credit);
                                    return `<option value="${esc(s.id)}" ${s.id === preselectedStudentId ? 'selected' : ''}>${esc(s.first_name)} ${esc(s.last_name)} (${esc(s.admission_no)}) — Due: ${esc(fmtMoney(owe, currency))}</option>`;
                                }).join('') || '<option value="">No students admitted</option>'}
                            </select>
                        </div>
                        <div class="row g-2 mb-3">
                            <div class="col-6">
                                <label class="lobey-label">Amount (${esc(currency)})</label>
                                <input name="amount" type="number" step="0.01" min="1" required autofocus placeholder="50000" class="form-control lobey-input font-mono-subtle tabular-nums" />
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
                        <div class="row g-2 mb-3">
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
                    bodyEl.querySelector('#rcpt-session-select')?.addEventListener('change', async (e) => {
                        const sId = e.target.value.trim();
                        const tSel = bodyEl.querySelector('#rcpt-term-select');
                        if (!tSel) return;
                        if (!sId) {
                            tSel.innerHTML = '<option value="">Select session first...</option>';
                            tSel.disabled = true;
                            return;
                        }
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
                        const amount = Number(fd.get('amount') || 0);
                        const keepOpen = Boolean(bodyEl.querySelector('#burs-keep-open-next')?.checked);
                        if (!studentId || amount <= 0) return;

                        setButtonLoading(submitBtn, true, 'Recording...');

                        const now = Date.now();
                        const randCode = Math.random().toString(36).substring(2, 6).toUpperCase();
                        const receiptNo = `${receiptPrefix}-${new Date().getFullYear()}-${randCode}`;

                        const entry = {
                            id: crypto.randomUUID(),
                            tenant_id: tenant.id,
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

                        await db.bursary_ledger_entries.put(entry);
                        await enqueueMutation({
                            tenantId: tenant.id,
                            userId: operator.id,
                            moduleSlug: 'bursary_ledger',
                            entityTable: 'bursary_ledger_entries',
                            entityId: entry.id,
                            action: 'insert',
                            payload: entry,
                            label: `Receipt ${receiptNo}`
                        });

                        const st = studentMap.get(studentId);
                        const prevBal = balances.get(studentId) || { debit: 0, credit: 0 };
                        const balanceAfter = prevBal.debit - (prevBal.credit + amount);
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
                            currency,
                            balanceAfter
                        });
                        toast.success('Receipt minted', `${receiptNo} saved to device (${fmtMoney(amount, currency)}).`);
                        render();
                    });
                }
            });
        };

        const hasActiveFilter = ledgerView === 'balances'
            ? (state.balanceStatusFilter !== 'all' || state.balanceClassFilter !== 'all')
            : (state.timelineTypeFilter !== 'all' || state.timelineTermFilter !== 'all');

        body.innerHTML = `
            <div class="surface-card p-3 p-md-4">
                <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
                    <div class="d-flex flex-wrap align-items-center gap-2">
                        <div class="lobey-subtabs" role="tablist">
                            <button type="button" class="lobey-subtab ${ledgerView === 'balances' ? 'active' : ''}" data-ledger-view="balances">
                                Student Balances &amp; Invoices <span class="tabular-nums">(${filteredStudents.length})</span>
                            </button>
                            <button type="button" class="lobey-subtab ${ledgerView === 'timeline' ? 'active' : ''}" data-ledger-view="timeline">
                                Ledger Journal <span class="tabular-nums">(${filteredEntries.length})</span>
                            </button>
                        </div>
                        <div class="lobey-search-pill" style="width: 200px; max-width: 100%;">
                            ${renderIcon('search', { size: 14, className: 'text-subtle-ink' })}
                            <input id="burs-student-search" type="search" value="${esc(state.search)}" placeholder="Search student, receipt..." />
                        </div>
                        <button type="button" id="burs-filters-menu-btn" class="lobey-menu-trigger d-inline-flex align-items-center gap-2" aria-haspopup="menu" aria-expanded="false">
                            ${renderIcon('sliders', { size: 14 })}
                            <span>Filters &amp; Tools</span>
                            ${hasActiveFilter ? `<span class="badge bg-primary-subtle text-primary border border-primary border-opacity-25" style="font-size:0.68rem; padding: 0.15rem 0.4rem;">Filtered</span>` : ''}
                            <span class="lobey-menu-caret">${renderIcon('chevron-down', { size: 13 })}</span>
                        </button>
                        ${hasActiveFilter ? `
                            <button type="button" id="burs-clear-filters-btn" class="btn btn-ghost-minimal btn-sm py-1 px-2 text-muted-ink" title="Clear all filters">
                                <i class="fa-solid fa-xmark me-1" aria-hidden="true"></i>Reset
                            </button>
                        ` : ''}
                    </div>
                    <button type="button" id="burs-open-mint-btn" class="btn btn-primary-minimal btn-sm px-3 py-2 d-inline-flex align-items-center gap-2" ${students.length === 0 ? 'disabled' : ''}>
                        ${renderIcon('plus', { size: 15 })}<span>Record Payment</span>
                    </button>
                </div>

                ${ledgerView === 'balances' ? `
                    <div class="lobey-grid-scroll">
                        <table class="table lobey-table align-middle mb-0">
                            <thead>
                                <tr>
                                    <th class="sticky-col" style="min-width: 195px;">Student</th>
                                    <th class="text-end">Billed (Dr)</th>
                                    <th class="text-end">Paid (Cr)</th>
                                    <th class="text-end">Net Balance</th>
                                    <th class="text-end">Status</th>
                                    <th class="text-end">Actions</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${balPaged.items.map((s) => {
                                    const b = balances.get(s.id) || { debit: 0, credit: 0 };
                                    const bal = b.debit - b.credit;
                                    const statusBadge = bal > 0.005
                                        ? `<span class="lobey-status-icon is-warning" data-tooltip="Balance Owing" aria-label="Balance Owing">${renderIcon('alert-triangle', { size: 13 })}</span>`
                                        : (bal < -0.005
                                            ? `<span class="lobey-status-icon is-info" data-tooltip="Prepaid Credit" aria-label="Prepaid Credit">${renderIcon('sparkles', { size: 13 })}</span>`
                                            : `<span class="lobey-status-icon is-success" data-tooltip="Account Cleared" aria-label="Account Cleared">${renderIcon('check-circle', { size: 13 })}</span>`);
                                    return `
                                        <tr>
                                            <td class="sticky-col">
                                                <button type="button" class="btn btn-link p-0 text-white fw-medium text-decoration-none text-start burs-open-stmt-btn" data-stu-id="${esc(s.id)}">
                                                    ${esc(s.first_name)} ${esc(s.last_name)}
                                                </button>
                                                <div class="text-subtle-ink font-mono-subtle tabular-nums" style="font-size:0.74rem;">${esc(s.admission_no)} • ${esc(classMap.get(s.class_arm_id) || '')}</div>
                                            </td>
                                            <td class="text-end font-mono-subtle tabular-nums text-muted-ink">${maskFinance ? '••••' : esc(fmtMoney(b.debit, currency))}</td>
                                            <td class="text-end font-mono-subtle tabular-nums text-success">${maskFinance ? '••••' : esc(fmtMoney(b.credit, currency))}</td>
                                            <td class="text-end font-mono-subtle tabular-nums fw-semibold ${bal > 0.005 ? 'text-warning' : 'text-white'}">${maskFinance ? '••••' : esc(fmtMoney(bal, currency))}</td>
                                            <td class="text-end">${statusBadge}</td>
                                            <td class="text-end text-nowrap">
                                                <button type="button" class="lobey-icon-btn me-1 burs-open-stmt-btn" data-stu-id="${esc(s.id)}" data-tooltip="Financial Statement (Waterfall)" aria-label="Open student financial statement">
                                                    ${renderIcon('layers', { size: 15 })}
                                                </button>
                                                <button type="button" class="lobey-icon-btn burs-stu-menu-btn" data-stu-id="${esc(s.id)}" data-tooltip="Student payment options" aria-label="Payment actions" aria-haspopup="menu" aria-expanded="false">
                                                    ${renderIcon('more-horizontal', { size: 16 })}
                                                </button>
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
                                    <th class="sticky-col" style="min-width: 185px;">Student</th>
                                    <th>Journal Entry</th>
                                    <th>Channel / Serial</th>
                                    <th class="text-end">Amount</th>
                                    <th class="text-end">Doc</th>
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
                                                <div class="text-subtle-ink">${esc(e.academic_year)} • ${esc(e.term_label)}${e.due_date ? ` · Due ${esc(e.due_date)}` : ''}</div>
                                            </td>
                                            <td class="small">
                                                <span class="lobey-pill text-uppercase">${esc(e.payment_channel)}</span>
                                                ${serial ? `<div class="font-mono-subtle tabular-nums text-muted-ink mt-1">${esc(serial)}</div>` : ''}
                                            </td>
                                            <td class="text-end font-mono-subtle tabular-nums fw-semibold ${isCredit ? 'text-success' : 'text-warning'}">
                                                ${maskFinance ? '••••' : `${isCredit ? '+' : '−'}${esc(fmtMoney(e.amount, currency))}`}
                                            </td>
                                            <td class="text-end">
                                                ${isCredit ? `
                                                    <button type="button" class="lobey-icon-btn print-receipt-btn" data-entry-id="${esc(e.id)}" data-tooltip="Print Official Receipt" aria-label="Print receipt">
                                                        ${renderIcon('printer', { size: 15 })}
                                                    </button>
                                                ` : `
                                                    <button type="button" class="lobey-icon-btn burs-print-inv-btn" data-stu-id="${esc(e.student_id)}" data-tooltip="Print Term Invoice" aria-label="Print term invoice">
                                                        ${renderIcon('file-invoice', { size: 15 })}
                                                    </button>
                                                `}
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

        body.querySelector('#burs-open-mint-btn')?.addEventListener('click', () => openMintReceiptDrawer());

        body.querySelectorAll('[data-ledger-view]').forEach((btn) => {
            btn.addEventListener('click', () => {
                state.ledgerView = btn.dataset.ledgerView;
                renderLedgerTab(body, { students, classArms, feeStructures, entries, balances, studentMap, classMap, terms, maskFinance });
            });
        });

        // Debounced search input (300ms) to prevent spamming the DOM or triggering layout recalculations
        const debouncedBursarySearch = debounce((query) => {
            state.search = query;
            state.balancesPage = 1;
            state.timelinePage = 1;
            renderLedgerTab(body, { students, classArms, feeStructures, entries, balances, studentMap, classMap, terms, maskFinance });
            const el = body.querySelector('#burs-student-search');
            if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
        }, 300);

        body.querySelector('#burs-student-search')?.addEventListener('input', (e) => {
            debouncedBursarySearch(e.target.value);
        });

        body.querySelector('#burs-clear-filters-btn')?.addEventListener('click', () => {
            if (ledgerView === 'balances') {
                state.balanceStatusFilter = 'all';
                state.balanceClassFilter = 'all';
                state.balancesPage = 1;
            } else {
                state.timelineTypeFilter = 'all';
                state.timelineTermFilter = 'all';
                state.timelinePage = 1;
            }
            renderLedgerTab(body, { students, classArms, feeStructures, entries, balances, studentMap, classMap, terms, maskFinance });
        });

        body.querySelector('#burs-filters-menu-btn')?.addEventListener('click', (e) => {
            if (ledgerView === 'balances') {
                openMenu({
                    trigger: e.currentTarget,
                    width: 260,
                    items: [
                        { type: 'label', label: 'Filter Student Balances' },
                        {
                            label: 'Filter by Status',
                            subtitle: state.balanceStatusFilter === 'all' ? 'All statuses' : (state.balanceStatusFilter === 'owing' ? 'Owing only' : state.balanceStatusFilter === 'cleared' ? 'Cleared accounts' : 'Credit / Prepaid'),
                            icon: 'filter',
                            submenu: [
                                {
                                    label: 'All Statuses',
                                    active: state.balanceStatusFilter === 'all',
                                    icon: state.balanceStatusFilter === 'all' ? 'check' : undefined,
                                    onSelect: () => {
                                        state.balanceStatusFilter = 'all';
                                        state.balancesPage = 1;
                                        renderLedgerTab(body, { students, classArms, feeStructures, entries, balances, studentMap, classMap, terms, maskFinance });
                                    }
                                },
                                {
                                    label: 'Owing',
                                    active: state.balanceStatusFilter === 'owing',
                                    icon: state.balanceStatusFilter === 'owing' ? 'check' : undefined,
                                    onSelect: () => {
                                        state.balanceStatusFilter = 'owing';
                                        state.balancesPage = 1;
                                        renderLedgerTab(body, { students, classArms, feeStructures, entries, balances, studentMap, classMap, terms, maskFinance });
                                    }
                                },
                                {
                                    label: 'Cleared',
                                    active: state.balanceStatusFilter === 'cleared',
                                    icon: state.balanceStatusFilter === 'cleared' ? 'check' : undefined,
                                    onSelect: () => {
                                        state.balanceStatusFilter = 'cleared';
                                        state.balancesPage = 1;
                                        renderLedgerTab(body, { students, classArms, feeStructures, entries, balances, studentMap, classMap, terms, maskFinance });
                                    }
                                },
                                {
                                    label: 'Credit / Prepaid',
                                    active: state.balanceStatusFilter === 'credit',
                                    icon: state.balanceStatusFilter === 'credit' ? 'check' : undefined,
                                    onSelect: () => {
                                        state.balanceStatusFilter = 'credit';
                                        state.balancesPage = 1;
                                        renderLedgerTab(body, { students, classArms, feeStructures, entries, balances, studentMap, classMap, terms, maskFinance });
                                    }
                                }
                            ]
                        },
                        {
                            label: 'Filter by Class Arm',
                            subtitle: state.balanceClassFilter === 'all' ? 'All classes' : (classMap.get(state.balanceClassFilter) || '1 selected'),
                            icon: 'layers',
                            submenu: [
                                {
                                    label: 'All Classes',
                                    active: state.balanceClassFilter === 'all',
                                    icon: state.balanceClassFilter === 'all' ? 'check' : undefined,
                                    onSelect: () => {
                                        state.balanceClassFilter = 'all';
                                        state.balancesPage = 1;
                                        renderLedgerTab(body, { students, classArms, feeStructures, entries, balances, studentMap, classMap, terms, maskFinance });
                                    }
                                },
                                ...classArms.map((c) => ({
                                    label: `${c.level_name} ${c.arm_label}`,
                                    active: state.balanceClassFilter === c.id,
                                    icon: state.balanceClassFilter === c.id ? 'check' : undefined,
                                    onSelect: () => {
                                        state.balanceClassFilter = c.id;
                                        state.balancesPage = 1;
                                        renderLedgerTab(body, { students, classArms, feeStructures, entries, balances, studentMap, classMap, terms, maskFinance });
                                    }
                                }))
                            ]
                        },
                        { type: 'divider' },
                        {
                            label: 'Reports & Export',
                            icon: 'printer',
                            submenu: [
                                {
                                    label: 'Print Ledger Balances',
                                    icon: 'printer',
                                    onSelect: () => window.print()
                                },
                                {
                                    label: 'Export Balances CSV',
                                    icon: 'download',
                                    onSelect: () => {
                                        const rows = filteredStudents.map((s) => {
                                            const b = balances.get(s.id) || { debit: 0, credit: 0 };
                                            const bal = b.debit - b.credit;
                                            return [
                                                s.admission_no || '',
                                                `${s.first_name} ${s.last_name}`,
                                                classMap.get(s.class_arm_id) || '',
                                                b.debit.toFixed(2),
                                                b.credit.toFixed(2),
                                                bal.toFixed(2),
                                                bal > 0.005 ? 'Owing' : bal < -0.005 ? 'Credit' : 'Cleared'
                                            ];
                                        });
                                        downloadCsv(
                                            `balances-${new Date().toISOString().slice(0, 10)}.csv`,
                                            ['Admission No', 'Student Name', 'Class Arm', `Billed (${currency})`, `Paid (${currency})`, `Balance (${currency})`, 'Status'],
                                            rows
                                        );
                                        toast.success('CSV Exported', `${rows.length} student balances exported.`);
                                    }
                                }
                            ]
                        },
                        ...(hasActiveFilter ? [
                            { type: 'divider' },
                            {
                                label: 'Reset All Filters',
                                icon: 'refresh',
                                danger: true,
                                onSelect: () => {
                                    state.balanceStatusFilter = 'all';
                                    state.balanceClassFilter = 'all';
                                    state.balancesPage = 1;
                                    renderLedgerTab(body, { students, classArms, feeStructures, entries, balances, studentMap, classMap, terms, maskFinance });
                                }
                            }
                        ] : [])
                    ]
                });
            } else {
                openMenu({
                    trigger: e.currentTarget,
                    width: 260,
                    items: [
                        { type: 'label', label: 'Filter Journal Entries' },
                        {
                            label: 'Filter by Entry Type',
                            subtitle: state.timelineTypeFilter === 'all' ? 'All entries' : (state.timelineTypeFilter === 'debit' ? 'Invoices (Debits)' : 'Receipts (Credits)'),
                            icon: 'filter',
                            submenu: [
                                {
                                    label: 'All Entries',
                                    active: state.timelineTypeFilter === 'all',
                                    icon: state.timelineTypeFilter === 'all' ? 'check' : undefined,
                                    onSelect: () => {
                                        state.timelineTypeFilter = 'all';
                                        state.timelinePage = 1;
                                        renderLedgerTab(body, { students, classArms, feeStructures, entries, balances, studentMap, classMap, terms, maskFinance });
                                    }
                                },
                                {
                                    label: 'Invoices (Debits)',
                                    active: state.timelineTypeFilter === 'debit',
                                    icon: state.timelineTypeFilter === 'debit' ? 'check' : undefined,
                                    onSelect: () => {
                                        state.timelineTypeFilter = 'debit';
                                        state.timelinePage = 1;
                                        renderLedgerTab(body, { students, classArms, feeStructures, entries, balances, studentMap, classMap, terms, maskFinance });
                                    }
                                },
                                {
                                    label: 'Receipts (Credits)',
                                    active: state.timelineTypeFilter === 'credit',
                                    icon: state.timelineTypeFilter === 'credit' ? 'check' : undefined,
                                    onSelect: () => {
                                        state.timelineTypeFilter = 'credit';
                                        state.timelinePage = 1;
                                        renderLedgerTab(body, { students, classArms, feeStructures, entries, balances, studentMap, classMap, terms, maskFinance });
                                    }
                                }
                            ]
                        },
                        {
                            label: 'Filter by Term',
                            subtitle: state.timelineTermFilter === 'all' ? 'All terms' : state.timelineTermFilter,
                            icon: 'layers',
                            submenu: [
                                {
                                    label: 'All Terms',
                                    active: state.timelineTermFilter === 'all',
                                    icon: state.timelineTermFilter === 'all' ? 'check' : undefined,
                                    onSelect: () => {
                                        state.timelineTermFilter = 'all';
                                        state.timelinePage = 1;
                                        renderLedgerTab(body, { students, classArms, feeStructures, entries, balances, studentMap, classMap, terms, maskFinance });
                                    }
                                },
                                ...terms.map((t) => ({
                                    label: t,
                                    active: state.timelineTermFilter === t,
                                    icon: state.timelineTermFilter === t ? 'check' : undefined,
                                    onSelect: () => {
                                        state.timelineTermFilter = t;
                                        state.timelinePage = 1;
                                        renderLedgerTab(body, { students, classArms, feeStructures, entries, balances, studentMap, classMap, terms, maskFinance });
                                    }
                                }))
                            ]
                        },
                        { type: 'divider' },
                        {
                            label: 'Reports & Export',
                            icon: 'printer',
                            submenu: [
                                {
                                    label: 'Print Journal',
                                    icon: 'printer',
                                    onSelect: () => window.print()
                                },
                                {
                                    label: 'Export Journal CSV',
                                    icon: 'download',
                                    onSelect: () => {
                                        const rows = filteredEntries.map((e) => {
                                            const st = studentMap.get(e.student_id);
                                            return [
                                                e.receipt_no || e.invoice_no || '',
                                                new Date(Number(e.created_at_ms) || Date.now()).toLocaleDateString(),
                                                st ? `${st.first_name} ${st.last_name}` : e.student_id,
                                                st?.admission_no || '',
                                                e.entry_type === 'credit' ? 'Receipt' : 'Invoice',
                                                e.title || '',
                                                e.academic_year || '',
                                                e.term_label || '',
                                                e.amount.toFixed(2),
                                                e.payment_channel || ''
                                            ];
                                        });
                                        downloadCsv(
                                            `journal-${new Date().toISOString().slice(0, 10)}.csv`,
                                            ['Ref No', 'Date', 'Student', 'Adm No', 'Type', 'Title', 'Year', 'Term', `Amount (${currency})`, 'Channel'],
                                            rows
                                        );
                                        toast.success('CSV Exported', `${rows.length} journal entries exported.`);
                                    }
                                }
                            ]
                        },
                        ...(hasActiveFilter ? [
                            { type: 'divider' },
                            {
                                label: 'Reset All Filters',
                                icon: 'refresh',
                                danger: true,
                                onSelect: () => {
                                    state.timelineTypeFilter = 'all';
                                    state.timelineTermFilter = 'all';
                                    state.timelinePage = 1;
                                    renderLedgerTab(body, { students, classArms, feeStructures, entries, balances, studentMap, classMap, terms, maskFinance });
                                }
                            }
                        ] : [])
                    ]
                });
            }
        });

        bindPaginationBar(body, {
            idPrefix: 'burs-bal',
            onPageChange: (p) => { state.balancesPage = p; renderLedgerTab(body, { students, classArms, feeStructures, entries, balances, studentMap, classMap, terms, maskFinance }); },
            onPageSizeChange: (sz) => { state.balancesPageSize = sz; state.balancesPage = 1; renderLedgerTab(body, { students, classArms, feeStructures, entries, balances, studentMap, classMap, terms, maskFinance }); }
        });

        bindPaginationBar(body, {
            idPrefix: 'burs-tl',
            onPageChange: (p) => { state.timelinePage = p; renderLedgerTab(body, { students, classArms, feeStructures, entries, balances, studentMap, classMap, terms, maskFinance }); },
            onPageSizeChange: (sz) => { state.timelinePageSize = sz; state.timelinePage = 1; renderLedgerTab(body, { students, classArms, feeStructures, entries, balances, studentMap, classMap, terms, maskFinance }); }
        });

        const launchStudentStatement = (stu) => {
            if (!stu) return;
            openStudentFinancialStatementDrawer({
                tenant,
                student: stu,
                className: classMap.get(stu.class_arm_id) || '—',
                entries,
                feeStructures,
                currency,
                maskFinance,
                onRecordPayment: (sid) => openMintReceiptDrawer(sid),
                onPrintInvoice: (st) => openStudentInvoicePrinter({ student: st, classMap, entries, feeStructures })
            });
        };

        // Event Delegation: Attach parent listeners for statements, invoices, menus, and receipts
        delegateEvent(body, 'click', '.burs-open-stmt-btn', (e, btn) => {
            const st = studentMap.get(btn.dataset.stuId);
            if (st) launchStudentStatement(st);
        });

        delegateEvent(body, 'click', '.burs-print-inv-btn', (e, btn) => {
            const st = studentMap.get(btn.dataset.stuId);
            if (st) openStudentInvoicePrinter({ student: st, classMap, entries, feeStructures });
        });

        delegateEvent(body, 'click', '.burs-stu-menu-btn', (e, btn) => {
            const sid = btn.dataset.stuId;
            const st = studentMap.get(sid);
            openMenu({
                trigger: btn,
                width: 244,
                items: [
                    {
                        label: 'Financial Statement (Waterfall)',
                        subtitle: 'FIFO allocation & running balance',
                        icon: 'layers',
                        onSelect: () => launchStudentStatement(st)
                    },
                    {
                        label: 'Print Termly Fee Invoice',
                        subtitle: `${state.termLabel} itemized bill`,
                        icon: 'file-invoice',
                        onSelect: () => openStudentInvoicePrinter({ student: st, classMap, entries, feeStructures })
                    },
                    {
                        label: 'Record Offline Payment',
                        subtitle: 'Mint instant 0ms receipt',
                        icon: 'receipt',
                        onSelect: () => openMintReceiptDrawer(sid)
                    },
                    {
                        label: 'Paystack Online Checkout',
                        icon: 'checkout',
                        onSelect: () => {
                            state.selectedStudentId = sid;
                            state.subtab = 'paystack';
                            render();
                        }
                    }
                ]
            });
        });

        delegateEvent(body, 'click', '.print-receipt-btn', async (e, btn) => {
            const entry = entries.find((x) => x.id === btn.dataset.entryId);
            if (!entry) return;
            const st = studentMap.get(entry.student_id);
            const bal = balances.get(entry.student_id) || { debit: 0, credit: 0 };
            const cachedTenantRec = await db.tenants.get(tenant.id);
            openPrintableReceipt({
                schoolName: tenant.school_name,
                branding: cachedTenantRec?.document_branding || tenant.document_branding || {},
                student: st,
                className: st ? classMap.get(st.class_arm_id) : '',
                entry,
                currency,
                balanceAfter: bal.debit - bal.credit
            });
        });
    }

    // ------------------------------------------------------------------------
    // SUB-TAB 2: TERMLY FEE CONFIGURATION ENGINE & BULK INVOICE GENERATOR
    // ------------------------------------------------------------------------
    function renderStructuresTab(body, { classArms, students, feeStructures, entries, classMap, terms, sessions }) {
        const termStructs = feeStructures.filter((f) =>
            f.academic_year === state.academicYear && f.term_label === state.termLabel
        );

        const structPaged = paginateArray(termStructs, state.structuresPage, state.structuresPageSize);
        state.structuresPage = structPaged.page;

        // Per-term summary cards across the academic year
        const termCards = terms.map((tLabel) => {
            const list = feeStructures.filter((f) => f.academic_year === state.academicYear && f.term_label === tLabel);
            const sumMandatory = list.filter((f) => Number(f.is_mandatory ?? 1) === 1).reduce((s, f) => s + (Number(f.amount) || 0), 0);
            const billedDebits = entries.filter((e) => e.entry_type === 'debit' && e.academic_year === state.academicYear && e.term_label === tLabel);
            const billedSum = billedDebits.reduce((s, e) => s + (Number(e.amount) || 0), 0);
            return { term: tLabel, count: list.length, sumMandatory, billedSum, billedCount: billedDebits.length };
        });

        // Project unbilled invoices for the currently selected term
        const existingBilledKeys = new Set(
            entries
                .filter((e) => e.entry_type === 'debit' && e.academic_year === state.academicYear && e.term_label === state.termLabel)
                .map((e) => `${e.student_id}::${e.title}`)
        );
        let pendingInvoicesCount = 0;
        let pendingInvoicesAmount = 0;
        for (const fs of termStructs) {
            if (Number(fs.is_mandatory ?? 1) !== 1) continue;
            const matched = students.filter((st) => !fs.class_arm_id || st.class_arm_id === fs.class_arm_id);
            for (const st of matched) {
                if (!existingBilledKeys.has(`${st.id}::${fs.title}`)) {
                    pendingInvoicesCount++;
                    const disc = Math.max(0, Math.min(100, Number(fs.discount_pct || 0)));
                    pendingInvoicesAmount += Number(fs.amount) * (1 - disc / 100);
                }
            }
        }

        const openFeeEditorDrawer = (existing = null) => {
            const isEdit = Boolean(existing);
            const catVal = existing?.category || 'tuition';
            const catMeta = getCategoryMeta(catVal);
            DrawerManager.open({
                title: isEdit ? `Edit Fee Item` : `Configure Termly Fee Item`,
                subtitle: `${state.academicYear} · ${state.termLabel} · Chart of Accounts & Invoice Due Policy`,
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
                                subtitle: `${catMeta.label} · ${existing ? fmtMoney(existing.amount, currency) : 'Set item amount'}`,
                                icon: 'receipt',
                                open: true,
                                bodyHtml: `
                                    <div class="row g-2 mb-3">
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
                                                ${terms.map((t) => {
                                                    const val = typeof t === 'object' ? (t.id || t.label) : t;
                                                    const lbl = typeof t === 'object' ? (t.label || t.id) : t;
                                                    return `<option value="${esc(val)}" ${val === (existing?.term_label || state.termLabel) ? 'selected' : ''}>${esc(lbl)}</option>`;
                                                }).join('')}
                                            </select>
                                        </div>
                                    </div>

                                    <div class="row g-2 mb-3">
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

                                    <div class="row g-2">
                                        <div class="col-7">
                                            <label class="lobey-label">Target Scope</label>
                                            <select name="class_arm_id" class="form-select lobey-input">
                                                <option value="">All Class Arms (Whole School)</option>
                                                ${classArms.map((c) => `<option value="${esc(c.id)}" ${existing?.class_arm_id === c.id ? 'selected' : ''}>${esc(c.level_name)} ${esc(c.arm_label)}</option>`).join('')}
                                            </select>
                                        </div>
                                        <div class="col-5">
                                            <label class="lobey-label">Amount (${esc(currency)})</label>
                                            <input name="amount" type="number" step="0.01" min="1" required value="${existing ? Number(existing.amount) : ''}" placeholder="75000" class="form-control lobey-input font-mono-subtle tabular-nums" />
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
                                    <div class="row g-2 mb-3">
                                        <div class="col-4">
                                            <label class="lobey-label">Invoice Due Date</label>
                                            <input name="due_date" type="date" value="${esc(existing?.due_date || defaultDueDateStr(21))}" class="form-control lobey-input font-mono-subtle" />
                                        </div>
                                        <div class="col-4">
                                            <label class="lobey-label">Late Fee (${esc(currency)})</label>
                                            <input name="late_fee_amount" type="number" step="0.01" min="0" value="${Number(existing?.late_fee_amount || 0)}" class="form-control lobey-input font-mono-subtle" />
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
                    bodyEl.querySelector('#fee-session-select')?.addEventListener('change', async (e) => {
                        const sId = e.target.value.trim();
                        const tSel = bodyEl.querySelector('#fee-term-select');
                        if (!tSel) return;
                        if (!sId) {
                            tSel.innerHTML = '<option value="">Select session first...</option>';
                            tSel.disabled = true;
                            return;
                        }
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
                    bodyEl.querySelector('#fs-cat-sel')?.addEventListener('change', (ev) => {
                        const codeInp = bodyEl.querySelector('#fs-code-inp');
                        if (codeInp) codeInp.value = getCategoryMeta(ev.target.value).gl;
                    });
                    bodyEl.querySelector('#fee-struct-form')?.addEventListener('submit', async (e) => {
                        e.preventDefault();
                        const submitBtn = footerEl.querySelector('#fee-struct-submit-btn');
                        setButtonLoading(submitBtn, true, 'Saving...');
                        const fd = new FormData(e.target);
                        const cat = String(fd.get('category') || 'tuition');
                        const item = {
                            id: existing?.id || crypto.randomUUID(),
                            tenant_id: tenant.id,
                            class_arm_id: String(fd.get('class_arm_id') || '') || null,
                            academic_year: String(fd.get('academic_year') || state.academicYear).trim(),
                            term_label: String(fd.get('term_label') || state.termLabel),
                            title: String(fd.get('title') || '').trim(),
                            amount: Number(fd.get('amount') || 0),
                            category: cat,
                            fee_code: String(fd.get('fee_code') || getCategoryMeta(cat).gl).trim(),
                            is_mandatory: bodyEl.querySelector('#fs-mandatory-chk')?.checked ? 1 : 0,
                            due_date: String(fd.get('due_date') || '').trim() || null,
                            late_fee_amount: Math.max(0, Number(fd.get('late_fee_amount') || 0)),
                            discount_pct: Math.max(0, Math.min(100, Number(fd.get('discount_pct') || 0))),
                            notes: String(fd.get('notes') || '').trim() || null,
                            updated_at: Date.now(),
                            is_deleted: 0
                        };
                        await db.fee_structures.put(item);
                        await enqueueMutation({
                            tenantId: tenant.id,
                            userId: operator.id,
                            moduleSlug: 'bursary_ledger',
                            entityTable: 'fee_structures',
                            entityId: item.id,
                            action: 'upsert',
                            payload: item,
                            label: `Fee item ${item.title}`
                        });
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
            const otherTerms = terms.filter((t) => t !== state.termLabel);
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
                                ${(otherTerms.length ? otherTerms : terms).map((t) => `<option value="${esc(t)}">${esc(t)}</option>`).join('')}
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
                            Will clone <strong>${termStructs.length}</strong> configured fee line item${termStructs.length === 1 ? '' : 's'} without overwriting existing items.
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
                        const targetTerm = String(fd.get('target_term') || terms[0]);
                        const adjPct = Number(fd.get('adjust_pct') || 0);
                        const dueDate = String(fd.get('due_date') || '').trim() || null;

                        let cloned = 0;
                        for (const src of termStructs) {
                            const nextAmt = Math.max(1, Math.round(Number(src.amount) * (1 + adjPct / 100)));
                            const copy = {
                                ...src,
                                id: crypto.randomUUID(),
                                academic_year: targetYear,
                                term_label: targetTerm,
                                amount: nextAmt,
                                due_date: dueDate || src.due_date || null,
                                updated_at: Date.now(),
                                is_deleted: 0
                            };
                            await db.fee_structures.put(copy);
                            await enqueueMutation({
                                tenantId: tenant.id,
                                userId: operator.id,
                                moduleSlug: 'bursary_ledger',
                                entityTable: 'fee_structures',
                                entityId: copy.id,
                                action: 'upsert',
                                payload: copy
                            });
                            cloned++;
                        }
                        state.academicYear = targetYear;
                        state.termLabel = targetTerm;
                        toast.success('Term schedule cloned', `Copied ${cloned} fee items into ${targetTerm} (${targetYear}).`);
                        close();
                        render();
                    });
                }
            });
        };

        body.innerHTML = `
            <!-- Per-Term Fee Configuration Matrix -->
            <div class="lobey-collapsible-stack mb-4">
                ${renderCollapsibleSection({
                    id: 'burs-sec-term-matrix',
                    title: 'Academic Year Term Fee Matrix',
                    subtitle: `${terms.length} terms · Mandatory schedules & billing progress for ${esc(state.academicYear)}`,
                    icon: 'receipt',
                    badgeHtml: `<span class="lobey-pill text-white">${state.termLabel}</span>`,
                    open: true,
                    bodyHtml: `
                        <div class="row g-3 lp-hscroll-row lp-hscroll-row--compact">
                            ${termCards.map((tc) => {
                                const active = tc.term === state.termLabel;
                                return `
                                    <div class="col-md-4">
                                        <button type="button" class="surface-card surface-card-interactive lp-liquid-glass p-3 w-100 text-start term-matrix-card ${active ? 'border-light border-opacity-50' : ''}" data-pick-term="${esc(tc.term)}">
                                            <div class="d-flex justify-content-between align-items-center mb-2">
                                                <span class="fw-semibold text-white">${esc(tc.term)}</span>
                                                <span class="lobey-pill font-mono-subtle ${active ? 'lobey-pill--active fw-semibold' : 'text-subtle-ink'}">${tc.count} item${tc.count === 1 ? '' : 's'}</span>
                                            </div>
                                            <div class="d-flex justify-content-between align-items-baseline small">
                                                <span class="text-subtle-ink">Base Mandatory</span>
                                                <span class="font-mono-subtle text-white fw-semibold">${esc(fmtMoney(tc.sumMandatory, currency))}</span>
                                            </div>
                                            <div class="d-flex justify-content-between align-items-baseline mt-1" style="font-size:0.72rem;">
                                                <span class="text-subtle-ink">Billed to Ledger</span>
                                                <span class="font-mono-subtle text-muted-ink">${esc(fmtMoney(tc.billedSum, currency))} (${tc.billedCount})</span>
                                            </div>
                                        </button>
                                    </div>
                                `;
                            }).join('')}
                        </div>
                    `
                })}
            </div>

            <!-- Active Term Fee Schedule & Bulk Invoicing Card -->
            <div class="surface-card p-4">
                <div class="d-flex flex-wrap justify-content-between align-items-center gap-3 mb-3">
                    <div>
                        <h3 class="h6 fw-semibold text-white mb-0">Fee Schedule — ${esc(state.academicYear)} · ${esc(state.termLabel)}</h3>
                        <p class="text-subtle-ink small mb-0">
                            ${pendingInvoicesCount > 0
                                ? `<span class="text-warning fw-medium">${pendingInvoicesCount} unbilled student line-item${pendingInvoicesCount === 1 ? '' : 's'}</span> (${esc(fmtMoney(pendingInvoicesAmount, currency))} projected) ready to invoice.`
                                : 'All active students are billed for mandatory items in this term.'}
                        </p>
                    </div>
                    <div class="d-flex align-items-center gap-2 flex-wrap">
                        <select id="struct-session-select" class="form-select form-select-sm lobey-input font-mono-subtle tabular-nums" style="width: 140px;" aria-label="Academic session">
                            ${(sessions || []).map((s) => `
                                <option value="${esc(s.id)}" ${s.id === state.academicYear ? 'selected' : ''}>
                                    ${esc(s.name)}${s.is_current ? ' (Current)' : ''}
                                </option>
                            `).join('')}
                        </select>
                        <button type="button" id="burs-presets-menu-btn" class="lobey-icon-btn" data-tooltip="Fee Templates &amp; Clone Term" aria-label="Fee templates and clone term" aria-haspopup="menu" aria-expanded="false">
                            ${renderIcon('sparkles', { size: 15 })}
                        </button>
                        <button type="button" id="burs-open-add-fee-btn" class="lobey-icon-btn" data-tooltip="Add Fee Line Item" aria-label="Add fee line item">
                            ${renderIcon('plus', { size: 15 })}
                        </button>
                        <button type="button" id="bulk-bill-btn" class="btn btn-primary-minimal btn-sm px-3 py-2 d-inline-flex align-items-center gap-2" data-tooltip="Generate Term Invoices for Matching Students" ${termStructs.length === 0 || students.length === 0 ? 'disabled' : ''}>
                            ${renderIcon('zap', { size: 14 })}<span>Invoice${pendingInvoicesCount > 0 ? ` (${pendingInvoicesCount})` : ''}</span>
                        </button>
                    </div>
                </div>

                ${termStructs.length === 0 ? `
                    <div class="surface-inset p-5 text-center">
                        <div class="mb-2 text-muted-ink">${renderIcon('file-invoice', { size: 24 })}</div>
                        <div class="fw-semibold text-white small mb-1">No fee schedule configured for ${esc(state.termLabel)}</div>
                        <p class="text-muted-ink small mb-3">Add line items individually or load a standard K–12 fee template in one click.</p>
                        <div class="d-flex justify-content-center gap-2 flex-wrap">
                            <button type="button" id="empty-load-k12-btn" class="btn btn-ghost-minimal btn-sm px-3">Load Standard K–12 Bundle</button>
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
                                                <div class="d-flex align-items-center gap-2 flex-wrap">
                                                    <span class="font-mono-subtle text-subtle-ink" style="font-size:0.72rem;">${esc(fs.fee_code || cat.gl)}</span>
                                                    <span class="fw-medium text-white">${esc(fs.title)}</span>
                                                    <span class="lobey-pill" style="font-size:0.66rem;">${esc(cat.label)}</span>
                                                    ${!isMand ? '<span class="lobey-pill text-subtle-ink" style="font-size:0.66rem;">Optional</span>' : ''}
                                                </div>
                                                ${fs.notes ? `<div class="text-subtle-ink" style="font-size:0.72rem;">${esc(fs.notes)}</div>` : ''}
                                            </td>
                                            <td class="small">
                                                <div class="text-white">${fs.class_arm_id ? esc(classMap.get(fs.class_arm_id) || 'Specific Class') : 'All Classes'}</div>
                                                <div class="text-subtle-ink" style="font-size:0.72rem;">${targetCount} active student${targetCount === 1 ? '' : 's'}</div>
                                            </td>
                                            <td class="small">
                                                <div class="font-mono-subtle text-muted-ink">${esc(fs.due_date || 'Upon Receipt')}</div>
                                                <div class="text-subtle-ink" style="font-size:0.72rem;">
                                                    ${Number(fs.discount_pct || 0) > 0 ? `−${Number(fs.discount_pct)}% disc` : ''}
                                                    ${Number(fs.late_fee_amount || 0) > 0 ? `${Number(fs.discount_pct || 0) > 0 ? ' · ' : ''}Late +${esc(fmtMoney(fs.late_fee_amount, currency))}` : (Number(fs.discount_pct || 0) > 0 ? '' : 'Standard net terms')}
                                                </div>
                                            </td>
                                            <td class="text-end font-mono-subtle text-white fw-semibold tabular-nums">
                                                ${esc(fmtMoney(fs.amount, currency))}
                                            </td>
                                            <td class="text-end text-nowrap">
                                                <button type="button" class="lobey-icon-btn edit-fs-btn me-1" data-id="${esc(fs.id)}" data-tooltip="Edit fee item" aria-label="Edit fee item">
                                                    ${renderIcon('edit', { size: 14 })}
                                                </button>
                                                <button type="button" class="lobey-icon-btn text-danger delete-fs-btn" data-id="${esc(fs.id)}" data-tooltip="Remove fee item" aria-label="Remove fee item">
                                                    ${renderIcon('trash', { size: 14 })}
                                                </button>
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
            for (const tpl of bundle.items) {
                const item = {
                    id: crypto.randomUUID(),
                    tenant_id: tenant.id,
                    class_arm_id: null,
                    academic_year: state.academicYear,
                    term_label: state.termLabel,
                    title: tpl.title,
                    amount: tpl.amount,
                    category: tpl.category,
                    fee_code: tpl.fee_code,
                    is_mandatory: tpl.is_mandatory,
                    due_date: due,
                    late_fee_amount: 0,
                    discount_pct: 0,
                    notes: null,
                    updated_at: Date.now(),
                    is_deleted: 0
                };
                await db.fee_structures.put(item);
                await enqueueMutation({
                    tenantId: tenant.id,
                    userId: operator.id,
                    moduleSlug: 'bursary_ledger',
                    entityTable: 'fee_structures',
                    entityId: item.id,
                    action: 'upsert',
                    payload: item
                });
            }
            toast.success('Bundle loaded', `Added ${bundle.items.length} fee items to ${state.termLabel} (${state.academicYear}).`);
            render();
        };

        body.querySelectorAll('[data-pick-term]').forEach((btn) => {
            btn.addEventListener('click', () => {
                state.termLabel = btn.dataset.pickTerm;
                state.structuresPage = 1;
                render();
            });
        });

        body.querySelector('#struct-session-select')?.addEventListener('change', async (e) => {
            state.academicYear = e.target.value.trim() || defaultSession;
            if (state.academicYear) {
                const fetchedTerms = await fetchTermsForSession(tenant, state.academicYear);
                const termLabels = fetchedTerms.map((t) => typeof t === 'object' ? (t.id || t.label) : t);
                if (!termLabels.includes(state.termLabel) && termLabels.length > 0) {
                    const active = fetchedTerms.find((t) => t.is_active);
                    state.termLabel = active ? (active.id || active.label) : termLabels[0];
                }
            }
            state.structuresPage = 1;
            render();
        });

        body.querySelector('#burs-open-add-fee-btn')?.addEventListener('click', () => openFeeEditorDrawer(null));
        body.querySelector('#empty-add-fee-btn')?.addEventListener('click', () => openFeeEditorDrawer(null));
        body.querySelector('#empty-load-k12-btn')?.addEventListener('click', () => loadBundle('k12_core'));

        body.querySelector('#burs-presets-menu-btn')?.addEventListener('click', (e) => {
            openMenu({
                trigger: e.currentTarget,
                width: 256,
                items: [
                    { type: 'label', label: 'Standard Fee Bundles' },
                    ...STANDARD_TERM_BUNDLES.map((b) => ({
                        label: b.label,
                        subtitle: `${b.items.length} GL-coded line items`,
                        icon: 'sparkles',
                        onSelect: () => loadBundle(b.id)
                    })),
                    ...(termStructs.length > 0 ? [
                        { type: 'divider' },
                        {
                            label: 'Clone Schedule to Another Term',
                            subtitle: 'Copy items w/ optional % adjustment',
                            icon: 'copy',
                            onSelect: openCloneTermDrawer
                        }
                    ] : [])
                ]
            });
        });

        body.querySelectorAll('.edit-fs-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                const fs = feeStructures.find((x) => x.id === btn.dataset.id);
                if (fs) openFeeEditorDrawer(fs);
            });
        });

        body.querySelectorAll('.delete-fs-btn').forEach((btn) => {
            btn.addEventListener('click', async () => {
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
                await db.fee_structures.put(tomb);
                await enqueueMutation({
                    tenantId: tenant.id,
                    userId: operator.id,
                    moduleSlug: 'bursary_ledger',
                    entityTable: 'fee_structures',
                    entityId: tomb.id,
                    action: 'delete',
                    payload: tomb
                });
                toast.info('Fee item removed', fs.title);
                render();
            });
        });

        bindPaginationBar(body, {
            idPrefix: 'burs-fs',
            onPageChange: (p) => { state.structuresPage = p; renderStructuresTab(body, { classArms, students, feeStructures, entries, classMap, terms }); },
            onPageSizeChange: (sz) => { state.structuresPageSize = sz; state.structuresPage = 1; renderStructuresTab(body, { classArms, students, feeStructures, entries, classMap, terms }); }
        });

        body.querySelector('#bulk-bill-btn')?.addEventListener('click', async () => {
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
                message: `This will append ${pendingInvoicesCount} immutable debit invoice entries totaling ${fmtMoney(pendingInvoicesAmount, currency)} across matching active students.`,
                detail: `${state.academicYear} · ${state.termLabel}`,
                confirmLabel: 'Generate Invoices'
            });
            if (!ok) return;

            const termIdx = Math.max(1, terms.indexOf(state.termLabel) + 1);
            const yrShort = state.academicYear.replace(/[^0-9]/g, '').slice(0, 4) || String(new Date().getFullYear());
            let createdCount = 0;

            for (const fs of mandatoryItems) {
                const targetStudents = students.filter((st) => !fs.class_arm_id || st.class_arm_id === fs.class_arm_id);
                const disc = Math.max(0, Math.min(100, Number(fs.discount_pct || 0)));
                const netAmt = Math.round(Number(fs.amount) * (1 - disc / 100) * 100) / 100;

                for (const st of targetStudents) {
                    const key = `${st.id}::${fs.title}`;
                    if (existingBilledKeys.has(key)) continue;
                    const now = Date.now();
                    const invNo = `INV-${yrShort}-T${termIdx}-${(st.admission_no || st.id.slice(0, 4)).replace(/[^A-Z0-9]/gi, '').slice(-6).toUpperCase()}`;
                    const debit = {
                        id: crypto.randomUUID(),
                        tenant_id: tenant.id,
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
                        created_at_ms: now,
                        updated_at: now
                    };
                    await db.bursary_ledger_entries.put(debit);
                    await enqueueMutation({
                        tenantId: tenant.id,
                        userId: operator.id,
                        moduleSlug: 'bursary_ledger',
                        entityTable: 'bursary_ledger_entries',
                        entityId: debit.id,
                        action: 'insert',
                        payload: debit,
                        label: `Invoice ${invNo}`
                    });
                    existingBilledKeys.add(key);
                    createdCount++;
                }
            }

            toast.success('Term invoices generated', `Appended ${createdCount} immutable invoice entries for ${state.termLabel} (${state.academicYear}).`);
            render();
        });
        bindCollapsibleSections(body);
    }

    // ------------------------------------------------------------------------
    // SUB-TAB 3: STANDARD INSTITUTIONAL BALANCE SHEET & A/R AGING STATEMENTS
    // ------------------------------------------------------------------------
    function renderBalanceSheetTab(body, { classArms, students, feeStructures, entries, terms, sessions, maskFinance }) {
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
            ? `${state.academicYear} · ${state.termLabel}`
            : 'Cumulative (All Sessions & Terms)';
        const asOfDate = new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
        const disp = (v) => (maskFinance ? '••••••' : fmtMoney(v, currency));
        const balanced = bs.variance < 0.02;

        const classPaged = paginateArray(bs.classBreakdown, state.classBsPage, state.classBsPageSize);
        state.classBsPage = classPaged.page;

        body.innerHTML = `
            <!-- Statement Controls Header -->
            <div class="surface-card lp-liquid-glass p-3 p-md-4 mb-4">
                <div class="d-flex flex-wrap justify-content-between align-items-center gap-3">
                    <div>
                        <div class="d-flex align-items-center gap-2 flex-wrap mb-1">
                            <h2 class="h6 fw-semibold text-white mb-0">Statement of Financial Position (Balance Sheet)</h2>
                            <span class="lobey-status-icon is-sm ${balanced ? 'is-success' : 'is-warning'}" data-tooltip="${balanced ? 'Balanced: Assets = Liabilities + Equity' : `Variance: ${esc(fmtMoney(bs.variance, currency))}`}" aria-label="${balanced ? 'Balance sheet balanced' : 'Balance sheet variance'}">
                                ${renderIcon(balanced ? 'check-circle' : 'alert-triangle', { size: 13 })}
                            </span>
                        </div>
                        <div class="small text-subtle-ink">${esc(periodLabel)} · As of ${esc(asOfDate)} · ${bs.scopedEntriesCount} ledger entries</div>
                    </div>

                    <div class="d-flex flex-wrap align-items-center gap-2">
                        <div class="lobey-subtabs">
                            <button type="button" class="lobey-subtab ${state.statementPeriodMode === 'term' ? 'active' : ''}" data-bs-mode="term">${esc(state.termLabel)}</button>
                            <button type="button" class="lobey-subtab ${state.statementPeriodMode === 'cumulative' ? 'active' : ''}" data-bs-mode="cumulative">All-Time</button>
                        </div>
                        ${state.statementPeriodMode === 'term' ? `
                            <select id="bs-session-sel" class="form-select form-select-sm lobey-input font-mono-subtle tabular-nums" style="width:auto;" aria-label="Academic session">
                                ${(sessions || []).map((s) => `
                                    <option value="${esc(s.id)}" ${s.id === state.academicYear ? 'selected' : ''}>
                                        ${esc(s.name)}${s.is_current ? ' (Current)' : ''}
                                    </option>
                                `).join('')}
                            </select>
                            <select id="bs-term-sel" class="form-select form-select-sm lobey-input" style="width:auto;" ${!state.academicYear ? 'disabled' : ''} aria-label="Term / Period">
                                ${!state.academicYear
                                    ? '<option value="">Select session first...</option>'
                                    : terms.map((t) => {
                                        const val = typeof t === 'object' ? (t.id || t.label) : t;
                                        const lbl = typeof t === 'object' ? (t.label || t.id) : t;
                                        return `<option value="${esc(val)}" ${val === state.termLabel ? 'selected' : ''}>${esc(lbl)}</option>`;
                                    }).join('')}
                            </select>
                        ` : ''}
                        <button type="button" id="bs-export-csv-btn" class="lobey-icon-btn" data-tooltip="Export Balance Sheet CSV" aria-label="Export Balance Sheet CSV">
                            ${renderIcon('download', { size: 15 })}
                        </button>
                        <button type="button" id="bs-print-btn" class="btn btn-primary-minimal btn-sm px-3 d-inline-flex align-items-center gap-1" data-tooltip="Print Formal A4 Balance Sheet">
                            ${renderIcon('printer', { size: 14 })}<span>Print</span>
                        </button>
                    </div>
                </div>
            </div>

            <!-- Double-Entry Balance Sheet Columns: ASSETS vs LIABILITIES & EQUITY -->
            <div class="row g-4 mb-4">
                <div class="col-lg-6">
                    <div class="surface-card p-4 h-100 d-flex flex-column justify-content-between">
                        <div>
                            <div class="d-flex justify-content-between align-items-center mb-3">
                                <h3 class="h6 fw-semibold text-white mb-0">Assets (Current Assets)</h3>
                                <span class="lobey-pill font-mono-subtle text-subtle-ink">1000–1299</span>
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
                                    <span class="font-mono-subtle text-success tabular-nums">${esc(disp(bs.assets.totalCash))}</span>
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
                                    <span class="font-mono-subtle text-warning tabular-nums">${esc(disp(bs.assets.arOverdue))}</span>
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
                    <div class="surface-card p-4 h-100 d-flex flex-column justify-content-between">
                        <div>
                            <div class="d-flex justify-content-between align-items-center mb-3">
                                <h3 class="h6 fw-semibold text-white mb-0">Liabilities &amp; Institutional Equity</h3>
                                <span class="lobey-pill font-mono-subtle text-subtle-ink">2000–4099</span>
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
                                    <span class="font-mono-subtle text-warning tabular-nums">(${esc(disp(bs.liabilitiesAndEquity.waiversGranted))})</span>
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

            <!-- Collapsible Analytics & Class Breakdown -->
            <div class="lobey-collapsible-stack mb-4">
                ${renderCollapsibleSection({
                    id: 'bs-sec-aging',
                    title: 'A/R Aging Schedule & GL Revenue Breakdown',
                    subtitle: 'Receivables aging analysis & Chart of Accounts distribution',
                    icon: 'chart-bar',
                    badgeHtml: `<span class="lobey-pill text-white">${bs.aging.length} tiers</span>`,
                    open: true,
                    bodyHtml: `
                        <div class="row g-4">
                            <div class="col-lg-6">
                                <h4 class="small fw-semibold text-white mb-1">Accounts Receivable Aging Schedule</h4>
                                <p class="small text-subtle-ink mb-3">Receivables bucketed by invoice due date</p>
                                <div class="d-flex flex-column gap-3">
                                    ${bs.aging.map((row, idx) => `
                                        <div>
                                            <div class="d-flex justify-content-between align-items-baseline small mb-1">
                                                <span class="text-white">${esc(row.label)} <span class="text-subtle-ink">(${row.count})</span></span>
                                                <span class="font-mono-subtle text-muted-ink tabular-nums">${esc(disp(row.amount))} · ${row.pct}%</span>
                                            </div>
                                            <div class="lobey-progress-track">
                                                <div class="lobey-progress-fill ${idx === 0 ? 'is-success' : (idx >= 3 ? 'is-warning' : '')}" style="width:${row.pct}%;"></div>
                                            </div>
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
                                                <div class="d-flex justify-content-between align-items-baseline small mb-1">
                                                    <span class="text-white"><span class="font-mono-subtle text-subtle-ink me-2">${esc(c.gl)}</span>${esc(c.label)}</span>
                                                    <span class="font-mono-subtle text-white tabular-nums">${esc(disp(c.amount))} <span class="text-subtle-ink">(${c.pct}%)</span></span>
                                                </div>
                                                <div class="lobey-progress-track">
                                                    <div class="lobey-progress-fill" style="width:${c.pct}%;"></div>
                                                </div>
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
                    subtitle: `Billed revenue, collections, and receivables by class · ${bs.classBreakdown.length} arms`,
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
                                            <td class="text-end font-mono-subtle small">${c.studentCount} <span class="${c.owingCount > 0 ? 'text-warning' : 'text-subtle-ink'}">(${c.owingCount})</span></td>
                                            <td class="text-end font-mono-subtle text-muted-ink">${esc(disp(c.billed))}</td>
                                            <td class="text-end font-mono-subtle text-success">${esc(disp(c.paid))}</td>
                                            <td class="text-end font-mono-subtle fw-semibold ${c.outstanding > 0 ? 'text-warning' : 'text-white'}">${esc(disp(c.outstanding))}</td>
                                            <td class="text-end font-mono-subtle text-white">${c.rate}%</td>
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

        body.querySelectorAll('[data-bs-mode]').forEach((btn) => {
            btn.addEventListener('click', () => {
                state.statementPeriodMode = btn.dataset.bsMode;
                state.classBsPage = 1;
                renderBalanceSheetTab(body, { classArms, students, feeStructures, entries, terms, sessions, maskFinance });
            });
        });

        body.querySelector('#bs-session-sel')?.addEventListener('change', async (e) => {
            state.academicYear = e.target.value.trim() || defaultSession;
            if (state.academicYear) {
                const fetchedTerms = await fetchTermsForSession(tenant, state.academicYear);
                const termLabels = fetchedTerms.map((t) => typeof t === 'object' ? (t.id || t.label) : t);
                if (!termLabels.includes(state.termLabel) && termLabels.length > 0) {
                    const active = fetchedTerms.find((t) => t.is_active);
                    state.termLabel = active ? (active.id || active.label) : termLabels[0];
                }
            }
            state.classBsPage = 1;
            render();
        });

        body.querySelector('#bs-term-sel')?.addEventListener('change', (e) => {
            state.termLabel = e.target.value;
            state.classBsPage = 1;
            render();
        });

        bindPaginationBar(body, {
            idPrefix: 'burs-bs-cls',
            onPageChange: (p) => { state.classBsPage = p; renderBalanceSheetTab(body, { classArms, students, feeStructures, entries, terms, sessions, maskFinance }); },
            onPageSizeChange: (sz) => { state.classBsPageSize = sz; state.classBsPage = 1; renderBalanceSheetTab(body, { classArms, students, feeStructures, entries, terms, sessions, maskFinance }); }
        });

        body.querySelector('#bs-print-btn')?.addEventListener('click', async () => {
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
                title: `Balance Sheet — ${periodLabel}`,
                maxWidth: '760px',
                branding,
                markup
            });
        });

        body.querySelector('#bs-export-csv-btn')?.addEventListener('click', () => {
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
        bindCollapsibleSections(body);
    }

    // ------------------------------------------------------------------------
    // SUB-TAB 4: ONLINE PAYSTACK SPLIT-SUBACCOUNT CHECKOUT
    // ------------------------------------------------------------------------
    function renderPaystackTab(body, { students, balances, terms, sessions }) {
        if (!paystackReady) {
            body.innerHTML = `
                <div class="surface-card p-5 text-center mx-auto" style="max-width: 520px;">
                    <h3 class="h5 fw-semibold text-white mb-2">Paystack Gateway Not Configured</h3>
                    <p class="text-muted-ink small mb-4">
                        Enable <strong>Paystack Collections &amp; Split Subaccounts</strong> in the App Store and add your school's Paystack Secret Key to collect online payments directly into your settlement account.
                    </p>
                    <button type="button" id="open-mkt-paystack" class="btn btn-primary-minimal px-4">Configure Paystack in App Store</button>
                </div>
            `;
            body.querySelector('#open-mkt-paystack')?.addEventListener('click', () => {
                if (onOpenMarketplace) onOpenMarketplace();
            });
            return;
        }

        const subaccountCode = paystackMod?.public_settings?.subaccount_code || '';

        body.innerHTML = `
            <div class="surface-card p-4 lobey-reading-width">
                <div class="d-flex justify-content-between align-items-start mb-3">
                    <div>
                        <h3 class="h6 fw-semibold text-white mb-1">Online Fee Payment (Paystack)</h3>
                        <p class="text-subtle-ink small mb-0">Uses this school's AES-256-GCM vaulted Paystack credentials on the server.</p>
                    </div>
                    ${subaccountCode ? `<span class="lobey-pill font-mono-subtle">Split: ${esc(subaccountCode)}</span>` : ''}
                </div>

                <form id="paystack-init-form">
                    <div class="mb-3">
                        <label class="lobey-label">Student</label>
                        <select name="student_id" required class="form-select lobey-input">
                            ${students.map((s) => {
                                const b = balances.get(s.id) || { debit: 0, credit: 0 };
                                const owe = Math.max(0, b.debit - b.credit);
                                return `<option value="${esc(s.id)}" ${s.id === state.selectedStudentId ? 'selected' : ''}>${esc(s.first_name)} ${esc(s.last_name)} (${esc(s.admission_no)}) — Due: ${esc(fmtMoney(owe, currency))}</option>`;
                            }).join('') || '<option value="">No students admitted</option>'}
                        </select>
                    </div>
                    <div class="mb-3">
                        <label class="lobey-label">Payer / Parent Email</label>
                        <input name="email" type="email" required value="${esc(operator.email || '')}" placeholder="parent@example.com" class="form-control lobey-input" />
                    </div>
                    <div class="row g-2 mb-3">
                        <div class="col-4">
                            <label class="lobey-label">Amount (${esc(currency)})</label>
                            <input name="amount" type="number" step="0.01" min="100" required placeholder="50000" class="form-control lobey-input font-mono-subtle tabular-nums" />
                        </div>
                        <div class="col-4">
                            <label class="lobey-label">Academic Session</label>
                            <select name="academic_year" id="paystack-session-sel" class="form-select lobey-input font-mono-subtle tabular-nums" required>
                                ${(sessions || []).map((s) => `
                                    <option value="${esc(s.id)}" ${s.id === state.academicYear ? 'selected' : ''}>
                                        ${esc(s.name)}${s.is_current ? ' (Current)' : ''}
                                    </option>
                                `).join('')}
                            </select>
                        </div>
                        <div class="col-4">
                            <label class="lobey-label">Term</label>
                            <select name="term_label" id="paystack-term-sel" class="form-select lobey-input" required ${!state.academicYear ? 'disabled' : ''}>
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
                    <div class="mb-4">
                        <label class="lobey-label">Payment Title</label>
                        <input name="title" required value="Online Tuition Settlement" class="form-control lobey-input" />
                    </div>
                    <div id="paystack-error" class="alert alert-danger py-2 small d-none"></div>
                    ${!navigator.onLine
                        ? renderOfflineGuardrail({
                            message: 'Connect to the internet to complete online payment or update gateway keys',
                            actionLabel: 'Use Offline Receipting',
                            actionId: 'paystack-switch-offline-btn'
                        })
                        : `
                            <button type="submit" id="paystack-init-btn" class="btn btn-primary-minimal w-100 py-2 d-inline-flex align-items-center justify-content-center gap-2" ${students.length === 0 ? 'disabled' : ''}>
                                ${renderIcon('lock', { size: 14 })}<span>Launch Paystack Checkout</span>
                            </button>
                        `}
                </form>
            </div>
        `;

        body.querySelector('#paystack-session-sel')?.addEventListener('change', async (e) => {
            const sId = e.target.value.trim();
            const tSel = body.querySelector('#paystack-term-sel');
            if (!tSel) return;
            if (!sId) {
                tSel.innerHTML = '<option value="">Select session first...</option>';
                tSel.disabled = true;
                return;
            }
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

        body.querySelector('#paystack-switch-offline-btn')?.addEventListener('click', () => {
            state.subtab = 'ledger';
            render();
        });

        body.querySelector('#paystack-init-form')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            if (!navigator.onLine) return;
            const errEl = body.querySelector('#paystack-error');
            const submitBtn = body.querySelector('#paystack-init-btn');
            errEl.classList.add('d-none');
            const fd = new FormData(e.target);
            const payload = {
                student_id: String(fd.get('student_id') || ''),
                email: String(fd.get('email') || ''),
                amount: Number(fd.get('amount') || 0),
                academic_year: String(fd.get('academic_year') || state.academicYear),
                term_label: String(fd.get('term_label') || state.termLabel),
                title: String(fd.get('title') || 'Online Tuition Settlement'),
                callback_url: `${window.location.origin}/bursary`
            };

            setButtonLoading(submitBtn, true, 'Connecting...');
            try {
                const res = await fetch('/api/v1/bursary/paystack/initialize', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload)
                });
                const data = await res.json();
                if (!res.ok || !data.authorization_url) {
                    errEl.textContent = data.error || 'Could not initialize Paystack checkout.';
                    errEl.classList.remove('d-none');
                    setButtonLoading(submitBtn, false);
                    return;
                }
                window.location.href = data.authorization_url;
            } catch {
                errEl.textContent = 'Could not reach payment server. Check your internet connection.';
                errEl.classList.remove('d-none');
                setButtonLoading(submitBtn, false);
            }
        });
    }

    await render();
}
