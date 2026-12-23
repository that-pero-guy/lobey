import { db } from '../db.js';
import {
    enqueueMutation,
    flushSyncQueue,
    getOutboxItems,
    getSyncErrors,
    retrySyncError,
    dismissSyncError,
    getLastSyncTime
} from '../sync.js';
import { escapeHtml, formatCurrency, renderEmptyState, setButtonLoading, renderCollapsibleSection, bindCollapsibleSections } from '../ui/components.js';
import { toast, confirmDialog } from '../ui/notifications.js';
import { renderIcon } from '../ui/icons.js';
import { openMenu } from '../ui/overlays.js';
import { bindFileDropzone } from '../ui/drag-drop.js';
import { hasCapability } from './staff-rbac.js';
import { getAuthHeaders } from '../api-client.js';
import { runAutonomousCopilot, getCopilotWebhookUrl, setCopilotWebhookUrl } from './copilot-client.js';
import {
    ENTITY_SCHEMAS,
    parseDelimitedText,
    parseUploadedFile,
    classifyDataset,
    autoMapColumns,
    transformRecord,
    buildMaskedSchemaSummary,
    generateClientSqlDump
} from './migration-engine.js';
import { renderAiConfigAssistant } from './ai-config-assistant.js';

function csvCell(val) {
    const str = String(val ?? '');
    return /[",\n\r]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

function triggerDownload(filename, content, mimeType) {
    const blob = content instanceof Blob ? content : new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
}

function buildAuthHeaders(tenantId, operator) {
    return getAuthHeaders(tenantId, operator, { 'Content-Type': 'application/json' });
}

function formatBytes(bytes) {
    const n = Number(bytes || 0);
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Smart Data Migration (CSV/TSV/JSON/SQL/XLSX), Self-Service Portability Exports,
 * AI Configuration Runner & Sync Conflict Inspector (/data-tools)
 */
export async function renderDataToolsModule(container, { tenant, operator, initialTab = 'import' }) {
    let activeTab = ['import', 'export', 'ai-config', 'sync'].includes(initialTab) ? initialTab : 'import';

    // Multi-format migration state
    let parsedUpload = null;     // { format, filename, size, isLobeyArchive, datasets: [...] }
    let stagedRawFile = null;
    let activeDatasetIdx = 0;
    let datasetStates = [];      // [{ entity, confidence, mapping, aiNote, included }]
    let duplicatePolicy = 'skip';
    let usedAiMapping = false;
    let migrationBatches = [];
    let exportHistory = [];
    let copilotWebhookUrl = getCopilotWebhookUrl(tenant?.id);

    const currency = tenant.plan?.currency || 'NGN';
    const canImportExport = hasCapability(operator, 'can_import_export_data');
    const authHeaders = () => buildAuthHeaders(tenant.id, operator);

    async function loadServerLogs() {
        if (!navigator.onLine || !canImportExport) return;
        try {
            const [bRes, eRes] = await Promise.all([
                fetch('/api/v1/migration/batches', { headers: authHeaders() }).then((r) => r.ok ? r.json() : null).catch(() => null),
                fetch('/api/v1/data/export-history', { headers: authHeaders() }).then((r) => r.ok ? r.json() : null).catch(() => null)
            ]);
            if (Array.isArray(bRes?.batches)) migrationBatches = bRes.batches;
            if (Array.isArray(eRes?.exports)) exportHistory = eRes.exports;
        } catch {
            // Offline/ignore
        }
    }

    function initParsedDatasets(upload) {
        parsedUpload = upload;
        activeDatasetIdx = 0;
        usedAiMapping = false;
        datasetStates = (upload.datasets || []).map((ds) => {
            const cls = classifyDataset(ds);
            const mapping = autoMapColumns(ds.headers || [], ds.records || [], cls.entity);
            return {
                entity: cls.entity,
                confidence: cls.confidence,
                mapping,
                aiNote: '',
                included: true
            };
        });
    }

    function validateDatasetRows(ds, dsState, { existingAdmNos, existingArmKeys }) {
        const entity = dsState.entity;
        const mapping = dsState.mapping || {};
        const seenAdm = new Set();

        return (ds.records || []).map((rec, idx) => {
            const norm = transformRecord(rec, mapping, entity);
            const issues = [];
            let isDup = false;
            let armMissing = false;

            if (entity === 'students') {
                if (!norm.first_name || !norm.last_name) issues.push('Missing student name');
                const isDupFile = norm.admission_no !== '' && seenAdm.has(norm.admission_no);
                const isDupDb = norm.admission_no !== '' && existingAdmNos.has(norm.admission_no);
                if (norm.admission_no) seenAdm.add(norm.admission_no);
                if (isDupFile) { issues.push('Duplicate in file'); isDup = true; }
                else if (isDupDb) {
                    isDup = true;
                    issues.push(duplicatePolicy === 'skip' ? 'Exists (will skip)' : 'Exists (will update)');
                }
                armMissing = !existingArmKeys.has(`${norm.class_level}|${norm.arm}`.toLowerCase());
                const valid = Boolean(norm.first_name && norm.last_name && !isDupFile && (!isDupDb || duplicatePolicy === 'update'));
                return { rowNum: idx + 2, norm, issues, valid, isDup, armMissing };
            }

            if (entity === 'class_arms') {
                if (!norm.level_name) issues.push('Missing class level');
                return { rowNum: idx + 2, norm, issues, valid: Boolean(norm.level_name), isDup: false, armMissing: false };
            }

            if (entity === 'subjects') {
                if (!norm.name && !norm.code) issues.push('Missing subject name/code');
                return { rowNum: idx + 2, norm, issues, valid: Boolean(norm.name || norm.code), isDup: false, armMissing: false };
            }

            if (entity === 'fee_structures') {
                if (!norm.title) issues.push('Missing fee title');
                if (!(norm.amount > 0)) issues.push('Amount must be > 0');
                return { rowNum: idx + 2, norm, issues, valid: Boolean(norm.title && norm.amount > 0), isDup: false, armMissing: false };
            }

            if (entity === 'assessments') {
                if (!norm.admission_no) issues.push('Missing admission_no');
                if (!norm.subject_code) issues.push('Missing subject');
                return { rowNum: idx + 2, norm, issues, valid: Boolean(norm.admission_no && norm.subject_code), isDup: false, armMissing: false };
            }

            if (entity === 'bursary_ledger_entries') {
                if (!norm.admission_no) issues.push('Missing admission_no');
                if (!(norm.amount > 0)) issues.push('Amount must be > 0');
                return { rowNum: idx + 2, norm, issues, valid: Boolean(norm.admission_no && norm.amount > 0), isDup: false, armMissing: false };
            }

            if (entity === 'staff') {
                if (!norm.full_name) issues.push('Missing staff name');
                if (!norm.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(norm.email)) issues.push('Invalid email');
                return { rowNum: idx + 2, norm, issues, valid: Boolean(norm.full_name && norm.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(norm.email)), isDup: false, armMissing: false };
            }

            return { rowNum: idx + 2, norm, issues, valid: true, isDup: false, armMissing: false };
        });
    }

    async function commitOfflineToDexie(entity, validRows, { classArms, students }) {
        const now = Date.now();
        const armLookup = new Map(classArms.map((a) => [`${a.level_name}|${a.arm_label}`.toLowerCase(), a]));
        const existingStuByAdm = new Map(students.map((s) => [String(s.admission_no || '').toUpperCase(), s]));
        let importedCount = 0;
        let createdArms = 0;
        let openingLedgers = 0;
        let nextSeq = students.length + 1;

        if (entity === 'class_arms') {
            for (const { norm } of validRows) {
                const armKey = `${norm.level_name}|${norm.arm_label}`.toLowerCase();
                if (armLookup.has(armKey) && duplicatePolicy === 'skip') continue;
                const existing = armLookup.get(armKey);
                const armRec = {
                    id: existing?.id || crypto.randomUUID(),
                    tenant_id: tenant.id,
                    stage_name: norm.stage_name || 'General',
                    level_name: norm.level_name,
                    arm_label: norm.arm_label || 'A',
                    capacity: norm.capacity || 40,
                    updated_at: now,
                    is_deleted: 0
                };
                await db.class_arms.put(armRec);
                await enqueueMutation({
                    tenantId: tenant.id, userId: operator?.id || 'terminal', moduleSlug: 'core_directory',
                    entityTable: 'class_arms', entityId: armRec.id, action: 'upsert', payload: armRec,
                    label: `Import class ${armRec.level_name} ${armRec.arm_label}`
                });
                armLookup.set(armKey, armRec);
                importedCount++;
            }
            return `Imported ${importedCount} class arm(s) offline.`;
        }

        if (entity === 'subjects') {
            for (const { norm } of validRows) {
                const subRec = {
                    id: crypto.randomUUID(),
                    tenant_id: tenant.id,
                    code: norm.code,
                    name: norm.name,
                    stage_scope: norm.stage_scope || 'ALL',
                    updated_at: now,
                    is_deleted: 0
                };
                await db.subjects.put(subRec);
                await enqueueMutation({
                    tenantId: tenant.id, userId: operator?.id || 'terminal', moduleSlug: 'core_academics',
                    entityTable: 'subjects', entityId: subRec.id, action: 'upsert', payload: subRec,
                    label: `Import subject ${subRec.code}`
                });
                importedCount++;
            }
            return `Imported ${importedCount} subject(s) offline.`;
        }

        if (entity === 'fee_structures') {
            for (const { norm } of validRows) {
                const feeRec = {
                    id: crypto.randomUUID(),
                    tenant_id: tenant.id,
                    class_arm_id: null,
                    academic_year: norm.academic_year || '2026/2027',
                    term_label: norm.term_label || 'First Term',
                    title: norm.title,
                    amount: norm.amount,
                    updated_at: now,
                    is_deleted: 0
                };
                await db.fee_structures.put(feeRec);
                await enqueueMutation({
                    tenantId: tenant.id, userId: operator?.id || 'terminal', moduleSlug: 'bursary_ledger',
                    entityTable: 'fee_structures', entityId: feeRec.id, action: 'upsert', payload: feeRec,
                    label: `Import fee ${feeRec.title}`
                });
                importedCount++;
            }
            return `Imported ${importedCount} fee structure(s) offline.`;
        }

        if (entity === 'students') {
            for (const { norm } of validRows) {
                const armKey = `${norm.class_level}|${norm.arm}`.toLowerCase();
                let armRec = armLookup.get(armKey);
                if (!armRec) {
                    armRec = {
                        id: crypto.randomUUID(),
                        tenant_id: tenant.id,
                        stage_name: 'General',
                        level_name: norm.class_level,
                        arm_label: norm.arm,
                        capacity: 40,
                        updated_at: now,
                        is_deleted: 0
                    };
                    await db.class_arms.put(armRec);
                    await enqueueMutation({
                        tenantId: tenant.id, userId: operator?.id || 'terminal', moduleSlug: 'core_directory',
                        entityTable: 'class_arms', entityId: armRec.id, action: 'upsert', payload: armRec,
                        label: `Create class ${norm.class_level} ${norm.arm}`
                    });
                    armLookup.set(armKey, armRec);
                    createdArms++;
                }

                const existingStu = norm.admission_no ? existingStuByAdm.get(norm.admission_no) : null;
                const finalAdm = norm.admission_no || `STD-${String(nextSeq++).padStart(4, '0')}`;
                const stuRec = {
                    id: existingStu?.id || crypto.randomUUID(),
                    tenant_id: tenant.id,
                    admission_no: finalAdm,
                    first_name: norm.first_name,
                    last_name: norm.last_name,
                    gender: norm.gender,
                    date_of_birth: norm.date_of_birth || existingStu?.date_of_birth || null,
                    class_arm_id: armRec.id,
                    guardian_name: norm.guardian_name || null,
                    guardian_phone: norm.guardian_phone || null,
                    status: norm.status || 'active',
                    updated_at: now,
                    is_deleted: 0
                };
                await db.students.put(stuRec);
                await enqueueMutation({
                    tenantId: tenant.id, userId: operator?.id || 'terminal', moduleSlug: 'core_directory',
                    entityTable: 'students', entityId: stuRec.id, action: 'upsert', payload: stuRec,
                    label: `Import student ${finalAdm}`
                });
                importedCount++;

                if (norm.opening_balance > 0) {
                    const entry = {
                        id: crypto.randomUUID(),
                        tenant_id: tenant.id,
                        student_id: stuRec.id,
                        entry_type: 'debit',
                        amount: norm.opening_balance,
                        academic_year: '2026/2027',
                        term_label: 'Opening Balance',
                        title: 'Historical Brought-Forward Balance (Migration Import)',
                        receipt_no: null,
                        payment_channel: 'invoice',
                        external_reference: `MIG-OPEN-${finalAdm}`,
                        recorded_by: operator?.id || 'terminal',
                        created_at_ms: now,
                        updated_at: now
                    };
                    await db.bursary_ledger_entries.put(entry);
                    await enqueueMutation({
                        tenantId: tenant.id, userId: operator?.id || 'terminal', moduleSlug: 'bursary_ledger',
                        entityTable: 'bursary_ledger_entries', entityId: entry.id, action: 'insert', payload: entry,
                        label: `Opening balance ${finalAdm}`
                    });
                    openingLedgers++;
                }
            }
            return `Imported ${importedCount} student(s), ${createdArms} new arm(s), and ${openingLedgers} opening balance(s) offline.`;
        }

        throw new Error(`Offline import is supported for Students, Class Arms, Subjects, and Fee Structures. Go online to import ${entity}.`);
    }

    async function draw() {
        const [rawArms, rawStudents, rawSubjects, rawAssessments, rawFees, rawLedger, rawAttendance, outbox, syncErrors, lastSync] = await Promise.all([
            db.class_arms.where('tenant_id').equals(tenant.id).toArray(),
            db.students.where('tenant_id').equals(tenant.id).toArray(),
            db.subjects.where('tenant_id').equals(tenant.id).toArray(),
            db.assessments.where('tenant_id').equals(tenant.id).toArray(),
            db.fee_structures.toArray(),
            db.bursary_ledger_entries.toArray(),
            db.attendance_logs.where('tenant_id').equals(tenant.id).toArray(),
            getOutboxItems(tenant.id),
            getSyncErrors(tenant.id),
            getLastSyncTime(tenant.id)
        ]);

        const classArms = rawArms.filter((a) => !a.is_deleted);
        const students = rawStudents.filter((s) => !s.is_deleted);
        const subjects = rawSubjects.filter((s) => !s.is_deleted);
        const assessments = rawAssessments.filter((a) => !a.is_deleted);
        const feeStructures = rawFees.filter((f) => !f.is_deleted);
        const armMap = new Map(classArms.map((a) => [a.id, `${a.level_name} ${a.arm_label}`]));

        const syncPendingTotal = outbox.length + syncErrors.length;
        const dtTools = [
            { id: 'import', label: 'Smart Migration', subtitle: 'Import CSV, TSV, JSON, SQL & XLSX', icon: 'upload' },
            { id: 'export', label: 'Data Downloads', subtitle: 'Download ZIP CSVs, JSON & SQL dumps', icon: 'download' },
            { id: 'ai-config', label: 'AI Config Runner', subtitle: 'Configure school settings with AI + Undo', icon: 'sparkles' },
            { id: 'sync', label: 'Sync Inspector', subtitle: 'Outbox queue & error recovery', icon: 'data-tools', badge: syncPendingTotal > 0 ? String(syncPendingTotal) : '' }
        ];
        const curDtTool = dtTools.find((t) => t.id === activeTab) || dtTools[0];

        container.innerHTML = `
            <div class="d-flex flex-wrap justify-content-between align-items-end gap-3 mb-4">
                <div>
                    <h1 class="font-editorial display-6 text-white mb-0">Data Tools, AI Migration &amp; Exports</h1>
                </div>
                <div class="d-flex flex-wrap gap-2 align-items-center">
                    <div class="d-none d-lg-flex gap-1">
                        ${dtTools.map((t) => `
                            <button type="button" class="btn ${activeTab === t.id ? 'btn-primary-minimal' : 'btn-ghost-minimal'} btn-sm dt-quick-tab" data-tab="${t.id}">
                                ${escapeHtml(t.label)}${t.badge ? ` <span class="badge badge-warning ms-1">${escapeHtml(t.badge)}</span>` : ''}
                            </button>
                        `).join('')}
                    </div>
                    <button type="button" id="dt-tool-menu-btn" class="lobey-menu-trigger d-lg-none" aria-haspopup="menu" aria-expanded="false">
                        ${renderIcon(curDtTool.icon, { size: 15 })}
                        <span>${escapeHtml(curDtTool.label)}</span>
                        ${syncPendingTotal > 0 ? `<span class="lobey-pill text-warning tabular-nums">${syncPendingTotal}</span>` : ''}
                        <span class="lobey-menu-caret">${renderIcon('chevron-down', { size: 13 })}</span>
                    </button>
                </div>
            </div>

            <div id="dt-body"></div>
        `;

        container.querySelectorAll('.dt-quick-tab').forEach((btn) => {
            btn.addEventListener('click', () => {
                activeTab = btn.dataset.tab;
                draw();
            });
        });

        container.querySelector('#dt-tool-menu-btn')?.addEventListener('click', (e) => {
            openMenu({
                trigger: e.currentTarget,
                width: 264,
                items: [
                    { type: 'label', label: 'Data, AI & Sync Utilities' },
                    ...dtTools.map((t) => ({
                        label: t.label,
                        subtitle: t.subtitle,
                        icon: t.icon,
                        badge: t.badge || '',
                        active: activeTab === t.id,
                        onSelect: () => { activeTab = t.id; draw(); }
                    }))
                ]
            });
        });

        const body = container.querySelector('#dt-body');

        // ====================================================================
        // TAB 1: SMART MULTI-FORMAT MIGRATION (CSV / TSV / JSON / SQL / XLSX)
        // ====================================================================
        if (activeTab === 'import') {
            if (!canImportExport) {
                body.innerHTML = renderEmptyState({
                    icon: 'fa-solid fa-lock',
                    title: 'Migration permission required',
                    description: 'Ask a school administrator to grant the "Bulk CSV Import & Data Exports" capability in Staff & RBAC.'
                });
                return;
            }

            const existingAdmNos = new Set(students.map((s) => String(s.admission_no || '').toUpperCase()));
            const existingArmKeys = new Set(classArms.map((a) => `${a.level_name}|${a.arm_label}`.toLowerCase()));

            const curDataset = parsedUpload?.datasets?.[activeDatasetIdx] || null;
            const curState = datasetStates[activeDatasetIdx] || null;
            const curSchema = curState ? (ENTITY_SCHEMAS[curState.entity] || ENTITY_SCHEMAS.students) : null;

            const validationRows = (curDataset && curState)
                ? validateDatasetRows(curDataset, curState, { existingAdmNos, existingArmKeys })
                : [];
            const readyCount = validationRows.filter((r) => r.valid).length;
            const issueCount = validationRows.filter((r) => r.issues.length > 0).length;

            const totalSelectedDatasets = datasetStates.filter((s) => s.included).length;

            body.innerHTML = `
                <div class="surface-card p-4 mb-4">
                    <div class="d-flex flex-wrap justify-content-between align-items-center gap-3 mb-3">
                        <div>
                            <h2 class="h6 fw-semibold text-white mb-1">Universal School Data Migrator (CSV, TSV, JSON, SQL &amp; Excel)</h2>
                            <p class="small text-muted-ink mb-0">
                                Deterministic auto-mapping runs locally offline. SQL dumps are parsed read-only (never executed).
                                Optional Gemini AI schema mapping masks personal student info before analysis.
                            </p>
                        </div>
                        <div class="d-flex flex-wrap gap-2">
                            <button type="button" id="dt-dl-template" class="btn btn-ghost-minimal btn-sm">
                                <i class="fa-solid fa-download me-1" aria-hidden="true"></i> Sample CSV
                            </button>
                            <button type="button" id="dt-dl-json-template" class="btn btn-ghost-minimal btn-sm">
                                <i class="fa-solid fa-code me-1" aria-hidden="true"></i> Sample JSON
                            </button>
                        </div>
                    </div>

                    <div class="row g-3 align-items-end">
                        <div class="col-md-8">
                            <label class="lobey-label">Upload Migration JSON or Source File (.csv, .tsv, .json, .sql, .xlsx)</label>
                            <div class="lobey-dropzone" id="dt-file-dropzone" tabindex="0" role="button" aria-label="Drag and drop or click to upload data file">
                                <input type="file" id="dt-mig-file" accept=".csv,.tsv,.txt,.json,.ndjson,.sql,.xlsx" class="d-none" />
                                <div class="lobey-dropzone-thumb ${parsedUpload ? 'is-success' : ''}">
                                    <i class="fa-solid ${parsedUpload ? 'fa-file-circle-check' : 'fa-cloud-arrow-up'}" aria-hidden="true"></i>
                                </div>
                                <div class="flex-grow-1 min-w-0">
                                    <div class="small fw-medium text-white text-truncate">
                                        ${parsedUpload
                                            ? `${escapeHtml(parsedUpload.filename)} <span class="lobey-pill ms-1 text-uppercase">${escapeHtml(parsedUpload.format)}</span>`
                                            : 'Drag &amp; drop CSV, TSV, JSON, SQL dump, or Excel (.xlsx)'}
                                    </div>
                                    <div class="text-subtle-ink" style="font-size:0.72rem;">
                                        ${parsedUpload
                                            ? `${parsedUpload.datasets.length} table(s)/sheet(s) detected \u00b7 ${formatBytes(parsedUpload.size)}${parsedUpload.isLobeyArchive ? ' \u00b7 Lobey Native Archive' : ''} \u00b7 Drop another to replace`
                                            : 'Choose a school migration JSON or spreadsheet \u00b7 Up to 15 MB \u00b7 CSV, TSV, JSON, SQL & Excel'}
                                    </div>
                                </div>
                                ${parsedUpload ? `
                                    <button type="button" id="dt-file-clear" data-dropzone-clear class="btn btn-ghost-minimal btn-sm py-1 px-2" title="Clear file">
                                        <i class="fa-solid fa-xmark" aria-hidden="true"></i>
                                    </button>
                                ` : ''}
                            </div>
                        </div>
                        <div class="col-md-4">
                            <label class="lobey-label">Duplicate Record Policy</label>
                            <select id="dt-dup-policy" class="form-select lobey-input">
                                <option value="skip" ${duplicatePolicy === 'skip' ? 'selected' : ''}>Skip existing matching records</option>
                                <option value="update" ${duplicatePolicy === 'update' ? 'selected' : ''}>Update existing matching records</option>
                            </select>
                        </div>
                    </div>
                    <div class="row g-3 align-items-end mt-1">
                        <div class="col-md-9">
                            <label class="lobey-label" for="dt-n8n-webhook">N8N Production Webhook URL</label>
                            <input type="url" id="dt-n8n-webhook" class="form-control lobey-input" value="${escapeHtml(copilotWebhookUrl)}" placeholder="https://n8n.example.com/webhook/..." autocomplete="url" />
                        </div>
                        <div class="col-md-3">
                            <button type="button" id="dt-save-n8n-webhook" class="btn btn-ghost-minimal btn-sm w-100">
                                <i class="fa-solid fa-link me-1" aria-hidden="true"></i>Save Production Webhook
                            </button>
                        </div>
                    </div>
                </div>

                ${parsedUpload && curDataset && curState ? `
                    ${parsedUpload.datasets.length > 1 ? `
                        <div class="surface-card p-3 mb-4">
                            <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
                                <span class="lobey-label mb-0">Detected Tables / Sheets (${parsedUpload.datasets.length})</span>
                                <span class="small text-subtle-ink">${totalSelectedDatasets} selected for commit</span>
                            </div>
                            <div class="d-flex flex-wrap gap-2">
                                ${parsedUpload.datasets.map((ds, i) => {
                                    const st = datasetStates[i];
                                    const active = i === activeDatasetIdx;
                                    return `
                                        <div class="d-inline-flex align-items-center gap-2 px-3 py-1 rounded-pill border ${active ? 'border-info text-white' : 'border-secondary border-opacity-25 text-muted-ink'}" style="background: rgba(255,255,255,0.03);">
                                            <input type="checkbox" class="form-check-input mt-0 dt-ds-include" data-ds-idx="${i}" ${st.included ? 'checked' : ''} title="Include table in commit" />
                                            <button type="button" class="btn btn-link btn-sm p-0 text-decoration-none ${active ? 'text-white fw-semibold' : 'text-muted-ink'} dt-ds-select" data-ds-idx="${i}">
                                                ${escapeHtml(ds.name)} <span class="text-subtle-ink">(${ds.records.length})</span>
                                            </button>
                                        </div>
                                    `;
                                }).join('')}
                            </div>
                        </div>
                    ` : ''}

                    <div class="lobey-collapsible-stack mb-4">
                        ${renderCollapsibleSection({
                            id: 'dt-sec-mapping',
                            title: `Schema & Column Mapping \u2014 ${curDataset.name}`,
                            subtitle: `Auto-classified as ${curSchema.label} (${Math.round((curState.confidence || 0.8) * 100)}% match)${curState.aiNote ? ` \u00b7 ${curState.aiNote}` : ''}`,
                            icon: 'fa-solid fa-table-columns',
                            open: true,
                            bodyHtml: `
                                <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3 pb-3 border-bottom border-secondary border-opacity-10">
                                    <div class="small text-muted-ink">
                                        Target entity model and AI assisted column association
                                    </div>
                                    <div class="d-flex flex-wrap gap-2 align-items-center">
                                        <select id="dt-entity-sel" class="form-select form-select-sm lobey-input" style="min-width: 210px;">
                                            ${Object.entries(ENTITY_SCHEMAS).map(([k, s]) => `<option value="${k}" ${curState.entity === k ? 'selected' : ''}>Target: ${escapeHtml(s.label)}</option>`).join('')}
                                        </select>
                                        <button type="button" id="dt-ai-map-btn" class="btn btn-ghost-minimal btn-sm" ${!navigator.onLine ? 'disabled' : ''} title="Sends only headers & 4 anonymized sample rows">
                                            <i class="fa-solid fa-wand-magic-sparkles me-1 text-info" aria-hidden="true"></i>Ask AI to Auto-Map
                                        </button>
                                    </div>
                                </div>
                                <div class="row g-2">
                                    ${curSchema.fields.map((f) => `
                                        <div class="col-sm-6 col-md-4">
                                            <label class="lobey-label">${escapeHtml(f.label)}</label>
                                            <select class="form-select form-select-sm lobey-input dt-map-sel" data-fkey="${f.key}">
                                                <option value="">\u2014 Ignore / Auto \u2014</option>
                                                ${curDataset.headers.map((h) => `<option value="${escapeHtml(h)}" ${curState.mapping[f.key] === h ? 'selected' : ''}>${escapeHtml(h)}</option>`).join('')}
                                            </select>
                                        </div>
                                    `).join('')}
                                </div>
                            `
                        })}

                        ${renderCollapsibleSection({
                            id: 'dt-sec-preview',
                            title: `Validation Preview & Staged Commit (${validationRows.length} rows)`,
                            subtitle: `${readyCount} ready \u00b7 ${issueCount} warning(s) in ${curDataset.name}`,
                            icon: 'fa-solid fa-list-check',
                            open: true,
                            badgeHtml: readyCount === validationRows.length
                                ? `<span class="lobey-pill text-success">${readyCount} Ready</span>`
                                : `<span class="lobey-pill text-warning">${issueCount} Warnings</span>`,
                            bodyHtml: `
                                <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
                                    <div class="small text-muted-ink">
                                        Previewing <strong class="text-white">${validationRows.length}</strong> rows in <strong>${escapeHtml(curDataset.name)}</strong> \u00b7
                                        <strong class="text-success">${readyCount} ready</strong> \u00b7
                                        <strong class="text-warning">${issueCount} warning(s)</strong>
                                    </div>
                                    <div class="d-flex flex-wrap gap-2">
                                        ${!navigator.onLine ? `
                                            <button type="button" id="dt-commit-offline" class="btn btn-primary-minimal btn-sm px-4" ${readyCount === 0 ? 'disabled' : ''}>
                                                <i class="fa-solid fa-database me-1" aria-hidden="true"></i> Import ${readyCount} Row(s) Offline
                                            </button>
                                        ` : `
                                            ${stagedRawFile ? `
                                                <button type="button" id="dt-copilot-onboard" class="btn btn-outline-primary btn-sm px-3">
                                                    <i class="fa-solid fa-wand-magic-sparkles me-1" aria-hidden="true"></i> Onboard with Autonomous Co-Pilot (150 Prepaid Tokens)
                                                </button>
                                            ` : ''}
                                            <button type="button" id="dt-commit-server" class="btn btn-primary-minimal btn-sm px-4" ${totalSelectedDatasets === 0 ? 'disabled' : ''}>
                                                <i class="fa-solid fa-cloud-arrow-up me-1" aria-hidden="true"></i> Commit Migration (${totalSelectedDatasets} Table${totalSelectedDatasets === 1 ? '' : 's'})
                                            </button>
                                        `}
                                    </div>
                                </div>

                                <div class="table-responsive" style="max-height: 360px; overflow-y:auto;">
                                    <table class="lobey-table">
                                        <thead>
                                            <tr>
                                                <th>Row</th>
                                                <th>Normalized Preview</th>
                                                <th>Status</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            ${validationRows.slice(0, 60).map((r) => `
                                                <tr>
                                                    <td class="font-mono-subtle text-subtle-ink">${r.rowNum}</td>
                                                    <td class="small text-white">
                                                        ${formatPreviewCell(curState.entity, r.norm, currency, r.armMissing)}
                                                    </td>
                                                    <td>
                                                        ${r.issues.length === 0
                                                            ? `<span class="text-success small"><i class="fa-solid fa-check me-1"></i>Ready</span>`
                                                            : `<span class="text-warning small">${escapeHtml(r.issues.join('; '))}</span>`}
                                                    </td>
                                                </tr>
                                            `).join('')}
                                        </tbody>
                                    </table>
                                </div>
                            `
                        })}
                    </div>
                ` : ''}

                ${renderCollapsibleSection({
                    id: 'dt-sec-batches',
                    title: `Migration Batch History & Rollback (${migrationBatches.length})`,
                    subtitle: 'Audit log and atomic rollback of all server-committed migration runs',
                    icon: 'fa-solid fa-clock-rotate-left',
                    open: migrationBatches.length > 0,
                    badgeHtml: migrationBatches.length > 0 ? `<span class="lobey-pill">${migrationBatches.length} Batches</span>` : '',
                    bodyHtml: `
                        <div class="d-flex justify-content-end mb-3">
                            <button type="button" id="dt-refresh-batches" class="btn btn-ghost-minimal btn-sm py-1 px-2" ${!navigator.onLine ? 'disabled' : ''}>
                                <i class="fa-solid fa-rotate me-1" aria-hidden="true"></i> Refresh
                            </button>
                        </div>
                        ${migrationBatches.length === 0 ? `
                            <div class="small text-muted-ink">No server-committed migration batches recorded yet.</div>
                        ` : `
                            <div class="table-responsive">
                                <table class="lobey-table">
                                    <thead>
                                        <tr>
                                            <th>File &amp; Format</th>
                                            <th>Imported / Updated / Skipped</th>
                                            <th>Status</th>
                                            <th>Date</th>
                                            <th class="text-end">Action</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        ${migrationBatches.map((b) => `
                                            <tr>
                                                <td>
                                                    <div class="small text-white fw-medium">${escapeHtml(b.source_filename)}</div>
                                                    <div class="text-subtle-ink" style="font-size:0.72rem;">
                                                        <span class="text-uppercase">${escapeHtml(b.source_format)}</span>
                                                        ${b.used_ai_mapping ? ' \u00b7 <span class="text-info">AI Mapped</span>' : ''}
                                                        \u00b7 ${escapeHtml(b.created_by_name || 'Admin')}
                                                    </div>
                                                </td>
                                                <td class="font-mono-subtle small">
                                                    <span class="text-success">+${b.rows_imported}</span> /
                                                    <span class="text-info">~${b.rows_updated}</span> /
                                                    <span class="text-subtle-ink">${b.rows_skipped}</span>
                                                </td>
                                                <td>
                                                    <span class="lobey-pill ${b.status === 'committed' ? 'text-success' : 'text-warning'}">${escapeHtml(b.status)}</span>
                                                </td>
                                                <td class="small text-muted-ink">${escapeHtml(String(b.created_at || ''))}</td>
                                                <td class="text-end">
                                                    ${b.status === 'committed' ? `
                                                        <button type="button" class="btn btn-ghost-minimal btn-sm dt-rollback-batch" data-bid="${escapeHtml(b.id)}">
                                                            <i class="fa-solid fa-rotate-left me-1" aria-hidden="true"></i>Rollback
                                                        </button>
                                                    ` : `<span class="small text-subtle-ink">Reverted</span>`}
                                                </td>
                                            </tr>
                                        `).join('')}
                                    </tbody>
                                </table>
                            </div>
                        `}
                    `
                })}
            `;

            bindCollapsibleSections(body);

            body.querySelector('#dt-dl-template')?.addEventListener('click', () => {
                const sample = [
                    'admission_no,first_name,last_name,gender,class_level,arm,guardian_name,guardian_phone,opening_balance',
                    'STD-1001,Chidi,Okonkwo,M,JSS 1,A,Mr. Emeka Okonkwo,+2348012345678,45000',
                    'STD-1002,Amina,Yusuf,F,JSS 1,A,Mrs. Hauwa Yusuf,+2348098765432,0'
                ].join('\r\n');
                triggerDownload('lobey_student_import_template.csv', '\ufeff' + sample, 'text/csv;charset=utf-8;');
            });

            body.querySelector('#dt-dl-json-template')?.addEventListener('click', () => {
                const sampleJson = {
                    class_arms: [{ stage_name: 'Junior Secondary', level_name: 'JSS 1', arm_label: 'A', capacity: 35 }],
                    subjects: [{ code: 'MTH', name: 'Mathematics', stage_scope: 'ALL' }, { code: 'ENG', name: 'English Language', stage_scope: 'ALL' }],
                    students: [
                        { admission_no: 'STD-2001', full_name: 'Chidi Okonkwo', gender: 'Male', class: 'JSS 1A', guardian_name: 'Mr. Emeka Okonkwo', guardian_phone: '+2348012345678', opening_balance: 45000 }
                    ]
                };
                triggerDownload('lobey_multi_table_sample.json', JSON.stringify(sampleJson, null, 2), 'application/json');
            });

            bindFileDropzone(body.querySelector('#dt-file-dropzone'), {
                inputEl: body.querySelector('#dt-mig-file'),
                acceptMimePrefix: ['text/', 'application/json', 'application/sql', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel', 'application/octet-stream'],
                acceptExtensions: ['.csv', '.tsv', '.txt', '.json', '.ndjson', '.sql', '.xlsx'],
                maxBytes: 15 * 1024 * 1024,
                invalidTypeMessage: 'Supported formats: .csv, .tsv, .json, .ndjson, .sql, .xlsx',
                onError: (msg) => toast.error('Invalid file', msg),
                onFile: async (file) => {
                    try {
                        toast.info('Parsing file...', `Analyzing ${file.name}...`);
                        const parsed = await parseUploadedFile(file, { authHeaders: authHeaders() });
                        if (!parsed.datasets || parsed.datasets.length === 0) {
                            toast.warning('No rows found', 'No tabular records were detected in that file.');
                            return;
                        }
                        stagedRawFile = file;
                        initParsedDatasets(parsed);
                        const totalRows = parsed.datasets.reduce((sum, d) => sum + d.records.length, 0);
                        toast.success('File analyzed', `Detected ${parsed.datasets.length} table(s) and ${totalRows} row(s) (${parsed.format.toUpperCase()}).`);
                        draw();
                    } catch (err) {
                        toast.error('Parse failed', err.message);
                    }
                }
            });

            body.querySelector('#dt-file-clear')?.addEventListener('click', (e) => {
                e.stopPropagation();
                parsedUpload = null;
                datasetStates = [];
                activeDatasetIdx = 0;
                draw();
            });

            body.querySelector('#dt-dup-policy')?.addEventListener('change', (e) => {
                duplicatePolicy = e.target.value;
                draw();
            });

            body.querySelector('#dt-save-n8n-webhook')?.addEventListener('click', () => {
                const input = body.querySelector('#dt-n8n-webhook');
                try {
                    copilotWebhookUrl = setCopilotWebhookUrl(input?.value || '', tenant?.id);
                    toast.success('N8N webhook saved', 'Autonomous Co-Pilot will use this production endpoint.');
                    draw();
                } catch (err) {
                    toast.error('Invalid webhook', err.message);
                    input?.focus();
                }
            });

            body.querySelectorAll('.dt-ds-select').forEach((btn) => {
                btn.addEventListener('click', () => {
                    activeDatasetIdx = Number(btn.dataset.dsIdx);
                    draw();
                });
            });

            body.querySelectorAll('.dt-ds-include').forEach((cb) => {
                cb.addEventListener('change', () => {
                    const idx = Number(cb.dataset.dsIdx);
                    if (datasetStates[idx]) datasetStates[idx].included = cb.checked;
                    draw();
                });
            });

            body.querySelector('#dt-entity-sel')?.addEventListener('change', (e) => {
                const newEnt = e.target.value;
                curState.entity = newEnt;
                curState.mapping = autoMapColumns(curDataset.headers, curDataset.records, newEnt);
                curState.aiNote = '';
                draw();
            });

            body.querySelectorAll('.dt-map-sel').forEach((sel) => {
                sel.addEventListener('change', () => {
                    curState.mapping[sel.dataset.fkey] = sel.value;
                    draw();
                });
            });

            body.querySelector('#dt-ai-map-btn')?.addEventListener('click', async (e) => {
                const btn = e.currentTarget;
                setButtonLoading(btn, true, 'Analyzing...');
                try {
                    const maskedTables = buildMaskedSchemaSummary(parsedUpload.datasets);
                    const res = await fetch('/api/v1/migration/ai-map', {
                        method: 'POST',
                        headers: authHeaders(),
                        body: JSON.stringify({ tables: maskedTables, operator_id: operator?.id || '' })
                    });
                    const data = await res.json();
                    if (!res.ok) throw new Error(data.error || 'AI schema mapping failed.');

                    const aiMapByName = new Map((data.mappings || []).map((m) => [String(m.source_table).toLowerCase(), m]));
                    parsedUpload.datasets.forEach((ds, i) => {
                        const match = aiMapByName.get(String(ds.name).toLowerCase()) || data.mappings?.[i];
                        if (!match) return;
                        const st = datasetStates[i];
                        if (ENTITY_SCHEMAS[match.target_entity]) {
                            st.entity = match.target_entity;
                            st.confidence = Number(match.confidence || 0.9);
                        }
                        const heuristic = autoMapColumns(ds.headers, ds.records, st.entity);
                        const merged = { ...heuristic };
                        for (const [k, v] of Object.entries(match.column_mapping || {})) {
                            if (v && ds.headers.includes(v)) merged[k] = v;
                        }
                        st.mapping = merged;
                        st.aiNote = match.notes || (data.mode === 'ai' ? `Mapped by ${String(data.provider || 'AI').toUpperCase()}` : 'Mapped locally');
                    });
                    usedAiMapping = data.mode === 'ai';
                    toast.success('Schema mapped', data.note || `Applied ${String(data.provider || 'AI').toUpperCase()} column mapping.`);
                    draw();
                } catch (err) {
                    toast.error('AI mapping error', err.message);
                    setButtonLoading(btn, false);
                }
            });

            body.querySelector('#dt-commit-offline')?.addEventListener('click', async (e) => {
                const btn = e.currentTarget;
                setButtonLoading(btn, true, 'Importing...');
                try {
                    const validRows = validationRows.filter((r) => r.valid);
                    const msg = await commitOfflineToDexie(curState.entity, validRows, { classArms, students });
                    parsedUpload = null;
                    datasetStates = [];
                    toast.success('Offline import complete', msg);
                    draw();
                } catch (err) {
                    toast.error('Offline import failed', err.message);
                    setButtonLoading(btn, false);
                }
            });

            body.querySelector('#dt-copilot-onboard')?.addEventListener('click', async (e) => {
                if (!stagedRawFile) return;
                const btn = e.currentTarget;
                setButtonLoading(btn, true, 'Co-Pilot Onboarding...');
                try {
                    const activeSession = tenant?.curriculum?.calendar?.current_session || '2026/2027';
                    const activeTerm = tenant?.curriculum?.calendar?.active_term || 'First Term';
                    const res = await runAutonomousCopilot({
                        tenant,
                        operator,
                        file: stagedRawFile,
                        intent: 'onboard_migration',
                        prompt: `Onboard and migrate ${stagedRawFile.name} into Lobey OS`,
                        academicYear: activeSession,
                        termLabel: activeTerm
                    });
                    stagedRawFile = null;
                    parsedUpload = null;
                    datasetStates = [];
                    toast.success('Autonomous Co-Pilot Onboarding Complete', res.executive_summary || 'Records mapped, committed, and synced.');
                    draw();
                } catch (err) {
                    toast.error('Co-Pilot Onboarding Failed', err.message);
                    setButtonLoading(btn, false);
                }
            });

            body.querySelector('#dt-commit-server')?.addEventListener('click', async (e) => {
                const btn = e.currentTarget;
                setButtonLoading(btn, true, 'Committing...');
                try {
                    const payloadDatasets = [];
                    parsedUpload.datasets.forEach((ds, idx) => {
                        const st = datasetStates[idx];
                        if (!st?.included) return;
                        const rows = (ds.records || []).map((rec) => transformRecord(rec, st.mapping, st.entity));
                        if (rows.length > 0) {
                            payloadDatasets.push({ entity: st.entity, rows });
                        }
                    });

                    const res = await fetch('/api/v1/migration/commit', {
                        method: 'POST',
                        headers: authHeaders(),
                        body: JSON.stringify({
                            operator_id: operator?.id || '',
                            datasets: payloadDatasets,
                            options: {
                                source_format: parsedUpload.format,
                                source_filename: parsedUpload.filename,
                                duplicate_policy: duplicatePolicy,
                                used_ai_mapping: usedAiMapping,
                                academic_year: tenant.curriculum?.calendar?.current_session || '2026/2027',
                                term_label: tenant.curriculum?.calendar?.active_term || 'First Term'
                            }
                        })
                    });
                    const data = await res.json();
                    if (!res.ok) throw new Error(data.error || 'Migration commit failed.');

                    await flushSyncQueue(tenant.id, { silent: true }).catch(() => null);
                    parsedUpload = null;
                    datasetStates = [];
                    await loadServerLogs();
                    toast.success(
                        'Migration committed',
                        `Imported ${data.rows_imported} new, updated ${data.rows_updated}, skipped ${data.rows_skipped}. Batch can be rolled back anytime.`
                    );
                    draw();
                } catch (err) {
                    toast.error('Migration failed', err.message);
                    setButtonLoading(btn, false);
                }
            });

            body.querySelector('#dt-refresh-batches')?.addEventListener('click', async () => {
                await loadServerLogs();
                draw();
            });

            body.querySelectorAll('.dt-rollback-batch').forEach((btn) => {
                btn.addEventListener('click', async () => {
                    const bid = btn.dataset.bid;
                    setButtonLoading(btn, true, 'Rolling back...');
                    try {
                        const res = await fetch('/api/v1/migration/rollback', {
                            method: 'POST',
                            headers: authHeaders(),
                            body: JSON.stringify({ batch_id: bid, operator_id: operator?.id || '' })
                        });
                        const data = await res.json();
                        if (!res.ok) throw new Error(data.error || 'Rollback failed.');
                        await flushSyncQueue(tenant.id, { silent: true }).catch(() => null);
                        await loadServerLogs();
                        toast.info('Migration rolled back', 'All records created in that batch were safely reverted.');
                        draw();
                    } catch (err) {
                        toast.error('Rollback failed', err.message);
                        setButtonLoading(btn, false);
                    }
                });
            });
            return;
        }

        // ====================================================================
        // TAB 2: COMPLETE SELF-SERVICE DATA DOWNLOADS (ZIP CSV, JSON & SQL)
        // ====================================================================
        if (activeTab === 'export') {
            if (!canImportExport) {
                body.innerHTML = renderEmptyState({
                    icon: 'fa-solid fa-lock',
                    title: 'Export permission required',
                    description: 'Ask a school administrator to grant the "Bulk CSV Import & Data Exports" capability in Staff & RBAC.'
                });
                return;
            }

            const isOnline = navigator.onLine;

            body.innerHTML = `
                <div class="lobey-collapsible-stack mb-4">
                    ${renderCollapsibleSection({
                        id: 'dt-sec-server-backup',
                        title: 'Download Complete School Backup (Authoritative MySQL)',
                        subtitle: "Export 100% of your school's records directly from your tenant database. Secrets are automatically stripped.",
                        icon: 'fa-solid fa-database',
                        open: true,
                        badgeHtml: `<span class="lobey-pill ${isOnline ? 'text-success' : 'text-warning'}">${isOnline ? 'Server Connected' : 'Offline'}</span>`,
                        bodyHtml: `
                            <div class="row g-3">
                                <div class="col-md-4">
                                    <div class="surface-inset p-3 h-100 d-flex flex-column justify-content-between">
                                        <div class="mb-3">
                                            <div class="small fw-semibold text-white mb-1"><i class="fa-solid fa-file-zipper me-2 text-info"></i>Excel-Ready CSV Bundle (.zip)</div>
                                            <div class="text-subtle-ink" style="font-size:0.75rem;">One UTF-8 .csv spreadsheet per table (Students, Classes, Subjects, Assessments, Attendance, Fees, Bursary, Staff) + manifest.json.</div>
                                        </div>
                                        <button type="button" class="btn btn-primary-minimal btn-sm w-100 dt-srv-export" data-fmt="csv_zip" ${!isOnline ? 'disabled' : ''}>
                                            <i class="fa-solid fa-download me-1"></i>Download CSV ZIP
                                        </button>
                                    </div>
                                </div>
                                <div class="col-md-4">
                                    <div class="surface-inset p-3 h-100 d-flex flex-column justify-content-between">
                                        <div class="mb-3">
                                            <div class="small fw-semibold text-white mb-1"><i class="fa-solid fa-code me-2 text-success"></i>Complete Lobey JSON Archive</div>
                                            <div class="text-subtle-ink" style="font-size:0.75rem;">Versioned Lobey Archive including school profile, branding, academic config, and all tables\u20141-click re-importable.</div>
                                        </div>
                                        <button type="button" class="btn btn-ghost-minimal btn-sm w-100 dt-srv-export" data-fmt="json" ${!isOnline ? 'disabled' : ''}>
                                            <i class="fa-solid fa-download me-1"></i>Download Full JSON
                                        </button>
                                    </div>
                                </div>
                                <div class="col-md-4">
                                    <div class="surface-inset p-3 h-100 d-flex flex-column justify-content-between">
                                        <div class="mb-3">
                                            <div class="small fw-semibold text-white mb-1"><i class="fa-solid fa-server me-2 text-warning"></i>Portable SQL Dump (.sql)</div>
                                            <div class="text-subtle-ink" style="font-size:0.75rem;">Sanitized, tenant-scoped MySQL/MariaDB REPLACE INTO statements for IT teams, audits, or external analytics.</div>
                                        </div>
                                        <button type="button" class="btn btn-ghost-minimal btn-sm w-100 dt-srv-export" data-fmt="sql" ${!isOnline ? 'disabled' : ''}>
                                            <i class="fa-solid fa-download me-1"></i>Download SQL Dump
                                        </button>
                                    </div>
                                </div>
                            </div>
                        `
                    })}

                    ${renderCollapsibleSection({
                        id: 'dt-sec-offline-exports',
                        title: 'Instant Offline Local Exports',
                        subtitle: 'Zero-latency browser exports from local IndexedDB storage (works completely offline)',
                        icon: 'fa-solid fa-hard-drive',
                        open: true,
                        badgeHtml: `<span class="lobey-pill">${students.length} Students \u00b7 ${assessments.length} Scores</span>`,
                        bodyHtml: `
                            <div class="row g-3">
                                <div class="col-md-6">
                                    <div class="surface-card p-3 h-100 d-flex flex-column justify-content-between">
                                        <div>
                                            <h2 class="h6 fw-semibold text-white mb-1">Student Directory Roster</h2>
                                            <p class="small text-muted-ink mb-3">${students.length} student(s) across ${classArms.length} class arm(s) with guardian details.</p>
                                        </div>
                                        <div class="d-flex gap-2">
                                            <button type="button" id="exp-stu-csv" class="btn btn-primary-minimal btn-sm">Export CSV</button>
                                            <button type="button" id="exp-stu-json" class="btn btn-ghost-minimal btn-sm">Export JSON</button>
                                        </div>
                                    </div>
                                </div>

                                <div class="col-md-6">
                                    <div class="surface-card p-3 h-100 d-flex flex-column justify-content-between">
                                        <div>
                                            <h2 class="h6 fw-semibold text-white mb-1">Academic Assessments Broadsheet</h2>
                                            <p class="small text-muted-ink mb-3">${assessments.length} score record(s) across ${subjects.length} subject(s).</p>
                                        </div>
                                        <div class="d-flex gap-2">
                                            <button type="button" id="exp-ass-csv" class="btn btn-primary-minimal btn-sm">Export CSV</button>
                                            <button type="button" id="exp-ass-json" class="btn btn-ghost-minimal btn-sm">Export JSON</button>
                                        </div>
                                    </div>
                                </div>

                                <div class="col-md-6">
                                    <div class="surface-card p-3 h-100 d-flex flex-column justify-content-between">
                                        <div>
                                            <h2 class="h6 fw-semibold text-white mb-1">Bursary Audit Trail &amp; Fee Schedule</h2>
                                            <p class="small text-muted-ink mb-3">${rawLedger.length} immutable ledger entries \u00b7 ${feeStructures.length} fee structure item(s).</p>
                                        </div>
                                        <div class="d-flex flex-wrap gap-2">
                                            <button type="button" id="exp-led-csv" class="btn btn-primary-minimal btn-sm">Ledger CSV</button>
                                            <button type="button" id="exp-burs-more-btn" class="btn btn-ghost-minimal btn-sm d-inline-flex align-items-center gap-2" aria-haspopup="menu" aria-expanded="false" data-tooltip="More Bursary export options">
                                                <span>More Exports</span>
                                                <i class="fa-solid fa-chevron-down" style="font-size:0.65rem;" aria-hidden="true"></i>
                                            </button>
                                        </div>
                                    </div>
                                </div>

                                <div class="col-md-6">
                                    <div class="surface-card p-3 h-100 d-flex flex-column justify-content-between">
                                        <div>
                                            <h2 class="h6 fw-semibold text-white mb-1">Complete Offline Snapshot (JSON &amp; SQL)</h2>
                                            <p class="small text-muted-ink mb-3">Download all local IndexedDB stores (${rawAttendance.length} attendance logs, CBT, classes, subjects, fees) offline.</p>
                                        </div>
                                        <div class="d-flex flex-wrap gap-2">
                                            <button type="button" id="exp-full-json" class="btn btn-primary-minimal btn-sm">Offline JSON Archive</button>
                                            <button type="button" id="exp-full-sql" class="btn btn-ghost-minimal btn-sm">Offline SQL Dump</button>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        `
                    })}

                    ${exportHistory.length > 0 ? renderCollapsibleSection({
                        id: 'dt-sec-export-log',
                        title: `Recent Export Audit Log (${exportHistory.length})`,
                        subtitle: 'Immutable download audit logs for tenant governance & compliance',
                        icon: 'fa-solid fa-clipboard-list',
                        open: false,
                        badgeHtml: `<span class="lobey-pill">${exportHistory.length} Exports</span>`,
                        bodyHtml: `
                            <div class="table-responsive">
                                <table class="lobey-table">
                                    <thead>
                                        <tr>
                                            <th>Format</th>
                                            <th>Scope</th>
                                            <th>Rows</th>
                                            <th>Size</th>
                                            <th>Downloaded By</th>
                                            <th>Timestamp</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        ${exportHistory.slice(0, 10).map((ex) => `
                                            <tr>
                                                <td><span class="lobey-pill text-uppercase">${escapeHtml(ex.format)}</span></td>
                                                <td class="small text-white">${escapeHtml(ex.scope)}</td>
                                                <td class="font-mono-subtle small">${Number(ex.row_count || 0).toLocaleString()}</td>
                                                <td class="font-mono-subtle small">${formatBytes(ex.file_size_bytes)}</td>
                                                <td class="small text-muted-ink">${escapeHtml(ex.exported_by_name || 'Admin')}</td>
                                                <td class="small text-subtle-ink">${escapeHtml(String(ex.created_at || ''))}</td>
                                            </tr>
                                        `).join('')}
                                    </tbody>
                                </table>
                            </div>
                        `
                    }) : ''}
                </div>
            `;

            const stuMap = new Map(students.map((s) => [s.id, s]));
            const subMap = new Map(subjects.map((s) => [s.id, s]));

            body.querySelectorAll('.dt-srv-export').forEach((btn) => {
                btn.addEventListener('click', async () => {
                    const fmt = btn.dataset.fmt;
                    setButtonLoading(btn, true, 'Generating...');
                    try {
                        const res = await fetch(`/api/v1/data/export?format=${encodeURIComponent(fmt)}`, {
                            method: 'GET',
                            headers: authHeaders()
                        });
                        if (!res.ok) {
                            const errJson = await res.json().catch(() => ({}));
                            throw new Error(errJson.error || `Export failed (HTTP ${res.status}).`);
                        }
                        const blob = await res.blob();
                        const disp = res.headers.get('Content-Disposition') || '';
                        const match = disp.match(/filename="?([^"]+)"?/i);
                        const ext = fmt === 'csv_zip' ? 'zip' : fmt;
                        const filename = match ? match[1] : `${tenant.subdomain}_lobey_export.${ext}`;
                        triggerDownload(filename, blob, blob.type || 'application/octet-stream');
                        toast.success('Export ready', `Downloaded ${filename} (${formatBytes(blob.size)}).`);
                        await loadServerLogs();
                        draw();
                    } catch (err) {
                        toast.error('Export failed', err.message);
                        setButtonLoading(btn, false);
                    }
                });
            });

            body.querySelector('#exp-stu-csv')?.addEventListener('click', () => {
                const headers = ['admission_no', 'first_name', 'last_name', 'gender', 'class_arm', 'guardian_name', 'guardian_phone', 'status'];
                const rows = students.map((s) => [s.admission_no, s.first_name, s.last_name, s.gender, armMap.get(s.class_arm_id) || '', s.guardian_name || '', s.guardian_phone || '', s.status || 'active']);
                const csv = [headers, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n');
                triggerDownload(`${tenant.subdomain}_students.csv`, '\ufeff' + csv, 'text/csv;charset=utf-8;');
            });
            body.querySelector('#exp-stu-json')?.addEventListener('click', () => {
                triggerDownload(`${tenant.subdomain}_students.json`, JSON.stringify(students, null, 2), 'application/json');
            });

            body.querySelector('#exp-ass-csv')?.addEventListener('click', () => {
                const headers = ['academic_year', 'term_label', 'class_arm', 'admission_no', 'student_name', 'subject', 'total_score', 'grade_letter', 'remark'];
                const rows = assessments.map((a) => {
                    const st = stuMap.get(a.student_id);
                    const sub = subMap.get(a.subject_id);
                    return [a.academic_year, a.term_label, armMap.get(a.class_arm_id) || '', st?.admission_no || '', st ? `${st.first_name} ${st.last_name}` : '', sub?.name || '', a.total_score, a.grade_letter || '', a.remark || ''];
                });
                const csv = [headers, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n');
                triggerDownload(`${tenant.subdomain}_broadsheet_assessments.csv`, '\ufeff' + csv, 'text/csv;charset=utf-8;');
            });
            body.querySelector('#exp-ass-json')?.addEventListener('click', () => {
                triggerDownload(`${tenant.subdomain}_assessments.json`, JSON.stringify(assessments, null, 2), 'application/json');
            });

            body.querySelector('#exp-led-csv')?.addEventListener('click', () => {
                const headers = ['date', 'admission_no', 'student_name', 'entry_type', 'amount', 'academic_year', 'term_label', 'title', 'receipt_no', 'payment_channel', 'external_reference'];
                const rows = rawLedger.map((e) => {
                    const st = stuMap.get(e.student_id);
                    return [
                        new Date(Number(e.created_at_ms || Date.now())).toISOString(),
                        st?.admission_no || '', st ? `${st.first_name} ${st.last_name}` : '',
                        e.entry_type, e.amount, e.academic_year || '', e.term_label || '', e.title || '',
                        e.receipt_no || '', e.payment_channel || '', e.external_reference || ''
                    ];
                });
                const csv = [headers, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n');
                triggerDownload(`${tenant.subdomain}_bursary_audit.csv`, '\ufeff' + csv, 'text/csv;charset=utf-8;');
            });
            body.querySelector('#exp-burs-more-btn')?.addEventListener('click', (e) => {
                openMenu({
                    trigger: e.currentTarget,
                    width: 220,
                    items: [
                        {
                            label: 'Ledger JSON',
                            subtitle: 'Raw transaction payload',
                            icon: 'file-code',
                            onSelect: () => {
                                triggerDownload(`${tenant.subdomain}_bursary_audit.json`, JSON.stringify(rawLedger, null, 2), 'application/json');
                            }
                        },
                        {
                            label: 'Fee Structures CSV',
                            subtitle: 'Term billing schedules',
                            icon: 'file-csv',
                            onSelect: () => {
                                const headers = ['academic_year', 'term_label', 'class_arm', 'title', 'amount', 'category'];
                                const rows = feeStructures.map((f) => [f.academic_year || '', f.term_label || '', armMap.get(f.class_arm_id) || 'All Classes', f.title || '', f.amount || 0, f.category || 'tuition']);
                                const csv = [headers, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n');
                                triggerDownload(`${tenant.subdomain}_fee_structures.csv`, '\ufeff' + csv, 'text/csv;charset=utf-8;');
                            }
                        }
                    ]
                });
            });

            const collectOfflineArchive = async () => {
                const [remarks, cbtExams, cbtAttempts, staff] = await Promise.all([
                    db.report_card_remarks.where('tenant_id').equals(tenant.id).toArray(),
                    db.cbt_exams.where('tenant_id').equals(tenant.id).toArray(),
                    db.cbt_attempts.where('tenant_id').equals(tenant.id).toArray(),
                    db.staff_terminals.where('tenant_id').equals(tenant.id).toArray()
                ]);
                const safeStaff = staff.map(({ offline_pin_hash, password_hash, ...rest }) => rest);
                return {
                    schema_ver: 'lobey_v2_offline',
                    exported_at: new Date().toISOString(),
                    tenant: { id: tenant.id, subdomain: tenant.subdomain, school_name: tenant.school_name },
                    tables: {
                        class_arms: classArms,
                        subjects,
                        students,
                        staff: safeStaff,
                        fee_structures: feeStructures,
                        assessments,
                        attendance_logs: rawAttendance,
                        report_card_remarks: remarks,
                        cbt_exams: cbtExams,
                        cbt_attempts: cbtAttempts,
                        bursary_ledger_entries: rawLedger
                    }
                };
            };

            body.querySelector('#exp-full-json')?.addEventListener('click', async () => {
                const archive = await collectOfflineArchive();
                triggerDownload(`${tenant.subdomain}_offline_snapshot.json`, JSON.stringify(archive, null, 2), 'application/json');
                toast.success('Snapshot exported', 'Full offline JSON archive downloaded.');
            });

            body.querySelector('#exp-full-sql')?.addEventListener('click', async () => {
                const archive = await collectOfflineArchive();
                const sql = generateClientSqlDump(archive);
                triggerDownload(`${tenant.subdomain}_offline_snapshot.sql`, sql, 'application/sql;charset=utf-8;');
                toast.success('SQL exported', 'Offline secret-sanitized SQL dump downloaded.');
            });
            bindCollapsibleSections(body);
            return;
        }

        // ====================================================================
        // TAB 3: AI CONFIGURATION RUNNER
        // ====================================================================
        if (activeTab === 'ai-config') {
            await renderAiConfigAssistant(body, { tenant, operator });
            return;
        }

        // ====================================================================
        // TAB 4: SYNC HEALTH, OUTBOX & CONFLICT INSPECTOR
        // ====================================================================
        body.innerHTML = `
            <div class="row g-3 mb-4">
                <div class="col-sm-3">
                    <div class="surface-card p-3">
                        <div class="small text-subtle-ink">Connectivity</div>
                        <div class="h5 fw-bold ${navigator.onLine ? 'text-success' : 'text-warning'} mb-0 mt-1">${navigator.onLine ? 'Online' : 'Offline'}</div>
                    </div>
                </div>
                <div class="col-sm-3">
                    <div class="surface-card p-3">
                        <div class="small text-subtle-ink">Queued Outbox</div>
                        <div class="h5 fw-bold text-white mb-0 mt-1">${outbox.length}</div>
                    </div>
                </div>
                <div class="col-sm-3">
                    <div class="surface-card p-3">
                        <div class="small text-subtle-ink">Sync Conflicts / Errors</div>
                        <div class="h5 fw-bold ${syncErrors.length > 0 ? 'text-danger' : 'text-success'} mb-0 mt-1">${syncErrors.length}</div>
                    </div>
                </div>
                <div class="col-sm-3">
                    <div class="surface-card p-3 d-flex flex-column justify-content-between">
                        <div class="small text-subtle-ink">Last Synced</div>
                        <div class="small fw-medium text-white mt-1">${lastSync ? new Date(lastSync).toLocaleTimeString() : 'Never'}</div>
                    </div>
                </div>
            </div>

            <div class="d-flex justify-content-end mb-3">
                <button type="button" id="dt-force-sync" class="btn btn-primary-minimal btn-sm px-3" ${!navigator.onLine ? 'disabled' : ''}>
                    <i class="fa-solid fa-rotate me-1" aria-hidden="true"></i> Flush Outbox &amp; Pull Server Deltas
                </button>
            </div>

            <div class="lobey-collapsible-stack mb-4">
                ${renderCollapsibleSection({
                    id: 'dt-sec-sync-conflicts',
                    title: `Conflict & Error Resolution Queue (${syncErrors.length})`,
                    subtitle: syncErrors.length === 0 ? 'No merge conflicts or server rejections detected' : 'Action required to reconcile divergent local mutations',
                    icon: 'fa-solid fa-triangle-exclamation',
                    open: syncErrors.length > 0,
                    badgeHtml: syncErrors.length > 0 ? `<span class="lobey-pill text-danger">${syncErrors.length} Conflicts</span>` : `<span class="lobey-pill text-success">Synced</span>`,
                    bodyHtml: syncErrors.length === 0 ? `<div class="small text-muted-ink">No sync conflicts or server rejections detected.</div>` : `
                        <div class="d-flex flex-column gap-3">
                            ${syncErrors.map((err) => `
                                <div class="surface-inset p-3 border border-danger border-opacity-25">
                                    <div class="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-2">
                                        <div>
                                            <div class="small fw-semibold text-white">${escapeHtml(err.label)} <span class="lobey-pill ms-1">${escapeHtml(err.entity_table)}</span></div>
                                            <div class="small text-danger mt-1">${escapeHtml(err.message)}</div>
                                        </div>
                                        <div class="d-flex gap-2">
                                            <button type="button" class="btn btn-primary-minimal btn-sm dt-retry-err" data-mid="${escapeHtml(err.mutation_id)}">Keep Local &amp; Retry</button>
                                            <button type="button" class="btn btn-ghost-minimal btn-sm dt-discard-err" data-mid="${escapeHtml(err.mutation_id)}">Accept Server (Discard)</button>
                                        </div>
                                    </div>
                                    ${err.mutation?.payload ? `
                                        <details class="mt-2">
                                            <summary class="small text-subtle-ink" style="cursor:pointer;">Inspect local mutation JSON payload</summary>
                                            <pre class="small font-mono-subtle text-muted-ink mt-2 mb-0 p-2 rounded" style="background:#07080A; max-height:180px; overflow:auto;">${escapeHtml(JSON.stringify(err.mutation.payload, null, 2))}</pre>
                                        </details>
                                    ` : ''}
                                </div>
                            `).join('')}
                        </div>
                    `
                })}

                ${renderCollapsibleSection({
                    id: 'dt-sec-sync-outbox',
                    title: `Pending Offline Outbox (${outbox.length})`,
                    subtitle: outbox.length === 0 ? 'All local operations acknowledged by upstream cluster' : 'Locally recorded mutations queued for upload',
                    icon: 'fa-solid fa-inbox',
                    open: outbox.length > 0,
                    badgeHtml: `<span class="lobey-pill">${outbox.length} Queued</span>`,
                    bodyHtml: outbox.length === 0 ? `<div class="small text-muted-ink">All local mutations have been acknowledged by the server.</div>` : `
                        <div class="table-responsive">
                            <table class="lobey-table">
                                <thead>
                                    <tr>
                                        <th>Queued</th>
                                        <th>Label</th>
                                        <th>Table</th>
                                        <th>Mutation ID</th>
                                        <th class="text-end">Action</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    ${outbox.map((m) => `
                                        <tr>
                                            <td class="small text-muted-ink">${new Date(Number(m.client_timestamp || Date.now())).toLocaleTimeString()}</td>
                                            <td class="small text-white fw-medium">${escapeHtml(m.label || m.action)}</td>
                                            <td><span class="lobey-pill">${escapeHtml(m.entity_table)}</span></td>
                                            <td class="font-mono-subtle text-subtle-ink">${escapeHtml(m.mutation_id.slice(0, 8))}...</td>
                                            <td class="text-end">
                                                <button type="button" class="btn btn-ghost-minimal btn-sm dt-del-outbox" data-mid="${escapeHtml(m.mutation_id)}">Drop</button>
                                            </td>
                                        </tr>
                                    `).join('')}
                                </tbody>
                            </table>
                        </div>
                    `
                })}
            </div>
        `;

        bindCollapsibleSections(body);

        body.querySelector('#dt-force-sync')?.addEventListener('click', async (e) => {
            const btn = e.currentTarget;
            setButtonLoading(btn, true, 'Syncing...');
            const res = await flushSyncQueue(tenant.id);
            if (res) toast.success('Sync complete', `Acknowledged ${res.ack_mutation_ids?.length || 0} mutation(s).`);
            draw();
        });

        body.querySelectorAll('.dt-retry-err').forEach((b) => {
            b.addEventListener('click', async () => {
                await retrySyncError(tenant.id, b.dataset.mid);
                toast.info('Mutation retried', 'Re-queued local payload for sync.');
                draw();
            });
        });

        body.querySelectorAll('.dt-discard-err').forEach((b) => {
            b.addEventListener('click', async () => {
                await dismissSyncError(tenant.id, b.dataset.mid);
                toast.info('Conflict resolved', 'Discarded local mutation in favor of server record.');
                draw();
            });
        });

        body.querySelectorAll('.dt-del-outbox').forEach((b) => {
            b.addEventListener('click', async () => {
                const ok = await confirmDialog({
                    title: 'Drop Pending Mutation?',
                    message: 'Are you sure you want to discard this pending offline mutation? This action cannot be undone.',
                    confirmLabel: 'Drop Mutation',
                    variant: 'danger'
                });
                if (!ok) return;
                await db.sync_outbox.delete(b.dataset.mid);
                window.dispatchEvent(new CustomEvent('lobey:outbox-changed'));
                toast.info('Removed from outbox', 'Pending mutation dropped.');
                draw();
            });
        });
    }

    await loadServerLogs();
    draw();
}

function formatPreviewCell(entity, norm, currency, armMissing) {
    if (entity === 'students') {
        return `
            <span class="font-mono-subtle text-subtle-ink me-2">${escapeHtml(norm.admission_no || '(Auto)')}</span>
            <strong>${escapeHtml(norm.first_name)} ${escapeHtml(norm.last_name)}</strong>
            <span class="text-muted-ink ms-2">${escapeHtml(norm.class_level)} ${escapeHtml(norm.arm)}</span>
            ${armMissing ? `<span class="lobey-pill ms-1">New Arm</span>` : ''}
            ${norm.opening_balance > 0 ? `<span class="font-mono-subtle text-warning ms-2">${formatCurrency(norm.opening_balance, currency)}</span>` : ''}
        `;
    }
    if (entity === 'class_arms') {
        return `<strong>${escapeHtml(norm.level_name)} ${escapeHtml(norm.arm_label)}</strong> <span class="text-subtle-ink ms-2">${escapeHtml(norm.stage_name)} \u00b7 Cap ${norm.capacity}</span>`;
    }
    if (entity === 'subjects') {
        return `<span class="font-mono-subtle me-2">${escapeHtml(norm.code)}</span><strong>${escapeHtml(norm.name)}</strong> <span class="text-subtle-ink ms-2">${escapeHtml(norm.stage_scope)}</span>`;
    }
    if (entity === 'fee_structures') {
        return `<strong>${escapeHtml(norm.title)}</strong> <span class="font-mono-subtle text-success ms-2">${formatCurrency(norm.amount, currency)}</span> <span class="text-subtle-ink ms-1">(${escapeHtml(norm.academic_year)} ${escapeHtml(norm.term_label)})</span>`;
    }
    if (entity === 'assessments') {
        return `<span class="font-mono-subtle me-2">${escapeHtml(norm.admission_no)}</span><strong>${escapeHtml(norm.subject_code)}</strong> <span class="text-muted-ink ms-2">Total: ${escapeHtml(String(norm.total_score ?? 'Auto'))}</span>`;
    }
    if (entity === 'bursary_ledger_entries') {
        return `<span class="font-mono-subtle me-2">${escapeHtml(norm.admission_no)}</span><span class="lobey-pill me-1">${escapeHtml(norm.entry_type)}</span><strong>${formatCurrency(norm.amount, currency)}</strong> <span class="text-muted-ink ms-2">${escapeHtml(norm.title)}</span>`;
    }
    if (entity === 'staff') {
        return `<strong>${escapeHtml(norm.full_name)}</strong> <span class="text-muted-ink ms-2">${escapeHtml(norm.email)}</span> <span class="lobey-pill ms-1">${escapeHtml(norm.role)}</span>`;
    }
    return escapeHtml(JSON.stringify(norm).slice(0, 120));
}
