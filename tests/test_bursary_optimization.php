<?php
declare(strict_types=1);

require dirname(__DIR__) . '/src/Core/Autoloader.php';
\Lobey\Core\Autoloader::register();
\Lobey\Core\Env::load(dirname(__DIR__) . '/.env');

use Lobey\Core\Env;
use Lobey\Core\JwtStateless;
use Lobey\Core\PermissionGuard;
use Lobey\Database\Phase16SingleTenantBursaryMigrator;
use Lobey\Modules\Bursary\BursaryController;

echo "=======================================================================\n";
echo "  LOBEY OS — BURSARY & FEE LEDGER OPTIMIZATION & HARDENING VERIFICATION\n";
echo "=======================================================================\n\n";

$passed = 0;
$failed = 0;

function assertBursary(bool $cond, string $label, string $detail = ''): void {
    global $passed, $failed;
    if ($cond) {
        $passed++;
        echo " [PASS] {$label}\n";
    } else {
        $failed++;
        echo " [FAIL] {$label}" . ($detail !== '' ? ": {$detail}" : '') . "\n";
    }
}

$root = dirname(__DIR__);
$masterKey = Env::get('APP_MASTER_KEY', '8f9a2b4c6d8e0f1a3b5c7d9e1f2a4b6c8d0e2f4a6b8c0d2e4f6a8b0c2d4e6f8a');

// -------------------------------------------------------------------------
// 1. Strict Typing, Autoloading & Single-Tenant SQL Verification
// -------------------------------------------------------------------------
echo "--- 1. Single-Tenant Architecture & Strict PHP 8.2+ Standards ---\n";
assertBursary(class_exists(BursaryController::class), 'PSR-4 Autoloader resolves BursaryController with zero Composer dependencies');
assertBursary(class_exists(Phase16SingleTenantBursaryMigrator::class), 'PSR-4 Autoloader resolves Phase16SingleTenantBursaryMigrator');

$ctrlSrc = (string)file_get_contents($root . '/src/Modules/Bursary/BursaryController.php');
$paystackSrc = (string)file_get_contents($root . '/src/Modules/Bursary/PaystackPlugin.php');
$webhookSrc = (string)file_get_contents($root . '/src/Modules/Bursary/WebhookHandler.php');
$schemaSql = (string)file_get_contents($root . '/database/phase16_single_tenant_bursary.sql');

assertBursary(str_contains($ctrlSrc, 'declare(strict_types=1);'), 'BursaryController enforces declare(strict_types=1)');
assertBursary(!preg_match('/WHERE[^;]*tenant_id/i', $ctrlSrc), 'BursaryController SQL queries contain zero WHERE tenant_id scoping');
assertBursary(!preg_match('/WHERE[^;]*tenant_id/i', $paystackSrc), 'PaystackPlugin SQL queries contain zero WHERE tenant_id scoping');
assertBursary(!preg_match('/WHERE[^;]*tenant_id/i', $webhookSrc), 'WebhookHandler ledger SQL queries contain zero WHERE tenant_id scoping');
assertBursary(!str_contains($schemaSql, 'tenant_id'), 'phase16_single_tenant_bursary.sql defines schemas with zero tenant_id columns');

// -------------------------------------------------------------------------
// 2. Strict Minor-Unit Float Precision for Currency Math
// -------------------------------------------------------------------------
echo "\n--- 2. Strict Float Precision & Minor-Unit Currency Arithmetic ---\n";
$minorA = BursaryController::toMinorUnits(0.1);
$minorB = BursaryController::toMinorUnits(0.2);
$sumMajor = BursaryController::toMajorUnits($minorA + $minorB);
assertBursary($sumMajor === 0.30, '0.1 + 0.2 resolves to exact 0.30 via minor-unit arithmetic');
assertBursary(BursaryController::toMinorUnits('65000.555') === 6500056, 'Half-up rounding converts 65000.555 to 6500056 kobo');
assertBursary(BursaryController::computeDiscountedAmount(75000.00, 12.5) === 65625.00, '12.5% discount on 75,000.00 computes exact 65,625.00');

// -------------------------------------------------------------------------
// 3. JWT permissions_matrix_json Role Masking & RBAC Enforcement
// -------------------------------------------------------------------------
echo "\n--- 3. JWT permissions_matrix_json Automatic Financial KPI Masking ---\n";
$sampleEntries = [
    ['student_id' => 'stu-1', 'entry_type' => 'debit',  'amount' => 100000.10, 'payment_channel' => 'invoice'],
    ['student_id' => 'stu-1', 'entry_type' => 'credit', 'amount' => 60000.05,  'payment_channel' => 'paystack'],
    ['student_id' => 'stu-1', 'entry_type' => 'credit', 'amount' => 10000.05,  'payment_channel' => 'waiver'],
];

