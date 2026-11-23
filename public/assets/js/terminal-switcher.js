import { db } from './db.js';
import { enqueueMutation } from './sync.js';
import { getOrCreateSessionId, broadcastSessionEvent } from './ui/presence.js';

/**
 * Pure-JS SHA-256 fallback for non-HTTPS local subdomains (e.g. http://bca.lobey.local)
 * where browser Web Crypto crypto.subtle is unavailable.
 */
function sha256FallbackHex(ascii) {
    const rightRotate = (value, amount) => (value >>> amount) | (value << (32 - amount));
    const mathPow = Math.pow;
    const maxWord = mathPow(2, 32);
    let result = '';

    const words = [];
    const utf8 = new TextEncoder().encode(ascii);
    const asciiBitLength = utf8.length * 8;

    const hash = [];
    const k = [];
    let primeCounter = 0;
    const isComposite = {};

    for (let candidate = 2; primeCounter < 64; candidate++) {
        if (!isComposite[candidate]) {
            for (let i = 0; i < 313; i += candidate) isComposite[i] = candidate;
            hash[primeCounter] = (mathPow(candidate, 0.5) * maxWord) | 0;
            k[primeCounter++] = (mathPow(candidate, 1 / 3) * maxWord) | 0;
        }
    }

    const padded = new Uint8Array(utf8.length + 1);
    padded.set(utf8);
    padded[utf8.length] = 0x80;
    const padLen = (padded.length % 64 <= 56) ? (56 - (padded.length % 64)) : (120 - (padded.length % 64));
    const full = new Uint8Array(padded.length + padLen + 8);
    full.set(padded);
    const dv = new DataView(full.buffer);
    dv.setUint32(full.length - 8, Math.floor(asciiBitLength / maxWord), false);
    dv.setUint32(full.length - 4, asciiBitLength >>> 0, false);

    for (let i = 0; i < full.length; i += 4) {
        words.push(dv.getUint32(i, false));
    }

    for (let j = 0; j < words.length;) {
        const w = words.slice(j, (j += 16));
        const oldHash = hash.slice(0, 8);

        for (let i = 0; i < 64; i++) {
            const w15 = w[i - 15];
            const w2 = w[i - 2];
            const a = hash[0];
            const e = hash[4];
            const temp1 = hash[7]
                + (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25))
                + ((e & hash[5]) ^ ((~e) & hash[6]))
                + k[i]
                + (w[i] = (i < 16) ? w[i] : (
                    w[i - 16]
                    + (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3))
                    + w[i - 7]
                    + (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))
                ) | 0);
            const temp2 = (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22))
                + ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));

            hash.unshift((temp1 + temp2) | 0);
            hash[4] = (hash[4] + temp1) | 0;
        }

        for (let i = 0; i < 8; i++) {
            hash[i] = (hash[i] + oldHash[i]) | 0;
        }
    }

    for (let i = 0; i < 8; i++) {
        for (let j = 3; j + 1; j--) {
            const b = (hash[i] >> (j * 8)) & 255;
            result += (b < 16 ? '0' : '') + b.toString(16);
        }
    }
    return result;
}

async function sha256Hex(message) {
    if (window.crypto && window.crypto.subtle && typeof window.crypto.subtle.digest === 'function') {
        const msgUint8 = new TextEncoder().encode(message);
        const hashBuffer = await window.crypto.subtle.digest('SHA-256', msgUint8);
        const hashArray = Array.from(new Uint8Array(hashBuffer));
        return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
    }
    return sha256FallbackHex(message);
}

async function logTerminalAudit(tenantId, userId, eventType) {
    if (!tenantId || !userId) return;
    try {
        const entry = {
            id: crypto.randomUUID(),
            tenant_id: tenantId,
            terminal_device_id: localStorage.getItem(`lobey_device_fp_${tenantId}`) || null,
            user_id: userId,
            event_type: eventType,
            occurred_at_ms: Date.now()
        };
        await enqueueMutation({
            tenantId,
            userId,
            moduleSlug: 'core_directory',
            entityTable: 'terminal_audit_logs',
            entityId: entry.id,
            action: 'insert',
            payload: entry,
            label: `Terminal ${eventType.replace(/_/g, ' ')}`
        });
    } catch {
        // Audit logging should never block offline terminal switching
    }
}

/**
 * List all staff accounts cached on this shared terminal for the active school
 */
export async function getTerminalStaffList(tenantId) {
    return db.staff_terminals.where('tenant_id').equals(tenantId).toArray();
}

