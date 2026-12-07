import { escapeHtml, formatCurrency, renderEmptyState } from '../ui/components.js';
import { renderIcon } from '../ui/icons.js';
import { openMenu, openSlideOver } from '../ui/overlays.js';
import { observeScrollReveals, animateCounters } from '../ui/interactions.js';
import { toast } from '../ui/notifications.js';
import { isSoundEnabled, setSoundEnabled, toggleSound, playTactileCue } from '../ui/audio-tactile.js';

const ROLE_SPOTLIGHTS = [
    {
        id: 'owner',
        label: 'School Owner',
        badge: 'Full Governance',
        icon: 'shield-check',
        headline: 'Full visibility across academics, collections, branding, and staff security.',
        summary: 'Monitor term revenue collection, manage custom staff roles, publish your public school website, and vault your own Paystack or SMTP keys with AES-256-GCM encryption.',
        scope: 'All School Records',
        finance: 'Visible (Live Ledger)',
        apps: [
            { name: 'Executive Analytics', desc: 'Live enrollment capacity, collection velocity, attendance trends & grade bands.' },
            { name: 'Bursary & Fee Ledger', desc: 'Append-only immutable debits & credits with offline receipt minting.' },
            { name: 'Roles & Staff Studio', desc: 'Granular RBAC capability matrix, class scoping & offline PIN rotation.' },
            { name: 'System Config & Matrix', desc: 'Custom CA/Exam weights, grading scales, term calendar & AES-256 vault.' },
            { name: 'Website Builder', desc: 'Publish a branded public school homepage directly on your subdomain.' },
            { name: 'App Store', desc: 'Install optional modules like CBT Exams, Paystack & Mono Direct Debit.' }
        ]
    },
    {
        id: 'principal',
        label: 'Principal / VP',
        badge: 'Academic Oversight',
        icon: 'award',
        headline: 'Oversee teachers, approve locked grades, and publish termly broadsheets.',
        summary: 'Review class averages, override locked term scores when authorized, customize CA/Exam weights and grading matrices, and run batch end-of-session promotions.',
        scope: 'All Classes & Subjects',
        finance: 'Optional / Configurable',
        apps: [
            { name: 'Academics & Gradebook', desc: 'Monitor continuous assessment sheets and attendance across every class arm.' },
            { name: 'Report Cards & Broadsheets', desc: 'Generate branded printable term sheets with automatic rankings & remarks.' },
            { name: 'Sections & Promotions', desc: 'Map promotion paths and execute one-click end-of-session batch transitions.' },
            { name: 'CBT & Offline Exams', desc: 'Schedule timed computer-based exams that work without internet in labs.' },
            { name: 'Staff & RBAC', desc: 'Assign teachers to specific class arms, subjects, and review capabilities.' }
        ]
    },
    {
        id: 'bursar',
        label: 'Senior Bursar',
        badge: '0ms Receipts',
        icon: 'bursary',
        headline: 'Mint tamper-evident offline fee receipts even when power or internet drops.',
        summary: 'Configure termly fee structures, bill entire class arms in one click, collect cash/POS/bank transfers offline, or reconcile online Paystack split settlements automatically.',
        scope: 'All Ledgers & Invoices',
        finance: 'Full Bursary Access',
        apps: [
            { name: 'Bursary & Fee Ledger', desc: 'Track per-student fee balances and print branded school receipts at 0ms.' },
            { name: 'Fee Checkout & Paystack', desc: 'Accept cash, POS, transfers offline or online card & direct debit payments.' },
            { name: 'Student Directory', desc: 'Search students by admission number or guardian to verify payment status.' },
            { name: 'Data & CSV Exports', desc: 'Export clean accounting ledgers and inspect local offline sync queues.' }
        ]
    },
    {
        id: 'form_teacher',
        label: 'Form Teacher',
        badge: 'Class-Scoped',
        icon: 'students',
        headline: 'Take daily attendance and compile report cards for your assigned class arm.',
        summary: 'Unlock any shared staffroom tablet in 2 seconds with a personal PIN. Automatically scoped to your assigned class arm with school financial totals cleanly masked.',
        scope: 'Assigned Classes Only',
        finance: 'Masked (••••••)',
        apps: [
            { name: 'My Class Students', desc: 'View enrolled rosters and guardian contact details for your class arm.' },
            { name: 'Daily Attendance Roll-Call', desc: 'One-tap Present / Late / Absent marking saved offline immediately.' },
            { name: 'Assessment Grid', desc: 'Review continuous assessments and enter form-teacher behavioral remarks.' },
            { name: 'Class Report Cards', desc: 'Preview and print termly report cards for your homeroom students.' }
        ]
    },
    {
        id: 'subject_teacher',
        label: 'Subject Teacher',
        badge: 'Subject-Scoped',
        icon: 'academics',
        headline: 'Fast spreadsheet-style grade entry with live clamping and auto-remarks.',
        summary: 'Enter 1st CA, 2nd CA, and Exam scores offline with zero lag. Totals, WAEC/IGCSE/GPA grades, and remarks calculate as you type and sync cleanly in the background.',
        scope: 'Assigned Subjects Only',
        finance: 'Masked (••••••)',
        apps: [
            { name: 'Subject Assessment Grid', desc: 'Keyboard-friendly score entry with automatic max clamping & live totals.' },
            { name: 'CBT Exam Bank', desc: 'Author objective questions and auto-grade student lab attempts offline.' },
            { name: 'Attendance Roll-Call', desc: 'Record class attendance quickly on shared tablets or personal laptops.' }
        ]
    }
];

const MARQUEE_ITEMS = [
    { icon: 'wifi',            label: '0ms IndexedDB Offline Engine' },
    { icon: 'vault',           label: 'AES-256-GCM Secret Vault' },
    { icon: 'terminals',       label: '2-Second Shared Terminal PIN' },
    { icon: 'academics',       label: 'WAEC · IGCSE · US GPA Ready' },
    { icon: 'bursary',         label: 'Append-Only Bursary Ledger' },
    { icon: 'report-cards',    label: 'Branded Report Cards & Broadsheets' },
    { icon: 'cbt',             label: 'Offline Lab CBT Exams' },
    { icon: 'website',         label: 'Built-In School Website Studio' }
];

const SHOWDOWN_SCENARIOS = [
    {
        id: 'outage',
        label: 'Power & Internet Outage',
        icon: 'wifi',
        title: 'Internet Drops During End-of-Term Score Entry',
        legacy: {
            headline: 'Page crashes. Unsaved scores lost.',
            details: 'Standard web portals freeze on submission. Teachers lose hours of continuous assessment entries, prompting angry staff meetings and manual recalculations.',
            badge: 'Data Loss & Spinners',
            badgeCls: 'bg-danger text-white'
        },
        lobey: {
            headline: '0ms Local Cache. Auto-syncs when online.',
            details: 'Lobey runs on local IndexedDB inside Chrome, Edge, or Safari. Teachers continue typing grades without interruption. When Wi-Fi restores, mutations flush automatically.',
            badge: '0ms Zero Data Loss',
            badgeCls: 'bg-success text-white'
        }
    },
    {
        id: 'terminals',
        label: 'Shared Staffroom Tablets',
        icon: 'terminals',
        title: '50 Teachers Sharing 6 Staffroom Devices',
        legacy: {
            headline: 'Slow logout, SMS 2FA, session lockouts.',
            details: 'Logging out and in with passwords and email OTPs takes 4 minutes per teacher. Passwords get taped to the monitor, creating massive security hazards.',
            badge: 'Security Risk & Queue',
            badgeCls: 'bg-danger text-white'
        },
        lobey: {
            headline: '2-Second 4-Digit Offline PIN Switch.',
            details: 'Tap your name, type your 4-digit PIN, and your personal academic scope loads instantly. Non-bursary teachers have financial figures masked automatically.',
            badge: '2-Second PIN Auth',
            badgeCls: 'bg-success text-white'
        }
    },
    {
        id: 'bursary',
        label: '0ms Desk Receipts',
        icon: 'bursary',
        title: 'Parent Standing at Bursary Counter for Fee Receipt',
        legacy: {
            headline: 'Waiting on portal reload or bank SMS alert.',
            details: 'Network congestion delays online transaction lookups. Bursars write manual paper receipts that create discrepancies with the school ledger.',
            badge: 'Discrepancies & Delays',
            badgeCls: 'bg-danger text-white'
        },
        lobey: {
            headline: 'Mint cryptographic offline receipt in 0ms.',
            details: 'Every receipt receives an immutable sequential hash and prints or shares instantly. Paystack split settlements reconcile automatically upon reconnection.',
            badge: 'Immutable 0ms Hash',
            badgeCls: 'bg-success text-white'
        }
    },
    {
        id: 'broadsheet',
        label: 'Batch Broadsheets',
        icon: 'report-cards',
        title: 'Compiling 800 Student Term Report Cards',
        legacy: {
            headline: 'Manual Excel copy-pasting & broken formulas.',
            details: 'Exam officers spend 5 days merging disparate spreadsheets, hand-calculating class positions and typing repetitive teacher remarks.',
            badge: '5 Days Manual Work',
            badgeCls: 'bg-danger text-white'
        },
        lobey: {
            headline: '1-Click Automatic Ranking & PDF Broadsheets.',
            details: 'Scores aggregate in real time. Class positions, GPA, WAEC grades, attendance percentages, and principal remarks compile in under 1 second.',
            badge: '1-Second Batch Compile',
            badgeCls: 'bg-success text-white'
        }
    },
    {
        id: 'sovereignty',
        label: 'Data Sovereignty',
        icon: 'vault',
        title: 'School Data Privacy, Backups & Gateway Keys',
        legacy: {
            headline: 'Vendor lock-in with shared multi-tenant tables.',
            details: 'Your student data is pooled with thousands of schools. If you leave, exporting raw academic histories is either impossible or charged as an expensive add-on.',
            badge: 'Vendor Captive',
            badgeCls: 'bg-danger text-white'
        },
        lobey: {
            headline: 'Tenant-Isolated DB + 1-Click JSON/CSV Export.',
            details: 'Every school workspace has isolated cryptographic storage. School owners hold AES-256-GCM vault custody of their own Paystack and SMTP credentials.',
            badge: 'AES-256 Sovereign',
            badgeCls: 'bg-success text-white'
        }
    }
];

const MODULE_ICON_BY_SLUG = {
    core_directory: 'directory',
    core_academics: 'academics',
    cbt_exams: 'cbt',
    bursary_ledger: 'bursary',
    paystack_gateway: 'checkout',
    mono_direct_debit: 'direct-debit',
    custom_smtp_mailer: 'mailer'
};

function parseJsonSafe(val, fallback) {
    if (val && typeof val === 'object') return val;
    if (typeof val === 'string') {
        try { return JSON.parse(val); } catch { return fallback; }
    }
    return fallback;
}

function evalGradingBand(score, scale) {
    const s = Number(score) || 0;
    for (const band of (scale || [])) {
        if (s >= Number(band.min ?? 0) && s <= Number(band.max ?? 100) + 0.09) {
            return {
                grade: String(band.grade || '—'),
                remark: band.remark || (band.gpa != null ? `GPA ${Number(band.gpa).toFixed(1)}` : 'Pass')
            };
        }
    }
    return { grade: '—', remark: '—' };
}

function buildScoreGaugeSvg(score) {
    const r = 34;
    const circ = 2 * Math.PI * r;
    const clamped = Math.max(0, Math.min(100, Number(score) || 0));
    const offset = circ * (1 - clamped / 100);
    const stroke = clamped >= 70 ? 'var(--status-success)' : (clamped >= 45 ? 'var(--ink-primary)' : 'var(--status-warning)');
    return `
        <svg class="lp-score-gauge" viewBox="0 0 84 84" width="76" height="76" aria-hidden="true">
            <circle cx="42" cy="42" r="${r}" fill="none" stroke="var(--border-subtle)" stroke-width="6" />
            <circle class="lp-score-gauge-arc" cx="42" cy="42" r="${r}" fill="none" stroke="${stroke}" stroke-width="6"
                stroke-linecap="round" stroke-dasharray="${circ.toFixed(2)}" stroke-dashoffset="${offset.toFixed(2)}"
                transform="rotate(-90 42 42)" />
            <text x="42" y="46" text-anchor="middle" fill="var(--ink-primary)" font-size="16" font-family="JetBrains Mono, monospace" font-weight="600">${clamped}%</text>
        </svg>
    `;
}

let activeLandingCleanup = null;

/**
 * Lobey OS — Highly Interactive Platform Landing Page (/)
 * Featuring:
 * - Real-time Web Audio Synthesizer for tactile UI clicks, ticks, chimes & sound toggles
 * - 6-Tab Mini-OS Hero Sandbox (Gradebook, 0ms Receipts, Attendance, Report Card, CBT Lab, PIN Switch)
 * - Network Outage Simulator with animated Cloud-Sync Packet Surge
 * - Interactive School ROI & Tuition Velocity Calculator with dynamic sliders and presets
 * - Interactive Feature Showdown (Lobey OS vs. Legacy Web Portals)
 * - Global Landing Command Palette (Ctrl+K or /) with keyboard navigation
 * - Curricula inspector, admin-configured pricing tiers, and modular app preview drawers
 */
