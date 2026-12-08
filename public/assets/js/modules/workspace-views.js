import { db } from '../db.js';
import { enqueueMutation } from '../sync.js';
import {
    escapeHtml,
    formatCurrency,
    renderEmptyState,
    setFieldError,
    clearFieldError,
    setButtonLoading,
    bindPasswordToggles,
    renderCollapsibleSection,
    bindCollapsibleSections
} from '../ui/components.js';
import { renderIcon } from '../ui/icons.js';
import { openMenu, openSlideOver } from '../ui/overlays.js';
import { paginateArray, renderPaginationBar, bindPaginationBar } from '../ui/pagination.js';
import { openStudentFinancialStatementDrawer } from '../ui/financial-statement.js';
import { shouldMaskFinance } from '../ui/permissions.js';
import { renderBsCollapse } from '../ui/disclosure.js';
import { renderMarketplaceVaultSkeleton } from '../ui/skeletons.js';
import { toast, renderActionBanner, bindActionBanners, confirmDialog } from '../ui/notifications.js';
import {
    getFirstRunSetupStatus,
    mountFirstRunSetupWizard,
    resumeFirstRunSetup
} from './first-run-setup.js';
import {
    loadAcademicStructure,
    resolveSectionForArm,
    autoBuildPromotionMatrix
} from './sections-promotion.js';

function isPaystackConfigured(tenant) {
    const cat = (tenant.marketplace_catalog || []).find((m) => m.slug === 'paystack_gateway');
    if (cat) return Boolean(cat.is_installed && cat.has_secrets);
    return (tenant.modules || []).some((m) => m.module_slug === 'paystack_gateway');
}

function buildMiniSparklineSvg(values) {
    const pts = values.length >= 2 ? values : [65, 72, 70, 84, 88, 86, 92];
    const max = Math.max(...pts, 100);
    const min = Math.min(...pts, 0);
    const span = Math.max(1, max - min);
    const w = 88;
    const h = 24;
    const coords = pts.map((v, i) => {
        const x = (i / (pts.length - 1)) * w;
        const y = h - ((v - min) / span) * (h - 4) - 2;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
    }).join(' ');
    return `
        <svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true" style="overflow:visible;">
            <polyline fill="none" stroke="rgba(243,242,238,0.65)" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" points="${coords}" />
        </svg>
    `;
}

function buildSectionDonutSvg(segments, total) {
    const r = 46;
    const cx = 60;
    const cy = 60;
    const circ = 2 * Math.PI * r;
    const shades = ['#F3F2EE', '#A5ABB6', '#6C727F', '#454A55', '#2F343E'];

    if (total === 0) {
        return `
            <svg viewBox="0 0 120 120" width="128" height="128" role="img" aria-label="No students enrolled yet">
                <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="rgba(255,255,255,0.08)" stroke-width="12" />
                <text x="${cx}" y="${cy + 4}" text-anchor="middle" fill="#9296A0" font-size="11">0</text>
            </svg>
        `;
    }

    let offset = 0;
    const arcs = segments.map((seg, i) => {
        const len = (seg.count / total) * circ;
        const dash = `${Math.max(0, len - 2).toFixed(2)} ${circ.toFixed(2)}`;
        const strokeOffset = (-offset).toFixed(2);
        offset += len;
        return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${shades[i % shades.length]}" stroke-width="12" stroke-dasharray="${dash}" stroke-dashoffset="${strokeOffset}" transform="rotate(-90 ${cx} ${cy})" />`;
    }).join('');

    return `
        <svg viewBox="0 0 120 120" width="128" height="128" role="img" aria-label="Enrollment distribution by section">
            <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="rgba(255,255,255,0.06)" stroke-width="12" />
            ${arcs}
            <text x="${cx}" y="${cy - 2}" text-anchor="middle" fill="#F3F2EE" font-size="18" font-family="Instrument Serif, Georgia, serif">${total}</text>
            <text x="${cx}" y="${cy + 13}" text-anchor="middle" fill="#9296A0" font-size="8.5" letter-spacing="0.06em">STUDENTS</text>
        </svg>
    `;
}

/**
 * ============================================================================
 * 1. Executive Workspace Dashboard Overview (/overview)
 * Clean, unclustered layout with Analytics Lens tabs, Contextual Menus,
 * Alerts Slide-Over Drawer, and Record Detail Overlays.
 * ============================================================================
 */
