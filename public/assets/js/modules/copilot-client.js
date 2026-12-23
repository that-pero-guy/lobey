import { applyServerDeltas, getMeta, setMeta } from '../db.js';
import { getActiveTerminalOperator } from '../terminal-switcher.js';
import { ensureTokens, loadTokenBalance } from './ai-token-manager.js';

export const COPILOT_PROD_URL = 'https://flow.stac.ink/webhook/3907604a-f802-4ae6-bb1d-1bf341b22fef';
export const COPILOT_WEBHOOK_STORAGE_KEY = 'lobey_n8n_copilot_webhook';

export function getCopilotWebhookUrl(tenantId = '') {
    const tenantKey = tenantId ? `lobey_n8n_copilot_webhook_${tenantId}` : '';
    const saved = (tenantKey && localStorage.getItem(tenantKey))
        || localStorage.getItem(COPILOT_WEBHOOK_STORAGE_KEY)
        || COPILOT_PROD_URL;
    return String(saved || '').trim();
}

export function setCopilotWebhookUrl(webhookUrl, tenantId = '') {
    const value = String(webhookUrl || '').trim();
    if (!/^https?:\/\/[^\s]+$/i.test(value)) {
        throw new Error('Enter a complete HTTP or HTTPS production webhook URL.');
    }
    if (tenantId) {
        localStorage.setItem(`lobey_n8n_copilot_webhook_${tenantId}`, value);
    } else {
        localStorage.setItem(COPILOT_WEBHOOK_STORAGE_KEY, value);
    }
    return value;
}

export const COPILOT_TOKEN_COSTS = {
    onboard_migration: 150,
    financial_report: 75,
    executive_audit: 50,
    student_report_card: 0
};

const NON_NAME_PHRASES = new Set([
    'first term', 'second term', 'third term', 'this term', 'last term',
    'current session', 'academic year', 'the student', 'this student',
    'my child', 'my ward', 'all students'
]);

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
    if (/\b(financial\s*report|bursary\s*report|debtors?|arrears|fee\s*collection|revenue\s*report|collection\s*rate)\b/i.test(text)) {
        return 'financial_report';
    }
    if (/\b(executive\s*audit|swot|school\s*health\s*audit|diagnostic\s*audit)\b/i.test(text)) {
        return 'executive_audit';
    }
    return null;
}

/**
 * Extract admission number (e.g. WPS/2024/0192, WPS/2024/JS1/0192, STD-0014)
 * or student name from natural-language prompt.
 */
export function extractStudentTarget(prompt = '') {
    const text = String(prompt || '').trim();
    const admMatch = text.match(/\b([A-Z]{2,10}(?:[\/\-][A-Z0-9]{1,8}){1,3})\b/i);
    const admissionNo = admMatch && /\d/.test(admMatch[1]) ? admMatch[1].toUpperCase() : '';

    let studentName = '';
    if (!admissionNo) {
        const forMatch = text.match(/\bfor\s+([A-Za-z][A-Za-z'-]+(?:\s+[A-Za-z][A-Za-z'-]+){1,2})\b/i);
        if (forMatch) {
            const candidate = forMatch[1].trim();
            if (!NON_NAME_PHRASES.has(candidate.toLowerCase()) && !/^(jss|sss|ss|primary|grade|basic)\b/i.test(candidate)) {
                studentName = candidate;
            }
        }
    }

    return { admissionNo, studentName };
}

async function resolveSessionCredentials(tenantId, operator = null) {
    let token = tenantId ? (localStorage.getItem(`lobey_jwt_${tenantId}`) || '') : '';
    let activeOp = operator;

    if (!activeOp?.id && tenantId) {
        try {
            activeOp = await getActiveTerminalOperator(tenantId);
        } catch {}
    }

    const sid = activeOp?.session_id
        || (tenantId && activeOp?.id ? sessionStorage.getItem(`lobey_sid_${tenantId}_${activeOp.id}`) : '')
        || '';

    if (!token) {
        try {
            const probeHeaders = { Accept: 'application/json' };
            if (activeOp?.id) probeHeaders['X-Lobey-Operator'] = activeOp.id;
            if (sid) probeHeaders['X-Lobey-Session'] = sid;

            const res = await fetch('/api/v1/auth/session-status', {
                method: 'GET',
                credentials: 'same-origin',
                headers: probeHeaders
            });
            if (res.ok) {
                const data = await res.json();
                if (data?.authenticated && data?.token) {
                    token = data.token;
                }
            }
        } catch {}
    }

    return { token, operator: activeOp, sessionId: sid };
}