export function renderInteractiveLandingPage(root, { data, navigateTo, renderSharedFooter, bindGlobalLinksAndLegals }) {
    if (typeof activeLandingCleanup === 'function') {
        activeLandingCleanup();
        activeLandingCleanup = null;
    }

    const baseDomain = data.base_domain || 'lobey.local';
    const verifiedCount = (data.tenants || []).filter((t) => t.verification_status === 'verified').length;
    const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;

    // Live Hero Sandbox State
    const sandbox = {
        tab: 'gradebook', // gradebook | bursary | attendance | report_card | cbt | pin
        isOnline: true,
        queuedSyncs: 0,
        activeRole: 'Principal',
        maskFinance: false,
        justMinted: false,
        students: [
            { name: 'Adaeze Okafor', adm: 'STD-0014', ca1: 18, ca2: 19, exam: 52, status: 'present', rank: 1, conduct: 'Excellent' },
            { name: 'Chinedu Bello', adm: 'STD-0015', ca1: 15, ca2: 14, exam: 44, status: 'present', rank: 12, conduct: 'Very Good' },
            { name: 'Zainab Musa',   adm: 'STD-0016', ca1: 19, ca2: 18, exam: 56, status: 'late',    rank: 2,  conduct: 'Outstanding' }
        ],
        receipts: [
            { no: 'RCT-0142', student: 'Adaeze Okafor', amount: 85000, mode: 'Paystack', synced: true },
            { no: 'RCT-0141', student: 'Chinedu Bello', amount: 45000, mode: 'Bank Transfer', synced: true }
        ],
        receiptSeq: 143,
        // Report Card preview state
        reportStudentIdx: 0,
        reportGradingScale: 'waec',
        // CBT Lab mini-state
        cbtQuestion: {
            prompt: 'Which continuous assessment weight split does WAEC / NERDC standardly mandate for senior secondary continuous evaluation?',
            options: [
                { key: 'A', text: '10% CA1, 10% CA2, 80% Final Exam', isCorrect: false },
                { key: 'B', text: '20% 1st CA, 20% 2nd CA, 60% Final Exam (30/70 or 40/60 total)', isCorrect: true },
                { key: 'C', text: '50% CA, 50% Final Exam with no attendance gating', isCorrect: false },
                { key: 'D', text: '100% Final Exam with zero school continuous assessment', isCorrect: false }
            ],
            selected: null,
            submitted: false
        }
    };

    const waecScale = [
        { grade: 'A1', min: 75, max: 100, remark: 'Excellent' },
        { grade: 'B2', min: 70, max: 74,  remark: 'Very Good' },
        { grade: 'B3', min: 65, max: 69,  remark: 'Good' },
        { grade: 'C4', min: 60, max: 64,  remark: 'Credit' },
        { grade: 'C5', min: 55, max: 59,  remark: 'Credit' },
        { grade: 'C6', min: 50, max: 54,  remark: 'Credit' },
        { grade: 'D7', min: 45, max: 49,  remark: 'Pass' },
        { grade: 'E8', min: 40, max: 44,  remark: 'Pass' },
        { grade: 'F9', min: 0,  max: 39,  remark: 'Fail' }
    ];

    // ROI Calculator State
    const roiState = {
        students: 450,
        tuition: 85000,
        staff: 24,
        preset: 'college'
    };

    // Showdown State
    let activeShowdownId = 'outage';

    // Section Interactive States
    let activeRoleId = 'owner';
    let selectedRoleAppIdx = 0;
    const parsedCurricula = (data.curricula || []).map((c) => ({
        ...c,
        calendar: parseJsonSafe(c.calendar_structure, { labels: ['First Term', 'Second Term', 'Third Term'] }),
        assessments: parseJsonSafe(c.assessment_schema, { columns: [{ label: '1st CA', max: 20 }, { label: '2nd CA', max: 20 }, { label: 'Exam', max: 60 }] }),
        grading: parseJsonSafe(c.grading_scale, waecScale)
    }));
    let selectedCurrCode = parsedCurricula[0]?.code || 'NG_NERDC_WAEC';
    let currSimScore = 82;
    let billingCadence = 'termly';
    let modCategoryFilter = 'all';
    let schoolSearchQuery = '';
    let schoolStatusFilter = 'all';

    const configuredPlans = (Array.isArray(data.plans) && data.plans.length > 0)
        ? data.plans
        : [
            {
                slug: 'starter',
                name: 'Starter',
                tagline: 'Essential offline academic and directory operations for growing schools.',
                price_termly: 0,
                currency: 'NGN',
                max_students: 250,
                allowed_modules: ['core_directory', 'core_academics', 'cbt_exams', 'custom_smtp_mailer'],
                highlights: [
                    'Up to 250 active students',
                    'Offline PWA & Shared Terminal PINs',
                    'Global Curriculum & Assessment Grid',
                    'Custom School Website & Letterhead Branding'
                ],
                sort_order: 1,
                is_featured: false,
                badge_label: null
            },
            {
                slug: 'growth',
                name: 'Growth',
                tagline: 'Complete academic, bursary ledger, and online fee collection suite.',
                price_termly: 75000,
                currency: 'NGN',
                max_students: 1000,
                allowed_modules: ['core_directory', 'core_academics', 'cbt_exams', 'bursary_ledger', 'paystack_gateway', 'custom_smtp_mailer'],
                highlights: [
                    'Up to 1,000 active students',
                    'Append-Only Bursary Ledger & 0ms Offline Receipts',
                    'Paystack Split Settlements & Parent Portal',
                    'Branded Report Cards & Batch Promotions'
                ],
                sort_order: 2,
                is_featured: true,
                badge_label: 'Most Popular'
            },
            {
                slug: 'enterprise',
                name: 'Enterprise',
                tagline: 'Unlimited institutional scale with direct debit mandates and custom integrations.',
                price_termly: 185000,
                currency: 'NGN',
                max_students: null,
                allowed_modules: ['core_directory', 'core_academics', 'cbt_exams', 'bursary_ledger', 'paystack_gateway', 'mono_direct_debit', 'custom_smtp_mailer'],
                highlights: [
                    'Unlimited active students & campuses',
                    'Mono Direct Debit Tuition Mandates',
                    'Priority Onboarding & Custom RBAC Roles',
                    'Dedicated AES-256-GCM Secret Vault'
                ],
                sort_order: 3,
                is_featured: false,
                badge_label: 'Unlimited Scale'
            }
        ];

    root.innerHTML = `
        <div class="d-flex flex-column min-vh-100 lp-page">
            <!-- Top Reading Progress Hairline -->
            <div class="lp-scroll-progress" id="lp-scroll-progress" aria-hidden="true"></div>

            <!-- Top Navigation -->
            <nav class="navbar navbar-expand-lg minimal-nav sticky-top py-3 lp-nav">
                <div class="container">
                    <a class="navbar-brand fw-bold text-white fs-5 d-flex align-items-center gap-2" href="/" data-spa-link>
                        <span class="lobey-brand-monogram lp-brand-mark" style="width:28px;height:28px;font-size:0.9rem;">L</span>
                        <span>Lobey</span>
                    </a>

                    <!-- Mobile Quick Actions -->
                    <div class="d-flex align-items-center gap-2 d-lg-none ms-auto me-2">
                        <button type="button" class="lp-sound-toggle ${isSoundEnabled() ? 'is-active' : ''}" id="lp-sound-toggle-mobile" title="Toggle Tactile Audio">
                            <span class="lp-sound-bars" aria-hidden="true">
                                <span class="lp-sound-bar"></span>
                                <span class="lp-sound-bar"></span>
                                <span class="lp-sound-bar"></span>
                            </span>
                        </button>
                    </div>

                    <button class="navbar-toggler border-0 text-white" type="button" data-bs-toggle="collapse" data-bs-target="#lobeyNav" aria-label="Toggle navigation">
                        ${renderIcon('menu', { size: 20 })}
                    </button>

                    <div class="collapse navbar-collapse" id="lobeyNav">
                        <ul class="navbar-nav mx-auto align-items-lg-center gap-lg-2 small my-3 my-lg-0" id="lp-nav-links">
                            <li class="nav-item">
                                <button type="button" id="lp-product-menu-btn" class="lobey-menu-trigger is-compact border-0 bg-transparent" aria-haspopup="menu" aria-expanded="false">
                                    <span>Platform</span>
                                    <span class="lobey-menu-caret">${renderIcon('chevron-down', { size: 13 })}</span>
                                </button>
                            </li>
                            <li class="nav-item"><a class="nav-link lp-nav-link" href="#sandbox" data-lp-sec="sandbox">Sandbox</a></li>
                            <li class="nav-item"><a class="nav-link lp-nav-link" href="#roi" data-lp-sec="roi">ROI Calculator</a></li>
                            <li class="nav-item"><a class="nav-link lp-nav-link" href="#showdown" data-lp-sec="showdown">Showdown</a></li>
                            <li class="nav-item"><a class="nav-link lp-nav-link" href="#curricula" data-lp-sec="curricula">Curricula</a></li>
                            <li class="nav-item"><a class="nav-link lp-nav-link" href="#pricing" data-lp-sec="pricing">Plans</a></li>
                            <li class="nav-item"><a class="nav-link lp-nav-link" href="#schools" data-lp-sec="schools">Schools</a></li>
                        </ul>

                        <div class="d-flex align-items-center gap-2">
                            <!-- Desktop Tactile Sound Toggle -->
                            <button type="button" class="lp-sound-toggle d-none d-sm-inline-flex ${isSoundEnabled() ? 'is-active' : ''}" id="lp-sound-toggle-desktop" title="Toggle Tactile Web Audio UI feedback">
                                <span class="lp-sound-bars" aria-hidden="true">
                                    <span class="lp-sound-bar"></span>
                                    <span class="lp-sound-bar"></span>
                                    <span class="lp-sound-bar"></span>
                                </span>
                                <span class="d-none d-md-inline" id="lp-sound-label">${isSoundEnabled() ? 'Sound ON' : 'Muted'}</span>
                            </button>

                            <a href="/login" data-spa-link class="btn btn-ghost-minimal btn-sm px-3 py-2">Sign In</a>
                            <a href="/register" data-spa-link class="btn btn-primary-minimal btn-sm px-3 py-2 lp-magnetic">Register School</a>
                        </div>
                    </div>
                </div>
            </nav>

            <main id="main-content">
                <!-- =========================================================
                     HERO WITH ARCHITECTURAL GRID, AMBIENT ORBS & LIVE SANDBOX
                     ========================================================= -->
                <header id="sandbox" class="platform-hero-section lp-hero py-5">
                    <div class="lp-hero-grid" aria-hidden="true"></div>
                    <div class="lp-ambient-orb lp-orb-1" aria-hidden="true"></div>
                    <div class="lp-ambient-orb lp-orb-2" aria-hidden="true"></div>

                    <div class="container py-lg-4 position-relative" style="z-index: 2;">
                        <div class="row align-items-center g-5">
                            <div class="col-lg-6">
                                <div class="lobey-eyebrow-pill lp-hero-stagger mb-4" style="--stagger: 0;">
                                    <span class="lp-pulse-dot" aria-hidden="true"></span>
                                    <span>Offline-First School Operating System</span>
                                </div>
                                <h1 class="font-editorial hero-title lp-hero-stagger mb-3" style="--stagger: 1;">
                                    Run your entire school from one calm, reliable system—online or offline.
                                </h1>
                                <p class="lead text-muted-ink lp-hero-stagger mb-4" style="--stagger: 2; max-width: 540px; font-weight: 400; font-size: 1.04rem; line-height: 1.65;">
                                    Grades, attendance, immutable fee ledgers, report cards, custom staff roles, and your school website—running at 0ms locally with automatic background cloud sync.
                                </p>

                                <!-- Interactive Subdomain Quick-Claim Bar + Live Availability -->
                                <div class="lp-hero-stagger mb-4" style="--stagger: 3;">
                                    <form id="hero-claim-form" class="hero-claim-bar lp-liquid-glass mb-2" autocomplete="off">
                                        <div class="hero-claim-input-wrap">
                                            <span class="text-subtle-ink small ps-3 pe-1 d-none d-sm-inline text-nowrap">https://</span>
                                            <input id="hero-sub-input" type="text" placeholder="your-school" maxlength="32" class="hero-claim-input font-mono-subtle" aria-label="Desired school subdomain" />
                                            <span class="font-mono-subtle text-subtle-ink pe-3 text-nowrap flex-shrink-0" style="font-size:0.82rem;white-space:nowrap;">.${escapeHtml(baseDomain)}</span>
                                        </div>
                                        <button type="submit" class="btn btn-primary-minimal px-4 py-2 text-nowrap d-inline-flex align-items-center gap-2 lp-magnetic">
                                            <span>Claim Workspace</span> ${renderIcon('arrow-right', { size: 15 })}
                                        </button>
                                    </form>
                                    <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 px-1" style="min-height: 24px;">
                                        <div id="hero-sub-feedback" class="d-flex flex-wrap align-items-center gap-1 small text-subtle-ink">
                                            <span>Try:</span>
                                            ${['greenfield', 'st-claire', 'oakridge'].map((eg) => `
                                                <button type="button" class="lp-chip-btn font-mono-subtle" data-suggest-sub="${eg}">${eg}</button>
                                            `).join('')}
                                        </div>
                                        <a href="/login" data-spa-link class="small text-muted-ink text-decoration-underline lp-soft-link">Already registered? Sign in</a>
                                    </div>
                                </div>

                                <div class="d-flex flex-wrap align-items-center gap-2 gap-sm-4 small text-muted-ink lp-hero-stagger" style="--stagger: 4;">
                                    <div class="lp-stat-pill">
                                        <strong class="text-white font-mono-subtle fs-6 tabular-nums" data-count-to="${parsedCurricula.length || 4}">${parsedCurricula.length || 4}</strong>
                                        <span>Global Curricula</span>
                                    </div>
                                    <div class="lp-stat-pill">
                                        <strong class="text-white font-mono-subtle fs-6 tabular-nums" data-count-to="${(data.modules || []).length || 7}">${(data.modules || []).length || 7}</strong>
                                        <span>Modular Apps</span>
                                    </div>
                                    <div class="lp-stat-pill">
                                        <strong class="text-white font-mono-subtle fs-6 tabular-nums" data-count-to="${verifiedCount}">${verifiedCount}</strong>
                                        <span>Verified Schools</span>
                                    </div>
                                </div>
                            </div>

                            <!-- LIVE INTERACTIVE MINI-OS WORKSPACE SIMULATOR (6 Interactive Tabs + Outage Surge) -->
                            <div class="col-lg-6 lp-hero-stagger" style="--stagger: 2;">
                                <div class="lp-sandbox-stage" id="lp-sandbox-stage">
                                    <div class="lobey-hero-preview lp-sandbox-frame lp-liquid-glass" id="hero-live-sandbox"></div>
                                </div>
                            </div>
                        </div>
                    </div>
                </header>

                <!-- =========================================================
                     CONTINUOUS CAPABILITIES MARQUEE RIBBON (Pause on hover)
                     ========================================================= -->
                <div class="lp-marquee-section section-divider" aria-label="Core platform capabilities">
                    <div class="lp-marquee-track">
                        ${[...MARQUEE_ITEMS, ...MARQUEE_ITEMS].map((item) => `
                            <span class="lp-marquee-item">
                                <span class="lp-marquee-icon">${renderIcon(item.icon, { size: 15 })}</span>
                                <span>${escapeHtml(item.label)}</span>
                            </span>
                        `).join('')}
                    </div>
                </div>

                <!-- =========================================================
                     NEW: INTERACTIVE SCHOOL ROI & TUITION VELOCITY CALCULATOR
                     ========================================================= -->
                <section id="roi" class="py-5 section-divider lp-section lp-roi-section">
                    <div class="container py-4 position-relative" style="z-index: 2;">
                        <div class="row align-items-end mb-4 g-3" data-reveal>
                            <div class="col-lg-7">
                                <p class="text-subtle-ink small mb-2">School Economics &amp; Time Savings</p>
                                <h2 class="font-editorial display-6 text-white mb-0">Interactive Tuition &amp; Staff ROI Calculator</h2>
                            </div>
                            <div class="col-lg-5 text-lg-end">
                                <span class="small text-muted-ink">Adjust sliders or choose a campus profile to see live projected savings.</span>
                            </div>
                        </div>

                        <!-- Preset Quick Switcher -->
                        <div class="d-flex flex-wrap gap-2 mb-4" id="roi-preset-wrap" data-reveal>
                            <span class="small text-subtle-ink d-flex align-items-center me-1">Campus Profile:</span>
                            <button type="button" class="lp-roi-preset-btn" data-preset="nursery">Primary &amp; Nursery (180 pupils · ₦45k)</button>
                            <button type="button" class="lp-roi-preset-btn is-active" data-preset="college">Secondary College (450 students · ₦85k)</button>
                            <button type="button" class="lp-roi-preset-btn" data-preset="academy">Group of Schools (1,200 students · ₦160k)</button>
                        </div>

                        <div class="surface-card lp-liquid-glass lp-roi-card p-4 p-md-5" data-reveal>
                            <div class="row g-5 align-items-center">
                                <div class="col-lg-6">
                                    <!-- Slider 1: Students -->
                                    <div class="lp-roi-slider-wrap">
                                        <div class="lp-roi-slider-label">
                                            <span>Enrolled Student Population</span>
                                            <span class="lp-roi-slider-val" id="roi-val-students">450 students</span>
                                        </div>
                                        <input type="range" class="lp-roi-slider" id="roi-slider-students" min="50" max="2500" step="25" value="450" aria-label="Student population" />
                                    </div>

                                    <!-- Slider 2: Tuition Fee -->
                                    <div class="lp-roi-slider-wrap">
                                        <div class="lp-roi-slider-label">
                                            <span>Average Termly Tuition Fee</span>
                                            <span class="lp-roi-slider-val" id="roi-val-tuition">₦85,000 / term</span>
                                        </div>
                                        <input type="range" class="lp-roi-slider" id="roi-slider-tuition" min="15000" max="500000" step="5000" value="85000" aria-label="Average termly fee" />
                                    </div>

                                    <!-- Slider 3: Staff Count -->
                                    <div class="lp-roi-slider-wrap mb-0">
                                        <div class="lp-roi-slider-label">
                                            <span>Academic &amp; Bursary Staff</span>
                                            <span class="lp-roi-slider-val" id="roi-val-staff">24 teachers</span>
                                        </div>
                                        <input type="range" class="lp-roi-slider" id="roi-slider-staff" min="4" max="100" step="1" value="24" aria-label="Staff count" />
                                    </div>
                                </div>

                                <div class="col-lg-6">
                                    <div class="row g-3" id="roi-stats-grid">
                                        <div class="col-sm-6">
                                            <div class="lp-roi-stat-box">
                                                <div class="text-subtle-ink small mb-1">Term Fee Volume</div>
                                                <div class="h4 fw-bold text-white font-mono-subtle mb-1 tabular-nums" id="roi-stat-volume">₦38,250,000</div>
                                                <div class="text-muted-ink" style="font-size:0.74rem;">Reconciled automatically across terms</div>
                                            </div>
                                        </div>
                                        <div class="col-sm-6">
                                            <div class="lp-roi-stat-box">
                                                <div class="text-subtle-ink small mb-1">Broadsheet Hours Saved</div>
                                                <div class="h4 fw-bold text-success font-mono-subtle mb-1 tabular-nums" id="roi-stat-hours">117 hrs/term</div>
                                                <div class="text-muted-ink" style="font-size:0.74rem;">Zero manual formula compilation</div>
                                            </div>
                                        </div>
                                        <div class="col-sm-6">
                                            <div class="lp-roi-stat-box">
                                                <div class="text-subtle-ink small mb-1">Paper &amp; Printing Saved</div>
                                                <div class="h4 fw-bold text-white font-mono-subtle mb-1 tabular-nums" id="roi-stat-printing">₦182,500/term</div>
                                                <div class="text-muted-ink" style="font-size:0.74rem;">Digital receipts &amp; parent portal</div>
                                            </div>
                                        </div>
                                        <div class="col-sm-6">
                                            <div class="lp-roi-stat-box">
                                                <div class="text-subtle-ink small mb-1">Tuition Default Rate</div>
                                                <div class="h4 fw-bold text-success font-mono-subtle mb-1 tabular-nums" id="roi-stat-default">−42% Overdue</div>
                                                <div class="text-muted-ink" style="font-size:0.74rem;">Direct debit &amp; instant receipts</div>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </section>

                <!-- =========================================================
                     NEW: INTERACTIVE FEATURE SHOWDOWN (Lobey OS vs Legacy)
                     ========================================================= -->
                <section id="showdown" class="py-5 section-divider lp-section lp-showdown-section lp-pattern-dots">
                    <div class="container py-4 position-relative" style="z-index: 2;">
                        <div class="row align-items-end mb-4 g-3" data-reveal>
                            <div class="col-lg-7">
                                <p class="text-subtle-ink small mb-2">Architectural Showdown</p>
                                <h2 class="font-editorial display-6 text-white mb-0">Lobey OS vs. Traditional Cloud Portals</h2>
                            </div>
                            <div class="col-lg-5 text-lg-end">
                                <span class="small text-muted-ink">Click any common operational failure to compare responses.</span>
                            </div>
                        </div>

                        <!-- Scenario Selector Pills -->
                        <div class="lp-showdown-nav mb-4" id="showdown-nav" data-reveal>
                            ${SHOWDOWN_SCENARIOS.map((s) => `
                                <button type="button" class="lp-showdown-scenario-btn ${s.id === activeShowdownId ? 'is-active' : ''}" data-showdown-id="${s.id}">
                                    ${renderIcon(s.icon, { size: 14 })}
                                    <span>${escapeHtml(s.label)}</span>
                                </button>
                            `).join('')}
                        </div>

                        <div id="showdown-display-box" data-reveal></div>
                    </div>
                </section>

                <!-- =========================================================
                     INTERACTIVE ROLE PERSPECTIVE EXPLORER (Dot-Matrix Pattern)
                     ========================================================= -->
                <section id="roles" class="py-5 section-divider lp-section lp-pattern-dots">
                    <div class="container py-4 position-relative" style="z-index: 2;">
                        <div class="row align-items-end mb-4 g-3" data-reveal>
                            <div class="col-lg-7">
                                <p class="text-subtle-ink small mb-2">Custom Roles &amp; Data Scoping</p>
                                <h2 class="font-editorial display-6 text-white mb-0">One operating system. Tailored to every staff role.</h2>
                            </div>
                            <div class="col-lg-5 text-lg-end">
                                <span class="small text-muted-ink">Switch roles or tap any unlocked module chip to inspect permissions.</span>
                            </div>
                        </div>

                        <div class="d-flex flex-wrap gap-2 mb-4" id="role-switcher-pills" role="tablist" aria-label="School staff roles" data-reveal>
                            ${ROLE_SPOTLIGHTS.map((r) => `
                                <button type="button" class="role-pill-btn ${r.id === activeRoleId ? 'active' : ''}" data-role-id="${r.id}" role="tab" aria-selected="${r.id === activeRoleId}">
                                    ${renderIcon(r.icon, { size: 15 })}
                                    <span>${escapeHtml(r.label)}</span>
                                </button>
                            `).join('')}
                        </div>

                        <div id="role-spotlight-card" class="surface-card lp-liquid-glass lp-elevated-panel p-4 p-md-5" data-reveal></div>
                    </div>
                </section>

                <!-- =========================================================
                     INTERACTIVE CURRICULUM & LIVE GRADING SIMULATOR (Hatch Pattern)
                     ========================================================= -->
                <section id="curricula" class="py-5 section-divider lp-section lp-pattern-hatch">
                    <div class="container py-4 position-relative" style="z-index: 2;">
                        <div class="row g-5 align-items-start">
                            <div class="col-lg-5" data-reveal>
                                <p class="text-subtle-ink small mb-2">Interactive Academic Engine</p>
                                <h2 class="font-editorial display-6 text-white mb-3">Test any curriculum &amp; grading matrix live.</h2>
                                <p class="text-muted-ink small mb-4" style="line-height: 1.65;">
                                    Select a national or international curriculum preset to inspect its term calendar, assessment split, and drag the score slider—or tap any grade band pill—to compute grades in real time.
                                </p>
                                <div class="d-flex flex-column gap-2" id="curr-selector-list">
                                    ${parsedCurricula.map((c) => `
                                        <button type="button" class="lobey-option-card lp-soft-option py-3 px-3 text-start curr-pick-btn ${c.code === selectedCurrCode ? 'selected' : ''}" data-code="${escapeHtml(c.code)}">
                                            <div class="d-flex justify-content-between align-items-center gap-2">
                                                <span class="fw-semibold text-white small">${escapeHtml(c.name)}</span>
                                                <span class="font-mono-subtle text-subtle-ink" style="font-size:0.72rem;">${escapeHtml(c.code)}</span>
                                            </div>
                                            <div class="text-muted-ink mt-1" style="font-size:0.76rem;">${escapeHtml(c.region)} · ${(c.calendar?.labels || []).length} periods/yr</div>
                                        </button>
                                    `).join('')}
                                </div>
                            </div>

                            <div class="col-lg-7" data-reveal>
                                <div class="surface-card lp-liquid-glass lp-elevated-panel p-4 p-md-5" id="curr-live-inspector"></div>
                            </div>
                        </div>
                    </div>
                </section>

                <!-- =========================================================
                     ADMIN-CONFIGURED PLANS & TIERS (Liquid Glass + Mobile H-Scroll)
                     ========================================================= -->
                <section id="pricing" class="py-5 section-divider lp-section lp-pattern-pricing">
                    <div class="container py-4 position-relative" style="z-index: 2;">
                        <div class="d-flex flex-wrap justify-content-between align-items-end gap-3 mb-4" data-reveal>
                            <div>
                                <p class="text-subtle-ink small mb-2">Transparent Institutional Plans</p>
                                <h2 class="font-editorial display-6 text-white mb-1">Plans &amp; tiers built for every campus size.</h2>
                                <p class="text-muted-ink small mb-0">Configured centrally by platform admins—switch tiers anytime without losing offline records.</p>
                            </div>
                            <div class="d-flex align-items-center gap-2 flex-wrap">
                                <div class="lobey-subtabs lp-liquid-glass" role="tablist" aria-label="Billing cadence" id="lp-billing-toggle">
                                    <button type="button" class="lobey-subtab active" data-cadence="termly">Per Term</button>
                                    <button type="button" class="lobey-subtab" data-cadence="annual">
                                        Annual <span class="ms-1 opacity-75" style="font-size:0.7rem;">−10%</span>
                                    </button>
                                </div>
                            </div>
                        </div>

                        <div class="lp-mobile-swipe-hint d-md-none mb-2">
                            <span>Swipe plans</span> ${renderIcon('arrow-right', { size: 13 })}
                        </div>
                        <div class="row g-3 lp-hscroll-row" id="landing-plans-grid" data-reveal></div>
                    </div>
                </section>

                <!-- =========================================================
                     INTERACTIVE APP STORE EXPLORER (Concentric Rings Pattern)
                     ========================================================= -->
                <section id="modules" class="py-5 section-divider lp-section lp-pattern-rings">
                    <div class="container py-4 position-relative" style="z-index: 2;">
                        <div class="d-flex flex-wrap justify-content-between align-items-end gap-3 mb-4" data-reveal>
                            <div>
                                <p class="text-subtle-ink small mb-2">Modular App Ecosystem</p>
                                <h2 class="font-editorial display-6 text-white mb-1">Start lean. Install apps as your school grows.</h2>
                                <p class="text-muted-ink small mb-0">Filter by category or click any module card to preview its capabilities in a slide-over.</p>
                            </div>
                            <div class="d-flex flex-wrap gap-2" id="mod-filter-pills"></div>
                        </div>
                        <div class="lp-mobile-swipe-hint d-md-none mb-2">
                            <span>Swipe apps</span> ${renderIcon('arrow-right', { size: 13 })}
                        </div>
                        <div class="row g-3 lp-hscroll-row" id="landing-modules-grid" data-reveal></div>
                    </div>
                </section>

                <!-- =========================================================
                     LIVE REGISTERED SCHOOLS DIRECTORY (Mesh Glow Pattern)
                     ========================================================= -->
                <section id="schools" class="py-5 section-divider lp-section lp-pattern-mesh">
                    <div class="container py-4 position-relative" style="z-index: 2;">
                        <div class="d-flex flex-wrap justify-content-between align-items-end mb-4 gap-3" data-reveal>
                            <div>
                                <p class="text-subtle-ink small mb-2">Isolated Workspaces</p>
                                <h2 class="font-editorial display-6 text-white mb-0">Registered Schools</h2>
                            </div>
                            <div class="d-flex flex-wrap align-items-center gap-2">
                                <div class="lobey-search-pill lp-liquid-glass" style="width: 230px; max-width: 100%;">
                                    ${renderIcon('search', { size: 14, className: 'text-subtle-ink' })}
                                    <input id="landing-school-search" type="search" placeholder="Find school or subdomain..." />
                                </div>
                                <div class="lobey-subtabs lp-liquid-glass">
                                    <button type="button" class="lobey-subtab active" data-sfilter="all">All</button>
                                    <button type="button" class="lobey-subtab" data-sfilter="verified">Verified</button>
                                    <button type="button" class="lobey-subtab" data-sfilter="pending">Pending</button>
                                </div>
                            </div>
                        </div>
                        <div class="lp-mobile-swipe-hint d-md-none mb-2">
                            <span>Swipe schools</span> ${renderIcon('arrow-right', { size: 13 })}
                        </div>
                        <div class="row g-3 lp-hscroll-row" id="landing-schools-grid" data-reveal></div>
                    </div>
                </section>
            </main>

            ${renderSharedFooter(baseDomain)}
        </div>
    `;

    // ------------------------------------------------------------------------
    // 0. SCROLL PROGRESS BAR, NAV SCROLL-SPY, AMBIENT PARALLAX & SOUND TOGGLE
    // ------------------------------------------------------------------------
    const progressEl = root.querySelector('#lp-scroll-progress');
    const navLinks = Array.from(root.querySelectorAll('.lp-nav-link[data-lp-sec]'));
    const sections = ['sandbox', 'roi', 'showdown', 'roles', 'curricula', 'pricing', 'modules', 'schools']
        .map((id) => root.querySelector(`#${id}`))
        .filter(Boolean);

    const scrollToSection = (id) => {
        const target = root.querySelector(`#${id}`);
        if (target) target.scrollIntoView({ behavior: 'smooth' });
        const navEl = root.querySelector('#lobeyNav');
        if (navEl && window.bootstrap) window.bootstrap.Collapse.getInstance(navEl)?.hide();
    };

    // Sound toggle handlers
    const updateSoundButtons = (enabled) => {
        root.querySelectorAll('.lp-sound-toggle').forEach((btn) => {
            btn.classList.toggle('is-active', enabled);
        });
        const lbl = root.querySelector('#lp-sound-label');
        if (lbl) lbl.textContent = enabled ? 'Sound ON' : 'Muted';
    };

    const handleSoundToggle = () => {
        const next = toggleSound();
        updateSoundButtons(next);
        toast.info(next ? 'Tactile Audio Enabled' : 'Tactile Audio Muted', next ? 'Satisfying micro-clicks and chimes are active.' : 'Interface audio is quieted.');
    };

    root.querySelector('#lp-sound-toggle-desktop')?.addEventListener('click', handleSoundToggle);
    root.querySelector('#lp-sound-toggle-mobile')?.addEventListener('click', handleSoundToggle);

    root.querySelector('#lp-product-menu-btn')?.addEventListener('click', (e) => {
        openMenu({
            trigger: e.currentTarget,
            align: 'left',
            width: 248,
            items: [
                { type: 'label', label: 'Explore Lobey OS' },
                { label: 'Interactive Sandbox', subtitle: 'Try the offline workspace live', icon: 'app-launcher', onSelect: () => scrollToSection('sandbox') },
                { label: 'Tuition & ROI Calculator', subtitle: 'Project revenue & time savings', icon: 'calculator', onSelect: () => scrollToSection('roi') },
                { label: 'Architectural Showdown', subtitle: 'Lobey OS vs Legacy portals', icon: 'zap', onSelect: () => scrollToSection('showdown') },
                { label: 'Built By Role', subtitle: 'Owner, Principal, Teacher & Bursar', icon: 'staff-rbac', onSelect: () => scrollToSection('roles') },
                { label: 'Global Curricula', subtitle: 'NERDC, IGCSE, US K-12 & IB', icon: 'academics', onSelect: () => scrollToSection('curricula') },
                { label: 'App Store Ecosystem', subtitle: 'Bursary, CBT, Paystack & Mailer', icon: 'appstore', onSelect: () => scrollToSection('modules') }
            ]
        });
    });

    const onScroll = () => {
        const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
        const pct = Math.max(0, Math.min(1, window.scrollY / maxScroll));
        if (progressEl) {
            progressEl.style.transform = `scaleX(${pct.toFixed(4)})`;
        }
        let currentId = 'sandbox';
        const marker = window.scrollY + 180;
        for (const sec of sections) {
            if (sec.offsetTop <= marker) currentId = sec.id;
        }
        navLinks.forEach((a) => a.classList.toggle('active', a.dataset.lpSec === currentId));
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();

    // Soft Hero ambient orb parallax & gentle 3D tilt on sandbox stage
    const heroEl = root.querySelector('.lp-hero');
    const sandboxStage = root.querySelector('#lp-sandbox-stage');
    let heroRaf = 0;

    const onHeroPointerMove = (e) => {
        if (prefersReduced || e.pointerType === 'touch' || !heroEl) return;
        if (heroRaf) return;
        heroRaf = requestAnimationFrame(() => {
            heroRaf = 0;
            const rect = heroEl.getBoundingClientRect();
            const nx = (e.clientX - rect.left) / Math.max(1, rect.width) - 0.5;
            const ny = (e.clientY - rect.top) / Math.max(1, rect.height) - 0.5;
            heroEl.style.setProperty('--hero-px', `${(nx * 24).toFixed(1)}px`);
            heroEl.style.setProperty('--hero-py', `${(ny * 18).toFixed(1)}px`);
        });
    };

    const onSandboxPointerMove = (e) => {
        if (prefersReduced || e.pointerType === 'touch' || !sandboxStage) return;
        if (e.target.closest('input, select, textarea')) return;
        const rect = sandboxStage.getBoundingClientRect();
        const nx = (e.clientX - rect.left) / Math.max(1, rect.width) - 0.5;
        const ny = (e.clientY - rect.top) / Math.max(1, rect.height) - 0.5;
        const frame = sandboxStage.querySelector('.lp-sandbox-frame');
        if (frame) {
            frame.style.transform = `perspective(1100px) rotateX(${(-ny * 3.2).toFixed(2)}deg) rotateY(${(nx * 3.8).toFixed(2)}deg)`;
        }
    };

    const onSandboxPointerLeave = () => {
        const frame = sandboxStage?.querySelector('.lp-sandbox-frame');
        if (frame) frame.style.transform = '';
    };

    heroEl?.addEventListener('pointermove', onHeroPointerMove, { passive: true });
    sandboxStage?.addEventListener('pointermove', onSandboxPointerMove, { passive: true });
    sandboxStage?.addEventListener('pointerleave', onSandboxPointerLeave);

    // Subtle magnetic hover on primary CTA buttons
    if (!prefersReduced) {
        root.querySelectorAll('.lp-magnetic').forEach((btn) => {
            btn.addEventListener('pointermove', (e) => {
                if (e.pointerType === 'touch') return;
                const r = btn.getBoundingClientRect();
                const dx = ((e.clientX - r.left) / r.width - 0.5) * 6;
                const dy = ((e.clientY - r.top) / r.height - 0.5) * 4;
                btn.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)`;
            });
            btn.addEventListener('pointerleave', () => {
                btn.style.transform = '';
            });
        });
    }

    activeLandingCleanup = () => {
        window.removeEventListener('scroll', onScroll);
        heroEl?.removeEventListener('pointermove', onHeroPointerMove);
        sandboxStage?.removeEventListener('pointermove', onSandboxPointerMove);
        sandboxStage?.removeEventListener('pointerleave', onSandboxPointerLeave);
    };

    // ------------------------------------------------------------------------
    // 1. HERO CLAIM WORKSPACE FORM + LIVE DEBOUNCED AVAILABILITY FEEDBACK
    // ------------------------------------------------------------------------
    const claimForm = root.querySelector('#hero-claim-form');
    const subInput = root.querySelector('#hero-sub-input');
    const subFeedback = root.querySelector('#hero-sub-feedback');
    let subCheckTimer = null;

    const renderDefaultSuggestions = () => {
        if (!subFeedback) return;
        subFeedback.innerHTML = `
            <span>Try:</span>
            ${['greenfield', 'st-claire', 'oakridge'].map((eg) => `
                <button type="button" class="lp-chip-btn font-mono-subtle" data-suggest-sub="${eg}">${eg}</button>
            `).join('')}
        `;
        bindSuggestionChips();
    };

    const checkSubdomainLive = (slug) => {
        clearTimeout(subCheckTimer);
        if (!slug) {
            renderDefaultSuggestions();
            return;
        }
        if (slug.length < 2) {
            if (subFeedback) {
                subFeedback.innerHTML = `<span class="text-subtle-ink">Enter at least 2 characters…</span>`;
            }
            return;
        }
        if (subFeedback) {
            subFeedback.innerHTML = `<span class="text-muted-ink d-inline-flex align-items-center gap-1">${renderIcon('sync', { size: 12, className: 'lp-spin-soft' })} Checking <span class="font-mono-subtle text-white">${escapeHtml(slug)}.${escapeHtml(baseDomain)}</span>…</span>`;
        }
        subCheckTimer = setTimeout(async () => {
            try {
                const res = await fetch(`/api/v1/auth/check-subdomain?subdomain=${encodeURIComponent(slug)}`);
                if (!res.ok) return;
                const info = await res.json();
                if (!subFeedback || subInput?.value.trim() !== slug) return;
                if (info.available) {
                    playTactileCue('pop');
                    subFeedback.innerHTML = `<span class="text-success d-inline-flex align-items-center gap-1 lp-flash-pop">${renderIcon('check-circle', { size: 13 })} <strong class="font-mono-subtle">${escapeHtml(slug)}.${escapeHtml(baseDomain)}</strong> is available</span>`;
                } else {
                    subFeedback.innerHTML = `<span class="text-warning d-inline-flex align-items-center gap-1 lp-flash-pop">${renderIcon('alert-circle', { size: 13 })} ${escapeHtml(info.reason || 'Unavailable')}</span>`;
                }
            } catch {
                // Silent fallback offline
            }
        }, 280);
    };

    function bindSuggestionChips() {
        subFeedback?.querySelectorAll('[data-suggest-sub]').forEach((chip) => {
            chip.addEventListener('click', () => {
                if (!subInput) return;
                playTactileCue('tap');
                subInput.value = chip.dataset.suggestSub;
                subInput.focus();
                checkSubdomainLive(subInput.value);
            });
        });
    }
    bindSuggestionChips();

    subInput?.addEventListener('input', () => {
        subInput.value = subInput.value.toLowerCase().replace(/[^a-z0-9-]/g, '');
        checkSubdomainLive(subInput.value.trim());
    });
    claimForm?.addEventListener('submit', (e) => {
        e.preventDefault();
        const slug = (subInput?.value || '').trim();
        navigateTo(slug ? `/register?subdomain=${encodeURIComponent(slug)}` : '/register');
    });

    // ------------------------------------------------------------------------
    // 2. HERO INTERACTIVE MINI-OS SANDBOX (6 Tabs + Outage & Sync Surge)
    // ------------------------------------------------------------------------
    function drawSandbox() {
        const box = root.querySelector('#hero-live-sandbox');
        if (!box) return;

        const syncLabel = sandbox.isOnline
            ? (sandbox.queuedSyncs > 0 ? `Syncing ${sandbox.queuedSyncs}...` : 'Online · Synced')
            : `Offline · ${sandbox.queuedSyncs} Queued`;

        const totalCollected = sandbox.receipts.reduce((s, r) => s + r.amount, 0);
        const presentCnt = sandbox.students.filter((s) => s.status === 'present' || s.status === 'late').length;
        const attPct = Math.round((presentCnt / sandbox.students.length) * 100);

        box.innerHTML = `
            <div class="lp-sandbox-sheen" aria-hidden="true"></div>
            <div class="lobey-hero-preview-bar">
                <div class="d-flex align-items-center gap-2 min-w-0">
                    <div class="lobey-window-dots" aria-hidden="true"><span></span><span></span><span></span></div>
                    <span class="font-mono-subtle text-white text-truncate" style="font-size:0.74rem;">westwood.${escapeHtml(baseDomain)}</span>
                    <span class="lobey-pill d-none d-sm-inline-flex" style="font-size:0.65rem;padding:0.1rem 0.45rem;">${escapeHtml(sandbox.activeRole)}</span>
                </div>
                <button type="button" id="sb-toggle-net" class="lobey-status-pill ${sandbox.isOnline ? 'is-verified' : 'is-pending'} border-0 lp-net-pill" style="cursor:pointer; font-size:0.68rem;" title="Click to simulate power/internet outage">
                    <span class="status-dot ${sandbox.isOnline ? 'online' : 'offline'}"></span>
                    <span>${syncLabel}</span>
                </button>
            </div>

            <!-- Outage Sync Surge Indicator -->
            ${!sandbox.isOnline ? `
                <div class="lp-sync-surge-banner p-2 px-3 mx-3 mt-3 d-flex justify-content-between align-items-center small text-warning">
                    <div class="d-flex align-items-center gap-2">
                        <span class="lp-sync-surge-particle" aria-hidden="true"></span>
                        <span><strong>Outage Simulated:</strong> Changes queue locally in IndexedDB outbox.</span>
                    </div>
                    <button type="button" id="sb-restore-net" class="btn btn-primary-minimal btn-sm py-0 px-2" style="font-size:0.68rem;">Restore Internet</button>
                </div>
            ` : ''}

            <!-- Interactive Sandbox App Switcher (6 Tabs) -->
            <div class="px-3 pt-3 pb-2 d-flex flex-wrap justify-content-between align-items-center gap-2 border-bottom border-secondary border-opacity-10">
                <div class="d-flex flex-wrap gap-1">
                    ${[
                        ['gradebook',   'table',           'Gradebook'],
                        ['bursary',     'receipt',         '0ms Receipt'],
                        ['attendance',  'clipboard-check', 'Attendance'],
                        ['report_card', 'report-cards',    'Report Card'],
                        ['cbt',         'cbt',             'CBT Lab'],
                        ['pin',         'vault',           'PIN Switch']
                    ].map(([id, ic, label]) => `
                        <button type="button" class="btn btn-sm py-1 px-2 d-inline-flex align-items-center gap-1 sb-tab-btn ${sandbox.tab === id ? 'btn-primary-minimal' : 'btn-ghost-minimal'}" data-sbtab="${id}" style="font-size:0.72rem;">
                            ${renderIcon(ic, { size: 12 })}<span>${label}</span>
                        </button>
                    `).join('')}
                </div>
                <span class="text-subtle-ink d-inline-flex align-items-center gap-1" style="font-size:0.68rem;">
                    ${renderIcon('sparkles', { size: 11 })} Interactive
                </span>
            </div>

            <div class="p-3 p-sm-4 lp-tab-fade">
                ${sandbox.tab === 'gradebook' ? `
                    <div class="d-flex justify-content-between align-items-center mb-2">
                        <span class="small fw-semibold text-white">JSS 2 Gold · Mathematics</span>
                        <span class="small text-subtle-ink">Edit scores live</span>
                    </div>
                    <div class="table-responsive">
                        <table class="table lobey-table align-middle mb-0" style="font-size:0.78rem;">
                            <thead>
                                <tr>
                                    <th>Student</th>
                                    <th class="text-center">CA1 (20)</th>
                                    <th class="text-center">CA2 (20)</th>
                                    <th class="text-center">Exam (60)</th>
                                    <th class="text-center">Total</th>
                                    <th class="text-end">Grade</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${sandbox.students.map((s, i) => {
                                    const tot = Number(s.ca1) + Number(s.ca2) + Number(s.exam);
                                    const g = evalGradingBand(tot, waecScale);
                                    return `
                                        <tr>
                                            <td class="text-white fw-medium text-nowrap">${escapeHtml(s.name)}</td>
                                            <td class="text-center"><input type="number" min="0" max="20" value="${s.ca1}" data-idx="${i}" data-fld="ca1" class="form-control form-control-sm lobey-input text-center font-mono-subtle sb-score-inp mx-auto" style="width:64px;padding:0.18rem 0.25rem;" /></td>
                                            <td class="text-center"><input type="number" min="0" max="20" value="${s.ca2}" data-idx="${i}" data-fld="ca2" class="form-control form-control-sm lobey-input text-center font-mono-subtle sb-score-inp mx-auto" style="width:64px;padding:0.18rem 0.25rem;" /></td>
                                            <td class="text-center"><input type="number" min="0" max="60" value="${s.exam}" data-idx="${i}" data-fld="exam" class="form-control form-control-sm lobey-input text-center font-mono-subtle sb-score-inp mx-auto" style="width:64px;padding:0.18rem 0.25rem;" /></td>
                                            <td class="text-center font-mono-subtle fw-semibold text-white sb-tot-${i}">${tot}</td>
                                            <td class="text-end"><span class="lobey-pill font-mono-subtle text-white sb-grd-${i}">${g.grade}</span></td>
                                        </tr>
                                    `;
                                }).join('')}
                            </tbody>
                        </table>
                    </div>
                ` : sandbox.tab === 'bursary' ? `
                    <div class="d-flex justify-content-between align-items-center mb-3">
                        <div>
                            <div class="text-subtle-ink" style="font-size:0.72rem;">Collected Today</div>
                            <div class="h5 fw-bold text-white font-mono-subtle mb-0 ${sandbox.justMinted ? 'lp-flash-pop' : ''}">${sandbox.maskFinance ? '•••••• (Masked)' : `NGN ${totalCollected.toLocaleString()}`}</div>
                        </div>
                        <button type="button" id="sb-mint-receipt" class="btn btn-primary-minimal btn-sm px-3 py-1 d-inline-flex align-items-center gap-1">
                            ${renderIcon('zap', { size: 13 })}<span>Mint 0ms Receipt</span>
                        </button>
                    </div>
                    <div class="d-flex flex-column gap-2">
                        ${sandbox.receipts.slice(0, 3).map((r, idx) => `
                            <div class="surface-inset p-2 px-3 d-flex justify-content-between align-items-center small ${idx === 0 && sandbox.justMinted ? 'lp-flash-pop' : ''}">
                                <div>
                                    <span class="font-mono-subtle text-white fw-semibold">${escapeHtml(r.no)}</span>
                                    <span class="text-muted-ink ms-2">${escapeHtml(r.student)}</span>
                                </div>
                                <div class="d-flex align-items-center gap-2">
                                    <span class="font-mono-subtle text-white">${sandbox.maskFinance ? '••••' : `₦${r.amount.toLocaleString()}`}</span>
                                    <span class="lobey-pill" style="font-size:0.64rem;">${r.synced ? 'Synced' : 'Queued'}</span>
                                </div>
                            </div>
                        `).join('')}
                    </div>
                ` : sandbox.tab === 'attendance' ? `
                    <div class="d-flex justify-content-between align-items-center mb-3">
                        <span class="small fw-semibold text-white">Today's Roll-Call · JSS 2 Gold</span>
                        <span class="lobey-pill text-white font-mono-subtle">${attPct}% Present</span>
                    </div>
                    <div class="d-flex flex-column gap-2">
                        ${sandbox.students.map((s, i) => `
                            <div class="surface-inset p-2 px-3 d-flex justify-content-between align-items-center gap-2">
                                <span class="small text-white fw-medium">${escapeHtml(s.name)}</span>
                                <div class="d-flex gap-1">
                                    ${['present', 'late', 'absent'].map((st) => `
                                        <button type="button" class="btn btn-sm py-0 px-2 sb-att-btn ${s.status === st ? 'btn-primary-minimal' : 'btn-ghost-minimal'}" data-idx="${i}" data-st="${st}" style="font-size:0.7rem;text-transform:capitalize;">
                                            ${st}
                                        </button>
                                    `).join('')}
                                </div>
                            </div>
                        `).join('')}
                    </div>
                ` : sandbox.tab === 'report_card' ? `
                    <!-- Interactive Report Card Simulator -->
                    <div class="d-flex justify-content-between align-items-center mb-3">
                        <div class="d-flex align-items-center gap-2">
                            <span class="small fw-semibold text-white">Student:</span>
                            <select id="sb-report-student" class="form-select form-select-sm lobey-input font-mono-subtle py-0" style="width: auto; font-size: 0.74rem;">
                                ${sandbox.students.map((s, i) => `
                                    <option value="${i}" ${i === sandbox.reportStudentIdx ? 'selected' : ''}>${escapeHtml(s.name)} (${s.adm})</option>
                                `).join('')}
                            </select>
                        </div>
                        <button type="button" id="sb-preview-broadsheet-btn" class="btn btn-ghost-minimal btn-sm py-0 px-2" style="font-size:0.7rem;">
                            ${renderIcon('report-cards', { size: 12 })} View Broadsheet
                        </button>
                    </div>

                    ${(() => {
                        const curStudent = sandbox.students[sandbox.reportStudentIdx] || sandbox.students[0];
                        const total = curStudent.ca1 + curStudent.ca2 + curStudent.exam;
                        const band = evalGradingBand(total, waecScale);
                        return `
                            <div class="lp-report-card-mini">
                                <div class="lp-report-crest-watermark">W</div>
                                <div class="d-flex justify-content-between align-items-start mb-3 position-relative" style="z-index: 1;">
                                    <div>
                                        <div class="text-subtle-ink font-mono-subtle" style="font-size:0.7rem;">WESTWOOD COLLEGIATE · FIRST TERM</div>
                                        <h4 class="h6 fw-bold text-white mb-0">${escapeHtml(curStudent.name)}</h4>
                                        <div class="text-muted-ink" style="font-size:0.72rem;">Admission: ${escapeHtml(curStudent.adm)} · Class: JSS 2 Gold</div>
                                    </div>
                                    <div class="text-end">
                                        <div class="badge badge-neutral font-mono-subtle mb-1">Rank: #${curStudent.rank} of 38</div>
                                        <div class="text-subtle-ink" style="font-size:0.7rem;">GPA: ${(total / 20).toFixed(1)} / 5.0</div>
                                    </div>
                                </div>

                                <div class="surface-inset p-2 mb-3 position-relative" style="z-index: 1;">
                                    <div class="d-flex justify-content-between align-items-center small mb-1">
                                        <span class="text-white">Mathematics Aggregate</span>
                                        <span class="font-mono-subtle text-white fw-bold">${total}% (${band.grade})</span>
                                    </div>
                                    <div class="progress" style="height: 5px; background: rgba(255,255,255,0.1);">
                                        <div class="progress-bar" style="width: ${total}%; background-color: var(--lobey-text-primary);"></div>
                                    </div>
                                    <div class="d-flex justify-content-between align-items-center mt-1 text-muted-ink" style="font-size:0.7rem;">
                                        <span>CA: ${curStudent.ca1 + curStudent.ca2}/40</span>
                                        <span>Exam: ${curStudent.exam}/60</span>
                                        <span>Remark: ${band.remark}</span>
                                    </div>
                                </div>

                                <div class="d-flex justify-content-between align-items-center small text-muted-ink position-relative" style="z-index: 1; font-size:0.72rem;">
                                    <span>Conduct: <strong class="text-white">${curStudent.conduct}</strong></span>
                                    <span class="text-success"><i class="fa-solid fa-stamp me-1"></i>Principal Approved</span>
                                </div>
                            </div>
                        `;
                    })()}
                ` : sandbox.tab === 'cbt' ? `
                    <!-- Interactive CBT Exam Simulator -->
                    <div class="d-flex justify-content-between align-items-center mb-3">
                        <span class="small fw-semibold text-white">Timed Lab Exam · Basic Science</span>
                        <span class="badge bg-danger bg-opacity-25 text-danger font-mono-subtle"><i class="fa-solid fa-clock me-1"></i>00:42 Left</span>
                    </div>

                    <div class="surface-inset p-3 mb-3">
                        <div class="small text-white mb-3" style="line-height:1.5;">${escapeHtml(sandbox.cbtQuestion.prompt)}</div>
                        <div class="d-flex flex-column gap-2">
                            ${sandbox.cbtQuestion.options.map((opt) => {
                                const isSel = sandbox.cbtQuestion.selected === opt.key;
                                const isCorrect = opt.isCorrect;
                                let cls = '';
                                if (sandbox.cbtQuestion.submitted) {
                                    if (isCorrect) cls = 'is-correct';
                                    else if (isSel) cls = 'border-danger text-danger';
                                } else if (isSel) {
                                    cls = 'is-selected';
                                }
                                return `
                                    <button type="button" class="lp-cbt-option ${cls}" data-cbt-key="${opt.key}">
                                        <span class="lp-cbt-key-badge">${opt.key}</span>
                                        <span>${escapeHtml(opt.text)}</span>
                                    </button>
                                `;
                            }).join('')}
                        </div>
                    </div>

                    <div class="d-flex justify-content-between align-items-center">
                        <span class="text-subtle-ink" style="font-size:0.72rem;">0ms Instant Offline Auto-Grading</span>
                        <button type="button" id="sb-cbt-submit" class="btn btn-primary-minimal btn-sm py-1 px-3" ${sandbox.cbtQuestion.selected ? '' : 'disabled'}>
                            ${sandbox.cbtQuestion.submitted ? 'Test Another' : 'Submit Answer'}
                        </button>
                    </div>
                ` : `
                    <!-- Terminal PIN Switcher -->
                    <div class="small text-muted-ink mb-3">Tap a staff profile to simulate instant shared-terminal PIN switching &amp; financial masking:</div>
                    <div class="row g-2">
                        ${[
                            { role: 'Principal',       pin: '1234', mask: false, desc: 'All classes · Full analytics' },
                            { role: 'Senior Bursar',   pin: '2244', mask: false, desc: 'Ledgers & Paystack receipts' },
                            { role: 'Subject Teacher', pin: '4820', mask: true,  desc: 'Assigned subjects · Finance masked' }
                        ].map((p) => `
                            <div class="col-12">
                                <button type="button" class="lobey-option-card py-2 px-3 w-100 text-start sb-pin-btn ${sandbox.activeRole === p.role ? 'selected' : ''}" data-role="${p.role}" data-mask="${p.mask ? '1' : '0'}">
                                    <div class="d-flex justify-content-between align-items-center">
                                        <span class="small fw-semibold text-white">${p.role}</span>
                                        <span class="font-mono-subtle text-subtle-ink" style="font-size:0.72rem;">PIN ••••</span>
                                    </div>
                                    <div class="text-muted-ink" style="font-size:0.74rem;">${p.desc}</div>
                                </button>
                            </div>
                        `).join('')}
                    </div>
                `}
            </div>
        `;

        sandbox.justMinted = false;

        // Toggle outage
        box.querySelector('#sb-toggle-net')?.addEventListener('click', () => {
            sandbox.isOnline = !sandbox.isOnline;
            if (sandbox.isOnline && sandbox.queuedSyncs > 0) {
                const count = sandbox.queuedSyncs;
                sandbox.receipts.forEach((r) => { r.synced = true; });
                sandbox.queuedSyncs = 0;
                playTactileCue('surge');
                toast.success('Reconnected & synced', `Flushed ${count} queued offline mutations to cloud ledger.`);
            } else if (!sandbox.isOnline) {
                playTactileCue('warn');
                toast.warning('Offline mode simulated', 'Keep editing grades or minting receipts—mutations queue safely in IndexedDB.');
            } else {
                playTactileCue('switch');
            }
            drawSandbox();
        });

        box.querySelector('#sb-restore-net')?.addEventListener('click', () => {
            sandbox.isOnline = true;
            const count = sandbox.queuedSyncs;
            sandbox.receipts.forEach((r) => { r.synced = true; });
            sandbox.queuedSyncs = 0;
            playTactileCue('surge');
            toast.success('Reconnected & synced', `Flushed ${count} queued mutations to cloud ledger.`);
            drawSandbox();
        });

        // Tabs
        box.querySelectorAll('.sb-tab-btn').forEach((b) => {
            b.addEventListener('click', () => {
                sandbox.tab = b.dataset.sbtab;
                playTactileCue('switch');
                drawSandbox();
            });
        });

        // Score inputs
        box.querySelectorAll('.sb-score-inp').forEach((inp) => {
            inp.addEventListener('input', () => {
                const idx = Number(inp.dataset.idx);
                const fld = inp.dataset.fld;
                const max = Number(inp.max);
                const val = Math.max(0, Math.min(max, Number(inp.value) || 0));
                sandbox.students[idx][fld] = val;
                const s = sandbox.students[idx];
                const tot = s.ca1 + s.ca2 + s.exam;
                const g = evalGradingBand(tot, waecScale);
                const totEl = box.querySelector(`.sb-tot-${idx}`);
                const grdEl = box.querySelector(`.sb-grd-${idx}`);
                if (totEl) {
                    totEl.textContent = String(tot);
                    totEl.classList.remove('lp-flash-pop');
                    void totEl.offsetWidth;
                    totEl.classList.add('lp-flash-pop');
                }
                if (grdEl) {
                    grdEl.textContent = g.grade;
                    grdEl.classList.remove('lp-flash-pop');
                    void grdEl.offsetWidth;
                    grdEl.classList.add('lp-flash-pop');
                }
                if (!sandbox.isOnline) {
                    sandbox.queuedSyncs++;
                    const netBtn = box.querySelector('#sb-toggle-net span:last-child');
                    if (netBtn) netBtn.textContent = `Offline · ${sandbox.queuedSyncs} Queued`;
                }
            });
        });

        // Mint receipt
        box.querySelector('#sb-mint-receipt')?.addEventListener('click', () => {
            const stu = sandbox.students[sandbox.receiptSeq % sandbox.students.length];
            sandbox.receipts.unshift({
                no: `RCT-0${sandbox.receiptSeq++}`,
                student: stu.name,
                amount: 35000,
                mode: sandbox.isOnline ? 'Transfer' : 'Offline Cash',
                synced: sandbox.isOnline
            });
            sandbox.justMinted = true;
            if (!sandbox.isOnline) sandbox.queuedSyncs++;
            playTactileCue('success');
            toast.success('Receipt minted in 0ms', sandbox.isOnline ? 'Synced instantly to cloud ledger.' : 'Saved locally to IndexedDB outbox.');
            drawSandbox();
        });

        // Attendance
        box.querySelectorAll('.sb-att-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                playTactileCue('tap');
                sandbox.students[Number(btn.dataset.idx)].status = btn.dataset.st;
                if (!sandbox.isOnline) sandbox.queuedSyncs++;
                drawSandbox();
            });
        });

        // Report Card student selector
        box.querySelector('#sb-report-student')?.addEventListener('change', (e) => {
            sandbox.reportStudentIdx = Number(e.target.value);
            playTactileCue('pop');
            drawSandbox();
        });

        box.querySelector('#sb-preview-broadsheet-btn')?.addEventListener('click', () => {
            playTactileCue('click');
            openSlideOver({
                title: 'JSS 2 Gold Master Broadsheet',
                subtitle: 'First Term Broadsheet Preview (38 Students)',
                kicker: 'ACADEMIC BROADSHEET',
                icon: 'report-cards',
                size: 'sm',
                expandable: true,
                bodyHtml: `
                    <div class="small text-muted-ink mb-3">Live broadsheet compiled instantly from continuous assessment sheets:</div>
                    <div class="table-responsive">
                        <table class="table lobey-table align-middle" style="font-size:0.75rem;">
                            <thead>
                                <tr>
                                    <th>Rank</th>
                                    <th>Student</th>
                                    <th class="text-center">Math</th>
                                    <th class="text-center">Eng</th>
                                    <th class="text-end">Total</th>
                                </tr>
                            </thead>
                            <tbody>
                                <tr><td><span class="badge badge-neutral font-mono-subtle">1st</span></td><td class="text-white">Adaeze Okafor</td><td class="text-center font-mono-subtle">89%</td><td class="text-center font-mono-subtle">92%</td><td class="text-end font-mono-subtle fw-bold text-white">90.5%</td></tr>
                                <tr><td><span class="badge bg-secondary font-mono-subtle">2nd</span></td><td class="text-white">Zainab Musa</td><td class="text-center font-mono-subtle">93%</td><td class="text-center font-mono-subtle">84%</td><td class="text-end font-mono-subtle fw-bold text-white">88.5%</td></tr>
                                <tr><td><span class="badge bg-secondary font-mono-subtle">12th</span></td><td class="text-white">Chinedu Bello</td><td class="text-center font-mono-subtle">73%</td><td class="text-center font-mono-subtle">68%</td><td class="text-end font-mono-subtle fw-bold text-white">70.5%</td></tr>
                            </tbody>
                        </table>
                    </div>
                    <div class="surface-inset p-3 small text-muted-ink mt-3">
                        <i class="fa-solid fa-circle-check text-success me-2"></i>Includes automated WAEC band classification, homeroom remarks, and principal digital signatures.
                    </div>
                `,
                footerHtml: `<button type="button" class="btn btn-ghost-minimal btn-sm px-3" data-drawer-close>Close</button>`
            });
        });

        // CBT Option select
        box.querySelectorAll('.lp-cbt-option').forEach((opt) => {
            opt.addEventListener('click', () => {
                if (sandbox.cbtQuestion.submitted) return;
                playTactileCue('click');
                sandbox.cbtQuestion.selected = opt.dataset.cbtKey;
                drawSandbox();
            });
        });

        box.querySelector('#sb-cbt-submit')?.addEventListener('click', () => {
            if (sandbox.cbtQuestion.submitted) {
                // Reset
                sandbox.cbtQuestion.submitted = false;
                sandbox.cbtQuestion.selected = null;
                playTactileCue('pop');
                drawSandbox();
            } else {
                sandbox.cbtQuestion.submitted = true;
                const chosen = sandbox.cbtQuestion.options.find((o) => o.key === sandbox.cbtQuestion.selected);
                if (chosen?.isCorrect) {
                    playTactileCue('success');
                    toast.success('Correct Answer!', '0ms instant auto-grading completed offline.');
                } else {
                    playTactileCue('warn');
                    toast.warning('Incorrect', 'Option B is the standard WAEC/NERDC continuous assessment split.');
                }
                drawSandbox();
            }
        });

        // PIN switch
        box.querySelectorAll('.sb-pin-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                sandbox.activeRole = btn.dataset.role;
                sandbox.maskFinance = btn.dataset.mask === '1';
                playTactileCue('switch');
                toast.success(`Switched to ${sandbox.activeRole}`, sandbox.maskFinance ? 'Financial figures are masked for this role.' : 'Full bursary ledgers unlocked.');
                drawSandbox();
            });
        });
    }

    // ------------------------------------------------------------------------
    // 3. INTERACTIVE ROI & TUITION VELOCITY CALCULATOR (#roi)
    // ------------------------------------------------------------------------
    function updateRoiCalculations() {
        const s = roiState.students;
        const t = roiState.tuition;
        const staff = roiState.staff;

        const volume = s * t;
        const hoursSaved = Math.round(s * 0.18 + staff * 1.5);
        const printingSaved = Math.round(s * 350 + 25000);
        const defaultRate = Math.min(55, Math.max(30, Math.round(35 + (s / 500))));

        const valStudents = root.querySelector('#roi-val-students');
        const valTuition = root.querySelector('#roi-val-tuition');
        const valStaff = root.querySelector('#roi-val-staff');

        if (valStudents) valStudents.textContent = `${s.toLocaleString()} students`;
        if (valTuition) valTuition.textContent = `₦${t.toLocaleString()} / term`;
        if (valStaff) valStaff.textContent = `${staff} staff`;

        const statVolume = root.querySelector('#roi-stat-volume');
        const statHours = root.querySelector('#roi-stat-hours');
        const statPrinting = root.querySelector('#roi-stat-printing');
        const statDefault = root.querySelector('#roi-stat-default');

        if (statVolume) {
            statVolume.textContent = `₦${volume.toLocaleString()}`;
            statVolume.classList.remove('lp-flash-pop');
            void statVolume.offsetWidth;
            statVolume.classList.add('lp-flash-pop');
        }
        if (statHours) statHours.textContent = `${hoursSaved} hrs/term`;
        if (statPrinting) statPrinting.textContent = `₦${printingSaved.toLocaleString()}/term`;
        if (statDefault) statDefault.textContent = `−${defaultRate}% Overdue`;
    }

    const sliderStudents = root.querySelector('#roi-slider-students');
    const sliderTuition = root.querySelector('#roi-slider-tuition');
    const sliderStaff = root.querySelector('#roi-slider-staff');

    sliderStudents?.addEventListener('input', (e) => {
        roiState.students = Number(e.target.value);
        playTactileCue('tap');
        updateRoiCalculations();
    });
    sliderTuition?.addEventListener('input', (e) => {
        roiState.tuition = Number(e.target.value);
        playTactileCue('tap');
        updateRoiCalculations();
    });
    sliderStaff?.addEventListener('input', (e) => {
        roiState.staff = Number(e.target.value);
        playTactileCue('tap');
        updateRoiCalculations();
    });

    // Preset pills
    root.querySelectorAll('.lp-roi-preset-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            const p = btn.dataset.preset;
            roiState.preset = p;
            root.querySelectorAll('.lp-roi-preset-btn').forEach((b) => b.classList.toggle('is-active', b === btn));
            playTactileCue('pop');

            if (p === 'nursery') {
                roiState.students = 180;
                roiState.tuition = 45000;
                roiState.staff = 12;
            } else if (p === 'college') {
                roiState.students = 450;
                roiState.tuition = 85000;
                roiState.staff = 24;
            } else if (p === 'academy') {
                roiState.students = 1200;
                roiState.tuition = 160000;
                roiState.staff = 64;
            }

            if (sliderStudents) sliderStudents.value = String(roiState.students);
            if (sliderTuition) sliderTuition.value = String(roiState.tuition);
            if (sliderStaff) sliderStaff.value = String(roiState.staff);

            updateRoiCalculations();
        });
    });

    // ------------------------------------------------------------------------
    // 4. INTERACTIVE FEATURE SHOWDOWN (#showdown)
    // ------------------------------------------------------------------------
    function drawShowdown() {
        const box = root.querySelector('#showdown-display-box');
        if (!box) return;
        const scen = SHOWDOWN_SCENARIOS.find((s) => s.id === activeShowdownId) || SHOWDOWN_SCENARIOS[0];

        box.innerHTML = `
            <div class="row g-4 align-items-stretch lp-tab-fade">
                <div class="col-md-6">
                    <div class="lp-showdown-col lp-showdown-col--legacy">
                        <div class="d-flex justify-content-between align-items-center mb-3">
                            <span class="text-danger small fw-semibold"><i class="fa-solid fa-triangle-exclamation me-1"></i>Legacy Cloud Portal</span>
                            <span class="badge ${scen.legacy.badgeCls} font-mono-subtle">${escapeHtml(scen.legacy.badge)}</span>
                        </div>
                        <h3 class="h5 fw-semibold text-white mb-2">${escapeHtml(scen.legacy.headline)}</h3>
                        <p class="text-muted-ink small mb-0" style="line-height:1.65;">${escapeHtml(scen.legacy.details)}</p>
                    </div>
                </div>

                <div class="col-md-6">
                    <div class="lp-showdown-col lp-showdown-col--lobey">
                        <div class="d-flex justify-content-between align-items-center mb-3">
                            <span class="text-success small fw-semibold"><i class="fa-solid fa-bolt me-1"></i>Lobey OS Architecture</span>
                            <span class="badge ${scen.lobey.badgeCls} font-mono-subtle">${escapeHtml(scen.lobey.badge)}</span>
                        </div>
                        <h3 class="h5 fw-semibold text-white mb-2">${escapeHtml(scen.lobey.headline)}</h3>
                        <p class="text-white-50 small mb-3" style="line-height:1.65;">${escapeHtml(scen.lobey.details)}</p>
                        <div class="d-flex align-items-center gap-2">
                            <a href="/register" data-spa-link class="btn btn-primary-minimal btn-sm py-1 px-3 lp-magnetic">Test in Workspace</a>
                        </div>
                    </div>
                </div>
            </div>
        `;
        bindGlobalLinksAndLegals?.();
    }

    root.querySelectorAll('.lp-showdown-scenario-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            activeShowdownId = btn.dataset.showdownId;
            root.querySelectorAll('.lp-showdown-scenario-btn').forEach((b) => b.classList.toggle('is-active', b === btn));
            playTactileCue('switch');
            drawShowdown();
        });
    });

    // ------------------------------------------------------------------------
    // 5. INTERACTIVE ROLE SPOTLIGHT (with clickable app chips)
    // ------------------------------------------------------------------------
    function drawRoleSpotlight() {
        const card = root.querySelector('#role-spotlight-card');
        const r = ROLE_SPOTLIGHTS.find((x) => x.id === activeRoleId) || ROLE_SPOTLIGHTS[0];
        if (!card) return;
        if (selectedRoleAppIdx >= r.apps.length) selectedRoleAppIdx = 0;
        const activeApp = r.apps[selectedRoleAppIdx] || r.apps[0];

        card.innerHTML = `
            <div class="row g-4 align-items-center lp-tab-fade">
                <div class="col-lg-7">
                    <span class="lobey-pill text-white mb-3 d-inline-flex align-items-center gap-1">
                        ${renderIcon(r.icon, { size: 13 })}<span>${escapeHtml(r.badge)}</span>
                    </span>
                    <h3 class="font-editorial h2 text-white mb-2">${escapeHtml(r.headline)}</h3>
                    <p class="text-muted-ink small mb-4" style="line-height:1.7;">${escapeHtml(r.summary)}</p>
                    <div class="row g-2">
                        <div class="col-sm-6">
                            <div class="surface-inset p-3">
                                <div class="text-subtle-ink" style="font-size:0.72rem;">Record Data Scope</div>
                                <div class="small fw-semibold text-white mt-1">${escapeHtml(r.scope)}</div>
                            </div>
                        </div>
                        <div class="col-sm-6">
                            <div class="surface-inset p-3">
                                <div class="text-subtle-ink" style="font-size:0.72rem;">Financial Visibility</div>
                                <div class="small fw-semibold text-white font-mono-subtle mt-1">${escapeHtml(r.finance)}</div>
                            </div>
                        </div>
                    </div>
                </div>
                <div class="col-lg-5">
                    <div class="surface-inset p-4">
                        <div class="text-subtle-ink text-uppercase fw-semibold mb-3" style="font-size:0.7rem;letter-spacing:0.06em;">Apps Unlocked for ${escapeHtml(r.label)}</div>
                        <div class="d-flex flex-wrap gap-2 mb-3">
                            ${r.apps.map((a, idx) => `
                                <button type="button" class="lp-role-app-chip ${idx === selectedRoleAppIdx ? 'is-active' : ''}" data-role-app-idx="${idx}">
                                    ${renderIcon('check', { size: 12 })}
                                    <span>${escapeHtml(a.name)}</span>
                                </button>
                            `).join('')}
                        </div>
                        <div class="lp-role-app-note small text-muted-ink pt-3 border-top border-secondary border-opacity-10" id="lp-role-app-note">
                            <div class="fw-semibold text-white mb-1">${escapeHtml(activeApp.name)}</div>
                            <div style="line-height:1.55;">${escapeHtml(activeApp.desc)}</div>
                        </div>
                    </div>
                </div>
            </div>
        `;

        card.querySelectorAll('[data-role-app-idx]').forEach((chip) => {
            chip.addEventListener('click', () => {
                selectedRoleAppIdx = Number(chip.dataset.roleAppIdx);
                const chosen = r.apps[selectedRoleAppIdx];
                card.querySelectorAll('[data-role-app-idx]').forEach((b, i) => b.classList.toggle('is-active', i === selectedRoleAppIdx));
                playTactileCue('pop');
                const noteEl = card.querySelector('#lp-role-app-note');
                if (noteEl && chosen) {
                    noteEl.innerHTML = `
                        <div class="fw-semibold text-white mb-1 lp-flash-pop">${escapeHtml(chosen.name)}</div>
                        <div style="line-height:1.55;">${escapeHtml(chosen.desc)}</div>
                    `;
                }
            });
        });
    }

    const rolePillBtns = Array.from(root.querySelectorAll('.role-pill-btn'));
    rolePillBtns.forEach((btn, idx) => {
        btn.addEventListener('click', () => {
            activeRoleId = btn.dataset.roleId;
            selectedRoleAppIdx = 0;
            rolePillBtns.forEach((b) => {
                const act = b === btn;
                b.classList.toggle('active', act);
                b.setAttribute('aria-selected', String(act));
            });
            playTactileCue('switch');
            drawRoleSpotlight();
        });
    });

    // ------------------------------------------------------------------------
    // 6. INTERACTIVE CURRICULUM & GRADING SIMULATOR (Live Gauge + Clickable Bands)
    // ------------------------------------------------------------------------
    function drawCurriculumInspector() {
        const box = root.querySelector('#curr-live-inspector');
        const c = parsedCurricula.find((x) => x.code === selectedCurrCode) || parsedCurricula[0];
        if (!box || !c) return;

        const cols = c.assessments?.columns || [];
        const bands = Array.isArray(c.grading) ? c.grading : waecScale;
        const sim = evalGradingBand(currSimScore, bands);

        box.innerHTML = `
            <div class="lp-tab-fade">
                <div class="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-4">
                    <div>
                        <div class="font-mono-subtle text-subtle-ink small mb-1">${escapeHtml(c.code)} · ${escapeHtml(c.region)}</div>
                        <h3 class="font-editorial h2 text-white mb-0">${escapeHtml(c.name)}</h3>
                    </div>
                    <a href="/register" data-spa-link class="btn btn-primary-minimal btn-sm px-3 lp-magnetic">Use This Preset</a>
                </div>

                <!-- Assessment Weight Split Bar -->
                <div class="mb-4">
                    <div class="small fw-semibold text-white mb-2">Assessment Weight Split (Customizable per school)</div>
                    <div class="d-flex rounded overflow-hidden mb-2" style="height: 10px; gap: 2px;">
                        ${cols.map((col, idx) => `
                            <div class="lp-weight-seg" style="width:${Number(col.max)}%; background: rgba(243,242,238,${0.32 + idx * 0.25});" title="${escapeHtml(col.label)}: ${col.max}%"></div>
                        `).join('')}
                    </div>
                    <div class="d-flex flex-wrap gap-2">
                        ${cols.map((col) => `<span class="lobey-pill font-mono-subtle text-white">${escapeHtml(col.label)}: ${Number(col.max)}%</span>`).join('')}
                    </div>
                </div>

                <!-- Interactive Score-to-Grade Slider + Animated Circular Gauge -->
                <div class="surface-inset p-3 p-sm-4 mb-4">
                    <div class="d-flex align-items-center gap-3 flex-wrap flex-sm-nowrap">
                        <div id="curr-gauge-slot" class="flex-shrink-0">${buildScoreGaugeSvg(currSimScore)}</div>
                        <div class="flex-grow-1 w-100 min-w-0">
                            <div class="d-flex justify-content-between align-items-center mb-1">
                                <span class="small fw-semibold text-white">Interactive Grade Simulator</span>
                                <span class="badge badge-neutral font-mono-subtle px-2 py-1" id="curr-sim-grade">${escapeHtml(sim.grade)}</span>
                            </div>
                            <input type="range" id="curr-sim-slider" min="0" max="100" value="${currSimScore}" class="form-range my-1" aria-label="Simulate student score percentage" />
                            <div class="d-flex justify-content-between align-items-center small">
                                <span class="text-white fw-medium" id="curr-sim-remark">${escapeHtml(sim.remark)}</span>
                                <span class="text-subtle-ink" style="font-size:0.74rem;">Drag slider or click a band below</span>
                            </div>
                        </div>
                    </div>
                </div>

                <!-- Clickable Grade Bands Preview -->
                <div class="d-flex flex-wrap gap-2" id="curr-bands-wrap">
                    ${bands.map((b, bIdx) => {
                        const isMatch = currSimScore >= Number(b.min) && currSimScore <= Number(b.max) + 0.09;
                        const mid = Math.round((Number(b.min) + Number(b.max)) / 2);
                        return `
                            <button type="button" class="lobey-pill font-mono-subtle lp-band-pill ${isMatch ? 'lp-band-active' : 'text-subtle-ink'}" data-band-idx="${bIdx}" data-band-mid="${mid}">
                                ${escapeHtml(b.grade)} (${Number(b.min)}–${Number(b.max)})
                            </button>
                        `;
                    }).join('')}
                </div>
            </div>
        `;

        bindGlobalLinksAndLegals?.();

        const syncScoreUI = (nextScore) => {
            currSimScore = Math.max(0, Math.min(100, Number(nextScore) || 0));
            const updated = evalGradingBand(currSimScore, bands);
            const gaugeSlot = box.querySelector('#curr-gauge-slot');
            const gradeEl = box.querySelector('#curr-sim-grade');
            const remarkEl = box.querySelector('#curr-sim-remark');
            const sliderEl = box.querySelector('#curr-sim-slider');

            if (sliderEl && Number(sliderEl.value) !== currSimScore) sliderEl.value = String(currSimScore);
            if (gaugeSlot) gaugeSlot.innerHTML = buildScoreGaugeSvg(currSimScore);
            if (gradeEl) {
                gradeEl.textContent = updated.grade;
                gradeEl.classList.remove('lp-flash-pop');
                void gradeEl.offsetWidth;
                gradeEl.classList.add('lp-flash-pop');
            }
            if (remarkEl) remarkEl.textContent = updated.remark;

            box.querySelectorAll('[data-band-idx]').forEach((pill) => {
                const b = bands[Number(pill.dataset.bandIdx)];
                const match = b && currSimScore >= Number(b.min) && currSimScore <= Number(b.max) + 0.09;
                pill.classList.toggle('lp-band-active', Boolean(match));
                pill.classList.toggle('text-subtle-ink', !match);
            });
        };

        box.querySelector('#curr-sim-slider')?.addEventListener('input', (e) => {
            playTactileCue('tap');
            syncScoreUI(e.target.value);
        });
        box.querySelectorAll('[data-band-mid]').forEach((pill) => {
            pill.addEventListener('click', () => {
                playTactileCue('pop');
                syncScoreUI(pill.dataset.bandMid);
            });
        });
    }

    root.querySelectorAll('.curr-pick-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            selectedCurrCode = btn.dataset.code;
            root.querySelectorAll('.curr-pick-btn').forEach((b) => b.classList.toggle('selected', b === btn));
            playTactileCue('switch');
            drawCurriculumInspector();
        });
    });

    // ------------------------------------------------------------------------
    // 7. ADMIN-CONFIGURED PLANS & TIERS (Liquid Glass + Slide-Over Entitlements)
    // ------------------------------------------------------------------------
    const modNameBySlug = new Map((data.modules || []).map((m) => [m.slug, m.name]));

    function openPlanDetailsDrawer(plan) {
        const includedSlugs = Array.isArray(plan.allowed_modules) ? plan.allowed_modules : [];
        const inheritedSlugs = Array.isArray(plan.inherited_modules) ? plan.inherited_modules : [];
        const exclusiveSlugs = Array.isArray(plan.tier_exclusive_modules) && plan.tier_exclusive_modules.length > 0
            ? plan.tier_exclusive_modules
            : includedSlugs;

        openSlideOver({
            title: `${plan.name} Tier`,
            subtitle: `Tier ${Number(plan.tier_rank || plan.sort_order || 1)} · ${plan.max_students ? `Up to ${Number(plan.max_students).toLocaleString()} active students` : 'Unlimited active students & campuses'}`,
            kicker: 'EDITIONS & PRICING',
            icon: 'sparkles',
            badge: plan.badge_label || (plan.is_featured ? 'Recommended' : ''),
            size: 'sm',
            expandable: true,
            bodyHtml: `
                <p class="text-muted-ink small mb-3" style="line-height:1.65;">${escapeHtml(plan.tagline || '')}</p>
                <div class="surface-inset p-3 mb-3">
                    <div class="text-subtle-ink small mb-1">Termly Rate</div>
                    <div class="font-editorial h3 text-white mb-0 tabular-nums">
                        ${Number(plan.price_termly) <= 0 ? 'Free' : escapeHtml(formatCurrency(plan.price_termly, plan.currency || 'NGN'))}
                        ${Number(plan.price_termly) > 0 ? '<span class="fs-6 text-subtle-ink font-sans">/ term</span>' : ''}
                    </div>
                </div>
                ${inheritedSlugs.length > 0 ? `
                    <div class="surface-inset p-2 px-3 mb-3 small text-muted-ink d-flex align-items-center gap-2">
                        ${renderIcon('check-circle', { size: 14, className: 'text-success flex-shrink-0' })}
                        <span>Includes all <strong class="text-white">${inheritedSlugs.length}</strong> modules from lower tiers, plus:</span>
                    </div>
                ` : ''}
                <div class="mb-3">
                    <div class="lobey-menu-label px-0 mb-2">${inheritedSlugs.length > 0 ? `Unlocked at ${escapeHtml(plan.name)} (${exclusiveSlugs.length})` : `Included Modules (${includedSlugs.length})`}</div>
                    <div class="d-flex flex-column gap-2">
                        ${(inheritedSlugs.length > 0 ? exclusiveSlugs : includedSlugs).map((slug) => `
                            <div class="surface-inset p-2 px-3 d-flex align-items-center gap-2 small text-white">
                                ${renderIcon(MODULE_ICON_BY_SLUG[slug] || 'cube', { size: 15, className: 'text-muted-ink' })}
                                <span>${escapeHtml(modNameBySlug.get(slug) || slug.replace(/_/g, ' '))}</span>
                            </div>
                        `).join('') || '<div class="text-subtle-ink small">All lower-tier workspace modules included.</div>'}
                    </div>
                </div>
            `,
            footerHtml: `
                <button type="button" class="btn btn-ghost-minimal btn-sm px-3" data-drawer-close>Close</button>
                <button type="button" class="btn btn-primary-minimal btn-sm px-3" id="lp-plan-drawer-go">Start with ${escapeHtml(plan.name)}</button>
            `,
            onMount: ({ el, close }) => {
                el.querySelector('#lp-plan-drawer-go')?.addEventListener('click', () => {
                    close();
                    const sub = (subInput?.value || '').trim();
                    const qs = new URLSearchParams({ plan: plan.slug });
                    if (sub) qs.set('subdomain', sub);
                    navigateTo(`/register?${qs.toString()}`);
                });
            }
        });
    }

    function drawPlans() {
        const grid = root.querySelector('#landing-plans-grid');
        if (!grid) return;

        const colCls = configuredPlans.length === 2
            ? 'col-md-6'
            : (configuredPlans.length >= 4 ? 'col-md-6 col-xl-3' : 'col-md-6 col-lg-4');

        grid.innerHTML = configuredPlans.map((plan, idx) => {
            const baseTermly = Number(plan.price_termly || 0);
            const discountPct = Math.max(0, Math.min(50, Number(plan.annual_discount_pct ?? 10)));
            const displayAmount = billingCadence === 'annual' ? Math.round(baseTermly * 3 * (1 - discountPct / 100)) : baseTermly;
            const periodLabel = baseTermly <= 0
                ? 'Forever free'
                : (billingCadence === 'annual' ? `/ session (3 terms${discountPct > 0 ? ` · −${discountPct}%` : ''})` : '/ term');
            const badge = plan.badge_label || (plan.is_featured ? 'Recommended' : '');
            const modsCount = Array.isArray(plan.allowed_modules) ? plan.allowed_modules.length : 0;
            const highlights = Array.isArray(plan.highlights) ? plan.highlights : [];

            return `
                <div class="${colCls} lp-stagger-card" style="--stagger-i: ${idx};">
                    <article class="surface-card surface-card-interactive lp-liquid-glass lp-plan-card ${plan.is_featured ? 'lp-plan-featured' : ''} p-4 h-100 d-flex flex-column justify-content-between">
                        <div>
                            <div class="d-flex justify-content-between align-items-center gap-2 mb-3">
                                <h3 class="h5 fw-semibold text-white mb-0">${escapeHtml(plan.name)}</h3>
                                ${badge ? `<span class="lobey-pill ${plan.is_featured ? 'lp-featured-pill' : 'text-white'}">${escapeHtml(badge)}</span>` : ''}
                            </div>

                            <p class="text-muted-ink small mb-4" style="min-height: 40px; line-height: 1.55;">
                                ${escapeHtml(plan.tagline || '')}
                            </p>

                            <div class="mb-4 pb-3 border-bottom border-secondary border-opacity-25">
                                <div class="d-flex align-items-baseline gap-2 flex-wrap">
                                    <span class="font-editorial display-6 text-white tabular-nums lp-flash-pop">
                                        ${displayAmount <= 0 ? 'Free' : escapeHtml(formatCurrency(displayAmount, plan.currency || 'NGN'))}
                                    </span>
                                    <span class="small text-subtle-ink">${periodLabel}</span>
                                </div>
                                <div class="d-flex align-items-center justify-content-between gap-2 mt-2 small">
                                    <span class="text-muted-ink d-inline-flex align-items-center gap-1">
                                        ${renderIcon('students', { size: 14, className: 'text-subtle-ink' })}
                                        <span>${plan.max_students ? `Up to ${Number(plan.max_students).toLocaleString()} students` : 'Unlimited students'}</span>
                                    </span>
                                    <button type="button" class="btn btn-link p-0 small text-white text-decoration-underline lp-plan-inspect-btn" data-plan-slug="${escapeHtml(plan.slug)}">
                                        ${modsCount} apps
                                    </button>
                                </div>
                            </div>

                            <ul class="list-unstyled d-flex flex-column gap-2 small text-muted-ink mb-4">
                                ${highlights.map((h) => `
                                    <li class="d-flex align-items-start gap-2">
                                        <span class="text-white mt-1 flex-shrink-0">${renderIcon('check', { size: 13 })}</span>
                                        <span style="line-height:1.5;">${escapeHtml(h)}</span>
                                    </li>
                                `).join('')}
                            </ul>
                        </div>

                        <button type="button" class="btn ${plan.is_featured ? 'btn-primary-minimal' : 'btn-ghost-minimal'} w-100 py-2 d-inline-flex align-items-center justify-content-center gap-2 lp-plan-cta lp-magnetic" data-plan-slug="${escapeHtml(plan.slug)}">
                            <span>${displayAmount <= 0 ? `Start Free with ${escapeHtml(plan.name)}` : `Choose ${escapeHtml(plan.name)}`}</span>
                            ${renderIcon('arrow-right', { size: 14 })}
                        </button>
                    </article>
                </div>
            `;
        }).join('');

        grid.querySelectorAll('.lp-plan-inspect-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                const found = configuredPlans.find((p) => p.slug === btn.dataset.planSlug);
                if (found) {
                    playTactileCue('click');
                    openPlanDetailsDrawer(found);
                }
            });
        });

        grid.querySelectorAll('.lp-plan-cta').forEach((btn) => {
            btn.addEventListener('click', () => {
                playTactileCue('click');
                const slug = btn.dataset.planSlug;
                const sub = (subInput?.value || '').trim();
                const qs = new URLSearchParams({ plan: slug });
                if (sub) qs.set('subdomain', sub);
                navigateTo(`/register?${qs.toString()}`);
            });
        });
    }

    root.querySelectorAll('#lp-billing-toggle [data-cadence]').forEach((btn) => {
        btn.addEventListener('click', () => {
            billingCadence = btn.dataset.cadence;
            playTactileCue('switch');
            root.querySelectorAll('#lp-billing-toggle [data-cadence]').forEach((b) => b.classList.toggle('active', b === btn));
            drawPlans();
        });
    });

    // ------------------------------------------------------------------------
    // 8. INTERACTIVE APP STORE FILTER GRID + SLIDE-OVER MODULE PREVIEW
    // ------------------------------------------------------------------------
    const mods = data.modules || [];
    const categories = ['all', ...Array.from(new Set(mods.map((m) => String(m.category || 'core'))))];

    function openModulePreview(mod) {
        const modIcon = MODULE_ICON_BY_SLUG[mod.slug] || 'cube';
        const isCore = Number(mod.is_core_mandatory) === 1;
        openSlideOver({
            title: mod.name,
            subtitle: `${String(mod.category || 'core').toUpperCase()} · ${isCore ? 'Core OS Module' : 'Installable Plugin'}`,
            kicker: 'APP STORE MODULE',
            icon: modIcon,
            badge: isCore ? 'Included' : 'Optional',
            size: 'sm',
            expandable: true,
            bodyHtml: `
                <p class="text-muted-ink small mb-4" style="line-height:1.7;">${escapeHtml(mod.description)}</p>
                <div class="surface-inset p-3 mb-3 small">
                    <div class="d-flex align-items-center gap-2 text-white fw-semibold mb-1">
                        ${renderIcon('wifi', { size: 15 })}
                        <span>Offline-First Ready</span>
                    </div>
                    <div class="text-muted-ink" style="line-height:1.55;">
                        All records save locally in IndexedDB with zero latency and sync automatically to your isolated school tenant when online.
                    </div>
                </div>
                <div class="surface-inset p-3 small">
                    <div class="d-flex align-items-center gap-2 text-white fw-semibold mb-1">
                        ${renderIcon('vault', { size: 15 })}
                        <span>Tenant-Isolated Security</span>
                    </div>
                    <div class="text-muted-ink" style="line-height:1.55;">
                        Scoped strictly to your school workspace with RBAC permissions and AES-256-GCM encryption for any connected API keys.
                    </div>
                </div>
            `,
            footerHtml: `
                <button type="button" class="btn btn-ghost-minimal btn-sm px-3" data-drawer-close>Close</button>
                <button type="button" class="btn btn-primary-minimal btn-sm px-3" id="lp-mod-claim-btn">Register a School</button>
            `,
            onMount: ({ el, close }) => {
                el.querySelector('#lp-mod-claim-btn')?.addEventListener('click', () => {
                    close();
                    navigateTo('/register');
                });
            }
        });
    }

    function drawModules() {
        const pillsEl = root.querySelector('#mod-filter-pills');
        const gridEl = root.querySelector('#landing-modules-grid');
        if (!pillsEl || !gridEl) return;

        const activeCatLabel = modCategoryFilter === 'all'
            ? `All Apps (${mods.length})`
            : `${modCategoryFilter.charAt(0).toUpperCase() + modCategoryFilter.slice(1)}`;

        pillsEl.innerHTML = `
            <button type="button" id="lp-mod-cat-trigger" class="lobey-menu-trigger" aria-haspopup="menu" aria-expanded="false">
                ${renderIcon('appstore', { size: 14 })}
                <span>Category: <strong>${escapeHtml(activeCatLabel)}</strong></span>
                <span class="lobey-menu-caret">${renderIcon('chevron-down', { size: 13 })}</span>
            </button>
        `;

        pillsEl.querySelector('#lp-mod-cat-trigger')?.addEventListener('click', (e) => {
            playTactileCue('click');
            openMenu({
                trigger: e.currentTarget,
                width: 224,
                items: [
                    { type: 'label', label: 'Filter Module Category' },
                    ...categories.map((cat) => {
                        const count = cat === 'all' ? mods.length : mods.filter((m) => m.category === cat).length;
                        return {
                            label: cat === 'all' ? 'All Apps' : cat.charAt(0).toUpperCase() + cat.slice(1),
                            badge: String(count),
                            active: modCategoryFilter === cat,
                            onSelect: () => {
                                modCategoryFilter = cat;
                                playTactileCue('pop');
                                drawModules();
                            }
                        };
                    })
                ]
            });
        });

        const visible = modCategoryFilter === 'all' ? mods : mods.filter((m) => m.category === modCategoryFilter);
        gridEl.innerHTML = visible.map((mod, idx) => {
            const modIcon = MODULE_ICON_BY_SLUG[mod.slug] || 'cube';
            return `
                <div class="col-md-6 col-lg-4 lp-stagger-card" style="--stagger-i: ${idx};">
                    <button type="button" class="surface-card surface-card-interactive lp-liquid-glass lp-module-card p-4 h-100 w-100 text-start d-flex flex-column justify-content-between" data-preview-mod="${escapeHtml(mod.slug)}">
                        <div class="w-100">
                            <div class="d-flex justify-content-between align-items-center mb-3">
                                <span class="lobey-feature-icon mb-0">${renderIcon(modIcon, { size: 19 })}</span>
                                <span class="lobey-pill text-capitalize">${escapeHtml(mod.category)}</span>
                            </div>
                            <h3 class="h6 fw-semibold text-white mb-2 text-truncate">${escapeHtml(mod.name)}</h3>
                            <p class="text-muted-ink small mb-3 line-clamp-2" style="line-height: 1.6;">${escapeHtml(mod.description)}</p>
                        </div>
                        <div class="d-flex justify-content-between align-items-center w-100 pt-2 border-top border-secondary border-opacity-10 small">
                            <span class="${Number(mod.is_core_mandatory) === 1 ? 'text-white' : 'text-subtle-ink'}">
                                ${Number(mod.is_core_mandatory) === 1
                                    ? 'Core · All Tiers'
                                    : `Min. Tier: ${escapeHtml(mod.min_plan_name || String(mod.min_plan_slug || 'Starter').replace(/^\w/, (c) => c.toUpperCase()))}+`}
                            </span>
                            <span class="text-muted-ink d-inline-flex align-items-center gap-1 lp-card-arrow">
                                <span>Preview</span> ${renderIcon('arrow-right', { size: 13 })}
                            </span>
                        </div>
                    </button>
                </div>
            `;
        }).join('');

        gridEl.querySelectorAll('[data-preview-mod]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const found = mods.find((m) => m.slug === btn.dataset.previewMod);
                if (found) {
                    playTactileCue('click');
                    openModulePreview(found);
                }
            });
        });
    }

    // ------------------------------------------------------------------------
    // 9. INTERACTIVE SCHOOL DIRECTORY SEARCH & FILTER
    // ------------------------------------------------------------------------
    function drawSchools() {
        const grid = root.querySelector('#landing-schools-grid');
        if (!grid) return;
        const q = schoolSearchQuery.trim().toLowerCase();
        const filtered = (data.tenants || []).filter((t) => {
            if (schoolStatusFilter === 'verified' && t.verification_status !== 'verified') return false;
            if (schoolStatusFilter === 'pending' && t.verification_status === 'verified') return false;
            if (q && !`${t.school_name} ${t.subdomain} ${t.curriculum_code || ''}`.toLowerCase().includes(q)) return false;
            return true;
        });

        grid.innerHTML = filtered.map((t, idx) => `
            <div class="col-md-6 col-lg-4 lp-stagger-card" style="--stagger-i: ${idx};">
                <div class="surface-card surface-card-interactive lp-liquid-glass p-4 d-flex flex-column justify-content-between h-100">
                    <div class="mb-4">
                        <div class="d-flex justify-content-between align-items-center mb-2">
                            <span class="text-subtle-ink small font-mono-subtle">${escapeHtml(t.curriculum_code)}</span>
                            <span class="lobey-status-pill ${t.verification_status === 'verified' ? 'is-verified' : 'is-pending'}">
                                <span class="status-dot ${t.verification_status === 'verified' ? 'online' : 'offline'}"></span>
                                ${t.verification_status === 'verified' ? 'Verified' : 'Pending Review'}
                            </span>
                        </div>
                        <h3 class="h5 fw-semibold text-white mb-1 text-truncate">${escapeHtml(t.school_name)}</h3>
                        <p class="font-mono-subtle text-muted-ink mb-0 text-truncate">${escapeHtml(t.subdomain)}.${escapeHtml(baseDomain)}</p>
                    </div>
                    ${t.verification_status === 'verified'
                        ? `<a href="${window.location.protocol}//${encodeURIComponent(t.subdomain)}.${escapeHtml(baseDomain)}/login" class="btn btn-ghost-minimal btn-sm w-100 d-inline-flex align-items-center justify-content-center gap-1">
                               <span>Open Portal</span> ${renderIcon('arrow-up-right', { size: 14 })}
                           </a>`
                        : `<a href="/verify?subdomain=${encodeURIComponent(t.subdomain)}" data-spa-link class="btn btn-ghost-minimal btn-sm w-100">Track Verification</a>`}
                </div>
            </div>
        `).join('') || `
            <div class="col-12">
                ${renderEmptyState({
                    icon: 'school',
                    title: 'No matching schools found',
                    description: 'Try adjusting your search or register a new isolated school workspace.',
                    ctaLabel: 'Register a School',
                    ctaHref: '/register'
                })}
            </div>
        `;
        bindGlobalLinksAndLegals?.();
    }

    root.querySelector('#landing-school-search')?.addEventListener('input', (e) => {
        schoolSearchQuery = e.target.value;
        drawSchools();
    });
    root.querySelectorAll('[data-sfilter]').forEach((btn) => {
        btn.addEventListener('click', () => {
            schoolStatusFilter = btn.dataset.sfilter;
            playTactileCue('tap');
            root.querySelectorAll('[data-sfilter]').forEach((b) => b.classList.toggle('active', b === btn));
            drawSchools();
        });
    });

    // Initial render of all interactive sections
    drawSandbox();
    updateRoiCalculations();
    drawShowdown();
    drawRoleSpotlight();
    drawCurriculumInspector();
    drawPlans();
    drawModules();
    drawSchools();

    bindGlobalLinksAndLegals?.();
    observeScrollReveals(root);
    animateCounters(root);

    // Auto-collapse mobile navbar on click
    const navCollapseEl = document.getElementById('lobeyNav');
    if (navCollapseEl && window.bootstrap) {
        navCollapseEl.querySelectorAll('a.nav-link, a.btn').forEach((link) => {
            link.addEventListener('click', () => {
                const inst = window.bootstrap.Collapse.getInstance(navCollapseEl);
                inst?.hide();
            });
        });
    }
}
