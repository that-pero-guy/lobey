<?php
declare(strict_types=1);

namespace Lobey\Core;

use Lobey\Database\Phase5Migrator;
use Lobey\Database\Phase8Migrator;
use PDO;
use Throwable;

/**
 * Lobey OS - Subscription Plan Entitlement & Automatic App Revocation Guard.
 *
 * Single source of truth for:
 *  - Detecting expired paid plans / comp trials (tenants.plan_expires_at <= NOW())
 *  - Falling back expired tenants to baseline (starter/free) module entitlements
 *  - Automatically revoking (disabling & marking revoked_reason = 'plan_expired')
 *    any installed non-core apps that are no longer eligible
 *  - Verifying active module entitlement on API & offline sync endpoints
 */
class PlanEntitlementGuard {
    private static bool $schemaChecked = false;
    private const DEFAULT_STARTER_MODULES = ['core_directory', 'core_academics', 'custom_smtp_mailer'];

    public static function ensureSchema(PDO $pdo): void {
        if (self::$schemaChecked) {
            return;
        }
        self::$schemaChecked = true;

        try {
            $cols = $pdo->query("SHOW COLUMNS FROM tenant_modules")->fetchAll(PDO::FETCH_COLUMN) ?: [];
            if (!in_array('revoked_reason', $cols, true)) {
                $pdo->exec("ALTER TABLE tenant_modules ADD COLUMN revoked_reason VARCHAR(64) DEFAULT NULL AFTER is_enabled");
            }
            if (!in_array('revoked_at', $cols, true)) {
                $pdo->exec("ALTER TABLE tenant_modules ADD COLUMN revoked_at TIMESTAMP NULL DEFAULT NULL AFTER revoked_reason");
            }
        } catch (Throwable) {
            // Safe ignore if DB user lacks ALTER privileges or table does not exist yet
        }
    }

