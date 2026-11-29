import Dexie from 'https://cdn.jsdelivr.net/npm/dexie@4.0.8/+esm';

export const db = new Dexie('LobeyOS_LocalDB');

db.version(1).stores({
    tenants: 'id, subdomain',
    staff_terminals: 'id, tenant_id, staff_or_student_code, role, [tenant_id+staff_or_student_code]',
    students: 'id, tenant_id, admission_no, class_arm, updated_at, [tenant_id+class_arm]',
    assessments: 'id, tenant_id, student_id, subject_code, term_label, updated_at, [tenant_id+term_label]',
    fee_ledger: 'id, tenant_id, student_id, created_at, [tenant_id+student_id]',
    sync_outbox: 'mutation_id, tenant_id, module_slug, entity_table, client_timestamp',
    meta: 'key'
});

db.version(2).stores({
    tenants: 'id, subdomain',
    staff_terminals: 'id, tenant_id, staff_or_student_code, role, [tenant_id+staff_or_student_code]',
    class_arms: 'id, tenant_id, stage_name, level_name, updated_at, [tenant_id+level_name]',
    subjects: 'id, tenant_id, code, updated_at, [tenant_id+code]',
    students: 'id, tenant_id, admission_no, class_arm_id, status, updated_at, [tenant_id+class_arm_id]',
    assessments: 'id, tenant_id, student_id, class_arm_id, subject_id, academic_year, term_label, updated_at, [tenant_id+class_arm_id+subject_id+term_label]',
    attendance_logs: 'id, tenant_id, student_id, class_arm_id, attendance_date, updated_at, [tenant_id+class_arm_id+attendance_date]',
    sync_outbox: 'mutation_id, tenant_id, module_slug, entity_table, client_timestamp',
    meta: 'key'
});

db.version(3).stores({
    tenants: 'id, subdomain',
    staff_terminals: 'id, tenant_id, staff_or_student_code, role, [tenant_id+staff_or_student_code]',
    class_arms: 'id, tenant_id, stage_name, level_name, updated_at, [tenant_id+level_name]',
    subjects: 'id, tenant_id, code, updated_at, [tenant_id+code]',
    students: 'id, tenant_id, admission_no, class_arm_id, status, updated_at, [tenant_id+class_arm_id]',
    assessments: 'id, tenant_id, student_id, class_arm_id, subject_id, academic_year, term_label, updated_at, [tenant_id+class_arm_id+subject_id+term_label]',
    attendance_logs: 'id, tenant_id, student_id, class_arm_id, attendance_date, updated_at, [tenant_id+class_arm_id+attendance_date]',
    fee_structures: 'id, tenant_id, class_arm_id, academic_year, term_label, updated_at, [tenant_id+academic_year+term_label]',
    bursary_ledger_entries: 'id, tenant_id, student_id, entry_type, academic_year, term_label, receipt_no, created_at_ms, updated_at, [tenant_id+student_id]',
    terminal_devices: 'id, tenant_id, device_fingerprint, updated_at',
    sync_outbox: 'mutation_id, tenant_id, module_slug, entity_table, client_timestamp',
    sync_errors: 'mutation_id, tenant_id, created_at',
    meta: 'key'
});

db.version(4).stores({
    tenants: 'id, subdomain',
    staff_terminals: 'id, tenant_id, staff_or_student_code, role, [tenant_id+staff_or_student_code]',
    class_arms: 'id, tenant_id, stage_name, level_name, updated_at, [tenant_id+level_name]',
    subjects: 'id, tenant_id, code, updated_at, [tenant_id+code]',
    students: 'id, tenant_id, admission_no, class_arm_id, status, updated_at, [tenant_id+class_arm_id]',
    assessments: 'id, tenant_id, student_id, class_arm_id, subject_id, academic_year, term_label, updated_at, [tenant_id+class_arm_id+subject_id+term_label]',
    attendance_logs: 'id, tenant_id, student_id, class_arm_id, attendance_date, updated_at, [tenant_id+class_arm_id+attendance_date]',
    report_card_remarks: 'id, tenant_id, student_id, class_arm_id, academic_year, term_label, updated_at, [tenant_id+academic_year+term_label]',
    cbt_exams: 'id, tenant_id, class_arm_id, subject_id, status, updated_at',
    cbt_attempts: 'id, tenant_id, exam_id, student_id, status, updated_at, [tenant_id+exam_id]',
    fee_structures: 'id, tenant_id, class_arm_id, academic_year, term_label, updated_at, [tenant_id+academic_year+term_label]',
    bursary_ledger_entries: 'id, tenant_id, student_id, entry_type, academic_year, term_label, receipt_no, created_at_ms, updated_at, [tenant_id+student_id]',
    terminal_devices: 'id, tenant_id, device_fingerprint, updated_at',
    sync_outbox: 'mutation_id, tenant_id, module_slug, entity_table, client_timestamp',
    sync_errors: 'mutation_id, tenant_id, created_at',
    meta: 'key'
});