const MAX_PIN_ATTEMPTS = 5;
const PIN_LOCKOUT_MS = 15 * 60 * 1000; // 15-minute offline terminal PIN cooldown

/**
 * Unlock a staff session completely offline via salted SHA-256(tenantId + ':' + rawPin)
 * Includes local brute-force lockout protection (5 failed attempts -> 15 minute cooldown)
 * and hydrates RBAC permissions & assignments into the active session.
 */
export async function unlockTerminalWithPin(tenantId, staffId, rawPin) {
    const staff = await db.staff_terminals.get(staffId);
    if (!staff || staff.tenant_id !== tenantId) {
        throw new Error('Staff profile not found on this terminal.');
    }

    if (!staff.offline_pin_hash) {
        throw new Error('Offline PIN has not been configured for this account.');
    }

    const lockKey = `pin_lock_${tenantId}_${staffId}`;
    const lockRec = (await db.meta.get(lockKey))?.value || { attempts: 0, locked_until: 0 };
    const now = Date.now();
    if (lockRec.locked_until && lockRec.locked_until > now) {
        const secs = Math.ceil((lockRec.locked_until - now) / 1000);
        const mins = Math.floor(secs / 60);
        const rem = secs % 60;
        throw new Error(`Terminal PIN locked after repeated failures. Try again in ${mins}m ${rem}s.`);
    }

    const computedHash = await sha256Hex(`${tenantId}:${rawPin.trim()}`);
    if (computedHash !== staff.offline_pin_hash) {
        const nextAttempts = (lockRec.locked_until && lockRec.locked_until <= now) ? 1 : (Number(lockRec.attempts) || 0) + 1;
        const lockedUntil = nextAttempts >= MAX_PIN_ATTEMPTS ? (now + PIN_LOCKOUT_MS) : 0;
        await db.meta.put({ key: lockKey, value: { attempts: nextAttempts, locked_until: lockedUntil }, updated_at: now });
        logTerminalAudit(tenantId, staff.id, 'failed_pin');
        if (lockedUntil > 0) {
            throw new Error('Incorrect offline PIN. Terminal locked for 15 minutes after 5 failed attempts.');
        }
        throw new Error(`Incorrect offline PIN. ${MAX_PIN_ATTEMPTS - nextAttempts} attempt(s) remaining.`);
    }

    await db.meta.delete(lockKey);

    let parsedPerms = staff.resolved_permissions || null;
    if (!parsedPerms && staff.permissions_json) {
        try {
            parsedPerms = typeof staff.permissions_json === 'string'
                ? JSON.parse(staff.permissions_json)
                : staff.permissions_json;
        } catch {
            parsedPerms = {};
        }
    }

    const sessionId = getOrCreateSessionId(tenantId, staff.id);
    const activeSession = {
        id: staff.id,
        tenant_id: staff.tenant_id,
        full_name: staff.full_name,
        email: staff.email,
        code: staff.staff_or_student_code,
        role: staff.role,
        role_id: staff.role_id || null,
        role_name: staff.role_name || null,
        permissions: parsedPerms || {},
        permissions_matrix: staff.permissions_matrix || null,
        assigned_class_arms: staff.assigned_class_arms || [],
        assigned_subjects: staff.assigned_subjects || [],
        academic_scopes: staff.academic_scopes || [],
        profile: staff.profile || {},
        auth_method: 'pin',
        session_id: sessionId,
        active_status: navigator.onLine ? 'online' : 'offline',
        last_heartbeat_at: Date.now(),
        unlocked_at: Date.now()
    };

    await db.meta.put({ key: `active_operator_${tenantId}`, value: activeSession });
    logTerminalAudit(tenantId, staff.id, 'pin_unlock');
    broadcastSessionEvent('login', { mode: 'tenant', tenantId, operatorId: staff.id, sessionId });
    window.dispatchEvent(new CustomEvent('lobey:operator-changed', { detail: activeSession }));
    return activeSession;
}

export async function getActiveTerminalOperator(tenantId) {
    const record = await db.meta.get(`active_operator_${tenantId}`);
    return record ? record.value : null;
}

export async function lockTerminal(tenantId) {
    const current = await getActiveTerminalOperator(tenantId);
    await db.meta.delete(`active_operator_${tenantId}`);
    if (current?.id) {
        logTerminalAudit(tenantId, current.id, 'terminal_lock');
    }
    window.dispatchEvent(new CustomEvent('lobey:operator-changed', { detail: null }));
}