$bursarMatrix = PermissionGuard::defaultMatrixForLegacyRole('bursar');
$bursarJwt = JwtStateless::issue([
    'sub'                     => 'usr-bursar-1',
    'role'                    => 'bursar',
    'role_slug'               => 'senior_bursar',
    'permissions_matrix_json' => json_encode($bursarMatrix, JSON_UNESCAPED_SLASHES),
], $masterKey);
$bursarClaims = JwtStateless::verify($bursarJwt, $masterKey);

assertBursary(!BursaryController::shouldMaskFinancials($bursarClaims), 'Senior Bursar JWT does not mask financial KPIs');
$unmaskedKpis = BursaryController::computeKpiSummary($sampleEntries, $bursarClaims, 'NGN');
assertBursary(
    $unmaskedKpis['masked'] === false
    && $unmaskedKpis['gross_billed'] === 100000.10
    && $unmaskedKpis['total_collected'] === 70000.10
    && $unmaskedKpis['accounts_receivable'] === 30000.00
    && $unmaskedKpis['net_fund_equity'] === 90000.05,
    'Unmasked KPI summary computes exact debits, credits, waivers, receivables, and equity'
);

$teacherMatrix = PermissionGuard::defaultMatrixForLegacyRole('teacher');
$teacherJwt = JwtStateless::issue([
    'sub'                     => 'usr-teacher-1',
    'role'                    => 'teacher',
    'role_slug'               => 'form_teacher',
    'permissions_matrix_json' => json_encode($teacherMatrix, JSON_UNESCAPED_SLASHES),
], $masterKey);
$teacherClaims = JwtStateless::verify($teacherJwt, $masterKey);

assertBursary(BursaryController::shouldMaskFinancials($teacherClaims), 'Non-bursary Form Teacher JWT automatically triggers KPI masking');
$maskedKpis = BursaryController::computeKpiSummary($sampleEntries, $teacherClaims, 'NGN');
assertBursary(
    $maskedKpis['masked'] === true
    && $maskedKpis['gross_billed'] === '••••••'
    && $maskedKpis['total_collected'] === '••••••'
    && $maskedKpis['accounts_receivable'] === '••••••'
    && $maskedKpis['collection_efficiency_pct'] === '••%',
    'Masked KPI summary redacts all financial totals for non-bursary roles'
);

$rbacBlocked = false;
try {
    BursaryController::assertPermission($teacherClaims, 'bursary.ledger', 'can_edit');
} catch (RuntimeException $e) {
    $rbacBlocked = ($e->getCode() === 403);
}
assertBursary($rbacBlocked, 'BursaryController::assertPermission blocks unauthorized role from mutating fee ledger (HTTP 403)');

// -------------------------------------------------------------------------
// 4. Raw HTML Template Sanitizer (Zero JavaScript Allowed)
// -------------------------------------------------------------------------
echo "\n--- 4. Raw HTML Document Template Security (Zero JS Permitted) ---\n";
$cleanReceiptHtml = Phase16SingleTenantBursaryMigrator::DEFAULT_RECEIPT_TEMPLATE_HTML;
$sanitizedHtml = BursaryController::sanitizeRawHtmlTemplate($cleanReceiptHtml, true);
assertBursary(str_contains($sanitizedHtml, 'OFFICIAL FEE RECEIPT') && !str_contains($sanitizedHtml, '<script'), 'Clean raw HTML receipt template passes validation');

$maliciousPayloads = [
    'script_tag'    => '<div>Receipt</div><script>alert(1)</script>',
    'inline_onload' => '<section onload="fetch(\'https://evil.tld\')">Invoice</section>',
    'onclick_btn'   => '<button onclick="window.print()">Print</button>',
    'js_uri'        => '<a href="javascript:alert(document.cookie)">Pay</a>',
    'encoded_js'    => '<a href="&#106;avascript:alert(1)">Pay</a>',
    'iframe_embed'  => '<iframe src="https://evil.tld"></iframe>',
];
foreach ($maliciousPayloads as $caseName => $badHtml) {
    $rejected = false;
    try {
        BursaryController::sanitizeRawHtmlTemplate($badHtml, true);
    } catch (InvalidArgumentException) {
        $rejected = true;
    }
    assertBursary($rejected, "Raw HTML sanitizer rejects executable payload [{$caseName}]");
}

