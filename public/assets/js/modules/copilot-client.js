import { applyServerDeltas, getMeta, setMeta } from '../db.js';

export const COPILOT_PROD_URL = 'https://flow.stac.ink/webhook/3907604a-f802-4ae6-bb1d-1bf341b22fef';
export const COPILOT_TEST_URL = 'https://flow.stac.ink/webhook-test/3907604a-f802-4ae6-bb1d-1bf341b22fef';

/**
 * Determine whether a prompt or uploaded file should be handled by the
 * autonomous n8n Co-Pilot or Lobey's local Before -> After dry-run planner.
 */
export function detectAutonomousIntent(prompt = '', hasFile = false) {
    const text = String(prompt || '').trim();
    if (hasFile || /\b(onboard|migrate|migration|bulk\s*import|provision\s*students)\b/i.test(text)) {
        return 'onboard_migration';
    }
    if (/\b(report\s*card|result\s*sheet|student\s*result|transcript|print\s*result)\b/i.test(text)) {
        return 'student_report_card';
    }
    if (/\b(financial\s*report|bursary\s*report|debtors?|arrears|fee\s*collection|revenue\s*report)\b/i.test(text)) {
        return 'financial_report';
    }
    if (/\b(executive\s*audit|swot|school\s*health\s*audit|diagnostic\s*audit)\b/i.test(text)) {
        return 'executive_audit';
    }
    return null;
}

/**
 * Extract admission number (e.g. WPS/2024/0192 or STD-0014) or student name from prompt.
 */
export function extractStudentTarget(prompt = '') {
    const text = String(prompt || '').trim();
    const admMatch = text.match(/\b([A-Z]{2,10}[\/\-](?:\d{2,4}[\/\-])?\d{2,6})\b/i);
    const forMatch = text.match(/\bfor\s+([A-Za-z]+(?:\s+[A-Za-z]+){1,2})\b/i);
    return {
        admissionNo: admMatch ? admMatch[1].toUpperCase() : '',
        studentName: !admMatch && forMatch ? forMatch[1].trim() : '',
    };
}

async function resolveJwtToken(tenantId) {
    if (tenantId) {
        const stored = localStorage.getItem(`lobey_jwt_${tenantId}`);
        if (stored) return stored;
    }
    try {
        const res = await fetch('/api/v1/auth/session-status', {
            method: 'GET',
            credentials: 'same-origin',
            headers: { Accept: 'application/json' },
        });
        if (!res.ok) return '';
        const data = await res.json();
        return data?.authenticated && data?.token ? data.token : '';
    } catch {
        return '';
    }
}

async function pullServerDeltas(tenant, token) {
    if (!tenant?.id || !tenant?.subdomain) return;
    const cursorKey = `cursor_${tenant.id}`;
    const lastSyncMs = Number(await getMeta(cursorKey, 0)) || 0;

    const res = await fetch('/api/v1/sync', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
            'Content-Type': 'application/json',
            'X-Tenant-Subdomain': tenant.subdomain,
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ mutations: [], last_sync_ms: lastSyncMs }),
    });
    if (!res.ok) return;

    const data = await res.json();
    if (data?.deltas) await applyServerDeltas(data.deltas);
    if (data?.server_time_ms) await setMeta(cursorKey, Number(data.server_time_ms));
}

export async function runAutonomousCopilot({
    tenant,
    prompt = '',
    intent = '',
    file = null,
    academicYear = '2026/2027',
    termLabel = 'First Term',
    duplicatePolicy = 'update',
    defaultStudentPassword = 'student123',
    useTestWebhook = false,
} = {}) {
    const subdomain = (tenant?.subdomain || document.body?.dataset?.subdomain || '').trim().toLowerCase();
    if (!subdomain) {
        throw new Error('Active school subdomain could not be resolved.');
    }

    const token = await resolveJwtToken(tenant?.id);
    if (!token) {
        throw new Error('Please sign in with an active password session before launching Autonomous Co-Pilot.');
    }

    // Allows local XAMPP testing via Cloudflare Tunnel URL stored in localStorage.lobey_public_base_url
    const lobeyBaseUrl = (
        localStorage.getItem('lobey_public_base_url') || window.location.origin
    ).replace(/\/$/, '');

    const resolvedIntent = intent || detectAutonomousIntent(prompt, file instanceof File) || 'executive_audit';
    const studentTarget = resolvedIntent === 'student_report_card'
        ? extractStudentTarget(prompt)
        : { admissionNo: '', studentName: '' };

    const webhookUrl = useTestWebhook ? COPILOT_TEST_URL : COPILOT_PROD_URL;
    const headers = {
        Authorization: `Bearer ${token}`,
        'X-Tenant-Subdomain': subdomain,
    };

    let fetchOpts;
    if (file instanceof File) {
        const form = new FormData();
        form.append('file', file, file.name);
        form.append('lobey_base_url', lobeyBaseUrl);
        form.append('tenant_subdomain', subdomain);
        form.append('lobey_token', token);
        form.append('action', resolvedIntent);
        if (prompt) form.append('prompt', prompt);
        form.append('academic_year', academicYear);
        form.append('term_label', termLabel);
        form.append('duplicate_policy', duplicatePolicy);
        form.append('default_student_password', defaultStudentPassword);
        fetchOpts = { method: 'POST', headers, body: form };
    } else {
        headers['Content-Type'] = 'application/json';
        fetchOpts = {
            method: 'POST',
            headers,
            body: JSON.stringify({
                lobey_base_url: lobeyBaseUrl,
                tenant_subdomain: subdomain,
                lobey_token: token,
                action: resolvedIntent,
                prompt,
                admission_no: studentTarget.admissionNo,
                student_name: studentTarget.studentName,
                academic_year: academicYear,
                term_label: termLabel,
            }),
        };
    }

    const res = await fetch(webhookUrl, fetchOpts);
    const result = await res.json().catch(() => ({}));

    if (!res.ok) {
        const err = new Error(result.message || result.error || `Co-Pilot returned HTTP ${res.status}`);
        err.status = res.status;
        err.code = result.error_code || 'COPILOT_ERROR';
        err.details = result;
        throw err;
    }

    if (result.intent === 'onboard_migration' && result.status === 'completed') {
        await pullServerDeltas(tenant, token);
    }

    return result;
}