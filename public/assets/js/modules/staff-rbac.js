import { db, cacheTenantBootstrap } from '../db.js';
import { escapeHtml, renderEmptyState, setButtonLoading, renderCollapsibleSection, bindCollapsibleSections } from '../ui/components.js';
import { toast, confirmDialog } from '../ui/notifications.js';
import { renderIcon } from '../ui/icons.js';
import { openMenu } from '../ui/overlays.js';
import { renderPresenceDot, renderPresenceBadge, formatHeartbeatAgo } from '../ui/presence.js';
import {
    PAGE_GROUPS,
    SCOPE_OPTIONS,
    ACTION_FLAGS,
    canAccessPage
} from '../ui/permissions.js';

export const RBAC_CAPABILITIES = [
    { key: 'can_admit_students', label: 'Admit & Edit Students' },
    { key: 'can_edit_locked_grades', label: 'Edit Locked Grades' },
    { key: 'can_post_fee_invoices', label: 'Post Fee Invoices' },
    { key: 'can_issue_receipts', label: 'Issue Fee Receipts' },
    { key: 'can_configure_marketplace', label: 'Configure App Store' },
    { key: 'can_manage_billing', label: 'Manage Plan & Branding' },
    { key: 'can_manage_staff', label: 'Manage Staff & RBAC' },
    { key: 'can_manage_cbt', label: 'Manage CBT Exams' },
    { key: 'can_import_export_data', label: 'Bulk CSV Import & Export' }
];

const ROLE_DEFAULTS = {
    school_owner: Object.fromEntries(RBAC_CAPABILITIES.map((c) => [c.key, true])),
    principal: Object.fromEntries(RBAC_CAPABILITIES.map((c) => [c.key, c.key !== 'can_manage_billing'])),
    bursar: {
        can_admit_students: false, can_edit_locked_grades: false, can_post_fee_invoices: true,
        can_issue_receipts: true, can_configure_marketplace: false, can_manage_billing: false,
        can_manage_staff: false, can_manage_cbt: false, can_import_export_data: true
    },
    teacher: {
        can_admit_students: false, can_edit_locked_grades: false, can_post_fee_invoices: false,
        can_issue_receipts: false, can_configure_marketplace: false, can_manage_billing: false,
        can_manage_staff: false, can_manage_cbt: true, can_import_export_data: false
    },
    student: Object.fromEntries(RBAC_CAPABILITIES.map((c) => [c.key, false])),
    parent: Object.fromEntries(RBAC_CAPABILITIES.map((c) => [c.key, false]))
};

/**
 * Reusable frontend RBAC check used by App Launcher and module UIs.
 * Bridges legacy capability flags with the new Two-Tier permissions_matrix.
 */
export function hasCapability(operator, capability) {
    if (!operator) return false;
    if (operator.role === 'school_owner' || operator.role === 'platform_superadmin') return true;

    // Check Two-Tier matrix first when present
    if (operator.permissions_matrix?.pages) {
        const capToPage = {
            can_admit_students: 'academics.students',
            can_post_fee_invoices: 'bursary.ledger',
            can_issue_receipts: 'bursary.receipts',
            can_configure_marketplace: 'marketplace.store',
            can_manage_billing: 'settings.billing',
            can_manage_staff: 'settings.roles'
        };
        if (capability === 'can_edit_locked_grades') {
            return Boolean(operator.permissions_matrix.data_rules?.actions?.can_edit_locked_terms);
        }
        if (capability === 'can_import_export_data') {
            return Boolean(operator.permissions_matrix.data_rules?.actions?.can_export_print);
        }
        if (capToPage[capability]) {
            return Boolean(operator.permissions_matrix.pages[capToPage[capability]]);
        }
    }

    const perms = operator.permissions || operator.resolved_permissions || {};
    if (capability in perms) return Boolean(perms[capability]);
    return Boolean(ROLE_DEFAULTS[operator.role]?.[capability]);
}

function authHeaders(tenantId, operator) {
    const token = localStorage.getItem(`lobey_jwt_${tenantId}`) || '';
    const supportToken = sessionStorage.getItem('lobey_support_token') || '';
    return {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(operator?.id ? { 'X-Lobey-Operator': operator.id } : {}),
        ...(supportToken ? { 'X-Lobey-Support-Token': supportToken } : {})
    };
}

function emptyMatrix() {
    const pages = {};
    PAGE_GROUPS.forEach((g) => g.items.forEach((i) => { pages[i.key] = false; }));
    return {
        pages,
        data_rules: {
            scope: 'assigned_classes_only',
            actions: {
                can_create: true,
                can_edit: true,
                can_edit_locked_terms: false,
                can_delete: false,
                can_export_print: false,
                mask_financial_figures: true
            }
        }
    };
}

/**
 * User Configuration Suite — Parents, Student Portals, Teachers & Staff, and Custom Roles Studio (/users & /staff)
 */
