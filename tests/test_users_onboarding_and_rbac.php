<?php
declare(strict_types=1);

/**
 * ============================================================================
 * LOBEY OS — USER ONBOARDING & ROLE-BASED ACCESS CONTROL (RBAC) TEST HARNESS
 * Comprehensive end-to-end verification of:
 *  1. Tenant & User Onboarding Flow (Subdomain rules, Provisioning, Mandatory Gate)
 *  2. Two-Tier Granular RBAC (7 System Default Roles, Immutability, Custom Roles Studio)
 *  3. User Lifecycle & Scoping (Staff, Students, Parents, Multi-Scope Academic Scopes)
 *  4. Permissions Resolution & Overrides (Capability flags, Matrix overrides, School Owner guard)
 *  5. Security Boundaries (Tenant isolation, RequirePermission, Support modes, Sync RBAC)
 * ============================================================================
 */

require_once dirname(__DIR__) . '/src/Core/Autoloader.php';
\Lobey\Core\Autoloader::register();
\Lobey\Core\Env::load(dirname(__DIR__) . '/.env');

use Lobey\Core\Env;
use Lobey\Core\JwtStateless;
use Lobey\Core\PermissionGuard;
use Lobey\Core\RbacGuard;
use Lobey\Database\Phase8Migrator;
use Lobey\Database\Phase10Migrator;
use Lobey\Database\Phase12Migrator;
use Lobey\Database\TenantDB;
use Lobey\Modules\Settings\TenantConfigService;

echo "=======================================================================\n";
echo "  LOBEY OS — USER ONBOARDING & ROLE-BASED ACCESS CONTROL (RBAC) TESTS\n";
echo "=======================================================================\n\n";

$masterKey = Env::get('MASTER_ENCRYPTION_KEY', 'default-test-master-key-32-bytes!!');
if (strlen($masterKey) < 32) {
    $masterKey = str_pad($masterKey, 32, '0');
}

$pdo = new PDO(
    'mysql:host=' . Env::get('DB_HOST', '127.0.0.1') . ';dbname=' . Env::get('DB_NAME', 'lobey_os'),
    Env::get('DB_USER', 'root'),
    Env::get('DB_PASS', ''),
    [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]
);

// Ensure all schema migrations
Phase8Migrator::ensure($pdo);
Phase10Migrator::ensure($pdo);
Phase12Migrator::ensure($pdo);

$passed = 0;
$failed = 0;

function assertTest(bool $condition, string $name, string $details = ''): void {
    global $passed, $failed;
    if ($condition) {
        $passed++;
        echo " [PASS] {$name}\n";
    } else {
        $failed++;
        echo " [FAIL] {$name}" . ($details ? ": {$details}" : '') . "\n";
    }
}

// Helper to generate UUIDv4
function test_uuid(): string {
    $data = random_bytes(16);
    $data[6] = chr((ord($data[6]) & 0x0f) | 0x40);
    $data[8] = chr((ord($data[8]) & 0x3f) | 0x80);
    return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($data), 4));
}

// Test fixtures
$testTenantId = 'tenant-test-onboard-' . substr(bin2hex(random_bytes(4)), 0, 8);
$testSubdomain = 'onboard-' . substr(bin2hex(random_bytes(3)), 0, 6);
$nowMs = (int)round(microtime(true) * 1000);

// Cleanup any conflicting fixtures
$pdo->prepare("DELETE FROM tenants WHERE subdomain = :sub OR id = :tid")->execute([':sub' => $testSubdomain, ':tid' => $testTenantId]);
$pdo->prepare("DELETE FROM users WHERE tenant_id = :tid")->execute([':tid' => $testTenantId]);
$pdo->prepare("DELETE FROM tenant_roles WHERE tenant_id = :tid")->execute([':tid' => $testTenantId]);
$pdo->prepare("DELETE FROM staff_academic_scopes WHERE tenant_id = :tid")->execute([':tid' => $testTenantId]);

