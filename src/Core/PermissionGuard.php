<?php
declare(strict_types=1);

namespace Lobey\Core;

use Lobey\Database\Phase8Migrator;
use Lobey\Database\Phase12Migrator;
use PDO;
use RuntimeException;
use Throwable;

/**
 * Lobey OS - Two-Tier Granular Role & Data-Scope Permission Guard.
 *
 * Dimension A (pages): 13 app & sub-page entry toggles.
 * Dimension B (data_rules): record-level scope ('all', 'assigned_classes_only',
 *   'assigned_subjects_only', 'self_created_only') + 6 action/field flags.
 *
 * Supports both static evaluation and stateful assertion with mandatory
 * session tenant-ID verification and immutable `audit_log` recording.
 */
class PermissionGuard {
    public const PAGES = [
        'academics.students'     => 'Student Directory & Admissions',
        'academics.gradebook'    => 'Continuous Assessment Grid',
        'academics.attendance'   => 'Daily Attendance Roll-Call',
        'academics.report_cards' => 'Termly Report Cards & Broadsheets',
        'academics.classes'      => 'Class Arms & Subjects Setup',
        'bursary.overview'       => 'Financial Totals & Revenue Summary',
        'bursary.ledger'         => 'Student Fee Balances & Invoices',
        'bursary.receipts'       => 'Payment Collection & Receipt Minting',
        'website.builder'        => 'Public School Website Setup',
        'branding.studio'        => 'Document & Letterhead Branding',
        'marketplace.store'      => 'App Store & Gateway API Keys',
        'settings.roles'         => 'Staff Accounts & Custom Roles Manager',
        'settings.billing'       => 'Subscription Plan & Upgrades',
    ];

    public const SCOPES = [
        'all',
        'assigned_classes_only',
        'assigned_subjects_only',
        'self_created_only',
    ];

    public const ACTIONS = [
        'can_create'             => 'Create Records (Admit, Mint Receipts, Create Exams)',
        'can_edit'               => 'Edit Records (Bio-data, Unlocked Scores)',
        'can_edit_locked_terms'  => 'Override Locked Term Grades',
        'can_delete'             => 'Soft-Delete / Archive Records',
        'can_export_print'       => 'Print Report Cards, Receipts & CSV Exports',
        'mask_financial_figures' => 'Mask Revenue Totals & Student Fee Balances',
    ];

    private PDO $pdo;
    private string $tenantId;
    private string $roleName;
    private string $sessionTenantId;
    private string $actor;
    private array $permissions = [];

    /**
     * Instance constructor enforcing session-context tenant-ID consistency.
     */
    public function __construct(
        PDO $pdo,
        string $tenantId,
        string $roleName,
        string $sessionTenantId = '',
        string $actor = 'system'
    ) {
        if ($sessionTenantId !== '' && $tenantId !== $sessionTenantId) {
            self::logAudit($pdo, $tenantId, $actor, 'rbac_tenant_mismatch', [
                'expected' => $sessionTenantId,
                'provided' => $tenantId,
            ]);
            self::logAudit($pdo, $sessionTenantId, $actor, 'rbac_tenant_mismatch', [
                'attempted_tenant' => $tenantId,
                'session_tenant'   => $sessionTenantId,
            ]);
            throw new RuntimeException('Tenant mismatch', 403);
        }

        $this->pdo = $pdo;
        $this->tenantId = $tenantId;
        $this->roleName = $roleName;
        $this->sessionTenantId = $sessionTenantId !== '' ? $sessionTenantId : $tenantId;
        $this->actor = $actor;
        $this->loadPermissions();
    }

    private function loadPermissions(): void {
        if ($this->roleName === 'school_owner' || $this->roleName === 'platform_superadmin') {
            $matrix = self::fullAccessMatrix();
            $caps = RbacGuard::defaultPermissionsForRole('school_owner');
            $this->permissions = array_merge(
                $matrix['pages'],
                $matrix['data_rules']['actions'],
                $caps,
                ['smart_migrate' => true]
            );
            return;
        }

        $matrix = self::defaultMatrixForLegacyRole($this->roleName);
        $caps = RbacGuard::defaultPermissionsForRole($this->roleName);
        $this->permissions = array_merge(
            $matrix['pages'] ?? [],
            $matrix['data_rules']['actions'] ?? [],
            $caps
        );

        if ($this->roleName === 'principal' || !empty($this->permissions['can_import_export_data'])) {
            $this->permissions['smart_migrate'] = true;
        }
    }

