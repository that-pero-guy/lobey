<?php
declare(strict_types=1);

require_once __DIR__ . '/../src/Core/Autoloader.php';

use Lobey\Core\Autoloader;
use Lobey\Core\AIEducationalEngine;
use Lobey\Core\Env;
use Lobey\Core\JwtStateless;
use Lobey\Core\Mailer;
use Lobey\Core\PermissionGuard;
use Lobey\Core\PlanEntitlementGuard;
use Lobey\Core\PresenceService;
use Lobey\Core\RateLimiter;
use Lobey\Core\RbacGuard;
use Lobey\Core\TenantContext;
use Lobey\Core\AIUsageTracker;
use Lobey\Core\ResponseCache;
use Lobey\Database\Phase7Migrator;
use Lobey\Database\Phase8Migrator;
use Lobey\Database\Phase9Migrator;
use Lobey\Database\Phase10Migrator;
use Lobey\Database\Phase11Migrator;
use Lobey\Database\Phase12Migrator;
use Lobey\Database\Phase13Migrator;
use Lobey\Database\Phase14Migrator;
use Lobey\Database\Phase15Migrator;
use Lobey\Database\Phase16SingleTenantBursaryMigrator;
use Lobey\Database\TenantDB;
use Lobey\Modules\Academics\ReportCardRenderer;
use Lobey\Modules\Academics\SyncProcessor;
use Lobey\Modules\Bursary\BursaryController;
use Lobey\Modules\Bursary\CompanyPaystackService;
use Lobey\Modules\Bursary\PaystackPlugin;
use Lobey\Modules\Bursary\TokenPurchaseService;
use Lobey\Modules\Bursary\WebhookHandler;
use Lobey\Modules\Marketplace\PluginVaultService;
use Lobey\Modules\Migration\AiConfigExecutor;
use Lobey\Modules\Migration\AiMigrationAdvisor;
use Lobey\Modules\Migration\DataPortabilityService;
use Lobey\Modules\Migration\MigrationService;
use Lobey\Modules\Migration\TenantExportService;
use Lobey\Modules\Settings\TenantConfigService;
use Lobey\Modules\Superadmin\SuperadminService;
use Lobey\Modules\Support\SupportRelayService;
use Lobey\Modules\Workflows\WorkflowEngine;

Autoloader::register();
Env::load(__DIR__ . '/../.env');

$rawPath = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
$uri = $rawPath !== '/' ? rtrim($rawPath, '/') : '/';
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

// Hard guard: never allow .php in URL paths
if (str_ends_with(strtolower($uri), '.php')) {
    http_response_code(404);
    exit('Not Found');
}

const LOBEY_OS_KERNEL_VERSION = 'v131';

function lobey_uuid_v4(): string {
    $bytes = random_bytes(16);
    $bytes[6] = chr((ord($bytes[6]) & 0x0f) | 0x40);
    $bytes[8] = chr((ord($bytes[8]) & 0x3f) | 0x80);
    return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($bytes), 4));
}

/**
 * Lean Payload Serialization helper:
 * Strips internal fields (like password_hash, offline_pin_hash, encrypted_credentials)
 * before json_encode to eliminate sensitive data exposure and reduce payload size.
 */
function lobey_strip_internal_fields(mixed $data, array $preserveKeys = []): mixed {
    return \Lobey\Core\PayloadSerializer::stripInternalFields($data, $preserveKeys);
}

/**
 * Client-safe exception message: domain/validation exceptions keep their message,
 * while database/engine errors are logged server-side and replaced by a generic one.
 */