db.version(5).stores({
    tenants: 'id, subdomain',
    staff_terminals: 'id, tenant_id, staff_or_student_code, role, [tenant_id+staff_or_student_code]',
    class_arms: 'id, tenant_id, stage_name, level_name, updated_at, [tenant_id+level_name]',
    subjects: 'id, tenant_id, code, updated_at, [tenant_id+code]',
    students: 'id, tenant_id, admission_no, class_arm_id, status, updated_at, [tenant_id+class_arm_id]',
    assessments: 'id, tenant_id, student_id, class_arm_id, subject_id, academic_year, term_label, updated_at, [tenant_id+class_arm_id+subject_id+term_label]',
    attendance_logs: 'id, tenant_id, student_id, class_arm_id, attendance_date, updated_at, [tenant_id+class_arm_id+attendance_date]',
    report_card_remarks: 'id, tenant_id, student_id, class_arm_id, academic_year, term_label, updated_at, [tenant_id+academic_year+term_label]',
    cbt_exams: 'id, tenant_id, class_arm_id, subject_id, status, updated_at',
    cbt_attempts: 'id, tenant_id, exam_id, student_id, status, updated_at, [tenant_id+exam_id]',
    fee_structures: 'id, tenant_id, class_arm_id, academic_year, term_label, updated_at, [tenant_id+academic_year+term_label]',
    bursary_ledger_entries: 'id, tenant_id, student_id, entry_type, academic_year, term_label, receipt_no, created_at_ms, updated_at, [tenant_id+student_id]',
    terminal_devices: 'id, tenant_id, device_fingerprint, updated_at',
    sync_outbox: 'mutation_id, tenant_id, module_slug, entity_table, client_timestamp',
    sync_errors: 'mutation_id, tenant_id, created_at',
    notifications: 'id, tenant_id, user_id, category, read, created_at, [tenant_id+created_at]',
    meta: 'key'
});

db.version(6).stores({
    tenants: 'id, subdomain',
    staff_terminals: 'id, tenant_id, staff_or_student_code, role, [tenant_id+staff_or_student_code]',
    class_arms: 'id, tenant_id, stage_name, level_name, updated_at, [tenant_id+level_name]',
    subjects: 'id, tenant_id, code, updated_at, [tenant_id+code]',
    students: 'id, tenant_id, admission_no, class_arm_id, status, updated_at, [tenant_id+class_arm_id]',
    assessments: 'id, tenant_id, student_id, class_arm_id, subject_id, academic_year, term_label, updated_at, [tenant_id+class_arm_id+subject_id+term_label], [tenant_id+academic_year+term_label], [tenant_id+class_arm_id+subject_id+academic_year+term_label]',
    attendance_logs: 'id, tenant_id, student_id, class_arm_id, attendance_date, updated_at, [tenant_id+class_arm_id+attendance_date]',
    report_card_remarks: 'id, tenant_id, student_id, class_arm_id, academic_year, term_label, updated_at, [tenant_id+academic_year+term_label]',
    cbt_exams: 'id, tenant_id, class_arm_id, subject_id, academic_year, term_label, status, updated_at, [tenant_id+academic_year+term_label]',
    cbt_attempts: 'id, tenant_id, exam_id, student_id, status, updated_at, [tenant_id+exam_id]',
    fee_structures: 'id, tenant_id, class_arm_id, academic_year, term_label, updated_at, [tenant_id+academic_year+term_label]',
    bursary_ledger_entries: 'id, tenant_id, student_id, entry_type, academic_year, term_label, receipt_no, created_at_ms, updated_at, [tenant_id+academic_year+term_label], [tenant_id+student_id]',
    terminal_devices: 'id, tenant_id, device_fingerprint, updated_at',
    sync_outbox: 'mutation_id, tenant_id, module_slug, entity_table, client_timestamp',
    sync_errors: 'mutation_id, tenant_id, created_at',
    notifications: 'id, tenant_id, user_id, category, read, created_at, [tenant_id+created_at]',
    meta: 'key'
});

