<?php
declare(strict_types=1);

namespace Lobey\Core;

use PDO;
use RuntimeException;
use Throwable;

/**
 * Lobey OS — Automated Enterprise Backup Engine.
 * Implements a Dual-Layer Backup Strategy:
 *  1. Global mysqldump snapshot (compressed lobey_os.sql.gz via shell_exec if host permits).
 *  2. Native PHP chunked per-tenant JSON fallback & individual portability snapshots (school_slug_backup.json.gz).
 *  3. GFS Retention Rotation: Daily (7 days), Weekly (4 weeks), Monthly (3 months).
 */
class BackupEngine {
    private PDO $pdo;
    private string $backupRoot;
    private array $tenantTables = [
        'users',
        'tenant_roles',
        'staff_academic_scopes',
        'tenant_modules',
        'class_arms',
        'subjects',
        'students',
        'assessments',
        'attendance_logs',
        'report_card_remarks',
        'student_subject_enrollments',
        'cbt_exams',
        'cbt_attempts',
        'result_checker_pins',
        'fee_structures',
        'bursary_ledger_entries',
        'terminal_devices',
        'terminal_audit_logs',
        'payment_webhook_events',
        'migration_batches',
        'ai_config_runs',
        'data_export_audit_logs',
        'audit_log',
        'sync_audit_rejections',
    ];

    private const SECRET_COLUMNS = [
        'password_hash',
        'offline_pin_hash',
        'encrypted_credentials',
        'verified_by_superadmin',
        'token_hash',
    ];

    public function __construct(PDO $pdo, ?string $backupRoot = null) {
        $this->pdo = $pdo;
        $this->backupRoot = $backupRoot !== null
            ? rtrim($backupRoot, '/\\')
            : dirname(__DIR__, 2) . DIRECTORY_SEPARATOR . 'backups';
    }

    public function getBackupRoot(): string {
        return $this->backupRoot;
    }

    /**
     * Check whether shell_exec is enabled and safe to invoke on this PHP runtime.
     */
    public static function isShellExecAvailable(): bool {
        if (!function_exists('shell_exec')) {
            return false;
        }
        $disabled = explode(',', (string)ini_get('disable_functions'));
        $disabled = array_map('trim', array_map('strtolower', $disabled));
        return !in_array('shell_exec', $disabled, true);
    }

    /**
     * Locate mysqldump binary on the system (supporting Linux/cPanel & Windows/XAMPP).
     */
    public static function locateMysqldump(): ?string {
        $envPath = Env::get('MYSQLDUMP_PATH');
        if ($envPath && is_file($envPath)) {
            return $envPath;
        }

        $candidates = [
            'mysqldump',
            '/usr/bin/mysqldump',
            '/usr/local/bin/mysqldump',
            '/opt/cpanel/ea-php82/root/usr/bin/mysqldump',
            'C:\\xampp\\mysql\\bin\\mysqldump.exe',
            'C:\\Program Files\\MySQL\\MySQL Server 8.0\\bin\\mysqldump.exe',
            'C:\\Program Files\\MariaDB 10.11\\bin\\mysqldump.exe',
        ];

        foreach ($candidates as $cand) {
            if ($cand === 'mysqldump') {
                $checkCmd = stripos(PHP_OS, 'WIN') === 0 ? 'where mysqldump 2>nul' : 'which mysqldump 2>/dev/null';
                $out = @shell_exec($checkCmd);
                if ($out && trim($out) !== '') {
                    $found = trim(explode("\n", trim($out))[0]);
                    if ($found !== '') {
                        return $found;
                    }
                }
                continue;
            }
            if (is_file($cand)) {
                return $cand;
            }
        }

        return null;
    }

