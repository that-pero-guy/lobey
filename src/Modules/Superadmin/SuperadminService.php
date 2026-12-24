<?php
declare(strict_types=1);

namespace Lobey\Modules\Superadmin;

use Lobey\Core\JwtStateless;
use Lobey\Core\PermissionGuard;
use Lobey\Core\PlanEntitlementGuard;
use Lobey\Core\PresenceService;
use Lobey\Core\RateLimiter;
use Lobey\Database\Phase5Migrator;
use Lobey\Database\Phase7Migrator;
use Lobey\Database\Phase8Migrator;
use Lobey\Database\Phase12Migrator;
use Lobey\Database\Phase13Migrator;
use Lobey\Database\Phase14Migrator;
use Lobey\Database\Phase16SingleTenantBursaryMigrator;
use PDO;
use RuntimeException;
use Throwable;

/**
 * Lobey OS - Office Superadmin Command Center Service.
 * Handles platform_superadmin authentication, immutable audit logging,
 * global telemetry & sync health, tenant lifecycle controls, global registry
 * management (Curricula, App Store, Plans), and system-wide broadcast banners.
 */
class SuperadminService {
    private PDO $pdo;
    private string $masterKey;

    public function __construct(PDO $pdo, string $masterKey) {
        $this->pdo = $pdo;
        $this->masterKey = $masterKey;
        Phase5Migrator::ensure($pdo);
        Phase7Migrator::ensure($pdo);
        Phase8Migrator::ensure($pdo);
        Phase14Migrator::ensure($pdo);
        Phase16SingleTenantBursaryMigrator::ensure($pdo);
    }

    // ========================================================================
    // 1. OFFICE SUPERADMIN AUTHENTICATION & IMMUTABLE AUDIT TRAIL
    // ========================================================================
    public function authenticate(string $email, string $password, string $officePin = ''): array {
        $cleanEmail = strtolower(trim($email));
        $limiter = new RateLimiter($this->pdo);
        $rateKey = RateLimiter::clientIp() . '|office|' . $cleanEmail;
        $limit = $limiter->check('office_admin_login', $rateKey, 5, 900);
        if ($limit['blocked']) {
            throw new RuntimeException('Too many failed office login attempts. Try again in 15 minutes.', 429);
        }

        $stmt = $this->pdo->prepare("SELECT * FROM platform_admins WHERE email = :email AND is_active = 1 LIMIT 1");
        $stmt->execute([':email' => $cleanEmail]);
        $admin = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$admin || !password_verify($password, (string)$admin['password_hash'])) {
            $limiter->hit('office_admin_login', $rateKey, 5, 900, 900);
            throw new RuntimeException('Invalid Office Superadmin email or password.', 401);
        }

        // Optional Office 2FA / PIN verification when configured on account
        if (!empty($admin['office_pin_hash'])) {
            $cleanPin = preg_replace('/[^0-9]/', '', $officePin);
            $expectedHash = hash('sha256', 'platform_office:' . $cleanPin);
            if ($cleanPin === '' || !hash_equals((string)$admin['office_pin_hash'], $expectedHash)) {
                $limiter->hit('office_admin_login', $rateKey, 5, 900, 900);
                throw new RuntimeException('Invalid or missing Office 2FA PIN.', 401);
            }
        }

        $limiter->clear('office_admin_login', $rateKey);
        $this->pdo->prepare("UPDATE platform_admins SET last_login_at = NOW() WHERE id = :id")
            ->execute([':id' => $admin['id']]);

        $session = PresenceService::startSession($this->pdo, [
            'tenant_id'    => null,
            'user_id'      => (string)$admin['id'],
            'user_role'    => 'platform_superadmin',
            'auth_method'  => 'superadmin',
            'current_path' => '/admin',
        ]);

        $token = JwtStateless::issue([
            'sub'   => $admin['id'],
            'sid'   => $session['session_id'],
            'email' => $admin['email'],
            'name'  => $admin['full_name'],
            'role'  => $admin['role'],
            'scope' => 'platform_superadmin',
        ], $this->masterKey, 43200); // 12-hour office session

        $this->logAudit($admin, 'office_login', 'admin', (string)$admin['id'], 'Office Superadmin signed into Command Center');

