<?php
declare(strict_types=1);

namespace Lobey\Modules\Migration;

use Lobey\Core\RateLimiter;
use Lobey\Database\Phase11Migrator;
use Lobey\Database\TenantDB;
use PDO;
use RuntimeException;
use Throwable;
use ZipArchive;

/**
 * Self-Service Multi-Format Tenant Data Export Service.
 * Generates strictly tenant-scoped, secret-stripped JSON archives, portable SQL dumps,
 * and multi-CSV ZIP bundles for full school data portability.
 */
class TenantExportService {
    private TenantDB $tenantDb;

    /**
     * Ordered list of tenant-scoped tables included in full exports.
     * Note: Sensitive columns are always stripped via SECRET_COLUMNS below.
     */
    public const EXPORT_TABLES = [
        'class_arms',
        'subjects',
        'students',
        'users',
        'tenant_roles',
        'staff_academic_scopes',
        'assessments',
        'attendance_logs',
        'report_card_remarks',
        'fee_structures',
        'bursary_ledger_entries',
        'cbt_exams',
        'cbt_attempts',
        'result_checker_pins',
        'student_subject_enrollments',
        'tenant_modules',
    ];

    /**
     * Columns that MUST NEVER be exported in any downloadable format.
     */
    private const SECRET_COLUMNS = [
        'password_hash',
        'offline_pin_hash',
        'encrypted_credentials',
        'verified_by_superadmin',
        'token_hash',
    ];

    public function __construct(TenantDB $tenantDb) {
        $this->tenantDb = $tenantDb;
    }

    /**
     * Collect a complete, secret-stripped snapshot of the current tenant's MySQL data.
     */
    public function collectTenantSnapshot(?array $onlyTables = null): array {
        $pdo = $this->tenantDb->getPdo();
        $tid = $this->tenantDb->getTenantId();
        Phase11Migrator::ensure($pdo);

        $tStmt = $pdo->prepare("SELECT * FROM tenants WHERE id = :tid LIMIT 1");
        $tStmt->execute([':tid' => $tid]);
        $tenantRow = $tStmt->fetch(PDO::FETCH_ASSOC);
        if (!$tenantRow) {
            throw new RuntimeException('Tenant workspace not found.', 404);
        }
        $tenantRow = $this->stripSecrets($tenantRow);

        $existingTables = $pdo->query('SHOW TABLES')->fetchAll(PDO::FETCH_COLUMN) ?: [];
        $candidateTables = $onlyTables !== null && count($onlyTables) > 0
            ? array_values(array_intersect(self::EXPORT_TABLES, $onlyTables))
            : self::EXPORT_TABLES;
        $activeTables = array_values(array_intersect($candidateTables, $existingTables));

        $tablesData = [];
        $totalRows = 0;

        foreach ($activeTables as $table) {
            if (\Lobey\Database\Phase16SingleTenantBursaryMigrator::columnExists($pdo, $table, 'tenant_id')) {
                $stmt = $pdo->prepare("SELECT * FROM `{$table}` WHERE tenant_id = :tid");
                $stmt->execute([':tid' => $tid]);
            } else {
                $stmt = $pdo->query("SELECT * FROM `{$table}`");
            }
            $rows = $stmt->fetchAll(PDO::FETCH_ASSOC) ?: [];
            $cleanRows = [];
            foreach ($rows as $row) {
                $cleanRows[] = $this->stripSecrets($row);
            }
            $tablesData[$table] = $cleanRows;
            $totalRows += count($cleanRows);
        }

        return [
            'schema_ver'  => 'lobey_v2',
            'exported_at' => date('c'),
            'tenant'      => $tenantRow,
            'tables'      => $tablesData,
            'summary'     => [
                'table_count' => count($tablesData),
                'total_rows'  => $totalRows,
            ],
        ];
    }