    /**
     * Run full dual-layer backup and retention rotation.
     *
     * @param array $options [
     *   'date' => 'YYYY-MM-DD',
     *   'tenant' => ?string (subdomain),
     *   'retention_daily' => 7,
     *   'retention_weekly' => 28,
     *   'retention_monthly' => 90,
     *   'force_php_only' => false,
     *   'chunk_size' => 500
     * ]
     * @return array Summary of operations
     */
    public function execute(array $options = []): array {
        $dateStr = $options['date'] ?? date('Y-m-d');
        $onlyTenant = !empty($options['tenant']) ? strtolower(trim((string)$options['tenant'])) : null;
        $forcePhpOnly = !empty($options['force_php_only']);
        $chunkSize = max(50, (int)($options['chunk_size'] ?? 500));

        $retentionDaily = (int)($options['retention_daily'] ?? 7);
        $retentionWeekly = (int)($options['retention_weekly'] ?? 28);
        $retentionMonthly = (int)($options['retention_monthly'] ?? 90);

        $nowTs = strtotime($dateStr) ?: time();
        $isSunday = (int)date('w', $nowTs) === 0;
        $isFirstOfMonth = (int)date('j', $nowTs) === 1;

        // Establish destination directories
        $dailyDir = $this->backupRoot . DIRECTORY_SEPARATOR . 'daily' . DIRECTORY_SEPARATOR . $dateStr;
        $this->ensureDir($dailyDir);

        $targets = [$dailyDir];
        if ($isSunday) {
            $weeklyDir = $this->backupRoot . DIRECTORY_SEPARATOR . 'weekly' . DIRECTORY_SEPARATOR . $dateStr;
            $this->ensureDir($weeklyDir);
            $targets[] = $weeklyDir;
        }
        if ($isFirstOfMonth) {
            $monthlyDir = $this->backupRoot . DIRECTORY_SEPARATOR . 'monthly' . DIRECTORY_SEPARATOR . $dateStr;
            $this->ensureDir($monthlyDir);
            $targets[] = $monthlyDir;
        }

        $results = [
            'date'             => $dateStr,
            'backup_root'      => $this->backupRoot,
            'global_dump'      => null,
            'tenants_backed_up'=> [],
            'files_written'    => [],
            'total_bytes'      => 0,
            'pruned'           => [],
            'errors'           => [],
        ];

        // -------------------------------------------------------------
        // LAYER 1: Global mysqldump Dump (lobey_os.sql.gz)
        // -------------------------------------------------------------
        if ($onlyTenant === null && !$forcePhpOnly) {
            $dumpResult = $this->runGlobalMysqldump($dailyDir);
            $results['global_dump'] = $dumpResult;
            if ($dumpResult['success'] && is_file($dumpResult['file'])) {
                $results['files_written'][] = $dumpResult['file'];
                $results['total_bytes'] += filesize($dumpResult['file']);

                // Copy to weekly/monthly targets if checkpoint date
                foreach (array_slice($targets, 1) as $extraDir) {
                    $dest = $extraDir . DIRECTORY_SEPARATOR . basename($dumpResult['file']);
                    if (@copy($dumpResult['file'], $dest)) {
                        $results['files_written'][] = $dest;
                        $results['total_bytes'] += filesize($dest);
                    }
                }
            }
        } else {
            $results['global_dump'] = [
                'success' => false,
                'method'  => 'skipped',
                'reason'  => $forcePhpOnly ? 'force_php_only flag active' : 'single-tenant filter active',
                'file'    => null,
            ];
        }

        // -------------------------------------------------------------
        // LAYER 2: Native PHP Chunked Per-Tenant JSON Snapshots
        // -------------------------------------------------------------
        $tenants = $this->fetchTargetTenants($onlyTenant);
        $existingTables = $this->pdo->query('SHOW TABLES')->fetchAll(PDO::FETCH_COLUMN) ?: [];
        $activeTables = array_values(array_intersect($this->tenantTables, $existingTables));

        foreach ($tenants as $tenant) {
            $slug = preg_replace('/[^a-z0-9_-]/', '_', strtolower((string)$tenant['subdomain'])) ?: 'school';
            $jsonFilename = "{$slug}_backup.json.gz";
            $destFile = $dailyDir . DIRECTORY_SEPARATOR . $jsonFilename;

            try {
                $tenantSummary = $this->exportTenantChunkedJson($tenant, $activeTables, $destFile, $chunkSize);
                $results['tenants_backed_up'][] = $slug;
                $results['files_written'][] = $destFile;
                $bytes = is_file($destFile) ? filesize($destFile) : 0;
                $results['total_bytes'] += $bytes;

                // Replicate to weekly / monthly targets if checkpoint
                foreach (array_slice($targets, 1) as $extraDir) {
                    $extraDest = $extraDir . DIRECTORY_SEPARATOR . $jsonFilename;
                    if (@copy($destFile, $extraDest)) {
                        $results['files_written'][] = $extraDest;
                        $results['total_bytes'] += filesize($extraDest);
                    }
                }
            } catch (Throwable $e) {
                $results['errors'][] = "Tenant [{$slug}] backup error: " . $e->getMessage();
            }
        }

        // Write backup manifest
        $manifest = [
            'lobey_os_version' => 'phase12',
            'created_at'       => date('c', $nowTs),
            'execution_date'   => $dateStr,
            'is_sunday'        => $isSunday,
            'is_first_of_month'=> $isFirstOfMonth,
            'global_dump'      => $results['global_dump'],
            'tenants_count'    => count($results['tenants_backed_up']),
            'tenants'          => $results['tenants_backed_up'],
            'files'            => array_map('basename', $results['files_written']),
            'total_bytes'      => $results['total_bytes'],
        ];

        foreach ($targets as $dir) {
            @file_put_contents(
                $dir . DIRECTORY_SEPARATOR . 'manifest.json',
                json_encode($manifest, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES)
            );
        }

        // -------------------------------------------------------------
        // LAYER 3: Strict GFS Retention Rotation
        // -------------------------------------------------------------
        $pruned = $this->rotateRetention($nowTs, $retentionDaily, $retentionWeekly, $retentionMonthly);
        $results['pruned'] = $pruned;

        return $results;
    }

