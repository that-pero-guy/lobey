/**
 * ============================================================================
 * LOBEY OS — CANONICAL API CLIENT & AUTH HEADER RESOLVER
 * Single source of truth for Bearer JWT, Shared-Terminal PIN operator headers
 * (X-Lobey-Operator + X-Lobey-Session), and Tenant Subdomain headers.
 * ============================================================================
 */

export function getAuthHeaders(tenantId = '', operator = null, extra = {}) {
    const tid = String(tenantId || '').trim();
    const token = tid ? (localStorage.getItem(`lobey_jwt_${tid}`) || '') : '';
    const opId = operator?.id ? String(operator.id) : '';
    const sid = operator?.session_id
        || (tid && opId ? (sessionStorage.getItem(`lobey_sid_${tid}_${opId}`) || '') : '');

    return {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(opId ? { 'X-Lobey-Operator': opId } : {}),
        ...(sid ? { 'X-Lobey-Session': sid } : {}),
        ...extra
    };
}

export async function apiFetch(url, { tenantId = '', operator = null, headers = {}, ...options } = {}) {
    const mergedHeaders = {
        ...getAuthHeaders(tenantId, operator),
        ...headers
    };
    const res = await fetch(url, { ...options, headers: mergedHeaders });
    return res;
}
