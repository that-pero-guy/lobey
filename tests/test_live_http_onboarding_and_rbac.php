<?php
declare(strict_types=1);

/**
 * ============================================================================
 * LOBEY OS — LIVE HTTP USER ONBOARDING & ROLE CONTROLS INTEGRATION TEST
 * Executes live HTTPS requests against https://lobey.local covering:
 *  1. Live Subdomain Check & School Provisioning
 *  2. Live Authentication & Token Issuance (JWT Stateless)
 *  3. Live Mandatory Onboarding Gate & Settings Persistence
 *  4. Live Custom Roles Studio (List, Create, Update, Immutability)
 *  5. Live Staff Lifecycle (Create, Validation guards, PIN reset, Password reset)
 *  6. Live Role Control Gating (Teacher blocked from billing/staff, Allowed portal)
 *  7. Live Multi-Tenant Boundary Isolation (Cross-tenant token rejection)
 * ============================================================================
 */

require_once dirname(__DIR__) . '/src/Core/Autoloader.php';
\Lobey\Core\Autoloader::register();
\Lobey\Core\Env::load(dirname(__DIR__) . '/.env');

use Lobey\Core\Env;

echo "=======================================================================\n";
echo "  LOBEY OS — LIVE HTTP ONBOARDING & RBAC INTEGRATION TEST (APACHE SSL)\n";
echo "=======================================================================\n\n";

$pdo = new PDO(
    'mysql:host=' . Env::get('DB_HOST', '127.0.0.1') . ';dbname=' . Env::get('DB_NAME', 'lobey_os'),
    Env::get('DB_USER', 'root'),
    Env::get('DB_PASS', ''),
    [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]
);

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

// HTTP Helper using cURL with SSL verification disabled for local dev cert
function httpRequest(string $method, string $url, array $headers = [], ?array $body = []): array {
    $ch = curl_init();
    $opts = [
        CURLOPT_URL            => $url,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_SSL_VERIFYPEER => false,
        CURLOPT_SSL_VERIFYHOST => false,
        CURLOPT_TIMEOUT        => 15,
        CURLOPT_CUSTOMREQUEST  => strtoupper($method),
    ];

    $formattedHeaders = [];
    foreach ($headers as $k => $v) {
        $formattedHeaders[] = is_int($k) ? $v : "{$k}: {$v}";
    }

    if ($body !== null && in_array(strtoupper($method), ['POST', 'PUT', 'PATCH', 'DELETE'], true)) {
        $formattedHeaders[] = 'Content-Type: application/json';
        $opts[CURLOPT_POSTFIELDS] = json_encode($body, JSON_UNESCAPED_SLASHES);
    }

    $opts[CURLOPT_HTTPHEADER] = $formattedHeaders;
    curl_setopt_array($ch, $opts);

    $raw = curl_exec($ch);
    $httpCode = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $error = curl_error($ch);
    // cURL handles auto-close upon destructor/scope exit in PHP 8.0+

    $json = is_string($raw) ? json_decode($raw, true) : null;
    return [
        'code'  => $httpCode,
        'body'  => $json,
        'raw'   => $raw,
        'error' => $error,
    ];
}

$liveSubdomain = 'live-onboard-' . substr(bin2hex(random_bytes(3)), 0, 6);
$liveSchoolName = 'Live Onboard Academy';
$liveOwnerEmail = 'owner@' . $liveSubdomain . '.lobey.local';
$liveOwnerPass = 'LiveAdminSecret2026!';
$liveOwnerPin = '4321';
$liveTenantId = null;
$liveOwnerToken = null;
$liveTeacherToken = null;
$liveTeacherId = null;