    /**
     * Evaluate a tenant's subscription plan, enforce expiry fallback, and revoke ineligible apps.
     */
    public static function evaluateAndEnforce(PDO $pdo, string $tenantId): array {
        Phase5Migrator::ensure($pdo);
        Phase8Migrator::ensure($pdo);
        self::ensureSchema($pdo);

        // 1. Load tenant's subscribed plan and expiration timestamp
        $stmt = $pdo->prepare("
            SELECT t.id, t.plan_slug, t.billing_cycle, t.plan_expires_at, t.plan_updated_at,
                   p.name AS plan_name, p.tagline AS plan_tagline,
                   p.price_termly AS plan_price_termly, p.currency AS plan_currency,
                   p.max_students AS plan_max_students,
                   p.allowed_modules_json AS plan_allowed_modules_json,
                   p.highlights_json AS plan_highlights_json
            FROM tenants t
            LEFT JOIN subscription_plans p ON t.plan_slug = p.slug
            WHERE t.id = :tid
            LIMIT 1
        ");
        $stmt->execute([':tid' => $tenantId]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$row) {
            return [
                'subscribed_plan_slug'       => 'starter',
                'subscribed_plan_name'       => 'Starter',
                'effective_plan_slug'        => 'starter',
                'effective_plan_name'        => 'Starter',
                'plan_expires_at'            => null,
                'is_expired'                 => false,
                'plan_status'                => 'active',
                'days_remaining'             => null,
                'allowed_modules'            => self::DEFAULT_STARTER_MODULES,
                'subscribed_allowed_modules' => self::DEFAULT_STARTER_MODULES,
                'newly_revoked_modules'      => [],
                'revoked_modules'            => [],
            ];
        }

        $subscribedSlug = (string)($row['plan_slug'] ?? 'starter');
        $subscribedName = (string)($row['plan_name'] ?? ucfirst($subscribedSlug));
        $hierSubscribed = self::resolveHierarchicalModulesForPlan($pdo, $subscribedSlug);
        $subscribedAllowed = $hierSubscribed['allowed_modules'];
        if (empty($subscribedAllowed)) {
            $fallbackJson = json_decode((string)($row['plan_allowed_modules_json'] ?? '[]'), true);
            $subscribedAllowed = (is_array($fallbackJson) && !empty($fallbackJson))
                ? $fallbackJson
                : self::DEFAULT_STARTER_MODULES;
        }

        $expiresAt = !empty($row['plan_expires_at']) ? (string)$row['plan_expires_at'] : null;
        $expiresTs = $expiresAt !== null ? strtotime($expiresAt) : false;
        $nowTs = time();

        $isExpired = ($expiresTs !== false && $expiresTs <= $nowTs);
        $daysRemaining = null;
        if ($expiresTs !== false) {
            $daysRemaining = $isExpired ? 0 : (int)ceil(($expiresTs - $nowTs) / 86400);
        }

        $planStatus = 'active';
        if ($isExpired) {
            $planStatus = 'expired';
        } elseif ($daysRemaining !== null && $daysRemaining <= 7) {
            $planStatus = 'expiring_soon';
        }

        // 2. Determine baseline fallback plan when expired
        $fallbackPlan = self::getBaselinePlan($pdo);
        $effectiveSlug = $isExpired ? $fallbackPlan['slug'] : $subscribedSlug;
        $effectiveName = $isExpired ? $fallbackPlan['name'] : $subscribedName;
        $effectiveAllowed = $isExpired ? $fallbackPlan['allowed_modules'] : $subscribedAllowed;

        // 3. Automatically revoke any enabled non-core modules not eligible under effective plan
        $newlyRevoked = [];
        $enabledStmt = $pdo->prepare("
            SELECT tm.module_slug, m.name, m.is_core_mandatory
            FROM tenant_modules tm
            JOIN marketplace_modules m ON tm.module_slug = m.slug
            WHERE tm.tenant_id = :tid AND tm.is_enabled = 1
        ");
        $enabledStmt->execute([':tid' => $tenantId]);
        $enabledMods = $enabledStmt->fetchAll(PDO::FETCH_ASSOC);

        $nowMs = (int)round(microtime(true) * 1000);
        $revokeReason = $isExpired ? 'plan_expired' : 'plan_ineligible';

        foreach ($enabledMods as $mod) {
            $slug = (string)$mod['module_slug'];
            $isCore = (int)$mod['is_core_mandatory'] === 1;
            if ($isCore) {
                continue;
            }
            if (!in_array($slug, $effectiveAllowed, true)) {
                try {
                    $upd = $pdo->prepare("
                        UPDATE tenant_modules
                        SET is_enabled = 0,
                            revoked_reason = :reason,
                            revoked_at = NOW(),
                            updated_at = :now
                        WHERE tenant_id = :tid AND module_slug = :slug
                    ");
                    $upd->execute([
                        ':reason' => $revokeReason,
                        ':now'    => $nowMs,
                        ':tid'    => $tenantId,
                        ':slug'   => $slug,
                    ]);
                } catch (Throwable) {
                    // Fallback if revoked_reason column could not be added
                    $pdo->prepare("
                        UPDATE tenant_modules
                        SET is_enabled = 0, updated_at = :now
                        WHERE tenant_id = :tid AND module_slug = :slug
                    ")->execute([
                        ':now'  => $nowMs,
                        ':tid'  => $tenantId,
                        ':slug' => $slug,
                    ]);
                }
                $newlyRevoked[] = $slug;
            }
        }

        // 4. Collect all modules currently revoked for this tenant
        $revokedModules = self::listRevokedModules($pdo, $tenantId);

        return [
            'subscribed_plan_slug'       => $subscribedSlug,
            'subscribed_plan_name'       => $subscribedName,
            'effective_plan_slug'        => $effectiveSlug,
            'effective_plan_name'        => $effectiveName,
            'plan_expires_at'            => $expiresAt,
            'is_expired'                 => $isExpired,
            'plan_status'                => $planStatus,
            'days_remaining'             => $daysRemaining,
            'allowed_modules'            => array_values(array_unique($effectiveAllowed)),
            'subscribed_allowed_modules' => array_values(array_unique($subscribedAllowed)),
            'newly_revoked_modules'      => $newlyRevoked,
            'revoked_modules'            => $revokedModules,
        ];
    }

    /**
     * Check whether a specific module is currently installed AND eligible for this tenant.
     * Enforces plan expiration before checking.
     */
    public static function checkModuleAccess(PDO $pdo, string $tenantId, string $moduleSlug): array {
        $entitlement = self::evaluateAndEnforce($pdo, $tenantId);

        $stmt = $pdo->prepare("
            SELECT m.slug, m.name, m.is_core_mandatory,
                   tm.id AS installation_id, tm.is_enabled, tm.revoked_reason
            FROM marketplace_modules m
            LEFT JOIN tenant_modules tm ON tm.module_slug = m.slug AND tm.tenant_id = :tid
            WHERE m.slug = :slug
            LIMIT 1
        ");
        try {
            $stmt->execute([':tid' => $tenantId, ':slug' => $moduleSlug]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);
        } catch (Throwable) {
            $fallback = $pdo->prepare("
                SELECT m.slug, m.name, m.is_core_mandatory,
                       tm.id AS installation_id, tm.is_enabled
                FROM marketplace_modules m
                LEFT JOIN tenant_modules tm ON tm.module_slug = m.slug AND tm.tenant_id = :tid
                WHERE m.slug = :slug
                LIMIT 1
            ");
            $fallback->execute([':tid' => $tenantId, ':slug' => $moduleSlug]);
            $row = $fallback->fetch(PDO::FETCH_ASSOC);
        }

        if (!$row) {
            return [
                'allowed'     => false,
                'code'        => 'MODULE_NOT_FOUND',
                'reason'      => "App '{$moduleSlug}' does not exist in the marketplace registry.",
                'entitlement' => $entitlement,
            ];
        }

        if ((int)$row['is_core_mandatory'] === 1) {
            return ['allowed' => true, 'code' => 'CORE', 'reason' => null, 'entitlement' => $entitlement];
        }

        $isAllowedByPlan = in_array($moduleSlug, $entitlement['allowed_modules'], true);
        $isEnabled = $row['installation_id'] !== null && (int)$row['is_enabled'] === 1;

        if (!$isAllowedByPlan) {
            $msg = $entitlement['is_expired']
                ? "Access to {$row['name']} was revoked because your {$entitlement['subscribed_plan_name']} plan expired. Renew your plan to restore access."
                : "{$row['name']} is not included in your current {$entitlement['effective_plan_name']} plan.";
            return [
                'allowed'     => false,
                'code'        => $entitlement['is_expired'] ? 'PLAN_EXPIRED_REVOKED' : 'PLAN_INELIGIBLE',
                'reason'      => $msg,
                'entitlement' => $entitlement,
            ];
        }

        if (!$isEnabled) {
            return [
                'allowed'     => false,
                'code'        => 'MODULE_UNINSTALLED',
                'reason'      => "{$row['name']} is currently uninstalled. Install it from the App Store to continue.",
                'entitlement' => $entitlement,
            ];
        }

        return ['allowed' => true, 'code' => 'ACTIVE', 'reason' => null, 'entitlement' => $entitlement];
    }

    /**
     * Return all subscription tiers ordered hierarchically (lowest rank -> highest rank).
     * Each tier inherits all modules from lower tiers plus modules whose min_plan_slug is this tier.
     */
    public static function getPlanHierarchy(PDO $pdo): array {
        try {
            $rows = $pdo->query("
                SELECT slug, name, sort_order, price_termly
                FROM subscription_plans
                ORDER BY sort_order ASC, price_termly ASC, slug ASC
            ")->fetchAll(PDO::FETCH_ASSOC) ?: [];
        } catch (Throwable) {
            $rows = [
                ['slug' => 'starter',    'name' => 'Starter',    'sort_order' => 1, 'price_termly' => 0],
                ['slug' => 'growth',     'name' => 'Growth',     'sort_order' => 2, 'price_termly' => 75000],
                ['slug' => 'enterprise', 'name' => 'Enterprise', 'sort_order' => 3, 'price_termly' => 180000],
            ];
        }

        $hierarchy = [];
        $rank = 1;
        foreach ($rows as $r) {
            $slug = strtolower(trim((string)($r['slug'] ?? 'starter')));
            $hierarchy[$slug] = [
                'slug'         => $slug,
                'name'         => (string)($r['name'] ?? ucfirst($slug)),
                'rank'         => $rank++,
                'sort_order'   => (int)($r['sort_order'] ?? $rank),
                'price_termly' => (float)($r['price_termly'] ?? 0),
            ];
        }
        return $hierarchy;
    }

    /**
     * Compute hierarchical module entitlements for a given plan slug based on
     * each module's Minimum Tier Required (marketplace_modules.min_plan_slug).
     */
    public static function resolveHierarchicalModulesForPlan(PDO $pdo, string $planSlug): array {
        $hierarchy = self::getPlanHierarchy($pdo);
        $cleanSlug = strtolower(trim($planSlug));
        $targetRank = $hierarchy[$cleanSlug]['rank'] ?? 1;

        try {
            $mods = $pdo->query("
                SELECT slug, is_core_mandatory, min_plan_slug
                FROM marketplace_modules
                ORDER BY is_core_mandatory DESC, name ASC
            ")->fetchAll(PDO::FETCH_ASSOC) ?: [];
        } catch (Throwable) {
            return [
                'tier_rank'              => $targetRank,
                'allowed_modules'        => self::DEFAULT_STARTER_MODULES,
                'inherited_modules'      => [],
                'tier_exclusive_modules' => self::DEFAULT_STARTER_MODULES,
            ];
        }

        $allowed = [];
        $inherited = [];
        $exclusive = [];

        foreach ($mods as $m) {
            $slug = (string)$m['slug'];
            $isCore = (int)($m['is_core_mandatory'] ?? 0) === 1;
            $minSlug = strtolower(trim((string)($m['min_plan_slug'] ?? 'starter')));
            $minRank = $isCore ? 1 : ($hierarchy[$minSlug]['rank'] ?? 1);

            if ($isCore || $minRank <= $targetRank) {
                $allowed[] = $slug;
                if ($minRank < $targetRank) {
                    $inherited[] = $slug;
                } else {
                    $exclusive[] = $slug;
                }
            }
        }

        return [
            'tier_rank'              => $targetRank,
            'allowed_modules'        => array_values(array_unique($allowed)),
            'inherited_modules'      => array_values(array_unique($inherited)),
            'tier_exclusive_modules' => array_values(array_unique($exclusive)),
        ];
    }

    /**
     * Bulk zero-N+1 loader for all plans and modules with hierarchical entitlements.
     * Deduplicates rows by slug defensively even if a legacy DB lacks a PK.
     */
    public static function resolveAllPlansAndModules(PDO $pdo, bool $publicOnly = true): array {
        $hierarchy = self::getPlanHierarchy($pdo);

        $rawMods = $pdo->query("
            SELECT slug, name, category, description, is_core_mandatory, min_plan_slug
            FROM marketplace_modules
            ORDER BY is_core_mandatory DESC, name ASC
        ")->fetchAll(PDO::FETCH_ASSOC) ?: [];

        $modulesBySlug = [];
        foreach ($rawMods as $m) {
            $slug = strtolower(trim((string)($m['slug'] ?? '')));
            if ($slug === '' || isset($modulesBySlug[$slug])) {
                continue;
            }
            $minSlug = strtolower(trim((string)($m['min_plan_slug'] ?? 'starter')));
            $m['slug'] = $slug;
            $m['min_plan_slug'] = $minSlug;
            $m['min_plan_name'] = $hierarchy[$minSlug]['name'] ?? ucfirst($minSlug);
            $m['min_plan_rank'] = ((int)($m['is_core_mandatory'] ?? 0) === 1) ? 1 : ($hierarchy[$minSlug]['rank'] ?? 1);
            $modulesBySlug[$slug] = $m;
        }
        $modules = array_values($modulesBySlug);

        $where = $publicOnly ? 'WHERE COALESCE(is_public, 1) = 1' : '';
        $rawPlans = $pdo->query("SELECT * FROM subscription_plans {$where} ORDER BY sort_order ASC, price_termly ASC")
            ->fetchAll(PDO::FETCH_ASSOC) ?: [];

        $plansBySlug = [];
        foreach ($rawPlans as $p) {
            $slug = strtolower(trim((string)($p['slug'] ?? '')));
            if ($slug === '' || isset($plansBySlug[$slug])) {
                continue;
            }
            $targetRank = $hierarchy[$slug]['rank'] ?? 1;
            $allowed = [];
            $inherited = [];
            $exclusive = [];

            foreach ($modules as $m) {
                $isCore = (int)($m['is_core_mandatory'] ?? 0) === 1;
                $minRank = (int)($m['min_plan_rank'] ?? 1);
                if ($isCore || $minRank <= $targetRank) {
                    $allowed[] = $m['slug'];
                    if ($minRank < $targetRank) {
                        $inherited[] = $m['slug'];
                    } else {
                        $exclusive[] = $m['slug'];
                    }
                }
            }

            $plansBySlug[$slug] = [
                'slug'                   => $slug,
                'name'                   => $p['name'],
                'tagline'                => $p['tagline'] ?? '',
                'price_termly'           => (float)($p['price_termly'] ?? 0),
                'annual_discount_pct'    => max(0, min(50, (int)($p['annual_discount_pct'] ?? 10))),
                'currency'               => $p['currency'] ?? 'NGN',
                'max_students'           => $p['max_students'] !== null ? (int)$p['max_students'] : null,
                'tier_rank'              => $targetRank,
                'allowed_modules'        => $allowed,
                'inherited_modules'      => $inherited,
                'tier_exclusive_modules' => $exclusive,
                'highlights'             => json_decode((string)($p['highlights_json'] ?? '[]'), true) ?: [],
                'sort_order'             => (int)($p['sort_order'] ?? 1),
                'is_featured'            => (int)($p['is_featured'] ?? 0) === 1,
                'badge_label'            => $p['badge_label'] ?? null,
            ];
        }

        return [
            'hierarchy' => $hierarchy,
            'modules'   => $modules,
            'plans'     => array_values($plansBySlug),
        ];
    }

    /**
     * Recompute and persist subscription_plans.allowed_modules_json for every tier
     * from the hierarchical min_plan_slug truth so cached JSON stays in sync.
     */
    public static function syncDerivedPlanModules(PDO $pdo): void {
        try {
            $hierarchy = self::getPlanHierarchy($pdo);
            $upd = $pdo->prepare("UPDATE subscription_plans SET allowed_modules_json = :mods WHERE slug = :slug");
            foreach ($hierarchy as $slug => $_meta) {
                $resolved = self::resolveHierarchicalModulesForPlan($pdo, $slug);
                $upd->execute([
                    ':mods' => json_encode($resolved['allowed_modules'], JSON_UNESCAPED_SLASHES),
                    ':slug' => $slug,
                ]);
            }
        } catch (Throwable) {
            // Non-fatal if DB lacks write privileges
        }
    }

    /**
     * Fetch the baseline/free plan used when a paid subscription expires.
     */
    public static function getBaselinePlan(PDO $pdo): array {
        try {
            $stmt = $pdo->query("
                SELECT slug, name, allowed_modules_json
                FROM subscription_plans
                WHERE slug = 'starter' OR price_termly <= 0
                ORDER BY (slug = 'starter') DESC, price_termly ASC, sort_order ASC
                LIMIT 1
            ");
            $row = $stmt ? $stmt->fetch(PDO::FETCH_ASSOC) : false;
            if ($row) {
                $slug = (string)$row['slug'];
                $hier = self::resolveHierarchicalModulesForPlan($pdo, $slug);
                $mods = !empty($hier['allowed_modules'])
                    ? $hier['allowed_modules']
                    : (json_decode((string)($row['allowed_modules_json'] ?? '[]'), true) ?: self::DEFAULT_STARTER_MODULES);
                return [
                    'slug'            => $slug,
                    'name'            => (string)$row['name'],
                    'allowed_modules' => $mods,
                ];
            }
        } catch (Throwable) {
            // Fallback below
        }

        return [
            'slug'            => 'starter',
            'name'            => 'Starter',
            'allowed_modules' => self::DEFAULT_STARTER_MODULES,
        ];
    }

    /**
     * List apps revoked on this tenant due to plan expiration or downgrade.
     */
    public static function listRevokedModules(PDO $pdo, string $tenantId): array {
        try {
            $stmt = $pdo->prepare("
                SELECT tm.module_slug AS slug, m.name, m.min_plan_slug, tm.revoked_reason AS reason, tm.revoked_at
                FROM tenant_modules tm
                JOIN marketplace_modules m ON tm.module_slug = m.slug
                WHERE tm.tenant_id = :tid
                  AND tm.is_enabled = 0
                  AND tm.revoked_reason IS NOT NULL
                  AND tm.revoked_reason != ''
                ORDER BY m.name ASC
            ");
            $stmt->execute([':tid' => $tenantId]);
            return $stmt->fetchAll(PDO::FETCH_ASSOC) ?: [];
        } catch (Throwable) {
            return [];
        }
    }
}
