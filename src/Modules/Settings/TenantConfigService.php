<?php
declare(strict_types=1);

namespace Lobey\Modules\Settings;

use Lobey\Core\PlanEntitlementGuard;
use Lobey\Database\Phase5Migrator;
use Lobey\Database\Phase8Migrator;
use Lobey\Database\TenantDB;
use PDO;
use PDOException;
use RuntimeException;
use Throwable;

class TenantConfigService {
    private TenantDB $tenantDb;

    public function __construct(TenantDB $tenantDb) {
        $this->tenantDb = $tenantDb;
    }

    public function getAllPlans(): array {
        $pdo = $this->tenantDb->getPdo();
        Phase8Migrator::ensure($pdo);
        try {
            $stmt = $pdo->query("SELECT * FROM subscription_plans ORDER BY sort_order ASC, price_termly ASC");
        } catch (PDOException $e) {
            if (in_array((string)$e->getCode(), ['42S02', '42S22'], true) && Phase5Migrator::ensure($pdo)) {
                Phase8Migrator::ensure($pdo);
                $stmt = $pdo->query("SELECT * FROM subscription_plans ORDER BY sort_order ASC, price_termly ASC");
            } else {
                throw $e;
            }
        }
        $plans = $stmt->fetchAll(PDO::FETCH_ASSOC);
        foreach ($plans as &$p) {
            $p['price_termly'] = (float)($p['price_termly'] ?? 0);
            $discount = max(0, min(50, (int)($p['annual_discount_pct'] ?? 10)));
            $p['annual_discount_pct'] = $discount;
            $p['price_annual'] = (float)round($p['price_termly'] * 3 * (1 - ($discount / 100)));
            $p['max_students'] = $p['max_students'] !== null ? (int)$p['max_students'] : null;
            $p['sort_order'] = (int)($p['sort_order'] ?? 1);
            $p['is_featured'] = (int)($p['is_featured'] ?? 0) === 1;
            $p['is_public'] = isset($p['is_public']) ? ((int)$p['is_public'] === 1) : true;
            $p['badge_label'] = $p['badge_label'] ?? null;
            $hier = PlanEntitlementGuard::resolveHierarchicalModulesForPlan($pdo, (string)$p['slug']);
            $p['tier_rank'] = $hier['tier_rank'];
            $p['allowed_modules'] = $hier['allowed_modules'];
            $p['inherited_modules'] = $hier['inherited_modules'];
            $p['tier_exclusive_modules'] = $hier['tier_exclusive_modules'];
            $p['highlights'] = json_decode((string)($p['highlights_json'] ?? '[]'), true) ?: [];
        }
        unset($p);
        return $plans;
    }

    public function getTenantUsageSummary(): array {
        $pdo = $this->tenantDb->getPdo();
        $tid = $this->tenantDb->getTenantId();
        Phase8Migrator::ensure($pdo);
        $entitlement = PlanEntitlementGuard::evaluateAndEnforce($pdo, $tid);

        $stStmt = $pdo->prepare("SELECT COUNT(*) FROM students WHERE tenant_id = :tid AND is_deleted = 0 AND COALESCE(status, 'active') = 'active'");
        $stStmt->execute([':tid' => $tid]);
        $activeStudents = (int)$stStmt->fetchColumn();

        $staffStmt = $pdo->prepare("SELECT COUNT(*) FROM users WHERE tenant_id = :tid AND is_deleted = 0 AND is_active = 1");
        $staffStmt->execute([':tid' => $tid]);
        $activeStaff = (int)$staffStmt->fetchColumn();

        $armStmt = $pdo->prepare("SELECT COUNT(*) FROM class_arms WHERE tenant_id = :tid AND is_deleted = 0");
        $armStmt->execute([':tid' => $tid]);
        $classArms = (int)$armStmt->fetchColumn();

        $modStmt = $pdo->prepare("SELECT module_slug FROM tenant_modules WHERE tenant_id = :tid AND is_enabled = 1");
        $modStmt->execute([':tid' => $tid]);
        $enabledSlugs = $modStmt->fetchAll(PDO::FETCH_COLUMN) ?: [];

        $tStmt = $pdo->prepare("SELECT plan_slug, billing_cycle, plan_updated_at, plan_expires_at FROM tenants WHERE id = :tid LIMIT 1");
        $tStmt->execute([':tid' => $tid]);
        $tRow = $tStmt->fetch(PDO::FETCH_ASSOC) ?: [];

        $rawCycle = (string)($tRow['billing_cycle'] ?? 'termly');
        return [
            'active_students'       => $activeStudents,
            'active_staff'          => $activeStaff,
            'class_arms'            => $classArms,
            'installed_modules'     => count($enabledSlugs),
            'enabled_module_slugs'  => array_values($enabledSlugs),
            'plan_slug'             => (string)($tRow['plan_slug'] ?? 'starter'),
            'effective_plan_slug'   => $entitlement['effective_plan_slug'],
            'effective_plan_name'   => $entitlement['effective_plan_name'],
            'billing_cycle'         => in_array($rawCycle, ['termly', 'annual'], true) ? $rawCycle : 'termly',
            'plan_updated_at'       => $tRow['plan_updated_at'] ?? null,
            'plan_expires_at'       => $tRow['plan_expires_at'] ?? null,
            'is_expired'            => $entitlement['is_expired'],
            'plan_status'           => $entitlement['plan_status'],
            'days_remaining'        => $entitlement['days_remaining'],
            'revoked_modules'       => $entitlement['revoked_modules'],
        ];
    }

