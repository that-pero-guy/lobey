<?php
declare(strict_types=1);

namespace Lobey\Database;

use PDO;
use PDOStatement;
use RuntimeException;

class TenantDB {
    private PDO $pdo;
    private string $tenantId;

    private const SYNC_TABLES = [
        'users',
        'tenant_modules',
        'class_arms',
        'subjects',
        'students',
        'assessments',
        'attendance_logs',
        'report_card_remarks',
        'cbt_exams',
        'cbt_attempts',
        'fee_structures',
        'bursary_ledger_entries',
        'bursary_document_templates',
        'terminal_devices',
    ];

    public const SINGLE_TENANT_TABLES = [
        'fee_structures',
        'bursary_ledger_entries',
        'bursary_document_templates',
    ];

    public function __construct(PDO $pdo, string $tenantId) {
        if (trim($tenantId) === '') {
            throw new RuntimeException('TenantDB requires a verified tenant_id.');
        }
        $this->pdo = $pdo;
        $this->tenantId = $tenantId;
    }

    public function getPdo(): PDO {
        return $this->pdo;
    }

    public function getTenantId(): string {
        return $this->tenantId;
    }

    /**
     * Execute a tenant-scoped prepared statement where :tid is automatically bound.
     */
    public function prepareAndExecute(string $sql, array $params = []): PDOStatement {
        if (str_contains($sql, ':tid') && !array_key_exists(':tid', $params)) {
            $params[':tid'] = $this->tenantId;
        }
        $stmt = $this->pdo->prepare($sql);
        $stmt->execute($params);
        return $stmt;
    }

    /**
     * Execute a tenant-scoped prepared query and fetch all matching records.
     */
    public function query(string $sql, array $params = []): array {
        $stmt = $this->prepareAndExecute($sql, $params);
        return $stmt->fetchAll(PDO::FETCH_ASSOC) ?: [];
    }

    /**
     * Execute a tenant-scoped prepared query and fetch the first matching record.
     */
    public function fetchOne(string $sql, array $params = []): ?array {
        $stmt = $this->prepareAndExecute($sql, $params);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        return $row ?: null;
    }

    /**
     * Execute an INSERT, UPDATE, or DELETE prepared statement and return affected rows count.
     */
    public function execute(string $sql, array $params = []): int {
        $stmt = $this->prepareAndExecute($sql, $params);
        return $stmt->rowCount();
    }

    public function beginTransaction(): bool {
        return $this->pdo->beginTransaction();
    }

    public function commit(): bool {
        return $this->pdo->commit();
    }

    public function rollBack(): bool {
        return $this->pdo->rollBack();
    }

    public function inTransaction(): bool {
        return $this->pdo->inTransaction();
    }

    public function fetchDelta(string $table, int $sinceEpochMs, int $limit = 1000): array {
        if (!in_array($table, self::SYNC_TABLES, true)) {
            throw new RuntimeException("Table '{$table}' is not registered for delta sync.");
        }

        $safeLimit = max(1, min($limit, 20000));
        if (in_array($table, self::SINGLE_TENANT_TABLES, true)) {
            Phase16SingleTenantBursaryMigrator::ensure($this->pdo);
            if ($table === 'bursary_ledger_entries') {
                $sql = "SELECT b.* FROM bursary_ledger_entries b
                        INNER JOIN students st ON st.id = b.student_id
                        WHERE st.tenant_id = :tid AND b.updated_at > :since
                        ORDER BY b.updated_at ASC LIMIT {$safeLimit}";
                $stmt = $this->pdo->prepare($sql);
                $stmt->execute([
                    ':tid'   => $this->tenantId,
                    ':since' => $sinceEpochMs,
                ]);
                return $stmt->fetchAll();
            }
            if ($table === 'fee_structures') {
                $sql = "SELECT fs.* FROM fee_structures fs
                        LEFT JOIN class_arms ca ON ca.id = fs.class_arm_id
                        WHERE (fs.class_arm_id IS NULL OR ca.tenant_id = :tid) AND fs.updated_at > :since
                        ORDER BY fs.updated_at ASC LIMIT {$safeLimit}";
                $stmt = $this->pdo->prepare($sql);
                $stmt->execute([
                    ':tid'   => $this->tenantId,
                    ':since' => $sinceEpochMs,
                ]);
                return $stmt->fetchAll();
            }
            $sql = "SELECT * FROM {$table} WHERE updated_at > :since ORDER BY updated_at ASC LIMIT {$safeLimit}";
            $stmt = $this->pdo->prepare($sql);
            $stmt->execute([':since' => $sinceEpochMs]);
            return $stmt->fetchAll();
        }

        $sql = "SELECT * FROM {$table} WHERE tenant_id = :tid AND updated_at > :since ORDER BY updated_at ASC LIMIT {$safeLimit}";
        try {
            $stmt = $this->pdo->prepare($sql);
            $stmt->execute([
                ':tid'   => $this->tenantId,
                ':since' => $sinceEpochMs,
            ]);
            return $stmt->fetchAll();
        } catch (\PDOException $e) {
            if ((string)$e->getCode() === '42S02' && Phase7Migrator::ensure($this->pdo)) {
                $stmt = $this->pdo->prepare($sql);
                $stmt->execute([
                    ':tid'   => $this->tenantId,
                    ':since' => $sinceEpochMs,
                ]);
                return $stmt->fetchAll();
            }
            throw $e;
        }
    }
}
