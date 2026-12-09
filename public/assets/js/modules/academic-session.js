/**
 * LOBEY OS - Academic Session & Term Dependency Engine
 *
 * Enforces strict educational ERP rule:
 * Academic Terms strictly belong to an Academic Session.
 * A session MUST be selected before terms are fetched, and its session_id
 * (or academic_year) must be properly passed to any subsequent terms query.
 */

import { escapeHtml } from '../ui/components.js';

export const DEFAULT_ACADEMIC_SESSION = '2026/2027';
export const DEFAULT_TERM_LABELS = ['First Term', 'Second Term', 'Third Term'];

/**
 * Canonical single source of truth for a tenant's active academic calendar.
 * @param {object} tenant
 * @returns {{ currentSession: string, activeTerm: string, labels: string[] }}
 */
export function getActiveCalendar(tenant) {
    const cal = tenant?.curriculum?.calendar || {};
    const labels = Array.isArray(cal.labels) && cal.labels.length > 0
        ? cal.labels.map((l) => String(l).trim()).filter(Boolean)
        : DEFAULT_TERM_LABELS;
    const currentSession = String(cal.current_session || DEFAULT_ACADEMIC_SESSION).trim();
    const activeTerm = String(cal.active_term || labels[0] || DEFAULT_TERM_LABELS[0]).trim();
    return { currentSession, activeTerm, labels };
}

/**
 * Returns the list of academic sessions configured for this tenant,
 * sorted with the current/active session prioritized.
 *
 * @param {object} tenant
 * @returns {Array<{ id: string, name: string, is_current: boolean, terms_count: number }>}
 */
export function getAvailableSessions(tenant) {
    const cal = tenant?.curriculum?.calendar || {};
    const curSession = String(cal.current_session || '2026/2027').trim();
    const sessionsMap = new Map();

    // 1. Explicitly configured sessions in tenant academic calendar
    if (Array.isArray(cal.sessions) && cal.sessions.length > 0) {
        for (const s of cal.sessions) {
            const sid = String(s.id || s.name || '').trim();
            if (sid) {
                sessionsMap.set(sid, {
                    id: sid,
                    name: String(s.name || sid).trim(),
                    is_current: sid === curSession,
                    terms_count: Array.isArray(s.terms) ? s.terms.length : (cal.labels?.length || 3)
                });
            }
        }
    }

    // 2. Standard historical and upcoming sessions fallback
    const standardWindow = [curSession, '2024/2025', '2025/2026', '2026/2027', '2027/2028', '2028/2029'];
    for (const yr of standardWindow) {
        if (yr && !sessionsMap.has(yr)) {
            sessionsMap.set(yr, {
                id: yr,
                name: yr,
                is_current: yr === curSession,
                terms_count: cal.labels?.length || 3
            });
        }
    }

    const list = Array.from(sessionsMap.values());
    list.sort((a, b) => {
        if (a.is_current) return -1;
        if (b.is_current) return 1;
        return b.id.localeCompare(a.id);
    });
    return list;
}

/**
 * Fetches the academic terms belonging to a specific session.
 * Throws an Error if sessionId is missing or empty.
 *
 * @param {object} tenant
 * @param {string} sessionId - The academic session ID / academic year (e.g. '2026/2027')
 * @returns {Promise<Array<{ id: string, label: string, session_id: string, is_active: boolean }>>}
 */
