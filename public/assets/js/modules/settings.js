import { cacheTenantBootstrap } from '../db.js';
import { getActiveCalendar } from './academic-session.js';
import { escapeHtml, formatCurrency, setButtonLoading, renderOfflineGuardrail, applySchoolFavicon, renderCollapsibleSection, bindCollapsibleSections } from '../ui/components.js';
import { ModalManager } from '../ui/disclosure.js';
import { renderSettingsSkeleton } from '../ui/skeletons.js';
import {
    mountRichTextEditor,
    DOCUMENT_MERGE_TOKENS
} from '../ui/rich-editor.js';
import {
    bindSortableList,
    arrayMove,
    bindFileDropzone
} from '../ui/drag-drop.js';
import {
    normalizeDocumentBranding,
    buildSharedDocumentCss,
    buildReceiptSheetMarkup,
    buildSingleReportCardSheetMarkup,
    buildOfficialLetterSheetMarkup,
    DEFAULT_RECEIPT_BLOCKS,
    DEFAULT_REPORT_CARD_BLOCKS
} from '../ui/document-templates.js';
import { toast } from '../ui/notifications.js';
import { renderIcon } from '../ui/icons.js';
import { openMenu, openSlideOver } from '../ui/overlays.js';
import { renderWebsiteBuilder } from './website-builder.js';
import {
    renderAcademicGradingConfig,
    renderCredentialsVaultConfig,
    renderGeneralSystemConfig,
    openDataPortabilitySlideOver
} from './system-config.js';
import { renderControlsSuite } from './controls-suite.js';
import { renderAiConfigAssistant } from './ai-config-assistant.js';
import { showPurchaseModal, loadTokenBalance } from './ai-token-manager.js';
import { getActiveTerminalOperator } from '../terminal-switcher.js';

async function refreshTenantCache(tenant) {
    const bootRes = await fetch('/api/v1/bootstrap');
    if (bootRes.ok) {
        const bootPayload = await bootRes.json();
        await cacheTenantBootstrap(bootPayload.tenant, bootPayload.server_time_ms);
        Object.assign(tenant, bootPayload.tenant);
    }
}

function readImageFileAsDataUrl(file, maxKb = 512) {
    return new Promise((resolve, reject) => {
        if (!file) return reject(new Error('No file provided.'));
        if (file.size > maxKb * 1024) {
            toast.warning('Large image selected', `Keep branding images under ${maxKb} KB for fast offline sync.`);
        }
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('Could not read image file.'));
        reader.onload = () => resolve(String(reader.result || ''));
        reader.readAsDataURL(file);
    });
}

const RECEIPT_FIELD_OPTIONS = [
    ['show_admission_no', 'Admission No.'],
    ['show_class_arm', 'Class Arm'],
    ['show_session_term', 'Session & Term'],
    ['show_description', 'Payment Description'],
    ['show_channel', 'Payment Channel'],
    ['show_reference', 'Transaction Ref'],
    ['show_issued_date', 'Issued Timestamp'],
    ['show_balance_after', 'Balance Remaining'],
    ['show_paid_stamp', 'PAID Stamp Badge'],
    ['show_signature_line', 'Signature Block']
];

const RC_PROFILE_FIELD_OPTIONS = [
    ['show_admission_no', 'Admission No.'],
    ['show_class_arm', 'Class Arm'],
    ['show_position', 'Class Position'],
    ['show_average', 'Overall Average'],
    ['show_total_score', 'Total Points'],
    ['show_attendance', 'Attendance Summary'],
    ['show_curriculum', 'Curriculum Code']
];

const RC_TABLE_COL_OPTIONS = [
    ['show_ca_breakdown', 'CA / Exam Breakdown'],
    ['show_class_avg', 'Class Average'],
    ['show_high_low', 'Highest / Lowest'],
    ['show_subject_pos', 'Subject Position'],
    ['show_grade', 'Grade Letter'],
    ['show_subject_remark', 'Subject Remark']
];

const RC_EXTRA_OPTIONS = [
    ['show_grading_key', 'Grading Scale Legend'],
    ['show_teacher_remark', "Class Teacher's Remark"],
    ['show_principal_remark', "Principal's Remark"],
    ['show_next_term_date', 'Next Term Resumption'],
    ['show_signature_line', 'Signature Block']
];

