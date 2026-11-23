<?php
declare(strict_types=1);

namespace Lobey\Core;

use Lobey\Database\Phase10Migrator;
use PDO;
use Throwable;

/**
 * Multi-tenant active status & heartbeat presence engine.
 * Tracks logged-in sessions, live heartbeats, idle/away transitions, manual status overrides,
 * and powers smart /login session awareness across both tenant subdomains and platform root.
 */
class PresenceService {
    public const HEARTBEAT_OFFLINE_MS = 120_000; // 2 minutes without a heartbeat => offline
    public const IDLE_AWAY_MS         = 300_000; // 5 minutes without interaction => away
    public const VALID_STATUSES       = ['online', 'away', 'busy', 'offline'];
    public const VALID_MANUAL         = ['auto', 'online', 'away', 'busy', 'offline'];

    public const TENANT_COOKIE_NAME   = 'lobey_tenant_jwt';
    public const OFFICE_COOKIE_NAME   = 'lobey_office_jwt';

    public static function nowMs(): int {
        return (int)round(microtime(true) * 1000);
    }

    public static function uuidV4(): string {
        $bytes = random_bytes(16);
        $bytes[6] = chr((ord($bytes[6]) & 0x0f) | 0x40);
        $bytes[8] = chr((ord($bytes[8]) & 0x3f) | 0x80);
        return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($bytes), 4));
    }

    public static function sanitizeStatus(string $status, string $fallback = 'online'): string {
        $s = strtolower(trim($status));
        return in_array($s, self::VALID_STATUSES, true) ? $s : $fallback;
    }

    public static function sanitizeManualStatus(string $status): string {
        $s = strtolower(trim($status));
        return in_array($s, self::VALID_MANUAL, true) ? $s : 'auto';
    }

    /**
     * Compute real-time effective status from stored timestamps and manual override.
     */
    public static function computeEffectiveStatus(array $row, ?int $nowMs = null): string {
        $now = $nowMs ?? self::nowMs();
        if (array_key_exists('is_logged_in', $row) && !(int)$row['is_logged_in']) {
            return 'offline';
        }
        if (!empty($row['revoked_at'])) {
            return 'offline';
        }

        $lastHb = (int)($row['last_heartbeat_at'] ?? 0);
        if ($lastHb <= 0 || ($now - $lastHb) > self::HEARTBEAT_OFFLINE_MS) {
            return 'offline';
        }

        $manual = strtolower((string)($row['manual_status'] ?? 'auto'));
        if ($manual !== '' && $manual !== 'auto' && in_array($manual, self::VALID_STATUSES, true)) {
            return $manual;
        }

        $stored = strtolower((string)($row['active_status'] ?? 'online'));
        if ($stored === 'busy' || $stored === 'offline') {
            return $stored;
        }

        $lastAct = (int)($row['last_activity_at'] ?? $lastHb);
        if ($stored === 'away' || ($lastAct > 0 && ($now - $lastAct) > self::IDLE_AWAY_MS)) {
            return 'away';
        }

        return 'online';
    }

    /**
     * Set an HttpOnly SameSite=Lax JWT session cookie so /login immediately knows
     * whether the browser holds a verified session even across fresh tabs or cleared storage.
     */
    public static function setSessionCookie(string $cookieName, string $jwt, int $ttlSeconds = 604800, bool $isHttps = false): void {
        setcookie($cookieName, $jwt, [
            'expires'  => time() + $ttlSeconds,
            'path'     => '/',
            'secure'   => $isHttps,
            'httponly' => true,
            'samesite' => 'Lax',
        ]);
    }

    public static function clearSessionCookie(string $cookieName, bool $isHttps = false): void {
        setcookie($cookieName, '', [
            'expires'  => time() - 3600,
            'path'     => '/',
            'secure'   => $isHttps,
            'httponly' => true,
            'samesite' => 'Lax',
        ]);
    }

    /**
     * Extract JWT from Authorization Bearer header OR fallback HttpOnly cookie.
     */
    public static function extractToken(string $cookieName): ?string {
        $bearer = JwtStateless::extractBearerToken();
        if ($bearer !== null && $bearer !== '') {
            return $bearer;
        }
        $fromCookie = trim((string)($_COOKIE[$cookieName] ?? ''));
        return $fromCookie !== '' ? $fromCookie : null;
    }

    /**
     * Start / register a freshly authenticated login session.
     */
    public static function startSession(PDO $pdo, array $opts): array {
        Phase10Migrator::ensure($pdo);

        $nowMs = self::nowMs();
        $sessionId = trim((string)($opts['session_id'] ?? '')) ?: self::uuidV4();
        $tenantId = $opts['tenant_id'] ?? null;
        $userId = (string)$opts['user_id'];
        $userRole = (string)($opts['user_role'] ?? 'teacher');
        $authMethod = in_array((string)($opts['auth_method'] ?? 'password'), ['password', 'pin', 'superadmin'], true)
            ? (string)$opts['auth_method']
            : 'password';
        $currentPath = substr((string)($opts['current_path'] ?? '/'), 0, 160);
        $deviceLabel = substr(trim((string)($opts['device_label'] ?? self::detectDeviceLabel())), 0, 120);
        $ip = substr(RateLimiter::clientIp(), 0, 64);
        $ua = substr((string)($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 255);

        $stmt = $pdo->prepare("
            INSERT INTO user_sessions_presence (
                session_id, tenant_id, user_id, user_role, auth_method,
                active_status, manual_status, current_path, device_label,
                ip_address, user_agent, is_logged_in, logged_in_at,
                last_heartbeat_at, last_activity_at, logged_out_at, revoked_at, updated_at
            ) VALUES (
                :sid, :tid, :uid, :role, :method,
                'online', 'auto', :path, :dev,
                :ip, :ua, 1, CURRENT_TIMESTAMP,
                :hb, :act, NULL, NULL, :now
            )
            ON DUPLICATE KEY UPDATE
                active_status = 'online',
                manual_status = 'auto',
                current_path = VALUES(current_path),
                device_label = VALUES(device_label),
                ip_address = VALUES(ip_address),
                user_agent = VALUES(user_agent),
                is_logged_in = 1,
                logged_out_at = NULL,
                revoked_at = NULL,
                last_heartbeat_at = VALUES(last_heartbeat_at),
                last_activity_at = VALUES(last_activity_at),
                updated_at = VALUES(updated_at)
        ");
        $stmt->execute([
            ':sid'    => $sessionId,
            ':tid'    => $tenantId,
            ':uid'    => $userId,
            ':role'   => $userRole,
            ':method' => $authMethod,
            ':path'   => $currentPath,
            ':dev'    => $deviceLabel,
            ':ip'     => $ip,
            ':ua'     => $ua,
            ':hb'     => $nowMs,
            ':act'    => $nowMs,
            ':now'    => $nowMs,
        ]);

        if ($tenantId !== null && $authMethod !== 'superadmin') {
            self::syncUserPresenceRow($pdo, $tenantId, $userId, 'online', $nowMs, true);
        }

        return [
            'session_id'        => $sessionId,
            'active_status'     => 'online',
            'manual_status'     => 'auto',
            'auth_method'       => $authMethod,
            'last_heartbeat_at' => $nowMs,
            'last_activity_at'  => $nowMs,
            'device_label'      => $deviceLabel,
            'is_logged_in'      => true,
        ];
    }

    /**
     * Record a periodic heartbeat ping and validate session/account liveness.
     */
    public static function recordHeartbeat(PDO $pdo, array $opts): array {
        Phase10Migrator::ensure($pdo);

        $nowMs = self::nowMs();
        $tenantId = $opts['tenant_id'] ?? null;
        $userId = trim((string)($opts['user_id'] ?? ''));
        $userRole = (string)($opts['user_role'] ?? 'teacher');
        $authMethod = in_array((string)($opts['auth_method'] ?? 'password'), ['password', 'pin', 'superadmin'], true)
            ? (string)$opts['auth_method']
            : 'password';
        $sessionId = trim((string)($opts['session_id'] ?? '')) ?: self::uuidV4();
        $requestedStatus = self::sanitizeStatus((string)($opts['status'] ?? 'online'), 'online');
        $manualStatus = isset($opts['manual_status'])
            ? self::sanitizeManualStatus((string)$opts['manual_status'])
            : null;
        $currentPath = substr((string)($opts['current_path'] ?? '/'), 0, 160);
        $lastActivityMs = (int)($opts['last_activity_at'] ?? $nowMs);
        if ($lastActivityMs <= 0 || $lastActivityMs > ($nowMs + 60_000)) {
            $lastActivityMs = $nowMs;
        }
        $deviceLabel = substr(trim((string)($opts['device_label'] ?? self::detectDeviceLabel())), 0, 120);
        $terminalFp = trim((string)($opts['terminal_device_id'] ?? ''));

        if ($userId === '') {
            return ['session_valid' => false, 'reason' => 'missing_user', 'server_time_ms' => $nowMs];
        }

        // Verify user is still active in DB
        if ($authMethod === 'superadmin') {
            $uStmt = $pdo->prepare("SELECT id, is_active FROM platform_admins WHERE id = :id LIMIT 1");
            $uStmt->execute([':id' => $userId]);
            $uRow = $uStmt->fetch();
            if (!$uRow || !(int)$uRow['is_active']) {
                return ['session_valid' => false, 'reason' => 'account_disabled', 'server_time_ms' => $nowMs];
            }
        } else {
            if ($tenantId === null || $tenantId === '') {
                return ['session_valid' => false, 'reason' => 'missing_tenant', 'server_time_ms' => $nowMs];
            }
            $uStmt = $pdo->prepare("
                SELECT id, role, is_active, is_deleted
                FROM users
                WHERE id = :id AND tenant_id = :tid
                LIMIT 1
            ");
            $uStmt->execute([':id' => $userId, ':tid' => $tenantId]);
            $uRow = $uStmt->fetch();
            if (!$uRow || !(int)$uRow['is_active'] || (int)$uRow['is_deleted']) {
                return ['session_valid' => false, 'reason' => 'account_disabled', 'server_time_ms' => $nowMs];
            }
            $userRole = (string)$uRow['role'];
        }

        // Check if existing session was explicitly revoked or logged out
        $existingStmt = $pdo->prepare("
            SELECT session_id, manual_status, is_logged_in, revoked_at
            FROM user_sessions_presence
            WHERE session_id = :sid
            LIMIT 1
        ");
        $existingStmt->execute([':sid' => $sessionId]);
        $existing = $existingStmt->fetch();

        if ($existing && (!empty($existing['revoked_at']))) {
            return ['session_valid' => false, 'reason' => 'session_revoked', 'server_time_ms' => $nowMs];
        }

        $effectiveManual = $manualStatus ?? (string)($existing['manual_status'] ?? 'auto');
        $computedStatus = self::computeEffectiveStatus([
            'is_logged_in'      => 1,
            'last_heartbeat_at' => $nowMs,
            'last_activity_at'  => $lastActivityMs,
            'active_status'     => $requestedStatus,
            'manual_status'     => $effectiveManual,
        ], $nowMs);

        $ip = substr(RateLimiter::clientIp(), 0, 64);
        $ua = substr((string)($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 255);

        $upStmt = $pdo->prepare("
            INSERT INTO user_sessions_presence (
                session_id, tenant_id, user_id, user_role, auth_method,
                active_status, manual_status, current_path, device_label,
                ip_address, user_agent, is_logged_in, logged_in_at,
                last_heartbeat_at, last_activity_at, logged_out_at, revoked_at, updated_at
            ) VALUES (
                :sid, :tid, :uid, :role, :method,
                :st, :mst, :path, :dev,
                :ip, :ua, 1, CURRENT_TIMESTAMP,
                :hb, :act, NULL, NULL, :now
            )
            ON DUPLICATE KEY UPDATE
                active_status = VALUES(active_status),
                manual_status = VALUES(manual_status),
                current_path = VALUES(current_path),
                device_label = VALUES(device_label),
                ip_address = VALUES(ip_address),
                is_logged_in = 1,
                logged_out_at = NULL,
                last_heartbeat_at = VALUES(last_heartbeat_at),
                last_activity_at = VALUES(last_activity_at),
                updated_at = VALUES(updated_at)
        ");
        $upStmt->execute([
            ':sid'    => $sessionId,
            ':tid'    => $tenantId,
            ':uid'    => $userId,
            ':role'   => $userRole,
            ':method' => $authMethod,
            ':st'     => $computedStatus,
            ':mst'    => $effectiveManual,
            ':path'   => $currentPath,
            ':dev'    => $deviceLabel,
            ':ip'     => $ip,
            ':ua'     => $ua,
            ':hb'     => $nowMs,
            ':act'    => $lastActivityMs,
            ':now'    => $nowMs,
        ]);

        if ($tenantId !== null && $authMethod !== 'superadmin') {
            self::syncUserPresenceRow($pdo, $tenantId, $userId, $computedStatus, $nowMs, false);

            if ($terminalFp !== '') {
                try {
                    $tStmt = $pdo->prepare("
                        UPDATE terminal_devices
                        SET last_seen_at = :hb, updated_at = :hb2
                        WHERE tenant_id = :tid AND device_fingerprint = :fp AND is_deleted = 0
                    ");
                    $tStmt->execute([':hb' => $nowMs, ':hb2' => $nowMs, ':tid' => $tenantId, ':fp' => $terminalFp]);
                } catch (Throwable) {
                    // Non-fatal
                }
            }
        }

        $onlineCount = ($tenantId !== null && $authMethod !== 'superadmin')
            ? self::countOnlineUsers($pdo, $tenantId, $nowMs)
            : 1;

        return [
            'status'            => 'ok',
            'session_valid'     => true,
            'session_id'        => $sessionId,
            'active_status'     => $computedStatus,
            'manual_status'     => $effectiveManual,
            'last_heartbeat_at' => $nowMs,
            'last_activity_at'  => $lastActivityMs,
            'online_count'      => $onlineCount,
            'server_time_ms'    => $nowMs,
        ];
    }

    /**
     * Gracefully end a session on explicit logout / terminal lock.
     */
    public static function endSession(PDO $pdo, ?string $sessionId, ?string $userId, ?string $tenantId): void {
        Phase10Migrator::ensure($pdo);
        $nowMs = self::nowMs();

        if ($sessionId !== null && $sessionId !== '') {
            $stmt = $pdo->prepare("
                UPDATE user_sessions_presence
                SET is_logged_in = 0, active_status = 'offline', logged_out_at = CURRENT_TIMESTAMP, updated_at = :now
                WHERE session_id = :sid
            ");
            $stmt->execute([':now' => $nowMs, ':sid' => $sessionId]);
        } elseif ($userId !== null && $userId !== '') {
            $sql = "UPDATE user_sessions_presence SET is_logged_in = 0, active_status = 'offline', logged_out_at = CURRENT_TIMESTAMP, updated_at = :now WHERE user_id = :uid AND is_logged_in = 1";
            $params = [':now' => $nowMs, ':uid' => $userId];
            if ($tenantId !== null) {
                $sql .= " AND tenant_id = :tid";
                $params[':tid'] = $tenantId;
            }
            $pdo->prepare($sql)->execute($params);
        }

        if ($userId !== null && $userId !== '' && $tenantId !== null && $tenantId !== '') {
            // Check if the user still has another live session on another device
            $cutoff = $nowMs - self::HEARTBEAT_OFFLINE_MS;
            $otherStmt = $pdo->prepare("
                SELECT active_status, manual_status, last_heartbeat_at, last_activity_at, is_logged_in
                FROM user_sessions_presence
                WHERE tenant_id = :tid AND user_id = :uid AND is_logged_in = 1 AND revoked_at IS NULL AND last_heartbeat_at >= :cutoff
                ORDER BY last_heartbeat_at DESC
                LIMIT 1
            ");
            $otherStmt->execute([':tid' => $tenantId, ':uid' => $userId, ':cutoff' => $cutoff]);
            $other = $otherStmt->fetch();
            $nextStatus = $other ? self::computeEffectiveStatus($other, $nowMs) : 'offline';
            self::syncUserPresenceRow($pdo, $tenantId, $userId, $nextStatus, $other ? (int)$other['last_heartbeat_at'] : $nowMs, false);
        }
    }

    /**
     * Fetch a session snapshot + count of active sessions for this user.
     */
    public static function getSessionSnapshot(PDO $pdo, ?string $sessionId, string $userId, ?string $tenantId): array {
        Phase10Migrator::ensure($pdo);
        $nowMs = self::nowMs();
        $cutoff = $nowMs - self::HEARTBEAT_OFFLINE_MS;

        $row = null;
        if ($sessionId !== null && $sessionId !== '') {
            $stmt = $pdo->prepare("SELECT * FROM user_sessions_presence WHERE session_id = :sid LIMIT 1");
            $stmt->execute([':sid' => $sessionId]);
            $row = $stmt->fetch() ?: null;
        }
        if (!$row) {
            $sql = "SELECT * FROM user_sessions_presence WHERE user_id = :uid AND is_logged_in = 1 AND revoked_at IS NULL";
            $params = [':uid' => $userId];
            if ($tenantId !== null) {
                $sql .= " AND tenant_id = :tid";
                $params[':tid'] = $tenantId;
            } else {
                $sql .= " AND tenant_id IS NULL";
            }
            $sql .= " ORDER BY last_heartbeat_at DESC LIMIT 1";
            $stmt = $pdo->prepare($sql);
            $stmt->execute($params);
            $row = $stmt->fetch() ?: null;
        }

        $cntSql = "SELECT COUNT(*) FROM user_sessions_presence WHERE user_id = :uid AND is_logged_in = 1 AND revoked_at IS NULL AND last_heartbeat_at >= :cutoff";
        $cntParams = [':uid' => $userId, ':cutoff' => $cutoff];
        if ($tenantId !== null) {
            $cntSql .= " AND tenant_id = :tid";
            $cntParams[':tid'] = $tenantId;
        } else {
            $cntSql .= " AND tenant_id IS NULL";
        }
        $cntStmt = $pdo->prepare($cntSql);
        $cntStmt->execute($cntParams);
        $activeSessionsCount = max(1, (int)$cntStmt->fetchColumn());

        if (!$row) {
            return [
                'session_id'            => $sessionId,
                'active_status'         => 'online',
                'manual_status'         => 'auto',
                'auth_method'           => $tenantId === null ? 'superadmin' : 'password',
                'last_heartbeat_at'     => $nowMs,
                'last_activity_at'      => $nowMs,
                'logged_in_at'          => null,
                'device_label'          => self::detectDeviceLabel(),
                'current_path'          => '/',
                'active_sessions_count' => $activeSessionsCount,
                'revoked'               => false,
            ];
        }

        return [
            'session_id'            => $row['session_id'],
            'active_status'         => self::computeEffectiveStatus($row, $nowMs),
            'manual_status'         => (string)($row['manual_status'] ?? 'auto'),
            'auth_method'           => (string)($row['auth_method'] ?? 'password'),
            'last_heartbeat_at'     => (int)$row['last_heartbeat_at'],
            'last_activity_at'      => (int)$row['last_activity_at'],
            'logged_in_at'          => $row['logged_in_at'],
            'device_label'          => (string)($row['device_label'] ?? ''),
            'current_path'          => (string)($row['current_path'] ?? '/'),
            'active_sessions_count' => $activeSessionsCount,
            'revoked'               => !empty($row['revoked_at']) || !(int)$row['is_logged_in'],
        ];
    }

    /**
     * Count distinct live users for a tenant within the heartbeat window.
     */
    public static function countOnlineUsers(PDO $pdo, string $tenantId, ?int $nowMs = null): int {
        Phase10Migrator::ensure($pdo);
        $now = $nowMs ?? self::nowMs();
        $cutoff = $now - self::HEARTBEAT_OFFLINE_MS;
        $stmt = $pdo->prepare("
            SELECT COUNT(DISTINCT user_id)
            FROM user_sessions_presence
            WHERE tenant_id = :tid
              AND is_logged_in = 1
              AND revoked_at IS NULL
              AND active_status <> 'offline'
              AND last_heartbeat_at >= :cutoff
        ");
        $stmt->execute([':tid' => $tenantId, ':cutoff' => $cutoff]);
        return (int)$stmt->fetchColumn();
    }

    /**
     * Fetch tenant-wide live presence roster keyed by user_id.
     */
    public static function getTenantPresenceMap(PDO $pdo, string $tenantId): array {
        Phase10Migrator::ensure($pdo);
        $nowMs = self::nowMs();
        $cutoff = $nowMs - self::HEARTBEAT_OFFLINE_MS;

        $stmt = $pdo->prepare("
            SELECT user_id, session_id, active_status, manual_status, auth_method,
                   current_path, device_label, is_logged_in, logged_in_at,
                   last_heartbeat_at, last_activity_at, revoked_at
            FROM user_sessions_presence
            WHERE tenant_id = :tid
            ORDER BY last_heartbeat_at DESC
        ");
        $stmt->execute([':tid' => $tenantId]);

        $map = [];
        $rank = ['online' => 3, 'busy' => 2, 'away' => 1, 'offline' => 0];

        foreach ($stmt->fetchAll() as $row) {
            $uid = (string)$row['user_id'];
            $eff = self::computeEffectiveStatus($row, $nowMs);
            $isLive = ((int)$row['is_logged_in'] === 1 && empty($row['revoked_at']) && (int)$row['last_heartbeat_at'] >= $cutoff && $eff !== 'offline');

            if (!isset($map[$uid])) {
                $map[$uid] = [
                    'active_status'     => $eff,
                    'manual_status'     => (string)$row['manual_status'],
                    'last_heartbeat_at' => (int)$row['last_heartbeat_at'],
                    'last_activity_at'  => (int)$row['last_activity_at'],
                    'logged_in_at'      => $row['logged_in_at'],
                    'current_path'      => (string)($row['current_path'] ?? '/'),
                    'device_label'      => (string)($row['device_label'] ?? ''),
                    'auth_method'       => (string)($row['auth_method'] ?? 'password'),
                    'active_sessions'   => $isLive ? 1 : 0,
                ];
            } else {
                if ($isLive) {
                    $map[$uid]['active_sessions']++;
                }
                if ($rank[$eff] > $rank[$map[$uid]['active_status']]) {
                    $map[$uid]['active_status'] = $eff;
                    $map[$uid]['manual_status'] = (string)$row['manual_status'];
                    $map[$uid]['current_path'] = (string)($row['current_path'] ?? '/');
                }
                if ((int)$row['last_heartbeat_at'] > $map[$uid]['last_heartbeat_at']) {
                    $map[$uid]['last_heartbeat_at'] = (int)$row['last_heartbeat_at'];
                }
            }
        }

        return $map;
    }

    private static function syncUserPresenceRow(PDO $pdo, string $tenantId, string $userId, string $status, int $heartbeatMs, bool $touchLogin): void {
        try {
            $sql = $touchLogin
                ? "UPDATE users SET active_status = :st, last_heartbeat_at = :hb, last_login_at = CURRENT_TIMESTAMP WHERE id = :uid AND tenant_id = :tid"
                : "UPDATE users SET active_status = :st, last_heartbeat_at = :hb WHERE id = :uid AND tenant_id = :tid";
            $pdo->prepare($sql)->execute([
                ':st'  => self::sanitizeStatus($status, 'offline'),
                ':hb'  => $heartbeatMs,
                ':uid' => $userId,
                ':tid' => $tenantId,
            ]);
        } catch (Throwable) {
            // Non-fatal if column migration hasn't applied yet
        }
    }

    public static function detectDeviceLabel(): string {
        $ua = (string)($_SERVER['HTTP_USER_AGENT'] ?? '');
        if ($ua === '') {
            return 'Web Browser';
        }
        $os = 'Desktop';
        if (stripos($ua, 'iPhone') !== false) $os = 'iPhone';
        elseif (stripos($ua, 'iPad') !== false) $os = 'iPad';
        elseif (stripos($ua, 'Android') !== false) $os = 'Android';
        elseif (stripos($ua, 'Windows') !== false) $os = 'Windows';
        elseif (stripos($ua, 'Mac OS') !== false) $os = 'macOS';
        elseif (stripos($ua, 'Linux') !== false) $os = 'Linux';

        $browser = 'Browser';
        if (stripos($ua, 'Edg/') !== false) $browser = 'Edge';
        elseif (stripos($ua, 'Chrome/') !== false) $browser = 'Chrome';
        elseif (stripos($ua, 'Firefox/') !== false) $browser = 'Firefox';
        elseif (stripos($ua, 'Safari/') !== false) $browser = 'Safari';

        return "{$browser} on {$os}";
    }
}
