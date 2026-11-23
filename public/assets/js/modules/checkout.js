import { db, getMeta } from '../db.js';
import { enqueueMutation } from '../sync.js';
import { WizardEngine } from '../ui/wizard-engine.js';
import {
    escapeHtml,
    formatCurrency,
    renderEmptyState,
    setFieldError,
    clearFieldError,
    setButtonLoading,
    renderOfflineGuardrail
} from '../ui/components.js';
import { renderPaymentVerificationSkeleton } from '../ui/skeletons.js';
import {
    normalizeDocumentBranding,
    buildSharedDocumentCss,
    buildReceiptSheetMarkup
} from '../ui/document-templates.js';
import { toast, renderActionBanner, bindActionBanners, confirmDialog } from '../ui/notifications.js';

const CHANNEL_LABELS = {
    paystack: 'Paystack Online Checkout',
    mono: 'Mono Direct Debit Mandate',
    bank_transfer: 'Bank Transfer (Offline Bursary)',
    pos: 'POS Terminal (Offline Bursary)',
    cash: 'Cash (Offline Bursary)',
    waiver: 'Scholarship / Fee Waiver'
};

function generateOfflineReceiptNo(prefix = 'RCT') {
    const now = new Date();
    const ymd = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
    const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
    return `${prefix}-${ymd}-${rand}`;
}

function getModuleConfig(tenant, slug) {
    const cat = (tenant.marketplace_catalog || []).find((m) => m.slug === slug);
    if (cat) return cat;
    const mod = (tenant.modules || []).find((m) => m.module_slug === slug);
    if (!mod) return null;
    let pub = mod.public_settings;
    if (typeof pub === 'string') {
        try { pub = JSON.parse(pub); } catch { pub = {}; }
    }
    return { slug, is_installed: true, has_secrets: 1, public_settings: pub || {} };
}

/**
 * Render an Official Monochrome Receipt Sheet (print-ready via window.print())
 */
export function renderOfficialReceiptHtml({ tenant, receipt, studentName, currency, isOfflineQueued }) {
    const branding = normalizeDocumentBranding(tenant.document_branding || {});
    const isThermal = branding.receipt_config.style === 'thermal';
    const sheetCss = buildSharedDocumentCss(branding, { maxWidth: '100%', isThermal });
    const sheetMarkup = buildReceiptSheetMarkup({
        schoolName: tenant.school_name || 'School',
        branding,
        studentName: studentName || 'Registered Student',
        entry: receipt,
        currency,
        balanceAfter: 0,
        isOfflineQueued
    });

    return `
        <div class="lobey-receipt-sheet">
            <style>${sheetCss}</style>
            ${sheetMarkup}

            <div class="d-flex flex-wrap gap-2 mt-4 pt-3 border-top border-secondary border-opacity-10 no-print">
                <button type="button" id="receipt-print-btn" class="btn btn-primary-minimal px-4 py-2">
                    <i class="fa-solid fa-print me-2" aria-hidden="true"></i>Print Official Receipt
                </button>
                <button type="button" id="receipt-new-payment-btn" class="btn btn-ghost-minimal px-4 py-2">
                    Record Another Payment
                </button>
            </div>
        </div>
    `;
}

/**
 * ============================================================================
 * Unified Fee & Subscription Checkout Flow (/checkout & /bursary)
 * ============================================================================
 */
