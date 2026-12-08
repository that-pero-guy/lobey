/**
 * ============================================================================
 * LOBEY OS - STUDENT FINANCIAL STATEMENT & WATERFALL ALLOCATION ENGINE
 * Deterministic payment waterfall algorithm (FIFO Arrears-First & GL Priority)
 * + Chronological Running-Balance Statement of Account (SOA)
 * + Interactive Slide-Over Inspector, CSV Export & Official A4 Print Sheet.
 * ============================================================================
 */
import { db } from '../db.js';
import { escapeHtml, formatCurrency } from './components.js';
import { renderIcon } from './icons.js';
import { openSlideOver } from './overlays.js';
import { paginateArray, renderPaginationBar, bindPaginationBar } from './pagination.js';
import {
    normalizeDocumentBranding,
    buildSharedDocumentCss,
    buildStudentStatementSheetMarkup
} from './document-templates.js';
import { toast } from './notifications.js';

const CATEGORY_PRIORITY = {
    arrears: 1,
    tuition: 2,
    levy: 3,
    exam: 4,
    ict_lab: 5,
    boarding: 6,
    transport: 7,
    uniform_books: 8,
    other: 9
};

const CATEGORY_GL = {
    tuition: '4010-TUI',
    levy: '4020-DEV',
    exam: '4030-EXM',
    ict_lab: '4040-LAB',
    boarding: '4050-BRD',
    transport: '4060-TRN',
    uniform_books: '4070-BKS',
    other: '4090-OTH'
};

function parseYearRank(yearStr = '') {
    const m = String(yearStr).match(/(\d{4})/);
    return m ? Number(m[1]) : 9999;
}

