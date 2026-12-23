<?php
declare(strict_types=1);

namespace Lobey\Core;

use PDO;
use Throwable;

/**
 * Granular Role-Based Access Control (RBAC) & Reusable PHP API Guard.
 * Merges role defaults with per-user capability overrides in users.permissions_json.
 */
class RbacGuard {
    public const CAPABILITIES = [
        'can_admit_students'        => 'Admit & Edit Students',
        'can_edit_locked_grades'    => 'Edit Locked Grades & Assessments',
        'can_post_fee_invoices'     => 'Post Fee Structures & Term Bills',
        'can_issue_receipts'        => 'Record Payments & Issue Receipts',
        'can_configure_marketplace' => 'Install Apps & Configure Secrets',
        'can_manage_billing'        => 'Manage Plan, Branding & Website',
        'can_manage_staff'          => 'Manage Staff Accounts, PINs & RBAC',
        'can_manage_cbt'            => 'Create & Publish CBT Exams',
        'can_import_export_data'    => 'Bulk CSV Import & Data Exports',
    ];

    public static function defaultPermissionsForRole(string $role): array {
        $allTrue = array_fill_keys(array_keys(self::CAPABILITIES), true);
        $allFalse = array_fill_keys(array_keys(self::CAPABILITIES), false);

        return match ($role) {
            'school_owner', 'platform_superadmin' => $allTrue,
            'principal' => array_merge($allTrue, [
                'can_manage_billing' => false,
            ]),
            'bursar' => array_merge($allFalse, [
                'can_post_fee_invoices'  => true,
                'can_issue_receipts'     => true,
                'can_import_export_data' => true,
            ]),
            'teacher' => array_merge($allFalse, [
                'can_manage_cbt' => true,
            ]),
            default => $allFalse, // student, parent
        };
    }

    public static function resolveUserPermissions(array $userRow): array {
        $role = (string)($userRow['role'] ?? 'teacher');
        $defaults = self::defaultPermissionsForRole($role);
        $raw = $userRow['permissions_json'] ?? null;
        $parsed = is_array($raw) ? $raw : (is_string($raw) ? (json_decode($raw, true) ?: []) : []);

        $flags = $defaults;
        foreach (array_keys(self::CAPABILITIES) as $cap) {
            if (array_key_exists($cap, $parsed)) {
                $flags[$cap] = (bool)$parsed[$cap];
            }
        }

        $rawProfile = is_array($parsed['profile'] ?? null) ? $parsed['profile'] : [];
        $profile = [
            'avatar_data_url' => is_string($rawProfile['avatar_data_url'] ?? null) ? $rawProfile['avatar_data_url'] : '',
            'job_title'       => (string)($rawProfile['job_title'] ?? ''),
            'phone'           => (string)($rawProfile['phone'] ?? ''),
            'department'      => (string)($rawProfile['department'] ?? ''),
            'bio'             => (string)($rawProfile['bio'] ?? ''),
            'preferences'     => is_array($rawProfile['preferences'] ?? null) ? $rawProfile['preferences'] : [],
        ];

        return [
            'flags'               => $flags,
            'assigned_class_arms' => is_array($parsed['assigned_class_arms'] ?? null) ? array_values($parsed['assigned_class_arms']) : [],
            'assigned_subjects'   => is_array($parsed['assigned_subjects'] ?? null) ? array_values($parsed['assigned_subjects']) : [],
            'linked_student_ids'  => is_array($parsed['linked_student_ids'] ?? null) ? array_values($parsed['linked_student_ids']) : [],
            'profile'             => $profile,
        ];
    }

