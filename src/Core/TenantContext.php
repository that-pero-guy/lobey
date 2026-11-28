<?php
declare(strict_types=1);

namespace Lobey\Core;

use Lobey\Database\Phase5Migrator;
use Lobey\Database\Phase8Migrator;
use PDO;
use PDOException;

class TenantContext {
    private PDO $pdo;
    private string $baseDomain;

    public function __construct(PDO $pdo, string $baseDomain) {
        $this->pdo = $pdo;
        $normalized = preg_replace('#^https?://#i', '', strtolower(trim($baseDomain))) ?? '';
        $this->baseDomain = rtrim($normalized, '/');
    }

    public function resolveFromHost(string $httpHost): array {
        $host = strtolower(explode(':', $httpHost)[0]);

        // Allow explicit header or query/cookie override for testing on localhost / 127.0.0.1
        $headerSubdomain = !empty($_SERVER['HTTP_X_TENANT_SUBDOMAIN'])
            ? preg_replace('/[^a-z0-9-]/', '', strtolower(trim((string)$_SERVER['HTTP_X_TENANT_SUBDOMAIN'])))
            : null;

        if (!$headerSubdomain && ($host === 'localhost' || $host === '127.0.0.1')) {
            if (!empty($_GET['school'])) {
                $val = strtolower(trim((string)$_GET['school']));
                $headerSubdomain = $val !== 'none' ? preg_replace('/[^a-z0-9-]/', '', $val) : null;
            } elseif (!empty($_GET['tenant'])) {
                $val = strtolower(trim((string)$_GET['tenant']));
                $headerSubdomain = $val !== 'none' ? preg_replace('/[^a-z0-9-]/', '', $val) : null;
            } elseif (!empty($_COOKIE['lobey_dev_tenant'])) {
                $val = strtolower(trim((string)$_COOKIE['lobey_dev_tenant']));
                $headerSubdomain = $val !== 'none' ? preg_replace('/[^a-z0-9-]/', '', $val) : null;
            }
        }

        // 1. Platform Root or Superadmin Console (also allow bare localhost / 127.0.0.1 on XAMPP)
        if (
            !$headerSubdomain && (
                $host === $this->baseDomain ||
                $host === "www.{$this->baseDomain}" ||
                $host === "admin.{$this->baseDomain}" ||
                $host === 'localhost' ||
                $host === '127.0.0.1'
            )
        ) {
            return ['mode' => 'platform_root', 'tenant' => null];
        }

        // 2. Extract Subdomain (e.g., 'westwood' from 'westwood.lobey.local' or 'westwood.lobey.app')
        $suffix = '.' . $this->baseDomain;
        $subdomain = $headerSubdomain;
        if (!$subdomain && str_ends_with($host, $suffix)) {
            $subdomain = substr($host, 0, -strlen($suffix));
        }

        if (!$subdomain || str_contains($subdomain, '.')) {
            return ['mode' => 'not_found', 'subdomain' => $host];
        }

        // 3. Query Tenant + Active Global Curriculum Preset + Subscribed SaaS Plan
        $sqlWithPlan = "
            SELECT t.*,
                   c.code AS curriculum_code,
                   c.name AS curriculum_name,
                   c.region AS curriculum_region,
                   c.calendar_structure,
                   c.level_hierarchy,
                   c.assessment_schema,
                   c.grading_scale,
                   p.name AS plan_name,
                   p.tagline AS plan_tagline,
                   p.price_termly AS plan_price_termly,
                   p.currency AS plan_currency,
                   p.max_students AS plan_max_students,
                   p.allowed_modules_json AS plan_allowed_modules_json,
                   p.highlights_json AS plan_highlights_json,
                   p.annual_discount_pct AS plan_annual_discount_pct,
                   p.badge_label AS plan_badge_label
            FROM tenants t
            JOIN curriculum_presets c ON t.curriculum_preset_id = c.id
            JOIN subscription_plans p ON t.plan_slug = p.slug
            WHERE t.subdomain = :sub
            LIMIT 1
        ";

        $hasPlanSchema = true;
        try {
            $stmt = $this->pdo->prepare($sqlWithPlan);
            $stmt->execute([':sub' => $subdomain]);
            $tenant = $stmt->fetch(PDO::FETCH_ASSOC);
        } catch (PDOException $e) {
            // Auto-migrate Phase 5 & Phase 8 schema once if subscription_plans or columns are missing
            if (in_array((string)$e->getCode(), ['42S02', '42S22'], true) && (Phase5Migrator::ensure($this->pdo) || Phase8Migrator::ensure($this->pdo))) {
                Phase8Migrator::ensure($this->pdo);
                $stmt = $this->pdo->prepare($sqlWithPlan);
                $stmt->execute([':sub' => $subdomain]);
                $tenant = $stmt->fetch(PDO::FETCH_ASSOC);
            } else {
                // Graceful fallback if DB user lacks DDL privileges
                $hasPlanSchema = false;
                $fallbackSql = "
                    SELECT t.*,
                           c.code AS curriculum_code,
                           c.name AS curriculum_name,
                           c.calendar_structure,
                           c.level_hierarchy,
                           c.assessment_schema,
                           c.grading_scale
                    FROM tenants t
                    JOIN curriculum_presets c ON t.curriculum_preset_id = c.id
                    WHERE t.subdomain = :sub
                    LIMIT 1
                ";
                $stmt = $this->pdo->prepare($fallbackSql);
                $stmt->execute([':sub' => $subdomain]);
                $tenant = $stmt->fetch(PDO::FETCH_ASSOC);
            }
        }

        if (!$tenant) {
            return ['mode' => 'not_found', 'subdomain' => $subdomain];
        }

        // 4. Enforce Superadmin Verification & Suspension Gate
        if ($tenant['verification_status'] !== 'verified') {
            return [
                'mode'              => 'unverified',
                'status'            => $tenant['verification_status'],
                'school_name'       => $tenant['school_name'],
                'subdomain'         => $subdomain,
                'suspension_reason' => $tenant['suspension_reason'] ?? null,
                'rejection_reason'  => $tenant['rejection_reason'] ?? null,
            ];
        }

        // 5. Evaluate Plan Expiry & Enforce Automatic Revocation of Ineligible Apps
        $entitlement = PlanEntitlementGuard::evaluateAndEnforce($this->pdo, (string)$tenant['id']);
        $allowedByPlan = $hasPlanSchema
            ? $entitlement['allowed_modules']
            : ['core_directory', 'core_academics', 'custom_smtp_mailer', 'bursary_ledger', 'paystack_gateway', 'mono_direct_debit'];

        $minPlanCol = $hasPlanSchema ? 'm.min_plan_slug,' : "'starter' AS min_plan_slug,";
        $modStmt = $this->pdo->prepare("
            SELECT tm.module_slug, m.name, m.category, m.is_core_mandatory, {$minPlanCol} tm.public_settings,
                   CASE WHEN tm.encrypted_credentials IS NOT NULL AND tm.encrypted_credentials != '' THEN 1 ELSE 0 END AS has_secrets
            FROM tenant_modules tm
            JOIN marketplace_modules m ON tm.module_slug = m.slug
            WHERE tm.tenant_id = :tid AND tm.is_enabled = 1
            ORDER BY m.is_core_mandatory DESC, m.name ASC
        ");
        $modStmt->execute([':tid' => $tenant['id']]);
        $rawModules = $modStmt->fetchAll(PDO::FETCH_ASSOC);
        $modules = [];
        foreach ($rawModules as $m) {
            $isCore = (int)$m['is_core_mandatory'] === 1;
            if ($hasPlanSchema && !$isCore && !in_array($m['module_slug'], $allowedByPlan, true)) {
                continue;
            }
            $m['public_settings'] = json_decode($m['public_settings'] ?? '{}', true) ?: [];
            $m['has_secrets'] = (int)$m['has_secrets'] === 1;
            $m['is_core_mandatory'] = $isCore;
            $modules[] = $m;
        }
        $tenant['installed_modules'] = $modules;
        $tenant['plan_allowed_modules'] = $allowedByPlan;
        $tenant['plan_entitlement'] = $entitlement;
        $tenant['revoked_modules'] = $entitlement['revoked_modules'];

        return ['mode' => 'tenant_verified', 'tenant' => $tenant];
    }
}
