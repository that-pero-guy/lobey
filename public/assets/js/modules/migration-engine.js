/**
 * Lobey OS - Deterministic Multi-Format Data Migration & Export Engine (Offline-First)
 *
 * Parses CSV, TSV, Delimited Text, JSON, NDJSON, Lobey Archives, SQL Dumps (read-only!),
 * and Excel (.xlsx via zero-dependency PHP ZipArchive parser).
 * Includes fuzzy column auto-mapping, value-distribution fingerprinting, deterministic
 * row transforms, local PII masking for AI calls, and offline SQL dump generation.
 */

// ============================================================================
// 1. TARGET ENTITY SCHEMAS & SYNONYM DICTIONARIES
// ============================================================================

export const ENTITY_SCHEMAS = {
    students: {
        label: 'Students Roster',
        icon: 'fa-solid fa-user-graduate',
        fields: [
            { key: 'admission_no', label: 'Admission No.', aliases: ['admission_no', 'admission', 'adm_no', 'student_id', 'reg_no', 'matric_no', 'code', 'id_no', 'student_no'] },
            { key: 'first_name', label: 'First Name', aliases: ['first_name', 'firstname', 'given_name', 'fname', 'other_names', 'forename'] },
            { key: 'last_name', label: 'Last Name / Surname', aliases: ['last_name', 'lastname', 'surname', 'family_name', 'lname'] },
            { key: 'full_name', label: 'Full Name (Auto-Split)', aliases: ['full_name', 'fullname', 'student_name', 'name', 'pupil_name', 'learner_name'] },
            { key: 'gender', label: 'Gender (M/F)', aliases: ['gender', 'sex'] },
            { key: 'date_of_birth', label: 'Date of Birth', aliases: ['date_of_birth', 'dob', 'birth_date', 'birthdate', 'birthday'] },
            { key: 'class_level', label: 'Class Level', aliases: ['class_level', 'level_name', 'level', 'grade', 'year_group', 'form'] },
            { key: 'arm', label: 'Class Arm', aliases: ['arm', 'arm_label', 'section', 'stream', 'wing', 'group'] },
            { key: 'class_combined', label: 'Combined Class (e.g. JSS 1A)', aliases: ['class', 'class_arm', 'classroom', 'class_name', 'current_class'] },
            { key: 'guardian_name', label: 'Guardian / Parent Name', aliases: ['guardian_name', 'guardian', 'parent_name', 'parent', 'father_name', 'mother_name', 'next_of_kin'] },
            { key: 'guardian_phone', label: 'Guardian Phone', aliases: ['guardian_phone', 'parent_phone', 'phone', 'phone_number', 'mobile', 'tel', 'telephone', 'whatsapp', 'contact'] },
            { key: 'opening_balance', label: 'Opening Fee Balance', aliases: ['opening_balance', 'balance', 'arrears', 'fee_balance', 'debit', 'bal_bf', 'brought_forward', 'owing'] },
            { key: 'status', label: 'Enrollment Status', aliases: ['status', 'enrollment_status', 'student_status'] }
        ]
    },
    class_arms: {
        label: 'Class Arms & Levels',
        icon: 'fa-solid fa-layer-group',
        fields: [
            { key: 'stage_name', label: 'School Stage / Section', aliases: ['stage_name', 'stage', 'section', 'division', 'school_section'] },
            { key: 'level_name', label: 'Class Level *', aliases: ['level_name', 'class_level', 'level', 'class', 'grade'] },
            { key: 'arm_label', label: 'Arm Label', aliases: ['arm_label', 'arm', 'stream', 'wing', 'suffix'] },
            { key: 'capacity', label: 'Seat Capacity', aliases: ['capacity', 'max_students', 'limit', 'seats', 'size'] }
        ]
    },
    subjects: {
        label: 'Academic Subjects',
        icon: 'fa-solid fa-book',
        fields: [
            { key: 'code', label: 'Subject Code', aliases: ['code', 'subject_code', 'course_code', 'short_code', 'abbr'] },
            { key: 'name', label: 'Subject Name *', aliases: ['name', 'subject_name', 'subject', 'title', 'course_title'] },
            { key: 'stage_scope', label: 'Stage Scope', aliases: ['stage_scope', 'stage', 'level_scope', 'department', 'section'] }
        ]
    },
    fee_structures: {
        label: 'Termly Fee Structures',
        icon: 'fa-solid fa-file-invoice-dollar',
        fields: [
            { key: 'title', label: 'Fee Title *', aliases: ['title', 'fee_name', 'fee_title', 'item', 'description', 'name', 'levy'] },
            { key: 'amount', label: 'Amount *', aliases: ['amount', 'fee_amount', 'price', 'cost', 'charge', 'value', 'tuition'] },
            { key: 'academic_year', label: 'Academic Session', aliases: ['academic_year', 'session', 'year'] },
            { key: 'term_label', label: 'Term / Semester', aliases: ['term_label', 'term', 'semester'] },
            { key: 'class_level', label: 'Class Level (Optional)', aliases: ['class_level', 'level_name', 'class'] },
            { key: 'arm', label: 'Class Arm (Optional)', aliases: ['arm', 'arm_label'] }
        ]
    },
    assessments: {
        label: 'Academic Assessments / Scores',
        icon: 'fa-solid fa-chart-simple',
        fields: [
            { key: 'admission_no', label: 'Admission No. *', aliases: ['admission_no', 'adm_no', 'student_id', 'reg_no'] },
            { key: 'full_name', label: 'Student Name (Fallback)', aliases: ['full_name', 'student_name', 'name', 'pupil_name'] },
            { key: 'subject_code', label: 'Subject Code / Name *', aliases: ['subject_code', 'subject', 'subject_name', 'course'] },
            { key: 'academic_year', label: 'Academic Session', aliases: ['academic_year', 'session', 'year'] },
            { key: 'term_label', label: 'Term / Semester', aliases: ['term_label', 'term', 'semester'] },
            { key: 'ca1', label: '1st CA Score', aliases: ['ca1', 'ca_1', 'test1', 'test_1', 'first_ca'] },
            { key: 'ca2', label: '2nd CA Score', aliases: ['ca2', 'ca_2', 'test2', 'test_2', 'second_ca'] },
            { key: 'exam', label: 'Exam Score', aliases: ['exam', 'exam_score', 'examination', 'final_exam'] },
            { key: 'total_score', label: 'Total Score', aliases: ['total_score', 'total', 'score', 'mark', 'overall'] },
            { key: 'grade_letter', label: 'Grade', aliases: ['grade_letter', 'grade'] },
            { key: 'remark', label: 'Remark', aliases: ['remark', 'comment', 'remarks'] }
        ]
    },
    bursary_ledger_entries: {
        label: 'Bursary Ledger / Payments',
        icon: 'fa-solid fa-vault',
        fields: [
            { key: 'admission_no', label: 'Admission No. *', aliases: ['admission_no', 'adm_no', 'student_id', 'reg_no'] },
            { key: 'entry_type', label: 'Type (debit / credit)', aliases: ['entry_type', 'type', 'txn_type', 'direction'] },
            { key: 'amount', label: 'Amount *', aliases: ['amount', 'paid', 'payment', 'value', 'sum', 'fee'] },
            { key: 'title', label: 'Description / Narration', aliases: ['title', 'description', 'narration', 'memo', 'purpose'] },
            { key: 'academic_year', label: 'Academic Session', aliases: ['academic_year', 'session', 'year'] },
            { key: 'term_label', label: 'Term / Semester', aliases: ['term_label', 'term', 'semester'] },
            { key: 'receipt_no', label: 'Receipt No.', aliases: ['receipt_no', 'receipt', 'voucher_no', 'invoice_no'] },
            { key: 'payment_channel', label: 'Payment Channel', aliases: ['payment_channel', 'channel', 'method', 'payment_method', 'mode'] },
            { key: 'external_reference', label: 'Reference', aliases: ['external_reference', 'reference', 'ref', 'txn_ref'] }
        ]
    },
    staff: {
        label: 'Staff Directory',
        icon: 'fa-solid fa-chalkboard-user',
        fields: [
            { key: 'full_name', label: 'Full Name *', aliases: ['full_name', 'name', 'staff_name', 'teacher_name'] },
            { key: 'email', label: 'Email Address *', aliases: ['email', 'email_address', 'work_email', 'mail'] },
            { key: 'staff_or_student_code', label: 'Staff Code', aliases: ['staff_or_student_code', 'staff_code', 'staff_id', 'employee_id', 'code'] },
            { key: 'role', label: 'Role (teacher/bursar/principal)', aliases: ['role', 'designation', 'position', 'job_title'] }
        ]
    }
};

