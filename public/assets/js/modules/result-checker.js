import { db } from '../db.js';
import { escapeHtml, setButtonLoading, renderEmptyState } from '../ui/components.js';
import { toast } from '../ui/notifications.js';
import { computeGrade } from './report-cards.js';
import { getAvailableSessions, fetchTermsForSession, wireSessionTermSelects } from './academic-session.js';

function authHeaders(tenantId, operator) {
    const token = localStorage.getItem(`lobey_jwt_${tenantId}`) || '';
    return {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(operator?.id ? { 'X-Lobey-Operator': operator.id } : {})
    };
}

/**
 * Lobey OS - Result PIN Checker App (/result-checker)
 * Installable Marketplace App (`result_pin_checker`).
 * - Tab 1: Scratch-Card Result Checker (Admission No. + Term + Result PIN -> Verified Report Slip)
 * - Tab 2: Admin PIN Generator, Usage Ledger & Printable A4 Scratch-Card Sheet
 */
export async function renderResultCheckerApp(container, { tenant, operator }) {
    const isAdmin = ['school_owner', 'principal'].includes(operator?.role) ||
        Boolean(operator?.permissions_matrix?.pages?.['academics.report_cards']);
    const curr = tenant.curriculum || {};
    const sessions = getAvailableSessions(tenant);
    const defaultYear = curr.calendar?.current_session || sessions[0]?.id || '2026/2027';
    const defaultTerm = curr.calendar?.active_term || 'First Term';
    let verifySession = defaultYear;
    let verifyTerm = defaultTerm;
    let genSession = defaultYear;
    let genTerm = defaultTerm;
    const columns = curr.assessments?.columns || [
        { key: 'ca1', label: '1st CA', max: 20 },
        { key: 'ca2', label: '2nd CA', max: 20 },
        { key: 'exam', label: 'Exam', max: 60 }
    ];
    const gradingScale = curr.grading || [];
    const pinMod = (tenant.modules || []).find((m) => m.module_slug === 'result_pin_checker');
    const pinPrefix = pinMod?.public_settings?.pin_prefix || 'PIN';
    const defaultMaxUses = Number(pinMod?.public_settings?.default_max_uses || 5);

    const rawArms = await db.class_arms.where('tenant_id').equals(tenant.id).toArray();
    const classArms = rawArms.filter((a) => !a.is_deleted);

    let activeTab = 'verify'; // verify | manage
    let verifiedResult = null;
    let pins = [];
    let pinSearch = '';

    async function loadPins() {
        if (!navigator.onLine || !isAdmin) return;
        try {
            const res = await fetch('/api/v1/result-pins/list', { headers: authHeaders(tenant.id, operator) });
            if (res.ok) {
                const data = await res.json();
                pins = data.pins || [];
            }
        } catch {
            // Keep existing pins
        }
    }

    function openScratchCardPrintSheet(list) {
        const win = window.open('', '_blank', 'width=860,height=900');
        if (!win) {
            toast.warning('Pop-up blocked', 'Allow pop-ups to print Result PIN scratch cards.');
            return;
        }
        const activeList = list.filter((p) => p.status === 'active');
        win.document.write(`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<title>Result Checker PINs \u2014 ${escapeHtml(tenant.school_name)}</title>
<style>
    @page { size: A4 portrait; margin: 12mm; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; color: #111; margin: 0; padding: 16px; }
    .hdr { display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px; }
    .hdr button { padding: 8px 16px; background: #111; color: #fff; border: none; border-radius: 6px; cursor: pointer; }
    .grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 12px; }
    .card { border: 1.5px dashed #52525b; border-radius: 8px; padding: 14px; page-break-inside: avoid; }
    .school { font-weight: 700; font-size: 13px; margin-bottom: 4px; }
    .meta { font-size: 11px; color: #52525b; margin-bottom: 10px; }
    .pin { font-family: monospace; font-size: 18px; font-weight: 700; letter-spacing: 0.08em; background: #f4f4f5; padding: 8px 10px; border-radius: 6px; text-align: center; margin-bottom: 8px; }
    .foot { display: flex; justify-content: space-between; font-size: 10px; color: #52525b; font-family: monospace; }
    @media print { .hdr button { display: none; } }
</style>
</head>
<body>
    <div class="hdr">
        <strong>${escapeHtml(tenant.school_name)} \u00b7 Result Checker PIN Cards (${activeList.length})</strong>
        <button onclick="window.print()">Print A4 Scratch Cards</button>
    </div>
    <div class="grid">
        ${activeList.map((p) => `
            <div class="card">
                <div class="school">${escapeHtml(tenant.school_name)}</div>
                <div class="meta">${escapeHtml(p.academic_year)} \u00b7 ${escapeHtml(p.term_label)} ${p.admission_no ? `\u00b7 ${escapeHtml(p.admission_no)}` : ''}</div>
                <div class="pin">${escapeHtml(p.pin_code)}</div>
                <div class="foot">
                    <span>S/N: ${escapeHtml(p.serial_no)}</span>
                    <span>Max ${Number(p.max_uses)} checks</span>
                </div>
            </div>
        `).join('')}
    </div>
</body>
</html>`);
        win.document.close();
    }

    function draw() {
        container.innerHTML = `
            <div class="d-flex flex-wrap justify-content-between align-items-end gap-3 mb-4">
                <div>
                    <p class="text-subtle-ink small mb-1">Scratch-Card Termly Verification</p>
                    <h1 class="font-editorial display-6 text-white mb-0">Result PIN Checker</h1>
                </div>
                <div class="lobey-subtabs">
                    <button type="button" class="lobey-subtab ${activeTab === 'verify' ? 'active' : ''}" data-rctab="verify">
                        <i class="fa-solid fa-magnifying-glass me-1" aria-hidden="true"></i>Check Result
                    </button>
                    ${isAdmin ? `
                        <button type="button" class="lobey-subtab ${activeTab === 'manage' ? 'active' : ''}" data-rctab="manage">
                            <i class="fa-solid fa-ticket me-1" aria-hidden="true"></i>Generate &amp; Manage PINs (${pins.length})
                        </button>
                    ` : ''}
                </div>
            </div>

            <div id="rc-checker-body"></div>
        `;

        container.querySelectorAll('[data-rctab]').forEach((btn) => {
            btn.addEventListener('click', async () => {
                activeTab = btn.dataset.rctab;
                if (activeTab === 'manage') await loadPins();
                draw();
            });
        });

        const body = container.querySelector('#rc-checker-body');
        if (activeTab === 'verify') renderVerifyTab(body);
        else renderManageTab(body);
    }

    function renderVerifyTab(body) {
        const res = verifiedResult;
        const rows = res?.assessments || [];
        const avg = rows.length > 0
            ? rows.reduce((s, r) => s + (Number(r.total_score) || 0), 0) / rows.length
            : 0;
        const overall = computeGrade(avg, gradingScale);

        body.innerHTML = `
            <div class="row g-4">
                <div class="col-lg-4">
                    <form id="rc-pin-verify-form" class="surface-card p-4">
                        <h2 class="h6 fw-semibold text-white mb-1">Verify Term Result</h2>
                        <p class="small text-muted-ink mb-3">Enter student Admission No., Term, and scratch-card Result PIN.</p>

                        <div class="mb-2">
                            <label class="lobey-label">Admission Number</label>
                            <input name="admission_no" required placeholder="STD-0001" class="form-control form-control-sm lobey-input font-mono-subtle text-uppercase" />
                        </div>
                        <div class="row g-2 mb-2">
                            <div class="col-6">
                                <label class="lobey-label">Academic Session</label>
                                <select name="academic_year" id="rc-verify-session" class="form-select form-select-sm lobey-input font-mono-subtle" required>
                                    ${sessions.map((s) => `<option value="${escapeHtml(s.id)}" ${s.id === verifySession ? 'selected' : ''}>${escapeHtml(s.name)}</option>`).join('')}
                                </select>
                            </div>
                            <div class="col-6">
                                <label class="lobey-label">Term / Period</label>
                                <select name="term_label" id="rc-verify-term" class="form-select form-select-sm lobey-input" required>
                                    <option value="">Select a session first...</option>
                                </select>
                            </div>
                        </div>
                        <div class="mb-3">
                            <label class="lobey-label">Result Checker PIN</label>
                            <input name="pin_code" required placeholder="${escapeHtml(pinPrefix)}-XXXX-XXXX" class="form-control form-control-sm lobey-input font-mono-subtle text-uppercase" />
                        </div>

                        <button type="submit" id="rc-verify-submit" class="btn btn-primary-minimal btn-sm w-100 py-2">
                            <i class="fa-solid fa-unlock-keyhole me-2" aria-hidden="true"></i>Check Term Result
                        </button>
                    </form>
                </div>

                <div class="col-lg-8">
                    ${res ? `
                        <div class="surface-card p-4">
                            <div class="d-flex flex-wrap justify-content-between align-items-start gap-2 pb-3 mb-3 border-bottom border-secondary border-opacity-10">
                                <div>
                                    <div class="small text-subtle-ink">${escapeHtml(tenant.school_name)} \u00b7 Verified Result Slip</div>
                                    <h2 class="h5 fw-semibold text-white mb-0">${escapeHtml(res.student.first_name)} ${escapeHtml(res.student.last_name)}</h2>
                                    <div class="font-mono-subtle small text-muted-ink">
                                        ${escapeHtml(res.student.admission_no)} \u00b7 ${escapeHtml(res.class_arm ? `${res.class_arm.level_name} ${res.class_arm.arm_label}` : 'Class')} \u00b7 ${escapeHtml(res.academic_year)} (${escapeHtml(res.term_label)})
                                    </div>
                                </div>
                                <div class="text-end">
                                    <span class="lobey-pill text-white font-mono-subtle">Avg: ${avg.toFixed(1)}% (${escapeHtml(overall.grade)})</span>
                                    <div class="text-subtle-ink mt-1" style="font-size:0.7rem;">
                                        PIN Check ${res.pin_usage.uses_count} / ${res.pin_usage.max_uses} \u00b7 ${escapeHtml(res.pin_usage.serial_no)}
                                    </div>
                                </div>
                            </div>

                            <div class="table-responsive mb-3">
                                <table class="table lobey-table align-middle mb-0">
                                    <thead>
                                        <tr>
                                            <th>Subject</th>
                                            ${columns.map((c) => `<th class="text-center">${escapeHtml(c.label)} (${c.max})</th>`).join('')}
                                            <th class="text-center">Total</th>
                                            <th class="text-center">Grade</th>
                                            <th>Remark</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        ${rows.map((r) => {
                                            const sc = typeof r.scores_json === 'string'
                                                ? (() => { try { return JSON.parse(r.scores_json); } catch { return {}; } })()
                                                : (r.scores_json || {});
                                            const tot = Number(r.total_score) || 0;
                                            const g = computeGrade(tot, gradingScale);
                                            return `
                                                <tr>
                                                    <td class="fw-medium text-white small">${escapeHtml(r.subject_name || 'Subject')}</td>
                                                    ${columns.map((c) => `<td class="text-center font-mono-subtle small">${sc[c.key] ?? '\u2014'}</td>`).join('')}
                                                    <td class="text-center font-mono-subtle fw-semibold text-white">${tot}</td>
                                                    <td class="text-center"><span class="lobey-pill font-mono-subtle">${escapeHtml(g.grade)}</span></td>
                                                    <td class="small text-muted-ink">${escapeHtml(g.remark)}</td>
                                                </tr>
                                            `;
                                        }).join('') || '<tr><td colspan="7" class="text-center small text-muted-ink py-4">No subject scores recorded for this term yet.</td></tr>'}
                                    </tbody>
                                </table>
                            </div>

                            ${res.remarks ? `
                                <div class="surface-inset p-3 small mb-3">
                                    ${res.remarks.teacher_remark ? `<div class="mb-1"><strong class="text-white">Teacher Remark:</strong> <span class="text-muted-ink">${escapeHtml(res.remarks.teacher_remark)}</span></div>` : ''}
                                    ${res.remarks.principal_remark ? `<div><strong class="text-white">Principal Remark:</strong> <span class="text-muted-ink">${escapeHtml(res.remarks.principal_remark)}</span></div>` : ''}
                                </div>
                            ` : ''}

                            <div class="text-end">
                                <button type="button" id="rc-print-slip-btn" class="btn btn-ghost-minimal btn-sm px-3">
                                    <i class="fa-solid fa-print me-1" aria-hidden="true"></i>Print Verified Result Slip
                                </button>
                            </div>
                        </div>
                    ` : `
                        <div class="surface-card p-5 text-center h-100 d-flex flex-column justify-content-center">
                            ${renderEmptyState({
                                icon: 'fa-solid fa-ticket',
                                title: 'Enter Admission No. & Result PIN',
                                description: 'Scratch-card PINs automatically bind to the student on first check and track remaining checks securely.'
                            })}
                        </div>
                    `}
                </div>
            </div>
        `;

        wireSessionTermSelects({
            sessionSelect: body.querySelector('#rc-verify-session'),
            termSelect: body.querySelector('#rc-verify-term'),
            tenant,
            initialSession: verifySession,
            initialTerm: verifyTerm,
            onSessionChange: (sid) => { verifySession = sid; },
            onTermChange: (t) => { verifyTerm = t; }
        });

        body.querySelector('#rc-pin-verify-form')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            const btn = body.querySelector('#rc-verify-submit');
            const fd = new FormData(e.target);
            setButtonLoading(btn, true, 'Verifying PIN...');
            try {
                const res = await fetch('/api/v1/result-pins/verify', {
                    method: 'POST',
                    headers: authHeaders(tenant.id, operator),
                    body: JSON.stringify({
                        admission_no: fd.get('admission_no'),
                        academic_year: fd.get('academic_year'),
                        term_label: fd.get('term_label'),
                        pin_code: fd.get('pin_code')
                    })
                });
                const data = await res.json();
                if (!res.ok) throw new Error(data.error || 'Could not verify PIN.');
                verifiedResult = data;
                toast.success('PIN verified', `Check ${data.pin_usage.uses_count} of ${data.pin_usage.max_uses} recorded.`);
                draw();
            } catch (err) {
                toast.error('Verification failed', err.message);
                setButtonLoading(btn, false);
            }
        });

        body.querySelector('#rc-print-slip-btn')?.addEventListener('click', () => window.print());
    }

    function renderManageTab(body) {
        const q = pinSearch.trim().toLowerCase();
        const filtered = pins.filter((p) => !q || `${p.pin_code} ${p.serial_no} ${p.admission_no || ''} ${p.first_name || ''} ${p.last_name || ''}`.toLowerCase().includes(q));

        body.innerHTML = `
            <div class="row g-4">
                <div class="col-lg-4">
                    <form id="rc-pin-gen-form" class="surface-card p-4">
                        <h2 class="h6 fw-semibold text-white mb-1">Generate Result PIN Batch</h2>
                        <p class="small text-muted-ink mb-3">Mint generic scratch cards or auto-assign 1 PIN per student in a class arm.</p>

                        <div class="row g-2 mb-2">
                            <div class="col-6">
                                <label class="lobey-label">Academic Session</label>
                                <select name="academic_year" id="rc-gen-session" class="form-select form-select-sm lobey-input font-mono-subtle" required>
                                    ${sessions.map((s) => `<option value="${escapeHtml(s.id)}" ${s.id === genSession ? 'selected' : ''}>${escapeHtml(s.name)}</option>`).join('')}
                                </select>
                            </div>
                            <div class="col-6">
                                <label class="lobey-label">Term</label>
                                <select name="term_label" id="rc-gen-term" class="form-select form-select-sm lobey-input" required>
                                    <option value="">Select a session first...</option>
                                </select>
                            </div>
                        </div>

                        <div class="mb-2">
                            <label class="lobey-label">Target Class Arm (Optional)</label>
                            <select name="class_arm_id" class="form-select form-select-sm lobey-input">
                                <option value="">Unassigned Scratch-Card Pool</option>
                                ${classArms.map((c) => `<option value="${escapeHtml(c.id)}">Auto-bind to ${escapeHtml(c.level_name)} ${escapeHtml(c.arm_label)}</option>`).join('')}
                            </select>
                        </div>

                        <div class="row g-2 mb-3">
                            <div class="col-4">
                                <label class="lobey-label">Quantity</label>
                                <input name="count" type="number" min="1" max="200" value="10" class="form-control form-control-sm lobey-input font-mono-subtle" />
                            </div>
                            <div class="col-4">
                                <label class="lobey-label">Max Uses</label>
                                <input name="max_uses" type="number" min="1" max="50" value="${defaultMaxUses}" class="form-control form-control-sm lobey-input font-mono-subtle" />
                            </div>
                            <div class="col-4">
                                <label class="lobey-label">Prefix</label>
                                <input name="prefix" value="${escapeHtml(pinPrefix)}" maxlength="6" class="form-control form-control-sm lobey-input font-mono-subtle text-uppercase" />
                            </div>
                        </div>

                        <button type="submit" id="rc-gen-btn" class="btn btn-primary-minimal btn-sm w-100 py-2">
                            <i class="fa-solid fa-plus me-1" aria-hidden="true"></i>Mint Result PINs
                        </button>
                    </form>
                </div>

                <div class="col-lg-8">
                    <div class="surface-card p-4">
                        <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
                            <input id="rc-pin-search" type="search" value="${escapeHtml(pinSearch)}" placeholder="Search PIN, serial, or student..." class="form-control form-control-sm lobey-input" style="max-width:240px;" />
                            <button type="button" id="rc-print-cards-btn" class="btn btn-ghost-minimal btn-sm px-3" ${pins.length === 0 ? 'disabled' : ''}>
                                <i class="fa-solid fa-print me-1" aria-hidden="true"></i>Print A4 Scratch Cards
                            </button>
                        </div>

                        <div class="table-responsive">
                            <table class="table lobey-table align-middle mb-0">
                                <thead>
                                    <tr><th>PIN Code / Serial</th><th>Term</th><th>Bound Student</th><th class="text-center">Usage</th><th class="text-end">Action</th></tr>
                                </thead>
                                <tbody>
                                    ${filtered.slice(0, 60).map((p) => `
                                        <tr>
                                            <td>
                                                <div class="font-mono-subtle text-white fw-semibold small">${escapeHtml(p.pin_code)}</div>
                                                <div class="font-mono-subtle text-subtle-ink" style="font-size:0.7rem;">${escapeHtml(p.serial_no)}</div>
                                            </td>
                                            <td class="small text-muted-ink">${escapeHtml(p.academic_year)}<div class="text-subtle-ink" style="font-size:0.7rem;">${escapeHtml(p.term_label)}</div></td>
                                            <td class="small text-muted-ink">${p.admission_no ? `${escapeHtml(p.first_name)} ${escapeHtml(p.last_name)} <span class="font-mono-subtle text-subtle-ink">(${escapeHtml(p.admission_no)})</span>` : '<span class="text-subtle-ink">Unbound</span>'}</td>
                                            <td class="text-center font-mono-subtle small">
                                                <span class="lobey-pill ${p.status === 'revoked' ? 'text-danger' : 'text-white'}">${Number(p.uses_count)}/${Number(p.max_uses)} \u00b7 ${escapeHtml(p.status)}</span>
                                            </td>
                                            <td class="text-end text-nowrap">
                                                <button type="button" class="btn btn-ghost-minimal btn-sm px-2 py-1 rc-copy-pin" data-pin="${escapeHtml(p.pin_code)}" title="Copy PIN">
                                                    <i class="fa-regular fa-copy" aria-hidden="true"></i>
                                                </button>
                                                <button type="button" class="btn btn-ghost-minimal btn-sm px-2 py-1 rc-toggle-pin" data-id="${escapeHtml(p.id)}" data-next="${p.status === 'revoked' ? 'active' : 'revoked'}">
                                                    ${p.status === 'revoked' ? 'Restore' : 'Revoke'}
                                                </button>
                                            </td>
                                        </tr>
                                    `).join('') || '<tr><td colspan="5" class="text-center small text-muted-ink py-4">No Result PINs minted yet. Generate your first batch on the left.</td></tr>'}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            </div>
        `;

        wireSessionTermSelects({
            sessionSelect: body.querySelector('#rc-gen-session'),
            termSelect: body.querySelector('#rc-gen-term'),
            tenant,
            initialSession: genSession,
            initialTerm: genTerm,
            onSessionChange: (sid) => { genSession = sid; },
            onTermChange: (t) => { genTerm = t; }
        });

        body.querySelector('#rc-pin-search')?.addEventListener('input', (e) => {
            pinSearch = e.target.value;
            renderManageTab(body);
        });

        body.querySelector('#rc-print-cards-btn')?.addEventListener('click', () => openScratchCardPrintSheet(filtered));

        body.querySelectorAll('.rc-copy-pin').forEach((btn) => {
            btn.addEventListener('click', async () => {
                try {
                    await navigator.clipboard.writeText(btn.dataset.pin);
                    toast.success('PIN copied', btn.dataset.pin);
                } catch {
                    toast.info('Result PIN', btn.dataset.pin);
                }
            });
        });

        body.querySelectorAll('.rc-toggle-pin').forEach((btn) => {
            btn.addEventListener('click', async () => {
                await fetch('/api/v1/result-pins/revoke', {
                    method: 'POST',
                    headers: authHeaders(tenant.id, operator),
                    body: JSON.stringify({ pin_id: btn.dataset.id, status: btn.dataset.next })
                });
                await loadPins();
                draw();
            });
        });

        body.querySelector('#rc-pin-gen-form')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            const btn = body.querySelector('#rc-gen-btn');
            const fd = new FormData(e.target);
            setButtonLoading(btn, true, 'Minting...');
            try {
                const res = await fetch('/api/v1/result-pins/generate', {
                    method: 'POST',
                    headers: authHeaders(tenant.id, operator),
                    body: JSON.stringify({
                        academic_year: fd.get('academic_year'),
                        term_label: fd.get('term_label'),
                        class_arm_id: fd.get('class_arm_id'),
                        count: Number(fd.get('count') || 10),
                        max_uses: Number(fd.get('max_uses') || defaultMaxUses),
                        prefix: fd.get('prefix') || pinPrefix
                    })
                });
                const data = await res.json();
                if (!res.ok) throw new Error(data.error || 'Could not generate PINs.');
                toast.success('Result PINs generated', `Minted ${data.count} unique scratch-card PIN(s).`);
                await loadPins();
                draw();
            } catch (err) {
                toast.error('Generation failed', err.message);
                setButtonLoading(btn, false);
            }
        });
    }

    if (isAdmin) await loadPins();
    draw();
}
