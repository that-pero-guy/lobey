import { db, applyServerDeltas, getMeta, setMeta } from './db.js';

let syncInFlight = false;
const syncQueuedTenants = new Set();
const SYNC_TIMEOUT_MS = 45000;

export function isSyncInProgress() {
    return syncInFlight;
}

/**
 * Queue an offline-first mutation atomically
 */
export async function enqueueMutation({ tenantId, userId, moduleSlug, entityTable, entityId, action, payload, label }) {
    const isImpersonating = sessionStorage.getItem('lobey_is_impersonating') === 'true' || (sessionStorage.getItem('lobey_support_token') && sessionStorage.getItem('lobey_support_control_mode') !== 'full_control');
    if (isImpersonating && entityTable !== 'terminal_audit_logs') {
        throw new Error('Support accounts have read-only access. Modifications are disabled.');
    }
    const mutation = {
        mutation_id: crypto.randomUUID(),
        tenant_id: tenantId,
        user_id: userId || 'terminal',
        module_slug: moduleSlug || 'core_academics',
        entity_table: entityTable,
        entity_id: entityId || payload?.id || crypto.randomUUID(),
        action: action || 'upsert',
        label: label || `${action || 'Save'} ${entityTable.replace(/_/g, ' ')}`,
        client_timestamp: Date.now(),
        payload
    };

    await db.sync_outbox.put(mutation);
    window.dispatchEvent(new CustomEvent('lobey:outbox-changed'));

    if (navigator.onLine) {
        flushSyncQueue(tenantId);
    }
    return mutation;
}

/**
 * Bulk-enqueue multiple offline mutations in a single IndexedDB `bulkPut()` transaction.
 */
export async function enqueueBulkMutations(items = []) {
    if (!Array.isArray(items) || items.length === 0) return [];
    const isImpersonating = sessionStorage.getItem('lobey_is_impersonating') === 'true'
        || (sessionStorage.getItem('lobey_support_token') && sessionStorage.getItem('lobey_support_control_mode') !== 'full_control');
    if (isImpersonating && items.some((i) => i.entityTable !== 'terminal_audit_logs')) {
        throw new Error('Support accounts have read-only access. Modifications are disabled.');
    }

    const now = Date.now();
    const mutations = items.map((item, idx) => ({
        mutation_id: crypto.randomUUID(),
        tenant_id: item.tenantId || 'single-school',
        user_id: item.userId || 'terminal',
        module_slug: item.moduleSlug || 'bursary_ledger',
        entity_table: item.entityTable,
        entity_id: item.entityId || item.payload?.id || crypto.randomUUID(),
        action: item.action || 'upsert',
        label: item.label || `${item.action || 'Save'} ${String(item.entityTable || '').replace(/_/g, ' ')}`,
        client_timestamp: now + idx,
        payload: item.payload
    }));

    await db.sync_outbox.bulkPut(mutations);
    window.dispatchEvent(new CustomEvent('lobey:outbox-changed'));

    const syncKey = items[0]?.tenantId;
    if (navigator.onLine && syncKey) {
        flushSyncQueue(syncKey);
    }
    return mutations;
}

/**
 * Push queued offline changes idempotently and merge server deltas into IndexedDB
 */