// ============================================================================
// 2. MULTI-FORMAT PARSERS (CSV/TSV, JSON/NDJSON/Lobey Archive, SQL, XLSX)
// ============================================================================

/**
 * Auto-detects delimiter (comma, semicolon, tab, pipe), parses RFC-4180 quotes,
 * strips UTF-8 BOM, and skips leading 1-column school title banners.
 */
export function parseDelimitedText(rawText, name = 'Sheet1') {
    const text = String(rawText || '').replace(/^\uFEFF/, '');
    if (!text.trim()) {
        return { name, headers: [], records: [], delimiter: ',' };
    }

    // Detect delimiter from first 5 non-empty lines outside quotes
    const sampleLines = text.split(/\r?\n/).filter((l) => l.trim() !== '').slice(0, 5);
    const candidates = [',', ';', '\t', '|'];
    let bestDelim = ',';
    let bestScore = -1;
    for (const d of candidates) {
        let total = 0;
        for (const line of sampleLines) {
            total += countOutsideQuotes(line, d);
        }
        if (total > bestScore) {
            bestScore = total;
            bestDelim = d;
        }
    }

    const rows = [];
    let row = [];
    let cell = '';
    let inQuotes = false;

    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        const next = text[i + 1];
        if (inQuotes) {
            if (ch === '"' && next === '"') {
                cell += '"';
                i++;
            } else if (ch === '"') {
                inQuotes = false;
            } else {
                cell += ch;
            }
        } else {
            if (ch === '"') {
                inQuotes = true;
            } else if (ch === bestDelim) {
                row.push(cell.trim());
                cell = '';
            } else if (ch === '\r' && next === '\n') {
                row.push(cell.trim());
                rows.push(row);
                row = [];
                cell = '';
                i++;
            } else if (ch === '\n' || ch === '\r') {
                row.push(cell.trim());
                rows.push(row);
                row = [];
                cell = '';
            } else {
                cell += ch;
            }
        }
    }
    if (cell.length > 0 || row.length > 0) {
        row.push(cell.trim());
        rows.push(row);
    }

    const nonEmpty = rows.filter((r) => r.some((c) => c !== ''));
    if (nonEmpty.length === 0) {
        return { name, headers: [], records: [], delimiter: bestDelim };
    }

    // Auto-skip title banner lines (e.g. "WESTWOOD SCHOOL ROSTER 2026")
    let headerIdx = 0;
    for (let i = 0; i < Math.min(5, nonEmpty.length); i++) {
        const populated = nonEmpty[i].filter((c) => c !== '').length;
        if (populated >= 2) {
            headerIdx = i;
            break;
        }
    }

    const headers = deduplicateHeaders(nonEmpty[headerIdx]);
    const records = nonEmpty.slice(headerIdx + 1).map((r) => {
        const obj = {};
        headers.forEach((h, idx) => { obj[h] = r[idx] ?? ''; });
        return obj;
    });

    return { name, headers, records, delimiter: bestDelim };
}

function countOutsideQuotes(line, delim) {
    let inQ = false;
    let count = 0;
    for (let i = 0; i < line.length; i++) {
        if (line[i] === '"') inQ = !inQ;
        else if (!inQ && line[i] === delim) count++;
    }
    return count;
}

function deduplicateHeaders(rawHeaders) {
    const seen = new Map();
    return rawHeaders.map((h, i) => {
        let label = String(h || '').trim() || `column_${i + 1}`;
        if (seen.has(label)) {
            const n = seen.get(label) + 1;
            seen.set(label, n);
            label = `${label}_${n}`;
        } else {
            seen.set(label, 1);
        }
        return label;
    });
}