    /**
     * Build downloadable payload for format: json | sql | csv_zip.
     * Returns ['filename', 'mime', 'bytes', 'row_count', 'size'].
     */
    public function buildExport(string $format, bool $gzip = false, ?array $onlyTables = null, ?string $actorId = null): array {
        $fmt = strtolower(trim($format));
        if (!in_array($fmt, ['json', 'sql', 'csv_zip'], true)) {
            throw new RuntimeException('Unsupported export format. Use json, sql, or csv_zip.', 422);
        }

        $snapshot = $this->collectTenantSnapshot($onlyTables);
        $tenant = $snapshot['tenant'];
        $sub = preg_replace('/[^a-z0-9_-]/', '_', strtolower((string)($tenant['subdomain'] ?? 'school'))) ?: 'school';
        $stamp = date('Ymd_His');
        $rowCount = (int)($snapshot['summary']['total_rows'] ?? 0);

        if ($fmt === 'json') {
            $json = json_encode($snapshot, JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT);
            if ($json === false) {
                throw new RuntimeException('Failed to encode JSON export.');
            }
            $bytes = ($gzip && function_exists('gzencode')) ? (string)gzencode($json, 6) : $json;
            $ext = ($gzip && function_exists('gzencode')) ? 'json.gz' : 'json';
            $mime = ($gzip && function_exists('gzencode')) ? 'application/gzip' : 'application/json; charset=utf-8';
            $filename = "{$sub}_lobey_archive_{$stamp}.{$ext}";
        } elseif ($fmt === 'sql') {
            $sql = $this->renderSqlDump($snapshot);
            $bytes = ($gzip && function_exists('gzencode')) ? (string)gzencode($sql, 6) : $sql;
            $ext = ($gzip && function_exists('gzencode')) ? 'sql.gz' : 'sql';
            $mime = ($gzip && function_exists('gzencode')) ? 'application/gzip' : 'application/sql; charset=utf-8';
            $filename = "{$sub}_lobey_dump_{$stamp}.{$ext}";
        } else {
            $bytes = $this->buildCsvZipArchive($snapshot);
            $mime = 'application/zip';
            $filename = "{$sub}_lobey_csv_bundle_{$stamp}.zip";
        }

        $scope = ($onlyTables !== null && count($onlyTables) > 0)
            ? implode(',', array_slice($onlyTables, 0, 5))
            : 'full_workspace';

        $this->logExport($actorId, $fmt, substr($scope, 0, 64), $rowCount, strlen($bytes));

        return [
            'filename'  => $filename,
            'mime'      => $mime,
            'bytes'     => $bytes,
            'row_count' => $rowCount,
            'size'      => strlen($bytes),
        ];
    }

