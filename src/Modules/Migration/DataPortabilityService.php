<?php
declare(strict_types=1);

namespace Lobey\Modules\Migration;

use Lobey\Core\RateLimiter;
use Lobey\Database\Phase11Migrator;
use Lobey\Database\TenantDB;
use PDO;
use RuntimeException;
use Throwable;

/**
 * Lobey OS — NDPA/GDPR Data Controller Portability & Streaming Export Service.
 * Under NDPA Section 38 & GDPR Article 20, the institution holds unfettered rights
 * to self-service, machine-readable institutional records.
 *
 * Implements low-memory streaming directly to php://output using unbuffered PDO queries.
 */
class DataPortabilityService {
    private TenantDB $tenantDb;

    public function __construct(TenantDB $tenantDb) {
        $this->tenantDb = $tenantDb;
    }

    public function getTenantDb(): TenantDB {
        return $this->tenantDb;
    }

    /**
     * Send standard streaming CSV download headers to the browser.
     */
    public static function sendCsvHeaders(string $filename): void {
        while (ob_get_level() > 0) {
            @ob_end_clean();
        }
        http_response_code(200);
        header('Content-Type: text/csv; charset=UTF-8');
        header('Content-Disposition: attachment; filename="' . $filename . '"');
        header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
        header('Pragma: no-cache');
        header('Expires: 0');
        header('X-Accel-Buffering: no'); // Disable web server response buffering
    }

    /**
     * Stream Complete Student Directory & Contacts (Active & Withdrawn).
     *
     * @param resource $output Stream resource (e.g. fopen('php://output', 'w'))
     * @param string|null $actorId Operator triggering the export
     * @return int Number of rows streamed
     */
    public function streamStudentDirectory($output, ?string $actorId = null): int {
        if (!is_resource($output)) {
            throw new RuntimeException('Invalid output stream resource.');
        }

        $pdo = $this->tenantDb->getPdo();
        $tid = $this->tenantDb->getTenantId();

        // Write UTF-8 BOM for Microsoft Excel / Sheets compatibility
        fwrite($output, "\xEF\xBB\xBF");

        // Write CSV Header
        fputcsv($output, [
            'Admission No',
            'First Name',
            'Last Name',
            'Gender',
            'Date of Birth',
            'Status',
            'Class Arm',
            'Section',
            'Guardian Name',
            'Guardian Phone',
            'Last Updated (ISO-8601)',
        ]);

        $sql = "
            SELECT 
                s.admission_no,
                s.first_name,
                s.last_name,
                s.gender,
                s.date_of_birth,
                s.status,
                COALESCE(NULLIF(TRIM(CONCAT(COALESCE(c.level_name, ''), ' ', COALESCE(c.arm_label, ''))), ''), 'Unassigned') AS class_name,
                COALESCE(c.stage_name, '') AS class_section,
                COALESCE(s.guardian_name, '') AS guardian_name,
                COALESCE(s.guardian_phone, '') AS guardian_phone,
                s.updated_at
            FROM students s
            LEFT JOIN class_arms c ON c.id = s.class_arm_id AND c.tenant_id = s.tenant_id
            WHERE s.tenant_id = :tid AND s.is_deleted = 0
            ORDER BY s.status ASC, c.level_name ASC, c.arm_label ASC, s.last_name ASC, s.first_name ASC
        ";

        $rowCount = 0;
        $prevBuffered = $this->setUnbuffered($pdo);

        try {
            $stmt = $pdo->prepare($sql);
            $stmt->execute([':tid' => $tid]);
            $stmt->setFetchMode(PDO::FETCH_ASSOC);

            while ($row = $stmt->fetch()) {
                $updatedIso = !empty($row['updated_at'])
                    ? date('c', (int)($row['updated_at'] / 1000))
                    : '';

                fputcsv($output, [
                    $row['admission_no'] ?? '',
                    $row['first_name'] ?? '',
                    $row['last_name'] ?? '',
                    $row['gender'] ?? '',
                    $row['date_of_birth'] ?? '',
                    strtoupper((string)($row['status'] ?? 'active')),
                    $row['class_name'] ?? 'Unassigned',
                    $row['class_section'] ?? '',
                    $row['guardian_name'] ?? '',
                    $row['guardian_phone'] ?? '',
                    $updatedIso,
                ]);

                $rowCount++;
                if ($rowCount % 100 === 0 && function_exists('flush')) {
                    @flush();
                }
            }
        } finally {
            $this->restoreBuffered($pdo, $prevBuffered);
        }

        $this->logExport($actorId, 'student_directory', $rowCount);
        return $rowCount;
    }

