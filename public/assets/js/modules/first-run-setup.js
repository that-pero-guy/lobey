import { db, getMeta, setMeta, cacheTenantBootstrap } from '../db.js';
import { enqueueMutation } from '../sync.js';
import { WizardEngine } from '../ui/wizard-engine.js';
import { escapeHtml, formatCurrency, setFieldError, clearFieldError, setButtonLoading } from '../ui/components.js';
import { renderFlushAccordion } from '../ui/disclosure.js';
import { toast } from '../ui/notifications.js';
import {
    parseUploadedFile,
    classifyDataset,
    autoMapColumns,
    transformRecord,
    buildFileConfigurationPayload
} from './migration-engine.js';
import { runAutonomousCopilot } from './copilot-client.js';

const SETUP_META_KEY = (tenantId) => `first_run_setup_${tenantId}`;
const SETUP_WIZARD_DRAFT = (tenantId) => `first_run_setup_draft_${tenantId}`;

export async function getFirstRunSetupStatus(tenantId) {
    const saved = await getMeta(SETUP_META_KEY(tenantId), null);
    if (saved) return saved;
    return {
        completed: false,
        dismissed: false,
        completedSteps: { preparation: false, directory: false, academics: false, modules: false }
    };
}

export async function dismissFirstRunSetup(tenantId) {
    const current = await getFirstRunSetupStatus(tenantId);
    await setMeta(SETUP_META_KEY(tenantId), { ...current, dismissed: true });
}

export async function resumeFirstRunSetup(tenantId) {
    const current = await getFirstRunSetupStatus(tenantId);
    await setMeta(SETUP_META_KEY(tenantId), { ...current, dismissed: false });
}

/**
 * Determines whether a verified school must complete mandatory Core Module onboarding
 * before entering the main Lobey OS workspace.
 * - Server-persisted `tenant.onboarding_status.completed` is authoritative.
 * - Backward-compatible: pre-existing active schools that already have both class arms
 *   and subjects configured are treated as onboarded automatically.
 */
export async function isMandatoryOnboardingRequired(tenant) {
    if (!tenant?.id) return false;
    if (tenant.onboarding_status?.completed === true) return false;

    const localStatus = await getFirstRunSetupStatus(tenant.id);
    if (localStatus?.completed === true) return false;

    return true;
}

/**
 * Full-Screen Mandatory Verified School Onboarding Gate.
 * Forces School Owner / Principal to prepare the school & configure Core Modules
 * (Directory, Academics, Termly Fees & Core Apps) immediately after verification.
 */
export async function mountMandatorySchoolOnboarding({ root, tenant, operator, onCompleted, onLockTerminal }) {
    const isAdmin = ['school_owner', 'principal', 'platform_superadmin'].includes(String(operator?.role || ''));
    const brand = tenant.document_branding || {};
    const schoolInitial = (tenant.school_name || 'L').trim().charAt(0).toUpperCase();

    root.innerHTML = `
        <div class="min-vh-100 d-flex flex-column" style="background: var(--lobey-bg-canvas);">
            <header class="os-topbar">
                <div class="d-flex align-items-center gap-2 min-w-0">
                    <div class="lobey-brand-monogram" style="width:30px;height:30px;font-size:1rem;">
                        ${brand.logo_data_url
                            ? `<img src="${escapeHtml(brand.logo_data_url)}" alt="" style="width:100%;height:100%;object-fit:contain;padding:2px;" />`
                            : escapeHtml(schoolInitial)}
                    </div>
                    <div class="min-w-0">
                        <div class="fw-semibold text-white small text-truncate">${escapeHtml(tenant.school_name)}</div>
                        <div class="text-subtle-ink text-truncate" style="font-size:0.68rem;">Verified Workspace \u00b7 Mandatory Setup</div>
                    </div>
                </div>
                <div class="d-flex align-items-center gap-2 flex-shrink-0">
                    <span class="lobey-pill text-success d-none d-sm-inline-flex">
                        <i class="fa-solid fa-circle-check me-1" aria-hidden="true"></i>Verified
                    </span>
                    <button type="button" id="ob-gate-lock" class="btn btn-ghost-minimal btn-sm" aria-label="Switch PIN or Sign Out">
                        <span class="d-none d-sm-inline">Switch PIN / Sign Out</span><span class="d-sm-none">Sign Out</span> <i class="fa-solid fa-right-from-bracket ms-1" aria-hidden="true"></i>
                    </button>
                </div>
            </header>

            <main class="container py-4 py-md-5 flex-grow-1" style="max-width: 860px;">
                ${!isAdmin ? `
                    <div class="surface-card p-4 p-md-5 text-center mx-auto my-4" style="max-width: 540px;">
                        <div class="lobey-empty-icon mb-3"><i class="fa-solid fa-hourglass-half text-warning"></i></div>
                        <p class="small text-warning fw-medium mb-1">Core Module Setup Required</p>
                        <h1 class="font-editorial h2 text-white mb-2">Workspace Setup In Progress</h1>
                        <p class="small text-muted-ink mb-4" style="line-height: 1.65;">
                            <strong>${escapeHtml(tenant.school_name)}</strong> has been verified, but the School Owner or Principal must complete the mandatory Core Module Onboarding Wizard (Class Arms, Core Subjects, Assessment Weights, and Initial Modules) before staff terminals unlock.
                        </p>
                        <button type="button" id="ob-nonadmin-lock" class="btn btn-primary-minimal px-4 py-2">
                            Switch to Admin PIN / Sign Out
                        </button>
                    </div>
                ` : `
                    <div class="mb-4">
                        <span class="lobey-pill text-success mb-2">
                            <i class="fa-solid fa-shield-check me-1" aria-hidden="true"></i>School Verified \u00b7 Ready for Core Setup
                        </span>
                        <h1 class="font-editorial display-6 text-white mb-1">Prepare &amp; Configure ${escapeHtml(tenant.school_name)}</h1>
                        <p class="small text-muted-ink mb-0">
                            Complete these required onboarding steps to prepare your school identity and initialize your Core Modules before launching the workspace.
                        </p>
                    </div>
                    <div id="ob-mandatory-wizard-host"></div>
                `}
            </main>
        </div>
    `;

    root.querySelector('#ob-gate-lock')?.addEventListener('click', () => onLockTerminal?.());
    root.querySelector('#ob-nonadmin-lock')?.addEventListener('click', () => onLockTerminal?.());

    if (isAdmin) {
        const host = root.querySelector('#ob-mandatory-wizard-host');
        await mountFirstRunSetupWizard({
            mountEl: host,
            tenant,
            operator,
            mandatory: true,
            onDone: onCompleted,
            onDismiss: null
        });
    }
}

/**
 * 5-Step School Preparation & Core Modules Onboarding Wizard
 * Persisted in IndexedDB so progress survives reloads & offline sessions,
 * and committed durably to both IndexedDB + MySQL (`/api/v1/settings/save` & `/api/v1/sync`).
 *
 *   Step 1 - School Preparation & Identity (Readiness Checklist, Motto, Address, Signatory, Calendar)
 *   Step 2 - Core Module: Student Directory & Class Arms (`core_directory`)
 *   Step 3 - Core Module: Academics, Subjects & Assessment Weights (`core_academics`)
 *   Step 4 - Core Module: Fee Schedule, CBT & Integrations (`bursary_ledger`, `cbt_exams`, `paystack_gateway`)
 *   Step 5 - Review & Launch Lobey OS
 */