    /**
     * List recent export audit entries for the current tenant.
     */
    public function listExportHistory(int $limit = 20): array {
        $pdo = $this->tenantDb->getPdo();
        $tid = $this->tenantDb->getTenantId();
        Phase11Migrator::ensure($pdo);

        $safeLimit = max(1, min(100, $limit));
        $stmt = $pdo->prepare("
            SELECT l.id, l.format, l.scope, l.row_count, l.file_size_bytes, l.ip_address, l.created_at,
                   COALESCE(u.full_name, 'Administrator') AS exported_by_name
            FROM data_export_audit_logs l
            LEFT JOIN users u ON u.id = l.exported_by AND u.tenant_id = l.tenant_id
            WHERE l.tenant_id = :tid
            ORDER BY l.created_at DESC
            LIMIT {$safeLimit}
        ");
        $stmt->execute([':tid' => $tid]);
        return $stmt->fetchAll(PDO::FETCH_ASSOC) ?: [];
    }

    private function stripSecrets(array $row): array {
        foreach (self::SECRET_COLUMNS as $col) {
            unset($row[$col]);
        }
        return $row;
    }

    private function renderSqlDump(array $snapshot): string {
        $pdo = $this->tenantDb->getPdo();
        $tenant = $snapshot['tenant'];
        $sub = (string)($tenant['subdomain'] ?? 'school');
        $name = str_replace(["\r", "\n"], ' ', (string)($tenant['school_name'] ?? 'Lobey School'));
        $tid = (string)($tenant['id'] ?? '');

        $escape = static function (mixed $val) use ($pdo): string {
            if ($val === null) {
                return 'NULL';
            }
            if (is_int($val) || is_float($val)) {
                return (string)$val;
            }
            if (is_bool($val)) {
                return $val ? '1' : '0';
            }
            return $pdo->quote((string)$val);
        };

        $lines = [
            '-- ============================================================================',
            '-- Lobey OS Portable Tenant SQL Dump (Secret-Sanitized)',
            "-- School: {$name} ({$sub})",
            "-- Tenant ID: {$tid}",
            '-- Exported At: ' . ($snapshot['exported_at'] ?? date('c')),
            '-- Note: Password hashes, offline PIN hashes, and vaulted API secrets are excluded.',
            '-- ============================================================================',
            'SET NAMES utf8mb4;',
            'SET FOREIGN_KEY_CHECKS = 0;',
            '',
        ];

        // Tenant metadata row
        $tCols = array_keys($tenant);
        $tVals = array_map($escape, array_values($tenant));
        $lines[] = '-- Table: tenants (1 row)';
        $lines[] = 'REPLACE INTO `tenants` (`' . implode('`, `', $tCols) . '`) VALUES (' . implode(', ', $tVals) . ');';

        foreach ($snapshot['tables'] as $table => $rows) {
            if (empty($rows)) {
                continue;
            }
            $lines[] = '';
            $lines[] = "-- Table: {$table} (" . count($rows) . ' rows)';
            foreach ($rows as $row) {
                $cols = array_keys($row);
                $vals = array_map($escape, array_values($row));
                $lines[] = "REPLACE INTO `{$table}` (`" . implode('`, `', $cols) . '`) VALUES (' . implode(', ', $vals) . ');';
            }
        }

        $lines[] = '';
        $lines[] = 'SET FOREIGN_KEY_CHECKS = 1;';
        $lines[] = '';
        return implode("\n", $lines);
    }

    private function buildCsvZipArchive(array $snapshot): string {
        if (!class_exists('ZipArchive')) {
            throw new RuntimeException('PHP ZipArchive extension is not enabled on this server.', 500);
        }

        $tmpFile = tempnam(sys_get_temp_dir(), 'lobey_exp_');
        if ($tmpFile === false) {
            throw new RuntimeException('Could not allocate temporary file for ZIP export.', 500);
        }

        try {
            $zip = new ZipArchive();
            if ($zip->open($tmpFile, ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) {
                throw new RuntimeException('Could not initialize ZIP archive.', 500);
            }

            $manifest = [
                'schema_ver'  => $snapshot['schema_ver'],
                'exported_at' => $snapshot['exported_at'],
                'tenant'      => [
                    'id'          => $snapshot['tenant']['id'] ?? '',
                    'subdomain'   => $snapshot['tenant']['subdomain'] ?? '',
                    'school_name' => $snapshot['tenant']['school_name'] ?? '',
                ],
                'files'       => [],
            ];

            // Include school profile JSON for full portability
            $zip->addFromString('school_profile.json', json_encode($snapshot['tenant'], JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT) ?: '{}');

            foreach ($snapshot['tables'] as $table => $rows) {
                $csv = $this->rowsToCsv($rows);
                $entryName = "{$table}.csv";
                $zip->addFromString($entryName, "\xEF\xBB\xBF" . $csv);
                $manifest['files'][] = [
                    'file'  => $entryName,
                    'table' => $table,
                    'rows'  => count($rows),
                ];
            }

            $zip->addFromString('manifest.json', json_encode($manifest, JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT) ?: '{}');
            $zip->close();

            $bytes = file_get_contents($tmpFile);
            if ($bytes === false) {
                throw new RuntimeException('Could not read generated ZIP archive.', 500);
            }
            return $bytes;
        } finally {
            @unlink($tmpFile);
        }
    }

    private function rowsToCsv(array $rows): string {
        if (empty($rows)) {
            return '';
        }
        $fp = fopen('php://temp', 'r+');
        if ($fp === false) {
            return '';
        }
        $headers = array_keys($rows[0]);
        fputcsv($fp, $headers);
        foreach ($rows as $row) {
            $line = [];
            foreach ($headers as $h) {
                $v = $row[$h] ?? '';
                if (is_array($v) || is_object($v)) {
                    $v = json_encode($v, JSON_UNESCAPED_SLASHES);
                } elseif (is_bool($v)) {
                    $v = $v ? '1' : '0';
                }
                $line[] = $v === null ? '' : (string)$v;
            }
            fputcsv($fp, $line);
        }
        rewind($fp);
        $csv = stream_get_contents($fp) ?: '';
        fclose($fp);
        return $csv;
    }

    private function logExport(?string $actorId, string $format, string $scope, int $rowCount, int $sizeBytes): void {
        try {
            $pdo = $this->tenantDb->getPdo();
            $tid = $this->tenantDb->getTenantId();
            $id = self::uuidV4();
            $stmt = $pdo->prepare("
                INSERT INTO data_export_audit_logs
                    (id, tenant_id, exported_by, format, scope, row_count, file_size_bytes, ip_address)
                VALUES
                    (:id, :tid, :by, :fmt, :scope, :rows, :sz, :ip)
            ");
            $stmt->execute([
                ':id'    => $id,
                ':tid'   => $tid,
                ':by'    => ($actorId && $actorId !== 'terminal') ? $actorId : null,
                ':fmt'   => $format,
                ':scope' => $scope,
                ':rows'  => max(0, $rowCount),
                ':sz'    => max(0, $sizeBytes),
                ':ip'    => RateLimiter::clientIp(),
            ]);
        } catch (Throwable) {
            // Export audit failure should never block user download
        }
    }

    public static function uuidV4(): string {
        $bytes = random_bytes(16);
        $bytes[6] = chr((ord($bytes[6]) & 0x0f) | 0x40);
        $bytes[8] = chr((ord($bytes[8]) & 0x3f) | 0x80);
        return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($bytes), 4));
    }
}