function lobey_public_error(Throwable $e, string $generic = 'An internal error occurred. Please try again.'): string {
    if ($e instanceof PDOException || $e instanceof Error) {
        error_log('[lobey] ' . get_class($e) . ': ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine());
        return $generic;
    }
    return $e->getMessage();
}

function lobey_json(array $payload, int $status = 200, array $preserveKeys = []): never {
    while (ob_get_level() > 0) {
        ob_end_clean();
    }
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo \Lobey\Core\PayloadSerializer::toJson($payload, JSON_UNESCAPED_SLASHES, $preserveKeys);
    exit;
}

/**
 * Require an authenticated non-student, non-parent staff operator for tenant endpoints.
 */
function lobey_require_staff_actor(
    PDO $pdo,
    string $tid,
    string $masterKey,
    array $body = [],
    string $unauthMsg = 'Authenticated staff operator required.',
    bool $forbidSupportReadOnly = false
): array {
    $actor = \Lobey\Core\RbacGuard::resolveActor($pdo, $tid, $masterKey, $body);
    if (!$actor) {
        lobey_json(['error' => $unauthMsg], 401);
    }
    if (in_array(strtolower((string)($actor['role'] ?? '')), ['student', 'parent'], true)) {
        lobey_json(['error' => 'This action is restricted to authorized school staff.'], 403);
    }
    if ($forbidSupportReadOnly && !empty($actor['is_support_read_only'])) {
        lobey_json(['error' => 'Support read-only audit sessions cannot perform mutations.'], 403);
    }
    return $actor;
}

/**
 * Authorize report card viewing/downloading for students, parents, and scoped staff.
 *
 * @return array{0: array, 1: string, 2: string, 3: string, 4: string, 5: ?string}
 */
function lobey_authorize_report_card(
    PDO $pdo,
    string $tid,
    string $masterKey,
    array $query,
    string $unauthMsg
): array {
    $actor = \Lobey\Core\RbacGuard::resolveActor($pdo, $tid, $masterKey, $query);
    if (!$actor) {
        lobey_json(['error' => $unauthMsg], 401);
    }
    $rawPrintMode = (string)($query['mode'] ?? 'single');
    $mode = in_array($rawPrintMode, ['single', 'bulk', 'broadsheet'], true) ? $rawPrintMode : 'single';
    $classArmId = trim((string)($query['class_arm_id'] ?? ''));
    $academicYear = trim((string)($query['academic_year'] ?? '2026/2027'));
    $termLabel = trim((string)($query['term_label'] ?? 'First Term'));
    $studentId = trim((string)($query['student_id'] ?? '')) ?: null;

    $role = strtolower((string)($actor['role'] ?? ''));
    if (in_array($role, ['student', 'parent'], true)) {
        if ($mode !== 'single' || $studentId === null) {
            lobey_json(['error' => 'Students and parents may only view their own individual report card.'], 403);
        }
        $linkedIds = array_values(array_filter(array_map('strval', (array)($actor['linked_student_ids'] ?? []))));
        $ownsStudent = in_array($studentId, $linkedIds, true);
        if (!$ownsStudent) {
            $code = trim((string)($actor['staff_or_student_code'] ?? ''));
            $gname = trim((string)($actor['full_name'] ?? ''));
            $orConds = [];
            $params = [':tid' => $tid, ':sid' => $studentId];
            if ($code !== '') {
                $orConds[] = 'admission_no = :code';
                $params[':code'] = $code;
            }
            if ($gname !== '') {
                $orConds[] = 'LOWER(guardian_name) = LOWER(:gname)';
                $params[':gname'] = $gname;
            }
            if (!empty($orConds)) {
                $ownStmt = $pdo->prepare(
                    "SELECT id FROM students WHERE tenant_id = :tid AND is_deleted = 0 AND id = :sid AND (" . implode(' OR ', $orConds) . ") LIMIT 1"
                );
                $ownStmt->execute($params);
                $ownsStudent = (bool)$ownStmt->fetchColumn();
            }
        }
        if (!$ownsStudent) {
            lobey_json(['error' => 'Access denied: you may only view report cards for your linked student profile.'], 403);
        }
    } elseif (!in_array($role, ['school_owner', 'platform_superadmin'], true)) {
        $eff = \Lobey\Core\PermissionGuard::resolveEffectivePermissions($pdo, $tid, $actor);
        $matrix = $eff['permissions_matrix'] ?? [];
        $pages = is_array($matrix['pages'] ?? null) ? $matrix['pages'] : [];
        if (empty($pages['academics.report_cards']) && empty($pages['academics.gradebook'])) {
            lobey_json(['error' => 'Your role does not have permission to view report cards.'], 403);
        }
        $scope = (string)($matrix['scope'] ?? 'all');
        if ($classArmId !== '' && $scope !== 'all') {
            $assignedArms = array_map('strval', (array)($eff['assigned_class_arms'] ?? []));
            if (!in_array($classArmId, $assignedArms, true)) {
                lobey_json(['error' => 'Access denied: class arm is outside your assigned academic scope.'], 403);
            }
        }
    }

    if ($classArmId === '') {
        lobey_json(['error' => 'class_arm_id query parameter is required.'], 422);
    }

    return [$actor, $mode, $classArmId, $academicYear, $termLabel, $studentId];
}

try {
    $dsn = sprintf(
        'mysql:host=%s;dbname=%s;charset=utf8mb4',
        Env::get('DB_HOST', '127.0.0.1'),
        Env::get('DB_NAME', 'lobey_os')
    );
    $pdo = new PDO($dsn, Env::get('DB_USER', 'root'), Env::get('DB_PASS', ''), [
        PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES   => false,
        PDO::ATTR_PERSISTENT         => strtolower((string)Env::get('DB_PERSISTENT', 'false')) === 'true',
    ]);
} catch (Throwable $e) {
    if (str_starts_with($uri, '/api/v1/')) {
        lobey_json(['status' => 'error', 'error' => 'Database connection unavailable. Check MySQL service and .env settings.'], 503);
    }
    http_response_code(503);
    exit('Database unavailable. Please ensure MySQL is running and the lobey_os schema is imported.');
}

$rawBaseDomain = Env::get('APP_BASE_DOMAIN', 'lobey.local');
$baseDomain = rtrim(preg_replace('#^https?://#i', '', strtolower(trim($rawBaseDomain))) ?? '', '/') ?: 'lobey.local';
$masterKey = Env::get('APP_MASTER_KEY');
$scheme = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') ? 'https' : 'http';

$contextResolver = new TenantContext($pdo, $baseDomain);
$resolved = $contextResolver->resolveFromHost($_SERVER['HTTP_HOST'] ?? $baseDomain);

// Persist or clear localhost dev tenant cookie so background /api/ calls automatically know the active workspace
$hostLower = strtolower(explode(':', $_SERVER['HTTP_HOST'] ?? '')[0]);
if ($hostLower === 'localhost' || $hostLower === '127.0.0.1') {
    if (isset($_GET['school']) || isset($_GET['tenant'])) {
        $reqSub = strtolower(trim((string)($_GET['school'] ?? $_GET['tenant'])));
        if ($reqSub === 'none' || $reqSub === '') {
            setcookie('lobey_dev_tenant', '', time() - 3600, '/');
        } elseif ($resolved['mode'] === 'tenant_verified' && !empty($resolved['tenant']['subdomain'])) {
            setcookie('lobey_dev_tenant', (string)$resolved['tenant']['subdomain'], time() + (86400 * 30), '/');
        }
    }
}

// ============================================================================
// API ROUTES (/api/v1/*)
// ============================================================================
if (str_starts_with($uri, '/api/v1/')) {
    @ini_set('display_errors', '0');
    @ini_set('html_errors', '0');
    if (ob_get_level() === 0) {
        ob_start();
    }
    header('Content-Type: application/json');

    // Helper: Resolve optional authenticated operator ID from JWT or request payload
    $resolveOperatorId = static function (array $body = []) use ($masterKey): string {
        $token = JwtStateless::extractBearerToken();
        if ($token) {
            try {
                $claims = JwtStateless::verify($token, $masterKey);
                if (!empty($claims['sub'])) {
                    return (string)$claims['sub'];
                }
            } catch (Throwable) {
                // Shared terminal PIN sessions may operate without a personal JWT
            }
        }
        return (string)($body['operator_id'] ?? $body['recorded_by'] ?? 'terminal');
    };

    $token = JwtStateless::extractBearerToken();
    $requestClaims = null;
    if ($token) {
        try {
            $requestClaims = JwtStateless::verify($token, $masterKey);
        } catch (Throwable) {}
    }

    // Hard Tenant Boundary Isolation: Reject any token belonging to a different tenant
    if (
        $resolved['mode'] === 'tenant_verified' &&
        $requestClaims !== null &&
        !empty($requestClaims['tenant_id']) &&
        empty($requestClaims['is_impersonating']) &&
        ($requestClaims['role'] ?? '') !== 'platform_superadmin' &&
        $requestClaims['tenant_id'] !== $resolved['tenant']['id']
    ) {
        PermissionGuard::logAudit(
            $pdo,
            $resolved['tenant']['id'],
            (string)($requestClaims['email'] ?? $requestClaims['sub'] ?? 'token'),
            'rbac_tenant_mismatch',
            [
                'token_tenant'  => $requestClaims['tenant_id'],
                'target_tenant' => $resolved['tenant']['id'],
                'target_uri'    => $uri,
            ]
        );
        lobey_json(['error' => 'Tenant boundary mismatch. Token belongs to another institution.'], 403);
    }

    // Backend Sync Guard (PermissionGuard.php): strictly reject POST, PUT, DELETE, and /api/v1/sync requests if is_impersonating flag is present
    PermissionGuard::assertNotImpersonatingWrite($requestClaims, $method, $uri);

    // Block all tenant mutations if request is running inside a Read-Only Support Impersonation Session
    if ($resolved['mode'] === 'tenant_verified' && $method === 'POST' && !str_starts_with($uri, '/api/v1/auth/')) {
        PermissionGuard::denyIfSupportReadOnly($pdo, $resolved['tenant']['id'], $requestClaims);
    }

    // 0. Support Impersonation Session Verification (for ?support_token= on tenant subdomains)
    if ($uri === '/api/v1/support/verify-session' && $method === 'GET') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant required.'], 403);
        }
        $session = PermissionGuard::resolveSupportSession($pdo, $resolved['tenant']['id']);
        if (!$session) {
            lobey_json(['error' => 'Support session token is invalid or expired.'], 401);
        }
        $isReadOnly = (int)($session['read_only'] ?? 1) === 1;
        $isOverride = !$isReadOnly;

        lobey_json([
            'status'          => 'active',
            'support_session' => [
                'admin_email'  => $session['admin_email'],
                'read_only'    => $isReadOnly,
                'control_mode' => $isReadOnly ? 'read_only' : 'full_control',
                'expires_at'   => $session['expires_at'],
            ],
            'operator' => [
                'id'                   => 'support_' . $session['admin_id'],
                'tenant_id'            => $resolved['tenant']['id'],
                'full_name'            => $isOverride ? 'Superadmin (' . $session['admin_email'] . ')' : 'Support Audit (' . $session['admin_email'] . ')',
                'email'                => $session['admin_email'],
                'code'                 => $isOverride ? 'SUP-OVERRIDE' : 'SUP-AUDIT',
                'role'                 => 'school_owner',
                'role_name'            => $isOverride ? 'Superadmin (Full Control Override)' : 'Support Audit (Read-Only)',
                'is_support_read_only' => $isReadOnly,
                'is_support_override'  => $isOverride,
                'permissions'          => RbacGuard::defaultPermissionsForRole('school_owner'),
                'permissions_matrix'   => [
                    'pages'      => array_fill_keys(array_keys(PermissionGuard::PAGES), true),
                    'data_rules' => [
                        'scope'   => 'all',
                        'actions' => [
                            'can_create'             => $isOverride,
                            'can_edit'               => $isOverride,
                            'can_edit_locked_terms'  => $isOverride,
                            'can_delete'             => $isOverride,
                            'can_export_print'       => true,
                            'mask_financial_figures' => false,
                        ],
                    ],
                ],
                'assigned_class_arms' => [],
                'assigned_subjects'   => [],
                'unlocked_at'         => (int)round(microtime(true) * 1000),
            ],
        ]);
    }

    // 1. Tenant Offline Bootstrap (App Shell + Curriculum + Academic & Bursary Snapshots)
    if ($uri === '/api/v1/bootstrap' && $method === 'GET') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['status' => 'blocked', 'reason' => $resolved['mode']], 403);
        }

        Phase7Migrator::ensure($pdo);
        Phase8Migrator::ensure($pdo);
        Phase9Migrator::ensure($pdo);
        Phase10Migrator::ensure($pdo);
        Phase11Migrator::ensure($pdo);
        Phase12Migrator::ensure($pdo);
        Phase14Migrator::ensure($pdo);
        Phase15Migrator::ensure($pdo);
        $t = $resolved['tenant'];
        $tenantDb = new TenantDB($pdo, $t['id']);
        $tid = $tenantDb->getTenantId();
        $vault = new PluginVaultService($tenantDb, $masterKey);
        $presenceMap = PresenceService::getTenantPresenceMap($pdo, $tid);

        $tenantRoles = PermissionGuard::ensureDefaultRolesForTenant($pdo, $tid);
        $rolesById = [];
        foreach ($tenantRoles as $tr) {
            $rolesById[$tr['id']] = $tr;
        }
        $scopesByUser = PermissionGuard::fetchAcademicScopesByUser($pdo, $tid);

        $staffStmt = $pdo->prepare("
            SELECT id, full_name, email, staff_or_student_code, role, role_id, offline_pin_hash, permissions_json
            FROM users
            WHERE tenant_id = :tid AND is_active = 1 AND is_deleted = 0
              AND role IN ('school_owner', 'principal', 'bursar', 'teacher')
            ORDER BY full_name ASC
        ");
        $staffStmt->execute([':tid' => $tid]);
        $staffList = array_map(static function (array $row) use ($pdo, $tid, $rolesById, $scopesByUser, $presenceMap): array {
            $perm = RbacGuard::resolveUserPermissions($row);
            $eff = PermissionGuard::resolveEffectivePermissions($pdo, $tid, $row, $rolesById, $scopesByUser);
            $p = $presenceMap[$row['id']] ?? null;
            $row['resolved_permissions'] = $perm['flags'];
            $row['role_id'] = $eff['role_id'];
            $row['role_name'] = $eff['role_name'];
            $row['permissions_matrix'] = $eff['permissions_matrix'];
            $row['assigned_class_arms'] = $eff['assigned_class_arms'];
            $row['assigned_subjects'] = $eff['assigned_subjects'];
            $row['academic_scopes'] = $eff['academic_scopes'];
            $row['profile'] = $perm['profile'];
            $row['presence_status'] = $p['active_status'] ?? 'offline';
            $row['last_heartbeat_at'] = $p['last_heartbeat_at'] ?? null;
            return $row;
        }, $staffStmt->fetchAll());

        $platformBanners = SuperadminService::getActiveBannersForTenant(
            $pdo,
            (string)($t['plan_slug'] ?? 'starter'),
            (string)($t['curriculum_region'] ?? '')
        );

        $customAcademic = !empty($t['custom_academic_config'])
            ? (json_decode($t['custom_academic_config'], true) ?: [])
            : [];
        $defaultAssessment = json_decode($t['assessment_schema'], true);
        $resolvedAssessments = !empty($customAcademic['columns'])
            ? ['columns' => $customAcademic['columns'], 'total' => (int)($customAcademic['total'] ?? 100)]
            : $defaultAssessment;

        $defaultGrading = json_decode($t['grading_scale'], true) ?: [];
        $resolvedGrading = !empty($customAcademic['grading_scale']) && is_array($customAcademic['grading_scale'])
            ? $customAcademic['grading_scale']
            : $defaultGrading;

        $defaultCalendar = json_decode($t['calendar_structure'], true) ?: ['periods' => 3, 'labels' => ['First Term', 'Second Term', 'Third Term']];
        $customCalendar = is_array($customAcademic['calendar'] ?? null) ? $customAcademic['calendar'] : [];
        $resolvedCalendar = array_merge([
            'current_session'        => '2026/2027',
            'active_term'            => ($customCalendar['labels'][0] ?? $defaultCalendar['labels'][0] ?? 'First Term'),
            'pass_mark'              => 50,
            'allow_teacher_override' => false,
            'show_positions'         => true,
            'show_class_average'     => true,
            'next_term_begins'       => '',
        ], $defaultCalendar, $customCalendar);

        $availableCurricula = $pdo->query("SELECT id, code, name, region FROM curriculum_presets ORDER BY name ASC")->fetchAll();

        lobey_json([
            'status'         => 'ok',
            'server_time_ms' => (int)round(microtime(true) * 1000),
            'tenant'         => [
                'id'                => $t['id'],
                'subdomain'         => $t['subdomain'],
                'school_name'       => $t['school_name'],
                'theme'             => json_decode($t['theme_config'] ?? '{}', true) ?: [],
                'plan'              => [
                    'slug'                => $t['plan_slug'] ?? 'starter',
                    'name'                => $t['plan_name'] ?? 'Starter',
                    'effective_slug'      => $t['plan_entitlement']['effective_plan_slug'] ?? ($t['plan_slug'] ?? 'starter'),
                    'effective_name'      => $t['plan_entitlement']['effective_plan_name'] ?? ($t['plan_name'] ?? 'Starter'),
                    'tagline'             => $t['plan_tagline'] ?? '',
                    'price_termly'        => (float)($t['plan_price_termly'] ?? 0),
                    'annual_discount_pct' => max(0, min(50, (int)($t['plan_annual_discount_pct'] ?? 10))),
                    'currency'            => $t['plan_currency'] ?? 'NGN',
                    'billing_cycle'       => in_array(($rawCycle = (string)($t['billing_cycle'] ?? 'termly')), ['termly', 'annual'], true) ? $rawCycle : 'termly',
                    'plan_expires_at'     => $t['plan_expires_at'] ?? null,
                    'plan_updated_at'     => $t['plan_updated_at'] ?? null,
                    'is_expired'          => (bool)($t['plan_entitlement']['is_expired'] ?? false),
                    'plan_status'         => $t['plan_entitlement']['plan_status'] ?? 'active',
                    'days_remaining'      => $t['plan_entitlement']['days_remaining'] ?? null,
                    'revoked_modules'     => $t['revoked_modules'] ?? [],
                    'badge_label'         => $t['plan_badge_label'] ?? null,
                    'max_students'        => isset($t['plan_max_students']) && $t['plan_max_students'] !== null ? (int)$t['plan_max_students'] : null,
                    'allowed_modules'     => $t['plan_allowed_modules'] ?? (json_decode($t['plan_allowed_modules_json'] ?? '[]', true) ?: []),
                    'highlights'          => json_decode($t['plan_highlights_json'] ?? '[]', true) ?: [],
                ],
                'revoked_modules'   => $t['revoked_modules'] ?? [],
                'document_branding' => json_decode($t['document_branding_json'] ?? '{}', true) ?: [],
                'website_config'    => json_decode($t['website_config_json'] ?? '{}', true) ?: [],
                'general_config'    => is_array($customAcademic['general'] ?? null) ? $customAcademic['general'] : [],
                'controls_suite'    => TenantConfigService::normalizeControlsSuite(is_array($customAcademic['controls_suite'] ?? null) ? $customAcademic['controls_suite'] : []),
                'student_subject_enrollments' => (new TenantConfigService($tenantDb))->listSubjectEnrollments(),
                'onboarding_status' => is_array($customAcademic['onboarding_status'] ?? null)
                    ? $customAcademic['onboarding_status']
                    : ['completed' => false],
                'academic_structure'=> [
                    'sections'         => $customAcademic['sections'] ?? [],
                    'promotion_matrix' => $customAcademic['promotion_matrix'] ?? [],
                ],
                'curriculum'        => [
                    'preset_id'           => $t['curriculum_preset_id'] ?? null,
                    'code'                => $t['curriculum_code'],
                    'name'                => $t['curriculum_name'],
                    'calendar'            => $resolvedCalendar,
                    'default_calendar'    => $defaultCalendar,
                    'levels'              => json_decode($t['level_hierarchy'], true),
                    'assessments'         => $resolvedAssessments,
                    'default_assessments' => $defaultAssessment,
                    'is_custom_weights'   => !empty($customAcademic['columns']),
                    'grading'             => $resolvedGrading,
                    'default_grading'     => $defaultGrading,
                    'is_custom_grading'   => !empty($customAcademic['grading_scale']),
                ],
                'available_curricula'   => $availableCurricula,
                'tenant_roles'          => $tenantRoles,
                'platform_banners'      => $platformBanners,
                'modules'               => $t['installed_modules'],
                'marketplace_catalog'   => $vault->listCatalogForTenant(),
                'module_integrations'   => (new WorkflowEngine($pdo, $masterKey))->getModuleIntegrationsMap(),
                'shared_terminal_staff' => $staffList,
                'academic_snapshot'     => [
                    'class_arms'          => $tenantDb->fetchDelta('class_arms', 0, 500),
                    'subjects'            => $tenantDb->fetchDelta('subjects', 0, 500),
                    'students'            => $tenantDb->fetchDelta('students', 0, 5000),
                    'assessments'         => $tenantDb->fetchDelta('assessments', 0, 10000),
                    'attendance_logs'     => $tenantDb->fetchDelta('attendance_logs', 0, 5000),
                    'report_card_remarks' => $tenantDb->fetchDelta('report_card_remarks', 0, 5000),
                    'cbt_exams'           => $tenantDb->fetchDelta('cbt_exams', 0, 500),
                    'cbt_attempts'        => $tenantDb->fetchDelta('cbt_attempts', 0, 5000),
                    'terminal_devices'    => $tenantDb->fetchDelta('terminal_devices', 0, 100),
                ],
                'bursary_snapshot'      => [
                    'fee_structures'             => $tenantDb->fetchDelta('fee_structures', 0, 1000),
                    'bursary_ledger_entries'     => $tenantDb->fetchDelta('bursary_ledger_entries', 0, 10000),
                    'bursary_document_templates' => $tenantDb->fetchDelta('bursary_document_templates', 0, 200),
                ],
                'terminal_devices'      => $tenantDb->fetchDelta('terminal_devices', 0, 200),
            ],
        ], 200, ['offline_pin_hash']);
    }

    // 2. Superadmin & Landing Page Overview
    if ($uri === '/api/v1/superadmin/overview' && $method === 'GET') {
        header('Cache-Control: public, max-age=30, stale-while-revalidate=300');
        $cacheKey = 'platform-overview:v131:' . hash('sha256', $baseDomain);
        $cachedOverview = ResponseCache::get($cacheKey);
        if (is_array($cachedOverview)) {
            lobey_json($cachedOverview);
        }
        Phase8Migrator::ensure($pdo);
        $curricula = $pdo->query("SELECT id, code, name, region, calendar_structure, level_hierarchy, assessment_schema, grading_scale FROM curriculum_presets ORDER BY name ASC")->fetchAll();
        $hierarchy = PlanEntitlementGuard::getPlanHierarchy($pdo);
        $modules = $pdo->query("SELECT slug, name, category, description, is_core_mandatory, min_plan_slug FROM marketplace_modules ORDER BY is_core_mandatory DESC, name ASC")->fetchAll();
        foreach ($modules as &$m) {
            $minSlug = strtolower(trim((string)($m['min_plan_slug'] ?? 'starter')));
            $m['min_plan_slug'] = $minSlug;
            $m['min_plan_name'] = $hierarchy[$minSlug]['name'] ?? ucfirst($minSlug);
            $m['min_plan_rank'] = ((int)($m['is_core_mandatory'] ?? 0) === 1) ? 1 : ($hierarchy[$minSlug]['rank'] ?? 1);
        }
        unset($m);

        $rawPlans = $pdo->query("SELECT * FROM subscription_plans WHERE COALESCE(is_public, 1) = 1 ORDER BY sort_order ASC, price_termly ASC")->fetchAll();
        $plans = array_map(static function (array $p) use ($pdo): array {
            $hier = PlanEntitlementGuard::resolveHierarchicalModulesForPlan($pdo, (string)$p['slug']);
            return [
                'slug'                   => $p['slug'],
                'name'                   => $p['name'],
                'tagline'                => $p['tagline'] ?? '',
                'price_termly'           => (float)($p['price_termly'] ?? 0),
                'annual_discount_pct'    => max(0, min(50, (int)($p['annual_discount_pct'] ?? 10))),
                'currency'               => $p['currency'] ?? 'NGN',
                'max_students'           => $p['max_students'] !== null ? (int)$p['max_students'] : null,
                'tier_rank'              => $hier['tier_rank'],
                'allowed_modules'        => $hier['allowed_modules'],
                'inherited_modules'      => $hier['inherited_modules'],
                'tier_exclusive_modules' => $hier['tier_exclusive_modules'],
                'highlights'             => json_decode((string)($p['highlights_json'] ?? '[]'), true) ?: [],
                'sort_order'             => (int)($p['sort_order'] ?? 1),
                'is_featured'            => (int)($p['is_featured'] ?? 0) === 1,
                'badge_label'            => $p['badge_label'] ?? null,
            ];
        }, $rawPlans);
        $tenantStmt = $pdo->prepare("
            SELECT t.id, t.subdomain, t.school_name, t.verification_status, t.created_at, c.code AS curriculum_code, c.name AS curriculum_name
            FROM tenants t
            JOIN curriculum_presets c ON t.curriculum_preset_id = c.id
            WHERE t.verification_status = 'verified'
            ORDER BY t.created_at DESC
            LIMIT 100
        ");
        $tenantStmt->execute();
        $tenants = $tenantStmt->fetchAll();

        $overview = [
            'base_domain' => $baseDomain,
            'scheme'      => $scheme,
            'curricula'   => $curricula,
            'modules'     => $modules,
            'plans'       => $plans,
            'tenants'     => $tenants,
        ];
        ResponseCache::set($cacheKey, $overview, 60);
        lobey_json($overview);
    }

    // 2b. Real-Time Subdomain Availability & Format Check (For /register Step 1)
    if ($uri === '/api/v1/auth/check-subdomain' && $method === 'GET') {
        $rawSub = strtolower(trim((string)($_GET['subdomain'] ?? '')));
        $reserved = ['www', 'admin', 'api', 'app', 'mail', 'ftp', 'cpanel', 'webmail', 'smtp', 'support', 'billing', 'status', 'docs', 'lobey', 'root', 'system', 'auth', 'login', 'register', 'verify'];

        if (!preg_match('/^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/', $rawSub) || strlen($rawSub) < 2) {
            lobey_json([
                'available' => false,
                'valid'     => false,
                'subdomain' => $rawSub,
                'reason'    => 'Use 2-40 lowercase letters, numbers, or hyphens (cannot start or end with a hyphen).',
            ]);
        }

        if (in_array($rawSub, $reserved, true)) {
            lobey_json([
                'available' => false,
                'valid'     => true,
                'subdomain' => $rawSub,
                'reason'    => 'This workspace address is reserved. Please choose another.',
            ]);
        }

        $stmt = $pdo->prepare("SELECT 1 FROM tenants WHERE subdomain = :sub LIMIT 1");
        $stmt->execute([':sub' => $rawSub]);
        $exists = (bool)$stmt->fetchColumn();

        lobey_json([
            'available' => !$exists,
            'valid'     => true,
            'subdomain' => $rawSub,
            'reason'    => $exists ? 'This workspace address is already taken.' : 'Workspace address is available.',
        ]);
    }

    // 3. Public Tenant Subdomain Lookup (For /login Workspace Finder & /verify Tracker)
    if ($uri === '/api/v1/auth/lookup-tenant' && $method === 'POST') {
        $body = json_decode(file_get_contents('php://input'), true) ?? [];
        $sub = preg_replace('/[^a-z0-9-]/', '', strtolower(trim((string)($body['subdomain'] ?? ''))));

        $stmt = $pdo->prepare("
            SELECT t.id, t.subdomain, t.school_name, t.verification_status, t.verified_at, t.created_at,
                   c.name AS curriculum_name, c.code AS curriculum_code
            FROM tenants t
            JOIN curriculum_presets c ON t.curriculum_preset_id = c.id
            WHERE t.subdomain = :sub
            LIMIT 1
        ");
        $stmt->execute([':sub' => $sub]);
        $tenant = $stmt->fetch();

        if (!$tenant) {
            lobey_json(['error' => 'No school workspace found with that address.'], 404);
        }

        lobey_json([
            'tenant_id'           => $tenant['id'],
            'subdomain'           => $tenant['subdomain'],
            'school_name'         => $tenant['school_name'],
            'curriculum_name'     => $tenant['curriculum_name'],
            'curriculum_code'     => $tenant['curriculum_code'],
            'verification_status' => $tenant['verification_status'],
            'verified_at'         => $tenant['verified_at'],
            'created_at'          => $tenant['created_at'],
            'workspace_url'       => "{$scheme}://{$tenant['subdomain']}.{$baseDomain}/login",
        ]);
    }

    // 4. Tenant Staff/Student/Parent Online Login (Rate-Limited + 7-Day Stateless HMAC-SHA256 JWT)
    if ($uri === '/api/v1/auth/login' && $method === 'POST') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified school workspace required.'], 403);
        }

        $body = json_decode(file_get_contents('php://input'), true) ?? [];
        $identifier = trim((string)($body['identifier'] ?? ''));
        $password = (string)($body['password'] ?? '');
        $tid = $resolved['tenant']['id'];
        $rateKey = RateLimiter::clientIp() . '|' . $tid . '|' . strtolower($identifier);
        $limiter = new RateLimiter($pdo);

        $limitState = $limiter->check('auth_login', $rateKey, 5, 900);
        if ($limitState['blocked']) {
            header('Retry-After: ' . $limitState['retry_after_sec']);
            $mins = max(1, (int)ceil($limitState['retry_after_sec'] / 60));
            lobey_json([
                'error'           => "Too many failed login attempts. Try again in {$mins} minute(s).",
                'code'            => 'RATE_LIMITED',
                'retry_after_sec' => $limitState['retry_after_sec'],
            ], 429);
        }

        Phase8Migrator::ensure($pdo);
        Phase15Migrator::ensure($pdo);
        $stmt = $pdo->prepare("
            SELECT id, tenant_id, full_name, email, staff_or_student_code, password_hash, offline_pin_hash, role, role_id, permissions_json, must_change_password
            FROM users
            WHERE tenant_id = :tid AND (email = :ident1 OR staff_or_student_code = :ident2)
              AND is_active = 1 AND is_deleted = 0
            LIMIT 1
        ");
        $stmt->execute([
            ':tid'    => $tid,
            ':ident1' => $identifier,
            ':ident2' => $identifier,
        ]);
        $user = $stmt->fetch();

        if (!$user || !password_verify($password, $user['password_hash'])) {
            $hit = $limiter->hit('auth_login', $rateKey, 5, 900, 900);
            $msg = $hit['blocked']
                ? 'Account temporarily locked after 5 failed attempts. Try again in 15 minutes.'
                : "Invalid credentials. {$hit['remaining']} attempt(s) remaining before temporary lockout.";
            lobey_json(['error' => $msg, 'remaining_attempts' => $hit['remaining']], $hit['blocked'] ? 429 : 401);
        }

        $limiter->clear('auth_login', $rateKey);
        $perm = RbacGuard::resolveUserPermissions($user);
        $eff = PermissionGuard::resolveEffectivePermissions($pdo, $tid, $user);
        $user['resolved_permissions'] = $perm['flags'];
        $user['role_id'] = $eff['role_id'];
        $user['role_name'] = $eff['role_name'];
        $user['role_slug'] = $eff['role_slug'] ?? $user['role'];
        $user['permissions_matrix'] = $eff['permissions_matrix'];
        $user['assigned_class_arms'] = $eff['assigned_class_arms'];
        $user['assigned_subjects'] = $eff['assigned_subjects'];
        $user['academic_scopes'] = $eff['academic_scopes'];
        $user['linked_student_ids'] = $perm['linked_student_ids'];
        $user['profile'] = $perm['profile'];
        $user['must_change_password'] = (int)($user['must_change_password'] ?? 0);

        $session = PresenceService::startSession($pdo, [
            'tenant_id'    => $user['tenant_id'],
            'user_id'      => $user['id'],
            'user_role'    => $user['role'],
            'auth_method'  => 'password',
            'current_path' => (string)($body['current_path'] ?? '/'),
            'device_label' => (string)($body['device_label'] ?? ''),
        ]);

        $token = JwtStateless::issue([
            'sub'                     => $user['id'],
            'user_id'                 => $user['id'],
            'sid'                     => $session['session_id'],
            'tenant_id'               => $user['tenant_id'],
            'subdomain'               => $resolved['tenant']['subdomain'],
            'role'                    => $user['role'],
            'role_id'                 => $user['role_id'],
            'role_slug'               => $user['role_slug'],
            'permissions_matrix_json' => json_encode($eff['permissions_matrix'], JSON_UNESCAPED_SLASHES),
            'must_change_password'    => $user['must_change_password'],
        ], $masterKey);

        PresenceService::setSessionCookie(
            PresenceService::TENANT_COOKIE_NAME,
            $token,
            604800,
            $scheme === 'https'
        );

        unset($user['password_hash']);
        lobey_json([
            'status'  => 'authenticated',
            'token'   => $token,
            'user'    => $user,
            'session' => $session,
        ]);
    }

    // 4b. Smart Session Status Probe (For Smart /login Page on both Tenant Subdomain & Platform Root)
    if ($uri === '/api/v1/auth/session-status' && $method === 'GET') {
        Phase8Migrator::ensure($pdo);
        Phase10Migrator::ensure($pdo);
        $nowMs = PresenceService::nowMs();

        if ($resolved['mode'] === 'tenant_verified') {
            $tid = $resolved['tenant']['id'];
            $onlineCount = PresenceService::countOnlineUsers($pdo, $tid, $nowMs);
            $token = PresenceService::extractToken(PresenceService::TENANT_COOKIE_NAME);

            if ($token) {
                try {
                    $claims = JwtStateless::verify($token, $masterKey);
                    if (($claims['tenant_id'] ?? '') === $tid && !empty($claims['sub'])) {
                        $stmt = $pdo->prepare("
                            SELECT id, tenant_id, full_name, email, staff_or_student_code, offline_pin_hash, role, role_id, permissions_json, must_change_password, is_active, is_deleted
                            FROM users
                            WHERE id = :id AND tenant_id = :tid
                            LIMIT 1
                        ");
                        $stmt->execute([':id' => (string)$claims['sub'], ':tid' => $tid]);
                        $user = $stmt->fetch();

                        if ($user && (int)$user['is_active'] === 1 && (int)$user['is_deleted'] === 0) {
                            $sid = (string)($claims['sid'] ?? '');
                            $snap = PresenceService::getSessionSnapshot($pdo, $sid !== '' ? $sid : null, (string)$user['id'], $tid);
                            if (empty($snap['revoked'])) {
                                $perm = RbacGuard::resolveUserPermissions($user);
                                $eff = PermissionGuard::resolveEffectivePermissions($pdo, $tid, $user);
                                $user['resolved_permissions'] = $perm['flags'];
                                $user['role_id'] = $eff['role_id'];
                                $user['role_name'] = $eff['role_name'];
                                $user['role_slug'] = $eff['role_slug'] ?? $user['role'];
                                $user['permissions_matrix'] = $eff['permissions_matrix'];
                                $user['assigned_class_arms'] = $eff['assigned_class_arms'];
                                $user['assigned_subjects'] = $eff['assigned_subjects'];
                                $user['academic_scopes'] = $eff['academic_scopes'];
                                $user['linked_student_ids'] = $perm['linked_student_ids'];
                                $user['profile'] = $perm['profile'];
                                $user['must_change_password'] = (int)($user['must_change_password'] ?? 0);
                                unset($user['offline_pin_hash'], $user['is_deleted']);

                                lobey_json([
                                    'authenticated'      => true,
                                    'scope'              => 'tenant',
                                    'auth_method'        => $snap['auth_method'] ?? 'password',
                                    'token'              => $token,
                                    'user'               => $user,
                                    'session'            => $snap,
                                    'online_staff_count' => $onlineCount,
                                    'server_time_ms'     => $nowMs,
                                ]);
                            }
                            PresenceService::clearSessionCookie(PresenceService::TENANT_COOKIE_NAME, $scheme === 'https');
                            lobey_json([
                                'authenticated'      => false,
                                'reason'             => 'session_revoked',
                                'online_staff_count' => $onlineCount,
                                'server_time_ms'     => $nowMs,
                            ]);
                        }
                        PresenceService::clearSessionCookie(PresenceService::TENANT_COOKIE_NAME, $scheme === 'https');
                        lobey_json([
                            'authenticated'      => false,
                            'reason'             => 'account_disabled',
                            'online_staff_count' => $onlineCount,
                            'server_time_ms'     => $nowMs,
                        ]);
                    }
                } catch (Throwable) {
                    PresenceService::clearSessionCookie(PresenceService::TENANT_COOKIE_NAME, $scheme === 'https');
                    lobey_json([
                        'authenticated'      => false,
                        'reason'             => 'session_expired',
                        'online_staff_count' => $onlineCount,
                        'server_time_ms'     => $nowMs,
                    ]);
                }
            }

            // Optional check for an active shared-terminal PIN session (verifies account is still active)
            $pinOpId = trim((string)($_SERVER['HTTP_X_LOBEY_OPERATOR'] ?? ($_GET['operator_id'] ?? '')));
            $pinSid = trim((string)($_SERVER['HTTP_X_LOBEY_SESSION'] ?? ($_GET['session_id'] ?? '')));
            if ($pinOpId !== '') {
                $stmt = $pdo->prepare("SELECT id, full_name, email, role, is_active, is_deleted FROM users WHERE id = :id AND tenant_id = :tid LIMIT 1");
                $stmt->execute([':id' => $pinOpId, ':tid' => $tid]);
                $uRow = $stmt->fetch();
                if ($uRow && (int)$uRow['is_active'] === 1 && (int)$uRow['is_deleted'] === 0) {
                    $snap = PresenceService::getSessionSnapshot($pdo, $pinSid !== '' ? $pinSid : null, (string)$uRow['id'], $tid);
                    if (empty($snap['revoked'])) {
                        lobey_json([
                            'authenticated'      => true,
                            'scope'              => 'tenant',
                            'auth_method'        => 'pin',
                            'session'            => $snap,
                            'online_staff_count' => $onlineCount,
                            'server_time_ms'     => $nowMs,
                        ]);
                    }
                }
            }

            lobey_json([
                'authenticated'      => false,
                'reason'             => 'not_signed_in',
                'online_staff_count' => $onlineCount,
                'server_time_ms'     => $nowMs,
            ]);
        }

        // Platform Root Domain: check active Office Superadmin session
        $officeToken = PresenceService::extractToken(PresenceService::OFFICE_COOKIE_NAME);
        if ($officeToken) {
            try {
                $svc = new SuperadminService($pdo, $masterKey);
                $officeAdmin = $svc->requireAuthenticatedAdmin();
                $snap = PresenceService::getSessionSnapshot(
                    $pdo,
                    ($officeAdmin['session_id'] ?? '') !== '' ? (string)$officeAdmin['session_id'] : null,
                    (string)$officeAdmin['id'],
                    null
                );
                if (empty($snap['revoked'])) {
                    lobey_json([
                        'authenticated'  => true,
                        'scope'          => 'platform_superadmin',
                        'token'          => $officeToken,
                        'admin'          => $officeAdmin,
                        'session'        => $snap,
                        'server_time_ms' => $nowMs,
                    ]);
                }
            } catch (Throwable) {
                PresenceService::clearSessionCookie(PresenceService::OFFICE_COOKIE_NAME, $scheme === 'https');
            }
        }

        lobey_json([
            'authenticated'  => false,
            'scope'          => 'platform',
            'reason'         => 'not_signed_in',
            'server_time_ms' => $nowMs,
        ]);
    }

    // 4b-2. Self-Service Initial Password & Offline PIN Setup (First-Login Security)
    if ($uri === '/api/v1/auth/change-initial-password' && $method === 'POST') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant workspace required.'], 403);
        }
        $tid = $resolved['tenant']['id'];
        $body = json_decode(file_get_contents('php://input'), true) ?? [];

        $token = PresenceService::extractToken(PresenceService::TENANT_COOKIE_NAME);
        if (!$token && !empty($_SERVER['HTTP_AUTHORIZATION'])) {
            $token = trim((string)preg_replace('/^Bearer\s+/i', '', (string)$_SERVER['HTTP_AUTHORIZATION']));
        }
        if (!$token && !empty($body['token'])) {
            $token = trim((string)$body['token']);
        }
        if (!$token) {
            lobey_json(['error' => 'Authentication token required.'], 401);
        }

        try {
            $claims = JwtStateless::verify($token, $masterKey);
        } catch (Throwable) {
            lobey_json(['error' => 'Invalid or expired session token.'], 401);
        }

        $userId = (string)($claims['sub'] ?? $claims['user_id'] ?? '');
        if ($userId === '' || ($claims['tenant_id'] ?? '') !== $tid) {
            lobey_json(['error' => 'Session does not belong to this school.'], 403);
        }

        $newPassword = (string)($body['new_password'] ?? $body['password'] ?? '');
        $newPin = preg_replace('/[^0-9]/', '', (string)($body['offline_pin'] ?? ''));

        if (strlen($newPassword) < 6) {
            lobey_json(['error' => 'Password must be at least 6 characters long.'], 422);
        }
        if ($newPin !== '' && (strlen($newPin) < 4 || strlen($newPin) > 6)) {
            lobey_json(['error' => 'Offline PIN must be 4 to 6 digits.'], 422);
        }

        $nowMs = (int)round(microtime(true) * 1000);
        $passHash = password_hash($newPassword, PASSWORD_BCRYPT);
        $pinHash = $newPin !== '' ? hash('sha256', $tid . ':' . $newPin) : null;

        if ($pinHash !== null) {
            $upd = $pdo->prepare("
                UPDATE users
                SET password_hash = :pass, offline_pin_hash = :pin, must_change_password = 0, updated_at = :now
                WHERE id = :id AND tenant_id = :tid
            ");
            $upd->execute([':pass' => $passHash, ':pin' => $pinHash, ':now' => $nowMs, ':id' => $userId, ':tid' => $tid]);
        } else {
            $upd = $pdo->prepare("
                UPDATE users
                SET password_hash = :pass, must_change_password = 0, updated_at = :now
                WHERE id = :id AND tenant_id = :tid
            ");
            $upd->execute([':pass' => $passHash, ':now' => $nowMs, ':id' => $userId, ':tid' => $tid]);
        }

        PermissionGuard::logAudit($pdo, $tid, $userId, 'auth_password_changed', [
            'has_pin_updated' => $pinHash !== null,
            'source'          => 'initial_password_reset'
        ]);

        // Re-fetch user profile and issue fresh token
        $uStmt = $pdo->prepare("SELECT * FROM users WHERE id = :id AND tenant_id = :tid LIMIT 1");
        $uStmt->execute([':id' => $userId, ':tid' => $tid]);
        $user = $uStmt->fetch();

        $perm = RbacGuard::resolveUserPermissions($user);
        $eff = PermissionGuard::resolveEffectivePermissions($pdo, $tid, $user);
        $user['resolved_permissions'] = $perm['flags'];
        $user['role_id'] = $eff['role_id'];
        $user['role_name'] = $eff['role_name'];
        $user['role_slug'] = $eff['role_slug'] ?? $user['role'];
        $user['permissions_matrix'] = $eff['permissions_matrix'];
        $user['assigned_class_arms'] = $eff['assigned_class_arms'];
        $user['assigned_subjects'] = $eff['assigned_subjects'];
        $user['academic_scopes'] = $eff['academic_scopes'];
        $user['linked_student_ids'] = $perm['linked_student_ids'];
        $user['profile'] = $perm['profile'];
        $user['must_change_password'] = 0;
        unset($user['password_hash']);

        $newToken = JwtStateless::issue([
            'sub'                     => $user['id'],
            'user_id'                 => $user['id'],
            'sid'                     => (string)($claims['sid'] ?? ''),
            'tenant_id'               => $user['tenant_id'],
            'subdomain'               => $resolved['tenant']['subdomain'],
            'role'                    => $user['role'],
            'role_id'                 => $user['role_id'],
            'role_slug'               => $user['role_slug'],
            'permissions_matrix_json' => json_encode($eff['permissions_matrix'], JSON_UNESCAPED_SLASHES),
            'must_change_password'    => 0,
        ], $masterKey);

        PresenceService::setSessionCookie(
            PresenceService::TENANT_COOKIE_NAME,
            $newToken,
            604800,
            $scheme === 'https'
        );

        lobey_json([
            'status'  => 'password_updated',
            'token'   => $newToken,
            'user'    => $user,
            'message' => 'Your personal password and offline PIN have been successfully configured.',
        ]);
    }

    // 4c. Live Active Status & Heartbeat Ping (/api/v1/auth/heartbeat)
    if ($uri === '/api/v1/auth/heartbeat' && $method === 'POST') {
        $rawBody = file_get_contents('php://input');
        $body = json_decode($rawBody ?: '{}', true) ?? [];
        Phase10Migrator::ensure($pdo);

        if ($resolved['mode'] === 'tenant_verified') {
            $tid = $resolved['tenant']['id'];
            $userId = '';
            $userRole = (string)($body['role'] ?? 'teacher');
            $authMethod = (string)($body['auth_method'] ?? 'pin');
            $sessionId = trim((string)($body['session_id'] ?? ($_SERVER['HTTP_X_LOBEY_SESSION'] ?? '')));

            $token = PresenceService::extractToken(PresenceService::TENANT_COOKIE_NAME);
            if ($token) {
                try {
                    $claims = JwtStateless::verify($token, $masterKey);
                    if (($claims['tenant_id'] ?? '') === $tid && !empty($claims['sub'])) {
                        $userId = (string)$claims['sub'];
                        $userRole = (string)($claims['role'] ?? $userRole);
                        $authMethod = 'password';
                        if ($sessionId === '' && !empty($claims['sid'])) {
                            $sessionId = (string)$claims['sid'];
                        }
                    }
                } catch (Throwable) {
                    // Fall back to explicit operator_id for offline PIN terminal sessions
                }
            }

            if ($userId === '') {
                $userId = trim((string)($body['operator_id'] ?? ($_SERVER['HTTP_X_LOBEY_OPERATOR'] ?? '')));
                $authMethod = 'pin';
            }

            if ($userId === '' || str_starts_with($userId, 'support_')) {
                lobey_json([
                    'status'         => 'ok',
                    'session_valid'  => true,
                    'active_status'  => 'online',
                    'manual_status'  => 'auto',
                    'server_time_ms' => PresenceService::nowMs(),
                ]);
            }

            $hb = PresenceService::recordHeartbeat($pdo, [
                'tenant_id'          => $tid,
                'user_id'            => $userId,
                'user_role'          => $userRole,
                'auth_method'        => $authMethod,
                'session_id'         => $sessionId,
                'status'             => (string)($body['status'] ?? 'online'),
                'manual_status'      => isset($body['manual_status']) ? (string)$body['manual_status'] : null,
                'current_path'       => (string)($body['current_path'] ?? '/'),
                'last_activity_at'   => isset($body['last_activity_at']) ? (int)$body['last_activity_at'] : null,
                'device_label'       => (string)($body['device_label'] ?? ''),
                'terminal_device_id' => (string)($body['terminal_device_id'] ?? ''),
            ]);

            lobey_json($hb, !empty($hb['session_valid']) ? 200 : 401);
        }

        // Platform Superadmin heartbeat
        $officeToken = PresenceService::extractToken(PresenceService::OFFICE_COOKIE_NAME);
        if (!$officeToken) {
            lobey_json(['session_valid' => false, 'reason' => 'not_signed_in'], 401);
        }
        try {
            $svc = new SuperadminService($pdo, $masterKey);
            $officeAdmin = $svc->requireAuthenticatedAdmin();
            $hb = PresenceService::recordHeartbeat($pdo, [
                'tenant_id'        => null,
                'user_id'          => (string)$officeAdmin['id'],
                'user_role'        => 'platform_superadmin',
                'auth_method'      => 'superadmin',
                'session_id'       => (string)($body['session_id'] ?? $officeAdmin['session_id'] ?? ''),
                'status'           => (string)($body['status'] ?? 'online'),
                'manual_status'    => isset($body['manual_status']) ? (string)$body['manual_status'] : null,
                'current_path'     => (string)($body['current_path'] ?? '/admin'),
                'last_activity_at' => isset($body['last_activity_at']) ? (int)$body['last_activity_at'] : null,
                'device_label'     => (string)($body['device_label'] ?? ''),
            ]);
            lobey_json($hb, !empty($hb['session_valid']) ? 200 : 401);
        } catch (Throwable $e) {
            lobey_json(['session_valid' => false, 'reason' => 'session_expired', 'error' => lobey_public_error($e)], 401);
        }
    }

    // 4d. Graceful Logout / Terminal Lock (/api/v1/auth/logout)
    if ($uri === '/api/v1/auth/logout' && $method === 'POST') {
        $body = json_decode(file_get_contents('php://input') ?: '{}', true) ?? [];
        Phase10Migrator::ensure($pdo);

        if ($resolved['mode'] === 'tenant_verified') {
            $tid = $resolved['tenant']['id'];
            $sessionId = trim((string)($body['session_id'] ?? ($_SERVER['HTTP_X_LOBEY_SESSION'] ?? '')));
            $userId = trim((string)($body['operator_id'] ?? ($_SERVER['HTTP_X_LOBEY_OPERATOR'] ?? '')));

            $token = PresenceService::extractToken(PresenceService::TENANT_COOKIE_NAME);
            if ($token) {
                try {
                    $claims = JwtStateless::verify($token, $masterKey);
                    if (($claims['tenant_id'] ?? '') === $tid) {
                        if ($userId === '' && !empty($claims['sub'])) $userId = (string)$claims['sub'];
                        if ($sessionId === '' && !empty($claims['sid'])) $sessionId = (string)$claims['sid'];
                    }
                } catch (Throwable) { /* ignore expired token on logout */ }
            }

            PresenceService::endSession($pdo, $sessionId !== '' ? $sessionId : null, $userId !== '' ? $userId : null, $tid);
            PresenceService::clearSessionCookie(PresenceService::TENANT_COOKIE_NAME, $scheme === 'https');
            lobey_json(['status' => 'logged_out', 'active_status' => 'offline']);
        }

        // Platform root superadmin logout
        $officeToken = PresenceService::extractToken(PresenceService::OFFICE_COOKIE_NAME);
        $sid = trim((string)($body['session_id'] ?? ''));
        $uid = '';
        if ($officeToken) {
            try {
                $claims = JwtStateless::verify($officeToken, $masterKey);
                $uid = (string)($claims['sub'] ?? '');
                if ($sid === '' && !empty($claims['sid'])) $sid = (string)$claims['sid'];
            } catch (Throwable) { /* ignore */ }
        }
        PresenceService::endSession($pdo, $sid !== '' ? $sid : null, $uid !== '' ? $uid : null, null);
        PresenceService::clearSessionCookie(PresenceService::OFFICE_COOKIE_NAME, $scheme === 'https');
        lobey_json(['status' => 'logged_out', 'active_status' => 'offline']);
    }

    // 4e. Tenant Live Presence Roster (/api/v1/presence/roster)
    if ($uri === '/api/v1/presence/roster' && $method === 'GET') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant context required.'], 403);
        }
        $tid = $resolved['tenant']['id'];
        $nowMs = PresenceService::nowMs();
        $map = PresenceService::getTenantPresenceMap($pdo, $tid);
        $onlineCount = 0;
        foreach ($map as $p) {
            if (($p['active_status'] ?? 'offline') !== 'offline') {
                $onlineCount++;
            }
        }
        lobey_json([
            'status'         => 'ok',
            'server_time_ms' => $nowMs,
            'online_count'   => $onlineCount,
            'roster'         => $map,
        ]);
    }

    // 5. Provision / Register New School Workspace
    if ($uri === '/api/v1/superadmin/provision' && $method === 'POST') {
        $ip = RateLimiter::clientIp();
        $limiter = new RateLimiter($pdo);
        $limitState = $limiter->check('provision_workspace', $ip, 15, 3600);
        if ($limitState['blocked']) {
            header('Retry-After: ' . $limitState['retry_after_sec']);
            lobey_json(['error' => 'Too many workspace registration attempts from your IP. Please try again later.'], 429);
        }
        $limiter->hit('provision_workspace', $ip, 15, 3600, 3600);

        $body = json_decode(file_get_contents('php://input'), true) ?? [];
        $subdomain = preg_replace('/[^a-z0-9-]/', '', strtolower(trim((string)($body['subdomain'] ?? ''))));
        $schoolName = trim((string)($body['school_name'] ?? ''));

        $reserved = ['www', 'admin', 'api', 'app', 'mail', 'ftp', 'cpanel', 'webmail', 'smtp', 'support', 'billing', 'status', 'docs', 'lobey', 'root', 'system', 'auth', 'login', 'register', 'verify'];
        if ($subdomain === '' || strlen($subdomain) < 2 || in_array($subdomain, $reserved, true)) {
            lobey_json(['error' => 'Please choose a valid school subdomain (2-40 characters, not reserved).'], 422);
        }
        if ($schoolName === '' || strlen($schoolName) < 3) {
            lobey_json(['error' => 'Institution name must be at least 3 characters.'], 422);
        }

        $ownerEmail = strtolower(trim((string)($body['owner_email'] ?? '')));
        $ownerPassword = (string)($body['owner_password'] ?? '');
        if ($ownerEmail !== '' && !filter_var($ownerEmail, FILTER_VALIDATE_EMAIL)) {
            lobey_json(['error' => 'Please provide a valid administrator email address.'], 422);
        }
        if ($ownerPassword !== '' && strlen($ownerPassword) < 8) {
            lobey_json(['error' => 'Administrator password must be at least 8 characters long.'], 422);
        }

        // Duplicate subdomain check
        $existsStmt = $pdo->prepare("SELECT 1 FROM tenants WHERE subdomain = :sub LIMIT 1");
        $existsStmt->execute([':sub' => $subdomain]);
        if ($existsStmt->fetchColumn()) {
            lobey_json(['error' => "The subdomain '{$subdomain}.{$baseDomain}' is already registered."], 409);
        }

        $tenantId = lobey_uuid_v4();
        $nowMs = (int)round(microtime(true) * 1000);
        $isVerified = !empty($body['verify_immediately']);

        $requestedPlan = strtolower(preg_replace('/[^a-z0-9_-]/', '', trim((string)($body['plan_slug'] ?? 'starter'))));
        $planSlug = 'starter';
        if ($requestedPlan !== '') {
            $pCheck = $pdo->prepare("SELECT slug FROM subscription_plans WHERE slug = :slug LIMIT 1");
            $pCheck->execute([':slug' => $requestedPlan]);
            if ($pCheck->fetchColumn()) {
                $planSlug = $requestedPlan;
            }
        }

        try {
            $pdo->beginTransaction();
            $stmt = $pdo->prepare("
                INSERT INTO tenants (id, subdomain, school_name, curriculum_preset_id, plan_slug, verification_status, verified_at, updated_at)
                VALUES (:id, :sub, :name, :curr, :plan, :status, :v_at, :now)
            ");
            $stmt->execute([
                ':id'     => $tenantId,
                ':sub'    => $subdomain,
                ':name'   => $schoolName,
                ':curr'   => (string)($body['curriculum_preset_id'] ?? 'curr-ng-nerdc-01'),
                ':plan'   => $planSlug,
                ':status' => $isVerified ? 'verified' : 'pending_review',
                ':v_at'   => $isVerified ? date('Y-m-d H:i:s') : null,
                ':now'    => $nowMs,
            ]);

            $modStmt = $pdo->prepare("
                INSERT INTO tenant_modules (id, tenant_id, module_slug, is_enabled, updated_at)
                SELECT UUID(), :tid, slug, 1, :now FROM marketplace_modules WHERE is_core_mandatory = 1
            ");
            $modStmt->execute([':tid' => $tenantId, ':now' => $nowMs]);

            if (!empty($body['owner_email']) && !empty($body['owner_password'])) {
                $ownerId = lobey_uuid_v4();
                $ownerPin = preg_replace('/[^0-9]/', '', (string)($body['owner_pin'] ?? '1234'));
                if (strlen($ownerPin) < 4) {
                    $ownerPin = '1234';
                }
                $ownerStmt = $pdo->prepare("
                    INSERT INTO users (id, tenant_id, full_name, email, staff_or_student_code, password_hash, offline_pin_hash, role, updated_at)
                    VALUES (:uid, :tid, :name, :email, 'ADM-001', :pass, :pin, 'school_owner', :now)
                ");
                $ownerStmt->execute([
                    ':uid'   => $ownerId,
                    ':tid'   => $tenantId,
                    ':name'  => trim((string)($body['owner_name'] ?? 'School Administrator')),
                    ':email' => strtolower(trim((string)$body['owner_email'])),
                    ':pass'  => password_hash((string)$body['owner_password'], PASSWORD_BCRYPT),
                    ':pin'   => hash('sha256', $tenantId . ':' . $ownerPin),
                    ':now'   => $nowMs,
                ]);
            }

            $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            lobey_json(['error' => 'Provisioning failed: ' . lobey_public_error($e, 'internal error')], 500);
        }

        lobey_json([
            'status'        => $isVerified ? 'verified' : 'pending_review',
            'tenant_id'     => $tenantId,
            'subdomain'     => $subdomain,
            'reference'     => 'REG-' . strtoupper(substr(str_replace('-', '', $tenantId), 0, 8)),
            'workspace_url' => "{$scheme}://{$subdomain}.{$baseDomain}",
            'login_url'     => "{$scheme}://{$subdomain}.{$baseDomain}/login",
        ]);
    }

    // ========================================================================
    // 6. OFFICE SUPERADMIN COMMAND CENTER (/api/v1/superadmin/*)
    // Protected by platform_superadmin JWT auth + immutable platform_audit_logs
    // ========================================================================
    if ($uri === '/api/v1/superadmin/auth/login' && $method === 'POST') {
        $body = json_decode(file_get_contents('php://input'), true) ?? [];
        try {
            $svc = new SuperadminService($pdo, $masterKey);
            $auth = $svc->authenticate(
                (string)($body['email'] ?? ''),
                (string)($body['password'] ?? ''),
                (string)($body['office_pin'] ?? '')
            );
            if (!empty($auth['token'])) {
                PresenceService::setSessionCookie(
                    PresenceService::OFFICE_COOKIE_NAME,
                    (string)$auth['token'],
                    43200,
                    $scheme === 'https'
                );
            }
            lobey_json(['status' => 'authenticated'] + $auth);
        } catch (Throwable $e) {
            $code = (int)$e->getCode();
            lobey_json(['error' => lobey_public_error($e)], ($code >= 400 && $code < 600) ? $code : 401);
        }
    }

    if ($uri === '/api/v1/superadmin/auth/logout' && $method === 'POST') {
        $body = json_decode(file_get_contents('php://input') ?: '{}', true) ?? [];
        $officeToken = PresenceService::extractToken(PresenceService::OFFICE_COOKIE_NAME);
        $sid = trim((string)($body['session_id'] ?? ''));
        $uid = '';
        if ($officeToken) {
            try {
                $claims = JwtStateless::verify($officeToken, $masterKey);
                $uid = (string)($claims['sub'] ?? '');
                if ($sid === '' && !empty($claims['sid'])) $sid = (string)$claims['sid'];
            } catch (Throwable) { /* ignore */ }
        }
        PresenceService::endSession($pdo, $sid !== '' ? $sid : null, $uid !== '' ? $uid : null, null);
        PresenceService::clearSessionCookie(PresenceService::OFFICE_COOKIE_NAME, $scheme === 'https');
        lobey_json(['status' => 'logged_out', 'active_status' => 'offline']);
    }

    if (str_starts_with($uri, '/api/v1/superadmin/') && $uri !== '/api/v1/superadmin/overview' && $uri !== '/api/v1/superadmin/provision') {
        $svc = new SuperadminService($pdo, $masterKey);
        try {
            $officeAdmin = $svc->requireAuthenticatedAdmin();
        } catch (Throwable $e) {
            $code = (int)$e->getCode();
            lobey_json(['error' => lobey_public_error($e)], ($code >= 400 && $code < 600) ? $code : 401);
        }

        try {
            if ($uri === '/api/v1/superadmin/auth/me' && $method === 'GET') {
                lobey_json(['status' => 'ok', 'admin' => $officeAdmin, 'base_domain' => $baseDomain, 'scheme' => $scheme]);
            }

            if ($uri === '/api/v1/superadmin/telemetry' && $method === 'GET') {
                lobey_json(['status' => 'ok', 'base_domain' => $baseDomain, 'scheme' => $scheme] + $svc->getTelemetry());
            }

            if ($uri === '/api/v1/superadmin/tenants' && $method === 'GET') {
                lobey_json([
                    'status'      => 'ok',
                    'base_domain' => $baseDomain,
                    'scheme'      => $scheme,
                    'tenants'     => $svc->listTenants($_GET),
                ]);
            }

            if ($uri === '/api/v1/superadmin/verify' && $method === 'POST') {
                $body = json_decode(file_get_contents('php://input'), true) ?? [];
                $res = $svc->updateTenantLifecycle(
                    $officeAdmin,
                    (string)($body['tenant_id'] ?? ''),
                    (string)($body['status'] ?? 'verified'),
                    (string)($body['reason'] ?? '')
                );
                lobey_json($res);
            }

            if ($uri === '/api/v1/superadmin/tenants/plan' && $method === 'POST') {
                $body = json_decode(file_get_contents('php://input'), true) ?? [];
                $trial = isset($body['trial_days']) && $body['trial_days'] !== '' ? (int)$body['trial_days'] : null;
                $res = $svc->overrideTenantPlan(
                    $officeAdmin,
                    (string)($body['tenant_id'] ?? ''),
                    (string)($body['plan_slug'] ?? ''),
                    $trial,
                    !empty($body['expire_now'])
                );
                lobey_json(['status' => 'plan_overridden'] + $res);
            }

            if ($uri === '/api/v1/superadmin/tenants/reset-owner' && $method === 'POST') {
                $body = json_decode(file_get_contents('php://input'), true) ?? [];
                $res = $svc->resetOwnerCredentials(
                    $officeAdmin,
                    (string)($body['tenant_id'] ?? ''),
                    (string)($body['new_password'] ?? ''),
                    (string)($body['new_pin'] ?? ''),
                    !empty($body['unlock_terminals'])
                );
                lobey_json($res);
            }

            if ($uri === '/api/v1/superadmin/impersonate/init' && $method === 'POST') {
                $body = json_decode(file_get_contents('php://input'), true) ?? [];
                $ip = (string)($_SERVER['REMOTE_ADDR'] ?? '127.0.0.1');
                $ua = (string)($_SERVER['HTTP_USER_AGENT'] ?? '');
                $res = $svc->initSupportImpersonation(
                    $officeAdmin,
                    (string)($body['tenant_id'] ?? ''),
                    $scheme,
                    $baseDomain,
                    $ip,
                    $ua,
                    (string)($body['control_mode'] ?? 'read_only')
                );
                lobey_json($res);
            }

            if ($uri === '/api/v1/superadmin/impersonate/logs' && $method === 'GET') {
                $tid = (string)($_GET['tenant_id'] ?? '');
                $limit = (int)($_GET['limit'] ?? 50);
                lobey_json(['status' => 'ok', 'logs' => $svc->listImpersonationAuditLogs($tid, $limit)]);
            }

            // Global Platform Content (Legals & FAQs)
            if ($uri === '/api/v1/superadmin/content' && $method === 'GET') {
                lobey_json(['status' => 'ok', 'documents' => $svc->listPlatformContent()]);
            }
            if ($uri === '/api/v1/superadmin/content/get' && $method === 'GET') {
                $slug = (string)($_GET['slug'] ?? '');
                $doc = $svc->getPlatformContent($slug);
                if (!$doc) {
                    lobey_json(['error' => 'Document not found.'], 404);
                }
                lobey_json(['status' => 'ok', 'document' => $doc]);
            }
            if ($uri === '/api/v1/superadmin/content/save' && $method === 'POST') {
                $body = json_decode(file_get_contents('php://input'), true) ?? [];
                $slug = (string)($body['document_slug'] ?? $body['slug'] ?? '');
                $title = (string)($body['title'] ?? '');
                $content = (array)($body['content'] ?? $body['content_json'] ?? []);
                $saved = $svc->savePlatformContent($officeAdmin, $slug, $title, $content);
                lobey_json(['status' => 'ok', 'document' => $saved]);
            }

            // Platform Changelogs (What's New Release Manager)
            if ($uri === '/api/v1/superadmin/changelogs' && $method === 'GET') {
                lobey_json(['status' => 'ok', 'changelogs' => $svc->listChangelogs()]);
            }
            if ($uri === '/api/v1/superadmin/changelogs/save' && $method === 'POST') {
                $body = json_decode(file_get_contents('php://input'), true) ?? [];
                $saved = $svc->saveChangelog($officeAdmin, $body);
                lobey_json(['status' => 'ok', 'changelog' => $saved]);
            }
            if ($uri === '/api/v1/superadmin/changelogs/publish' && $method === 'POST') {
                $body = json_decode(file_get_contents('php://input'), true) ?? [];
                $res = $svc->publishChangelog($officeAdmin, (string)($body['id'] ?? ''), !empty($body['is_published']));
                lobey_json(['status' => 'ok'] + $res);
            }
            if ($uri === '/api/v1/superadmin/changelogs/delete' && $method === 'POST') {
                $body = json_decode(file_get_contents('php://input'), true) ?? [];
                $svc->deleteChangelog($officeAdmin, (string)($body['id'] ?? ''));
                lobey_json(['status' => 'ok']);
            }

            if ($uri === '/api/v1/superadmin/registries' && $method === 'GET') {
                lobey_json(['status' => 'ok'] + $svc->listRegistries());
            }

            if ($uri === '/api/v1/superadmin/curricula/save' && $method === 'POST') {
                $body = json_decode(file_get_contents('php://input'), true) ?? [];
                lobey_json(['status' => 'saved', 'curriculum' => $svc->saveCurriculumPreset($officeAdmin, $body)]);
            }

            if ($uri === '/api/v1/superadmin/modules/save' && $method === 'POST') {
                $body = json_decode(file_get_contents('php://input'), true) ?? [];
                lobey_json(['status' => 'saved', 'module' => $svc->saveMarketplaceModule($officeAdmin, $body)]);
            }

            if ($uri === '/api/v1/superadmin/plans/save' && $method === 'POST') {
                $body = json_decode(file_get_contents('php://input'), true) ?? [];
                lobey_json(['status' => 'saved', 'plan' => $svc->saveSubscriptionPlan($officeAdmin, $body)]);
            }

            if ($uri === '/api/v1/superadmin/plans/delete' && $method === 'POST') {
                $body = json_decode(file_get_contents('php://input'), true) ?? [];
                $svc->deleteSubscriptionPlan($officeAdmin, (string)($body['slug'] ?? ''));
                lobey_json(['status' => 'deleted']);
            }

            if ($uri === '/api/v1/superadmin/audit-logs' && $method === 'GET') {
                $limit = (int)($_GET['limit'] ?? 100);
                lobey_json(['status' => 'ok', 'logs' => $svc->listAuditLogs($limit)]);
            }

            if ($uri === '/api/v1/superadmin/banners' && $method === 'GET') {
                lobey_json(['status' => 'ok', 'banners' => $svc->listBanners()]);
            }

            if ($uri === '/api/v1/superadmin/banners/save' && $method === 'POST') {
                $body = json_decode(file_get_contents('php://input'), true) ?? [];
                lobey_json(['status' => 'saved', 'banner' => $svc->saveBanner($officeAdmin, $body)]);
            }

            if ($uri === '/api/v1/superadmin/banners/delete' && $method === 'POST') {
                $body = json_decode(file_get_contents('php://input'), true) ?? [];
                $svc->deleteBanner($officeAdmin, (string)($body['id'] ?? ''));
                lobey_json(['status' => 'deleted']);
            }

            // Support Relay Desk (Office Superadmin Multi-Tenant Inbox)
            if (str_starts_with($uri, '/api/v1/superadmin/support/')) {
                $supportRelay = new SupportRelayService($pdo);

                if ($uri === '/api/v1/superadmin/support/tickets' && $method === 'GET') {
                    lobey_json(['status' => 'ok'] + $supportRelay->listAllTicketsForOffice($_GET));
                }

                if ($uri === '/api/v1/superadmin/support/thread' && $method === 'GET') {
                    $ticketId = trim((string)($_GET['id'] ?? ''));
                    if ($ticketId === '') lobey_json(['error' => 'Ticket ID is required.'], 422);
                    lobey_json(['status' => 'ok'] + $supportRelay->getOfficeTicketThread($ticketId));
                }

                if ($uri === '/api/v1/superadmin/support/reply' && $method === 'POST') {
                    $body = json_decode(file_get_contents('php://input'), true) ?? [];
                    $ticketId = trim((string)($body['ticket_id'] ?? ''));
                    $message = (string)($body['body'] ?? $body['message'] ?? '');
                    $isInternal = !empty($body['is_internal_note']);
                    $nextStatus = isset($body['status']) && $body['status'] !== '' ? (string)$body['status'] : null;
                    if ($ticketId === '') lobey_json(['error' => 'ticket_id is required.'], 422);
                    lobey_json(['status' => 'ok'] + $supportRelay->replyAsSuperadmin($officeAdmin, $ticketId, $message, $isInternal, $nextStatus));
                }

                if ($uri === '/api/v1/superadmin/support/update' && $method === 'POST') {
                    $body = json_decode(file_get_contents('php://input'), true) ?? [];
                    $ticketId = trim((string)($body['ticket_id'] ?? ''));
                    if ($ticketId === '') lobey_json(['error' => 'ticket_id is required.'], 422);
                    lobey_json(['status' => 'ok'] + $supportRelay->updateOfficeTicket($officeAdmin, $ticketId, $body));
                }
            }

            // ================================================================
            // 7. WORKFLOW APP STUDIO (N8N Visual Canvas & Mini-App Runner)
            // ================================================================
            if ($uri === '/api/v1/superadmin/workflows' && $method === 'GET') {
                lobey_json(['status' => 'ok'] + $svc->listWorkflowApps());
            }

            if ($uri === '/api/v1/superadmin/workflows/get' && $method === 'GET') {
                $id = trim((string)($_GET['id'] ?? ''));
                if ($id === '') lobey_json(['error' => 'App ID is required.'], 422);
                $app = $svc->getWorkflowApp($id);
                if (!$app) lobey_json(['error' => 'Workflow app not found.'], 404);
                lobey_json(['status' => 'ok', 'app' => $app, 'workflow' => $app]);
            }

            if ($uri === '/api/v1/superadmin/workflows/save' && $method === 'POST') {
                $body = json_decode(file_get_contents('php://input'), true) ?? [];
                $saved = $svc->saveWorkflowApp($officeAdmin, $body);
                lobey_json(['status' => 'saved', 'app' => $saved, 'workflow' => $saved]);
            }

            if ($uri === '/api/v1/superadmin/workflows/delete' && $method === 'POST') {
                $body = json_decode(file_get_contents('php://input'), true) ?? [];
                $id = trim((string)($body['id'] ?? ''));
                if ($id === '') lobey_json(['error' => 'App ID is required.'], 422);
                $svc->deleteWorkflowApp($officeAdmin, $id);
                lobey_json(['status' => 'deleted', 'id' => $id]);
            }

            if ($uri === '/api/v1/superadmin/workflows/duplicate' && $method === 'POST') {
                $body = json_decode(file_get_contents('php://input'), true) ?? [];
                $id = trim((string)($body['id'] ?? ''));
                if ($id === '') lobey_json(['error' => 'App ID is required.'], 422);
                $cloned = $svc->duplicateWorkflowApp($officeAdmin, $id);
                lobey_json(['status' => 'duplicated', 'app' => $cloned, 'workflow' => $cloned]);
            }

            if ($uri === '/api/v1/superadmin/workflows/execute' && $method === 'POST') {
                $body = json_decode(file_get_contents('php://input'), true) ?? [];
                $inlineWf = is_array($body['workflow'] ?? null) ? $body['workflow'] : null;
                $id = trim((string)($body['id'] ?? ($inlineWf['id'] ?? '')));
                if ($id === '' && !$inlineWf) lobey_json(['error' => 'App ID or workflow definition is required.'], 422);
                $payload = is_array($body['payload'] ?? null) ? $body['payload'] : ($body['mock_payload'] ?? []);
                $triggerType = (string)($body['trigger_type'] ?? 'test_run');
                $execRes = $svc->executeWorkflowApp($officeAdmin, $id, $payload, $triggerType, $inlineWf);
                lobey_json(['status' => 'executed', 'result' => $execRes] + $execRes);
            }

            if ($uri === '/api/v1/superadmin/workflows/runs' && $method === 'GET') {
                $appId = trim((string)($_GET['app_id'] ?? $_GET['workflow_id'] ?? ''));
                if ($appId === '') lobey_json(['error' => 'app_id is required.'], 422);
                $runs = $svc->listWorkflowRuns($appId);
                lobey_json(['status' => 'ok', 'runs' => $runs, 'logs' => $runs]);
            }

            if ($uri === '/api/v1/superadmin/workflows/run-detail' && $method === 'GET') {
                $runId = trim((string)($_GET['run_id'] ?? ''));
                if ($runId === '') lobey_json(['error' => 'run_id is required.'], 422);
                $run = $svc->getWorkflowRunDetail($runId);
                if (!$run) lobey_json(['error' => 'Run not found.'], 404);
                lobey_json(['status' => 'ok', 'run' => $run]);
            }

            if ($uri === '/api/v1/superadmin/module-integrations' && $method === 'GET') {
                lobey_json(['status' => 'ok'] + $svc->listModuleIntegrations());
            }

            if ($uri === '/api/v1/superadmin/module-integrations/save' && $method === 'POST') {
                $body = json_decode(file_get_contents('php://input'), true) ?? [];
                $saved = $svc->saveModuleIntegration($officeAdmin, $body);
                lobey_json(['status' => 'saved', 'integration' => $saved] + $svc->listModuleIntegrations());
            }

            if ($uri === '/api/v1/superadmin/module-integrations/bulk-mode' && $method === 'POST') {
                $body = json_decode(file_get_contents('php://input'), true) ?? [];
                $mode = trim((string)($body['runtime_mode'] ?? 'workflow_integration'));
                $allowFallback = array_key_exists('allow_native_fallback', $body) ? !empty($body['allow_native_fallback']) : true;
                lobey_json(['status' => 'updated'] + $svc->bulkSetModuleIntegrationsMode($officeAdmin, $mode, $allowFallback));
            }
        } catch (Throwable $e) {
            $code = (int)$e->getCode();
            $status = ($e instanceof PDOException || $e instanceof Error) ? 500 : (($code >= 400 && $code < 600) ? $code : 422);
            lobey_json(['error' => lobey_public_error($e, 'Server error while loading data.')], $status);
        }
    }

    // 6a-2. TENANT VISUAL WORKFLOW STUDIO API (N8N-Inspired Monochrome Engine)
    if (str_starts_with($uri, '/api/v1/workflows')) {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified school workspace required.'], 403);
        }
        $tid = (string)$resolved['tenant']['id'];
        $wfBody = $method === 'POST' ? (json_decode(file_get_contents('php://input'), true) ?? []) : $_GET;
        if ($method === 'POST') {
            RbacGuard::requirePermission($pdo, $tid, $masterKey, $wfBody, 'can_configure_marketplace');
        } else {
            lobey_require_staff_actor($pdo, $tid, $masterKey, $wfBody, 'Authenticated staff operator required for Workflow Studio.');
        }
        $engine = new WorkflowEngine($pdo, $masterKey);

        try {
            if ($uri === '/api/v1/workflows/list' && $method === 'GET') {
                $workflows = $engine->listWorkflows($tid);
                $moduleIntegrations = $engine->listModuleIntegrations();
                $totalRunsStmt = $pdo->prepare("SELECT COUNT(*) AS total_runs, SUM(CASE WHEN status IN ('success', 'dry_run') THEN 1 ELSE 0 END) AS ok_runs FROM workflow_execution_logs WHERE tenant_id = :tid");
                $totalRunsStmt->execute([':tid' => $tid]);
                $runRow = $totalRunsStmt->fetch(PDO::FETCH_ASSOC) ?: [];
                $totRuns = (int)($runRow['total_runs'] ?? 0);
                $okRuns = (int)($runRow['ok_runs'] ?? 0);
                $kpis = [
                    'total_apps'   => count($workflows),
                    'active_apps'  => count(array_filter($workflows, fn($w) => ($w['status'] ?? '') === 'active')),
                    'draft_apps'   => count(array_filter($workflows, fn($w) => ($w['status'] ?? '') !== 'active')),
                    'total_runs'   => $totRuns,
                    'success_rate' => $totRuns > 0 ? (int)round(($okRuns / $totRuns) * 100) : 100,
                ];
                lobey_json([
                    'status'              => 'ok',
                    'workflows'           => $workflows,
                    'apps'                => $workflows,
                    'kpis'                => $kpis,
                    'module_integrations' => $moduleIntegrations,
                ]);
            }

            if ($uri === '/api/v1/workflows/module-integrations' && $method === 'GET') {
                lobey_json(['status' => 'ok', 'integrations' => $engine->listModuleIntegrations()]);
            }

            if ($uri === '/api/v1/workflows/get' && $method === 'GET') {
                $id = trim((string)($_GET['id'] ?? ''));
                if ($id === '') lobey_json(['error' => 'id is required.'], 422);
                $wf = $engine->getWorkflow($tid, $id);
                if (!$wf) lobey_json(['error' => 'Workflow not found.'], 404);
                lobey_json(['status' => 'ok', 'workflow' => $wf]);
            }

            if ($uri === '/api/v1/workflows/save' && $method === 'POST') {
                $body = json_decode(file_get_contents('php://input'), true) ?? [];
                $payload = $body['workflow'] ?? $body['app'] ?? $body;
                $actorId = $resolveOperatorId($body);
                $saved = $engine->saveWorkflow($tid, $payload, $actorId);
                lobey_json(['status' => 'saved', 'workflow' => $saved, 'app' => $saved]);
            }

            if ($uri === '/api/v1/workflows/duplicate' && $method === 'POST') {
                $body = json_decode(file_get_contents('php://input'), true) ?? [];
                $id = trim((string)($body['id'] ?? ''));
                if ($id === '') lobey_json(['error' => 'id is required.'], 422);
                $orig = $engine->getWorkflow($tid, $id);
                if (!$orig) lobey_json(['error' => 'Workflow not found.'], 404);
                $clonedData = $orig;
                $clonedData['id'] = WorkflowEngine::uuidv4();
                $clonedData['name'] = $orig['name'] . ' (Copy)';
                $clonedData['slug'] = $orig['slug'] . '-copy-' . substr(md5(uniqid('', true)), 0, 4);
                $clonedData['status'] = 'draft';
                $actorId = $resolveOperatorId($body);
                $saved = $engine->saveWorkflow($tid, $clonedData, $actorId);
                lobey_json(['status' => 'duplicated', 'workflow' => $saved, 'app' => $saved]);
            }

            if ($uri === '/api/v1/workflows/dry-run' && $method === 'POST') {
                $body = json_decode(file_get_contents('php://input'), true) ?? [];
                $wf = $body['workflow'] ?? $body;
                $mockPayload = is_array($body['mock_payload'] ?? null) ? $body['mock_payload'] : ($body['payload'] ?? []);
                $actorId = $resolveOperatorId($body);
                $runResult = $engine->execute($tid, $wf, $mockPayload, 'dry_run_test', true, $actorId);
                lobey_json(['status' => 'ok', 'result' => $runResult]);
            }

            if ($uri === '/api/v1/workflows/logs' && $method === 'GET') {
                $wfId = !empty($_GET['workflow_id']) ? trim((string)$_GET['workflow_id']) : null;
                $logs = $engine->getExecutionLogs($tid, $wfId, 40);
                lobey_json(['status' => 'ok', 'logs' => $logs]);
            }

            if ($uri === '/api/v1/workflows/delete' && $method === 'POST') {
                $body = json_decode(file_get_contents('php://input'), true) ?? [];
                $id = trim((string)($body['id'] ?? ''));
                if ($id === '') lobey_json(['error' => 'id is required.'], 422);
                $engine->deleteWorkflow($tid, $id);
                lobey_json(['status' => 'deleted', 'id' => $id]);
            }
        } catch (Throwable $e) {
            lobey_json(['error' => lobey_public_error($e)], 422);
        }
    }

    // 6b. SCHOOL SUPPORT WORKSPACE RELAY (/api/v1/support/tickets*)
    if (str_starts_with($uri, '/api/v1/support/tickets')) {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified school workspace required.'], 403);
        }
        $tenantRec = $resolved['tenant'];
        $tid = (string)$tenantRec['id'];
        $supportRelay = new SupportRelayService($pdo);

        $resolveSupportOperator = static function (array $body = []) use ($pdo, $tid, $resolveOperatorId): array {
            $opId = $resolveOperatorId($body);
            $opName = trim((string)($body['operator_name'] ?? ''));
            $opEmail = trim((string)($body['operator_email'] ?? ''));
            $opRole = trim((string)($body['operator_role'] ?? ''));
            if ($opId !== '' && $opId !== 'terminal') {
                $uStmt = $pdo->prepare("SELECT id, full_name, email, role FROM users WHERE id = :id AND tenant_id = :tid LIMIT 1");
                $uStmt->execute([':id' => $opId, ':tid' => $tid]);
                $uRow = $uStmt->fetch(PDO::FETCH_ASSOC);
                if ($uRow) {
                    return $uRow;
                }
            }
            return [
                'id'        => $opId ?: 'terminal',
                'full_name' => $opName !== '' ? $opName : 'School Operator',
                'email'     => $opEmail !== '' ? $opEmail : null,
                'role'      => $opRole !== '' ? $opRole : 'staff',
            ];
        };

        try {
            if ($uri === '/api/v1/support/tickets' && $method === 'GET') {
                lobey_json(['status' => 'ok'] + $supportRelay->listTenantTickets($tid, $_GET));
            }

            if ($uri === '/api/v1/support/tickets/thread' && $method === 'GET') {
                $ticketId = trim((string)($_GET['id'] ?? ''));
                if ($ticketId === '') lobey_json(['error' => 'Ticket ID is required.'], 422);
                lobey_json(['status' => 'ok'] + $supportRelay->getTenantTicketThread($tid, $ticketId));
            }

            if ($uri === '/api/v1/support/tickets/create' && $method === 'POST') {
                $body = json_decode(file_get_contents('php://input'), true) ?? [];
                $op = $resolveSupportOperator($body);
                lobey_json(['status' => 'created'] + $supportRelay->createTenantTicket($tenantRec, $op, $body), 201);
            }

            if ($uri === '/api/v1/support/tickets/reply' && $method === 'POST') {
                $body = json_decode(file_get_contents('php://input'), true) ?? [];
                $ticketId = trim((string)($body['ticket_id'] ?? ''));
                $message = (string)($body['body'] ?? $body['message'] ?? '');
                if ($ticketId === '') lobey_json(['error' => 'ticket_id is required.'], 422);
                $op = $resolveSupportOperator($body);
                lobey_json(['status' => 'ok'] + $supportRelay->replyAsTenant($tid, $op, $ticketId, $message));
            }

            if ($uri === '/api/v1/support/tickets/status' && $method === 'POST') {
                $body = json_decode(file_get_contents('php://input'), true) ?? [];
                $ticketId = trim((string)($body['ticket_id'] ?? ''));
                $nextStatus = (string)($body['status'] ?? '');
                if ($ticketId === '') lobey_json(['error' => 'ticket_id is required.'], 422);
                $op = $resolveSupportOperator($body);
                lobey_json(['status' => 'ok'] + $supportRelay->updateTenantTicketStatus($tid, $op, $ticketId, $nextStatus));
            }
        } catch (Throwable $e) {
            $code = (int)$e->getCode();
            $status = ($e instanceof PDOException || $e instanceof Error) ? 500 : (($code >= 400 && $code < 600) ? $code : 422);
            lobey_json(['error' => lobey_public_error($e, 'Server error while loading data.')], $status);
        }
    }

    // 7. Marketplace: List Catalog & Installation Status (Secrets never sent to client)
    if ($uri === '/api/v1/marketplace' && $method === 'GET') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant context required.'], 403);
        }
        $tenantDb = new TenantDB($pdo, $resolved['tenant']['id']);
        $vault = new PluginVaultService($tenantDb, $masterKey);
        $planInfo = $vault->getTenantPlanInfo();
        lobey_json([
            'status'  => 'ok',
            'plan'    => [
                'slug'            => $planInfo['subscribed_plan_slug'] ?? ($planInfo['slug'] ?? 'starter'),
                'name'            => $planInfo['subscribed_plan_name'] ?? ($planInfo['name'] ?? 'Starter'),
                'effective_slug'  => $planInfo['effective_plan_slug'] ?? 'starter',
                'effective_name'  => $planInfo['effective_plan_name'] ?? 'Starter',
                'is_expired'      => (bool)($planInfo['is_expired'] ?? false),
                'plan_status'     => $planInfo['plan_status'] ?? 'active',
                'plan_expires_at' => $planInfo['plan_expires_at'] ?? null,
                'days_remaining'  => $planInfo['days_remaining'] ?? null,
                'revoked_modules' => $planInfo['revoked_modules'] ?? [],
            ],
            'modules' => $vault->listCatalogForTenant(),
        ]);
    }

    // 8. Marketplace: Install / Toggle Module & Encrypt Secrets in AES-256-GCM Vault
    if ($uri === '/api/v1/marketplace/configure' && $method === 'POST') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant context required.'], 403);
        }
        $body = json_decode(file_get_contents('php://input'), true) ?? [];
        RbacGuard::requirePermission($pdo, $resolved['tenant']['id'], $masterKey, $body, 'can_configure_marketplace');
        $slug = trim((string)($body['module_slug'] ?? ''));
        if ($slug === '') {
            lobey_json(['error' => 'module_slug is required.'], 422);
        }

        try {
            $tenantDb = new TenantDB($pdo, $resolved['tenant']['id']);
            $vault = new PluginVaultService($tenantDb, $masterKey);
            $vault->saveModuleConfig(
                $slug,
                array_key_exists('is_enabled', $body) ? (bool)$body['is_enabled'] : true,
                is_array($body['public_settings'] ?? null) ? $body['public_settings'] : [],
                is_array($body['secrets'] ?? null) ? $body['secrets'] : [],
                !empty($body['auto_install_dependencies'])
            );
            $updatedCatalog = $vault->listCatalogForTenant();
            lobey_json([
                'status'  => 'module_configured',
                'module'  => $slug,
                'modules' => $updatedCatalog,
                'catalog' => $updatedCatalog,
            ]);
        } catch (Throwable $e) {
            $code = (int)$e->getCode();
            $statusCode = ($code >= 400 && $code < 600) ? $code : 400;
            lobey_json(['error' => lobey_public_error($e)], $statusCode);
        }
    }

    // 8a. Marketplace: Uninstall Optional App (with optional Vault Purge & Dependent Cascade)
    if ($uri === '/api/v1/marketplace/uninstall' && $method === 'POST') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant context required.'], 403);
        }
        $body = json_decode(file_get_contents('php://input'), true) ?? [];
        RbacGuard::requirePermission($pdo, $resolved['tenant']['id'], $masterKey, $body, 'can_configure_marketplace');
        $slug = trim((string)($body['module_slug'] ?? ''));
        if ($slug === '') {
            lobey_json(['error' => 'module_slug is required.'], 422);
        }

        try {
            $tenantDb = new TenantDB($pdo, $resolved['tenant']['id']);
            $vault = new PluginVaultService($tenantDb, $masterKey);
            $purgeConfig = array_key_exists('purge_config', $body) ? (bool)$body['purge_config'] : true;
            $cascadeDependents = !empty($body['cascade_dependents']);
            $result = $vault->uninstallModule($slug, $purgeConfig, $cascadeDependents);
            $updatedCatalog = $vault->listCatalogForTenant();
            lobey_json([
                'status'      => 'module_uninstalled',
                'uninstalled' => $result,
                'modules'     => $updatedCatalog,
                'catalog'     => $updatedCatalog,
            ]);
        } catch (Throwable $e) {
            $code = (int)$e->getCode();
            $statusCode = ($code >= 400 && $code < 600) ? $code : 400;
            lobey_json(['error' => lobey_public_error($e)], $statusCode);
        }
    }

    // 8b. List Subscription Plans, Current School Plan & Usage Quota
    if ($uri === '/api/v1/billing/plans' && $method === 'GET') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant required.'], 403);
        }
        $tenantDb = new TenantDB($pdo, $resolved['tenant']['id']);
        $cfgService = new TenantConfigService($tenantDb);
        $usage = $cfgService->getTenantUsageSummary();
        lobey_json([
            'current_plan'        => $usage['plan_slug'] ?: ($resolved['tenant']['plan_slug'] ?? 'starter'),
            'effective_plan'      => $usage['effective_plan_slug'] ?? 'starter',
            'effective_plan_name' => $usage['effective_plan_name'] ?? 'Starter',
            'billing_cycle'       => $usage['billing_cycle'],
            'plan_expires_at'     => $usage['plan_expires_at'],
            'plan_updated_at'     => $usage['plan_updated_at'],
            'is_expired'          => (bool)($usage['is_expired'] ?? false),
            'plan_status'         => $usage['plan_status'] ?? 'active',
            'days_remaining'      => $usage['days_remaining'] ?? null,
            'revoked_modules'     => $usage['revoked_modules'] ?? [],
            'usage'               => $usage,
            'plans'               => $cfgService->getAllPlans(),
        ]);
    }

    // 8c. Upgrade or Switch School Subscription Plan & Billing Cycle Anytime
    if ($uri === '/api/v1/billing/upgrade-plan' && $method === 'POST') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant required.'], 403);
        }
        $body = json_decode(file_get_contents('php://input'), true) ?? [];
        RbacGuard::requirePermission($pdo, $resolved['tenant']['id'], $masterKey, $body, 'can_manage_billing');
        $tenantDb = new TenantDB($pdo, $resolved['tenant']['id']);
        $cfgService = new TenantConfigService($tenantDb);

        try {
            $updatedPlan = $cfgService->upgradePlan(
                (string)($body['plan_slug'] ?? ''),
                (string)($body['billing_cycle'] ?? 'termly')
            );
            lobey_json([
                'status'           => 'plan_updated',
                'plan'             => $updatedPlan,
                'billing_cycle'    => $updatedPlan['billing_cycle'] ?? 'termly',
                'plan_expires_at'  => $updatedPlan['plan_expires_at'] ?? null,
                'unlocked_modules' => $updatedPlan['unlocked_modules'] ?? [],
                'disabled_modules' => $updatedPlan['disabled_modules'] ?? [],
                'restored_modules' => $updatedPlan['restored_modules'] ?? [],
            ]);
        } catch (Throwable $e) {
            lobey_json(['error' => lobey_public_error($e)], 400);
        }
    }

    // 8d. Save School Document Branding, Website Setup, Controls Suite & Academic Overrides
    if ($uri === '/api/v1/settings/save' && $method === 'POST') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant required.'], 403);
        }
        $body = json_decode(file_get_contents('php://input'), true) ?? [];
        RbacGuard::requirePermission($pdo, $resolved['tenant']['id'], $masterKey, $body, 'can_manage_billing');
        $tenantDb = new TenantDB($pdo, $resolved['tenant']['id']);
        $cfgService = new TenantConfigService($tenantDb);
        try {
            $cfgService->updateInstitutionalSettings($body);
            lobey_json(['status' => 'settings_saved']);
        } catch (Throwable $e) {
            lobey_json(['error' => lobey_public_error($e)], 422);
        }
    }

    // 8d-2. Send Test Email (verifies tenant custom_smtp_mailer vault or system .env MAIL_* SMTP)
    if ($uri === '/api/v1/settings/test-email' && $method === 'POST') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant required.'], 403);
        }
        $body = json_decode(file_get_contents('php://input'), true) ?? [];
        RbacGuard::requirePermission($pdo, $resolved['tenant']['id'], $masterKey, $body, 'can_configure_marketplace');
        $to = trim((string)($body['to'] ?? ''));
        if ($to === '') {
            lobey_json(['error' => 'Recipient email ("to") is required.'], 422);
        }
        $schoolName = (string)($resolved['tenant']['school_name'] ?? 'Lobey OS');
        $mailer = Mailer::forTenant($pdo, $resolved['tenant']['id'], $masterKey);
        if (!$mailer->isConfigured()) {
            lobey_json(['error' => 'SMTP is not configured in .env (MAIL_HOST / MAIL_FROM_ADDRESS) or Custom SMTP Mailer.'], 422);
        }
        $res = $mailer->send(
            $to,
            "Lobey OS SMTP Test - {$schoolName}",
            "This is a test email from {$schoolName} on Lobey OS confirming your SMTP configuration is working."
        );
        if (!$res['success']) {
            lobey_json(['error' => $res['error'] ?? 'SMTP send failed.'], 422);
        }
        lobey_json(['status' => 'sent', 'to' => $to, 'provider' => $res['provider']]);
    }

    // 8e. Controls Suite: List Per-Term Student Subject Enrollments
    if ($uri === '/api/v1/controls/subject-enrollments' && $method === 'GET') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant required.'], 403);
        }
        $tid = $resolved['tenant']['id'];
        $tenantDb = new TenantDB($pdo, $tid);
        $cfgService = new TenantConfigService($tenantDb);
        $ay = trim((string)($_GET['academic_year'] ?? '')) ?: null;
        $tl = trim((string)($_GET['term_label'] ?? '')) ?: null;
        $sid = trim((string)($_GET['student_id'] ?? '')) ?: null;

        lobey_json([
            'status'         => 'ok',
            'controls_suite' => $cfgService->getControlsSuiteForTenant(),
            'enrollments'    => $cfgService->listSubjectEnrollments($ay, $tl, $sid),
        ]);
    }

    // 8f. Controls Suite: Save Student Subject Enrollment (Student Self-Select per Term OR Admin Assignment)
    if ($uri === '/api/v1/controls/subject-enrollments/save' && $method === 'POST') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant required.'], 403);
        }
        $tid = $resolved['tenant']['id'];
        $body = json_decode(file_get_contents('php://input'), true) ?? [];
        $actor = RbacGuard::resolveActor($pdo, $tid, $masterKey, $body);
        if (!$actor) {
            lobey_json(['error' => 'Please sign in as a student or authorized administrator to configure subjects.'], 401);
        }
        if (!empty($actor['is_support_read_only'])) {
            lobey_json(['error' => 'Support read-only audit sessions cannot perform mutations.'], 403);
        }
        $actorRole = strtolower((string)($actor['role'] ?? ''));

        $isAdminActor = in_array($actorRole, ['school_owner', 'principal', 'teacher', 'bursar', 'platform_superadmin'], true);
        if (!$isAdminActor && $actorRole !== 'student') {
            lobey_json(['error' => 'Please sign in as a student or authorized administrator to configure subjects.'], 403);
        }

        $studentId = trim((string)($body['student_id'] ?? ''));
        if ($actorRole === 'student') {
            // Ensure student can ONLY configure their own linked student record
            $linkedIds = array_values(array_filter(array_map('strval', (array)($actor['linked_student_ids'] ?? []))));
            $matchedStudentId = '';
            if (!empty($linkedIds)) {
                if ($studentId !== '' && in_array($studentId, $linkedIds, true)) {
                    $ownCheck = $pdo->prepare("SELECT id FROM students WHERE tenant_id = :tid AND is_deleted = 0 AND id = :sid LIMIT 1");
                    $ownCheck->execute([':tid' => $tid, ':sid' => $studentId]);
                    $matchedStudentId = (string)($ownCheck->fetchColumn() ?: '');
                }
            } else {
                $code = (string)($actor['staff_or_student_code'] ?? '');
                if ($code !== '') {
                    $ownCheck = $pdo->prepare("SELECT id FROM students WHERE tenant_id = :tid AND is_deleted = 0 AND admission_no = :code LIMIT 1");
                    $ownCheck->execute([':tid' => $tid, ':code' => $code]);
                    $foundId = (string)($ownCheck->fetchColumn() ?: '');
                    if ($foundId !== '' && ($studentId === '' || $studentId === $foundId)) {
                        $matchedStudentId = $foundId;
                    }
                }
            }
            if ($matchedStudentId === '') {
                lobey_json(['error' => 'You can only configure subjects for your own student profile.'], 403);
            }
            $studentId = $matchedStudentId;
        }

        try {
            $tenantDb = new TenantDB($pdo, $tid);
            $cfgService = new TenantConfigService($tenantDb);
            $saved = $cfgService->saveStudentSubjectEnrollment([
                'student_id'            => $studentId,
                'academic_year'         => (string)($body['academic_year'] ?? '2026/2027'),
                'term_label'            => (string)($body['term_label'] ?? 'First Term'),
                'subject_ids'           => is_array($body['subject_ids'] ?? null) ? $body['subject_ids'] : [],
                'configured_by_role'    => $isAdminActor ? 'admin' : 'student',
                'configured_by_user_id' => (string)($actor['id'] ?? $resolveOperatorId($body)),
                'approval_status'       => (string)($body['approval_status'] ?? 'approved'),
                'include_compulsory'    => !empty($body['include_compulsory']),
            ]);
            lobey_json(['status' => 'enrollment_saved', 'enrollment' => $saved]);
        } catch (Throwable $e) {
            $code = (int)$e->getCode();
            $status = ($e instanceof PDOException || $e instanceof Error) ? 500 : (($code >= 400 && $code < 600) ? $code : 422);
            lobey_json(['error' => lobey_public_error($e, 'Server error while loading data.')], $status);
        }
    }

    // 8g. Controls Suite: Admin Bulk Assign Class Arm Subjects or Approve/Lock Enrollment
    if ($uri === '/api/v1/controls/subject-enrollments/bulk' && $method === 'POST') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant required.'], 403);
        }
        $tid = $resolved['tenant']['id'];
        $body = json_decode(file_get_contents('php://input'), true) ?? [];
        RbacGuard::requirePermission($pdo, $tid, $masterKey, $body, 'can_manage_billing');
        $tenantDb = new TenantDB($pdo, $tid);
        $cfgService = new TenantConfigService($tenantDb);

        try {
            $action = (string)($body['action'] ?? 'bulk_class');
            if ($action === 'set_approval') {
                $res = $cfgService->updateEnrollmentApproval(
                    (string)($body['enrollment_id'] ?? ''),
                    (string)($body['approval_status'] ?? 'approved')
                );
                lobey_json(['status' => 'approval_updated'] + $res);
            }

            $res = $cfgService->bulkAssignClassSubjects(
                (string)($body['class_arm_id'] ?? ''),
                (string)($body['academic_year'] ?? '2026/2027'),
                (string)($body['term_label'] ?? 'First Term'),
                is_array($body['subject_ids'] ?? null) ? $body['subject_ids'] : [],
                $resolveOperatorId($body)
            );
            lobey_json(['status' => 'bulk_assigned'] + $res);
        } catch (Throwable $e) {
            $code = (int)$e->getCode();
            $status = ($e instanceof PDOException || $e instanceof Error) ? 500 : (($code >= 400 && $code < 600) ? $code : 422);
            lobey_json(['error' => lobey_public_error($e, 'Server error while loading data.')], $status);
        }
    }

    // 8h. Academics: List Available Academic Sessions
    if ($uri === '/api/v1/academics/sessions' && $method === 'GET') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant context required.'], 403);
        }
        $tid = $resolved['tenant']['id'];
        $tenantDb = new TenantDB($pdo, $tid);
        $cfgService = new TenantConfigService($tenantDb);
        lobey_json([
            'status'   => 'ok',
            'sessions' => $cfgService->getAcademicSessions(),
        ]);
    }

    // 8i. Academics: Fetch Terms for a Selected Session (Strict Dependency: Session ID Required!)
    if ($uri === '/api/v1/academics/terms' && $method === 'GET') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant context required.'], 403);
        }
        $sessionId = trim((string)($_GET['session_id'] ?? ''));
        if ($sessionId === '') {
            lobey_json([
                'error' => 'Academic terms belong to a session. session_id query parameter is required before terms can be fetched.',
            ], 422);
        }

        $tid = $resolved['tenant']['id'];
        $tenantDb = new TenantDB($pdo, $tid);
        $cfgService = new TenantConfigService($tenantDb);
        try {
            $terms = $cfgService->getTermsForSession($sessionId);
            lobey_json([
                'status'     => 'ok',
                'session_id' => $sessionId,
                'terms'      => $terms,
            ]);
        } catch (Throwable $e) {
            lobey_json(['error' => lobey_public_error($e)], 422);
        }
    }

    // 9. Curriculum: Override Per-Tenant Assessment Schema Weights
    if ($uri === '/api/v1/curriculum/override' && $method === 'POST') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant context required.'], 403);
        }
        $body = json_decode(file_get_contents('php://input'), true) ?? [];
        RbacGuard::requirePermission($pdo, $resolved['tenant']['id'], $masterKey, $body, 'can_edit_locked_grades');
        $columns = $body['columns'] ?? [];
        if (!is_array($columns) || empty($columns)) {
            lobey_json(['error' => 'At least one assessment column is required.'], 422);
        }

        $cleanCols = [];
        $sum = 0;
        foreach ($columns as $idx => $col) {
            $label = trim((string)($col['label'] ?? ''));
            $key = preg_replace('/[^a-z0-9_]/', '', strtolower((string)($col['key'] ?? 'col_' . ($idx + 1))));
            $max = (int)($col['max'] ?? 0);
            if ($label === '' || $max <= 0) {
                lobey_json(['error' => 'Every assessment column must have a label and max score > 0.'], 422);
            }
            $cleanCols[] = ['key' => $key ?: ('col_' . ($idx + 1)), 'label' => $label, 'max' => $max];
            $sum += $max;
        }
        if ($sum !== 100) {
            lobey_json(['error' => "Assessment column weights must sum to 100 (currently {$sum})."], 422);
        }

        // Preserve sections & promotion_matrix keys when overriding assessment column weights
        $curStmt = $pdo->prepare("SELECT custom_academic_config FROM tenants WHERE id = :tid LIMIT 1");
        $curStmt->execute([':tid' => $resolved['tenant']['id']]);
        $existingCfg = json_decode((string)$curStmt->fetchColumn(), true);
        if (!is_array($existingCfg)) {
            $existingCfg = [];
        }
        $existingCfg['columns'] = $cleanCols;
        $existingCfg['total'] = 100;

        $config = ['columns' => $cleanCols, 'total' => 100];
        $stmt = $pdo->prepare("UPDATE tenants SET custom_academic_config = :cfg, updated_at = :now WHERE id = :tid");
        $stmt->execute([
            ':cfg' => json_encode($existingCfg, JSON_UNESCAPED_SLASHES),
            ':now' => (int)round(microtime(true) * 1000),
            ':tid' => $resolved['tenant']['id'],
        ]);
        lobey_json(['status' => 'ok', 'assessments' => $config]);
    }

    // 10. Staff & Portal Account Provisioning (with RBAC permissions & Offline PIN)
    if ($uri === '/api/v1/staff/create' && $method === 'POST') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant context required.'], 403);
        }
        $body = json_decode(file_get_contents('php://input'), true) ?? [];
        $tid = $resolved['tenant']['id'];
        RbacGuard::requirePermission($pdo, $tid, $masterKey, $body, 'can_manage_staff');

        $fullName = trim((string)($body['full_name'] ?? ''));
        $email = strtolower(trim((string)($body['email'] ?? '')));
        $rawRole = (string)($body['role'] ?? 'teacher');
        $role = in_array($rawRole, ['principal', 'bursar', 'teacher', 'student', 'parent'], true)
            ? $rawRole
            : 'teacher';
        $prefix = match ($role) {
            'student' => 'STD-',
            'parent'  => 'PRT-',
            default   => 'STF-',
        };
        $code = strtoupper(trim((string)($body['staff_code'] ?? $prefix . random_int(100, 999))));
        $password = (string)($body['password'] ?? '');
        $pin = preg_replace('/[^0-9]/', '', (string)($body['offline_pin'] ?? ''));
        $isStaffRole = in_array($role, ['principal', 'bursar', 'teacher'], true);

        if ($fullName === '' || $email === '' || strlen($password) < 6 || ($isStaffRole && strlen($pin) < 4)) {
            lobey_json(['error' => 'Full name, email, password (6+ chars), and (for staff) 4-6 digit offline PIN are required.'], 422);
        }

        $permPayload = [];
        $defaults = RbacGuard::defaultPermissionsForRole($role);
        $rawPerms = is_array($body['permissions'] ?? null) ? $body['permissions'] : [];
        foreach (array_keys(RbacGuard::CAPABILITIES) as $cap) {
            $permPayload[$cap] = array_key_exists($cap, $rawPerms) ? (bool)$rawPerms[$cap] : $defaults[$cap];
        }
        if (is_array($body['assigned_class_arms'] ?? null)) {
            $permPayload['assigned_class_arms'] = array_values(array_map('strval', $body['assigned_class_arms']));
        }
        if (is_array($body['assigned_subjects'] ?? null)) {
            $permPayload['assigned_subjects'] = array_values(array_map('strval', $body['assigned_subjects']));
        }
        if (is_array($body['linked_student_ids'] ?? null)) {
            $permPayload['linked_student_ids'] = array_values(array_map('strval', $body['linked_student_ids']));
        }
        if (array_key_exists('phone', $body) && trim((string)$body['phone']) !== '') {
            $permPayload['profile'] = is_array($permPayload['profile'] ?? null) ? $permPayload['profile'] : [];
            $permPayload['profile']['phone'] = substr(trim((string)$body['phone']), 0, 40);
        }

        Phase8Migrator::ensure($pdo);
        $roleId = null;
        if (!empty($body['role_id'])) {
            $candRid = trim((string)$body['role_id']);
            $rChk = $pdo->prepare("SELECT id FROM tenant_roles WHERE id = :rid AND tenant_id = :tid AND is_deleted = 0 LIMIT 1");
            $rChk->execute([':rid' => $candRid, ':tid' => $tid]);
            if ($rChk->fetchColumn()) {
                $roleId = $candRid;
            }
        }

        try {
            $uid = lobey_uuid_v4();
            $nowMs = (int)round(microtime(true) * 1000);
            $pinHash = strlen($pin) >= 4 ? hash('sha256', $tid . ':' . $pin) : null;
            $stmt = $pdo->prepare("
                INSERT INTO users (id, tenant_id, full_name, email, staff_or_student_code, password_hash, offline_pin_hash, role, role_id, permissions_json, must_change_password, updated_at)
                VALUES (:id, :tid, :name, :email, :code, :pass, :pin, :role, :role_id, :perms, 1, :now)
            ");
            $stmt->execute([
                ':id'      => $uid,
                ':tid'     => $tid,
                ':name'    => $fullName,
                ':email'   => $email,
                ':code'    => $code,
                ':pass'    => password_hash($password, PASSWORD_BCRYPT),
                ':pin'     => $pinHash,
                ':role'    => $role,
                ':role_id' => $roleId,
                ':perms'   => json_encode($permPayload, JSON_UNESCAPED_SLASHES),
                ':now'     => $nowMs,
            ]);

            $cList = $permPayload['assigned_class_arms'] ?? [];
            $sList = $permPayload['assigned_subjects'] ?? [];
            if (!empty($cList) || !empty($sList)) {
                $insScope = $pdo->prepare("
                    INSERT INTO staff_academic_scopes (id, tenant_id, user_id, class_arm_id, subject_id, scope_role, updated_at, is_deleted)
                    VALUES (:id, :tid, :uid, :cid, :sid, :srole, :now, 0)
                ");
                if (!empty($cList) && !empty($sList)) {
                    foreach ($cList as $cid) {
                        foreach ($sList as $sid) {
                            $insScope->execute([':id' => lobey_uuid_v4(), ':tid' => $tid, ':uid' => $uid, ':cid' => $cid, ':sid' => $sid, ':srole' => $role, ':now' => $nowMs]);
                        }
                    }
                } elseif (!empty($cList)) {
                    foreach ($cList as $cid) {
                        $insScope->execute([':id' => lobey_uuid_v4(), ':tid' => $tid, ':uid' => $uid, ':cid' => $cid, ':sid' => null, ':srole' => $role, ':now' => $nowMs]);
                    }
                } else {
                    foreach ($sList as $sid) {
                        $insScope->execute([':id' => lobey_uuid_v4(), ':tid' => $tid, ':uid' => $uid, ':cid' => null, ':sid' => $sid, ':srole' => $role, ':now' => $nowMs]);
                    }
                }
            }

            lobey_json([
                'status' => 'created',
                'staff'  => [
                    'id'                    => $uid,
                    'tenant_id'             => $tid,
                    'full_name'             => $fullName,
                    'email'                 => $email,
                    'staff_or_student_code' => $code,
                    'role'                  => $role,
                    'role_id'               => $roleId,
                    'offline_pin_hash'      => $pinHash,
                    'must_change_password'  => 1,
                    'permissions_json'      => $permPayload,
                    'resolved_permissions'  => array_intersect_key($permPayload, RbacGuard::CAPABILITIES),
                ],
            ]);
        } catch (Throwable $e) {
            lobey_json(['error' => 'Could not create account (email or code may already exist).'], 409);
        }
    }

    // 10b. RBAC: List All School Users (Staff + Portal Accounts) with Custom Roles & Academic Scopes
    if ($uri === '/api/v1/staff/list' && $method === 'GET') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant context required.'], 403);
        }
        $tid = $resolved['tenant']['id'];
        Phase10Migrator::ensure($pdo);
        $presenceMap = PresenceService::getTenantPresenceMap($pdo, $tid);
        $roles = PermissionGuard::ensureDefaultRolesForTenant($pdo, $tid);
        $rolesById = [];
        foreach ($roles as $r) {
            $rolesById[$r['id']] = $r;
        }
        $scopesByUser = PermissionGuard::fetchAcademicScopesByUser($pdo, $tid);

        $stmt = $pdo->prepare("
            SELECT id, tenant_id, full_name, email, staff_or_student_code, role, role_id, permissions_json, is_active, must_change_password,
                   (offline_pin_hash IS NOT NULL AND offline_pin_hash <> '') AS has_pin,
                   active_status, last_heartbeat_at, last_login_at, updated_at
            FROM users
            WHERE tenant_id = :tid AND is_deleted = 0
            ORDER BY FIELD(role, 'school_owner', 'principal', 'bursar', 'teacher', 'parent', 'student'), full_name ASC
        ");
        $stmt->execute([':tid' => $tid]);
        $users = array_map(static function (array $row) use ($pdo, $tid, $rolesById, $scopesByUser, $presenceMap): array {
            $perm = RbacGuard::resolveUserPermissions($row);
            $eff = PermissionGuard::resolveEffectivePermissions($pdo, $tid, $row, $rolesById, $scopesByUser);
            $p = $presenceMap[$row['id']] ?? null;
            $row['has_pin'] = (bool)$row['has_pin'];
            $row['must_change_password'] = (int)($row['must_change_password'] ?? 0) === 1;
            $row['is_active'] = (bool)$row['is_active'];
            $row['role_id'] = $eff['role_id'];
            $row['role_name'] = $eff['role_name'];
            $row['resolved_permissions'] = $perm['flags'];
            $row['permissions_matrix'] = $eff['permissions_matrix'];
            $row['assigned_class_arms'] = $eff['assigned_class_arms'];
            $row['assigned_subjects'] = $eff['assigned_subjects'];
            $row['academic_scopes'] = $eff['academic_scopes'];
            $row['linked_student_ids'] = $perm['linked_student_ids'];
            $rawPermArr = is_string($row['permissions_json'] ?? null) ? (json_decode($row['permissions_json'], true) ?: []) : [];
            $row['phone'] = (string)($rawPermArr['profile']['phone'] ?? '');
            $row['presence_status'] = $p['active_status'] ?? 'offline';
            $row['last_heartbeat_at'] = $p['last_heartbeat_at'] ?? ($row['last_heartbeat_at'] ? (int)$row['last_heartbeat_at'] : null);
            $row['active_sessions'] = (int)($p['active_sessions'] ?? 0);
            $row['current_path'] = (string)($p['current_path'] ?? '');
            return $row;
        }, $stmt->fetchAll());

        lobey_json([
            'status'       => 'ok',
            'capabilities' => RbacGuard::CAPABILITIES,
            'pages_schema' => PermissionGuard::PAGES,
            'actions_schema' => PermissionGuard::ACTIONS,
            'roles'        => $roles,
            'users'        => $users,
        ]);
    }

    // 10b-2. School Custom Roles CRUD (/api/v1/roles/list, /save, /delete)
    if ($uri === '/api/v1/roles/list' && $method === 'GET') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant context required.'], 403);
        }
        $tid = $resolved['tenant']['id'];
        $roles = PermissionGuard::ensureDefaultRolesForTenant($pdo, $tid);
        lobey_json([
            'status'         => 'ok',
            'pages_schema'   => PermissionGuard::PAGES,
            'actions_schema' => PermissionGuard::ACTIONS,
            'roles'          => $roles,
        ]);
    }

    if ($uri === '/api/v1/roles/save' && $method === 'POST') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant context required.'], 403);
        }
        $body = json_decode(file_get_contents('php://input'), true) ?? [];
        $tid = $resolved['tenant']['id'];
        RbacGuard::requirePermission($pdo, $tid, $masterKey, $body, 'can_manage_staff');
        Phase8Migrator::ensure($pdo);

        $id = trim((string)($body['id'] ?? '')) ?: lobey_uuid_v4();
        $name = trim((string)($body['name'] ?? ''));
        $description = trim((string)($body['description'] ?? ''));
        if ($name === '' || strlen($name) < 2) {
            lobey_json(['error' => 'Role name must be at least 2 characters.'], 422);
        }

        $rawSlug = trim((string)($body['slug'] ?? ''));
        $slug = strtolower(preg_replace('/[^a-z0-9_]+/', '_', $rawSlug !== '' ? $rawSlug : $name));
        $slug = trim($slug, '_') ?: ('role_' . substr(str_replace('-', '', $id), 0, 6));

        $matrix = PermissionGuard::sanitizeMatrix(is_array($body['permissions_matrix'] ?? null) ? $body['permissions_matrix'] : []);
        $nowMs = (int)round(microtime(true) * 1000);

        $existingStmt = $pdo->prepare("SELECT id, is_system_default FROM tenant_roles WHERE id = :id AND tenant_id = :tid LIMIT 1");
        $existingStmt->execute([':id' => $id, ':tid' => $tid]);
        $existingRole = $existingStmt->fetch();

        try {
            if ($existingRole) {
                $upd = $pdo->prepare("
                    UPDATE tenant_roles
                    SET name = :name, description = :desc, permissions_matrix_json = :matrix, updated_at = :now, is_deleted = 0
                    WHERE id = :id AND tenant_id = :tid
                ");
                $upd->execute([
                    ':name'   => substr($name, 0, 100),
                    ':desc'   => substr($description, 0, 255),
                    ':matrix' => json_encode($matrix, JSON_UNESCAPED_SLASHES),
                    ':now'    => $nowMs,
                    ':id'     => $id,
                    ':tid'    => $tid,
                ]);
            } else {
                // Ensure slug uniqueness per tenant
                $slugCheck = $pdo->prepare("SELECT 1 FROM tenant_roles WHERE tenant_id = :tid AND slug = :slug LIMIT 1");
                $slugCheck->execute([':tid' => $tid, ':slug' => $slug]);
                if ($slugCheck->fetchColumn()) {
                    $slug .= '_' . random_int(10, 99);
                }
                $ins = $pdo->prepare("
                    INSERT INTO tenant_roles (id, tenant_id, name, slug, description, is_system_default, permissions_matrix_json, updated_at, is_deleted)
                    VALUES (:id, :tid, :name, :slug, :desc, 0, :matrix, :now, 0)
                ");
                $ins->execute([
                    ':id'     => $id,
                    ':tid'    => $tid,
                    ':name'   => substr($name, 0, 100),
                    ':slug'   => substr($slug, 0, 80),
                    ':desc'   => substr($description, 0, 255),
                    ':matrix' => json_encode($matrix, JSON_UNESCAPED_SLASHES),
                    ':now'    => $nowMs,
                ]);
            }
            lobey_json([
                'status' => 'role_saved',
                'role'   => [
                    'id'                 => $id,
                    'name'               => $name,
                    'slug'               => $slug,
                    'description'        => $description,
                    'permissions_matrix' => $matrix,
                ],
                'roles' => PermissionGuard::ensureDefaultRolesForTenant($pdo, $tid),
            ]);
        } catch (Throwable $e) {
            lobey_json(['error' => 'Could not save role: ' . lobey_public_error($e)], 422);
        }
    }

    if ($uri === '/api/v1/roles/delete' && $method === 'POST') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant context required.'], 403);
        }
        $body = json_decode(file_get_contents('php://input'), true) ?? [];
        $tid = $resolved['tenant']['id'];
        RbacGuard::requirePermission($pdo, $tid, $masterKey, $body, 'can_manage_staff');

        $roleId = trim((string)($body['role_id'] ?? ''));
        $chk = $pdo->prepare("SELECT id, is_system_default FROM tenant_roles WHERE id = :id AND tenant_id = :tid LIMIT 1");
        $chk->execute([':id' => $roleId, ':tid' => $tid]);
        $row = $chk->fetch();
        if (!$row) {
            lobey_json(['error' => 'Role not found.'], 404);
        }
        if ((int)$row['is_system_default'] === 1) {
            lobey_json(['error' => 'System default roles cannot be deleted (you can edit their permissions instead).'], 422);
        }

        $nowMs = (int)round(microtime(true) * 1000);
        $pdo->prepare("UPDATE users SET role_id = NULL, updated_at = :now WHERE tenant_id = :tid AND role_id = :rid")
            ->execute([':now' => $nowMs, ':tid' => $tid, ':rid' => $roleId]);
        $pdo->prepare("UPDATE tenant_roles SET is_deleted = 1, updated_at = :now WHERE id = :rid AND tenant_id = :tid")
            ->execute([':now' => $nowMs, ':rid' => $roleId, ':tid' => $tid]);

        lobey_json(['status' => 'deleted', 'roles' => PermissionGuard::ensureDefaultRolesForTenant($pdo, $tid)]);
    }

    // 10c. RBAC: Update Staff Custom Role, Academic Scopes, Capability Flags & Active Status
    if ($uri === '/api/v1/staff/update-permissions' && $method === 'POST') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant context required.'], 403);
        }
        $body = json_decode(file_get_contents('php://input'), true) ?? [];
        $tid = $resolved['tenant']['id'];
        RbacGuard::requirePermission($pdo, $tid, $masterKey, $body, 'can_manage_staff');
        Phase8Migrator::ensure($pdo);

        $targetId = trim((string)($body['user_id'] ?? ''));
        if ($targetId === '') {
            lobey_json(['error' => 'user_id is required.'], 422);
        }

        $curStmt = $pdo->prepare("SELECT * FROM users WHERE id = :id AND tenant_id = :tid AND is_deleted = 0 LIMIT 1");
        $curStmt->execute([':id' => $targetId, ':tid' => $tid]);
        $target = $curStmt->fetch();
        if (!$target) {
            lobey_json(['error' => 'User account not found.'], 404);
        }

        $existing = is_string($target['permissions_json'] ?? null)
            ? (json_decode($target['permissions_json'], true) ?: [])
            : [];
        if (is_array($body['permissions'] ?? null)) {
            foreach (array_keys(RbacGuard::CAPABILITIES) as $cap) {
                if (array_key_exists($cap, $body['permissions'])) {
                    $existing[$cap] = (bool)$body['permissions'][$cap];
                }
            }
        }
        if (array_key_exists('matrix_override', $body)) {
            if (is_array($body['matrix_override'])) {
                $existing['matrix_override'] = $body['matrix_override'];
            } else {
                unset($existing['matrix_override']);
            }
        }
        if (array_key_exists('assigned_class_arms', $body) && is_array($body['assigned_class_arms'])) {
            $existing['assigned_class_arms'] = array_values(array_map('strval', $body['assigned_class_arms']));
        }
        if (array_key_exists('assigned_subjects', $body) && is_array($body['assigned_subjects'])) {
            $existing['assigned_subjects'] = array_values(array_map('strval', $body['assigned_subjects']));
        }
        if (array_key_exists('linked_student_ids', $body) && is_array($body['linked_student_ids'])) {
            $existing['linked_student_ids'] = array_values(array_map('strval', $body['linked_student_ids']));
        }
        if (array_key_exists('phone', $body)) {
            $existing['profile'] = is_array($existing['profile'] ?? null) ? $existing['profile'] : [];
            $existing['profile']['phone'] = substr(trim((string)$body['phone']), 0, 40);
        }

        $newFullName = !empty($body['full_name']) ? substr(trim((string)$body['full_name']), 0, 120) : (string)$target['full_name'];
        $newEmail = !empty($body['email']) ? strtolower(trim((string)$body['email'])) : (string)$target['email'];

        $newRole = $target['role'];
        if ($target['role'] !== 'school_owner' && !empty($body['role']) && in_array($body['role'], ['principal', 'bursar', 'teacher', 'student', 'parent'], true)) {
            $newRole = (string)$body['role'];
        }

        $newRoleId = $target['role_id'] ?? null;
        if ($target['role'] !== 'school_owner' && array_key_exists('role_id', $body)) {
            $candRoleId = trim((string)($body['role_id'] ?? ''));
            if ($candRoleId === '') {
                $newRoleId = null;
            } else {
                $rChk = $pdo->prepare("SELECT id FROM tenant_roles WHERE id = :rid AND tenant_id = :tid AND is_deleted = 0 LIMIT 1");
                $rChk->execute([':rid' => $candRoleId, ':tid' => $tid]);
                if ($rChk->fetchColumn()) {
                    $newRoleId = $candRoleId;
                }
            }
        }

        $isActive = ($target['role'] === 'school_owner')
            ? 1
            : (array_key_exists('is_active', $body) ? ($body['is_active'] ? 1 : 0) : (int)$target['is_active']);

        $nowMs = (int)round(microtime(true) * 1000);
        $upd = $pdo->prepare("
            UPDATE users
            SET full_name = :fname, email = :email, role = :role, role_id = :role_id, permissions_json = :perms, is_active = :active, updated_at = :now
            WHERE id = :id AND tenant_id = :tid
        ");
        $upd->execute([
            ':fname'   => $newFullName,
            ':email'   => $newEmail,
            ':role'    => $newRole,
            ':role_id' => $newRoleId,
            ':perms'   => json_encode($existing, JSON_UNESCAPED_SLASHES),
            ':active'  => $isActive,
            ':now'     => $nowMs,
            ':id'      => $targetId,
            ':tid'     => $tid,
        ]);

        // Persist relational staff_academic_scopes rows whenever class or subject assignments are submitted
        if (array_key_exists('assigned_class_arms', $body) || array_key_exists('assigned_subjects', $body)) {
            $pdo->prepare("UPDATE staff_academic_scopes SET is_deleted = 1, updated_at = :now WHERE tenant_id = :tid AND user_id = :uid")
                ->execute([':now' => $nowMs, ':tid' => $tid, ':uid' => $targetId]);
            $cList = is_array($existing['assigned_class_arms'] ?? null) ? $existing['assigned_class_arms'] : [];
            $sList = is_array($existing['assigned_subjects'] ?? null) ? $existing['assigned_subjects'] : [];
            $insScope = $pdo->prepare("
                INSERT INTO staff_academic_scopes (id, tenant_id, user_id, class_arm_id, subject_id, scope_role, updated_at, is_deleted)
                VALUES (:id, :tid, :uid, :cid, :sid, :srole, :now, 0)
            ");
            if (!empty($cList) && !empty($sList)) {
                foreach ($cList as $cid) {
                    foreach ($sList as $sid) {
                        $insScope->execute([
                            ':id'    => lobey_uuid_v4(),
                            ':tid'   => $tid,
                            ':uid'   => $targetId,
                            ':cid'   => $cid,
                            ':sid'   => $sid,
                            ':srole' => $newRole,
                            ':now'   => $nowMs,
                        ]);
                    }
                }
            } elseif (!empty($cList)) {
                foreach ($cList as $cid) {
                    $insScope->execute([
                        ':id'    => lobey_uuid_v4(),
                        ':tid'   => $tid,
                        ':uid'   => $targetId,
                        ':cid'   => $cid,
                        ':sid'   => null,
                        ':srole' => $newRole,
                        ':now'   => $nowMs,
                    ]);
                }
            } elseif (!empty($sList)) {
                foreach ($sList as $sid) {
                    $insScope->execute([
                        ':id'    => lobey_uuid_v4(),
                        ':tid'   => $tid,
                        ':uid'   => $targetId,
                        ':cid'   => null,
                        ':sid'   => $sid,
                        ':srole' => $newRole,
                        ':now'   => $nowMs,
                    ]);
                }
            }
        }

        lobey_json(['status' => 'updated', 'user_id' => $targetId, 'role' => $newRole, 'role_id' => $newRoleId, 'permissions' => $existing]);
    }

    // 10d. RBAC: Issue or Reset 4-6 Digit Offline Terminal PIN
    if ($uri === '/api/v1/staff/reset-pin' && $method === 'POST') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant context required.'], 403);
        }
        $body = json_decode(file_get_contents('php://input'), true) ?? [];
        $tid = $resolved['tenant']['id'];
        RbacGuard::requirePermission($pdo, $tid, $masterKey, $body, 'can_manage_staff');

        $targetId = trim((string)($body['user_id'] ?? ''));
        $pin = preg_replace('/[^0-9]/', '', (string)($body['offline_pin'] ?? ''));
        if ($targetId === '' || strlen($pin) < 4 || strlen($pin) > 6) {
            lobey_json(['error' => 'Valid user_id and 4-6 digit numeric PIN are required.'], 422);
        }

        $pinHash = hash('sha256', $tid . ':' . $pin);
        $upd = $pdo->prepare("UPDATE users SET offline_pin_hash = :pin, updated_at = :now WHERE id = :id AND tenant_id = :tid");
        $upd->execute([
            ':pin' => $pinHash,
            ':now' => (int)round(microtime(true) * 1000),
            ':id'  => $targetId,
            ':tid' => $tid,
        ]);
        lobey_json(['status' => 'pin_updated', 'user_id' => $targetId, 'offline_pin_hash' => $pinHash]);
    }

    // 10e. RBAC: Admin Reset Staff Password & Terminal PIN
    if ($uri === '/api/v1/staff/admin-reset' && $method === 'POST') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant context required.'], 403);
        }
        $body = json_decode(file_get_contents('php://input'), true) ?? [];
        $tid = $resolved['tenant']['id'];
        RbacGuard::requirePermission($pdo, $tid, $masterKey, $body, 'can_manage_staff');

        $targetId = trim((string)($body['user_id'] ?? ''));
        $tempPass = (string)($body['temporary_password'] ?? $body['password'] ?? '');
        $pin = preg_replace('/[^0-9]/', '', (string)($body['offline_pin'] ?? ''));
        $requireChange = isset($body['must_change_password']) ? ((bool)$body['must_change_password'] ? 1 : 0) : 1;

        if ($targetId === '') {
            lobey_json(['error' => 'user_id is required.'], 422);
        }
        if ($tempPass === '' && $pin === '') {
            lobey_json(['error' => 'Either temporary password or offline PIN must be provided.'], 422);
        }
        if ($tempPass !== '' && strlen($tempPass) < 6) {
            lobey_json(['error' => 'Password must be at least 6 characters long.'], 422);
        }
        if ($pin !== '' && (strlen($pin) < 4 || strlen($pin) > 6)) {
            lobey_json(['error' => 'Offline PIN must be 4 to 6 digits.'], 422);
        }

        $nowMs = (int)round(microtime(true) * 1000);
        $updates = ['updated_at = :now'];
        $params = [':now' => $nowMs, ':id' => $targetId, ':tid' => $tid];

        if ($tempPass !== '') {
            $updates[] = 'password_hash = :pass';
            $params[':pass'] = password_hash($tempPass, PASSWORD_BCRYPT);
            $updates[] = 'must_change_password = :mcp';
            $params[':mcp'] = $requireChange;
        }
        if ($pin !== '') {
            $updates[] = 'offline_pin_hash = :pin';
            $params[':pin'] = hash('sha256', $tid . ':' . $pin);
        }

        $sql = "UPDATE users SET " . implode(', ', $updates) . " WHERE id = :id AND tenant_id = :tid";
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);

        PermissionGuard::logAudit($pdo, $tid, (string)($body['operator_id'] ?? 'admin'), 'staff_credentials_reset', [
            'target_user_id'       => $targetId,
            'password_reset'       => $tempPass !== '',
            'pin_reset'            => $pin !== '',
            'must_change_password' => $requireChange,
        ]);

        lobey_json([
            'status'               => 'credentials_reset',
            'user_id'              => $targetId,
            'must_change_password' => $requireChange,
            'has_pin'              => $pin !== '',
        ]);
    }

    // 11a. Bursary: Single-Tenant Snapshot & Role-Masked KPIs (JWT permissions_matrix_json)
    if ($uri === '/api/v1/bursary/snapshot' && $method === 'GET') {
        try {
            $bursaryCtrl = new BursaryController($pdo, $masterKey);
            $sinceMs = max(0, (int)($_GET['since'] ?? 0));
            $currency = (string)($_GET['currency'] ?? 'NGN');
            lobey_json($bursaryCtrl->getSnapshot($sinceMs, $requestClaims, $currency));
        } catch (Throwable $e) {
            $code = ($e->getCode() >= 400 && $e->getCode() < 600) ? (int)$e->getCode() : 400;
            lobey_json(['error' => lobey_public_error($e)], $code);
        }
    }

    // 11b. Bursary: Dedicated Atomic Offline Sync Endpoint
    if ($uri === '/api/v1/bursary/sync' && $method === 'POST') {
        $body = json_decode(file_get_contents('php://input') ?: '{}', true) ?? [];
        try {
            $bursaryCtrl = new BursaryController($pdo, $masterKey);
            $mutations = is_array($body['mutations'] ?? null) ? $body['mutations'] : [];
            $lastSyncMs = max(0, (int)($body['last_sync_ms'] ?? 0));
            lobey_json($bursaryCtrl->syncMutations($mutations, $lastSyncMs, $requestClaims));
        } catch (Throwable $e) {
            $code = ($e->getCode() >= 400 && $e->getCode() < 600) ? (int)$e->getCode() : 400;
            lobey_json(['error' => lobey_public_error($e)], $code);
        }
    }

    // 11c. Bursary: Raw-HTML Contract, Invoice & Receipt Templates (Zero JS Permitted)
    if ($uri === '/api/v1/bursary/templates' && $method === 'GET') {
        try {
            $bursaryCtrl = new BursaryController($pdo, $masterKey);
            $snap = $bursaryCtrl->getSnapshot(0, $requestClaims);
            lobey_json([
                'status'    => 'ok',
                'templates' => $snap['bursary_document_templates'],
            ]);
        } catch (Throwable $e) {
            lobey_json(['error' => lobey_public_error($e)], 400);
        }
    }

    if ($uri === '/api/v1/bursary/templates/save' && $method === 'POST') {
        $body = json_decode(file_get_contents('php://input') ?: '{}', true) ?? [];
        try {
            $bursaryCtrl = new BursaryController($pdo, $masterKey);
            lobey_json($bursaryCtrl->saveTemplate($body, $requestClaims));
        } catch (Throwable $e) {
            $code = ($e->getCode() >= 400 && $e->getCode() < 600) ? (int)$e->getCode() : 422;
            lobey_json(['error' => lobey_public_error($e)], $code);
        }
    }

    // 11d. Bursary: Paystack Online Checkout Initialization (Uses School's Vaulted Keys + Split Subaccount)
    if ($uri === '/api/v1/bursary/paystack/initialize' && $method === 'POST') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified school workspace required.'], 403);
        }
        $access = PlanEntitlementGuard::checkModuleAccess($pdo, $resolved['tenant']['id'], 'paystack_gateway');
        if (!$access['allowed']) {
            lobey_json(['error' => $access['reason'], 'code' => $access['code']], 403);
        }
        $body = json_decode(file_get_contents('php://input') ?: '{}', true) ?? [];
        try {
            $tenantDb = new TenantDB($pdo, $resolved['tenant']['id']);
            $vault = new PluginVaultService($tenantDb, $masterKey);
            $bursaryCtrl = new BursaryController($pdo, $masterKey);

            $body['callback_url'] = $body['callback_url']
                ?? "{$scheme}://{$resolved['tenant']['subdomain']}.{$baseDomain}/bursary";
            $body['email'] = $body['email'] ?? ('bursary@' . $baseDomain);

            $expectedHost = (string)($_SERVER['HTTP_HOST'] ?? $baseDomain);
            $result = $bursaryCtrl->initializePaystack($body, $requestClaims, $vault, $expectedHost);
            lobey_json(['status' => 'ok'] + $result);
        } catch (Throwable $e) {
            $code = ($e->getCode() >= 400 && $e->getCode() < 600) ? (int)$e->getCode() : 400;
            lobey_json(['error' => lobey_public_error($e)], $code);
        }
    }

    // 12. Bursary: Paystack Transaction Verification & Append-Only Ledger Credit
    if ($uri === '/api/v1/bursary/paystack/verify' && $method === 'POST') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified school workspace required.'], 403);
        }
        $access = PlanEntitlementGuard::checkModuleAccess($pdo, $resolved['tenant']['id'], 'paystack_gateway');
        if (!$access['allowed']) {
            lobey_json(['error' => $access['reason'], 'code' => $access['code']], 403);
        }
        $body = json_decode(file_get_contents('php://input') ?: '{}', true) ?? [];
        $body['recorded_by'] = $resolveOperatorId($body);

        try {
            $tenantDb = new TenantDB($pdo, $resolved['tenant']['id']);
            $vault = new PluginVaultService($tenantDb, $masterKey);
            $bursaryCtrl = new BursaryController($pdo, $masterKey);
            lobey_json($bursaryCtrl->verifyPaystack($body, $requestClaims, $vault));
        } catch (Throwable $e) {
            $code = ($e->getCode() >= 400 && $e->getCode() < 600) ? (int)$e->getCode() : 400;
            lobey_json(['error' => lobey_public_error($e)], $code);
        }
    }

    // 12b. Bursary: Mono Direct Debit Mandate Initialization & Verification
    if ($uri === '/api/v1/bursary/mono/initialize' && $method === 'POST') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified school workspace required.'], 403);
        }
        $access = PlanEntitlementGuard::checkModuleAccess($pdo, $resolved['tenant']['id'], 'mono_direct_debit');
        if (!$access['allowed']) {
            lobey_json(['error' => $access['reason'], 'code' => $access['code']], 403);
        }
        $body = json_decode(file_get_contents('php://input') ?: '{}', true) ?? [];
        try {
            $tenantDb = new TenantDB($pdo, $resolved['tenant']['id']);
            $vault = new PluginVaultService($tenantDb, $masterKey);
            $bursaryCtrl = new BursaryController($pdo, $masterKey);
            $expectedHost = (string)($_SERVER['HTTP_HOST'] ?? $baseDomain);
            lobey_json($bursaryCtrl->initializeMonoMandate($body, $requestClaims, $vault, $expectedHost));
        } catch (Throwable $e) {
            $code = ($e->getCode() >= 400 && $e->getCode() < 600) ? (int)$e->getCode() : 400;
            lobey_json(['error' => lobey_public_error($e)], $code);
        }
    }

    if ($uri === '/api/v1/bursary/mono/verify' && $method === 'POST') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified school workspace required.'], 403);
        }
        $access = PlanEntitlementGuard::checkModuleAccess($pdo, $resolved['tenant']['id'], 'mono_direct_debit');
        if (!$access['allowed']) {
            lobey_json(['error' => $access['reason'], 'code' => $access['code']], 403);
        }
        $body = json_decode(file_get_contents('php://input') ?: '{}', true) ?? [];
        try {
            $tenantDb = new TenantDB($pdo, $resolved['tenant']['id']);
            $vault = new PluginVaultService($tenantDb, $masterKey);
            $bursaryCtrl = new BursaryController($pdo, $masterKey);
            lobey_json($bursaryCtrl->verifyMonoMandate($body, $requestClaims, $vault));
        } catch (Throwable $e) {
            $code = ($e->getCode() >= 400 && $e->getCode() < 600) ? (int)$e->getCode() : 400;
            lobey_json(['error' => lobey_public_error($e)], $code);
        }
    }

    // 12c. Security: Revoke Authorized Shared Terminal
    if ($uri === '/api/v1/terminals/revoke' && $method === 'POST') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant context required.'], 403);
        }
        $body = json_decode(file_get_contents('php://input'), true) ?? [];
        RbacGuard::requirePermission($pdo, $resolved['tenant']['id'], $masterKey, $body, 'can_manage_staff');
        $terminalId = trim((string)($body['terminal_id'] ?? ''));
        if ($terminalId === '') {
            lobey_json(['error' => 'terminal_id is required.'], 422);
        }
        $stmt = $pdo->prepare("
            UPDATE terminal_devices
            SET is_authorized = 0, updated_at = :now
            WHERE id = :id AND tenant_id = :tid
        ");
        $stmt->execute([
            ':now' => (int)round(microtime(true) * 1000),
            ':id'  => $terminalId,
            ':tid' => $resolved['tenant']['id'],
        ]);
        lobey_json(['status' => 'revoked', 'terminal_id' => $terminalId]);
    }

    // 12d. Security: Terminal PIN Unlock with Sliding Window Rate-Limiter (5 attempts -> 15 min lockout + failed_pin audit log)
    if ($uri === '/api/v1/terminals/unlock' && $method === 'POST') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified school workspace required.'], 403);
        }

        $body = json_decode(file_get_contents('php://input'), true) ?? [];
        $staffId = trim((string)($body['staff_id'] ?? $body['user_id'] ?? ''));
        $rawPin = trim((string)($body['pin'] ?? $body['offline_pin'] ?? ''));
        $deviceId = trim((string)($body['device_id'] ?? $body['terminal_device_id'] ?? ''));
        $tid = $resolved['tenant']['id'];

        if ($staffId === '' || $rawPin === '') {
            lobey_json(['error' => 'staff_id and pin are required.'], 422);
        }

        $rateKey = RateLimiter::clientIp() . '|' . $tid . '|' . $staffId;
        $limiter = new RateLimiter($pdo);

        // 15-minute lockout (900 seconds) window with 5 attempts max
        $limitState = $limiter->check('terminal_pin_unlock', $rateKey, 5, 900);
        if ($limitState['blocked']) {
            header('Retry-After: ' . $limitState['retry_after_sec']);
            $mins = max(1, (int)ceil($limitState['retry_after_sec'] / 60));
            lobey_json([
                'error'           => "Terminal locked after 5 failed PIN attempts. Try again in {$mins} minute(s).",
                'code'            => 'PIN_LOCKED',
                'retry_after_sec' => $limitState['retry_after_sec'],
            ], 429);
        }

        Phase8Migrator::ensure($pdo);
        $stmt = $pdo->prepare("
            SELECT id, tenant_id, full_name, email, staff_or_student_code, offline_pin_hash, role, role_id, permissions_json, is_active
            FROM users
            WHERE id = :id AND tenant_id = :tid AND is_deleted = 0
            LIMIT 1
        ");
        $stmt->execute([':id' => $staffId, ':tid' => $tid]);
        $user = $stmt->fetch();

        $expectedHash = hash('sha256', $tid . ':' . $rawPin);
        if (!$user || (int)$user['is_active'] !== 1 || empty($user['offline_pin_hash']) || !hash_equals((string)$user['offline_pin_hash'], $expectedHash)) {
            $hit = $limiter->hit('terminal_pin_unlock', $rateKey, 5, 900, 900);

            // Record failed_pin event in terminal_audit_logs
            try {
                $nowMs = (int)round(microtime(true) * 1000);
                $auditId = lobey_uuid_v4();
                $aStmt = $pdo->prepare("
                    INSERT INTO terminal_audit_logs (id, tenant_id, terminal_device_id, user_id, event_type, occurred_at_ms)
                    VALUES (:id, :tid, :dev, :uid, 'failed_pin', :ts)
                ");
                $aStmt->execute([
                    ':id'  => $auditId,
                    ':tid' => $tid,
                    ':dev' => $deviceId !== '' ? $deviceId : null,
                    ':uid' => $staffId,
                    ':ts'  => $nowMs,
                ]);
            } catch (Throwable) {
                // Non-blocking audit failure
            }

            $msg = $hit['blocked']
                ? 'Terminal locked for 15 minutes after 5 failed PIN attempts.'
                : "Incorrect offline PIN. {$hit['remaining']} attempt(s) remaining before temporary terminal lockout.";
            lobey_json(['error' => $msg, 'remaining_attempts' => $hit['remaining']], $hit['blocked'] ? 429 : 401);
        }

        $limiter->clear('terminal_pin_unlock', $rateKey);

        // Record successful pin_unlock event in terminal_audit_logs
        try {
            $nowMs = (int)round(microtime(true) * 1000);
            $auditId = lobey_uuid_v4();
            $aStmt = $pdo->prepare("
                INSERT INTO terminal_audit_logs (id, tenant_id, terminal_device_id, user_id, event_type, occurred_at_ms)
                VALUES (:id, :tid, :dev, :uid, 'pin_unlock', :ts)
            ");
            $aStmt->execute([
                ':id'  => $auditId,
                ':tid' => $tid,
                ':dev' => $deviceId !== '' ? $deviceId : null,
                ':uid' => $staffId,
                ':ts'  => $nowMs,
            ]);
        } catch (Throwable) {
            // Non-blocking
        }

        $perm = RbacGuard::resolveUserPermissions($user);
        $eff = PermissionGuard::resolveEffectivePermissions($pdo, $tid, $user);
        $user['resolved_permissions'] = $perm['flags'];
        $user['role_id'] = $eff['role_id'];
        $user['role_name'] = $eff['role_name'];
        $user['permissions_matrix'] = $eff['permissions_matrix'];
        $user['assigned_class_arms'] = $eff['assigned_class_arms'];
        $user['assigned_subjects'] = $eff['assigned_subjects'];
        $user['academic_scopes'] = $eff['academic_scopes'];
        $user['linked_student_ids'] = $perm['linked_student_ids'];
        $user['profile'] = $perm['profile'];

        lobey_json([
            'status' => 'unlocked',
            'user'   => $user,
        ]);
    }

    // 13. Bi-Directional Idempotent Offline Sync Endpoint (Academics + Bursary + CBT + Remarks + Terminals)
    if ($uri === '/api/v1/sync' && $method === 'POST') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant required.'], 403);
        }
        Phase7Migrator::ensure($pdo);
        Phase8Migrator::ensure($pdo);
        Phase9Migrator::ensure($pdo);
        $body = json_decode(file_get_contents('php://input'), true) ?? [];
        $tid = $resolved['tenant']['id'];
        $actor = RbacGuard::resolveActor($pdo, $tid, $masterKey, $body);
        $tenantDb = new TenantDB($pdo, $tid);
        $processor = new SyncProcessor($tenantDb);

        try {
            $result = $processor->processBatch(
                is_array($body['mutations'] ?? null) ? $body['mutations'] : [],
                (int)($body['last_sync_ms'] ?? 0),
                $actor
            );
            lobey_json($result);
        } catch (Throwable $e) {
            lobey_json(['status' => 'error', 'message' => lobey_public_error($e)], 500);
        }
    }

    // 14. Report Cards & Broadsheet Server-Side Print Endpoint (HTML A4 Print / Save PDF)
    if ($uri === '/api/v1/report-cards/print' && $method === 'GET') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant context required.'], 403);
        }
        $tid = $resolved['tenant']['id'];
        [$actor, $mode, $classArmId, $academicYear, $termLabel, $studentId] = lobey_authorize_report_card(
            $pdo,
            $tid,
            $masterKey,
            $_GET,
            'Authenticated session required to view report cards.'
        );

        $tenantDb = new TenantDB($pdo, $tid);
        $renderer = new ReportCardRenderer($tenantDb, $resolved['tenant']);
        header('Content-Type: text/html; charset=UTF-8');
        echo $renderer->renderHtml($mode, $classArmId, $academicYear, $termLabel, $studentId);
        exit;
    }

    if ($uri === '/api/v1/report-cards/pdf' && $method === 'GET') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant context required.'], 403);
        }
        $tid = $resolved['tenant']['id'];
        [$actor, $mode, $classArmId, $academicYear, $termLabel, $studentId] = lobey_authorize_report_card(
            $pdo,
            $tid,
            $masterKey,
            $_GET,
            'Authenticated session required to download report card PDFs.'
        );

        if (!class_exists(\Dompdf\Dompdf::class)) {
            lobey_json(['error' => 'Dompdf library is not installed on this server.'], 500);
        }

        $tenantDb = new TenantDB($pdo, $tid);
        $renderer = new ReportCardRenderer($tenantDb, $resolved['tenant']);
        $html = $renderer->renderHtml($mode, $classArmId, $academicYear, $termLabel, $studentId);

        $options = new \Dompdf\Options();
        $options->set('isRemoteEnabled', false);
        $options->set('isHtml5ParserEnabled', true);

        $dompdf = new \Dompdf\Dompdf($options);
        $dompdf->loadHtml($html, 'UTF-8');
        $dompdf->setPaper('A4', $mode === 'broadsheet' ? 'landscape' : 'portrait');
        $dompdf->render();

        $filename = sprintf('lobey-report-%s-%s.pdf', $mode, preg_replace('/[^a-zA-Z0-9_-]+/', '-', $studentId ?: $classArmId));
        header('Content-Type: application/pdf');
        header('Content-Disposition: inline; filename="' . $filename . '"');
        header('Cache-Control: private, max-age=0, must-revalidate');
        echo $dompdf->output();
        exit;
    }

    // 15. Student & Parent Self-Service Portal Data (Read-Only Scoped to Logged-In Student/Parent)
    if ($uri === '/api/v1/portal/me' && $method === 'GET') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant context required.'], 403);
        }
        $tid = $resolved['tenant']['id'];
        $actor = RbacGuard::resolveActor($pdo, $tid, $masterKey);
        if (!$actor) {
            lobey_json(['error' => 'Please sign in to view the Student & Parent Portal.'], 401);
        }

        // Resolve linked student record(s)
        $linkedIds = $actor['linked_student_ids'] ?? [];
        $students = [];
        if (!empty($linkedIds)) {
            $placeholders = implode(',', array_fill(0, count($linkedIds), '?'));
            $stmt = $pdo->prepare("SELECT * FROM students WHERE tenant_id = ? AND is_deleted = 0 AND id IN ({$placeholders}) ORDER BY first_name ASC");
            $stmt->execute(array_merge([$tid], $linkedIds));
            $students = $stmt->fetchAll();
        }
        if (empty($students)) {
            // Match by admission_no === staff_or_student_code, or guardian email/name match
            $stmt = $pdo->prepare("
                SELECT * FROM students
                WHERE tenant_id = :tid AND is_deleted = 0
                  AND (admission_no = :code OR LOWER(guardian_name) = LOWER(:gname))
                ORDER BY first_name ASC
            ");
            $stmt->execute([
                ':tid'   => $tid,
                ':code'  => (string)$actor['staff_or_student_code'],
                ':gname' => (string)$actor['full_name'],
            ]);
            $students = $stmt->fetchAll();
        }
        if (empty($students) && in_array($actor['role'], ['school_owner', 'principal'], true)) {
            $stmt = $pdo->prepare("SELECT * FROM students WHERE tenant_id = :tid AND is_deleted = 0 ORDER BY first_name ASC LIMIT 25");
            $stmt->execute([':tid' => $tid]);
            $students = $stmt->fetchAll();
        }

        $studentIds = array_column($students, 'id');
        $classArmIds = array_values(array_unique(array_filter(array_column($students, 'class_arm_id'))));

        $arms = [];
        $subjects = [];
        $assessments = [];
        $classAssessments = [];
        $attendance = [];
        $ledger = [];
        $remarks = [];

        if (!empty($studentIds)) {
            $sPlace = implode(',', array_fill(0, count($studentIds), '?'));
            $subStmt = $pdo->prepare("SELECT * FROM subjects WHERE tenant_id = :tid AND is_deleted = 0 ORDER BY name ASC");
            $subStmt->execute([':tid' => $tid]);
            $subjects = $subStmt->fetchAll();

            if (!empty($classArmIds)) {
                $cPlace = implode(',', array_fill(0, count($classArmIds), '?'));
                $aStmt = $pdo->prepare("SELECT * FROM class_arms WHERE tenant_id = ? AND is_deleted = 0 AND id IN ({$cPlace})");
                $aStmt->execute(array_merge([$tid], $classArmIds));
                $arms = $aStmt->fetchAll();

                // Include anonymized class scores so class averages & positions compute accurately
                $caStmt = $pdo->prepare("SELECT id, student_id, class_arm_id, subject_id, academic_year, term_label, total_score FROM assessments WHERE tenant_id = ? AND is_deleted = 0 AND class_arm_id IN ({$cPlace})");
                $caStmt->execute(array_merge([$tid], $classArmIds));
                $classAssessments = $caStmt->fetchAll();
            }

            $assStmt = $pdo->prepare("SELECT * FROM assessments WHERE tenant_id = ? AND is_deleted = 0 AND student_id IN ({$sPlace})");
            $assStmt->execute(array_merge([$tid], $studentIds));
            $assessments = $assStmt->fetchAll();

            $attStmt = $pdo->prepare("SELECT * FROM attendance_logs WHERE tenant_id = ? AND is_deleted = 0 AND student_id IN ({$sPlace}) ORDER BY attendance_date DESC LIMIT 200");
            $attStmt->execute(array_merge([$tid], $studentIds));
            $attendance = $attStmt->fetchAll();

            Phase16SingleTenantBursaryMigrator::ensure($pdo);
            $ledStmt = $pdo->prepare("SELECT * FROM bursary_ledger_entries WHERE student_id IN ({$sPlace}) ORDER BY created_at_ms DESC");
            $ledStmt->execute(array_values($studentIds));
            $ledger = $ledStmt->fetchAll();

            try {
                $remStmt = $pdo->prepare("SELECT * FROM report_card_remarks WHERE tenant_id = ? AND is_deleted = 0 AND student_id IN ({$sPlace})");
                $remStmt->execute(array_merge([$tid], $studentIds));
                $remarks = $remStmt->fetchAll();
            } catch (Throwable) {
                $remarks = [];
            }
        }

        $tenantDb = new TenantDB($pdo, $tid);
        $vault = new PluginVaultService($tenantDb, $masterKey);
        $catalog = $vault->listCatalogForTenant();
        $paystackReady = false;
        $monoReady = false;
        $studentPortalInstalled = false;
        $parentPortalInstalled = false;
        $cbtInstalled = false;
        $cbtPortalEnabled = false;
        $resultPinRequired = false;
        $studentPortalSettings = [];
        $parentPortalSettings = [];

        foreach ($catalog as $mod) {
            if ($mod['slug'] === 'paystack_gateway' && !empty($mod['is_installed']) && !empty($mod['has_secrets'])) {
                $paystackReady = true;
            }
            if ($mod['slug'] === 'mono_direct_debit' && !empty($mod['is_installed']) && !empty($mod['has_secrets'])) {
                $monoReady = true;
            }
            if ($mod['slug'] === 'student_portal' && !empty($mod['is_installed'])) {
                $studentPortalInstalled = true;
                $studentPortalSettings = is_array($mod['public_settings'] ?? null) ? $mod['public_settings'] : [];
            }
            if ($mod['slug'] === 'parent_portal' && !empty($mod['is_installed'])) {
                $parentPortalInstalled = true;
                $parentPortalSettings = is_array($mod['public_settings'] ?? null) ? $mod['public_settings'] : [];
            }
            if ($mod['slug'] === 'cbt_exams' && !empty($mod['is_installed'])) {
                $cbtInstalled = true;
            }
            if ($mod['slug'] === 'result_pin_checker' && !empty($mod['is_installed'])) {
                $resultPinRequired = !empty($mod['public_settings']['require_pin_in_student_portal']);
            }
        }
        $cbtPortalEnabled = $cbtInstalled && $studentPortalInstalled && (
            !array_key_exists('cbt_portal_enabled', $studentPortalSettings) || !empty($studentPortalSettings['cbt_portal_enabled'])
        );

        $cfgService = new TenantConfigService($tenantDb);
        $controlsSuite = $cfgService->getControlsSuiteForTenant();
        $customAcad = !empty($resolved['tenant']['custom_academic_config'])
            ? (json_decode((string)$resolved['tenant']['custom_academic_config'], true) ?: [])
            : [];
        $portalEnrollments = [];
        if (!empty($studentIds)) {
            $allTermEnr = $cfgService->listSubjectEnrollments();
            $sidSet = array_flip($studentIds);
            $portalEnrollments = array_values(array_filter(
                $allTermEnr,
                static fn(array $r): bool => isset($sidSet[(string)($r['student_id'] ?? '')])
            ));
        }

        lobey_json([
            'status'              => 'ok',
            'viewer'              => [
                'id'        => $actor['id'],
                'full_name' => $actor['full_name'],
                'email'     => $actor['email'],
                'code'      => $actor['staff_or_student_code'],
                'role'      => $actor['role'],
            ],
            'students'            => $students,
            'class_arms'          => $arms,
            'subjects'            => $subjects,
            'assessments'         => $assessments,
            'class_assessments'   => $classAssessments,
            'attendance_logs'     => $attendance,
            'ledger_entries'      => $ledger,
            'remarks'             => $remarks,
            'controls_suite'      => $controlsSuite,
            'academic_structure'  => [
                'sections' => is_array($customAcad['sections'] ?? null) ? $customAcad['sections'] : [],
            ],
            'subject_enrollments' => $portalEnrollments,
            'payment_gateways'    => [
                'paystack' => $paystackReady,
                'mono'     => $monoReady,
            ],
            'portal_flags'      => [
                'student_portal_installed' => $studentPortalInstalled,
                'parent_portal_installed'  => $parentPortalInstalled,
                'cbt_installed'            => $cbtInstalled,
                'cbt_portal_enabled'       => $cbtPortalEnabled,
                'result_pin_required'      => $resultPinRequired,
                'student_welcome_note'     => (string)($studentPortalSettings['portal_welcome_note'] ?? ''),
                'parent_welcome_note'      => (string)($parentPortalSettings['guardian_welcome_note'] ?? ''),
            ],
        ]);
    }

    // 15b. Instant Toggle: Activate or Deactivate CBT Portal inside Student Dashboard & Portal
    if ($uri === '/api/v1/portal/toggle-cbt' && $method === 'POST') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant context required.'], 403);
        }
        $body = json_decode(file_get_contents('php://input'), true) ?? [];
        $tid = $resolved['tenant']['id'];
        RbacGuard::requirePermission($pdo, $tid, $masterKey, $body, 'can_configure_marketplace');

        $enabled = !empty($body['cbt_portal_enabled']);
        $tenantDb = new TenantDB($pdo, $tid);
        $vault = new PluginVaultService($tenantDb, $masterKey);

        try {
            $catalog = $vault->listCatalogForTenant();
            $stuMod = null;
            foreach ($catalog as $m) {
                if ($m['slug'] === 'student_portal') $stuMod = $m;
            }
            if (!$stuMod || !$stuMod['is_installed']) {
                lobey_json(['error' => 'Install Student Dashboard & Portal from the App Store first.'], 422);
            }
            $pub = is_array($stuMod['public_settings'] ?? null) ? $stuMod['public_settings'] : [];
            $pub['cbt_portal_enabled'] = $enabled;
            $vault->saveModuleConfig('student_portal', true, $pub, []);
            lobey_json([
                'status'             => 'updated',
                'cbt_portal_enabled' => $enabled,
                'modules'            => $vault->listCatalogForTenant(),
            ]);
        } catch (Throwable $e) {
            lobey_json(['error' => lobey_public_error($e)], 422);
        }
    }

    // 15c. User Configuration Suite: Reset Password & Bulk-Provision Student Portal Accounts
    if ($uri === '/api/v1/users/reset-password' && $method === 'POST') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant context required.'], 403);
        }
        $body = json_decode(file_get_contents('php://input'), true) ?? [];
        $tid = $resolved['tenant']['id'];
        RbacGuard::requirePermission($pdo, $tid, $masterKey, $body, 'can_manage_staff');

        $targetId = trim((string)($body['user_id'] ?? ''));
        $newPw = (string)($body['new_password'] ?? '');
        if ($targetId === '' || strlen($newPw) < 6) {
            lobey_json(['error' => 'Valid user_id and new password (at least 6 characters) are required.'], 422);
        }
        $upd = $pdo->prepare("UPDATE users SET password_hash = :pw, updated_at = :now WHERE id = :id AND tenant_id = :tid AND is_deleted = 0");
        $upd->execute([
            ':pw'  => password_hash($newPw, PASSWORD_BCRYPT),
            ':now' => (int)round(microtime(true) * 1000),
            ':id'  => $targetId,
            ':tid' => $tid,
        ]);
        lobey_json(['status' => 'password_reset', 'user_id' => $targetId]);
    }

    if ($uri === '/api/v1/users/bulk-provision-students' && $method === 'POST') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant context required.'], 403);
        }
        $body = json_decode(file_get_contents('php://input'), true) ?? [];
        $tid = $resolved['tenant']['id'];
        RbacGuard::requirePermission($pdo, $tid, $masterKey, $body, 'can_manage_staff');

        $defaultPw = trim((string)($body['default_password'] ?? 'student123'));
        if (strlen($defaultPw) < 6) {
            lobey_json(['error' => 'Default password must be at least 6 characters.'], 422);
        }
        $sub = $resolved['tenant']['subdomain'];
        $stuStmt = $pdo->prepare("SELECT id, admission_no, first_name, last_name FROM students WHERE tenant_id = :tid AND is_deleted = 0 AND status = 'active'");
        $stuStmt->execute([':tid' => $tid]);
        $allStudents = $stuStmt->fetchAll();

        $existingCodesStmt = $pdo->prepare("SELECT staff_or_student_code FROM users WHERE tenant_id = :tid AND is_deleted = 0");
        $existingCodesStmt->execute([':tid' => $tid]);
        $existingCodes = array_flip(array_map('strtoupper', $existingCodesStmt->fetchAll(PDO::FETCH_COLUMN)));

        $nowMs = (int)round(microtime(true) * 1000);
        $pwHash = password_hash($defaultPw, PASSWORD_BCRYPT);
        $ins = $pdo->prepare("
            INSERT IGNORE INTO users (id, tenant_id, full_name, email, staff_or_student_code, password_hash, role, permissions_json, is_active, updated_at)
            VALUES (:id, :tid, :name, :email, :code, :pw, 'student', :perms, 1, :now)
        ");

        $createdCount = 0;
        foreach ($allStudents as $st) {
            $code = strtoupper(trim((string)$st['admission_no']));
            if ($code === '' || isset($existingCodes[$code])) continue;
            $slugCode = strtolower(preg_replace('/[^a-z0-9]/i', '', $code));
            $email = "{$slugCode}@student.{$sub}.{$baseDomain}";
            $perms = ['linked_student_ids' => [$st['id']]];
            try {
                $ins->execute([
                    ':id'    => lobey_uuid_v4(),
                    ':tid'   => $tid,
                    ':name'  => trim($st['first_name'] . ' ' . $st['last_name']),
                    ':email' => $email,
                    ':code'  => $code,
                    ':pw'    => $pwHash,
                    ':perms' => json_encode($perms, JSON_UNESCAPED_SLASHES),
                    ':now'   => $nowMs,
                ]);
                if ($ins->rowCount() > 0) {
                    $createdCount++;
                    $existingCodes[$code] = true;
                }
            } catch (Throwable) {
                // Skip duplicate email collisions cleanly
            }
        }

        lobey_json([
            'status'           => 'ok',
            'created_count'    => $createdCount,
            'default_password' => $defaultPw,
        ]);
    }

    // 15d. Result PIN Checker App Endpoints (/api/v1/result-pins/*)
    if ($uri === '/api/v1/result-pins/list' && $method === 'GET') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant context required.'], 403);
        }
        Phase9Migrator::ensure($pdo);
        $tid = $resolved['tenant']['id'];
        $stmt = $pdo->prepare("
            SELECT p.*, s.admission_no, s.first_name, s.last_name
            FROM result_checker_pins p
            LEFT JOIN students s ON s.id = p.student_id
            WHERE p.tenant_id = :tid
            ORDER BY p.created_at DESC
            LIMIT 300
        ");
        $stmt->execute([':tid' => $tid]);
        lobey_json(['status' => 'ok', 'pins' => $stmt->fetchAll()]);
    }

    if ($uri === '/api/v1/result-pins/generate' && $method === 'POST') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant context required.'], 403);
        }
        Phase9Migrator::ensure($pdo);
        $body = json_decode(file_get_contents('php://input'), true) ?? [];
        $tid = $resolved['tenant']['id'];
        RbacGuard::requirePermission($pdo, $tid, $masterKey, $body, 'can_admit_students');

        $year = trim((string)($body['academic_year'] ?? '2026/2027')) ?: '2026/2027';
        $term = trim((string)($body['term_label'] ?? 'First Term')) ?: 'First Term';
        $maxUses = max(1, min(50, (int)($body['max_uses'] ?? 5)));
        $classArmId = trim((string)($body['class_arm_id'] ?? ''));
        $count = max(1, min(200, (int)($body['count'] ?? 10)));
        $prefix = strtoupper(preg_replace('/[^A-Z0-9]/', '', (string)($body['prefix'] ?? 'PIN'))) ?: 'PIN';
        $actorId = $resolveOperatorId($body);
        $nowMs = (int)round(microtime(true) * 1000);

        $targets = [];
        if ($classArmId !== '') {
            $sStmt = $pdo->prepare("SELECT id FROM students WHERE tenant_id = :tid AND class_arm_id = :cid AND is_deleted = 0 AND status = 'active'");
            $sStmt->execute([':tid' => $tid, ':cid' => $classArmId]);
            foreach ($sStmt->fetchAll(PDO::FETCH_COLUMN) as $sid) {
                $targets[] = (string)$sid;
            }
            if (empty($targets)) {
                lobey_json(['error' => 'No active students found in the selected class arm.'], 422);
            }
        } else {
            for ($i = 0; $i < $count; $i++) {
                $targets[] = null;
            }
        }

        $ins = $pdo->prepare("
            INSERT INTO result_checker_pins
            (id, tenant_id, pin_code, serial_no, academic_year, term_label, student_id, max_uses, uses_count, status, created_by, updated_at)
            VALUES (:id, :tid, :pin, :srn, :yr, :term, :sid, :maxu, 0, 'active', :by, :now)
        ");

        $created = [];
        foreach ($targets as $sid) {
            $randA = strtoupper(bin2hex(random_bytes(2)));
            $randB = strtoupper(bin2hex(random_bytes(2)));
            $pinCode = "{$prefix}-{$randA}-{$randB}";
            $serial = 'SRN-' . strtoupper(bin2hex(random_bytes(3)));
            $id = lobey_uuid_v4();
            $ins->execute([
                ':id'   => $id,
                ':tid'  => $tid,
                ':pin'  => $pinCode,
                ':srn'  => $serial,
                ':yr'   => $year,
                ':term' => $term,
                ':sid'  => $sid,
                ':maxu' => $maxUses,
                ':by'   => $actorId,
                ':now'  => $nowMs,
            ]);
            $created[] = ['id' => $id, 'pin_code' => $pinCode, 'serial_no' => $serial, 'student_id' => $sid];
        }

        lobey_json(['status' => 'generated', 'count' => count($created), 'pins' => $created]);
    }

    if ($uri === '/api/v1/result-pins/revoke' && $method === 'POST') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant context required.'], 403);
        }
        Phase9Migrator::ensure($pdo);
        $body = json_decode(file_get_contents('php://input'), true) ?? [];
        $tid = $resolved['tenant']['id'];
        RbacGuard::requirePermission($pdo, $tid, $masterKey, $body, 'can_admit_students');

        $pinId = trim((string)($body['pin_id'] ?? ''));
        $nextStatus = ($body['status'] ?? 'revoked') === 'active' ? 'active' : 'revoked';
        $pdo->prepare("UPDATE result_checker_pins SET status = :st, updated_at = :now WHERE id = :id AND tenant_id = :tid")
            ->execute([':st' => $nextStatus, ':now' => (int)round(microtime(true) * 1000), ':id' => $pinId, ':tid' => $tid]);
        lobey_json(['status' => $nextStatus, 'pin_id' => $pinId]);
    }

    if ($uri === '/api/v1/result-pins/verify' && $method === 'POST') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant context required.'], 403);
        }
        Phase9Migrator::ensure($pdo);
        $body = json_decode(file_get_contents('php://input'), true) ?? [];
        $tid = $resolved['tenant']['id'];

        $admNo = strtoupper(trim((string)($body['admission_no'] ?? '')));
        $pinCode = strtoupper(trim((string)($body['pin_code'] ?? '')));
        $year = trim((string)($body['academic_year'] ?? '2026/2027'));
        $term = trim((string)($body['term_label'] ?? 'First Term'));

        if ($admNo === '' || $pinCode === '') {
            lobey_json(['error' => 'Admission Number and Result Checker PIN are required.'], 422);
        }

        $stuStmt = $pdo->prepare("SELECT * FROM students WHERE tenant_id = :tid AND UPPER(admission_no) = :adm AND is_deleted = 0 LIMIT 1");
        $stuStmt->execute([':tid' => $tid, ':adm' => $admNo]);
        $student = $stuStmt->fetch();
        if (!$student) {
            lobey_json(['error' => "No student found with Admission Number '{$admNo}'."], 404);
        }

        $pinStmt = $pdo->prepare("SELECT * FROM result_checker_pins WHERE tenant_id = :tid AND UPPER(pin_code) = :pin LIMIT 1");
        $pinStmt->execute([':tid' => $tid, ':pin' => $pinCode]);
        $pin = $pinStmt->fetch();
        if (!$pin) {
            lobey_json(['error' => 'Invalid Result Checker PIN. Please check the scratch card and try again.'], 404);
        }
        if ($pin['status'] === 'revoked') {
            lobey_json(['error' => 'This Result Checker PIN has been revoked by the school administration.'], 403);
        }
        if ((int)$pin['uses_count'] >= (int)$pin['max_uses'] || $pin['status'] === 'exhausted') {
            lobey_json(['error' => "This PIN has reached its maximum check limit ({$pin['max_uses']} uses)."], 403);
        }
        if (!empty($pin['student_id']) && $pin['student_id'] !== $student['id']) {
            lobey_json(['error' => 'This PIN is already bound to another student admission number.'], 403);
        }
        if ($pin['academic_year'] !== $year || $pin['term_label'] !== $term) {
            lobey_json(['error' => "This PIN is valid for {$pin['academic_year']} ({$pin['term_label']}), not {$year} ({$term})."], 422);
        }

        // Bind PIN to student on first use & increment usage count
        $nextUses = (int)$pin['uses_count'] + 1;
        $nextStatus = $nextUses >= (int)$pin['max_uses'] ? 'exhausted' : 'active';
        $consume = $pdo->prepare("
            UPDATE result_checker_pins
            SET student_id = :sid, uses_count = uses_count + 1,
                status = IF(uses_count + 1 >= max_uses, 'exhausted', 'active'),
                last_used_at = NOW(), updated_at = :now
            WHERE id = :id AND tenant_id = :tid
              AND uses_count < max_uses AND status <> 'exhausted'
              AND (student_id IS NULL OR student_id = :sid2)
        ");
        $consume->execute([
            ':sid'  => $student['id'],
            ':sid2' => $student['id'],
            ':now'  => (int)round(microtime(true) * 1000),
            ':id'   => $pin['id'],
            ':tid'  => $tid,
        ]);
        if ($consume->rowCount() === 0) {
            lobey_json(['error' => 'This PIN has been exhausted or is already in use.'], 403);
        }

        // Fetch student's termly assessments, subjects, class arm, and remarks
        $armStmt = $pdo->prepare("SELECT * FROM class_arms WHERE id = :cid AND tenant_id = :tid LIMIT 1");
        $armStmt->execute([':cid' => $student['class_arm_id'], ':tid' => $tid]);
        $arm = $armStmt->fetch() ?: null;

        $assStmt = $pdo->prepare("
            SELECT a.*, sub.name AS subject_name, sub.code AS subject_code
            FROM assessments a
            LEFT JOIN subjects sub ON sub.id = a.subject_id
            WHERE a.tenant_id = :tid AND a.student_id = :sid AND a.academic_year = :yr AND a.term_label = :term AND a.is_deleted = 0
            ORDER BY sub.name ASC
        ");
        $assStmt->execute([':tid' => $tid, ':sid' => $student['id'], ':yr' => $year, ':term' => $term]);
        $rows = $assStmt->fetchAll();

        $remStmt = $pdo->prepare("SELECT teacher_remark, principal_remark FROM report_card_remarks WHERE tenant_id = :tid AND student_id = :sid AND academic_year = :yr AND term_label = :term AND is_deleted = 0 LIMIT 1");
        $remStmt->execute([':tid' => $tid, ':sid' => $student['id'], ':yr' => $year, ':term' => $term]);
        $remark = $remStmt->fetch() ?: null;

        lobey_json([
            'status'          => 'verified',
            'pin_usage'       => ['uses_count' => $nextUses, 'max_uses' => (int)$pin['max_uses'], 'serial_no' => $pin['serial_no']],
            'student'         => $student,
            'class_arm'       => $arm,
            'academic_year'   => $year,
            'term_label'      => $term,
            'assessments'     => $rows,
            'remarks'         => $remark,
        ]);
    }

    // 16a. Signed Paystack Webhook (X-Paystack-Signature HMAC-SHA512 -> Idempotent Ledger Credit)
    if ($uri === '/api/v1/webhooks/paystack' && $method === 'POST') {
        $rawBody = file_get_contents('php://input') ?: '';
        $sig = (string)($_SERVER['HTTP_X_PAYSTACK_SIGNATURE'] ?? '');
        $resolvedTid = ($resolved['mode'] === 'tenant_verified') ? $resolved['tenant']['id'] : null;

        try {
            $handler = new WebhookHandler($pdo, $masterKey);
            $result = $handler->handlePaystack($rawBody, $sig, $resolvedTid);
            lobey_json($result, 200);
        } catch (Throwable $e) {
            $code = (int)$e->getCode();
            lobey_json(['error' => lobey_public_error($e)], ($code >= 400 && $code < 600) ? $code : 400);
        }
    }

    // 16b. Signed Mono Direct Debit Webhook (mono-webhook-secret -> Idempotent Ledger Credit)
    if ($uri === '/api/v1/webhooks/mono' && $method === 'POST') {
        $rawBody = file_get_contents('php://input') ?: '';
        $sig = (string)($_SERVER['HTTP_MONO_WEBHOOK_SECRET'] ?? '');
        $resolvedTid = ($resolved['mode'] === 'tenant_verified') ? $resolved['tenant']['id'] : null;

        try {
            $handler = new WebhookHandler($pdo, $masterKey);
            $result = $handler->handleMono($rawBody, $sig, $resolvedTid);
            lobey_json($result, 200);
        } catch (Throwable $e) {
            $code = (int)$e->getCode();
            lobey_json(['error' => lobey_public_error($e)], ($code >= 400 && $code < 600) ? $code : 400);
        }
    }

    // 16c. Inbound Workflow App Webhook (/api/v1/webhook/app/*)
    if (str_starts_with($uri, '/api/v1/webhook/app/')) {
        $slug = substr($uri, strlen('/api/v1/webhook/app/'));
        $slug = trim($slug, '/');
        if ($slug !== '') {
            $rawIn = file_get_contents('php://input');
            $payload = json_decode($rawIn ?: '{}', true) ?: ['raw_body' => $rawIn, 'query' => $_GET];

            if ($resolved['mode'] === 'tenant_verified') {
                $tid = (string)$resolved['tenant']['id'];
                $wfEngine = new WorkflowEngine($pdo, $masterKey);
                $tStmt = $pdo->prepare("SELECT id FROM tenant_workflows WHERE tenant_id = :tid AND slug = :s AND status = 'active' AND is_deleted = 0 LIMIT 1");
                $tStmt->execute([':tid' => $tid, ':s' => $slug]);
                $twfId = $tStmt->fetchColumn();
                if ($twfId) {
                    $twf = $wfEngine->getWorkflow($tid, (string)$twfId);
                    if ($twf) {
                        $res = $wfEngine->execute($tid, $twf, $payload, 'webhook_trigger', false, 'inbound_webhook');
                        lobey_json(['status' => 'received', 'execution' => $res]);
                    }
                }
            }

            Phase14Migrator::ensure($pdo);
            $stmt = $pdo->prepare("SELECT * FROM platform_workflow_apps WHERE slug = :s AND status = 'active' LIMIT 1");
            $stmt->execute([':s' => $slug]);
            $app = $stmt->fetch(PDO::FETCH_ASSOC);
            if ($app) {
                $engine = new \Lobey\Modules\Superadmin\WorkflowExecutionEngine($pdo, $masterKey);
                $res = $engine->execute($app, $payload, 'webhook', 'inbound_webhook');
                lobey_json(['status' => 'received', 'execution' => $res]);
            } else {
                lobey_json(['error' => 'Webhook app not found or inactive.'], 404);
            }
        }
    }

    // 17a. Self-Service Profile Setup & Account Config - Fetch Current User Profile
    if ($uri === '/api/v1/profile/me' && $method === 'GET') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant context required.'], 403);
        }
        $tid = $resolved['tenant']['id'];
        $actor = RbacGuard::resolveActor($pdo, $tid, $masterKey);
        if (!$actor) {
            lobey_json(['error' => 'Please sign in to view your profile.'], 401);
        }

        $pinStmt = $pdo->prepare("SELECT (offline_pin_hash IS NOT NULL AND offline_pin_hash <> '') AS has_pin, updated_at FROM users WHERE id = :id AND tenant_id = :tid LIMIT 1");
        $pinStmt->execute([':id' => $actor['id'], ':tid' => $tid]);
        $extra = $pinStmt->fetch() ?: ['has_pin' => 0, 'updated_at' => 0];

        lobey_json([
            'status'       => 'ok',
            'capabilities' => RbacGuard::CAPABILITIES,
            'user'         => [
                'id'                    => $actor['id'],
                'full_name'             => $actor['full_name'],
                'email'                 => $actor['email'],
                'staff_or_student_code' => $actor['staff_or_student_code'],
                'role'                  => $actor['role'],
                'has_pin'               => (bool)$extra['has_pin'],
                'updated_at'            => (int)$extra['updated_at'],
                'profile'               => $actor['profile'],
                'resolved_permissions'  => $actor['resolved_permissions'],
                'assigned_class_arms'   => $actor['assigned_class_arms'],
                'assigned_subjects'     => $actor['assigned_subjects'],
            ],
        ]);
    }

    // 17b. Self-Service Profile Setup - Update Personal Details, Avatar & Preferences
    if ($uri === '/api/v1/profile/update' && $method === 'POST') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant context required.'], 403);
        }
        $body = json_decode(file_get_contents('php://input'), true) ?? [];
        $tid = $resolved['tenant']['id'];
        $actor = RbacGuard::resolveActor($pdo, $tid, $masterKey, $body);
        if (!$actor) {
            lobey_json(['error' => 'Authentication required to update profile.'], 401);
        }

        $fullName = trim((string)($body['full_name'] ?? $actor['full_name']));
        $email = strtolower(trim((string)($body['email'] ?? $actor['email'])));
        if (strlen($fullName) < 2) {
            lobey_json(['error' => 'Full name must be at least 2 characters.'], 422);
        }
        if ($email === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
            lobey_json(['error' => 'Please enter a valid email address.'], 422);
        }

        // Preserve all existing RBAC flags & assignments; only update the nested profile key
        $existingPerms = is_string($actor['permissions_json'] ?? null)
            ? (json_decode($actor['permissions_json'], true) ?: [])
            : [];
        $rawProf = is_array($body['profile'] ?? null) ? $body['profile'] : [];

        $avatar = (string)($rawProf['avatar_data_url'] ?? ($existingPerms['profile']['avatar_data_url'] ?? ''));
        if ($avatar !== '' && (!preg_match('#^data:image/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$#', $avatar) || strlen($avatar) > 450000)) {
            lobey_json(['error' => 'Avatar must be a PNG, JPEG, or WebP image under 300 KB.'], 422);
        }

        $cut = static fn(string $v, int $max): string => function_exists('mb_substr') ? mb_substr(trim($v), 0, $max) : substr(trim($v), 0, $max);
        $rawPrefs = is_array($rawProf['preferences'] ?? null) ? $rawProf['preferences'] : ($existingPerms['profile']['preferences'] ?? []);
        $allowedThemes = ['default', 'midnight', 'ocean', 'forest', 'sunset', 'rose'];
        $rawThemePref = (string)($rawPrefs['theme'] ?? 'default');
        $themePref = in_array($rawThemePref, $allowedThemes, true) ? $rawThemePref : 'default';
        $allowedLanding = ['/', '/overview', '/academics', '/directory', '/bursary', '/report-cards', '/cbt'];
        $rawLandingPref = (string)($rawPrefs['default_landing'] ?? '/');
        $landingPref = in_array($rawLandingPref, $allowedLanding, true) ? $rawLandingPref : '/';

        $cleanProfile = [
            'avatar_data_url' => $avatar,
            'job_title'       => $cut((string)($rawProf['job_title'] ?? ''), 100),
            'phone'           => $cut((string)($rawProf['phone'] ?? ''), 40),
            'department'      => $cut((string)($rawProf['department'] ?? ''), 80),
            'bio'             => $cut((string)($rawProf['bio'] ?? ''), 400),
            'preferences'     => [
                'theme'              => $themePref,
                'sidebar_collapsed'  => !empty($rawPrefs['sidebar_collapsed']),
                'default_landing'    => $landingPref,
                'sync_toasts'        => array_key_exists('sync_toasts', $rawPrefs) ? (bool)$rawPrefs['sync_toasts'] : true,
            ],
        ];
        $existingPerms['profile'] = $cleanProfile;

        try {
            $nowMs = (int)round(microtime(true) * 1000);
            $upd = $pdo->prepare("
                UPDATE users
                SET full_name = :name, email = :email, permissions_json = :perms, updated_at = :now
                WHERE id = :id AND tenant_id = :tid
            ");
            $upd->execute([
                ':name'  => $fullName,
                ':email' => $email,
                ':perms' => json_encode($existingPerms, JSON_UNESCAPED_SLASHES),
                ':now'   => $nowMs,
                ':id'    => $actor['id'],
                ':tid'   => $tid,
            ]);
            lobey_json([
                'status'  => 'profile_updated',
                'user'    => [
                    'id'        => $actor['id'],
                    'full_name' => $fullName,
                    'email'     => $email,
                    'profile'   => $cleanProfile,
                ],
            ]);
        } catch (Throwable) {
            lobey_json(['error' => 'Could not update profile (that email address may already be in use).'], 409);
        }
    }

    // 17c. Self-Service Profile Security - Change Password and/or Update Offline Terminal PIN
    if ($uri === '/api/v1/profile/security' && $method === 'POST') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant context required.'], 403);
        }
        $body = json_decode(file_get_contents('php://input'), true) ?? [];
        $tid = $resolved['tenant']['id'];
        $actor = RbacGuard::resolveActor($pdo, $tid, $masterKey, $body);
        if (!$actor) {
            lobey_json(['error' => 'Authentication required to update security settings.'], 401);
        }

        $uStmt = $pdo->prepare("SELECT password_hash, offline_pin_hash FROM users WHERE id = :id AND tenant_id = :tid LIMIT 1");
        $uStmt->execute([':id' => $actor['id'], ':tid' => $tid]);
        $creds = $uStmt->fetch();
        if (!$creds) {
            lobey_json(['error' => 'Account not found.'], 404);
        }

        $action = (string)($body['action'] ?? '');
        $nowMs = (int)round(microtime(true) * 1000);

        if ($action === 'password') {
            $currentPw = (string)($body['current_password'] ?? '');
            $newPw = (string)($body['new_password'] ?? '');
            if (!password_verify($currentPw, (string)$creds['password_hash'])) {
                lobey_json(['error' => 'Current password is incorrect.'], 401);
            }
            if (strlen($newPw) < 6) {
                lobey_json(['error' => 'New password must be at least 6 characters.'], 422);
            }
            $upd = $pdo->prepare("UPDATE users SET password_hash = :pw, updated_at = :now WHERE id = :id AND tenant_id = :tid");
            $upd->execute([
                ':pw'  => password_hash($newPw, PASSWORD_BCRYPT),
                ':now' => $nowMs,
                ':id'  => $actor['id'],
                ':tid' => $tid,
            ]);
            lobey_json(['status' => 'password_updated']);
        }

        if ($action === 'pin') {
            $currentPw = (string)($body['current_password'] ?? '');
            $currentPin = preg_replace('/[^0-9]/', '', (string)($body['current_pin'] ?? ''));
            $newPin = preg_replace('/[^0-9]/', '', (string)($body['new_pin'] ?? ''));

            if (strlen($newPin) < 4 || strlen($newPin) > 6) {
                lobey_json(['error' => 'Offline Terminal PIN must be 4 to 6 numeric digits.'], 422);
            }

            // Verify caller using either current password OR existing offline PIN
            $verified = false;
            if ($currentPw !== '' && password_verify($currentPw, (string)$creds['password_hash'])) {
                $verified = true;
            } elseif ($currentPin !== '' && !empty($creds['offline_pin_hash'])) {
                $verified = hash_equals((string)$creds['offline_pin_hash'], hash('sha256', $tid . ':' . $currentPin));
            } elseif (empty($creds['offline_pin_hash']) && $currentPw === '') {
                // First-time PIN setup when user hasn't configured one yet requires password
                $verified = false;
            }

            if (!$verified) {
                lobey_json(['error' => 'Please verify your current password or existing PIN to update your Offline Terminal PIN.'], 401);
            }

            $pinHash = hash('sha256', $tid . ':' . $newPin);
            $upd = $pdo->prepare("UPDATE users SET offline_pin_hash = :pin, updated_at = :now WHERE id = :id AND tenant_id = :tid");
            $upd->execute([
                ':pin' => $pinHash,
                ':now' => $nowMs,
                ':id'  => $actor['id'],
                ':tid' => $tid,
            ]);
            lobey_json(['status' => 'pin_updated', 'offline_pin_hash' => $pinHash]);
        }

        lobey_json(['error' => 'Unsupported security action.'], 422);
    }

    // ========================================================================
    // PHASE 11: HYBRID DATA MIGRATION, AI CONFIGURATION RUNNER & EXPORTS
    // ========================================================================

    // 11a. AI Copilot Availability Status (Non-secret)
    if ($uri === '/api/v1/ai/status' && $method === 'GET') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant required.'], 403);
        }
        Phase11Migrator::ensure($pdo);
        Phase12Migrator::ensure($pdo);
        $tid = $resolved['tenant']['id'];
        lobey_require_staff_actor($pdo, $tid, $masterKey, $_GET);
        $tenantDb = new TenantDB($pdo, $tid);
        $advisor = new AiMigrationAdvisor($tenantDb, $masterKey);
        $tracker = new AIUsageTracker($pdo);
        $aiStatus = $advisor->getStatus();
        $aiStatus['tokens_remaining'] = $tracker->getRemaining($tid);
        lobey_json(['status' => 'ok', 'ai' => $aiStatus, 'tokens_remaining' => $aiStatus['tokens_remaining']]);
    }

    // 11a-1. AI Report Card Remarks Generator
    if ($uri === '/api/v1/ai/generate-remarks' && $method === 'POST') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant required.'], 403);
        }
        $tid = $resolved['tenant']['id'];
        $body = json_decode(file_get_contents('php://input') ?: '{}', true) ?: [];
        $actor = lobey_require_staff_actor($pdo, $tid, $masterKey, $body, 'Authenticated staff operator required.', true);

        $limiter = new RateLimiter($pdo);
        $rl = $limiter->check('ai_generate_remarks', $tid, 60, 3600);
        if ($rl['blocked']) {
            lobey_json(['error' => 'AI generation rate limit reached. Try again shortly.'], 429);
        }
        $limiter->hit('ai_generate_remarks', $tid, 60, 3600, 600);

        try {
            $tenantDb = new TenantDB($pdo, $tid);
            $eduEngine = new AIEducationalEngine($tenantDb, $masterKey, $actor, $tid);
            $remarks = $eduEngine->generateReportRemarks($body);
            lobey_json(array_merge(['status' => 'ok'], $remarks));
        } catch (Throwable $e) {
            $code = (int)$e->getCode();
            $status = ($e instanceof PDOException || $e instanceof Error) ? 500 : (($code >= 400 && $code < 600) ? $code : 422);
            lobey_json(['error' => lobey_public_error($e, 'Server error while loading data.')], $status);
        }
    }

    // 11a-2. AI CBT Exam & Quiz Question Generator
    if ($uri === '/api/v1/ai/generate-cbt-questions' && $method === 'POST') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant required.'], 403);
        }
        $tid = $resolved['tenant']['id'];
        $body = json_decode(file_get_contents('php://input') ?: '{}', true) ?: [];
        $actor = lobey_require_staff_actor($pdo, $tid, $masterKey, $body, 'Authenticated staff operator required.', true);

        $limiter = new RateLimiter($pdo);
        $rl = $limiter->check('ai_generate_cbt', $tid, 60, 3600);
        if ($rl['blocked']) {
            lobey_json(['error' => 'AI CBT generation rate limit reached. Try again shortly.'], 429);
        }
        $limiter->hit('ai_generate_cbt', $tid, 60, 3600, 600);

        try {
            $tenantDb = new TenantDB($pdo, $tid);
            $eduEngine = new AIEducationalEngine($tenantDb, $masterKey, $actor, $tid);
            $cbt = $eduEngine->generateCbtQuestions($body);
            lobey_json($cbt);
        } catch (Throwable $e) {
            $code = (int)$e->getCode();
            $status = ($e instanceof PDOException || $e instanceof Error) ? 500 : (($code >= 400 && $code < 600) ? $code : 422);
            lobey_json(['error' => lobey_public_error($e, 'Server error while loading data.')], $status);
        }
    }

    // 11a-3. AI School Executive Diagnostics & Financial Health Audit
    if ($uri === '/api/v1/ai/executive-insights' && ($method === 'POST' || $method === 'GET')) {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant required.'], 403);
        }
        $tid = $resolved['tenant']['id'];
        $body = $method === 'POST' ? (json_decode(file_get_contents('php://input') ?: '{}', true) ?: []) : $_GET;
        $actor = lobey_require_staff_actor($pdo, $tid, $masterKey, $body, 'Authenticated staff operator required.', $method === 'POST');

        $limiter = new RateLimiter($pdo);
        $rl = $limiter->check('ai_exec_insights', $tid, 30, 3600);
        if ($rl['blocked']) {
            lobey_json(['error' => 'AI audit rate limit reached. Try again shortly.'], 429);
        }
        $limiter->hit('ai_exec_insights', $tid, 30, 3600, 600);

        try {
            $tenantDb = new TenantDB($pdo, $tid);
            $eduEngine = new AIEducationalEngine($tenantDb, $masterKey, $actor, $tid);
            $insights = $eduEngine->generateExecutiveInsights();
            lobey_json($insights);
        } catch (Throwable $e) {
            $code = (int)$e->getCode();
            $status = ($e instanceof PDOException || $e instanceof Error) ? 500 : (($code >= 400 && $code < 600) ? $code : 422);
            lobey_json(['error' => lobey_public_error($e, 'Server error while loading data.')], $status);
        }
    }

    // 11a-4. AI Conversational Educational Advisor & Policy Consultant
    if ($uri === '/api/v1/ai/chat' && $method === 'POST') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant required.'], 403);
        }
        $tid = $resolved['tenant']['id'];
        $body = json_decode(file_get_contents('php://input') ?: '{}', true) ?: [];
        $actor = lobey_require_staff_actor($pdo, $tid, $masterKey, $body, 'Authenticated staff operator required.', true);

        $limiter = new RateLimiter($pdo);
        $rl = $limiter->check('ai_chat', $tid, 100, 3600);
        if ($rl['blocked']) {
            lobey_json(['error' => 'AI Chat rate limit reached. Try again shortly.'], 429);
        }
        $limiter->hit('ai_chat', $tid, 100, 3600, 600);

        $prompt = trim((string)($body['prompt'] ?? $body['message'] ?? ''));
        $history = is_array($body['history'] ?? null) ? $body['history'] : [];

        try {
            $tenantDb = new TenantDB($pdo, $tid);
            $eduEngine = new AIEducationalEngine($tenantDb, $masterKey, $actor, $tid);
            $chat = $eduEngine->chatAdvisor($prompt, $history);
            lobey_json($chat);
        } catch (Throwable $e) {
            $code = (int)$e->getCode();
            $status = ($e instanceof PDOException || $e instanceof Error) ? 500 : (($code >= 400 && $code < 600) ? $code : 422);
            lobey_json(['error' => lobey_public_error($e, 'Server error while loading data.')], $status);
        }
    }

    // 11b. Zero-Dependency Excel (.xlsx) Workbook Parser
    if ($uri === '/api/v1/migration/parse-xlsx' && $method === 'POST') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant required.'], 403);
        }
        $tid = $resolved['tenant']['id'];
        RbacGuard::requirePermission($pdo, $tid, $masterKey, $_POST ?: [], 'can_import_export_data');
        if (empty($_FILES['file']['tmp_name']) || !is_uploaded_file((string)$_FILES['file']['tmp_name'])) {
            lobey_json(['error' => 'Please upload a valid .xlsx Excel workbook under field "file".'], 422);
        }
        try {
            $tenantDb = new TenantDB($pdo, $tid);
            $migSvc = new MigrationService($tenantDb);
            $datasets = $migSvc->parseXlsxFile((string)$_FILES['file']['tmp_name']);
            lobey_json([
                'status'   => 'parsed',
                'filename' => basename((string)($_FILES['file']['name'] ?? 'workbook.xlsx')),
                'datasets' => $datasets,
            ]);
        } catch (Throwable $e) {
            $code = (int)$e->getCode();
            $status = ($e instanceof PDOException || $e instanceof Error) ? 500 : (($code >= 400 && $code < 600) ? $code : 422);
            lobey_json(['error' => lobey_public_error($e, 'Server error while loading data.')], $status);
        }
    }

    // 11c. Privacy-Safe AI Schema Auto-Mapper
    if ($uri === '/api/v1/migration/ai-map' && $method === 'POST') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant required.'], 403);
        }
        $tid = $resolved['tenant']['id'];
        $body = json_decode(file_get_contents('php://input') ?: '{}', true) ?: [];
        $actor = RbacGuard::requirePermission($pdo, $tid, $masterKey, $body, 'can_import_export_data');

        $limiter = new RateLimiter($pdo);
        $rl = $limiter->check('ai_migration_map', $tid, 30, 3600);
        if ($rl['blocked']) {
            lobey_json(['error' => 'AI mapping rate limit reached. Try again shortly or use deterministic mapping.'], 429);
        }
        $limiter->hit('ai_migration_map', $tid, 30, 3600, 600);

        $tables = is_array($body['tables'] ?? null) ? $body['tables'] : [];
        if (empty($tables)) {
            lobey_json(['error' => 'No table schema summaries supplied for analysis.'], 422);
        }
        try {
            Phase11Migrator::ensure($pdo);
        Phase12Migrator::ensure($pdo);
            $tenantDb = new TenantDB($pdo, $tid);
            $advisor = new AiMigrationAdvisor($tenantDb, $masterKey, $actor, $tid);
            $res = $advisor->analyzeSchemaForMigration($tables);
            lobey_json(array_merge(['status' => 'ok'], $res));
        } catch (Throwable $e) {
            $code = (int)$e->getCode();
            lobey_json(['error' => lobey_public_error($e)], ($code >= 400 && $code < 600) ? $code : 500);
        }
    }

    // 11d. Transactional Server-Side Bulk Migration Commit
    if ($uri === '/api/v1/migration/commit' && $method === 'POST') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant required.'], 403);
        }
        $tid = $resolved['tenant']['id'];
        $body = json_decode(file_get_contents('php://input') ?: '{}', true) ?: [];
        $actor = RbacGuard::requirePermission($pdo, $tid, $masterKey, $body, 'can_import_export_data');

        $datasets = is_array($body['datasets'] ?? null) ? $body['datasets'] : [];
        $options = is_array($body['options'] ?? null) ? $body['options'] : [];
        try {
            $tenantDb = new TenantDB($pdo, $tid);
            $migSvc = new MigrationService($tenantDb);
            $result = $migSvc->commitBatch($datasets, $options, $actor);
            lobey_json($result);
        } catch (Throwable $e) {
            $code = (int)$e->getCode();
            $status = ($e instanceof PDOException || $e instanceof Error) ? 500 : (($code >= 400 && $code < 600) ? $code : 422);
            lobey_json(['error' => lobey_public_error($e, 'Server error while loading data.')], $status);
        }
    }

    // 11e. List Migration Batches History
    if ($uri === '/api/v1/migration/batches' && $method === 'GET') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant required.'], 403);
        }
        $tid = $resolved['tenant']['id'];
        RbacGuard::requirePermission($pdo, $tid, $masterKey, [], 'can_import_export_data');
        $tenantDb = new TenantDB($pdo, $tid);
        $migSvc = new MigrationService($tenantDb);
        lobey_json(['status' => 'ok', 'batches' => $migSvc->listBatches(25)]);
    }

    // 11f. Roll Back a Committed Migration Batch
    if ($uri === '/api/v1/migration/rollback' && $method === 'POST') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant required.'], 403);
        }
        $tid = $resolved['tenant']['id'];
        $body = json_decode(file_get_contents('php://input') ?: '{}', true) ?: [];
        RbacGuard::requirePermission($pdo, $tid, $masterKey, $body, 'can_import_export_data');
        $batchId = trim((string)($body['batch_id'] ?? ''));
        if ($batchId === '') {
            lobey_json(['error' => 'batch_id is required.'], 422);
        }
        try {
            $tenantDb = new TenantDB($pdo, $tid);
            $migSvc = new MigrationService($tenantDb);
            $result = $migSvc->rollbackBatch($batchId);
            lobey_json($result);
        } catch (Throwable $e) {
            $code = (int)$e->getCode();
            $status = ($e instanceof PDOException || $e instanceof Error) ? 500 : (($code >= 400 && $code < 600) ? $code : 422);
            lobey_json(['error' => lobey_public_error($e, 'Server error while loading data.')], $status);
        }
    }

    // 11g. AI Onboarding Pre-Fill Generator (First-Run Setup Wizard)
    if ($uri === '/api/v1/onboarding/ai-assist' && $method === 'POST') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant required.'], 403);
        }
        $tid = $resolved['tenant']['id'];
        $body = json_decode(file_get_contents('php://input') ?: '{}', true) ?: [];
        $actor = RbacGuard::resolveActor($pdo, $tid, $masterKey, $body);
        if (!$actor || !in_array((string)($actor['role'] ?? ''), ['school_owner', 'principal', 'platform_superadmin'], true)) {
            lobey_json(['error' => 'Only School Owner or Principal can run onboarding setup assistant.'], 403);
        }

        $limiter = new RateLimiter($pdo);
        $rl = $limiter->check('ai_onboarding', $tid, 25, 3600);
        if ($rl['blocked']) {
            lobey_json(['error' => 'AI onboarding rate limit reached. Try again shortly.'], 429);
        }
        $limiter->hit('ai_onboarding', $tid, 25, 3600, 600);

        $prompt = trim((string)($body['prompt'] ?? ''));
        $schema = is_array($body['uploaded_schema'] ?? null) ? $body['uploaded_schema'] : null;
        try {
            Phase11Migrator::ensure($pdo);
        Phase12Migrator::ensure($pdo);
            $tenantDb = new TenantDB($pdo, $tid);
            $advisor = new AiMigrationAdvisor($tenantDb, $masterKey, $actor, $tid);
            $result = $advisor->generateOnboardingConfig($prompt, $schema);
            lobey_json(array_merge(['status' => 'ok'], $result));
        } catch (Throwable $e) {
            $code = (int)$e->getCode();
            $status = ($e instanceof PDOException || $e instanceof Error) ? 500 : (($code >= 400 && $code < 600) ? $code : 422);
            lobey_json(['error' => lobey_public_error($e, 'Server error while loading data.')], $status);
        }
    }

    // 11g-2. 1-Click Complete Onboarding & Data Configuration from File (CSV, JSON, SQL, XLSX)
    if ($uri === '/api/v1/onboarding/auto-configure' && $method === 'POST') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant required.'], 403);
        }
        $tid = $resolved['tenant']['id'];
        $body = json_decode(file_get_contents('php://input') ?: '{}', true) ?: [];
        $actor = RbacGuard::resolveActor($pdo, $tid, $masterKey, $body);
        if (!$actor || !in_array((string)($actor['role'] ?? ''), ['school_owner', 'principal', 'platform_superadmin'], true)) {
            lobey_json(['error' => 'Only School Owner or Principal can run 1-click onboarding auto-configuration.'], 403);
        }

        $prompt = trim((string)($body['prompt'] ?? '1-Click Onboarding and School Data Configuration from File'));
        $fileData = (isset($body['file_data']) && is_array($body['file_data']))
            ? $body['file_data']
            : ((isset($body['file_payload']) && is_array($body['file_payload'])) ? $body['file_payload'] : []);
        if (empty($fileData)) {
            lobey_json(['error' => 'No structured file data supplied for auto-configuration.'], 422);
        }

        try {
            Phase11Migrator::ensure($pdo);
        Phase12Migrator::ensure($pdo);
            $tenantDb = new TenantDB($pdo, $tid);
            $executor = new AiConfigExecutor($tenantDb, $masterKey);
            $plan = $executor->createPlan($prompt, $actor, $fileData);
            $allowedIndices = array_map(static fn($a) => (int)$a['index'], array_filter($plan['actions'], static fn($a) => !empty($a['allowed'])));
            $applyResult = $executor->applyPlan($plan['run_id'], $allowedIndices, $actor);

            lobey_json([
                'status'         => 'configured',
                'run_id'         => $plan['run_id'],
                'applied_count'  => count($applyResult['results'] ?? []),
                'summary'        => 'School onboarding and relational data successfully configured into database.',
                'results'        => $applyResult['results'] ?? [],
            ]);
        } catch (Throwable $e) {
            $code = (int)$e->getCode();
            $status = ($e instanceof PDOException || $e instanceof Error) ? 500 : (($code >= 400 && $code < 600) ? $code : 422);
            lobey_json(['error' => lobey_public_error($e, 'Server error while loading data.')], $status);
        }
    }

    // 11h. AI Configuration Runner - Step 1: Dry-Run Plan & Diff Preview (Supports Natural Language & File Uploads)
    if ($uri === '/api/v1/ai/configure/plan' && $method === 'POST') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant required.'], 403);
        }
        $tid = $resolved['tenant']['id'];
        $body = json_decode(file_get_contents('php://input') ?: '{}', true) ?: [];
        $actor = lobey_require_staff_actor($pdo, $tid, $masterKey, $body, 'Authenticated staff operator required.', true);

        $limiter = new RateLimiter($pdo);
        $rl = $limiter->check('ai_config_plan', $tid, 40, 3600);
        if ($rl['blocked']) {
            lobey_json(['error' => 'AI configuration rate limit reached. Try again shortly.'], 429);
        }
        $limiter->hit('ai_config_plan', $tid, 40, 3600, 600);

        $prompt = trim((string)($body['prompt'] ?? ''));
        $history = is_array($body['history'] ?? null) ? $body['history'] : [];
        $fileData = (isset($body['file_data']) && is_array($body['file_data']))
            ? $body['file_data']
            : ((isset($body['file_payload']) && is_array($body['file_payload'])) ? $body['file_payload'] : null);
        try {
            $tenantDb = new TenantDB($pdo, $tid);
            $executor = new AiConfigExecutor($tenantDb, $masterKey);
            $plan = $executor->createPlan($prompt, $actor, $fileData, $history);
            lobey_json(array_merge(['status' => 'ok', 'plan' => $plan], $plan));
        } catch (Throwable $e) {
            $code = (int)$e->getCode();
            $status = ($e instanceof PDOException || $e instanceof Error) ? 500 : (($code >= 400 && $code < 600) ? $code : 422);
            lobey_json(['error' => lobey_public_error($e, 'Server error while loading data.')], $status);
        }
    }

    // 11i. AI Configuration Runner - Step 2: Apply Approved Plan Actions
    if ($uri === '/api/v1/ai/configure/apply' && $method === 'POST') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant required.'], 403);
        }
        $tid = $resolved['tenant']['id'];
        $body = json_decode(file_get_contents('php://input') ?: '{}', true) ?: [];
        $actor = lobey_require_staff_actor($pdo, $tid, $masterKey, $body, 'Authenticated staff operator required.', true);
        $runId = trim((string)($body['run_id'] ?? $body['plan_id'] ?? ''));
        $selected = (isset($body['selected_indices']) && is_array($body['selected_indices']))
            ? $body['selected_indices']
            : ((isset($body['selected_action_indices']) && is_array($body['selected_action_indices'])) ? $body['selected_action_indices'] : null);
        if ($runId === '') {
            lobey_json(['error' => 'run_id is required.'], 422);
        }
        try {
            $tenantDb = new TenantDB($pdo, $tid);
            $executor = new AiConfigExecutor($tenantDb, $masterKey);
            $result = $executor->applyPlan($runId, $selected, $actor);
            lobey_json($result);
        } catch (Throwable $e) {
            $code = (int)$e->getCode();
            $status = ($e instanceof PDOException || $e instanceof Error) ? 500 : (($code >= 400 && $code < 600) ? $code : 422);
            lobey_json(['error' => lobey_public_error($e, 'Server error while loading data.')], $status);
        }
    }

    // 11j. AI Configuration Runner - Step 3: 1-Click Undo / Rollback
    if ($uri === '/api/v1/ai/configure/rollback' && $method === 'POST') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant required.'], 403);
        }
        $tid = $resolved['tenant']['id'];
        $body = json_decode(file_get_contents('php://input') ?: '{}', true) ?: [];
        $actor = lobey_require_staff_actor($pdo, $tid, $masterKey, $body, 'Only School Owner or Principal can roll back AI configuration runs.', true);
        if (!in_array((string)($actor['role'] ?? ''), ['school_owner', 'principal', 'platform_superadmin'], true)) {
            lobey_json(['error' => 'Only School Owner or Principal can roll back AI configuration runs.'], 403);
        }
        $runId = trim((string)($body['run_id'] ?? ''));
        if ($runId === '') {
            lobey_json(['error' => 'run_id is required.'], 422);
        }
        try {
            $tenantDb = new TenantDB($pdo, $tid);
            $executor = new AiConfigExecutor($tenantDb, $masterKey);
            $result = $executor->rollbackRun($runId);
            lobey_json($result);
        } catch (Throwable $e) {
            $code = (int)$e->getCode();
            $status = ($e instanceof PDOException || $e instanceof Error) ? 500 : (($code >= 400 && $code < 600) ? $code : 422);
            lobey_json(['error' => lobey_public_error($e, 'Server error while loading data.')], $status);
        }
    }

    // 11k. List AI Configuration Runs History
    if ($uri === '/api/v1/ai/configure/runs' && $method === 'GET') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant required.'], 403);
        }
        $tid = $resolved['tenant']['id'];
        $actor = lobey_require_staff_actor($pdo, $tid, $masterKey, $_GET);
        $tenantDb = new TenantDB($pdo, $tid);
        $executor = new AiConfigExecutor($tenantDb, $masterKey);
        lobey_json(['status' => 'ok', 'runs' => $executor->listRuns(20)]);
    }

    // 11l. Self-Service Authoritative Data Export Download (JSON / SQL / CSV ZIP)
    if ($uri === '/api/v1/data/export' && $method === 'GET') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant required.'], 403);
        }
        $tid = $resolved['tenant']['id'];
        $queryAuth = !empty($_GET['operator_id']) ? ['operator_id' => (string)$_GET['operator_id']] : [];
        $actor = RbacGuard::requirePermission($pdo, $tid, $masterKey, $queryAuth, 'can_import_export_data');

        $limiter = new RateLimiter($pdo);
        $rl = $limiter->check('tenant_data_export', $tid, 20, 3600);
        if ($rl['blocked']) {
            lobey_json(['error' => 'Export download rate limit reached. Please wait a few minutes.'], 429);
        }
        $limiter->hit('tenant_data_export', $tid, 20, 3600, 600);

        $tenantDb = new TenantDB($pdo, $tid);

        $format = strtolower(trim((string)($_GET['format'] ?? 'json')));
        $gzip = !empty($_GET['gzip']) && $_GET['gzip'] !== '0';
        $onlyTables = null;
        if (!empty($_GET['tables']) && is_string($_GET['tables'])) {
            $onlyTables = array_values(array_filter(array_map('trim', explode(',', $_GET['tables']))));
        }

        try {
            $tenantDb = new TenantDB($pdo, $tid);
            $expSvc = new TenantExportService($tenantDb);
            $file = $expSvc->buildExport($format, $gzip, $onlyTables, (string)($actor['id'] ?? ''));

            while (ob_get_level() > 0) {
                ob_end_clean();
            }
            http_response_code(200);
            header('Content-Type: ' . $file['mime']);
            header('Content-Disposition: attachment; filename="' . $file['filename'] . '"');
            header('Content-Length: ' . $file['size']);
            header('X-Lobey-Export-Rows: ' . $file['row_count']);
            header('Cache-Control: no-store, no-cache, must-revalidate');
            echo $file['bytes'];
            exit;
        } catch (Throwable $e) {
            $code = (int)$e->getCode();
            lobey_json(['error' => lobey_public_error($e)], ($code >= 400 && $code < 600) ? $code : 500);
        }
    }

    // 11m. Self-Service Data Export Audit History
    if ($uri === '/api/v1/data/export-history' && $method === 'GET') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant required.'], 403);
        }
        $tid = $resolved['tenant']['id'];
        RbacGuard::requirePermission($pdo, $tid, $masterKey, [], 'can_import_export_data');
        $tenantDb = new TenantDB($pdo, $tid);
        $expSvc = new TenantExportService($tenantDb);
        lobey_json(['status' => 'ok', 'exports' => $expSvc->listExportHistory(20)]);
    }

    // 11n. NDPA / GDPR Data Controller Portability Streaming CSV Exports (Near-Zero Memory via php://output)
    if ($uri === '/api/v1/data/export/stream' && $method === 'GET') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant required.'], 403);
        }
        $tid = $resolved['tenant']['id'];
        $queryAuth = !empty($_GET['operator_id']) ? ['operator_id' => (string)$_GET['operator_id']] : [];
        $actor = RbacGuard::requirePermission($pdo, $tid, $masterKey, $queryAuth, 'can_import_export_data');

        $limiter = new RateLimiter($pdo);
        $rl = $limiter->check('tenant_data_export_stream', $tid, 30, 3600);
        if ($rl['blocked']) {
            lobey_json(['error' => 'Export download rate limit reached. Please wait a few minutes.'], 429);
        }
        $limiter->hit('tenant_data_export_stream', $tid, 30, 3600, 600);

        $sub = preg_replace('/[^a-z0-9_-]/', '_', strtolower((string)($resolved['tenant']['subdomain'] ?? 'school'))) ?: 'school';
        $stamp = date('Ymd_His');
        $target = strtolower(trim((string)($_GET['type'] ?? $_GET['target'] ?? 'students')));
        $tenantDb = new TenantDB($pdo, $tid);
        $portabilitySvc = new DataPortabilityService($tenantDb);

        try {
            if ($target === 'students' || $target === 'student_directory') {
                $filename = "{$sub}_student_directory_{$stamp}.csv";
                DataPortabilityService::sendCsvHeaders($filename);
                $out = fopen('php://output', 'w');
                $portabilitySvc->streamStudentDirectory($out, (string)($actor['id'] ?? ''));
                fclose($out);
                exit;
            } elseif ($target === 'broadsheet' || $target === 'academic_broadsheet') {
                $filename = "{$sub}_academic_broadsheet_{$stamp}.csv";
                DataPortabilityService::sendCsvHeaders($filename);
                $out = fopen('php://output', 'w');
                $portabilitySvc->streamAcademicBroadsheet($out, $_GET, (string)($actor['id'] ?? ''));
                fclose($out);
                exit;
            } elseif ($target === 'bursary' || $target === 'financial_audit_trail' || $target === 'ledger') {
                $filename = "{$sub}_financial_audit_trail_{$stamp}.csv";
                DataPortabilityService::sendCsvHeaders($filename);
                $out = fopen('php://output', 'w');
                $portabilitySvc->streamFinancialAuditTrail($out, $_GET, (string)($actor['id'] ?? ''));
                fclose($out);
                exit;
            } else {
                lobey_json(['error' => 'Invalid export stream target. Supported: students, broadsheet, bursary.'], 422);
            }
        } catch (Throwable $e) {
            $code = (int)$e->getCode();
            lobey_json(['error' => lobey_public_error($e)], ($code >= 400 && $code < 600) ? $code : 500);
        }
    }

    // ========================================================================
    // PHASE 12: AI TOKENS USAGE, BALANCE & CENTRAL COMPANY PAYSTACK PURCHASE
    // ========================================================================

    // 12a. Fetch Tenant Monthly AI Token Balance, Packages & Central Company Paystack Config
    if ($uri === '/api/v1/tokens/balance' && $method === 'GET') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant required.'], 403);
        }
        $tid = $resolved['tenant']['id'];
        Phase12Migrator::ensure($pdo);
        $tracker = new AIUsageTracker($pdo);
        $usage = $tracker->getUsage($tid);
        $purchaseSvc = new TokenPurchaseService($pdo);
        $companyPaystack = new CompanyPaystackService($pdo);

        lobey_json([
            'status'           => 'ok',
            'tenant_id'        => $tid,
            'remaining'        => $usage['tokens_remaining'],
            'tokens_used'      => $usage['tokens_used'],
            'tokens_purchased' => $usage['tokens_purchased'],
            'year_month'       => $usage['year_month'],
            'packages'         => $purchaseSvc->listPackages(),
            'company_paystack' => [
                'public_key'   => CompanyPaystackService::getPublicKey(),
                'is_test_mode' => CompanyPaystackService::isTestMode(),
                'settlement'   => 'Lobey OS Central Platform',
            ],
        ]);
    }

    if ($uri === '/api/v1/tokens/deduct' && $method === 'POST') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant required.'], 403);
        }
        $tid = $resolved['tenant']['id'];
        $body = json_decode(file_get_contents('php://input') ?: '{}', true) ?: [];
        $actor = lobey_require_staff_actor($pdo, $tid, $masterKey, $body, 'Authenticated staff operator required.', true);

        $tokens = (int)($body['tokens'] ?? 0);
        $actionSlug = trim((string)($body['action_slug'] ?? ''));
        $idempotencyKey = isset($body['idempotency_key']) ? trim((string)$body['idempotency_key']) : null;

        if ($tokens <= 0) {
            lobey_json(['error' => 'tokens must be a positive integer.'], 422);
        }
        if ($actionSlug === '') {
            lobey_json(['error' => 'action_slug is required.'], 422);
        }

        Phase12Migrator::ensure($pdo);
        $tracker = new AIUsageTracker($pdo);
        try {
            $result = $tracker->consumePrepaid(
                $tid,
                $tokens,
                $actionSlug,
                $idempotencyKey,
                isset($actor['id']) ? (string)$actor['id'] : null
            );
            lobey_json([
                'status'          => 'deducted',
                'tokens_deducted' => $result['tokens_deducted'],
                'remaining'       => $result['remaining'],
            ], 200);
        } catch (RuntimeException $e) {
            $code = (int)$e->getCode();
            if ($code === 402) {
                lobey_json([
                    'error'     => $e->getMessage(),
                    'code'      => 'INSUFFICIENT_AI_TOKENS',
                    'remaining' => $tracker->getRemaining($tid),
                ], 402);
            }
            lobey_json(['error' => $e->getMessage()], ($code >= 400 && $code < 600) ? $code : 422);
        }
    }

    // 12b. Public Company Paystack Configuration for Token Top-Ups
    if ($uri === '/api/v1/tokens/company-paystack/config' && $method === 'GET') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant required.'], 403);
        }
        $companyPaystack = new CompanyPaystackService($pdo);
        lobey_json($companyPaystack->getPublicConfig());
    }

    // 12c. Initialize Token Purchase via Central Company Paystack (Direct Platform Settlement)
    if ($uri === '/api/v1/tokens/company-paystack/initialize' && $method === 'POST') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant required.'], 403);
        }
        $tid = $resolved['tenant']['id'];
        $body = json_decode(file_get_contents('php://input') ?: '{}', true) ?: [];
        $actor = RbacGuard::resolveActor($pdo, $tid, $masterKey, $body);

        // Enforce RBAC permission for billing/token purchasing
        if (!$actor || (!in_array((string)($actor['role'] ?? ''), ['school_owner', 'principal', 'bursar', 'platform_superadmin'], true) && empty($actor['resolved_permissions']['can_manage_billing']))) {
            PermissionGuard::logAudit($pdo, $tid, (string)($actor['email'] ?? $actor['id'] ?? 'unknown'), 'rbac_denied', [
                'action' => 'tokens_company_paystack_initialize',
                'role'   => $actor['role'] ?? null,
            ]);
            lobey_json(['error' => 'Permission denied: only school owner, principal, or bursar can purchase tokens.'], 403);
        }

        $tokens = (int)($body['tokens'] ?? 0);
        if ($tokens <= 0) {
            lobey_json(['error' => 'Invalid token quantity: must be greater than zero.'], 400);
        }

        $customerEmail = trim((string)($body['customer_email'] ?? ($actor['email'] ?? '')));
        $callbackUrl = trim((string)($body['callback_url'] ?? "{$scheme}://{$resolved['tenant']['subdomain']}.{$baseDomain}/?tab=settings"));
        $actorEmail = (string)($actor['email'] ?? $actor['id'] ?? 'school_admin');

        try {
            Phase12Migrator::ensure($pdo);
            $companyPaystack = new CompanyPaystackService($pdo);
            $result = $companyPaystack->initializePurchase(
                $tid,
                $tokens,
                $customerEmail,
                $callbackUrl,
                $actorEmail
            );
            lobey_json($result);
        } catch (Throwable $e) {
            lobey_json(['error' => lobey_public_error($e)], 400);
        }
    }

    // 12d. Verify Token Purchase via Central Company Paystack & Credit Tenant Ledger
    if ($uri === '/api/v1/tokens/company-paystack/verify' && $method === 'POST') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant required.'], 403);
        }
        $tid = $resolved['tenant']['id'];
        $body = json_decode(file_get_contents('php://input') ?: '{}', true) ?: [];
        $actor = RbacGuard::resolveActor($pdo, $tid, $masterKey, $body);

        if (!$actor || (!in_array((string)($actor['role'] ?? ''), ['school_owner', 'principal', 'bursar', 'platform_superadmin'], true) && empty($actor['resolved_permissions']['can_manage_billing']))) {
            lobey_json(['error' => 'Permission denied: only school owner, principal, or bursar can verify token purchases.'], 403);
        }

        $reference = trim((string)($body['reference'] ?? ($body['order_id'] ?? '')));
        if ($reference === '') {
            lobey_json(['error' => 'Transaction reference is required.'], 422);
        }

        try {
            Phase12Migrator::ensure($pdo);
            $companyPaystack = new CompanyPaystackService($pdo);
            $result = $companyPaystack->verifyPurchase($reference, $tid);
            lobey_json($result);
        } catch (Throwable $e) {
            lobey_json(['error' => lobey_public_error($e)], 400);
        }
    }

    // 12e. Purchase AI Tokens for School Tenant (General Gateway / Fallback)
    if ($uri === '/api/v1/tokens/purchase' && $method === 'POST') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified tenant required.'], 403);
        }
        $tid = $resolved['tenant']['id'];
        $body = json_decode(file_get_contents('php://input') ?: '{}', true) ?: [];
        $actor = RbacGuard::resolveActor($pdo, $tid, $masterKey, $body);

        // Enforce RBAC permission for billing/token purchasing
        if (!$actor || (!in_array((string)($actor['role'] ?? ''), ['school_owner', 'principal', 'bursar', 'platform_superadmin'], true) && empty($actor['resolved_permissions']['can_manage_billing']))) {
            PermissionGuard::logAudit($pdo, $tid, (string)($actor['email'] ?? $actor['id'] ?? 'unknown'), 'rbac_denied', [
                'action' => 'tokens_purchase',
                'role'   => $actor['role'] ?? null,
            ]);
            lobey_json(['error' => 'Permission denied: only school owner, principal, or bursar can purchase AI tokens.'], 403);
        }

        $tokens = (int)($body['tokens'] ?? 0);
        if ($tokens <= 0) {
            lobey_json(['error' => 'Invalid token quantity: must be greater than zero.'], 400);
        }

        $provider = trim((string)($body['provider'] ?? 'company_paystack'));
        $orderId = trim((string)($body['order_id'] ?? ($body['reference'] ?? '')));

        try {
            Phase12Migrator::ensure($pdo);

            // If Paystack reference is passed, verify via central Company Paystack service
            if (in_array($provider, ['paystack', 'company_paystack'], true) && $orderId !== '' && str_starts_with($orderId, 'LBY-TOK-')) {
                $companyPaystack = new CompanyPaystackService($pdo);
                $result = $companyPaystack->verifyPurchase($orderId, $tid);
                lobey_json($result);
            }

            if ($orderId === '') {
                $orderId = 'TOK-' . strtoupper(substr(bin2hex(random_bytes(6)), 0, 10));
            }

            $service = new TokenPurchaseService($pdo);
            $actorEmail = (string)($actor['email'] ?? $actor['id'] ?? 'school_admin');
            $result = $service->recordPurchase($tid, $tokens, $orderId, $provider, $actorEmail);
            lobey_json($result);
        } catch (Throwable $e) {
            $code = (int)$e->getCode();
            $status = ($e instanceof PDOException || $e instanceof Error) ? 500 : (($code >= 400 && $code < 600) ? $code : 422);
            lobey_json(['error' => lobey_public_error($e, 'Server error while loading data.')], $status);
        }
    }

    // ========================================================================
    // GLOBAL PLATFORM CONTENT CMS (LEGALS & FAQS)
    // ========================================================================
    if ($uri === '/api/v1/content' && $method === 'GET') {
        $slug = (string)($_GET['slug'] ?? '');
        $svc = new SuperadminService($pdo, $masterKey);
        if ($slug !== '') {
            $doc = $svc->getPlatformContent($slug);
            if (!$doc) {
                lobey_json(['error' => 'Document not found.'], 404);
            }
            lobey_json(['status' => 'ok', 'document' => $doc]);
        } else {
            lobey_json(['status' => 'ok', 'documents' => $svc->listPlatformContent()]);
        }
    }

    // ========================================================================
    // PLATFORM CHANGELOGS (WHAT'S NEW)
    // ========================================================================
    if (($uri === '/api/v1/changelogs' || $uri === '/api/v1/changelogs/latest') && $method === 'GET') {
        $svc = new SuperadminService($pdo, $masterKey);
        if ($uri === '/api/v1/changelogs/latest') {
            $latest = $svc->getLatestPublishedChangelog();
            lobey_json(['status' => 'ok', 'changelog' => $latest]);
        } else {
            lobey_json(['status' => 'ok', 'changelogs' => $svc->listChangelogs(true)]);
        }
    }

    // ========================================================================
    // SUPPORT IMPERSONATION ENGINE: TENANT-SIDE TOKEN CONSUMPTION
    // ========================================================================
    if ($uri === '/api/v1/auth/support-login' && $method === 'POST') {
        if ($resolved['mode'] !== 'tenant_verified') {
            lobey_json(['error' => 'Verified school tenant required.'], 403);
        }
        $body = json_decode(file_get_contents('php://input'), true) ?? [];
        $rawToken = trim((string)($body['token'] ?? $_GET['token'] ?? ''));
        $ip = (string)($_SERVER['REMOTE_ADDR'] ?? '127.0.0.1');
        $ua = (string)($_SERVER['HTTP_USER_AGENT'] ?? '');
        try {
            $res = SuperadminService::consumeSupportLogin(
                $pdo,
                $rawToken,
                $resolved['tenant']['id'],
                $ip,
                $ua,
                $masterKey
            );
            lobey_json($res);
        } catch (Throwable $e) {
            $code = (int)$e->getCode();
            lobey_json(['error' => lobey_public_error($e)], ($code >= 400 && $code < 600) ? $code : 401);
        }
    }

    lobey_json(['error' => 'Endpoint not found.'], 404);
}