function parseTermRank(termLabel = '', terms = []) {
    const idx = terms.indexOf(termLabel);
    if (idx >= 0) return idx;
    const low = String(termLabel).toLowerCase();
    if (low.includes('first') || low.includes('1st') || low.includes('term 1')) return 0;
    if (low.includes('second') || low.includes('2nd') || low.includes('term 2')) return 1;
    if (low.includes('third') || low.includes('3rd') || low.includes('term 3')) return 2;
    return 9;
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
 * Pure Payment Waterfall Allocation Engine
 *
 * Modes:
 * - 'fifo'     : Standard GAAP/School FIFO - Oldest session/term & earliest due date first,
 *                then mandatory before optional, then GL priority (Tuition -> Levy -> Exam -> ...).
 * - 'priority' : GL Priority First - Settles highest-priority mandatory obligations (Tuition, Levy, Exam)
 *                across terms first, breaking ties chronologically.
 */
export function computeStudentWaterfallStatement({
    student,
    entries = [],
    feeStructures = [],
    terms = ['First Term', 'Second Term', 'Third Term'],
    mode = 'fifo'
}) {
    const stuEntries = (entries || [])
        .filter((e) => e.student_id === student?.id)
        .map((e) => ({
            ...e,
            amount: Number(e.amount) || 0,
            created_at_ms: Number(e.created_at_ms) || Number(e.updated_at) || Date.now()
        }));

    const fsById = new Map((feeStructures || []).map((f) => [f.id, f]));
    const nowMs = Date.now();

    // 1. Chronological Statement of Account (oldest -> newest with running balance)
    const chronoEntries = [...stuEntries].sort((a, b) => a.created_at_ms - b.created_at_ms);
    let runningBalance = 0;
    let totalDebits = 0;
    let totalCredits = 0;
    let totalCashCredits = 0;
    let totalWaivers = 0;

    const journal = chronoEntries.map((e) => {
        const isDebit = e.entry_type === 'debit';
        const debit = isDebit ? e.amount : 0;
        const credit = isDebit ? 0 : e.amount;
        runningBalance = Math.round((runningBalance + debit - credit) * 100) / 100;
        if (isDebit) {
            totalDebits += e.amount;
        } else {
            totalCredits += e.amount;
            if (e.payment_channel === 'waiver') totalWaivers += e.amount;
            else totalCashCredits += e.amount;
        }
        return {
            id: e.id,
            entryType: e.entry_type,
            dateMs: e.created_at_ms,
            dateLabel: new Date(e.created_at_ms).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }),
            ref: e.receipt_no || e.invoice_no || (isDebit ? `INV-${String(e.id).slice(0, 6).toUpperCase()}` : `PMT-${String(e.id).slice(0, 6).toUpperCase()}`),
            academicYear: e.academic_year || '',
            termLabel: e.term_label || '',
            title: e.title || (isDebit ? 'Fee Charge' : 'Payment'),
            channel: e.payment_channel || (isDebit ? 'invoice' : 'cash'),
            debit,
            credit,
            runningBalance
        };
    });

    // 2. Build Ordered Debit Queue (Obligations)
    const rawDebits = chronoEntries
        .filter((e) => e.entry_type === 'debit')
        .map((d) => {
            const linked = d.external_reference ? fsById.get(d.external_reference) : null;
            const category = d.fee_category || linked?.category || 'tuition';
            const feeCode = linked?.fee_code || CATEGORY_GL[category] || '4010-TUI';
            const isMandatory = linked ? Number(linked.is_mandatory ?? 1) === 1 : true;
            const dueDate = d.due_date || linked?.due_date || null;
            const rawDueMs = dueDate
                ? new Date(String(dueDate).includes('T') ? dueDate : `${dueDate}T23:59:59`).getTime()
                : NaN;
            const dueMs = Number.isFinite(rawDueMs) ? rawDueMs : d.created_at_ms;
            return {
                id: d.id,
                title: d.title || 'Fee Charge',
                academicYear: d.academic_year || '',
                termLabel: d.term_label || '',
                yearRank: parseYearRank(d.academic_year),
                termRank: parseTermRank(d.term_label, terms),
                category,
                categoryPriority: CATEGORY_PRIORITY[category] || 9,
                feeCode,
                isMandatory,
                dueDate,
                dueMs,
                createdAtMs: d.created_at_ms,
                invoiceNo: d.invoice_no || `INV-${String(d.id).slice(0, 6).toUpperCase()}`,
                originalAmount: d.amount
            };
        });

    rawDebits.sort((a, b) => {
        if (mode === 'priority') {
            // Mandatory -> GL Category Priority -> Year -> Term -> Due Date
            if (a.isMandatory !== b.isMandatory) return a.isMandatory ? -1 : 1;
            if (a.categoryPriority !== b.categoryPriority) return a.categoryPriority - b.categoryPriority;
            if (a.yearRank !== b.yearRank) return a.yearRank - b.yearRank;
            if (a.termRank !== b.termRank) return a.termRank - b.termRank;
            return a.dueMs - b.dueMs;
        }
        // Default FIFO: Oldest Year -> Oldest Term -> Mandatory -> GL Priority -> Earliest Due Date -> Created
        if (a.yearRank !== b.yearRank) return a.yearRank - b.yearRank;
        if (a.termRank !== b.termRank) return a.termRank - b.termRank;
        if (a.isMandatory !== b.isMandatory) return a.isMandatory ? -1 : 1;
        if (a.categoryPriority !== b.categoryPriority) return a.categoryPriority - b.categoryPriority;
        if (a.dueMs !== b.dueMs) return a.dueMs - b.dueMs;
        return a.createdAtMs - b.createdAtMs;
    });

    // 3. Build Credit Tranches Pool (Chronological Payments & Waivers)
    const creditPool = chronoEntries
        .filter((e) => e.entry_type === 'credit')
        .map((c) => ({
            id: c.id,
            ref: c.receipt_no || `PMT-${String(c.id).slice(0, 6).toUpperCase()}`,
            channel: c.payment_channel || 'cash',
            dateLabel: new Date(c.created_at_ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }),
            originalAmount: c.amount,
            available: c.amount
        }));

    // 4. Execute Waterfall Pour Algorithm
    let poolCursor = 0;
    let totalAllocated = 0;

    const waterfallItems = rawDebits.map((ob, idx) => {
        let need = ob.originalAmount;
        let allocated = 0;
        const allocations = [];

        while (need > 0.005 && poolCursor < creditPool.length) {
            const tranche = creditPool[poolCursor];
            if (tranche.available <= 0.005) {
                poolCursor++;
                continue;
            }
            const take = Math.min(need, tranche.available);
            const roundedTake = Math.round(take * 100) / 100;
            need = Math.round((need - roundedTake) * 100) / 100;
            tranche.available = Math.round((tranche.available - roundedTake) * 100) / 100;
            allocated = Math.round((allocated + roundedTake) * 100) / 100;
            totalAllocated = Math.round((totalAllocated + roundedTake) * 100) / 100;

            allocations.push({
                creditId: tranche.id,
                ref: tranche.ref,
                channel: tranche.channel,
                dateLabel: tranche.dateLabel,
                amount: roundedTake
            });

            if (tranche.available <= 0.005) {
                poolCursor++;
            }
        }

        const remaining = Math.max(0, Math.round((ob.originalAmount - allocated) * 100) / 100);
        const pct = ob.originalAmount > 0 ? Math.min(100, Math.round((allocated / ob.originalAmount) * 100)) : 100;
        const isOverdue = remaining > 0.005 && ob.dueDate && ob.dueMs < nowMs;
        const status = remaining <= 0.005
            ? 'paid'
            : (allocated > 0.005 ? 'partial' : (isOverdue ? 'overdue' : 'unpaid'));
        const statusLabel = status === 'paid'
            ? 'PAID'
            : (status === 'partial' ? (isOverdue ? 'PARTIAL \u00b7 OVERDUE' : 'PARTIAL') : (isOverdue ? 'OVERDUE' : 'UNPAID'));

        return {
            ...ob,
            step: idx + 1,
            allocatedAmount: allocated,
            remainingAmount: remaining,
            pct,
            isOverdue,
            status,
            statusLabel,
            allocations
        };
    });

    // Any residual credit cascades to Unapplied Prepayment Credit
    const unappliedTranches = creditPool
        .filter((t) => t.available > 0.005)
        .map((t) => ({ ref: t.ref, channel: t.channel, dateLabel: t.dateLabel, amount: t.available }));
    const unappliedCredit = Math.round(unappliedTranches.reduce((s, t) => s + t.amount, 0) * 100) / 100;
    const netBalance = Math.round((totalDebits - totalCredits) * 100) / 100;
    const settlementPct = totalDebits > 0
        ? Math.min(100, Math.round((totalAllocated / totalDebits) * 100))
        : (totalCredits > 0 ? 100 : 0);

    return {
        mode,
        modeLabel: mode === 'priority' ? 'GL Priority Waterfall (Tuition & Mandatory First)' : 'FIFO Waterfall (Oldest Arrears First)',
        summary: {
            totalDebits,
            totalCredits,
            totalCashCredits,
            totalWaivers,
            totalAllocated,
            totalRemaining: Math.max(0, netBalance),
            unappliedCredit,
            netBalance,
            settlementPct,
            obligationsCount: waterfallItems.length,
            paidCount: waterfallItems.filter((i) => i.status === 'paid').length,
            partialCount: waterfallItems.filter((i) => i.status === 'partial').length,
            unpaidCount: waterfallItems.filter((i) => i.status === 'unpaid' || i.status === 'overdue').length
        },
        waterfallItems,
        unappliedTranches,
        journal
    };
}