    /**
     * Resolve the calling user for a tenant request (JWT Bearer first, then optional X-Lobey-Operator / body operator_id).
     */
    public static function resolveActor(PDO $pdo, string $tenantId, string $masterKey, array $body = []): ?array {
        // Support Impersonation Session (Read-Only Audit or Superadmin Override)
        $support = PermissionGuard::resolveSupportSession($pdo, $tenantId);
        if ($support) {
            $isOverride = (int)($support['read_only'] ?? 1) === 0;
            return [
                'id'                   => 'support_' . $support['admin_id'],
                'tenant_id'            => $tenantId,
                'email'                => $support['admin_email'],
                'full_name'            => ($isOverride ? 'Superadmin (' : 'Support Audit (') . $support['admin_email'] . ')',
                'role'                 => 'school_owner',
                'role_name'            => $isOverride ? 'Superadmin (Full Control Override)' : 'Support Audit (Read-Only)',
                'is_support_read_only' => !$isOverride,
                'is_support_override'  => $isOverride,
                'is_active'            => 1,
                'is_deleted'           => 0,
            ];
        }

        $token = JwtStateless::extractBearerToken();
        if ($token) {
            try {
                $claims = JwtStateless::verify($token, $masterKey);
                if (
                    !empty($claims['is_impersonating']) &&
                    ($claims['tenant_id'] ?? '') === $tenantId &&
                    ($claims['role'] ?? '') === 'support_auditor'
                ) {
                    $isReadOnly = !empty($claims['is_support_read_only']) || ($claims['control_mode'] ?? 'read_only') === 'read_only';
                    return [
                        'id'                   => 'support_' . ($claims['sub'] ?? 'superadmin'),
                        'tenant_id'            => $tenantId,
                        'email'                => (string)($claims['email'] ?? 'superadmin@lobey.app'),
                        'full_name'            => (string)($claims['full_name'] ?? 'Superadmin'),
                        'role'                 => 'school_owner',
                        'role_name'            => $isReadOnly ? 'Support Audit (Read-Only)' : 'Superadmin (Full Control)',
                        'is_support_read_only' => $isReadOnly,
                        'is_support_override'  => !$isReadOnly,
                        'is_impersonating'     => true,
                        'control_mode'         => $isReadOnly ? 'read_only' : 'full_control',
                        'is_active'            => 1,
                        'is_deleted'           => 0,
                    ];
                }
            } catch (Throwable) {}
        }

        $userId = null;
        $token = JwtStateless::extractBearerToken();
        if ($token) {
            try {
                $claims = JwtStateless::verify($token, $masterKey);
                if (!empty($claims['sub']) && ($claims['tenant_id'] ?? '') === $tenantId) {
                    $userId = (string)$claims['sub'];
                }
            } catch (Throwable) {
                // Fall back to shared terminal operator header if present
            }
        }

        if ($userId === null) {
            $headerOp = trim((string)($_SERVER['HTTP_X_LOBEY_OPERATOR'] ?? ''));
            if ($headerOp !== '') {
                $userId = $headerOp;
            } elseif (!empty($body['operator_id']) && is_string($body['operator_id'])) {
                $userId = trim($body['operator_id']);
            }
        }

        if ($userId === null) {
            $sid = trim((string)($_SERVER['HTTP_X_LOBEY_SESSION'] ?? ($body['session_id'] ?? '')));
            if ($sid !== '') {
                try {
                    $sStmt = $pdo->prepare("
                        SELECT user_id FROM terminal_sessions
                        WHERE session_id = :sid AND tenant_id = :tid AND is_revoked = 0
                        LIMIT 1
                    ");
                    $sStmt->execute([':sid' => $sid, ':tid' => $tenantId]);
                    $sessionUid = $sStmt->fetchColumn();
                    if ($sessionUid) {
                        $userId = (string)$sessionUid;
                    }
                } catch (Throwable) {
                    // Table might not exist in some environments
                }
            }
        }

        if ($userId === null || $userId === '' || $userId === 'terminal') {
            return null;
        }

        $stmt = $pdo->prepare("
            SELECT id, tenant_id, full_name, email, staff_or_student_code, role, role_id, permissions_json, is_active
            FROM users
            WHERE id = :uid AND tenant_id = :tid AND is_active = 1 AND is_deleted = 0
            LIMIT 1
        ");
        $stmt->execute([':uid' => $userId, ':tid' => $tenantId]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$row) {
            return null;
        }

        $resolved = self::resolveUserPermissions($row);
        $row['resolved_permissions'] = $resolved['flags'];
        $row['assigned_class_arms'] = $resolved['assigned_class_arms'];
        $row['assigned_subjects'] = $resolved['assigned_subjects'];
        $row['linked_student_ids'] = $resolved['linked_student_ids'];
        $row['profile'] = $resolved['profile'];
        return $row;
    }

    /**
     * Reusable PHP middleware guard before executing /api/v1/* mutations.
     * - When an authenticated actor is present, strictly enforces $capability (HTTP 403 on denial).
     * - When $requireAuthenticated is true, also blocks unauthenticated calls (HTTP 401).
     */
    public static function requirePermission(
        PDO $pdo,
        string $tenantId,
        string $masterKey,
        array $body,
        string $capability,
        bool $requireAuthenticated = true
    ): ?array {
        $actor = self::resolveActor($pdo, $tenantId, $masterKey, $body);
        if ($actor === null) {
            if ($requireAuthenticated) {
                http_response_code(401);
                header('Content-Type: application/json');
                echo json_encode([
                    'error' => 'Authentication required for this action.',
                    'code'  => 'AUTH_REQUIRED',
                ], JSON_UNESCAPED_SLASHES);
                exit;
            }
            return null;
        }

        if (!empty($actor['is_support_read_only'])) {
            http_response_code(403);
            header('Content-Type: application/json');
            echo json_encode([
                'error' => 'Support read-only audit sessions cannot perform mutations.',
                'code'  => 'SUPPORT_READ_ONLY',
            ], JSON_UNESCAPED_SLASHES);
            exit;
        }

        if ($actor['role'] === 'school_owner' || $actor['role'] === 'platform_superadmin') {
            return $actor;
        }

        if (empty($actor['resolved_permissions'][$capability])) {
            PermissionGuard::logAudit($pdo, $tenantId, (string)($actor['email'] ?? $actor['id'] ?? 'unknown'), 'rbac_denied', [
                'capability' => $capability,
                'role'       => $actor['role'] ?? null,
                'actor_id'   => $actor['id'] ?? null,
            ]);
            http_response_code(403);
            header('Content-Type: application/json');
            $label = self::CAPABILITIES[$capability] ?? $capability;
            echo json_encode([
                'error'      => "Permission denied: your account lacks the '{$label}' capability.",
                'code'       => 'RBAC_FORBIDDEN',
                'capability' => $capability,
            ], JSON_UNESCAPED_SLASHES);
            exit;
        }

        return $actor;
    }
}