// Version 7: Single-Tenant Bursary Stores (zero tenant_id scoping) + Raw HTML Templates
db.version(7).stores({
    tenants: 'id, subdomain',
    staff_terminals: 'id, tenant_id, staff_or_student_code, role, [tenant_id+staff_or_student_code]',
    class_arms: 'id, tenant_id, stage_name, level_name, updated_at, [tenant_id+level_name]',
    subjects: 'id, tenant_id, code, updated_at, [tenant_id+code]',
    students: 'id, tenant_id, admission_no, class_arm_id, status, updated_at, [tenant_id+class_arm_id]',
    assessments: 'id, tenant_id, student_id, class_arm_id, subject_id, academic_year, term_label, updated_at, [tenant_id+class_arm_id+subject_id+term_label], [tenant_id+academic_year+term_label], [tenant_id+class_arm_id+subject_id+academic_year+term_label]',
    attendance_logs: 'id, tenant_id, student_id, class_arm_id, attendance_date, updated_at, [tenant_id+class_arm_id+attendance_date]',
    report_card_remarks: 'id, tenant_id, student_id, class_arm_id, academic_year, term_label, updated_at, [tenant_id+academic_year+term_label]',
    cbt_exams: 'id, tenant_id, class_arm_id, subject_id, academic_year, term_label, status, updated_at, [tenant_id+academic_year+term_label]',
    cbt_attempts: 'id, tenant_id, exam_id, student_id, status, updated_at, [tenant_id+exam_id]',
    fee_structures: 'id, class_arm_id, academic_year, term_label, updated_at, [academic_year+term_label]',
    bursary_ledger_entries: 'id, student_id, entry_type, academic_year, term_label, receipt_no, created_at_ms, updated_at, [academic_year+term_label]',
    bursary_document_templates: 'id, template_type, is_default, updated_at',
    terminal_devices: 'id, tenant_id, device_fingerprint, updated_at',
    sync_outbox: 'mutation_id, tenant_id, module_slug, entity_table, client_timestamp',
    sync_errors: 'mutation_id, tenant_id, created_at',
    notifications: 'id, tenant_id, user_id, category, read, created_at, [tenant_id+created_at]',
    meta: 'key'
});