/**
 * Parses JSON files:
 *  - Lobey OS Archive (`{ schema_ver, tables: { students: [...], ... } }` or `{ exported_at, students: [...] }`)
 *  - Multi-table external JSON (`{ students: [...], classes: [...] }`)
 *  - Flat JSON array (`[{...}, {...}]`)
 *  - NDJSON (one JSON object per line)
 */
export function parseJsonDataset(rawText, filename = 'data.json') {
    const text = String(rawText || '').replace(/^\uFEFF/, '').trim();
    if (!text) return { format: 'json', isLobeyArchive: false, datasets: [] };

    let parsed = null;
    try {
        parsed = JSON.parse(text);
    } catch {
        // Attempt NDJSON fallback
        const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        const objs = [];
        for (const line of lines) {
            try {
                const o = JSON.parse(line);
                if (o && typeof o === 'object' && !Array.isArray(o)) objs.push(o);
            } catch {
                // ignore malformed line
            }
        }
        if (objs.length > 0) {
            parsed = objs;
        } else {
            throw new Error('Invalid JSON syntax. Please upload a valid .json or NDJSON file.');
        }
    }

    const isLobeyArchive = Boolean(
        parsed && typeof parsed === 'object' && !Array.isArray(parsed) &&
        (parsed.schema_ver || parsed.exported_at) &&
        (parsed.tables || parsed.students || parsed.class_arms)
    );

    const datasets = [];
    const pushArrayAsDataset = (tableName, arr) => {
        if (!Array.isArray(arr) || arr.length === 0) return;
        const objects = arr.filter((x) => x && typeof x === 'object' && !Array.isArray(x));
        if (objects.length === 0) return;
        const headerSet = new Set();
        objects.slice(0, 200).forEach((o) => Object.keys(o).forEach((k) => headerSet.add(k)));
        const headers = Array.from(headerSet);
        const records = objects.map((o) => {
            const flat = {};
            headers.forEach((h) => {
                const v = o[h];
                flat[h] = (v !== null && typeof v === 'object') ? JSON.stringify(v) : (v ?? '');
            });
            return flat;
        });
        datasets.push({ name: tableName, headers, records });
    };

    if (Array.isArray(parsed)) {
        const baseName = filename.replace(/\.[^.]+$/, '') || 'records';
        pushArrayAsDataset(baseName, parsed);
    } else if (parsed && typeof parsed === 'object') {
        if (parsed.tables && typeof parsed.tables === 'object') {
            for (const [tbl, arr] of Object.entries(parsed.tables)) {
                pushArrayAsDataset(tbl, arr);
            }
        } else {
            for (const [key, val] of Object.entries(parsed)) {
                if (Array.isArray(val)) {
                    pushArrayAsDataset(key, val);
                }
            }
        }
    }

    return {
        format: isLobeyArchive ? 'lobey_archive' : 'json',
        isLobeyArchive,
        tenantMeta: parsed?.tenant || null,
        datasets
    };
}

/**
 * Safe Read-Only Lexical SQL Dump Parser (MySQL / MariaDB / PostgreSQL / SQLite).
 * NEVER executes SQL - extracts CREATE TABLE column definitions and
 * INSERT [IGNORE] / REPLACE INTO value tuples directly into structured tables.
 */
export function parseSqlDump(rawText) {
    const text = String(rawText || '').replace(/^\uFEFF/, '');
    if (!text.trim()) return { format: 'sql', datasets: [] };

    // Strip SQL block comments /* ... */ and line comments -- ... / # ... outside quotes
    const cleaned = stripSqlComments(text);

    // 1. Collect CREATE TABLE column lists for INSERTs without explicit column names
    const createColsMap = new Map();
    const createRe = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:[`"[]?[a-zA-Z0-9_]+[`"\]]?\.)?[`"[]?([a-zA-Z0-9_]+)[`"\]]?\s*\(([\s\S]*?)\)\s*(?:ENGINE|CHARSET|DEFAULT|;)/gi;
    let cm;
    while ((cm = createRe.exec(cleaned)) !== null) {
        const tbl = cm[1].toLowerCase();
        const body = cm[2];
        const cols = [];
        for (const rawLine of splitTopLevelComma(body)) {
            const line = rawLine.trim();
            if (!line || /^(PRIMARY|UNIQUE|KEY|INDEX|CONSTRAINT|FOREIGN|FULLTEXT|CHECK)\b/i.test(line)) {
                continue;
            }
            const mCol = line.match(/^[`"[]?([a-zA-Z0-9_]+)[`"\]]?\s+/);
            if (mCol) cols.push(mCol[1]);
        }
        if (cols.length > 0) createColsMap.set(tbl, cols);
    }

    // 2. Extract INSERT / REPLACE statements
    const tablesMap = new Map(); // tableName -> { headers, records }
    const insertRe = /(?:INSERT\s+(?:IGNORE\s+)?INTO|REPLACE\s+INTO)\s+(?:[`"[]?[a-zA-Z0-9_]+[`"\]]?\.)?[`"[]?([a-zA-Z0-9_]+)[`"\]]?\s*(?:\(([^)]+)\))?\s*VALUES\s*/gi;

    let im;
    while ((im = insertRe.exec(cleaned)) !== null) {
        const tableName = im[1];
        const tblKey = tableName.toLowerCase();
        const explicitCols = im[2]
            ? im[2].split(',').map((c) => c.trim().replace(/^[`"\[]|[`"\]]$/g, '')).filter(Boolean)
            : null;

        // Read tuples starting right after VALUES until terminating ';'
        const { tuples, endIndex } = readSqlValueTuples(cleaned, insertRe.lastIndex);
        insertRe.lastIndex = endIndex;
        if (tuples.length === 0) continue;

        let headers = explicitCols || createColsMap.get(tblKey) || null;
        if (!headers) {
            headers = tuples[0].map((_, idx) => `column_${idx + 1}`);
        }

        if (!tablesMap.has(tblKey)) {
            tablesMap.set(tblKey, { name: tableName, headers: [...headers], records: [] });
        }
        const entry = tablesMap.get(tblKey);

        for (const tuple of tuples) {
            const obj = {};
            headers.forEach((h, idx) => {
                const v = tuple[idx];
                obj[h] = v === null || v === undefined ? '' : String(v);
            });
            entry.records.push(obj);
        }
    }

    return {
        format: 'sql',
        datasets: Array.from(tablesMap.values()).filter((d) => d.records.length > 0)
    };
}

