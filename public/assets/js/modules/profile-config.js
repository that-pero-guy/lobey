import { db, cacheTenantBootstrap } from '../db.js';
import {
    escapeHtml,
    setButtonLoading,
    bindPasswordToggles,
    renderCollapsibleSection,
    bindCollapsibleSections
} from '../ui/components.js';
import { bindFileDropzone } from '../ui/drag-drop.js';
import { renderIcon } from '../ui/icons.js';
import { toast } from '../ui/notifications.js';
import { getDockPreferences, saveDockPreferences, openDockCustomizer } from '../ui/dock-status-tray.js';
import { buildInstalledAppRoster } from './os-launcher.js';
import { RBAC_CAPABILITIES, hasCapability } from './staff-rbac.js';

const PROFILE_THEMES = [
    { id: 'default',  label: 'Obsidian', desc: 'Calm monochrome dark',      swatch: 'linear-gradient(135deg, #F3F2EE 0%, #272B33 55%, #0B0C0E 100%)', meta: '#0B0C0E' },
    { id: 'midnight', label: 'Midnight', desc: 'Deep indigo slate',         swatch: 'linear-gradient(135deg, #6EA0FF 0%, #1E293B 58%, #0d1117 100%)', meta: '#0d1117' },
    { id: 'ocean',    label: 'Ocean',    desc: 'Deep marine & sky cyan',    swatch: 'linear-gradient(135deg, #38BDF8 0%, #0F294A 58%, #0a1423 100%)', meta: '#0a1423' },
    { id: 'forest',   label: 'Forest',   desc: 'Botanical pine & emerald',  swatch: 'linear-gradient(135deg, #34D399 0%, #143320 58%, #0b160d 100%)', meta: '#0b160d' },
    { id: 'sunset',   label: 'Sunset',   desc: 'Warm espresso & amber',     swatch: 'linear-gradient(135deg, #FB923C 0%, #3B1D12 58%, #160e0b 100%)', meta: '#160e0b' },
    { id: 'rose',     label: 'Rose',     desc: 'Velvet burgundy & rose',    swatch: 'linear-gradient(135deg, #FB7185 0%, #381526 58%, #150b11 100%)', meta: '#150b11' },
    { id: 'light',    label: 'Daylight', desc: 'Warm editorial ivory',      swatch: 'linear-gradient(135deg, #FFFFFF 0%, #E7E4DC 62%, #14161B 100%)', meta: '#F6F5F1' }
];

const LANDING_OPTIONS = [
    { href: '/', label: 'All Apps Launcher (Default)' },
    { href: '/overview', label: 'Executive Analytics' },
    { href: '/academics', label: 'Academics & Gradebook' },
    { href: '/directory', label: 'Students & Directory' },
    { href: '/report-cards', label: 'Report Cards & Broadsheets' },
    { href: '/bursary', label: 'Bursary & Fee Ledger' },
    { href: '/cbt', label: 'CBT & Offline Exams' }
];

function authHeaders(tenantId, operator) {
    const token = localStorage.getItem(`lobey_jwt_${tenantId}`) || '';
    return {
        'Content-Type': 'application/json',
        ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
        ...(operator?.id ? { 'X-Lobey-Operator': operator.id } : {})
    };
}

function compressSquareAvatar(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('Could not read avatar file.'));
        reader.onload = () => {
            const img = new Image();
            img.onerror = () => reject(new Error('Unsupported or corrupted image file.'));
            img.onload = () => {
                const size = 256;
                const minSide = Math.min(img.width, img.height);
                const sx = Math.floor((img.width - minSide) / 2);
                const sy = Math.floor((img.height - minSide) / 2);
                const canvas = document.createElement('canvas');
                canvas.width = size;
                canvas.height = size;
                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
                resolve(canvas.toDataURL('image/jpeg', 0.82));
            };
            img.src = String(reader.result || '');
        };
        reader.readAsDataURL(file);
    });
}

/**
 * Self-Service Profile Setup & Account Configuration Page (/profile)
 * Calm single-column workspace organized into breathable collapsible sections.
 */