    /**
     * Stream Flattened Academic Broadsheet (pivoting scores_json from assessments).
     *
     * @param resource $output Stream resource
     * @param array $filters ['academic_year' => '...', 'term_label' => '...', 'class_arm_id' => '...']
     * @param string|null $actorId
     * @return int Number of rows streamed
     */
    public function streamAcademicBroadsheet($output, array $filters = [], ?string $actorId = null): int {
        if (!is_resource($output)) {
            throw new RuntimeException('Invalid output stream resource.');
        }

        $pdo = $this->tenantDb->getPdo();
        $tid = $this->tenantDb->getTenantId();

        fwrite($output, "\xEF\xBB\xBF");

        fputcsv($output, [
            'Academic Year',
            'Term',
            'Class Arm',
            'Admission No',
            'Student Name',
            'Subject Code',
            'Subject Name',
            'CA 1',
            'CA 2',
            'CA 3',
            'Exam',
            'Total Score',
            'Grade',
            'Remark',
            'Last Updated (ISO-8601)',
        ]);

        $sql = "
            SELECT 
                a.academic_year,
                a.term_label,
                COALESCE(NULLIF(TRIM(CONCAT(COALESCE(c.level_name, ''), ' ', COALESCE(c.arm_label, ''))), ''), 'Unassigned') AS class_name,
                s.admission_no,
                CONCAT(s.last_name, ' ', s.first_name) AS student_name,
                sub.code AS subject_code,
                sub.name AS subject_name,
                a.scores_json,
                a.total_score,
                a.grade_letter,
                a.remark,
                a.updated_at
            FROM assessments a
            JOIN students s ON s.id = a.student_id AND s.tenant_id = a.tenant_id
            JOIN subjects sub ON sub.id = a.subject_id AND sub.tenant_id = a.tenant_id
            LEFT JOIN class_arms c ON c.id = a.class_arm_id AND c.tenant_id = a.tenant_id
            WHERE a.tenant_id = :tid AND a.is_deleted = 0
        ";

        $params = [':tid' => $tid];
        if (!empty($filters['academic_year'])) {
            $sql .= " AND a.academic_year = :year";
            $params[':year'] = (string)$filters['academic_year'];
        }
        if (!empty($filters['term_label'])) {
            $sql .= " AND a.term_label = :term";
            $params[':term'] = (string)$filters['term_label'];
        }
        if (!empty($filters['class_arm_id'])) {
            $sql .= " AND a.class_arm_id = :cid";
            $params[':cid'] = (string)$filters['class_arm_id'];
        }

        $sql .= " ORDER BY a.academic_year DESC, a.term_label ASC, c.level_name ASC, c.arm_label ASC, s.last_name ASC, sub.name ASC";

        $rowCount = 0;
        $prevBuffered = $this->setUnbuffered($pdo);

        try {
            $stmt = $pdo->prepare($sql);
            $stmt->execute($params);
            $stmt->setFetchMode(PDO::FETCH_ASSOC);

            while ($row = $stmt->fetch()) {
                $scores = [];
                if (!empty($row['scores_json'])) {
                    $raw = is_string($row['scores_json']) ? json_decode($row['scores_json'], true) : $row['scores_json'];
                    if (is_array($raw)) {
                        $scores = $raw;
                    }
                }

                // Pivot scores_json into standard continuous assessment columns
                $ca1 = $scores['ca1'] ?? $scores['CA1'] ?? $scores['test1'] ?? $scores['ca_1'] ?? '';
                $ca2 = $scores['ca2'] ?? $scores['CA2'] ?? $scores['test2'] ?? $scores['ca_2'] ?? '';
                $ca3 = $scores['ca3'] ?? $scores['CA3'] ?? $scores['test3'] ?? $scores['ca_3'] ?? '';
                $exam = $scores['exam'] ?? $scores['Exam'] ?? $scores['exam_score'] ?? '';

                $updatedIso = !empty($row['updated_at'])
                    ? date('c', (int)($row['updated_at'] / 1000))
                    : '';

                fputcsv($output, [
                    $row['academic_year'] ?? '',
                    $row['term_label'] ?? '',
                    $row['class_name'] ?? '',
                    $row['admission_no'] ?? '',
                    $row['student_name'] ?? '',
                    $row['subject_code'] ?? '',
                    $row['subject_name'] ?? '',
                    $ca1 !== '' ? (string)$ca1 : '',
                    $ca2 !== '' ? (string)$ca2 : '',
                    $ca3 !== '' ? (string)$ca3 : '',
                    $exam !== '' ? (string)$exam : '',
                    number_format((float)($row['total_score'] ?? 0), 2, '.', ''),
                    $row['grade_letter'] ?? '',
                    $row['remark'] ?? '',
                    $updatedIso,
                ]);

                $rowCount++;
                if ($rowCount % 100 === 0 && function_exists('flush')) {
                    @flush();
                }
            }
        } finally {
            $this->restoreBuffered($pdo, $prevBuffered);
        }

        $this->logExport($actorId, 'academic_broadsheet', $rowCount);
        return $rowCount;
    }