function stripSqlComments(sql) {
    let out = '';
    let inSingle = false;
    let inDouble = false;
    const n = sql.length;

    for (let i = 0; i < n; i++) {
        const ch = sql[i];
        const next = sql[i + 1];

        if (inSingle) {
            out += ch;
            if (ch === '\\' && i + 1 < n) {
                out += sql[++i];
            } else if (ch === '\'' && next === '\'') {
                out += sql[++i];
            } else if (ch === '\'') {
                inSingle = false;
            }
            continue;
        }
        if (inDouble) {
            out += ch;
            if (ch === '\\' && i + 1 < n) {
                out += sql[++i];
            } else if (ch === '"' && next === '"') {
                out += sql[++i];
            } else if (ch === '"') {
                inDouble = false;
            }
            continue;
        }

        if (ch === '\'') { inSingle = true; out += ch; continue; }
        if (ch === '"') { inDouble = true; out += ch; continue; }

        // Block comment /* ... */
        if (ch === '/' && next === '*') {
            i += 2;
            while (i < n && !(sql[i] === '*' && sql[i + 1] === '/')) i++;
            i++;
            out += ' ';
            continue;
        }
        // Line comment -- ... or # ...
        if ((ch === '-' && next === '-') || ch === '#') {
            while (i < n && sql[i] !== '\n') i++;
            out += '\n';
            continue;
        }
        out += ch;
    }
    return out;
}

function splitTopLevelComma(str) {
    const parts = [];
    let buf = '';
    let depth = 0;
    let quoteChar = '';
    for (let i = 0; i < str.length; i++) {
        const ch = str[i];
        if (quoteChar) {
            buf += ch;
            if (ch === '\\' && i + 1 < str.length) {
                buf += str[++i];
            } else if (ch === quoteChar && str[i + 1] === quoteChar) {
                buf += str[++i];
            } else if (ch === quoteChar) {
                quoteChar = '';
            }
            continue;
        }
        if (ch === '\'' || ch === '"') { quoteChar = ch; buf += ch; continue; }
        if (ch === '(') depth++;
        else if (ch === ')') depth = Math.max(0, depth - 1);
        else if (ch === ',' && depth === 0) {
            parts.push(buf);
            buf = '';
            continue;
        }
        buf += ch;
    }
    if (buf.trim()) parts.push(buf);
    return parts;
}

function readSqlValueTuples(sql, startIdx) {
    const tuples = [];
    let i = startIdx;
    const n = sql.length;

    while (i < n) {
        while (i < n && /[\s,]/.test(sql[i])) i++;
        if (i >= n || sql[i] === ';') {
            i++;
            break;
        }
        if (sql[i] !== '(') {
            // Skip until semicolon
            while (i < n && sql[i] !== ';') i++;
            i++;
            break;
        }

        // Parse one tuple (...) supporting both 'single' and "double" quoted literals
        i++; // skip '('
        const values = [];
        let token = '';
        let quoteChar = '';
        let isString = false;

        while (i < n) {
            const ch = sql[i];
            if (quoteChar) {
                if (ch === '\\' && i + 1 < n) {
                    const esc = sql[++i];
                    token += esc === 'n' ? '\n' : esc === 'r' ? '\r' : esc === 't' ? '\t' : esc;
                } else if (ch === quoteChar && sql[i + 1] === quoteChar) {
                    token += quoteChar;
                    i++;
                } else if (ch === quoteChar) {
                    quoteChar = '';
                } else {
                    token += ch;
                }
                i++;
                continue;
            }

            if (ch === '\'' || ch === '"') {
                quoteChar = ch;
                isString = true;
                token = '';
                i++;
                continue;
            }
            if (ch === ',') {
                values.push(finalizeSqlToken(token, isString));
                token = '';
                isString = false;
                i++;
                continue;
            }
            if (ch === ')') {
                values.push(finalizeSqlToken(token, isString));
                i++;
                break;
            }
            token += ch;
            i++;
        }
        tuples.push(values);
    }

    return { tuples, endIndex: i };
}

function finalizeSqlToken(raw, isString) {
    if (isString) return raw;
    const t = raw.trim();
    if (t === '' || /^NULL$/i.test(t)) return null;
    if (/^TRUE$/i.test(t)) return '1';
    if (/^FALSE$/i.test(t)) return '0';
    return t;
}

/**
 * Unified multi-format file loader for CSV, TSV, TXT, JSON, NDJSON, SQL, and XLSX.
 */
export async function parseUploadedFile(file, { authHeaders = {} } = {}) {
    const name = String(file?.name || 'import');
    const ext = name.toLowerCase().includes('.') ? name.toLowerCase().slice(name.toLowerCase().lastIndexOf('.')) : '';

    if (ext === '.xlsx' || ext === '.xls') {
        if (ext === '.xls') {
            throw new Error('Legacy binary .xls is not supported. Please save as .xlsx or .csv in Excel.');
        }
        if (!navigator.onLine) {
            throw new Error('Parsing Excel (.xlsx) workbooks requires connectivity. While offline, export as .csv or .json and drop here.');
        }
        const fd = new FormData();
        fd.append('file', file);
        const headers = { ...authHeaders };
        delete headers['Content-Type'];
        const res = await fetch('/api/v1/migration/parse-xlsx', { method: 'POST', headers, body: fd });
        const data = await res.json();
        if (!res.ok) {
            throw new Error(data.error || 'Could not parse Excel workbook.');
        }
        return {
            format: 'xlsx',
            filename: name,
            size: Number(file.size || 0),
            isLobeyArchive: false,
            datasets: data.datasets || []
        };
    }

    const rawText = await file.text();

    if (ext === '.json' || ext === '.ndjson' || rawText.trim().startsWith('{') || rawText.trim().startsWith('[')) {
        const res = parseJsonDataset(rawText, name);
        return { ...res, filename: name, size: Number(file.size || 0) };
    }

    if (ext === '.sql' || /\b(?:INSERT\s+(?:IGNORE\s+)?INTO|REPLACE\s+INTO|CREATE\s+TABLE)\b/i.test(rawText.slice(0, 4000))) {
        const res = parseSqlDump(rawText);
        if (res.datasets.length === 0) {
            throw new Error('No INSERT or REPLACE data statements were found in that .sql file.');
        }
        return { ...res, filename: name, size: Number(file.size || 0), isLobeyArchive: false };
    }

    const delimited = parseDelimitedText(rawText, name.replace(/\.[^.]+$/, '') || 'Sheet1');
    return {
        format: delimited.delimiter === '\t' ? 'tsv' : 'csv',
        filename: name,
        size: Number(file.size || 0),
        isLobeyArchive: false,
        datasets: delimited.records.length > 0 ? [delimited] : []
    };
}