    /**
     * Assert an action or capability; logs 'rbac_denied' to audit_log and throws on failure.
     */
    public function assert(string $action, ?array $context = null): void {
        if (!$this->hasPermission($action)) {
            self::logAudit($this->pdo, $this->tenantId, $this->actor, 'rbac_denied', [
                'action'  => $action,
                'role'    => $this->roleName,
                'context' => $context,
            ]);
            throw new RuntimeException("Permission denied for action: $action", 403);
        }
    }

    public function hasPermission(string $action): bool {
        if ($this->roleName === 'school_owner' || $this->roleName === 'platform_superadmin') {
            return true;
        }
        return !empty($this->permissions[$action]);
    }

    public function getPermissions(): array {
        return $this->permissions;
    }

    /**
     * Record an immutable audit log entry in `audit_log`.
     */
    public static function logAudit(
        PDO $pdo,
        string $tenantId,
        string $actor,
        string $action,
        array $details
    ): void {
        try {
            Phase12Migrator::ensure($pdo);
            $stmt = $pdo->prepare("
                INSERT IGNORE INTO audit_log (id, tenant_id, actor, action, details, created_at)
                VALUES (:id, :tid, :actor, :act, :details, :now)
            ");
            $stmt->execute([
                ':id'      => self::uuidv4(),
                ':tid'     => $tenantId,
                ':actor'   => substr($actor !== '' ? $actor : 'system', 0, 128),
                ':act'     => substr($action, 0, 128),
                ':details' => json_encode($details, JSON_UNESCAPED_SLASHES),
                ':now'     => (int)round(microtime(true) * 1000),
            ]);
        } catch (Throwable $e) {
            error_log('Audit log failure: ' . $e->getMessage());
        }
    }

    /**
     * Full unrestricted matrix (School Owner / Superadmin).
     */
    public static function fullAccessMatrix(): array {
        return [
            'pages'      => array_fill_keys(array_keys(self::PAGES), true),
            'data_rules' => [
                'scope'   => 'all',
                'actions' => [
                    'can_create'             => true,
                    'can_edit'               => true,
                    'can_edit_locked_terms'  => true,
                    'can_delete'             => true,
                    'can_export_print'       => true,
                    'mask_financial_figures' => false,
                ],
            ],
        ];
    }

    /**
     * Sanitize and normalize a permissions_matrix_json structure.
     */
    public static function sanitizeMatrix(array $raw): array {
        $rawPages = is_array($raw['pages'] ?? null) ? $raw['pages'] : [];
        $pages = [];
        foreach (array_keys(self::PAGES) as $pk) {
            $pages[$pk] = !empty($rawPages[$pk]);
        }

        $rawRules = is_array($raw['data_rules'] ?? null) ? $raw['data_rules'] : [];
        $scope = (string)($rawRules['scope'] ?? 'all');
        if (!in_array($scope, self::SCOPES, true)) {
            $scope = 'all';
        }

        $rawActions = is_array($rawRules['actions'] ?? null) ? $rawRules['actions'] : [];
        $actions = [
            'can_create'             => !empty($rawActions['can_create']),
            'can_edit'               => !empty($rawActions['can_edit']),
            'can_edit_locked_terms'  => !empty($rawActions['can_edit_locked_terms']),
            'can_delete'             => !empty($rawActions['can_delete']),
            'can_export_print'       => !empty($rawActions['can_export_print']),
            'mask_financial_figures' => !empty($rawActions['mask_financial_figures']),
        ];

        return [
            'pages'      => $pages,
            'data_rules' => [
                'scope'   => $scope,
                'actions' => $actions,
            ],
        ];
    }

    /**
     * Default system role presets auto-seeded per school tenant.
     */
    public static function defaultRolePresets(): array {
        $allPages = array_fill_keys(array_keys(self::PAGES), true);
        $noPages = array_fill_keys(array_keys(self::PAGES), false);

        return [
            [
                'slug'        => 'principal',
                'name'        => 'Principal',
                'description' => 'Full academic, operational, and staff governance across all classes (excludes billing upgrades).',
                'matrix'      => [
                    'pages'      => array_merge($allPages, ['settings.billing' => false]),
                    'data_rules' => [
                        'scope'   => 'all',
                        'actions' => [
                            'can_create'             => true,
                            'can_edit'               => true,
                            'can_edit_locked_terms'  => true,
                            'can_delete'             => true,
                            'can_export_print'       => true,
                            'mask_financial_figures' => false,
                        ],
                    ],
                ],
            ],
            [
                'slug'        => 'vp_academics',
                'name'        => 'Vice Principal Academics',
                'description' => 'Oversees curriculum, gradebooks, report cards, and class structures school-wide; financial totals masked.',
                'matrix'      => [
                    'pages'      => array_merge($noPages, [
                        'academics.students'     => true,
                        'academics.gradebook'    => true,
                        'academics.attendance'   => true,
                        'academics.report_cards' => true,
                        'academics.classes'      => true,
                        'branding.studio'        => true,
                    ]),
                    'data_rules' => [
                        'scope'   => 'all',
                        'actions' => [
                            'can_create'             => true,
                            'can_edit'               => true,
                            'can_edit_locked_terms'  => true,
                            'can_delete'             => false,
                            'can_export_print'       => true,
                            'mask_financial_figures' => true,
                        ],
                    ],
                ],
            ],
            [
                'slug'        => 'senior_bursar',
                'name'        => 'Senior Bursar',
                'description' => 'Manages tuition structures, fee ledgers, online/offline receipts, and student directory lookup.',
                'matrix'      => [
                    'pages'      => array_merge($noPages, [
                        'academics.students' => true,
                        'bursary.overview'   => true,
                        'bursary.ledger'     => true,
                        'bursary.receipts'   => true,
                    ]),
                    'data_rules' => [
                        'scope'   => 'all',
                        'actions' => [
                            'can_create'             => true,
                            'can_edit'               => true,
                            'can_edit_locked_terms'  => false,
                            'can_delete'             => false,
                            'can_export_print'       => true,
                            'mask_financial_figures' => false,
                        ],
                    ],
                ],
            ],
            [
                'slug'        => 'exam_officer',
                'name'        => 'Exam Officer',
                'description' => 'Full school gradebook verification, locked term overrides, report cards, and broadsheets.',
                'matrix'      => [
                    'pages'      => array_merge($noPages, [
                        'academics.students'     => true,
                        'academics.gradebook'    => true,
                        'academics.report_cards' => true,
                        'academics.classes'      => true,
                    ]),
                    'data_rules' => [
                        'scope'   => 'all',
                        'actions' => [
                            'can_create'             => true,
                            'can_edit'               => true,
                            'can_edit_locked_terms'  => true,
                            'can_delete'             => false,
                            'can_export_print'       => true,
                            'mask_financial_figures' => true,
                        ],
                    ],
                ],
            ],
            [
                'slug'        => 'form_teacher',
                'name'        => 'Form Teacher',
                'description' => 'Scoped strictly to assigned class arms for attendance, student profiles, and class report cards.',
                'matrix'      => [
                    'pages'      => array_merge($noPages, [
                        'academics.students'     => true,
                        'academics.gradebook'    => true,
                        'academics.attendance'   => true,
                        'academics.report_cards' => true,
                    ]),
                    'data_rules' => [
                        'scope'   => 'assigned_classes_only',
                        'actions' => [
                            'can_create'             => true,
                            'can_edit'               => true,
                            'can_edit_locked_terms'  => false,
                            'can_delete'             => false,
                            'can_export_print'       => true,
                            'mask_financial_figures' => true,
                        ],
                    ],
                ],
            ],
            [
                'slug'        => 'subject_teacher',
                'name'        => 'Subject Teacher',
                'description' => 'Scoped strictly to assigned subjects and class arms in the Assessment Grid; finance masked.',
                'matrix'      => [
                    'pages'      => array_merge($noPages, [
                        'academics.gradebook'  => true,
                        'academics.attendance' => true,
                    ]),
                    'data_rules' => [
                        'scope'   => 'assigned_subjects_only',
                        'actions' => [
                            'can_create'             => true,
                            'can_edit'               => true,
                            'can_edit_locked_terms'  => false,
                            'can_delete'             => false,
                            'can_export_print'       => false,
                            'mask_financial_figures' => true,
                        ],
                    ],
                ],
            ],
            [
                'slug'        => 'admissions_clerk',
                'name'        => 'Admissions Clerk',
                'description' => 'Handles offline student admissions, directory updates, and receipt collection for own entries.',
                'matrix'      => [
                    'pages'      => array_merge($noPages, [
                        'academics.students' => true,
                        'bursary.receipts'   => true,
                    ]),
                    'data_rules' => [
                        'scope'   => 'self_created_only',
                        'actions' => [
                            'can_create'             => true,
                            'can_edit'               => true,
                            'can_edit_locked_terms'  => false,
                            'can_delete'             => false,
                            'can_export_print'       => true,
                            'mask_financial_figures' => true,
                        ],
                    ],
                ],
            ],
        ];
    }

    /**
     * Map legacy role enum ('school_owner', 'principal', 'bursar', 'teacher') to default matrix.
     */
    public static function defaultMatrixForLegacyRole(string $legacyRole): array {
        if ($legacyRole === 'school_owner' || $legacyRole === 'platform_superadmin') {
            return self::fullAccessMatrix();
        }
        $slugMap = [
            'principal' => 'principal',
            'bursar'    => 'senior_bursar',
            'teacher'   => 'form_teacher',
        ];
        $target = $slugMap[$legacyRole] ?? null;
        if ($target !== null) {
            foreach (self::defaultRolePresets() as $preset) {
                if ($preset['slug'] === $target) {
                    return $preset['matrix'];
                }
            }
        }
        return [
            'pages'      => array_fill_keys(array_keys(self::PAGES), false),
            'data_rules' => [
                'scope'   => 'self_created_only',
                'actions' => [
                    'can_create'             => false,
                    'can_edit'               => false,
                    'can_edit_locked_terms'  => false,
                    'can_delete'             => false,
                    'can_export_print'       => false,
                    'mask_financial_figures' => true,
                ],
            ],
        ];
    }

    /**
     * Auto-seed the 7 system default roles for a school tenant if none exist yet.
     */
    public static function ensureDefaultRolesForTenant(PDO $pdo, string $tenantId): array {
        Phase8Migrator::ensure($pdo);
        $stmt = $pdo->prepare("SELECT * FROM tenant_roles WHERE tenant_id = :tid AND is_deleted = 0 ORDER BY is_system_default DESC, name ASC");
        $stmt->execute([':tid' => $tenantId]);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

        if (empty($rows)) {
            $nowMs = (int)round(microtime(true) * 1000);
            $ins = $pdo->prepare("
                INSERT IGNORE INTO tenant_roles
                (id, tenant_id, name, slug, description, is_system_default, permissions_matrix_json, updated_at, is_deleted)
                VALUES (:id, :tid, :name, :slug, :desc, 1, :matrix, :now, 0)
            ");
            foreach (self::defaultRolePresets() as $preset) {
                $ins->execute([
                    ':id'     => self::uuidv4(),
                    ':tid'    => $tenantId,
                    ':name'   => $preset['name'],
                    ':slug'   => $preset['slug'],
                    ':desc'   => $preset['description'],
                    ':matrix' => json_encode($preset['matrix'], JSON_UNESCAPED_SLASHES),
                    ':now'    => $nowMs,
                ]);
            }
            $stmt->execute([':tid' => $tenantId]);
            $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
        }

        foreach ($rows as &$r) {
            $r['is_system_default'] = (int)$r['is_system_default'] === 1;
            $r['permissions_matrix'] = self::sanitizeMatrix(
                json_decode((string)($r['permissions_matrix_json'] ?? '{}'), true) ?: []
            );
        }
        unset($r);
        return $rows;
    }

    /**
     * Fetch staff_academic_scopes rows for a tenant grouped by user_id.
     */
    public static function fetchAcademicScopesByUser(PDO $pdo, string $tenantId): array {
        Phase8Migrator::ensure($pdo);
        $stmt = $pdo->prepare("
            SELECT id, user_id, class_arm_id, subject_id, scope_role
            FROM staff_academic_scopes
            WHERE tenant_id = :tid AND is_deleted = 0
        ");
        $stmt->execute([':tid' => $tenantId]);
        $grouped = [];
        foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
            $uid = (string)$row['user_id'];
            $grouped[$uid][] = $row;
        }
        return $grouped;
    }

    /**
     * Resolve a user's full effective two-tier permissions matrix + academic scopes.
     */
    public static function resolveEffectivePermissions(PDO $pdo, string $tenantId, array $userRow, ?array $rolesById = null, ?array $scopesByUser = null): array {
        $legacyRole = (string)($userRow['role'] ?? 'teacher');
        $roleId = !empty($userRow['role_id']) ? (string)$userRow['role_id'] : null;
        $customRoleName = null;

        if ($legacyRole === 'school_owner' || $legacyRole === 'platform_superadmin') {
            $matrix = self::fullAccessMatrix();
            $customRoleName = $legacyRole === 'school_owner' ? 'School Owner' : 'Platform Superadmin';
        } else {
            $roleRow = null;
            if ($roleId !== null) {
                if ($rolesById !== null) {
                    $roleRow = $rolesById[$roleId] ?? null;
                } else {
                    $rStmt = $pdo->prepare("SELECT * FROM tenant_roles WHERE id = :id AND tenant_id = :tid AND is_deleted = 0 LIMIT 1");
                    $rStmt->execute([':id' => $roleId, ':tid' => $tenantId]);
                    $roleRow = $rStmt->fetch(PDO::FETCH_ASSOC) ?: null;
                }
            }

            if ($roleRow) {
                $customRoleName = (string)$roleRow['name'];
                $matrix = isset($roleRow['permissions_matrix']) && is_array($roleRow['permissions_matrix'])
                    ? $roleRow['permissions_matrix']
                    : self::sanitizeMatrix(json_decode((string)($roleRow['permissions_matrix_json'] ?? '{}'), true) ?: []);
            } else {
                $matrix = self::defaultMatrixForLegacyRole($legacyRole);
            }
        }

        // Apply optional per-user overrides stored in users.permissions_json
        $rawOverrides = $userRow['permissions_json'] ?? null;
        $parsed = is_array($rawOverrides) ? $rawOverrides : (is_string($rawOverrides) ? (json_decode($rawOverrides, true) ?: []) : []);

        if ($legacyRole !== 'school_owner' && is_array($parsed['matrix_override'] ?? null)) {
            $ov = $parsed['matrix_override'];
            if (is_array($ov['pages'] ?? null)) {
                foreach ($ov['pages'] as $pk => $val) {
                    if (array_key_exists($pk, self::PAGES)) {
                        $matrix['pages'][$pk] = (bool)$val;
                    }
                }
            }
            if (is_array($ov['data_rules'] ?? null)) {
                if (!empty($ov['data_rules']['scope']) && in_array($ov['data_rules']['scope'], self::SCOPES, true)) {
                    $matrix['data_rules']['scope'] = $ov['data_rules']['scope'];
                }
                if (is_array($ov['data_rules']['actions'] ?? null)) {
                    foreach ($ov['data_rules']['actions'] as $ak => $val) {
                        if (array_key_exists($ak, self::ACTIONS)) {
                            $matrix['data_rules']['actions'][$ak] = (bool)$val;
                        }
                    }
                }
            }
        }

        // Resolve academic scopes from staff_academic_scopes (plus legacy arrays in permissions_json)
        $uid = (string)($userRow['id'] ?? '');
        $scopeRows = [];
        if ($uid !== '') {
            if ($scopesByUser !== null) {
                $scopeRows = $scopesByUser[$uid] ?? [];
            } else {
                try {
                    $sStmt = $pdo->prepare("SELECT id, class_arm_id, subject_id, scope_role FROM staff_academic_scopes WHERE tenant_id = :tid AND user_id = :uid AND is_deleted = 0");
                    $sStmt->execute([':tid' => $tenantId, ':uid' => $uid]);
                    $scopeRows = $sStmt->fetchAll(PDO::FETCH_ASSOC);
                } catch (Throwable) {
                    $scopeRows = [];
                }
            }
        }

        $classIds = is_array($parsed['assigned_class_arms'] ?? null) ? array_values(array_map('strval', $parsed['assigned_class_arms'])) : [];
        $subjectIds = is_array($parsed['assigned_subjects'] ?? null) ? array_values(array_map('strval', $parsed['assigned_subjects'])) : [];
        foreach ($scopeRows as $sr) {
            if (!empty($sr['class_arm_id'])) {
                $classIds[] = (string)$sr['class_arm_id'];
            }
            if (!empty($sr['subject_id'])) {
                $subjectIds[] = (string)$sr['subject_id'];
            }
        }

        return [
            'role_id'             => $roleId,
            'role_name'           => $customRoleName,
            'permissions_matrix'  => $matrix,
            'assigned_class_arms' => array_values(array_unique($classIds)),
            'assigned_subjects'   => array_values(array_unique($subjectIds)),
            'academic_scopes'     => $scopeRows,
        ];
    }

    /**
     * Detect if the incoming HTTP request carries a valid Read-Only Support Impersonation token.
     */
    public static function resolveSupportSession(PDO $pdo, string $tenantId): ?array {
        $rawToken = trim((string)($_SERVER['HTTP_X_LOBEY_SUPPORT_TOKEN'] ?? $_GET['support_token'] ?? ''));
        if ($rawToken === '') {
            return null;
        }
        try {
            Phase8Migrator::ensure($pdo);
            $hash = hash('sha256', $rawToken);
            $stmt = $pdo->prepare("
                SELECT * FROM platform_support_sessions
                WHERE token_hash = :hash AND tenant_id = :tid AND expires_at > NOW()
                LIMIT 1
            ");
            $stmt->execute([':hash' => $hash, ':tid' => $tenantId]);
            $session = $stmt->fetch(PDO::FETCH_ASSOC);
            return $session ?: null;
        } catch (Throwable) {
            return null;
        }
    }

    /**
     * Strictly reject POST, PUT, PATCH, DELETE, and /api/v1/sync requests if the is_impersonating
     * flag is present, returning HTTP 403 Support accounts have read-only access.
     */
    public static function assertNotImpersonatingWrite(?array $claims, string $method = 'GET', string $uri = '', bool $exitOnDenial = true): void {
        if (!$claims || empty($claims['is_impersonating'])) {
            return;
        }
        $controlMode = (string)($claims['control_mode'] ?? '');
        $isFullControl = $controlMode === 'full_control' || (!empty($claims['is_support_override']));
        $isReadOnly = !empty($claims['is_support_read_only']) || (!$isFullControl && ($controlMode === 'read_only' || $controlMode === ''));
        if (!$isReadOnly) {
            return;
        }

        $upperMethod = strtoupper($method);
        $isSync = str_starts_with($uri, '/api/v1/sync');
        $isMutationMethod = in_array($upperMethod, ['POST', 'PUT', 'PATCH', 'DELETE'], true);

        // Allowed: GET/HEAD (except /api/v1/sync) and authentication session cleanup
        if (!$isMutationMethod && !$isSync) {
            return;
        }
        if ($uri === '/api/v1/auth/logout' || $uri === '/api/v1/auth/heartbeat') {
            return;
        }

        if ($exitOnDenial) {
            if (!headers_sent()) {
                http_response_code(403);
                header('Content-Type: application/json; charset=UTF-8');
            }
            echo json_encode([
                'error' => 'Support accounts have read-only access',
                'code'  => 'SUPPORT_READ_ONLY',
            ], JSON_UNESCAPED_SLASHES);
            exit;
        }

        throw new RuntimeException('Support accounts have read-only access', 403);
    }

    /**
     * Block any write operation if the request is running inside a Read-Only Support Audit session.
     */
    public static function denyIfSupportReadOnly(PDO $pdo, string $tenantId, ?array $claims = null): void {
        if ($claims && !empty($claims['is_impersonating'])) {
            $controlMode = (string)($claims['control_mode'] ?? '');
            $isFullControl = $controlMode === 'full_control' || !empty($claims['is_support_override']);
            if ($isFullControl) {
                return;
            }
            self::assertNotImpersonatingWrite($claims, $_SERVER['REQUEST_METHOD'] ?? 'GET', $_SERVER['REQUEST_URI'] ?? '');
        }

        $support = self::resolveSupportSession($pdo, $tenantId);
        if ($support && (int)$support['read_only'] === 1) {
            self::logAudit($pdo, $tenantId, (string)($support['admin_email'] ?? 'support'), 'rbac_denied', [
                'reason' => 'Support accounts have read-only access',
            ]);
            http_response_code(403);
            header('Content-Type: application/json; charset=UTF-8');
            echo json_encode([
                'error' => 'Support accounts have read-only access',
                'code'  => 'SUPPORT_READ_ONLY',
            ], JSON_UNESCAPED_SLASHES);
            exit;
        }
    }

    /**
     * Validate a single incoming offline sync mutation against the acting user's
     * Two-Tier Permission Matrix & Academic Scopes before SyncProcessor commits it.
     */
    public static function validateSyncMutation(PDO $pdo, string $tenantId, ?array $actor, string $entity, array $payload, string $mutationId): array {
        if ($actor && !empty($actor['is_impersonating'])) {
            $controlMode = (string)($actor['control_mode'] ?? '');
            if ($controlMode === 'full_control' || !empty($actor['is_support_override'])) {
                return ['allowed' => true];
            }
            self::logSyncRejection($pdo, $tenantId, $actor['id'] ?? null, $mutationId, $entity, (string)($payload['id'] ?? ''), 'Support accounts have read-only access');
            self::logAudit($pdo, $tenantId, (string)($actor['email'] ?? $actor['id'] ?? 'support'), 'rbac_denied', [
                'reason'      => 'Support accounts have read-only access',
                'mutation_id' => $mutationId,
                'entity'      => $entity,
            ]);
            return ['allowed' => false, 'reason' => 'Support accounts have read-only access', 'code' => 'SUPPORT_READ_ONLY'];
        }

        $support = self::resolveSupportSession($pdo, $tenantId);
        if ($support && (int)$support['read_only'] === 1) {
            self::logSyncRejection($pdo, $tenantId, $actor['id'] ?? null, $mutationId, $entity, (string)($payload['id'] ?? ''), 'Support accounts have read-only access');
            self::logAudit($pdo, $tenantId, (string)($actor['email'] ?? $actor['id'] ?? 'support'), 'rbac_denied', [
                'reason'      => 'Support accounts have read-only access',
                'mutation_id' => $mutationId,
                'entity'      => $entity,
            ]);
            return ['allowed' => false, 'reason' => 'Support accounts have read-only access', 'code' => 'SUPPORT_READ_ONLY'];
        }

        // Active Superadmin Override: Full Administrative Privileges & All Permission Checks Bypassed
        if ($support && (int)$support['read_only'] === 0) {
            return ['allowed' => true];
        }

        if (in_array($entity, ['terminal_audit_logs', 'terminal_devices'], true)) {
            return ['allowed' => true];
        }

        if ($actor === null) {
            return ['allowed' => true];
        }

        if (!empty($actor['tenant_id']) && $actor['tenant_id'] !== $tenantId) {
            self::logAudit($pdo, $tenantId, (string)($actor['email'] ?? $actor['id'] ?? 'unknown'), 'rbac_tenant_mismatch', [
                'expected' => $tenantId,
                'provided' => $actor['tenant_id'],
            ]);
            return ['allowed' => false, 'reason' => 'Tenant mismatch'];
        }

        $legacyRole = (string)($actor['role'] ?? '');
        if ($legacyRole === 'school_owner' || $legacyRole === 'platform_superadmin') {
            return ['allowed' => true];
        }

        $effective = self::resolveEffectivePermissions($pdo, $tenantId, $actor);
        $matrix = $effective['permissions_matrix'];
        $pages = $matrix['pages'] ?? [];
        $scope = $matrix['data_rules']['scope'] ?? 'all';
        $actions = $matrix['data_rules']['actions'] ?? [];
        $assignedClasses = $effective['assigned_class_arms'] ?? [];
        $assignedSubjects = $effective['assigned_subjects'] ?? [];

        $pageMap = [
            'students'               => 'academics.students',
            'class_arms'             => 'academics.classes',
            'subjects'               => 'academics.classes',
            'assessments'            => 'academics.gradebook',
            'attendance_logs'        => 'academics.attendance',
            'report_card_remarks'    => 'academics.report_cards',
            'cbt_exams'              => 'academics.gradebook',
            'cbt_attempts'           => 'academics.gradebook',
            'fee_structures'             => 'bursary.ledger',
            'bursary_ledger_entries'     => 'bursary.receipts',
            'bursary_document_templates' => 'bursary.ledger',
        ];
        $reqPage = $pageMap[$entity] ?? null;
        if ($reqPage !== null && empty($pages[$reqPage])) {
            $reason = "Role lacks page access '{$reqPage}' for {$entity}.";
            self::logSyncRejection($pdo, $tenantId, (string)$actor['id'], $mutationId, $entity, (string)($payload['id'] ?? ''), $reason);
            self::logAudit($pdo, $tenantId, (string)($actor['email'] ?? $actor['id'] ?? 'terminal'), 'rbac_denied', [
                'reason'      => $reason,
                'mutation_id' => $mutationId,
                'entity'      => $entity,
            ]);
            return ['allowed' => false, 'reason' => $reason];
        }

        if (!empty($payload['is_deleted']) && empty($actions['can_delete'])) {
            $reason = "Role is not permitted to delete {$entity} records.";
            self::logSyncRejection($pdo, $tenantId, (string)$actor['id'], $mutationId, $entity, (string)($payload['id'] ?? ''), $reason);
            self::logAudit($pdo, $tenantId, (string)($actor['email'] ?? $actor['id'] ?? 'terminal'), 'rbac_denied', [
                'reason'      => $reason,
                'mutation_id' => $mutationId,
                'entity'      => $entity,
            ]);
            return ['allowed' => false, 'reason' => $reason];
        }

        if (empty($payload['is_deleted']) && empty($actions['can_create']) && empty($actions['can_edit'])) {
            $reason = "Role is view-only and cannot modify {$entity} records.";
            self::logSyncRejection($pdo, $tenantId, (string)$actor['id'], $mutationId, $entity, (string)($payload['id'] ?? ''), $reason);
            self::logAudit($pdo, $tenantId, (string)($actor['email'] ?? $actor['id'] ?? 'terminal'), 'rbac_denied', [
                'reason'      => $reason,
                'mutation_id' => $mutationId,
                'entity'      => $entity,
            ]);
            return ['allowed' => false, 'reason' => $reason];
        }

        $payloadClassId = (string)($payload['class_arm_id'] ?? '');
        $payloadSubjectId = (string)($payload['subject_id'] ?? '');

        if ($scope === 'assigned_classes_only' && $payloadClassId !== '' && !empty($assignedClasses)) {
            if (!in_array($payloadClassId, $assignedClasses, true)) {
                $reason = "Mutation rejected: class_arm_id '{$payloadClassId}' is outside staff member's assigned classes.";
                self::logSyncRejection($pdo, $tenantId, (string)$actor['id'], $mutationId, $entity, (string)($payload['id'] ?? ''), $reason);
                self::logAudit($pdo, $tenantId, (string)($actor['email'] ?? $actor['id'] ?? 'terminal'), 'rbac_denied', [
                    'reason'      => $reason,
                    'mutation_id' => $mutationId,
                    'entity'      => $entity,
                ]);
                return ['allowed' => false, 'reason' => $reason];
            }
        }

        if ($scope === 'assigned_subjects_only') {
            if ($payloadClassId !== '' && !empty($assignedClasses) && !in_array($payloadClassId, $assignedClasses, true)) {
                $reason = "Mutation rejected: class_arm_id '{$payloadClassId}' is outside staff member's assigned scope.";
                self::logSyncRejection($pdo, $tenantId, (string)$actor['id'], $mutationId, $entity, (string)($payload['id'] ?? ''), $reason);
                self::logAudit($pdo, $tenantId, (string)($actor['email'] ?? $actor['id'] ?? 'terminal'), 'rbac_denied', [
                    'reason'      => $reason,
                    'mutation_id' => $mutationId,
                    'entity'      => $entity,
                ]);
                return ['allowed' => false, 'reason' => $reason];
            }
            if ($payloadSubjectId !== '' && !empty($assignedSubjects) && !in_array($payloadSubjectId, $assignedSubjects, true)) {
                $reason = "Mutation rejected: subject_id '{$payloadSubjectId}' is outside staff member's assigned subjects.";
                self::logSyncRejection($pdo, $tenantId, (string)$actor['id'], $mutationId, $entity, (string)($payload['id'] ?? ''), $reason);
                self::logAudit($pdo, $tenantId, (string)($actor['email'] ?? $actor['id'] ?? 'terminal'), 'rbac_denied', [
                    'reason'      => $reason,
                    'mutation_id' => $mutationId,
                    'entity'      => $entity,
                ]);
                return ['allowed' => false, 'reason' => $reason];
            }
        }

        return ['allowed' => true];
    }

    private static function logSyncRejection(PDO $pdo, string $tenantId, ?string $userId, string $mutationId, string $entity, string $entityId, string $reason): void {
        try {
            Phase8Migrator::ensure($pdo);
            $stmt = $pdo->prepare("
                INSERT INTO sync_audit_rejections (id, tenant_id, user_id, mutation_id, entity_table, entity_id, reason)
                VALUES (:id, :tid, :uid, :mid, :tbl, :eid, :reason)
            ");
            $stmt->execute([
                ':id'     => self::uuidv4(),
                ':tid'    => $tenantId,
                ':uid'    => $userId,
                ':mid'    => $mutationId,
                ':tbl'    => $entity,
                ':eid'    => $entityId !== '' ? $entityId : null,
                ':reason' => substr($reason, 0, 250),
            ]);
        } catch (Throwable) {
            // Never fail sync batch handling on audit insert error
        }
    }

    public static function uuidv4(): string {
        $data = random_bytes(16);
        $data[6] = chr((ord($data[6]) & 0x0f) | 0x40);
        $data[8] = chr((ord($data[8]) & 0x3f) | 0x80);
        return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($data), 4));
    }
}