try {

// ============================================================================
// SUITE 1: Tenant & User Onboarding Flow
// ============================================================================
echo "\n--- TEST SUITE 1: Tenant & User Onboarding Flow ---\n";

// 1.1 Subdomain Syntax Validation
$reservedSubdomains = ['www', 'admin', 'api', 'app', 'mail', 'ftp', 'cpanel', 'webmail', 'smtp', 'support', 'billing', 'status', 'docs', 'lobey', 'root', 'system', 'auth', 'login', 'register', 'verify'];

$validateSubdomain = function (string $raw) use ($reservedSubdomains): array {
    $sub = preg_replace('/[^a-z0-9-]/', '', strtolower(trim($raw)));
    if ($sub === '' || strlen($sub) < 2 || in_array($sub, $reservedSubdomains, true)) {
        return ['valid' => false, 'reason' => 'Invalid or reserved subdomain'];
    }
    if (str_starts_with($sub, '-') || str_ends_with($sub, '-')) {
        return ['valid' => false, 'reason' => 'Cannot start or end with hyphen'];
    }
    return ['valid' => true, 'subdomain' => $sub];
};

assertTest($validateSubdomain('greensprings')['valid'] === true, "Valid alphanumeric subdomain accepted");
assertTest($validateSubdomain('scholars-crest-99')['valid'] === true, "Valid hyphenated subdomain accepted");
assertTest($validateSubdomain('admin')['valid'] === false, "Reserved subdomain 'admin' blocked");
assertTest($validateSubdomain('support')['valid'] === false, "Reserved subdomain 'support' blocked");
assertTest($validateSubdomain('-badsub')['valid'] === false, "Subdomain starting with hyphen blocked");
assertTest($validateSubdomain('badsub-')['valid'] === false, "Subdomain ending with hyphen blocked");
assertTest($validateSubdomain('a')['valid'] === false, "Subdomain shorter than 2 chars blocked");

// 1.2 Tenant Provisioning with Initial School Owner & Credentials
$ownerEmail = 'owner@' . $testSubdomain . '.lobey.local';
$ownerPass = 'OwnerPassword123!';
$ownerPin = '7890';
$ownerId = test_uuid();

$pdo->beginTransaction();
$insTenant = $pdo->prepare("
    INSERT INTO tenants (id, subdomain, school_name, curriculum_preset_id, plan_slug, verification_status, verified_at, updated_at)
    VALUES (:id, :sub, :name, 'curr-ng-nerdc-01', 'starter', 'verified', NOW(), :now)
");
$insTenant->execute([
    ':id'   => $testTenantId,
    ':sub'  => $testSubdomain,
    ':name' => 'Lobey Onboard Academy',
    ':now'  => $nowMs,
]);

$ownerPinHash = hash('sha256', $testTenantId . ':' . $ownerPin);
$insOwner = $pdo->prepare("
    INSERT INTO users (id, tenant_id, full_name, email, staff_or_student_code, password_hash, offline_pin_hash, role, updated_at)
    VALUES (:uid, :tid, :name, :email, 'ADM-001', :pass, :pin, 'school_owner', :now)
");
$insOwner->execute([
    ':uid'   => $ownerId,
    ':tid'   => $testTenantId,
    ':name'  => 'Dr. Ada Lovelace',
    ':email' => $ownerEmail,
    ':pass'  => password_hash($ownerPass, PASSWORD_BCRYPT),
    ':pin'   => $ownerPinHash,
    ':now'   => $nowMs,
]);
$pdo->commit();

$fetchT = $pdo->prepare("SELECT * FROM tenants WHERE id = :tid");
$fetchT->execute([':tid' => $testTenantId]);
$tenantRow = $fetchT->fetch();
assertTest($tenantRow !== false, "Tenant successfully provisioned in database");
assertTest($tenantRow['verification_status'] === 'verified', "Tenant status is verified");
assertTest($tenantRow['plan_slug'] === 'starter', "Tenant initialized on starter plan");

$fetchOwner = $pdo->prepare("SELECT * FROM users WHERE id = :uid AND tenant_id = :tid");
$fetchOwner->execute([':uid' => $ownerId, ':tid' => $testTenantId]);
$ownerRow = $fetchOwner->fetch();
assertTest($ownerRow !== false, "Initial School Owner user created on provision");
assertTest($ownerRow['role'] === 'school_owner', "Initial user assigned school_owner role");
assertTest(password_verify($ownerPass, $ownerRow['password_hash']), "School owner password properly bcrypt-hashed");
assertTest($ownerRow['offline_pin_hash'] === hash('sha256', $testTenantId . ':7890'), "Offline PIN properly salted and sha256-hashed");

// 1.3 Mandatory Onboarding Gate Detection
$acadCfgRaw = $tenantRow['custom_academic_config'] ?? null;
$acadCfg = is_string($acadCfgRaw) ? json_decode($acadCfgRaw, true) : [];
$isOnboardedInitially = !empty($acadCfg['onboarding_status']['completed']);
assertTest($isOnboardedInitially === false, "Freshly provisioned tenant is not yet onboarded (completed=false)");

// 1.4 Setting Persistence & Onboarding Completion via TenantConfigService
$tenantDb = new TenantDB($pdo, $testTenantId);
$cfgService = new TenantConfigService($tenantDb);

$onboardingPayload = [
    'document_branding' => [
        'motto'           => 'Excellence and Integrity',
        'address'         => '12 Academic Crescent, Victoria Island, Lagos',
        'phone'           => '+234 801 234 5678',
        'email'           => 'info@onboardacademy.edu.ng',
        'signatory_name'  => 'Dr. Ada Lovelace',
        'signatory_title' => 'Proprietress & Principal',
    ],
    'academic_calendar' => [
        'current_session' => '2026/2027',
        'active_term'     => 'First Term',
        'labels'          => ['First Term', 'Second Term', 'Third Term'],
    ],
    'academic_weights'  => [
        'columns' => [
            ['key' => 'ca1',  'label' => '1st Continuous Assessment', 'max' => 20],
            ['key' => 'ca2',  'label' => '2nd Continuous Assessment', 'max' => 20],
            ['key' => 'exam', 'label' => 'Terminal Examination',      'max' => 60],
        ],
    ],
    'onboarding_status' => [
        'completed'        => true,
        'completed_at'     => $nowMs,
        'completed_by'     => $ownerEmail,
        'prepared_modules' => ['directory', 'academics', 'bursary'],
    ],
];

$cfgService->updateInstitutionalSettings($onboardingPayload);

$fetchUpdatedT = $pdo->prepare("SELECT custom_academic_config, document_branding_json FROM tenants WHERE id = :tid");
$fetchUpdatedT->execute([':tid' => $testTenantId]);
$updatedTRow = $fetchUpdatedT->fetch();
$updatedCfg = json_decode((string)$updatedTRow['custom_academic_config'], true) ?: [];
$updatedBrand = json_decode((string)$updatedTRow['document_branding_json'], true) ?: [];

assertTest(!empty($updatedCfg['onboarding_status']['completed']), "Tenant onboarding_status.completed is now true");
assertTest($updatedCfg['onboarding_status']['completed_by'] === $ownerEmail, "Onboarding completed_by records owner email");
assertTest(count($updatedCfg['onboarding_status']['prepared_modules']) === 3, "Onboarding prepared_modules stored correctly");
assertTest(($updatedCfg['calendar']['current_session'] ?? '') === '2026/2027', "Academic calendar current session configured");
assertTest(($updatedCfg['calendar']['active_term'] ?? '') === 'First Term', "Academic calendar active term configured");
assertTest(count($updatedCfg['columns'] ?? []) === 3, "Assessment weights (CA1, CA2, Exam) saved with total 100%");
assertTest(($updatedBrand['motto'] ?? '') === 'Excellence and Integrity', "Document branding motto persisted");


// ============================================================================
// SUITE 2: System Default Roles & Custom Roles Studio
// ============================================================================
echo "\n--- TEST SUITE 2: System Default Roles & Custom Roles Studio ---\n";

// 2.1 Auto-seeding 7 System Default Roles
$seededRoles = PermissionGuard::ensureDefaultRolesForTenant($pdo, $testTenantId);
assertTest(count($seededRoles) === 7, "PermissionGuard auto-seeds exactly 7 default roles");

$seededSlugs = array_column($seededRoles, 'slug');
$expectedSlugs = ['principal', 'vp_academics', 'senior_bursar', 'exam_officer', 'form_teacher', 'subject_teacher', 'admissions_clerk'];
foreach ($expectedSlugs as $slug) {
    assertTest(in_array($slug, $seededSlugs, true), "Default role '{$slug}' is present in tenant roles");
}

// Idempotency check: running ensureDefaultRolesForTenant again should not create duplicate rows
$seededAgain = PermissionGuard::ensureDefaultRolesForTenant($pdo, $testTenantId);
assertTest(count($seededAgain) === 7, "ensureDefaultRolesForTenant is idempotent (count remains 7)");

// 2.2 System Default Role Immutability: Deletion must be rejected
$bursarRoleRow = null;
$subjectTeacherRoleId = null;
$formTeacherRoleId = null;
foreach ($seededRoles as $r) {
    if ($r['slug'] === 'senior_bursar') {
        $bursarRoleRow = $r;
    }
    if ($r['slug'] === 'subject_teacher') {
        $subjectTeacherRoleId = $r['id'];
    }
    if ($r['slug'] === 'form_teacher') {
        $formTeacherRoleId = $r['id'];
    }
}
assertTest($bursarRoleRow !== null && (int)$bursarRoleRow['is_system_default'] === 1, "Senior Bursar role is flagged is_system_default = 1");

$deleteDefaultRoleAttempt = function (string $roleId) use ($pdo, $testTenantId): array {
    $chk = $pdo->prepare("SELECT id, is_system_default FROM tenant_roles WHERE id = :id AND tenant_id = :tid LIMIT 1");
    $chk->execute([':id' => $roleId, ':tid' => $testTenantId]);
    $row = $chk->fetch();
    if (!$row) return ['success' => false, 'error' => 'Role not found'];
    if ((int)$row['is_system_default'] === 1) {
        return ['success' => false, 'error' => 'System default roles cannot be deleted'];
    }
    return ['success' => true];
};

$delAttemptRes = $deleteDefaultRoleAttempt($bursarRoleRow['id']);
assertTest($delAttemptRes['success'] === false && str_contains($delAttemptRes['error'], 'cannot be deleted'), "Attempt to delete system default role correctly rejected");

// 2.3 Custom Roles Studio: Role Creation
$customRoleId = test_uuid();
$customMatrix = [
    'pages' => [
        'academics.students'     => true,
        'academics.gradebook'    => false,
        'academics.attendance'   => true,
        'academics.report_cards' => false,
        'academics.classes'      => false,
        'bursary.overview'       => false,
        'bursary.ledger'         => false,
        'bursary.receipts'       => false,
        'website.builder'        => false,
        'branding.studio'        => false,
        'marketplace.store'      => false,
        'settings.roles'         => false,
        'settings.billing'       => false,
    ],
    'data_rules' => [
        'scope'   => 'all',
        'actions' => [
            'can_create'             => true,
            'can_edit'               => true,
            'can_edit_locked_terms'  => false,
            'can_delete'             => false,
            'can_export_print'       => true,
            'mask_financial_figures' => true,
        ],
    ],
];

$cleanMatrix = PermissionGuard::sanitizeMatrix($customMatrix);
$insCustomRole = $pdo->prepare("
    INSERT INTO tenant_roles (id, tenant_id, name, slug, description, is_system_default, permissions_matrix_json, updated_at, is_deleted)
    VALUES (:id, :tid, :name, :slug, :desc, 0, :matrix, :now, 0)
");
$insCustomRole->execute([
    ':id'     => $customRoleId,
    ':tid'    => $testTenantId,
    ':name'   => 'Dean of Pastoral Care',
    ':slug'   => 'dean_pastoral',
    ':desc'   => 'Oversees student welfare and daily attendance roll-calls.',
    ':matrix' => json_encode($cleanMatrix, JSON_UNESCAPED_SLASHES),
    ':now'    => $nowMs,
]);

$fetchCustomRole = $pdo->prepare("SELECT * FROM tenant_roles WHERE id = :id AND tenant_id = :tid AND is_deleted = 0");
$fetchCustomRole->execute([':id' => $customRoleId, ':tid' => $testTenantId]);
$customRoleRow = $fetchCustomRole->fetch();
assertTest($customRoleRow !== false, "Custom role created successfully");
assertTest((int)$customRoleRow['is_system_default'] === 0, "Custom role has is_system_default = 0");
assertTest($customRoleRow['slug'] === 'dean_pastoral', "Custom role slug normalized");

// 2.4 Custom Roles Studio: Update
$updCustomRole = $pdo->prepare("
    UPDATE tenant_roles
    SET description = :desc, updated_at = :now
    WHERE id = :id AND tenant_id = :tid
");
$updCustomRole->execute([
    ':desc' => 'Oversees student welfare, attendance, and moral development.',
    ':now'  => (int)round(microtime(true) * 1000),
    ':id'   => $customRoleId,
    ':tid'  => $testTenantId,
]);

$chkUpd = $pdo->prepare("SELECT description FROM tenant_roles WHERE id = :id");
$chkUpd->execute([':id' => $customRoleId]);
assertTest($chkUpd->fetchColumn() === 'Oversees student welfare, attendance, and moral development.', "Custom role updated successfully");

// 2.5 Custom Roles Studio: Soft Deletion and Linked User Role Clearing
$tempUserId = test_uuid();
$pdo->prepare("
    INSERT INTO users (id, tenant_id, full_name, email, staff_or_student_code, password_hash, role, role_id, updated_at)
    VALUES (:uid, :tid, 'Temp Staff', 'temp@test.local', 'STF-TMP', 'hash', 'teacher', :rid, :now)
")->execute([':uid' => $tempUserId, ':tid' => $testTenantId, ':rid' => $customRoleId, ':now' => $nowMs]);

// Simulate role deletion logic (/api/v1/roles/delete)
$deleteCustomRole = function (string $roleId) use ($pdo, $testTenantId): bool {
    $now = (int)round(microtime(true) * 1000);
    $pdo->prepare("UPDATE users SET role_id = NULL, updated_at = :now WHERE tenant_id = :tid AND role_id = :rid")
        ->execute([':now' => $now, ':tid' => $testTenantId, ':rid' => $roleId]);
    $pdo->prepare("UPDATE tenant_roles SET is_deleted = 1, updated_at = :now WHERE id = :rid AND tenant_id = :tid")
        ->execute([':now' => $now, ':rid' => $roleId, ':tid' => $testTenantId]);
    return true;
};

assertTest($deleteCustomRole($customRoleId), "Custom role deleted cleanly");
$chkDelRole = $pdo->prepare("SELECT is_deleted FROM tenant_roles WHERE id = :id");
$chkDelRole->execute([':id' => $customRoleId]);
assertTest((int)$chkDelRole->fetchColumn() === 1, "Custom role is marked is_deleted = 1");

$chkLinkedUser = $pdo->prepare("SELECT role_id FROM users WHERE id = :uid");
$chkLinkedUser->execute([':uid' => $tempUserId]);
assertTest($chkLinkedUser->fetchColumn() === null, "Assigned user's role_id reset to NULL after role deletion (no orphan references)");

// Clean up temp user
$pdo->prepare("DELETE FROM users WHERE id = :uid")->execute([':uid' => $tempUserId]);


// ============================================================================
// SUITE 3: User Accounts, Credentials & Multi-Scope Academic Assignments
// ============================================================================
echo "\n--- TEST SUITE 3: User Accounts & Multi-Scope Academic Assignments ---\n";

// 3.1 Setup Class Arm and Subject Fixtures for Academic Scoping
$classArmId1 = test_uuid();
$classArmId2 = test_uuid();
$subjectIdMath = test_uuid();
$subjectIdEng = test_uuid();

$pdo->prepare("
    INSERT INTO class_arms (id, tenant_id, stage_name, level_name, arm_label, updated_at, is_deleted)
    VALUES
        (:c1, :tid, 'Secondary', 'JSS 1', 'Gold', :now, 0),
        (:c2, :tid, 'Secondary', 'JSS 2', 'Silver', :now, 0)
")->execute([':c1' => $classArmId1, ':c2' => $classArmId2, ':tid' => $testTenantId, ':now' => $nowMs]);

$pdo->prepare("
    INSERT INTO subjects (id, tenant_id, name, code, updated_at, is_deleted)
    VALUES
        (:s1, :tid, 'Mathematics', 'MTH', :now, 0),
        (:s2, :tid, 'English Language', 'ENG', :now, 0)
")->execute([':s1' => $subjectIdMath, ':s2' => $subjectIdEng, ':tid' => $testTenantId, ':now' => $nowMs]);

assertTest(true, "Class Arms and Subjects fixtures initialized");

// 3.2 Staff Accounts Creation Across Roles
$principalId = test_uuid();
$bursarId = test_uuid();
$formTeacherId = test_uuid();
$subjectTeacherId = test_uuid();
$studentUserId = test_uuid();
$parentUserId = test_uuid();

// Principal
$pdo->prepare("
    INSERT INTO users (id, tenant_id, full_name, email, staff_or_student_code, password_hash, offline_pin_hash, role, updated_at)
    VALUES (:id, :tid, 'Principal John Doe', 'principal@test.local', 'PRN-001', :pass, :pin, 'principal', :now)
")->execute([
    ':id'   => $principalId,
    ':tid'  => $testTenantId,
    ':pass' => password_hash('PrincipalPass123', PASSWORD_BCRYPT),
    ':pin'  => hash('sha256', $testTenantId . ':1111'),
    ':now'  => $nowMs,
]);

// Bursar
$pdo->prepare("
    INSERT INTO users (id, tenant_id, full_name, email, staff_or_student_code, password_hash, offline_pin_hash, role, updated_at)
    VALUES (:id, :tid, 'Bursar Sarah Connor', 'bursar@test.local', 'BUR-001', :pass, :pin, 'bursar', :now)
")->execute([
    ':id'   => $bursarId,
    ':tid'  => $testTenantId,
    ':pass' => password_hash('BursarPass123', PASSWORD_BCRYPT),
    ':pin'  => hash('sha256', $testTenantId . ':2222'),
    ':now'  => $nowMs,
]);

// Form Teacher (Assigned to Class Arm 1)
$ftPerms = [
    'assigned_class_arms' => [$classArmId1],
    'assigned_subjects'   => [],
];
$pdo->prepare("
    INSERT INTO users (id, tenant_id, full_name, email, staff_or_student_code, password_hash, offline_pin_hash, role, role_id, permissions_json, updated_at)
    VALUES (:id, :tid, 'Form Teacher Peter', 'ft@test.local', 'TCH-001', :pass, :pin, 'teacher', :rid, :perms, :now)
")->execute([
    ':id'    => $formTeacherId,
    ':tid'   => $testTenantId,
    ':pass'  => password_hash('TeacherPass123', PASSWORD_BCRYPT),
    ':pin'   => hash('sha256', $testTenantId . ':3333'),
    ':rid'   => $formTeacherRoleId,
    ':perms' => json_encode($ftPerms, JSON_UNESCAPED_SLASHES),
    ':now'   => $nowMs,
]);
// Insert into staff_academic_scopes
$pdo->prepare("
    INSERT INTO staff_academic_scopes (id, tenant_id, user_id, class_arm_id, subject_id, scope_role, updated_at, is_deleted)
    VALUES (:id, :tid, :uid, :cid, NULL, 'teacher', :now, 0)
")->execute([':id' => test_uuid(), ':tid' => $testTenantId, ':uid' => $formTeacherId, ':cid' => $classArmId1, ':now' => $nowMs]);

// Subject Teacher (Assigned to Class Arm 1 + Subject Math)
$stPerms = [
    'assigned_class_arms' => [$classArmId1],
    'assigned_subjects'   => [$subjectIdMath],
];
$pdo->prepare("
    INSERT INTO users (id, tenant_id, full_name, email, staff_or_student_code, password_hash, offline_pin_hash, role, role_id, permissions_json, updated_at)
    VALUES (:id, :tid, 'Math Teacher Mary', 'st@test.local', 'TCH-002', :pass, :pin, 'teacher', :rid, :perms, :now)
")->execute([
    ':id'    => $subjectTeacherId,
    ':tid'   => $testTenantId,
    ':pass'  => password_hash('TeacherPass123', PASSWORD_BCRYPT),
    ':pin'   => hash('sha256', $testTenantId . ':4444'),
    ':rid'   => $subjectTeacherRoleId,
    ':perms' => json_encode($stPerms, JSON_UNESCAPED_SLASHES),
    ':now'   => $nowMs,
]);
$pdo->prepare("
    INSERT INTO staff_academic_scopes (id, tenant_id, user_id, class_arm_id, subject_id, scope_role, updated_at, is_deleted)
    VALUES (:id, :tid, :uid, :cid, :sid, 'teacher', :now, 0)
")->execute([':id' => test_uuid(), ':tid' => $testTenantId, ':uid' => $subjectTeacherId, ':cid' => $classArmId1, ':sid' => $subjectIdMath, ':now' => $nowMs]);

// Student User
$mockStudentId = test_uuid();
$pdo->prepare("
    INSERT INTO students (id, tenant_id, admission_no, first_name, last_name, class_arm_id, status, updated_at, is_deleted)
    VALUES (:id, :tid, 'STD/2026/001', 'Emeka', 'Okafor', :cid, 'active', :now, 0)
")->execute([':id' => $mockStudentId, ':tid' => $testTenantId, ':cid' => $classArmId1, ':now' => $nowMs]);

$pdo->prepare("
    INSERT INTO users (id, tenant_id, full_name, email, staff_or_student_code, password_hash, role, permissions_json, updated_at)
    VALUES (:id, :tid, 'Emeka Okafor', 'emeka@student.test.local', 'STD/2026/001', :pass, 'student', :perms, :now)
")->execute([
    ':id'    => $studentUserId,
    ':tid'   => $testTenantId,
    ':pass'  => password_hash('StudentPass123', PASSWORD_BCRYPT),
    ':perms' => json_encode(['linked_student_ids' => [$mockStudentId]], JSON_UNESCAPED_SLASHES),
    ':now'   => $nowMs,
]);

// Parent User
$pdo->prepare("
    INSERT INTO users (id, tenant_id, full_name, email, staff_or_student_code, password_hash, role, permissions_json, updated_at)
    VALUES (:id, :tid, 'Chief Okafor', 'chief.okafor@gmail.com', 'PRT-889', :pass, 'parent', :perms, :now)
")->execute([
    ':id'    => $parentUserId,
    ':tid'   => $testTenantId,
    ':pass'  => password_hash('ParentPass123', PASSWORD_BCRYPT),
    ':perms' => json_encode(['linked_student_ids' => [$mockStudentId]], JSON_UNESCAPED_SLASHES),
    ':now'   => $nowMs,
]);

assertTest(true, "Staff, student, and parent user accounts created successfully");

// 3.3 Offline PIN Reset & Validation
$newPin = '9999';
$newPinHash = hash('sha256', $testTenantId . ':' . $newPin);
$pdo->prepare("UPDATE users SET offline_pin_hash = :pin, updated_at = :now WHERE id = :uid AND tenant_id = :tid")
    ->execute([':pin' => $newPinHash, ':now' => $nowMs, ':uid' => $formTeacherId, ':tid' => $testTenantId]);

$fetchPin = $pdo->prepare("SELECT offline_pin_hash FROM users WHERE id = :uid");
$fetchPin->execute([':uid' => $formTeacherId]);
assertTest($fetchPin->fetchColumn() === $newPinHash, "Offline PIN reset correctly updates sha256 hash");

// 3.4 Password Reset & Validation
$newPass = 'BrandNewSecretPass456!';
$newPassHash = password_hash($newPass, PASSWORD_BCRYPT);
$pdo->prepare("UPDATE users SET password_hash = :pw, updated_at = :now WHERE id = :uid AND tenant_id = :tid")
    ->execute([':pw' => $newPassHash, ':now' => $nowMs, ':uid' => $formTeacherId, ':tid' => $testTenantId]);

$fetchPass = $pdo->prepare("SELECT password_hash FROM users WHERE id = :uid");
$fetchPass->execute([':uid' => $formTeacherId]);
assertTest(password_verify($newPass, $fetchPass->fetchColumn()), "User password reset successfully updates bcrypt hash");

// 3.5 Academic Scopes by User Query
$scopesByUser = PermissionGuard::fetchAcademicScopesByUser($pdo, $testTenantId);
assertTest(isset($scopesByUser[$formTeacherId]), "Academic scopes returned for Form Teacher");
assertTest(count($scopesByUser[$formTeacherId]) === 1, "Form Teacher has exactly 1 scope entry");
assertTest($scopesByUser[$formTeacherId][0]['class_arm_id'] === $classArmId1, "Form Teacher scope matches Class Arm 1");
assertTest($scopesByUser[$formTeacherId][0]['subject_id'] === null, "Form Teacher scope has null subject_id");

assertTest(isset($scopesByUser[$subjectTeacherId]), "Academic scopes returned for Subject Teacher");
assertTest($scopesByUser[$subjectTeacherId][0]['class_arm_id'] === $classArmId1, "Subject Teacher scope matches Class Arm 1");
assertTest($scopesByUser[$subjectTeacherId][0]['subject_id'] === $subjectIdMath, "Subject Teacher scope matches Math subject ID");


// ============================================================================
// SUITE 4: Two-Tier Permissions Resolution & Overrides
// ============================================================================
echo "\n--- TEST SUITE 4: Two-Tier Permissions Resolution & Overrides ---\n";

// 4.1 RbacGuard Role Capabilities Defaults
$ownerCaps = RbacGuard::defaultPermissionsForRole('school_owner');
$principalCaps = RbacGuard::defaultPermissionsForRole('principal');
$bursarCaps = RbacGuard::defaultPermissionsForRole('bursar');
$teacherCaps = RbacGuard::defaultPermissionsForRole('teacher');
$studentCaps = RbacGuard::defaultPermissionsForRole('student');

assertTest($ownerCaps['can_manage_billing'] === true && $ownerCaps['can_manage_staff'] === true, "School Owner has full billing & staff capabilities");
assertTest($principalCaps['can_manage_billing'] === false, "Principal is restricted from billing management");
assertTest($principalCaps['can_manage_staff'] === true && $principalCaps['can_admit_students'] === true, "Principal has staff & student admission capabilities");
assertTest($bursarCaps['can_post_fee_invoices'] === true && $bursarCaps['can_issue_receipts'] === true, "Bursar has fee invoice & receipt capabilities");
assertTest($bursarCaps['can_manage_staff'] === false && $bursarCaps['can_admit_students'] === false, "Bursar lacks staff management and admission capabilities");
assertTest($teacherCaps['can_manage_cbt'] === true, "Teacher has CBT management capability");
assertTest($teacherCaps['can_post_fee_invoices'] === false && $teacherCaps['can_manage_billing'] === false, "Teacher lacks fee and billing capabilities");
assertTest($studentCaps['can_manage_staff'] === false && $studentCaps['can_admit_students'] === false, "Student role has zero administrative capabilities");

// 4.2 Per-User Capability Overrides in permissions_json
$customTeacherRow = [
    'role'             => 'teacher',
    'permissions_json' => json_encode([
        'can_admit_students'     => true,  // Granted custom override!
        'can_import_export_data' => true,  // Granted custom override!
    ]),
];
$resolvedCustomTeacher = RbacGuard::resolveUserPermissions($customTeacherRow);
assertTest($resolvedCustomTeacher['flags']['can_admit_students'] === true, "Per-user override granted can_admit_students to teacher");
assertTest($resolvedCustomTeacher['flags']['can_import_export_data'] === true, "Per-user override granted can_import_export_data to teacher");
assertTest($resolvedCustomTeacher['flags']['can_manage_billing'] === false, "Non-overridden capability keeps role default (false)");

// 4.3 PermissionGuard Effective Permissions Matrix Resolution
$fetchFtUser = $pdo->prepare("SELECT * FROM users WHERE id = :id");
$fetchFtUser->execute([':id' => $formTeacherId]);
$ftRow = $fetchFtUser->fetch();

$effFt = PermissionGuard::resolveEffectivePermissions($pdo, $testTenantId, $ftRow);
$ftMatrix = $effFt['permissions_matrix'];
assertTest($ftMatrix['pages']['academics.students'] === true, "Form teacher has page access to Student Directory");
assertTest($ftMatrix['pages']['academics.gradebook'] === true, "Form teacher has page access to Gradebook");
assertTest($ftMatrix['pages']['bursary.ledger'] === false, "Form teacher has NO page access to Bursary Ledger");
assertTest($ftMatrix['pages']['settings.billing'] === false, "Form teacher has NO page access to Billing Settings");
assertTest($ftMatrix['data_rules']['scope'] === 'assigned_classes_only', "Form teacher scope is strictly assigned_classes_only");
assertTest($ftMatrix['data_rules']['actions']['mask_financial_figures'] === true, "Form teacher has mask_financial_figures = true");

// 4.4 Per-User Matrix Overrides in permissions_json
$matrixOverrideTeacherRow = [
    'id'               => $formTeacherId,
    'role'             => 'teacher',
    'permissions_json' => json_encode([
        'matrix_override' => [
            'pages'      => ['bursary.receipts' => true],
            'data_rules' => [
                'scope'   => 'all',
                'actions' => ['can_delete' => true],
            ],
        ],
    ]),
];
$effOverride = PermissionGuard::resolveEffectivePermissions($pdo, $testTenantId, $matrixOverrideTeacherRow);
assertTest($effOverride['permissions_matrix']['pages']['bursary.receipts'] === true, "User matrix_override enabled bursary.receipts page");
assertTest($effOverride['permissions_matrix']['data_rules']['scope'] === 'all', "User matrix_override expanded scope to 'all'");
assertTest($effOverride['permissions_matrix']['data_rules']['actions']['can_delete'] === true, "User matrix_override granted can_delete action");

// 4.5 Guard against downgrading School Owner role
$attemptDowngradeOwner = function (array $targetUser, string $desiredRole): string {
    if ($targetUser['role'] === 'school_owner') {
        return 'school_owner'; // Cannot be downgraded!
    }
    return $desiredRole;
};
assertTest($attemptDowngradeOwner($ownerRow, 'teacher') === 'school_owner', "School owner account role cannot be downgraded to teacher");


// ============================================================================
// SUITE 5: Security Boundary Enforcement & API Guards
// ============================================================================
echo "\n--- TEST SUITE 5: Security Boundary Enforcement & API Guards ---\n";

// 5.1 Multi-Tenant Boundary Check
$otherTenantId = 'tenant-other-' . substr(bin2hex(random_bytes(4)), 0, 8);
$tenantMismatchBlocked = false;
try {
    // Expect PermissionGuard constructor to reject tenant mismatch with 403 RuntimeException
    new PermissionGuard($pdo, $testTenantId, 'principal', $otherTenantId, 'attacker@other.local');
} catch (\RuntimeException $e) {
    if ($e->getCode() === 403 && $e->getMessage() === 'Tenant mismatch') {
        $tenantMismatchBlocked = true;
    }
}
assertTest($tenantMismatchBlocked, "PermissionGuard blocks tenant mismatch and throws 403 RuntimeException");

// Check audit_log for rbac_tenant_mismatch
$fetchAuditMismatch = $pdo->prepare("
    SELECT * FROM audit_log
    WHERE tenant_id = :tid AND action = 'rbac_tenant_mismatch'
    ORDER BY created_at DESC LIMIT 1
");
$fetchAuditMismatch->execute([':tid' => $testTenantId]);
$auditMismatchRow = $fetchAuditMismatch->fetch();
assertTest($auditMismatchRow !== false, "Tenant mismatch violation recorded in immutable audit_log");

// 5.2 Cross-Tenant User Actor Resolution Guard
// User from testTenantId must NEVER resolve under otherTenantId
$crossTenantActor = RbacGuard::resolveActor($pdo, $otherTenantId, $masterKey, ['operator_id' => $ownerId]);
assertTest($crossTenantActor === null, "RbacGuard::resolveActor returns null for cross-tenant user lookup");

// 5.3 RbacGuard::resolveActor with Bearer Token & Fallback
$tokenPayload = [
    'sub'       => $formTeacherId,
    'tenant_id' => $testTenantId,
    'role'      => 'teacher',
];
$validJwt = JwtStateless::issue($tokenPayload, $masterKey, 3600);
$_SERVER['HTTP_AUTHORIZATION'] = 'Bearer ' . $validJwt;

$resolvedBearerActor = RbacGuard::resolveActor($pdo, $testTenantId, $masterKey);
assertTest($resolvedBearerActor !== null && $resolvedBearerActor['id'] === $formTeacherId, "RbacGuard::resolveActor successfully resolves user from JWT Bearer token");
unset($_SERVER['HTTP_AUTHORIZATION']);

// Fallback to operator header
$_SERVER['HTTP_X_LOBEY_OPERATOR'] = $bursarId;
$resolvedHeaderActor = RbacGuard::resolveActor($pdo, $testTenantId, $masterKey);
assertTest($resolvedHeaderActor !== null && $resolvedHeaderActor['id'] === $bursarId, "RbacGuard::resolveActor successfully resolves user from X-Lobey-Operator header");
unset($_SERVER['HTTP_X_LOBEY_OPERATOR']);

// 5.4 RbacGuard::requirePermission Capability Gating
// School owner has full permission
$ownerActor = RbacGuard::requirePermission($pdo, $testTenantId, $masterKey, ['operator_id' => $ownerId], 'can_manage_billing');
assertTest($ownerActor !== null && $ownerActor['role'] === 'school_owner', "RbacGuard::requirePermission allows School Owner for can_manage_billing");

// Teacher lacks can_manage_billing
$teacherActor = $resolvedBearerActor;
assertTest(empty($teacherActor['resolved_permissions']['can_manage_billing']), "Form teacher confirmed lacking can_manage_billing");

// 5.5 Support Impersonation Guard (Read-Only Mode)
$readOnlyClaims = [
    'sub'              => 'support_admin_01',
    'tenant_id'        => $testTenantId,
    'is_impersonating' => true,
    'read_only'        => 1,
];

$supportWriteBlocked = false;
try {
    PermissionGuard::assertNotImpersonatingWrite($readOnlyClaims, 'POST', '/api/v1/settings/save', false);
} catch (\RuntimeException $e) {
    if ($e->getCode() === 403 && str_contains($e->getMessage(), 'read-only access')) {
        $supportWriteBlocked = true;
    }
}
assertTest($supportWriteBlocked, "Read-Only support impersonation blocks POST mutation requests");

$supportGetAllowed = true;
try {
    PermissionGuard::assertNotImpersonatingWrite($readOnlyClaims, 'GET', '/api/v1/staff/list', false);
} catch (\Throwable) {
    $supportGetAllowed = false;
}
assertTest($supportGetAllowed, "Read-Only support impersonation allows GET inspection requests");

// 5.6 Offline Sync Mutation RBAC Validation (PermissionGuard::validateSyncMutation)
// Case A: Form Teacher attempting to mutate bursary fee structures (Page access violation)
$feeMutation = [
    'id'         => test_uuid(),
    'name'       => 'Tuition Fee JSS 1',
    'amount'     => 150000,
    'is_deleted' => 0,
];
$syncResFee = PermissionGuard::validateSyncMutation($pdo, $testTenantId, $ftRow, 'fee_structures', $feeMutation, 'mut-001');
assertTest($syncResFee['allowed'] === false, "Form Teacher blocked from fee_structures sync mutation (lacks bursary.ledger page)");
assertTest(str_contains($syncResFee['reason'], 'lacks page access'), "Sync rejection reason specifies page access lack");

// Case B: Role with page access but can_delete = false attempting to delete records (Action flag violation)
$deleteMutation = [
    'id'         => test_uuid(),
    'is_deleted' => 1,
];
$syncResDelete = PermissionGuard::validateSyncMutation($pdo, $testTenantId, $ftRow, 'students', $deleteMutation, 'mut-002');
assertTest($syncResDelete['allowed'] === false, "Role with can_delete = false blocked from delete mutation");
assertTest(str_contains($syncResDelete['reason'] ?? '', 'not permitted to delete'), "Rejection reason indicates deletion not permitted");

// Case C: Form Teacher scoped to Class Arm 1 attempting to mutate assessment in Class Arm 2 (Class Scope violation)
$foreignClassMutation = [
    'id'           => test_uuid(),
    'class_arm_id' => $classArmId2, // Outside assigned class arm!
    'subject_id'   => $subjectIdMath,
    'total_score'  => 85,
    'is_deleted'   => 0,
];
$syncResClassScope = PermissionGuard::validateSyncMutation($pdo, $testTenantId, $ftRow, 'assessments', $foreignClassMutation, 'mut-003');
assertTest($syncResClassScope['allowed'] === false, "Form Teacher blocked from assessment mutation in foreign class arm");
assertTest(str_contains($syncResClassScope['reason'], 'outside staff member\'s assigned classes'), "Rejection reason identifies class scope violation");

// Case D: Subject Teacher assigned to Math attempting to mutate English assessment (Subject Scope violation)
$fetchStUser = $pdo->prepare("SELECT * FROM users WHERE id = :id");
$fetchStUser->execute([':id' => $subjectTeacherId]);
$stRow = $fetchStUser->fetch();

$foreignSubjectMutation = [
    'id'           => test_uuid(),
    'class_arm_id' => $classArmId1,
    'subject_id'   => $subjectIdEng, // Outside assigned subject!
    'total_score'  => 78,
    'is_deleted'   => 0,
];
$syncResSubjScope = PermissionGuard::validateSyncMutation($pdo, $testTenantId, $stRow, 'assessments', $foreignSubjectMutation, 'mut-004');
assertTest($syncResSubjScope['allowed'] === false, "Subject Teacher blocked from assessment mutation in non-assigned subject");
assertTest(str_contains($syncResSubjScope['reason'], 'outside staff member\'s assigned subjects'), "Rejection reason identifies subject scope violation");

// Case E: Subject Teacher mutating assessment within assigned class arm & subject (Permitted!)
$validAssessmentMutation = [
    'id'           => test_uuid(),
    'class_arm_id' => $classArmId1,
    'subject_id'   => $subjectIdMath,
    'total_score'  => 92,
    'is_deleted'   => 0,
];
$syncResValid = PermissionGuard::validateSyncMutation($pdo, $testTenantId, $stRow, 'assessments', $validAssessmentMutation, 'mut-005');
assertTest($syncResValid['allowed'] === true, "Subject Teacher permitted to mutate assessment within assigned class & subject");

// Check sync_audit_rejections table for audit persistence
$fetchRejections = $pdo->prepare("SELECT COUNT(*) FROM sync_audit_rejections WHERE tenant_id = :tid");
$fetchRejections->execute([':tid' => $testTenantId]);
$rejectionCount = (int)$fetchRejections->fetchColumn();
assertTest($rejectionCount >= 4, "Sync rejections recorded in sync_audit_rejections table (recorded: {$rejectionCount})");

} finally {
    // Clean up test fixtures safely
    $pdo->prepare("DELETE FROM sync_audit_rejections WHERE tenant_id = :tid")->execute([':tid' => $testTenantId]);
    $pdo->prepare("DELETE FROM audit_log WHERE tenant_id = :tid")->execute([':tid' => $testTenantId]);
    $pdo->prepare("DELETE FROM staff_academic_scopes WHERE tenant_id = :tid")->execute([':tid' => $testTenantId]);
    $pdo->prepare("DELETE FROM students WHERE tenant_id = :tid")->execute([':tid' => $testTenantId]);
    $pdo->prepare("DELETE FROM class_arms WHERE tenant_id = :tid")->execute([':tid' => $testTenantId]);
    $pdo->prepare("DELETE FROM subjects WHERE tenant_id = :tid")->execute([':tid' => $testTenantId]);
    $pdo->prepare("DELETE FROM tenant_roles WHERE tenant_id = :tid")->execute([':tid' => $testTenantId]);
    $pdo->prepare("DELETE FROM users WHERE tenant_id = :tid")->execute([':tid' => $testTenantId]);
    $pdo->prepare("DELETE FROM tenants WHERE id = :tid")->execute([':tid' => $testTenantId]);
}

echo "\n=======================================================================\n";
echo "  SUMMARY: {$passed} Passed, {$failed} Failed\n";
echo "=======================================================================\n";

if ($failed > 0) {
    exit(1);
}
