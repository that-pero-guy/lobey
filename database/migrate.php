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
    // 1. Connect directly to target database first (cPanel / shared hosts disallow CREATE DATABASE)
    try {
        $pdo = new PDO("mysql:host={$host};port={$port};dbname={$db};charset=utf8mb4", $user, $pass, [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        ]);
        echo "✓ Connected directly to database `{$db}`.\n";
    } catch (Throwable $connectErr) {
        // Fresh local/CI environment where the database has not been created yet
        $rootPdo = new PDO("mysql:host={$host};port={$port};charset=utf8mb4", $user, $pass, [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        ]);
        $rootPdo->exec("CREATE DATABASE IF NOT EXISTS `{$db}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
        echo "✓ Created/verified database `{$db}`.\n";

        $pdo = new PDO("mysql:host={$host};port={$port};dbname={$db};charset=utf8mb4", $user, $pass, [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        ]);
    }

    // Best-effort buffer tuning (restricted MySQL users on cPanel lack SUPER privilege)
    foreach ([
        "SET GLOBAL sort_buffer_size = 16777216",
        "SET GLOBAL max_allowed_packet = 67108864",
        "SET SESSION sort_buffer_size = 16777216",
    ] as $tuneSql) {
        try {
            $pdo->exec($tuneSql);
        } catch (Throwable $tuneErr) {
            // Non-fatal on shared hosting
        }
    }

    // 3. Execute base schema only on fresh databases (strip hardcoded CREATE DATABASE / USE lobey_os)
    $baseSchemaFile = __DIR__ . '/lobey_os_schema.sql';
    $hasTenantsTable = (bool)$pdo->query("SHOW TABLES LIKE 'tenants'")->fetchColumn();
    if (!$hasTenantsTable && file_exists($baseSchemaFile)) {
        echo "→ Executing base schema (lobey_os_schema.sql)...\n";
        $sql = (string)file_get_contents($baseSchemaFile);
        $sql = preg_replace('/^\s*CREATE\s+DATABASE\b[^;]*;\s*$/mi', '', $sql) ?? $sql;
        $sql = preg_replace('/^\s*USE\s+`?[^`;]+`?\s*;\s*$/mi', '', $sql) ?? $sql;
        $pdo->exec($sql);
        echo "✓ Base schema applied.\n";
    } elseif ($hasTenantsTable) {
        echo "✓ Base schema tables already present (skipping raw CREATE DATABASE bootstrap).\n";
    }

    // 4. Execute phase SQL schemas
    for ($phase = 6; $phase <= 12; $phase++) {
        $phaseFile = __DIR__ . "/phase{$phase}_schema.sql";
        if (file_exists($phaseFile)) {
            echo "→ Executing phase {$phase} SQL schema...\n";
            try {
                $sql = (string)file_get_contents($phaseFile);
                $sql = preg_replace('/^\s*CREATE\s+DATABASE\b[^;]*;\s*$/mi', '', $sql) ?? $sql;
                $sql = preg_replace('/^\s*USE\s+`?[^`;]+`?\s*;\s*$/mi', '', $sql) ?? $sql;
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

    // 5b. Catalog deduplication, PRIMARY KEY enforcement, & CMS hygiene repair
    echo "→ Verifying catalog uniqueness constraints & platform content hygiene...\n";
    foreach (['subscription_plans', 'marketplace_modules'] as $catalogTable) {
        try {
            $hasPk = (int)$pdo->query("
                SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS
                WHERE TABLE_SCHEMA = DATABASE()
                  AND TABLE_NAME = '{$catalogTable}'
                  AND CONSTRAINT_TYPE IN ('PRIMARY KEY', 'UNIQUE')
            ")->fetchColumn();

            $dupStats = $pdo->query("SELECT COUNT(*) AS total_rows, COUNT(DISTINCT slug) AS unique_slugs FROM `{$catalogTable}`")
                ->fetch(PDO::FETCH_ASSOC);
            $totalRows = (int)($dupStats['total_rows'] ?? 0);
            $uniqueSlugs = (int)($dupStats['unique_slugs'] ?? 0);

            if ($totalRows > $uniqueSlugs) {
                echo "  Deduplicating {$catalogTable} ({$totalRows} rows -> {$uniqueSlugs} unique slugs)...\n";
                $tmpTable = "{$catalogTable}_dedup_tmp";
                $pdo->exec("DROP TABLE IF EXISTS `{$tmpTable}`");
                $pdo->exec("CREATE TABLE `{$tmpTable}` LIKE `{$catalogTable}`");
                if ($hasPk === 0) {
                    $pdo->exec("ALTER TABLE `{$tmpTable}` ADD PRIMARY KEY (`slug`)");
                }
                $pdo->exec("INSERT IGNORE INTO `{$tmpTable}` SELECT * FROM `{$catalogTable}`");
                $pdo->exec("RENAME TABLE `{$catalogTable}` TO `{$catalogTable}_old_dups`, `{$tmpTable}` TO `{$catalogTable}`");
                $pdo->exec("DROP TABLE `{$catalogTable}_old_dups`");
                $hasPk = 1;
                echo "✓ {$catalogTable} deduplicated cleanly.\n";
            }

            if ($hasPk === 0) {
                $pdo->exec("ALTER TABLE `{$catalogTable}` ADD PRIMARY KEY (`slug`)");
                echo "✓ Added PRIMARY KEY (slug) to {$catalogTable}.\n";
            }
        } catch (Throwable $ce) {
            echo "  Notice on {$catalogTable} integrity check: {$ce->getMessage()}\n";
        }
    }

    // Repair any polluted Terms of Service row left by historical XSS tests
    try {
        $tosRow = $pdo->query("SELECT content_json FROM platform_content WHERE document_slug = 'terms_of_service' LIMIT 1")->fetch(PDO::FETCH_ASSOC);
        $tosJson = (string)($tosRow['content_json'] ?? '');
        if ($tosRow && (stripos($tosJson, 'alert(') !== false || stripos($tosJson, '<script') !== false)) {
            $pdo->exec("DELETE FROM platform_content WHERE document_slug = 'terms_of_service'");
            \Lobey\Database\Phase13Migrator::reseedMissingDefaults($pdo);
            echo "✓ Restored clean Terms of Service document in platform_content.\n";
        }
    } catch (Throwable $te) {
        echo "  Notice on platform_content hygiene check: {$te->getMessage()}\n";
    }

    // Flush stale local file response cache after migrations
    $flushed = \Lobey\Core\ResponseCache::flushLocalFiles();
    if ($flushed > 0) {
        echo "✓ Flushed {$flushed} stale local cache file(s).\n";
    }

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