export async function mountCheckoutView({ mountEl, tenant, operator, navigateTo }) {
    const students = (await db.students.where('tenant_id').equals(tenant.id).toArray()).filter((s) => !s.is_deleted);
    const feeStructures = (await db.fee_structures.where('tenant_id').equals(tenant.id).toArray()).filter((f) => !f.is_deleted);
    const ledgerEntries = await db.bursary_ledger_entries.where('tenant_id').equals(tenant.id).toArray();

    const savedCurrency = (await getMeta(`bursary_currency_${tenant.id}`, null))
        || getModuleConfig(tenant, 'bursary_ledger')?.public_settings?.currency
        || 'NGN';
    const receiptPrefix = getModuleConfig(tenant, 'bursary_ledger')?.public_settings?.receipt_prefix || 'RCT';
    const paystackCfg = getModuleConfig(tenant, 'paystack_gateway');
    const monoCfg = getModuleConfig(tenant, 'mono_direct_debit');
    const paystackConfigured = Boolean(paystackCfg?.is_installed && paystackCfg?.has_secrets);
    const monoConfigured = Boolean(monoCfg?.is_installed && monoCfg?.has_secrets);
    const terms = tenant.curriculum?.calendar?.labels || ['First Term', 'Second Term', 'Third Term'];

    const urlParams = new URLSearchParams(window.location.search);
    const callbackRef = urlParams.get('reference') || urlParams.get('trxref') || '';

    mountEl.innerHTML = `
        <div class="lobey-wizard-container">
            <div class="d-flex justify-content-between align-items-end flex-wrap gap-3 mb-4 no-print">
                <div>
                    <p class="text-subtle-ink small mb-1">Bursary & Collections</p>
                    <h1 class="font-editorial display-6 text-white mb-0">Fee Checkout & Receipting</h1>
                </div>
                <a href="/" data-spa-link class="btn btn-ghost-minimal btn-sm px-3">
                    <i class="fa-solid fa-arrow-left me-1" aria-hidden="true"></i>Workspace
                </a>
            </div>

            ${!paystackConfigured ? renderActionBanner({
                variant: 'warning',
                title: 'Online payment gateway not configured',
                message: 'You can still mint offline bursary receipts immediately. Connect Paystack or Mono in Integrations to accept online card and direct debit payments.',
                actionLabel: 'Open Integrations',
                actionHref: '/marketplace',
                persistDismissKey: `unconfigured_psk_${tenant.id}`
            }) : ''}

            <div id="checkout-wizard-mount"></div>

            <!-- Recent Immutable Ledger Receipts -->
            <section class="mt-5 no-print" aria-label="Recent receipts">
                <div class="d-flex justify-content-between align-items-center mb-3">
                    <h2 class="h6 fw-semibold text-white mb-0">Recent Bursary Ledger Entries</h2>
                    <span class="small text-subtle-ink">${ledgerEntries.length} recorded</span>
                </div>
                <div id="checkout-ledger-slot"></div>
            </section>
        </div>
    `;

    bindActionBanners(mountEl);
    mountEl.querySelectorAll('[data-spa-link]').forEach((a) => {
        a.addEventListener('click', (e) => {
            e.preventDefault();
            navigateTo(a.getAttribute('href'));
        });
    });

    const wizardMount = mountEl.querySelector('#checkout-wizard-mount');
    const ledgerSlot = mountEl.querySelector('#checkout-ledger-slot');

    async function renderLedgerTable() {
        const entries = (await db.bursary_ledger_entries.where('tenant_id').equals(tenant.id).toArray())
            .sort((a, b) => (Number(b.created_at_ms) || 0) - (Number(a.created_at_ms) || 0));
        const allStudents = await db.students.where('tenant_id').equals(tenant.id).toArray();
        const studentMap = new Map(allStudents.map((s) => [s.id, `${s.first_name} ${s.last_name}`]));

        if (entries.length === 0) {
            ledgerSlot.innerHTML = renderEmptyState({
                icon: 'fa-solid fa-receipt',
                title: 'No fee receipts minted yet',
                description: 'Complete a checkout above to issue an online Paystack receipt or an instant offline bursary receipt.',
                ctaLabel: students.length === 0 ? 'Add First Student' : '',
                ctaHref: students.length === 0 ? '/directory' : ''
            });
            ledgerSlot.querySelectorAll('[data-spa-link]').forEach((a) => {
                a.addEventListener('click', (e) => {
                    e.preventDefault();
                    navigateTo(a.getAttribute('href'));
                });
            });
            return;
        }

        ledgerSlot.innerHTML = `
            <div class="surface-card overflow-hidden">
                <div class="lobey-grid-scroll">
                    <table class="lobey-table">
                        <thead>
                            <tr>
                                <th class="sticky-col" style="min-width: 170px;">Receipt</th>
                                <th>Student</th>
                                <th>Channel</th>
                                <th class="text-end">Amount</th>
                                <th class="text-end">Actions</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${entries.slice(0, 12).map((row) => {
                                const isDebit = row.entry_type === 'debit';
                                const name = studentMap.get(row.student_id) || 'Walk-in / General';
                                return `
                                    <tr>
                                        <td class="sticky-col">
                                            <div class="font-mono-subtle tabular-nums text-white">${escapeHtml(row.receipt_no || 'INV')}</div>
                                            <div class="text-subtle-ink" style="font-size:0.74rem;">${escapeHtml(row.term_label)}</div>
                                        </td>
                                        <td>
                                            <div class="text-white">${escapeHtml(name)}</div>
                                            <div class="text-subtle-ink" style="font-size:0.74rem;">${escapeHtml(row.title)}</div>
                                        </td>
                                        <td class="text-muted-ink small">${escapeHtml(CHANNEL_LABELS[row.payment_channel] || row.payment_channel)}</td>
                                        <td class="text-end font-mono-subtle tabular-nums ${isDebit ? 'text-warning' : 'text-white'} fw-medium">
                                            ${isDebit ? '−' : '+'}${escapeHtml(formatCurrency(row.amount, savedCurrency))}
                                        </td>
                                        <td class="text-end text-nowrap">
                                            <button type="button" class="btn btn-ghost-minimal btn-sm py-1 px-2 me-1" data-print-entry="${escapeHtml(row.id)}" title="Print receipt">
                                                <i class="fa-solid fa-print" aria-hidden="true"></i>
                                            </button>
                                            ${row.entry_type === 'credit' ? `
                                                <button type="button" class="btn btn-ghost-minimal btn-sm py-1 px-2 text-muted-ink" data-void-entry="${escapeHtml(row.id)}" title="Record reversing debit">
                                                    Void
                                                </button>
                                            ` : ''}
                                        </td>
                                    </tr>
                                `;
                            }).join('')}
                        </tbody>
                    </table>
                </div>
            </div>
        `;

        ledgerSlot.querySelectorAll('[data-print-entry]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const entry = entries.find((e) => e.id === btn.dataset.printEntry);
                if (!entry) return;
                const sName = studentMap.get(entry.student_id) || 'Student';
                wizard.renderCustomView(renderOfficialReceiptHtml({
                    tenant,
                    receipt: entry,
                    studentName: sName,
                    currency: savedCurrency,
                    isOfflineQueued: !navigator.onLine
                }), (container) => {
                    container.querySelector('#receipt-print-btn')?.addEventListener('click', () => window.print());
                    container.querySelector('#receipt-new-payment-btn')?.addEventListener('click', () => mountCheckoutView({ mountEl, tenant, operator, navigateTo }));
                });
                window.scrollTo({ top: 0, behavior: 'smooth' });
            });
        });

        ledgerSlot.querySelectorAll('[data-void-entry]').forEach((btn) => {
            btn.addEventListener('click', async () => {
                const entry = entries.find((e) => e.id === btn.dataset.voidEntry);
                if (!entry) return;
                const ok = await confirmDialog({
                    title: 'Void receipt entry?',
                    message: 'Because the bursary ledger is append-only, voiding records a reversing debit entry so the audit trail stays intact.',
                    detail: `${entry.receipt_no} • ${formatCurrency(entry.amount, savedCurrency)}`,
                    confirmLabel: 'Record Reversal',
                    variant: 'danger'
                });
                if (!ok) return;

                const now = Date.now();
                const revEntry = {
                    id: crypto.randomUUID(),
                    tenant_id: tenant.id,
                    student_id: entry.student_id,
                    entry_type: 'debit',
                    amount: Number(entry.amount),
                    academic_year: entry.academic_year,
                    term_label: entry.term_label,
                    title: `Reversal of ${entry.receipt_no}`,
                    receipt_no: `REV-${entry.receipt_no}`,
                    payment_channel: 'invoice',
                    external_reference: entry.receipt_no,
                    recorded_by: operator.id,
                    created_at_ms: now,
                    updated_at: now
                };

                await db.bursary_ledger_entries.put(revEntry);
                await enqueueMutation({
                    tenantId: tenant.id,
                    userId: operator.id,
                    moduleSlug: 'bursary_ledger',
                    entityTable: 'bursary_ledger_entries',
                    entityId: revEntry.id,
                    action: 'insert',
                    payload: revEntry,
                    label: `Void reversal ${entry.receipt_no}`
                });
                toast.warning('Reversal recorded', `Reversing debit added for ${entry.receipt_no}.`);
                renderLedgerTable();
            });
        });
    }

    // Build itemized fee list for a selected student
    function computeStudentBill(studentId, termLabel) {
        const items = feeStructures.length > 0
            ? feeStructures.filter((f) => !f.term_label || f.term_label === termLabel)
            : [
                { id: 'default-tuition', title: 'Termly Tuition Fee', amount: 85000 },
                { id: 'default-levy', title: 'Development & ICT Levy', amount: 15000 }
            ];

        const gross = items.reduce((s, f) => s + (Number(f.amount) || 0), 0);
        const studentEntries = ledgerEntries.filter((e) => e.student_id === studentId && e.term_label === termLabel);
        const credits = studentEntries.filter((e) => e.entry_type === 'credit').reduce((s, e) => s + (Number(e.amount) || 0), 0);
        const debits = studentEntries.filter((e) => e.entry_type === 'debit').reduce((s, e) => s + (Number(e.amount) || 0), 0);
        const netDue = Math.max(0, gross + debits - credits);
        return { items, gross, alreadyPaid: credits, netDue };
    }

    const defaultStudentId = students[0]?.id || '';
    const defaultBill = computeStudentBill(defaultStudentId, terms[0]);

    const wizard = new WizardEngine({
        container: wizardMount,
        maxWidth: '760px',
        persistKey: `checkout_draft_${tenant.id}`,
        submitLabel: 'Complete Payment',
        loadingLabel: 'Processing payment...',
        initialState: {
            student_id: defaultStudentId,
            payer_name: students[0] ? `${students[0].first_name} ${students[0].last_name}` : '',
            payer_email: operator.email || '',
            academic_year: '2026/2027',
            term_label: terms[0] || 'First Term',
            currency: savedCurrency,
            partial_enabled: false,
            custom_amount: defaultBill.netDue || 50000,
            payment_method: paystackConfigured && navigator.onLine ? 'paystack' : 'bank_transfer',
            teller_reference: '',
            mono_installments: 3,
            payment_note: ''
        },
        steps: [
            // ----------------------------------------------------------------
            // STEP 1 — Order & Payer Summary
            // ----------------------------------------------------------------
            {
                id: 'summary',
                label: 'Order & Payer',
                title: 'Order & payer summary',
                subtitle: 'Review itemized termly fees, toggle partial payment if needed, and confirm net balance due.',
                render: (state) => {
                    if (students.length === 0) {
                        return `
                            <div class="mb-3">
                                ${renderEmptyState({
                                    icon: 'fa-solid fa-user-graduate',
                                    title: 'No students enrolled yet',
                                    description: 'Add a student in the directory first, or enroll a student right here to proceed with fee checkout.',
                                    ctaLabel: 'Open Student Directory',
                                    ctaHref: '/directory'
                                })}
                            </div>
                        `;
                    }

                    const bill = computeStudentBill(state.student_id, state.term_label);
                    const payableNow = state.partial_enabled
                        ? (Number(state.custom_amount) || 0)
                        : (bill.netDue > 0 ? bill.netDue : bill.gross);

                    return `
                        <div class="row g-3 mb-4">
                            <div class="col-md-6">
                                <label for="chk-student" class="lobey-label">Student</label>
                                <select id="chk-student" class="form-select lobey-input">
                                    ${students.map((s) => `
                                        <option value="${escapeHtml(s.id)}" ${s.id === state.student_id ? 'selected' : ''}>
                                            ${escapeHtml(s.first_name)} ${escapeHtml(s.last_name)} (${escapeHtml(s.admission_no)})
                                        </option>
                                    `).join('')}
                                </select>
                            </div>
                            <div class="col-md-6">
                                <label for="chk-email" class="lobey-label">Payer / Guardian Email</label>
                                <input id="chk-email" type="email" value="${escapeHtml(state.payer_email)}" placeholder="parent@example.com" class="form-control lobey-input" />
                            </div>
                            <div class="col-md-5">
                                <label for="chk-term" class="lobey-label">Billing Term</label>
                                <select id="chk-term" class="form-select lobey-input">
                                    ${terms.map((t) => `<option value="${escapeHtml(t)}" ${t === state.term_label ? 'selected' : ''}>${escapeHtml(t)}</option>`).join('')}
                                </select>
                            </div>
                            <div class="col-md-4">
                                <label for="chk-year" class="lobey-label">Session</label>
                                <input id="chk-year" type="text" value="${escapeHtml(state.academic_year)}" class="form-control lobey-input" />
                            </div>
                            <div class="col-md-3">
                                <label for="chk-currency" class="lobey-label">Currency</label>
                                <select id="chk-currency" class="form-select lobey-input">
                                    ${['NGN', 'USD', 'GBP'].map((c) => `<option value="${c}" ${c === state.currency ? 'selected' : ''}>${c}</option>`).join('')}
                                </select>
                            </div>
                        </div>

                        <!-- Itemized Fee Breakdown -->
                        <div class="surface-inset p-3 p-md-4 mb-4">
                            <div class="small fw-semibold text-white mb-3">Itemized Fee Breakdown</div>
                            ${bill.items.map((item) => `
                                <div class="d-flex justify-content-between align-items-center py-2 border-bottom border-secondary border-opacity-10 small">
                                    <span class="text-muted-ink">${escapeHtml(item.title)}</span>
                                    <span class="text-white">${escapeHtml(formatCurrency(item.amount, state.currency))}</span>
                                </div>
                            `).join('')}

                            <div class="d-flex justify-content-between align-items-center pt-3 small">
                                <span class="text-subtle-ink">Gross Termly Fees</span>
                                <span class="text-muted-ink">${escapeHtml(formatCurrency(bill.gross, state.currency))}</span>
                            </div>
                            <div class="d-flex justify-content-between align-items-center pt-1 small">
                                <span class="text-subtle-ink">Previously Credited</span>
                                <span class="text-success">−${escapeHtml(formatCurrency(bill.alreadyPaid, state.currency))}</span>
                            </div>
                            <div class="d-flex justify-content-between align-items-baseline pt-3 mt-2 border-top border-secondary border-opacity-25">
                                <span class="fw-semibold text-white">Net Balance Due</span>
                                <span class="font-editorial h3 text-white mb-0">${escapeHtml(formatCurrency(bill.netDue, state.currency))}</span>
                            </div>
                        </div>

                        <!-- Partial Payment Toggle -->
                        <div class="surface-inset p-3">
                            <div class="form-check form-switch mb-0">
                                <input class="form-check-input" type="checkbox" role="switch" id="chk-partial-toggle" ${state.partial_enabled ? 'checked' : ''} />
                                <label class="form-check-label small text-white fw-medium" for="chk-partial-toggle">
                                    Accept partial installment payment
                                </label>
                            </div>
                            <div id="chk-partial-box" class="mt-3 ${state.partial_enabled ? '' : 'd-none'}">
                                <label for="chk-custom-amount" class="lobey-label">Amount to Pay Now (${escapeHtml(state.currency)})</label>
                                <input id="chk-custom-amount" type="number" min="1" step="0.01" value="${Number(payableNow) || ''}" class="form-control lobey-input" style="max-width: 240px;" />
                                <div class="lobey-field-hint">Remaining balance stays tracked automatically in the student's append-only ledger.</div>
                            </div>
                        </div>
                    `;
                },
                afterMount: (bodyEl, state, api) => {
                    bodyEl.querySelectorAll('[data-spa-link]').forEach((a) => {
                        a.addEventListener('click', (e) => {
                            e.preventDefault();
                            navigateTo(a.getAttribute('href'));
                        });
                    });

                    const rerenderOnChange = () => {
                        const studentId = bodyEl.querySelector('#chk-student')?.value || '';
                        const term = bodyEl.querySelector('#chk-term')?.value || state.term_label;
                        const cur = bodyEl.querySelector('#chk-currency')?.value || state.currency;
                        const s = students.find((x) => x.id === studentId);
                        const bill = computeStudentBill(studentId, term);
                        api.setState({
                            student_id: studentId,
                            payer_name: s ? `${s.first_name} ${s.last_name}` : '',
                            term_label: term,
                            currency: cur,
                            custom_amount: bill.netDue || bill.gross
                        }, { rerender: true });
                    };

                    bodyEl.querySelector('#chk-student')?.addEventListener('change', rerenderOnChange);
                    bodyEl.querySelector('#chk-term')?.addEventListener('change', rerenderOnChange);
                    bodyEl.querySelector('#chk-currency')?.addEventListener('change', rerenderOnChange);

                    bodyEl.querySelector('#chk-partial-toggle')?.addEventListener('change', (e) => {
                        const checked = e.target.checked;
                        api.setState({ partial_enabled: checked }, { rerender: false });
                        const box = bodyEl.querySelector('#chk-partial-box');
                        if (box) {
                            if (checked) {
                                box.classList.remove('d-none');
                                box.style.opacity = '0';
                                box.style.transform = 'translateY(-6px)';
                                box.style.transition = 'opacity 0.24s cubic-bezier(0.16, 1, 0.3, 1), transform 0.24s cubic-bezier(0.16, 1, 0.3, 1)';
                                requestAnimationFrame(() => {
                                    box.style.opacity = '1';
                                    box.style.transform = 'translateY(0)';
                                });
                            } else {
                                box.style.opacity = '0';
                                box.style.transform = 'translateY(-6px)';
                                setTimeout(() => {
                                    box.classList.add('d-none');
                                    box.style.removeProperty('opacity');
                                    box.style.removeProperty('transform');
                                }, 200);
                            }
                        }
                    });
                },
                collect: (bodyEl, state) => {
                    const studentId = bodyEl.querySelector('#chk-student')?.value || state.student_id;
                    const s = students.find((x) => x.id === studentId);
                    const term = bodyEl.querySelector('#chk-term')?.value || state.term_label;
                    const bill = computeStudentBill(studentId, term);
                    const partial = Boolean(bodyEl.querySelector('#chk-partial-toggle')?.checked);
                    const customAmt = Number(bodyEl.querySelector('#chk-custom-amount')?.value) || 0;

                    return {
                        student_id: studentId,
                        payer_name: s ? `${s.first_name} ${s.last_name}` : state.payer_name,
                        payer_email: bodyEl.querySelector('#chk-email')?.value.trim() || '',
                        term_label: term,
                        academic_year: bodyEl.querySelector('#chk-year')?.value.trim() || state.academic_year,
                        currency: bodyEl.querySelector('#chk-currency')?.value || state.currency,
                        partial_enabled: partial,
                        custom_amount: partial ? customAmt : (bill.netDue > 0 ? bill.netDue : bill.gross)
                    };
                },
                validate: (state, bodyEl) => {
                    if (students.length === 0) return 'Please add a student before recording a fee payment.';
                    let ok = true;
                    if (!state.student_id) {
                        setFieldError(bodyEl.querySelector('#chk-student'), 'Select a student.');
                        ok = false;
                    }
                    if (!state.payer_email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(state.payer_email)) {
                        setFieldError(bodyEl.querySelector('#chk-email'), 'Enter a valid payer email address.');
                        ok = false;
                    }
                    if ((Number(state.custom_amount) || 0) <= 0) {
                        setFieldError(bodyEl.querySelector('#chk-custom-amount'), 'Enter an amount greater than 0.');
                        ok = false;
                    }
                    return ok;
                }
            },

            // ----------------------------------------------------------------
            // STEP 2 — Payment Method Selection (Online & Offline Bursary)
            // ----------------------------------------------------------------
            {
                id: 'method',
                label: 'Payment Method',
                title: 'Choose payment method',
                subtitle: 'Process online via your school\'s Paystack or Mono integration, or mint an instant offline bursary receipt.',
                render: (state) => {
                    const isOnlineMethod = state.payment_method === 'paystack' || state.payment_method === 'mono';
                    const subacct = paystackCfg?.public_settings?.subaccount_code || '';

                    const onlineMethods = [
                        {
                            id: 'paystack',
                            title: 'Paystack Online Checkout',
                            desc: subacct
                                ? `Card, bank transfer & USSD routed to split subaccount ${subacct}.`
                                : 'Card, bank transfer & USSD via tenant Paystack vault.',
                            badge: !navigator.onLine ? 'Offline' : (paystackConfigured ? 'Ready' : 'Setup required')
                        },
                        {
                            id: 'mono',
                            title: 'Mono Direct Debit Mandate',
                            desc: 'Authorize scheduled tuition installments directly from the payer\'s bank account.',
                            badge: !navigator.onLine ? 'Offline' : (monoConfigured ? 'Ready' : 'Setup required')
                        }
                    ];

                    const offlineMethods = [
                        { id: 'bank_transfer', title: 'Bank Transfer', desc: 'Direct deposit verified by bursar teller slip or alert.' },
                        { id: 'pos', title: 'POS Terminal', desc: 'Card payment settled on the school office POS machine.' },
                        { id: 'cash', title: 'Cash', desc: 'Physical cash collected at the bursary desk.' },
                        { id: 'waiver', title: 'Scholarship / Fee Waiver', desc: 'Approved institutional grant or fee concession.' }
                    ];

                    return `
                        <div class="mb-4">
                            <div class="lobey-label mb-2">Online Gateways</div>
                            <div class="row g-2">
                                ${onlineMethods.map((m) => `
                                    <div class="col-md-6">
                                        <button type="button" class="lobey-option-card h-100 ${state.payment_method === m.id ? 'selected' : ''}" data-pay-method="${m.id}">
                                            <div class="d-flex align-items-start gap-2">
                                                <span class="lobey-option-radio" aria-hidden="true"></span>
                                                <div class="flex-grow-1 min-w-0">
                                                    <div class="d-flex justify-content-between align-items-center gap-2 mb-1">
                                                        <span class="fw-semibold text-white small">${escapeHtml(m.title)}</span>
                                                        <span class="badge rounded-pill border border-secondary border-opacity-25 text-muted-ink fw-normal" style="font-size:0.68rem;">${escapeHtml(m.badge)}</span>
                                                    </div>
                                                    <div class="text-subtle-ink" style="font-size:0.76rem; line-height:1.45;">${escapeHtml(m.desc)}</div>
                                                </div>
                                            </div>
                                        </button>
                                    </div>
                                `).join('')}
                            </div>
                        </div>

                        <div class="mb-4">
                            <div class="lobey-label mb-2">Offline Bursary Recording <span class="text-subtle-ink fw-normal">(Instant 0ms receipt · Syncs automatically)</span></div>
                            <div class="row g-2">
                                ${offlineMethods.map((m) => `
                                    <div class="col-md-6">
                                        <button type="button" class="lobey-option-card h-100 ${state.payment_method === m.id ? 'selected' : ''}" data-pay-method="${m.id}">
                                            <div class="d-flex align-items-start gap-2">
                                                <span class="lobey-option-radio" aria-hidden="true"></span>
                                                <div>
                                                    <div class="fw-semibold text-white small mb-1">${escapeHtml(m.title)}</div>
                                                    <div class="text-subtle-ink" style="font-size:0.76rem; line-height:1.45;">${escapeHtml(m.desc)}</div>
                                                </div>
                                            </div>
                                        </button>
                                    </div>
                                `).join('')}
                            </div>
                        </div>

                        ${state.payment_method === 'mono' ? `
                            <div class="surface-inset p-3">
                                <label for="chk-mono-inst" class="lobey-label">Direct Debit Installment Schedule</label>
                                <select id="chk-mono-inst" class="form-select lobey-input" style="max-width: 260px;">
                                    ${[2, 3, 4].map((n) => `
                                        <option value="${n}" ${Number(state.mono_installments) === n ? 'selected' : ''}>
                                            ${n} monthly installments (${formatCurrency((Number(state.custom_amount) || 0) / n, state.currency)}/mo)
                                        </option>
                                    `).join('')}
                                </select>
                            </div>
                        ` : ''}

                        ${!isOnlineMethod ? `
                            <div class="surface-inset p-3">
                                <div class="row g-3">
                                    <div class="col-md-6">
                                        <label for="chk-teller-ref" class="lobey-label">Teller / POS / Waiver Reference (Optional)</label>
                                        <input id="chk-teller-ref" type="text" value="${escapeHtml(state.teller_reference)}" placeholder="e.g. TRF-902841 or POS-4412" class="form-control lobey-input font-mono-subtle" />
                                    </div>
                                    <div class="col-md-6">
                                        <label for="chk-note" class="lobey-label">Bursary Note (Optional)</label>
                                        <input id="chk-note" type="text" value="${escapeHtml(state.payment_note)}" placeholder="e.g. Paid at front desk" class="form-control lobey-input" />
                                    </div>
                                </div>
                            </div>
                        ` : ''}
                    `;
                },
                afterMount: (bodyEl, state, api) => {
                    bodyEl.querySelectorAll('[data-pay-method]').forEach((btn) => {
                        btn.addEventListener('click', () => {
                            api.setState({ payment_method: btn.dataset.payMethod }, { rerender: true });
                        });
                    });
                },
                collect: (bodyEl, state) => ({
                    teller_reference: bodyEl.querySelector('#chk-teller-ref')?.value.trim() ?? state.teller_reference,
                    payment_note: bodyEl.querySelector('#chk-note')?.value.trim() ?? state.payment_note,
                    mono_installments: Number(bodyEl.querySelector('#chk-mono-inst')?.value) || state.mono_installments
                }),
                validate: (state) => {
                    if (!state.payment_method) return 'Select a payment method to proceed.';
                    return true;
                }
            },

            // ----------------------------------------------------------------
            // STEP 3 — Review & Commit Summary (before Processing & Receipt)
            // ----------------------------------------------------------------
            {
                id: 'review',
                label: 'Review & Receipt',
                title: 'Confirm payment details',
                subtitle: 'Verify the student, amount, and settlement method before minting the receipt or launching online checkout.',
                render: (state, api) => {
                    const isOnline = state.payment_method === 'paystack' || state.payment_method === 'mono';
                    return `
                        ${api.renderReviewSummary([
                            {
                                title: 'Order & Payer',
                                editStepIndex: 0,
                                rows: [
                                    { label: 'Student', value: state.payer_name },
                                    { label: 'Payer Email', value: state.payer_email },
                                    { label: 'Billing Period', value: `${state.academic_year} · ${state.term_label}` },
                                    { label: 'Payment Type', value: state.partial_enabled ? 'Partial Installment' : 'Full Balance Settlement' }
                                ]
                            },
                            {
                                title: 'Settlement & Amount',
                                editStepIndex: 1,
                                rows: [
                                    { label: 'Method', value: CHANNEL_LABELS[state.payment_method] || state.payment_method },
                                    ...(state.teller_reference ? [{ label: 'Reference', value: state.teller_reference, mono: true }] : []),
                                    ...(state.payment_method === 'mono' ? [{ label: 'Schedule', value: `${state.mono_installments} installments` }] : []),
                                    {
                                        label: 'Amount to Charge / Credit',
                                        html: `<strong class="fs-5 text-white">${escapeHtml(formatCurrency(state.custom_amount, state.currency))}</strong>`
                                    }
                                ]
                            }
                        ])}

                        <div id="checkout-recovery-slot" class="mt-3">
                            ${isOnline && !navigator.onLine ? renderOfflineGuardrail({
                                message: 'Connect to the internet to complete online payment or update gateway keys'
                            }) : ''}
                        </div>

                        <div class="small text-subtle-ink mt-3">
                            ${isOnline
                                ? 'You will be redirected to complete verification securely. If connectivity drops, your inputs stay preserved for retry or offline fallback.'
                                : 'Receipt number will be minted immediately into local storage and synced automatically.'}
                        </div>
                    `;
                }
            }
        ],
        onComplete: async (state, api) => {
            await executeCheckoutCommit(state, api);
        }
    });

    async function mintOfflineReceiptAndRender(state, api, overrideChannel = null) {
        const now = Date.now();
        const channel = overrideChannel || (['bank_transfer', 'pos', 'cash', 'waiver'].includes(state.payment_method) ? state.payment_method : 'bank_transfer');
        const receiptNo = generateOfflineReceiptNo(receiptPrefix);
        const title = state.payment_note
            ? `${state.term_label} Fees — ${state.payment_note}`
            : `${state.term_label} School Fees${state.partial_enabled ? ' (Partial)' : ''}`;

        const entry = {
            id: crypto.randomUUID(),
            tenant_id: tenant.id,
            student_id: state.student_id,
            entry_type: 'credit',
            amount: Number(state.custom_amount),
            academic_year: state.academic_year,
            term_label: state.term_label,
            title,
            receipt_no: receiptNo,
            payment_channel: channel,
            external_reference: state.teller_reference || null,
            recorded_by: operator.id,
            created_at_ms: now,
            updated_at: now
        };

        // 0ms atomic local write + outbox queue
        await db.bursary_ledger_entries.put(entry);
        await enqueueMutation({
            tenantId: tenant.id,
            userId: operator.id,
            moduleSlug: 'bursary_ledger',
            entityTable: 'bursary_ledger_entries',
            entityId: entry.id,
            action: 'insert',
            payload: entry,
            label: `Receipt ${receiptNo} (${formatCurrency(entry.amount, state.currency)})`
        });

        await api.clearPersisted();
        toast.success('Official receipt minted', `${receiptNo} saved locally${navigator.onLine ? ' and syncing to cloud' : ' (offline queue)'}.`);
        renderLedgerTable();

        api.renderCustomView(renderOfficialReceiptHtml({
            tenant,
            receipt: entry,
            studentName: state.payer_name,
            currency: state.currency,
            isOfflineQueued: !navigator.onLine
        }), (container) => {
            container.querySelector('#receipt-print-btn')?.addEventListener('click', () => window.print());
            container.querySelector('#receipt-new-payment-btn')?.addEventListener('click', () => mountCheckoutView({ mountEl, tenant, operator, navigateTo }));
        });
    }

    function showRecoveryBanner(message, state, api) {
        const slot = wizardMount.querySelector('#checkout-recovery-slot');
        if (!slot) return;
        slot.innerHTML = `
            <div class="lobey-banner lobey-banner--danger flex-column align-items-stretch mb-0" role="alert">
                <div>
                    <div class="fw-semibold text-white mb-1">Online payment could not be completed</div>
                    <div class="small text-muted-ink">${escapeHtml(message)}</div>
                    <div class="small text-subtle-ink mt-1">All student and amount details are preserved. Retry online or switch immediately to the offline bursary ledger.</div>
                </div>
                <div class="d-flex flex-wrap gap-2 mt-2">
                    <button type="button" id="chk-retry-online-btn" class="btn btn-primary-minimal btn-sm px-3">
                        <i class="fa-solid fa-rotate me-1" aria-hidden="true"></i>Retry Online Checkout
                    </button>
                    <button type="button" id="chk-fallback-offline-btn" class="btn btn-ghost-minimal btn-sm px-3">
                        Record via Offline Bursary Fallback
                    </button>
                </div>
            </div>
        `;

        slot.querySelector('#chk-retry-online-btn')?.addEventListener('click', async (e) => {
            setButtonLoading(e.currentTarget, true, 'Retrying...');
            await executeCheckoutCommit(state, api);
            setButtonLoading(e.currentTarget, false);
        });

        slot.querySelector('#chk-fallback-offline-btn')?.addEventListener('click', async () => {
            await mintOfflineReceiptAndRender(state, api, 'bank_transfer');
        });
    }

    async function executeCheckoutCommit(state, api) {
        // Offline Bursary Recording (0ms local mint)
        if (!['paystack', 'mono'].includes(state.payment_method)) {
            await mintOfflineReceiptAndRender(state, api);
            return;
        }

        // Online Gateway Checks
        if (!navigator.onLine) {
            showRecoveryBanner('Your device is currently offline. Online gateways require an active internet connection.', state, api);
            return;
        }

        try {
            if (state.payment_method === 'paystack') {
                const res = await fetch('/api/v1/bursary/paystack/initialize', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        email: state.payer_email,
                        amount: Number(state.custom_amount),
                        student_id: state.student_id,
                        academic_year: state.academic_year,
                        term_label: state.term_label,
                        title: `${state.term_label} School Fees`,
                        callback_url: `${window.location.origin}/checkout`
                    })
                });
                const data = await res.json();
                if (!res.ok || !data.authorization_url) {
                    throw new Error(data.error || 'Paystack gateway could not initialize this transaction.');
                }
                toast.info?.('Redirecting to Paystack', `Reference ${data.reference}`);
                window.location.href = data.authorization_url;
                return;
            }

            if (state.payment_method === 'mono') {
                const res = await fetch('/api/v1/bursary/mono/initialize', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        student_id: state.student_id,
                        amount: Number(state.custom_amount),
                        installments: state.mono_installments
                    })
                });
                const data = await res.json();
                if (!res.ok) {
                    throw new Error(data.error || 'Mono Direct Debit mandate initialization failed.');
                }

                // Render Mandate Authorization confirmation state
                api.renderCustomView(`
                    <div class="surface-card p-4 p-md-5 text-center">
                        <div class="d-inline-flex align-items-center gap-2 px-3 py-1 rounded-pill mb-3 small border border-secondary border-opacity-25 text-light">
                            <span class="status-dot online"></span> Mandate Ready
                        </div>
                        <h2 class="font-editorial h2 text-white mb-2">Mono Direct Debit Initialized</h2>
                        <p class="text-muted-ink small mb-4">
                            Installment schedule of <strong class="text-white">${data.installments} payments</strong> totaling
                            <strong class="text-white">${escapeHtml(formatCurrency(state.custom_amount, state.currency))}</strong> is ready for authorization.
                        </p>
                        <div class="surface-inset p-3 mb-4 font-mono-subtle text-white">${escapeHtml(data.mandate_ref)}</div>
                        <div class="d-flex justify-content-center gap-2 flex-wrap">
                            <button type="button" id="mono-confirm-btn" class="btn btn-primary-minimal px-4 py-2">Record Authorized Mandate</button>
                            <button type="button" id="mono-back-btn" class="btn btn-ghost-minimal px-4 py-2">Back to Checkout</button>
                        </div>
                    </div>
                `, (container) => {
                    container.querySelector('#mono-confirm-btn')?.addEventListener('click', () => {
                        state.teller_reference = data.mandate_ref;
                        mintOfflineReceiptAndRender(state, api, 'mono');
                    });
                    container.querySelector('#mono-back-btn')?.addEventListener('click', () => wizard.render());
                });
            }
        } catch (err) {
            showRecoveryBanner(err.message || 'Network error contacting payment provider.', state, api);
        }
    }

    /**
     * Handle Paystack Callback Verification (?reference=...)
     */
    async function verifyPaystackCallback(reference) {
        wizard.renderCustomView(renderPaymentVerificationSkeleton(reference));

        try {
            const token = localStorage.getItem(`lobey_jwt_${tenant.id}`) || '';
            const res = await fetch('/api/v1/bursary/paystack/verify', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${token}`
                },
                body: JSON.stringify({ reference, recorded_by: operator.id })
            });
            const data = await res.json();

            if (!res.ok || data.status !== 'verified') {
                throw new Error(data.error || 'Transaction could not be verified.');
            }

            if (data.entry) {
                await db.bursary_ledger_entries.put(data.entry);
            }
            // Strip ?reference= from URL so reload is clean
            window.history.replaceState({}, '', '/checkout');
            await wizard.clearPersisted();

            toast.success('Payment verified', `Receipt ${data.receipt_no} credited to ledger.`);
            renderLedgerTable();

            const matchedStudent = students.find((s) => s.id === data.entry?.student_id);
            wizard.renderCustomView(renderOfficialReceiptHtml({
                tenant,
                receipt: data.entry || {
                    receipt_no: data.receipt_no,
                    amount: data.amount,
                    title: 'Online Fee Payment',
                    academic_year: '2026/2027',
                    term_label: terms[0],
                    payment_channel: 'paystack',
                    external_reference: reference,
                    created_at_ms: Date.now()
                },
                studentName: matchedStudent ? `${matchedStudent.first_name} ${matchedStudent.last_name}` : wizard.state.payer_name,
                currency: data.currency || savedCurrency,
                isOfflineQueued: false
            }), (container) => {
                container.querySelector('#receipt-print-btn')?.addEventListener('click', () => window.print());
                container.querySelector('#receipt-new-payment-btn')?.addEventListener('click', () => mountCheckoutView({ mountEl, tenant, operator, navigateTo }));
            });
        } catch (err) {
            wizard.renderCustomView(`
                <div class="surface-card p-4 p-md-5">
                    <div class="lobey-banner lobey-banner--danger mb-4">
                        <div>
                            <div class="fw-semibold text-white mb-1">Verification did not complete</div>
                            <div class="small text-muted-ink">${escapeHtml(err.message)}</div>
                            <div class="font-mono-subtle text-subtle-ink mt-1">Ref: ${escapeHtml(reference)}</div>
                        </div>
                    </div>
                    <div class="d-flex flex-wrap gap-2">
                        <button type="button" id="verify-retry-btn" class="btn btn-primary-minimal px-4 py-2">
                            <i class="fa-solid fa-rotate me-2" aria-hidden="true"></i>Retry Verification
                        </button>
                        <button type="button" id="verify-return-btn" class="btn btn-ghost-minimal px-4 py-2">
                            Return to Checkout (Preserve Details)
                        </button>
                    </div>
                </div>
            `, (container) => {
                container.querySelector('#verify-retry-btn')?.addEventListener('click', () => verifyPaystackCallback(reference));
                container.querySelector('#verify-return-btn')?.addEventListener('click', () => {
                    window.history.replaceState({}, '', '/checkout');
                    wizard.render();
                });
            });
        }
    }

    await wizard.init();
    await renderLedgerTable();

    if (callbackRef) {
        await verifyPaystackCallback(callbackRef);
    }
}