export async function mountWorkspaceDashboard({ mountEl, tenant, operator, navigateTo }) {
    const [rawArms, rawStudents, rawAssessments, rawAttendance, ledger, setupStatus, structure] = await Promise.all([
        db.class_arms.where('tenant_id').equals(tenant.id).toArray(),
        db.students.where('tenant_id').equals(tenant.id).toArray(),
        db.assessments.where('tenant_id').equals(tenant.id).toArray(),
        db.attendance_logs.where('tenant_id').equals(tenant.id).toArray(),
        db.bursary_ledger_entries.toArray(),
        getFirstRunSetupStatus(tenant.id),
        loadAcademicStructure(tenant)
    ]);

    const classArms = rawArms.filter((x) => !x.is_deleted);
    const students = rawStudents.filter((x) => !x.is_deleted && (x.status || 'active') === 'active');
    const assessments = rawAssessments.filter((x) => !x.is_deleted);
    const attendance = rawAttendance.filter((x) => !x.is_deleted);

    const curr = tenant.curriculum || {};
    const currency = (tenant.modules || []).find((m) => m.module_slug === 'bursary_ledger')?.public_settings?.currency || 'NGN';
    const isAdmin = ['school_owner', 'principal'].includes(operator.role);
    const needsSetup = isAdmin && !setupStatus.completed;
    const pskReady = isPaystackConfigured(tenant);

    // 1. KPI: Enrollment & Plan Capacity
    const maxStudents = tenant.plan?.max_students ?? 250;
    const capacityPct = maxStudents ? Math.min(100, Math.round((students.length / maxStudents) * 100)) : 100;
    const femaleCount = students.filter((s) => s.gender === 'F').length;
    const maleCount = students.length - femaleCount;

    // 2. KPI: Bursary Collection Metrics & Channel Breakdown
    let totalBilled = 0;
    let totalCollected = 0;
    const channelTotals = new Map();
    for (const e of ledger) {
        const amt = Number(e.amount) || 0;
        if (e.entry_type === 'debit') {
            totalBilled += amt;
        } else {
            totalCollected += amt;
            const ch = e.payment_channel || 'cash';
            channelTotals.set(ch, (channelTotals.get(ch) || 0) + amt);
        }
    }
    const collectionRate = totalBilled > 0
        ? Math.min(100, Math.round((totalCollected / totalBilled) * 100))
        : (totalCollected > 0 ? 100 : 0);

    // Recent 6-day collection bar series
    const dayBuckets = [];
    for (let i = 5; i >= 0; i--) {
        const d = new Date();
        d.setDate(d.getDate() - i);
        const key = d.toISOString().slice(0, 10);
        const label = d.toLocaleDateString(undefined, { weekday: 'short' });
        dayBuckets.push({ key, label, amount: 0 });
    }
    const bucketMap = new Map(dayBuckets.map((b) => [b.key, b]));
    for (const e of ledger) {
        if (e.entry_type !== 'credit') continue;
        const dayKey = new Date(Number(e.created_at_ms) || Date.now()).toISOString().slice(0, 10);
        if (bucketMap.has(dayKey)) {
            bucketMap.get(dayKey).amount += Number(e.amount) || 0;
        }
    }
    const maxBarAmt = Math.max(...dayBuckets.map((b) => b.amount), 1);

    // 3. KPI: Attendance Rate Today & 7-day Trend
    const todayStr = new Date().toISOString().slice(0, 10);
    const todayLogs = attendance.filter((a) => a.attendance_date === todayStr);
    const presentToday = todayLogs.filter((a) => a.status === 'present' || a.status === 'late').length;
    const absentToday = todayLogs.filter((a) => a.status === 'absent').length;
    const attendanceRate = todayLogs.length > 0 ? Math.round((presentToday / todayLogs.length) * 100) : 0;

    const attSparkValues = [];
    for (let i = 6; i >= 0; i--) {
        const d = new Date();
        d.setDate(d.getDate() - i);
        const k = d.toISOString().slice(0, 10);
        const logs = attendance.filter((a) => a.attendance_date === k);
        if (logs.length > 0) {
            const p = logs.filter((a) => a.status === 'present' || a.status === 'late').length;
            attSparkValues.push(Math.round((p / logs.length) * 100));
        }
    }

    // 4. KPI: Academic Performance & Grade Distribution
    const avgScore = assessments.length > 0
        ? (assessments.reduce((s, a) => s + (Number(a.total_score) || 0), 0) / assessments.length)
        : 0;

    const gradeBands = [
        { label: 'Distinction (75-100%)', count: 0, fill: '' },
        { label: 'Merit / Credit (60-74%)', count: 0, fill: '' },
        { label: 'Pass (45-59%)', count: 0, fill: 'is-sync' },
        { label: 'Needs Support (< 45%)', count: 0, fill: 'is-warning' }
    ];
    for (const a of assessments) {
        const sc = Number(a.total_score) || 0;
        if (sc >= 75) gradeBands[0].count++;
        else if (sc >= 60) gradeBands[1].count++;
        else if (sc >= 45) gradeBands[2].count++;
        else gradeBands[3].count++;
    }

    // 5. Enrollment by Academic Section & Promotion Matrix Readiness
    const sections = structure.sections || [];
    const sectionCounts = sections.map((sec) => {
        const secArms = classArms.filter((a) => resolveSectionForArm(a, sections)?.id === sec.id);
        const secArmIds = new Set(secArms.map((a) => a.id));
        const secStudents = students.filter((s) => secArmIds.has(s.class_arm_id));
        return { ...sec, arms: secArms, armCount: secArmIds.size, count: secStudents.length };
    });

    const effectiveMatrix = (structure.promotion_matrix && structure.promotion_matrix.length > 0)
        ? structure.promotion_matrix
        : autoBuildPromotionMatrix(sections, classArms);
    const mappedArmsCount = effectiveMatrix.filter((m) => m.action === 'graduate' || (m.action === 'promote' && m.target_arm_id)).length;
    const graduatingArmsCount = effectiveMatrix.filter((m) => m.action === 'graduate').length;

    const recentReceipts = ledger
        .filter((e) => e.entry_type === 'credit')
        .sort((a, b) => (Number(b.created_at_ms) || 0) - (Number(a.created_at_ms) || 0))
        .slice(0, 6);
    const studentMap = new Map(rawStudents.map((s) => [s.id, `${s.first_name} ${s.last_name}`]));
    const shades = ['#F3F2EE', '#A5ABB6', '#6C727F', '#454A55', '#2F343E'];

    const alertsCount = (needsSetup ? 1 : 0) + (!pskReady ? 1 : 0);
    let activeLens = 'overview'; // 'overview' | 'financials' | 'academics'

    const openAlertsDrawer = () => {
        openSlideOver({
            title: 'Workspace Advisories & Setup',
            subtitle: `${tenant.school_name} \u00b7 Actionable notifications`,
            kicker: 'WORKSPACE ADVISORIES',
            icon: 'bell',
            badge: alertsCount > 0 ? `${alertsCount} active` : 'All clear',
            size: 'lg',
            expandable: true,
            bodyHtml: `
                ${!pskReady ? `
                    <div class="surface-inset p-3 mb-3">
                        <div class="d-flex align-items-start gap-3">
                            <span class="text-warning mt-1 flex-shrink-0">${renderIcon('alert-triangle', { size: 17 })}</span>
                            <div class="flex-grow-1">
                                <div class="small fw-semibold text-white mb-1">Payment gateway keys not yet connected</div>
                                <p class="text-muted-ink small mb-2" style="line-height:1.55;">
                                    Connect Paystack or Mono in the App Store to accept online card and direct debit tuition collections. Offline bursary receipts remain active.
                                </p>
                                <button type="button" class="btn btn-ghost-minimal btn-sm px-3" id="drawer-go-store">
                                    Open App Store
                                </button>
                            </div>
                        </div>
                    </div>
                ` : ''}

                ${needsSetup ? `
                    <div id="dash-setup-drawer-host"></div>
                ` : ''}

                ${alertsCount === 0 ? renderEmptyState({
                    icon: 'check-circle',
                    title: 'Everything looks healthy',
                    description: 'Your workspace setup, payment channels, and offline sync engine are ready.'
                }) : ''}
            `,
            onMount: async ({ bodyEl, close }) => {
                bodyEl.querySelector('#drawer-go-store')?.addEventListener('click', () => {
                    close();
                    navigateTo('/marketplace');
                });
                if (needsSetup) {
                    if (setupStatus.dismissed) await resumeFirstRunSetup(tenant.id);
                    const host = bodyEl.querySelector('#dash-setup-drawer-host');
                    if (host) {
                        await mountFirstRunSetupWizard({
                            mountEl: host,
                            tenant,
                            operator,
                            onDone: () => {
                                close();
                                mountWorkspaceDashboard({ mountEl, tenant, operator, navigateTo });
                            },
                            onDismiss: () => {
                                close();
                                mountWorkspaceDashboard({ mountEl, tenant, operator, navigateTo });
                            }
                        });
                    }
                }
            }
        });
    };

    const openReceiptInspector = (receipt) => {
        if (!receipt) return;
        const stName = studentMap.get(receipt.student_id) || 'Student';
        const dt = new Date(Number(receipt.created_at_ms) || Date.now()).toLocaleString();
        openSlideOver({
            title: receipt.receipt_no || 'Bursary Receipt',
            subtitle: `${stName} \u00b7 ${receipt.academic_year || ''} ${receipt.term_label || ''}`.trim(),
            kicker: 'OFFICIAL RECEIPT',
            icon: 'receipt',
            badge: String(receipt.payment_channel || 'cash').replace(/_/g, ' '),
            size: 'sm',
            expandable: true,
            menuItems: [
                {
                    label: 'Open Full Bursary Ledger',
                    icon: 'file-text',
                    onSelect: () => navigateTo('/bursary')
                },
                {
                    label: 'Copy Receipt Number',
                    icon: 'copy',
                    onSelect: () => {
                        navigator.clipboard?.writeText(receipt.receipt_no || '');
                        toast.success('Copied', `Receipt ${receipt.receipt_no} copied to clipboard.`);
                    }
                }
            ],
            bodyHtml: `
                <div class="surface-inset p-4 mb-3 text-center">
                    <div class="text-subtle-ink small mb-1">Verified Credit Amount</div>
                    <div class="font-editorial display-6 text-white tabular-nums">${escapeHtml(formatCurrency(receipt.amount, currency))}</div>
                </div>
                <div class="d-flex flex-column">
                    <div class="list-row-item d-flex justify-content-between small">
                        <span class="text-muted-ink">Student</span>
                        <span class="text-white fw-medium">${escapeHtml(stName)}</span>
                    </div>
                    <div class="list-row-item d-flex justify-content-between small">
                        <span class="text-muted-ink">Description</span>
                        <span class="text-white">${escapeHtml(receipt.title || 'Fee Payment')}</span>
                    </div>
                    <div class="list-row-item d-flex justify-content-between small">
                        <span class="text-muted-ink">Channel</span>
                        <span class="text-white text-capitalize">${escapeHtml(String(receipt.payment_channel || 'cash').replace(/_/g, ' '))}</span>
                    </div>
                    <div class="list-row-item d-flex justify-content-between small">
                        <span class="text-muted-ink">Recorded On</span>
                        <span class="text-white">${escapeHtml(dt)}</span>
                    </div>
                    ${receipt.external_reference ? `
                        <div class="list-row-item d-flex justify-content-between small">
                            <span class="text-muted-ink">Reference</span>
                            <span class="font-mono-subtle text-white">${escapeHtml(receipt.external_reference)}</span>
                        </div>
                    ` : ''}
                </div>
            `,
            footerHtml: `
                <button type="button" class="btn btn-ghost-minimal btn-sm px-3" data-drawer-close>Close</button>
                <button type="button" class="btn btn-primary-minimal btn-sm px-3" id="ov-open-bursary-btn">Open Full Ledger</button>
            `,
            onMount: ({ el, close }) => {
                el.querySelector('#ov-open-bursary-btn')?.addEventListener('click', () => {
                    close();
                    navigateTo('/bursary');
                });
            }
        });
    };

    const openSectionInspector = (sec) => {
        if (!sec) return;
        openSlideOver({
            title: sec.name,
            subtitle: `${sec.armCount} class arm${sec.armCount === 1 ? '' : 's'} \u00b7 ${sec.count} active student${sec.count === 1 ? '' : 's'}`,
            kicker: 'SECTION DIRECTORY',
            icon: 'sections',
            size: 'sm',
            expandable: true,
            bodyHtml: sec.arms.length === 0
                ? renderEmptyState({ icon: 'layers', title: 'No class arms in this section', description: 'Assign class arms inside Sections & Promotions.' })
                : `
                    <div class="d-flex flex-column">
                        ${sec.arms.map((arm) => {
                            const cnt = students.filter((s) => s.class_arm_id === arm.id).length;
                            const cap = Number(arm.capacity) || 40;
                            const pct = Math.min(100, Math.round((cnt / cap) * 100));
                            return `
                                <div class="list-row-item">
                                    <div class="d-flex justify-content-between align-items-center small mb-1">
                                        <span class="fw-medium text-white">${escapeHtml(arm.level_name)} ${escapeHtml(arm.arm_label)}</span>
                                        <span class="text-muted-ink tabular-nums">${cnt} / ${cap}</span>
                                    </div>
                                    <div class="lobey-progress-track">
                                        <div class="lobey-progress-fill" style="width:${pct}%;"></div>
                                    </div>
                                </div>
                            `;
                        }).join('')}
                    </div>
                `,
            footerHtml: `
                <button type="button" class="btn btn-ghost-minimal btn-sm px-3" data-drawer-close>Close</button>
                <button type="button" class="btn btn-primary-minimal btn-sm px-3" id="ov-go-sections-btn">Manage Sections</button>
            `,
            onMount: ({ el, close }) => {
                el.querySelector('#ov-go-sections-btn')?.addEventListener('click', () => {
                    close();
                    navigateTo('/sections');
                });
            }
        });
    };

    const renderRevenueCard = () => `
        <div class="surface-card p-4 h-100 d-flex flex-column justify-content-between">
            <div class="d-flex justify-content-between align-items-start gap-2 mb-2">
                <div class="d-flex align-items-start gap-2">
                    <span class="text-subtle-ink mt-1">${renderIcon('bursary', { size: 18 })}</span>
                    <div>
                        <h2 class="h6 fw-semibold text-white mb-0">Bursary Collections (6 Days)</h2>
                        <p class="small text-subtle-ink mb-0">Verified online gateways &amp; offline minted receipts</p>
                    </div>
                </div>
                <button type="button" class="lobey-icon-btn" id="dash-rev-menu-btn" aria-label="Revenue card actions" aria-haspopup="menu" aria-expanded="false">
                    ${renderIcon('more-horizontal', { size: 16 })}
                </button>
            </div>

            <div class="lobey-bar-chart my-2" role="img" aria-label="Six-day fee collections bar chart">
                ${dayBuckets.map((b) => {
                    const pct = b.amount > 0 ? Math.max(8, Math.round((b.amount / maxBarAmt) * 100)) : 4;
                    return `
                        <div class="lobey-bar-col" title="${escapeHtml(b.label)}: ${escapeHtml(formatCurrency(b.amount, currency))}">
                            <div class="lobey-bar-track">
                                <div class="lobey-bar-fill ${b.amount === 0 ? 'is-muted' : ''}" style="height:${pct}%;"></div>
                            </div>
                            <div class="text-subtle-ink" style="font-size:0.72rem;">${escapeHtml(b.label)}</div>
                        </div>
                    `;
                }).join('')}
            </div>

            <div class="section-divider pt-3 mt-2 d-flex flex-wrap justify-content-between align-items-center gap-2 small">
                <div class="d-flex flex-wrap gap-3">
                    ${channelTotals.size > 0
                        ? Array.from(channelTotals.entries()).map(([ch, amt]) => `
                            <span class="text-muted-ink">
                                <span class="text-capitalize">${escapeHtml(ch.replace(/_/g, ' '))}:</span>
                                <strong class="text-white ms-1 tabular-nums">${escapeHtml(formatCurrency(amt, currency))}</strong>
                            </span>
                        `).join('')
                        : '<span class="text-subtle-ink">Record a payment in Checkout or Bursary to populate live channel analytics.</span>'}
                </div>
            </div>
        </div>
    `;

    const renderEnrollmentCard = () => `
        <div class="surface-card p-4 h-100 d-flex flex-column justify-content-between">
            <div class="d-flex justify-content-between align-items-start gap-2 mb-3">
                <div class="d-flex align-items-start gap-2">
                    <span class="text-subtle-ink mt-1">${renderIcon('sections', { size: 18 })}</span>
                    <div>
                        <h2 class="h6 fw-semibold text-white mb-0">Enrollment by Section</h2>
                        <p class="small text-subtle-ink mb-0">Click any section to inspect arms in overlay</p>
                    </div>
                </div>
                <button type="button" class="lobey-icon-btn" id="dash-sec-menu-btn" aria-label="Enrollment card actions" aria-haspopup="menu" aria-expanded="false">
                    ${renderIcon('more-horizontal', { size: 16 })}
                </button>
            </div>

            <div class="d-flex flex-column flex-sm-row align-items-center gap-4 my-auto">
                <div class="flex-shrink-0">
                    ${buildSectionDonutSvg(sectionCounts, students.length)}
                </div>
                <div class="flex-grow-1 w-100 d-flex flex-column gap-2">
                    ${sectionCounts.map((sec, i) => {
                        const share = students.length > 0 ? Math.round((sec.count / students.length) * 100) : 0;
                        return `
                            <button type="button" class="lobey-interactive-row text-start border-0 bg-transparent p-1 rounded" data-inspect-section="${escapeHtml(sec.id)}">
                                <div class="d-flex justify-content-between align-items-center small mb-1">
                                    <span class="d-flex align-items-center gap-2 text-white">
                                        <span style="width:8px;height:8px;border-radius:2px;background:${shades[i % shades.length]};display:inline-block;"></span>
                                        <span>${escapeHtml(sec.name)}</span>
                                    </span>
                                    <span class="text-muted-ink tabular-nums">${sec.count} <span class="text-subtle-ink">(${share}%)</span></span>
                                </div>
                                <div class="lobey-progress-track">
                                    <div class="lobey-progress-fill" style="width:${share}%; background:${shades[i % shades.length]};"></div>
                                </div>
                            </button>
                        `;
                    }).join('')}
                </div>
            </div>
        </div>
    `;

    const renderGradeBandsCard = () => `
        <div class="surface-card p-4 h-100">
            <div class="d-flex justify-content-between align-items-center mb-3">
                <div class="d-flex align-items-start gap-2">
                    <span class="text-subtle-ink mt-1">${renderIcon('academics', { size: 18 })}</span>
                    <div>
                        <h2 class="h6 fw-semibold text-white mb-0">Grade Performance Bands</h2>
                        <p class="small text-subtle-ink mb-0">Evaluated from ${assessments.length} continuous assessment records</p>
                    </div>
                </div>
                <a href="/academics" data-spa-link class="lobey-icon-btn" data-tooltip="Open Gradebook" aria-label="Open Gradebook">
                    ${renderIcon('academics', { size: 15 })}
                </a>
            </div>

            <div class="d-flex flex-column gap-3 mb-4">
                ${gradeBands.map((band) => {
                    const pct = assessments.length > 0 ? Math.round((band.count / assessments.length) * 100) : 0;
                    return `
                        <div>
                            <div class="d-flex justify-content-between small mb-1">
                                <span class="text-muted-ink">${escapeHtml(band.label)}</span>
                                <span class="text-white tabular-nums">${band.count} <span class="text-subtle-ink">(${pct}%)</span></span>
                            </div>
                            <div class="lobey-progress-track">
                                <div class="lobey-progress-fill ${band.fill}" style="width:${pct}%;"></div>
                            </div>
                        </div>
                    `;
                }).join('')}
            </div>

            <div class="surface-inset p-3 d-flex justify-content-between align-items-center flex-wrap gap-2">
                <div>
                    <div class="small fw-semibold text-white">Promotion Mapping Matrix</div>
                    <div class="text-subtle-ink" style="font-size:0.75rem;">
                        ${mappedArmsCount}/${effectiveMatrix.length} mapped \u00b7 ${graduatingArmsCount} graduating arm${graduatingArmsCount === 1 ? '' : 's'}
                    </div>
                </div>
                <a href="/sections" data-spa-link class="lobey-icon-btn" data-tooltip="Configure Promotion Mapping" aria-label="Configure Promotion Mapping">
                    ${renderIcon('sections', { size: 15 })}
                </a>
            </div>
        </div>
    `;

    const renderReceiptsCard = () => `
        <div class="surface-card p-4 h-100">
            <div class="d-flex justify-content-between align-items-center mb-3">
                <div class="d-flex align-items-start gap-2">
                    <span class="text-subtle-ink mt-1">${renderIcon('receipt', { size: 18 })}</span>
                    <div>
                        <h2 class="h6 fw-semibold text-white mb-0">Recent Bursary Receipts</h2>
                        <p class="small text-subtle-ink mb-0">Click a receipt row to inspect details in slide-over</p>
                    </div>
                </div>
                <a href="/checkout" data-spa-link class="lobey-icon-btn" data-tooltip="Record New Receipt" aria-label="Record New Receipt">
                    ${renderIcon('plus', { size: 15 })}
                </a>
            </div>

            ${recentReceipts.length === 0 ? renderEmptyState({
                icon: 'receipt',
                title: 'No receipts issued yet',
                description: 'Collect online Paystack/Mono tuition payments or mint instant 0ms offline receipts in Fee Checkout.',
                ctaLabel: 'Open Fee Checkout',
                ctaHref: '/checkout'
            }) : `
                <div class="table-responsive">
                    <table class="lobey-table">
                        <thead>
                            <tr>
                                <th>Receipt</th>
                                <th>Student</th>
                                <th>Channel</th>
                                <th class="text-end">Amount</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${recentReceipts.map((r) => `
                                <tr class="lobey-clickable-row" data-inspect-receipt="${escapeHtml(r.id)}">
                                    <td class="font-mono-subtle text-white">${escapeHtml(r.receipt_no || 'RCT')}</td>
                                    <td>
                                        <div class="text-white small fw-medium">${escapeHtml(studentMap.get(r.student_id) || 'Student')}</div>
                                        <div class="text-subtle-ink" style="font-size:0.72rem;">${escapeHtml(r.title)}</div>
                                    </td>
                                    <td><span class="lobey-pill text-capitalize">${escapeHtml(String(r.payment_channel || 'cash').replace(/_/g, ' '))}</span></td>
                                    <td class="text-end text-white fw-medium tabular-nums">${escapeHtml(formatCurrency(r.amount, currency))}</td>
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>
                </div>
            `}
        </div>
    `;

    function drawDashboard() {
        mountEl.innerHTML = `
            <!-- Greeting, Lens Switcher & Contextual Menus Header -->
            <div class="d-flex justify-content-between align-items-end flex-wrap gap-3 mb-4">
                <div>
                    <p class="text-subtle-ink small mb-1">${escapeHtml(curr.name || 'Executive Workspace')} \u00b7 ${escapeHtml(curr.calendar?.labels?.[0] || 'Active Term')}</p>
                    <h1 class="font-editorial display-6 text-white mb-0">Executive Analytics</h1>
                </div>
                <div class="d-flex align-items-center gap-2 flex-wrap">
                    <div class="lobey-subtabs" role="tablist" aria-label="Analytics focus">
                        <button type="button" class="lobey-subtab ${activeLens === 'overview' ? 'active' : ''} d-inline-flex align-items-center gap-2" data-dash-lens="overview">
                            ${renderIcon('analytics', { size: 14 })}
                            <span>Overview</span>
                        </button>
                        <button type="button" class="lobey-subtab ${activeLens === 'financials' ? 'active' : ''} d-inline-flex align-items-center gap-2" data-dash-lens="financials">
                            ${renderIcon('bursary', { size: 14 })}
                            <span>Financials</span>
                        </button>
                        <button type="button" class="lobey-subtab ${activeLens === 'academics' ? 'active' : ''} d-inline-flex align-items-center gap-2" data-dash-lens="academics">
                            ${renderIcon('academics', { size: 14 })}
                            <span>Academics</span>
                        </button>
                    </div>

                    ${alertsCount > 0 ? `
                        <button type="button" id="dash-alerts-btn" class="btn btn-ghost-minimal btn-sm px-3 py-2 d-inline-flex align-items-center gap-2 border-warning border-opacity-50 text-warning" data-tooltip="Open Workspace Advisories" data-tooltip-pos="bottom">
                            ${renderIcon('bell', { size: 15 })}
                            <span class="tabular-nums">${alertsCount}</span>
                        </button>
                    ` : ''}

                    <button type="button" id="dash-actions-menu-btn" class="btn btn-primary-minimal btn-sm px-3 py-2 d-inline-flex align-items-center gap-2" aria-haspopup="menu" aria-expanded="false">
                        ${renderIcon('plus', { size: 15 })}
                        <span>Actions</span>
                        ${renderIcon('chevron-down', { size: 14 })}
                    </button>
                </div>
            </div>

            <!-- TOP ROW: 4 Calm Executive KPI Metric Cards (Horizontally scrollable on mobile) -->
            <div class="row g-3 mb-4 lp-hscroll-row lp-hscroll-row--compact">
                <div class="col-sm-6 col-xl-3">
                    <div class="lobey-kpi-card">
                        <div class="d-flex justify-content-between align-items-center mb-3">
                            <span class="small text-muted-ink fw-medium">Active Students</span>
                            <span class="lobey-kpi-icon">${renderIcon('students', { size: 17 })}</span>
                        </div>
                        <div class="d-flex align-items-baseline justify-content-between gap-2 mb-2">
                            <div class="lobey-kpi-value">${students.length}</div>
                            <span class="lobey-kpi-delta">${femaleCount}F \u00b7 ${maleCount}M</span>
                        </div>
                        <div>
                            <div class="lobey-progress-track mb-1">
                                <div class="lobey-progress-fill" style="width:${capacityPct}%;"></div>
                            </div>
                            <div class="d-flex justify-content-between text-subtle-ink" style="font-size:0.72rem;">
                                <span>${escapeHtml((tenant.plan?.name || 'Starter'))} capacity</span>
                                <span>${maxStudents ? `${students.length} / ${maxStudents}` : 'Unlimited'}</span>
                            </div>
                        </div>
                    </div>
                </div>

                <div class="col-sm-6 col-xl-3">
                    <div class="lobey-kpi-card">
                        <div class="d-flex justify-content-between align-items-center mb-3">
                            <span class="small text-muted-ink fw-medium">Fee Collection Rate</span>
                            <span class="lobey-kpi-icon">${renderIcon('bursary', { size: 17 })}</span>
                        </div>
                        <div class="d-flex align-items-baseline justify-content-between gap-2 mb-2">
                            <div class="lobey-kpi-value">${collectionRate}%</div>
                            <span class="lobey-kpi-delta ${collectionRate >= 70 ? 'is-positive' : (totalBilled > 0 ? 'is-warning' : '')}">
                                ${escapeHtml(formatCurrency(totalCollected, currency))}
                            </span>
                        </div>
                        <div>
                            <div class="lobey-progress-track mb-1">
                                <div class="lobey-progress-fill is-success" style="width:${collectionRate}%;"></div>
                            </div>
                            <div class="d-flex justify-content-between text-subtle-ink" style="font-size:0.72rem;">
                                <span>Billed: ${escapeHtml(formatCurrency(totalBilled, currency))}</span>
                                <span>Due: ${escapeHtml(formatCurrency(Math.max(0, totalBilled - totalCollected), currency))}</span>
                            </div>
                        </div>
                    </div>
                </div>

                <div class="col-sm-6 col-xl-3">
                    <div class="lobey-kpi-card">
                        <div class="d-flex justify-content-between align-items-center mb-3">
                            <span class="small text-muted-ink fw-medium">Attendance Today</span>
                            <span class="lobey-kpi-icon">${renderIcon('clipboard-check', { size: 17 })}</span>
                        </div>
                        <div class="d-flex align-items-end justify-content-between gap-2 mb-2">
                            <div class="lobey-kpi-value">${todayLogs.length > 0 ? `${attendanceRate}%` : '\u2014'}</div>
                            <div>${buildMiniSparklineSvg(attSparkValues)}</div>
                        </div>
                        <div class="d-flex justify-content-between text-subtle-ink" style="font-size:0.72rem;">
                            <span>${todayLogs.length > 0 ? `${presentToday} present \u00b7 ${absentToday} absent` : 'No roll-call logged today'}</span>
                            <a href="/academics" data-spa-link class="text-muted-ink text-decoration-none">Log \u2192</a>
                        </div>
                    </div>
                </div>

                <div class="col-sm-6 col-xl-3">
                    <div class="lobey-kpi-card">
                        <div class="d-flex justify-content-between align-items-center mb-3">
                            <span class="small text-muted-ink fw-medium">Mean Assessment Score</span>
                            <span class="lobey-kpi-icon">${renderIcon('analytics', { size: 17 })}</span>
                        </div>
                        <div class="d-flex align-items-baseline justify-content-between gap-2 mb-2">
                            <div class="lobey-kpi-value">${assessments.length > 0 ? `${avgScore.toFixed(1)}%` : '\u2014'}</div>
                            <span class="lobey-kpi-delta">${sections.length} Sections</span>
                        </div>
                        <div class="d-flex justify-content-between text-subtle-ink" style="font-size:0.72rem;">
                            <span>${assessments.length} graded entries \u00b7 ${classArms.length} arms</span>
                            <a href="/academics" data-spa-link class="text-muted-ink text-decoration-none">Grid \u2192</a>
                        </div>
                    </div>
                </div>
            </div>

            <!-- FOCUSED ANALYTICS CANVAS (Unclustered by Lens) -->
            ${activeLens === 'overview' ? `
                <div class="row g-3 mb-4">
                    <div class="col-xl-7">${renderRevenueCard()}</div>
                    <div class="col-xl-5">${renderEnrollmentCard()}</div>
                </div>
                <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 surface-card px-4 py-3">
                    <div class="small text-muted-ink d-flex align-items-center gap-2">
                        ${renderIcon('layers', { size: 16, className: 'text-subtle-ink' })}
                        <span>Switch lens to <strong class="text-white">Financials</strong> for recent receipts or <strong class="text-white">Academics</strong> for grade bands &amp; promotion readiness.</span>
                    </div>
                    <div class="d-flex gap-2">
                        <button type="button" class="btn btn-ghost-minimal btn-sm px-3 d-inline-flex align-items-center gap-2" data-dash-lens="financials">
                            ${renderIcon('receipt', { size: 13 })}
                            <span>Receipts (${recentReceipts.length})</span>
                        </button>
                        <button type="button" class="btn btn-ghost-minimal btn-sm px-3 d-inline-flex align-items-center gap-2" data-dash-lens="academics">
                            ${renderIcon('sections', { size: 13 })}
                            <span>Grades &amp; Promotions</span>
                        </button>
                    </div>
                </div>
            ` : ''}

            ${activeLens === 'financials' ? `
                <div class="row g-3">
                    <div class="col-xl-5">${renderRevenueCard()}</div>
                    <div class="col-xl-7">${renderReceiptsCard()}</div>
                </div>
            ` : ''}

            ${activeLens === 'academics' ? `
                <div class="row g-3">
                    <div class="col-xl-6">${renderGradeBandsCard()}</div>
                    <div class="col-xl-6">${renderEnrollmentCard()}</div>
                </div>
            ` : ''}
        `;

        mountEl.querySelectorAll('[data-spa-link]').forEach((a) => {
            a.addEventListener('click', (e) => {
                e.preventDefault();
                navigateTo(a.getAttribute('href'));
            });
        });

        mountEl.querySelectorAll('[data-dash-lens]').forEach((btn) => {
            btn.addEventListener('click', () => {
                activeLens = btn.dataset.dashLens;
                drawDashboard();
            });
        });

        mountEl.querySelector('#dash-alerts-btn')?.addEventListener('click', openAlertsDrawer);

        mountEl.querySelector('#dash-actions-menu-btn')?.addEventListener('click', (e) => {
            openMenu({
                trigger: e.currentTarget,
                width: 248,
                items: [
                    { type: 'label', label: 'Quick Workflows' },
                    { label: 'Collect Fee / Mint Receipt', subtitle: 'Unified 3-step checkout', icon: 'checkout', onSelect: () => navigateTo('/checkout') },
                    { label: 'Enroll Student', subtitle: 'Open Student Directory', icon: 'user-plus', onSelect: () => navigateTo('/directory') },
                    { label: 'Log Roll-Call / Scores', subtitle: 'Academics & Gradebook', icon: 'academics', onSelect: () => navigateTo('/academics') },
                    { label: 'Promotion Matrix', subtitle: 'Class progression rules', icon: 'sections', onSelect: () => navigateTo('/sections') },
                    { type: 'divider' },
                    {
                        label: 'Workspace Advisories',
                        subtitle: alertsCount > 0 ? `${alertsCount} items need attention` : 'All systems healthy',
                        icon: 'bell',
                        badge: alertsCount > 0 ? String(alertsCount) : '',
                        onSelect: openAlertsDrawer
                    }
                ]
            });
        });

        mountEl.querySelector('#dash-rev-menu-btn')?.addEventListener('click', (e) => {
            openMenu({
                trigger: e.currentTarget,
                width: 224,
                items: [
                    { label: 'Open Full Bursary Ledger', icon: 'bursary', onSelect: () => navigateTo('/bursary') },
                    { label: 'Collect New Fee', icon: 'checkout', onSelect: () => navigateTo('/checkout') },
                    { type: 'divider' },
                    { label: 'View Recent Receipts', icon: 'receipt', onSelect: () => { activeLens = 'financials'; drawDashboard(); } }
                ]
            });
        });

        mountEl.querySelector('#dash-sec-menu-btn')?.addEventListener('click', (e) => {
            openMenu({
                trigger: e.currentTarget,
                width: 228,
                items: [
                    { label: 'Manage Sections & Promotions', icon: 'sections', onSelect: () => navigateTo('/sections') },
                    { label: 'Open Student Directory', icon: 'directory', onSelect: () => navigateTo('/directory') },
                    { type: 'divider' },
                    { label: 'View Grade Bands', icon: 'analytics', onSelect: () => { activeLens = 'academics'; drawDashboard(); } }
                ]
            });
        });

        mountEl.querySelectorAll('[data-inspect-receipt]').forEach((row) => {
            row.addEventListener('click', () => {
                const rec = recentReceipts.find((r) => r.id === row.dataset.inspectReceipt);
                openReceiptInspector(rec);
            });
        });

        mountEl.querySelectorAll('[data-inspect-section]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const sec = sectionCounts.find((s) => s.id === btn.dataset.inspectSection);
                openSectionInspector(sec);
            });
        });
    }

    drawDashboard();
}

/**
 * ============================================================================
 * 2. Student Directory & Class Arms (/directory)
 * Decluttered: forms moved into clean Slide-Over Overlays, segmented view,
 * and contextual row menus.
 * ============================================================================
 */
export async function mountDirectoryView({ mountEl, tenant, operator, navigateTo, initialStudentId = '', initialArmId = '', initialTab = 'students' }) {
    let activeTab = initialTab === 'arms' ? 'arms' : 'students'; // 'students' | 'arms'
    let searchQuery = '';
    let filterArmId = initialArmId || 'ALL';
    let pendingProfileStudentId = initialStudentId || '';
    let dirPage = 1;
    let dirPageSize = 15;

    async function loadAndDraw() {
        const classArms = (await db.class_arms.where('tenant_id').equals(tenant.id).toArray()).filter((x) => !x.is_deleted);
        const students = (await db.students.where('tenant_id').equals(tenant.id).toArray()).filter((x) => !x.is_deleted);
        const armMap = new Map(classArms.map((a) => [a.id, `${a.level_name} ${a.arm_label}`]));

        const openAddArmDrawer = () => {
            openSlideOver({
                title: 'Add Class Arm',
                subtitle: 'Saved locally at 0ms and synced automatically',
                kicker: 'DIRECTORY STRUCTURE',
                icon: 'layers',
                size: 'sm',
                bodyHtml: `
                    <form id="dir-add-arm-form" novalidate>
                        <div class="mb-3">
                            <label for="arm-level" class="lobey-label">Class Level</label>
                            <input id="arm-level" required placeholder="e.g. JSS 1, Grade 4, Year 7" class="form-control lobey-input" />
                        </div>
                        <div class="row g-2 mb-3">
                            <div class="col-6">
                                <label for="arm-label" class="lobey-label">Arm Label</label>
                                <input id="arm-label" required value="A" placeholder="A / Gold" class="form-control lobey-input" />
                            </div>
                            <div class="col-6">
                                <label for="arm-capacity" class="lobey-label">Capacity</label>
                                <input id="arm-capacity" type="number" min="5" max="200" value="40" class="form-control lobey-input font-mono-subtle" />
                            </div>
                        </div>
                        <div class="mb-4">
                            <label for="arm-stage" class="lobey-label">Stage / Section</label>
                            <input id="arm-stage" value="General" placeholder="Primary / Junior Secondary" class="form-control lobey-input" />
                        </div>
                        <button type="submit" id="dir-add-arm-btn" class="btn btn-primary-minimal w-100 py-2">Save Class Arm</button>
                    </form>
                `,
                onMount: ({ bodyEl, close }) => {
                    bodyEl.querySelector('#dir-add-arm-form')?.addEventListener('submit', async (e) => {
                        e.preventDefault();
                        const submitForm = e.currentTarget;
                        if (submitForm.dataset.submitting === '1') return;
                        submitForm.dataset.submitting = '1';
                        const submitBtn = submitForm.querySelector('[type="submit"]');
                        if (submitBtn) submitBtn.disabled = true;
                        try {
                        const lvlEl = bodyEl.querySelector('#arm-level');
                        const lblEl = bodyEl.querySelector('#arm-label');
                        const capEl = bodyEl.querySelector('#arm-capacity');
                        const stageEl = bodyEl.querySelector('#arm-stage');
                        clearFieldError(lvlEl);
                        if (!lvlEl.value.trim()) {
                            setFieldError(lvlEl, 'Enter a class level (e.g. JSS 1).');
                            return;
                        }
                        const now = Date.now();
                        const arm = {
                            id: crypto.randomUUID(),
                            tenant_id: tenant.id,
                            stage_name: stageEl.value.trim() || 'General',
                            level_name: lvlEl.value.trim(),
                            arm_label: lblEl.value.trim() || 'A',
                            capacity: Number(capEl.value) || 40,
                            updated_at: now,
                            is_deleted: 0
                        };
                        await db.class_arms.put(arm);
                        await enqueueMutation({
                            tenantId: tenant.id,
                            userId: operator.id,
                            moduleSlug: 'core_directory',
                            entityTable: 'class_arms',
                            entityId: arm.id,
                            action: 'upsert',
                            payload: arm,
                            label: `Class arm ${arm.level_name} ${arm.arm_label}`
                        });
                        toast.success('Class arm added', `${arm.level_name} ${arm.arm_label} saved locally.`);
                        close();
                        loadAndDraw();
                        } finally {
                            delete submitForm.dataset.submitting;
                            if (submitBtn) submitBtn.disabled = false;
                        }
                    });
                }
            });
        };

        const openEnrollStudentDrawer = () => {
            const nextAdm = `ADM-${new Date().getFullYear()}-${String(students.length + 1).padStart(3, '0')}`;
            openSlideOver({
                title: 'Enroll New Student',
                subtitle: 'Works offline and syncs automatically',
                kicker: 'NEW ENROLLMENT',
                icon: 'user-plus',
                size: 'md',
                expandable: true,
                bodyHtml: classArms.length === 0 ? `
                    ${renderEmptyState({
                        icon: 'layers',
                        title: 'Create a class arm first',
                        description: 'Add at least one class arm before enrolling students into the directory.',
                        ctaLabel: 'Add Class Arm',
                        ctaId: 'ov-create-arm-first'
                    })}
                ` : `
                    <form id="dir-add-student-form" novalidate>
                        <div class="lobey-collapsible-stack">
                            ${renderCollapsibleSection({
                                id: 'dir-sec-basic',
                                title: 'Basic Identity & Class Placement',
                                subtitle: 'Admission number, full name and class arm',
                                icon: 'user',
                                open: true,
                                bodyHtml: `
                                    <div class="row g-3">
                                        <div class="col-sm-6">
                                            <label for="stu-first" class="lobey-label">First Name</label>
                                            <input id="stu-first" required autofocus placeholder="Amina" class="form-control lobey-input" />
                                        </div>
                                        <div class="col-sm-6">
                                            <label for="stu-last" class="lobey-label">Last Name</label>
                                            <input id="stu-last" required placeholder="Okafor" class="form-control lobey-input" />
                                        </div>
                                        <div class="col-sm-6">
                                            <label for="stu-adm" class="lobey-label">Admission No.</label>
                                            <input id="stu-adm" required value="${escapeHtml(nextAdm)}" class="form-control lobey-input font-mono-subtle tabular-nums" />
                                        </div>
                                        <div class="col-sm-6">
                                            <label for="stu-gender" class="lobey-label">Gender</label>
                                            <select id="stu-gender" class="form-select lobey-input">
                                                <option value="F">Female</option>
                                                <option value="M">Male</option>
                                            </select>
                                        </div>
                                        <div class="col-12">
                                            <label for="stu-arm" class="lobey-label">Class Arm</label>
                                            <select id="stu-arm" class="form-select lobey-input">
                                                ${classArms.map((a) => `<option value="${escapeHtml(a.id)}">${escapeHtml(a.level_name)} ${escapeHtml(a.arm_label)}</option>`).join('')}
                                            </select>
                                        </div>
                                    </div>
                                `
                            })}

                            ${renderCollapsibleSection({
                                id: 'dir-sec-guardians',
                                title: 'Guardian & Emergency Contacts',
                                subtitle: 'Parent name, primary phone & secondary contact',
                                icon: 'phone',
                                open: true,
                                bodyHtml: `
                                    <div class="row g-3">
                                        <div class="col-sm-6">
                                            <label for="stu-gname" class="lobey-label">Guardian Name (Optional)</label>
                                            <input id="stu-gname" placeholder="Mrs. Okafor" class="form-control lobey-input" />
                                        </div>
                                        <div class="col-sm-6">
                                            <label for="stu-gphone" class="lobey-label">Guardian Phone (Optional)</label>
                                            <input id="stu-gphone" placeholder="+234..." class="form-control lobey-input font-mono-subtle" />
                                        </div>
                                        <div class="col-12">
                                            <label for="stu-sec-guardian" class="lobey-label">Secondary Guardian / Emergency Contact</label>
                                            <input id="stu-sec-guardian" placeholder="Mr. Okafor \u00b7 +234..." class="form-control lobey-input" />
                                        </div>
                                    </div>
                                `
                            })}

                            ${renderCollapsibleSection({
                                id: 'dir-sec-medical',
                                title: 'Medical Notes & Health Guidance',
                                subtitle: 'Allergies, blood group or emergency health guidance',
                                icon: 'shield-check',
                                open: false,
                                bodyHtml: `
                                    <div>
                                        <label for="stu-medical" class="lobey-label">Medical Notes / Allergies</label>
                                        <textarea id="stu-medical" rows="2" placeholder="Asthma inhaler, blood group, allergies..." class="form-control lobey-input"></textarea>
                                    </div>
                                `
                            })}
                        </div>
                    </form>
                `,
                footerHtml: classArms.length === 0 ? `
                    <button type="button" class="btn btn-ghost-minimal btn-sm px-3" data-drawer-close>Close</button>
                ` : `
                    <button type="button" class="btn btn-ghost-minimal btn-sm px-3" data-drawer-close>Cancel</button>
                    <button type="submit" form="dir-add-student-form" id="dir-add-stu-btn" class="btn btn-primary-minimal btn-sm px-4">Enroll Student</button>
                `,
                onMount: ({ bodyEl, footerEl, markDirty, close }) => {
                    bindCollapsibleSections(bodyEl);
                    bodyEl.querySelector('#ov-create-arm-first')?.addEventListener('click', () => {
                        close(true);
                        openAddArmDrawer();
                    });
                    bodyEl.querySelector('#dir-add-student-form')?.addEventListener('submit', async (e) => {
                        e.preventDefault();
                        const fnEl = bodyEl.querySelector('#stu-first');
                        const lnEl = bodyEl.querySelector('#stu-last');
                        const admEl = bodyEl.querySelector('#stu-adm');
                        const armEl = bodyEl.querySelector('#stu-arm');
                        const submitBtn = footerEl.querySelector('#dir-add-stu-btn');
                        clearFieldError(fnEl);
                        clearFieldError(lnEl);
                        clearFieldError(admEl);

                        let ok = true;
                        if (!fnEl.value.trim()) { setFieldError(fnEl, 'Required'); ok = false; }
                        if (!lnEl.value.trim()) { setFieldError(lnEl, 'Required'); ok = false; }
                        if (!admEl.value.trim()) { setFieldError(admEl, 'Required'); ok = false; }
                        if (!ok) return;

                        setButtonLoading(submitBtn, true, 'Saving...');
                        const now = Date.now();
                        const student = {
                            id: crypto.randomUUID(),
                            tenant_id: tenant.id,
                            admission_no: admEl.value.trim().toUpperCase(),
                            first_name: fnEl.value.trim(),
                            last_name: lnEl.value.trim(),
                            gender: bodyEl.querySelector('#stu-gender')?.value ?? '',
                            class_arm_id: armEl.value,
                            guardian_name: bodyEl.querySelector('#stu-gname')?.value.trim() || null,
                            guardian_phone: bodyEl.querySelector('#stu-gphone')?.value.trim() || null,
                            secondary_guardian: bodyEl.querySelector('#stu-sec-guardian')?.value.trim() || null,
                            medical_notes: bodyEl.querySelector('#stu-medical')?.value.trim() || null,
                            status: 'active',
                            updated_at: now,
                            is_deleted: 0
                        };
                        await db.students.put(student);
                        await enqueueMutation({
                            tenantId: tenant.id,
                            userId: operator.id,
                            moduleSlug: 'core_directory',
                            entityTable: 'students',
                            entityId: student.id,
                            action: 'upsert',
                            payload: student,
                            label: `Enroll ${student.first_name} ${student.last_name}`
                        });
                        markDirty(false);
                        toast.success('Student enrolled', `${student.first_name} ${student.last_name} (${student.admission_no}) saved to device.`);
                        close(true);
                        loadAndDraw();
                    });
                }
            });
        };

        const openStudentProfileDrawer = (stu) => {
            if (!stu) return;
            openSlideOver({
                title: `${stu.first_name} ${stu.last_name}`,
                subtitle: `${stu.admission_no} \u00b7 ${armMap.get(stu.class_arm_id) || 'Unassigned'}`,
                kicker: 'STUDENT RECORD',
                icon: 'students',
                badge: stu.status || 'active',
                size: 'sm',
                expandable: true,
                menuItems: [
                    {
                        label: 'Copy Admission No.',
                        icon: 'copy',
                        onSelect: () => {
                            navigator.clipboard?.writeText(stu.admission_no || '');
                            toast.success('Copied', `Admission number ${stu.admission_no} copied.`);
                        }
                    },
                    {
                        label: 'Print Profile Sheet',
                        icon: 'printer',
                        onSelect: () => window.print()
                    }
                ],
                bodyHtml: `
                    <div class="lobey-collapsible-stack">
                        ${renderCollapsibleSection({
                            id: 'stu-ov-sec-academic',
                            title: 'Enrollment & Academic Placement',
                            subtitle: `${stu.admission_no} \u00b7 ${stu.gender === 'F' ? 'Female' : 'Male'}`,
                            icon: 'academics',
                            open: true,
                            bodyHtml: `
                                <div class="d-flex flex-column gap-2 small">
                                    <div class="list-row-item d-flex justify-content-between">
                                        <span class="text-muted-ink">Admission Number</span>
                                        <span class="font-mono-subtle text-white">${escapeHtml(stu.admission_no)}</span>
                                    </div>
                                    <div class="list-row-item d-flex justify-content-between">
                                        <span class="text-muted-ink">Class Arm</span>
                                        <span class="text-white">${escapeHtml(armMap.get(stu.class_arm_id) || 'Unassigned')}</span>
                                    </div>
                                    <div class="list-row-item d-flex justify-content-between">
                                        <span class="text-muted-ink">Gender</span>
                                        <span class="text-white">${stu.gender === 'F' ? 'Female' : 'Male'}</span>
                                    </div>
                                    <div class="list-row-item d-flex justify-content-between">
                                        <span class="text-muted-ink">Status</span>
                                        <span class="lobey-pill text-success">${escapeHtml(stu.status || 'Active')}</span>
                                    </div>
                                </div>
                            `
                        })}

                        ${renderCollapsibleSection({
                            id: 'stu-ov-sec-guardian',
                            title: 'Guardian & Emergency Contacts',
                            subtitle: stu.guardian_name ? `${stu.guardian_name}` : 'No guardian recorded',
                            icon: 'phone',
                            open: true,
                            bodyHtml: `
                                <div class="d-flex flex-column gap-2 small">
                                    <div class="list-row-item d-flex justify-content-between">
                                        <span class="text-muted-ink">Guardian</span>
                                        <span class="text-white">${escapeHtml(stu.guardian_name || '\u2014')}</span>
                                    </div>
                                    ${stu.guardian_phone ? `
                                        <div class="list-row-item d-flex justify-content-between">
                                            <span class="text-muted-ink">Guardian Phone</span>
                                            <span class="font-mono-subtle text-white">${escapeHtml(stu.guardian_phone)}</span>
                                        </div>
                                    ` : ''}
                                    ${stu.secondary_guardian ? `
                                        <div class="list-row-item d-flex justify-content-between">
                                            <span class="text-muted-ink">Secondary Contact</span>
                                            <span class="text-white">${escapeHtml(stu.secondary_guardian)}</span>
                                        </div>
                                    ` : ''}
                                </div>
                            `
                        })}

                        ${stu.medical_notes ? renderCollapsibleSection({
                            id: 'stu-ov-sec-medical',
                            title: 'Health & Medical Guidance',
                            subtitle: 'Allergies and care guidance',
                            icon: 'shield-check',
                            open: false,
                            bodyHtml: `
                                <div class="surface-inset p-3 small text-muted-ink">
                                    ${escapeHtml(stu.medical_notes)}
                                </div>
                            `
                        }) : ''}
                    </div>
                `,
                footerHtml: `
                    <div class="d-flex justify-content-between align-items-center w-100">
                        <button type="button" class="btn btn-ghost-minimal btn-sm px-3" data-drawer-close>Close</button>
                        <div class="d-flex align-items-center gap-2">
                            <button type="button" id="stu-ov-more-btn" class="lobey-icon-btn" data-tooltip="Financial Statement &amp; details" aria-label="More student actions" aria-haspopup="menu" aria-expanded="false">
                                ${renderIcon('more-horizontal', { size: 16 })}
                            </button>
                            <button type="button" class="btn btn-primary-minimal btn-sm px-3" id="stu-ov-collect">Collect Fee</button>
                        </div>
                    </div>
                `,
                onMount: ({ el, close }) => {
                    bindCollapsibleSections(el);
                    el.querySelector('#stu-ov-more-btn')?.addEventListener('click', (e) => {
                        const currency = (tenant.modules || []).find((m) => m.module_slug === 'bursary_ledger')?.public_settings?.currency || tenant.general_config?.default_currency || 'NGN';
                        openMenu({
                            trigger: e.currentTarget,
                            width: 230,
                            items: [
                                {
                                    label: 'Financial Statement',
                                    subtitle: 'FIFO waterfall running balance',
                                    icon: 'layers',
                                    onSelect: () => {
                                        close();
                                        openStudentFinancialStatementDrawer({
                                            tenant,
                                            student: stu,
                                            className: armMap.get(stu.class_arm_id) || 'Unassigned',
                                            currency,
                                            maskFinance: shouldMaskFinance(operator),
                                            onRecordPayment: () => navigateTo('/checkout')
                                        });
                                    }
                                }
                            ]
                        });
                    });
                    el.querySelector('#stu-ov-collect')?.addEventListener('click', () => {
                        close();
                        navigateTo('/checkout');
                    });
                }
            });
        };

        const q = searchQuery.trim().toLowerCase();
        const filteredStudents = students.filter((s) => {
            if (filterArmId !== 'ALL' && s.class_arm_id !== filterArmId) return false;
            if (!q) return true;
            return `${s.first_name} ${s.last_name} ${s.admission_no} ${s.guardian_name || ''}`.toLowerCase().includes(q);
        });
        const stuPaged = paginateArray(filteredStudents, dirPage, dirPageSize);
        dirPage = stuPaged.page;

        mountEl.innerHTML = `
            <div class="d-flex justify-content-between align-items-end flex-wrap gap-3 mb-4">
                <div>
                    <p class="text-subtle-ink small mb-1">Academic Directory</p>
                    <h1 class="font-editorial display-6 text-white mb-0">Students &amp; Class Arms</h1>
                </div>
                <div class="d-flex align-items-center gap-2 flex-wrap">
                    <div class="lobey-subtabs" role="tablist">
                        <button type="button" class="lobey-subtab ${activeTab === 'students' ? 'active' : ''}" data-dir-tab="students">
                            ${renderIcon('students', { size: 15 })} Students <span class="tabular-nums">(${students.length})</span>
                        </button>
                        <button type="button" class="lobey-subtab ${activeTab === 'arms' ? 'active' : ''}" data-dir-tab="arms">
                            ${renderIcon('layers', { size: 15 })} Class Arms <span class="tabular-nums">(${classArms.length})</span>
                        </button>
                    </div>

                    ${activeTab === 'students' ? `
                        <button type="button" id="dir-open-enroll-btn" class="btn btn-primary-minimal btn-sm px-3 py-2 d-inline-flex align-items-center gap-2">
                            ${renderIcon('user-plus', { size: 15 })}
                            <span>Enroll Student</span>
                        </button>
                    ` : `
                        <button type="button" id="dir-open-arm-btn" class="btn btn-primary-minimal btn-sm px-3 py-2 d-inline-flex align-items-center gap-2">
                            ${renderIcon('plus', { size: 15 })}
                            <span>Add Class Arm</span>
                        </button>
                    `}

                    <button type="button" id="dir-more-menu-btn" class="lobey-icon-btn" aria-label="Directory actions" aria-haspopup="menu" aria-expanded="false">
                        ${renderIcon('more-horizontal', { size: 17 })}
                    </button>
                </div>
            </div>

            ${activeTab === 'students' ? `
                <div class="surface-card p-3 p-md-4">
                    <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
                        <div class="lobey-search-pill flex-grow-1" style="max-width: 320px;">
                            ${renderIcon('search', { size: 15, className: 'text-subtle-ink' })}
                            <input id="dir-stu-search" type="search" value="${escapeHtml(searchQuery)}" placeholder="Search name, admission no., guardian..." />
                        </div>
                        <button type="button" class="btn btn-ghost-minimal btn-sm d-md-none d-inline-flex align-items-center gap-2 lobey-filter-toggle-btn" data-bs-toggle="collapse" data-bs-target="#dir-filters-collapse" aria-expanded="false" aria-controls="dir-filters-collapse">
                            <span>Filters</span>
                            <i class="fa-solid fa-chevron-down lobey-chevron" aria-hidden="true"></i>
                        </button>
                        <div class="collapse d-md-block" id="dir-filters-collapse">
                            <select id="dir-arm-filter" class="form-select lobey-input form-select-sm mt-2 mt-md-0" style="min-width: 175px; max-width: 100%;">
                                <option value="ALL">All Class Arms (${students.length})</option>
                                ${classArms.map((a) => `<option value="${escapeHtml(a.id)}" ${filterArmId === a.id ? 'selected' : ''}>${escapeHtml(a.level_name)} ${escapeHtml(a.arm_label)}</option>`).join('')}
                            </select>
                        </div>
                    </div>

                    ${filteredStudents.length === 0 ? renderEmptyState({
                        icon: 'students',
                        title: students.length === 0 ? 'Student directory is empty' : 'No matching students',
                        description: students.length === 0
                            ? 'Enroll your first student via the slide-over panel to start tracking attendance, grades, and fees.'
                            : 'Try adjusting your search or class arm filter.',
                        ctaLabel: students.length === 0 ? 'Enroll First Student' : '',
                        ctaId: students.length === 0 ? 'dir-empty-enroll-btn' : ''
                    }) : `
                        <div class="lobey-grid-scroll">
                            <table class="lobey-table lobey-table-fixed">
                                <thead>
                                    <tr>
                                        <th class="sticky-col table-col-name" style="min-width: 195px;">Student</th>
                                        <th class="table-col-adm" style="min-width: 130px;">Admission</th>
                                        <th class="table-col-nowrap" style="min-width: 140px;">Class</th>
                                        <th class="table-col-name" style="min-width: 150px;">Guardian</th>
                                        <th class="text-end table-col-actions" style="min-width: 80px;">Actions</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    ${stuPaged.items.map((s) => `
                                        <tr>
                                            <td class="sticky-col table-col-name">
                                                <button type="button" class="btn btn-link p-0 text-white fw-medium text-decoration-none text-start text-truncate d-block" data-view-student="${escapeHtml(s.id)}">
                                                    ${escapeHtml(s.first_name)} ${escapeHtml(s.last_name)}
                                                </button>
                                                <div class="text-subtle-ink" style="font-size:0.72rem;">${s.gender === 'F' ? 'Female' : 'Male'}</div>
                                            </td>
                                            <td class="font-mono-subtle tabular-nums text-muted-ink table-col-adm">${escapeHtml(s.admission_no)}</td>
                                            <td class="table-col-nowrap"><span class="lobey-pill">${escapeHtml(armMap.get(s.class_arm_id) || 'Unassigned')}</span></td>
                                            <td class="small text-muted-ink table-col-name">${escapeHtml(s.guardian_name || '\u2014')}</td>
                                            <td class="text-end table-col-actions">
                                                <button type="button" class="lobey-icon-btn" data-stu-menu="${escapeHtml(s.id)}" aria-label="Student actions" aria-haspopup="menu" aria-expanded="false">
                                                    ${renderIcon('more-horizontal', { size: 16 })}
                                                </button>
                                            </td>
                                        </tr>
                                    `).join('')}
                                </tbody>
                            </table>
                        </div>
                        ${renderPaginationBar({
                            ...stuPaged,
                            pageSizeOptions: [15, 30, 50, 100],
                            idPrefix: 'dir-stu',
                            itemLabel: 'students'
                        })}
                    `}
                </div>
            ` : `
                <div class="surface-card p-4">
                    <div class="d-flex justify-content-between align-items-center mb-3">
                        <h2 class="h6 fw-semibold text-white mb-0">Configured Class Arms</h2>
                        <span class="small text-subtle-ink">${classArms.length} active</span>
                    </div>
                    ${classArms.length === 0 ? renderEmptyState({
                        icon: 'layers',
                        title: 'No class arms configured',
                        description: 'Create your first class arm to organize enrolled students and assessments.',
                        ctaLabel: 'Add Class Arm',
                        ctaId: 'dir-empty-arm-btn'
                    }) : `
                        <div class="row g-3">
                            ${classArms.map((a) => {
                                const enrolled = students.filter((s) => s.class_arm_id === a.id).length;
                                const cap = Number(a.capacity) || 40;
                                const pct = Math.min(100, Math.round((enrolled / cap) * 100));
                                return `
                                    <div class="col-md-6 col-xl-4">
                                        <div class="surface-inset p-3 h-100 d-flex flex-column justify-content-between gap-3">
                                            <div class="d-flex justify-content-between align-items-start gap-2">
                                                <div>
                                                    <div class="fw-semibold text-white">${escapeHtml(a.level_name)} ${escapeHtml(a.arm_label)}</div>
                                                    <div class="text-subtle-ink small">${escapeHtml(a.stage_name || 'General')}</div>
                                                </div>
                                                <button type="button" class="lobey-icon-btn" data-arm-menu="${escapeHtml(a.id)}" aria-label="Class arm actions" aria-haspopup="menu" aria-expanded="false">
                                                    ${renderIcon('more-horizontal', { size: 16 })}
                                                </button>
                                            </div>
                                            <div>
                                                <div class="d-flex justify-content-between small mb-1">
                                                    <span class="text-muted-ink">Enrolled</span>
                                                    <span class="text-white tabular-nums">${enrolled} / ${cap}</span>
                                                </div>
                                                <div class="lobey-progress-track">
                                                    <div class="lobey-progress-fill" style="width:${pct}%;"></div>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                `;
                            }).join('')}
                        </div>
                    `}
                </div>
            `}
        `;

        mountEl.querySelectorAll('[data-dir-tab]').forEach((btn) => {
            btn.addEventListener('click', () => {
                activeTab = btn.dataset.dirTab;
                loadAndDraw();
            });
        });

        mountEl.querySelector('#dir-open-enroll-btn')?.addEventListener('click', openEnrollStudentDrawer);
        mountEl.querySelector('#dir-empty-enroll-btn')?.addEventListener('click', openEnrollStudentDrawer);
        mountEl.querySelector('#dir-open-arm-btn')?.addEventListener('click', openAddArmDrawer);
        mountEl.querySelector('#dir-empty-arm-btn')?.addEventListener('click', openAddArmDrawer);

        mountEl.querySelector('#dir-more-menu-btn')?.addEventListener('click', (e) => {
            openMenu({
                trigger: e.currentTarget,
                width: 230,
                items: [
                    { label: 'Enroll New Student', icon: 'user-plus', onSelect: openEnrollStudentDrawer },
                    { label: 'Add Class Arm', icon: 'layers', onSelect: openAddArmDrawer },
                    { type: 'divider' },
                    { label: 'Sections & Promotions', icon: 'sections', onSelect: () => navigateTo('/sections') },
                    { label: 'CSV Import / Export', icon: 'data-tools', onSelect: () => navigateTo('/data-tools') }
                ]
            });
        });

        const searchEl = mountEl.querySelector('#dir-stu-search');
        searchEl?.addEventListener('input', (e) => {
            searchQuery = e.target.value;
            dirPage = 1;
            loadAndDraw().then(() => {
                const next = mountEl.querySelector('#dir-stu-search');
                if (next) { next.focus(); next.setSelectionRange(next.value.length, next.value.length); }
            });
        });
        mountEl.querySelector('#dir-arm-filter')?.addEventListener('change', (e) => {
            filterArmId = e.target.value;
            dirPage = 1;
            loadAndDraw();
        });

        bindPaginationBar(mountEl, {
            idPrefix: 'dir-stu',
            onPageChange: (p) => { dirPage = p; loadAndDraw(); },
            onPageSizeChange: (sz) => { dirPageSize = sz; dirPage = 1; loadAndDraw(); }
        });

        mountEl.querySelectorAll('[data-view-student]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const stu = students.find((s) => s.id === btn.dataset.viewStudent);
                openStudentProfileDrawer(stu);
            });
        });

        mountEl.querySelectorAll('[data-stu-menu]').forEach((btn) => {
            btn.addEventListener('click', (e) => {
                const stu = students.find((s) => s.id === btn.dataset.stuMenu);
                if (!stu) return;
                openMenu({
                    trigger: e.currentTarget,
                    width: 230,
                    items: [
                        { label: 'Inspect Profile', icon: 'students', onSelect: () => openStudentProfileDrawer(stu) },
                        {
                            label: 'Financial Statement',
                            subtitle: 'Waterfall allocation & SOA',
                            icon: 'layers',
                            onSelect: () => {
                                const currency = (tenant.modules || []).find((m) => m.module_slug === 'bursary_ledger')?.public_settings?.currency || tenant.general_config?.default_currency || 'NGN';
                                openStudentFinancialStatementDrawer({
                                    tenant,
                                    student: stu,
                                    className: armMap.get(stu.class_arm_id) || 'Unassigned',
                                    currency,
                                    maskFinance: shouldMaskFinance(operator),
                                    onRecordPayment: () => navigateTo('/checkout')
                                });
                            }
                        },
                        { label: 'Collect Fee', icon: 'checkout', onSelect: () => navigateTo('/checkout') },
                        { label: 'Open Gradebook', icon: 'academics', onSelect: () => navigateTo('/academics') },
                        { type: 'divider' },
                        {
                            label: 'Archive Student',
                            icon: 'trash',
                            danger: true,
                            onSelect: async () => {
                                const confirmed = await confirmDialog({
                                    title: `Archive ${stu.first_name} ${stu.last_name}?`,
                                    message: 'This removes the student from active rosters while preserving historical ledger and academic records.',
                                    detail: stu.admission_no,
                                    confirmLabel: 'Archive Student',
                                    variant: 'danger'
                                });
                                if (!confirmed) return;
                                const updated = { ...stu, is_deleted: 1, updated_at: Date.now() };
                                await db.students.put(updated);
                                await enqueueMutation({
                                    tenantId: tenant.id,
                                    userId: operator.id,
                                    moduleSlug: 'core_directory',
                                    entityTable: 'students',
                                    entityId: updated.id,
                                    action: 'delete',
                                    payload: updated,
                                    label: `Archive ${stu.first_name} ${stu.last_name}`
                                });
                                toast.warning('Student archived', `${stu.first_name} ${stu.last_name} removed from active list.`);
                                loadAndDraw();
                            }
                        }
                    ]
                });
            });
        });

        mountEl.querySelectorAll('[data-arm-menu]').forEach((btn) => {
            btn.addEventListener('click', (e) => {
                const arm = classArms.find((a) => a.id === btn.dataset.armMenu);
                if (!arm) return;
                openMenu({
                    trigger: e.currentTarget,
                    width: 210,
                    items: [
                        {
                            label: 'View Enrolled Students',
                            icon: 'students',
                            onSelect: () => {
                                filterArmId = arm.id;
                                activeTab = 'students';
                                loadAndDraw();
                            }
                        },
                        { type: 'divider' },
                        {
                            label: 'Remove Class Arm',
                            icon: 'trash',
                            danger: true,
                            onSelect: async () => {
                                const confirmed = await confirmDialog({
                                    title: `Delete ${arm.level_name} ${arm.arm_label}?`,
                                    message: 'Removing this class arm archives it across all connected terminals. Enrolled student records remain intact.',
                                    confirmLabel: 'Delete Class Arm',
                                    variant: 'danger'
                                });
                                if (!confirmed) return;
                                const updated = { ...arm, is_deleted: 1, updated_at: Date.now() };
                                await db.class_arms.put(updated);
                                await enqueueMutation({
                                    tenantId: tenant.id,
                                    userId: operator.id,
                                    moduleSlug: 'core_directory',
                                    entityTable: 'class_arms',
                                    entityId: updated.id,
                                    action: 'delete',
                                    payload: updated,
                                    label: `Delete class arm ${arm.level_name} ${arm.arm_label}`
                                });
                                toast.warning('Class arm deleted', `${arm.level_name} ${arm.arm_label} removed.`);
                                loadAndDraw();
                            }
                        }
                    ]
                });
            });
        });

        if (pendingProfileStudentId) {
            const matchStu = students.find((s) => s.id === pendingProfileStudentId);
            pendingProfileStudentId = '';
            if (matchStu) {
                requestAnimationFrame(() => openStudentProfileDrawer(matchStu));
            }
        }
    }

    await loadAndDraw();
}

/**
 * ============================================================================
 * 3. Integrations Marketplace Vault (/marketplace fallback view)
 * ============================================================================
 */
export async function mountMarketplaceView({ mountEl, tenant, navigateTo }) {
    mountEl.innerHTML = renderMarketplaceVaultSkeleton();
    let catalog = tenant.marketplace_catalog || [];
    if (navigator.onLine) {
        try {
            const res = await fetch('/api/v1/marketplace');
            if (res.ok) {
                const json = await res.json();
                if (Array.isArray(json.modules)) {
                    catalog = json.modules;
                    tenant.marketplace_catalog = catalog;
                }
            }
        } catch { /* fallback to cached catalog */ }
    }

    mountEl.innerHTML = `
        <div class="d-flex justify-content-between align-items-end flex-wrap gap-3 mb-4">
            <div>
                <p class="text-subtle-ink small mb-1">Encrypted Module Vault</p>
                <h1 class="font-editorial display-6 text-white mb-0">Marketplace &amp; Integrations</h1>
            </div>
            <a href="/" data-spa-link class="btn btn-ghost-minimal btn-sm px-3 d-inline-flex align-items-center gap-1">
                ${renderIcon('arrow-left', { size: 14 })}<span>Workspace</span>
            </a>
        </div>

        ${!navigator.onLine ? renderActionBanner({
            variant: 'warning',
            title: 'Offline mode',
            message: 'Credential encryption requires a live connection to the server vault. Reconnect to update API keys.',
            dismissible: false
        }) : ''}

        <div class="row g-3">
            ${catalog.map((mod) => {
                const fields = Array.isArray(mod.config_fields_schema) ? mod.config_fields_schema : [];
                const isConfigurable = fields.length > 0;
                return `
                    <div class="col-lg-6">
                        <div class="surface-card p-4 h-100 d-flex flex-column">
                            <div class="d-flex justify-content-between align-items-start gap-2 mb-2">
                                <div>
                                    <span class="text-subtle-ink text-capitalize small">${escapeHtml(mod.category)}</span>
                                    <h2 class="h6 fw-semibold text-white mb-0">${escapeHtml(mod.name)}</h2>
                                </div>
                                <span class="badge rounded-pill border ${mod.is_installed ? 'border-success border-opacity-50 text-success' : 'border-secondary border-opacity-25 text-muted-ink'} bg-transparent fw-normal">
                                    ${mod.is_installed ? (mod.has_secrets ? 'Connected' : 'Enabled') : 'Available'}
                                </span>
                            </div>
                            <p class="text-muted-ink small mb-3" style="line-height:1.55;">${escapeHtml(mod.description)}</p>

                            ${isConfigurable ? `
                                <form class="mt-auto pt-3 border-top border-secondary border-opacity-10 module-config-form" data-module-slug="${escapeHtml(mod.slug)}">
                                    ${fields.map((f) => {
                                        const isSecret = Boolean(f.secret || f.type === 'password' || f.type === 'secret');
                                        const inputId = `cfg-${mod.slug}-${f.key}`;
                                        const existingVal = !isSecret ? (mod.public_settings?.[f.key] ?? '') : '';
                                        const placeholder = isSecret && mod.has_secrets ? '\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022 (saved in vault \u2014 leave blank to keep)' : (f.label || f.key);
                                        return `
                                            <div class="mb-2">
                                                <label for="${escapeHtml(inputId)}" class="lobey-label">${escapeHtml(f.label || f.key)}</label>
                                                ${isSecret ? `
                                                    <div class="input-group">
                                                        <input id="${escapeHtml(inputId)}" name="${escapeHtml(f.key)}" data-is-secret="1" type="password" placeholder="${escapeHtml(placeholder)}" class="form-control lobey-input form-control-sm font-mono-subtle" ${!navigator.onLine ? 'disabled' : ''} />
                                                        <button type="button" class="btn btn-ghost-minimal btn-sm px-2" data-toggle-secret="#${escapeHtml(inputId)}" aria-label="Toggle secret">${renderIcon('eye', { size: 15 })}</button>
                                                    </div>
                                                ` : `
                                                    <input id="${escapeHtml(inputId)}" name="${escapeHtml(f.key)}" data-is-secret="0" type="${f.type === 'number' ? 'number' : 'text'}" value="${escapeHtml(existingVal)}" placeholder="${escapeHtml(placeholder)}" class="form-control lobey-input form-control-sm font-mono-subtle" ${!navigator.onLine ? 'disabled' : ''} />
                                                `}
                                            </div>
                                        `;
                                    }).join('')}
                                    <button type="submit" class="btn btn-primary-minimal btn-sm w-100 py-2 mt-2" ${!navigator.onLine ? 'disabled' : ''}>
                                        Save &amp; Encrypt Configuration
                                    </button>
                                </form>
                            ` : `
                                <div class="mt-auto pt-3 border-top border-secondary border-opacity-10 small text-subtle-ink">
                                    Core system module \u2014 active offline.
                                </div>
                            `}
                        </div>
                    </div>
                `;
            }).join('')}
        </div>
    `;

    bindActionBanners(mountEl);
    bindPasswordToggles(mountEl);
    mountEl.querySelectorAll('[data-spa-link]').forEach((a) => {
        a.addEventListener('click', (e) => {
            e.preventDefault();
            navigateTo(a.getAttribute('href'));
        });
    });

    mountEl.querySelectorAll('.module-config-form').forEach((form) => {
        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const slug = form.dataset.moduleSlug;
            const btn = form.querySelector('button[type="submit"]');
            const public_settings = {};
            const secrets = {};

            form.querySelectorAll('input[name]').forEach((inp) => {
                const val = inp.value.trim();
                if (inp.dataset.isSecret === '1') {
                    if (val) secrets[inp.name] = val;
                } else {
                    public_settings[inp.name] = val;
                }
            });

            setButtonLoading(btn, true, 'Encrypting...');
            try {
                const res = await fetch('/api/v1/marketplace/configure', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ module_slug: slug, is_enabled: true, public_settings, secrets })
                });
                const result = await res.json();
                if (!res.ok) throw new Error(result.error || 'Configuration failed.');
                if (result.catalog) tenant.marketplace_catalog = result.catalog;
                toast.success('Integration saved', `${slug.replace(/_/g, ' ')} credentials encrypted in vault.`);
                mountMarketplaceView({ mountEl, tenant, navigateTo });
            } catch (err) {
                toast.error('Could not save integration', err.message);
            } finally {
                setButtonLoading(btn, false);
            }
        });
    });
}

/**
 * ============================================================================
 * 4. Shared Terminals Security View (/terminals)
 * Decluttered: Device authorization moved into a clean Slide-Over Drawer.
 * ============================================================================
 */
export async function mountTerminalsView({ mountEl, tenant, operator, navigateTo }) {
    const terminals = (await db.terminal_devices.where('tenant_id').equals(tenant.id).toArray())
        .filter((t) => !t.is_deleted);

    const openAuthorizeDrawer = () => {
        openSlideOver({
            title: 'Authorize Shared Terminal',
            subtitle: 'Register this browser for offline staff PIN switching',
            kicker: 'DEVICE SECURITY',
            icon: 'terminals',
            size: 'sm',
            bodyHtml: `
                <p class="text-muted-ink small mb-3" style="line-height:1.6;">
                    Assign a clear location label to this computer or tablet so administrators can track or remotely revoke offline PIN access anytime.
                </p>
                <form id="term-register-form" novalidate>
                    <div class="mb-4">
                        <label for="term-label-input" class="lobey-label">Terminal Label</label>
                        <input id="term-label-input" required placeholder="e.g. Bursary Front Desk Laptop" class="form-control lobey-input" />
                    </div>
                    <button type="submit" class="btn btn-primary-minimal w-100 py-2">Authorize This Device</button>
                </form>
            `,
            onMount: ({ bodyEl, close }) => {
                bodyEl.querySelector('#term-register-form')?.addEventListener('submit', async (e) => {
                    e.preventDefault();
                    const submitForm = e.currentTarget;
                    if (submitForm.dataset.submitting === '1') return;
                    submitForm.dataset.submitting = '1';
                    const submitBtn = submitForm.querySelector('[type="submit"]');
                    if (submitBtn) submitBtn.disabled = true;
                    try {
                    const input = bodyEl.querySelector('#term-label-input');
                    const label = input.value.trim();
                    if (!label) {
                        setFieldError(input, 'Enter a descriptive device label.');
                        return;
                    }
                    const now = Date.now();
                    const fp = `DEV-${crypto.randomUUID().replace(/-/g, '').slice(0, 16).toUpperCase()}`;
                    const device = {
                        id: crypto.randomUUID(),
                        tenant_id: tenant.id,
                        device_fingerprint: fp,
                        device_label: label,
                        is_authorized: 1,
                        registered_by: operator.id,
                        last_seen_at: now,
                        updated_at: now,
                        is_deleted: 0
                    };
                    await db.terminal_devices.put(device);
                    await enqueueMutation({
                        tenantId: tenant.id,
                        userId: operator.id,
                        moduleSlug: 'core_directory',
                        entityTable: 'terminal_devices',
                        entityId: device.id,
                        action: 'upsert',
                        payload: device,
                        label: `Authorize terminal ${label}`
                    });
                    toast.success('Shared terminal authorized', `${label} is now active for offline PIN switching.`);
                    close();
                    mountTerminalsView({ mountEl, tenant, operator, navigateTo });
                    } finally {
                        delete submitForm.dataset.submitting;
                        if (submitBtn) submitBtn.disabled = false;
                    }
                });
            }
        });
    };

    mountEl.innerHTML = `
        <div class="lobey-wizard-container">
            <div class="d-flex justify-content-between align-items-end flex-wrap gap-3 mb-4">
                <div>
                    <p class="text-subtle-ink small mb-1">Offline PIN Security</p>
                    <h1 class="font-editorial display-6 text-white mb-0">Authorized Shared Terminals</h1>
                </div>
                <div class="d-flex align-items-center gap-2">
                    <button type="button" id="term-open-auth-btn" class="btn btn-primary-minimal btn-sm px-3 py-2 d-inline-flex align-items-center gap-2">
                        ${renderIcon('plus', { size: 15 })}
                        <span>Authorize Device</span>
                    </button>
                </div>
            </div>

            <div class="surface-card p-4">
                <div class="d-flex justify-content-between align-items-center mb-3">
                    <h2 class="h6 fw-semibold text-white mb-0">Registered Devices</h2>
                    <span class="small text-subtle-ink">${terminals.filter((t) => Number(t.is_authorized) === 1).length} authorized</span>
                </div>
                ${terminals.length === 0 ? renderEmptyState({
                    icon: 'terminals',
                    title: 'No shared terminals registered yet',
                    description: 'Authorize a school laptop or tablet to manage offline PIN access remotely.',
                    ctaLabel: 'Authorize This Device',
                    ctaId: 'term-empty-auth-btn'
                }) : `
                    <div>
                        ${terminals.map((t) => {
                            const active = Number(t.is_authorized) === 1;
                            return `
                                <div class="list-row-item d-flex justify-content-between align-items-center gap-3 flex-wrap">
                                    <div class="d-flex align-items-center gap-3">
                                        <span class="lobey-kpi-icon">${renderIcon('terminals', { size: 17 })}</span>
                                        <div>
                                            <div class="fw-medium text-white small">${escapeHtml(t.device_label)}</div>
                                            <div class="font-mono-subtle text-subtle-ink">${escapeHtml(t.device_fingerprint.slice(0, 16))}...</div>
                                        </div>
                                    </div>
                                    <div class="d-flex align-items-center gap-2">
                                        <span class="lobey-status-pill ${active ? 'is-verified' : ''}">
                                            <span class="status-dot ${active ? 'online' : 'error'}"></span>
                                            ${active ? 'Authorized' : 'Revoked'}
                                        </span>
                                        ${active ? `
                                            <button type="button" class="lobey-icon-btn" data-term-menu="${escapeHtml(t.id)}" aria-label="Device actions" aria-haspopup="menu" aria-expanded="false">
                                                ${renderIcon('more-horizontal', { size: 16 })}
                                            </button>
                                        ` : ''}
                                    </div>
                                </div>
                            `;
                        }).join('')}
                    </div>
                `}
            </div>
        </div>
    `;

    mountEl.querySelector('#term-open-auth-btn')?.addEventListener('click', openAuthorizeDrawer);
    mountEl.querySelector('#term-empty-auth-btn')?.addEventListener('click', openAuthorizeDrawer);

    mountEl.querySelectorAll('[data-term-menu]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
            const dev = terminals.find((t) => t.id === btn.dataset.termMenu);
            if (!dev) return;
            openMenu({
                trigger: e.currentTarget,
                width: 210,
                items: [
                    {
                        label: 'Revoke Offline Access',
                        icon: 'lock',
                        danger: true,
                        onSelect: async () => {
                            const ok = await confirmDialog({
                                title: 'Revoke shared terminal?',
                                message: `Staff will no longer be able to unlock "${dev.device_label}" using offline PINs once it next syncs.`,
                                detail: dev.device_fingerprint,
                                confirmLabel: 'Revoke Terminal',
                                variant: 'danger'
                            });
                            if (!ok) return;

                            const updated = { ...dev, is_authorized: 0, updated_at: Date.now() };
                            await db.terminal_devices.put(updated);

                            if (navigator.onLine) {
                                try {
                                    await fetch('/api/v1/terminals/revoke', {
                                        method: 'POST',
                                        headers: { 'Content-Type': 'application/json' },
                                        body: JSON.stringify({ terminal_id: dev.id })
                                    });
                                } catch { /* also queued below */ }
                            }

                            await enqueueMutation({
                                tenantId: tenant.id,
                                userId: operator.id,
                                moduleSlug: 'core_directory',
                                entityTable: 'terminal_devices',
                                entityId: updated.id,
                                action: 'revoke',
                                payload: updated,
                                label: `Revoke terminal ${dev.device_label}`
                            });
                            toast.warning('Terminal revoked', `${dev.device_label} offline access disabled.`);
                            mountTerminalsView({ mountEl, tenant, operator, navigateTo });
                        }
                    }
                ]
            });
        });
    });
}