    /**
     * Execute mysqldump to generate a full, compressed lobey_os.sql.gz snapshot.
     */
    public function runGlobalMysqldump(string $targetDir): array {
        if (!self::isShellExecAvailable()) {
            return [
                'success' => false,
                'method'  => 'mysqldump',
                'reason'  => 'shell_exec is disabled on this server environment.',
                'file'    => null,
            ];
        }

        $dumpBinary = self::locateMysqldump();
        if (!$dumpBinary) {
            return [
                'success' => false,
                'method'  => 'mysqldump',
                'reason'  => 'mysqldump binary not found in standard system paths.',
                'file'    => null,
            ];
        }

        $host = Env::get('DB_HOST', '127.0.0.1');
        $db   = Env::get('DB_NAME', 'lobey_os');
        $user = Env::get('DB_USER', 'root');
        $pass = Env::get('DB_PASS', '');

        $targetSqlGz = $targetDir . DIRECTORY_SEPARATOR . 'lobey_os.sql.gz';
        $tempSql = $targetDir . DIRECTORY_SEPARATOR . 'lobey_os_temp_' . uniqid() . '.sql';

        // Build command with InnoDB-safe options
        // Using temporary credentials file or arguments
        $cmd = sprintf(
            '%s --host=%s --user=%s %s --single-transaction --quick --skip-lock-tables --default-character-set=utf8mb4 %s > %s 2>&1',
            escapeshellarg($dumpBinary),
            escapeshellarg($host),
            escapeshellarg($user),
            $pass !== '' ? '--password=' . escapeshellarg($pass) : '',
            escapeshellarg($db),
            escapeshellarg($tempSql)
        );

        @shell_exec($cmd);

        if (!is_file($tempSql) || filesize($tempSql) === 0) {
            $errContent = is_file($tempSql) ? trim((string)file_get_contents($tempSql)) : 'Output file not generated';
            @unlink($tempSql);
            return [
                'success' => false,
                'method'  => 'mysqldump',
                'reason'  => "mysqldump execution failed: {$errContent}",
                'file'    => null,
            ];
        }

        // Compress to .sql.gz
        $compressed = $this->compressFileToGz($tempSql, $targetSqlGz);
        @unlink($tempSql);

        if (!$compressed || !is_file($targetSqlGz)) {
            return [
                'success' => false,
                'method'  => 'mysqldump',
                'reason'  => 'GZIP compression failed on database dump.',
                'file'    => null,
            ];
        }

        return [
            'success'    => true,
            'method'     => 'mysqldump',
            'file'       => $targetSqlGz,
            'size_bytes' => filesize($targetSqlGz),
        ];
    }