// ============================================================================
// 3. HEURISTIC AUTO-CLASSIFIER, FUZZY MAPPER & VALUE FINGERPRINTING
// ============================================================================

function normalizeKey(str) {
    return String(str || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
}

function levenshtein(a, b) {
    const m = a.length;
    const n = b.length;
    if (m === 0) return n;
    if (n === 0) return m;
    const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
    for (let i = 0; i <= m; i++) dp[i][0] = i;
    for (let j = 0; j <= n; j++) dp[0][j] = j;
    for (let i = 1; i <= m; i++) {
        for (let j = 1; j <= n; j++) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
        }
    }
    return dp[m][n];
}

function similarity(a, b) {
    const na = normalizeKey(a);
    const nb = normalizeKey(b);
    if (!na || !nb) return 0;
    if (na === nb) return 1.0;
    if (na.includes(nb) || nb.includes(na)) return 0.86;
    const maxLen = Math.max(na.length, nb.length);
    return Math.max(0, 1 - levenshtein(na, nb) / maxLen);
}

/**
 * Classifies which Lobey entity a parsed table/sheet most likely represents.
 */
export function classifyDataset(dataset) {
    const nameNorm = normalizeKey(dataset?.name || '');
    const headersNorm = (dataset?.headers || []).map(normalizeKey);

    // Exact Lobey table name match
    if (ENTITY_SCHEMAS[nameNorm]) {
        return { entity: nameNorm, confidence: 0.99 };
    }
    if (nameNorm === 'users' || nameNorm.includes('staff') || nameNorm.includes('teacher')) {
        return { entity: 'staff', confidence: 0.92 };
    }

    let bestEntity = 'students';
    let bestScore = -1;

    for (const [entityKey, schema] of Object.entries(ENTITY_SCHEMAS)) {
        let score = 0;
        if (nameNorm.includes(entityKey) || (entityKey === 'students' && (nameNorm.includes('student') || nameNorm.includes('pupil') || nameNorm.includes('roster')))) {
            score += 3;
        }
        if (entityKey === 'bursary_ledger_entries' && (nameNorm.includes('bursary') || nameNorm.includes('ledger') || nameNorm.includes('payment') || nameNorm.includes('receipt'))) {
            score += 3;
        }
        if (entityKey === 'fee_structures' && (nameNorm.includes('fee') || nameNorm.includes('tuition'))) {
            score += 3;
        }
        if (entityKey === 'assessments' && (nameNorm.includes('score') || nameNorm.includes('grade') || nameNorm.includes('result') || nameNorm.includes('broadsheet'))) {
            score += 3;
        }
        if (entityKey === 'class_arms' && (nameNorm.includes('class') || nameNorm.includes('arm'))) {
            score += 2.5;
        }
        if (entityKey === 'subjects' && (nameNorm.includes('subject') || nameNorm.includes('course'))) {
            score += 3;
        }

        for (const f of schema.fields) {
            let bestFieldMatch = 0;
            for (const h of headersNorm) {
                for (const alias of f.aliases) {
                    const sim = similarity(h, alias);
                    if (sim > bestFieldMatch) bestFieldMatch = sim;
                }
            }
            if (bestFieldMatch >= 0.82) score += bestFieldMatch;
        }

        if (score > bestScore) {
            bestScore = score;
            bestEntity = entityKey;
        }
    }

    return {
        entity: bestEntity,
        confidence: Math.min(0.98, Math.max(0.45, Number((bestScore / 7).toFixed(2))))
    };
}

/**
 * Fuzzy header matching + sample value fingerprinting for a chosen target entity.
 */
export function autoMapColumns(headers, records, entity = 'students') {
    const schema = ENTITY_SCHEMAS[entity] || ENTITY_SCHEMAS.students;
    const mapping = {};
    const usedHeaders = new Set();

    // Pass 1: Exact alias & high-similarity header matching
    for (const field of schema.fields) {
        let bestH = '';
        let bestSim = 0;
        for (const h of headers) {
            if (usedHeaders.has(h)) continue;
            for (const alias of field.aliases) {
                const sim = similarity(h, alias);
                if (sim > bestSim) {
                    bestSim = sim;
                    bestH = h;
                }
            }
        }
        if (bestH && bestSim >= 0.78) {
            mapping[field.key] = bestH;
            usedHeaders.add(bestH);
        }
    }

    // Pass 2: Value-distribution fingerprinting for unmapped columns
    const sample = (records || []).slice(0, 25);
    if (sample.length > 0) {
        for (const h of headers) {
            if (usedHeaders.has(h)) continue;
            const vals = sample.map((r) => String(r[h] ?? '').trim()).filter(Boolean);
            if (vals.length === 0) continue;

            const ratio = (re) => vals.filter((v) => re.test(v)).length / vals.length;

            if (entity === 'staff' && !mapping.email && ratio(/^[^\s@]+@[^\s@]+\.[^\s@]+$/) >= 0.7) {
                mapping.email = h;
                usedHeaders.add(h);
            } else if (entity === 'students' && !mapping.guardian_phone && ratio(/^\+?\d[\d\s\-()]{8,}$/) >= 0.7) {
                mapping.guardian_phone = h;
                usedHeaders.add(h);
            } else if (entity === 'students' && !mapping.gender && ratio(/^(m|f|male|female|boy|girl)$/i) >= 0.8) {
                mapping.gender = h;
                usedHeaders.add(h);
            } else if (entity === 'students' && !mapping.date_of_birth && ratio(/^\d{4}-\d{2}-\d{2}$|^\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4}$/) >= 0.7) {
                mapping.date_of_birth = h;
                usedHeaders.add(h);
            }
        }
    }

    return mapping;
}