export async function fetchTermsForSession(tenant, sessionId) {
    const cleanSession = String(sessionId || '').trim();
    if (!cleanSession) {
        throw new Error('A valid academic session must be selected before terms can be fetched.');
    }

    const cal = tenant?.curriculum?.calendar || {};
    const curSession = String(cal.current_session || '2026/2027').trim();
    const activeTerm = String(cal.active_term || 'First Term').trim();
    const defaultLabels = cal.labels && cal.labels.length > 0
        ? cal.labels
        : ['First Term', 'Second Term', 'Third Term'];

    // Online fetch from the dedicated terms endpoint
    try {
        const res = await fetch(`/api/v1/academics/terms?session_id=${encodeURIComponent(cleanSession)}`, {
            headers: { 'Accept': 'application/json' }
        });
        if (res.ok) {
            const data = await res.json();
            if (Array.isArray(data.terms) && data.terms.length > 0) {
                return data.terms.map((t, idx) => ({
                    id: String(t.id || t.label || `term_${idx + 1}`),
                    label: String(t.label || t.id || `Term ${idx + 1}`),
                    session_id: cleanSession,
                    is_active: Boolean(t.is_active || (cleanSession === curSession && (t.label === activeTerm || t.id === activeTerm)))
                }));
            }
        }
    } catch {
        // Fall back to offline local resolution below
    }

    // Offline fallback: check if tenant calendar defines custom terms for this session
    let sessionTerms = null;
    if (Array.isArray(cal.sessions)) {
        const found = cal.sessions.find((s) => String(s.id || s.name || '').trim() === cleanSession);
        if (found && Array.isArray(found.terms) && found.terms.length > 0) {
            sessionTerms = found.terms;
        }
    }

    if (!sessionTerms) {
        sessionTerms = defaultLabels;
    }

    return sessionTerms.map((t, idx) => {
        const label = typeof t === 'object' ? String(t.label || t.name || '') : String(t);
        const id = typeof t === 'object' ? String(t.id || label) : label;
        return {
            id,
            label,
            session_id: cleanSession,
            is_active: cleanSession === curSession && label === activeTerm
        };
    });
}

/**
 * Populates a `<select>` element with terms belonging to the chosen session.
 * Disables the dropdown if no session is selected or if terms are empty.
 *
 * @param {HTMLSelectElement} selectEl
 * @param {Array<{ id: string, label: string, is_active?: boolean }>} terms
 * @param {string} [selectedTerm]
 */
export function populateTermSelect(selectEl, terms, selectedTerm = '') {
    if (!selectEl) return;

    if (!Array.isArray(terms) || terms.length === 0) {
        selectEl.innerHTML = '<option value="">Select a session first...</option>';
        selectEl.disabled = true;
        return;
    }

    selectEl.disabled = false;
    let hasMatch = false;
    const optionsHtml = terms.map((t) => {
        const isMatch = (selectedTerm && (t.id === selectedTerm || t.label === selectedTerm)) || (!selectedTerm && t.is_active);
        if (isMatch) hasMatch = true;
        return `<option value="${escapeHtml(t.id || t.label)}" ${isMatch ? 'selected' : ''}>${escapeHtml(t.label || t.id)}</option>`;
    }).join('');

    selectEl.innerHTML = optionsHtml;

    // Default to first option if no match
    if (!hasMatch && terms.length > 0) {
        selectEl.value = terms[0].id || terms[0].label;
    }
}

/**
 * Wires a session <select> and term <select> element pair to enforce the dependency:
 * When session changes, terms are fetched with session_id passed to the query,
 * and the term select is populated dynamically.
 *
 * @param {object} params
 * @param {HTMLSelectElement} params.sessionSelect
 * @param {HTMLSelectElement} params.termSelect
 * @param {object} params.tenant
 * @param {string} [params.initialSession]
 * @param {string} [params.initialTerm]
 * @param {Function} [params.onSessionChange] - (sessionId, terms) => void
 * @param {Function} [params.onTermChange] - (termLabel, sessionId) => void
 */