    /**
     * Chunked per-tenant JSON export written directly to a compressed GZIP stream.
     * Guarantees low memory footprint even for millions of assessment rows.
     */
    public function exportTenantChunkedJson(array $tenant, array $tables, string $destFile, int $chunkSize = 500): array {
        $tid = (string)$tenant['id'];
        $cleanTenant = $this->stripSecrets($tenant);

        // Open gzip handle directly
        $gz = gzopen($destFile, 'wb9');
        if ($gz === false) {
            throw new RuntimeException("Could not open destination GZ archive: {$destFile}");
        }

        // Write JSON header
        $header = "{\n  \"schema_ver\": \"lobey_v2\",\n  \"exported_at\": " . json_encode(date('c')) . ",\n  \"tenant\": " . json_encode($cleanTenant, JSON_UNESCAPED_SLASHES) . ",\n  \"tables\": {\n";
        gzwrite($gz, $header);

        $tableStats = [];
        $isFirstTable = true;

        foreach ($tables as $table) {
            if (!$isFirstTable) {
                gzwrite($gz, ",\n");
            }
            $isFirstTable = false;

            gzwrite($gz, "    \"{$table}\": [");

            $rowCount = 0;
            $offset = 0;
            $isFirstRow = true;

            // Stream table rows in discrete chunks (single-tenant Bursary tables have no tenant_id column)
            $hasTenantCol = \Lobey\Database\Phase16SingleTenantBursaryMigrator::columnExists($this->pdo, $table, 'tenant_id');
            while (true) {
                if ($hasTenantCol) {
                    $stmt = $this->pdo->prepare("SELECT * FROM `{$table}` WHERE tenant_id = :tid LIMIT :limit OFFSET :offset");
                    $stmt->bindValue(':tid', $tid, PDO::PARAM_STR);
                } else {
                    $stmt = $this->pdo->prepare("SELECT * FROM `{$table}` LIMIT :limit OFFSET :offset");
                }
                $stmt->bindValue(':limit', $chunkSize, PDO::PARAM_INT);
                $stmt->bindValue(':offset', $offset, PDO::PARAM_INT);
                $stmt->execute();

                $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
                if (empty($rows)) {
                    break;
                }

                foreach ($rows as $row) {
                    $cleanRow = $this->stripSecrets($row);
                    $jsonRow = json_encode($cleanRow, JSON_UNESCAPED_SLASHES);
                    if ($jsonRow === false) {
                        continue;
                    }
                    if (!$isFirstRow) {
                        gzwrite($gz, ',');
                    }
                    gzwrite($gz, "\n      " . $jsonRow);
                    $isFirstRow = false;
                    $rowCount++;
                }

                $offset += count($rows);
                if (count($rows) < $chunkSize) {
                    break;
                }
            }

            gzwrite($gz, $rowCount > 0 ? "\n    ]" : "]");
            $tableStats[$table] = $rowCount;
        }

        // Close tables object & root object
        gzwrite($gz, "\n  },\n  \"summary\": " . json_encode([
            'total_tables' => count($tables),
            'total_rows'   => array_sum($tableStats),
            'table_stats'  => $tableStats,
        ], JSON_UNESCAPED_SLASHES) . "\n}\n");

        gzclose($gz);

        return [
            'file'        => $destFile,
            'table_stats' => $tableStats,
            'total_rows'  => array_sum($tableStats),
        ];
    }

