/**
 * ============================================================================
 * LOBEY OS — CANONICAL SHARED UTILITIES
 * Single source of truth for HTML escaping and safe JSON parsing.
 * ============================================================================
 */

export { escapeHtml } from './ui/html.js';

export function safeParseJson(value, fallback = null) {
    if (value && typeof value === 'object') return value;
    if (typeof value !== 'string' || !value.trim()) return fallback;
    try {
        return JSON.parse(value);
    } catch {
        return fallback;
    }
}