function openPrintableStudentStatement({ tenant, branding, student, className, currency, statement }) {
    const win = window.open('', '_blank', 'width=840,height=920');
    if (!win) {
        toast.warning('Popup blocked', 'Allow browser popups to print the official financial statement.');
        return;
    }
    const normBrand = normalizeDocumentBranding(branding);
    const accent = normBrand.accent_color || '#111827';
    const sheetCss = buildSharedDocumentCss(normBrand, { maxWidth: '780px' });
    const asOfDate = new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
    const markup = buildStudentStatementSheetMarkup({
        schoolName: tenant.school_name,
        branding: normBrand,
        student,
        className,
        currency,
        asOfDate,
        statement
    });

    win.document.write(`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<title>Financial Statement \u2014 ${escapeHtml(student.first_name)} ${escapeHtml(student.last_name)}</title>
<style>
    @page { size: A4 portrait; margin: 12mm; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; color: #111; margin: 0; padding: 24px; background: #f4f4f5; }
    .actions { max-width: 780px; margin: 16px auto 0; text-align: center; }
    .actions button { padding: 8px 20px; border: 1px solid ${escapeHtml(accent)}; background: ${escapeHtml(accent)}; color: #fff; border-radius: 6px; cursor: pointer; font-size: 13px; font-weight: 600; }
    ${sheetCss}
    @media print { .actions { display: none; } body { padding: 0; background: #fff; } .doc-sheet { border: none; max-width: 100%; } }
</style>
</head>
<body>
    ${markup}
    <div class="actions">
        <button type="button" id="lobey-stmt-print-btn">Print Official Financial Statement</button>
    </div>
</body>
</html>`);
    win.document.close();
    win.document.getElementById('lobey-stmt-print-btn')?.addEventListener('click', () => win.print());
}