// ============================================================================
// 4. DETERMINISTIC ROW TRANSFORMS & NORMALIZATION
// ============================================================================

export function splitFullName(rawName) {
    const s = String(rawName || '').trim().replace(/\s+/g, ' ');
    if (!s) return { first_name: '', last_name: '' };
    if (s.includes(',')) {
        const [last, rest] = s.split(',').map((p) => p.trim());
        return { first_name: rest || last, last_name: last || '' };
    }
    const parts = s.split(' ');
    if (parts.length === 1) return { first_name: parts[0], last_name: parts[0] };
    return {
        first_name: parts.slice(0, -1).join(' '),
        last_name: parts[parts.length - 1]
    };
}

export function splitCombinedClass(rawClass) {
    const s = String(rawClass || '').trim().replace(/\s+/g, ' ');
    if (!s) return { class_level: 'Primary 1', arm: 'A' };

    // Patterns: "JSS 1A", "JSS1-B", "Primary 3 Gold", "Grade 5 - Blue", "SSS 2 (Science)"
    const hyphen = s.match(/^(.+?)\s*[-\u2013\/|]\s*([A-Za-z0-9]+)$/);
    if (hyphen) return { class_level: hyphen[1].trim(), arm: hyphen[2].trim() };

    const glued = s.match(/^((?:JSS|SSS|SS|JS|PRY|PRIMARY|GRADE|YEAR|NURSERY|BASIC|FORM)\s*\d+)\s*([A-Za-z]{1,12})$/i);
    if (glued) return { class_level: glued[1].replace(/([A-Za-z])(\d)/, '$1 $2').trim(), arm: glued[2].trim() };

    const spaced = s.match(/^(.+\d)\s+([A-Za-z0-9]{1,16})$/);
    if (spaced) return { class_level: spaced[1].trim(), arm: spaced[2].trim() };

    return { class_level: s, arm: 'A' };
}

export function normalizeDateStr(raw) {
    const s = String(raw || '').trim();
    if (!s) return null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    const dmy = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
    if (dmy) {
        let yr = Number(dmy[3]);
        if (yr < 100) yr += yr > 30 ? 1900 : 2000;
        const mm = String(Math.min(12, Math.max(1, Number(dmy[2])))).padStart(2, '0');
        const dd = String(Math.min(31, Math.max(1, Number(dmy[1])))).padStart(2, '0');
        return `${yr}-${mm}-${dd}`;
    }
    return null;
}

export function parseCurrencyAmount(raw) {
    const cleaned = String(raw ?? '').replace(/[^0-9.-]/g, '');
    const num = Number(cleaned);
    return Number.isFinite(num) && num > 0 ? Math.round(num * 100) / 100 : 0;
}

/**
 * Applies column mapping + deterministic transforms to a raw source record for a target entity.
 */
export function transformRecord(rec, mapping, entity) {
    const val = (key) => {
        const col = mapping[key];
        return col ? String(rec[col] ?? '').trim() : '';
    };

    if (entity === 'students') {
        let fn = val('first_name');
        let ln = val('last_name');
        if ((!fn || !ln) && val('full_name')) {
            const sp = splitFullName(val('full_name'));
            fn = fn || sp.first_name;
            ln = ln || sp.last_name;
        }
        let level = val('class_level');
        let arm = val('arm');
        if (!level && val('class_combined')) {
            const sp = splitCombinedClass(val('class_combined'));
            level = sp.class_level;
            arm = arm || sp.arm;
        } else if (level && !arm) {
            const sp = splitCombinedClass(level);
            level = sp.class_level;
            arm = sp.arm;
        }
        const genRaw = val('gender').toUpperCase();
        const gender = genRaw.startsWith('F') || genRaw.startsWith('G') ? 'F' : 'M';
        return {
            admission_no: val('admission_no').toUpperCase(),
            first_name: fn,
            last_name: ln,
            gender,
            date_of_birth: normalizeDateStr(val('date_of_birth')),
            class_level: level || 'Primary 1',
            arm: arm || 'A',
            guardian_name: val('guardian_name'),
            guardian_phone: val('guardian_phone'),
            opening_balance: parseCurrencyAmount(val('opening_balance')),
            status: (val('status') || 'active').toLowerCase()
        };
    }

    if (entity === 'class_arms') {
        return {
            stage_name: val('stage_name') || 'General',
            level_name: val('level_name'),
            arm_label: val('arm_label') || 'A',
            capacity: Math.max(5, Number(val('capacity')) || 40)
        };
    }

    if (entity === 'subjects') {
        const name = val('name');
        const code = (val('code') || name.replace(/[^A-Za-z0-9]/g, '').slice(0, 4)).toUpperCase();
        return {
            code,
            name: name || code,
            stage_scope: val('stage_scope') || 'ALL'
        };
    }

    if (entity === 'fee_structures') {
        return {
            title: val('title'),
            amount: parseCurrencyAmount(val('amount')),
            academic_year: val('academic_year') || '2026/2027',
            term_label: val('term_label') || 'First Term',
            class_level: val('class_level'),
            arm: val('arm')
        };
    }

    if (entity === 'assessments') {
        return {
            admission_no: val('admission_no').toUpperCase(),
            full_name: val('full_name'),
            subject_code: val('subject_code'),
            academic_year: val('academic_year') || '2026/2027',
            term_label: val('term_label') || 'First Term',
            ca1: val('ca1') !== '' ? Number(val('ca1')) : '',
            ca2: val('ca2') !== '' ? Number(val('ca2')) : '',
            exam: val('exam') !== '' ? Number(val('exam')) : '',
            total_score: val('total_score') !== '' ? Number(val('total_score')) : '',
            grade_letter: val('grade_letter'),
            remark: val('remark')
        };
    }

    if (entity === 'bursary_ledger_entries') {
        const t = val('entry_type').toLowerCase();
        return {
            admission_no: val('admission_no').toUpperCase(),
            entry_type: ['credit', 'payment', 'paid', 'receipt'].includes(t) ? 'credit' : 'debit',
            amount: parseCurrencyAmount(val('amount')),
            title: val('title') || 'Imported Ledger Entry',
            academic_year: val('academic_year') || '2026/2027',
            term_label: val('term_label') || 'First Term',
            receipt_no: val('receipt_no'),
            payment_channel: val('payment_channel') || 'bank_transfer',
            external_reference: val('external_reference')
        };
    }

    if (entity === 'staff') {
        return {
            full_name: val('full_name'),
            email: val('email').toLowerCase(),
            staff_or_student_code: val('staff_or_student_code').toUpperCase(),
            role: (val('role') || 'teacher').toLowerCase()
        };
    }

    return rec;
}