export function wireSessionTermSelects({
    sessionSelect,
    termSelect,
    tenant,
    initialSession = '',
    initialTerm = '',
    onSessionChange = null,
    onTermChange = null
}) {
    if (!sessionSelect || !termSelect) return;

    let currentSession = initialSession || sessionSelect.value;
    let currentTerm = initialTerm || termSelect.value;
    let loadSeq = 0;

    const loadTermsForSelectedSession = async (sid, targetTerm = '') => {
        if (!sid) {
            populateTermSelect(termSelect, []);
            return;
        }

        const reqId = ++loadSeq;
        termSelect.disabled = true;
        termSelect.innerHTML = '<option value="">Loading terms...</option>';

        try {
            const terms = await fetchTermsForSession(tenant, sid);
            if (reqId !== loadSeq) return; // stale response; a newer session was selected
            populateTermSelect(termSelect, terms, targetTerm || currentTerm);
            currentTerm = termSelect.value;

            if (typeof onSessionChange === 'function') {
                onSessionChange(sid, terms);
            }
            if (typeof onTermChange === 'function') {
                onTermChange(currentTerm, sid);
            }
        } catch (err) {
            if (reqId !== loadSeq) return;
            termSelect.innerHTML = `<option value="">Could not load terms</option>`;
            termSelect.disabled = true;
            console.error('[Lobey AcademicSession]', err);
        }
    };

    sessionSelect.addEventListener('change', async (e) => {
        currentSession = e.target.value.trim();
        await loadTermsForSelectedSession(currentSession, '');
    });

    termSelect.addEventListener('change', (e) => {
        currentTerm = e.target.value;
        if (typeof onTermChange === 'function') {
            onTermChange(currentTerm, currentSession);
        }
    });

    // Initial load
    if (currentSession) {
        loadTermsForSelectedSession(currentSession, currentTerm);
    } else {
        populateTermSelect(termSelect, []);
    }
}

/**
 * Returns HTML markup for a side-by-side Session and Term selector.
 *
 * @param {object} params
 * @param {object} params.tenant
 * @param {string} [params.selectedSession]
 * @param {string} [params.selectedTerm]
 * @param {string} [params.sessionId]
 * @param {string} [params.termId]
 * @param {string} [params.sessionName]
 * @param {string} [params.termName]
 * @param {string} [params.className]
 * @param {string} [params.size]
 * @param {boolean} [params.includeLabels]
 */
export function renderSessionTermControlsHtml({
    tenant,
    selectedSession = '',
    selectedTerm = '',
    sessionId = 'sel-session',
    termId = 'sel-term',
    sessionName = 'academic_year',
    termName = 'term_label',
    className = 'lobey-input',
    size = 'sm',
    includeLabels = true
}) {
    const sessions = getAvailableSessions(tenant);
    const cal = tenant?.curriculum?.calendar || {};
    const defaultSession = selectedSession || cal.current_session || '2026/2027';
    const defaultTerm = selectedTerm || cal.active_term || 'First Term';
    const terms = cal.labels || ['First Term', 'Second Term', 'Third Term'];
    const sizeCls = size ? `form-select-${size}` : '';

    return `
        <div class="row g-2 align-items-end">
            <div class="col-6">
                ${includeLabels ? `<label for="${escapeHtml(sessionId)}" class="lobey-label mb-1">Academic Session</label>` : ''}
                <select id="${escapeHtml(sessionId)}" name="${escapeHtml(sessionName)}" class="form-select ${sizeCls} ${className} font-mono-subtle tabular-nums" required>
                    ${sessions.map((s) => `
                        <option value="${escapeHtml(s.id)}" ${s.id === defaultSession ? 'selected' : ''}>
                            ${escapeHtml(s.name)}${s.is_current ? ' (Current)' : ''}
                        </option>
                    `).join('')}
                </select>
            </div>
            <div class="col-6">
                ${includeLabels ? `<label for="${escapeHtml(termId)}" class="lobey-label mb-1">Term / Period</label>` : ''}
                <select id="${escapeHtml(termId)}" name="${escapeHtml(termName)}" class="form-select ${sizeCls} ${className}" required>
                    ${terms.map((t) => `
                        <option value="${escapeHtml(t)}" ${t === defaultTerm ? 'selected' : ''}>${escapeHtml(t)}</option>
                    `).join('')}
                </select>
            </div>
        </div>
    `;
}