    /**
     * Stream Immutable Bursary Ledger Financial Audit Trail with ISO-8601 timestamps.
     *
     * @param resource $output Stream resource
     * @param array $filters ['academic_year' => '...', 'term_label' => '...']
     * @param string|null $actorId
     * @return int Number of rows streamed
     */
    public function streamFinancialAuditTrail($output, array $filters = [], ?string $actorId = null): int {
        if (!is_resource($output)) {
            throw new RuntimeException('Invalid output stream resource.');
        }

        $pdo = $this->tenantDb->getPdo();
        $tid = $this->tenantDb->getTenantId();

        fwrite($output, "\xEF\xBB\xBF");

        fputcsv($output, [
            'Receipt No',
            'Date (ISO-8601)',
            'Academic Year',
            'Term',
            'Admission No',
            'Student Name',
            'Entry Type',
            'Amount (NGN)',
            'Title / Description',
            'Payment Channel',
            'External Reference',
            'Recorded By',
            'Epoch Timestamp (ms)',
        ]);

        $sql = "
            SELECT 
                b.receipt_no,
                b.academic_year,
                b.term_label,
                s.admission_no,
                CONCAT(s.last_name, ' ', s.first_name) AS student_name,
                b.entry_type,
                b.amount,
                b.title,
                b.payment_channel,
                b.external_reference,
                COALESCE(u.full_name, b.recorded_by) AS recorded_by_name,
                b.created_at_ms
            FROM bursary_ledger_entries b
            JOIN students s ON s.id = b.student_id AND s.tenant_id = b.tenant_id
            LEFT JOIN users u ON u.id = b.recorded_by AND u.tenant_id = b.tenant_id
            WHERE b.tenant_id = :tid
        ";

        $params = [':tid' => $tid];
        if (!empty($filters['academic_year'])) {
            $sql .= " AND b.academic_year = :year";
            $params[':year'] = (string)$filters['academic_year'];
        }
        if (!empty($filters['term_label'])) {
            $sql .= " AND b.term_label = :term";
            $params[':term'] = (string)$filters['term_label'];
        }

        $sql .= " ORDER BY b.created_at_ms DESC";

        $rowCount = 0;
        $prevBuffered = $this->setUnbuffered($pdo);

        try {
            $stmt = $pdo->prepare($sql);
            $stmt->execute($params);
            $stmt->setFetchMode(PDO::FETCH_ASSOC);

            while ($row = $stmt->fetch()) {
                // Convert created_at_ms (Unix epoch ms) to human-readable ISO-8601 date
                $epochMs = (int)($row['created_at_ms'] ?? 0);
                $isoDate = $epochMs > 0 ? date('c', (int)($epochMs / 1000)) : '';

                fputcsv($output, [
                    $row['receipt_no'] ?? '',
                    $isoDate,
                    $row['academic_year'] ?? '',
                    $row['term_label'] ?? '',
                    $row['admission_no'] ?? '',
                    $row['student_name'] ?? '',
                    strtoupper((string)($row['entry_type'] ?? 'credit')),
                    number_format((float)($row['amount'] ?? 0), 2, '.', ''),
                    $row['title'] ?? '',
                    strtoupper((string)($row['payment_channel'] ?? 'cash')),
                    $row['external_reference'] ?? '',
                    $row['recorded_by_name'] ?? 'System',
                    $epochMs,
                ]);

                $rowCount++;
                if ($rowCount % 100 === 0 && function_exists('flush')) {
                    @flush();
                }
            }
        } finally {
            $this->restoreBuffered($pdo, $prevBuffered);
        }

        $this->logExport($actorId, 'financial_audit_trail', $rowCount);
        return $rowCount;
    }

    private function setUnbuffered(PDO $pdo): bool {
        try {
            $prev = $pdo->getAttribute(PDO::MYSQL_ATTR_USE_BUFFERED_QUERY);
            $pdo->setAttribute(PDO::MYSQL_ATTR_USE_BUFFERED_QUERY, false);
            return (bool)$prev;
        } catch (Throwable) {
            return true;
        }
    }

    private function restoreBuffered(PDO $pdo, bool $buffered): void {
        try {
            $pdo->setAttribute(PDO::MYSQL_ATTR_USE_BUFFERED_QUERY, $buffered);
        } catch (Throwable) {
            // Driver may not support toggling
        }
    }

    private function logExport(?string $actorId, string $scope, int $rowCount): void {
        try {
            $pdo = $this->tenantDb->getPdo();
            $tid = $this->tenantDb->getTenantId();
            Phase11Migrator::ensure($pdo);

            $id = TenantExportService::uuidV4();
            $stmt = $pdo->prepare("
                INSERT INTO data_export_audit_logs
                    (id, tenant_id, exported_by, format, scope, row_count, file_size_bytes, ip_address)
                VALUES
                    (:id, :tid, :by, 'csv', :scope, :rows, 0, :ip)
            ");
            $by = ($actorId && strlen($actorId) === 36) ? $actorId : null;
            $stmt->execute([
                ':id'    => $id,
                ':tid'   => $tid,
                ':by'    => $by,
                ':scope' => substr($scope, 0, 64),
                ':rows'  => max(0, $rowCount),
                ':ip'    => RateLimiter::clientIp(),
            ]);
        } catch (Throwable) {
            // Non-blocking
        }
    }
}
