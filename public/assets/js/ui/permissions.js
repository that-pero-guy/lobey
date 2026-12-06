/**
 * Lobey OS — Frontend Two-Tier Granular Permissions & Offline Data-Scoping Engine.
 * Enforces Dimension A (App & Page Access) and Dimension B (Record Scope & Action Flags)
 * against the active operator's permissions_matrix cached in IndexedDB.
 */

export const PAGE_GROUPS = [
    {
        group: 'Academics & Students',
        items: [
            { key: 'academics.students',     label: 'Student Directory & Admissions' },
            { key: 'academics.gradebook',    label: 'Continuous Assessment Grid' },
            { key: 'academics.attendance',   label: 'Daily Attendance Roll-Call' },
            { key: 'academics.report_cards', label: 'Termly Report Cards & Broadsheets' },
            { key: 'academics.classes',      label: 'Class Arms & Subjects Setup' }
        ]
    },
    {
        group: 'Bursary & Finance',
        items: [
            { key: 'bursary.overview', label: 'Financial Totals & Revenue Summary' },
            { key: 'bursary.ledger',   label: 'Student Fee Balances & Invoices' },
            { key: 'bursary.receipts', label: 'Payment Collection & Receipt Minting' }
        ]
    },
    {
        group: 'Website, Branding & Store',
        items: [
            { key: 'website.builder',   label: 'Public School Website Setup' },
            { key: 'branding.studio',   label: 'Document & Letterhead Branding' },
            { key: 'marketplace.store', label: 'App Store & Gateway API Keys' }
        ]
    },
    {
        group: 'Administration & Billing',
        items: [
            { key: 'settings.roles',   label: 'Staff Accounts & Custom Roles Manager' },
            { key: 'settings.billing', label: 'Subscription Plan & Upgrades' }
        ]
    }
];

export const SCOPE_OPTIONS = [
    {
        value: 'all',
        label: 'All School Records',
        description: 'View and act across every class arm, subject, and student.'
    },
    {
        value: 'assigned_classes_only',
        label: 'Assigned Classes Only (Form Teacher)',
        description: 'Only see students, attendance, and report cards in assigned class arms.'
    },
    {
        value: 'assigned_subjects_only',
        label: 'Assigned Subjects & Classes Only (Subject Teacher)',
        description: 'Only view and enter scores for assigned subjects and class arms.'
    },
    {
        value: 'self_created_only',
        label: 'Self-Created Records Only (Clerk)',
        description: 'Only view receipts or entries personally recorded by this staff member.'
    }
];

export const ACTION_FLAGS = [
    { key: 'can_create',             label: 'Create Records',          hint: 'Admit students, mint receipts, create exams' },
    { key: 'can_edit',               label: 'Edit Records',            hint: 'Modify student bio-data or unlocked scores' },
    { key: 'can_edit_locked_terms',  label: 'Edit Locked Terms',       hint: 'Override grades after a term is locked' },
    { key: 'can_delete',             label: 'Soft-Delete Records',     hint: 'Archive or remove students, classes, and items' },
    { key: 'can_export_print',       label: 'Print & Export CSV',      hint: 'Print report cards, receipts, and broadsheets' },
    { key: 'mask_financial_figures', label: 'Mask Financial Figures',  hint: 'Hide school-wide revenue totals and fee balances' }
];

const ALL_PAGE_KEYS = PAGE_GROUPS.flatMap((g) => g.items.map((i) => i.key));