export async function renderProfileConfigPage(container, {
    tenant,
    operator,
    initialTab = 'details',
    onProfileUpdated = null,
    onLockTerminal = null,
    onBack = null
}) {
    let activeTab = ['details', 'security', 'preferences', 'access'].includes(initialTab) ? initialTab : 'details';
    let checklistOpen = false;
    const isPortalUser = operator.role === 'student' || operator.role === 'parent';

    const [rawArms, rawSubjects, cachedStaff] = await Promise.all([
        db.class_arms.where('tenant_id').equals(tenant.id).toArray(),
        db.subjects.where('tenant_id').equals(tenant.id).toArray(),
        db.staff_terminals.get(operator.id)
    ]);
    const armMap = new Map(rawArms.filter((a) => !a.is_deleted).map((a) => [a.id, `${a.level_name} ${a.arm_label}`]));
    const subMap = new Map(rawSubjects.filter((s) => !s.is_deleted).map((s) => [s.id, s.name]));

    const state = {
        full_name: operator.full_name || '',
        email: operator.email || '',
        code: operator.code || '',
        role: operator.role || 'teacher',
        has_pin: Boolean(cachedStaff?.offline_pin_hash),
        assigned_class_arms: operator.assigned_class_arms || cachedStaff?.assigned_class_arms || [],
        assigned_subjects: operator.assigned_subjects || cachedStaff?.assigned_subjects || [],
        profile: Object.assign({
            avatar_data_url: '',
            job_title: '',
            phone: '',
            department: '',
            bio: '',
            preferences: {
                theme: localStorage.getItem('lobey-theme') || 'default',
                sidebar_collapsed: localStorage.getItem('lobey-sidebar-collapsed') === '1',
                default_landing: localStorage.getItem(`lobey_landing_${tenant.id}`) || '/',
                sync_toasts: localStorage.getItem('lobey-sync-toasts') !== '0'
            }
        }, operator.profile || cachedStaff?.profile || {})
    };

    // Hydrate freshest profile state from server when online
    if (navigator.onLine) {
        try {
            const res = await fetch('/api/v1/profile/me', { headers: authHeaders(tenant.id, operator) });
            if (res.ok) {
                const data = await res.json();
                if (data.user) {
                    state.full_name = data.user.full_name || state.full_name;
                    state.email = data.user.email || state.email;
                    state.code = data.user.staff_or_student_code || state.code;
                    state.has_pin = Boolean(data.user.has_pin);
                    state.assigned_class_arms = data.user.assigned_class_arms || state.assigned_class_arms;
                    state.assigned_subjects = data.user.assigned_subjects || state.assigned_subjects;
                    if (data.user.profile) {
                        state.profile = {
                            ...state.profile,
                            ...data.user.profile,
                            preferences: {
                                ...state.profile.preferences,
                                ...(data.user.profile.preferences || {})
                            }
                        };
                    }
                }
            }
        } catch {
            // Continue with local cached profile
        }
    }

    // Track open collapsible section IDs cleanly across re-renders (calm defaults)
    const openSections = new Set([
        'prof-sec-identity',
        ...(state.profile.avatar_data_url ? [] : ['prof-sec-photo']),
        ...(isPortalUser ? ['prof-sec-password'] : ['prof-sec-pin']),
        'prof-sec-theme',
        'prof-sec-assignments'
    ]);

    const TAB_SECTION_IDS = {
        details: ['prof-sec-photo', 'prof-sec-identity', 'prof-sec-contact'],
        security: isPortalUser ? ['prof-sec-password'] : ['prof-sec-pin', 'prof-sec-password'],
        preferences: isPortalUser ? ['prof-sec-theme', 'prof-sec-sync'] : ['prof-sec-theme', 'prof-sec-nav', 'prof-sec-sync'],
        access: ['prof-sec-assignments', 'prof-sec-capabilities']
    };

    function applyLocalPreferences(prefs) {
        const theme = prefs.theme || 'default';
        const validTheme = PROFILE_THEMES.find((t) => t.id === theme) || PROFILE_THEMES[0];
        document.documentElement.setAttribute('data-theme', validTheme.id);
        document.documentElement.setAttribute('data-bs-theme', validTheme.id === 'light' ? 'light' : 'dark');
        localStorage.setItem('lobey-theme', validTheme.id);
        const metaTheme = document.querySelector('meta[name="theme-color"]');
        if (metaTheme) metaTheme.setAttribute('content', validTheme.meta || '#0B0C0E');
        localStorage.setItem('lobey-sidebar-collapsed', prefs.sidebar_collapsed ? '1' : '0');
        localStorage.setItem(`lobey_landing_${tenant.id}`, prefs.default_landing || '/');
        localStorage.setItem('lobey-sync-toasts', prefs.sync_toasts === false ? '0' : '1');

        const sidebar = document.getElementById('os-sidebar');
        if (sidebar) sidebar.classList.toggle('collapsed', Boolean(prefs.sidebar_collapsed));
    }

    async function syncOperatorSession(updatedFields) {
        const nextOp = {
            ...operator,
            ...updatedFields,
            profile: state.profile
        };
        Object.assign(operator, nextOp);
        await db.meta.put({ key: `active_operator_${tenant.id}`, value: nextOp });
        if (cachedStaff) {
            await db.staff_terminals.put({
                ...cachedStaff,
                full_name: nextOp.full_name,
                email: nextOp.email,
                profile: state.profile
            });
        }
        onProfileUpdated?.(nextOp);
    }

    function computeCompleteness() {
        const checks = [
            { label: 'Name & email', done: Boolean(state.full_name && state.email) },
            { label: 'Profile photo', done: Boolean(state.profile.avatar_data_url) },
            { label: 'Role & phone', done: Boolean(state.profile.job_title && state.profile.phone) },
            { label: isPortalUser ? 'Theme setup' : 'Offline PIN', done: isPortalUser ? true : state.has_pin }
        ];
        const doneCount = checks.filter((c) => c.done).length;
        return { pct: Math.round((doneCount / checks.length) * 100), doneCount, total: checks.length, checks };
    }

    function initialsOf(name) {
        return String(name || 'U')
            .trim()
            .split(/\s+/)
            .slice(0, 2)
            .map((p) => p[0]?.toUpperCase() || '')
            .join('');
    }

    function draw() {
        const comp = computeCompleteness();
        const roleLabel = String(state.role || 'staff').replace(/_/g, ' ');
        const currentIds = TAB_SECTION_IDS[activeTab] || [];
        const allOpen = currentIds.length > 0 && currentIds.every((id) => openSections.has(id));

        container.innerHTML = `
            <div class="prof-shell">
                <!-- Quiet Page Header -->
                <div class="d-flex flex-wrap justify-content-between align-items-end gap-3 mb-4">
                    <div>
                        <p class="text-subtle-ink small mb-1">Account &amp; Terminal</p>
                        <h1 class="font-editorial display-6 text-white mb-0">Profile Setup</h1>
                    </div>
                    <div class="d-flex flex-wrap gap-2">
                        ${onBack ? `<button type="button" id="prof-back-btn" class="btn btn-ghost-minimal btn-sm"><i class="fa-solid fa-arrow-left me-1" aria-hidden="true"></i> Back</button>` : ''}
                        ${onLockTerminal ? `<button type="button" id="prof-lock-btn" class="btn btn-ghost-minimal btn-sm"><i class="fa-solid fa-lock me-1" aria-hidden="true"></i> Switch PIN</button>` : ''}
                    </div>
                </div>

                <!-- Calm, Uncluttered Identity Card with Expandable Setup Checklist -->
                <div class="prof-identity-card mb-4">
                    <div class="d-flex flex-wrap align-items-center justify-content-between gap-3">
                        <div class="d-flex align-items-center gap-3 min-w-0">
                            <div class="lobey-operator-avatar flex-shrink-0 overflow-hidden" style="width:56px;height:56px;font-size:1.2rem;border:1px solid var(--lobey-border-strong);">
                                ${state.profile.avatar_data_url
                                    ? `<img src="${escapeHtml(state.profile.avatar_data_url)}" alt="${escapeHtml(state.full_name)}" style="width:100%;height:100%;object-fit:cover;" />`
                                    : escapeHtml(initialsOf(state.full_name))}
                            </div>
                            <div class="min-w-0">
                                <div class="d-flex flex-wrap align-items-center gap-2 mb-1">
                                    <h2 class="h5 fw-semibold text-white mb-0 text-truncate">${escapeHtml(state.full_name)}</h2>
                                    <span class="lobey-pill text-capitalize">${escapeHtml(roleLabel)}</span>
                                </div>
                                <div class="small text-muted-ink text-truncate">
                                    <span class="font-mono-subtle text-white">${escapeHtml(state.code)}</span>
                                    <span class="mx-1">\u00b7</span>
                                    <span>${escapeHtml(tenant.school_name)}</span>
                                </div>
                            </div>
                        </div>

                        <button type="button" id="prof-checklist-toggle" class="prof-progress-toggle" aria-expanded="${checklistOpen ? 'true' : 'false'}">
                            <span class="${comp.pct === 100 ? 'text-success' : 'text-white'} fw-semibold">${comp.pct}%</span>
                            <span>${comp.pct === 100 ? 'Setup complete' : `${comp.total - comp.doneCount} step${comp.total - comp.doneCount === 1 ? '' : 's'} left`}</span>
                            <span style="display:inline-flex;transition:transform 0.2s ease;transform:rotate(${checklistOpen ? '180deg' : '0deg'});">
                                ${renderIcon('chevron-down', { size: 13 })}
                            </span>
                        </button>
                    </div>

                    <div class="prof-checklist-drawer ${checklistOpen ? 'is-open' : ''}" id="prof-checklist-drawer">
                        <div class="prof-checklist-inner">
                            <div class="prof-checklist-grid">
                                ${comp.checks.map((c) => `
                                    <div class="d-flex align-items-center gap-2 small ${c.done ? 'text-success' : 'text-subtle-ink'}">
                                        <i class="fa-solid ${c.done ? 'fa-circle-check' : 'fa-circle'}" style="font-size:0.75rem;" aria-hidden="true"></i>
                                        <span>${escapeHtml(c.label)}</span>
                                    </div>
                                `).join('')}
                            </div>
                        </div>
                    </div>
                </div>

                <!-- Clean Scrollable Tabs + Expand/Collapse All Control -->
                <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-4">
                    <div class="lobey-subtabs" role="tablist">
                        <button type="button" role="tab" aria-selected="${activeTab === 'details'}" data-ptab="details" class="lobey-subtab prof-tab ${activeTab === 'details' ? 'active' : ''}">
                            Personal
                        </button>
                        <button type="button" role="tab" aria-selected="${activeTab === 'security'}" data-ptab="security" class="lobey-subtab prof-tab ${activeTab === 'security' ? 'active' : ''}">
                            Security
                        </button>
                        <button type="button" role="tab" aria-selected="${activeTab === 'preferences'}" data-ptab="preferences" class="lobey-subtab prof-tab ${activeTab === 'preferences' ? 'active' : ''}">
                            Preferences
                        </button>
                        <button type="button" role="tab" aria-selected="${activeTab === 'access'}" data-ptab="access" class="lobey-subtab prof-tab ${activeTab === 'access' ? 'active' : ''}">
                            Access
                        </button>
                    </div>

                    ${currentIds.length > 1 ? `
                        <button type="button" id="prof-toggle-all" class="btn btn-ghost-minimal btn-sm px-3" style="font-size:0.76rem;">
                            ${allOpen ? 'Collapse all' : 'Expand all'}
                        </button>
                    ` : ''}
                </div>

                <div id="prof-tab-body"></div>
            </div>
        `;

        container.querySelector('#prof-back-btn')?.addEventListener('click', () => onBack?.());
        container.querySelector('#prof-lock-btn')?.addEventListener('click', () => onLockTerminal?.());
        container.querySelector('#prof-checklist-toggle')?.addEventListener('click', () => {
            checklistOpen = !checklistOpen;
            draw();
        });
        container.querySelectorAll('.prof-tab').forEach((btn) => {
            btn.addEventListener('click', () => {
                activeTab = btn.dataset.ptab;
                draw();
            });
        });
        container.querySelector('#prof-toggle-all')?.addEventListener('click', () => {
            if (allOpen) {
                currentIds.forEach((id) => openSections.delete(id));
            } else {
                currentIds.forEach((id) => openSections.add(id));
            }
            draw();
        });

        const body = container.querySelector('#prof-tab-body');

        const bindSectionState = () => {
            bindCollapsibleSections(body, {
                onToggle: (id, isOpen) => {
                    if (isOpen) openSections.add(id);
                    else openSections.delete(id);
                    const toggleBtn = container.querySelector('#prof-toggle-all');
                    if (toggleBtn && currentIds.length > 1) {
                        const nowAllOpen = currentIds.every((sid) => openSections.has(sid));
                        toggleBtn.textContent = nowAllOpen ? 'Collapse all' : 'Expand all';
                    }
                }
            });
        };

        // ====================================================================
        // TAB 1: PERSONAL DETAILS & AVATAR (3 Clean Collapsible Sections)
        // ====================================================================
        if (activeTab === 'details') {
            const contactSummary = [state.profile.job_title, state.profile.department, state.profile.phone]
                .filter(Boolean)
                .join(' \u00b7 ') || 'Add job title, phone number, department or short bio';

            body.innerHTML = `
                ${!navigator.onLine ? `
                    <div class="lobey-banner lobey-banner--warning mb-3">
                        <div class="small">You are currently offline. Connect to save profile changes across school terminals.</div>
                    </div>
                ` : ''}

                <form id="prof-details-form">
                    <div class="lobey-collapsible-stack">
                        ${renderCollapsibleSection({
                            id: 'prof-sec-photo',
                            title: 'Profile Photo',
                            subtitle: state.profile.avatar_data_url ? 'Custom photo uploaded \u00b7 Drag or click to replace' : 'Drag & drop a square avatar photo',
                            icon: 'image',
                            badgeHtml: state.profile.avatar_data_url
                                ? `<span class="lobey-pill text-success">Uploaded</span>`
                                : `<span class="lobey-pill text-subtle-ink">Optional</span>`,
                            open: openSections.has('prof-sec-photo'),
                            bodyHtml: `
                                <div class="lobey-dropzone" id="prof-avatar-dropzone" tabindex="0" role="button" aria-label="Drag and drop or click to upload profile photo">
                                    <input type="file" id="prof-avatar-input" accept="image/png,image/jpeg,image/webp" class="d-none" />
                                    <div class="lobey-dropzone-thumb is-circle">
                                        ${state.profile.avatar_data_url
                                            ? `<img src="${escapeHtml(state.profile.avatar_data_url)}" alt="Avatar" style="object-fit:cover;" />`
                                            : `<span class="fw-semibold text-white" style="font-size:0.95rem;">${escapeHtml(initialsOf(state.full_name))}</span>`}
                                    </div>
                                    <div class="flex-grow-1 min-w-0">
                                        <div class="small fw-medium text-white">
                                            ${state.profile.avatar_data_url ? 'Profile photo uploaded' : 'Drag &amp; drop profile photo'}
                                        </div>
                                        <div class="text-subtle-ink" style="font-size:0.74rem;">
                                            PNG, JPG, WebP \u00b7 Click or drop to auto-crop square (max 8 MB)
                                        </div>
                                    </div>
                                    ${state.profile.avatar_data_url ? `
                                        <button type="button" id="prof-remove-avatar" data-dropzone-clear class="btn btn-ghost-minimal btn-sm py-1 px-2" title="Remove photo" aria-label="Remove profile photo">
                                            <i class="fa-solid fa-xmark" aria-hidden="true"></i>
                                        </button>
                                    ` : ''}
                                </div>
                            `
                        })}

                        ${renderCollapsibleSection({
                            id: 'prof-sec-identity',
                            title: 'Basic Identity',
                            subtitle: `${state.full_name || 'Your name'} \u00b7 ${state.email || 'No email'}`,
                            icon: 'user',
                            open: openSections.has('prof-sec-identity'),
                            bodyHtml: `
                                <div class="row g-3">
                                    <div class="col-md-6">
                                        <label class="lobey-label">Full Name</label>
                                        <input name="full_name" required value="${escapeHtml(state.full_name)}" class="form-control lobey-input" />
                                    </div>
                                    <div class="col-md-6">
                                        <label class="lobey-label">Email Address</label>
                                        <input type="email" name="email" required value="${escapeHtml(state.email)}" class="form-control lobey-input" />
                                    </div>
                                    <div class="col-md-6">
                                        <label class="lobey-label">Assigned ID Code (Read-only)</label>
                                        <input disabled value="${escapeHtml(state.code)}" class="form-control lobey-input font-mono-subtle opacity-75" />
                                    </div>
                                </div>
                            `
                        })}

                        ${renderCollapsibleSection({
                            id: 'prof-sec-contact',
                            title: 'Role, Contact & Bio',
                            subtitle: contactSummary,
                            icon: 'id-badge',
                            open: openSections.has('prof-sec-contact'),
                            bodyHtml: `
                                <div class="row g-3">
                                    <div class="col-md-6">
                                        <label class="lobey-label">Job Title / Designation</label>
                                        <input name="job_title" value="${escapeHtml(state.profile.job_title)}" placeholder="${isPortalUser ? 'e.g. Parent / Guardian' : 'e.g. Senior Mathematics Teacher'}" class="form-control lobey-input" />
                                    </div>
                                    <div class="col-md-6">
                                        <label class="lobey-label">Phone Number</label>
                                        <input name="phone" value="${escapeHtml(state.profile.phone)}" placeholder="+234 800 000 0000" class="form-control lobey-input" />
                                    </div>
                                    <div class="col-md-6">
                                        <label class="lobey-label">Department / House</label>
                                        <input name="department" value="${escapeHtml(state.profile.department)}" placeholder="e.g. Sciences & STEM" class="form-control lobey-input" />
                                    </div>
                                    <div class="col-12">
                                        <label class="lobey-label">Short Bio / Notes</label>
                                        <textarea name="bio" rows="3" class="form-control lobey-input" placeholder="Brief introduction, office hours, or subject focus...">${escapeHtml(state.profile.bio)}</textarea>
                                    </div>
                                </div>
                            `
                        })}
                    </div>

                    <div class="prof-action-bar">
                        <span class="small text-subtle-ink">Changes apply across all school terminals you sign into.</span>
                        <button type="submit" id="prof-save-details" class="btn btn-primary-minimal px-4 py-2" ${!navigator.onLine ? 'disabled' : ''}>
                            Save Profile Details
                        </button>
                    </div>
                </form>
            `;

            bindSectionState();

            bindFileDropzone(body.querySelector('#prof-avatar-dropzone'), {
                inputEl: body.querySelector('#prof-avatar-input'),
                acceptMimePrefix: 'image/',
                maxBytes: 8 * 1024 * 1024,
                invalidTypeMessage: 'Please drop a valid image file (PNG, JPG, or WebP).',
                onError: (msg) => toast.error('Avatar error', msg),
                onFile: async (file) => {
                    try {
                        state.profile.avatar_data_url = await compressSquareAvatar(file);
                        draw();
                        toast.info('Photo ready', 'Click "Save Profile Details" to persist your new avatar.');
                    } catch (err) {
                        toast.error('Avatar error', err.message);
                    }
                }
            });

            body.querySelector('#prof-remove-avatar')?.addEventListener('click', (e) => {
                e.stopPropagation();
                state.profile.avatar_data_url = '';
                draw();
            });

            body.querySelector('#prof-details-form')?.addEventListener('submit', async (e) => {
                e.preventDefault();
                const btn = body.querySelector('#prof-save-details');
                const fd = new FormData(e.target);
                const fullName = String(fd.get('full_name') || '').trim();
                const email = String(fd.get('email') || '').trim().toLowerCase();

                state.profile = {
                    ...state.profile,
                    job_title: String(fd.get('job_title') || '').trim(),
                    phone: String(fd.get('phone') || '').trim(),
                    department: String(fd.get('department') || '').trim(),
                    bio: String(fd.get('bio') || '').trim()
                };

                setButtonLoading(btn, true, 'Saving...');
                try {
                    const res = await fetch('/api/v1/profile/update', {
                        method: 'POST',
                        headers: authHeaders(tenant.id, operator),
                        body: JSON.stringify({
                            operator_id: operator.id,
                            full_name: fullName,
                            email,
                            profile: state.profile
                        })
                    });
                    const data = await res.json();
                    if (!res.ok) throw new Error(data.error || 'Could not save profile.');
                    state.full_name = data.user.full_name;
                    state.email = data.user.email;
                    state.profile = data.user.profile;
                    await syncOperatorSession({ full_name: state.full_name, email: state.email });
                    toast.success('Profile saved', 'Your personal details and avatar have been updated.');
                    draw();
                } catch (err) {
                    toast.error('Save failed', err.message);
                    setButtonLoading(btn, false);
                }
            });
            return;
        }

        // ====================================================================
        // TAB 2: SECURITY - OFFLINE PIN & ACCOUNT PASSWORD (Collapsible)
        // ====================================================================
        if (activeTab === 'security') {
            body.innerHTML = `
                ${!navigator.onLine ? `
                    <div class="lobey-banner lobey-banner--warning mb-3">
                        <div class="small">Connect to the internet to update your Offline PIN or online password.</div>
                    </div>
                ` : ''}

                <div class="lobey-collapsible-stack">
                    ${!isPortalUser ? renderCollapsibleSection({
                        id: 'prof-sec-pin',
                        title: 'Offline Terminal PIN',
                        subtitle: 'Quick 4-6 digit PIN for unlocking shared school devices offline',
                        icon: 'vault',
                        badgeHtml: `<span class="lobey-pill ${state.has_pin ? 'text-success' : 'text-warning'}">${state.has_pin ? 'Configured' : 'Not Set'}</span>`,
                        open: openSections.has('prof-sec-pin'),
                        bodyHtml: `
                            <form id="prof-pin-form">
                                <div class="mb-3">
                                    <label for="prof-pin-verify" class="lobey-label">Verify Identity (Current Password${state.has_pin ? ' or Current PIN' : ''})</label>
                                    <div class="input-group">
                                        <input id="prof-pin-verify" type="password" name="verify_secret" required class="form-control lobey-input" placeholder="${state.has_pin ? 'Current password or existing PIN' : 'Enter your current password'}" />
                                        <button class="btn btn-ghost-minimal px-3" type="button" data-toggle-secret="#prof-pin-verify" aria-label="Show secret"><i class="fa-regular fa-eye"></i></button>
                                    </div>
                                </div>
                                <div class="row g-3 mb-4">
                                    <div class="col-sm-6">
                                        <label class="lobey-label">New PIN (4-6 digits)</label>
                                        <input type="password" name="new_pin" inputmode="numeric" minlength="4" maxlength="6" required class="form-control lobey-input font-mono-subtle" placeholder="\u2022\u2022\u2022\u2022" />
                                    </div>
                                    <div class="col-sm-6">
                                        <label class="lobey-label">Confirm New PIN</label>
                                        <input type="password" name="confirm_pin" inputmode="numeric" minlength="4" maxlength="6" required class="form-control lobey-input font-mono-subtle" placeholder="\u2022\u2022\u2022\u2022" />
                                    </div>
                                </div>
                                <button type="submit" id="prof-save-pin-btn" class="btn btn-primary-minimal btn-sm px-4 py-2" ${!navigator.onLine ? 'disabled' : ''}>
                                    Update Offline PIN
                                </button>
                            </form>
                        `
                    }) : ''}

                    ${renderCollapsibleSection({
                        id: 'prof-sec-password',
                        title: 'Online Account Password',
                        subtitle: `Protects sign-in on ${tenant.subdomain}.lobey.app/login`,
                        icon: 'lock',
                        open: openSections.has('prof-sec-password'),
                        bodyHtml: `
                            <form id="prof-pw-form">
                                <div class="mb-3">
                                    <label for="prof-pw-current" class="lobey-label">Current Password</label>
                                    <div class="input-group">
                                        <input id="prof-pw-current" type="password" name="current_password" required class="form-control lobey-input" />
                                        <button class="btn btn-ghost-minimal px-3" type="button" data-toggle-secret="#prof-pw-current" aria-label="Show password"><i class="fa-regular fa-eye"></i></button>
                                    </div>
                                </div>
                                <div class="row g-3 mb-4">
                                    <div class="col-sm-6">
                                        <label for="prof-pw-new" class="lobey-label">New Password (min 6 chars)</label>
                                        <div class="input-group">
                                            <input id="prof-pw-new" type="password" name="new_password" minlength="6" required class="form-control lobey-input" />
                                            <button class="btn btn-ghost-minimal px-3" type="button" data-toggle-secret="#prof-pw-new" aria-label="Show password"><i class="fa-regular fa-eye"></i></button>
                                        </div>
                                    </div>
                                    <div class="col-sm-6">
                                        <label class="lobey-label">Confirm New Password</label>
                                        <input type="password" name="confirm_password" minlength="6" required class="form-control lobey-input" />
                                    </div>
                                </div>
                                <button type="submit" id="prof-save-pw-btn" class="btn btn-primary-minimal btn-sm px-4 py-2" ${!navigator.onLine ? 'disabled' : ''}>
                                    Change Online Password
                                </button>
                            </form>
                        `
                    })}
                </div>
            `;

            bindSectionState();
            bindPasswordToggles(body);

            body.querySelector('#prof-pin-form')?.addEventListener('submit', async (e) => {
                e.preventDefault();
                const fd = new FormData(e.target);
                const verifySecret = String(fd.get('verify_secret') || '');
                const newPin = String(fd.get('new_pin') || '').replace(/\D/g, '');
                const confirmPin = String(fd.get('confirm_pin') || '').replace(/\D/g, '');

                if (newPin.length < 4 || newPin.length > 6) return toast.warning('Invalid PIN', 'PIN must be 4 to 6 digits.');
                if (newPin !== confirmPin) return toast.warning('PIN mismatch', 'New PIN and confirmation do not match.');

                const btn = body.querySelector('#prof-save-pin-btn');
                setButtonLoading(btn, true, 'Updating PIN...');
                try {
                    const isLikelyPin = /^\d{4,6}$/.test(verifySecret.trim());
                    const res = await fetch('/api/v1/profile/security', {
                        method: 'POST',
                        headers: authHeaders(tenant.id, operator),
                        body: JSON.stringify({
                            operator_id: operator.id,
                            action: 'pin',
                            current_password: verifySecret,
                            current_pin: isLikelyPin ? verifySecret.trim() : '',
                            new_pin: newPin
                        })
                    });
                    const data = await res.json();
                    if (!res.ok) throw new Error(data.error || 'Could not update Offline PIN.');
                    state.has_pin = true;
                    const bootRes = await fetch('/api/v1/bootstrap');
                    if (bootRes.ok) {
                        const boot = await bootRes.json();
                        await cacheTenantBootstrap(boot.tenant, boot.server_time_ms);
                    }
                    toast.success('Offline PIN updated', 'You can now unlock shared terminals offline with your new PIN.');
                    e.target.reset();
                    draw();
                } catch (err) {
                    toast.error('PIN update failed', err.message);
                    setButtonLoading(btn, false);
                }
            });

            body.querySelector('#prof-pw-form')?.addEventListener('submit', async (e) => {
                e.preventDefault();
                const fd = new FormData(e.target);
                const currentPassword = String(fd.get('current_password') || '');
                const newPassword = String(fd.get('new_password') || '');
                const confirmPassword = String(fd.get('confirm_password') || '');

                if (newPassword.length < 6) return toast.warning('Password too short', 'Use at least 6 characters.');
                if (newPassword !== confirmPassword) return toast.warning('Password mismatch', 'New password and confirmation do not match.');

                const btn = body.querySelector('#prof-save-pw-btn');
                setButtonLoading(btn, true, 'Updating...');
                try {
                    const res = await fetch('/api/v1/profile/security', {
                        method: 'POST',
                        headers: authHeaders(tenant.id, operator),
                        body: JSON.stringify({
                            operator_id: operator.id,
                            action: 'password',
                            current_password: currentPassword,
                            new_password: newPassword
                        })
                    });
                    const data = await res.json();
                    if (!res.ok) throw new Error(data.error || 'Could not update password.');
                    toast.success('Password updated', 'Your online login password has been changed.');
                    e.target.reset();
                } catch (err) {
                    toast.error('Password update failed', err.message);
                } finally {
                    setButtonLoading(btn, false);
                }
            });
            return;
        }

        // ====================================================================
        // TAB 3: WORKSPACE & INTERFACE PREFERENCES (Collapsible)
        // ====================================================================
        if (activeTab === 'preferences') {
            const prefs = state.profile.preferences || {};
            const activeTheme = PROFILE_THEMES.find((t) => t.id === (prefs.theme || 'default')) || PROFILE_THEMES[0];
            const activeLanding = LANDING_OPTIONS.find((o) => o.href === (prefs.default_landing || '/')) || LANDING_OPTIONS[0];

            body.innerHTML = `
                <div class="lobey-collapsible-stack">
                    ${renderCollapsibleSection({
                        id: 'prof-sec-theme',
                        title: 'Appearance Theme',
                        subtitle: `${activeTheme.label} \u2014 ${activeTheme.desc}`,
                        icon: 'palette',
                        badgeHtml: `<span class="lobey-pill text-white">${escapeHtml(activeTheme.label)}</span>`,
                        open: openSections.has('prof-sec-theme'),
                        bodyHtml: `
                            <div class="row g-2">
                                ${PROFILE_THEMES.map((t) => {
                                    const active = activeTheme.id === t.id;
                                    return `
                                        <div class="col-6 col-sm-4">
                                            <button type="button" class="lobey-option-card py-2 px-3 prof-theme-btn ${active ? 'selected' : ''}" data-theme-id="${t.id}">
                                                <div class="d-flex align-items-center gap-2 mb-1">
                                                    <span style="width:15px;height:15px;border-radius:50%;background:${t.swatch};border:1.5px solid rgba(255,255,255,0.35);flex-shrink:0;"></span>
                                                    <span class="small fw-semibold text-white">${escapeHtml(t.label)}</span>
                                                </div>
                                                <div class="text-subtle-ink" style="font-size:0.7rem;">${escapeHtml(t.desc)}</div>
                                            </button>
                                        </div>
                                    `;
                                }).join('')}
                            </div>
                        `
                    })}

                    ${!isPortalUser ? (() => {
                        const dockPrefs = getDockPreferences();
                        const layoutLabels = { both: 'Both (Sidebar + Dock)', dock: 'Dock Only', sidebar: 'Sidebar Only' };
                        return renderCollapsibleSection({
                            id: 'prof-sec-nav',
                            title: 'Navigation, Dock & Startup',
                            subtitle: `${layoutLabels[dockPrefs.navLayout] || 'Both'} \u00b7 Starts on ${activeLanding.label}`,
                            icon: 'compass',
                            badgeHtml: `<span class="lobey-pill text-white">${escapeHtml(dockPrefs.navLayout === 'dock' ? 'Dock Only' : dockPrefs.navLayout === 'sidebar' ? 'Sidebar Only' : 'Both')}</span>`,
                            open: openSections.has('prof-sec-nav'),
                            bodyHtml: `
                                <div class="mb-3">
                                    <label class="lobey-label">Workspace Navigation Mode (Desktop)</label>
                                    <div class="row g-2 mb-2">
                                        ${[
                                            { id: 'both', label: 'Both', desc: 'Sidebar + Floating Dock', icon: 'layers' },
                                            { id: 'dock', label: 'Dock Only', desc: 'Full-width canvas + Dock', icon: 'dock' },
                                            { id: 'sidebar', label: 'Sidebar Only', desc: 'Left rail, hide dock', icon: 'panel-right' }
                                        ].map((opt) => `
                                            <div class="col-sm-4">
                                                <button type="button" class="lobey-option-card py-2 px-3 w-100 text-start prof-nav-layout-btn ${dockPrefs.navLayout === opt.id ? 'selected' : ''}" data-nav-layout="${opt.id}">
                                                    <div class="d-flex align-items-center gap-2 mb-1">
                                                        ${renderIcon(opt.icon, { size: 14 })}
                                                        <span class="small fw-semibold text-white">${escapeHtml(opt.label)}</span>
                                                    </div>
                                                    <div class="text-subtle-ink" style="font-size:0.7rem;">${escapeHtml(opt.desc)}</div>
                                                </button>
                                            </div>
                                        `).join('')}
                                    </div>
                                    <button type="button" id="prof-open-dock-cust-btn" class="btn btn-ghost-minimal btn-sm px-3 d-inline-flex align-items-center gap-2">
                                        ${renderIcon('sliders', { size: 14 })}
                                        <span>Customize Dock Apps, Size &amp; System Tray</span>
                                    </button>
                                </div>

                                <div class="mb-3">
                                    <label class="lobey-label">Preferred Starting App</label>
                                    <select id="prof-pref-landing" class="form-select lobey-input" style="max-width: 380px;">
                                        ${LANDING_OPTIONS.map((opt) => `
                                            <option value="${opt.href}" ${(prefs.default_landing || '/') === opt.href ? 'selected' : ''}>${escapeHtml(opt.label)}</option>
                                        `).join('')}
                                    </select>
                                </div>
                                <label class="wb-toggle-row mb-0">
                                    <span class="small text-white">Collapse left sidebar by default on desktop</span>
                                    <span class="form-check form-switch mb-0">
                                        <input class="form-check-input" type="checkbox" id="prof-pref-sidebar" ${prefs.sidebar_collapsed ? 'checked' : ''} />
                                    </span>
                                </label>
                            `
                        });
                    })() : ''}

                    ${renderCollapsibleSection({
                        id: 'prof-sec-sync',
                        title: 'Notifications & Offline Sync',
                        subtitle: prefs.sync_toasts !== false ? 'Background sync summary toasts enabled' : 'Background sync summary toasts muted',
                        icon: 'bell',
                        badgeHtml: `<span class="lobey-pill ${prefs.sync_toasts !== false ? 'text-success' : 'text-subtle-ink'}">${prefs.sync_toasts !== false ? 'On' : 'Muted'}</span>`,
                        open: openSections.has('prof-sec-sync'),
                        bodyHtml: `
                            <label class="wb-toggle-row mb-0">
                                <span class="small text-white">Show background offline sync summary toasts</span>
                                <span class="form-check form-switch mb-0">
                                    <input class="form-check-input" type="checkbox" id="prof-pref-toasts" ${prefs.sync_toasts !== false ? 'checked' : ''} />
                                </span>
                            </label>
                        `
                    })}
                </div>

                <div class="prof-action-bar">
                    <span class="small text-subtle-ink">Themes preview immediately and sync across your sessions.</span>
                    <button type="button" id="prof-save-prefs" class="btn btn-primary-minimal px-4 py-2">
                        Save Preferences
                    </button>
                </div>
            `;

            bindSectionState();

            body.querySelectorAll('.prof-theme-btn').forEach((btn) => {
                btn.addEventListener('click', () => {
                    state.profile.preferences = { ...state.profile.preferences, theme: btn.dataset.themeId };
                    applyLocalPreferences(state.profile.preferences);
                    draw();
                });
            });

            body.querySelectorAll('.prof-nav-layout-btn').forEach((btn) => {
                btn.addEventListener('click', () => {
                    saveDockPreferences({ navLayout: btn.dataset.navLayout });
                    draw();
                });
            });

            body.querySelector('#prof-open-dock-cust-btn')?.addEventListener('click', () => {
                const roster = buildInstalledAppRoster(tenant, operator);
                openDockCustomizer({ schoolApps: roster.schoolApps, systemApps: roster.systemApps });
            });

            body.querySelector('#prof-save-prefs')?.addEventListener('click', async (e) => {
                const btn = e.currentTarget;
                state.profile.preferences = {
                    ...state.profile.preferences,
                    sidebar_collapsed: body.querySelector('#prof-pref-sidebar')?.checked ?? state.profile.preferences.sidebar_collapsed ?? false,
                    default_landing: body.querySelector('#prof-pref-landing')?.value || state.profile.preferences.default_landing || '/',
                    sync_toasts: body.querySelector('#prof-pref-toasts')?.checked ?? state.profile.preferences.sync_toasts ?? true
                };
                applyLocalPreferences(state.profile.preferences);
                await syncOperatorSession({});

                if (!navigator.onLine) {
                    toast.success('Preferences saved locally', 'Will remain active on this device while offline.');
                    draw();
                    return;
                }

                setButtonLoading(btn, true, 'Syncing...');
                try {
                    const res = await fetch('/api/v1/profile/update', {
                        method: 'POST',
                        headers: authHeaders(tenant.id, operator),
                        body: JSON.stringify({
                            operator_id: operator.id,
                            full_name: state.full_name,
                            email: state.email,
                            profile: state.profile
                        })
                    });
                    if (!res.ok) throw new Error('Saved locally, but server sync returned an error.');
                    toast.success('Preferences saved', 'Synced across your Lobey OS sessions.');
                    draw();
                } catch (err) {
                    toast.warning('Saved locally', err.message);
                    setButtonLoading(btn, false);
                }
            });
            return;
        }

        // ====================================================================
        // TAB 4: MY RBAC ACCESS & ACADEMIC ASSIGNMENTS (Collapsible)
        // ====================================================================
        const grantedCount = RBAC_CAPABILITIES.filter((cap) => hasCapability(operator, cap.key)).length;
        const armsList = state.assigned_class_arms || [];
        const subsList = state.assigned_subjects || [];
        const isExecRole = ['school_owner', 'principal'].includes(state.role);

        body.innerHTML = `
            <div class="lobey-collapsible-stack">
                ${renderCollapsibleSection({
                    id: 'prof-sec-assignments',
                    title: 'Academic Assignments',
                    subtitle: isExecRole
                        ? 'Full access to all school class arms and subjects'
                        : `${armsList.length} class arm(s) \u00b7 ${subsList.length} subject(s) assigned`,
                    icon: 'academics',
                    open: openSections.has('prof-sec-assignments'),
                    bodyHtml: `
                        <div class="row g-4">
                            <div class="col-md-6">
                                <div class="lobey-label mb-2">Assigned Class Arms</div>
                                <div class="d-flex flex-wrap gap-1">
                                    ${armsList.length > 0
                                        ? armsList.map((id) => `<span class="lobey-pill text-white">${escapeHtml(armMap.get(id) || id)}</span>`).join('')
                                        : `<span class="small text-subtle-ink">${isExecRole ? 'All school class arms' : 'No specific class arms assigned'}</span>`}
                                </div>
                            </div>
                            <div class="col-md-6">
                                <div class="lobey-label mb-2">Assigned Subjects</div>
                                <div class="d-flex flex-wrap gap-1">
                                    ${subsList.length > 0
                                        ? subsList.map((id) => `<span class="lobey-pill text-white">${escapeHtml(subMap.get(id) || id)}</span>`).join('')
                                        : `<span class="small text-subtle-ink">${isExecRole ? 'All curriculum subjects' : 'No specific subjects assigned'}</span>`}
                                </div>
                            </div>
                        </div>
                    `
                })}

                ${renderCollapsibleSection({
                    id: 'prof-sec-capabilities',
                    title: 'Granted Capabilities',
                    subtitle: 'Managed by your School Owner or Principal in Staff & RBAC',
                    icon: 'shield-check',
                    badgeHtml: `<span class="lobey-pill text-white">${grantedCount} / ${RBAC_CAPABILITIES.length}</span>`,
                    open: openSections.has('prof-sec-capabilities'),
                    bodyHtml: `
                        <div class="row g-2">
                            ${RBAC_CAPABILITIES.map((cap) => {
                                const allowed = hasCapability(operator, cap.key);
                                return `
                                    <div class="col-sm-6">
                                        <div class="prof-cap-row">
                                            <span class="small ${allowed ? 'text-white' : 'text-subtle-ink'}">${escapeHtml(cap.label)}</span>
                                            <i class="fa-solid ${allowed ? 'fa-circle-check text-success' : 'fa-circle-minus text-subtle-ink'}" aria-hidden="true"></i>
                                        </div>
                                    </div>
                                `;
                            }).join('')}
                        </div>
                    `
                })}
            </div>
        `;

        bindSectionState();
    }

    draw();
}