export async function flushSyncQueue(tenantId) {
    if (!navigator.onLine || !tenantId) return null;

    if (syncInFlight) {
        syncQueuedTenants.add(tenantId);
        return null;
    }

    syncInFlight = true;
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId = controller ? setTimeout(() => controller.abort(), SYNC_TIMEOUT_MS) : null;
    try {
        const pending = await db.sync_outbox
            .where('tenant_id')
            .equals(tenantId)
            .sortBy('client_timestamp');

        window.dispatchEvent(new CustomEvent('lobey:sync-start', { detail: { count: pending.length } }));

        const lastSyncMs = Number(await getMeta(`cursor_${tenantId}`, 0)) || 0;
        const token = localStorage.getItem(`lobey_jwt_${tenantId}`) || '';
        const supportToken = sessionStorage.getItem('lobey_support_token') || '';
        const activeOp = await getMeta(`active_operator_${tenantId}`, null);

        const res = await fetch('/api/v1/sync', {
            method: 'POST',
            ...(controller ? { signal: controller.signal } : {}),
            headers: {
                'Content-Type': 'application/json',
                ...(token ? { Authorization: `Bearer ${token}` } : {}),
                ...(activeOp?.id ? { 'X-Lobey-Operator': activeOp.id } : {}),
                ...(supportToken ? { 'X-Lobey-Support-Token': supportToken } : {})
            },
            body: JSON.stringify({
                last_sync_ms: lastSyncMs,
                operator_id: activeOp?.id || null,
                mutations: pending
            })
        });

        if (!res.ok) {
            window.dispatchEvent(new CustomEvent('lobey:sync-error', { detail: { status: res.status } }));
            return null;
        }
        const data = await res.json();

        await db.transaction('rw', db.sync_outbox, db.sync_errors, db.meta, async () => {
            if (Array.isArray(data.ack_mutation_ids) && data.ack_mutation_ids.length > 0) {
                await db.sync_outbox.bulkDelete(data.ack_mutation_ids);
                await db.sync_errors.bulkDelete(data.ack_mutation_ids);
            }
            if (Array.isArray(data.errors) && data.errors.length > 0) {
                const pendingMap = new Map(pending.map((m) => [m.mutation_id, m]));
                for (const err of data.errors) {
                    const orig = pendingMap.get(err.mutation_id);
                    await db.sync_errors.put({
                        mutation_id: err.mutation_id,
                        tenant_id: tenantId,
                        entity_table: err.entity_table || orig?.entity_table || 'record',
                        label: orig?.label || err.entity_table || 'Sync record',
                        message: err.message || 'Server rejected mutation.',
                        mutation: orig || null,
                        created_at: Date.now()
                    });
                }
            }
            if (data.server_time_ms) {
                await db.meta.put({ key: `cursor_${tenantId}`, value: Number(data.server_time_ms) });
            }
            await db.meta.put({ key: `last_sync_time_${tenantId}`, value: Date.now() });
        });

        if (data.deltas) {
            await applyServerDeltas(data.deltas);
        }

        window.dispatchEvent(new CustomEvent('lobey:outbox-changed'));
        window.dispatchEvent(new CustomEvent('lobey:sync-complete', { detail: data }));
        return data;
    } catch (err) {
        console.warn('[Lobey Sync] Offline or server unreachable; mutations remain safe in IndexedDB.', err);
        window.dispatchEvent(new CustomEvent('lobey:sync-error', { detail: { message: err.message } }));
        return null;
    } finally {
        if (timeoutId) clearTimeout(timeoutId);
        syncInFlight = false;
        if (syncQueuedTenants.size > 0) {
            const queued = [...syncQueuedTenants];
            syncQueuedTenants.clear();
            setTimeout(() => queued.forEach((t) => flushSyncQueue(t)), 250);
        }
    }
}

export async function getPendingOutboxCount(tenantId) {
    if (!tenantId) return 0;
    return db.sync_outbox.where('tenant_id').equals(tenantId).count();
}

export async function getOutboxItems(tenantId) {
    if (!tenantId) return [];
    return db.sync_outbox.where('tenant_id').equals(tenantId).sortBy('client_timestamp');
}

export async function getSyncErrors(tenantId) {
    if (!tenantId) return [];
    return db.sync_errors.where('tenant_id').equals(tenantId).toArray();
}

export async function retrySyncError(tenantId, mutationId) {
    const errRec = await db.sync_errors.get(mutationId);
    if (errRec?.mutation) {
        await db.sync_outbox.put({ ...errRec.mutation, client_timestamp: Date.now() });
    }
    await db.sync_errors.delete(mutationId);
    window.dispatchEvent(new CustomEvent('lobey:outbox-changed'));
    if (navigator.onLine) {
        await flushSyncQueue(tenantId);
    }
}

export async function dismissSyncError(tenantId, mutationId) {
    await db.sync_errors.delete(mutationId);
    await db.sync_outbox.delete(mutationId);
    window.dispatchEvent(new CustomEvent('lobey:outbox-changed'));
}

export async function getLastSyncTime(tenantId) {
    if (!tenantId) return null;
    return getMeta(`last_sync_time_${tenantId}`, null);
}