// -------------------------------------------------------------------------
// 5. Paystack & Mono Endpoint Hardening (Callback Origin, TLS & HMAC)
// -------------------------------------------------------------------------
echo "\n--- 5. Paystack & Mono Endpoint Security Hardening ---\n";
$validCb = BursaryController::validateCallbackUrl('https://bca.lobey.app/bursary', 'bca.lobey.app');
assertBursary($validCb === 'https://bca.lobey.app/bursary', 'Valid same-origin HTTPS callback URL accepted');

$openRedirectBlocked = false;
try {
    BursaryController::validateCallbackUrl('https://attacker.evil.com/steal', 'bca.lobey.app');
} catch (InvalidArgumentException) {
    $openRedirectBlocked = true;
}
assertBursary($openRedirectBlocked, 'Callback URL validator blocks cross-origin open-redirect host');

$insecureHttpBlocked = false;
try {
    BursaryController::validateCallbackUrl('http://bca.lobey.app/bursary', 'bca.lobey.app');
} catch (InvalidArgumentException) {
    $insecureHttpBlocked = true;
}
assertBursary($insecureHttpBlocked, 'Callback URL validator blocks plain HTTP in non-local production domains');

assertBursary(
    str_contains($paystackSrc, 'CURLOPT_SSL_VERIFYPEER => true') && str_contains($paystackSrc, 'CURLOPT_SSL_VERIFYHOST => 2'),
    'PaystackPlugin enforces TLS peer and hostname verification'
);
assertBursary(
    str_contains($ctrlSrc, 'CURLOPT_SSL_VERIFYPEER => true') && str_contains($ctrlSrc, 'CURLOPT_SSL_VERIFYHOST => 2'),
    'BursaryController Mono verifier enforces TLS peer and hostname verification'
);
assertBursary(
    str_contains($webhookSrc, 'hash_equals(') && str_contains($webhookSrc, "hash_hmac('sha512'"),
    'WebhookHandler enforces constant-time HMAC-SHA512 signature verification for Paystack & Mono'
);

// -------------------------------------------------------------------------
// 6. Frontend Dexie.js, Event Delegation, Popper ••• Menus & Monochrome CSS
// -------------------------------------------------------------------------
echo "\n--- 6. Frontend Dexie.js, DOM Delegation, ••• Popper Menus & CSS Lock ---\n";
$bursaryJs = (string)file_get_contents($root . '/public/assets/js/modules/bursary.js');
$dbJs = (string)file_get_contents($root . '/public/assets/js/db.js');
$tooltipJs = (string)file_get_contents($root . '/public/assets/js/ui/tooltip.js');
$appCss = (string)file_get_contents($root . '/public/assets/css/app.css');

assertBursary(!preg_match('/\sstyle\s*=\s*["\']/', $bursaryJs), 'Zero inline style="..." attributes exist in bursary.js');
assertBursary(!str_contains($bursaryJs, 'onclick='), 'Zero inline onclick= handlers exist in bursary.js');
assertBursary(!str_contains($bursaryJs, ".where('tenant_id')"), 'bursary.js performs zero tenant_id IndexedDB queries');
assertBursary(
    str_contains($bursaryJs, 'db.bursary_ledger_entries.bulkPut(')
    && str_contains($bursaryJs, 'db.fee_structures.bulkPut(')
    && str_contains($bursaryJs, 'db.bursary_document_templates.bulkPut('),
    'bursary.js uses Dexie bulkPut() across ledger, fee structures, and raw HTML templates'
);
assertBursary(
    str_contains($dbJs, 'db.version(7).stores(') && str_contains($dbJs, 'export async function bulkUpsertBursarySnapshot('),
    'db.js defines version(7) single-tenant Bursary stores and bulkUpsertBursarySnapshot()'
);
assertBursary(
    str_contains($bursaryJs, 'data-bs-toggle="dropdown"')
    && str_contains($bursaryJs, 'lobey-dots-trigger')
    && str_contains($bursaryJs, 'dropdown-submenu'),
    'bursary.js unifies scattered actions into ••• triggers with Bootstrap Popper.js dropdown-menu submenus'
);
assertBursary(
    str_contains($bursaryJs, 'delegateEvent(body,') && !str_contains($bursaryJs, 'querySelectorAll(\'.edit-fs-btn\').forEach'),
    'bursary.js uses parent container event delegation instead of per-row listeners'
);
assertBursary(
    str_contains($tooltipJs, "addEventListener('mouseover'") && str_contains($tooltipJs, "addEventListener('focusin'"),
    'tooltip.js lazy-initializes tooltips only on mouseover and focusin'
);
assertBursary(
    str_contains($appCss, '.lobey-dots-trigger')
    && str_contains($appCss, '.lobey-mono-dropdown.dropdown-menu')
    && str_contains($appCss, 'min-width: 0;'),
    'app.css enforces min-width: 0 on flex/grid children and monochrome styling on Popper dropdown submenus'
);