// ============================================================================
// UNKNOWN SUBDOMAIN GATE (404)
// ============================================================================
if ($resolved['mode'] === 'not_found') {
    http_response_code(404);
    $sub = htmlspecialchars((string)($resolved['subdomain'] ?? ''));
    $kernelVersion = LOBEY_OS_KERNEL_VERSION;
    echo <<<HTML
<!DOCTYPE html>
<html lang="en" data-bs-theme="dark">
<head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
    <meta name="theme-color" content="#0B0C0E" />
    <meta name="color-scheme" content="dark light" />
    <title>Workspace Not Found - Lobey OS</title>
    <link rel="icon" href="/assets/images/lobey-icon.png" />
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link rel="preconnect" href="https://cdn.jsdelivr.net" crossorigin />
    <link rel="preconnect" href="https://cdnjs.cloudflare.com" crossorigin />
    <link href="https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&family=JetBrains+Mono:wght@400;500;600;700&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap" rel="stylesheet" />
    <link href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css" rel="stylesheet" />
    <link href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.2/css/all.min.css" rel="stylesheet" />
    <link href="/assets/css/app.css?v={$kernelVersion}" rel="stylesheet" />
    <link href="/assets/css/coconut-ui.css?v={$kernelVersion}" rel="stylesheet" />
    <link href="/assets/css/workflow-studio.css?v={$kernelVersion}" rel="stylesheet" />
    <script>
        (function(){
            var t = 'default';
            try { t = localStorage.getItem('lobey-theme') || 'default'; } catch (_) {}
            document.documentElement.setAttribute('data-theme', t);
            if (t === 'light') {
                document.documentElement.setAttribute('data-bs-theme', 'light');
            } else {
                document.documentElement.setAttribute('data-bs-theme', 'dark');
            }
            var metaColors = { default:'#0B0C0E', midnight:'#0d1117', ocean:'#0a1423', forest:'#0b160d', sunset:'#160e0b', rose:'#150b11', light:'#F6F5F1' };
            var mc = document.querySelector('meta[name="theme-color"]');
            if (mc) mc.setAttribute('content', metaColors[t] || '#0B0C0E');
            // Polyfill crypto.randomUUID for non-HTTPS local subdomains (e.g. http://bca.lobey.local)
            if (typeof window.crypto !== 'undefined' && typeof window.crypto.randomUUID !== 'function') {
                window.crypto.randomUUID = function () {
                    var bytes = new Uint8Array(16);
                    if (typeof window.crypto.getRandomValues === 'function') {
                        window.crypto.getRandomValues(bytes);
                    } else {
                        for (var i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
                    }
                    bytes[6] = (bytes[6] & 0x0f) | 0x40;
                    bytes[8] = (bytes[8] & 0x3f) | 0x80;
                    var hex = Array.from(bytes, function (b) { return b.toString(16).padStart(2, '0'); }).join('');
                    return hex.slice(0, 8) + '-' + hex.slice(8, 12) + '-' + hex.slice(12, 16) + '-' + hex.slice(16, 20) + '-' + hex.slice(20);
                };
            }
        })();
    </script>
</head>
<body class="d-flex align-items-center justify-content-center p-4">
    <main class="surface-card p-4 p-md-5 text-center" style="max-width: 460px; width: 100%;">
        <p class="text-subtle-ink small mb-2">404 * Workspace Not Found</p>
        <h1 class="h4 fw-semibold text-white mb-2">No school found at this address</h1>
        <p class="text-muted-ink small mb-4">
            We could not locate a registered workspace for <span class="text-white font-mono-subtle">{$sub}</span>.
        </p>
        <div class="d-flex justify-content-center gap-2">
            <a href="{$scheme}://{$baseDomain}/login" class="btn btn-ghost-minimal btn-sm px-3">Find School</a>
            <a href="{$scheme}://{$baseDomain}/register" class="btn btn-primary-minimal btn-sm px-3">Register School</a>
        </div>
    </main>
</body>
</html>
HTML;
    exit;
}

// ============================================================================
// UNVERIFIED / SUSPENDED TENANT GATE (403)
// ============================================================================
if ($resolved['mode'] === 'unverified') {
    http_response_code(403);
    $schoolName = htmlspecialchars($resolved['school_name']);
    $sub = htmlspecialchars($resolved['subdomain']);
    $rawStatus = (string)($resolved['status'] ?? 'pending_review');
    $status = htmlspecialchars(strtoupper(str_replace('_', ' ', $rawStatus)));
    $isSuspended = $rawStatus === 'suspended';
    $adminReason = htmlspecialchars((string)($resolved['suspension_reason'] ?? $resolved['rejection_reason'] ?? ''));
    $pageTitle = $isSuspended ? 'Workspace Suspended - Lobey OS' : 'Verification Pending - Lobey OS';
    $headlineNotice = $isSuspended
        ? "Workspace <span class=\"text-white font-mono-subtle\">{$sub}.{$baseDomain}</span> has been temporarily suspended by Lobey Operations. Login and offline sync are paused until the workspace is reactivated."
        : "Workspace <span class=\"text-white font-mono-subtle\">{$sub}.{$baseDomain}</span> is awaiting Superadmin verification. Once approved, your mandatory Core Module Onboarding Wizard will launch automatically on sign-in.";
    $reasonBox = $adminReason !== ''
        ? "<div class=\"surface-inset p-3 text-start mb-4 border-warning border-opacity-25\"><div class=\"small fw-semibold text-warning mb-1\"><i class=\"fa-solid fa-circle-exclamation me-2\"></i>Administrative Notice</div><div class=\"small text-muted-ink\">{$adminReason}</div></div>"
        : '';
    $kernelVersion = LOBEY_OS_KERNEL_VERSION;
    echo <<<HTML
<!DOCTYPE html>
<html lang="en" data-bs-theme="dark">
<head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
    <meta name="theme-color" content="#0B0C0E" />
    <meta name="color-scheme" content="dark light" />
    <title>{$pageTitle}</title>
    <link rel="icon" href="/assets/images/lobey-icon.png" />
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link rel="preconnect" href="https://cdn.jsdelivr.net" crossorigin />
    <link rel="preconnect" href="https://cdnjs.cloudflare.com" crossorigin />
    <link href="https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&family=JetBrains+Mono:wght@400;500;600;700&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap" rel="stylesheet" />
    <link href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css" rel="stylesheet" />
    <link href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.2/css/all.min.css" rel="stylesheet" />
    <link href="/assets/css/app.css?v={$kernelVersion}" rel="stylesheet" />
    <link href="/assets/css/coconut-ui.css?v={$kernelVersion}" rel="stylesheet" />
    <link href="/assets/css/workflow-studio.css?v={$kernelVersion}" rel="stylesheet" />
    <script>
        (function(){
            var t = 'default';
            try { t = localStorage.getItem('lobey-theme') || 'default'; } catch (_) {}
            document.documentElement.setAttribute('data-theme', t);
            if (t === 'light') {
                document.documentElement.setAttribute('data-bs-theme', 'light');
            } else {
                document.documentElement.setAttribute('data-bs-theme', 'dark');
            }
            var metaColors = { default:'#0B0C0E', midnight:'#0d1117', ocean:'#0a1423', forest:'#0b160d', sunset:'#160e0b', rose:'#150b11', light:'#F6F5F1' };
            var mc = document.querySelector('meta[name="theme-color"]');
            if (mc) mc.setAttribute('content', metaColors[t] || '#0B0C0E');
            // Polyfill crypto.randomUUID for non-HTTPS local subdomains (e.g. http://bca.lobey.local)
            if (typeof window.crypto !== 'undefined' && typeof window.crypto.randomUUID !== 'function') {
                window.crypto.randomUUID = function () {
                    var bytes = new Uint8Array(16);
                    if (typeof window.crypto.getRandomValues === 'function') {
                        window.crypto.getRandomValues(bytes);
                    } else {
                        for (var i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
                    }
                    bytes[6] = (bytes[6] & 0x0f) | 0x40;
                    bytes[8] = (bytes[8] & 0x3f) | 0x80;
                    var hex = Array.from(bytes, function (b) { return b.toString(16).padStart(2, '0'); }).join('');
                    return hex.slice(0, 8) + '-' + hex.slice(8, 12) + '-' + hex.slice(12, 16) + '-' + hex.slice(16, 20) + '-' + hex.slice(20);
                };
            }
        })();
    </script>
</head>
<body class="d-flex align-items-center justify-content-center p-4">
    <main class="surface-card p-4 p-md-5 text-center" style="max-width: 540px; width: 100%;">
        <p class="text-warning small mb-2">Status: {$status}</p>
        <h1 class="h4 fw-semibold text-white mb-2">{$schoolName}</h1>
        <p class="text-muted-ink small mb-4">
            {$headlineNotice}
        </p>
        {$reasonBox}

        <div class="surface-inset p-3 text-start mb-4">
            <div class="small fw-semibold text-white mb-2">
                <i class="fa-solid fa-clipboard-check me-2 text-warning" aria-hidden="true"></i>Prepare Your School Before Setup
            </div>
            <ul class="list-unstyled small text-muted-ink d-flex flex-column gap-2 mb-0">
                <li><i class="fa-solid fa-check text-white me-2" aria-hidden="true"></i>Official school motto, campus address, phone &amp; signatory details</li>
                <li><i class="fa-solid fa-check text-white me-2" aria-hidden="true"></i>Active class arms &amp; section capacity counts (Core Directory)</li>
                <li><i class="fa-solid fa-check text-white me-2" aria-hidden="true"></i>Core subjects &amp; CA / Exam percentage weights totaling 100% (Core Academics)</li>
                <li><i class="fa-solid fa-check text-white me-2" aria-hidden="true"></i>Termly fee schedule &amp; optional Paystack / CBT module preferences</li>
            </ul>
        </div>

        <div class="d-grid gap-2">
            <a href="{$scheme}://{$baseDomain}/verify?subdomain={$sub}" class="btn btn-primary-minimal btn-sm py-2">Track Verification Status</a>
            <a href="{$scheme}://{$baseDomain}" class="btn btn-ghost-minimal btn-sm py-2">Return to Lobey</a>
        </div>
    </main>
    <div id="theme-fab"></div>
    <script>
        (function(){
            var themes = [
                { id:'default',  label:'Obsidian', icon:'fa-solid fa-circle-half-stroke', swatch:'linear-gradient(135deg, #F3F2EE 0%, #272B33 55%, #0B0C0E 100%)' },
                { id:'midnight', label:'Midnight', icon:'fa-solid fa-moon',               swatch:'linear-gradient(135deg, #6EA0FF 0%, #1E293B 58%, #0d1117 100%)' },
                { id:'ocean',    label:'Ocean',    icon:'fa-solid fa-water',              swatch:'linear-gradient(135deg, #38BDF8 0%, #0F294A 58%, #0a1423 100%)' },
                { id:'forest',   label:'Forest',   icon:'fa-solid fa-tree',               swatch:'linear-gradient(135deg, #34D399 0%, #143320 58%, #0b160d 100%)' },
                { id:'sunset',   label:'Sunset',   icon:'fa-solid fa-sun',                swatch:'linear-gradient(135deg, #FB923C 0%, #3B1D12 58%, #160e0b 100%)' },
                { id:'rose',     label:'Rose',     icon:'fa-solid fa-heart',              swatch:'linear-gradient(135deg, #FB7185 0%, #381526 58%, #150b11 100%)' },
                { id:'light',    label:'Daylight', icon:'fa-solid fa-wand-magic-sparkles', swatch:'linear-gradient(135deg, #FFFFFF 0%, #E7E4DC 62%, #14161B 100%)' }
            ];
            var cur = 'default';
            try { cur = localStorage.getItem('lobey-theme') || 'default'; } catch (_) {}
            var c = document.getElementById('theme-fab');
            c.innerHTML =
                '<button type="button" class="theme-fab-toggle" id="tfb" title="Change theme"><i class="fa-solid fa-palette"></i></button>' +
                '<div class="theme-panel" id="tp"><div class="theme-panel-title"><i class="fa-solid fa-swatchbook me-1"></i> Choose Theme</div>' +
                themes.map(function(t){
                    return '<button type="button" class="theme-option'+(t.id===cur?' active':'')+'" data-theme="'+t.id+'">' +
                        '<span class="theme-icon"><i class="'+t.icon+'"></i></span>' +
                        '<span>'+t.label+'</span>' +
                        '<span class="theme-swatch ms-auto" style="background:'+t.swatch+';"></span></button>';
                }).join('') + '</div>';
            var fab=document.getElementById('tfb'), panel=document.getElementById('tp');
            fab.addEventListener('click', function(e){ e.stopPropagation(); panel.classList.toggle('open'); });
            document.addEventListener('click',function(e){ if(!panel.contains(e.target)&&e.target!==fab) panel.classList.remove('open'); });
            var metaColors = { default:'#0B0C0E', midnight:'#0d1117', ocean:'#0a1423', forest:'#0b160d', sunset:'#160e0b', rose:'#150b11', light:'#F6F5F1' };
            c.querySelectorAll('.theme-option').forEach(function(btn){
                btn.addEventListener('click', function(){
                    var tid = btn.dataset.theme;
                    document.documentElement.setAttribute('data-theme', tid);
                    document.documentElement.setAttribute('data-bs-theme', tid === 'light' ? 'light' : 'dark');
                    var mc = document.querySelector('meta[name="theme-color"]');
                    if (mc) mc.setAttribute('content', metaColors[tid] || '#0B0C0E');
                    try { localStorage.setItem('lobey-theme', tid); } catch (_) {}
                    c.querySelectorAll('.theme-option').forEach(function(b){b.classList.remove('active');});
                    btn.classList.add('active');
                    panel.classList.remove('open');
                });
            });
        })();
    </script>
</body>
</html>
HTML;
    exit;
}

$pageMode = $resolved['mode'] === 'platform_root' ? 'platform_root' : 'tenant';
$pageSubdomain = $resolved['tenant']['subdomain'] ?? ($resolved['subdomain'] ?? '');
$pageTitle = $resolved['mode'] === 'tenant_verified'
    ? htmlspecialchars($resolved['tenant']['school_name']) . ' - Lobey'
    : 'Lobey - School Operating System';

// Prefer the school's crest when available; the platform uses Lobey's app icon.
$faviconHref = '/assets/images/lobey-icon.png';
$faviconInitial = 'L';
$faviconAccent = '#14171D';
if (!empty($resolved['tenant'])) {
    $faviconHref = '';
    $tName = trim((string)($resolved['tenant']['school_name'] ?? 'L'));
    if ($tName !== '') {
        $ch = strtoupper(substr($tName, 0, 1));
        if (preg_match('/^[A-Z0-9]$/', $ch)) $faviconInitial = $ch;
    }
    $rawBranding = $resolved['tenant']['document_branding_json'] ?? ($resolved['tenant']['document_branding'] ?? null);
    $brandArr = is_string($rawBranding) ? json_decode($rawBranding, true) : (is_array($rawBranding) ? $rawBranding : []);
    if (is_array($brandArr)) {
        $candidateLogo = trim((string)($brandArr['logo_data_url'] ?? ''));
        // Only use data URL directly in <head> if it is lightweight (< 32KB) to keep HTML shell delivery fast
        if ($candidateLogo !== '' && str_starts_with($candidateLogo, 'data:image/') && strlen($candidateLogo) < 32768) {
            $faviconHref = $candidateLogo;
        }
        $candidateAccent = trim((string)($brandArr['accent_color'] ?? ''));
        if ($candidateAccent !== '' && preg_match('/^#[0-9a-fA-F]{3,8}$/', $candidateAccent)) {
            $faviconAccent = $candidateAccent;
        }
    }
}
if ($faviconHref === '' && !empty($resolved['tenant'])) {
    $svgFavicon = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="' . $faviconAccent . '"/><rect x="2" y="2" width="60" height="60" rx="14" fill="none" stroke="rgba(255,255,255,0.22)" stroke-width="2"/><text x="32" y="42" text-anchor="middle" font-family="Georgia,serif" font-size="34" font-weight="700" fill="#F3F2EE">' . $faviconInitial . '</text></svg>';
    $faviconHref = 'data:image/svg+xml,' . rawurlencode($svgFavicon);
}
$faviconEsc = htmlspecialchars($faviconHref, ENT_QUOTES, 'UTF-8');
?>
<!DOCTYPE html>
<html lang="en" data-bs-theme="dark">
<head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
    <meta name="theme-color" content="#0B0C0E" />
    <meta name="color-scheme" content="dark light" />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
    <meta name="mobile-web-app-capable" content="yes" />
    <title><?= $pageTitle ?></title>
    <link rel="icon" id="lobey-favicon" href="<?= $faviconEsc ?>" />
    <link rel="shortcut icon" id="lobey-shortcut-icon" href="<?= $faviconEsc ?>" />
    <link rel="apple-touch-icon" id="lobey-apple-icon" href="<?= $faviconEsc ?>" />
    <link rel="manifest" href="/manifest.json" />
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link rel="preconnect" href="https://cdn.jsdelivr.net" crossorigin />
    <link rel="preconnect" href="https://cdnjs.cloudflare.com" crossorigin />
    <link rel="modulepreload" href="/assets/js/app.js?v=<?= LOBEY_OS_KERNEL_VERSION ?>" />
    <link rel="modulepreload" href="/assets/js/api-client.js" />
    <link rel="modulepreload" href="/assets/js/utils.js" />
    <link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,500;0,600;0,700;1,400&family=Instrument+Serif:ital@0;1&family=JetBrains+Mono:wght@400;500;600;700&family=Nunito:wght@400;600;700&family=Outfit:wght@400;500;600;700&family=Playfair+Display:ital,wght@0,500;0,600;0,700;1,400&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap" rel="stylesheet" />
    <link href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css" rel="stylesheet" />
    <link href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.2/css/all.min.css" rel="stylesheet" />
    <link href="/assets/css/app.css?v=<?= LOBEY_OS_KERNEL_VERSION ?>" rel="stylesheet" />
    <link href="/assets/css/coconut-ui.css?v=<?= LOBEY_OS_KERNEL_VERSION ?>" rel="stylesheet" />
    <link href="/assets/css/workflow-studio.css?v=<?= LOBEY_OS_KERNEL_VERSION ?>" rel="stylesheet" />
    <script>
        (function(){
            var t = 'default';
            try { t = localStorage.getItem('lobey-theme') || 'default'; } catch (_) {}
            document.documentElement.setAttribute('data-theme', t);
            if (t === 'light') {
                document.documentElement.setAttribute('data-bs-theme', 'light');
            } else {
                document.documentElement.setAttribute('data-bs-theme', 'dark');
            }
            var metaColors = { default:'#0B0C0E', midnight:'#0d1117', ocean:'#0a1423', forest:'#0b160d', sunset:'#160e0b', rose:'#150b11', light:'#F6F5F1' };
            var mc = document.querySelector('meta[name="theme-color"]');
            if (mc) mc.setAttribute('content', metaColors[t] || '#0B0C0E');
            // Polyfill crypto.randomUUID for non-HTTPS local subdomains (e.g. http://bca.lobey.local)
            if (typeof window.crypto !== 'undefined' && typeof window.crypto.randomUUID !== 'function') {
                window.crypto.randomUUID = function () {
                    var bytes = new Uint8Array(16);
                    if (typeof window.crypto.getRandomValues === 'function') {
                        window.crypto.getRandomValues(bytes);
                    } else {
                        for (var i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
                    }
                    bytes[6] = (bytes[6] & 0x0f) | 0x40;
                    bytes[8] = (bytes[8] & 0x3f) | 0x80;
                    var hex = Array.from(bytes, function (b) { return b.toString(16).padStart(2, '0'); }).join('');
                    return hex.slice(0, 8) + '-' + hex.slice(8, 12) + '-' + hex.slice(12, 16) + '-' + hex.slice(16, 20) + '-' + hex.slice(20);
                };
            }
        })();
    </script>
</head>
<body data-mode="<?= htmlspecialchars($pageMode) ?>" data-subdomain="<?= htmlspecialchars($pageSubdomain) ?>">
    <div id="app-root"></div>
    <div id="lobey-toast-root" class="lobey-toast-stack" role="region" aria-label="Notifications" aria-live="polite" aria-atomic="false"></div>
    <div id="theme-fab"></div>
    <script defer src="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/js/bootstrap.bundle.min.js"></script>
    <script type="module" src="/assets/js/app.js?v=<?= LOBEY_OS_KERNEL_VERSION ?>"></script>
</body>
</html>