export async function mountFirstRunSetupWizard({ mountEl, tenant, operator, mandatory = false, onDone, onDismiss }) {
    const curr = tenant.curriculum || {};
    const stages = curr.levels?.stages || [];
    const terms = curr.calendar?.labels || ['First Term', 'Second Term', 'Third Term'];
    const existingBrand = tenant.document_branding || {};
    const existingCols = Array.isArray(curr.assessments?.columns) && curr.assessments.columns.length > 0
        ? curr.assessments.columns.map((c) => ({ key: c.key, label: c.label, max: Number(c.max) || 0 }))
        : [
            { key: 'ca1', label: '1st CA', max: 20 },
            { key: 'ca2', label: '2nd CA', max: 20 },
            { key: 'exam', label: 'Exam', max: 60 }
        ];

    const defaultClassArms = [];
    stages.forEach((st) => {
        (st.classes || []).slice(0, 3).forEach((lvl) => {
            defaultClassArms.push({ stage_name: st.stage, level_name: lvl, arm_label: 'A', capacity: 35, selected: true });
        });
    });
    if (defaultClassArms.length === 0) {
        defaultClassArms.push(
            { stage_name: 'General', level_name: 'Grade 1', arm_label: 'A', capacity: 35, selected: true },
            { stage_name: 'General', level_name: 'Grade 2', arm_label: 'A', capacity: 35, selected: true }
        );
    }

    const defaultSubjects = [
        { code: 'MTH', name: 'Mathematics', selected: true },
        { code: 'ENG', name: 'English Language', selected: true },
        { code: 'SCI', name: 'Basic Science', selected: true },
        { code: 'CIT', name: 'Civic & Social Studies', selected: true },
        { code: 'ICT', name: 'Digital Literacy & Computing', selected: true }
    ];

    const defaultFees = [
        { title: 'Tuition Fee', amount: 85000 },
        { title: 'Development & Facility Levy', amount: 15000 },
        { title: 'Examination & Materials Fee', amount: 10000 }
    ];

    mountEl.innerHTML = `
        ${!mandatory ? `
            <div class="d-flex justify-content-between align-items-center mb-3 flex-wrap gap-2">
                <div>
                    <div class="small text-subtle-ink">First-Run Workspace Setup</div>
                    <h2 class="font-editorial h3 text-white mb-0">Get ${escapeHtml(tenant.school_name)} ready for term</h2>
                </div>
                ${onDismiss ? `
                    <button type="button" id="setup-dismiss-btn" class="btn btn-ghost-minimal btn-sm px-3">
                        Dismiss for now
                    </button>
                ` : ''}
            </div>
        ` : ''}
        <div class="card border-primary border-opacity-25 bg-primary bg-opacity-10 mb-4 p-3 rounded-3">
            <div class="d-flex flex-wrap align-items-center justify-content-between gap-3">
                <div>
                    <div class="fw-semibold text-primary">
                        <i class="fa-solid fa-wand-magic-sparkles me-1" aria-hidden="true"></i>
                        Migrate Existing School Records with AI Co-Pilot
                    </div>
                    <div class="small text-muted">
                        Upload your <code>.sql</code>, <code>.xlsx</code>, <code>.csv</code>, or <code>.json</code> records to onboard students, classes, and scores in 1 click (150 Prepaid Tokens).
                    </div>
                </div>
                <div>
                    <label class="btn btn-primary btn-sm mb-0" for="frs-copilot-file">
                        <i class="fa-solid fa-upload me-1" aria-hidden="true"></i> Upload &amp; Migrate
                    </label>
                    <input type="file" id="frs-copilot-file" class="d-none" accept=".sql,.xlsx,.csv,.json" />
                </div>
            </div>
        </div>
        <div id="first-run-wizard-slot"></div>
    `;

    if (!mandatory) {
        mountEl.querySelector('#setup-dismiss-btn')?.addEventListener('click', async () => {
            await dismissFirstRunSetup(tenant.id);
            toast.show({ title: 'Setup wizard minimized', message: 'You can resume workspace setup anytime from the dashboard.', variant: 'info' });
            onDismiss?.();
        });
    }

    mountEl.querySelector('#frs-copilot-file')?.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
            toast.show({ title: 'AI Co-Pilot Onboarding', message: `Uploading ${file.name} to Autonomous Co-Pilot...`, variant: 'info' });
            const activeSession = tenant?.curriculum?.calendar?.current_session || '2026/2027';
            const activeTerm = tenant?.curriculum?.calendar?.active_term || 'First Term';
            const res = await runAutonomousCopilot({
                tenant,
                operator,
                file,
                intent: 'onboard_migration',
                prompt: `Onboard and migrate ${file.name} during first-run setup`,
                academicYear: activeSession,
                termLabel: activeTerm
            });
            toast.show({ title: 'Migration Complete', message: res.executive_summary || 'School records onboarded and synced.', variant: 'success' });
        } catch (err) {
            toast.show({ title: 'Co-Pilot Migration Failed', message: err.message, variant: 'danger' });
        } finally {
            e.target.value = '';
        }
    });

    const wizardSlot = mountEl.querySelector('#first-run-wizard-slot');

    const wizard = new WizardEngine({
        container: wizardSlot,
        maxWidth: '820px',
        persistKey: SETUP_WIZARD_DRAFT(tenant.id),
        submitLabel: 'Complete Core Setup & Launch OS',
        loadingLabel: 'Provisioning core modules...',
        initialState: {
            // Step 1: Preparation & School Identity
            prep_confirmed: false,
            motto: existingBrand.motto || '',
            address: existingBrand.address || '',
            phone: existingBrand.phone || '',
            email: existingBrand.email || operator?.email || '',
            signatory_name: existingBrand.signatory_name || operator?.full_name || '',
            signatory_title: existingBrand.signatory_title || 'Principal / Head of School',
            academic_year: curr.calendar?.current_session || '2026/2027',
            term_label: curr.calendar?.active_term || terms[0] || 'First Term',
            // Step 2: Core Directory
            classArms: defaultClassArms,
            // Step 3: Core Academics
            subjects: defaultSubjects,
            assessmentCols: existingCols,
            // Step 4: Fees & Core/Starter Modules
            currency: tenant.plan?.currency || 'NGN',
            feeItems: defaultFees,
            enable_cbt: true,
            enable_bursary: true,
            paystack_public_key: '',
            paystack_secret_key: '',
            paystack_subaccount: '',
            // Optional Quick-Start AI / Migration Pre-Fill
            quickStartPrompt: '',
            quickStartSummary: '',
            stagedStudents: []
        },
        steps: [
            // ================================================================
            // STEP 1 - Prepare School Identity, Readiness & Academic Calendar
            // ================================================================
            {
                id: 'preparation',
                label: '1. Prepare School',
                title: 'Prepare your school before module setup',
                subtitle: 'Confirm your institutional letterhead, active session, and review the core modules that will be provisioned right after this step.',
                render: (state) => `
                    <details class="surface-inset p-3 mb-4 border border-info border-opacity-25" ${state.quickStartSummary ? 'open' : ''}>
                        <summary class="d-flex justify-content-between align-items-center small fw-semibold text-white" style="cursor:pointer;">
                            <span><i class="fa-solid fa-wand-magic-sparkles me-2 text-info" aria-hidden="true"></i>Quick-Start: Import Existing School Data (CSV/JSON/SQL/XLSX) or Let AI Configure</span>
                            <span class="lobey-pill text-info">Optional</span>
                        </summary>
                        <div class="mt-3 pt-3 border-top border-secondary border-opacity-10">
                            ${state.quickStartSummary ? `
                                <div class="p-2 px-3 rounded mb-3 small text-success" style="background: rgba(16,185,129,0.08); border: 1px solid rgba(16,185,129,0.25);">
                                    <i class="fa-solid fa-circle-check me-1" aria-hidden="true"></i>${escapeHtml(state.quickStartSummary)}
                                    ${(state.stagedStudents || []).length > 0 ? ` <strong>(${state.stagedStudents.length} student(s) staged for automatic import on launch)</strong>` : ''}
                                </div>
                            ` : ''}

                            <div class="row g-3">
                                <div class="col-md-6">
                                    <label class="lobey-label">Option A \u00b7 Import Existing School File</label>
                                    <div class="small text-muted-ink mb-2">Drop a student roster, fee sheet, or backup (.csv, .tsv, .json, .sql, .xlsx) to configure classes, subjects, fees &amp; students.</div>
                                    <input type="file" id="ob-mig-file" accept=".csv,.tsv,.txt,.json,.ndjson,.sql,.xlsx" class="form-control form-control-sm lobey-input mb-2" />
                                    <button type="button" id="ob-1click-launch-btn" class="btn btn-success-minimal btn-sm w-100 ${state.stagedFilePayload ? '' : 'd-none'}">
                                        <i class="fa-solid fa-bolt me-1" aria-hidden="true"></i>1-Click Configure &amp; Launch School
                                    </button>
                                </div>
                                <div class="col-md-6">
                                    <label for="ob-ai-prompt" class="lobey-label">Option B \u00b7 Describe Your School for AI Setup</label>
                                    <textarea id="ob-ai-prompt" rows="2" class="form-control form-control-sm lobey-input mb-2"
                                        placeholder="e.g. Nursery 1-3, Primary 1-6 Arms A & B, 30% CA + 70% Exam, NGN 85k tuition">${escapeHtml(state.quickStartPrompt || '')}</textarea>
                                    <button type="button" id="ob-ai-run-btn" class="btn btn-primary-minimal btn-sm w-100" ${!navigator.onLine ? 'disabled' : ''}>
                                        <i class="fa-solid fa-sparkles me-1" aria-hidden="true"></i>Auto-Configure Steps 1-4
                                    </button>
                                </div>
                            </div>
                        </div>
                    </details>

                    <div class="mb-4">
                        ${renderFlushAccordion({
                            id: 'ob-readiness-checklist',
                            items: [
                                {
                                    title: 'Core Directory & Class Arms',
                                    subtitle: 'Class levels, arm labels, and capacity limits',
                                    badge: 'Step 2',
                                    expanded: true,
                                    bodyHtml: '<p class="small text-muted-ink mb-0" style="line-height:1.6;">Automatically seeds your school\'s curriculum class levels into offline-ready class arms so teachers can admit students immediately without internet.</p>'
                                },
                                {
                                    title: 'Core Academics & Assessment Rubric',
                                    subtitle: 'Subjects, CA/Exam percentage weights & grading bands',
                                    badge: 'Step 3',
                                    expanded: false,
                                    bodyHtml: '<p class="small text-muted-ink mb-0" style="line-height:1.6;">Configures your active subjects and continuous assessment columns (totalling 100%) across gradebooks, master broadsheets, and printable A4 report cards.</p>'
                                },
                                {
                                    title: 'Termly Fees, Receipts & Optional CBT',
                                    subtitle: 'Offline fee schedule, instant receipt minting & lab exams',
                                    badge: 'Step 4',
                                    expanded: false,
                                    bodyHtml: '<p class="small text-muted-ink mb-0" style="line-height:1.6;">Sets up your termly fee schedule for append-only ledgers and optional Paystack split settlement or offline computer-based tests.</p>'
                                }
                            ]
                        })}
                    </div>

                    <div class="row g-3 mb-3">
                        <div class="col-md-6">
                            <label for="ob-motto" class="lobey-label">School Motto</label>
                            <input id="ob-motto" type="text" value="${escapeHtml(state.motto)}" placeholder="e.g. Excellence &amp; Integrity" class="form-control lobey-input" />
                        </div>
                        <div class="col-md-6">
                            <label for="ob-address" class="lobey-label">Campus Address *</label>
                            <input id="ob-address" type="text" value="${escapeHtml(state.address)}" placeholder="e.g. 12 Rayfield Road, Jos" class="form-control lobey-input" />
                        </div>
                        <div class="col-md-6">
                            <label for="ob-phone" class="lobey-label">Official Phone</label>
                            <input id="ob-phone" type="text" value="${escapeHtml(state.phone)}" placeholder="+234 800 000 0000" class="form-control lobey-input" />
                        </div>
                        <div class="col-md-6">
                            <label for="ob-email" class="lobey-label">Official Email</label>
                            <input id="ob-email" type="email" value="${escapeHtml(state.email)}" placeholder="info@school.edu" class="form-control lobey-input" />
                        </div>
                        <div class="col-md-6">
                            <label for="ob-sig-name" class="lobey-label">Principal / Signatory Name *</label>
                            <input id="ob-sig-name" type="text" value="${escapeHtml(state.signatory_name)}" placeholder="e.g. Dr. Grace Danjuma" class="form-control lobey-input" />
                        </div>
                        <div class="col-md-6">
                            <label for="ob-sig-title" class="lobey-label">Signatory Title</label>
                            <input id="ob-sig-title" type="text" value="${escapeHtml(state.signatory_title)}" class="form-control lobey-input" />
                        </div>
                        <div class="col-md-6">
                            <label for="ob-year" class="lobey-label">Active Academic Session</label>
                            <input id="ob-year" type="text" value="${escapeHtml(state.academic_year)}" placeholder="2026/2027" class="form-control lobey-input" />
                        </div>
                        <div class="col-md-6">
                            <label for="ob-term" class="lobey-label">Current Term / Semester</label>
                            <select id="ob-term" class="form-select lobey-input">
                                ${terms.map((t) => `<option value="${escapeHtml(t)}" ${t === state.term_label ? 'selected' : ''}>${escapeHtml(t)}</option>`).join('')}
                            </select>
                        </div>
                    </div>

                    <div class="surface-inset p-3 mt-3">
                        <label class="d-flex align-items-start gap-2 small text-white mb-0" style="cursor:pointer;">
                            <input type="checkbox" id="ob-prep-confirm" class="form-check-input mt-1" ${state.prep_confirmed ? 'checked' : ''} />
                            <span>I have my school's class structure, core subjects, and grading weights ready to initialize the Core Modules.</span>
                        </label>
                    </div>
                `,
                afterMount: (bodyEl, state, api) => {
                    const token = localStorage.getItem(`lobey_jwt_${tenant.id}`) || '';
                    const authHeaders = {
                        'Content-Type': 'application/json',
                        ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
                        ...(operator?.id ? { 'X-Lobey-Operator': operator.id } : {})
                    };

                    bodyEl.querySelector('#ob-mig-file')?.addEventListener('change', async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        try {
                            const parsed = await parseUploadedFile(file, { authHeaders });
                            if (!parsed.datasets || parsed.datasets.length === 0) {
                                toast.warning('No rows detected', 'That file did not contain readable rows.');
                                return;
                            }

                            const discoveredArms = new Map();
                            const discoveredSubjects = new Map();
                            const discoveredFees = [];
                            const stagedStudents = [];

                            for (const ds of parsed.datasets) {
                                const cls = classifyDataset(ds);
                                const map = autoMapColumns(ds.headers, ds.records, cls.entity);
                                const normRows = ds.records.map((r) => transformRecord(r, map, cls.entity));

                                if (cls.entity === 'class_arms') {
                                    normRows.forEach((a) => {
                                        if (!a.level_name) return;
                                        const k = `${a.level_name}|${a.arm_label}`.toLowerCase();
                                        discoveredArms.set(k, { stage_name: a.stage_name || 'General', level_name: a.level_name, arm_label: a.arm_label || 'A', capacity: a.capacity || 35, selected: true });
                                    });
                                } else if (cls.entity === 'subjects') {
                                    normRows.forEach((s) => {
                                        if (!s.name && !s.code) return;
                                        discoveredSubjects.set(s.code.toLowerCase(), { code: s.code, name: s.name, selected: true });
                                    });
                                } else if (cls.entity === 'fee_structures') {
                                    normRows.forEach((f) => {
                                        if (f.title && f.amount > 0) discoveredFees.push({ title: f.title, amount: f.amount });
                                    });
                                } else if (cls.entity === 'students') {
                                    normRows.forEach((st) => {
                                        if (!st.first_name || !st.last_name) return;
                                        stagedStudents.push(st);
                                        const k = `${st.class_level}|${st.arm}`.toLowerCase();
                                        if (!discoveredArms.has(k)) {
                                            discoveredArms.set(k, { stage_name: 'Imported', level_name: st.class_level, arm_label: st.arm || 'A', capacity: 40, selected: true });
                                        }
                                    });
                                }
                            }

                            const filePayload = buildFileConfigurationPayload(parsed);
                            filePayload.filename = file.name;

                            const patch = {
                                quickStartSummary: `Loaded ${file.name} (${parsed.format.toUpperCase()}): pre-filled ${discoveredArms.size} class arm(s), ${discoveredSubjects.size} subject(s), ${discoveredFees.length} fee item(s).`,
                                stagedFilePayload: filePayload
                            };
                            if (discoveredArms.size > 0) patch.classArms = Array.from(discoveredArms.values());
                            if (discoveredSubjects.size > 0) patch.subjects = Array.from(discoveredSubjects.values());
                            if (discoveredFees.length > 0) patch.feeItems = discoveredFees;
                            if (stagedStudents.length > 0) patch.stagedStudents = stagedStudents.slice(0, 1500);

                            api.setState(patch, { rerender: true });
                            toast.success('Migration file loaded', 'Click "1-Click Configure & Launch" or review the steps below.');
                        } catch (err) {
                            toast.error('Import parse failed', err.message);
                        }
                    });

                    bodyEl.querySelector('#ob-1click-launch-btn')?.addEventListener('click', async (e) => {
                        const btn = e.currentTarget;
                        if (!state.stagedFilePayload) {
                            toast.warning('Upload a file first', 'Select a CSV, JSON, or SQL file first.');
                            return;
                        }
                        setButtonLoading(btn, true, 'Configuring school...');
                        try {
                            const res = await fetch('/api/v1/onboarding/auto-configure', {
                                method: 'POST',
                                credentials: 'same-origin',
                                headers: authHeaders,
                                body: JSON.stringify({
                                    prompt: `1-Click Onboarding from ${state.stagedFilePayload.filename || 'uploaded file'}`,
                                    file_data: state.stagedFilePayload,
                                    operator_id: operator?.id || ''
                                })
                            });
                            const data = await res.json();
                            if (!res.ok) throw new Error(data.error || 'Failed to auto-configure school.');

                            await setMeta(SETUP_META_KEY(tenant.id), {
                                completed: true,
                                dismissed: false,
                                completed_at: Date.now(),
                                completedSteps: { preparation: true, directory: true, academics: true, modules: true }
                            });
                            toast.success('School onboarded!', `${data.applied_count || 'All'} configurations applied. Launching workspace...`);
                            setTimeout(() => {
                                window.location.href = '/';
                            }, 700);
                        } catch (err) {
                            toast.error('Onboarding failed', err.message);
                            setButtonLoading(btn, false);
                        }
                    });

                    bodyEl.querySelector('#ob-ai-run-btn')?.addEventListener('click', async (e) => {
                        const btn = e.currentTarget;
                        const prompt = bodyEl.querySelector('#ob-ai-prompt')?.value.trim() || '';
                        if (!prompt) {
                            toast.warning('Describe your school', 'Enter your classes, assessment split, or tuition fees first.');
                            return;
                        }
                        setButtonLoading(btn, true, 'Configuring...');
                        try {
                            const res = await fetch('/api/v1/onboarding/ai-assist', {
                                method: 'POST',
                                headers: authHeaders,
                                body: JSON.stringify({ prompt, operator_id: operator?.id || '' })
                            });
                            const data = await res.json();
                            if (!res.ok) throw new Error(data.error || 'Could not generate onboarding configuration.');

                            const cfg = data.config || {};
                            const patch = {
                                quickStartPrompt: prompt,
                                quickStartSummary: cfg.summary || data.note || 'Pre-filled Steps 1-4 from your description.'
                            };
                            if (cfg.motto) patch.motto = cfg.motto;
                            if (cfg.address) patch.address = cfg.address;
                            if (cfg.academic_year) patch.academic_year = cfg.academic_year;
                            if (cfg.term_label) patch.term_label = cfg.term_label;
                            if (cfg.currency) patch.currency = cfg.currency;
                            if (Array.isArray(cfg.classArms) && cfg.classArms.length > 0) patch.classArms = cfg.classArms;
                            if (Array.isArray(cfg.subjects) && cfg.subjects.length > 0) patch.subjects = cfg.subjects;
                            if (Array.isArray(cfg.assessmentCols) && cfg.assessmentCols.length > 0) patch.assessmentCols = cfg.assessmentCols;
                            if (Array.isArray(cfg.feeItems) && cfg.feeItems.length > 0) patch.feeItems = cfg.feeItems;
                            if (typeof cfg.enable_cbt === 'boolean') patch.enable_cbt = cfg.enable_cbt;
                            if (typeof cfg.enable_bursary === 'boolean') patch.enable_bursary = cfg.enable_bursary;

                            api.setState(patch, { rerender: true });
                            toast.success('Wizard pre-filled', patch.quickStartSummary);
                        } catch (err) {
                            toast.error('AI onboarding failed', err.message);
                            setButtonLoading(btn, false);
                        }
                    });
                },
                collect: (bodyEl) => ({
                    motto: bodyEl.querySelector('#ob-motto')?.value.trim() || '',
                    address: bodyEl.querySelector('#ob-address')?.value.trim() || '',
                    phone: bodyEl.querySelector('#ob-phone')?.value.trim() || '',
                    email: bodyEl.querySelector('#ob-email')?.value.trim() || '',
                    signatory_name: bodyEl.querySelector('#ob-sig-name')?.value.trim() || '',
                    signatory_title: bodyEl.querySelector('#ob-sig-title')?.value.trim() || 'Principal / Head of School',
                    academic_year: bodyEl.querySelector('#ob-year')?.value.trim() || '2026/2027',
                    term_label: bodyEl.querySelector('#ob-term')?.value || terms[0],
                    prep_confirmed: Boolean(bodyEl.querySelector('#ob-prep-confirm')?.checked)
                }),
                validate: (state, bodyEl) => {
                    if (!state.address) {
                        setFieldError(bodyEl.querySelector('#ob-address'), 'Enter your school campus address for official report cards and receipts.');
                        return false;
                    }
                    clearFieldError(bodyEl.querySelector('#ob-address'));
                    if (!state.signatory_name) {
                        setFieldError(bodyEl.querySelector('#ob-sig-name'), 'Enter the Principal or Authorized Signatory name.');
                        return false;
                    }
                    clearFieldError(bodyEl.querySelector('#ob-sig-name'));
                    if (!state.prep_confirmed) {
                        return 'Check the readiness confirmation box to begin setting up Core Modules.';
                    }
                    return true;
                }
            },

            // ================================================================
            // STEP 2 - Core Module: Student Directory & Class Arms
            // ================================================================
            {
                id: 'directory',
                label: '2. Core Directory',
                title: 'Configure Core Directory: Class Arms',
                subtitle: `Pre-populated from ${curr.name || 'your curriculum preset'}. Activate the class arms your school runs this session.`,
                render: (state) => `
                    <div class="d-flex justify-content-between align-items-center mb-2">
                        <span class="lobey-label mb-0">Active Class Arms</span>
                        <span class="small text-subtle-ink">${state.classArms.filter((c) => c.selected).length} selected</span>
                    </div>
                    <div class="row g-2 mb-3">
                        ${state.classArms.map((c, idx) => `
                            <div class="col-6 col-md-4">
                                <label class="lobey-option-card py-2 px-3 d-flex align-items-center gap-2 ${c.selected ? 'selected' : ''}">
                                    <input type="checkbox" class="form-check-input mt-0" data-arm-idx="${idx}" ${c.selected ? 'checked' : ''} />
                                    <div class="min-w-0">
                                        <div class="small fw-medium text-white text-truncate">${escapeHtml(c.level_name)} ${escapeHtml(c.arm_label)}</div>
                                        <div class="text-subtle-ink text-truncate" style="font-size:0.72rem;">${escapeHtml(c.stage_name)} \u00b7 Cap ${c.capacity || 35}</div>
                                    </div>
                                </label>
                            </div>
                        `).join('')}
                    </div>

                    <div class="surface-inset p-3">
                        <div class="small fw-medium text-white mb-2">Add Custom Class Arm</div>
                        <div class="d-flex flex-wrap gap-2">
                            <input id="custom-arm-level" type="text" placeholder="Class level (e.g. JSS 1)" class="form-control lobey-input form-control-sm flex-grow-1" style="min-width:160px;" />
                            <input id="custom-arm-label" type="text" placeholder="Arm (e.g. Gold)" class="form-control lobey-input form-control-sm" style="max-width: 130px;" />
                            <input id="custom-arm-cap" type="number" min="5" max="200" value="35" placeholder="Cap" class="form-control lobey-input form-control-sm" style="max-width: 90px;" />
                            <button type="button" id="add-custom-arm-btn" class="btn btn-ghost-minimal btn-sm px-3 text-nowrap">Add Class</button>
                        </div>
                    </div>
                `,
                afterMount: (bodyEl, state, api) => {
                    bodyEl.querySelectorAll('[data-arm-idx]').forEach((cb) => {
                        cb.addEventListener('change', () => {
                            state.classArms[Number(cb.dataset.armIdx)].selected = cb.checked;
                            api.setState({ classArms: state.classArms }, { rerender: true });
                        });
                    });
                    bodyEl.querySelector('#add-custom-arm-btn')?.addEventListener('click', () => {
                        const lvl = bodyEl.querySelector('#custom-arm-level')?.value.trim() ?? '';
                        const arm = bodyEl.querySelector('#custom-arm-label')?.value.trim() || 'A';
                        const cap = Math.max(5, Number(bodyEl.querySelector('#custom-arm-cap')?.value) || 35);
                        if (!lvl) return;
                        state.classArms.push({ stage_name: 'Custom', level_name: lvl, arm_label: arm, capacity: cap, selected: true });
                        api.setState({ classArms: state.classArms }, { rerender: true });
                    });
                },
                validate: (state) => {
                    if (!state.classArms.some((c) => c.selected)) {
                        return 'Select or add at least one class arm to initialize the Core Directory module.';
                    }
                    return true;
                }
            },

            // ================================================================
            // STEP 3 - Core Module: Academics (Subjects + CA/Exam Weights)
            // ================================================================
            {
                id: 'academics',
                label: '3. Core Academics',
                title: 'Configure Core Academics: Subjects & Assessment Weights',
                subtitle: 'Confirm your taught subjects and ensure Continuous Assessment + Exam weights add up to exactly 100%.',
                render: (state) => {
                    const weightSum = (state.assessmentCols || []).reduce((s, c) => s + (Number(c.max) || 0), 0);
                    return `
                        <div class="mb-4">
                            <div class="d-flex justify-content-between align-items-center mb-2">
                                <span class="lobey-label mb-0">Core Subjects</span>
                                <span class="small text-subtle-ink">${state.subjects.filter((s) => s.selected).length} selected</span>
                            </div>
                            <div class="d-flex flex-wrap gap-2 mb-3">
                                ${state.subjects.map((s, idx) => `
                                    <label class="step-pill ${s.selected ? 'active' : ''}" style="cursor:pointer;">
                                        <input type="checkbox" class="form-check-input d-none" data-subj-idx="${idx}" ${s.selected ? 'checked' : ''} />
                                        <span class="font-mono-subtle me-1">${escapeHtml(s.code)}</span> ${escapeHtml(s.name)}
                                    </label>
                                `).join('')}
                            </div>
                            <div class="d-flex gap-2">
                                <input id="custom-subj-code" type="text" placeholder="Code (e.g. BIO)" maxlength="10" class="form-control lobey-input form-control-sm font-mono-subtle" style="max-width: 130px;" />
                                <input id="custom-subj-name" type="text" placeholder="Subject name (e.g. Biology)" class="form-control lobey-input form-control-sm" />
                                <button type="button" id="add-custom-subj-btn" class="btn btn-ghost-minimal btn-sm px-3 text-nowrap">Add Subject</button>
                            </div>
                        </div>

                        <div class="section-divider pt-4">
                            <div class="d-flex justify-content-between align-items-center mb-2">
                                <span class="lobey-label mb-0">Assessment &amp; Exam Weights (Must sum to 100%)</span>
                                <span id="ob-weight-sum" class="lobey-pill ${weightSum === 100 ? 'text-success' : 'text-danger'}">Total: ${weightSum}%</span>
                            </div>
                            <div class="d-flex flex-column gap-2 mb-3">
                                ${(state.assessmentCols || []).map((col, idx) => `
                                    <div class="d-flex gap-2 align-items-center">
                                        <input type="text" data-col-label="${idx}" value="${escapeHtml(col.label)}" placeholder="Column label (e.g. 1st CA)" class="form-control form-control-sm lobey-input" />
                                        <input type="number" min="1" max="100" data-col-max="${idx}" value="${Number(col.max) || 0}" class="form-control form-control-sm lobey-input font-mono-subtle text-center" style="max-width: 100px;" />
                                        <button type="button" class="btn btn-ghost-minimal btn-sm px-2" data-del-col="${idx}" ${state.assessmentCols.length <= 1 ? 'disabled' : ''} aria-label="Remove column">
                                            <i class="fa-solid fa-trash-can" aria-hidden="true"></i>
                                        </button>
                                    </div>
                                `).join('')}
                            </div>
                            <button type="button" id="ob-add-col-btn" class="btn btn-ghost-minimal btn-sm">
                                <i class="fa-solid fa-plus me-1" aria-hidden="true"></i>Add Assessment Column
                            </button>
                        </div>
                    `;
                },
                afterMount: (bodyEl, state, api) => {
                    bodyEl.querySelectorAll('[data-subj-idx]').forEach((cb) => {
                        cb.addEventListener('change', () => {
                            state.subjects[Number(cb.dataset.subjIdx)].selected = cb.checked;
                            api.setState({ subjects: state.subjects }, { rerender: true });
                        });
                    });
                    bodyEl.querySelector('#add-custom-subj-btn')?.addEventListener('click', () => {
                        const code = bodyEl.querySelector('#custom-subj-code')?.value.trim().toUpperCase() ?? '';
                        const name = bodyEl.querySelector('#custom-subj-name')?.value.trim() ?? '';
                        if (!code || !name) return;
                        state.subjects.push({ code, name, selected: true });
                        api.setState({ subjects: state.subjects }, { rerender: true });
                    });
                    const recalcWeights = () => {
                        let sum = 0;
                        bodyEl.querySelectorAll('[data-col-max]').forEach((el) => { sum += Number(el.value) || 0; });
                        const badge = bodyEl.querySelector('#ob-weight-sum');
                        if (badge) {
                            badge.textContent = `Total: ${sum}%`;
                            badge.classList.toggle('text-success', sum === 100);
                            badge.classList.toggle('text-danger', sum !== 100);
                        }
                    };
                    bodyEl.querySelectorAll('[data-col-max]').forEach((el) => el.addEventListener('input', recalcWeights));
                    bodyEl.querySelector('#ob-add-col-btn')?.addEventListener('click', () => {
                        const cols = [...state.assessmentCols, { key: `ca_${state.assessmentCols.length + 1}`, label: 'New Assessment', max: 10 }];
                        api.setState({ assessmentCols: cols }, { rerender: true });
                    });
                    bodyEl.querySelectorAll('[data-del-col]').forEach((btn) => {
                        btn.addEventListener('click', () => {
                            state.assessmentCols.splice(Number(btn.dataset.delCol), 1);
                            api.setState({ assessmentCols: state.assessmentCols }, { rerender: true });
                        });
                    });
                },
                collect: (bodyEl, state) => {
                    const cols = [];
                    bodyEl.querySelectorAll('[data-col-label]').forEach((el) => {
                        const idx = Number(el.dataset.colLabel);
                        const maxEl = bodyEl.querySelector(`[data-col-max="${idx}"]`);
                        const label = el.value.trim();
                        const key = state.assessmentCols[idx]?.key || label.toLowerCase().replace(/[^a-z0-9]+/g, '_') || `col_${idx + 1}`;
                        if (label) cols.push({ key, label, max: Math.max(0, Number(maxEl?.value) || 0) });
                    });
                    return { assessmentCols: cols };
                },
                validate: (state) => {
                    if (!state.subjects.some((s) => s.selected)) {
                        return 'Select or add at least one core subject.';
                    }
                    const sum = (state.assessmentCols || []).reduce((s, c) => s + (Number(c.max) || 0), 0);
                    if (!state.assessmentCols.length || sum !== 100) {
                        return `Assessment weights must total exactly 100% (currently ${sum}%).`;
                    }
                    return true;
                }
            },

            // ================================================================
            // STEP 4 - Termly Fee Structure & Module Activation
            // ================================================================
            {
                id: 'fees_modules',
                label: '4. Fees & Modules',
                title: 'Configure termly fees & activate modules',
                subtitle: 'Prepare your school fee schedule and choose which starter modules to activate immediately.',
                render: (state) => {
                    const total = state.feeItems.reduce((sum, f) => sum + (Number(f.amount) || 0), 0);
                    return `
                        <div class="row g-3 mb-3 align-items-end">
                            <div class="col-md-4">
                                <label for="setup-currency" class="lobey-label">School Currency</label>
                                <select id="setup-currency" class="form-select lobey-input">
                                    ${['NGN', 'USD', 'GBP', 'GHS', 'KES'].map((c) => `<option value="${c}" ${c === state.currency ? 'selected' : ''}>${c}</option>`).join('')}
                                </select>
                            </div>
                            <div class="col-md-8 text-md-end">
                                <span class="small text-muted-ink">Termly Bill Total: <strong class="text-white" id="setup-fee-total">${escapeHtml(formatCurrency(total, state.currency))}</strong></span>
                            </div>
                        </div>

                        <div class="d-flex flex-column gap-2 mb-3">
                            ${state.feeItems.map((item, idx) => `
                                <div class="d-flex gap-2 align-items-center">
                                    <input type="text" data-fee-title="${idx}" value="${escapeHtml(item.title)}" placeholder="Fee title" class="form-control form-control-sm lobey-input" />
                                    <input type="number" min="0" step="0.01" data-fee-amount="${idx}" value="${Number(item.amount) || 0}" class="form-control form-control-sm lobey-input font-mono-subtle" style="max-width: 150px;" />
                                    <button type="button" class="btn btn-ghost-minimal btn-sm px-2" data-remove-fee="${idx}" aria-label="Remove fee item">
                                        <i class="fa-solid fa-trash-can" aria-hidden="true"></i>
                                    </button>
                                </div>
                            `).join('')}
                        </div>

                        <button type="button" id="setup-add-fee-btn" class="btn btn-ghost-minimal btn-sm mb-4">
                            <i class="fa-solid fa-plus me-1" aria-hidden="true"></i>Add Fee Item
                        </button>

                        <div class="section-divider pt-4">
                            <div class="small fw-semibold text-white mb-2">Starter Modules &amp; Optional Paystack Keys</div>
                            <div class="row g-2 mb-3">
                                <div class="col-md-6">
                                    <label class="wb-toggle-row">
                                        <span class="small text-white"><i class="fa-solid fa-laptop-code me-2 text-muted-ink"></i>CBT &amp; Offline Exams</span>
                                        <span class="form-check form-switch mb-0">
                                            <input class="form-check-input" type="checkbox" id="ob-en-cbt" ${state.enable_cbt ? 'checked' : ''} />
                                        </span>
                                    </label>
                                </div>
                                <div class="col-md-6">
                                    <label class="wb-toggle-row">
                                        <span class="small text-white"><i class="fa-solid fa-vault me-2 text-muted-ink"></i>Bursary Fee Ledger</span>
                                        <span class="form-check form-switch mb-0">
                                            <input class="form-check-input" type="checkbox" id="ob-en-bursary" ${state.enable_bursary ? 'checked' : ''} />
                                        </span>
                                    </label>
                                </div>
                            </div>

                            <div class="surface-inset p-3">
                                <div class="small fw-medium text-white mb-2">Paystack Online Checkout (Optional \u2014 can be added later in App Store)</div>
                                <div class="row g-2">
                                    <div class="col-md-6">
                                        <input id="setup-psk-pub" type="text" value="${escapeHtml(state.paystack_public_key)}" placeholder="pk_live_..." class="form-control form-control-sm lobey-input font-mono-subtle" ${!navigator.onLine ? 'disabled' : ''} />
                                    </div>
                                    <div class="col-md-6">
                                        <input id="setup-psk-sec" type="password" value="${escapeHtml(state.paystack_secret_key)}" placeholder="sk_live_..." class="form-control form-control-sm lobey-input font-mono-subtle" ${!navigator.onLine ? 'disabled' : ''} />
                                    </div>
                                </div>
                            </div>
                        </div>
                    `;
                },
                afterMount: (bodyEl, state, api) => {
                    const recalc = () => {
                        let sum = 0;
                        bodyEl.querySelectorAll('[data-fee-amount]').forEach((el) => { sum += Number(el.value) || 0; });
                        const cur = bodyEl.querySelector('#setup-currency')?.value || state.currency;
                        const totalEl = bodyEl.querySelector('#setup-fee-total');
                        if (totalEl) totalEl.textContent = formatCurrency(sum, cur);
                    };
                    bodyEl.querySelectorAll('[data-fee-amount], #setup-currency').forEach((el) => {
                        el.addEventListener('input', recalc);
                        el.addEventListener('change', recalc);
                    });
                    bodyEl.querySelector('#setup-add-fee-btn')?.addEventListener('click', () => {
                        state.feeItems.push({ title: '', amount: 0 });
                        api.setState({ feeItems: state.feeItems }, { rerender: true });
                    });
                    bodyEl.querySelectorAll('[data-remove-fee]').forEach((btn) => {
                        btn.addEventListener('click', () => {
                            state.feeItems.splice(Number(btn.dataset.removeFee), 1);
                            api.setState({ feeItems: state.feeItems }, { rerender: true });
                        });
                    });
                },
                collect: (bodyEl) => {
                    const items = [];
                    bodyEl.querySelectorAll('[data-fee-title]').forEach((titleEl) => {
                        const idx = Number(titleEl.dataset.feeTitle);
                        const amtEl = bodyEl.querySelector(`[data-fee-amount="${idx}"]`);
                        if (titleEl.value.trim()) {
                            items.push({ title: titleEl.value.trim(), amount: Math.max(0, Number(amtEl?.value) || 0) });
                        }
                    });
                    return {
                        currency: bodyEl.querySelector('#setup-currency')?.value || 'NGN',
                        feeItems: items,
                        enable_cbt: Boolean(bodyEl.querySelector('#ob-en-cbt')?.checked),
                        enable_bursary: Boolean(bodyEl.querySelector('#ob-en-bursary')?.checked),
                        paystack_public_key: bodyEl.querySelector('#setup-psk-pub')?.value.trim() || '',
                        paystack_secret_key: bodyEl.querySelector('#setup-psk-sec')?.value.trim() || ''
                    };
                },
                validate: (state, bodyEl) => {
                    if (!state.feeItems.length || state.feeItems.every((f) => f.amount <= 0)) {
                        return 'Add at least one fee item with an amount greater than 0.';
                    }
                    if (state.paystack_secret_key && !state.paystack_public_key) {
                        setFieldError(bodyEl.querySelector('#setup-psk-pub'), 'Enter the matching Paystack Public Key.');
                        return false;
                    }
                    clearFieldError(bodyEl.querySelector('#setup-psk-pub'));
                    return true;
                }
            },

            // ================================================================
            // STEP 5 - Final Verification & Launch Lobey OS
            // ================================================================
            {
                id: 'launch',
                label: '5. Launch OS',
                title: 'Review core setup & launch workspace',
                subtitle: 'Verify your school preparation and core module settings below. Everything saves offline-first and syncs across all school terminals.',
                nextLabel: 'Complete Core Setup & Launch OS',
                render: (state, api) => {
                    const selectedArms = state.classArms.filter((c) => c.selected).length;
                    const selectedSubjs = state.subjects.filter((s) => s.selected).length;
                    const totalFees = state.feeItems.reduce((s, f) => s + (Number(f.amount) || 0), 0);
                    const weightsDesc = (state.assessmentCols || []).map((c) => `${c.label} (${c.max}%)`).join(' + ');

                    return api.renderReviewSummary([
                        {
                            title: 'School Identity & Calendar',
                            editStepIndex: 0,
                            rows: [
                                { label: 'Campus Address', value: state.address },
                                { label: 'Authorized Signatory', value: `${state.signatory_name} (${state.signatory_title})` },
                                { label: 'Active Session', value: `${state.academic_year} \u00b7 ${state.term_label}` }
                            ]
                        },
                        {
                            title: 'Core Directory & Academics',
                            editStepIndex: 1,
                            rows: [
                                { label: 'Class Arms', value: `${selectedArms} active class arms` },
                                { label: 'Core Subjects', value: `${selectedSubjs} core subjects` },
                                { label: 'Assessment Weights', value: weightsDesc }
                            ]
                        },
                        {
                            title: 'Termly Fees & Modules',
                            editStepIndex: 3,
                            rows: [
                                { label: 'Fee Structure', value: `${state.feeItems.length} items \u00b7 ${formatCurrency(totalFees, state.currency)}` },
                                { label: 'Starter Apps', value: [state.enable_cbt ? 'CBT Exams' : null, state.enable_bursary ? 'Bursary Ledger' : null, state.paystack_public_key ? 'Paystack' : null].filter(Boolean).join(', ') || 'Core Modules Only' }
                            ]
                        }
                    ]);
                }
            }
        ],
        onComplete: async (state, api) => {
            const now = Date.now();
            const selectedArms = state.classArms.filter((c) => c.selected);
            const selectedSubjects = state.subjects.filter((s) => s.selected);

            const armRecords = selectedArms.map((a) => ({
                id: crypto.randomUUID(),
                tenant_id: tenant.id,
                stage_name: a.stage_name,
                level_name: a.level_name,
                arm_label: a.arm_label,
                capacity: a.capacity || 35,
                updated_at: now,
                is_deleted: 0
            }));

            const subjRecords = selectedSubjects.map((s) => ({
                id: crypto.randomUUID(),
                tenant_id: tenant.id,
                code: s.code,
                name: s.name,
                stage_scope: 'ALL',
                updated_at: now,
                is_deleted: 0
            }));

            const feeRecords = state.feeItems.map((f) => ({
                id: crypto.randomUUID(),
                tenant_id: tenant.id,
                class_arm_id: null,
                academic_year: state.academic_year,
                term_label: state.term_label,
                title: f.title,
                amount: Number(f.amount) || 0,
                updated_at: now,
                is_deleted: 0
            }));

            const onboardingPayload = {
                completed: true,
                completed_at: now,
                completed_by: operator?.id || 'school_owner',
                prepared_modules: ['core_directory', 'core_academics', ...(state.enable_cbt ? ['cbt_exams'] : []), ...(state.enable_bursary ? ['bursary_ledger'] : [])]
            };

            // Atomic local IndexedDB commit
            await db.transaction('rw', db.class_arms, db.subjects, db.fee_structures, db.meta, db.tenants, async () => {
                if (armRecords.length) await db.class_arms.bulkPut(armRecords);
                if (subjRecords.length) await db.subjects.bulkPut(subjRecords);
                if (feeRecords.length) await db.fee_structures.bulkPut(feeRecords);
                await db.meta.put({ key: `bursary_currency_${tenant.id}`, value: state.currency });
                await db.meta.put({
                    key: SETUP_META_KEY(tenant.id),
                    value: {
                        completed: true,
                        dismissed: false,
                        completed_at: now,
                        completedSteps: { preparation: true, directory: true, academics: true, modules: true }
                    }
                });
                const cachedT = await db.tenants.get(tenant.id);
                if (cachedT) {
                    await db.tenants.put({ ...cachedT, onboarding_status: onboardingPayload });
                }
            });
            tenant.onboarding_status = onboardingPayload;

            // Queue into offline sync_outbox
            for (const arm of armRecords) {
                await enqueueMutation({
                    tenantId: tenant.id, userId: operator.id, moduleSlug: 'core_directory',
                    entityTable: 'class_arms', entityId: arm.id, action: 'upsert', payload: arm,
                    label: `Class arm ${arm.level_name} ${arm.arm_label}`
                });
            }
            for (const subj of subjRecords) {
                await enqueueMutation({
                    tenantId: tenant.id, userId: operator.id, moduleSlug: 'core_academics',
                    entityTable: 'subjects', entityId: subj.id, action: 'upsert', payload: subj,
                    label: `Subject ${subj.name}`
                });
            }
            for (const fee of feeRecords) {
                await enqueueMutation({
                    tenantId: tenant.id, userId: operator.id, moduleSlug: 'bursary_ledger',
                    entityTable: 'fee_structures', entityId: fee.id, action: 'upsert', payload: fee,
                    label: `Fee structure ${fee.title}`
                });
            }

            // If students were staged via Quick-Start file upload, admit them offline + enqueue sync
            if (Array.isArray(state.stagedStudents) && state.stagedStudents.length > 0) {
                const armByKey = new Map(armRecords.map((a) => [`${a.level_name}|${a.arm_label}`.toLowerCase(), a]));
                const fallbackArm = armRecords[0];
                let seq = 1;
                const stagedStuRows = [];
                for (const st of state.stagedStudents) {
                    if (!st.first_name || !st.last_name) continue;
                    const armMatch = armByKey.get(`${st.class_level}|${st.arm}`.toLowerCase()) || fallbackArm;
                    if (!armMatch) continue;
                    const stuRec = {
                        id: crypto.randomUUID(),
                        tenant_id: tenant.id,
                        admission_no: st.admission_no || `STD-${String(seq++).padStart(4, '0')}`,
                        first_name: st.first_name,
                        last_name: st.last_name,
                        gender: st.gender || 'M',
                        date_of_birth: st.date_of_birth || null,
                        class_arm_id: armMatch.id,
                        guardian_name: st.guardian_name || null,
                        guardian_phone: st.guardian_phone || null,
                        status: 'active',
                        updated_at: now,
                        is_deleted: 0
                    };
                    stagedStuRows.push(stuRec);
                }
                if (stagedStuRows.length > 0) {
                    await db.students.bulkPut(stagedStuRows);
                    for (const stu of stagedStuRows) {
                        await enqueueMutation({
                            tenantId: tenant.id, userId: operator.id, moduleSlug: 'core_directory',
                            entityTable: 'students', entityId: stu.id, action: 'upsert', payload: stu,
                            label: `Onboarding import ${stu.admission_no}`
                        });
                    }
                }
            }

            // Persist branding, academic calendar, assessment weights, onboarding_status, & starter modules on server
            if (navigator.onLine) {
                const token = localStorage.getItem(`lobey_jwt_${tenant.id}`) || '';
                const headers = {
                    'Content-Type': 'application/json',
                    ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
                    ...(operator?.id ? { 'X-Lobey-Operator': operator.id } : {})
                };
                try {
                    await fetch('/api/v1/settings/save', {
                        method: 'POST',
                        headers,
                        body: JSON.stringify({
                            operator_id: operator.id,
                            document_branding: {
                                ...existingBrand,
                                motto: state.motto,
                                address: state.address,
                                phone: state.phone,
                                email: state.email,
                                signatory_name: state.signatory_name,
                                signatory_title: state.signatory_title
                            },
                            academic_calendar: {
                                current_session: state.academic_year,
                                active_term: state.term_label,
                                labels: terms
                            },
                            academic_weights: { columns: state.assessmentCols },
                            onboarding_status: onboardingPayload
                        })
                    });

                    if (state.enable_cbt) {
                        await fetch('/api/v1/marketplace/configure', {
                            method: 'POST',
                            headers,
                            body: JSON.stringify({ operator_id: operator.id, module_slug: 'cbt_exams', is_enabled: true, public_settings: {}, secrets: {} })
                        }).catch(() => null);
                    }
                    if (state.enable_bursary) {
                        await fetch('/api/v1/marketplace/configure', {
                            method: 'POST',
                            headers,
                            body: JSON.stringify({
                                operator_id: operator.id,
                                module_slug: 'bursary_ledger',
                                is_enabled: true,
                                public_settings: { currency: state.currency, receipt_prefix: 'RCT' },
                                secrets: {}
                            })
                        }).catch(() => null);
                    }
                    if (state.paystack_public_key || state.paystack_secret_key) {
                        await fetch('/api/v1/marketplace/configure', {
                            method: 'POST',
                            headers,
                            body: JSON.stringify({
                                operator_id: operator.id,
                                module_slug: 'paystack_gateway',
                                is_enabled: true,
                                public_settings: { public_key: state.paystack_public_key, subaccount_code: state.paystack_subaccount || '' },
                                secrets: state.paystack_secret_key ? { secret_key: state.paystack_secret_key } : {}
                            })
                        }).catch(() => null);
                    }

                    const bootRes = await fetch('/api/v1/bootstrap');
                    if (bootRes.ok) {
                        const boot = await bootRes.json();
                        await cacheTenantBootstrap(boot.tenant, boot.server_time_ms);
                        Object.assign(tenant, boot.tenant);
                    }
                } catch (err) {
                    console.warn('[Onboarding] Server sync deferred to outbox:', err);
                }
            }

            await api.clearPersisted();
            toast.success('School onboarding complete', `${tenant.school_name} is ready \u2014 launching Lobey OS.`);
            onDone?.();
        }
    });

    await wizard.init();
}