// -------------------------------------------------------------------------
// 7. Live Database Integration Verification (when MariaDB/MySQL is online)
// -------------------------------------------------------------------------
$pdo = null;
try {
    $pdo = new PDO(
        'mysql:host=' . Env::get('DB_HOST', '127.0.0.1') . ';dbname=' . Env::get('DB_NAME', 'lobey_os'),
        Env::get('DB_USER', 'root'),
        Env::get('DB_PASS', ''),
        [
            PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES   => false,
        ]
    );
} catch (PDOException) {
    // Database offline during headless static CI run
}

if ($pdo instanceof PDO) {
    echo "\n--- 7. Live MySQL / MariaDB Single-Tenant Bursary Integration ---\n";
    $ctrl = new BursaryController($pdo, $masterKey);

    assertBursary(!Phase16SingleTenantBursaryMigrator::columnExists($pdo, 'fee_structures', 'tenant_id'), 'Live DB fee_structures dropped tenant_id');
    assertBursary(!Phase16SingleTenantBursaryMigrator::columnExists($pdo, 'bursary_ledger_entries', 'tenant_id'), 'Live DB bursary_ledger_entries dropped tenant_id');

    $tplRes = $ctrl->saveTemplate([
        'template_type' => 'contract',
        'name'          => 'Verified Single-Tenant Contract',
        'raw_html'      => '<section class="doc-sheet"><h1>{{school_name}}</h1><p>{{student_name}} — {{net_balance}}</p></section>',
        'is_default'    => 1,
    ], $bursarClaims);
    assertBursary(($tplRes['status'] ?? '') === 'saved', 'Live DB saved pure raw HTML contract template via PDO prepared statement');

    $snapBursar = $ctrl->getSnapshot(0, $bursarClaims, 'NGN');
    assertBursary($snapBursar['kpis']['masked'] === false, 'Live DB snapshot exposes unmasked KPIs to Senior Bursar');

    $snapTeacher = $ctrl->getSnapshot(0, $teacherClaims, 'NGN');
    assertBursary(
        $snapTeacher['kpis']['masked'] === true && $snapTeacher['kpis']['gross_billed'] === '••••••',
        'Live DB snapshot automatically masks KPIs for Form Teacher JWT'
    );

    // Cross-service SQL compatibility checks (SuperadminService, TenantConfigService, AiConfigExecutor)
    $superadminSvc = new \Lobey\Modules\Superadmin\SuperadminService($pdo, $masterKey);
    $execOverview = $superadminSvc->getTelemetry();
    $tenantRows = $superadminSvc->listTenants();
    assertBursary(isset($execOverview['kpis']['total_fee_volume']) && is_array($tenantRows), 'SuperadminService getTelemetry() and listTenants() succeed with zero b.tenant_id errors');

    if (!empty($tenantRows[0]['id'])) {
        $tdb = new \Lobey\Database\TenantDB($pdo, (string)$tenantRows[0]['id']);
        $cfgSvc = new \Lobey\Modules\Settings\TenantConfigService($tdb);
        $sessions = $cfgSvc->getAcademicSessions();
        assertBursary(!empty($sessions), 'TenantConfigService getAcademicSessions() succeeds without Bursary tenant_id');

        $aiExec = new \Lobey\Modules\Migration\AiConfigExecutor($tdb, $masterKey);
        $refCtx = new ReflectionMethod($aiExec, 'buildPiiFreeContext');
        $wsCtx = $refCtx->invoke($aiExec);
        assertBursary(is_array($wsCtx['fee_structures'] ?? null), 'AiConfigExecutor buildPiiFreeContext() succeeds without Bursary tenant_id');
    }

    $pdo->prepare('DELETE FROM bursary_document_templates WHERE id = :id')->execute([':id' => $tplRes['template']['id']]);
}

echo "\n=======================================================================\n";
echo "  SUMMARY: {$passed} Passed, {$failed} Failed\n";
echo "=======================================================================\n";

if ($failed > 0) {
    exit(1);
}
exit(0);