export async function renderSettingsWorkspace(container, tenant, { initialTab = 'plan', operator = null, onTenantUpdated = null } = {}) {
    const VALID_TABS = ['plan', 'controls', 'academics', 'ai_config', 'credentials', 'general', 'branding', 'website'];
    let activeTab = VALID_TABS.includes(initialTab) ? initialTab : 'plan';
    let brandingSubtab = 'identity'; // 'identity' | 'receipt' | 'report_card' | 'letter'
    let previewDocType = 'receipt';  // 'receipt' | 'report_card' | 'letter'
    let expandedCustomBlockId = null;
    let activeEditors = [];
    let billingCycle = tenant.plan?.billing_cycle === 'annual' ? 'annual' : 'termly';
    const fallbackPlans = tenant.plan ? [{
        slug: tenant.plan.slug || 'starter',
        name: tenant.plan.name || 'Starter',
        tagline: tenant.plan.tagline || 'Active school plan (cached locally).',
        price_termly: Number(tenant.plan.price_termly || 0),
        currency: tenant.plan.currency || 'NGN',
        max_students: tenant.plan.max_students ?? null,
        allowed_modules: tenant.plan.allowed_modules || [],
        highlights: tenant.plan.highlights || []
    }] : [];
    let plansData = {
        current_plan: tenant.plan?.slug || 'starter',
        billing_cycle: billingCycle,
        plan_expires_at: tenant.plan?.plan_expires_at || null,
        usage: null,
        plans: fallbackPlans
    };

    container.innerHTML = renderSettingsSkeleton(activeTab);

    async function loadPlansData() {
        if (!navigator.onLine) return;
        try {
            const plansRes = await fetch('/api/v1/billing/plans');
            if (plansRes.ok) {
                plansData = await plansRes.json();
                if (plansData.billing_cycle === 'annual' || plansData.billing_cycle === 'termly') {
                    billingCycle = plansData.billing_cycle;
                }
            }
        } catch {
            // Keep cached plan details gracefully when offline
        }
    }

    await loadPlansData();

    const branding = normalizeDocumentBranding(tenant.document_branding || {});

    function destroyEditors() {
        activeEditors.forEach((ed) => ed?.destroy?.());
        activeEditors = [];
    }

    function buildSampleData() {
        const { currentSession, activeTerm: term } = getActiveCalendar(tenant);
        const columns = tenant.curriculum?.assessments?.columns || [
            { key: 'ca1', label: '1st CA', max: 20 },
            { key: 'ca2', label: '2nd CA', max: 20 },
            { key: 'exam', label: 'Exam', max: 60 }
        ];
        const today = new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
        const sampleReceiptEntry = {
            id: 'preview-entry',
            receipt_no: 'RCT-2026-0142',
            academic_year: currentSession,
            term_label: term,
            title: 'Tuition & Development Levy',
            payment_channel: 'bank_transfer',
            external_reference: 'TRF-8841209',
            amount: 85000,
            created_at_ms: Date.now()
        };
        const sampleReport = {
            student: { first_name: 'Adaeze', last_name: 'Okafor', admission_no: 'STD-0014' },
            classLabel: 'JSS 2 Gold',
            classSize: 28,
            rank: 2,
            average: 86.4,
            totalPoints: 259,
            overallGrade: { grade: 'A', remark: 'Outstanding performance across all subjects.' },
            attPresent: 56,
            attAbsent: 2,
            teacherRemark: 'Consistently attentive and helpful to classmates.',
            principalRemark: '',
            rows: [
                {
                    subjectName: 'Mathematics',
                    scores: Object.fromEntries(columns.map((c, idx) => [c.key, idx === columns.length - 1 ? Math.round(c.max * 0.88) : Math.round(c.max * 0.9)])),
                    total: 89,
                    classAvg: 74.2,
                    highest: 94,
                    lowest: 51,
                    subjectPosition: 2,
                    grade: 'A',
                    remark: 'Excellent'
                },
                {
                    subjectName: 'English Language',
                    scores: Object.fromEntries(columns.map((c, idx) => [c.key, idx === columns.length - 1 ? Math.round(c.max * 0.82) : Math.round(c.max * 0.85)])),
                    total: 84,
                    classAvg: 71.8,
                    highest: 91,
                    lowest: 48,
                    subjectPosition: 3,
                    grade: 'A',
                    remark: 'Very Good'
                },
                {
                    subjectName: 'Basic Science',
                    scores: Object.fromEntries(columns.map((c, idx) => [c.key, idx === columns.length - 1 ? Math.round(c.max * 0.85) : Math.round(c.max * 0.88)])),
                    total: 86,
                    classAvg: 73.5,
                    highest: 92,
                    lowest: 55,
                    subjectPosition: 1,
                    grade: 'A',
                    remark: 'Distinction'
                }
            ]
        };
        const mergeVars = {
            school_name: tenant.school_name || 'Your School',
            school_motto: (branding.motto || '').replace(/<[^>]+>/g, '').trim() || 'Excellence & Integrity',
            student_name: 'Adaeze Okafor',
            admission_no: 'STD-0014',
            class_arm: 'JSS 2 Gold',
            receipt_no: sampleReceiptEntry.receipt_no,
            amount: 'NGN 85,000.00',
            average: '86.4%',
            position: '2nd of 28',
            term_label: term,
            academic_year: currentSession,
            date: today,
            signatory_name: branding.signatory_name || 'Authorized Officer',
            signatory_title: branding.signatory_title || 'Principal / Bursar'
        };
        return { currentSession, term, columns, sampleReceiptEntry, sampleReport, mergeVars };
    }

    function buildLivePreviewHtml() {
        const { currentSession, term, columns, sampleReceiptEntry, sampleReport, mergeVars } = buildSampleData();

        if (previewDocType === 'report_card') {
            const css = buildSharedDocumentCss(branding, {
                maxWidth: '100%',
                isCompact: branding.report_card_config.style === 'compact'
            });
            const markup = buildSingleReportCardSheetMarkup({
                tenant,
                branding,
                columns,
                academicYear: currentSession,
                termLabel: term,
                report: sampleReport
            });
            return `<style>${css}</style>${markup}`;
        }

        if (previewDocType === 'letter') {
            const css = buildSharedDocumentCss(branding, { maxWidth: '100%' });
            const markup = buildOfficialLetterSheetMarkup({
                schoolName: tenant.school_name || 'School',
                branding,
                mergeVars
            });
            return `<style>${css}</style>${markup}`;
        }

        const isThermal = branding.receipt_config.style === 'thermal';
        const css = buildSharedDocumentCss(branding, { maxWidth: '100%', isThermal });
        const markup = buildReceiptSheetMarkup({
            schoolName: tenant.school_name || 'School',
            branding,
            studentName: 'Adaeze Okafor',
            admissionNo: 'STD-0014',
            className: 'JSS 2 Gold',
            entry: sampleReceiptEntry,
            currency: 'NGN',
            balanceAfter: 15000
        });
        return `<style>${css}</style>${markup}`;
    }

    function openPrintablePreviewWindow() {
        const win = window.open('', '_blank', 'width=860,height=920');
        if (!win) {
            toast.warning('Pop-up blocked', 'Allow pop-ups to print your customized document template.');
            return;
        }
        const accent = branding.accent_color || '#111827';
        const titleMap = {
            receipt: 'Sample Fee Receipt',
            report_card: 'Sample Report Card',
            letter: 'Official Letterhead'
        };
        win.document.write(`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<title>${escapeHtml(titleMap[previewDocType] || 'Document Preview')} \u2014 ${escapeHtml(tenant.school_name)}</title>
<style>
    @page { size: A4 portrait; margin: 12mm; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; margin: 0; padding: 24px; background: #f4f4f5; color: #111; }
    .toolbar { max-width: 780px; margin: 0 auto 14px; display: flex; justify-content: space-between; align-items: center; }
    .toolbar button { padding: 8px 18px; border: none; border-radius: 6px; background: ${escapeHtml(accent)}; color: #fff; font-weight: 600; cursor: pointer; }
    @media print { .toolbar { display: none; } body { background: #fff; padding: 0; } .doc-sheet { border: none !important; } }
</style>
</head>
<body>
    <div class="toolbar">
        <strong>${escapeHtml(tenant.school_name)} \u00b7 ${escapeHtml(titleMap[previewDocType] || 'Preview')}</strong>
        <button onclick="window.print()">Print / Save as PDF</button>
    </div>
    ${buildLivePreviewHtml()}
</body>
</html>`);
        win.document.close();
        win.focus();
    }

    function renderSortableBlocksHtml(blocks, kind) {
        return `
            <div class="lobey-sortable-list" id="sortable-${kind}-blocks">
                ${blocks.map((blk, idx) => {
                    const isCustom = blk.type === 'custom';
                    const isExpanded = isCustom && expandedCustomBlockId === blk.id;
                    return `
                        <div class="lobey-sort-item ${blk.enabled === false ? 'is-disabled-block' : ''}" data-sort-item data-block-id="${escapeHtml(blk.id)}">
                            <div class="d-flex align-items-center gap-2">
                                <button type="button" class="lobey-drag-handle" data-drag-handle data-tooltip="Drag to reorder" data-tooltip-pos="left" aria-label="Drag to reorder ${escapeHtml(blk.label)}">
                                    <i class="fa-solid fa-grip-vertical" aria-hidden="true"></i>
                                </button>
                                <div class="flex-grow-1 min-w-0">
                                    <div class="small fw-medium text-white text-truncate">
                                        ${escapeHtml(blk.label || 'Custom Block')}
                                        ${isCustom ? `<span class="badge bg-secondary bg-opacity-25 text-muted-ink ms-1" style="font-size:0.65rem;">Custom</span>` : ''}
                                    </div>
                                </div>
                                <div class="d-flex align-items-center gap-1 flex-shrink-0">
                                    ${isCustom ? `
                                        <button type="button" class="lobey-move-btn" data-edit-custom="${escapeHtml(blk.id)}" data-tooltip="${isExpanded ? 'Collapse editor' : 'Edit custom block'}" data-tooltip-pos="top" aria-label="${isExpanded ? 'Collapse editor' : 'Edit custom block'}">
                                            <i class="fa-solid ${isExpanded ? 'fa-chevron-up' : 'fa-pen'}" aria-hidden="true"></i>
                                        </button>
                                        <button type="button" class="lobey-move-btn" data-custom-more-menu="${escapeHtml(blk.id)}" data-tooltip="Block options" data-tooltip-pos="top" aria-label="Block options" aria-haspopup="menu" aria-expanded="false">
                                            <i class="fa-solid fa-ellipsis-vertical" aria-hidden="true"></i>
                                        </button>
                                    ` : `
                                        <button type="button" class="lobey-move-btn" data-move-up ${idx === 0 ? 'disabled' : ''} data-tooltip="Move up" data-tooltip-pos="top" aria-label="Move up">
                                            <i class="fa-solid fa-arrow-up" aria-hidden="true"></i>
                                        </button>
                                        <button type="button" class="lobey-move-btn" data-move-down ${idx === blocks.length - 1 ? 'disabled' : ''} data-tooltip="Move down" data-tooltip-pos="top" aria-label="Move down">
                                            <i class="fa-solid fa-arrow-down" aria-hidden="true"></i>
                                        </button>
                                    `}
                                    <span class="form-check form-switch mb-0 ms-1">
                                        <input class="form-check-input" type="checkbox" data-toggle-block="${escapeHtml(blk.id)}" ${blk.enabled !== false ? 'checked' : ''} aria-label="Show ${escapeHtml(blk.label)}" />
                                    </span>
                                </div>
                            </div>
                            ${isExpanded ? `
                                <div class="mt-2 pt-2 border-top border-secondary border-opacity-10">
                                    <div class="mb-2">
                                        <label class="lobey-label">Block Heading</label>
                                        <input type="text" class="form-control form-control-sm lobey-input" data-custom-title="${escapeHtml(blk.id)}" value="${escapeHtml(blk.label)}" placeholder="e.g. Bank Payment Details" />
                                    </div>
                                    <div>
                                        <label class="lobey-label">Formatted Content</label>
                                        <div data-custom-rte="${escapeHtml(blk.id)}"></div>
                                    </div>
                                </div>
                            ` : ''}
                        </div>
                    `;
                }).join('')}
            </div>
        `;
    }

    function bindSortableBlocksController(hostEl, blocks, kind, mergeTokens, onRerenderSubtab, onRefreshPreview) {
        const listEl = hostEl.querySelector(`#sortable-${kind}-blocks`);
        bindSortableList(listEl, {
            onReorder: (from, to) => {
                arrayMove(blocks, from, to);
                onRerenderSubtab();
                onRefreshPreview();
            }
        });

        listEl?.querySelectorAll('[data-toggle-block]').forEach((chk) => {
            chk.addEventListener('change', () => {
                const blk = blocks.find((b) => b.id === chk.dataset.toggleBlock);
                if (blk) {
                    blk.enabled = chk.checked;
                    chk.closest('.lobey-sort-item')?.classList.toggle('is-disabled-block', !chk.checked);
                    onRefreshPreview();
                }
            });
        });

        listEl?.querySelectorAll('[data-edit-custom]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const id = btn.dataset.editCustom;
                expandedCustomBlockId = expandedCustomBlockId === id ? null : id;
                onRerenderSubtab();
            });
        });

        listEl?.querySelectorAll('[data-custom-more-menu]').forEach((btn) => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const id = btn.dataset.customMoreMenu;
                const idx = blocks.findIndex((b) => b.id === id);
                if (idx === -1) return;
                openMenu({
                    trigger: e.currentTarget,
                    width: 210,
                    items: [
                        {
                            label: 'Move Up',
                            icon: 'arrow-up',
                            disabled: idx === 0,
                            onSelect: () => {
                                arrayMove(blocks, idx, idx - 1);
                                onRerenderSubtab();
                                onRefreshPreview();
                            }
                        },
                        {
                            label: 'Move Down',
                            icon: 'arrow-down',
                            disabled: idx === blocks.length - 1,
                            onSelect: () => {
                                arrayMove(blocks, idx, idx + 1);
                                onRerenderSubtab();
                                onRefreshPreview();
                            }
                        },
                        { type: 'divider' },
                        {
                            label: 'Remove Custom Block',
                            icon: 'trash-can',
                            danger: true,
                            onSelect: () => {
                                blocks.splice(idx, 1);
                                if (expandedCustomBlockId === id) expandedCustomBlockId = null;
                                onRerenderSubtab();
                                onRefreshPreview();
                            }
                        }
                    ]
                });
            });
        });

        listEl?.querySelectorAll('[data-custom-title]').forEach((inp) => {
            inp.addEventListener('input', () => {
                const blk = blocks.find((b) => b.id === inp.dataset.customTitle);
                if (blk) {
                    blk.label = inp.value;
                    onRefreshPreview();
                }
            });
        });

        listEl?.querySelectorAll('[data-custom-rte]').forEach((rteHost) => {
            const blk = blocks.find((b) => b.id === rteHost.dataset.customRte);
            if (!blk) return;
            activeEditors.push(
                mountRichTextEditor(rteHost, {
                    value: blk.html || '',
                    preset: 'compact',
                    minHeight: '80px',
                    placeholder: 'Add bank details, instructions, affective domain notes, or stamp notice...',
                    mergeTokens,
                    ariaLabel: `${blk.label} content`,
                    onChange: (html) => {
                        blk.html = html;
                        onRefreshPreview();
                    }
                })
            );
        });
    }

    function switchTab(nextTab) {
        if (!VALID_TABS.includes(nextTab)) return;
        activeTab = nextTab;
        const url = new URL(window.location.href);
        url.searchParams.set('tab', nextTab);
        window.history.replaceState({}, '', url.pathname + url.search);
        draw();
    }

    function draw() {
        destroyEditors();
        const plans = plansData.plans || [];
        const currentPlanSlug = tenant.plan?.slug || plansData.current_plan || 'starter';
        const activeBillingCycle = tenant.plan?.billing_cycle || plansData.billing_cycle || 'termly';

        const settingsTabs = [
            { id: 'ai_config',   group: 'System Config', label: 'AI Config Runner',            subtitle: 'Configure weights, classes, subjects, fees & controls via AI', icon: 'sparkles' },
            { id: 'controls',    group: 'System Config', label: 'Controls Suite',              subtitle: 'Compulsory subjects, term registration & policies', icon: 'shield-check' },
            { id: 'academics',   group: 'System Config', label: 'Academic & Grading Matrix',   subtitle: 'CA/Exam weights, scale & term calendar', icon: 'sliders' },
            { id: 'credentials', group: 'System Config', label: 'Credentials & AES-256 Vault', subtitle: 'Paystack, Mono & SMTP secret vault',    icon: 'vault' },
            { id: 'general',     group: 'System Config', label: 'General System Config',       subtitle: 'Identity, timezone, sync & snapshot',   icon: 'settings' },
            { id: 'plan',        group: 'Subscription & Studio', label: 'Subscription & Plan',         subtitle: 'Quotas, billing cycle & upgrades',      icon: 'sparkles' },
            { id: 'branding',    group: 'Subscription & Studio', label: 'Document Branding & Templates', subtitle: 'Crest, receipts, report cards & letters', icon: 'branding' },
            { id: 'website',     group: 'Subscription & Studio', label: 'Public Website Setup',        subtitle: 'Presets, content & live subdomain site', icon: 'website' }
        ];
        const curTabMeta = settingsTabs.find((t) => t.id === activeTab) || settingsTabs[0];

        container.innerHTML = `
            <div class="d-flex flex-wrap justify-content-between align-items-end gap-3 pb-3 mb-4" style="border-bottom: 1px solid var(--lobey-border-subtle);">
                <div>
                    <p class="text-subtle-ink small mb-1">
                        System Config &amp; Billing \u00b7
                        <span class="text-uppercase font-mono-subtle">${escapeHtml(currentPlanSlug)}</span>
                        <span class="text-subtle-ink">\u00b7 ${escapeHtml(activeBillingCycle === 'annual' ? 'Annual' : 'Termly')}</span>
                    </p>
                    <h1 class="font-editorial display-6 text-white mb-0">${escapeHtml(curTabMeta.label)}</h1>
                </div>

                <div class="d-flex align-items-center gap-2 flex-wrap">
                    <button type="button" id="settings-export-workspace-btn" class="btn btn-ghost-minimal btn-sm d-inline-flex align-items-center gap-1" data-tooltip="Self-service institutional data export&#10;NDPA 2023 \u00a738 &amp; GDPR Art 20 Data Portability" data-tooltip-pos="bottom">
                        ${renderIcon('download', { size: 13 })}
                        <span>Export Workspace Data</span>
                    </button>

                    <div class="lobey-subtabs d-none d-md-inline-flex" role="tablist" aria-label="Settings sections">
                        ${settingsTabs.map((t) => `
                            <button type="button" class="lobey-subtab is-icon-only ${activeTab === t.id ? 'active' : ''}" data-quick-tab="${t.id}" role="tab" aria-selected="${activeTab === t.id}" data-tooltip="${escapeHtml(t.label)}&#10;${escapeHtml(t.subtitle)}" data-tooltip-pos="bottom" aria-label="${escapeHtml(t.label)}">
                                ${renderIcon(t.icon, { size: 15 })}
                            </button>
                        `).join('')}
                    </div>

                    <button type="button" id="settings-section-menu-btn" class="lobey-menu-trigger d-md-none" aria-haspopup="menu" aria-expanded="false">
                        ${renderIcon(curTabMeta.icon, { size: 15 })}
                        <span>${escapeHtml(curTabMeta.label)}</span>
                        <span class="lobey-menu-caret">${renderIcon('chevron-down', { size: 13 })}</span>
                    </button>
                </div>
            </div>

            <div id="settings-tab-body"></div>
        `;

        container.querySelectorAll('[data-quick-tab]').forEach((btn) => {
            btn.addEventListener('click', () => switchTab(btn.dataset.quickTab));
        });

        container.querySelector('#settings-export-workspace-btn')?.addEventListener('click', () => {
            openDataPortabilitySlideOver(tenant);
        });

        container.querySelector('#settings-section-menu-btn')?.addEventListener('click', (e) => {
            openMenu({
                trigger: e.currentTarget,
                width: 286,
                items: [
                    { type: 'label', label: 'Data Portability (NDPA / GDPR)' },
                    {
                        label: 'Export Workspace Data',
                        subtitle: 'Stream CSVs or download full backup archive',
                        icon: 'download',
                        onSelect: () => openDataPortabilitySlideOver(tenant)
                    },
                    { type: 'separator' },
                    { type: 'label', label: 'System Configuration' },
                    ...settingsTabs.filter((t) => t.group === 'System Config').map((t) => ({
                        label: t.label,
                        subtitle: t.subtitle,
                        icon: t.icon,
                        active: activeTab === t.id,
                        onSelect: () => switchTab(t.id)
                    })),
                    { type: 'divider' },
                    { type: 'label', label: 'Subscription & Studio' },
                    ...settingsTabs.filter((t) => t.group === 'Subscription & Studio').map((t) => ({
                        label: t.label,
                        subtitle: t.subtitle,
                        icon: t.icon,
                        active: activeTab === t.id,
                        onSelect: () => switchTab(t.id)
                    }))
                ]
            });
        });

        const bodyEl = container.querySelector('#settings-tab-body');

        // ====================================================================
        // SYSTEM CONFIG TABS (AI CONFIG, CONTROLS SUITE, ACADEMICS, CREDENTIALS VAULT, GENERAL)
        // ====================================================================
        if (activeTab === 'ai_config') {
            renderAiConfigAssistant(bodyEl, {
                tenant,
                operator,
                onConfigured: (updatedTenant) => {
                    onTenantUpdated?.(updatedTenant);
                }
            });
            return;
        }
        if (activeTab === 'controls') {
            renderControlsSuite(bodyEl, tenant, { refreshTenantCache, onTenantUpdated });
            return;
        }
        if (activeTab === 'academics') {
            renderAcademicGradingConfig(bodyEl, tenant, { refreshTenantCache, onTenantUpdated });
            return;
        }
        if (activeTab === 'credentials') {
            renderCredentialsVaultConfig(bodyEl, tenant, {
                refreshTenantCache,
                onTenantUpdated,
                onSwitchTab: (tab) => switchTab(tab)
            });
            return;
        }
        if (activeTab === 'general') {
            renderGeneralSystemConfig(bodyEl, tenant, { refreshTenantCache, onTenantUpdated });
            return;
        }

        // ====================================================================
        // TAB 1: SUBSCRIPTION MODEL, QUOTAS & LIQUID GLASS TIERS
        // ====================================================================
        if (activeTab === 'plan') {
            const currentPlanObj = plans.find((p) => p.slug === currentPlanSlug) || tenant.plan || { name: currentPlanSlug, max_students: 250, price_termly: 0, currency: 'NGN', allowed_modules: [] };
            const usage = plansData.usage || {
                active_students: 0,
                active_staff: 0,
                class_arms: 0,
                installed_modules: (tenant.modules || []).length,
                enabled_module_slugs: (tenant.modules || []).map((m) => m.module_slug)
            };
            const maxStudents = currentPlanObj.max_students ?? null;
            const activeStudents = Number(usage.active_students || 0);
            const quotaPct = maxStudents ? Math.min(100, Math.round((activeStudents / maxStudents) * 100)) : 12;
            const nearCap = maxStudents && quotaPct >= 85;
            const modNameMap = new Map((tenant.marketplace_catalog || []).map((m) => [m.slug, m.name]));
            const maxDiscountPct = Math.max(10, ...plans.map((p) => Number(p.annual_discount_pct ?? 10)));
            const expiresAt = plansData.plan_expires_at || tenant.plan?.plan_expires_at;
            const isPlanExpired = Boolean(plansData.is_expired ?? tenant.plan?.is_expired);
            const planStatus = plansData.plan_status || tenant.plan?.plan_status || 'active';
            const revokedMods = Array.isArray(plansData.revoked_modules)
                ? plansData.revoked_modules
                : (tenant.revoked_modules || tenant.plan?.revoked_modules || []);
            const trialDaysLeft = expiresAt ? Math.max(0, Math.ceil((new Date(String(expiresAt).replace(' ', 'T')).getTime() - Date.now()) / 86400000)) : null;

            const openPlanChangeDrawer = (targetPlan) => {
                const isSamePlan = targetPlan.slug === currentPlanSlug;
                const isRenewal = isSamePlan && (isPlanExpired || planStatus === 'expiring_soon');
                const targetPriceTermly = Number(targetPlan.price_termly || 0);
                const disc = Math.max(0, Math.min(50, Number(targetPlan.annual_discount_pct ?? 10)));
                const targetPrice = billingCycle === 'annual'
                    ? Math.round(targetPriceTermly * 3 * (1 - disc / 100))
                    : targetPriceTermly;
                const curAllowed = new Set(isPlanExpired ? (tenant.plan?.allowed_modules || []) : (currentPlanObj.allowed_modules || []));
                const tgtAllowed = new Set(targetPlan.allowed_modules || []);
                const newlyUnlocked = [...tgtAllowed].filter((s) => !curAllowed.has(s));
                const willRestore = revokedMods.filter((r) => tgtAllowed.has(r.slug));
                const willPause = (usage.enabled_module_slugs || []).filter((s) => !tgtAllowed.has(s) && !['core_directory', 'core_academics'].includes(s));
                const isDowngrade = !isRenewal && Number(targetPlan.price_termly || 0) < Number(currentPlanObj.price_termly || 0);

                ModalManager.open({
                    title: isRenewal
                        ? `Renew ${targetPlan.name}`
                        : (isSamePlan ? 'Update Billing Cycle' : `${isDowngrade ? 'Switch' : 'Upgrade'} to ${targetPlan.name}`),
                    subtitle: billingCycle === 'annual'
                        ? `Annual Session Billing (3 terms${disc > 0 ? ` \u00b7 Save ${disc}%` : ''})`
                        : 'Per Term Flexible Billing',
                    kicker: 'SUBSCRIPTION & BILLING',
                    icon: 'sparkles',
                    size: 'md',
                    bodyHtml: `
                        <div class="row g-2 mb-3">
                            <div class="col-6">
                                <div class="surface-inset p-3 h-100">
                                    <div class="text-subtle-ink" style="font-size:0.72rem;">Current Plan</div>
                                    <div class="fw-semibold text-white">${escapeHtml(currentPlanObj.name || currentPlanSlug)}</div>
                                    <div class="small text-muted-ink font-mono-subtle tabular-nums mt-1">
                                        ${Number(currentPlanObj.price_termly || 0) <= 0 ? 'Free' : `${escapeHtml(formatCurrency(currentPlanObj.price_termly, currentPlanObj.currency || 'NGN'))}/term`}
                                    </div>
                                </div>
                            </div>
                            <div class="col-6">
                                <div class="surface-inset p-3 h-100" style="border-color: var(--lobey-text-primary);">
                                    <div class="text-subtle-ink" style="font-size:0.72rem;">Target Plan</div>
                                    <div class="fw-semibold text-white">${escapeHtml(targetPlan.name)}</div>
                                    <div class="small text-white font-mono-subtle tabular-nums mt-1">
                                        ${targetPrice <= 0 ? 'Free' : escapeHtml(formatCurrency(targetPrice, targetPlan.currency || 'NGN'))}
                                    </div>
                                </div>
                            </div>
                        </div>

                        <div class="surface-inset p-3 mb-3">
                            <div class="d-flex justify-content-between small text-muted-ink">
                                <span>Student Capacity</span>
                                <span class="text-white font-mono-subtle tabular-nums">${targetPlan.max_students ? `${activeStudents.toLocaleString()} / ${Number(targetPlan.max_students).toLocaleString()}` : `${activeStudents.toLocaleString()} / Unlimited`}</span>
                            </div>
                        </div>

                        ${willRestore.length > 0 ? `
                            <div class="mb-3">
                                <div class="lobey-label text-success">Revoked Apps Auto-Restored (${willRestore.length})</div>
                                <div class="d-flex flex-column gap-1">
                                    ${willRestore.map((r) => `
                                        <div class="surface-inset p-2 px-3 small text-white d-flex align-items-center gap-2">
                                            ${renderIcon('check-circle', { size: 14, className: 'text-success' })}
                                            <span>${escapeHtml(r.name || modNameMap.get(r.slug) || r.slug.replace(/_/g, ' '))}</span>
                                        </div>
                                    `).join('')}
                                </div>
                            </div>
                        ` : ''}

                        ${newlyUnlocked.length > 0 ? `
                            <div class="mb-3">
                                <div class="lobey-label text-success">Unlocked Modules (${newlyUnlocked.length})</div>
                                <div class="d-flex flex-column gap-1">
                                    ${newlyUnlocked.map((slug) => `
                                        <div class="surface-inset p-2 px-3 small text-white d-flex align-items-center gap-2">
                                            ${renderIcon('check-circle', { size: 14, className: 'text-success' })}
                                            <span>${escapeHtml(modNameMap.get(slug) || slug.replace(/_/g, ' '))}</span>
                                        </div>
                                    `).join('')}
                                </div>
                            </div>
                        ` : ''}

                        ${willPause.length > 0 ? `
                            <div class="mb-3">
                                <div class="lobey-label text-warning">Add-Ons Revoked on Downgrade (${willPause.length})</div>
                                <p class="text-muted-ink mb-2" style="font-size:0.74rem; line-height:1.5;">
                                    These active integrations exceed the ${escapeHtml(targetPlan.name)} tier and will be revoked immediately (your encrypted credentials remain safely vaulted if you upgrade again).
                                </p>
                                <div class="d-flex flex-column gap-1">
                                    ${willPause.map((slug) => `
                                        <div class="surface-inset p-2 px-3 small text-warning d-flex align-items-center gap-2">
                                            ${renderIcon('alert-triangle', { size: 14 })}
                                            <span>${escapeHtml(modNameMap.get(slug) || slug.replace(/_/g, ' '))}</span>
                                        </div>
                                    `).join('')}
                                </div>
                            </div>
                        ` : ''}

                        <p class="small text-subtle-ink mb-0" style="line-height:1.55;">
                            Changes apply immediately across your workspace and synchronize to all authorized offline terminals on next sync.
                        </p>
                    `,
                    footerHtml: `
                        <button type="button" class="btn btn-ghost-minimal btn-sm px-3" data-bs-dismiss="modal">Cancel</button>
                        <button type="button" id="confirm-plan-change-btn" class="btn btn-primary-minimal btn-sm px-4">
                            ${isRenewal ? `Renew ${escapeHtml(targetPlan.name)}` : `Confirm ${isSamePlan ? 'Billing Cycle' : escapeHtml(targetPlan.name)}`}
                        </button>
                    `,
                    onMount: ({ footerEl, close }) => {
                        footerEl.querySelector('#confirm-plan-change-btn')?.addEventListener('click', async (ev) => {
                            const btn = ev.currentTarget;
                            setButtonLoading(btn, true, 'Applying...');
                            try {
                                const res = await fetch('/api/v1/billing/upgrade-plan', {
                                    method: 'POST',
                                    headers: { 'Content-Type': 'application/json' },
                                    body: JSON.stringify({
                                        plan_slug: targetPlan.slug,
                                        billing_cycle: billingCycle
                                    })
                                });
                                const data = await res.json();
                                if (!res.ok) throw new Error(data.error || 'Could not switch plan.');
                                await Promise.all([refreshTenantCache(tenant), loadPlansData()]);
                                onTenantUpdated?.(tenant);
                                const restoredCnt = (data.restored_modules || []).length;
                                const unlockedCnt = (data.unlocked_modules || []).length;
                                const pausedCnt = (data.disabled_modules || []).length;
                                toast.success(
                                    isRenewal ? 'Subscription renewed' : 'Subscription updated',
                                    `${targetPlan.name} (${billingCycle}) is now active${restoredCnt ? ` \u00b7 ${restoredCnt} revoked app${restoredCnt === 1 ? '' : 's'} restored` : ''}${unlockedCnt ? ` \u00b7 ${unlockedCnt} module${unlockedCnt === 1 ? '' : 's'} unlocked` : ''}${pausedCnt ? ` \u00b7 ${pausedCnt} add-on revoked` : ''}.`
                                );
                                close();
                                draw();
                            } catch (err) {
                                toast.error('Plan update failed', err.message);
                                setButtonLoading(btn, false);
                            }
                        });
                    }
                });
            };

            const colCls = plans.length === 2 ? 'col-md-6' : (plans.length >= 4 ? 'col-md-6 col-xl-3' : 'col-md-4');

            bodyEl.innerHTML = `
                ${isPlanExpired ? `
                    <div class="lobey-banner lobey-banner--danger mb-4">
                        <div class="small text-muted-ink">
                            <strong class="text-white">Subscription Expired:</strong> Your <strong class="text-white">${escapeHtml(currentPlanObj.name || currentPlanSlug)}</strong> plan expired${expiresAt ? ` on ${escapeHtml(String(expiresAt).slice(0, 10))}` : ''}.
                            Your workspace automatically reverted to <strong class="text-white">${escapeHtml(plansData.effective_plan_name || 'Starter')}</strong>${revokedMods.length > 0 ? ` and revoked ${revokedMods.length} ineligible app${revokedMods.length === 1 ? '' : 's'}: <strong class="text-white">${revokedMods.map((r) => escapeHtml(r.name || r.slug)).join(', ')}</strong>` : ''}. Renew below to restore access immediately.
                        </div>
                    </div>
                ` : ''}

                <!-- Live Subscription & Usage Quota Overview -->
                <div class="surface-card lp-liquid-glass p-4 mb-4">
                    <div class="row g-4 align-items-center">
                        <div class="col-lg-5">
                            <div class="d-flex align-items-center gap-2 flex-wrap mb-1">
                                <span class="lobey-pill text-white text-uppercase font-mono-subtle">${escapeHtml(currentPlanObj.name || currentPlanSlug)}</span>
                                <span class="lobey-pill text-subtle-ink">${activeBillingCycle === 'annual' ? 'Annual Billing' : 'Termly Billing'}</span>
                                ${isPlanExpired
                                    ? `<span class="lobey-status-pill is-suspended" style="font-size:0.66rem;">Expired</span>`
                                    : (trialDaysLeft !== null ? `<span class="lobey-pill ${planStatus === 'expiring_soon' ? 'text-warning' : 'text-subtle-ink'}">${trialDaysLeft}d remaining</span>` : '')}
                            </div>
                            <h2 class="h5 fw-semibold text-white mb-1">${escapeHtml(tenant.school_name)} Subscription</h2>
                            <p class="small text-muted-ink mb-0">
                                ${escapeHtml(currentPlanObj.tagline || 'Upgrade or switch billing cycles anytime with instant module provisioning.')}
                            </p>
                        </div>

                        <div class="col-lg-7">
                            <div class="row g-2 mb-2">
                                <div class="col-4">
                                    <div class="surface-inset p-2 px-3">
                                        <div class="text-subtle-ink" style="font-size:0.7rem;">Active Students</div>
                                        <div class="fw-semibold text-white font-mono-subtle">${activeStudents.toLocaleString()}${maxStudents ? ` / ${Number(maxStudents).toLocaleString()}` : ''}</div>
                                    </div>
                                </div>
                                <div class="col-4">
                                    <div class="surface-inset p-2 px-3">
                                        <div class="text-subtle-ink" style="font-size:0.7rem;">Active Modules</div>
                                        <div class="fw-semibold text-white font-mono-subtle">${Number(usage.installed_modules || 0)} / ${(currentPlanObj.allowed_modules || []).length || 4}</div>
                                    </div>
                                </div>
                                <div class="col-4">
                                    <div class="surface-inset p-2 px-3">
                                        <div class="text-subtle-ink" style="font-size:0.7rem;">Staff \u00b7 Arms</div>
                                        <div class="fw-semibold text-white font-mono-subtle">${Number(usage.active_staff || 0)} \u00b7 ${Number(usage.class_arms || 0)}</div>
                                    </div>
                                </div>
                            </div>
                            <div>
                                <div class="d-flex justify-content-between align-items-center mb-1" style="font-size:0.73rem;">
                                    <span class="text-muted-ink">Student Enrollment Quota</span>
                                    <span class="font-mono-subtle ${nearCap ? 'text-warning' : 'text-white'}">${maxStudents ? `${quotaPct}% used` : 'Unlimited'}</span>
                                </div>
                                <div class="lobey-progress-track">
                                    <div class="lobey-progress-fill ${nearCap ? 'is-warning' : 'is-success'}" style="width:${quotaPct}%;"></div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>

                <!-- Billing Cadence Toggle Header -->
                <div class="d-flex flex-wrap justify-content-between align-items-center gap-3 mb-3">
                    <div>
                        <h3 class="h6 fw-semibold text-white mb-0">Available Institutional Tiers</h3>
                        <div class="small text-subtle-ink">Admin-configured tiers with live capacity validation &amp; instant module access.</div>
                    </div>

                    <div class="lobey-subtabs" id="settings-billing-cycle-toggle" role="tablist" aria-label="Billing cadence">
                        <button type="button" class="lobey-subtab ${billingCycle === 'termly' ? 'active' : ''}" data-cycle="termly" role="tab" aria-selected="${billingCycle === 'termly'}">Per Term</button>
                        <button type="button" class="lobey-subtab ${billingCycle === 'annual' ? 'active' : ''}" data-cycle="annual" role="tab" aria-selected="${billingCycle === 'annual'}">
                            Annual <span class="lobey-pill text-success ms-1" style="font-size:0.65rem;padding:0.04rem 0.38rem;">Save up to ${maxDiscountPct}%</span>
                        </button>
                    </div>
                </div>

                <!-- Liquid Glass Tier Cards (Horizontally scrollable on mobile) -->
                <div class="row g-3 lp-hscroll-row">
                    ${plans.map((p) => {
                        const isCurrentPlan = p.slug === currentPlanSlug;
                        const canRenewCurrent = isCurrentPlan && (isPlanExpired || planStatus === 'expiring_soon');
                        const isExactMatch = isCurrentPlan && activeBillingCycle === billingCycle && !canRenewCurrent;
                        const baseTermly = Number(p.price_termly || 0);
                        const disc = Math.max(0, Math.min(50, Number(p.annual_discount_pct ?? 10)));
                        const displayPrice = billingCycle === 'annual' ? Math.round(baseTermly * 3 * (1 - disc / 100)) : baseTermly;
                        const priceText = displayPrice <= 0
                            ? 'Free'
                            : formatCurrency(displayPrice, p.currency || 'NGN');
                        const periodText = displayPrice <= 0
                            ? 'Forever free'
                            : (billingCycle === 'annual' ? `/ session (3 terms${disc > 0 ? ` \u00b7 -${disc}%` : ''})` : '/ term');
                        const exceedsCap = p.max_students !== null && activeStudents > Number(p.max_students);
                        const isUpgrade = baseTermly > Number(currentPlanObj.price_termly || 0);
                        const badge = isCurrentPlan ? (isPlanExpired ? 'Expired' : 'Current Plan') : (p.badge_label || (p.is_featured ? 'Recommended' : ''));

                        return `
                            <div class="${colCls}">
                                <div class="surface-card surface-card-interactive lp-liquid-glass lp-plan-card ${p.is_featured ? 'lp-plan-featured' : ''} ${isCurrentPlan ? 'border-light border-opacity-50' : ''} p-4 h-100 d-flex flex-column justify-content-between">
                                    <div>
                                        <div class="d-flex justify-content-between align-items-center gap-2 mb-2">
                                            <h3 class="h5 fw-semibold text-white mb-0">${escapeHtml(p.name)}</h3>
                                            ${badge ? `<span class="lobey-pill ${isCurrentPlan ? 'lobey-pill--active fw-semibold' : (p.is_featured ? 'lp-featured-pill' : 'text-white')}">${escapeHtml(badge)}</span>` : ''}
                                        </div>
                                        <p class="small text-muted-ink mb-3" style="line-height:1.55; min-height: 38px;">${escapeHtml(p.tagline || '')}</p>

                                        <div class="mb-3 pb-3 border-bottom border-secondary border-opacity-25">
                                            <div class="d-flex align-items-baseline gap-2 flex-wrap">
                                                <span class="font-editorial display-6 text-white tabular-nums">${escapeHtml(priceText)}</span>
                                                <span class="small text-subtle-ink">${escapeHtml(periodText)}</span>
                                            </div>
                                            <div class="d-flex justify-content-between align-items-center small mt-2">
                                                <span class="${exceedsCap ? 'text-warning' : 'text-muted-ink'} d-inline-flex align-items-center gap-1">
                                                    ${renderIcon('students', { size: 13 })}
                                                    <span>${p.max_students ? `Up to ${Number(p.max_students).toLocaleString()} students` : 'Unlimited students'}</span>
                                                </span>
                                                <span class="font-mono-subtle text-subtle-ink">${(p.allowed_modules || []).length} apps</span>
                                            </div>
                                        </div>

                                        <ul class="list-unstyled small text-muted-ink d-flex flex-column gap-2 mb-4">
                                            ${(p.highlights || []).map((h) => `
                                                <li class="d-flex align-items-start gap-2">
                                                    <span class="text-white mt-1 flex-shrink-0">${renderIcon('check', { size: 13 })}</span>
                                                    <span>${escapeHtml(h)}</span>
                                                </li>
                                            `).join('')}
                                        </ul>
                                    </div>

                                    ${exceedsCap ? `
                                        <button type="button" disabled class="btn btn-ghost-minimal btn-sm w-100 py-2 text-warning opacity-75" data-tooltip="Active enrollment (${activeStudents}) exceeds this tier's limit (${p.max_students})">
                                            Exceeds ${Number(p.max_students).toLocaleString()} Student Cap
                                        </button>
                                    ` : isExactMatch ? `
                                        <button type="button" disabled class="btn btn-ghost-minimal btn-sm w-100 py-2 opacity-50">Active Plan</button>
                                    ` : !navigator.onLine ? renderOfflineGuardrail({
                                        message: 'Connect to the internet to complete online payment or update gateway keys'
                                    }) : `
                                        <button type="button" data-plan-slug="${escapeHtml(p.slug)}" class="upgrade-plan-btn btn ${canRenewCurrent || isUpgrade || p.is_featured ? 'btn-primary-minimal' : 'btn-ghost-minimal'} btn-sm w-100 py-2 d-inline-flex align-items-center justify-content-center gap-2">
                                            <span>${canRenewCurrent ? `Renew ${escapeHtml(p.name)} & Restore` : (isCurrentPlan ? `Switch to ${billingCycle === 'annual' ? 'Annual' : 'Termly'}` : (isUpgrade ? `Upgrade to ${escapeHtml(p.name)}` : `Switch to ${escapeHtml(p.name)}`))}</span>
                                            ${renderIcon('arrow-right', { size: 13 })}
                                        </button>
                                    `}
                                </div>
                            </div>
                        `;
                    }).join('') || `
                        <div class="col-12">
                            <div class="surface-card p-4 text-center small text-muted-ink">
                                No subscription plans found. Ensure <code>database/phase5_schema.sql</code> has been imported.
                            </div>
                        </div>
                    `}
                </div>

                <!-- Platform AI Tokens Quota & Company Paystack Top-Up Card -->
                <div class="surface-card p-4 mt-4">
                    <div class="row g-3 align-items-center">
                        <div class="col-md-7">
                            <div class="d-flex align-items-center gap-2 mb-1">
                                <i class="fa-solid fa-bolt text-warning fs-5"></i>
                                <h4 class="h6 fw-semibold text-white mb-0">Platform Copilot &amp; AI Tokens</h4>
                                <span class="badge bg-primary-subtle text-primary border border-primary-subtle font-mono-subtle" style="font-size:0.65rem;">
                                    Central Company Paystack
                                </span>
                            </div>
                            <p class="small text-muted-ink mb-2" style="line-height:1.5;">
                                Tokens power natural-language broadsheet CSV migrations, intelligent curriculum mappings, and automated workspace configuration. Tokens never expire and settle directly to Lobey OS central company Paystack.
                            </p>
                            <div class="d-flex align-items-center gap-3">
                                <span class="small text-subtle-ink">Remaining Quota: <strong class="text-white" data-ai-token-balance>--</strong> tokens</span>
                                <span class="small text-subtle-ink">Settlement: <span class="text-success fw-medium">Direct Platform Checkout</span></span>
                            </div>
                        </div>
                        <div class="col-md-5 text-md-end">
                            <button type="button" id="settings-buy-tokens-btn" class="btn btn-primary-minimal btn-sm px-4 py-2 d-inline-flex align-items-center gap-2">
                                <i class="fa-solid fa-cart-shopping"></i>
                                <span>Buy Tokens with Company Paystack</span>
                            </button>
                        </div>
                    </div>
                </div>
            `;

            loadTokenBalance(tenant?.id || '');

            bodyEl.querySelector('#settings-buy-tokens-btn')?.addEventListener('click', () => {
                showPurchaseModal({ tenant, operator });
            });

            bodyEl.querySelectorAll('#settings-billing-cycle-toggle [data-cycle]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    billingCycle = btn.dataset.cycle;
                    draw();
                });
            });

            bodyEl.querySelectorAll('.upgrade-plan-btn').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const target = plans.find((p) => p.slug === btn.dataset.planSlug);
                    if (target) openPlanChangeDrawer(target);
                });
            });
        }

        // ====================================================================
        // TAB 2: DOCUMENT BRANDING & DRAG-AND-DROP TEMPLATE STUDIO
        // ====================================================================
        if (activeTab === 'branding') {
            bodyEl.innerHTML = `
                <div class="row g-4 align-items-start">
                    <div class="col-lg-6">
                        <div class="surface-card">
                            <div class="p-4 pb-3">
                                <h2 class="h6 fw-semibold text-white mb-1">Official Document Branding &amp; Templates</h2>
                                <p class="small text-muted-ink mb-0">
                                    Drag &amp; drop crest/signature assets, reorder receipt &amp; report card blocks, toggle columns/fields, and format rich templates. Synced offline across all terminals.
                                </p>
                            </div>

                            <!-- Template Sub-Tabs -->
                            <div class="wb-subtabs" role="tablist" aria-label="Document branding sections">
                                <button type="button" class="wb-subtab ${brandingSubtab === 'identity' ? 'active' : ''}" data-doc-subtab="identity" role="tab" aria-selected="${brandingSubtab === 'identity'}">
                                    <i class="fa-solid fa-stamp" aria-hidden="true"></i>
                                    <span>Identity</span>
                                </button>
                                <button type="button" class="wb-subtab ${brandingSubtab === 'receipt' ? 'active' : ''}" data-doc-subtab="receipt" role="tab" aria-selected="${brandingSubtab === 'receipt'}">
                                    <i class="fa-solid fa-receipt" aria-hidden="true"></i>
                                    <span>Receipt</span>
                                </button>
                                <button type="button" class="wb-subtab ${brandingSubtab === 'report_card' ? 'active' : ''}" data-doc-subtab="report_card" role="tab" aria-selected="${brandingSubtab === 'report_card'}">
                                    <i class="fa-solid fa-file-lines" aria-hidden="true"></i>
                                    <span>Report Card</span>
                                </button>
                                <button type="button" class="wb-subtab ${brandingSubtab === 'letter' ? 'active' : ''}" data-doc-subtab="letter" role="tab" aria-selected="${brandingSubtab === 'letter'}">
                                    <i class="fa-solid fa-envelope-open-text" aria-hidden="true"></i>
                                    <span>Letterhead</span>
                                </button>
                            </div>

                            <form id="branding-form" class="p-4">
                                <div id="branding-subtab-fields"></div>

                                <div class="pt-3 mt-4 border-top border-secondary border-opacity-10">
                                    ${!navigator.onLine
                                        ? renderOfflineGuardrail({ message: 'Connect to the internet to save document branding across terminals' })
                                        : `
                                            <button type="submit" id="save-branding-btn" class="btn btn-primary-minimal btn-sm w-100 py-2">
                                                <i class="fa-solid fa-cloud-arrow-up me-1" aria-hidden="true"></i> Save Branding &amp; Templates
                                            </button>
                                        `}
                                </div>
                            </form>
                        </div>
                    </div>

                    <!-- Live Printable Document Template Preview -->
                    <div class="col-lg-6">
                        <div class="surface-card p-4">
                            <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
                                <p class="text-subtle-ink small mb-0">Live Document Preview</p>
                                <div class="d-flex align-items-center gap-2 flex-wrap">
                                    <button type="button" id="doc-preview-select-btn" class="btn btn-ghost-minimal btn-sm py-1 px-3 d-inline-flex align-items-center gap-2" aria-haspopup="menu" aria-expanded="false" data-tooltip="Switch preview template">
                                        <span id="doc-preview-select-label">${previewDocType === 'receipt' ? 'Receipt' : previewDocType === 'report_card' ? 'Report Card' : 'Letter'}</span>
                                        <i class="fa-solid fa-chevron-down" style="font-size:0.65rem;" aria-hidden="true"></i>
                                    </button>
                                    <button type="button" id="print-doc-template-btn" class="btn btn-ghost-minimal btn-sm py-1 px-2" data-tooltip="Print current template preview" aria-label="Print current template preview">
                                        <i class="fa-solid fa-print" aria-hidden="true"></i>
                                    </button>
                                </div>
                            </div>
                            <div class="doc-preview-stage" id="letterhead-preview"></div>
                        </div>
                    </div>
                </div>
            `;

            const previewEl = bodyEl.querySelector('#letterhead-preview');
            const subtabHost = bodyEl.querySelector('#branding-subtab-fields');

            const refreshPreview = () => {
                if (previewEl) previewEl.innerHTML = buildLivePreviewHtml();
            };

            function renderBrandingSubtab() {
                destroyEditors();

                bodyEl.querySelectorAll('[data-doc-subtab]').forEach((btn) => {
                    const active = btn.dataset.docSubtab === brandingSubtab;
                    btn.classList.toggle('active', active);
                    btn.setAttribute('aria-selected', String(active));
                });

                const prevLabelEl = bodyEl.querySelector('#doc-preview-select-label');
                if (prevLabelEl) {
                    prevLabelEl.textContent = previewDocType === 'receipt' ? 'Receipt' : previewDocType === 'report_card' ? 'Report Card' : 'Letter';
                }

                // ------------------------------------------------------------
                // SUB-TAB 1: IDENTITY, DROPZONES & PAPER STYLE
                // ------------------------------------------------------------
                if (brandingSubtab === 'identity') {
                    subtabHost.innerHTML = `
                        <div class="lobey-collapsible-stack mb-3">
                            ${renderCollapsibleSection({
                                id: 'brand-sec-assets',
                                title: 'Institutional Crest & Signatory Seals',
                                subtitle: 'Digital assets embedded onto official certificates, invoices & reports',
                                icon: 'fa-solid fa-stamp',
                                open: true,
                                bodyHtml: `
                                    <div class="row g-3">
                                        <div class="col-sm-6">
                                            <label class="lobey-label">School Crest / Logo</label>
                                            <div class="lobey-dropzone" id="logo-dropzone" tabindex="0" role="button" aria-label="Upload or drag school logo">
                                                <input type="file" id="logo-file-input" accept="image/png,image/jpeg,image/webp" class="d-none" />
                                                <div class="lobey-dropzone-thumb ${branding.logo_data_url ? 'is-light-bg' : ''}">
                                                    ${branding.logo_data_url
                                                        ? `<img src="${escapeHtml(branding.logo_data_url)}" alt="School Crest" />`
                                                        : `<i class="fa-solid fa-cloud-arrow-up" aria-hidden="true"></i>`}
                                                </div>
                                                <div class="flex-grow-1 min-w-0">
                                                    <div class="small fw-medium text-white">${branding.logo_data_url ? 'Crest uploaded' : 'Drop crest image'}</div>
                                                    <div class="text-subtle-ink" style="font-size:0.72rem;">PNG, JPG, WebP \u00b7 Click or drop</div>
                                                </div>
                                                ${branding.logo_data_url ? `
                                                    <button type="button" id="clear-logo-btn" data-dropzone-clear class="btn btn-ghost-minimal btn-sm py-1 px-2" title="Remove crest">
                                                        <i class="fa-solid fa-xmark" aria-hidden="true"></i>
                                                    </button>
                                                ` : ''}
                                            </div>
                                        </div>

                                        <div class="col-sm-6">
                                            <label class="lobey-label">Authorized Signature Image</label>
                                            <div class="lobey-dropzone" id="sig-dropzone" tabindex="0" role="button" aria-label="Upload or drag signatory signature image">
                                                <input type="file" id="sig-file-input" accept="image/png,image/jpeg,image/webp" class="d-none" />
                                                <div class="lobey-dropzone-thumb ${branding.signature_data_url ? 'is-light-bg' : ''}">
                                                    ${branding.signature_data_url
                                                        ? `<img src="${escapeHtml(branding.signature_data_url)}" alt="Signature" />`
                                                        : `<i class="fa-solid fa-signature" aria-hidden="true"></i>`}
                                                </div>
                                                <div class="flex-grow-1 min-w-0">
                                                    <div class="small fw-medium text-white">${branding.signature_data_url ? 'Signature ready' : 'Drop signature PNG'}</div>
                                                    <div class="text-subtle-ink" style="font-size:0.72rem;">Stamped on receipts &amp; reports</div>
                                                </div>
                                                ${branding.signature_data_url ? `
                                                    <button type="button" id="clear-sig-btn" data-dropzone-clear class="btn btn-ghost-minimal btn-sm py-1 px-2" title="Remove signature">
                                                        <i class="fa-solid fa-xmark" aria-hidden="true"></i>
                                                    </button>
                                                ` : ''}
                                            </div>
                                        </div>
                                    </div>
                                `
                            })}

                            ${renderCollapsibleSection({
                                id: 'brand-sec-style',
                                title: 'Typography, Layout & Watermark',
                                subtitle: 'Paper alignment, primary font, accent ink and diagonal authenticity watermark',
                                icon: 'fa-solid fa-palette',
                                open: true,
                                bodyHtml: `
                                    <div class="row g-2 mb-3">
                                        <div class="col-sm-4">
                                            <label class="lobey-label">Typography</label>
                                            <select data-brand-field="font_family" class="form-select form-select-sm lobey-input">
                                                <option value="sans" ${branding.font_family === 'sans' ? 'selected' : ''}>Modern Sans</option>
                                                <option value="serif" ${branding.font_family === 'serif' ? 'selected' : ''}>Classic Serif</option>
                                                <option value="mono" ${branding.font_family === 'mono' ? 'selected' : ''}>Ledger Mono</option>
                                            </select>
                                        </div>
                                        <div class="col-sm-4">
                                            <label class="lobey-label">Header Alignment</label>
                                            <select data-brand-field="header_alignment" class="form-select form-select-sm lobey-input">
                                                <option value="left" ${branding.header_alignment === 'left' ? 'selected' : ''}>Left Aligned</option>
                                                <option value="center" ${branding.header_alignment === 'center' ? 'selected' : ''}>Formal Centered</option>
                                                <option value="split" ${branding.header_alignment === 'split' ? 'selected' : ''}>Split w/ Badge</option>
                                            </select>
                                        </div>
                                        <div class="col-6 col-sm-2">
                                            <label class="lobey-label">Crest</label>
                                            <select data-brand-field="logo_size" class="form-select form-select-sm lobey-input">
                                                <option value="sm" ${branding.logo_size === 'sm' ? 'selected' : ''}>Sm</option>
                                                <option value="md" ${branding.logo_size === 'md' ? 'selected' : ''}>Md</option>
                                                <option value="lg" ${branding.logo_size === 'lg' ? 'selected' : ''}>Lg</option>
                                            </select>
                                        </div>
                                        <div class="col-6 col-sm-2">
                                            <label class="lobey-label">Ink</label>
                                            <input type="color" data-brand-field="accent_color" value="${escapeHtml(branding.accent_color)}" class="form-control form-control-sm form-control-color w-100 lobey-input" style="height: 31px; padding: 2px;" />
                                        </div>
                                    </div>

                                    <div class="surface-inset p-3">
                                        <div class="d-flex flex-wrap justify-content-between align-items-center gap-2">
                                            <div class="form-check form-switch mb-0">
                                                <input class="form-check-input" type="checkbox" id="brand-watermark-chk" ${branding.watermark_enabled ? 'checked' : ''} />
                                                <label class="form-check-label small text-white" for="brand-watermark-chk">Diagonal Paper Watermark</label>
                                            </div>
                                            <input type="text" data-brand-field="watermark_text" value="${escapeHtml(branding.watermark_text)}" placeholder="OFFICIAL" class="form-control form-control-sm lobey-input font-mono-subtle" style="max-width:170px;" ${!branding.watermark_enabled ? 'disabled' : ''} />
                                        </div>
                                    </div>
                                `
                            })}

                            ${renderCollapsibleSection({
                                id: 'brand-sec-letterhead',
                                title: 'Institutional Letterhead & Contact Info',
                                subtitle: 'School motto, campus address, official lines & authorized signatory metadata',
                                icon: 'fa-solid fa-building-columns',
                                open: false,
                                bodyHtml: `
                                    <div class="mb-3">
                                        <label class="lobey-label">School Motto</label>
                                        <div id="rte-brand-motto"></div>
                                    </div>

                                    <div class="mb-3">
                                        <label class="lobey-label">Campus Address</label>
                                        <input data-brand-field="address" value="${escapeHtml(branding.address)}" placeholder="12 Rayfield Road, Jos, Plateau State" class="form-control form-control-sm lobey-input" />
                                    </div>

                                    <div class="row g-2 mb-3">
                                        <div class="col-12 col-sm-6">
                                            <label class="lobey-label">Official Phone</label>
                                            <input data-brand-field="phone" value="${escapeHtml(branding.phone)}" placeholder="+234 800 000 0000" class="form-control form-control-sm lobey-input" />
                                        </div>
                                        <div class="col-12 col-sm-6">
                                            <label class="lobey-label">Official Email</label>
                                            <input data-brand-field="email" value="${escapeHtml(branding.email)}" placeholder="info@school.edu.ng" class="form-control form-control-sm lobey-input" />
                                        </div>
                                    </div>

                                    <div class="row g-2 mb-3">
                                        <div class="col-12 col-sm-6">
                                            <label class="lobey-label">Authorized Signatory Name</label>
                                            <input data-brand-field="signatory_name" value="${escapeHtml(branding.signatory_name)}" placeholder="Dr. Grace Danjuma" class="form-control form-control-sm lobey-input" />
                                        </div>
                                        <div class="col-12 col-sm-6">
                                            <label class="lobey-label">Signatory Title</label>
                                            <input data-brand-field="signatory_title" value="${escapeHtml(branding.signatory_title)}" class="form-control form-control-sm lobey-input" />
                                        </div>
                                    </div>

                                    <div>
                                        <label class="lobey-label">Letterhead Sub-Header / Accreditation Note</label>
                                        <div id="rte-brand-header"></div>
                                    </div>
                                `
                            })}
                        </div>
                    `;

                    bindFileDropzone(subtabHost.querySelector('#logo-dropzone'), {
                        onFile: async (file) => {
                            try {
                                branding.logo_data_url = await readImageFileAsDataUrl(file, 512);
                                applySchoolFavicon(branding.logo_data_url, tenant.school_name);
                                renderBrandingSubtab();
                                refreshPreview();
                            } catch (err) { toast.error('Upload error', err.message); }
                        },
                        onError: (msg) => toast.warning('Invalid file', msg)
                    });

                    bindFileDropzone(subtabHost.querySelector('#sig-dropzone'), {
                        onFile: async (file) => {
                            try {
                                branding.signature_data_url = await readImageFileAsDataUrl(file, 300);
                                renderBrandingSubtab();
                                refreshPreview();
                            } catch (err) { toast.error('Upload error', err.message); }
                        },
                        onError: (msg) => toast.warning('Invalid file', msg)
                    });

                    subtabHost.querySelector('#clear-logo-btn')?.addEventListener('click', (e) => {
                        e.stopPropagation();
                        branding.logo_data_url = '';
                        applySchoolFavicon('', tenant.school_name);
                        renderBrandingSubtab();
                        refreshPreview();
                    });

                    subtabHost.querySelector('#clear-sig-btn')?.addEventListener('click', (e) => {
                        e.stopPropagation();
                        branding.signature_data_url = '';
                        renderBrandingSubtab();
                        refreshPreview();
                    });

                    subtabHost.querySelector('#brand-watermark-chk')?.addEventListener('change', (e) => {
                        branding.watermark_enabled = e.target.checked;
                        const txt = subtabHost.querySelector('[data-brand-field="watermark_text"]');
                        if (txt) txt.disabled = !e.target.checked;
                        refreshPreview();
                    });

                    subtabHost.querySelectorAll('[data-brand-field]').forEach((inp) => {
                        const evt = inp.tagName === 'SELECT' ? 'change' : 'input';
                        inp.addEventListener(evt, () => {
                            branding[inp.dataset.brandField] = inp.value;
                            refreshPreview();
                        });
                    });

                    activeEditors.push(
                        mountRichTextEditor(subtabHost.querySelector('#rte-brand-motto'), {
                            value: branding.motto,
                            preset: 'inline',
                            placeholder: 'Excellence & Integrity',
                            ariaLabel: 'School motto',
                            onChange: (html) => { branding.motto = html; refreshPreview(); }
                        }),
                        mountRichTextEditor(subtabHost.querySelector('#rte-brand-header'), {
                            value: branding.letterhead_header_html,
                            preset: 'compact',
                            minHeight: '68px',
                            placeholder: 'e.g. Approved by the Ministry of Education \u00b7 RC 123456',
                            mergeTokens: DOCUMENT_MERGE_TOKENS.letter,
                            ariaLabel: 'Letterhead sub-header note',
                            onChange: (html) => { branding.letterhead_header_html = html; refreshPreview(); }
                        })
                    );
                    bindCollapsibleSections(subtabHost);
                }

                // ------------------------------------------------------------
                // SUB-TAB 2: FULL RECEIPT CUSTOMIZER (D&D BLOCKS + FIELDS + RTE)
                // ------------------------------------------------------------
                else if (brandingSubtab === 'receipt') {
                    const rc = branding.receipt_config;
                    subtabHost.innerHTML = `
                        <div class="row g-2 mb-3">
                            <div class="col-sm-7">
                                <label class="lobey-label">Receipt Document Title</label>
                                <input type="text" id="rc-title-input" value="${escapeHtml(rc.title)}" placeholder="OFFICIAL FEE RECEIPT" class="form-control form-control-sm lobey-input" />
                            </div>
                            <div class="col-sm-5">
                                <label class="lobey-label">Layout Preset</label>
                                <select id="rc-style-select" class="form-select form-select-sm lobey-input">
                                    <option value="classic" ${rc.style === 'classic' ? 'selected' : ''}>Classic Bordered</option>
                                    <option value="minimal" ${rc.style === 'minimal' ? 'selected' : ''}>Minimal Clean</option>
                                    <option value="executive" ${rc.style === 'executive' ? 'selected' : ''}>Executive Band</option>
                                    <option value="thermal" ${rc.style === 'thermal' ? 'selected' : ''}>Compact Thermal (80mm)</option>
                                </select>
                            </div>
                        </div>

                        <div class="mb-4 pb-3 border-bottom border-secondary border-opacity-10">
                            <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
                                <div class="min-w-0">
                                    <label class="lobey-label mb-0">Receipt Sections Order</label>
                                    <div class="text-subtle-ink" style="font-size:0.72rem;">Drag handles to reorder sections, toggle visibility, or add custom blocks.</div>
                                </div>
                                <div class="d-flex gap-1 flex-shrink-0">
                                    <button type="button" id="rc-reset-blocks-btn" class="btn btn-ghost-minimal btn-sm py-1 px-2" title="Reset default order">Reset</button>
                                    <button type="button" id="rc-add-custom-block-btn" class="btn btn-ghost-minimal btn-sm py-1 px-2">
                                        <i class="fa-solid fa-plus me-1" aria-hidden="true"></i>Custom Block
                                    </button>
                                </div>
                            </div>
                            ${renderSortableBlocksHtml(rc.blocks, 'receipt')}
                        </div>

                        <div class="mb-4 pb-3 border-bottom border-secondary border-opacity-10">
                            <label class="lobey-label mb-2">Visible Receipt Fields</label>
                            <div class="row g-2">
                                ${RECEIPT_FIELD_OPTIONS.map(([key, label]) => `
                                    <div class="col-12 col-sm-6">
                                        <label class="wb-toggle-row py-1 px-2">
                                            <span class="small text-white">${escapeHtml(label)}</span>
                                            <span class="form-check form-switch mb-0">
                                                <input class="form-check-input rc-field-chk" type="checkbox" data-rc-field="${key}" ${rc.fields[key] ? 'checked' : ''} />
                                            </span>
                                        </label>
                                    </div>
                                `).join('')}
                            </div>
                        </div>

                        <div class="mb-3">
                            <label class="lobey-label">Receipt Notice / Payment Terms</label>
                            <div id="rte-receipt-intro"></div>
                        </div>
                        <div>
                            <label class="lobey-label">Receipt Footer &amp; Disclaimer</label>
                            <div id="rte-receipt-footer"></div>
                        </div>
                    `;

                    subtabHost.querySelector('#rc-title-input')?.addEventListener('input', (e) => {
                        rc.title = e.target.value;
                        refreshPreview();
                    });
                    subtabHost.querySelector('#rc-style-select')?.addEventListener('change', (e) => {
                        rc.style = e.target.value;
                        refreshPreview();
                    });
                    subtabHost.querySelectorAll('.rc-field-chk').forEach((chk) => {
                        chk.addEventListener('change', () => {
                            rc.fields[chk.dataset.rcField] = chk.checked;
                            refreshPreview();
                        });
                    });
                    subtabHost.querySelector('#rc-add-custom-block-btn')?.addEventListener('click', () => {
                        const newId = `custom_${Date.now().toString(36)}`;
                        rc.blocks.push({
                            id: newId,
                            type: 'custom',
                            label: 'Bank & Remittance Info',
                            html: '<p>Please quote <strong>{{admission_no}}</strong> on all bank transfers for {{school_name}}.</p>',
                            enabled: true
                        });
                        expandedCustomBlockId = newId;
                        renderBrandingSubtab();
                        refreshPreview();
                    });
                    subtabHost.querySelector('#rc-reset-blocks-btn')?.addEventListener('click', () => {
                        rc.blocks = DEFAULT_RECEIPT_BLOCKS.map((b) => ({ ...b }));
                        expandedCustomBlockId = null;
                        renderBrandingSubtab();
                        refreshPreview();
                    });

                    bindSortableBlocksController(
                        subtabHost,
                        rc.blocks,
                        'receipt',
                        DOCUMENT_MERGE_TOKENS.receipt,
                        renderBrandingSubtab,
                        refreshPreview
                    );

                    activeEditors.push(
                        mountRichTextEditor(subtabHost.querySelector('#rte-receipt-intro'), {
                            value: branding.receipt_intro_html,
                            preset: 'full',
                            minHeight: '104px',
                            placeholder: 'e.g. Thank you for remitting fees for {{student_name}} ({{term_label}}, {{academic_year}}).',
                            mergeTokens: DOCUMENT_MERGE_TOKENS.receipt,
                            ariaLabel: 'Receipt notice and payment terms',
                            onChange: (html) => { branding.receipt_intro_html = html; refreshPreview(); }
                        }),
                        mountRichTextEditor(subtabHost.querySelector('#rte-receipt-footer'), {
                            value: branding.receipt_footer,
                            preset: 'compact',
                            minHeight: '72px',
                            placeholder: 'Official computer-generated receipt. Valid without alteration.',
                            mergeTokens: DOCUMENT_MERGE_TOKENS.receipt,
                            ariaLabel: 'Receipt footer note',
                            onChange: (html) => { branding.receipt_footer = html; refreshPreview(); }
                        })
                    );
                }

                // ------------------------------------------------------------
                // SUB-TAB 3: FULL REPORT CARD CUSTOMIZER (D&D + COLUMNS + RTE)
                // ------------------------------------------------------------
                else if (brandingSubtab === 'report_card') {
                    const rep = branding.report_card_config;
                    subtabHost.innerHTML = `
                        <div class="row g-2 mb-3">
                            <div class="col-sm-7">
                                <label class="lobey-label">Report Card Title</label>
                                <input type="text" id="rep-title-input" value="${escapeHtml(rep.title)}" placeholder="TERMLY ACADEMIC REPORT CARD" class="form-control form-control-sm lobey-input" />
                            </div>
                            <div class="col-sm-5">
                                <label class="lobey-label">Sheet Preset</label>
                                <select id="rep-style-select" class="form-select form-select-sm lobey-input">
                                    <option value="classic" ${rep.style === 'classic' ? 'selected' : ''}>Classic Academic</option>
                                    <option value="minimal" ${rep.style === 'minimal' ? 'selected' : ''}>Minimal Modern</option>
                                    <option value="executive" ${rep.style === 'executive' ? 'selected' : ''}>Executive Band</option>
                                    <option value="compact" ${rep.style === 'compact' ? 'selected' : ''}>Compact Single-Page</option>
                                </select>
                            </div>
                        </div>

                        <div class="mb-3">
                            <label class="lobey-label">Next Term Resumption Date / Note</label>
                            <input type="text" id="rep-next-term-input" value="${escapeHtml(rep.next_term_begins)}" placeholder="e.g. Monday, 12th January 2027 \u00b7 8:00 AM" class="form-control form-control-sm lobey-input" />
                        </div>

                        <div class="mb-4 pb-3 border-bottom border-secondary border-opacity-10">
                            <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
                                <div class="min-w-0">
                                    <label class="lobey-label mb-0">Report Card Sections Order</label>
                                    <div class="text-subtle-ink" style="font-size:0.72rem;">Drag sections to customize A4 layout or insert custom domains/notices.</div>
                                </div>
                                <div class="d-flex gap-1 flex-shrink-0">
                                    <button type="button" id="rep-reset-blocks-btn" class="btn btn-ghost-minimal btn-sm py-1 px-2" title="Reset default order">Reset</button>
                                    <button type="button" id="rep-add-custom-block-btn" class="btn btn-ghost-minimal btn-sm py-1 px-2">
                                        <i class="fa-solid fa-plus me-1" aria-hidden="true"></i>Custom Block
                                    </button>
                                </div>
                            </div>
                            ${renderSortableBlocksHtml(rep.blocks, 'report')}
                        </div>

                        <div class="mb-3 pb-3 border-bottom border-secondary border-opacity-10">
                            <label class="lobey-label mb-2">Score Table Columns</label>
                            <div class="row g-2">
                                ${RC_TABLE_COL_OPTIONS.map(([key, label]) => `
                                    <div class="col-12 col-sm-6">
                                        <label class="wb-toggle-row py-1 px-2">
                                            <span class="small text-white">${escapeHtml(label)}</span>
                                            <span class="form-check form-switch mb-0">
                                                <input class="form-check-input rep-col-chk" type="checkbox" data-rep-col="${key}" ${rep.table_columns[key] ? 'checked' : ''} />
                                            </span>
                                        </label>
                                    </div>
                                `).join('')}
                            </div>
                        </div>

                        <div class="mb-3 pb-3 border-bottom border-secondary border-opacity-10">
                            <label class="lobey-label mb-2">Student Profile Grid Fields</label>
                            <div class="row g-2">
                                ${RC_PROFILE_FIELD_OPTIONS.map(([key, label]) => `
                                    <div class="col-12 col-sm-6">
                                        <label class="wb-toggle-row py-1 px-2">
                                            <span class="small text-white">${escapeHtml(label)}</span>
                                            <span class="form-check form-switch mb-0">
                                                <input class="form-check-input rep-prof-chk" type="checkbox" data-rep-prof="${key}" ${rep.profile_fields[key] ? 'checked' : ''} />
                                            </span>
                                        </label>
                                    </div>
                                `).join('')}
                            </div>
                        </div>

                        <div class="mb-4 pb-3 border-bottom border-secondary border-opacity-10">
                            <label class="lobey-label mb-2">Remarks, Key &amp; Signatory Options</label>
                            <div class="row g-2">
                                ${RC_EXTRA_OPTIONS.map(([key, label]) => `
                                    <div class="col-12 col-sm-6">
                                        <label class="wb-toggle-row py-1 px-2">
                                            <span class="small text-white">${escapeHtml(label)}</span>
                                            <span class="form-check form-switch mb-0">
                                                <input class="form-check-input rep-extra-chk" type="checkbox" data-rep-extra="${key}" ${rep.extras[key] ? 'checked' : ''} />
                                            </span>
                                        </label>
                                    </div>
                                `).join('')}
                            </div>
                        </div>

                        <div class="mb-3">
                            <label class="lobey-label">Report Card Header / Grading Policy Banner</label>
                            <div id="rte-rc-header"></div>
                        </div>
                        <div class="mb-3">
                            <label class="lobey-label">Default Principal's Remark &amp; Resumption Note</label>
                            <div id="rte-rc-principal"></div>
                        </div>
                        <div>
                            <label class="lobey-label">Report Card Footer / Stamp Disclaimer</label>
                            <div id="rte-rc-footer"></div>
                        </div>
                    `;

                    subtabHost.querySelector('#rep-title-input')?.addEventListener('input', (e) => {
                        rep.title = e.target.value;
                        refreshPreview();
                    });
                    subtabHost.querySelector('#rep-style-select')?.addEventListener('change', (e) => {
                        rep.style = e.target.value;
                        refreshPreview();
                    });
                    subtabHost.querySelector('#rep-next-term-input')?.addEventListener('input', (e) => {
                        rep.next_term_begins = e.target.value;
                        refreshPreview();
                    });
                    subtabHost.querySelectorAll('.rep-col-chk').forEach((chk) => {
                        chk.addEventListener('change', () => {
                            rep.table_columns[chk.dataset.repCol] = chk.checked;
                            refreshPreview();
                        });
                    });
                    subtabHost.querySelectorAll('.rep-prof-chk').forEach((chk) => {
                        chk.addEventListener('change', () => {
                            rep.profile_fields[chk.dataset.repProf] = chk.checked;
                            refreshPreview();
                        });
                    });
                    subtabHost.querySelectorAll('.rep-extra-chk').forEach((chk) => {
                        chk.addEventListener('change', () => {
                            rep.extras[chk.dataset.repExtra] = chk.checked;
                            refreshPreview();
                        });
                    });
                    subtabHost.querySelector('#rep-add-custom-block-btn')?.addEventListener('click', () => {
                        const newId = `custom_${Date.now().toString(36)}`;
                        rep.blocks.push({
                            id: newId,
                            type: 'custom',
                            label: 'Affective & Conduct Notice',
                            html: '<p><strong>Conduct &amp; Punctuality:</strong> Evaluated continuously throughout {{term_label}} ({{academic_year}}).</p>',
                            enabled: true
                        });
                        expandedCustomBlockId = newId;
                        renderBrandingSubtab();
                        refreshPreview();
                    });
                    subtabHost.querySelector('#rep-reset-blocks-btn')?.addEventListener('click', () => {
                        rep.blocks = DEFAULT_REPORT_CARD_BLOCKS.map((b) => ({ ...b }));
                        expandedCustomBlockId = null;
                        renderBrandingSubtab();
                        refreshPreview();
                    });

                    bindSortableBlocksController(
                        subtabHost,
                        rep.blocks,
                        'report',
                        DOCUMENT_MERGE_TOKENS.report_card,
                        renderBrandingSubtab,
                        refreshPreview
                    );

                    activeEditors.push(
                        mountRichTextEditor(subtabHost.querySelector('#rte-rc-header'), {
                            value: branding.report_card_header_html,
                            preset: 'compact',
                            minHeight: '72px',
                            placeholder: 'e.g. Official Term Academic Statement for {{student_name}} ({{class_arm}}).',
                            mergeTokens: DOCUMENT_MERGE_TOKENS.report_card,
                            ariaLabel: 'Report card header note',
                            onChange: (html) => { branding.report_card_header_html = html; refreshPreview(); }
                        }),
                        mountRichTextEditor(subtabHost.querySelector('#rte-rc-principal'), {
                            value: branding.report_card_principal_default_html,
                            preset: 'full',
                            minHeight: '104px',
                            placeholder: 'e.g. Keep up the good effort. Next term resumes promptly at 8:00 AM.',
                            mergeTokens: DOCUMENT_MERGE_TOKENS.report_card,
                            ariaLabel: 'Default principal remark template',
                            onChange: (html) => { branding.report_card_principal_default_html = html; refreshPreview(); }
                        }),
                        mountRichTextEditor(subtabHost.querySelector('#rte-rc-footer'), {
                            value: branding.report_card_footer_html,
                            preset: 'compact',
                            minHeight: '68px',
                            placeholder: 'Leave blank to inherit the general Document Footer note.',
                            mergeTokens: DOCUMENT_MERGE_TOKENS.report_card,
                            ariaLabel: 'Report card footer note',
                            onChange: (html) => { branding.report_card_footer_html = html; refreshPreview(); }
                        })
                    );
                }

                // ------------------------------------------------------------
                // SUB-TAB 4: OFFICIAL LETTERHEAD / CIRCULAR TEMPLATE
                // ------------------------------------------------------------
                else if (brandingSubtab === 'letter') {
                    subtabHost.innerHTML = `
                        <div>
                            <label class="lobey-label">Official School Letter / Parent Circular Template</label>
                            <div id="rte-letter-body"></div>
                            <div class="lobey-field-hint">Design reusable parent circulars, admission letters, or official school announcements and print directly with your crest, watermark, and signature.</div>
                        </div>
                    `;

                    activeEditors.push(
                        mountRichTextEditor(subtabHost.querySelector('#rte-letter-body'), {
                            value: branding.official_letter_template_html,
                            preset: 'full',
                            minHeight: '220px',
                            placeholder: 'Compose your official school letter or circular template...',
                            mergeTokens: DOCUMENT_MERGE_TOKENS.letter,
                            ariaLabel: 'Official school letter template',
                            onChange: (html) => { branding.official_letter_template_html = html; refreshPreview(); }
                        })
                    );
                }

                refreshPreview();
            }

            bodyEl.querySelectorAll('[data-doc-subtab]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    brandingSubtab = btn.dataset.docSubtab;
                    if (brandingSubtab === 'receipt' || brandingSubtab === 'report_card' || brandingSubtab === 'letter') {
                        previewDocType = brandingSubtab;
                    }
                    expandedCustomBlockId = null;
                    renderBrandingSubtab();
                });
            });

            bodyEl.querySelector('#doc-preview-select-btn')?.addEventListener('click', (e) => {
                openMenu({
                    trigger: e.currentTarget,
                    width: 220,
                    items: [
                        {
                            label: 'Receipt Template',
                            subtitle: 'Thermal & A4 fee payment slip',
                            icon: 'receipt',
                            active: previewDocType === 'receipt',
                            onSelect: () => {
                                previewDocType = 'receipt';
                                const lbl = bodyEl.querySelector('#doc-preview-select-label');
                                if (lbl) lbl.textContent = 'Receipt';
                                refreshPreview();
                            }
                        },
                        {
                            label: 'Report Card Template',
                            subtitle: 'Term assessment grade sheet',
                            icon: 'file-text',
                            active: previewDocType === 'report_card',
                            onSelect: () => {
                                previewDocType = 'report_card';
                                const lbl = bodyEl.querySelector('#doc-preview-select-label');
                                if (lbl) lbl.textContent = 'Report Card';
                                refreshPreview();
                            }
                        },
                        {
                            label: 'Official Letterhead',
                            subtitle: 'Institutional formal correspondence',
                            icon: 'file-invoice',
                            active: previewDocType === 'letter',
                            onSelect: () => {
                                previewDocType = 'letter';
                                const lbl = bodyEl.querySelector('#doc-preview-select-label');
                                if (lbl) lbl.textContent = 'Letter';
                                refreshPreview();
                            }
                        }
                    ]
                });
            });

            bodyEl.querySelector('#print-doc-template-btn')?.addEventListener('click', openPrintablePreviewWindow);

            renderBrandingSubtab();

            bodyEl.querySelector('#branding-form')?.addEventListener('submit', async (e) => {
                e.preventDefault();
                const btn = bodyEl.querySelector('#save-branding-btn');

                // -- Optimistic UI: immediately show success state --
                const origHtml = btn?.innerHTML;
                if (btn) {
                    btn.innerHTML = '<i class="fa-solid fa-check me-1" aria-hidden="true"></i> Saved';
                    btn.classList.add('btn-success');
                    btn.disabled = true;
                }
                toast.info('Saving Branding', 'Your customizations are being saved across all terminals...');

                try {
                    const res = await fetch('/api/v1/settings/save', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ document_branding: branding })
                    });
                    if (!res.ok) throw new Error('Could not save document branding.');
                    await refreshTenantCache(tenant);
                    onTenantUpdated?.(tenant);
                    toast.success('Branding & templates saved', 'Receipts, report cards, and letterheads will now use your customized layouts online and offline.');
                    // Keep success state briefly, then restore
                    setTimeout(() => {
                        if (btn) {
                            btn.innerHTML = origHtml || '<i class="fa-solid fa-cloud-arrow-up me-1" aria-hidden="true"></i> Save Branding &amp; Templates';
                            btn.classList.remove('btn-success');
                            btn.disabled = false;
                        }
                    }, 1500);
                } catch (err) {
                    toast.error('Save failed', err.message);
                    // -- Optimistic rollback: restore button --
                    if (btn) {
                        btn.innerHTML = origHtml || '<i class="fa-solid fa-cloud-arrow-up me-1" aria-hidden="true"></i> Save Branding &amp; Templates';
                        btn.classList.remove('btn-success');
                        btn.disabled = false;
                    }
                }
            });
        }

        // ====================================================================
        // TAB 3: PUBLIC SCHOOL WEBSITE BUILDER (MULTI-PRESET + D&D + RICH EDITOR)
        // ====================================================================
        if (activeTab === 'website') {
            renderWebsiteBuilder(bodyEl, tenant, {
                onTenantUpdated,
                refreshTenantCache
            });
        }
    }

    draw();
}