export async function renderStaffRbacModule(container, { tenant, operator, initialTab = 'parents' }) {
    if (!canAccessPage(operator, 'settings.roles') && !hasCapability(operator, 'can_manage_staff')) {
        container.innerHTML = renderEmptyState({
            icon: 'fa-solid fa-shield-halved',
            title: 'Administrator permission required',
            description: 'Only school owners or roles granted "Staff Accounts & Custom Roles Manager" access can configure users and permissions.'
        });
        return;
    }

    if (!navigator.onLine) {
        container.innerHTML = renderEmptyState({
            icon: 'fa-solid fa-wifi',
            title: 'Internet connection required',
            description: 'Configuring parent/student accounts, custom roles, academic scopes, and staff PINs requires an online connection to sync across terminals.'
        });
        return;
    }

    const [rawArms, rawSubjects, rawStudents] = await Promise.all([
        db.class_arms.where('tenant_id').equals(tenant.id).toArray(),
        db.subjects.where('tenant_id').equals(tenant.id).toArray(),
        db.students.where('tenant_id').equals(tenant.id).toArray()
    ]);
    const classArms = rawArms.filter((a) => !a.is_deleted).sort((a, b) => `${a.level_name} ${a.arm_label}`.localeCompare(`${b.level_name} ${b.arm_label}`));
    const armMap = new Map(classArms.map((a) => [a.id, `${a.level_name} ${a.arm_label}`]));
    const subjects = rawSubjects.filter((s) => !s.is_deleted).sort((a, b) => a.name.localeCompare(b.name));
    const students = rawStudents
        .filter((s) => !s.is_deleted)
        .sort((a, b) => `${a.first_name} ${a.last_name}`.localeCompare(`${b.first_name} ${b.last_name}`));

    let users = [];
    let roles = [];
    let selectedRoleId = '';
    let selectedStaffId = '';
    let selectedParentId = '';
    let selectedStudentUserId = '';
    let searchQuery = '';
    let createRolePreset = 'parent';
    const validTabs = ['parents', 'students', 'staff', 'roles', 'create'];
    let activeTab = validTabs.includes(initialTab) ? initialTab : 'parents';
    let creatingNewRole = false;

    const getInstalledMod = (slug) => (tenant.modules || []).find((m) => (typeof m === 'string' ? m === slug : m.module_slug === slug));

    async function loadData() {
        const res = await fetch('/api/v1/staff/list', { headers: authHeaders(tenant.id, operator) });
        if (!res.ok) throw new Error('Could not fetch school user directory.');
        const data = await res.json();
        users = data.users || [];
        roles = data.roles || [];

        const staffUsers = users.filter((u) => !['parent', 'student'].includes(u.role));
        const parentUsers = users.filter((u) => u.role === 'parent');
        const studentUsers = users.filter((u) => u.role === 'student');

        if (!selectedRoleId || !roles.some((r) => r.id === selectedRoleId)) {
            selectedRoleId = roles[0]?.id || '';
        }
        if (!selectedStaffId || !staffUsers.some((u) => u.id === selectedStaffId)) {
            selectedStaffId = staffUsers.find((u) => u.role !== 'school_owner')?.id || staffUsers[0]?.id || '';
        }
        if (!selectedParentId || !parentUsers.some((u) => u.id === selectedParentId)) {
            selectedParentId = parentUsers[0]?.id || '';
        }
        if (!selectedStudentUserId || !studentUsers.some((u) => u.id === selectedStudentUserId)) {
            selectedStudentUserId = studentUsers[0]?.id || '';
        }
    }

    async function refreshBootstrapCache() {
        const bootRes = await fetch('/api/v1/bootstrap');
        if (bootRes.ok) {
            const boot = await bootRes.json();
            await cacheTenantBootstrap(boot.tenant, boot.server_time_ms);
            Object.assign(tenant, boot.tenant);
        }
    }

    try {
        await loadData();
    } catch (err) {
        container.innerHTML = renderEmptyState({
            icon: 'fa-solid fa-triangle-exclamation',
            title: 'Could not load User Configuration Suite',
            description: err.message
        });
        return;
    }

    function draw() {
        const staffUsers = users.filter((u) => !['parent', 'student'].includes(u.role));
        const parentUsers = users.filter((u) => u.role === 'parent');
        const studentUsers = users.filter((u) => u.role === 'student');

        const selectedRole = creatingNewRole
            ? { id: '', name: '', slug: '', description: '', is_system_default: false, permissions_matrix: emptyMatrix() }
            : (roles.find((r) => r.id === selectedRoleId) || roles[0] || null);
        const selectedStaff = staffUsers.find((u) => u.id === selectedStaffId) || staffUsers[0] || null;
        const selectedParent = parentUsers.find((u) => u.id === selectedParentId) || parentUsers[0] || null;
        const selectedStudentUser = studentUsers.find((u) => u.id === selectedStudentUserId) || studentUsers[0] || null;
        const isOwnerRow = selectedStaff?.role === 'school_owner';

        const onlineUsersCount = users.filter((u) => (u.presence_status || 'offline') !== 'offline').length;

        container.innerHTML = `
            <div class="d-flex flex-wrap justify-content-between align-items-end gap-3 mb-4">
                <div>
                    <p class="text-subtle-ink small mb-1">Unified Accounts, Family Portals &amp; Access Governance</p>
                    <h1 class="font-editorial display-6 text-white mb-0">User Configuration Suite</h1>
                </div>
                <div class="d-flex align-items-center gap-2 flex-wrap">
                    <span class="lobey-presence-pill ${onlineUsersCount > 0 ? 'is-online' : 'is-offline'}">
                        <span class="lobey-presence-dot ${onlineUsersCount > 0 ? 'is-online' : 'is-offline'}" aria-hidden="true"></span>
                        <span>${onlineUsersCount} online now</span>
                    </span>
                    <button type="button" id="rbac-tab-create" class="btn btn-primary-minimal btn-sm px-3 d-inline-flex align-items-center gap-1">
                        ${renderIcon('user-plus', { size: 14 })}<span>New Account</span>
                    </button>
                </div>
            </div>

            <!-- Unified Suite Tabs -->
            <div class="lobey-subtabs mb-4" role="tablist" aria-label="User configuration sections">
                <button type="button" class="lobey-subtab ${activeTab === 'parents' ? 'active' : ''}" data-suite-tab="parents">
                    <i class="fa-solid fa-people-roof me-1" aria-hidden="true"></i>Parents &amp; Guardians
                    <span class="tabular-nums opacity-75 ms-1">${parentUsers.length}</span>
                </button>
                <button type="button" class="lobey-subtab ${activeTab === 'students' ? 'active' : ''}" data-suite-tab="students">
                    <i class="fa-solid fa-user-graduate me-1" aria-hidden="true"></i>Student Portals
                    <span class="tabular-nums opacity-75 ms-1">${studentUsers.length}</span>
                </button>
                <button type="button" class="lobey-subtab ${activeTab === 'staff' ? 'active' : ''}" data-suite-tab="staff">
                    <i class="fa-solid fa-chalkboard-user me-1" aria-hidden="true"></i>Teachers &amp; Staff
                    <span class="tabular-nums opacity-75 ms-1">${staffUsers.length}</span>
                </button>
                <button type="button" class="lobey-subtab ${activeTab === 'roles' ? 'active' : ''}" data-suite-tab="roles">
                    <i class="fa-solid fa-shield-halved me-1" aria-hidden="true"></i>Custom Roles
                    <span class="tabular-nums opacity-75 ms-1">${roles.length}</span>
                </button>
            </div>

            ${activeTab === 'parents'
                ? renderParentsView(parentUsers, selectedParent)
                : activeTab === 'students'
                    ? renderStudentsPortalView(studentUsers, selectedStudentUser)
                    : activeTab === 'staff'
                        ? renderStaffView(staffUsers, selectedStaff, isOwnerRow)
                        : activeTab === 'roles'
                            ? renderRolesStudio(selectedRole)
                            : renderCreateForm()}
        `;

        container.querySelectorAll('[data-suite-tab]').forEach((btn) => {
            btn.addEventListener('click', () => {
                activeTab = btn.dataset.suiteTab;
                searchQuery = '';
                draw();
            });
        });

        container.querySelector('#rbac-tab-create')?.addEventListener('click', () => {
            createRolePreset = activeTab === 'parents' ? 'parent' : (activeTab === 'students' ? 'student' : 'teacher');
            activeTab = 'create';
            draw();
        });

        if (activeTab === 'parents') bindParentsEvents(selectedParent);
        else if (activeTab === 'students') bindStudentsPortalEvents(selectedStudentUser);
        else if (activeTab === 'staff') bindStaffEvents(selectedStaff);
        else if (activeTab === 'roles') bindRolesStudioEvents(selectedRole);
        else bindCreateFormEvents();
    }

    // ========================================================================
    // TAB 1: CUSTOM ROLES STUDIO (TWO-TIER PERMISSION MATRIX)
    // ========================================================================
    function renderRolesStudio(role) {
        const m = role?.permissions_matrix || emptyMatrix();
        const pages = m.pages || {};
        const scope = m.data_rules?.scope || 'all';
        const actions = m.data_rules?.actions || {};

        return `
            <div class="row g-4">
                <!-- Left Role List -->
                <div class="col-lg-4">
                    <div class="surface-card p-3">
                        <div class="d-flex justify-content-between align-items-center px-2 pb-2 mb-2" style="border-bottom:1px solid var(--border-subtle);">
                            <span class="small fw-semibold text-white">School Roles (${roles.length})</span>
                            <button type="button" id="new-custom-role-btn" class="btn btn-primary-minimal btn-sm py-0 px-2">
                                <i class="fa-solid fa-plus me-1" aria-hidden="true"></i>New Role
                            </button>
                        </div>
                        <div class="d-flex flex-column gap-1" style="max-height: 620px; overflow-y:auto;">
                            ${roles.map((r) => {
                                const assignedCnt = users.filter((u) => u.role_id === r.id).length;
                                const pageCnt = Object.values(r.permissions_matrix?.pages || {}).filter(Boolean).length;
                                return `
                                    <button type="button" class="lobey-option-card py-2 px-3 role-pick-btn ${!creatingNewRole && role?.id === r.id ? 'selected' : ''}" data-rid="${escapeHtml(r.id)}">
                                        <div class="d-flex justify-content-between align-items-center gap-2">
                                            <span class="small fw-semibold text-white text-truncate">${escapeHtml(r.name)}</span>
                                            <span class="lobey-pill" style="font-size:0.66rem;">${pageCnt}/13 pages</span>
                                        </div>
                                        <div class="d-flex justify-content-between align-items-center mt-1 text-subtle-ink" style="font-size:0.7rem;">
                                            <span class="font-mono-subtle">${escapeHtml(r.permissions_matrix?.data_rules?.scope || 'all')}</span>
                                            <span>${assignedCnt} staff</span>
                                        </div>
                                    </button>
                                `;
                            }).join('')}
                        </div>
                    </div>
                </div>

                <!-- Right Two-Tier Matrix Editor -->
                <div class="col-lg-8">
                    <form id="custom-role-form" class="surface-card p-4">
                        <div class="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-3">
                            <div>
                                <h2 class="h5 fw-semibold text-white mb-0">${creatingNewRole ? 'Create Custom School Role' : escapeHtml(role?.name || 'Edit Role')}</h2>
                                <div class="small text-subtle-ink">${role?.is_system_default ? 'System preset role — permissions fully customizable for your school.' : 'Custom institutional role.'}</div>
                            </div>
                            <div class="d-flex gap-2">
                                ${!creatingNewRole && role?.id ? `
                                    <button type="button" id="clone-role-btn" class="btn btn-ghost-minimal btn-sm px-2 py-1">Clone</button>
                                ` : ''}
                                ${!creatingNewRole && role?.id && !role.is_system_default ? `
                                    <button type="button" id="delete-role-btn" class="btn btn-danger-minimal btn-sm px-2 py-1">Delete</button>
                                ` : ''}
                            </div>
                        </div>

                        <div class="row g-2 mb-4">
                            <div class="col-md-5">
                                <label class="lobey-label">Role Title</label>
                                <input name="name" required value="${escapeHtml(role?.name || '')}" placeholder="e.g. Exam Officer, Form Teacher" class="form-control form-control-sm lobey-input" />
                            </div>
                            <div class="col-md-7">
                                <label class="lobey-label">Role Description</label>
                                <input name="description" value="${escapeHtml(role?.description || '')}" placeholder="Briefly describe responsibilities..." class="form-control form-control-sm lobey-input" />
                            </div>
                        </div>

                        <div class="lobey-collapsible-stack mb-4">
                            ${renderCollapsibleSection({
                                id: 'role-sec-pages',
                                title: 'Dimension A — App & Page Access',
                                subtitle: 'Controls which OS workspaces and internal modules appear for staff',
                                icon: 'layout-grid',
                                open: true,
                                bodyHtml: `
                                    <div class="d-flex justify-content-between align-items-center mb-3">
                                        <div class="small text-subtle-ink">Enforced offline in client Dexie and server session authorization.</div>
                                        <div class="d-flex gap-1">
                                            <button type="button" id="pages-all-btn" class="btn btn-ghost-minimal btn-sm py-0 px-2" style="font-size:0.72rem;">Select All</button>
                                            <button type="button" id="pages-none-btn" class="btn btn-ghost-minimal btn-sm py-0 px-2" style="font-size:0.72rem;">Clear All</button>
                                        </div>
                                    </div>
                                    <div class="row g-3">
                                        ${PAGE_GROUPS.map((grp) => `
                                            <div class="col-md-6">
                                                <div class="surface-inset p-3 h-100">
                                                    <div class="text-subtle-ink text-uppercase fw-semibold mb-2" style="font-size:0.68rem; letter-spacing:0.06em;">${escapeHtml(grp.group)}</div>
                                                    <div class="d-flex flex-column gap-2">
                                                        ${grp.items.map((item) => `
                                                            <div class="form-check form-switch mb-0">
                                                                <input class="form-check-input role-page-cb" type="checkbox" role="switch" id="pg-${escapeHtml(item.key.replace('.', '-'))}" value="${escapeHtml(item.key)}" ${pages[item.key] ? 'checked' : ''} />
                                                                <label class="form-check-label small text-white" for="pg-${escapeHtml(item.key.replace('.', '-'))}">
                                                                    ${escapeHtml(item.label)}
                                                                </label>
                                                            </div>
                                                        `).join('')}
                                                    </div>
                                                </div>
                                            </div>
                                        `).join('')}
                                    </div>
                                `
                            })}

                            ${renderCollapsibleSection({
                                id: 'role-sec-scope',
                                title: 'Dimension B — Record Data Scope',
                                subtitle: 'Filters IndexedDB queries and SyncProcessor commits by staff assignment',
                                icon: 'database',
                                open: true,
                                bodyHtml: `
                                    <div class="row g-2">
                                        ${SCOPE_OPTIONS.map((opt) => `
                                            <div class="col-md-6">
                                                <label class="surface-inset p-3 h-100 d-flex align-items-start gap-2" style="cursor:pointer;">
                                                    <input type="radio" name="data_scope" value="${escapeHtml(opt.value)}" class="form-check-input mt-1 flex-shrink-0" ${scope === opt.value ? 'checked' : ''} />
                                                    <div>
                                                        <div class="small fw-semibold text-white">${escapeHtml(opt.label)}</div>
                                                        <div class="text-subtle-ink" style="font-size:0.72rem;">${escapeHtml(opt.description)}</div>
                                                    </div>
                                                </label>
                                            </div>
                                        `).join('')}
                                    </div>
                                `
                            })}

                            ${renderCollapsibleSection({
                                id: 'role-sec-actions',
                                title: 'Action & Field-Level Controls',
                                subtitle: 'Sensitive operations: finance masking, grade edit overrides, RBAC admin',
                                icon: 'sliders',
                                open: false,
                                bodyHtml: `
                                    <div class="row g-2">
                                        ${ACTION_FLAGS.map((flag) => `
                                            <div class="col-md-6">
                                                <div class="surface-inset p-2 px-3 h-100">
                                                    <div class="form-check form-switch mb-0">
                                                        <input class="form-check-input role-action-cb" type="checkbox" role="switch" id="act-${escapeHtml(flag.key)}" value="${escapeHtml(flag.key)}" ${actions[flag.key] ? 'checked' : ''} />
                                                        <label class="form-check-label small text-white fw-medium" for="act-${escapeHtml(flag.key)}">${escapeHtml(flag.label)}</label>
                                                        <div class="text-subtle-ink" style="font-size:0.7rem;">${escapeHtml(flag.hint)}</div>
                                                    </div>
                                                </div>
                                            </div>
                                        `).join('')}
                                    </div>
                                `
                            })}
                        </div>

                        <div class="d-flex justify-content-end gap-2">
                            <button type="submit" id="save-role-btn" class="btn btn-primary-minimal btn-sm px-4 py-2">
                                <i class="fa-solid fa-check me-1" aria-hidden="true"></i>${creatingNewRole ? 'Create Custom Role' : 'Save Role Matrix'}
                            </button>
                        </div>
                    </form>
                </div>
            </div>
        `;
    }

    function bindRolesStudioEvents(role) {
        container.querySelectorAll('.role-pick-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                creatingNewRole = false;
                selectedRoleId = btn.dataset.rid;
                draw();
            });
        });

        container.querySelector('#new-custom-role-btn')?.addEventListener('click', () => {
            creatingNewRole = true;
            draw();
        });

        container.querySelector('#pages-all-btn')?.addEventListener('click', () => {
            container.querySelectorAll('.role-page-cb').forEach((c) => { c.checked = true; });
        });
        container.querySelector('#pages-none-btn')?.addEventListener('click', () => {
            container.querySelectorAll('.role-page-cb').forEach((c) => { c.checked = false; });
        });

        container.querySelector('#clone-role-btn')?.addEventListener('click', () => {
            creatingNewRole = true;
            const form = container.querySelector('#custom-role-form');
            const nameInput = form?.querySelector('[name="name"]');
            if (nameInput && role) nameInput.value = `${role.name} (Custom)`;
            toast.info('Cloned into editor', 'Adjust permissions and click Save to create the new role.');
        });

        container.querySelector('#delete-role-btn')?.addEventListener('click', async (e) => {
            if (!role?.id) return;
            const ok = await confirmDialog({
                title: `Delete Role "${role.name}"?`,
                message: 'Are you sure you want to delete this custom role? Assigned staff members will revert to their base role defaults.',
                confirmLabel: 'Delete Role',
                variant: 'danger'
            });
            if (!ok) return;

            const btn = e.currentTarget;
            setButtonLoading(btn, true, '...');
            try {
                const res = await fetch('/api/v1/roles/delete', {
                    method: 'POST',
                    headers: authHeaders(tenant.id, operator),
                    body: JSON.stringify({ role_id: role.id })
                });
                const data = await res.json();
                if (!res.ok) throw new Error(data.error || 'Could not delete role.');
                roles = data.roles || roles;
                selectedRoleId = roles[0]?.id || '';
                await refreshBootstrapCache();
                toast.success('Role removed', 'Assigned staff reverted to their base role defaults.');
                draw();
            } catch (err) {
                toast.error('Delete failed', err.message);
                setButtonLoading(btn, false);
            }
        });

        container.querySelector('#custom-role-form')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            const btn = container.querySelector('#save-role-btn');
            const fd = new FormData(e.target);

            const pages = {};
            container.querySelectorAll('.role-page-cb').forEach((c) => { pages[c.value] = c.checked; });
            const actions = {};
            container.querySelectorAll('.role-action-cb').forEach((c) => { actions[c.value] = c.checked; });
            const scope = String(fd.get('data_scope') || 'all');

            setButtonLoading(btn, true, 'Saving role...');
            try {
                const res = await fetch('/api/v1/roles/save', {
                    method: 'POST',
                    headers: authHeaders(tenant.id, operator),
                    body: JSON.stringify({
                        id: creatingNewRole ? '' : (role?.id || ''),
                        name: String(fd.get('name') || '').trim(),
                        description: String(fd.get('description') || '').trim(),
                        permissions_matrix: {
                            pages,
                            data_rules: { scope, actions }
                        }
                    })
                });
                const data = await res.json();
                if (!res.ok) throw new Error(data.error || 'Could not save role.');
                roles = data.roles || roles;
                creatingNewRole = false;
                selectedRoleId = data.role?.id || roles[0]?.id || '';
                await refreshBootstrapCache();
                toast.success('Role matrix saved', `${data.role?.name} synced to local offline terminals.`);
                draw();
            } catch (err) {
                toast.error('Save failed', err.message);
                setButtonLoading(btn, false);
            }
        });
        bindCollapsibleSections(container);
    }

    // ========================================================================
    // TAB 1: PARENTS & GUARDIANS CONFIGURATION
    // ========================================================================
    function renderParentsView(parentUsers, selected) {
        const q = searchQuery.trim().toLowerCase();
        const filtered = q
            ? parentUsers.filter((u) => `${u.full_name} ${u.email} ${u.phone || ''} ${u.staff_or_student_code || ''}`.toLowerCase().includes(q))
            : parentUsers;
        const linkedSet = new Set(selected?.linked_student_ids || []);
        const parentPortalInstalled = Boolean(getInstalledMod('parent_portal'));

        return `
            ${!parentPortalInstalled ? `
                <div class="surface-inset p-3 mb-4 d-flex flex-wrap justify-content-between align-items-center gap-2 border border-warning border-opacity-25">
                    <div class="small text-muted-ink">
                        <i class="fa-solid fa-circle-info text-warning me-2" aria-hidden="true"></i>
                        <strong class="text-white">Parent Portal app is not installed yet.</strong> You can still configure parent accounts &amp; link wards here, then install <em>Parent Portal</em> from the App Store to open family access.
                    </div>
                </div>
            ` : ''}

            <div class="row g-4">
                <div class="col-lg-4">
                    <div class="surface-card p-3">
                        <div class="d-flex justify-content-between align-items-center px-1 pb-2 mb-2" style="border-bottom:1px solid var(--border-subtle);">
                            <span class="small fw-semibold text-white">Parents &amp; Guardians (${parentUsers.length})</span>
                            <button type="button" id="quick-add-parent-btn" class="btn btn-primary-minimal btn-sm py-0 px-2">
                                <i class="fa-solid fa-plus me-1" aria-hidden="true"></i>Add Parent
                            </button>
                        </div>
                        <div class="mb-2">
                            <input type="search" id="parent-search-input" value="${escapeHtml(searchQuery)}" placeholder="Search parents by name, email or phone..." class="form-control form-control-sm lobey-input" />
                        </div>
                        <div class="d-flex flex-column gap-1" style="max-height: 540px; overflow-y:auto;">
                            ${filtered.map((u) => {
                                const childCnt = (u.linked_student_ids || []).length;
                                return `
                                    <button type="button" class="lobey-option-card py-2 px-3 parent-pick-btn ${selected?.id === u.id ? 'selected' : ''}" data-uid="${escapeHtml(u.id)}">
                                        <div class="d-flex justify-content-between align-items-center gap-2">
                                            <div class="min-w-0">
                                                <div class="small fw-semibold text-white text-truncate d-flex align-items-center gap-2">
                                                    ${renderPresenceDot(u.presence_status || 'offline')}
                                                    <span class="text-truncate">${escapeHtml(u.full_name)}</span>
                                                </div>
                                                <div class="text-subtle-ink text-truncate" style="font-size:0.72rem;">${escapeHtml(u.email)}</div>
                                            </div>
                                            <div class="text-end flex-shrink-0">
                                                <span class="lobey-pill" style="font-size:0.66rem;">${childCnt} ${childCnt === 1 ? 'child' : 'children'}</span>
                                                ${!u.is_active ? `<div class="text-danger" style="font-size:0.65rem;">Disabled</div>` : ''}
                                            </div>
                                        </div>
                                    </button>
                                `;
                            }).join('') || `
                                <div class="text-center py-4 px-2">
                                    <div class="small text-muted-ink mb-2">${parentUsers.length === 0 ? 'No parent accounts configured yet.' : 'No parents match your search.'}</div>
                                    ${parentUsers.length === 0 ? `<button type="button" id="empty-add-parent-btn" class="btn btn-ghost-minimal btn-sm">Create First Parent Account</button>` : ''}
                                </div>
                            `}
                        </div>
                    </div>
                </div>

                <div class="col-lg-8">
                    ${selected ? `
                        <form id="parent-config-form" class="surface-card p-4 mb-3">
                            <div class="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-3">
                                <div>
                                    <div class="d-flex flex-wrap align-items-center gap-2 mb-1">
                                        <h2 class="h5 fw-semibold text-white mb-0">${escapeHtml(selected.full_name)}</h2>
                                        ${renderPresenceBadge(selected.presence_status || 'offline', { heartbeatMs: selected.last_heartbeat_at, showHeartbeat: Boolean(selected.last_heartbeat_at) })}
                                    </div>
                                    <div class="small text-subtle-ink font-mono-subtle">${escapeHtml(selected.staff_or_student_code)} · Guardian Account${selected.last_heartbeat_at ? ` · Last ping ${escapeHtml(formatHeartbeatAgo(selected.last_heartbeat_at))}` : ''}</div>
                                </div>
                                <div class="form-check form-switch mb-0">
                                    <input class="form-check-input" type="checkbox" role="switch" id="parent-active-switch" ${selected.is_active ? 'checked' : ''} />
                                    <label class="form-check-label small text-white" for="parent-active-switch">Portal Active</label>
                                </div>
                            </div>

                            <div class="row g-3 mb-4">
                                <div class="col-md-4">
                                    <label class="lobey-label">Guardian Full Name</label>
                                    <input name="full_name" required value="${escapeHtml(selected.full_name)}" class="form-control form-control-sm lobey-input" />
                                </div>
                                <div class="col-md-4">
                                    <label class="lobey-label">Email Address</label>
                                    <input name="email" type="email" required value="${escapeHtml(selected.email)}" class="form-control form-control-sm lobey-input" />
                                </div>
                                <div class="col-md-4">
                                    <label class="lobey-label">Phone / WhatsApp</label>
                                    <input name="phone" value="${escapeHtml(selected.phone || '')}" placeholder="+234 800 000 0000" class="form-control form-control-sm lobey-input" />
                                </div>
                            </div>

                            <div class="mb-4">
                                <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
                                    <div>
                                        <div class="small fw-semibold text-white">Linked Children / Wards (${linkedSet.size} selected)</div>
                                        <div class="text-subtle-ink" style="font-size:0.74rem;">Parents can switch between all linked wards to inspect report cards, attendance, and pay school fees.</div>
                                    </div>
                                    <input type="search" id="parent-ward-filter" placeholder="Filter students..." class="form-control form-control-sm lobey-input" style="max-width:210px;" />
                                </div>
                                <div class="surface-inset p-3" style="max-height: 240px; overflow-y:auto;" id="parent-wards-list">
                                    ${students.length === 0 ? `<div class="small text-subtle-ink">Admit students in Directory first to link them to parents.</div>` : `
                                        <div class="row g-2">
                                            ${students.map((st) => {
                                                const cls = armMap.get(st.class_arm_id) || 'Unassigned';
                                                const fullLabel = `${st.first_name} ${st.last_name} ${st.admission_no} ${cls}`.toLowerCase();
                                                return `
                                                    <div class="col-md-6 parent-ward-row" data-ward-search="${escapeHtml(fullLabel)}">
                                                        <label class="d-flex align-items-center gap-2 p-2 rounded border border-secondary border-opacity-25 small text-white" style="cursor:pointer; background: var(--bg-canvas);">
                                                            <input type="checkbox" class="form-check-input mt-0 parent-ward-cb" value="${escapeHtml(st.id)}" ${linkedSet.has(st.id) ? 'checked' : ''} />
                                                            <div class="min-w-0">
                                                                <div class="fw-medium text-truncate">${escapeHtml(st.first_name)} ${escapeHtml(st.last_name)}</div>
                                                                <div class="text-subtle-ink font-mono-subtle" style="font-size:0.68rem;">${escapeHtml(st.admission_no)} · ${escapeHtml(cls)}</div>
                                                            </div>
                                                        </label>
                                                    </div>
                                                `;
                                            }).join('')}
                                        </div>
                                    `}
                                </div>
                            </div>

                            <div class="d-flex justify-content-end">
                                <button type="submit" id="save-parent-btn" class="btn btn-primary-minimal btn-sm px-4 py-2">
                                    <i class="fa-solid fa-check me-1" aria-hidden="true"></i>Save Guardian &amp; Linked Wards
                                </button>
                            </div>
                        </form>

                        <form id="parent-pw-reset-form" class="surface-card p-4">
                            <div class="d-flex flex-wrap justify-content-between align-items-center gap-3">
                                <div>
                                    <div class="small fw-semibold text-white">Reset Guardian Portal Password</div>
                                    <div class="text-subtle-ink" style="font-size:0.74rem;">Set a new sign-in password for ${escapeHtml(selected.email)}.</div>
                                </div>
                                <div class="d-flex flex-wrap gap-2">
                                    <input name="new_password" type="password" minlength="6" required placeholder="New password (6+ chars)" class="form-control form-control-sm lobey-input" style="width:190px;" />
                                    <button type="submit" id="parent-pw-reset-btn" class="btn btn-ghost-minimal btn-sm px-3 text-nowrap">Reset Password</button>
                                </div>
                            </div>
                        </form>
                    ` : renderEmptyState({
                        icon: 'fa-solid fa-people-roof',
                        title: 'Configure Parents & Guardians',
                        description: 'Add a parent account and link one or more admitted students so families can view results and pay fees online.'
                    })}
                </div>
            </div>
        `;
    }

    function bindParentsEvents(selected) {
        const searchEl = container.querySelector('#parent-search-input');
        searchEl?.addEventListener('input', (e) => {
            searchQuery = e.target.value;
            draw();
            const el = container.querySelector('#parent-search-input');
            if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
        });

        container.querySelectorAll('.parent-pick-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                selectedParentId = btn.dataset.uid;
                draw();
            });
        });

        const openAddParent = () => { createRolePreset = 'parent'; activeTab = 'create'; draw(); };
        container.querySelector('#quick-add-parent-btn')?.addEventListener('click', openAddParent);
        container.querySelector('#empty-add-parent-btn')?.addEventListener('click', openAddParent);

        container.querySelector('#parent-ward-filter')?.addEventListener('input', (e) => {
            const q = e.target.value.trim().toLowerCase();
            container.querySelectorAll('.parent-ward-row').forEach((row) => {
                row.style.display = !q || (row.dataset.wardSearch || '').includes(q) ? '' : 'none';
            });
        });

        container.querySelector('#parent-config-form')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            if (!selected) return;
            const btn = container.querySelector('#save-parent-btn');
            const fd = new FormData(e.target);
            const linked_student_ids = Array.from(container.querySelectorAll('.parent-ward-cb:checked')).map((c) => c.value);

            setButtonLoading(btn, true, 'Saving...');
            try {
                const res = await fetch('/api/v1/staff/update-permissions', {
                    method: 'POST',
                    headers: authHeaders(tenant.id, operator),
                    body: JSON.stringify({
                        user_id: selected.id,
                        role: 'parent',
                        full_name: String(fd.get('full_name') || '').trim(),
                        email: String(fd.get('email') || '').trim(),
                        phone: String(fd.get('phone') || '').trim(),
                        is_active: container.querySelector('#parent-active-switch')?.checked ?? true,
                        linked_student_ids
                    })
                });
                const data = await res.json();
                if (!res.ok) throw new Error(data.error || 'Could not update parent account.');
                await Promise.all([loadData(), refreshBootstrapCache()]);
                toast.success('Parent updated', `${linked_student_ids.length} ward(s) linked to ${fd.get('full_name')}.`);
                draw();
            } catch (err) {
                toast.error('Update failed', err.message);
                setButtonLoading(btn, false);
            }
        });

        container.querySelector('#parent-pw-reset-form')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            if (!selected) return;
            const btn = container.querySelector('#parent-pw-reset-btn');
            const pw = String(new FormData(e.target).get('new_password') || '');
            setButtonLoading(btn, true, 'Updating...');
            try {
                const res = await fetch('/api/v1/users/reset-password', {
                    method: 'POST',
                    headers: authHeaders(tenant.id, operator),
                    body: JSON.stringify({ user_id: selected.id, new_password: pw })
                });
                const data = await res.json();
                if (!res.ok) throw new Error(data.error || 'Could not reset password.');
                e.target.reset();
                toast.success('Password updated', `${selected.full_name} can now sign in with the new password.`);
            } catch (err) {
                toast.error('Reset failed', err.message);
            } finally {
                setButtonLoading(btn, false);
            }
        });
    }

    // ========================================================================
    // TAB 2: STUDENT PORTALS + BULK PROVISIONING + LIVE CBT PORTAL TOGGLE
    // ========================================================================
    function renderStudentsPortalView(studentUsers, selected) {
        const q = searchQuery.trim().toLowerCase();
        const filtered = q
            ? studentUsers.filter((u) => `${u.full_name} ${u.email} ${u.staff_or_student_code || ''}`.toLowerCase().includes(q))
            : studentUsers;

        const studentPortalMod = getInstalledMod('student_portal');
        const cbtMod = getInstalledMod('cbt_exams');
        const cbtEnabled = Boolean(
            studentPortalMod &&
            cbtMod &&
            studentPortalMod.public_settings?.cbt_portal_enabled !== false
        );

        const existingCodes = new Set(studentUsers.map((u) => String(u.staff_or_student_code || '').toUpperCase()));
        const unprovisionedCount = students.filter((s) => !existingCodes.has(String(s.admission_no || '').toUpperCase())).length;
        const linkedSet = new Set(selected?.linked_student_ids || []);

        return `
            <!-- Top Control Strip: Live CBT Portal Switch + Bulk Provisioning -->
            <div class="row g-3 mb-4">
                <div class="col-lg-6">
                    <div class="surface-card p-4 h-100 d-flex flex-column justify-content-between">
                        <div class="d-flex justify-content-between align-items-start gap-3 mb-2">
                            <div>
                                <div class="small fw-semibold text-white">Student CBT Portal Access</div>
                                <div class="text-subtle-ink" style="font-size:0.74rem;">
                                    Activate or deactivate CBT Exam access inside the Student Portal at any moment without uninstalling the CBT module.
                                </div>
                            </div>
                            <span class="lobey-pill ${cbtEnabled ? 'text-white' : 'text-subtle-ink'} flex-shrink-0">
                                ${cbtEnabled ? 'Active' : (!studentPortalMod || !cbtMod ? 'App Needed' : 'Deactivated')}
                            </span>
                        </div>
                        <div class="d-flex align-items-center justify-content-between pt-2" style="border-top:1px solid var(--border-subtle);">
                            ${studentPortalMod && cbtMod ? `
                                <div class="form-check form-switch mb-0">
                                    <input class="form-check-input" type="checkbox" role="switch" id="suite-cbt-portal-toggle" ${cbtEnabled ? 'checked' : ''} />
                                    <label class="form-check-label small text-white" for="suite-cbt-portal-toggle">
                                        ${cbtEnabled ? 'CBT Portal is Live for Students' : 'CBT Portal is Currently Paused'}
                                    </label>
                                </div>
                            ` : `
                                <span class="small text-muted-ink">Install both <strong>Student Portal</strong> and <strong>CBT Exams</strong> in the App Store to toggle live CBT access.</span>
                            `}
                        </div>
                    </div>
                </div>

                <div class="col-lg-6">
                    <form id="bulk-provision-students-form" class="surface-card p-4 h-100 d-flex flex-column justify-content-between">
                        <div class="mb-2">
                            <div class="d-flex justify-content-between align-items-center gap-2">
                                <div class="small fw-semibold text-white">Bulk Provision Student Portals</div>
                                <span class="lobey-pill font-mono-subtle">${unprovisionedCount} pending / ${students.length} total</span>
                            </div>
                            <div class="text-subtle-ink" style="font-size:0.74rem;">
                                Automatically create student portal logins using each student's Admission No. and a shared initial password.
                            </div>
                        </div>
                        <div class="d-flex flex-wrap align-items-center gap-2 pt-2" style="border-top:1px solid var(--border-subtle);">
                            <input name="default_password" value="Student@2026" minlength="6" required placeholder="Initial password" class="form-control form-control-sm lobey-input font-mono-subtle" style="width:165px;" />
                            <button type="submit" id="bulk-provision-btn" class="btn btn-primary-minimal btn-sm px-3" ${unprovisionedCount === 0 ? 'disabled' : ''}>
                                <i class="fa-solid fa-wand-magic-sparkles me-1" aria-hidden="true"></i>
                                ${unprovisionedCount === 0 ? 'All Students Provisioned' : `Provision ${unprovisionedCount} Student(s)`}
                            </button>
                        </div>
                    </form>
                </div>
            </div>

            <div class="row g-4">
                <div class="col-lg-4">
                    <div class="surface-card p-3">
                        <div class="d-flex justify-content-between align-items-center px-1 pb-2 mb-2" style="border-bottom:1px solid var(--border-subtle);">
                            <span class="small fw-semibold text-white">Student Logins (${studentUsers.length})</span>
                            <button type="button" id="quick-add-student-user-btn" class="btn btn-ghost-minimal btn-sm py-0 px-2">
                                <i class="fa-solid fa-plus me-1" aria-hidden="true"></i>Manual
                            </button>
                        </div>
                        <div class="mb-2">
                            <input type="search" id="student-user-search-input" value="${escapeHtml(searchQuery)}" placeholder="Search by name or admission no..." class="form-control form-control-sm lobey-input" />
                        </div>
                        <div class="d-flex flex-column gap-1" style="max-height: 480px; overflow-y:auto;">
                            ${filtered.map((u) => `
                                <button type="button" class="lobey-option-card py-2 px-3 student-user-pick-btn ${selected?.id === u.id ? 'selected' : ''}" data-uid="${escapeHtml(u.id)}">
                                    <div class="d-flex justify-content-between align-items-center gap-2">
                                        <div class="min-w-0">
                                            <div class="small fw-semibold text-white text-truncate d-flex align-items-center gap-2">
                                                ${renderPresenceDot(u.presence_status || 'offline')}
                                                <span class="text-truncate">${escapeHtml(u.full_name)}</span>
                                            </div>
                                            <div class="text-subtle-ink font-mono-subtle text-truncate" style="font-size:0.7rem;">${escapeHtml(u.staff_or_student_code)} · ${escapeHtml(u.email)}</div>
                                        </div>
                                        ${!u.is_active ? `<span class="text-danger small" style="font-size:0.65rem;">Disabled</span>` : `<span class="lobey-pill" style="font-size:0.65rem;">Active</span>`}
                                    </div>
                                </button>
                            `).join('') || `
                                <div class="text-center py-4 small text-muted-ink">
                                    ${studentUsers.length === 0 ? 'Click "Provision" above to generate logins for admitted students.' : 'No student accounts match your filter.'}
                                </div>
                            `}
                        </div>
                    </div>
                </div>

                <div class="col-lg-8">
                    ${selected ? `
                        <form id="student-user-config-form" class="surface-card p-4 mb-3">
                            <div class="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-3">
                                <div>
                                    <div class="d-flex flex-wrap align-items-center gap-2 mb-1">
                                        <h2 class="h5 fw-semibold text-white mb-0">${escapeHtml(selected.full_name)}</h2>
                                        ${renderPresenceBadge(selected.presence_status || 'offline', { heartbeatMs: selected.last_heartbeat_at, showHeartbeat: Boolean(selected.last_heartbeat_at) })}
                                    </div>
                                    <div class="small text-subtle-ink font-mono-subtle">${escapeHtml(selected.staff_or_student_code)} · Student Portal Account${selected.last_heartbeat_at ? ` · Last ping ${escapeHtml(formatHeartbeatAgo(selected.last_heartbeat_at))}` : ''}</div>
                                </div>
                                <div class="form-check form-switch mb-0">
                                    <input class="form-check-input" type="checkbox" role="switch" id="student-user-active-switch" ${selected.is_active ? 'checked' : ''} />
                                    <label class="form-check-label small text-white" for="student-user-active-switch">Login Active</label>
                                </div>
                            </div>

                            <div class="row g-3 mb-4">
                                <div class="col-md-6">
                                    <label class="lobey-label">Student Display Name</label>
                                    <input name="full_name" required value="${escapeHtml(selected.full_name)}" class="form-control form-control-sm lobey-input" />
                                </div>
                                <div class="col-md-6">
                                    <label class="lobey-label">Portal Sign-In Email</label>
                                    <input name="email" type="email" required value="${escapeHtml(selected.email)}" class="form-control form-control-sm lobey-input" />
                                </div>
                                <div class="col-12">
                                    <label class="lobey-label">Linked Student Admission Record</label>
                                    <select id="student-user-linked-select" class="form-select form-select-sm lobey-input">
                                        <option value="">Match automatically by Admission Code (${escapeHtml(selected.staff_or_student_code)})</option>
                                        ${students.map((st) => `
                                            <option value="${escapeHtml(st.id)}" ${linkedSet.has(st.id) ? 'selected' : ''}>
                                                ${escapeHtml(st.first_name)} ${escapeHtml(st.last_name)} (${escapeHtml(st.admission_no)} · ${escapeHtml(armMap.get(st.class_arm_id) || 'Unassigned')})
                                            </option>
                                        `).join('')}
                                    </select>
                                </div>
                            </div>

                            <div class="d-flex justify-content-end">
                                <button type="submit" id="save-student-user-btn" class="btn btn-primary-minimal btn-sm px-4 py-2">
                                    Save Student Portal Account
                                </button>
                            </div>
                        </form>

                        <form id="student-pw-reset-form" class="surface-card p-4">
                            <div class="d-flex flex-wrap justify-content-between align-items-center gap-3">
                                <div>
                                    <div class="small fw-semibold text-white">Reset Student Password</div>
                                    <div class="text-subtle-ink" style="font-size:0.74rem;">Students sign in with Admission Code <span class="font-mono-subtle text-white">${escapeHtml(selected.staff_or_student_code)}</span> or email.</div>
                                </div>
                                <div class="d-flex flex-wrap gap-2">
                                    <input name="new_password" type="password" minlength="6" required placeholder="New password (6+ chars)" class="form-control form-control-sm lobey-input" style="width:190px;" />
                                    <button type="submit" id="student-pw-reset-btn" class="btn btn-ghost-minimal btn-sm px-3 text-nowrap">Reset Password</button>
                                </div>
                            </div>
                        </form>
                    ` : renderEmptyState({
                        icon: 'fa-solid fa-user-graduate',
                        title: 'Select or provision a student login',
                        description: 'Use Bulk Provision above to generate portal accounts for every admitted student in one click.'
                    })}
                </div>
            </div>
        `;
    }

    function bindStudentsPortalEvents(selected) {
        container.querySelector('#suite-cbt-portal-toggle')?.addEventListener('change', async (e) => {
            const nextEnabled = Boolean(e.target.checked);
            e.target.disabled = true;
            try {
                const res = await fetch('/api/v1/portal/toggle-cbt', {
                    method: 'POST',
                    headers: authHeaders(tenant.id, operator),
                    body: JSON.stringify({ cbt_portal_enabled: nextEnabled })
                });
                const data = await res.json();
                if (!res.ok) throw new Error(data.error || 'Could not update CBT Portal status.');
                await refreshBootstrapCache();
                toast.success(
                    nextEnabled ? 'CBT Portal Activated' : 'CBT Portal Deactivated',
                    nextEnabled ? 'Students can now launch CBT exams.' : 'Student CBT access is now paused.'
                );
                draw();
            } catch (err) {
                e.target.checked = !nextEnabled;
                e.target.disabled = false;
                toast.error('Toggle failed', err.message);
            }
        });

        container.querySelector('#bulk-provision-students-form')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            const btn = container.querySelector('#bulk-provision-btn');
            const pw = String(new FormData(e.target).get('default_password') || 'Student@2026');
            setButtonLoading(btn, true, 'Provisioning...');
            try {
                const res = await fetch('/api/v1/users/bulk-provision-students', {
                    method: 'POST',
                    headers: authHeaders(tenant.id, operator),
                    body: JSON.stringify({ default_password: pw })
                });
                const data = await res.json();
                if (!res.ok) throw new Error(data.error || 'Bulk provisioning failed.');
                await Promise.all([loadData(), refreshBootstrapCache()]);
                toast.success('Student portals provisioned', `Created ${data.created} new student login(s) (${data.skipped} already existed).`);
                draw();
            } catch (err) {
                toast.error('Provisioning failed', err.message);
                setButtonLoading(btn, false);
            }
        });

        const searchEl = container.querySelector('#student-user-search-input');
        searchEl?.addEventListener('input', (e) => {
            searchQuery = e.target.value;
            draw();
            const el = container.querySelector('#student-user-search-input');
            if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
        });

        container.querySelectorAll('.student-user-pick-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                selectedStudentUserId = btn.dataset.uid;
                draw();
            });
        });

        container.querySelector('#quick-add-student-user-btn')?.addEventListener('click', () => {
            createRolePreset = 'student';
            activeTab = 'create';
            draw();
        });

        container.querySelector('#student-user-config-form')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            if (!selected) return;
            const btn = container.querySelector('#save-student-user-btn');
            const fd = new FormData(e.target);
            const linkedId = container.querySelector('#student-user-linked-select')?.value || '';
            setButtonLoading(btn, true, 'Saving...');
            try {
                const res = await fetch('/api/v1/staff/update-permissions', {
                    method: 'POST',
                    headers: authHeaders(tenant.id, operator),
                    body: JSON.stringify({
                        user_id: selected.id,
                        role: 'student',
                        full_name: String(fd.get('full_name') || '').trim(),
                        email: String(fd.get('email') || '').trim(),
                        is_active: container.querySelector('#student-user-active-switch')?.checked ?? true,
                        linked_student_ids: linkedId ? [linkedId] : []
                    })
                });
                const data = await res.json();
                if (!res.ok) throw new Error(data.error || 'Could not update student portal.');
                await Promise.all([loadData(), refreshBootstrapCache()]);
                toast.success('Student login updated', `${fd.get('full_name')}'s portal configuration saved.`);
                draw();
            } catch (err) {
                toast.error('Save failed', err.message);
                setButtonLoading(btn, false);
            }
        });

        container.querySelector('#student-pw-reset-form')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            if (!selected) return;
            const btn = container.querySelector('#student-pw-reset-btn');
            const pw = String(new FormData(e.target).get('new_password') || '');
            setButtonLoading(btn, true, 'Updating...');
            try {
                const res = await fetch('/api/v1/users/reset-password', {
                    method: 'POST',
                    headers: authHeaders(tenant.id, operator),
                    body: JSON.stringify({ user_id: selected.id, new_password: pw })
                });
                const data = await res.json();
                if (!res.ok) throw new Error(data.error || 'Could not reset password.');
                e.target.reset();
                toast.success('Password updated', `${selected.full_name} can now sign in with the new password.`);
            } catch (err) {
                toast.error('Reset failed', err.message);
            } finally {
                setButtonLoading(btn, false);
            }
        });
    }

    // ========================================================================
    // TAB 3: TEACHERS & STAFF, CUSTOM ROLE ASSIGNMENT & ACADEMIC SCOPES
    // ========================================================================
    function renderStaffView(staffUsers, selected, isOwnerRow) {
        const q = searchQuery.trim().toLowerCase();
        const filtered = q
            ? staffUsers.filter((u) => `${u.full_name} ${u.email} ${u.role_name || u.role}`.toLowerCase().includes(q))
            : staffUsers;
        const assignedClasses = new Set(selected?.assigned_class_arms || []);
        const assignedSubjects = new Set(selected?.assigned_subjects || []);
        const perms = selected?.resolved_permissions || {};
        const selectedCustomRole = roles.find((r) => r.id === selected?.role_id) || null;

        return `
            <div class="row g-4">
                <div class="col-lg-4">
                    <div class="surface-card p-3">
                        <div class="d-flex justify-content-between align-items-center px-1 pb-2 mb-2" style="border-bottom:1px solid var(--border-subtle);">
                            <span class="small fw-semibold text-white">Teachers &amp; Staff (${staffUsers.length})</span>
                            <button type="button" id="quick-add-staff-btn" class="btn btn-primary-minimal btn-sm py-0 px-2">
                                <i class="fa-solid fa-plus me-1" aria-hidden="true"></i>Add Staff
                            </button>
                        </div>
                        <div class="mb-2">
                            <input type="search" id="staff-search-input" value="${escapeHtml(searchQuery)}" placeholder="Search staff by name or role..." class="form-control form-control-sm lobey-input" />
                        </div>
                        <div class="d-flex flex-column gap-1" style="max-height: 540px; overflow-y:auto;">
                            ${filtered.map((u) => `
                                <button type="button" class="lobey-option-card py-2 px-3 rbac-user-btn ${selected?.id === u.id ? 'selected' : ''}" data-uid="${escapeHtml(u.id)}">
                                    <div class="d-flex justify-content-between align-items-center gap-2">
                                        <div class="min-w-0">
                                            <div class="small fw-semibold text-white text-truncate d-flex align-items-center gap-2">
                                                ${renderPresenceDot(u.presence_status || 'offline')}
                                                <span class="text-truncate">${escapeHtml(u.full_name)}</span>
                                            </div>
                                            <div class="text-subtle-ink text-truncate" style="font-size:0.72rem;">${escapeHtml(u.email)}</div>
                                        </div>
                                        <div class="text-end flex-shrink-0">
                                            <span class="lobey-pill">${escapeHtml(u.role_name || u.role.replace(/_/g, ' '))}</span>
                                            ${!u.is_active ? `<div class="text-danger" style="font-size:0.65rem;">Disabled</div>` : ''}
                                        </div>
                                    </div>
                                </button>
                            `).join('')}
                        </div>
                    </div>
                </div>

                <div class="col-lg-8">
                    ${selected ? `
                        <form id="staff-assign-form" class="surface-card p-4 mb-3">
                            <div class="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-3">
                                <div>
                                    <div class="d-flex flex-wrap align-items-center gap-2 mb-1">
                                        <h2 class="h5 fw-semibold text-white mb-0">${escapeHtml(selected.full_name)}</h2>
                                        ${renderPresenceBadge(selected.presence_status || 'offline', { heartbeatMs: selected.last_heartbeat_at, showHeartbeat: Boolean(selected.last_heartbeat_at) })}
                                    </div>
                                    <div class="small text-subtle-ink font-mono-subtle">${escapeHtml(selected.staff_or_student_code)} · ${escapeHtml(selected.email)}${selected.last_heartbeat_at ? ` · Last ping ${escapeHtml(formatHeartbeatAgo(selected.last_heartbeat_at))}` : ''}</div>
                                </div>
                                ${!isOwnerRow ? `
                                    <div class="form-check form-switch mb-0">
                                        <input class="form-check-input" type="checkbox" role="switch" id="staff-active-switch" ${selected.is_active ? 'checked' : ''} />
                                        <label class="form-check-label small text-white" for="staff-active-switch">Account Active</label>
                                    </div>
                                ` : '<span class="lobey-pill text-white">School Owner (Unrestricted)</span>'}
                            </div>

                            ${!isOwnerRow ? `
                                <div class="row g-3 mb-4">
                                    <div class="col-md-6">
                                        <label class="lobey-label">Assigned Custom Role (<code>tenant_roles</code>)</label>
                                        <select id="staff-custom-role-select" class="form-select form-select-sm lobey-input">
                                            <option value="">Use Base Role Defaults</option>
                                            ${roles.map((r) => `
                                                <option value="${escapeHtml(r.id)}" ${selected.role_id === r.id ? 'selected' : ''}>
                                                    ${escapeHtml(r.name)} (${escapeHtml(r.permissions_matrix?.data_rules?.scope || 'all')})
                                                </option>
                                            `).join('')}
                                        </select>
                                    </div>
                                    <div class="col-md-6">
                                        <label class="lobey-label">Base Account Type</label>
                                        <select id="staff-base-role-select" class="form-select form-select-sm lobey-input">
                                            ${['principal', 'bursar', 'teacher'].map((r) => `
                                                <option value="${r}" ${selected.role === r ? 'selected' : ''}>${r.charAt(0).toUpperCase() + r.slice(1)}</option>
                                            `).join('')}
                                        </select>
                                    </div>
                                </div>

                                ${selectedCustomRole ? `
                                    <div class="surface-inset p-3 mb-4 small">
                                        <div class="d-flex justify-content-between align-items-center mb-1">
                                            <strong class="text-white">${escapeHtml(selectedCustomRole.name)} Effective Policy</strong>
                                            <span class="lobey-pill font-mono-subtle">${escapeHtml(selectedCustomRole.permissions_matrix?.data_rules?.scope || 'all')}</span>
                                        </div>
                                        <div class="text-muted-ink" style="font-size:0.76rem;">${escapeHtml(selectedCustomRole.description || '')}</div>
                                    </div>
                                ` : ''}

                                <!-- Academic Scopes Mapping (staff_academic_scopes) -->
                                <div class="mb-4">
                                    <div class="small fw-semibold text-white mb-1">Academic Data Scopes (<code>staff_academic_scopes</code>)</div>
                                    <div class="text-subtle-ink mb-2" style="font-size:0.74rem;">Assign exact Class Arms &amp; Subjects owned by this staff member. Enforced offline &amp; in SyncProcessor when scope is <code>assigned_classes_only</code> or <code>assigned_subjects_only</code>.</div>
                                    <div class="row g-3">
                                        <div class="col-md-6">
                                            <div class="surface-inset p-3">
                                                <div class="small fw-semibold text-white mb-2">Assigned Class Arms (${classArms.length})</div>
                                                <div class="d-flex flex-column gap-1" style="max-height:170px; overflow-y:auto;">
                                                    ${classArms.map((c) => `
                                                        <label class="d-flex align-items-center gap-2 small text-muted-ink" style="cursor:pointer;">
                                                            <input type="checkbox" class="form-check-input mt-0 scope-class-cb" value="${escapeHtml(c.id)}" ${assignedClasses.has(c.id) ? 'checked' : ''} />
                                                            <span>${escapeHtml(c.level_name)} ${escapeHtml(c.arm_label)}</span>
                                                        </label>
                                                    `).join('') || '<span class="small text-subtle-ink">No class arms created yet.</span>'}
                                                </div>
                                            </div>
                                        </div>
                                        <div class="col-md-6">
                                            <div class="surface-inset p-3">
                                                <div class="small fw-semibold text-white mb-2">Assigned Subjects (${subjects.length})</div>
                                                <div class="d-flex flex-column gap-1" style="max-height:170px; overflow-y:auto;">
                                                    ${subjects.map((s) => `
                                                        <label class="d-flex align-items-center gap-2 small text-muted-ink" style="cursor:pointer;">
                                                            <input type="checkbox" class="form-check-input mt-0 scope-subject-cb" value="${escapeHtml(s.id)}" ${assignedSubjects.has(s.id) ? 'checked' : ''} />
                                                            <span>${escapeHtml(s.name)} <span class="font-mono-subtle text-subtle-ink">(${escapeHtml(s.code)})</span></span>
                                                        </label>
                                                    `).join('') || '<span class="small text-subtle-ink">No subjects created yet.</span>'}
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                </div>

                                <!-- Fine-grained Capability Overrides -->
                                <div class="mb-4">
                                    <div class="small fw-semibold text-white mb-2">Per-User Capability Overrides</div>
                                    <div class="row g-2">
                                        ${RBAC_CAPABILITIES.map((cap) => `
                                            <div class="col-md-6">
                                                <label class="surface-inset p-2 px-3 d-flex align-items-center gap-2 small text-white" style="cursor:pointer;">
                                                    <input type="checkbox" class="form-check-input mt-0 staff-cap-cb" value="${escapeHtml(cap.key)}" ${perms[cap.key] ? 'checked' : ''} />
                                                    <span>${escapeHtml(cap.label)}</span>
                                                </label>
                                            </div>
                                        `).join('')}
                                    </div>
                                </div>

                                <div class="d-flex justify-content-end">
                                    <button type="submit" id="save-staff-assign-btn" class="btn btn-primary-minimal btn-sm px-4 py-2">
                                        Save Role &amp; Academic Scopes
                                    </button>
                                </div>
                            ` : `
                                <p class="small text-muted-ink mb-0">School owners automatically retain unrestricted access across all pages and data scopes.</p>
                            `}
                        </form>

                        <!-- Offline Terminal PIN & Online Password Reset -->
                        <div class="row g-3">
                            <div class="col-md-6">
                                <form id="staff-pin-reset-form" class="surface-card p-3 h-100">
                                    <div class="small fw-semibold text-white">Offline Shared Terminal PIN</div>
                                    <div class="text-subtle-ink mb-2" style="font-size:0.72rem;">
                                        Status: ${selected.has_pin ? '<span class="text-white">PIN Configured</span>' : 'Not set'} · Salted SHA-256 sync.
                                    </div>
                                    <div class="d-flex gap-2">
                                        <input name="offline_pin" type="password" inputmode="numeric" maxlength="6" placeholder="4–6 digit PIN" class="form-control form-control-sm lobey-input font-mono-subtle" />
                                        <button type="submit" id="reset-pin-btn" class="btn btn-ghost-minimal btn-sm px-3 text-nowrap">Set PIN</button>
                                    </div>
                                </form>
                            </div>
                            <div class="col-md-6">
                                <form id="staff-pw-reset-form" class="surface-card p-3 h-100">
                                    <div class="small fw-semibold text-white">Online Sign-In Password</div>
                                    <div class="text-subtle-ink mb-2" style="font-size:0.72rem;">Reset online dashboard password (min 6 chars).</div>
                                    <div class="d-flex gap-2">
                                        <input name="new_password" type="password" minlength="6" required placeholder="New password" class="form-control form-control-sm lobey-input" />
                                        <button type="submit" id="staff-pw-reset-btn" class="btn btn-ghost-minimal btn-sm px-3 text-nowrap">Reset</button>
                                    </div>
                                </form>
                            </div>
                        </div>
                    ` : renderEmptyState({ icon: 'fa-solid fa-users', title: 'Select a staff account', description: 'Pick a staff member on the left to assign a custom role and academic scopes.' })}
                </div>
            </div>
        `;
    }

    function bindStaffEvents(selected) {
        const searchEl = container.querySelector('#staff-search-input');
        searchEl?.addEventListener('input', (e) => {
            searchQuery = e.target.value;
            draw();
            const el = container.querySelector('#staff-search-input');
            if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
        });

        container.querySelector('#quick-add-staff-btn')?.addEventListener('click', () => {
            createRolePreset = 'teacher';
            activeTab = 'create';
            draw();
        });

        container.querySelectorAll('.rbac-user-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                selectedStaffId = btn.dataset.uid;
                draw();
            });
        });

        container.querySelector('#staff-assign-form')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            if (!selected) return;
            const btn = container.querySelector('#save-staff-assign-btn');
            const permissions = {};
            container.querySelectorAll('.staff-cap-cb').forEach((c) => { permissions[c.value] = c.checked; });
            const assigned_class_arms = Array.from(container.querySelectorAll('.scope-class-cb:checked')).map((c) => c.value);
            const assigned_subjects = Array.from(container.querySelectorAll('.scope-subject-cb:checked')).map((c) => c.value);

            setButtonLoading(btn, true, 'Saving...');
            try {
                const res = await fetch('/api/v1/staff/update-permissions', {
                    method: 'POST',
                    headers: authHeaders(tenant.id, operator),
                    body: JSON.stringify({
                        user_id: selected.id,
                        role: container.querySelector('#staff-base-role-select')?.value || selected.role,
                        role_id: container.querySelector('#staff-custom-role-select')?.value ?? '',
                        is_active: container.querySelector('#staff-active-switch')?.checked ?? true,
                        permissions,
                        assigned_class_arms,
                        assigned_subjects
                    })
                });
                const data = await res.json();
                if (!res.ok) throw new Error(data.error || 'Could not update staff assignments.');
                await Promise.all([loadData(), refreshBootstrapCache()]);
                toast.success('Assignments saved', `${selected.full_name}'s role and offline terminal scopes updated.`);
                draw();
            } catch (err) {
                toast.error('Save failed', err.message);
                setButtonLoading(btn, false);
            }
        });

        container.querySelector('#staff-pin-reset-form')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            if (!selected) return;
            const btn = container.querySelector('#reset-pin-btn');
            const pin = new FormData(e.target).get('offline_pin');
            setButtonLoading(btn, true, '...');
            try {
                const res = await fetch('/api/v1/staff/reset-pin', {
                    method: 'POST',
                    headers: authHeaders(tenant.id, operator),
                    body: JSON.stringify({ user_id: selected.id, offline_pin: String(pin || '').trim() })
                });
                const data = await res.json();
                if (!res.ok) throw new Error(data.error || 'Could not reset PIN.');
                await Promise.all([loadData(), refreshBootstrapCache()]);
                toast.success('Offline PIN updated', `${selected.full_name} can now unlock shared terminals offline.`);
                draw();
            } catch (err) {
                toast.error('PIN update failed', err.message);
                setButtonLoading(btn, false);
            }
        });

        container.querySelector('#staff-pw-reset-form')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            if (!selected) return;
            const btn = container.querySelector('#staff-pw-reset-btn');
            const pw = String(new FormData(e.target).get('new_password') || '');
            setButtonLoading(btn, true, '...');
            try {
                const res = await fetch('/api/v1/users/reset-password', {
                    method: 'POST',
                    headers: authHeaders(tenant.id, operator),
                    body: JSON.stringify({ user_id: selected.id, new_password: pw })
                });
                const data = await res.json();
                if (!res.ok) throw new Error(data.error || 'Could not reset password.');
                e.target.reset();
                toast.success('Password updated', `${selected.full_name} can now sign in with the new password.`);
            } catch (err) {
                toast.error('Password reset failed', err.message);
            } finally {
                setButtonLoading(btn, false);
            }
        });
    }

    // ========================================================================
    // TAB 5: CREATE NEW ACCOUNT (PARENT, STUDENT, OR STAFF)
    // ========================================================================
    function renderCreateForm() {
        const isPortalRole = ['parent', 'student'].includes(createRolePreset);

        return `
            <div class="surface-card p-4 mx-auto" style="max-width: 760px;">
                <div class="d-flex justify-content-between align-items-start gap-2 mb-3">
                    <div>
                        <h2 class="h5 fw-semibold text-white mb-1">Create Parent, Student or Staff Account</h2>
                        <p class="small text-muted-ink mb-0">Provision family portal logins with linked children or staff accounts with custom roles &amp; offline terminal PINs.</p>
                    </div>
                    <button type="button" id="cancel-create-btn" class="btn btn-ghost-minimal btn-sm">Back</button>
                </div>

                <form id="create-staff-form">
                    <div class="lobey-collapsible-stack mb-4">
                        ${renderCollapsibleSection({
                            id: 'staff-sec-identity',
                            title: 'Account Identity & Login Credentials',
                            subtitle: 'User name, email, account role, password & terminal PIN',
                            icon: 'user',
                            open: true,
                            bodyHtml: `
                                <div class="row g-3">
                                    <div class="col-md-6">
                                        <label class="lobey-label">Full Name</label>
                                        <input name="full_name" required placeholder="${createRolePreset === 'parent' ? 'e.g. Mrs. Ngozi Okafor' : (createRolePreset === 'student' ? 'e.g. Tunde Adebayo' : 'e.g. Mr. Samuel Adeyemi')}" class="form-control form-control-sm lobey-input" />
                                    </div>
                                    <div class="col-md-6">
                                        <label class="lobey-label">Email Address</label>
                                        <input name="email" type="email" required placeholder="user@school.edu.ng" class="form-control form-control-sm lobey-input" />
                                    </div>
                                    <div class="col-md-4">
                                        <label class="lobey-label">Account Type</label>
                                        <select name="role" id="create-role-select" class="form-select form-select-sm lobey-input">
                                            <option value="parent" ${createRolePreset === 'parent' ? 'selected' : ''}>Parent / Guardian Portal</option>
                                            <option value="student" ${createRolePreset === 'student' ? 'selected' : ''}>Student Portal</option>
                                            <option value="teacher" ${createRolePreset === 'teacher' ? 'selected' : ''}>Teacher / Academic Staff</option>
                                            <option value="bursar" ${createRolePreset === 'bursar' ? 'selected' : ''}>Bursar / Finance</option>
                                            <option value="principal" ${createRolePreset === 'principal' ? 'selected' : ''}>Principal / VP</option>
                                        </select>
                                    </div>
                                    <div class="col-md-4" id="create-custom-role-col" style="${isPortalRole ? 'display:none;' : ''}">
                                        <label class="lobey-label">Custom Role</label>
                                        <select name="role_id" class="form-select form-select-sm lobey-input">
                                            <option value="">Default for Account Type</option>
                                            ${roles.map((r) => `<option value="${escapeHtml(r.id)}">${escapeHtml(r.name)}</option>`).join('')}
                                        </select>
                                    </div>
                                    <div class="col-md-4" id="create-phone-col" style="${isPortalRole ? '' : 'display:none;'}">
                                        <label class="lobey-label">Phone / WhatsApp</label>
                                        <input name="phone" placeholder="+234 800 000 0000" class="form-control form-control-sm lobey-input" />
                                    </div>
                                    <div class="col-md-4">
                                        <label class="lobey-label">Portal / Staff Code</label>
                                        <input name="staff_code" placeholder="Auto-generated" class="form-control form-control-sm lobey-input font-mono-subtle" />
                                    </div>
                                    <div class="col-md-6">
                                        <label class="lobey-label">Online Password (6+ chars)</label>
                                        <input name="password" type="password" required minlength="6" placeholder="••••••••" class="form-control form-control-sm lobey-input" />
                                    </div>
                                    <div class="col-md-6" id="create-pin-col" style="${isPortalRole ? 'display:none;' : ''}">
                                        <label class="lobey-label">Offline Terminal PIN (4–6 digits)</label>
                                        <input name="offline_pin" inputmode="numeric" maxlength="6" placeholder="e.g. 2468" class="form-control form-control-sm lobey-input font-mono-subtle" />
                                    </div>
                                </div>
                            `
                        })}

                        <div id="create-linked-students-wrap" style="${isPortalRole ? '' : 'display:none;'}">
                            ${renderCollapsibleSection({
                                id: 'staff-sec-linked-students',
                                title: 'Link Student Records',
                                subtitle: 'Select children or student profiles belonging to this login',
                                icon: 'students',
                                open: true,
                                bodyHtml: `
                                    <div class="surface-inset p-3" style="max-height: 220px; overflow-y:auto;">
                                        ${students.length === 0 ? `<span class="small text-subtle-ink">No students admitted yet.</span>` : `
                                            <div class="row g-2">
                                                ${students.map((st) => `
                                                    <div class="col-md-6">
                                                        <label class="d-flex align-items-center gap-2 small text-muted-ink" style="cursor:pointer;">
                                                            <input type="checkbox" class="form-check-input mt-0 new-linked-student-cb" value="${escapeHtml(st.id)}" />
                                                            <span class="text-truncate">${escapeHtml(st.first_name)} ${escapeHtml(st.last_name)} <span class="font-mono-subtle">(${escapeHtml(st.admission_no)})</span></span>
                                                        </label>
                                                    </div>
                                                `).join('')}
                                            </div>
                                        `}
                                    </div>
                                `
                            })}
                        </div>

                        ${classArms.length > 0 || subjects.length > 0 ? `
                            <div id="create-staff-scopes-wrap" style="${isPortalRole ? 'display:none;' : ''}">
                                ${renderCollapsibleSection({
                                    id: 'staff-sec-academic-scopes',
                                    title: 'Initial Academic Scopes & Form Leadership',
                                    subtitle: 'Assigned class arms, subjects taught, or form master duties',
                                    icon: 'academics',
                                    open: true,
                                    bodyHtml: `
                                        <div class="row g-3">
                                            <div class="col-md-6">
                                                <div class="surface-inset p-3">
                                                    <div class="small fw-semibold text-white mb-2">Initial Class Arms</div>
                                                    <div class="d-flex flex-column gap-1" style="max-height:140px; overflow-y:auto;">
                                                        ${classArms.map((c) => `
                                                            <label class="d-flex align-items-center gap-2 small text-muted-ink">
                                                                <input type="checkbox" class="form-check-input mt-0 new-scope-class" value="${escapeHtml(c.id)}" />
                                                                <span>${escapeHtml(c.level_name)} ${escapeHtml(c.arm_label)}</span>
                                                            </label>
                                                        `).join('')}
                                                    </div>
                                                </div>
                                            </div>
                                            <div class="col-md-6">
                                                <div class="surface-inset p-3">
                                                    <div class="small fw-semibold text-white mb-2">Initial Subjects</div>
                                                    <div class="d-flex flex-column gap-1" style="max-height:140px; overflow-y:auto;">
                                                        ${subjects.map((s) => `
                                                            <label class="d-flex align-items-center gap-2 small text-muted-ink">
                                                                <input type="checkbox" class="form-check-input mt-0 new-scope-subject" value="${escapeHtml(s.id)}" />
                                                                <span>${escapeHtml(s.name)}</span>
                                                            </label>
                                                        `).join('')}
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    `
                                })}
                            </div>
                        ` : ''}
                    </div>

                    <button type="submit" id="create-staff-submit-btn" class="btn btn-primary-minimal btn-sm px-4 py-2">
                        Create Account &amp; Sync
                    </button>
                </form>
            </div>
        `;
    }

    function bindCreateFormEvents() {
        container.querySelector('#cancel-create-btn')?.addEventListener('click', () => {
            activeTab = createRolePreset === 'parent' ? 'parents' : (createRolePreset === 'student' ? 'students' : 'staff');
            draw();
        });

        container.querySelector('#create-role-select')?.addEventListener('change', (e) => {
            createRolePreset = e.target.value;
            const isPortal = ['parent', 'student'].includes(createRolePreset);
            const customRoleCol = container.querySelector('#create-custom-role-col');
            const phoneCol = container.querySelector('#create-phone-col');
            const pinCol = container.querySelector('#create-pin-col');
            const linkedWrap = container.querySelector('#create-linked-students-wrap');
            const scopesWrap = container.querySelector('#create-staff-scopes-wrap');
            if (customRoleCol) customRoleCol.style.display = isPortal ? 'none' : '';
            if (phoneCol) phoneCol.style.display = isPortal ? '' : 'none';
            if (pinCol) pinCol.style.display = isPortal ? 'none' : '';
            if (linkedWrap) linkedWrap.style.display = isPortal ? '' : 'none';
            if (scopesWrap) scopesWrap.style.display = isPortal ? 'none' : '';
        });

        container.querySelector('#create-staff-form')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            const btn = container.querySelector('#create-staff-submit-btn');
            const fd = new FormData(e.target);
            const roleVal = String(fd.get('role') || 'teacher');
            const assigned_class_arms = Array.from(container.querySelectorAll('.new-scope-class:checked')).map((c) => c.value);
            const assigned_subjects = Array.from(container.querySelectorAll('.new-scope-subject:checked')).map((c) => c.value);
            const linked_student_ids = Array.from(container.querySelectorAll('.new-linked-student-cb:checked')).map((c) => c.value);

            setButtonLoading(btn, true, 'Creating account...');
            try {
                const res = await fetch('/api/v1/staff/create', {
                    method: 'POST',
                    headers: authHeaders(tenant.id, operator),
                    body: JSON.stringify({
                        full_name: fd.get('full_name'),
                        email: fd.get('email'),
                        phone: String(fd.get('phone') || '').trim(),
                        role: roleVal,
                        role_id: fd.get('role_id') || null,
                        staff_code: String(fd.get('staff_code') || '').trim() || undefined,
                        password: fd.get('password'),
                        offline_pin: fd.get('offline_pin') || '',
                        assigned_class_arms,
                        assigned_subjects,
                        linked_student_ids
                    })
                });
                const data = await res.json();
                if (!res.ok) throw new Error(data.error || 'Could not create account.');
                await Promise.all([loadData(), refreshBootstrapCache()]);
                if (roleVal === 'parent') {
                    selectedParentId = data.staff?.id || selectedParentId;
                    activeTab = 'parents';
                } else if (roleVal === 'student') {
                    selectedStudentUserId = data.staff?.id || selectedStudentUserId;
                    activeTab = 'students';
                } else {
                    selectedStaffId = data.staff?.id || selectedStaffId;
                    activeTab = 'staff';
                }
                toast.success('Account created', `${data.staff?.full_name} is ready for portal access.`);
                draw();
            } catch (err) {
                toast.error('Creation failed', err.message);
                setButtonLoading(btn, false);
            }
        });
        bindCollapsibleSections(container);
    }

    draw();
}
