import { escapeHtml } from './components.js';
import { renderIcon } from './icons.js';

/**
 * ============================================================================
 * LOBEY OS - INTERACTIVE MACBOOK & IPHONE APP PREVIEW STAGE
 * Renders realistic dark-monochrome MacBook & iPhone device frames with
 * animated in-motion demos and real hands-on interactivity for every app
 * in the Lobey Marketplace.
 * ============================================================================
 */

const APP_DEMO_META = {
    core_directory: {
        urlPath: 'directory',
        steps: ['Search & Filter', 'Admit Offline (0ms)', 'Staff PIN Roster']
    },
    core_academics: {
        urlPath: 'academics',
        steps: ['Live Gradebook', 'Auto-Grade Calc', 'Daily Roll-Call']
    },
    bursary_ledger: {
        urlPath: 'bursary',
        steps: ['Append-Only Ledger', 'Bulk Term Billing', 'Offline Receipt']
    },
    paystack_gateway: {
        urlPath: 'checkout',
        steps: ['Invoice & Split', 'Card Checkout', 'Verified Credit']
    },
    cbt_exams: {
        urlPath: 'cbt',
        steps: ['Encrypted Paper', 'Timed Question', 'Auto-Score Sync']
    },
    mono_direct_debit: {
        urlPath: 'checkout',
        steps: ['Split Plan', 'Bank Mandate', 'Active Schedule']
    },
    custom_smtp_mailer: {
        urlPath: 'marketplace',
        steps: ['Template Pick', 'TLS Dispatch', 'Delivered']
    }
};

function getGradeForScore(total) {
    if (total >= 75) return { grade: 'A1', remark: 'Excellent' };
    if (total >= 70) return { grade: 'B2', remark: 'Very Good' };
    if (total >= 65) return { grade: 'B3', remark: 'Good' };
    if (total >= 50) return { grade: 'C5', remark: 'Credit' };
    if (total >= 40) return { grade: 'D7', remark: 'Pass' };
    return { grade: 'F9', remark: 'Fail' };
}

/**
 * Mount a live, interactive MacBook / iPhone preview stage for a given marketplace module.
 * Returns a controller with `.destroy()` to clean up timers when the sheet/view closes.
 */