    public function upgradePlan(string $newPlanSlug, string $billingCycle = 'termly'): array {
        $pdo = $this->tenantDb->getPdo();
        $tid = $this->tenantDb->getTenantId();
        Phase8Migrator::ensure($pdo);
        PlanEntitlementGuard::ensureSchema($pdo);

        $cleanSlug = strtolower(trim($newPlanSlug));
        $cleanCycle = strtolower(trim($billingCycle)) === 'annual' ? 'annual' : 'termly';

        $planStmt = $pdo->prepare("SELECT * FROM subscription_plans WHERE slug = :slug LIMIT 1");
        $planStmt->execute([':slug' => $cleanSlug]);
        $plan = $planStmt->fetch(PDO::FETCH_ASSOC);

        if (!$plan) {
            throw new RuntimeException('Selected subscription plan does not exist.');
        }

        $targetMaxStudents = $plan['max_students'] !== null ? (int)$plan['max_students'] : null;
        $usage = $this->getTenantUsageSummary();
        if ($targetMaxStudents !== null && $usage['active_students'] > $targetMaxStudents) {
            throw new RuntimeException(
                "Cannot switch to {$plan['name']} (max " . number_format($targetMaxStudents) . " students) while your school has " .
                number_format($usage['active_students']) . " active students."
            );
        }

        $hierTarget = PlanEntitlementGuard::resolveHierarchicalModulesForPlan($pdo, $cleanSlug);
        $targetAllowed = !empty($hierTarget['allowed_modules'])
            ? $hierTarget['allowed_modules']
            : (json_decode((string)($plan['allowed_modules_json'] ?? '[]'), true) ?: []);

        // Fetch previous effective allowed modules to compute unlocked diff
        $prevEntitlement = PlanEntitlementGuard::evaluateAndEnforce($pdo, $tid);
        $prevAllowed = $prevEntitlement['allowed_modules'];
        $unlockedModules = array_values(array_diff($targetAllowed, $prevAllowed));

        // Revoke non-core add-on modules that are no longer entitled under a downgraded tier
        // (credentials & settings remain safely vaulted in tenant_modules if school upgrades later)
        $disabledModules = [];
        $enabledStmt = $pdo->prepare("
            SELECT tm.module_slug, m.is_core_mandatory
            FROM tenant_modules tm
            JOIN marketplace_modules m ON tm.module_slug = m.slug
            WHERE tm.tenant_id = :tid AND tm.is_enabled = 1
        ");
        $enabledStmt->execute([':tid' => $tid]);
        $nowMs = (int)round(microtime(true) * 1000);
        foreach ($enabledStmt->fetchAll(PDO::FETCH_ASSOC) as $mod) {
            $slug = (string)$mod['module_slug'];
            if ((int)$mod['is_core_mandatory'] === 1) {
                continue;
            }
            if (!in_array($slug, $targetAllowed, true)) {
                $disabledModules[] = $slug;
            }
        }
        if (!empty($disabledModules)) {
            // Single batched UPDATE instead of one query per module
            $ph = implode(',', array_fill(0, count($disabledModules), '?'));
            $params = array_merge([$nowMs, $tid], $disabledModules);
            try {
                $pdo->prepare("UPDATE tenant_modules SET is_enabled = 0, revoked_reason = 'plan_downgraded', revoked_at = NOW(), updated_at = ? WHERE tenant_id = ? AND module_slug IN ({$ph})")
                    ->execute($params);
            } catch (Throwable) {
                $pdo->prepare("UPDATE tenant_modules SET is_enabled = 0, updated_at = ? WHERE tenant_id = ? AND module_slug IN ({$ph})")
                    ->execute($params);
            }
        }

        // Auto-restore apps previously revoked by plan expiry/downgrade if now eligible under the new/renewed plan
        // (Manually uninstalled apps were deleted or have revoked_reason IS NULL, so they stay uninstalled)
        $restoredModules = [];
        try {
            $revStmt = $pdo->prepare("
                SELECT module_slug
                FROM tenant_modules
                WHERE tenant_id = :tid AND is_enabled = 0 AND revoked_reason IN ('plan_expired', 'plan_downgraded', 'plan_ineligible')
            ");
            $revStmt->execute([':tid' => $tid]);
            foreach ($revStmt->fetchAll(PDO::FETCH_COLUMN) as $revSlug) {
                $rSlug = (string)$revSlug;
                if (in_array($rSlug, $targetAllowed, true)) {
                    $restoredModules[] = $rSlug;
                }
            }
            if (!empty($restoredModules)) {
                $ph = implode(',', array_fill(0, count($restoredModules), '?'));
                $pdo->prepare("
                    UPDATE tenant_modules
                    SET is_enabled = 1, revoked_reason = NULL, revoked_at = NULL, updated_at = ?
                    WHERE tenant_id = ? AND module_slug IN ({$ph})
                ")->execute(array_merge([$nowMs, $tid], $restoredModules));
            }
        } catch (Throwable) {
            // Non-fatal if revocation columns do not exist
        }

        // Paid plans get a real renewal expiry window (120 days termly / 365 days annual); free plans never expire
        $priceTermly = (float)($plan['price_termly'] ?? 0);
        $expiresAt = $priceTermly > 0
            ? date('Y-m-d H:i:s', time() + (($cleanCycle === 'annual' ? 365 : 120) * 86400))
            : null;

        $upd = $pdo->prepare("
            UPDATE tenants
            SET plan_slug = :slug,
                billing_cycle = :cycle,
                plan_updated_at = NOW(),
                plan_expires_at = :exp,
                updated_at = :now
            WHERE id = :tid
        ");
        $upd->execute([
            ':slug'  => $cleanSlug,
            ':cycle' => $cleanCycle,
            ':exp'   => $expiresAt,
            ':now'   => $nowMs,
            ':tid'   => $tid,
        ]);

        $plan['price_termly'] = $priceTermly;
        $discount = max(0, min(50, (int)($plan['annual_discount_pct'] ?? 10)));
        $plan['annual_discount_pct'] = $discount;
        $plan['price_annual'] = (float)round($plan['price_termly'] * 3 * (1 - ($discount / 100)));
        $plan['max_students'] = $targetMaxStudents;
        $plan['billing_cycle'] = $cleanCycle;
        $plan['plan_expires_at'] = $expiresAt;
        $plan['allowed_modules'] = $targetAllowed;
        $plan['highlights'] = json_decode((string)($plan['highlights_json'] ?? '[]'), true) ?: [];
        $plan['unlocked_modules'] = $unlockedModules;
        $plan['disabled_modules'] = $disabledModules;
        $plan['restored_modules'] = $restoredModules;
        return $plan;
    }

    public function updateInstitutionalSettings(array $payload): void {
        $pdo = $this->tenantDb->getPdo();
        $tid = $this->tenantDb->getTenantId();
        $nowMs = (int)round(microtime(true) * 1000);

        $fields = ['updated_at = :now'];
        $params = [':tid' => $tid, ':now' => $nowMs];

        if (isset($payload['school_name']) && trim((string)$payload['school_name']) !== '') {
            $fields[] = 'school_name = :sname';
            $params[':sname'] = $this->truncateStr((string)$payload['school_name'], 140);
        }

        if (!empty($payload['curriculum_preset_id']) && is_string($payload['curriculum_preset_id'])) {
            $presetId = trim($payload['curriculum_preset_id']);
            $chkStmt = $pdo->prepare("SELECT id FROM curriculum_presets WHERE id = :cid LIMIT 1");
            $chkStmt->execute([':cid' => $presetId]);
            if ($chkStmt->fetchColumn()) {
                $fields[] = 'curriculum_preset_id = :curr_id';
                $params[':curr_id'] = $presetId;
            }
        }

        if (isset($payload['document_branding']) && is_array($payload['document_branding'])) {
            $sanitizedDoc = $this->sanitizeDocumentBranding($payload['document_branding']);
            $fields[] = 'document_branding_json = :doc_brand';
            $params[':doc_brand'] = json_encode($sanitizedDoc, JSON_UNESCAPED_SLASHES);
        }

        if (isset($payload['website_config']) && is_array($payload['website_config'])) {
            $sanitizedWeb = $this->sanitizeWebsiteConfig($payload['website_config']);
            $fields[] = 'website_config_json = :web_cfg';
            $params[':web_cfg'] = json_encode($sanitizedWeb, JSON_UNESCAPED_SLASHES);
        }

        $touchesAcademicConfig =
            array_key_exists('custom_academic_config', $payload) ||
            array_key_exists('sections_config', $payload) ||
            array_key_exists('promotion_matrix', $payload) ||
            array_key_exists('academic_weights', $payload) ||
            array_key_exists('grading_matrix', $payload) ||
            array_key_exists('academic_calendar', $payload) ||
            array_key_exists('general_config', $payload) ||
            array_key_exists('controls_suite', $payload) ||
            array_key_exists('onboarding_status', $payload);

        if ($touchesAcademicConfig) {
            // Preserve any existing keys inside custom_academic_config (weights, grading_scale, calendar, general, sections, promotion_matrix)
            $curStmt = $pdo->prepare("SELECT custom_academic_config FROM tenants WHERE id = :tid LIMIT 1");
            $curStmt->execute([':tid' => $tid]);
            $existingRaw = $curStmt->fetchColumn();
            $merged = is_string($existingRaw) ? (json_decode($existingRaw, true) ?: []) : [];

            if (array_key_exists('custom_academic_config', $payload)) {
                if (is_array($payload['custom_academic_config'])) {
                    $merged = array_merge($merged, $payload['custom_academic_config']);
                } elseif ($payload['custom_academic_config'] === null) {
                    unset($merged['columns'], $merged['total']);
                }
            }

            if (array_key_exists('academic_weights', $payload)) {
                if ($payload['academic_weights'] === null || !empty($payload['academic_weights']['reset'])) {
                    unset($merged['columns'], $merged['total']);
                } elseif (is_array($payload['academic_weights'])) {
                    $rawCols = isset($payload['academic_weights']['columns']) && is_array($payload['academic_weights']['columns'])
                        ? $payload['academic_weights']['columns']
                        : $payload['academic_weights'];
                    $cleanCols = $this->sanitizeAssessmentWeights($rawCols);
                    $merged['columns'] = $cleanCols;
                    $merged['total'] = 100;
                }
            }

            if (array_key_exists('grading_matrix', $payload)) {
                if ($payload['grading_matrix'] === null || !empty($payload['grading_matrix']['reset'])) {
                    unset($merged['grading_scale']);
                } elseif (is_array($payload['grading_matrix'])) {
                    $rawScale = isset($payload['grading_matrix']['bands']) && is_array($payload['grading_matrix']['bands'])
                        ? $payload['grading_matrix']['bands']
                        : $payload['grading_matrix'];
                    $merged['grading_scale'] = $this->sanitizeGradingMatrix($rawScale);
                }
            }

            if (array_key_exists('academic_calendar', $payload) && is_array($payload['academic_calendar'])) {
                $existingCal = is_array($merged['calendar'] ?? null) ? $merged['calendar'] : [];
                $merged['calendar'] = array_merge($existingCal, $this->sanitizeAcademicCalendar($payload['academic_calendar']));
            }

            if (array_key_exists('general_config', $payload) && is_array($payload['general_config'])) {
                $existingGen = is_array($merged['general'] ?? null) ? $merged['general'] : [];
                $merged['general'] = array_merge($existingGen, $this->sanitizeGeneralConfig($payload['general_config']));
            }

            if (array_key_exists('controls_suite', $payload) && is_array($payload['controls_suite'])) {
                $existingControls = is_array($merged['controls_suite'] ?? null) ? $merged['controls_suite'] : [];
                $merged['controls_suite'] = $this->sanitizeControlsSuite(array_merge($existingControls, $payload['controls_suite']));
            }

            if (array_key_exists('sections_config', $payload) && is_array($payload['sections_config'])) {
                $merged['sections'] = $payload['sections_config'];
            }

            if (array_key_exists('promotion_matrix', $payload) && is_array($payload['promotion_matrix'])) {
                $merged['promotion_matrix'] = $payload['promotion_matrix'];
            }

            if (array_key_exists('onboarding_status', $payload) && is_array($payload['onboarding_status'])) {
                $ob = $payload['onboarding_status'];
                $merged['onboarding_status'] = [
                    'completed'        => !empty($ob['completed']),
                    'completed_at'     => !empty($ob['completed']) ? (int)($ob['completed_at'] ?? $nowMs) : null,
                    'completed_by'     => isset($ob['completed_by']) ? $this->truncateStr((string)$ob['completed_by'], 64) : null,
                    'prepared_modules' => is_array($ob['prepared_modules'] ?? null)
                        ? array_values(array_slice(array_map('strval', $ob['prepared_modules']), 0, 12))
                        : [],
                ];
            }

            $fields[] = 'custom_academic_config = :acad_cfg';
            $params[':acad_cfg'] = !empty($merged)
                ? json_encode($merged, JSON_UNESCAPED_SLASHES)
                : null;
        }

        $sql = 'UPDATE tenants SET ' . implode(', ', $fields) . ' WHERE id = :tid';
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
    }

    // ========================================================================
    // INSTITUTIONAL CONTROLS SUITE & PER-TERM SUBJECT ENROLLMENTS
    // ========================================================================
    private static bool $subjectTableChecked = false;

    public static function ensureSubjectEnrollmentsTable(PDO $pdo): void {
        if (self::$subjectTableChecked) {
            return;
        }
        self::$subjectTableChecked = true;
        try {
            $pdo->exec("
                CREATE TABLE IF NOT EXISTS student_subject_enrollments (
                    id CHAR(36) PRIMARY KEY,
                    tenant_id CHAR(36) NOT NULL,
                    student_id CHAR(36) NOT NULL,
                    class_arm_id CHAR(36) DEFAULT NULL,
                    academic_year VARCHAR(32) NOT NULL,
                    term_label VARCHAR(40) NOT NULL,
                    subject_ids_json JSON NOT NULL,
                    configured_by_role ENUM('student', 'admin') NOT NULL DEFAULT 'admin',
                    configured_by_user_id CHAR(36) DEFAULT NULL,
                    approval_status ENUM('approved', 'pending_approval', 'locked') NOT NULL DEFAULT 'approved',
                    updated_at BIGINT UNSIGNED NOT NULL,
                    UNIQUE KEY uq_sse_student_term (tenant_id, student_id, academic_year, term_label),
                    INDEX idx_sse_tenant_term (tenant_id, academic_year, term_label),
                    CONSTRAINT fk_sse_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            ");
        } catch (Throwable) {
            // Safe ignore if DDL privileges are restricted
        }
    }

    public static function normalizeControlsSuite(array $raw = []): array {
        $rawMode = (string)($raw['subject_registration_mode'] ?? 'admin_only');
        $mode = in_array($rawMode, ['admin_only', 'student_self_select'], true)
            ? $rawMode
            : 'admin_only';
        $deadline = trim((string)($raw['registration_deadline'] ?? ''));
        if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $deadline)) {
            $deadline = '';
        }

        $sectionPolicies = [];
        if (isset($raw['section_policies']) && is_array($raw['section_policies'])) {
            foreach ($raw['section_policies'] as $secKey => $pol) {
                if (!is_array($pol)) continue;
                $sid = preg_replace('/[^a-zA-Z0-9_-]/', '', (string)($pol['section_id'] ?? $secKey));
                if ($sid === '') continue;
                $compIds = array_values(array_unique(array_filter(array_map(
                    static fn($v): string => trim((string)$v),
                    is_array($pol['compulsory_subject_ids'] ?? null) ? $pol['compulsory_subject_ids'] : []
                ))));
                $elecIds = array_values(array_unique(array_filter(array_map(
                    static fn($v): string => trim((string)$v),
                    is_array($pol['elective_subject_ids'] ?? null) ? $pol['elective_subject_ids'] : []
                ))));
                // Ensure a subject isn't listed as both compulsory and elective
                $elecIds = array_values(array_diff($elecIds, $compIds));
                $minSub = max(0, min(30, (int)($pol['min_subjects'] ?? 0)));
                $maxSub = max(0, min(30, (int)($pol['max_subjects'] ?? 0)));
                if ($maxSub > 0 && $minSub > $maxSub) {
                    $maxSub = $minSub;
                }
                $sectionPolicies[$sid] = [
                    'section_id'                => $sid,
                    'section_name'              => substr(trim((string)($pol['section_name'] ?? $sid)), 0, 80),
                    'has_compulsory_subjects'   => array_key_exists('has_compulsory_subjects', $pol) ? (bool)$pol['has_compulsory_subjects'] : !empty($compIds),
                    'compulsory_subject_ids'    => $compIds,
                    'elective_subject_ids'      => $elecIds,
                    'min_subjects'              => $minSub,
                    'max_subjects'              => $maxSub,
                    'allow_student_self_select' => array_key_exists('allow_student_self_select', $pol) ? (bool)$pol['allow_student_self_select'] : true,
                ];
            }
        }

        return [
            'subject_registration_mode'       => $mode,
            'require_admin_approval'          => (bool)($raw['require_admin_approval'] ?? false),
            'registration_open'               => array_key_exists('registration_open', $raw) ? (bool)$raw['registration_open'] : true,
            'registration_deadline'           => $deadline,
            'allow_student_portal_dashboard'  => array_key_exists('allow_student_portal_dashboard', $raw) ? (bool)$raw['allow_student_portal_dashboard'] : true,
            'auto_enroll_compulsory_on_term'  => array_key_exists('auto_enroll_compulsory_on_term', $raw) ? (bool)$raw['auto_enroll_compulsory_on_term'] : true,
            'lock_past_terms'                 => array_key_exists('lock_past_terms', $raw) ? (bool)$raw['lock_past_terms'] : true,
            'require_principal_report_signoff'=> (bool)($raw['require_principal_report_signoff'] ?? false),
            'allow_parent_receipt_download'   => array_key_exists('allow_parent_receipt_download', $raw) ? (bool)$raw['allow_parent_receipt_download'] : true,
            'section_policies'                => $sectionPolicies,
        ];
    }

    private function sanitizeControlsSuite(array $raw): array {
        return self::normalizeControlsSuite($raw);
    }

    public function getControlsSuiteForTenant(): array {
        $pdo = $this->tenantDb->getPdo();
        $tid = $this->tenantDb->getTenantId();
        $stmt = $pdo->prepare("SELECT custom_academic_config FROM tenants WHERE id = :tid LIMIT 1");
        $stmt->execute([':tid' => $tid]);
        $raw = $stmt->fetchColumn();
        $cfg = is_string($raw) ? (json_decode($raw, true) ?: []) : [];
        return self::normalizeControlsSuite(is_array($cfg['controls_suite'] ?? null) ? $cfg['controls_suite'] : []);
    }

    /**
     * Lists academic sessions available for the tenant.
     * Guaranteed to return session objects with {id, name, is_current, terms_count}.
     */
    public function getAcademicSessions(): array {
        $pdo = $this->tenantDb->getPdo();
        $tid = $this->tenantDb->getTenantId();

        $stmt = $pdo->prepare("SELECT custom_academic_config, curriculum_preset_id FROM tenants WHERE id = :tid LIMIT 1");
        $stmt->execute([':tid' => $tid]);
        $row = $stmt->fetch();
        $custom = !empty($row['custom_academic_config']) ? (json_decode((string)$row['custom_academic_config'], true) ?: []) : [];
        $cal = is_array($custom['calendar'] ?? null) ? $custom['calendar'] : [];
        $curSession = (string)($cal['current_session'] ?? '2026/2027');

        $sessions = [];
        if (isset($cal['sessions']) && is_array($cal['sessions']) && !empty($cal['sessions'])) {
            foreach ($cal['sessions'] as $s) {
                $sId = (string)($s['id'] ?? $s['name'] ?? '');
                if ($sId !== '') {
                    $sessions[$sId] = [
                        'id'          => $sId,
                        'name'        => (string)($s['name'] ?? $sId),
                        'is_current'  => ($sId === $curSession),
                        'terms_count' => count($s['terms'] ?? $cal['labels'] ?? ['First Term', 'Second Term', 'Third Term']),
                    ];
                }
            }
        }

        // Union with distinct sessions in assessments, fee structures, and bursary ledger
        $dbSessions = [];
        try {
            $q = $pdo->prepare("
                SELECT DISTINCT academic_year FROM (
                    SELECT academic_year FROM assessments WHERE tenant_id = :tid1 AND is_deleted = 0
                    UNION
                    SELECT academic_year FROM fee_structures WHERE is_deleted = 0
                    UNION
                    SELECT academic_year FROM bursary_ledger_entries
                ) s WHERE academic_year IS NOT NULL AND academic_year != ''
            ");
            $q->execute([':tid1' => $tid]);
            $dbSessions = $q->fetchAll(PDO::FETCH_COLUMN);
        } catch (Throwable) {}

        // Fallback standard sessions around current session
        $defaults = [$curSession, '2025/2026', '2026/2027', '2027/2028'];
        foreach (array_merge([$curSession], $dbSessions, $defaults) as $candidate) {
            $cand = trim((string)$candidate);
            if ($cand !== '' && !isset($sessions[$cand])) {
                $sessions[$cand] = [
                    'id'          => $cand,
                    'name'        => $cand,
                    'is_current'  => ($cand === $curSession),
                    'terms_count' => count($cal['labels'] ?? ['First Term', 'Second Term', 'Third Term']),
                ];
            }
        }

        $list = array_values($sessions);
        usort($list, static fn($a, $b) => strcmp($b['id'], $a['id']));
        return $list;
    }

    /**
     * Retrieves the terms that strictly belong to a specific academic session.
     * Enforces that session_id must not be empty.
     */
    public function getTermsForSession(string $sessionId): array {
        $cleanSession = trim($sessionId);
        if ($cleanSession === '') {
            throw new \InvalidArgumentException("session_id (or academic_year) query parameter is required. Academic terms belong to an academic session and cannot be fetched without selecting a session first.");
        }

        $pdo = $this->tenantDb->getPdo();
        $tid = $this->tenantDb->getTenantId();

        $stmt = $pdo->prepare("SELECT t.custom_academic_config, c.calendar_structure FROM tenants t LEFT JOIN curriculum_presets c ON t.curriculum_preset_id = c.id WHERE t.id = :tid LIMIT 1");
        $stmt->execute([':tid' => $tid]);
        $row = $stmt->fetch();
        $custom = !empty($row['custom_academic_config']) ? (json_decode((string)$row['custom_academic_config'], true) ?: []) : [];
        $cal = is_array($custom['calendar'] ?? null) ? $custom['calendar'] : [];
        $defaultCal = !empty($row['calendar_structure']) ? (json_decode((string)$row['calendar_structure'], true) ?: []) : [];

        $defaultLabels = $cal['labels'] ?? $defaultCal['labels'] ?? ['First Term', 'Second Term', 'Third Term'];
        $curSession = (string)($cal['current_session'] ?? '2026/2027');
        $activeTerm = (string)($cal['active_term'] ?? $defaultLabels[0] ?? 'First Term');

        $sessionTerms = null;
        if (isset($cal['sessions']) && is_array($cal['sessions'])) {
            foreach ($cal['sessions'] as $s) {
                if (((string)($s['id'] ?? $s['name'] ?? '')) === $cleanSession) {
                    if (isset($s['terms']) && is_array($s['terms']) && !empty($s['terms'])) {
                        $sessionTerms = $s['terms'];
                    }
                    break;
                }
            }
        }

        if ($sessionTerms === null) {
            $sessionTerms = $defaultLabels;
        }

        $terms = [];
        foreach ($sessionTerms as $idx => $t) {
            $label = is_array($t) ? (string)($t['label'] ?? $t['name'] ?? '') : (string)$t;
            $id = is_array($t) ? (string)($t['id'] ?? $label) : $label;
            $terms[] = [
                'id'         => $id,
                'label'      => $label,
                'session_id' => $cleanSession,
                'order'      => $idx + 1,
                'is_active'  => ($cleanSession === $curSession && $label === $activeTerm),
            ];
        }

        return $terms;
    }

    public function listSubjectEnrollments(?string $academicYear = null, ?string $termLabel = null, ?string $studentId = null): array {
        $pdo = $this->tenantDb->getPdo();
        $tid = $this->tenantDb->getTenantId();
        self::ensureSubjectEnrollmentsTable($pdo);

        $where = ['tenant_id = :tid'];
        $params = [':tid' => $tid];
        if ($academicYear !== null && $academicYear !== '') {
            $where[] = 'academic_year = :ay';
            $params[':ay'] = $academicYear;
        }
        if ($termLabel !== null && $termLabel !== '') {
            $where[] = 'term_label = :tl';
            $params[':tl'] = $termLabel;
        }
        if ($studentId !== null && $studentId !== '') {
            $where[] = 'student_id = :sid';
            $params[':sid'] = $studentId;
        }

        try {
            $stmt = $pdo->prepare("SELECT * FROM student_subject_enrollments WHERE " . implode(' AND ', $where) . " ORDER BY updated_at DESC");
            $stmt->execute($params);
            $rows = $stmt->fetchAll(PDO::FETCH_ASSOC) ?: [];
        } catch (Throwable) {
            return [];
        }

        foreach ($rows as &$r) {
            $r['subject_ids'] = json_decode((string)($r['subject_ids_json'] ?? '[]'), true) ?: [];
            $r['updated_at'] = (int)($r['updated_at'] ?? 0);
        }
        unset($r);
        return $rows;
    }

    public function saveStudentSubjectEnrollment(array $input): array {
        $pdo = $this->tenantDb->getPdo();
        $tid = $this->tenantDb->getTenantId();
        self::ensureSubjectEnrollmentsTable($pdo);

        $studentId = trim((string)($input['student_id'] ?? ''));
        $academicYear = $this->truncateStr((string)($input['academic_year'] ?? '2026/2027'), 32) ?: '2026/2027';
        $termLabel = $this->truncateStr((string)($input['term_label'] ?? 'First Term'), 40) ?: 'First Term';
        $actorRole = ($input['configured_by_role'] ?? 'admin') === 'student' ? 'student' : 'admin';
        $actorUserId = isset($input['configured_by_user_id']) ? trim((string)$input['configured_by_user_id']) : null;
        $rawSubjectIds = is_array($input['subject_ids'] ?? null) ? $input['subject_ids'] : [];
        $subjectIds = array_values(array_unique(array_filter(array_map(static fn($s): string => trim((string)$s), $rawSubjectIds))));

        if ($studentId === '') {
            throw new RuntimeException('student_id is required.', 422);
        }

        // Verify student belongs to this tenant
        $sStmt = $pdo->prepare("SELECT id, class_arm_id, first_name, last_name FROM students WHERE id = :sid AND tenant_id = :tid AND is_deleted = 0 LIMIT 1");
        $sStmt->execute([':sid' => $studentId, ':tid' => $tid]);
        $student = $sStmt->fetch(PDO::FETCH_ASSOC);
        if (!$student) {
            throw new RuntimeException('Student record not found in this school workspace.', 404);
        }

        // Verify all selected subjects exist in this tenant
        if (!empty($subjectIds)) {
            $validStmt = $pdo->prepare("SELECT id FROM subjects WHERE tenant_id = :tid AND is_deleted = 0");
            $validStmt->execute([':tid' => $tid]);
            $validIds = array_flip($validStmt->fetchAll(PDO::FETCH_COLUMN) ?: []);
            $subjectIds = array_values(array_filter($subjectIds, static fn(string $id): bool => isset($validIds[$id])));
        }

        // Load tenant controls & resolve student's section policy
        $controls = $this->getControlsSuiteForTenant();
        $sectionPolicy = $this->resolveSectionPolicyForClassArm($pdo, $tid, (string)($student['class_arm_id'] ?? ''), $controls);

        // Enforce mandatory compulsory subjects when section has them configured
        $compulsoryIds = (!empty($sectionPolicy['has_compulsory_subjects']) && is_array($sectionPolicy['compulsory_subject_ids'] ?? null))
            ? $sectionPolicy['compulsory_subject_ids']
            : [];

        if ($actorRole === 'student') {
            if ($controls['subject_registration_mode'] !== 'student_self_select') {
                throw new RuntimeException('Subject configuration is managed by your school administrators.', 403);
            }
            if ($sectionPolicy && array_key_exists('allow_student_self_select', $sectionPolicy) && !$sectionPolicy['allow_student_self_select']) {
                throw new RuntimeException("Subject selection for {$sectionPolicy['section_name']} is managed by administrators.", 403);
            }
            if (!$controls['registration_open']) {
                throw new RuntimeException('Subject registration is currently closed for this term.', 403);
            }
            if (!empty($controls['registration_deadline']) && strtotime($controls['registration_deadline'] . ' 23:59:59') < time()) {
                throw new RuntimeException("The subject registration deadline ({$controls['registration_deadline']}) has passed.", 403);
            }

            // Check if existing registration was locked by admin
            $existStmt = $pdo->prepare("SELECT approval_status FROM student_subject_enrollments WHERE tenant_id = :tid AND student_id = :sid AND academic_year = :ay AND term_label = :tl LIMIT 1");
            $existStmt->execute([':tid' => $tid, ':sid' => $studentId, ':ay' => $academicYear, ':tl' => $termLabel]);
            if ((string)$existStmt->fetchColumn() === 'locked') {
                throw new RuntimeException('Your subject registration for this term has been locked by an administrator.', 403);
            }

            // Always force-include section compulsory subjects
            $subjectIds = array_values(array_unique(array_merge($compulsoryIds, $subjectIds)));

            // If section specifies an explicit elective pool, enforce that non-compulsory picks belong to it
            $electivePool = is_array($sectionPolicy['elective_subject_ids'] ?? null) ? $sectionPolicy['elective_subject_ids'] : [];
            if (!empty($electivePool)) {
                $allowedPool = array_flip(array_merge($compulsoryIds, $electivePool));
                $subjectIds = array_values(array_filter($subjectIds, static fn(string $id): bool => isset($allowedPool[$id])));
            }

            $minSub = (int)($sectionPolicy['min_subjects'] ?? 0);
            $maxSub = (int)($sectionPolicy['max_subjects'] ?? 0);
            if ($minSub > 0 && count($subjectIds) < $minSub) {
                throw new RuntimeException("Please select at least {$minSub} subject(s) for this term (currently " . count($subjectIds) . ").", 422);
            }
            if ($maxSub > 0 && count($subjectIds) > $maxSub) {
                throw new RuntimeException("You may select at most {$maxSub} subject(s) for this term (currently " . count($subjectIds) . ").", 422);
            }
        } else {
            // Admin assignment: also keep compulsory subjects included if auto_enroll_compulsory_on_term is set and none explicitly dropped
            if (!empty($input['include_compulsory']) && !empty($compulsoryIds)) {
                $subjectIds = array_values(array_unique(array_merge($compulsoryIds, $subjectIds)));
            }
        }

        if (empty($subjectIds)) {
            throw new RuntimeException('Select at least one subject to save enrollment.', 422);
        }

        $approvalStatus = $actorRole === 'student'
            ? ($controls['require_admin_approval'] ? 'pending_approval' : 'approved')
            : (in_array(($input['approval_status'] ?? 'approved'), ['approved', 'pending_approval', 'locked'], true)
                ? (string)$input['approval_status']
                : 'approved');

        $nowMs = (int)round(microtime(true) * 1000);
        $stmt = $pdo->prepare("
            INSERT INTO student_subject_enrollments
                (id, tenant_id, student_id, class_arm_id, academic_year, term_label, subject_ids_json, configured_by_role, configured_by_user_id, approval_status, updated_at)
            VALUES
                (UUID(), :tid, :sid, :arm, :ay, :tl, :sids, :role, :uid, :status, :now)
            ON DUPLICATE KEY UPDATE
                class_arm_id = VALUES(class_arm_id),
                subject_ids_json = VALUES(subject_ids_json),
                configured_by_role = VALUES(configured_by_role),
                configured_by_user_id = VALUES(configured_by_user_id),
                approval_status = VALUES(approval_status),
                updated_at = VALUES(updated_at)
        ");
        $stmt->execute([
            ':tid'    => $tid,
            ':sid'    => $studentId,
            ':arm'    => $student['class_arm_id'] ?: null,
            ':ay'     => $academicYear,
            ':tl'     => $termLabel,
            ':sids'   => json_encode($subjectIds, JSON_UNESCAPED_SLASHES),
            ':role'   => $actorRole,
            ':uid'    => $actorUserId ?: null,
            ':status' => $approvalStatus,
            ':now'    => $nowMs,
        ]);

        $saved = $this->listSubjectEnrollments($academicYear, $termLabel, $studentId);
        return $saved[0] ?? [
            'student_id'      => $studentId,
            'academic_year'   => $academicYear,
            'term_label'      => $termLabel,
            'subject_ids'     => $subjectIds,
            'approval_status' => $approvalStatus,
            'updated_at'      => $nowMs,
        ];
    }

    public function bulkAssignClassSubjects(string $classArmId, string $academicYear, string $termLabel, array $subjectIds, string $adminUserId = ''): array {
        $pdo = $this->tenantDb->getPdo();
        $tid = $this->tenantDb->getTenantId();
        self::ensureSubjectEnrollmentsTable($pdo);

        $stStmt = $pdo->prepare("SELECT id FROM students WHERE tenant_id = :tid AND class_arm_id = :arm AND is_deleted = 0 AND COALESCE(status, 'active') = 'active'");
        $stStmt->execute([':tid' => $tid, ':arm' => $classArmId]);
        $studentIds = $stStmt->fetchAll(PDO::FETCH_COLUMN) ?: [];
        if (empty($studentIds)) {
            throw new RuntimeException('No active students found in the selected class arm.', 422);
        }

        $count = 0;
        foreach ($studentIds as $sid) {
            $this->saveStudentSubjectEnrollment([
                'student_id'            => (string)$sid,
                'academic_year'         => $academicYear,
                'term_label'            => $termLabel,
                'subject_ids'           => $subjectIds,
                'configured_by_role'    => 'admin',
                'configured_by_user_id' => $adminUserId,
                'approval_status'       => 'approved',
                'include_compulsory'    => true,
            ]);
            $count++;
        }

        return ['assigned_students' => $count, 'class_arm_id' => $classArmId, 'academic_year' => $academicYear, 'term_label' => $termLabel];
    }

    public function updateEnrollmentApproval(string $enrollmentId, string $status): array {
        if (!in_array($status, ['approved', 'pending_approval', 'locked'], true)) {
            throw new RuntimeException('Invalid approval status.', 422);
        }
        $pdo = $this->tenantDb->getPdo();
        $tid = $this->tenantDb->getTenantId();
        self::ensureSubjectEnrollmentsTable($pdo);
        $nowMs = (int)round(microtime(true) * 1000);
        $stmt = $pdo->prepare("UPDATE student_subject_enrollments SET approval_status = :st, updated_at = :now WHERE id = :id AND tenant_id = :tid");
        $stmt->execute([':st' => $status, ':now' => $nowMs, ':id' => $enrollmentId, ':tid' => $tid]);
        return ['id' => $enrollmentId, 'approval_status' => $status];
    }

    private function resolveSectionPolicyForClassArm(PDO $pdo, string $tid, string $classArmId, array $controls): ?array {
        $policies = is_array($controls['section_policies'] ?? null) ? $controls['section_policies'] : [];
        if (empty($policies) || $classArmId === '') {
            return null;
        }
        $aStmt = $pdo->prepare("SELECT level_name, stage_name FROM class_arms WHERE id = :arm AND tenant_id = :tid LIMIT 1");
        $aStmt->execute([':arm' => $classArmId, ':tid' => $tid]);
        $arm = $aStmt->fetch(PDO::FETCH_ASSOC);
        if (!$arm) return null;

        // Match via tenant.custom_academic_config.sections first
        $tStmt = $pdo->prepare("SELECT custom_academic_config FROM tenants WHERE id = :tid LIMIT 1");
        $tStmt->execute([':tid' => $tid]);
        $cfg = json_decode((string)($tStmt->fetchColumn() ?: '{}'), true) ?: [];
        $sections = is_array($cfg['sections'] ?? null) ? $cfg['sections'] : [];

        $levelLower = strtolower((string)($arm['level_name'] ?? ''));
        $stageLower = strtolower((string)($arm['stage_name'] ?? ''));

        foreach ($sections as $sec) {
            $sid = (string)($sec['id'] ?? '');
            $levels = array_map('strtolower', is_array($sec['levels'] ?? null) ? $sec['levels'] : []);
            if ($sid !== '' && isset($policies[$sid])) {
                if (in_array($levelLower, $levels, true) || strtolower((string)($sec['name'] ?? '')) === $stageLower) {
                    return $policies[$sid];
                }
            }
        }
        // Fallback match by section_name === stage_name
        foreach ($policies as $pol) {
            if (strtolower((string)($pol['section_name'] ?? '')) === $stageLower) {
                return $pol;
            }
        }
        return null;
    }

    private function sanitizeAssessmentWeights(array $columns): array {
        if (empty($columns)) {
            throw new RuntimeException('At least one assessment column is required.');
        }

        $clean = [];
        $usedKeys = [];
        $sum = 0;

        foreach (array_slice($columns, 0, 10) as $idx => $col) {
            if (!is_array($col)) continue;
            $label = $this->truncateStr((string)($col['label'] ?? ''), 48);
            $rawKey = preg_replace('/[^a-z0-9_]/', '', strtolower(str_replace([' ', '-'], '_', trim((string)($col['key'] ?? '')))));
            $key = $rawKey !== '' ? substr($rawKey, 0, 24) : ('col_' . ($idx + 1));
            while (isset($usedKeys[$key])) {
                $key .= '_' . ($idx + 1);
            }
            $usedKeys[$key] = true;

            $max = (int)round((float)($col['max'] ?? 0));
            if ($label === '' || $max <= 0 || $max > 100) {
                throw new RuntimeException('Each assessment weight column must have a label and a positive score weight (1–100).');
            }
            $clean[] = ['key' => $key, 'label' => $label, 'max' => $max];
            $sum += $max;
        }

        if (empty($clean)) {
            throw new RuntimeException('At least one valid assessment weight column is required.');
        }
        if ($sum !== 100) {
            throw new RuntimeException("Assessment column weights must total exactly 100% (currently {$sum}%).");
        }
        return $clean;
    }

    private function sanitizeGradingMatrix(array $bands): array {
        if (empty($bands)) {
            throw new RuntimeException('At least one grade band is required in the Grading Matrix.');
        }

        $clean = [];
        foreach (array_slice($bands, 0, 15) as $band) {
            if (!is_array($band)) continue;
            $grade = $this->truncateStr((string)($band['grade'] ?? ''), 12);
            if ($grade === '') continue;
            $min = max(0.0, min(100.0, round((float)($band['min'] ?? 0), 2)));
            $max = max(0.0, min(100.0, round((float)($band['max'] ?? 100), 2)));
            if ($min > $max) {
                [$min, $max] = [$max, $min];
            }
            $entry = [
                'grade'  => $grade,
                'min'    => $min,
                'max'    => $max,
                'remark' => $this->truncateStr((string)($band['remark'] ?? ''), 64),
            ];
            if (isset($band['gpa']) && $band['gpa'] !== '' && is_numeric($band['gpa'])) {
                $entry['gpa'] = max(0.0, min(5.0, round((float)$band['gpa'], 2)));
            }
            $clean[] = $entry;
        }

        if (empty($clean)) {
            throw new RuntimeException('Provide at least one valid grade band with a grade code.');
        }

        usort($clean, static fn(array $a, array $b): int => $b['min'] <=> $a['min']);
        return $clean;
    }

    private function sanitizeAcademicCalendar(array $raw): array {
        $labels = [];
        if (isset($raw['labels']) && is_array($raw['labels'])) {
            foreach (array_slice($raw['labels'], 0, 6) as $lbl) {
                $v = $this->truncateStr((string)$lbl, 40);
                if ($v !== '') $labels[] = $v;
            }
        }
        $out = [];
        if (isset($raw['current_session'])) {
            $out['current_session'] = $this->truncateStr((string)$raw['current_session'], 32) ?: '2026/2027';
        }
        if (!empty($labels)) {
            $out['labels'] = $labels;
            $out['periods'] = count($labels);
        }
        if (isset($raw['active_term'])) {
            $out['active_term'] = $this->truncateStr((string)$raw['active_term'], 40);
        }
        if (isset($raw['pass_mark']) && is_numeric($raw['pass_mark'])) {
            $out['pass_mark'] = max(0, min(100, (int)round((float)$raw['pass_mark'])));
        }
        if (array_key_exists('allow_teacher_override', $raw)) {
            $out['allow_teacher_override'] = (bool)$raw['allow_teacher_override'];
        }
        if (array_key_exists('show_positions', $raw)) {
            $out['show_positions'] = (bool)$raw['show_positions'];
        }
        if (array_key_exists('show_class_average', $raw)) {
            $out['show_class_average'] = (bool)$raw['show_class_average'];
        }
        if (array_key_exists('next_term_begins', $raw)) {
            $dt = trim((string)$raw['next_term_begins']);
            $out['next_term_begins'] = preg_match('/^\d{4}-\d{2}-\d{2}$/', $dt) ? $dt : '';
        }
        if (isset($raw['sessions']) && is_array($raw['sessions'])) {
            $cleanSessions = [];
            foreach (array_slice($raw['sessions'], 0, 20) as $s) {
                if (is_string($s)) {
                    $sId = $this->truncateStr(trim($s), 32);
                    if ($sId !== '') {
                        $cleanSessions[] = ['id' => $sId, 'name' => $sId, 'terms' => $labels];
                    }
                } elseif (is_array($s)) {
                    $sId = $this->truncateStr(trim((string)($s['id'] ?? $s['name'] ?? '')), 32);
                    if ($sId !== '') {
                        $sTerms = [];
                        if (isset($s['terms']) && is_array($s['terms'])) {
                            foreach (array_slice($s['terms'], 0, 6) as $st) {
                                $stLabel = $this->truncateStr(is_array($st) ? (string)($st['label'] ?? $st['name'] ?? '') : (string)$st, 40);
                                if ($stLabel !== '') $sTerms[] = $stLabel;
                            }
                        }
                        if (empty($sTerms)) $sTerms = $labels;
                        $cleanSessions[] = [
                            'id' => $sId,
                            'name' => $this->truncateStr((string)($s['name'] ?? $sId), 40) ?: $sId,
                            'terms' => $sTerms,
                        ];
                    }
                }
            }
            if (!empty($cleanSessions)) {
                $out['sessions'] = $cleanSessions;
            }
        }
        return $out;
    }

    private function sanitizeGeneralConfig(array $raw): array {
        $allowedCurrencies = ['NGN', 'USD', 'GBP', 'EUR', 'GHS', 'KES', 'ZAR', 'CAD'];
        $curr = strtoupper(trim((string)($raw['default_currency'] ?? 'NGN')));
        if (!in_array($curr, $allowedCurrencies, true)) {
            $curr = 'NGN';
        }
        $prefix = strtoupper(preg_replace('/[^A-Za-z0-9_-]/', '', trim((string)($raw['receipt_prefix'] ?? 'RCT'))));
        if ($prefix === '') $prefix = 'RCT';

        $cutoff = trim((string)($raw['attendance_cutoff_time'] ?? '08:30'));
        if (!preg_match('/^\d{2}:\d{2}$/', $cutoff)) $cutoff = '08:30';

        $syncInterval = max(15, min(600, (int)($raw['auto_sync_interval_sec'] ?? 45)));

        return [
            'timezone'               => $this->truncateStr((string)($raw['timezone'] ?? 'Africa/Lagos'), 64) ?: 'Africa/Lagos',
            'default_currency'       => $curr,
            'receipt_prefix'         => substr($prefix, 0, 12),
            'attendance_cutoff_time' => $cutoff,
            'auto_sync_interval_sec' => $syncInterval,
            'require_pin_on_idle'    => (bool)($raw['require_pin_on_idle'] ?? false),
            'support_email'          => $this->truncateStr((string)($raw['support_email'] ?? ''), 120),
            'support_phone'          => $this->truncateStr((string)($raw['support_phone'] ?? ''), 60),
        ];
    }

    private function truncateStr(string $val, int $maxLen): string {
        $val = trim($val);
        return function_exists('mb_substr') ? mb_substr($val, 0, $maxLen) : substr($val, 0, $maxLen);
    }

    private function sanitizeInlineStyle(string $rawStyle): string {
        $kept = [];
        $colorRe = '/^(#[0-9a-f]{3,6}|rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\)|rgba\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*(0|1|0?\.\d+)\s*\)|inherit|transparent)$/i';
        $alignRe = '/^(left|center|right|justify)$/i';

        foreach (explode(';', $rawStyle) as $part) {
            $colonPos = strpos($part, ':');
            if ($colonPos === false) continue;
            $prop = strtolower(trim(substr($part, 0, $colonPos)));
            $val = trim(substr($part, $colonPos + 1));
            if ($val === '') continue;

            if (($prop === 'color' || $prop === 'background-color') && preg_match($colorRe, $val)) {
                $kept[] = "{$prop}:{$val}";
            } elseif ($prop === 'text-align' && preg_match($alignRe, $val)) {
                $kept[] = "{$prop}:" . strtolower($val);
            }
        }
        return implode(';', $kept);
    }

    private function sanitizeRichHtml(string $raw, int $maxLen = 4000): string {
        $trimmed = trim($raw);
        if ($trimmed === '') {
            return '';
        }

        // Plain text without HTML tags passes cleanly (truncated)
        if (!preg_match('/<\/?[a-z][a-z0-9]*(?:\s[^>]*)?>/i', $trimmed)) {
            return $this->truncateStr($trimmed, $maxLen);
        }

        if (!class_exists(\DOMDocument::class)) {
            $stripped = strip_tags($trimmed, '<p><br><strong><b><em><i><u><s><h2><h3><h4><ul><ol><li><blockquote><hr><a><span><div><small><sub><sup><mark>');
            return $this->truncateStr($stripped, $maxLen);
        }

        $allowedTags = [
            'p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'strike',
            'h2', 'h3', 'h4', 'ul', 'ol', 'li', 'blockquote', 'hr',
            'a', 'span', 'div', 'small', 'sub', 'sup', 'mark'
        ];
        $stripWithContent = ['script', 'style', 'iframe', 'object', 'embed', 'svg', 'math', 'noscript', 'template'];
        $styleAllowedTags = ['span', 'p', 'div', 'h2', 'h3', 'h4', 'blockquote', 'li', 'mark', 'strong', 'em'];

        $prevUseErrors = libxml_use_internal_errors(true);
        $dom = new \DOMDocument('1.0', 'UTF-8');
        $wrapped = '<?xml encoding="UTF-8"><div>' . $trimmed . '</div>';
        $dom->loadHTML($wrapped, LIBXML_HTML_NOIMPLIED | LIBXML_HTML_NODEFDTD);
        libxml_clear_errors();
        libxml_use_internal_errors($prevUseErrors);

        $root = null;
        foreach ($dom->childNodes as $child) {
            if ($child instanceof \DOMElement && strtolower($child->tagName) === 'div') {
                $root = $child;
                break;
            }
        }
        if (!$root) {
            return '';
        }

        $cleanTree = function (\DOMNode $parent) use (&$cleanTree, $dom, $allowedTags, $stripWithContent, $styleAllowedTags): void {
            $nodes = [];
            foreach ($parent->childNodes as $c) {
                $nodes[] = $c;
            }
            foreach ($nodes as $child) {
                if ($child instanceof \DOMComment) {
                    $parent->removeChild($child);
                    continue;
                }
                if (!($child instanceof \DOMElement)) {
                    continue;
                }

                $tag = strtolower($child->tagName);
                if (in_array($tag, $stripWithContent, true)) {
                    $parent->removeChild($child);
                    continue;
                }

                if (!in_array($tag, $allowedTags, true)) {
                    $cleanTree($child);
                    while ($child->firstChild) {
                        $parent->insertBefore($child->firstChild, $child);
                    }
                    $parent->removeChild($child);
                    continue;
                }

                // Clean attributes
                $attrs = [];
                if ($child->hasAttributes()) {
                    foreach ($child->attributes as $attr) {
                        $attrs[] = [$attr->name, $attr->value];
                    }
                }
                foreach ($attrs as [$aName, $aVal]) {
                    $lower = strtolower($aName);
                    $child->removeAttribute($aName);
                    if ($tag === 'a' && $lower === 'href') {
                        $href = trim($aVal);
                        if (preg_match('/^(https?:\/\/|mailto:|tel:|#)/i', $href)) {
                            $child->setAttribute('href', $href);
                            if (preg_match('/^https?:\/\//i', $href)) {
                                $child->setAttribute('target', '_blank');
                                $child->setAttribute('rel', 'noopener noreferrer');
                            }
                        }
                    } elseif ($lower === 'style' && in_array($tag, $styleAllowedTags, true)) {
                        $safeStyle = $this->sanitizeInlineStyle($aVal);
                        if ($safeStyle !== '') {
                            $child->setAttribute('style', $safeStyle);
                        }
                    }
                }

                $cleanTree($child);
            }
        };

        $cleanTree($root);

        $html = '';
        foreach ($root->childNodes as $child) {
            $html .= $dom->saveHTML($child);
        }
        $html = trim($html);
        if (in_array($html, ['', '<br>', '<p><br></p>', '<div><br></div>'], true)) {
            return '';
        }

        return $this->truncateStr($html, $maxLen);
    }

    private function sanitizeImageDataUrl(string $raw, int $maxBytes = 900000): string {
        if ($raw === '') return '';
        if (!preg_match('#^data:image/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$#', $raw) || strlen($raw) > $maxBytes) {
            return '';
        }
        return $raw;
    }

    private function sanitizeTemplateBlocks(mixed $rawBlocks, array $allowedBuiltins): array {
        if (!is_array($rawBlocks)) return [];
        $out = [];
        $seen = [];
        foreach (array_slice($rawBlocks, 0, 20) as $blk) {
            if (!is_array($blk)) continue;
            $id = preg_replace('/[^a-zA-Z0-9_-]/', '', (string)($blk['id'] ?? ''));
            if ($id === '' || isset($seen[$id])) continue;
            $type = (string)($blk['type'] ?? '');
            if ($type === 'custom') {
                $seen[$id] = true;
                $out[] = [
                    'id'      => $id,
                    'type'    => 'custom',
                    'label'   => $this->truncateStr((string)($blk['label'] ?? 'Custom Section'), 80),
                    'html'    => $this->sanitizeRichHtml((string)($blk['html'] ?? ''), 3000),
                    'enabled' => array_key_exists('enabled', $blk) ? (bool)$blk['enabled'] : true,
                ];
            } elseif (in_array($id, $allowedBuiltins, true)) {
                $seen[$id] = true;
                $out[] = [
                    'id'      => $id,
                    'type'    => $id,
                    'enabled' => array_key_exists('enabled', $blk) ? (bool)$blk['enabled'] : true,
                ];
            }
        }
        return $out;
    }

    private function sanitizeBoolMap(mixed $rawMap, array $keys, bool $default = true): array {
        $src = is_array($rawMap) ? $rawMap : [];
        $out = [];
        foreach ($keys as $k) {
            $out[$k] = array_key_exists($k, $src) ? (bool)$src[$k] : $default;
        }
        return $out;
    }

    private function sanitizeDocumentBranding(array $raw): array {
        $accent = trim((string)($raw['accent_color'] ?? '#111827'));
        if (!preg_match('/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/', $accent)) {
            $accent = '#111827';
        }

        $logo = $this->sanitizeImageDataUrl((string)($raw['logo_data_url'] ?? ''));
        $signature = $this->sanitizeImageDataUrl((string)($raw['signature_data_url'] ?? ''), 500000);

        $logoSize = isset($raw['logo_size']) && in_array($raw['logo_size'], ['sm', 'md', 'lg'], true) ? $raw['logo_size'] : 'md';
        $fontFamily = isset($raw['font_family']) && in_array($raw['font_family'], ['sans', 'serif', 'mono'], true) ? $raw['font_family'] : 'sans';
        $headerAlign = isset($raw['header_alignment']) && in_array($raw['header_alignment'], ['left', 'center', 'split'], true) ? $raw['header_alignment'] : 'left';

        $rcRaw = is_array($raw['receipt_config'] ?? null) ? $raw['receipt_config'] : [];
        $rcStyle = isset($rcRaw['style']) && in_array($rcRaw['style'], ['classic', 'minimal', 'executive', 'thermal'], true)
            ? $rcRaw['style']
            : 'classic';
        $receiptConfig = [
            'title'  => $this->truncateStr((string)($rcRaw['title'] ?? 'OFFICIAL FEE RECEIPT'), 80),
            'style'  => $rcStyle,
            'fields' => $this->sanitizeBoolMap($rcRaw['fields'] ?? null, [
                'show_admission_no',
                'show_class_arm',
                'show_session_term',
                'show_description',
                'show_channel',
                'show_reference',
                'show_issued_date',
                'show_balance_after',
                'show_paid_stamp',
                'show_signature_line',
            ]),
            'blocks' => $this->sanitizeTemplateBlocks($rcRaw['blocks'] ?? null, [
                'header', 'title_bar', 'intro_notice', 'payer_meta', 'amount_box', 'balance_row', 'signatory'
            ]),
        ];

        $repRaw = is_array($raw['report_card_config'] ?? null) ? $raw['report_card_config'] : [];
        $repStyle = isset($repRaw['style']) && in_array($repRaw['style'], ['classic', 'minimal', 'executive', 'compact'], true)
            ? $repRaw['style']
            : 'classic';
        $reportCardConfig = [
            'title'            => $this->truncateStr((string)($repRaw['title'] ?? 'TERMLY ACADEMIC REPORT CARD'), 100),
            'style'            => $repStyle,
            'next_term_begins' => $this->truncateStr((string)($repRaw['next_term_begins'] ?? ''), 120),
            'profile_fields'   => $this->sanitizeBoolMap($repRaw['profile_fields'] ?? null, [
                'show_admission_no',
                'show_class_arm',
                'show_position',
                'show_average',
                'show_total_score',
                'show_attendance',
                'show_curriculum',
            ]),
            'table_columns'    => $this->sanitizeBoolMap($repRaw['table_columns'] ?? null, [
                'show_ca_breakdown',
                'show_class_avg',
                'show_high_low',
                'show_subject_pos',
                'show_grade',
                'show_subject_remark',
            ]),
            'extras'           => $this->sanitizeBoolMap($repRaw['extras'] ?? null, [
                'show_grading_key',
                'show_teacher_remark',
                'show_principal_remark',
                'show_next_term_date',
                'show_signature_line',
            ]),
            'blocks'           => $this->sanitizeTemplateBlocks($repRaw['blocks'] ?? null, [
                'header', 'banner', 'student_profile', 'scores_table', 'grading_key', 'remarks', 'signatory'
            ]),
        ];

        return [
            'motto'                              => $this->sanitizeRichHtml((string)($raw['motto'] ?? ''), 600),
            'address'                            => $this->truncateStr((string)($raw['address'] ?? ''), 260),
            'phone'                              => $this->truncateStr((string)($raw['phone'] ?? ''), 80),
            'email'                              => $this->truncateStr((string)($raw['email'] ?? ''), 120),
            'logo_data_url'                      => $logo,
            'signature_data_url'                 => $signature,
            'logo_size'                          => $logoSize,
            'font_family'                        => $fontFamily,
            'header_alignment'                   => $headerAlign,
            'accent_color'                       => $accent,
            'watermark_enabled'                  => (bool)($raw['watermark_enabled'] ?? false),
            'watermark_text'                     => $this->truncateStr((string)($raw['watermark_text'] ?? 'OFFICIAL'), 40),
            'signatory_name'                     => $this->truncateStr((string)($raw['signatory_name'] ?? ''), 120),
            'signatory_title'                    => $this->truncateStr((string)($raw['signatory_title'] ?? 'Principal / Bursar'), 120),
            'letterhead_header_html'             => $this->sanitizeRichHtml((string)($raw['letterhead_header_html'] ?? ''), 2400),
            'receipt_intro_html'                 => $this->sanitizeRichHtml((string)($raw['receipt_intro_html'] ?? ''), 3000),
            'receipt_footer'                     => $this->sanitizeRichHtml((string)($raw['receipt_footer'] ?? ''), 2400),
            'report_card_header_html'            => $this->sanitizeRichHtml((string)($raw['report_card_header_html'] ?? ''), 3000),
            'report_card_principal_default_html' => $this->sanitizeRichHtml((string)($raw['report_card_principal_default_html'] ?? ''), 3000),
            'report_card_footer_html'            => $this->sanitizeRichHtml((string)($raw['report_card_footer_html'] ?? ''), 2400),
            'official_letter_template_html'      => $this->sanitizeRichHtml((string)($raw['official_letter_template_html'] ?? ''), 12000),
            'receipt_config'                     => $receiptConfig,
            'report_card_config'                 => $reportCardConfig,
        ];
    }

    private function sanitizeWebsiteConfig(array $raw): array {
        $allowedPresets = [
            'heritage_ivory',
            'modern_campus',
            'obsidian_editorial',
            'emerald_scholar',
            'crimson_prep',
            'sapphire_polytech',
            'pastel_montessori',
            'pacific_academy',
            'regal_amethyst',
            'nordic_minimal'
        ];
        $legacyMap = [
            'editorial'  => 'obsidian_editorial',
            'classic'    => 'heritage_ivory',
            'modern'     => 'modern_campus',
            'community'  => 'emerald_scholar',
            'stem'       => 'sapphire_polytech',
            'polytech'   => 'sapphire_polytech',
            'early'      => 'pastel_montessori',
            'montessori' => 'pastel_montessori',
            'coastal'    => 'pacific_academy',
            'ocean'      => 'pacific_academy',
            'pacific'    => 'pacific_academy',
            'arts'       => 'regal_amethyst',
            'amethyst'   => 'regal_amethyst',
            'minimal'    => 'nordic_minimal',
            'nordic'     => 'nordic_minimal'
        ];

        $preset = strtolower(trim((string)($raw['preset'] ?? 'heritage_ivory')));
        if (isset($legacyMap[$preset])) {
            $preset = $legacyMap[$preset];
        }
        if (!in_array($preset, $allowedPresets, true)) {
            $preset = 'heritage_ivory';
        }

        $accent = trim((string)($raw['accent_color'] ?? ''));
        if ($accent !== '' && !preg_match('/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/', $accent)) {
            $accent = '';
        }

        $secondaryAccent = trim((string)($raw['secondary_accent_color'] ?? ''));
        if ($secondaryAccent !== '' && !preg_match('/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/', $secondaryAccent)) {
            $secondaryAccent = '';
        }

        $rawColorMode = strtolower(trim((string)($raw['color_mode'] ?? 'auto')));
        $colorMode = in_array($rawColorMode, ['auto', 'light', 'dark'], true) ? $rawColorMode : 'auto';

        $rawShade = strtolower(trim((string)($raw['surface_shade'] ?? 'default')));
        $surfaceShade = in_array($rawShade, ['default', 'pure_white', 'warm_ivory', 'cool_slate', 'dark_canvas'], true) ? $rawShade : 'default';

        $rawFont = strtolower(trim((string)($raw['font_pairing'] ?? 'system')));
        $fontPairing = in_array($rawFont, ['system', 'serif_sans', 'sans_geometric', 'editorial_serif', 'rounded_friendly', 'mono_tech'], true) ? $rawFont : 'system';

        $rawScale = strtolower(trim((string)($raw['font_scale'] ?? 'normal')));
        $fontScale = in_array($rawScale, ['compact', 'normal', 'generous'], true) ? $rawScale : 'normal';

        $rawRadius = strtolower(trim((string)($raw['border_radius'] ?? 'classic')));
        $borderRadius = in_array($rawRadius, ['sharp', 'classic', 'modern', 'curved', 'pill'], true) ? $rawRadius : 'classic';

        $rawHeroLayout = strtolower(trim((string)($raw['hero_layout'] ?? 'preset')));
        $heroLayout = in_array($rawHeroLayout, ['preset', 'center', 'split', 'band', 'minimal'], true) ? $rawHeroLayout : 'preset';

        $rawPattern = strtolower(trim((string)($raw['hero_pattern'] ?? 'none')));
        $heroPattern = in_array($rawPattern, ['none', 'dots', 'grid', 'stripes', 'radial'], true) ? $rawPattern : 'none';

        $rawCardElevation = strtolower(trim((string)($raw['card_elevation'] ?? 'subtle')));
        $cardElevation = in_array($rawCardElevation, ['subtle', 'elevated', 'flat', 'flat_border', 'glass', 'lifted_glow'], true) ? $rawCardElevation : 'subtle';

        $rawCardBorder = strtolower(trim((string)($raw['card_border_style'] ?? 'default')));
        $cardBorderStyle = in_array($rawCardBorder, ['default', 'accent_top', 'accent_left', 'double', 'none'], true) ? $rawCardBorder : 'default';

        $rawCardHover = strtolower(trim((string)($raw['card_hover_effect'] ?? 'lift')));
        $cardHoverEffect = in_array($rawCardHover, ['lift', 'glow', 'scale', 'border_highlight', 'none'], true) ? $rawCardHover : 'lift';

        $rawCardPad = strtolower(trim((string)($raw['card_padding'] ?? 'comfortable')));
        $cardPadding = in_array($rawCardPad, ['compact', 'comfortable', 'spacious'], true) ? $rawCardPad : 'comfortable';

        $rawCardIcon = strtolower(trim((string)($raw['card_icon_style'] ?? 'soft_circle')));
        $cardIconStyle = in_array($rawCardIcon, ['soft_circle', 'solid_badge', 'square_outline', 'minimal'], true) ? $rawCardIcon : 'soft_circle';

        $rawSecSpacing = strtolower(trim((string)($raw['section_spacing'] ?? 'normal')));
        $sectionSpacing = in_array($rawSecSpacing, ['compact', 'normal', 'spacious'], true) ? $rawSecSpacing : 'normal';

        $rawSecDivider = strtolower(trim((string)($raw['section_divider'] ?? 'clean')));
        $sectionDivider = in_array($rawSecDivider, ['clean', 'subtle_line', 'gradient_fade', 'pill_accent'], true) ? $rawSecDivider : 'clean';

        $rawSecBg = strtolower(trim((string)($raw['section_backgrounds'] ?? 'uniform')));
        $sectionBackgrounds = in_array($rawSecBg, ['uniform', 'alternating_tint', 'contrast_accent'], true) ? $rawSecBg : 'uniform';

        $rawBtnStyle = strtolower(trim((string)($raw['button_style'] ?? 'solid')));
        $buttonStyle = in_array($rawBtnStyle, ['solid', 'gradient', 'outline', 'soft'], true) ? $rawBtnStyle : 'solid';

        $rawBtnRadius = strtolower(trim((string)($raw['button_radius'] ?? 'theme')));
        $buttonRadius = in_array($rawBtnRadius, ['theme', 'pill', 'rounded', 'sharp'], true) ? $rawBtnRadius : 'theme';

        $rawHeadWeight = strtolower(trim((string)($raw['heading_weight'] ?? 'bold')));
        $headingWeight = in_array($rawHeadWeight, ['light', 'normal', 'bold', 'extrabold'], true) ? $rawHeadWeight : 'bold';

        $rawFooter = strtolower(trim((string)($raw['footer_style'] ?? 'institutional_4col')));
        $footerStyle = in_array($rawFooter, ['institutional_4col', 'minimal_bar', 'contrast_dark'], true) ? $rawFooter : 'institutional_4col';

        $rawNavbar = strtolower(trim((string)($raw['navbar_style'] ?? 'sticky_glass')));
        $navbarStyle = in_array($rawNavbar, ['sticky_glass', 'solid_brand', 'floating_pill'], true) ? $rawNavbar : 'sticky_glass';

        $heroImg = (string)($raw['hero_image_data_url'] ?? '');
        if ($heroImg !== '' && (!preg_match('#^data:image/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$#', $heroImg) || strlen($heroImg) > 900000)) {
            $heroImg = '';
        }

        $str = function (string $key, int $maxLen = 240) use ($raw): string {
            return $this->truncateStr((string)($raw[$key] ?? ''), $maxLen);
        };

        $rich = function (string $key, int $maxLen = 2400) use ($raw): string {
            return $this->sanitizeRichHtml((string)($raw[$key] ?? ''), $maxLen);
        };

        $sectionsRaw = is_array($raw['sections'] ?? null) ? $raw['sections'] : [];
        $sectionKeys = [
            'show_admissions',
            'show_stats',
            'show_about',
            'show_principal',
            'show_features',
            'show_programs',
            'show_curriculum_stages',
            'show_testimonials',
            'show_announcements',
            'show_contact'
        ];
        $sections = [];
        foreach ($sectionKeys as $sk) {
            $sections[$sk] = array_key_exists($sk, $sectionsRaw) ? (bool)$sectionsRaw[$sk] : true;
        }

        $allowedOrder = ['stats', 'about', 'features', 'programs', 'testimonials', 'announcements', 'contact'];
        $sectionOrder = [];
        if (is_array($raw['section_order'] ?? null)) {
            foreach ($raw['section_order'] as $secId) {
                $cleanSec = strtolower(trim((string)$secId));
                if (in_array($cleanSec, $allowedOrder, true) && !in_array($cleanSec, $sectionOrder, true)) {
                    $sectionOrder[] = $cleanSec;
                }
            }
        }
        foreach ($allowedOrder as $secId) {
            if (!in_array($secId, $sectionOrder, true)) {
                $sectionOrder[] = $secId;
            }
        }

        $stats = [];
        if (is_array($raw['stats'] ?? null)) {
            foreach (array_slice($raw['stats'], 0, 6) as $st) {
                if (!is_array($st)) continue;
                $v = $this->truncateStr((string)($st['value'] ?? ''), 40);
                $l = $this->truncateStr((string)($st['label'] ?? ''), 80);
                if ($v === '' && $l === '') continue;
                $stats[] = [
                    'value' => $v,
                    'label' => $l,
                ];
            }
        }

        $features = [];
        if (is_array($raw['features'] ?? null)) {
            foreach (array_slice($raw['features'], 0, 8) as $ft) {
                if (!is_array($ft)) continue;
                $icon = trim((string)($ft['icon'] ?? 'fa-solid fa-star'));
                if (!preg_match('/^fa-(solid|regular|brands)\s+fa-[a-z0-9-]+$/', $icon)) {
                    $icon = 'fa-solid fa-star';
                }
                $t = $this->truncateStr((string)($ft['title'] ?? ''), 120);
                $d = $this->sanitizeRichHtml((string)($ft['description'] ?? ''), 1800);
                $b = $this->truncateStr((string)($ft['badge'] ?? ''), 40);
                if ($t === '' && $d === '') continue;
                $features[] = [
                    'icon'        => $icon,
                    'title'       => $t,
                    'description' => $d,
                    'badge'       => $b,
                ];
            }
        }

        $programs = [];
        if (is_array($raw['programs'] ?? null)) {
            foreach (array_slice($raw['programs'], 0, 8) as $pr) {
                if (!is_array($pr)) continue;
                $icon = trim((string)($pr['icon'] ?? 'fa-solid fa-book-open'));
                if (!preg_match('/^fa-(solid|regular|brands)\s+fa-[a-z0-9-]+$/', $icon)) {
                    $icon = 'fa-solid fa-book-open';
                }
                $t = $this->truncateStr((string)($pr['title'] ?? ''), 120);
                $d = $this->sanitizeRichHtml((string)($pr['description'] ?? ''), 1800);
                if ($t === '' && $d === '') continue;
                $programs[] = [
                    'icon'        => $icon,
                    'title'       => $t,
                    'description' => $d,
                ];
            }
        }

        $testimonials = [];
        if (is_array($raw['testimonials'] ?? null)) {
            foreach (array_slice($raw['testimonials'], 0, 6) as $tm) {
                if (!is_array($tm)) continue;
                $q = $this->sanitizeRichHtml((string)($tm['quote'] ?? ''), 2000);
                $a = $this->truncateStr((string)($tm['author'] ?? ''), 100);
                $r = $this->truncateStr((string)($tm['role'] ?? ''), 100);
                $rating = (int)($tm['rating'] ?? 5);
                if ($rating < 1 || $rating > 5) $rating = 5;
                if ($q === '' && $a === '') continue;
                $testimonials[] = [
                    'quote'  => $q,
                    'author' => $a,
                    'role'   => $r,
                    'rating' => $rating,
                ];
            }
        }

        $announcements = [];
        if (is_array($raw['announcements'] ?? null)) {
            foreach (array_slice($raw['announcements'], 0, 6) as $an) {
                if (!is_array($an)) continue;
                $tag = $this->truncateStr((string)($an['tag'] ?? 'Notice'), 40);
                $t = $this->truncateStr((string)($an['title'] ?? ''), 140);
                $s = $this->sanitizeRichHtml((string)($an['summary'] ?? ''), 1800);
                if ($t === '' && $s === '') continue;
                $announcements[] = [
                    'tag'     => $tag,
                    'title'   => $t,
                    'summary' => $s,
                ];
            }
        }

        return [
            'is_published'           => (bool)($raw['is_published'] ?? false),
            'preset'                 => $preset,
            'accent_color'           => $accent,
            'secondary_accent_color' => $secondaryAccent,
            'color_mode'             => $colorMode,
            'surface_shade'          => $surfaceShade,
            'font_pairing'           => $fontPairing,
            'font_scale'             => $fontScale,
            'border_radius'          => $borderRadius,
            'hero_layout'            => $heroLayout,
            'hero_pattern'           => $heroPattern,
            'card_elevation'         => $cardElevation,
            'card_border_style'      => $cardBorderStyle,
            'card_hover_effect'      => $cardHoverEffect,
            'card_padding'           => $cardPadding,
            'card_icon_style'        => $cardIconStyle,
            'section_spacing'        => $sectionSpacing,
            'section_divider'        => $sectionDivider,
            'section_backgrounds'    => $sectionBackgrounds,
            'button_style'           => $buttonStyle,
            'button_radius'          => $buttonRadius,
            'heading_weight'         => $headingWeight,
            'footer_style'           => $footerStyle,
            'navbar_style'           => $navbarStyle,
            'hero_image_data_url'    => $heroImg,
            'hero_eyebrow'        => $str('hero_eyebrow', 120),
            'hero_title'          => $str('hero_title', 180),
            'hero_subtitle'       => $rich('hero_subtitle', 1500),
            'primary_cta_label'   => $str('primary_cta_label', 60),
            'secondary_cta_label' => $str('secondary_cta_label', 60),
            'about_heading'       => $str('about_heading', 160),
            'about_text'          => $rich('about_text', 6000),
            'principal_quote'     => $rich('principal_quote', 2500),
            'principal_name'      => $str('principal_name', 100),
            'principal_title'     => $str('principal_title', 100),
            'admissions_open'     => (bool)($raw['admissions_open'] ?? false),
            'admissions_title'    => $str('admissions_title', 120),
            'admissions_note'     => $rich('admissions_note', 2000),
            'admissions_cta'      => $str('admissions_cta', 60),
            'contact_heading'     => $str('contact_heading', 140),
            'contact_hours'       => $str('contact_hours', 160),
            'contact_address'     => $str('contact_address', 240),
            'contact_phone'       => $str('contact_phone', 80),
            'contact_email'       => $str('contact_email', 120),
            'footer_note'         => $rich('footer_note', 800),
            'sections'            => $sections,
            'section_order'       => $sectionOrder,
            'stats'               => $stats,
            'features'            => $features,
            'programs'            => $programs,
            'testimonials'        => $testimonials,
            'announcements'       => $announcements,
        ];
    }
}