        unset($admin['password_hash'], $admin['office_pin_hash']);
        return [
            'token'   => $token,
            'admin'   => $admin,
            'session' => $session,
        ];
    }

    public function requireAuthenticatedAdmin(): array {
        $token = PresenceService::extractToken(PresenceService::OFFICE_COOKIE_NAME);
        if (!$token) {
            throw new RuntimeException('Office Superadmin authentication required.', 401);
        }
        try {
            $claims = JwtStateless::verify($token, $this->masterKey);
        } catch (Throwable) {
            throw new RuntimeException('Office session expired or invalid. Please sign in again.', 401);
        }
        if (($claims['scope'] ?? '') !== 'platform_superadmin' || empty($claims['sub'])) {
            throw new RuntimeException('Insufficient scope for Office Command Center.', 403);
        }

        $stmt = $this->pdo->prepare("SELECT id, full_name, email, role, is_active, last_login_at FROM platform_admins WHERE id = :id AND is_active = 1 LIMIT 1");
        $stmt->execute([':id' => (string)$claims['sub']]);
        $admin = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$admin) {
            throw new RuntimeException('Office administrator account is inactive or not found.', 401);
        }
        $admin['session_id'] = (string)($claims['sid'] ?? '');
        return $admin;
    }

    public function logAudit(array $admin, string $action, string $targetType, ?string $targetId, string $summary, array $details = []): void {
        try {
            $stmt = $this->pdo->prepare("
                INSERT INTO platform_audit_logs
                (id, admin_id, admin_email, action, target_type, target_id, summary, details_json, ip_address)
                VALUES (:id, :aid, :email, :act, :ttype, :tid, :sum, :det, :ip)
            ");
            $stmt->execute([
                ':id'    => PermissionGuard::uuidv4(),
                ':aid'   => $admin['id'] ?? null,
                ':email' => (string)($admin['email'] ?? 'office@lobey.app'),
                ':act'   => substr($action, 0, 80),
                ':ttype' => substr($targetType, 0, 40),
                ':tid'   => $targetId,
                ':sum'   => substr($summary, 0, 250),
                ':det'   => !empty($details) ? json_encode($details, JSON_UNESCAPED_SLASHES) : null,
                ':ip'    => RateLimiter::clientIp(),
            ]);
        } catch (Throwable) {
            // Audit log write failure should not crash read requests
        }
    }

    // ========================================================================
    // 2. EXECUTIVE TELEMETRY & SYNC HEALTH MONITOR
    // ========================================================================
    public function getTelemetry(): array {
        $tenantStats = $this->pdo->query("
            SELECT
                COUNT(*) AS total_schools,
                SUM(CASE WHEN verification_status = 'verified' THEN 1 ELSE 0 END) AS verified_schools,
                SUM(CASE WHEN verification_status IN ('pending_review', 'on_hold') THEN 1 ELSE 0 END) AS pending_schools,
                SUM(CASE WHEN verification_status = 'suspended' THEN 1 ELSE 0 END) AS suspended_schools,
                SUM(CASE WHEN verification_status = 'rejected' THEN 1 ELSE 0 END) AS rejected_schools
            FROM tenants
        ")->fetch(PDO::FETCH_ASSOC) ?: [];

        $planRows = $this->pdo->query("
            SELECT p.slug, p.name, p.price_termly, p.currency,
                   COUNT(t.id) AS total_count,
                   SUM(CASE WHEN t.verification_status = 'verified' THEN 1 ELSE 0 END) AS verified_count
            FROM subscription_plans p
            LEFT JOIN tenants t ON t.plan_slug = p.slug
            GROUP BY p.slug, p.name, p.price_termly, p.currency, p.sort_order
            ORDER BY p.sort_order ASC
        ")->fetchAll(PDO::FETCH_ASSOC);
        $planBreakdown = ['starter' => 0, 'growth' => 0, 'enterprise' => 0];
        $planMetrics = [];
        $termlySaasRevenue = 0.0;
        foreach ($planRows as $pr) {
            $slug = (string)($pr['slug'] ?? 'starter');
            $cnt = (int)($pr['total_count'] ?? 0);
            $verifiedCnt = (int)($pr['verified_count'] ?? 0);
            $price = (float)($pr['price_termly'] ?? 0);
            $rev = $verifiedCnt * $price;
            $planBreakdown[$slug] = $cnt;
            $termlySaasRevenue += $rev;
            $planMetrics[] = [
                'slug'               => $slug,
                'name'               => (string)($pr['name'] ?? ucfirst($slug)),
                'price_termly'       => $price,
                'currency'           => (string)($pr['currency'] ?? 'NGN'),
                'school_count'       => $cnt,
                'verified_count'     => $verifiedCnt,
                'estimated_revenue'  => $rev,
            ];
        }

        $activeStudents = (int)$this->pdo->query("SELECT COUNT(*) FROM students WHERE is_deleted = 0 AND status = 'active'")->fetchColumn();
        $totalStaff = (int)$this->pdo->query("SELECT COUNT(*) FROM users WHERE is_deleted = 0 AND is_active = 1 AND role IN ('school_owner','principal','bursar','teacher')")->fetchColumn();
        $totalFeeVolume = (float)$this->pdo->query("SELECT COALESCE(SUM(amount), 0) FROM bursary_ledger_entries WHERE entry_type = 'credit'")->fetchColumn();
        $totalSyncCount = (int)$this->pdo->query("SELECT COUNT(*) FROM sync_mutations_log")->fetchColumn();
        $rejectedSyncs = (int)$this->pdo->query("SELECT COUNT(*) FROM sync_audit_rejections")->fetchColumn();
        $activeBanners = (int)$this->pdo->query("SELECT COUNT(*) FROM platform_banners WHERE is_active = 1")->fetchColumn();

        // Platform Central Company Token Top-Up & Paystack Telemetry
        Phase12Migrator::ensure($this->pdo);
        $tokenMetrics = $this->pdo->query("
            SELECT
                COUNT(*) AS total_sales_count,
                COALESCE(SUM(tokens), 0) AS total_tokens_purchased,
                COALESCE(SUM(amount_ngn), 0) AS total_token_revenue_ngn
            FROM token_purchases
            WHERE status = 'success'
        ")->fetch(PDO::FETCH_ASSOC) ?: [];
        $totalTokensPurchased = (int)($tokenMetrics['total_tokens_purchased'] ?? 0);
        $totalTokenRevenueNgn = (float)($tokenMetrics['total_token_revenue_ngn'] ?? 0.0);
        $totalTokenTxCount = (int)($tokenMetrics['total_sales_count'] ?? 0);
        $activeSupportSessions = (int)$this->pdo->query("SELECT COUNT(*) FROM platform_support_sessions WHERE expires_at > NOW()")->fetchColumn();
        $openSupportTickets = (int)$this->pdo->query("SELECT COUNT(*) FROM support_tickets WHERE status IN ('open','in_progress','waiting_school')")->fetchColumn();
        $unreadSupportTickets = (int)$this->pdo->query("SELECT COUNT(*) FROM support_tickets WHERE unread_for_admin = 1 AND status NOT IN ('resolved','closed')")->fetchColumn();
        $recentRegistrations = (int)$this->pdo->query("SELECT COUNT(*) FROM tenants WHERE created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY)")->fetchColumn();

        // 7-day daily offline-to-cloud sync volume series
        $dailyRows = $this->pdo->query("
            SELECT DATE(processed_at) AS d, COUNT(*) AS cnt
            FROM sync_mutations_log
            WHERE processed_at >= DATE_SUB(CURDATE(), INTERVAL 6 DAY)
            GROUP BY DATE(processed_at)
        ")->fetchAll(PDO::FETCH_KEY_PAIR) ?: [];
        $syncDailySeries = [];
        for ($i = 6; $i >= 0; $i--) {
            $ts = strtotime("-{$i} days");
            $dayKey = date('Y-m-d', $ts);
            $syncDailySeries[] = [
                'day'   => $dayKey,
                'label' => date('D', $ts),
                'count' => (int)($dailyRows[$dayKey] ?? 0),
            ];
        }

        // Recent offline-to-cloud sync batches grouped by tenant + module
        $recentSyncs = $this->pdo->query("
            SELECT s.mutation_id, s.tenant_id, t.school_name, t.subdomain, s.module_slug,
                   s.entity_table, s.entity_id, s.client_timestamp, s.processed_at
            FROM sync_mutations_log s
            LEFT JOIN tenants t ON t.id = s.tenant_id
            ORDER BY s.processed_at DESC
            LIMIT 25
        ")->fetchAll(PDO::FETCH_ASSOC);

        // Recent rejected / unauthorized sync mutations
        $recentRejections = $this->pdo->query("
            SELECT r.*, t.school_name, t.subdomain
            FROM sync_audit_rejections r
            LEFT JOIN tenants t ON t.id = r.tenant_id
            ORDER BY r.created_at DESC
            LIMIT 20
        ")->fetchAll(PDO::FETCH_ASSOC);

        // Per-tenant storage & utilization summary
        $utilization = $this->pdo->query("
            SELECT t.id, t.school_name, t.subdomain, t.plan_slug, t.verification_status,
                   (SELECT COUNT(*) FROM students st WHERE st.tenant_id = t.id AND st.is_deleted = 0) AS student_count,
                   (SELECT COUNT(*) FROM assessments a WHERE a.tenant_id = t.id AND a.is_deleted = 0) AS assessment_count,
                   (SELECT COUNT(*) FROM bursary_ledger_entries b INNER JOIN students st2 ON st2.id = b.student_id WHERE st2.tenant_id = t.id) AS ledger_count,
                   (SELECT COUNT(*) FROM sync_mutations_log sm WHERE sm.tenant_id = t.id) AS sync_events,
                   (SELECT MAX(sm.processed_at) FROM sync_mutations_log sm WHERE sm.tenant_id = t.id) AS last_sync_at
            FROM tenants t
            ORDER BY sync_events DESC, student_count DESC
            LIMIT 30
        ")->fetchAll(PDO::FETCH_ASSOC);

        $errorRatePct = ($totalSyncCount + $rejectedSyncs) > 0
            ? round(($rejectedSyncs / ($totalSyncCount + $rejectedSyncs)) * 100, 2)
            : 0.0;

        return [
            'kpis' => [
                'total_schools'           => (int)($tenantStats['total_schools'] ?? 0),
                'verified_schools'        => (int)($tenantStats['verified_schools'] ?? 0),
                'pending_schools'         => (int)($tenantStats['pending_schools'] ?? 0),
                'suspended_schools'       => (int)($tenantStats['suspended_schools'] ?? 0),
                'rejected_schools'        => (int)($tenantStats['rejected_schools'] ?? 0),
                'recent_registrations'    => $recentRegistrations,
                'active_students'         => $activeStudents,
                'total_staff'             => $totalStaff,
                'total_fee_volume'        => $totalFeeVolume,
                'termly_saas_revenue'     => $termlySaasRevenue,
                'plan_breakdown'          => $planBreakdown,
                'total_sync_events'       => $totalSyncCount,
                'rejected_syncs'          => $rejectedSyncs,
                'sync_error_rate'         => $errorRatePct,
                'active_banners'          => $activeBanners,
                'active_support_sessions' => $activeSupportSessions,
                'open_support_tickets'    => $openSupportTickets,
                'unread_support_tickets'  => $unreadSupportTickets,
                'total_tokens_purchased'  => $totalTokensPurchased,
                'total_token_revenue_ngn' => $totalTokenRevenueNgn,
                'total_token_tx_count'    => $totalTokenTxCount,
            ],
            'plan_metrics'      => $planMetrics,
            'sync_daily_series' => $syncDailySeries,
            'recent_syncs'      => $recentSyncs,
            'recent_rejections' => $recentRejections,
            'tenant_usage'      => $utilization,
        ];
    }

    // ========================================================================
    // 3. SCHOOL TENANT LIFECYCLE & CONTROL
    // ========================================================================
    public function listTenants(array $filters = []): array {
        $sql = "
            SELECT t.id, t.subdomain, t.school_name, t.verification_status, t.verified_at,
                   t.plan_slug, t.plan_expires_at, t.suspension_reason, t.rejection_reason,
                   t.created_at, t.updated_at,
                   c.code AS curriculum_code, c.name AS curriculum_name,
                   p.name AS plan_name,
                   (SELECT u.full_name FROM users u WHERE u.tenant_id = t.id AND u.role = 'school_owner' AND u.is_deleted = 0 LIMIT 1) AS owner_name,
                   (SELECT u.email FROM users u WHERE u.tenant_id = t.id AND u.role = 'school_owner' AND u.is_deleted = 0 LIMIT 1) AS owner_email,
                   (SELECT COUNT(*) FROM students s WHERE s.tenant_id = t.id AND s.is_deleted = 0) AS student_count,
                   (SELECT COUNT(*) FROM users u2 WHERE u2.tenant_id = t.id AND u2.is_deleted = 0 AND u2.role IN ('school_owner','principal','bursar','teacher')) AS staff_count,
                   (SELECT COALESCE(SUM(b.amount), 0) FROM bursary_ledger_entries b INNER JOIN students st2 ON st2.id = b.student_id WHERE st2.tenant_id = t.id AND b.entry_type = 'credit') AS fee_collected,
                   (SELECT COUNT(*) FROM terminal_devices td WHERE td.tenant_id = t.id AND td.is_deleted = 0 AND td.is_authorized = 1) AS terminal_count,
                   (SELECT COUNT(*) FROM tenant_modules tm WHERE tm.tenant_id = t.id AND tm.is_enabled = 1) AS active_modules_count,
                   (SELECT MAX(sm.processed_at) FROM sync_mutations_log sm WHERE sm.tenant_id = t.id) AS last_sync_at,
                   t.website_config_json
            FROM tenants t
            LEFT JOIN curriculum_presets c ON c.id = t.curriculum_preset_id
            LEFT JOIN subscription_plans p ON p.slug = t.plan_slug
            ORDER BY FIELD(t.verification_status, 'pending_review', 'on_hold', 'verified', 'suspended', 'rejected'), t.created_at DESC
        ";
        $rows = $this->pdo->query($sql)->fetchAll(PDO::FETCH_ASSOC);
        foreach ($rows as &$r) {
            $webCfg = !empty($r['website_config_json']) ? (json_decode((string)$r['website_config_json'], true) ?: []) : [];
            $r['website_published'] = !empty($webCfg['is_published']);
            $expTs = !empty($r['plan_expires_at']) ? strtotime((string)$r['plan_expires_at']) : false;
            $r['is_plan_expired'] = ($expTs !== false && $expTs <= time());
            if ($r['is_plan_expired']) {
                $ent = PlanEntitlementGuard::evaluateAndEnforce($this->pdo, (string)$r['id']);
                $r['revoked_modules_count'] = count($ent['revoked_modules']);
            } else {
                $r['revoked_modules_count'] = 0;
            }
            unset($r['website_config_json']);
        }
        unset($r);

        $status = trim((string)($filters['status'] ?? ''));
        $plan = trim((string)($filters['plan'] ?? ''));
        $curr = trim((string)($filters['curriculum'] ?? ''));
        $q = strtolower(trim((string)($filters['q'] ?? '')));

        return array_values(array_filter($rows, static function (array $r) use ($status, $plan, $curr, $q): bool {
            if ($status !== '' && $status !== 'all' && $r['verification_status'] !== $status) return false;
            if ($plan !== '' && $plan !== 'all' && $r['plan_slug'] !== $plan) return false;
            if ($curr !== '' && $curr !== 'all' && $r['curriculum_code'] !== $curr) return false;
            if ($q !== '') {
                $hay = strtolower(($r['school_name'] ?? '') . ' ' . ($r['subdomain'] ?? '') . ' ' . ($r['owner_email'] ?? '') . ' ' . ($r['owner_name'] ?? ''));
                if (!str_contains($hay, $q)) return false;
            }
            return true;
        }));
    }

    public function updateTenantLifecycle(array $admin, string $tenantId, string $status, string $reason = ''): array {
        $allowed = ['verified', 'suspended', 'pending_review', 'rejected', 'on_hold'];
        if (!in_array($status, $allowed, true)) {
            throw new RuntimeException('Unsupported workspace status.');
        }

        $tStmt = $this->pdo->prepare("SELECT id, school_name, subdomain FROM tenants WHERE id = :id LIMIT 1");
        $tStmt->execute([':id' => $tenantId]);
        $tenant = $tStmt->fetch(PDO::FETCH_ASSOC);
        if (!$tenant) {
            throw new RuntimeException('School tenant not found.', 404);
        }

        $cleanReason = trim(substr($reason, 0, 240));
        $suspReason = $status === 'suspended' ? ($cleanReason ?: 'Workspace suspended by Lobey Operations.') : null;
        $rejReason = in_array($status, ['rejected', 'on_hold'], true) ? ($cleanReason ?: null) : null;

        $stmt = $this->pdo->prepare("
            UPDATE tenants
            SET verification_status = :st,
                verified_at = IF(:st2 = 'verified', COALESCE(verified_at, NOW()), verified_at),
                suspension_reason = :sreason,
                rejection_reason = :rreason,
                updated_at = :now
            WHERE id = :id
        ");
        $stmt->execute([
            ':st'      => $status,
            ':st2'     => $status,
            ':sreason' => $suspReason,
            ':rreason' => $rejReason,
            ':now'     => (int)round(microtime(true) * 1000),
            ':id'      => $tenantId,
        ]);

        $this->logAudit(
            $admin,
            "tenant_{$status}",
            'tenant',
            $tenantId,
            "Set {$tenant['school_name']} ({$tenant['subdomain']}) status to {$status}",
            ['reason' => $cleanReason]
        );

        return ['status' => $status, 'tenant_id' => $tenantId];
    }

    public function overrideTenantPlan(array $admin, string $tenantId, string $planSlug, ?int $trialDays = null, bool $expireNow = false): array {
        $cleanSlug = strtolower(trim($planSlug));
        $pStmt = $this->pdo->prepare("SELECT slug, name, allowed_modules_json FROM subscription_plans WHERE slug = :slug LIMIT 1");
        $pStmt->execute([':slug' => $cleanSlug]);
        $plan = $pStmt->fetch(PDO::FETCH_ASSOC);
        if (!$plan) {
            throw new RuntimeException('Selected subscription plan does not exist.');
        }

        $tStmt = $this->pdo->prepare("SELECT id, school_name, subdomain FROM tenants WHERE id = :id LIMIT 1");
        $tStmt->execute([':id' => $tenantId]);
        $tenant = $tStmt->fetch(PDO::FETCH_ASSOC);
        if (!$tenant) {
            throw new RuntimeException('School tenant not found.', 404);
        }

        if ($expireNow) {
            $expiresAt = date('Y-m-d H:i:s', time() - 60);
        } elseif ($trialDays !== null && $trialDays > 0) {
            $expiresAt = date('Y-m-d H:i:s', time() + ($trialDays * 86400));
        } else {
            $expiresAt = null;
        }

        $nowMs = (int)round(microtime(true) * 1000);
        $upd = $this->pdo->prepare("
            UPDATE tenants
            SET plan_slug = :slug, plan_updated_at = NOW(), plan_expires_at = :exp, updated_at = :now
            WHERE id = :id
        ");
        $upd->execute([
            ':slug' => $cleanSlug,
            ':exp'  => $expiresAt,
            ':now'  => $nowMs,
            ':id'   => $tenantId,
        ]);

        // If renewing/upgrading (not expiring), restore any eligible apps that were previously revoked
        if (!$expireNow) {
            try {
                PlanEntitlementGuard::ensureSchema($this->pdo);
                $allowed = PlanEntitlementGuard::resolveHierarchicalModulesForPlan($this->pdo, $cleanSlug);
                $revStmt = $this->pdo->prepare("
                    SELECT module_slug FROM tenant_modules
                    WHERE tenant_id = :tid AND is_enabled = 0 AND revoked_reason IN ('plan_expired', 'plan_downgraded', 'plan_ineligible')
                ");
                $revStmt->execute([':tid' => $tenantId]);
                $toRestore = array_values(array_filter(
                    array_map('strval', $revStmt->fetchAll(PDO::FETCH_COLUMN)),
                    static fn(string $s): bool => in_array($s, $allowed, true)
                ));
                if (!empty($toRestore)) {
                    $ph = implode(',', array_fill(0, count($toRestore), '?'));
                    $this->pdo->prepare("
                        UPDATE tenant_modules
                        SET is_enabled = 1, revoked_reason = NULL, revoked_at = NULL, updated_at = ?
                        WHERE tenant_id = ? AND module_slug IN ({$ph})
                    ")->execute(array_merge([$nowMs, $tenantId], $toRestore));
                }
            } catch (Throwable) {
                // Non-fatal
            }
        }

        // Immediately enforce entitlements & auto-revoke any ineligible apps
        $entitlement = PlanEntitlementGuard::evaluateAndEnforce($this->pdo, $tenantId);

        $label = $expireNow
            ? ' (expired immediately - ineligible apps revoked)'
            : ($trialDays ? " ({$trialDays}-day comp trial)" : '');
        $this->logAudit(
            $admin,
            $expireNow ? 'tenant_plan_expired' : 'tenant_plan_override',
            'tenant',
            $tenantId,
            "Updated {$tenant['school_name']} plan to {$plan['name']}{$label}",
            [
                'plan_slug'             => $cleanSlug,
                'trial_days'            => $trialDays,
                'expire_now'            => $expireNow,
                'expires_at'            => $expiresAt,
                'newly_revoked_modules' => $entitlement['newly_revoked_modules'],
            ]
        );

        return [
            'plan_slug'             => $cleanSlug,
            'plan_name'             => $plan['name'],
            'plan_expires_at'       => $expiresAt,
            'is_expired'            => $entitlement['is_expired'],
            'newly_revoked_modules' => $entitlement['newly_revoked_modules'],
            'revoked_modules'       => $entitlement['revoked_modules'],
        ];
    }

    public function resetOwnerCredentials(array $admin, string $tenantId, string $newPassword = '', string $newPin = '', bool $unlockTerminals = false): array {
        $tStmt = $this->pdo->prepare("SELECT id, school_name, subdomain FROM tenants WHERE id = :id LIMIT 1");
        $tStmt->execute([':id' => $tenantId]);
        $tenant = $tStmt->fetch(PDO::FETCH_ASSOC);
        if (!$tenant) {
            throw new RuntimeException('School tenant not found.', 404);
        }

        $uStmt = $this->pdo->prepare("SELECT id, email, full_name FROM users WHERE tenant_id = :tid AND role = 'school_owner' AND is_deleted = 0 LIMIT 1");
        $uStmt->execute([':tid' => $tenantId]);
        $owner = $uStmt->fetch(PDO::FETCH_ASSOC);
        if (!$owner) {
            throw new RuntimeException('School owner account not found for this tenant.', 404);
        }

        $nowMs = (int)round(microtime(true) * 1000);
        $changes = [];

        if (strlen($newPassword) >= 6) {
            $this->pdo->prepare("UPDATE users SET password_hash = :hash, is_active = 1, updated_at = :now WHERE id = :uid")
                ->execute([':hash' => password_hash($newPassword, PASSWORD_BCRYPT), ':now' => $nowMs, ':uid' => $owner['id']]);
            $changes[] = 'password_reset';
        }

        $cleanPin = preg_replace('/[^0-9]/', '', $newPin);
        if (strlen($cleanPin) >= 4 && strlen($cleanPin) <= 6) {
            $pinHash = hash('sha256', $tenantId . ':' . $cleanPin);
            $this->pdo->prepare("UPDATE users SET offline_pin_hash = :pin, is_active = 1, updated_at = :now WHERE id = :uid")
                ->execute([':pin' => $pinHash, ':now' => $nowMs, ':uid' => $owner['id']]);
            $changes[] = 'offline_pin_reset';
        }

        if ($unlockTerminals) {
            $this->pdo->prepare("UPDATE terminal_devices SET is_authorized = 1, updated_at = :now WHERE tenant_id = :tid")
                ->execute([':now' => $nowMs, ':tid' => $tenantId]);
            // Only purge already-expired lockouts rather than clearing active auth lockouts across unrelated tenants
            $this->pdo->prepare("DELETE FROM auth_rate_limits WHERE locked_until_ms > 0 AND locked_until_ms <= :now")
                ->execute([':now' => $nowMs]);
            $changes[] = 'terminals_unlocked';
        }

        if (empty($changes)) {
            throw new RuntimeException('Provide a new password (6+ chars), a 4-6 digit PIN, or enable Unlock Terminals.');
        }

        $this->logAudit(
            $admin,
            'tenant_owner_recovery',
            'tenant',
            $tenantId,
            "Recovered owner credentials for {$tenant['school_name']} (" . implode(', ', $changes) . ')',
            ['owner_email' => $owner['email'], 'actions' => $changes]
        );

        return ['status' => 'recovered', 'owner_email' => $owner['email'], 'actions' => $changes];
    }

    public function createSupportImpersonation(array $admin, string $tenantId, string $scheme, string $baseDomain, string $controlMode = 'full_control'): array {
        $tStmt = $this->pdo->prepare("SELECT id, school_name, subdomain, verification_status FROM tenants WHERE id = :id LIMIT 1");
        $tStmt->execute([':id' => $tenantId]);
        $tenant = $tStmt->fetch(PDO::FETCH_ASSOC);
        if (!$tenant) {
            throw new RuntimeException('School tenant not found.', 404);
        }
        if ($tenant['verification_status'] !== 'verified') {
            throw new RuntimeException('Only verified school workspaces can be impersonated.');
        }

        $isReadOnly = ($controlMode === 'read_only');
        $readOnlyInt = $isReadOnly ? 1 : 0;
        $modeLabel = $isReadOnly ? 'Read-Only Support Audit' : 'Full Administrative Control & Permission Override';

        $rawToken = bin2hex(random_bytes(24));
        $tokenHash = hash('sha256', $rawToken);
        $expiresAt = date('Y-m-d H:i:s', time() + 3600); // 60-minute logged impersonation session

        $stmt = $this->pdo->prepare("
            INSERT INTO platform_support_sessions (id, token_hash, admin_id, admin_email, tenant_id, read_only, expires_at)
            VALUES (:id, :hash, :aid, :email, :tid, :ro, :exp)
        ");
        $stmt->execute([
            ':id'    => PermissionGuard::uuidv4(),
            ':hash'  => $tokenHash,
            ':aid'   => $admin['id'],
            ':email' => $admin['email'],
            ':tid'   => $tenantId,
            ':ro'    => $readOnlyInt,
            ':exp'   => $expiresAt,
        ]);

        $this->logAudit(
            $admin,
            'support_impersonation_started',
            'tenant',
            $tenantId,
            "Launched {$modeLabel} session into {$tenant['school_name']} ({$tenant['subdomain']})",
            [
                'expires_at'   => $expiresAt,
                'control_mode' => $controlMode,
                'read_only'    => $isReadOnly,
            ]
        );

        return [
            'support_token' => $rawToken,
            'expires_at'    => $expiresAt,
            'control_mode'  => $controlMode,
            'read_only'     => $isReadOnly,
            'school_name'   => $tenant['school_name'],
            'subdomain'     => $tenant['subdomain'],
            'launch_url'    => "{$scheme}://{$tenant['subdomain']}.{$baseDomain}/?support_token={$rawToken}",
        ];
    }

    /**
     * Issue a short-lived (5-minute) cryptographically secure single-use support impersonation token.
     * Logs into immutable support_impersonation_logs.
     */
    public function initSupportImpersonation(
        array $admin,
        string $tenantId,
        string $scheme,
        string $baseDomain,
        string $ipAddress = '127.0.0.1',
        ?string $userAgent = null,
        string $controlMode = 'read_only'
    ): array {
        Phase13Migrator::ensure($this->pdo);
        $controlMode = $controlMode === 'full_control' ? 'full_control' : 'read_only';
        $isReadOnly = $controlMode === 'read_only';

        $tStmt = $this->pdo->prepare("SELECT id, school_name, subdomain, verification_status FROM tenants WHERE id = :id LIMIT 1");
        $tStmt->execute([':id' => $tenantId]);
        $tenant = $tStmt->fetch(PDO::FETCH_ASSOC);
        if (!$tenant) {
            throw new RuntimeException('School tenant not found.', 404);
        }
        if ($tenant['verification_status'] !== 'verified') {
            throw new RuntimeException('Only verified school workspaces can be impersonated.', 400);
        }

        $rawToken = bin2hex(random_bytes(32));
        $tokenHash = hash('sha256', $rawToken);
        $now = (int)(microtime(true) * 1000);
        $expiresAtMs = $now + (5 * 60 * 1000); // Strict 5-minute expiry
        $logId = PermissionGuard::uuidv4();

        $stmt = $this->pdo->prepare("
            INSERT INTO support_impersonation_logs (
                id, superadmin_user_id, target_tenant_id, token_hash,
                issued_at_ms, expires_at_ms, consumed_at_ms, ip_address, user_agent, control_mode
            ) VALUES (
                :id, :aid, :tid, :hash,
                :issued, :expires, NULL, :ip, :ua, :control_mode
            )
        ");
        $stmt->execute([
            ':id'      => $logId,
            ':aid'     => $admin['id'],
            ':tid'     => $tenantId,
            ':hash'    => $tokenHash,
            ':issued'  => $now,
            ':expires' => $expiresAtMs,
            ':ip'      => substr($ipAddress, 0, 45),
            ':ua'      => $userAgent ? substr($userAgent, 0, 255) : null,
            ':control_mode' => $controlMode,
        ]);

        $this->logAudit(
            $admin,
            'support_impersonation_token_issued',
            'tenant',
            $tenantId,
            "Issued 5-minute single-use support impersonation token for {$tenant['school_name']} ({$tenant['subdomain']})",
            [
                'log_id'        => $logId,
                'target_tenant' => $tenant['subdomain'],
                'expires_at_ms' => $expiresAtMs,
                'ip_address'    => $ipAddress,
                'control_mode'  => $controlMode,
                'read_only'     => $isReadOnly,
            ]
        );

        $redirectUrl = "{$scheme}://{$tenant['subdomain']}.{$baseDomain}/support-login?token={$rawToken}";

        return [
            'status'         => 'ok',
            'token'          => $rawToken,
            'redirect_url'   => $redirectUrl,
            'launch_url'     => $redirectUrl,
            'expires_at_ms'  => $expiresAtMs,
            'control_mode'   => $controlMode,
            'read_only'      => $isReadOnly,
            'target_tenant'  => [
                'id'          => $tenant['id'],
                'school_name' => $tenant['school_name'],
                'subdomain'   => $tenant['subdomain'],
            ],
        ];
    }

    /**
     * Consume a support token on tenant subdomain, mark single use, and issue stateless HMAC-SHA256 JWT
     * with special claims: role: 'support_auditor' and is_impersonating: true.
     */
    public static function consumeSupportLogin(
        PDO $pdo,
        string $rawToken,
        string $tenantId,
        string $ipAddress,
        ?string $userAgent,
        string $masterKey
    ): array {
        Phase13Migrator::ensure($pdo);

        $rawToken = trim($rawToken);
        if ($rawToken === '') {
            throw new RuntimeException('Support token is required.', 400);
        }

        $tokenHash = hash('sha256', $rawToken);
        $stmt = $pdo->prepare("
            SELECT * FROM support_impersonation_logs
            WHERE token_hash = :hash
            LIMIT 1
        ");
        $stmt->execute([':hash' => $tokenHash]);
        $log = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$log) {
            throw new RuntimeException('Support token is invalid or does not exist.', 401);
        }

        $now = (int)(microtime(true) * 1000);
        if (!empty($log['consumed_at_ms'])) {
            throw new RuntimeException('Support token has already been consumed and cannot be reused.', 401);
        }

        if ((int)$log['expires_at_ms'] < $now) {
            throw new RuntimeException('Support token has expired (5-minute window exceeded).', 401);
        }

        if ($log['target_tenant_id'] !== $tenantId) {
            throw new RuntimeException('Support token was not issued for this school workspace.', 403);
        }

        // Mark consumed immediately (strictly single-use!)
        $upd = $pdo->prepare("UPDATE support_impersonation_logs SET consumed_at_ms = :now WHERE id = :id");
        $upd->execute([':now' => $now, ':id' => $log['id']]);

        // Fetch superadmin and target tenant
        $aStmt = $pdo->prepare("SELECT id, email, full_name, role FROM platform_admins WHERE id = :aid LIMIT 1");
        $aStmt->execute([':aid' => $log['superadmin_user_id']]);
        $admin = $aStmt->fetch(PDO::FETCH_ASSOC);
        if (!$admin) {
            $admin = [
                'id'        => $log['superadmin_user_id'],
                'email'     => 'superadmin@lobey.app',
                'full_name' => 'Lobey Support Auditor',
                'role'      => 'platform_superadmin',
            ];
        }

        $tStmt = $pdo->prepare("SELECT id, school_name, subdomain FROM tenants WHERE id = :tid LIMIT 1");
        $tStmt->execute([':tid' => $tenantId]);
        $tenant = $tStmt->fetch(PDO::FETCH_ASSOC);

        $controlMode = (string)($log['control_mode'] ?? 'read_only');
        $isReadOnly = $controlMode !== 'full_control';

        // Issue stateless HMAC-SHA256 JWT with special claims: role: 'support_auditor' and is_impersonating: true
        $jwtPayload = [
            'sub'                  => $admin['id'],
            'email'                => $admin['email'],
            'full_name'            => $admin['full_name'],
            'role'                 => 'support_auditor',
            'is_impersonating'     => true,
            'is_support_read_only' => $isReadOnly,
            'control_mode'         => $controlMode,
            'tenant_id'            => $tenantId,
            'permissions'          => [
                'read_only'    => true,
                'can_view_all' => true,
            ],
            'iat'                  => time(),
            'exp'                  => time() + 3600, // 1 hour session
        ];

        $jwt = JwtStateless::issue($jwtPayload, $masterKey);

        // Immutable audit log
        try {
            $auditStmt = $pdo->prepare("
                INSERT INTO audit_log (id, tenant_id, actor, action, details, created_at)
                VALUES (:id, :tid, :actor, 'support_impersonation_consumed', :details, :now)
            ");
            $auditStmt->execute([
                ':id'      => PermissionGuard::uuidv4(),
                ':tid'     => $tenantId,
                ':actor'   => $admin['email'],
                ':details' => json_encode([
                    'log_id'           => $log['id'],
                    'superadmin_id'    => $admin['id'],
                    'ip_address'       => $ipAddress,
                    'is_impersonating' => true,
                ], JSON_UNESCAPED_SLASHES),
                ':now'     => $now,
            ]);
        } catch (Throwable) {}

        return [
            'status'   => 'ok',
            'token'    => $jwt,
            'operator' => [
                'id'                   => 'support_' . $admin['id'],
                'tenant_id'            => $tenantId,
                'full_name'            => ($isReadOnly ? 'Support Auditor (' : 'Superadmin (' ) . $admin['email'] . ')',
                'email'                => $admin['email'],
                'code'                 => 'SUP-AUDIT',
                'role'                 => 'support_auditor',
                'role_name'            => $isReadOnly ? 'Support Auditor (Read-Only)' : 'Superadmin (Full Control)',
                'is_impersonating'     => true,
                'is_support_read_only' => $isReadOnly,
                'control_mode'         => $controlMode,
                'permissions'          => [
                    'read_only'    => $isReadOnly,
                    'can_view_all' => true,
                ],
            ],
            'tenant'   => $tenant,
        ];
    }

    public function listImpersonationAuditLogs(string $tenantId = '', int $limit = 50): array {
        Phase13Migrator::ensure($this->pdo);
        $sql = "
            SELECT sil.*, pa.email AS admin_email, pa.full_name AS admin_name, t.school_name, t.subdomain
            FROM support_impersonation_logs sil
            LEFT JOIN platform_admins pa ON sil.superadmin_user_id = pa.id
            LEFT JOIN tenants t ON sil.target_tenant_id = t.id
        ";
        $params = [];
        if ($tenantId !== '') {
            $sql .= " WHERE sil.target_tenant_id = :tid";
            $params[':tid'] = $tenantId;
        }
        $sql .= " ORDER BY sil.issued_at_ms DESC LIMIT " . (int)$limit;
        $stmt = $this->pdo->prepare($sql);
        $stmt->execute($params);
        return $stmt->fetchAll(PDO::FETCH_ASSOC);
    }

    // ========================================================================
    // 6. GLOBAL PLATFORM CONTENT (LEGALS & FAQS CMS)
    // ========================================================================

    public function listPlatformContent(): array {
        Phase13Migrator::ensure($this->pdo);
        $stmt = $this->pdo->query("SELECT * FROM platform_content ORDER BY document_slug ASC");
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
        foreach ($rows as &$r) {
            $r['content_parsed'] = json_decode((string)$r['content_json'], true) ?: [];
        }
        return $rows;
    }

    public function getPlatformContent(string $slug): ?array {
        Phase13Migrator::ensure($this->pdo);
        $stmt = $this->pdo->prepare("SELECT * FROM platform_content WHERE document_slug = :slug LIMIT 1");
        $stmt->execute([':slug' => $slug]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$row) return null;
        $row['content_parsed'] = json_decode((string)$row['content_json'], true) ?: [];
        return $row;
    }

    /**
     * Strip <script>/<style> blocks including inner code before removing remaining HTML tags.
     */
    private static function sanitizePlainText(string $raw): string {
        $noBlocks = (string)preg_replace('#<(script|style)\b[^>]*>.*?</\1>#is', '', $raw);
        return trim(strip_tags($noBlocks));
    }

    public function savePlatformContent(array $admin, string $slug, string $title, array $content): array {
        Phase13Migrator::ensure($this->pdo);
        $slug = strtolower(trim($slug));
        if (!preg_match('/^[a-z0-9_]{3,64}$/', $slug)) {
            throw new RuntimeException('Invalid document slug. Use lowercase alphanumeric characters and underscores.', 400);
        }
        $title = self::sanitizePlainText($title);
        if ($title === '') {
            throw new RuntimeException('Document title cannot be empty.', 400);
        }

        // Validate structured JSON (no raw HTML or script body injection)
        $cleanContent = [];
        if ($slug === 'faqs') {
            foreach ($content as $item) {
                if (!is_array($item)) continue;
                $q = self::sanitizePlainText((string)($item['question'] ?? ''));
                $a = self::sanitizePlainText((string)($item['answer'] ?? ''));
                $cat = self::sanitizePlainText((string)($item['category'] ?? 'General'));
                if ($q === '' || $a === '') continue;
                $cleanContent[] = [
                    'category' => $cat !== '' ? $cat : 'General',
                    'question' => $q,
                    'answer'   => $a,
                ];
            }
        } else {
            foreach ($content as $sec) {
                if (!is_array($sec)) continue;
                $h = self::sanitizePlainText((string)($sec['heading'] ?? ''));
                $b = self::sanitizePlainText((string)($sec['body'] ?? ''));
                if ($h === '' && $b === '') continue;
                $cleanContent[] = [
                    'heading' => $h,
                    'body'    => $b,
                ];
            }
        }

        $now = (int)(microtime(true) * 1000);
        $jsonStr = json_encode($cleanContent, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);

        $stmt = $this->pdo->prepare("
            INSERT INTO platform_content (document_slug, title, content_json, last_updated_at, published_by)
            VALUES (:slug, :title, :content, :now, :by)
            ON DUPLICATE KEY UPDATE
                title = VALUES(title),
                content_json = VALUES(content_json),
                last_updated_at = VALUES(last_updated_at),
                published_by = VALUES(published_by)
        ");
        $stmt->execute([
            ':slug'    => $slug,
            ':title'   => $title,
            ':content' => $jsonStr,
            ':now'     => $now,
            ':by'      => $admin['id'],
        ]);

        $this->logAudit(
            $admin,
            'platform_content_saved',
            'content',
            $slug,
            "Updated global document: {$title} ({$slug})",
            ['sections_count' => count($cleanContent), 'last_updated_at' => $now]
        );

        return [
            'document_slug'   => $slug,
            'title'           => $title,
            'content_json'    => $jsonStr,
            'content_parsed'  => $cleanContent,
            'last_updated_at' => $now,
            'published_by'    => $admin['id'],
        ];
    }

    // ========================================================================
    // 7. PLATFORM CHANGELOGS (WHAT'S NEW RELEASE MANAGER)
    // ========================================================================

    public function listChangelogs(bool $publishedOnly = false): array {
        Phase13Migrator::ensure($this->pdo);
        $sql = "SELECT * FROM platform_changelogs";
        if ($publishedOnly) {
            $sql .= " WHERE is_published = 1";
        }
        $sql .= " ORDER BY release_date_ms DESC, created_at DESC";
        $rows = $this->pdo->query($sql)->fetchAll(PDO::FETCH_ASSOC);
        foreach ($rows as &$r) {
            $r['features_parsed'] = json_decode((string)$r['features_json'], true) ?: [];
        }
        return $rows;
    }

    public function getLatestPublishedChangelog(): ?array {
        Phase13Migrator::ensure($this->pdo);
        $stmt = $this->pdo->query("
            SELECT * FROM platform_changelogs
            WHERE is_published = 1
            ORDER BY release_date_ms DESC, created_at DESC
            LIMIT 1
        ");
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$row) return null;
        $row['features_parsed'] = json_decode((string)$row['features_json'], true) ?: [];
        return $row;
    }

    public function saveChangelog(array $admin, array $data): array {
        Phase13Migrator::ensure($this->pdo);
        $id = trim((string)($data['id'] ?? ''));
        $versionTag = trim((string)($data['version_tag'] ?? ''));
        if (!preg_match('/^v?[0-9]+\.[0-9]+(\.[0-9]+)?(-[a-z0-9.]+)?$/i', $versionTag)) {
            throw new RuntimeException('Invalid version tag. Example format: v1.2.0 or 2.0.1.', 400);
        }
        $title = trim((string)($data['title'] ?? ''));
        if ($title === '') {
            throw new RuntimeException('Release title cannot be empty.', 400);
        }
        $releaseDateMs = !empty($data['release_date_ms']) ? (int)$data['release_date_ms'] : (int)(microtime(true) * 1000);
        $isPublished = !empty($data['is_published']) ? 1 : 0;

        $rawFeatures = is_array($data['features'] ?? null) ? $data['features'] : (json_decode((string)($data['features_json'] ?? '[]'), true) ?: []);
        $cleanFeatures = [];
        foreach ($rawFeatures as $f) {
            if (!is_array($f)) continue;
            $cat = trim((string)($f['category'] ?? 'Feature'));
            $t = trim((string)($f['title'] ?? ''));
            $d = trim((string)($f['description'] ?? ''));
            if ($t === '') continue;
            $cleanFeatures[] = [
                'category'    => self::sanitizePlainText($cat),
                'title'       => self::sanitizePlainText($t),
                'description' => self::sanitizePlainText($d),
            ];
        }

        $now = (int)(microtime(true) * 1000);
        $featJson = json_encode($cleanFeatures, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);

        if ($id !== '') {
            $stmt = $this->pdo->prepare("
                UPDATE platform_changelogs
                SET version_tag = :ver, release_date_ms = :rel, title = :title,
                    features_json = :feat, is_published = :pub, updated_at = :now
                WHERE id = :id
            ");
            $stmt->execute([
                ':ver'   => $versionTag,
                ':rel'   => $releaseDateMs,
                ':title' => $title,
                ':feat'  => $featJson,
                ':pub'   => $isPublished,
                ':now'   => $now,
                ':id'    => $id,
            ]);
        } else {
            $id = PermissionGuard::uuidv4();
            $stmt = $this->pdo->prepare("
                INSERT INTO platform_changelogs (id, version_tag, release_date_ms, title, features_json, is_published, created_at, updated_at)
                VALUES (:id, :ver, :rel, :title, :feat, :pub, :created_at, :updated_at)
            ");
            $stmt->execute([
                ':id'         => $id,
                ':ver'        => $versionTag,
                ':rel'        => $releaseDateMs,
                ':title'      => $title,
                ':feat'       => $featJson,
                ':pub'        => $isPublished,
                ':created_at' => $now,
                ':updated_at' => $now,
            ]);
        }

        $this->logAudit(
            $admin,
            'platform_changelog_saved',
            'changelog',
            $id,
            "Saved release {$versionTag}: {$title} (" . ($isPublished ? 'Published' : 'Draft') . ")",
            ['version_tag' => $versionTag, 'is_published' => $isPublished, 'features_count' => count($cleanFeatures)]
        );
        \Lobey\Core\ResponseCache::flushLocalFiles();

        return [
            'id'              => $id,
            'version_tag'     => $versionTag,
            'release_date_ms' => $releaseDateMs,
            'title'           => $title,
            'features_json'   => $featJson,
            'features_parsed' => $cleanFeatures,
            'is_published'    => $isPublished,
            'updated_at'      => $now,
        ];
    }

    public function publishChangelog(array $admin, string $id, bool $publish): array {
        Phase13Migrator::ensure($this->pdo);
        $pubVal = $publish ? 1 : 0;
        $now = (int)(microtime(true) * 1000);
        $stmt = $this->pdo->prepare("UPDATE platform_changelogs SET is_published = :pub, updated_at = :now WHERE id = :id");
        $stmt->execute([':pub' => $pubVal, ':now' => $now, ':id' => $id]);

        $this->logAudit(
            $admin,
            $publish ? 'platform_changelog_published' : 'platform_changelog_unpublished',
            'changelog',
            $id,
            ($publish ? 'Published' : 'Unpublished') . " platform changelog release"
        );
        \Lobey\Core\ResponseCache::flushLocalFiles();

        return ['id' => $id, 'is_published' => $pubVal];
    }

    public function deleteChangelog(array $admin, string $id): void {
        Phase13Migrator::ensure($this->pdo);
        $this->pdo->prepare("DELETE FROM platform_changelogs WHERE id = :id")->execute([':id' => $id]);
        $this->logAudit($admin, 'platform_changelog_deleted', 'changelog', $id, "Deleted platform changelog entry");
        \Lobey\Core\ResponseCache::flushLocalFiles();
    }

    // ========================================================================
    // 4. GLOBAL REGISTRY MANAGERS (CURRICULA, APP STORE, PLANS)
    // ========================================================================
    public function listRegistries(): array {
        $rawCurricula = $this->pdo->query("SELECT * FROM curriculum_presets ORDER BY name ASC")->fetchAll(PDO::FETCH_ASSOC);
        $curriculaByCode = [];
        foreach ($rawCurricula as $c) {
            $cKey = strtoupper(trim((string)($c['code'] ?? $c['id'] ?? '')));
            if ($cKey !== '' && isset($curriculaByCode[$cKey])) {
                continue;
            }
            $c['calendar_structure'] = json_decode((string)$c['calendar_structure'], true) ?: [];
            $c['level_hierarchy'] = json_decode((string)$c['level_hierarchy'], true) ?: [];
            $c['assessment_schema'] = json_decode((string)$c['assessment_schema'], true) ?: [];
            $c['grading_scale'] = json_decode((string)$c['grading_scale'], true) ?: [];
            $curriculaByCode[$cKey ?: (string)count($curriculaByCode)] = $c;
        }
        $curricula = array_values($curriculaByCode);

        $hierarchy = PlanEntitlementGuard::getPlanHierarchy($this->pdo);
        Phase14Migrator::ensure($this->pdo);

        $pmiMap = [];
        try {
            $pmiRows = $this->pdo->query("SELECT module_slug, runtime_mode, workflow_app_id, default_resource, default_operation, trigger_event, allow_native_fallback, config_json FROM platform_module_integrations")->fetchAll(PDO::FETCH_ASSOC);
            foreach ($pmiRows as $pr) {
                $pmiMap[$pr['module_slug']] = $pr;
            }
        } catch (Throwable) {}

        $rawModules = $this->pdo->query("SELECT * FROM marketplace_modules ORDER BY is_core_mandatory DESC, category ASC, name ASC")->fetchAll(PDO::FETCH_ASSOC);
        $modulesBySlug = [];
        foreach ($rawModules as $m) {
            $mSlug = strtolower(trim((string)($m['slug'] ?? '')));
            if ($mSlug === '' || isset($modulesBySlug[$mSlug])) {
                continue;
            }
            $m['slug'] = $mSlug;
            $m['is_core_mandatory'] = (int)$m['is_core_mandatory'] === 1;
            $m['offline_capable'] = isset($m['offline_capable']) ? ((int)$m['offline_capable'] === 1) : true;
            $m['config_fields_schema'] = json_decode((string)($m['config_fields_schema'] ?? '[]'), true) ?: [];
            $m['features'] = json_decode((string)($m['features_json'] ?? '[]'), true) ?: [];
            $minSlug = strtolower(trim((string)($m['min_plan_slug'] ?? 'starter')));
            $m['min_plan_slug'] = $minSlug;
            $m['min_plan_rank'] = $m['is_core_mandatory'] ? 1 : ($hierarchy[$minSlug]['rank'] ?? 1);
            $m['min_plan_name'] = $hierarchy[$minSlug]['name'] ?? ucfirst($minSlug);
            $pmi = $pmiMap[$mSlug] ?? null;
            $m['runtime_mode'] = $pmi['runtime_mode'] ?? ($m['runtime_mode'] ?? 'workflow_integration');
            $m['workflow_app_id'] = $pmi['workflow_app_id'] ?? null;
            $m['allow_native_fallback'] = isset($pmi['allow_native_fallback']) ? ((int)$pmi['allow_native_fallback'] === 1) : true;
            $modulesBySlug[$mSlug] = $m;
        }
        $modules = array_values($modulesBySlug);

        $rawPlans = $this->pdo->query("SELECT * FROM subscription_plans ORDER BY sort_order ASC, price_termly ASC")->fetchAll(PDO::FETCH_ASSOC);
        $plansBySlug = [];
        foreach ($rawPlans as $p) {
            $pSlug = strtolower(trim((string)($p['slug'] ?? '')));
            if ($pSlug === '' || isset($plansBySlug[$pSlug])) {
                continue;
            }
            $p['slug'] = $pSlug;
            $p['price_termly'] = (float)$p['price_termly'];
            $p['annual_discount_pct'] = max(0, min(50, (int)($p['annual_discount_pct'] ?? 10)));
            $p['max_students'] = $p['max_students'] !== null ? (int)$p['max_students'] : null;
            $p['sort_order'] = (int)($p['sort_order'] ?? 1);
            $p['is_featured'] = (int)($p['is_featured'] ?? 0) === 1;
            $p['is_public'] = isset($p['is_public']) ? ((int)$p['is_public'] === 1) : true;
            $p['badge_label'] = $p['badge_label'] ?? null;
            $hier = PlanEntitlementGuard::resolveHierarchicalModulesForPlan($this->pdo, $pSlug);
            $p['tier_rank'] = $hier['tier_rank'];
            $p['allowed_modules'] = $hier['allowed_modules'];
            $p['inherited_modules'] = $hier['inherited_modules'];
            $p['tier_exclusive_modules'] = $hier['tier_exclusive_modules'];
            $p['highlights'] = json_decode((string)($p['highlights_json'] ?? '[]'), true) ?: [];
            $plansBySlug[$pSlug] = $p;
        }
        $plans = array_values($plansBySlug);

        return [
            'curricula' => $curricula,
            'modules'   => $modules,
            'plans'     => $plans,
        ];
    }

    public function saveCurriculumPreset(array $admin, array $body): array {
        $id = trim((string)($body['id'] ?? '')) ?: PermissionGuard::uuidv4();
        $code = strtoupper(preg_replace('/[^A-Za-z0-9_]/', '_', trim((string)($body['code'] ?? ''))));
        $name = trim((string)($body['name'] ?? ''));
        $region = trim((string)($body['region'] ?? 'Global'));

        if ($code === '' || $name === '') {
            throw new RuntimeException('Curriculum code and name are required.');
        }

        $calendar = is_array($body['calendar_structure'] ?? null) ? $body['calendar_structure'] : ['periods' => 3, 'labels' => ['First Term', 'Second Term', 'Third Term']];
        $levels = is_array($body['level_hierarchy'] ?? null) ? $body['level_hierarchy'] : ['stages' => []];
        $assessments = is_array($body['assessment_schema'] ?? null) ? $body['assessment_schema'] : ['columns' => [['key' => 'ca1', 'label' => '1st CA', 'max' => 20], ['key' => 'ca2', 'label' => '2nd CA', 'max' => 20], ['key' => 'exam', 'label' => 'Exam', 'max' => 60]], 'total' => 100];
        $grading = is_array($body['grading_scale'] ?? null) ? $body['grading_scale'] : [];

        $stmt = $this->pdo->prepare("
            INSERT INTO curriculum_presets (id, code, name, region, calendar_structure, level_hierarchy, assessment_schema, grading_scale)
            VALUES (:id, :code, :name, :region, :cal, :lvl, :ass, :grd)
            ON DUPLICATE KEY UPDATE
                name = VALUES(name),
                region = VALUES(region),
                calendar_structure = VALUES(calendar_structure),
                level_hierarchy = VALUES(level_hierarchy),
                assessment_schema = VALUES(assessment_schema),
                grading_scale = VALUES(grading_scale)
        ");
        $stmt->execute([
            ':id'     => $id,
            ':code'   => $code,
            ':name'   => $name,
            ':region' => $region,
            ':cal'    => json_encode($calendar, JSON_UNESCAPED_SLASHES),
            ':lvl'    => json_encode($levels, JSON_UNESCAPED_SLASHES),
            ':ass'    => json_encode($assessments, JSON_UNESCAPED_SLASHES),
            ':grd'    => json_encode($grading, JSON_UNESCAPED_SLASHES),
        ]);

        $this->logAudit($admin, 'curriculum_saved', 'curriculum', $code, "Saved global curriculum blueprint {$name} ({$code})");
        return ['id' => $id, 'code' => $code, 'name' => $name];
    }

    public function saveMarketplaceModule(array $admin, array $body): array {
        $slug = strtolower(preg_replace('/[^a-z0-9_]/', '_', trim((string)($body['slug'] ?? ''))));
        $name = trim((string)($body['name'] ?? ''));
        $allowedCats = ['core', 'finance', 'academics', 'communications', 'operations', 'integrations', 'portals'];
        $rawCat = strtolower(trim((string)($body['category'] ?? 'academics')));
        $category = in_array($rawCat, $allowedCats, true) ? $rawCat : 'academics';

        // Validate Minimum Tier Required dynamically against all configured tiers in the hierarchy
        $hierarchy = PlanEntitlementGuard::getPlanHierarchy($this->pdo);
        $rawMinPlan = strtolower(trim((string)($body['min_plan_slug'] ?? 'starter')));
        $minPlan = isset($hierarchy[$rawMinPlan]) ? $rawMinPlan : (array_key_first($hierarchy) ?? 'starter');

        if ($slug === '' || $name === '') {
            throw new RuntimeException('Module slug and name are required.');
        }

        $schema = is_array($body['config_fields_schema'] ?? null) ? $body['config_fields_schema'] : [];
        $features = is_array($body['features'] ?? null) ? $body['features'] : [];

        $stmt = $this->pdo->prepare("
            INSERT INTO marketplace_modules
            (slug, name, category, icon_class, developer_name, short_tagline, long_description, features_json, offline_capable, description, is_core_mandatory, min_plan_slug, config_fields_schema, version)
            VALUES (:slug, :name, :cat, :icon, :dev, :tag, :longd, :feat, :off, :desc, :core, :minp, :cfg, :ver)
            ON DUPLICATE KEY UPDATE
                name = VALUES(name),
                category = VALUES(category),
                icon_class = VALUES(icon_class),
                developer_name = VALUES(developer_name),
                short_tagline = VALUES(short_tagline),
                long_description = VALUES(long_description),
                features_json = VALUES(features_json),
                offline_capable = VALUES(offline_capable),
                description = VALUES(description),
                min_plan_slug = VALUES(min_plan_slug),
                config_fields_schema = VALUES(config_fields_schema),
                version = VALUES(version)
        ");
        $stmt->execute([
            ':slug'  => $slug,
            ':name'  => $name,
            ':cat'   => $category,
            ':icon'  => trim((string)($body['icon_class'] ?? 'fa-solid fa-cube')) ?: 'fa-solid fa-cube',
            ':dev'   => trim((string)($body['developer_name'] ?? 'Lobey Core')) ?: 'Lobey Core',
            ':tag'   => trim((string)($body['short_tagline'] ?? $body['description'] ?? '')),
            ':longd' => trim((string)($body['long_description'] ?? $body['description'] ?? '')),
            ':feat'  => json_encode(array_values($features), JSON_UNESCAPED_SLASHES),
            ':off'   => !empty($body['offline_capable']) ? 1 : 0,
            ':desc'  => trim((string)($body['description'] ?? $body['short_tagline'] ?? '')),
            ':core'  => !empty($body['is_core_mandatory']) ? 1 : 0,
            ':minp'  => $minPlan,
            ':cfg'   => json_encode(array_values($schema), JSON_UNESCAPED_SLASHES),
            ':ver'   => trim((string)($body['version'] ?? '1.0.0')) ?: '1.0.0',
        ]);

        // Synchronize hierarchical derived modules across all subscription tiers
        PlanEntitlementGuard::syncDerivedPlanModules($this->pdo);

        if (!empty($body['runtime_mode']) && in_array($body['runtime_mode'], ['workflow_integration', 'standalone'], true)) {
            $rm = (string)$body['runtime_mode'];
            try {
                $this->pdo->prepare("UPDATE marketplace_modules SET runtime_mode = :rm WHERE slug = :slug")->execute([':rm' => $rm, ':slug' => $slug]);
                $this->pdo->prepare("UPDATE platform_module_integrations SET runtime_mode = :rm, updated_at = :now WHERE module_slug = :slug")
                    ->execute([':rm' => $rm, ':now' => (int)(microtime(true) * 1000), ':slug' => $slug]);
            } catch (Throwable) {}
        }

        $this->logAudit($admin, 'marketplace_module_saved', 'module', $slug, "Updated App Store module {$name} ({$slug}) | minimum tier {$minPlan}+");
        return ['slug' => $slug, 'name' => $name, 'min_plan_slug' => $minPlan, 'runtime_mode' => $body['runtime_mode'] ?? 'workflow_integration'];
    }

    public function saveSubscriptionPlan(array $admin, array $body): array {
        $slug = strtolower(preg_replace('/[^a-z0-9_-]/', '', trim((string)($body['slug'] ?? ''))));
        $name = trim((string)($body['name'] ?? ''));
        if ($slug === '' || $name === '') {
            throw new RuntimeException('Plan slug and name are required.');
        }

        $price = max(0.0, (float)($body['price_termly'] ?? 0));
        $annualDiscount = max(0, min(50, (int)($body['annual_discount_pct'] ?? 10)));
        $currency = strtoupper(trim((string)($body['currency'] ?? 'NGN'))) ?: 'NGN';
        $maxStudents = ($body['max_students'] === '' || $body['max_students'] === null) ? null : max(1, (int)$body['max_students']);
        $sortOrder = max(1, (int)($body['sort_order'] ?? 1));
        $isFeatured = !empty($body['is_featured']) ? 1 : 0;
        $isPublic = array_key_exists('is_public', $body) ? (!empty($body['is_public']) ? 1 : 0) : 1;
        $badgeLabel = trim((string)($body['badge_label'] ?? '')) ?: null;
        $highlights = is_array($body['highlights'] ?? null) ? array_values(array_filter(array_map('trim', $body['highlights']))) : [];

        if ($isFeatured === 1) {
            $this->pdo->prepare("UPDATE subscription_plans SET is_featured = 0 WHERE slug <> :slug")
                ->execute([':slug' => $slug]);
        }

        // Check if plan already exists to detect pricing/terms alterations
        $oldPlanStmt = $this->pdo->prepare("SELECT slug, name, price_termly, annual_discount_pct, currency FROM subscription_plans WHERE slug = :slug LIMIT 1");
        $oldPlanStmt->execute([':slug' => $slug]);
        $oldPlan = $oldPlanStmt->fetch(PDO::FETCH_ASSOC);

        $stmt = $this->pdo->prepare("
            INSERT INTO subscription_plans
                (slug, name, tagline, price_termly, annual_discount_pct, currency, max_students, allowed_modules_json, highlights_json, sort_order, is_featured, badge_label, is_public)
            VALUES
                (:slug, :name, :tagline, :price, :disc, :curr, :maxs, :mods, :hi, :sort, :feat, :badge, :pub)
            ON DUPLICATE KEY UPDATE
                name = VALUES(name),
                tagline = VALUES(tagline),
                price_termly = VALUES(price_termly),
                annual_discount_pct = VALUES(annual_discount_pct),
                currency = VALUES(currency),
                max_students = VALUES(max_students),
                highlights_json = VALUES(highlights_json),
                sort_order = VALUES(sort_order),
                is_featured = VALUES(is_featured),
                badge_label = VALUES(badge_label),
                is_public = VALUES(is_public)
        ");
        $stmt->execute([
            ':slug'    => $slug,
            ':name'    => $name,
            ':tagline' => trim((string)($body['tagline'] ?? '')),
            ':price'   => $price,
            ':disc'    => $annualDiscount,
            ':curr'    => $currency,
            ':maxs'    => $maxStudents,
            ':mods'    => '[]',
            ':hi'      => json_encode($highlights, JSON_UNESCAPED_SLASHES),
            ':sort'    => $sortOrder,
            ':feat'    => $isFeatured,
            ':badge'   => $badgeLabel,
            ':pub'     => $isPublic,
        ]);

        // Optional bulk update of module minimum tiers directly from the Plans editor
        if (isset($body['module_min_tiers']) && is_array($body['module_min_tiers'])) {
            $hierarchy = PlanEntitlementGuard::getPlanHierarchy($this->pdo);
            $modUpd = $this->pdo->prepare("UPDATE marketplace_modules SET min_plan_slug = :minp WHERE slug = :mslug AND is_core_mandatory = 0");
            foreach ($body['module_min_tiers'] as $modSlug => $reqTier) {
                $cleanMod = strtolower(preg_replace('/[^a-z0-9_]/', '', (string)$modSlug));
                $cleanTier = strtolower(trim((string)$reqTier));
                if ($cleanMod !== '' && isset($hierarchy[$cleanTier])) {
                    $modUpd->execute([':minp' => $cleanTier, ':mslug' => $cleanMod]);
                }
            }
        }

        // Recompute & persist hierarchical allowed_modules_json for every tier
        PlanEntitlementGuard::syncDerivedPlanModules($this->pdo);
        $hier = PlanEntitlementGuard::resolveHierarchicalModulesForPlan($this->pdo, $slug);

        // If existing plan had its pricing or discount modified, notify all active schools on this tier
        if ($oldPlan) {
            $oldPrice = (float)($oldPlan['price_termly'] ?? 0);
            $oldDiscount = (int)($oldPlan['annual_discount_pct'] ?? 10);
            if (abs($oldPrice - $price) > 0.01 || $oldDiscount !== $annualDiscount) {
                $nowMs = (int)round(microtime(true) * 1000);
                $oldPriceFmt = number_format($oldPrice, 2);
                $newPriceFmt = number_format($price, 2);
                $bannerId = 'plan_update_' . $slug . '_' . time();
                $bannerTitle = "Notice: Updated Terms for {$name} Plan";
                $bannerMsg = "Pricing for the {$name} tier has been updated from {$currency} {$oldPriceFmt} to {$currency} {$newPriceFmt} per term (Annual discount: {$annualDiscount}%). Your active subscription remains completely unaffected until its expiry date and this rate will automatically apply on your next subscription renewal.";

                try {
                    $bStmt = $this->pdo->prepare("
                        INSERT INTO platform_banners
                            (id, title, message, severity, target_plan, target_region, is_active, created_by, updated_at)
                        VALUES
                            (:id, :title, :msg, 'info', :tplan, '', 1, :by, :now)
                    ");
                    $bStmt->execute([
                        ':id'    => $bannerId,
                        ':title' => $bannerTitle,
                        ':msg'   => $bannerMsg,
                        ':tplan' => $slug,
                        ':by'    => (string)($admin['email'] ?? 'superadmin'),
                        ':now'   => $nowMs,
                    ]);
                    $this->logAudit($admin, 'banner_published_auto', 'banner', $bannerId, "Auto-broadcasted plan change notice to {$slug} tenants", ['slug' => $slug, 'old_price' => $oldPrice, 'new_price' => $price]);
                } catch (Throwable $e) {
                    error_log('Failed to auto-publish plan update banner: ' . $e->getMessage());
                }
            }
        }

        $this->logAudit($admin, 'subscription_plan_saved', 'plan', $slug, "Saved tier {$name} (Rank #{$hier['tier_rank']}, {$currency} {$price}/term, " . count($hier['allowed_modules']) . " hierarchical modules)");
        return ['slug' => $slug, 'name' => $name, 'tier_rank' => $hier['tier_rank'], 'allowed_modules' => $hier['allowed_modules']];
    }

    public function deleteSubscriptionPlan(array $admin, string $slug): void {
        $cleanSlug = strtolower(preg_replace('/[^a-z0-9_-]/', '', trim($slug)));
        if ($cleanSlug === '' || $cleanSlug === 'starter') {
            throw new RuntimeException('The base Starter tier cannot be deleted.');
        }

        $usedStmt = $this->pdo->prepare("SELECT COUNT(*) FROM tenants WHERE plan_slug = :slug");
        $usedStmt->execute([':slug' => $cleanSlug]);
        $usedCount = (int)$usedStmt->fetchColumn();
        if ($usedCount > 0) {
            throw new RuntimeException("Cannot delete '{$cleanSlug}' while {$usedCount} school(s) are assigned to it.");
        }

        // Re-home any modules whose minimum tier was this deleted tier to the nearest lower tier (or starter)
        $hierarchy = PlanEntitlementGuard::getPlanHierarchy($this->pdo);
        $deletedRank = $hierarchy[$cleanSlug]['rank'] ?? 2;
        $fallbackSlug = 'starter';
        foreach ($hierarchy as $hSlug => $hMeta) {
            if ($hSlug !== $cleanSlug && $hMeta['rank'] < $deletedRank) {
                $fallbackSlug = $hSlug;
            }
        }
        $this->pdo->prepare("UPDATE marketplace_modules SET min_plan_slug = :fb WHERE min_plan_slug = :del")
            ->execute([':fb' => $fallbackSlug, ':del' => $cleanSlug]);

        $this->pdo->prepare("DELETE FROM subscription_plans WHERE slug = :slug")
            ->execute([':slug' => $cleanSlug]);

        PlanEntitlementGuard::syncDerivedPlanModules($this->pdo);

        $this->logAudit($admin, 'subscription_plan_deleted', 'plan', $cleanSlug, "Deleted custom subscription tier {$cleanSlug}");
    }

    // ========================================================================
    // 5. PLATFORM AUDIT LOGS & BROADCAST BANNERS
    // ========================================================================
    public function listAuditLogs(int $limit = 100): array {
        $lim = max(10, min(300, $limit));
        return $this->pdo->query("
            SELECT * FROM platform_audit_logs
            ORDER BY created_at DESC
            LIMIT {$lim}
        ")->fetchAll(PDO::FETCH_ASSOC);
    }

    public function listBanners(): array {
        $rows = $this->pdo->query("SELECT * FROM platform_banners ORDER BY is_active DESC, created_at DESC")->fetchAll(PDO::FETCH_ASSOC);
        foreach ($rows as &$r) {
            $r['is_active'] = (int)$r['is_active'] === 1;
        }
        unset($r);
        return $rows;
    }

    public function saveBanner(array $admin, array $body): array {
        $id = trim((string)($body['id'] ?? '')) ?: PermissionGuard::uuidv4();
        $title = trim((string)($body['title'] ?? ''));
        $message = trim((string)($body['message'] ?? ''));
        $severity = in_array($body['severity'] ?? 'info', ['info', 'warning', 'critical', 'release'], true)
            ? (string)$body['severity']
            : 'info';
        $targetPlan = trim((string)($body['target_plan'] ?? '')) ?: null;
        $targetRegion = trim((string)($body['target_region'] ?? '')) ?: null;
        $isActive = array_key_exists('is_active', $body) ? ($body['is_active'] ? 1 : 0) : 1;

        if ($title === '' || $message === '') {
            throw new RuntimeException('Banner title and message are required.');
        }

        $stmt = $this->pdo->prepare("
            INSERT INTO platform_banners
            (id, title, message, severity, target_plan, target_region, is_active, created_by, updated_at)
            VALUES (:id, :title, :msg, :sev, :tplan, :treg, :act, :by, :now)
            ON DUPLICATE KEY UPDATE
                title = VALUES(title),
                message = VALUES(message),
                severity = VALUES(severity),
                target_plan = VALUES(target_plan),
                target_region = VALUES(target_region),
                is_active = VALUES(is_active),
                updated_at = VALUES(updated_at)
        ");
        $stmt->execute([
            ':id'    => $id,
            ':title' => substr($title, 0, 160),
            ':msg'   => $message,
            ':sev'   => $severity,
            ':tplan' => $targetPlan,
            ':treg'  => $targetRegion,
            ':act'   => $isActive,
            ':by'    => (string)$admin['email'],
            ':now'   => (int)round(microtime(true) * 1000),
        ]);

        $this->logAudit($admin, 'banner_saved', 'banner', $id, "Published broadcast banner: {$title}", ['severity' => $severity, 'target_plan' => $targetPlan]);
        return ['id' => $id, 'title' => $title];
    }

    public function deleteBanner(array $admin, string $id): void {
        $this->pdo->prepare("DELETE FROM platform_banners WHERE id = :id")->execute([':id' => $id]);
        $this->logAudit($admin, 'banner_deleted', 'banner', $id, 'Removed broadcast banner');
    }

    /**
     * Fetch active platform banners matching a tenant's plan and curriculum region (for /api/v1/bootstrap).
     */
    public static function getActiveBannersForTenant(PDO $pdo, string $planSlug, string $region = ''): array {
        try {
            Phase8Migrator::ensure($pdo);
            $stmt = $pdo->prepare("
                SELECT id, title, message, severity, target_plan, target_region, updated_at
                FROM platform_banners
                WHERE is_active = 1
                  AND (target_plan IS NULL OR target_plan = '' OR target_plan = :plan)
                  AND (target_region IS NULL OR target_region = '' OR LOWER(target_region) = LOWER(:reg))
                ORDER BY FIELD(severity, 'critical', 'warning', 'release', 'info'), updated_at DESC
                LIMIT 5
            ");
            $stmt->execute([':plan' => $planSlug, ':reg' => $region]);
            return $stmt->fetchAll(PDO::FETCH_ASSOC);
        } catch (Throwable) {
            return [];
        }
    }

    // ========================================================================
    // 14. N8N-STYLE WORKFLOW APP STUDIO MANAGEMENT & EXECUTION
    // ========================================================================
    public function listWorkflowApps(): array {
        Phase14Migrator::ensure($this->pdo);

        $stmt = $this->pdo->query("
            SELECT a.id, a.name, a.slug, a.description, a.category, a.icon, a.color,
                   a.status, a.nodes_json, a.edges_json, a.settings_json,
                   a.created_by, a.created_at, a.updated_at,
                   (SELECT COUNT(*) FROM platform_workflow_runs r WHERE r.app_id = a.id) as total_runs,
                   (SELECT r.status FROM platform_workflow_runs r WHERE r.app_id = a.id ORDER BY r.started_at DESC LIMIT 1) as last_run_status,
                   (SELECT r.started_at FROM platform_workflow_runs r WHERE r.app_id = a.id ORDER BY r.started_at DESC LIMIT 1) as last_run_at
            FROM platform_workflow_apps a
            ORDER BY a.updated_at DESC
        ");
        $rawApps = $stmt->fetchAll(PDO::FETCH_ASSOC);
        $apps = array_map(fn(array $a) => $this->hydratePlatformWorkflowRow($a), $rawApps);

        $totalRunsCount = (int)$this->pdo->query("SELECT COUNT(*) FROM platform_workflow_runs")->fetchColumn();
        $successfulRuns = (int)$this->pdo->query("SELECT COUNT(*) FROM platform_workflow_runs WHERE status IN ('success', 'dry_run')")->fetchColumn();

        $kpis = [
            'total_apps' => count($apps),
            'active_apps' => count(array_filter($apps, fn($a) => $a['status'] === 'active')),
            'draft_apps' => count(array_filter($apps, fn($a) => $a['status'] !== 'active')),
            'total_runs' => $totalRunsCount,
            'success_rate' => $totalRunsCount > 0 ? (int)round(($successfulRuns / $totalRunsCount) * 100) : 100
        ];

        $moduleIntegrations = $this->listModuleIntegrations()['integrations'] ?? [];

        return [
            'apps' => $apps,
            'workflows' => $apps,
            'kpis' => $kpis,
            'module_integrations' => $moduleIntegrations,
        ];
    }

    private function hydratePlatformWorkflowRow(array $a): array {
        $nodes = is_array($a['nodes_json'] ?? null)
            ? $a['nodes_json']
            : (json_decode((string)($a['nodes_json'] ?? '[]'), true) ?: []);
        $edges = is_array($a['edges_json'] ?? null)
            ? $a['edges_json']
            : (json_decode((string)($a['edges_json'] ?? '[]'), true) ?: []);
        $settings = is_array($a['settings_json'] ?? null)
            ? $a['settings_json']
            : (json_decode((string)($a['settings_json'] ?? '{}'), true) ?: []);

        $a['icon'] = !empty($a['icon']) ? $a['icon'] : 'workflow';
        $a['color'] = !empty($a['color']) ? $a['color'] : '#ff6d5a';
        $a['nodes'] = $nodes;
        $a['edges'] = $edges;
        $a['settings'] = $settings;
        $a['node_count'] = count($nodes);
        $a['edge_count'] = count($edges);
        $a['total_runs'] = (int)($a['total_runs'] ?? 0);
        $a['last_run_at'] = !empty($a['last_run_at']) ? (int)$a['last_run_at'] : null;
        $a['created_at'] = (int)($a['created_at'] ?? 0);
        $a['updated_at'] = (int)($a['updated_at'] ?? 0);
        $a['definition'] = [
            'nodes' => $nodes,
            'edges' => $edges,
            'settings' => $settings,
            'icon' => $a['icon'],
            'color' => $a['color'],
        ];
        return $a;
    }

    public function listModuleIntegrations(): array {
        Phase14Migrator::ensure($this->pdo);
        Phase14Migrator::seedSchoolModuleIntegrations($this->pdo);

        $stmt = $this->pdo->query("
            SELECT m.*,
                   w.status AS workflow_status,
                   (SELECT COUNT(*) FROM platform_workflow_runs r WHERE r.app_id = m.workflow_app_id) AS total_runs
            FROM platform_module_integrations m
            LEFT JOIN platform_workflow_apps w ON w.id = m.workflow_app_id
            ORDER BY m.category ASC, m.name ASC
        ");
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

        $integrations = array_map(function (array $r): array {
            return [
                'module_slug'           => $r['module_slug'],
                'app_id'                => $r['app_id'],
                'name'                  => $r['name'],
                'route'                 => $r['route'],
                'category'              => $r['category'],
                'icon'                  => $r['icon'],
                'color'                 => $r['color'],
                'description'           => $r['description'] ?? '',
                'runtime_mode'          => in_array($r['runtime_mode'] ?? '', ['workflow_integration', 'standalone'], true)
                    ? $r['runtime_mode']
                    : 'workflow_integration',
                'allow_native_fallback' => (int)($r['allow_native_fallback'] ?? 1) === 1,
                'default_resource'      => $r['default_resource'] ?? 'record',
                'default_operation'     => $r['default_operation'] ?? 'sync',
                'trigger_event'         => $r['trigger_event'] ?? 'manual_trigger',
                'resources'             => json_decode((string)($r['resources_json'] ?? '[]'), true) ?: [],
                'operations'            => json_decode((string)($r['operations_json'] ?? '[]'), true) ?: [],
                'config'                => json_decode((string)($r['config_json'] ?? '{}'), true) ?: [],
                'workflow_app_id'       => $r['workflow_app_id'] ?? null,
                'workflow_status'       => $r['workflow_status'] ?? 'active',
                'total_runs'            => (int)($r['total_runs'] ?? 0),
                'updated_by'            => $r['updated_by'] ?? 'system',
                'updated_at'            => (int)($r['updated_at'] ?? 0),
            ];
        }, $rows);

        $integrationCount = count(array_filter($integrations, fn($i) => $i['runtime_mode'] === 'workflow_integration'));
        $standaloneCount = count($integrations) - $integrationCount;

        return [
            'integrations' => $integrations,
            'summary' => [
                'total_modules'        => count($integrations),
                'workflow_integration' => $integrationCount,
                'standalone'           => $standaloneCount,
            ],
        ];
    }

    public function saveModuleIntegration(array $admin, array $payload): array {
        Phase14Migrator::ensure($this->pdo);
        Phase14Migrator::seedSchoolModuleIntegrations($this->pdo);

        $slug = trim((string)($payload['module_slug'] ?? ''));
        if ($slug === '') {
            throw new RuntimeException('module_slug is required.', 422);
        }

        $chk = $this->pdo->prepare("SELECT * FROM platform_module_integrations WHERE module_slug = :slug LIMIT 1");
        $chk->execute([':slug' => $slug]);
        $existing = $chk->fetch(PDO::FETCH_ASSOC);
        if (!$existing) {
            throw new RuntimeException("Module integration not found: {$slug}", 404);
        }

        $runtimeMode = in_array($payload['runtime_mode'] ?? '', ['workflow_integration', 'standalone'], true)
            ? (string)$payload['runtime_mode']
            : (string)$existing['runtime_mode'];

        $allowFallback = array_key_exists('allow_native_fallback', $payload)
            ? (!empty($payload['allow_native_fallback']) ? 1 : 0)
            : (int)$existing['allow_native_fallback'];

        $resource = trim((string)($payload['default_resource'] ?? $existing['default_resource']));
        $operation = trim((string)($payload['default_operation'] ?? $existing['default_operation']));
        $triggerEvent = trim((string)($payload['trigger_event'] ?? $existing['trigger_event']));

        $prevCfg = json_decode((string)($existing['config_json'] ?? '{}'), true) ?: [];
        $incomingCfg = is_array($payload['config'] ?? null) ? $payload['config'] : [];
        $mergedCfg = array_merge($prevCfg, $incomingCfg, [
            'module_slug'           => $slug,
            'resource'              => $resource,
            'operation'             => $operation,
            'trigger_event'         => $triggerEvent,
            'runtime_mode'          => $runtimeMode,
            'allow_native_fallback' => $allowFallback === 1,
        ]);

        $now = (int)(microtime(true) * 1000);
        $upd = $this->pdo->prepare("
            UPDATE platform_module_integrations
            SET runtime_mode = :rm,
                allow_native_fallback = :fb,
                default_resource = :res,
                default_operation = :op,
                trigger_event = :trig,
                config_json = :cfg,
                updated_by = :uby,
                updated_at = :now
            WHERE module_slug = :slug
        ");
        $upd->execute([
            ':rm'   => $runtimeMode,
            ':fb'   => $allowFallback,
            ':res'  => $resource,
            ':op'   => $operation,
            ':trig' => $triggerEvent,
            ':cfg'  => json_encode($mergedCfg, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
            ':uby'  => $admin['email'] ?? 'superadmin',
            ':now'  => $now,
            ':slug' => $slug,
        ]);

        // Sync marketplace_modules if present
        try {
            $this->pdo->prepare("
                UPDATE marketplace_modules
                SET runtime_mode = :rm, workflow_integration_config = :cfg
                WHERE slug = :slug
            ")->execute([
                ':rm'   => $runtimeMode,
                ':cfg'  => json_encode($mergedCfg, JSON_UNESCAPED_SLASHES),
                ':slug' => $slug,
            ]);
        } catch (Throwable) {}

        // Also update the module node & trigger inside the linked platform_workflow_apps record
        $wfId = (string)($existing['workflow_app_id'] ?? '');
        if ($wfId !== '') {
            $wf = $this->getWorkflowApp($wfId);
            if ($wf) {
                $nodes = json_decode((string)($wf['nodes_json'] ?? '[]'), true) ?: [];
                foreach ($nodes as &$n) {
                    if (($n['id'] ?? '') === 'node_trigger') {
                        $n['type'] = $triggerEvent;
                        $n['label'] = ucwords(str_replace('_', ' ', $triggerEvent));
                    }
                    if (($n['id'] ?? '') === 'node_module' || str_starts_with((string)($n['type'] ?? ''), 'module_')) {
                        $n['config'] = array_merge(is_array($n['config'] ?? null) ? $n['config'] : [], $mergedCfg);
                    }
                }
                unset($n);
                $settings = json_decode((string)($wf['settings_json'] ?? '{}'), true) ?: [];
                $settings['runtime_mode'] = $runtimeMode;
                $settings['allow_native_fallback'] = $allowFallback === 1;

                $this->pdo->prepare("
                    UPDATE platform_workflow_apps
                    SET nodes_json = :nodes, settings_json = :settings, updated_at = :now
                    WHERE id = :id
                ")->execute([
                    ':nodes'    => json_encode($nodes, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
                    ':settings' => json_encode($settings, JSON_UNESCAPED_SLASHES),
                    ':now'      => $now,
                    ':id'       => $wfId,
                ]);
            }
        }

        $this->logAudit(
            $admin,
            'module_integration_configured',
            'module_integration',
            $slug,
            "Configured {$existing['name']} ({$slug}): mode={$runtimeMode}, {$resource}.{$operation}"
        );

        $all = $this->listModuleIntegrations()['integrations'];
        foreach ($all as $item) {
            if ($item['module_slug'] === $slug) {
                return $item;
            }
        }
        return [];
    }

    public function bulkSetModuleIntegrationsMode(array $admin, string $mode, bool $allowFallback = true): array {
        Phase14Migrator::ensure($this->pdo);
        Phase14Migrator::seedSchoolModuleIntegrations($this->pdo);

        $cleanMode = $mode === 'standalone' ? 'standalone' : 'workflow_integration';
        $fb = $allowFallback ? 1 : 0;
        $now = (int)(microtime(true) * 1000);

        $this->pdo->prepare("
            UPDATE platform_module_integrations
            SET runtime_mode = :rm, allow_native_fallback = :fb, updated_by = :uby, updated_at = :now
        ")->execute([
            ':rm'  => $cleanMode,
            ':fb'  => $fb,
            ':uby' => $admin['email'] ?? 'superadmin',
            ':now' => $now,
        ]);

        try {
            $this->pdo->prepare("UPDATE marketplace_modules SET runtime_mode = :rm")->execute([':rm' => $cleanMode]);
        } catch (Throwable) {}

        $this->logAudit(
            $admin,
            'module_integrations_bulk_mode',
            'module_integration',
            'all',
            "Bulk switched all 20 school modules to runtime_mode={$cleanMode}"
        );

        return $this->listModuleIntegrations();
    }

    public function getWorkflowApp(string $id): ?array {
        Phase14Migrator::ensure($this->pdo);

        $stmt = $this->pdo->prepare("SELECT * FROM platform_workflow_apps WHERE id = :id OR slug = :slug LIMIT 1");
        $stmt->execute([':id' => $id, ':slug' => $id]);
        $app = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$app) {
            return null;
        }

        $runsStmt = $this->pdo->prepare("
            SELECT id, trigger_type, trigger_type AS trigger_event, status, started_at, finished_at, duration_ms, error_message, triggered_by
            FROM platform_workflow_runs
            WHERE app_id = :aid
            ORDER BY started_at DESC
            LIMIT 15
        ");
        $runsStmt->execute([':aid' => $app['id']]);
        $app['recent_runs'] = $runsStmt->fetchAll(PDO::FETCH_ASSOC);

        return $this->hydratePlatformWorkflowRow($app);
    }

    public function saveWorkflowApp(array $admin, array $payload): array {
        Phase14Migrator::ensure($this->pdo);
        $payload = $payload['workflow'] ?? $payload['app'] ?? $payload;

        $name = trim((string)($payload['name'] ?? 'Untitled Workflow'));
        if ($name === '') {
            throw new RuntimeException('Workflow name cannot be empty.', 422);
        }

        $id = trim((string)($payload['id'] ?? ''));
        $slug = trim((string)($payload['slug'] ?? ''));
        if ($slug === '') {
            $slug = strtolower(preg_replace('/[^a-zA-Z0-9]+/', '-', $name));
            $slug = trim($slug, '-');
        }

        $category = trim((string)($payload['category'] ?? 'automation'));
        $icon = trim((string)($payload['icon'] ?? 'workflow'));
        $color = trim((string)($payload['color'] ?? '#ff6d5a'));
        $status = in_array($payload['status'] ?? '', ['active', 'draft', 'paused']) ? $payload['status'] : 'draft';
        $description = trim((string)($payload['description'] ?? ''));

        $rawDef = is_array($payload['definition'] ?? null) ? $payload['definition'] : [];
        $nodes = $payload['nodes'] ?? $payload['nodes_json'] ?? $rawDef['nodes'] ?? [];
        $edges = $payload['edges'] ?? $payload['edges_json'] ?? $rawDef['edges'] ?? [];
        $settings = $payload['settings'] ?? $payload['settings_json'] ?? $rawDef['settings'] ?? [];

        $nodesJson = is_string($nodes) ? $nodes : json_encode($nodes, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
        $edgesJson = is_string($edges) ? $edges : json_encode($edges, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
        $settingsJson = is_string($settings) ? $settings : json_encode($settings, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);

        $now = (int)(microtime(true) * 1000);

        $isUpdate = false;
        if ($id !== '') {
            $chkStmt = $this->pdo->prepare("SELECT COUNT(*) FROM platform_workflow_apps WHERE id = :id");
            $chkStmt->execute([':id' => $id]);
            $isUpdate = (int)$chkStmt->fetchColumn() > 0;
        }

        if (!$isUpdate) {
            if ($id === '') {
                $id = sprintf(
                    '%04x%04x-%04x-%04x-%04x-%04x%04x%04x',
                    mt_rand(0, 0xffff), mt_rand(0, 0xffff),
                    mt_rand(0, 0xffff),
                    mt_rand(0, 0x0fff) | 0x4000,
                    mt_rand(0, 0x3fff) | 0x8000,
                    mt_rand(0, 0xffff), mt_rand(0, 0xffff), mt_rand(0, 0xffff)
                );
            }

            // Ensure unique slug
            $existingStmt = $this->pdo->prepare("SELECT COUNT(*) FROM platform_workflow_apps WHERE slug = :slug");
            $existingStmt->execute([':slug' => $slug]);
            if ((int)$existingStmt->fetchColumn() > 0) {
                $slug .= '-' . substr(bin2hex(random_bytes(2)), 0, 4);
            }

            $stmt = $this->pdo->prepare("
                INSERT INTO platform_workflow_apps (
                    id, name, slug, description, category, icon, color, status,
                    nodes_json, edges_json, settings_json, created_by, created_at, updated_at
                ) VALUES (
                    :id, :name, :slug, :description, :category, :icon, :color, :status,
                    :nodes, :edges, :settings, :creator, :created_at, :updated_at
                )
            ");
            $stmt->execute([
                ':id' => $id,
                ':name' => $name,
                ':slug' => $slug,
                ':description' => $description,
                ':category' => $category,
                ':icon' => $icon,
                ':color' => $color,
                ':status' => $status,
                ':nodes' => $nodesJson,
                ':edges' => $edgesJson,
                ':settings' => $settingsJson,
                ':creator' => $admin['email'] ?? 'superadmin',
                ':created_at' => $now,
                ':updated_at' => $now
            ]);

            $this->logAudit($admin, 'workflow_app_created', 'workflow_app', $id, "Created app: {$name} ({$slug})");
        } else {
            // Ensure slug uniqueness against other apps on update
            $slugCheck = $this->pdo->prepare("SELECT COUNT(*) FROM platform_workflow_apps WHERE slug = :slug AND id <> :id");
            $slugCheck->execute([':slug' => $slug, ':id' => $id]);
            if ((int)$slugCheck->fetchColumn() > 0) {
                $slug .= '-' . substr(bin2hex(random_bytes(2)), 0, 4);
            }

            $stmt = $this->pdo->prepare("
                UPDATE platform_workflow_apps
                SET name = :name,
                    slug = :slug,
                    description = :description,
                    category = :category,
                    icon = :icon,
                    color = :color,
                    status = :status,
                    nodes_json = :nodes,
                    edges_json = :edges,
                    settings_json = :settings,
                    updated_at = :now
                WHERE id = :id
            ");
            $stmt->execute([
                ':id' => $id,
                ':name' => $name,
                ':slug' => $slug,
                ':description' => $description,
                ':category' => $category,
                ':icon' => $icon,
                ':color' => $color,
                ':status' => $status,
                ':nodes' => $nodesJson,
                ':edges' => $edgesJson,
                ':settings' => $settingsJson,
                ':now' => $now
            ]);

            $this->logAudit($admin, 'workflow_app_updated', 'workflow_app', $id, "Updated app: {$name} ({$slug})");
        }

        return $this->getWorkflowApp($id);
    }

    public function deleteWorkflowApp(array $admin, string $id): void {
        Phase14Migrator::ensure($this->pdo);

        $app = $this->getWorkflowApp($id);
        if (!$app) {
            return;
        }

        $this->pdo->prepare("DELETE FROM platform_workflow_runs WHERE app_id = :id")->execute([':id' => $id]);
        $this->pdo->prepare("DELETE FROM platform_workflow_apps WHERE id = :id")->execute([':id' => $id]);

        $this->logAudit($admin, 'workflow_app_deleted', 'workflow_app', $id, "Deleted app: " . ($app['name'] ?? $id));
    }

    public function duplicateWorkflowApp(array $admin, string $id): array {
        Phase14Migrator::ensure($this->pdo);

        $app = $this->getWorkflowApp($id);
        if (!$app) {
            throw new RuntimeException("Workflow app not found.", 404);
        }

        $clone = $app;
        $clone['id'] = '';
        $clone['name'] = $app['name'] . ' (Copy)';
        $clone['slug'] = $app['slug'] . '-copy-' . substr(bin2hex(random_bytes(2)), 0, 4);
        $clone['status'] = 'draft';

        return $this->saveWorkflowApp($admin, $clone);
    }

    public function executeWorkflowApp(
        array $admin,
        string $id,
        array $payload = [],
        string $triggerType = 'manual',
        ?array $inlineWorkflow = null
    ): array {
        Phase14Migrator::ensure($this->pdo);

        $app = ($id !== '') ? $this->getWorkflowApp($id) : null;
        if (is_array($inlineWorkflow) && !empty($inlineWorkflow['nodes'])) {
            $app = array_merge($app ?? ['id' => $id, 'name' => 'Inline Workflow'], [
                'id' => $id !== '' ? $id : (string)($inlineWorkflow['id'] ?? ''),
                'name' => (string)($inlineWorkflow['name'] ?? ($app['name'] ?? 'Inline Workflow')),
                'nodes' => $inlineWorkflow['nodes'],
                'edges' => $inlineWorkflow['edges'] ?? ($app['edges'] ?? []),
                'settings' => $inlineWorkflow['settings'] ?? ($app['settings'] ?? []),
            ]);
        }
        if (!$app) {
            throw new RuntimeException("Workflow app not found: {$id}", 404);
        }

        $engine = new WorkflowExecutionEngine($this->pdo, $this->masterKey);
        $result = $engine->execute($app, $payload, $triggerType, $admin['email'] ?? 'superadmin');

        $this->logAudit(
            $admin,
            'workflow_app_executed',
            'workflow_app',
            (string)($app['id'] ?: 'inline'),
            "Executed {$app['name']} via {$triggerType} (Status: {$result['status']}, {$result['duration_ms']}ms)"
        );

        return $result;
    }

    public function listWorkflowRuns(string $appId, int $limit = 30): array {
        Phase14Migrator::ensure($this->pdo);

        $stmt = $this->pdo->prepare("
            SELECT id, app_id, app_id AS workflow_id, trigger_type, trigger_type AS trigger_event,
                   status, started_at, finished_at, duration_ms, error_message, triggered_by
            FROM platform_workflow_runs
            WHERE app_id = :aid
            ORDER BY started_at DESC
            LIMIT :lim
        ");
        $stmt->bindValue(':aid', $appId, PDO::PARAM_STR);
        $stmt->bindValue(':lim', $limit, PDO::PARAM_INT);
        $stmt->execute();

        return $stmt->fetchAll(PDO::FETCH_ASSOC);
    }

    public function getWorkflowRunDetail(string $runId): ?array {
        Phase14Migrator::ensure($this->pdo);

        $stmt = $this->pdo->prepare("
            SELECT r.*, a.name as app_name, a.icon as app_icon, a.color as app_color
            FROM platform_workflow_runs r
            JOIN platform_workflow_apps a ON a.id = r.app_id
            WHERE r.id = :rid
            LIMIT 1
        ");
        $stmt->execute([':rid' => $runId]);
        $run = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$run) {
            return null;
        }

        $run['initial_payload'] = json_decode($run['initial_payload_json'] ?? '[]', true);
        $run['node_results'] = json_decode($run['node_results_json'] ?? '[]', true);

        return $run;
    }
}