function buildLegacyFallbackMatrix(role) {
    const allTrue = Object.fromEntries(ALL_PAGE_KEYS.map((k) => [k, true]));
    const allFalse = Object.fromEntries(ALL_PAGE_KEYS.map((k) => [k, false]));

    if (role === 'school_owner' || role === 'platform_superadmin') {
        return {
            pages: allTrue,
            data_rules: {
                scope: 'all',
                actions: {
                    can_create: true,
                    can_edit: true,
                    can_edit_locked_terms: true,
                    can_delete: true,
                    can_export_print: true,
                    mask_financial_figures: false
                }
            }
        };
    }
    if (role === 'principal') {
        return {
            pages: { ...allTrue, 'settings.billing': false },
            data_rules: {
                scope: 'all',
                actions: {
                    can_create: true,
                    can_edit: true,
                    can_edit_locked_terms: true,
                    can_delete: true,
                    can_export_print: true,
                    mask_financial_figures: false
                }
            }
        };
    }
    if (role === 'bursar') {
        return {
            pages: {
                ...allFalse,
                'academics.students': true,
                'bursary.overview': true,
                'bursary.ledger': true,
                'bursary.receipts': true
            },
            data_rules: {
                scope: 'all',
                actions: {
                    can_create: true,
                    can_edit: true,
                    can_edit_locked_terms: false,
                    can_delete: false,
                    can_export_print: true,
                    mask_financial_figures: false
                }
            }
        };
    }
    if (role === 'teacher') {
        return {
            pages: {
                ...allFalse,
                'academics.students': true,
                'academics.gradebook': true,
                'academics.attendance': true,
                'academics.report_cards': true
            },
            data_rules: {
                scope: 'assigned_classes_only',
                actions: {
                    can_create: true,
                    can_edit: true,
                    can_edit_locked_terms: false,
                    can_delete: false,
                    can_export_print: true,
                    mask_financial_figures: true
                }
            }
        };
    }
    return {
        pages: allFalse,
        data_rules: {
            scope: 'self_created_only',
            actions: {
                can_create: false,
                can_edit: false,
                can_edit_locked_terms: false,
                can_delete: false,
                can_export_print: false,
                mask_financial_figures: true
            }
        }
    };
}

export function isSupportReadOnly(operator) {
    if (operator?.is_support_override) return false;
    if (operator?.is_impersonating || operator?.role === 'support_auditor' || operator?.is_support_read_only) return true;
    if (sessionStorage.getItem('lobey_support_control_mode') === 'full_control') return false;
    return Boolean(sessionStorage.getItem('lobey_support_token') && sessionStorage.getItem('lobey_support_control_mode') !== 'full_control');
}

export function isSupportOverride(operator) {
    return Boolean(operator?.is_support_override || sessionStorage.getItem('lobey_support_control_mode') === 'full_control');
}

function extractJwtMatrix(operator) {
    if (operator?.permissions_matrix_json && typeof operator.permissions_matrix_json === 'string') {
        try {
            const parsed = JSON.parse(operator.permissions_matrix_json);
            if (parsed && parsed.pages) return parsed;
        } catch (_) {}
    }

    try {
        let token = '';
        if (typeof localStorage !== 'undefined') {
            if (operator?.tenant_id) {
                token = localStorage.getItem(`lobey_jwt_${operator.tenant_id}`) || '';
            }
            if (!token && !operator?.tenant_id) {
                const sub = typeof document !== 'undefined' ? document.body?.dataset?.subdomain : '';
                if (!sub) {
                    for (let i = 0; i < localStorage.length; i++) {
                        const k = localStorage.key(i);
                        if (k && k.startsWith('lobey_jwt_')) {
                            token = localStorage.getItem(k) || '';
                            if (token) break;
                        }
                    }
                }
            }
        }
        if (!token && typeof document !== 'undefined' && document.cookie) {
            const match = document.cookie.match(/(?:^|;\s*)lobey_tenant_jwt=([^;]+)/);
            if (match) token = decodeURIComponent(match[1]);
        }
        if (token) {
            const parts = token.split('.');
            if (parts.length === 3) {
                const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
                const binStr = atob(b64.padEnd(b64.length + ((4 - (b64.length % 4)) % 4), '='));
                const bytes = Uint8Array.from(binStr, (c) => c.charCodeAt(0));
                const jsonStr = typeof TextDecoder !== 'undefined' ? new TextDecoder().decode(bytes) : binStr;
                const claims = JSON.parse(jsonStr);
                if (operator?.tenant_id && claims?.tenant_id && String(claims.tenant_id) !== String(operator.tenant_id)) {
                    return null;
                }
                if (claims?.permissions_matrix_json && typeof claims.permissions_matrix_json === 'string') {
                    const parsed = JSON.parse(claims.permissions_matrix_json);
                    if (parsed && parsed.pages) return parsed;
                }
            }
        }
    } catch (_) {}

    return null;
}

export function getEffectiveMatrix(operator) {
    if (!operator) {
        const jwtOnly = extractJwtMatrix(null);
        return jwtOnly || buildLegacyFallbackMatrix('guest');
    }
    if (operator.permissions_matrix && operator.permissions_matrix.pages) {
        return operator.permissions_matrix;
    }
    const fromJwt = extractJwtMatrix(operator);
    if (fromJwt) {
        return fromJwt;
    }
    const role = operator.role_slug === 'senior_bursar' ? 'bursar' : operator.role;
    return buildLegacyFallbackMatrix(role);
}