/**
 * Interactive Student Financial Statement Slide-Over Drawer (Waterfall + Running SOA)
 */
export async function openStudentFinancialStatementDrawer({
    tenant,
    student,
    className = '\u2014',
    entries = null,
    feeStructures = null,
    currency = 'NGN',
    maskFinance = false,
    onRecordPayment = null,
    onPrintInvoice = null
}) {
    if (!student) return;

    // Fetch lazily from IndexedDB (single-tenant Bursary stores: zero tenant_id scoping)
    const [resolvedEntries, resolvedStructs] = await Promise.all([
        entries ? Promise.resolve(entries) : db.bursary_ledger_entries.toArray(),
        feeStructures ? Promise.resolve(feeStructures) : db.fee_structures.toArray()
    ]);

    const cleanStructs = resolvedStructs.filter((f) => !f.is_deleted);
    const terms = tenant.curriculum?.calendar?.labels || ['First Term', 'Second Term', 'Third Term'];
    let waterfallMode = 'fifo'; // 'fifo' | 'priority'
    let activePanel = 'waterfall'; // 'waterfall' | 'journal'
    let journalPage = 1;
    let journalPageSize = 10;
    let currentStatement = null;

    const disp = (v) => (maskFinance ? '\u2022\u2022\u2022\u2022\u2022\u2022' : formatCurrency(v, currency));

    openSlideOver({
        title: `${student.first_name} ${student.last_name}`,
        subtitle: `${student.admission_no || 'Student'} \u00b7 ${className} \u00b7 Financial Statement`,
        kicker: 'BURSARY WATERFALL STATEMENT',
        icon: 'file-invoice',
        badge: 'Waterfall SOA',
        size: 'lg',
        expandable: true,
        menuItems: [
            {
                label: 'Export Statement CSV',
                icon: 'download',
                onSelect: () => {
                    const rows = (currentStatement?.waterfallItems || []).map((w) => [
                        w.step, w.academicYear, w.termLabel, w.feeCode, w.title, w.dueDate || '',
                        w.originalAmount.toFixed(2), w.allocatedAmount.toFixed(2), w.remainingAmount.toFixed(2),
                        w.statusLabel, w.allocations.map((a) => `${a.ref}:${a.amount.toFixed(2)}`).join(' | ')
                    ]);
                    downloadCsv(
                        `statement-${String(student.admission_no || String(student.id || 'stu').slice(0, 6)).toLowerCase()}.csv`,
                        ['Step', 'Session', 'Term', 'GL Code', 'Fee Item', 'Due Date', 'Billed', 'Waterfall Allocated', 'Remaining', 'Status', 'Funded By'],
                        rows
                    );
                    toast.success('Statement exported', `Downloaded waterfall statement for ${student.first_name} ${student.last_name}.`);
                }
            },
            {
                label: 'Print Official Statement',
                icon: 'printer',
                onSelect: async () => {
                    const cachedTenantRec = await db.tenants.get(tenant.id);
                    openPrintableStudentStatement({
                        tenant,
                        branding: cachedTenantRec?.document_branding || tenant.document_branding || {},
                        student,
                        className,
                        currency,
                        statement: currentStatement
                    });
                }
            },
            {
                label: 'Copy Admission No.',
                icon: 'copy',
                onSelect: () => {
                    const adm = String(student.admission_no || '').trim();
                    if (!adm) {
                        toast.warning('Unavailable', 'No admission number is assigned to this student.');
                        return;
                    }
                    navigator.clipboard?.writeText(adm);
                    toast.success('Copied', `Admission no ${adm} copied to clipboard.`);
                }
            },
            ...(onPrintInvoice ? [{
                label: 'Print Term Invoice',
                icon: 'file-invoice',
                onSelect: () => onPrintInvoice(student)
            }] : []),
            ...(onRecordPayment ? [{
                label: 'Record Payment',
                icon: 'plus',
                onSelect: (api) => {
                    api?.close?.();
                    onRecordPayment(student.id);
                }
            }] : [])
        ],
        bodyHtml: `<div id="stu-fs-host"></div>`,
        footerHtml: `
            <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 w-100">
                <div class="d-flex gap-2 flex-wrap">
                    <button type="button" id="stu-fs-csv-btn" class="btn btn-ghost-minimal btn-sm px-3 d-inline-flex align-items-center gap-1">
                        ${renderIcon('download', { size: 13 })}<span>Export CSV</span>
                    </button>
                    ${onPrintInvoice ? `
                        <button type="button" id="stu-fs-inv-btn" class="btn btn-ghost-minimal btn-sm px-3 d-inline-flex align-items-center gap-1">
                            ${renderIcon('file-invoice', { size: 13 })}<span>Term Invoice</span>
                        </button>
                    ` : ''}
                    ${onRecordPayment ? `
                        <button type="button" id="stu-fs-pay-btn" class="btn btn-ghost-minimal btn-sm px-3 d-inline-flex align-items-center gap-1">
                            ${renderIcon('plus', { size: 13 })}<span>Record Payment</span>
                        </button>
                    ` : ''}
                </div>
                <button type="button" id="stu-fs-print-btn" class="btn btn-primary-minimal btn-sm px-3 d-inline-flex align-items-center gap-1">
                    ${renderIcon('printer', { size: 14 })}<span>Print Statement</span>
                </button>
            </div>
        `,
        onMount: ({ el, bodyEl, close }) => {
            const host = bodyEl.querySelector('#stu-fs-host');

            function drawStatement() {
                currentStatement = computeStudentWaterfallStatement({
                    student,
                    entries: resolvedEntries,
                    feeStructures: cleanStructs,
                    terms,
                    mode: waterfallMode
                });
                const { summary, waterfallItems, unappliedTranches, journal } = currentStatement;
                const jPaged = paginateArray(journal, journalPage, journalPageSize);
                journalPage = jPaged.page;

                host.innerHTML = `
                    <!-- Financial Statement KPI Summary -->
                    <div class="row g-2 mb-3">
                        <div class="col-6 col-sm-3">
                            <div class="surface-inset p-2 px-3">
                                <div class="text-subtle-ink" style="font-size:0.7rem;">Total Billed (Dr)</div>
                                <div class="fw-semibold text-white font-mono-subtle small tabular-nums">${escapeHtml(disp(summary.totalDebits))}</div>
                            </div>
                        </div>
                        <div class="col-6 col-sm-3">
                            <div class="surface-inset p-2 px-3">
                                <div class="text-subtle-ink" style="font-size:0.7rem;">Total Credited (Cr)</div>
                                <div class="fw-semibold text-success font-mono-subtle small tabular-nums">${escapeHtml(disp(summary.totalCredits))}</div>
                            </div>
                        </div>
                        <div class="col-6 col-sm-3">
                            <div class="surface-inset p-2 px-3">
                                <div class="text-subtle-ink" style="font-size:0.7rem;">${summary.netBalance < -0.01 ? 'Credit Balance' : 'Balance Due'}</div>
                                <div class="fw-semibold ${summary.netBalance > 0.01 ? 'text-warning' : 'text-white'} font-mono-subtle small tabular-nums">${escapeHtml(disp(Math.abs(summary.netBalance)))}</div>
                            </div>
                        </div>
                        <div class="col-6 col-sm-3">
                            <div class="surface-inset p-2 px-3">
                                <div class="text-subtle-ink" style="font-size:0.7rem;">Waterfall Settled</div>
                                <div class="fw-semibold text-white font-mono-subtle small tabular-nums">${summary.settlementPct}% <span class="text-subtle-ink">(${summary.paidCount}/${summary.obligationsCount})</span></div>
                            </div>
                        </div>
                    </div>

                    <!-- Overall Settlement Progress -->
                    <div class="mb-3">
                        <div class="lobey-progress-track">
                            <div class="lobey-progress-fill ${summary.settlementPct >= 100 ? 'is-success' : ''}" style="width:${summary.settlementPct}%;"></div>
                        </div>
                    </div>

                    <!-- View & Waterfall Mode Switcher -->
                    <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
                        <div class="lobey-subtabs" role="tablist">
                            <button type="button" class="lobey-subtab ${activePanel === 'waterfall' ? 'active' : ''}" role="tab" aria-selected="${activePanel === 'waterfall'}" data-fs-panel="waterfall">
                                ${renderIcon('layers', { size: 13 })} Waterfall Allocation (${waterfallItems.length})
                            </button>
                            <button type="button" class="lobey-subtab ${activePanel === 'journal' ? 'active' : ''}" role="tab" aria-selected="${activePanel === 'journal'}" data-fs-panel="journal">
                                ${renderIcon('file-text', { size: 13 })} Running Ledger (${journal.length})
                            </button>
                        </div>

                        ${activePanel === 'waterfall' ? `
                            <select id="stu-wf-mode" class="form-select form-select-sm lobey-input" style="width:auto;" aria-label="Waterfall allocation priority">
                                <option value="fifo" ${waterfallMode === 'fifo' ? 'selected' : ''}>FIFO (Oldest Arrears First)</option>
                                <option value="priority" ${waterfallMode === 'priority' ? 'selected' : ''}>GL Priority (Tuition First)</option>
                            </select>
                        ` : ''}
                    </div>

                    ${activePanel === 'waterfall' ? `
                        <!-- Payment Waterfall Visual Steps -->
                        <div class="lobey-waterfall-stack">
                            ${waterfallItems.map((item) => {
                                const pillCls = item.status === 'paid'
                                    ? 'text-success'
                                    : (item.status === 'partial' ? 'text-white' : 'text-warning');
                                const fillCls = item.status === 'paid' ? 'is-success' : (item.isOverdue ? 'is-warning' : '');
                                return `
                                    <div class="lobey-wf-step">
                                        <div class="lobey-wf-index font-mono-subtle">${item.step}</div>
                                        <div class="lobey-wf-card flex-grow-1 min-w-0">
                                            <div class="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-1">
                                                <div class="min-w-0">
                                                    <div class="d-flex align-items-center gap-2 flex-wrap">
                                                        <span class="fw-semibold text-white small">${escapeHtml(item.title)}</span>
                                                        <span class="font-mono-subtle text-subtle-ink" style="font-size:0.7rem;">${escapeHtml(item.feeCode)}</span>
                                                        ${!item.isMandatory ? '<span class="lobey-pill text-subtle-ink" style="font-size:0.64rem;">Optional</span>' : ''}
                                                    </div>
                                                    <div class="text-subtle-ink" style="font-size:0.72rem;">
                                                        ${escapeHtml([item.academicYear, item.termLabel, item.dueDate ? `Due ${item.dueDate}` : ''].filter(Boolean).join(' \u00b7 '))}
                                                    </div>
                                                </div>
                                                <span class="lobey-pill font-mono-subtle ${pillCls}" style="font-size:0.68rem;">${escapeHtml(item.statusLabel)}</span>
                                            </div>

                                            <div class="lobey-progress-track my-2">
                                                <div class="lobey-progress-fill ${fillCls}" style="width:${item.pct}%;"></div>
                                            </div>

                                            <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 small">
                                                <div class="d-flex gap-3 flex-wrap font-mono-subtle" style="font-size:0.74rem;">
                                                    <span class="text-muted-ink">Billed: <strong class="text-white">${escapeHtml(disp(item.originalAmount))}</strong></span>
                                                    <span class="text-muted-ink">Paid: <strong class="text-success">${escapeHtml(disp(item.allocatedAmount))}</strong></span>
                                                    <span class="text-muted-ink">Rem: <strong class="${item.remainingAmount > 0.01 ? 'text-warning' : 'text-white'}">${escapeHtml(disp(item.remainingAmount))}</strong></span>
                                                </div>
                                                <span class="font-mono-subtle text-subtle-ink" style="font-size:0.72rem;">${item.pct}%</span>
                                            </div>

                                            ${item.allocations.length > 0 ? `
                                                <div class="d-flex flex-wrap gap-1 mt-2 pt-2 border-top border-secondary border-opacity-10">
                                                    ${item.allocations.map((a) => `
                                                        <span class="lobey-pill font-mono-subtle text-muted-ink" style="font-size:0.68rem;">
                                                            ${escapeHtml(a.ref)} \u00b7 ${escapeHtml(disp(a.amount))}
                                                        </span>
                                                    `).join('')}
                                                </div>
                                            ` : ''}
                                        </div>
                                    </div>
                                `;
                            }).join('') || `
                                <div class="surface-inset p-4 text-center small text-muted-ink">
                                    No fee obligations billed to this student yet. Generate term invoices in <strong>Term Fee Config</strong>.
                                </div>
                            `}

                            ${summary.unappliedCredit > 0.01 ? `
                                <div class="lobey-wf-step">
                                    <div class="lobey-wf-index font-mono-subtle text-success">+</div>
                                    <div class="lobey-wf-card flex-grow-1 border-success border-opacity-25">
                                        <div class="d-flex justify-content-between align-items-center gap-2 mb-1">
                                            <span class="fw-semibold text-white small">Unapplied Credit / Prepayment Carried Forward</span>
                                            <span class="font-mono-subtle text-success fw-semibold small">${escapeHtml(disp(summary.unappliedCredit))}</span>
                                        </div>
                                        <div class="text-subtle-ink" style="font-size:0.72rem;">
                                            Automatically absorbs the next term's obligations in the waterfall.
                                        </div>
                                        ${unappliedTranches.length > 0 ? `
                                            <div class="d-flex flex-wrap gap-1 mt-2">
                                                ${unappliedTranches.map((t) => `<span class="lobey-pill font-mono-subtle text-success" style="font-size:0.68rem;">${escapeHtml(t.ref)} \u00b7 ${escapeHtml(disp(t.amount))}</span>`).join('')}
                                            </div>
                                        ` : ''}
                                    </div>
                                </div>
                            ` : ''}
                        </div>
                    ` : `
                        <!-- Chronological Statement of Account (Running Balance, Paginated) -->
                        <div class="table-responsive">
                            <table class="table lobey-table align-middle mb-0">
                                <thead>
                                    <tr>
                                        <th>Date / Ref</th>
                                        <th>Description</th>
                                        <th class="text-end">Debit (Dr)</th>
                                        <th class="text-end">Credit (Cr)</th>
                                        <th class="text-end">Balance</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    ${jPaged.items.map((row) => `
                                        <tr>
                                            <td class="small text-nowrap">
                                                <div class="text-white font-mono-subtle" style="font-size:0.74rem;">${escapeHtml(row.dateLabel)}</div>
                                                <div class="text-subtle-ink font-mono-subtle" style="font-size:0.7rem;">${escapeHtml(row.ref)}</div>
                                            </td>
                                            <td class="small">
                                                <div class="text-white">${escapeHtml(row.title)}</div>
                                                <div class="text-subtle-ink" style="font-size:0.72rem;">${escapeHtml([row.academicYear, row.termLabel].filter(Boolean).join(' \u00b7 '))}</div>
                                            </td>
                                            <td class="text-end font-mono-subtle small text-warning">${row.debit > 0 ? escapeHtml(disp(row.debit)) : '\u2014'}</td>
                                            <td class="text-end font-mono-subtle small text-success">${row.credit > 0 ? escapeHtml(disp(row.credit)) : '\u2014'}</td>
                                            <td class="text-end font-mono-subtle small fw-semibold ${row.runningBalance > 0.01 ? 'text-warning' : 'text-white'}">${escapeHtml(disp(row.runningBalance))}</td>
                                        </tr>
                                    `).join('') || '<tr><td colspan="5" class="text-center small text-muted-ink py-4">No ledger entries recorded.</td></tr>'}
                                </tbody>
                            </table>
                        </div>
                        ${renderPaginationBar({
                            ...jPaged,
                            pageSizeOptions: [10, 20, 50],
                            idPrefix: 'stu-fs-j',
                            itemLabel: 'transactions'
                        })}
                    `}
                `;

                host.querySelectorAll('[data-fs-panel]').forEach((btn) => {
                    btn.addEventListener('click', () => {
                        activePanel = btn.dataset.fsPanel;
                        drawStatement();
                    });
                });

                host.querySelector('#stu-wf-mode')?.addEventListener('change', (e) => {
                    waterfallMode = e.target.value;
                    drawStatement();
                });

                bindPaginationBar(host, {
                    idPrefix: 'stu-fs-j',
                    onPageChange: (p) => { journalPage = p; drawStatement(); },
                    onPageSizeChange: (sz) => { journalPageSize = sz; journalPage = 1; drawStatement(); }
                });
            }

            drawStatement();

            el.querySelector('#stu-fs-print-btn')?.addEventListener('click', async () => {
                const cachedTenantRec = await db.tenants.get(tenant.id);
                openPrintableStudentStatement({
                    tenant,
                    branding: cachedTenantRec?.document_branding || tenant.document_branding || {},
                    student,
                    className,
                    currency,
                    statement: currentStatement
                });
            });

            el.querySelector('#stu-fs-csv-btn')?.addEventListener('click', () => {
                const rows = (currentStatement?.waterfallItems || []).map((w) => [
                    w.step, w.academicYear, w.termLabel, w.feeCode, w.title, w.dueDate || '',
                    w.originalAmount.toFixed(2), w.allocatedAmount.toFixed(2), w.remainingAmount.toFixed(2),
                    w.statusLabel, w.allocations.map((a) => `${a.ref}:${a.amount.toFixed(2)}`).join(' | ')
                ]);
                downloadCsv(
                    `statement-${String(student.admission_no || String(student.id || 'stu').slice(0, 6)).toLowerCase()}.csv`,
                    ['Step', 'Session', 'Term', 'GL Code', 'Fee Item', 'Due Date', 'Billed', 'Waterfall Allocated', 'Remaining', 'Status', 'Funded By'],
                    rows
                );
                toast.success('Statement exported', `Downloaded waterfall statement for ${student.first_name} ${student.last_name}.`);
            });

            el.querySelector('#stu-fs-inv-btn')?.addEventListener('click', () => {
                onPrintInvoice?.(student);
            });

            el.querySelector('#stu-fs-pay-btn')?.addEventListener('click', () => {
                close();
                onRecordPayment?.(student.id);
            });
        }
    });
}