function normalizeRow(tableName, row) {
    const clean = { ...row };
    if ('updated_at' in clean) clean.updated_at = Number(clean.updated_at) || 0;
    if ('is_deleted' in clean) clean.is_deleted = Number(clean.is_deleted) ? 1 : 0;
    if (tableName === 'assessments') {
        clean.total_score = Number(clean.total_score) || 0;
        if (typeof clean.scores_json === 'string') {
            try { clean.scores_json = JSON.parse(clean.scores_json); } catch { clean.scores_json = {}; }
        }
    }
    if (tableName === 'fee_structures' || tableName === 'bursary_ledger_entries' || tableName === 'bursary_document_templates') {
        delete clean.tenant_id;
    }
    if (tableName === 'fee_structures' || tableName === 'bursary_ledger_entries') {
        clean.amount = Math.round((Number(clean.amount) || 0) * 100) / 100;
    }
    if (tableName === 'fee_structures') {
        clean.category = clean.category || 'tuition';
        clean.is_mandatory = clean.is_mandatory === undefined ? 1 : (Number(clean.is_mandatory) ? 1 : 0);
        clean.late_fee_amount = Math.round((Number(clean.late_fee_amount) || 0) * 100) / 100;
        clean.discount_pct = Math.round((Number(clean.discount_pct) || 0) * 100) / 100;
    }
    if (tableName === 'bursary_ledger_entries') {
        clean.created_at_ms = Number(clean.created_at_ms) || clean.updated_at || Date.now();
    }
    if (tableName === 'bursary_document_templates') {
        clean.is_default = Number(clean.is_default) ? 1 : 0;
        clean.raw_html = String(clean.raw_html || '')
            .replace(/<\s*(script|iframe|object|embed|applet)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
            .replace(/\s+on[a-z0-9_]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
            .replace(/(?:javascript|vbscript)\s*:/gi, 'blocked:');
    }
    if (tableName === 'class_arms') {
        clean.capacity = Number(clean.capacity) || 40;
    }
    if (tableName === 'terminal_devices') {
        clean.is_authorized = Number(clean.is_authorized) ? 1 : 0;
        clean.last_seen_at = Number(clean.last_seen_at) || clean.updated_at || Date.now();
    }
    if (tableName === 'cbt_exams') {
        clean.duration_minutes = Number(clean.duration_minutes) || 30;
        clean.max_gradebook_score = Number(clean.max_gradebook_score) || 60;
        clean.randomize_questions = Number(clean.randomize_questions) ? 1 : 0;
        if (typeof clean.questions_json === 'string') {
            try { clean.questions_json = JSON.parse(clean.questions_json); } catch { clean.questions_json = []; }
        }
    }
    if (tableName === 'cbt_attempts') {
        clean.objective_score = Number(clean.objective_score) || 0;
        clean.manual_score = Number(clean.manual_score) || 0;
        clean.max_score = Number(clean.max_score) || 100;
        clean.scaled_score = Number(clean.scaled_score) || 0;
        clean.started_at_ms = Number(clean.started_at_ms) || 0;
        clean.submitted_at_ms = clean.submitted_at_ms ? Number(clean.submitted_at_ms) : null;
        if (typeof clean.answers_json === 'string') {
            try { clean.answers_json = JSON.parse(clean.answers_json); } catch { clean.answers_json = {}; }
        }
    }
    return clean;
}

/**
 * Hydrate local IndexedDB with verified tenant configuration, staff PIN hashes,
 * academic snapshot, bursary snapshot, CBT exams, and terminal devices.
 */
export async function cacheTenantBootstrap(tenantPayload, serverTimeMs = null) {
    const tables = [
        db.tenants,
        db.staff_terminals,
        db.class_arms,
        db.subjects,
        db.students,
        db.assessments,
        db.attendance_logs,
        db.report_card_remarks,
        db.cbt_exams,
        db.cbt_attempts,
        db.fee_structures,
        db.bursary_ledger_entries,
        db.bursary_document_templates,
        db.terminal_devices,
        db.meta
    ];

    await db.transaction('rw', tables, async () => {
        await db.tenants.put({
            id: tenantPayload.id,
            subdomain: tenantPayload.subdomain,
            school_name: tenantPayload.school_name,
            theme: tenantPayload.theme || {},
            plan: tenantPayload.plan || { slug: 'starter', name: 'Starter', allowed_modules: [] },
            document_branding: tenantPayload.document_branding || {},
            website_config: tenantPayload.website_config || {},
            general_config: tenantPayload.general_config || {},
            onboarding_status: tenantPayload.onboarding_status || { completed: false },
            academic_structure: tenantPayload.academic_structure || { sections: [], promotion_matrix: [] },
            curriculum: tenantPayload.curriculum,
            available_curricula: tenantPayload.available_curricula || [],
            tenant_roles: tenantPayload.tenant_roles || [],
            platform_banners: tenantPayload.platform_banners || [],
            modules: tenantPayload.modules || [],
            marketplace_catalog: tenantPayload.marketplace_catalog || [],
            cached_at: Date.now()
        });

        if (Array.isArray(tenantPayload.shared_terminal_staff)) {
            await db.staff_terminals.where('tenant_id').equals(tenantPayload.id).delete();
            const staffRows = tenantPayload.shared_terminal_staff.map((staff) => ({
                ...staff,
                tenant_id: tenantPayload.id
            }));
            if (staffRows.length > 0) {
                await db.staff_terminals.bulkPut(staffRows);
            }
        }

        const acad = tenantPayload.academic_snapshot || {};
        for (const tbl of ['class_arms', 'subjects', 'students', 'assessments', 'attendance_logs', 'report_card_remarks', 'cbt_exams', 'cbt_attempts', 'terminal_devices']) {
            if (Array.isArray(acad[tbl]) && acad[tbl].length > 0) {
                await db[tbl].bulkPut(acad[tbl].map((r) => normalizeRow(tbl, r)));
            }
        }

        const burs = tenantPayload.bursary_snapshot || {};
        for (const tbl of ['fee_structures', 'bursary_ledger_entries', 'bursary_document_templates']) {
            if (Array.isArray(burs[tbl]) && burs[tbl].length > 0) {
                await db[tbl].bulkPut(burs[tbl].map((r) => normalizeRow(tbl, r)));
            }
        }

        if (Array.isArray(tenantPayload.terminal_devices) && tenantPayload.terminal_devices.length > 0) {
            await db.terminal_devices.bulkPut(
                tenantPayload.terminal_devices.map((r) => normalizeRow('terminal_devices', r))
            );
        }

        if (serverTimeMs) {
            await db.meta.put({ key: `cursor_${tenantPayload.id}`, value: Number(serverTimeMs) });
        }
    });
}

/**
 * Merge bi-directional sync server deltas into local IndexedDB stores
 */
export async function applyServerDeltas(deltas) {
    if (!deltas || typeof deltas !== 'object') return;

    const entityTables = [
        'class_arms',
        'subjects',
        'students',
        'assessments',
        'attendance_logs',
        'report_card_remarks',
        'cbt_exams',
        'cbt_attempts',
        'fee_structures',
        'bursary_ledger_entries',
        'bursary_document_templates',
        'terminal_devices'
    ];

    const tablesToLock = entityTables
        .filter((name) => Array.isArray(deltas[name]) && deltas[name].length > 0)
        .map((name) => db[name]);

    if (tablesToLock.length === 0) return;

    await db.transaction('rw', tablesToLock, async () => {
        for (const name of entityTables) {
            const rows = deltas[name];
            if (!Array.isArray(rows) || rows.length === 0) continue;
            await db[name].bulkPut(rows.map((r) => normalizeRow(name, r)));
        }
    });
}

/**
 * Bulk-upsert single-tenant Bursary snapshot directly into IndexedDB via Dexie `bulkPut()`.
 */
export async function bulkUpsertBursarySnapshot(snapshot) {
    if (!snapshot || typeof snapshot !== 'object') return;
    await db.transaction(
        'rw',
        db.fee_structures,
        db.bursary_ledger_entries,
        db.bursary_document_templates,
        async () => {
            if (Array.isArray(snapshot.fee_structures) && snapshot.fee_structures.length > 0) {
                await db.fee_structures.bulkPut(
                    snapshot.fee_structures.map((r) => normalizeRow('fee_structures', r))
                );
            }
            if (Array.isArray(snapshot.bursary_ledger_entries) && snapshot.bursary_ledger_entries.length > 0) {
                await db.bursary_ledger_entries.bulkPut(
                    snapshot.bursary_ledger_entries.map((r) => normalizeRow('bursary_ledger_entries', r))
                );
            }
            if (Array.isArray(snapshot.bursary_document_templates) && snapshot.bursary_document_templates.length > 0) {
                await db.bursary_document_templates.bulkPut(
                    snapshot.bursary_document_templates.map((r) => normalizeRow('bursary_document_templates', r))
                );
            }
        }
    );
}

export async function applySyncDeltas(deltas) {
    return applyServerDeltas(deltas);
}

export async function getCachedTenantBySubdomain(subdomain) {
    return db.tenants.where('subdomain').equals(subdomain).first();
}

export async function getMeta(key, defaultValue = null) {
    const rec = await db.meta.get(key);
    return rec !== undefined ? rec.value : defaultValue;
}

export async function setMeta(key, value) {
    await db.meta.put({ key, value, updated_at: Date.now() });
    return value;
}

export async function deleteMeta(key) {
    await db.meta.delete(key);
}