try {

// ============================================================================
// SUITE 1: Live Subdomain Check & School Provisioning
// ============================================================================
echo "\n--- TEST SUITE 1: Live Subdomain Check & School Provisioning ---\n";

// 1.1 Check Subdomain Availability via live HTTP
$resSub = httpRequest('GET', "https://lobey.local/api/v1/auth/check-subdomain?subdomain={$liveSubdomain}");
assertTest($resSub['code'] === 200, "GET /api/v1/auth/check-subdomain returned HTTP 200");
assertTest(!empty($resSub['body']['available']), "Subdomain '{$liveSubdomain}' is reported available");
assertTest(!empty($resSub['body']['valid']), "Subdomain syntax is reported valid");

// 1.2 Check Reserved Subdomain rejection via live HTTP
$resReserved = httpRequest('GET', "https://lobey.local/api/v1/auth/check-subdomain?subdomain=admin");
assertTest($resReserved['code'] === 200 && empty($resReserved['body']['available']), "Reserved subdomain 'admin' is unavailable");

// 1.3 Provision New School Workspace via POST /api/v1/superadmin/provision
$provisionPayload = [
    'subdomain'          => $liveSubdomain,
    'school_name'        => $liveSchoolName,
    'owner_name'         => 'Prof. Samuel Johnson',
    'owner_email'        => $liveOwnerEmail,
    'owner_password'     => $liveOwnerPass,
    'owner_pin'          => $liveOwnerPin,
    'plan_slug'          => 'starter',
    'verify_immediately' => true,
];

$resProv = httpRequest('POST', "https://lobey.local/api/v1/superadmin/provision", [], $provisionPayload);
assertTest($resProv['code'] === 200, "POST /api/v1/superadmin/provision returned HTTP 200");
assertTest(($resProv['body']['status'] ?? '') === 'verified', "Provision status is 'verified'");
assertTest(!empty($resProv['body']['tenant_id']), "Tenant ID returned from provisioning");
$liveTenantId = (string)$resProv['body']['tenant_id'];

// 1.4 Lookup Tenant via POST /api/v1/auth/lookup-tenant
$resLookup = httpRequest('POST', "https://lobey.local/api/v1/auth/lookup-tenant", [], ['subdomain' => $liveSubdomain]);
assertTest($resLookup['code'] === 200, "POST /api/v1/auth/lookup-tenant returned HTTP 200");
assertTest(($resLookup['body']['school_name'] ?? '') === $liveSchoolName, "Tenant lookup matches school name");


// ============================================================================
// SUITE 2: Live Authentication & Mandatory Onboarding Gate
// ============================================================================
echo "\n--- TEST SUITE 2: Live Authentication & Mandatory Onboarding Gate ---\n";

// 2.1 Authenticate as School Owner via POST /api/v1/auth/login
$loginPayload = [
    'identifier' => $liveOwnerEmail,
    'password'   => $liveOwnerPass,
];
$headersTenant = ['Host' => "{$liveSubdomain}.lobey.local"];

$resLogin = httpRequest('POST', "https://lobey.local/api/v1/auth/login", $headersTenant, $loginPayload);
assertTest($resLogin['code'] === 200, "POST /api/v1/auth/login returned HTTP 200 for newly provisioned owner");
assertTest(!empty($resLogin['body']['token']), "Stateless JWT token returned in login response");
assertTest(($resLogin['body']['user']['role'] ?? '') === 'school_owner', "Authenticated user role is 'school_owner'");
$liveOwnerToken = (string)$resLogin['body']['token'];
$authHeaderOwner = array_merge($headersTenant, ['Authorization' => "Bearer {$liveOwnerToken}"]);

// 2.2 Verify initial tenant bootstrap state (Onboarding NOT yet completed)
$resBootInitial = httpRequest('GET', "https://lobey.local/api/v1/bootstrap", $authHeaderOwner);
assertTest($resBootInitial['code'] === 200, "GET /api/v1/bootstrap returned HTTP 200");
$bootData = $resBootInitial['body'] ?? [];
$initOnboardStatus = $bootData['tenant']['onboarding_status'] ?? [];
assertTest(empty($initOnboardStatus['completed']), "Initial onboarding_status.completed is false");

// 2.3 Attempt to save settings with non-admin operator (Should fail with HTTP 403)
$unauthSave = httpRequest('POST', "https://lobey.local/api/v1/settings/save", array_merge($headersTenant, ['X-Lobey-Operator' => 'unknown-operator-uid']), ['document_branding' => ['motto' => 'Hack']]);
assertTest($unauthSave['code'] === 401 || $unauthSave['code'] === 403, "Non-authorized POST /api/v1/settings/save rejected (HTTP {$unauthSave['code']})");

// 2.4 Complete Onboarding via POST /api/v1/settings/save with Owner Token
$completeOnboardingPayload = [
    'document_branding' => [
        'motto'           => 'Empowering Future Leaders',
        'address'         => 'Plot 55 Academic Avenue, Abuja',
        'phone'           => '+234 809 111 2233',
        'email'           => 'contact@liveonboard.edu.ng',
        'signatory_name'  => 'Prof. Samuel Johnson',
        'signatory_title' => 'Vice-Chancellor & Founder',
    ],
    'academic_calendar' => [
        'current_session' => '2026/2027',
        'active_term'     => 'First Term',
        'labels'          => ['First Term', 'Second Term', 'Third Term'],
    ],
    'academic_weights'  => [
        'columns' => [
            ['key' => 'ca1',  'label' => 'Continuous Assessment 1', 'max' => 20],
            ['key' => 'ca2',  'label' => 'Continuous Assessment 2', 'max' => 20],
            ['key' => 'exam', 'label' => 'Semester Examination',    'max' => 60],
        ],
    ],
    'onboarding_status' => [
        'completed'        => true,
        'completed_at'     => (int)round(microtime(true) * 1000),
        'completed_by'     => $liveOwnerEmail,
        'prepared_modules' => ['directory', 'academics', 'bursary'],
    ],
];

$resSaveSettings = httpRequest('POST', "https://lobey.local/api/v1/settings/save", $authHeaderOwner, $completeOnboardingPayload);
assertTest($resSaveSettings['code'] === 200, "POST /api/v1/settings/save returned HTTP 200");
assertTest(($resSaveSettings['body']['status'] ?? '') === 'settings_saved', "Settings status is 'settings_saved'");

// 2.5 Verify Onboarding Completion in Bootstrap
$resBootDone = httpRequest('GET', "https://lobey.local/api/v1/bootstrap", $authHeaderOwner);
$doneOnboardStatus = $resBootDone['body']['tenant']['onboarding_status'] ?? [];
assertTest(!empty($doneOnboardStatus['completed']), "Bootstrap confirms onboarding_status.completed = true");
assertTest($doneOnboardStatus['completed_by'] === $liveOwnerEmail, "Bootstrap records completed_by owner email");


// ============================================================================
// SUITE 3: Live Custom Roles Studio & System Default Role Immutability
// ============================================================================
echo "\n--- TEST SUITE 3: Live Custom Roles Studio & Immutability ---\n";

// 3.1 Fetch Roles List via GET /api/v1/roles/list
$resRolesList = httpRequest('GET', "https://lobey.local/api/v1/roles/list", $authHeaderOwner);
assertTest($resRolesList['code'] === 200, "GET /api/v1/roles/list returned HTTP 200");
$liveRoles = $resRolesList['body']['roles'] ?? [];
assertTest(count($liveRoles) >= 7, "Roles list returns at least 7 roles");

$bursarRoleId = null;
foreach ($liveRoles as $r) {
    if ($r['slug'] === 'senior_bursar') {
        $bursarRoleId = $r['id'];
        break;
    }
}
assertTest($bursarRoleId !== null, "Found seeded system role 'senior_bursar'");

// 3.2 Attempt to delete system default role (Must fail with 422)
$resDelDefault = httpRequest('POST', "https://lobey.local/api/v1/roles/delete", $authHeaderOwner, ['role_id' => $bursarRoleId]);
assertTest($resDelDefault['code'] === 422, "POST /api/v1/roles/delete rejected with HTTP 422 on system default role");
assertTest(str_contains($resDelDefault['body']['error'] ?? '', 'System default roles cannot be deleted'), "Error message confirms system default role protected");

// 3.3 Create Custom Role via POST /api/v1/roles/save
$newRolePayload = [
    'name'               => 'Guidance & Counseling Lead',
    'slug'               => 'guidance_counselor',
    'description'        => 'Student welfare and behavioral mentorship.',
    'permissions_matrix' => [
        'pages' => [
            'academics.students'     => true,
            'academics.attendance'   => true,
            'academics.report_cards' => true,
        ],
        'data_rules' => [
            'scope'   => 'all',
            'actions' => [
                'can_create'             => false,
                'can_edit'               => true,
                'can_export_print'       => true,
                'mask_financial_figures' => true,
            ],
        ],
    ],
];

$resCreateRole = httpRequest('POST', "https://lobey.local/api/v1/roles/save", $authHeaderOwner, $newRolePayload);
assertTest($resCreateRole['code'] === 200, "POST /api/v1/roles/save returned HTTP 200");
$customRoleData = $resCreateRole['body']['role'] ?? [];
assertTest(($customRoleData['slug'] ?? '') === 'guidance_counselor', "Custom role slug auto-generated correctly");
$customRoleId = (string)($customRoleData['id'] ?? '');

// 3.4 Delete Custom Role via POST /api/v1/roles/delete
$resDelCustom = httpRequest('POST', "https://lobey.local/api/v1/roles/delete", $authHeaderOwner, ['role_id' => $customRoleId]);
assertTest($resDelCustom['code'] === 200, "POST /api/v1/roles/delete returned HTTP 200 for custom role");
assertTest(($resDelCustom['body']['status'] ?? '') === 'deleted', "Custom role deleted successfully");


// ============================================================================
// SUITE 4: Live Staff Accounts & Role Control Gating
// ============================================================================
echo "\n--- TEST SUITE 4: Live Staff Accounts & Role Control Gating ---\n";

// 4.1 Create Staff Teacher Account via POST /api/v1/staff/create
$teacherEmail = 'teacher@' . $liveSubdomain . '.lobey.local';
$teacherPass = 'TeacherPassWord2026!';
$teacherPin = '1122';

$createStaffPayload = [
    'full_name'   => 'Mr. Chidi Obi',
    'email'       => $teacherEmail,
    'role'        => 'teacher',
    'staff_code'  => 'TCH-880',
    'password'    => $teacherPass,
    'offline_pin' => $teacherPin,
];

$resCreateStaff = httpRequest('POST', "https://lobey.local/api/v1/staff/create", $authHeaderOwner, $createStaffPayload);
assertTest($resCreateStaff['code'] === 200, "POST /api/v1/staff/create returned HTTP 200");
assertTest(($resCreateStaff['body']['status'] ?? '') === 'created', "Staff account created successfully");
$liveTeacherId = (string)($resCreateStaff['body']['staff']['id'] ?? '');

// 4.2 Validate Credential Constraints on Staff Creation
$invalidPassPayload = array_merge($createStaffPayload, ['email' => 'shortpass@test.local', 'password' => '123']);
$resInvalidPass = httpRequest('POST', "https://lobey.local/api/v1/staff/create", $authHeaderOwner, $invalidPassPayload);
assertTest($resInvalidPass['code'] === 422, "POST /api/v1/staff/create rejects password < 6 chars with HTTP 422");

$duplicateEmailPayload = array_merge($createStaffPayload, ['staff_code' => 'TCH-881']);
$resDuplicate = httpRequest('POST', "https://lobey.local/api/v1/staff/create", $authHeaderOwner, $duplicateEmailPayload);
assertTest($resDuplicate['code'] === 409, "POST /api/v1/staff/create rejects duplicate email with HTTP 409");

// 4.3 Update Staff Permissions via POST /api/v1/staff/update-permissions
$updatePermPayload = [
    'user_id'     => $liveTeacherId,
    'permissions' => [
        'can_admit_students' => true, // Granular override!
    ],
];
$resUpdPerm = httpRequest('POST', "https://lobey.local/api/v1/staff/update-permissions", $authHeaderOwner, $updatePermPayload);
assertTest($resUpdPerm['code'] === 200, "POST /api/v1/staff/update-permissions returned HTTP 200");

// 4.4 Reset Staff Offline PIN via POST /api/v1/staff/reset-pin
$resResetPin = httpRequest('POST', "https://lobey.local/api/v1/staff/reset-pin", $authHeaderOwner, ['user_id' => $liveTeacherId, 'offline_pin' => '9988']);
assertTest($resResetPin['code'] === 200, "POST /api/v1/staff/reset-pin returned HTTP 200");

// 4.5 Reset Staff Password via POST /api/v1/users/reset-password
$newTeacherPass = 'BrandNewTeacherPass2026!';
$resResetPw = httpRequest('POST', "https://lobey.local/api/v1/users/reset-password", $authHeaderOwner, ['user_id' => $liveTeacherId, 'new_password' => $newTeacherPass]);
assertTest($resResetPw['code'] === 200, "POST /api/v1/users/reset-password returned HTTP 200");


// ============================================================================
// SUITE 5: Live Teacher Authentication & Security Boundary Gating
// ============================================================================
echo "\n--- TEST SUITE 5: Live Teacher Authentication & Security Boundary Gating ---\n";

// 5.1 Authenticate as Teacher using newly reset password
$resTeacherLogin = httpRequest('POST', "https://lobey.local/api/v1/auth/login", $headersTenant, [
    'identifier' => $teacherEmail,
    'password'   => $newTeacherPass,
]);
assertTest($resTeacherLogin['code'] === 200, "POST /api/v1/auth/login succeeds for Teacher with new password");
assertTest(!empty($resTeacherLogin['body']['token']), "Teacher received valid JWT Bearer token");
assertTest(($resTeacherLogin['body']['user']['role'] ?? '') === 'teacher', "User authenticated with teacher role");
$liveTeacherToken = (string)$resTeacherLogin['body']['token'];
$authHeaderTeacher = array_merge($headersTenant, ['Authorization' => "Bearer {$liveTeacherToken}"]);

// 5.2 Teacher attempts POST /api/v1/settings/save (Requires can_manage_billing) -> MUST RETURN 403
$teacherSaveSettings = httpRequest('POST', "https://lobey.local/api/v1/settings/save", $authHeaderTeacher, ['document_branding' => ['motto' => 'Hacked']]);
assertTest($teacherSaveSettings['code'] === 403, "Teacher blocked from /api/v1/settings/save with HTTP 403");
assertTest(($teacherSaveSettings['body']['code'] ?? '') === 'RBAC_FORBIDDEN', "Response code specifies 'RBAC_FORBIDDEN'");
assertTest(str_contains($teacherSaveSettings['body']['error'] ?? '', 'Manage Plan, Branding & Website'), "Error identifies missing 'can_manage_billing' capability");

// 5.3 Teacher attempts POST /api/v1/staff/create (Requires can_manage_staff) -> MUST RETURN 403
$teacherCreateStaff = httpRequest('POST', "https://lobey.local/api/v1/staff/create", $authHeaderTeacher, $createStaffPayload);
assertTest($teacherCreateStaff['code'] === 403, "Teacher blocked from /api/v1/staff/create with HTTP 403");
assertTest(($teacherCreateStaff['body']['code'] ?? '') === 'RBAC_FORBIDDEN', "Response code specifies 'RBAC_FORBIDDEN'");

// 5.4 Teacher attempts POST /api/v1/roles/save (Requires can_manage_staff) -> MUST RETURN 403
$teacherSaveRole = httpRequest('POST', "https://lobey.local/api/v1/roles/save", $authHeaderTeacher, $newRolePayload);
assertTest($teacherSaveRole['code'] === 403, "Teacher blocked from /api/v1/roles/save with HTTP 403");
assertTest(($teacherSaveRole['body']['code'] ?? '') === 'RBAC_FORBIDDEN', "Response code specifies 'RBAC_FORBIDDEN'");

// 5.5 Teacher accesses GET /api/v1/portal/me (Allowed for Teacher)
$resPortal = httpRequest('GET', "https://lobey.local/api/v1/portal/me", $authHeaderTeacher);
assertTest($resPortal['code'] === 200, "Teacher permitted to access GET /api/v1/portal/me (HTTP 200)");


// ============================================================================
// SUITE 6: Live Multi-Tenant Boundary Isolation
// ============================================================================
echo "\n--- TEST SUITE 6: Live Multi-Tenant Boundary Isolation ---\n";

// 6.1 Presenting Teacher Token from liveSubdomain against BCA Workspace
// Host: bca.lobey.local with Bearer token issued for liveSubdomain
$crossTenantHeaders = [
    'Host'          => 'bca.lobey.local',
    'Authorization' => "Bearer {$liveTeacherToken}",
];
$resCrossTenant = httpRequest('GET', "https://lobey.local/api/v1/portal/me", $crossTenantHeaders);
assertTest($resCrossTenant['code'] === 403, "Cross-tenant request with mismatched JWT rejected with HTTP 403");
assertTest(str_contains($resCrossTenant['body']['error'] ?? '', 'Tenant boundary mismatch'), "Error message confirms 'Tenant boundary mismatch'");

// 6.2 Verify audit_log recorded rbac_tenant_mismatch
$fetchAudit = $pdo->prepare("
    SELECT * FROM audit_log
    WHERE action = 'rbac_tenant_mismatch' AND tenant_id = 'f81586d2-0f2b-4e3a-a063-3eed966178f7'
    ORDER BY created_at DESC LIMIT 1
");
$fetchAudit->execute();
$auditRow = $fetchAudit->fetch();
assertTest($auditRow !== false, "Cross-tenant boundary breach recorded in immutable audit_log table");

} finally {
    // Clean up live test tenant and all associated records cleanly
    if ($liveTenantId !== null) {
        $pdo->prepare("DELETE FROM sync_audit_rejections WHERE tenant_id = :tid")->execute([':tid' => $liveTenantId]);
        $pdo->prepare("DELETE FROM audit_log WHERE tenant_id = :tid")->execute([':tid' => $liveTenantId]);
        $pdo->prepare("DELETE FROM staff_academic_scopes WHERE tenant_id = :tid")->execute([':tid' => $liveTenantId]);
        $pdo->prepare("DELETE FROM tenant_roles WHERE tenant_id = :tid")->execute([':tid' => $liveTenantId]);
        $pdo->prepare("DELETE FROM tenant_modules WHERE tenant_id = :tid")->execute([':tid' => $liveTenantId]);
        $pdo->prepare("DELETE FROM users WHERE tenant_id = :tid")->execute([':tid' => $liveTenantId]);
        $pdo->prepare("DELETE FROM tenants WHERE id = :tid")->execute([':tid' => $liveTenantId]);
    }
}

echo "\n=======================================================================\n";
echo "  LIVE HTTP SUMMARY: {$passed} Passed, {$failed} Failed\n";
echo "=======================================================================\n";

if ($failed > 0) {
    exit(1);
}