async function pullServerDeltas(tenant, auth) {
    if (!tenant?.id || !tenant?.subdomain) return;
    const cursorKey = `cursor_${tenant.id}`;
    const lastSyncMs = Number(await getMeta(cursorKey, 0)) || 0;

    const res = await fetch('/api/v1/sync', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
            'Content-Type': 'application/json',
            'X-Tenant-Subdomain': tenant.subdomain,
            ...(auth.token ? { Authorization: `Bearer ${auth.token}` } : {}),
            ...(auth.operator?.id ? { 'X-Lobey-Operator': auth.operator.id } : {}),
            ...(auth.sessionId ? { 'X-Lobey-Session': auth.sessionId } : {})
        },
        body: JSON.stringify({ mutations: [], last_sync_ms: lastSyncMs })
    });
    if (!res.ok) return;

    const data = await res.json();
    if (data?.deltas) await applyServerDeltas(data.deltas);
    if (data?.server_time_ms) await setMeta(cursorKey, Number(data.server_time_ms));
}

export async function runAutonomousCopilot({
    tenant,
    operator = null,
    prompt = '',
    intent = '',
    file = null,
    academicYear = '2026/2027',
    termLabel = 'First Term',
    duplicatePolicy = 'update',
    defaultStudentPassword = 'student123'
} = {}) {
    const subdomain = (tenant?.subdomain || document.body?.dataset?.subdomain || '').trim().toLowerCase();
    if (!subdomain) {
        throw new Error('Active school subdomain could not be resolved.');
    }

    const auth = await resolveSessionCredentials(tenant?.id, operator);
    if (!auth.token && !auth.operator?.id) {
        throw new Error('Please sign in or unlock a staff terminal before launching Autonomous Co-Pilot.');
    }

    const lobeyBaseUrl = (
        localStorage.getItem('lobey_public_base_url') || window.location.origin
    ).replace(/\/$/, '');

    const resolvedIntent = intent || detectAutonomousIntent(prompt, file instanceof File) || 'executive_audit';
    const requiredTokens = COPILOT_TOKEN_COSTS[resolvedIntent] ?? 50;
    await ensureTokens(requiredTokens, tenant, auth.operator);

    const studentTarget = resolvedIntent === 'student_report_card'
        ? extractStudentTarget(prompt)
        : { admissionNo: '', studentName: '' };

    const webhookUrl = getCopilotWebhookUrl(tenant?.id);
    if (!/^https?:\/\/[^\s]+$/i.test(webhookUrl)) {
        throw new Error('A valid N8N production webhook URL is required. Configure it in Data Tools or AI Copilot.');
    }
    const headers = {
        'X-Tenant-Subdomain': subdomain,
        ...(auth.token ? { Authorization: `Bearer ${auth.token}` } : {}),
        ...(auth.operator?.id ? { 'X-Lobey-Operator': auth.operator.id } : {}),
        ...(auth.sessionId ? { 'X-Lobey-Session': auth.sessionId } : {})
    };

    let fetchOpts;
    if (file instanceof File) {
        const form = new FormData();
        form.append('file', file, file.name);
        form.append('lobey_base_url', lobeyBaseUrl);
        form.append('tenant_subdomain', subdomain);
        if (auth.token) form.append('lobey_token', auth.token);
        if (auth.operator?.id) form.append('operator_id', auth.operator.id);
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
                lobey_token: auth.token,
                operator_id: auth.operator?.id || '',
                action: resolvedIntent,
                prompt,
                admission_no: studentTarget.admissionNo,
                student_name: studentTarget.studentName,
                academic_year: academicYear,
                term_label: termLabel
            })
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
        await pullServerDeltas(tenant, auth);
    }

    if (tenant?.id) {
        await loadTokenBalance(tenant.id);
    }

    return result;
}