export function canAccessPage(operator, pageKey) {
    if (!operator) return false;
    if (operator.is_support_override) return true;
    if (operator.role === 'school_owner' && !operator.is_support_read_only) return true;
    const matrix = getEffectiveMatrix(operator);
    return Boolean(matrix.pages?.[pageKey]);
}

export function canAccessAnyPage(operator, pageKeys = []) {
    return pageKeys.some((k) => canAccessPage(operator, k));
}

export function canPerformAction(operator, actionKey) {
    if (!operator) return false;
    // Superadmin Full Control Override allows all administrative actions unconditionally
    if (operator.is_support_override) {
        return actionKey === 'mask_financial_figures' ? false : true;
    }
    // Read-Only Support Audit Mode blocks all mutating actions
    if (isSupportReadOnly(operator) && ['can_create', 'can_edit', 'can_edit_locked_terms', 'can_delete'].includes(actionKey)) {
        return false;
    }
    if (operator.role === 'school_owner' && !operator.is_support_read_only) {
        return actionKey === 'mask_financial_figures' ? false : true;
    }
    const matrix = getEffectiveMatrix(operator);
    return Boolean(matrix.data_rules?.actions?.[actionKey]);
}

export function getDataScope(operator) {
    if (!operator) return 'self_created_only';
    if (operator.is_support_override) return 'all';
    if (operator.role === 'school_owner' && !operator.is_support_read_only) return 'all';
    const matrix = getEffectiveMatrix(operator);
    return matrix.data_rules?.scope || 'all';
}

export function shouldMaskFinance(operator) {
    if (!operator) return true;
    if (operator.is_support_override) return false;
    const matrix = getEffectiveMatrix(operator);
    if (matrix.data_rules?.actions?.mask_financial_figures) return true;

    const role = String(operator.role_slug || operator.role || '').toLowerCase();
    const isBursaryOrExec = ['school_owner', 'platform_superadmin', 'principal', 'bursar', 'senior_bursar'].includes(role);
    if (role === 'school_owner' && !operator.is_support_read_only) {
        return Boolean(matrix.data_rules?.actions?.mask_financial_figures);
    }
    if (!isBursaryOrExec && !matrix.pages?.['bursary.overview']) {
        return true;
    }
    return !matrix.pages?.['bursary.overview'] && !isBursaryOrExec;
}

export function filterScopedClassArms(classArms, operator) {
    const scope = getDataScope(operator);
    if (scope === 'all' || !Array.isArray(classArms)) return classArms || [];
    if (scope === 'assigned_classes_only' || scope === 'assigned_subjects_only') {
        const assigned = Array.isArray(operator?.assigned_class_arms) ? operator.assigned_class_arms : [];
        if (assigned.length === 0) return [];
        const set = new Set(assigned);
        return classArms.filter((c) => set.has(c.id));
    }
    if (scope === 'self_created_only') {
        return operator?.id ? classArms.filter((c) => c.created_by === operator.id) : [];
    }
    return classArms;
}

export function filterScopedSubjects(subjects, operator) {
    const scope = getDataScope(operator);
    if (scope !== 'assigned_subjects_only' || !Array.isArray(subjects)) return subjects || [];
    const assigned = Array.isArray(operator?.assigned_subjects) ? operator.assigned_subjects : [];
    if (assigned.length === 0) return [];
    const set = new Set(assigned);
    return subjects.filter((s) => set.has(s.id));
}

export function filterScopedStudents(students, operator) {
    const scope = getDataScope(operator);
    if (scope === 'all' || !Array.isArray(students)) return students || [];
    if (scope === 'assigned_classes_only' || scope === 'assigned_subjects_only') {
        const assignedClasses = Array.isArray(operator?.assigned_class_arms) ? operator.assigned_class_arms : [];
        if (assignedClasses.length === 0) return [];
        const set = new Set(assignedClasses);
        return students.filter((s) => set.has(s.class_arm_id));
    }
    if (scope === 'self_created_only') {
        return operator?.id ? students.filter((s) => s.created_by === operator.id || s.admitted_by === operator.id) : [];
    }
    return students;
}

export function filterScopedLedger(entries, operator) {
    const scope = getDataScope(operator);
    if (!Array.isArray(entries)) return [];
    if (scope === 'self_created_only' && operator?.id) {
        return entries.filter((e) => e.recorded_by === operator.id);
    }
    return entries;
}