    /**
     * Strict GFS Retention Policy Rotation:
     * - daily/: retains last 7 days (deletes older than 7 days)
     * - weekly/: retains last 4 weeks (28 days)
     * - monthly/: retains last 3 months (90 days)
     *
     * Automatically executes unlink() on expired files and cleans empty directories.
     */
    public function rotateRetention(
        int $nowTs,
        int $dailyRetentionDays = 7,
        int $weeklyRetentionDays = 28,
        int $monthlyRetentionDays = 90
    ): array {
        $pruned = [];

        $rules = [
            'daily'   => $dailyRetentionDays * 86400,
            'weekly'  => $weeklyRetentionDays * 86400,
            'monthly' => $monthlyRetentionDays * 86400,
        ];

        foreach ($rules as $tier => $maxAgeSec) {
            $tierDir = $this->backupRoot . DIRECTORY_SEPARATOR . $tier;
            if (!is_dir($tierDir)) {
                continue;
            }

            $cutoffTs = $nowTs - $maxAgeSec;
            $entries = glob($tierDir . DIRECTORY_SEPARATOR . '*', GLOB_ONLYDIR) ?: [];

            foreach ($entries as $folder) {
                $base = basename($folder);
                // Check if folder matches YYYY-MM-DD
                if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $base)) {
                    continue;
                }

                $folderTs = strtotime($base);
                if ($folderTs !== false && $folderTs < $cutoffTs) {
                    $deletedFiles = [];
                    foreach (glob($folder . DIRECTORY_SEPARATOR . '*') ?: [] as $file) {
                        if (is_file($file)) {
                            @unlink($file);
                            $deletedFiles[] = basename($file);
                        }
                    }
                    @rmdir($folder);
                    $pruned[] = [
                        'tier'    => $tier,
                        'folder'  => $base,
                        'files'   => $deletedFiles,
                        'age_days'=> round(($nowTs - $folderTs) / 86400, 1),
                    ];
                }
            }
        }

        // Also prune any legacy top-level date folders in backups/ older than 7 days
        $legacyCutoff = $nowTs - ($dailyRetentionDays * 86400);
        foreach (glob($this->backupRoot . DIRECTORY_SEPARATOR . '*', GLOB_ONLYDIR) ?: [] as $topDir) {
            $base = basename($topDir);
            if (in_array($base, ['daily', 'weekly', 'monthly'], true)) {
                continue;
            }
            if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $base)) {
                continue;
            }
            $ts = strtotime($base);
            if ($ts !== false && $ts < $legacyCutoff) {
                $deletedFiles = [];
                foreach (glob($topDir . DIRECTORY_SEPARATOR . '*') ?: [] as $file) {
                    if (is_file($file)) {
                        @unlink($file);
                        $deletedFiles[] = basename($file);
                    }
                }
                @rmdir($topDir);
                $pruned[] = [
                    'tier'    => 'legacy_root',
                    'folder'  => $base,
                    'files'   => $deletedFiles,
                    'age_days'=> round(($nowTs - $ts) / 86400, 1),
                ];
            }
        }

        return $pruned;
    }

    private function fetchTargetTenants(?string $onlySubdomain = null): array {
        $sql = "SELECT * FROM tenants WHERE verification_status IN ('verified', 'suspended')";
        $params = [];
        if ($onlySubdomain !== null && $onlySubdomain !== '') {
            $sql .= " AND subdomain = :sub";
            $params[':sub'] = $onlySubdomain;
        }
        $sql .= " ORDER BY subdomain ASC";
        $stmt = $this->pdo->prepare($sql);
        $stmt->execute($params);
        return $stmt->fetchAll(PDO::FETCH_ASSOC) ?: [];
    }

    private function stripSecrets(array $row): array {
        foreach (self::SECRET_COLUMNS as $col) {
            unset($row[$col]);
        }
        return $row;
    }

    private function compressFileToGz(string $sourceFile, string $destGz): bool {
        $src = fopen($sourceFile, 'rb');
        if ($src === false) {
            return false;
        }
        $gz = gzopen($destGz, 'wb9');
        if ($gz === false) {
            fclose($src);
            return false;
        }

        while (!feof($src)) {
            $chunk = fread($src, 65536);
            if ($chunk !== false && $chunk !== '') {
                gzwrite($gz, $chunk);
            }
        }

        fclose($src);
        gzclose($gz);
        return is_file($destGz) && filesize($destGz) > 0;
    }

    private function ensureDir(string $dir): void {
        if (!is_dir($dir) && !@mkdir($dir, 0750, true) && !is_dir($dir)) {
            throw new RuntimeException("Could not create directory: {$dir}");
        }
    }
}
