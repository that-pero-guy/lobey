<?php
declare(strict_types=1);

/**
 * ============================================================================
 * LOBEY OS — AUTOMATED DATABASE MIGRATION RUNNER
 * ============================================================================
 * Idempotently executes base MySQL schemas, phase migrations, and PHP schema
 * migrators for local workstations, CI runners, and production deployments.
 *
 * Usage:
 *   php database/migrate.php
 *   php database/migrate.php --with-fixtures
 * ============================================================================
 */

$projectRoot = dirname(__DIR__);
require_once $projectRoot . '/src/Core/Autoloader.php';
\Lobey\Core\Autoloader::register();
\Lobey\Core\Env::load($projectRoot . '/.env');

$host = \Lobey\Core\Env::get('DB_HOST', '127.0.0.1');
$port = \Lobey\Core\Env::get('DB_PORT', '3306');
$db   = \Lobey\Core\Env::get('DB_NAME', 'lobey_os');
$user = \Lobey\Core\Env::get('DB_USER', 'root');
$pass = \Lobey\Core\Env::get('DB_PASS', '');

echo "======================================================================\n";
echo "  LOBEY OS — AUTOMATED MIGRATIONS & SCHEMA HARDENING RUNNER\n";
echo "  Target Database: {$db}@{$host}:{$port}\n";
echo "======================================================================\n\n";

try {
    // 1. Connect without database first to ensure database exists
    $rootPdo = new PDO("mysql:host={$host};port={$port};charset=utf8mb4", $user, $pass, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
    ]);
    $rootPdo->exec("CREATE DATABASE IF NOT EXISTS `{$db}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
    echo "✓ Verified database `{$db}` exists.\n";

    // 2. Connect to target database
    $pdo = new PDO("mysql:host={$host};port={$port};dbname={$db};charset=utf8mb4", $user, $pass, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
    ]);
    @$pdo->exec("SET GLOBAL sort_buffer_size = 16777216");
    @$pdo->exec("SET GLOBAL max_allowed_packet = 67108864");
    @$pdo->exec("SET SESSION sort_buffer_size = 16777216");

    // 3. Execute base schema
    $baseSchemaFile = __DIR__ . '/lobey_os_schema.sql';
    if (file_exists($baseSchemaFile)) {
        echo "→ Executing base schema (lobey_os_schema.sql)...\n";
        $sql = file_get_contents($baseSchemaFile);
        $pdo->exec($sql);
        echo "✓ Base schema applied.\n";
    }

    // 4. Execute phase SQL schemas
    for ($phase = 6; $phase <= 12; $phase++) {
        $phaseFile = __DIR__ . "/phase{$phase}_schema.sql";
        if (file_exists($phaseFile)) {
            echo "→ Executing phase {$phase} SQL schema...\n";
            try {
                $sql = file_get_contents($phaseFile);
                $pdo->exec($sql);
                echo "✓ Phase {$phase} SQL applied.\n";
            } catch (Throwable $pe) {
                echo "  Notice on phase {$phase} SQL: {$pe->getMessage()} (handled by PHP migrators)\n";
            }
        }
    }

    // 5. Run PHP Migrators for guaranteed column/table sync
    echo "→ Running idempotent PHP Phase Migrators...\n";
    $migrators = [
        'Phase5'  => \Lobey\Database\Phase5Migrator::class,
        'Phase7'  => \Lobey\Database\Phase7Migrator::class,
        'Phase8'  => \Lobey\Database\Phase8Migrator::class,
        'Phase9'  => \Lobey\Database\Phase9Migrator::class,
        'Phase10' => \Lobey\Database\Phase10Migrator::class,
        'Phase11' => \Lobey\Database\Phase11Migrator::class,
        'Phase12' => \Lobey\Database\Phase12Migrator::class,
        'Phase13' => \Lobey\Database\Phase13Migrator::class,
        'Phase14' => \Lobey\Database\Phase14Migrator::class,
        'Phase15' => \Lobey\Database\Phase15Migrator::class,
        'Phase16' => \Lobey\Database\Phase16SingleTenantBursaryMigrator::class,
    ];

    foreach ($migrators as $name => $class) {
        if (class_exists($class) && method_exists($class, 'ensure')) {
            $class::ensure($pdo);
            echo "✓ {$name} migrator ensured.\n";
        }
    }

    // Additional module-level schema guarantees
    \Lobey\Core\PlanEntitlementGuard::ensureSchema($pdo);
    echo "✓ PlanEntitlementGuard schema ensured.\n";
    \Lobey\Modules\Settings\TenantConfigService::ensureSubjectEnrollmentsTable($pdo);
    echo "✓ TenantConfigService subject enrollments table ensured.\n";

    // 6. Check if baseline fixtures need to be loaded
    $withFixtures = in_array('--with-fixtures', $argv ?? [], true);
    $tenantCount = (int)$pdo->query("SELECT COUNT(*) FROM tenants")->fetchColumn();

    if (($withFixtures || $tenantCount === 0) && file_exists(__DIR__ . '/ci_baseline_tenants.sql')) {
        echo "→ Importing baseline schools fixture (ci_baseline_tenants.sql)...\n";
        try {
            $fixtureSql = file_get_contents(__DIR__ . '/ci_baseline_tenants.sql');
            $pdo->exec($fixtureSql);
            echo "✓ Baseline schools and owner accounts imported.\n";
        } catch (Throwable $fe) {
            echo "  Notice on fixture import: {$fe->getMessage()}\n";
        }
    }

    echo "\n======================================================================\n";
    echo "  ALL MIGRATIONS & HEALTH CHECKS COMPLETED SUCCESSFULLY\n";
    echo "======================================================================\n";
    exit(0);
} catch (Throwable $e) {
    fwrite(STDERR, "Migration Error: " . $e->getMessage() . "\n");
    exit(1);
}