// ============================================================================
// 5. LOCAL PII MASKING (Runs in browser BEFORE any AI schema request)
// ============================================================================

export function buildMaskedSchemaSummary(datasets) {
    const piiHints = ['name', 'surname', 'first', 'last', 'guardian', 'parent', 'phone', 'mobile', 'tel', 'email', 'mail', 'address', 'dob', 'birth'];
    return (datasets || []).slice(0, 8).map((ds) => {
        const headers = (ds.headers || []).slice(0, 40);
        const sampleRows = (ds.records || []).slice(0, 4).map((row, idx) => {
            const clean = {};
            headers.forEach((h) => {
                const v = String(row[h] ?? '').trim();
                if (!v) { clean[h] = ''; return; }
                const hl = h.toLowerCase();
                if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) {
                    clean[h] = `user${idx + 1}@example.test`;
                } else if (/^\+?\d[\d\s\-()]{7,}$/.test(v)) {
                    clean[h] = `+234800000000${idx + 1}`;
                } else if (piiHints.some((hint) => hl.includes(hint))) {
                    clean[h] = hl.includes('dob') || hl.includes('birth')
                        ? `2012-05-0${idx + 1}`
                        : `Sample Person ${String.fromCharCode(65 + idx)}`;
                } else {
                    clean[h] = v.slice(0, 50);
                }
            });
            return clean;
        });
        return {
            table_name: ds.name || 'sheet',
            row_count: (ds.records || []).length,
            headers,
            sample_rows: sampleRows
        };
    });
}

// ============================================================================
// 6. CLIENT-SIDE PORTABLE SQL DUMP GENERATOR (Works 100% Offline)
// ============================================================================

const SECRET_KEYS = new Set(['password_hash', 'offline_pin_hash', 'encrypted_credentials', 'token_hash']);

function sqlQuote(v) {
    if (v === null || v === undefined) return 'NULL';
    if (typeof v === 'number' && Number.isFinite(v)) return String(v);
    if (typeof v === 'boolean') return v ? '1' : '0';
    const str = typeof v === 'object' ? JSON.stringify(v) : String(v);
    return `'${str.replace(/\\/g, '\\\\').replace(/'/g, "''").replace(/\r/g, '\\r').replace(/\n/g, '\\n')}'`;
}

export function generateClientSqlDump(archive) {
    const t = archive?.tenant || {};
    const lines = [
        '-- ============================================================================',
        '-- Lobey OS Offline Local SQL Snapshot (Secret-Sanitized)',
        `-- School: ${(t.school_name || 'Lobey School').replace(/[\r\n]/g, ' ')} (${t.subdomain || ''})`,
        `-- Exported At: ${archive?.exported_at || new Date().toISOString()}`,
        '-- ============================================================================',
        'SET NAMES utf8mb4;',
        'SET FOREIGN_KEY_CHECKS = 0;',
        ''
    ];

    const tables = archive?.tables || {};
    for (const [table, rows] of Object.entries(tables)) {
        if (!Array.isArray(rows) || rows.length === 0) continue;
        lines.push(`-- Table: ${table} (${rows.length} rows)`);
        for (const row of rows) {
            const cols = Object.keys(row).filter((k) => !SECRET_KEYS.has(k));
            if (cols.length === 0) continue;
            const vals = cols.map((c) => sqlQuote(row[c]));
            lines.push(`REPLACE INTO \`${table}\` (\`${cols.join('`, `')}\`) VALUES (${vals.join(', ')});`);
        }
        lines.push('');
    }
    lines.push('SET FOREIGN_KEY_CHECKS = 1;');
    lines.push('');
    return lines.join('\n');
}

/**
 * Transforms any parsed multi-format upload (CSV, JSON, SQL, XLSX) into a structured
 * institutional configuration payload suitable for AiConfigExecutor and 1-click onboarding.
 */