export function mountAppPreviewStage(hostEl, mod, {
    schoolDomain = 'westwood.lobey.app',
    compact = false,
    initialDevice = 'macbook',
    autoPlayDefault = true
} = {}) {
    if (!hostEl || !mod) return { destroy() {} };

    const slug = mod.slug || 'generic';
    const meta = APP_DEMO_META[slug] || {
        urlPath: 'workspace',
        steps: ['Workspace View', 'Offline Sync', 'Ready']
    };

    const state = {
        device: initialDevice, // 'macbook' | 'iphone'
        step: 0,
        autoPlay: autoPlayDefault,
        // Per-app interactive sandbox states
        dirQuery: '',
        dirAdmitted: false,
        dirTab: 'students', // 'students' | 'staff'
        acadTab: 'grid', // 'grid' | 'attendance'
        acadScores: [
            { name: 'Adaeze Okafor', adm: 'STD-014', ca1: 18, ca2: 19, exam: 54 },
            { name: 'Tunde Bello', adm: 'STD-019', ca1: 15, ca2: 16, exam: 44 },
            { name: 'Zainab Musa', adm: 'STD-023', ca1: 19, ca2: 18, exam: 57 }
        ],
        acadAtt: ['present', 'late', 'present'],
        bursBilled: false,
        bursPaid: false,
        bursReceiptNo: 'RCT-2026-4819',
        pskStage: 'idle', // 'idle' | 'processing' | 'paid'
        pskChannel: 'card',
        cbtQIndex: 0,
        cbtAnswers: { 0: 1 },
        cbtSubmitted: false,
        cbtSecLeft: 1495,
        monoSplits: 3,
        monoAuthorized: false,
        smtpTpl: 'receipt',
        smtpSent: false
    };

    let autoTimer = null;
    let cbtTimer = null;
    let destroyed = false;

    const pauseAutoPlay = () => {
        state.autoPlay = false;
        if (autoTimer) {
            clearInterval(autoTimer);
            autoTimer = null;
        }
    };

    const applyStepPreset = (nextStep) => {
        state.step = nextStep % meta.steps.length;
        if (slug === 'core_directory') {
            if (state.step === 0) { state.dirTab = 'students'; state.dirAdmitted = false; }
            else if (state.step === 1) { state.dirTab = 'students'; state.dirAdmitted = true; }
            else { state.dirTab = 'staff'; }
        } else if (slug === 'core_academics') {
            if (state.step === 0) { state.acadTab = 'grid'; state.acadScores[1].exam = 44; }
            else if (state.step === 1) { state.acadTab = 'grid'; state.acadScores[1].exam = 52; }
            else { state.acadTab = 'attendance'; }
        } else if (slug === 'bursary_ledger') {
            if (state.step === 0) { state.bursBilled = false; state.bursPaid = false; }
            else if (state.step === 1) { state.bursBilled = true; state.bursPaid = false; }
            else { state.bursBilled = true; state.bursPaid = true; }
        } else if (slug === 'paystack_gateway') {
            if (state.step === 0) state.pskStage = 'idle';
            else if (state.step === 1) state.pskStage = 'processing';
            else state.pskStage = 'paid';
        } else if (slug === 'cbt_exams') {
            if (state.step === 0) { state.cbtSubmitted = false; state.cbtQIndex = 0; }
            else if (state.step === 1) { state.cbtSubmitted = false; state.cbtQIndex = 1; }
            else { state.cbtSubmitted = true; }
        } else if (slug === 'mono_direct_debit') {
            if (state.step === 0) { state.monoSplits = 3; state.monoAuthorized = false; }
            else if (state.step === 1) { state.monoSplits = 4; state.monoAuthorized = false; }
            else { state.monoAuthorized = true; }
        } else if (slug === 'custom_smtp_mailer') {
            if (state.step === 0) { state.smtpTpl = 'receipt'; state.smtpSent = false; }
            else if (state.step === 1) { state.smtpTpl = 'report'; state.smtpSent = false; }
            else { state.smtpSent = true; }
        }
    };

    const destroy = () => {
        destroyed = true;
        if (autoTimer) { clearInterval(autoTimer); autoTimer = null; }
        if (cbtTimer) { clearInterval(cbtTimer); cbtTimer = null; }
    };

    const startAutoPlay = () => {
        if (autoTimer) clearInterval(autoTimer);
        if (!state.autoPlay) return;
        autoTimer = setInterval(() => {
            if (destroyed || !hostEl.isConnected) { destroy(); return; }
            if (!state.autoPlay) return;
            applyStepPreset(state.step + 1);
            draw();
        }, 3600);
    };

    if (slug === 'cbt_exams') {
        cbtTimer = setInterval(() => {
            if (destroyed || !hostEl.isConnected) { destroy(); return; }
            if (state.cbtSubmitted) return;
            state.cbtSecLeft = Math.max(0, state.cbtSecLeft - 1);
            const tEl = hostEl.querySelector('[data-prev-cbt-timer]');
            if (tEl) {
                const m = String(Math.floor(state.cbtSecLeft / 60)).padStart(2, '0');
                const s = String(state.cbtSecLeft % 60).padStart(2, '0');
                tEl.textContent = `${m}:${s}`;
            }
        }, 1000);
    }

    function renderAppScreenHtml() {
        const isPhone = state.device === 'iphone';

        // 1. STUDENT & STAFF DIRECTORY
        if (slug === 'core_directory') {
            const baseStudents = [
                { name: 'Adaeze Okafor', arm: 'JSS 2 Gold', adm: 'STD-014', sync: 'Synced' },
                { name: 'Tunde Bello', arm: 'JSS 2 Gold', adm: 'STD-019', sync: 'Synced' },
                { name: 'Zainab Musa', arm: 'SSS 1 Blue', adm: 'STD-023', sync: 'Synced' }
            ];
            if (state.dirAdmitted) {
                baseStudents.unshift({ name: 'Chidi Nwosu', arm: 'JSS 2 Gold', adm: 'STD-024', sync: 'Saved 0ms' });
            }
            const q = state.dirQuery.trim().toLowerCase();
            const shown = baseStudents.filter((s) => !q || `${s.name} ${s.arm} ${s.adm}`.toLowerCase().includes(q));

            return `
                <div class="pv-app-head">
                    <div>
                        <div class="pv-app-title">Directory</div>
                        <div class="pv-app-sub">${state.dirTab === 'students' ? `${shown.length} Active Students` : '3 Cached PIN Staff'}</div>
                    </div>
                    <div class="d-flex gap-1">
                        <button type="button" class="pv-chip ${state.dirTab === 'students' ? 'active' : ''}" data-pv-action="dir-tab-stu">Students</button>
                        <button type="button" class="pv-chip ${state.dirTab === 'staff' ? 'active' : ''}" data-pv-action="dir-tab-stf">Staff PINs</button>
                    </div>
                </div>

                ${state.dirTab === 'students' ? `
                    <div class="d-flex gap-1 mb-2">
                        <input type="text" class="pv-input flex-grow-1" placeholder="Search name or arm..." value="${escapeHtml(state.dirQuery)}" data-pv-input="dir-search" />
                        <button type="button" class="pv-btn-primary" data-pv-action="dir-admit">
                            ${state.dirAdmitted ? '\u2713 Admitted' : '+ Admit'}
                        </button>
                    </div>
                    <div class="pv-list">
                        ${shown.map((s, idx) => `
                            <div class="pv-row ${idx === 0 && state.dirAdmitted ? 'pv-row-highlight' : ''}">
                                <div class="min-w-0">
                                    <div class="pv-row-title text-truncate">${escapeHtml(s.name)}</div>
                                    <div class="pv-row-sub">${escapeHtml(s.adm)} \u00b7 ${escapeHtml(s.arm)}</div>
                                </div>
                                <span class="pv-badge ${s.sync === 'Saved 0ms' ? 'is-ok' : ''}">${escapeHtml(s.sync)}</span>
                            </div>
                        `).join('')}
                    </div>
                ` : `
                    <div class="pv-list">
                        <div class="pv-row"><div><div class="pv-row-title">Dr. Grace Danjuma</div><div class="pv-row-sub">Principal \u00b7 ADM-001</div></div><span class="pv-badge is-ok">PIN Ready</span></div>
                        <div class="pv-row"><div><div class="pv-row-title">Mr. Samuel Eze</div><div class="pv-row-sub">Bursar \u00b7 BUR-002</div></div><span class="pv-badge is-ok">PIN Ready</span></div>
                        <div class="pv-row"><div><div class="pv-row-title">Ms. Amina Yusuf</div><div class="pv-row-sub">Teacher \u00b7 TCH-011</div></div><span class="pv-badge is-ok">PIN Ready</span></div>
                    </div>
                `}
            `;
        }

        // 2. CURRICULUM & ASSESSMENT ENGINE
        if (slug === 'core_academics') {
            return `
                <div class="pv-app-head">
                    <div>
                        <div class="pv-app-title">${state.acadTab === 'grid' ? 'Assessment Grid' : 'Daily Roll-Call'}</div>
                        <div class="pv-app-sub">JSS 2 Gold \u00b7 Mathematics \u00b7 1st Term</div>
                    </div>
                    <div class="d-flex gap-1">
                        <button type="button" class="pv-chip ${state.acadTab === 'grid' ? 'active' : ''}" data-pv-action="acad-grid">Scores</button>
                        <button type="button" class="pv-chip ${state.acadTab === 'attendance' ? 'active' : ''}" data-pv-action="acad-att">Roll-Call</button>
                    </div>
                </div>

                ${state.acadTab === 'grid' ? `
                    <div class="pv-table-wrap">
                        <table class="pv-table">
                            <thead>
                                <tr>
                                    <th>Student</th>
                                    ${!isPhone ? '<th class="text-center">CA1</th><th class="text-center">CA2</th>' : ''}
                                    <th class="text-center">Exam</th>
                                    <th class="text-center">Tot</th>
                                    <th class="text-center">Grd</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${state.acadScores.map((r, i) => {
                                    const tot = r.ca1 + r.ca2 + r.exam;
                                    const g = getGradeForScore(tot);
                                    return `
                                        <tr>
                                            <td class="text-truncate" style="max-width:${isPhone ? '88px' : '118px'};">${escapeHtml(r.name)}</td>
                                            ${!isPhone ? `
                                                <td class="text-center"><input type="number" min="0" max="20" value="${r.ca1}" data-pv-score="${i}:ca1" class="pv-cell-input" /></td>
                                                <td class="text-center"><input type="number" min="0" max="20" value="${r.ca2}" data-pv-score="${i}:ca2" class="pv-cell-input" /></td>
                                            ` : ''}
                                            <td class="text-center"><input type="number" min="0" max="60" value="${r.exam}" data-pv-score="${i}:exam" class="pv-cell-input" /></td>
                                            <td class="text-center fw-semibold text-white tabular-nums">${tot}</td>
                                            <td class="text-center"><span class="pv-badge is-ok">${g.grade}</span></td>
                                        </tr>
                                    `;
                                }).join('')}
                            </tbody>
                        </table>
                    </div>
                    <div class="pv-foot-note">Click any score cell to live-recalculate grade &amp; remark</div>
                ` : `
                    <div class="pv-list">
                        ${state.acadScores.map((r, i) => {
                            const st = state.acadAtt[i] || 'present';
                            return `
                                <div class="pv-row">
                                    <div>
                                        <div class="pv-row-title">${escapeHtml(r.name)}</div>
                                        <div class="pv-row-sub">${escapeHtml(r.adm)}</div>
                                    </div>
                                    <button type="button" class="pv-badge ${st === 'present' ? 'is-ok' : (st === 'absent' ? 'is-err' : 'is-warn')}" data-pv-att-cycle="${i}">
                                        ${st.charAt(0).toUpperCase() + st.slice(1)} \u21bb
                                    </button>
                                </div>
                            `;
                        }).join('')}
                    </div>
                    <div class="pv-foot-note">Tap any status badge to toggle Present / Late / Absent</div>
                `}
            `;
        }

        // 3. BURSARY & FEE LEDGER
        if (slug === 'bursary_ledger') {
            const billed = state.bursBilled ? 255000 : 170000;
            const collected = state.bursPaid ? 195000 : 110000;
            const due = Math.max(0, billed - collected);
            return `
                <div class="pv-app-head">
                    <div>
                        <div class="pv-app-title">Bursary Ledger</div>
                        <div class="pv-app-sub">Append-only \u00b7 Offline Receipting</div>
                    </div>
                    <span class="pv-badge is-ok">NGN</span>
                </div>

                <div class="pv-kpi-row">
                    <div class="pv-kpi"><div class="pv-kpi-k">Billed</div><div class="pv-kpi-v">\u20a6${(billed / 1000).toFixed(0)}k</div></div>
                    <div class="pv-kpi"><div class="pv-kpi-k">Collected</div><div class="pv-kpi-v is-ok">\u20a6${(collected / 1000).toFixed(0)}k</div></div>
                    <div class="pv-kpi"><div class="pv-kpi-k">Balance</div><div class="pv-kpi-v is-warn">\u20a6${(due / 1000).toFixed(0)}k</div></div>
                </div>

                <div class="d-flex gap-1 mb-2">
                    <button type="button" class="pv-chip flex-grow-1 ${state.bursBilled ? 'active' : ''}" data-pv-action="burs-bill">
                        ${state.bursBilled ? '\u2713 Term Billed' : 'Bulk Bill Term'}
                    </button>
                    <button type="button" class="pv-btn-primary flex-grow-1" data-pv-action="burs-mint">
                        ${state.bursPaid ? '\u2713 Receipt Minted' : 'Mint Offline Receipt'}
                    </button>
                </div>

                ${state.bursPaid ? `
                    <div class="pv-receipt-card">
                        <div class="d-flex justify-content-between align-items-center mb-1">
                            <span class="fw-semibold text-white">Adaeze Okafor</span>
                            <span class="pv-badge is-ok">PAID</span>
                        </div>
                        <div class="d-flex justify-content-between text-subtle-ink" style="font-size:0.68rem;">
                            <span>${state.bursReceiptNo} \u00b7 Cash</span>
                            <span class="text-white fw-semibold">+\u20a685,000.00</span>
                        </div>
                    </div>
                ` : `
                    <div class="pv-list">
                        <div class="pv-row"><div><div class="pv-row-title">First Term Tuition</div><div class="pv-row-sub">Debit \u00b7 Invoice</div></div><span class="pv-amt-warn">-\u20a685,000</span></div>
                        <div class="pv-row"><div><div class="pv-row-title">Part Settlement</div><div class="pv-row-sub">RCT-2026-4802 \u00b7 POS</div></div><span class="pv-amt-ok">+\u20a655,000</span></div>
                    </div>
                `}
            `;
        }

        // 4. PAYSTACK COLLECTIONS
        if (slug === 'paystack_gateway') {
            return `
                <div class="pv-app-head">
                    <div>
                        <div class="pv-app-title">Paystack Checkout</div>
                        <div class="pv-app-sub">Vaulted Split Subaccount</div>
                    </div>
                    <span class="pv-badge">AES-256</span>
                </div>

                <div class="pv-receipt-card mb-2">
                    <div class="d-flex justify-content-between align-items-center mb-1">
                        <span class="pv-row-sub">Tuition Settlement \u00b7 JSS 2</span>
                        <span class="fw-semibold text-white tabular-nums">\u20a685,000.00</span>
                    </div>
                    <div class="pv-split-bar">
                        <span style="width:98.5%"></span>
                    </div>
                    <div class="d-flex justify-content-between mt-1" style="font-size:0.65rem;color:var(--lobey-text-muted);">
                        <span>School Subaccount: ACCT_9x2k</span>
                        <span class="text-white">Direct Settlement</span>
                    </div>
                </div>

                ${state.pskStage === 'paid' ? `
                    <div class="pv-success-box">
                        <div class="fw-semibold" style="color:var(--lobey-status-success);">\u2713 Payment Verified &amp; Credited</div>
                        <div class="pv-row-sub mt-1">Receipt PSK-9F2A11 appended to ledger</div>
                        <button type="button" class="pv-chip mt-2" data-pv-action="psk-reset">Simulate Again</button>
                    </div>
                ` : state.pskStage === 'processing' ? `
                    <div class="pv-success-box">
                        <div class="small text-white"><span class="spinner-border spinner-border-sm me-1"></span>Verifying with Paystack...</div>
                        <div class="pv-row-sub mt-1">Checking transaction signature &amp; split</div>
                    </div>
                ` : `
                    <div class="d-flex gap-1 mb-2">
                        <button type="button" class="pv-chip flex-grow-1 ${state.pskChannel === 'card' ? 'active' : ''}" data-pv-action="psk-ch-card">Card</button>
                        <button type="button" class="pv-chip flex-grow-1 ${state.pskChannel === 'bank' ? 'active' : ''}" data-pv-action="psk-ch-bank">Transfer</button>
                    </div>
                    <button type="button" class="pv-btn-primary w-100" data-pv-action="psk-pay">
                        Pay \u20a685,000 via ${state.pskChannel === 'card' ? 'Card' : 'Transfer'} \u2192
                    </button>
                `}
            `;
        }

        // 5. CBT & OFFLINE EXAMS
        if (slug === 'cbt_exams') {
            const qs = [
                { q: 'Simplify: 3(2x - 4) = 18. Find x.', opts: ['x = 4', 'x = 5', 'x = 6'], correct: 1 },
                { q: 'Which organelle produces ATP in a cell?', opts: ['Ribosome', 'Nucleus', 'Mitochondria'], correct: 2 }
            ];
            const cur = qs[state.cbtQIndex] || qs[0];
            const m = String(Math.floor(state.cbtSecLeft / 60)).padStart(2, '0');
            const s = String(state.cbtSecLeft % 60).padStart(2, '0');
            const scoreCount = qs.reduce((acc, item, i) => acc + (state.cbtAnswers[i] === item.correct ? 1 : 0), 0);

            return `
                <div class="pv-app-head">
                    <div>
                        <div class="pv-app-title">CBT Lab Runner</div>
                        <div class="pv-app-sub">AES-GCM Local Paper</div>
                    </div>
                    <span class="pv-badge is-warn tabular-nums" data-prev-cbt-timer>${m}:${s}</span>
                </div>

                ${state.cbtSubmitted ? `
                    <div class="pv-success-box">
                        <div class="fw-semibold" style="color:var(--lobey-status-success);">\u2713 Exam Auto-Graded Offline</div>
                        <div class="h5 fw-bold text-white my-1 tabular-nums">${scoreCount}/${qs.length} (${Math.round((scoreCount / qs.length) * 100)}%)</div>
                        <div class="pv-row-sub">Synced directly into CA1 Assessment Grid</div>
                        <button type="button" class="pv-chip mt-2" data-pv-action="cbt-retry">Retake Preview</button>
                    </div>
                ` : `
                    <div class="small text-white fw-medium mb-2" style="font-size:0.75rem;">
                        Q${state.cbtQIndex + 1}. ${escapeHtml(cur.q)}
                    </div>
                    <div class="d-flex flex-column gap-1 mb-2">
                        ${cur.opts.map((opt, idx) => `
                            <button type="button" class="pv-option ${state.cbtAnswers[state.cbtQIndex] === idx ? 'active' : ''}" data-pv-cbt-opt="${idx}">
                                <span class="pv-opt-key">${['A', 'B', 'C'][idx]}</span>
                                <span>${escapeHtml(opt)}</span>
                            </button>
                        `).join('')}
                    </div>
                    <div class="d-flex justify-content-between gap-1">
                        <button type="button" class="pv-chip" data-pv-action="cbt-next">${state.cbtQIndex === 0 ? 'Next Q \u2192' : '\u2190 Prev Q'}</button>
                        <button type="button" class="pv-btn-primary" data-pv-action="cbt-submit">Submit Paper</button>
                    </div>
                `}
            `;
        }

        // 6. MONO DIRECT DEBIT
        if (slug === 'mono_direct_debit') {
            const perInstallment = Math.round(90000 / state.monoSplits);
            return `
                <div class="pv-app-head">
                    <div>
                        <div class="pv-app-title">Mono Mandates</div>
                        <div class="pv-app-sub">Automated Tuition Splits</div>
                    </div>
                    <span class="pv-badge">Direct Debit</span>
                </div>

                <div class="d-flex gap-1 mb-2">
                    ${[2, 3, 4].map((n) => `
                        <button type="button" class="pv-chip flex-grow-1 ${state.monoSplits === n ? 'active' : ''}" data-pv-mono-split="${n}">
                            ${n}\u00d7 Splits
                        </button>
                    `).join('')}
                </div>

                <div class="pv-receipt-card mb-2">
                    <div class="d-flex justify-content-between">
                        <span class="pv-row-sub">Per Installment</span>
                        <span class="fw-semibold text-white tabular-nums">\u20a6${perInstallment.toLocaleString()}</span>
                    </div>
                    <div class="pv-row-sub mt-1">Total \u20a690,000 \u00b7 Auto-debit monthly</div>
                </div>

                ${state.monoAuthorized ? `
                    <div class="pv-success-box">
                        <div class="fw-semibold" style="color:var(--lobey-status-success);">\u2713 Mandate MNO-7C4E29 Active</div>
                        <div class="pv-row-sub mt-1">${state.monoSplits} scheduled installments linked</div>
                    </div>
                ` : `
                    <button type="button" class="pv-btn-primary w-100" data-pv-action="mono-auth">Authorize Bank Mandate \u2192</button>
                `}
            `;
        }

        // 7. CUSTOM SMTP MAILER
        if (slug === 'custom_smtp_mailer') {
            const subjects = {
                receipt: 'Official Fee Receipt \u2014 RCT-2026-4819',
                report: 'First Term Report Card \u2014 Adaeze Okafor'
            };
            return `
                <div class="pv-app-head">
                    <div>
                        <div class="pv-app-title">School Mailer</div>
                        <div class="pv-app-sub">bursar@${escapeHtml(schoolDomain)}</div>
                    </div>
                    <span class="pv-badge is-ok">TLS 1.3</span>
                </div>

                <div class="d-flex gap-1 mb-2">
                    <button type="button" class="pv-chip flex-grow-1 ${state.smtpTpl === 'receipt' ? 'active' : ''}" data-pv-action="smtp-receipt">Receipt</button>
                    <button type="button" class="pv-chip flex-grow-1 ${state.smtpTpl === 'report' ? 'active' : ''}" data-pv-action="smtp-report">Report Card</button>
                </div>

                <div class="pv-receipt-card mb-2">
                    <div class="pv-row-title text-truncate">${escapeHtml(subjects[state.smtpTpl])}</div>
                    <div class="pv-row-sub mt-1">To: parent.okafor@gmail.com \u00b7 Branded PDF attached</div>
                </div>

                ${state.smtpSent ? `
                    <div class="pv-success-box">
                        <div class="fw-semibold" style="color:var(--lobey-status-success);">\u2713 Dispatched via School SMTP</div>
                        <div class="pv-row-sub mt-1">250 OK \u00b7 DKIM signed from school domain</div>
                    </div>
                ` : `
                    <button type="button" class="pv-btn-primary w-100" data-pv-action="smtp-send">Send Test Dispatch \u2192</button>
                `}
            `;
        }

        // GENERIC MODULE FALLBACK
        const feats = Array.isArray(mod.features) && mod.features.length > 0
            ? mod.features.slice(0, 3)
            : ['Instant local IndexedDB storage', 'Background delta sync', 'Role-based staff access'];
        return `
            <div class="pv-app-head">
                <div>
                    <div class="pv-app-title text-truncate">${escapeHtml(mod.name)}</div>
                    <div class="pv-app-sub">${mod.offline_capable ? 'Offline-First Ready' : 'Vaulted Cloud Integration'}</div>
                </div>
                <span class="pv-badge is-ok">Live</span>
            </div>
            <div class="pv-list">
                ${feats.map((f, i) => `
                    <div class="pv-row ${i === state.step ? 'pv-row-highlight' : ''}">
                        <span class="pv-row-title text-truncate">${escapeHtml(f)}</span>
                        <span class="pv-badge is-ok">\u2713</span>
                    </div>
                `).join('')}
            </div>
        `;
    }

    let pskTimer = null;

    function draw() {
        if (destroyed) return;
        const isPhone = state.device === 'iphone';
        const screenHtml = renderAppScreenHtml();

        hostEl.innerHTML = `
            <div class="pv-stage ${compact ? 'pv-stage--compact' : ''}">
                <!-- Preview Toolbar: Device Switcher + Motion Indicator -->
                <div class="pv-toolbar">
                    <div class="pv-device-switch" role="tablist" aria-label="Preview device">
                        <button type="button" class="pv-dev-btn ${!isPhone ? 'active' : ''}" data-pv-device="macbook" role="tab" aria-selected="${!isPhone}">
                            ${renderIcon('terminals', { size: 13 })}
                            <span>MacBook</span>
                        </button>
                        <button type="button" class="pv-dev-btn ${isPhone ? 'active' : ''}" data-pv-device="iphone" role="tab" aria-selected="${isPhone}">
                            ${renderIcon('smartphone', { size: 13 })}
                            <span>iPhone</span>
                        </button>
                    </div>

                    <div class="d-flex align-items-center gap-2">
                        <div class="pv-step-dots" aria-label="Demo steps">
                            ${meta.steps.map((lbl, idx) => `
                                <button type="button" class="pv-step-dot ${state.step === idx ? 'active' : ''}" data-pv-step="${idx}" title="${escapeHtml(lbl)}" aria-label="${escapeHtml(lbl)}"></button>
                            `).join('')}
                        </div>
                        <button type="button" class="pv-motion-btn ${state.autoPlay ? 'is-playing' : ''}" data-pv-toggle-motion title="${state.autoPlay ? 'Pause motion demo' : 'Resume motion demo'}">
                            <span class="pv-live-dot"></span>
                            <span>${state.autoPlay ? 'In Motion' : 'Interactive'}</span>
                        </button>
                    </div>
                </div>

                <!-- Realistic Hardware Frame -->
                <div class="pv-device-canvas">
                    ${!isPhone ? `
                        <div class="pv-macbook">
                            <div class="pv-macbook-lid">
                                <div class="pv-macbook-notch" aria-hidden="true"><span class="pv-mac-cam"></span></div>
                                <div class="pv-macbook-chrome">
                                    <div class="pv-mac-lights" aria-hidden="true"><span></span><span></span><span></span></div>
                                    <div class="pv-mac-url font-mono-subtle">${escapeHtml(schoolDomain)}/${escapeHtml(meta.urlPath)}</div>
                                    <span class="pv-mac-sync-dot" title="Synced"></span>
                                </div>
                                <div class="pv-screen">${screenHtml}</div>
                            </div>
                            <div class="pv-macbook-base" aria-hidden="true">
                                <div class="pv-macbook-lip"></div>
                            </div>
                        </div>
                    ` : `
                        <div class="pv-iphone">
                            <div class="pv-iphone-bezel">
                                <div class="pv-iphone-status">
                                    <span class="tabular-nums">9:41</span>
                                    <span class="pv-iphone-island" aria-hidden="true"></span>
                                    <span class="d-inline-flex align-items-center gap-1" style="font-size:0.62rem;">
                                        ${renderIcon('wifi', { size: 10 })}
                                        ${renderIcon('battery-full', { size: 11 })}
                                    </span>
                                </div>
                                <div class="pv-screen pv-screen--phone">${screenHtml}</div>
                                <div class="pv-iphone-homebar" aria-hidden="true"></div>
                            </div>
                        </div>
                    `}
                </div>

                <div class="pv-caption">
                    <span class="text-white fw-medium">${escapeHtml(meta.steps[state.step] || 'Live Preview')}</span>
                    <span class="text-subtle-ink">\u00b7 Click inside the ${isPhone ? 'iPhone' : 'MacBook'} to try it live</span>
                </div>
            </div>
        `;

        // Device Switcher
        hostEl.querySelectorAll('[data-pv-device]').forEach((btn) => {
            btn.addEventListener('click', () => {
                state.device = btn.dataset.pvDevice;
                draw();
            });
        });

        // Step Dots
        hostEl.querySelectorAll('[data-pv-step]').forEach((btn) => {
            btn.addEventListener('click', () => {
                if (pskTimer) { clearTimeout(pskTimer); pskTimer = null; }
                pauseAutoPlay();
                applyStepPreset(Number(btn.dataset.pvStep));
                draw();
            });
        });

        // Motion Toggle
        hostEl.querySelector('[data-pv-toggle-motion]')?.addEventListener('click', () => {
            state.autoPlay = !state.autoPlay;
            if (state.autoPlay) startAutoPlay();
            else pauseAutoPlay();
            draw();
        });

        // Interactive Actions Inside Screen
        hostEl.querySelectorAll('[data-pv-action]').forEach((btn) => {
            btn.addEventListener('click', () => {
                pauseAutoPlay();
                const act = btn.dataset.pvAction;
                if (act === 'dir-tab-stu') state.dirTab = 'students';
                else if (act === 'dir-tab-stf') state.dirTab = 'staff';
                else if (act === 'dir-admit') state.dirAdmitted = !state.dirAdmitted;
                else if (act === 'acad-grid') state.acadTab = 'grid';
                else if (act === 'acad-att') state.acadTab = 'attendance';
                else if (act === 'burs-bill') state.bursBilled = !state.bursBilled;
                else if (act === 'burs-mint') { state.bursBilled = true; state.bursPaid = !state.bursPaid; }
                else if (act === 'psk-ch-card') state.pskChannel = 'card';
                else if (act === 'psk-ch-bank') state.pskChannel = 'bank';
                else if (act === 'psk-pay') {
                    if (pskTimer) clearTimeout(pskTimer);
                    state.pskStage = 'processing';
                    draw();
                    pskTimer = setTimeout(() => {
                        pskTimer = null;
                        if (!destroyed && state.pskStage === 'processing') {
                            state.pskStage = 'paid';
                            draw();
                        }
                    }, 900);
                    return;
                }
                else if (act === 'psk-reset') {
                    if (pskTimer) { clearTimeout(pskTimer); pskTimer = null; }
                    state.pskStage = 'idle';
                }
                else if (act === 'cbt-next') state.cbtQIndex = state.cbtQIndex === 0 ? 1 : 0;
                else if (act === 'cbt-submit') state.cbtSubmitted = true;
                else if (act === 'cbt-retry') { state.cbtSubmitted = false; state.cbtQIndex = 0; }
                else if (act === 'mono-auth') state.monoAuthorized = true;
                else if (act === 'smtp-receipt') { state.smtpTpl = 'receipt'; state.smtpSent = false; }
                else if (act === 'smtp-report') { state.smtpTpl = 'report'; state.smtpSent = false; }
                else if (act === 'smtp-send') state.smtpSent = true;
                draw();
            });
        });

        // Directory Live Search (preserve caret position)
        hostEl.querySelector('[data-pv-input="dir-search"]')?.addEventListener('input', (e) => {
            pauseAutoPlay();
            const caretStart = e.target.selectionStart;
            const caretEnd = e.target.selectionEnd;
            state.dirQuery = e.target.value;
            draw();
            const inp = hostEl.querySelector('[data-pv-input="dir-search"]');
            if (inp) {
                inp.focus();
                if (typeof caretStart === 'number') {
                    try { inp.setSelectionRange(caretStart, caretEnd ?? caretStart); } catch {}
                }
            }
        });

        // Academics Live Score Cell Editing
        hostEl.querySelectorAll('[data-pv-score]').forEach((inp) => {
            inp.addEventListener('focus', () => { pauseAutoPlay(); inp.select(); });
            inp.addEventListener('change', () => {
                pauseAutoPlay();
                const [rowIdx, col] = inp.dataset.pvScore.split(':');
                const max = col === 'exam' ? 60 : 20;
                const val = Math.max(0, Math.min(max, Number(inp.value) || 0));
                state.acadScores[Number(rowIdx)][col] = val;
                draw();
            });
        });

        // Academics Attendance Cycle
        hostEl.querySelectorAll('[data-pv-att-cycle]').forEach((btn) => {
            btn.addEventListener('click', () => {
                pauseAutoPlay();
                const i = Number(btn.dataset.pvAttCycle);
                const order = ['present', 'late', 'absent'];
                const cur = state.acadAtt[i] || 'present';
                state.acadAtt[i] = order[(order.indexOf(cur) + 1) % order.length];
                draw();
            });
        });

        // CBT Option Select
        hostEl.querySelectorAll('[data-pv-cbt-opt]').forEach((btn) => {
            btn.addEventListener('click', () => {
                pauseAutoPlay();
                state.cbtAnswers[state.cbtQIndex] = Number(btn.dataset.pvCbtOpt);
                draw();
            });
        });

        // Mono Split Selector
        hostEl.querySelectorAll('[data-pv-mono-split]').forEach((btn) => {
            btn.addEventListener('click', () => {
                pauseAutoPlay();
                state.monoSplits = Number(btn.dataset.pvMonoSplit);
                state.monoAuthorized = false;
                draw();
            });
        });
    }

    draw();
    startAutoPlay();

    return { destroy };
}