export function buildFileConfigurationPayload(parsedUpload, { academicYear = '2026/2027', termLabel = 'First Term' } = {}) {
    if (!parsedUpload || !Array.isArray(parsedUpload.datasets)) {
        return {};
    }

    const payload = {
        school_profile: {},
        academic_calendar: null,
        assessment_weights: null,
        grading_scale: null,
        class_arms: [],
        subjects: [],
        staff: [],
        fee_structures: [],
        students: [],
        assessments: [],
        bursary_ledger_entries: [],
        modules: [
            { slug: 'cbt_exams', is_enabled: true },
            { slug: 'bursary_ledger', is_enabled: true },
            { slug: 'teacher_portal', is_enabled: true },
            { slug: 'student_portal', is_enabled: true }
        ],
        complete_onboarding: true
    };

    // 1. Profile & branding from metadata
    if (parsedUpload.schoolProfile && typeof parsedUpload.schoolProfile === 'object') {
        Object.assign(payload.school_profile, parsedUpload.schoolProfile);
    }
    if (parsedUpload.tenantMeta && typeof parsedUpload.tenantMeta === 'object') {
        if (parsedUpload.tenantMeta.school_name) payload.school_profile.school_name = parsedUpload.tenantMeta.school_name;
        if (parsedUpload.tenantMeta.document_branding) Object.assign(payload.school_profile, parsedUpload.tenantMeta.document_branding);
    }

    // 2. Academic config from archive metadata
    if (parsedUpload.institutionalConfig && typeof parsedUpload.institutionalConfig === 'object') {
        const ic = parsedUpload.institutionalConfig;
        if (ic.calendar) payload.academic_calendar = ic.calendar;
        if (ic.columns) payload.assessment_weights = { columns: ic.columns };
        if (ic.grading_scale) payload.grading_scale = { bands: ic.grading_scale };
    }

    const discoveredArms = new Map();
    const discoveredSubjects = new Map();
    const discoveredStaff = new Map();
    const discoveredFees = new Map();
    const discoveredStudents = [];
    const discoveredAssessments = [];
    const discoveredLedgerEntries = [];

    for (const ds of parsedUpload.datasets) {
        const dsName = String(ds?.name || '').toLowerCase();
        const cls = classifyDataset(ds);

        // Check for tenant row in SQL dump or JSON
        if (dsName === 'tenants' || dsName === 'schools' || dsName === 'school_profile') {
            const row = ds.records?.[0];
            if (row) {
                if (row.school_name) payload.school_profile.school_name = row.school_name;
                if (row.motto) payload.school_profile.motto = row.motto;
                if (row.address) payload.school_profile.address = row.address;
                if (row.phone) payload.school_profile.phone = row.phone;
                if (row.email) payload.school_profile.email = row.email;
                if (row.document_branding_json) {
                    try {
                        const b = JSON.parse(row.document_branding_json);
                        Object.assign(payload.school_profile, b);
                    } catch {}
                }
                if (row.custom_academic_config) {
                    try {
                        const ac = JSON.parse(row.custom_academic_config);
                        if (ac.calendar) payload.academic_calendar = ac.calendar;
                        if (ac.columns) payload.assessment_weights = { columns: ac.columns };
                        if (ac.grading_scale) payload.grading_scale = { bands: ac.grading_scale };
                    } catch {}
                }
            }
            continue;
        }

        const map = autoMapColumns(ds.headers, ds.records, cls.entity);
        const normRows = ds.records.map((r) => transformRecord(r, map, cls.entity));

        if (cls.entity === 'class_arms') {
            normRows.forEach((a) => {
                if (!a.level_name) return;
                const k = `${a.level_name}|${a.arm_label || 'A'}`.toLowerCase();
                if (!discoveredArms.has(k)) {
                    discoveredArms.set(k, {
                        stage_name: a.stage_name || 'General',
                        level_name: a.level_name,
                        arm_label: a.arm_label || 'A',
                        capacity: Number(a.capacity) || 35
                    });
                }
            });
        } else if (cls.entity === 'subjects') {
            normRows.forEach((s) => {
                const code = String(s.code || '').trim();
                const name = String(s.name || '').trim();
                if (!code && !name) return;
                const c = (code || name.replace(/[^A-Za-z0-9]/g, '').slice(0, 8)).toUpperCase();
                if (!discoveredSubjects.has(c)) {
                    discoveredSubjects.set(c, {
                        code: c,
                        name: name || c,
                        stage_scope: s.stage_scope || 'ALL'
                    });
                }
            });
        } else if (cls.entity === 'staff') {
            normRows.forEach((stf) => {
                if (!stf.full_name || !stf.email) return;
                const emailKey = stf.email.toLowerCase();
                if (!discoveredStaff.has(emailKey)) {
                    discoveredStaff.set(emailKey, stf);
                }
            });
        } else if (cls.entity === 'fee_structures') {
            normRows.forEach((f) => {
                const title = String(f.title || '').trim();
                const amt = Number(f.amount || 0);
                if (title && amt > 0) {
                    discoveredFees.set(title.toLowerCase(), {
                        title,
                        amount: amt,
                        academic_year: f.academic_year || academicYear,
                        term_label: f.term_label || termLabel,
                        class_level: f.class_level || '',
                        arm: f.arm || ''
                    });
                }
            });
        } else if (cls.entity === 'students') {
            normRows.forEach((st) => {
                if (!st.first_name || !st.last_name) return;
                discoveredStudents.push(st);
                if (st.class_level) {
                    const k = `${st.class_level}|${st.arm || 'A'}`.toLowerCase();
                    if (!discoveredArms.has(k)) {
                        discoveredArms.set(k, {
                            stage_name: 'General',
                            level_name: st.class_level,
                            arm_label: st.arm || 'A',
                            capacity: 40
                        });
                    }
                }
            });
        } else if (cls.entity === 'assessments') {
            normRows.forEach((ass) => {
                if ((!ass.admission_no && !ass.full_name) || !ass.subject_code) return;
                discoveredAssessments.push({
                    ...ass,
                    academic_year: ass.academic_year || academicYear,
                    term_label: ass.term_label || termLabel
                });
            });
        } else if (cls.entity === 'bursary_ledger_entries') {
            normRows.forEach((led) => {
                if (!led.admission_no || !(led.amount > 0)) return;
                discoveredLedgerEntries.push({
                    ...led,
                    academic_year: led.academic_year || academicYear,
                    term_label: led.term_label || termLabel
                });
            });
        }
    }

    if (discoveredArms.size > 0) {
        payload.class_arms = Array.from(discoveredArms.values());
    }
    if (discoveredSubjects.size > 0) {
        payload.subjects = Array.from(discoveredSubjects.values());
    }
    if (discoveredStaff.size > 0) {
        payload.staff = Array.from(discoveredStaff.values());
    }
    if (discoveredFees.size > 0) {
        payload.fee_structures = Array.from(discoveredFees.values());
    }
    if (discoveredStudents.length > 0) {
        payload.students = discoveredStudents.slice(0, 1500);
    }
    if (discoveredAssessments.length > 0) {
        payload.assessments = discoveredAssessments.slice(0, 5000);
    }
    if (discoveredLedgerEntries.length > 0) {
        payload.bursary_ledger_entries = discoveredLedgerEntries.slice(0, 5000);
    }

    if (!payload.academic_calendar) {
        payload.academic_calendar = {
            current_session: academicYear,
            active_term: termLabel
        };
    }

    return payload;
}