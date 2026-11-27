<?php
declare(strict_types=1);

namespace Lobey\Modules\Academics;

use Lobey\Core\PermissionGuard;
use Lobey\Core\PlanEntitlementGuard;
use Lobey\Database\Phase8Migrator;
use Lobey\Database\TenantDB;
use Lobey\Modules\Workflows\WorkflowEngine;
use PDO;
use RuntimeException;
use Throwable;

class SyncProcessor {
    private TenantDB $tenantDb;

    public function __construct(TenantDB $tenantDb) {
        $this->tenantDb = $tenantDb;
    }

    /**
     * Process a batch of offline-first client mutations idempotently and return server deltas.
     * Enforces granular custom-role permissions and academic data scopes via PermissionGuard.
     * Note: Uses distinct named parameters so native prepared statements (ATTR_EMULATE_PREPARES=false)
     * never raise SQLSTATE[HY093].
     */
    public function processBatch(array $mutations, int $lastSyncMs, ?array $actor = null): array {
        $pdo = $this->tenantDb->getPdo();
        $tenantId = $this->tenantDb->getTenantId();
        $serverNowMs = (int)round(microtime(true) * 1000);

        $ackIds = [];
        $errors = [];
        $emittedEvents = [];

        $checkStmt = $pdo->prepare("SELECT 1 FROM sync_mutations_log WHERE mutation_id = :mid LIMIT 1");
        $logStmt = $pdo->prepare("
            INSERT IGNORE INTO sync_mutations_log
            (mutation_id, tenant_id, user_id, module_slug, entity_table, entity_id, client_timestamp)
            VALUES (:mid, :tid, :uid, :mod, :tbl, :eid, :cts)
        ");

        // Wrap the entire incoming mutation batch in a single database transaction
        // to prevent partial commits during network/hardware interruptions and minimize disk I/O fsync overhead.
        $pdo->beginTransaction();
        try {
            foreach ($mutations as $mut) {
                $mutationId = (string)($mut['mutation_id'] ?? '');
                $entity = (string)($mut['entity_table'] ?? '');
                $entityId = (string)($mut['entity_id'] ?? '');
                $userId = (string)($mut['user_id'] ?? '');
                $moduleSlug = (string)($mut['module_slug'] ?? 'core_academics');
                $clientTs = (int)($mut['client_timestamp'] ?? $serverNowMs);
                $payload = is_array($mut['payload'] ?? null) ? $mut['payload'] : (is_array($mut['data'] ?? null) ? $mut['data'] : []);

                if ($mutationId === '' || $entity === '') {
                    continue;
                }

                // Idempotency check: duplicate mutation_id in sync_mutations_log returns ack without reprocessing or double-charging
                $checkStmt->execute([':mid' => $mutationId]);
                if ($checkStmt->fetchColumn()) {
                    $ackIds[] = $mutationId;
                    continue;
                }

                // Resolve acting user if mutation carries user_id and no session actor was supplied
                $mutActor = $actor;
                if ($mutActor === null && $userId !== '' && $userId !== 'terminal' && $userId !== 'system') {
                    $uStmt = $pdo->prepare("SELECT id, tenant_id, full_name, email, role, role_id, permissions_json, is_active FROM users WHERE id = :uid AND tenant_id = :tid AND is_deleted = 0 LIMIT 1");
                    $uStmt->execute([':uid' => $userId, ':tid' => $tenantId]);
                    $foundUser = $uStmt->fetch(PDO::FETCH_ASSOC);
                    if ($foundUser) {
                        $mutActor = $foundUser;
                    }
                }

                // Granular Role & Academic Scope Guard (rejects unauthorized mutations with audit log)
                $guard = PermissionGuard::validateSyncMutation($pdo, $tenantId, $mutActor, $entity, $payload, $mutationId);
                if (!$guard['allowed']) {
                    $errors[] = [
                        'mutation_id'  => $mutationId,
                        'entity_table' => $entity,
                        'code'         => 'PERMISSION_DENIED',
                        'message'      => $guard['reason'],
                    ];
                    continue;
                }

                // Plan Entitlement & App Installation Guard for Optional Modules
                $entityModuleMap = [
                    'fee_structures'         => 'bursary_ledger',
                    'bursary_ledger_entries' => 'bursary_ledger',
                    'cbt_exams'              => 'cbt_exams',
                    'cbt_attempts'           => 'cbt_exams',
                ];
                if (isset($entityModuleMap[$entity])) {
                    $modAccess = PlanEntitlementGuard::checkModuleAccess($pdo, $tenantId, $entityModuleMap[$entity]);
                    if (!$modAccess['allowed']) {
                        $errors[] = [
                            'mutation_id'  => $mutationId,
                            'entity_table' => $entity,
                            'code'         => $modAccess['code'] ?? 'MODULE_REVOKED',
                            'message'      => $modAccess['reason'] ?? 'Required app is uninstalled or revoked due to plan expiration.',
                        ];
                        continue;
                    }
                }

                switch ($entity) {
                    case 'class_arms':
                        $this->upsertClassArm($pdo, $tenantId, $payload, $clientTs, $serverNowMs);
                        break;
                    case 'subjects':
                        $this->upsertSubject($pdo, $tenantId, $payload, $clientTs, $serverNowMs);
                        break;
                    case 'students':
                        $this->upsertStudent($pdo, $tenantId, $payload, $clientTs, $serverNowMs);
                        $emittedEvents[] = ['name' => 'student.created', 'payload' => $payload, 'actor' => $userId];
                        break;
                    case 'assessments':
                        $this->upsertAssessment($pdo, $tenantId, $payload, $userId, $clientTs, $serverNowMs);
                        break;
                    case 'attendance_logs':
                        $this->upsertAttendance($pdo, $tenantId, $payload, $userId, $clientTs, $serverNowMs);
                        if (($payload['status'] ?? '') === 'absent') {
                            $emittedEvents[] = ['name' => 'attendance.absent', 'payload' => $payload, 'actor' => $userId];
                        }
                        break;
                    case 'report_card_remarks':
                        $this->upsertReportCardRemark($pdo, $tenantId, $payload, $userId, $clientTs, $serverNowMs);
                        break;
                    case 'cbt_exams':
                        $this->upsertCbtExam($pdo, $tenantId, $payload, $userId, $clientTs, $serverNowMs);
                        break;
                    case 'cbt_attempts':
                        $this->upsertCbtAttempt($pdo, $tenantId, $payload, $clientTs, $serverNowMs);
                        break;
                    case 'fee_structures':
                        $this->upsertFeeStructure($pdo, $tenantId, $payload, $clientTs, $serverNowMs);
                        break;
                    case 'bursary_ledger_entries':
                        $this->insertImmutableLedgerEntry($pdo, $tenantId, $payload, $userId, $clientTs, $serverNowMs);
                        if (($payload['entry_type'] ?? '') === 'credit') {
                            $emittedEvents[] = ['name' => 'bursary.receipt_minted', 'payload' => $payload, 'actor' => $userId];
                        }
                        break;
                    case 'terminal_devices':
                        $this->upsertTerminalDevice($pdo, $tenantId, $payload, $userId, $clientTs, $serverNowMs);
                        break;
                    case 'terminal_audit_logs':
                        $this->insertTerminalAuditLog($pdo, $tenantId, $payload, $userId, $clientTs);
                        break;
                    default:
                        throw new RuntimeException("Unsupported sync entity: {$entity}");
                }

                $logStmt->execute([
                    ':mid' => $mutationId,
                    ':tid' => $tenantId,
                    ':uid' => $userId !== '' ? $userId : 'system',
                    ':mod' => $moduleSlug,
                    ':tbl' => $entity,
                    ':eid' => $entityId !== '' ? $entityId : (string)($payload['id'] ?? $mutationId),
                    ':cts' => $clientTs,
                ]);

                $ackIds[] = $mutationId;
            }
            $pdo->commit();

            // Asynchronously/sequentially trigger active tenant workflows
            if (!empty($emittedEvents)) {
                try {
                    $wfEngine = new WorkflowEngine($pdo);
                    foreach ($emittedEvents as $ev) {
                        $wfEngine->dispatchEvent($tenantId, $ev['name'], $ev['payload'], $ev['actor']);
                    }
                } catch (Throwable $e) {
                    error_log('Workflow dispatch error: ' . $e->getMessage());
                }
            }
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            $errors[] = [
                'mutation_id'  => $mutationId ?? '',
                'entity_table' => $entity ?? '',
                'message'      => $e->getMessage(),
            ];
        }

        return [
            'status'           => empty($errors) ? 'ok' : 'partial',
            'server_time_ms'   => $serverNowMs,
            'ack_mutation_ids' => $ackIds,
            'errors'           => $errors,
            'deltas'           => [
                'class_arms'             => $this->tenantDb->fetchDelta('class_arms', $lastSyncMs),
                'subjects'               => $this->tenantDb->fetchDelta('subjects', $lastSyncMs),
                'students'               => $this->tenantDb->fetchDelta('students', $lastSyncMs),
                'assessments'            => $this->tenantDb->fetchDelta('assessments', $lastSyncMs),
                'attendance_logs'        => $this->tenantDb->fetchDelta('attendance_logs', $lastSyncMs),
                'report_card_remarks'    => $this->tenantDb->fetchDelta('report_card_remarks', $lastSyncMs),
                'cbt_exams'              => $this->tenantDb->fetchDelta('cbt_exams', $lastSyncMs),
                'cbt_attempts'           => $this->tenantDb->fetchDelta('cbt_attempts', $lastSyncMs),
                'fee_structures'         => $this->tenantDb->fetchDelta('fee_structures', $lastSyncMs),
                'bursary_ledger_entries' => $this->tenantDb->fetchDelta('bursary_ledger_entries', $lastSyncMs),
                'terminal_devices'       => $this->tenantDb->fetchDelta('terminal_devices', $lastSyncMs),
            ],
        ];
    }

    private function upsertClassArm(PDO $pdo, string $tenantId, array $d, int $clientTs, int $serverNowMs): void {
        $stmt = $pdo->prepare("
            INSERT INTO class_arms (id, tenant_id, stage_name, level_name, arm_label, capacity, updated_at, is_deleted)
            VALUES (:id, :tid, :stage, :lvl, :arm, :cap, :now1, :del)
            ON DUPLICATE KEY UPDATE
                stage_name = IF(tenant_id = :tid1 AND :cts1 >= updated_at, VALUES(stage_name), stage_name),
                level_name = IF(tenant_id = :tid2 AND :cts2 >= updated_at, VALUES(level_name), level_name),
                arm_label  = IF(tenant_id = :tid3 AND :cts3 >= updated_at, VALUES(arm_label), arm_label),
                capacity   = IF(tenant_id = :tid4 AND :cts4 >= updated_at, VALUES(capacity), capacity),
                is_deleted = IF(tenant_id = :tid5 AND :cts5 >= updated_at, VALUES(is_deleted), is_deleted),
                updated_at = IF(tenant_id = :tid6, GREATEST(updated_at, :now2), updated_at)
        ");
        $stmt->execute([
            ':id'    => (string)$d['id'],
            ':tid'   => $tenantId,
            ':stage' => (string)($d['stage_name'] ?? 'General'),
            ':lvl'   => (string)$d['level_name'],
            ':arm'   => (string)($d['arm_label'] ?? 'A'),
            ':cap'   => (int)($d['capacity'] ?? 40),
            ':now1'  => $serverNowMs,
            ':now2'  => $serverNowMs,
            ':del'   => (int)($d['is_deleted'] ?? 0),
            ':tid1'  => $tenantId, ':tid2' => $tenantId, ':tid3' => $tenantId,
            ':tid4'  => $tenantId, ':tid5' => $tenantId, ':tid6' => $tenantId,
            ':cts1'  => $clientTs, ':cts2' => $clientTs, ':cts3' => $clientTs,
            ':cts4'  => $clientTs, ':cts5' => $clientTs,
        ]);
    }

    private function upsertSubject(PDO $pdo, string $tenantId, array $d, int $clientTs, int $serverNowMs): void {
        $stmt = $pdo->prepare("
            INSERT INTO subjects (id, tenant_id, code, name, stage_scope, updated_at, is_deleted)
            VALUES (:id, :tid, :code, :name, :scope, :now1, :del)
            ON DUPLICATE KEY UPDATE
                name        = IF(tenant_id = :tid1 AND :cts1 >= updated_at, VALUES(name), name),
                stage_scope = IF(tenant_id = :tid2 AND :cts2 >= updated_at, VALUES(stage_scope), stage_scope),
                is_deleted  = IF(tenant_id = :tid3 AND :cts3 >= updated_at, VALUES(is_deleted), is_deleted),
                updated_at  = IF(tenant_id = :tid4, GREATEST(updated_at, :now2), updated_at)
        ");
        $stmt->execute([
            ':id'    => (string)$d['id'],
            ':tid'   => $tenantId,
            ':code'  => strtoupper(trim((string)$d['code'])),
            ':name'  => trim((string)$d['name']),
            ':scope' => (string)($d['stage_scope'] ?? 'ALL'),
            ':now1'  => $serverNowMs,
            ':now2'  => $serverNowMs,
            ':del'   => (int)($d['is_deleted'] ?? 0),
            ':tid1'  => $tenantId, ':tid2' => $tenantId, ':tid3' => $tenantId, ':tid4' => $tenantId,
            ':cts1'  => $clientTs, ':cts2' => $clientTs, ':cts3' => $clientTs,
        ]);
    }

    private function upsertStudent(PDO $pdo, string $tenantId, array $d, int $clientTs, int $serverNowMs): void {
        $stmt = $pdo->prepare("
            INSERT INTO students
            (id, tenant_id, admission_no, first_name, last_name, gender, date_of_birth, class_arm_id, guardian_name, guardian_phone, status, updated_at, is_deleted)
            VALUES (:id, :tid, :adm, :fn, :ln, :gen, :dob, :cid, :gn, :gp, :st, :now1, :del)
            ON DUPLICATE KEY UPDATE
                first_name     = IF(tenant_id = :tid1 AND :cts1 >= updated_at, VALUES(first_name), first_name),
                last_name      = IF(tenant_id = :tid2 AND :cts2 >= updated_at, VALUES(last_name), last_name),
                gender         = IF(tenant_id = :tid3 AND :cts3 >= updated_at, VALUES(gender), gender),
                date_of_birth  = IF(tenant_id = :tid4 AND :cts4 >= updated_at, VALUES(date_of_birth), date_of_birth),
                class_arm_id   = IF(tenant_id = :tid5 AND :cts5 >= updated_at, VALUES(class_arm_id), class_arm_id),
                guardian_name  = IF(tenant_id = :tid6 AND :cts6 >= updated_at, VALUES(guardian_name), guardian_name),
                guardian_phone = IF(tenant_id = :tid7 AND :cts7 >= updated_at, VALUES(guardian_phone), guardian_phone),
                status         = IF(tenant_id = :tid8 AND :cts8 >= updated_at, VALUES(status), status),
                is_deleted     = IF(tenant_id = :tid9 AND :cts9 >= updated_at, VALUES(is_deleted), is_deleted),
                updated_at     = IF(tenant_id = :tid10, GREATEST(updated_at, :now2), updated_at)
        ");
        $stmt->execute([
            ':id'   => (string)$d['id'],
            ':tid'  => $tenantId,
            ':adm'  => (string)$d['admission_no'],
            ':fn'   => (string)$d['first_name'],
            ':ln'   => (string)$d['last_name'],
            ':gen'  => ($d['gender'] ?? 'M') === 'F' ? 'F' : 'M',
            ':dob'  => !empty($d['date_of_birth']) ? (string)$d['date_of_birth'] : null,
            ':cid'  => (string)($d['class_arm_id'] ?? ''),
            ':gn'   => isset($d['guardian_name']) && $d['guardian_name'] !== '' ? (string)$d['guardian_name'] : null,
            ':gp'   => isset($d['guardian_phone']) && $d['guardian_phone'] !== '' ? (string)$d['guardian_phone'] : null,
            ':st'   => (string)($d['status'] ?? 'active'),
            ':now1' => $serverNowMs,
            ':now2' => $serverNowMs,
            ':del'  => (int)($d['is_deleted'] ?? 0),
            ':tid1' => $tenantId, ':tid2' => $tenantId, ':tid3' => $tenantId, ':tid4' => $tenantId, ':tid5' => $tenantId,
            ':tid6' => $tenantId, ':tid7' => $tenantId, ':tid8' => $tenantId, ':tid9' => $tenantId, ':tid10' => $tenantId,
            ':cts1' => $clientTs, ':cts2' => $clientTs, ':cts3' => $clientTs, ':cts4' => $clientTs, ':cts5' => $clientTs,
            ':cts6' => $clientTs, ':cts7' => $clientTs, ':cts8' => $clientTs, ':cts9' => $clientTs,
        ]);
    }

    private function upsertAssessment(PDO $pdo, string $tenantId, array $d, string $userId, int $clientTs, int $serverNowMs): void {
        $stmt = $pdo->prepare("
            INSERT INTO assessments
            (id, tenant_id, student_id, class_arm_id, subject_id, academic_year, term_label, scores_json, total_score, grade_letter, remark, recorded_by, updated_at, is_deleted)
            VALUES (:id, :tid, :sid, :cid, :sub, :yr, :term, :scores, :total, :grade, :rem, :rec, :now1, :del)
            ON DUPLICATE KEY UPDATE
                scores_json  = IF(tenant_id = :tid1 AND :cts1 >= updated_at, VALUES(scores_json), scores_json),
                total_score  = IF(tenant_id = :tid2 AND :cts2 >= updated_at, VALUES(total_score), total_score),
                grade_letter = IF(tenant_id = :tid3 AND :cts3 >= updated_at, VALUES(grade_letter), grade_letter),
                remark       = IF(tenant_id = :tid4 AND :cts4 >= updated_at, VALUES(remark), remark),
                is_deleted   = IF(tenant_id = :tid5 AND :cts5 >= updated_at, VALUES(is_deleted), is_deleted),
                updated_at   = IF(tenant_id = :tid6, GREATEST(updated_at, :now2), updated_at)
        ");
        $stmt->execute([
            ':id'     => (string)$d['id'],
            ':tid'    => $tenantId,
            ':sid'    => (string)$d['student_id'],
            ':cid'    => (string)$d['class_arm_id'],
            ':sub'    => (string)$d['subject_id'],
            ':yr'     => (string)$d['academic_year'],
            ':term'   => (string)$d['term_label'],
            ':scores' => is_string($d['scores_json'] ?? null) ? $d['scores_json'] : json_encode($d['scores_json'] ?? []),
            ':total'  => (float)($d['total_score'] ?? 0),
            ':grade'  => isset($d['grade_letter']) ? (string)$d['grade_letter'] : null,
            ':rem'    => isset($d['remark']) ? (string)$d['remark'] : null,
            ':rec'    => (string)($d['recorded_by'] ?? ($userId !== '' ? $userId : 'system')),
            ':now1'   => $serverNowMs,
            ':now2'   => $serverNowMs,
            ':del'    => (int)($d['is_deleted'] ?? 0),
            ':tid1'   => $tenantId, ':tid2' => $tenantId, ':tid3' => $tenantId,
            ':tid4'   => $tenantId, ':tid5' => $tenantId, ':tid6' => $tenantId,
            ':cts1'   => $clientTs, ':cts2' => $clientTs, ':cts3' => $clientTs,
            ':cts4'   => $clientTs, ':cts5' => $clientTs,
        ]);
    }

    private function upsertAttendance(PDO $pdo, string $tenantId, array $d, string $userId, int $clientTs, int $serverNowMs): void {
        $stmt = $pdo->prepare("
            INSERT INTO attendance_logs
            (id, tenant_id, student_id, class_arm_id, attendance_date, status, recorded_by, updated_at, is_deleted)
            VALUES (:id, :tid, :sid, :cid, :dt, :st, :rec, :now1, :del)
            ON DUPLICATE KEY UPDATE
                status     = IF(tenant_id = :tid1 AND :cts1 >= updated_at, VALUES(status), status),
                is_deleted = IF(tenant_id = :tid2 AND :cts2 >= updated_at, VALUES(is_deleted), is_deleted),
                updated_at = IF(tenant_id = :tid3, GREATEST(updated_at, :now2), updated_at)
        ");
        $stmt->execute([
            ':id'   => (string)$d['id'],
            ':tid'  => $tenantId,
            ':sid'  => (string)$d['student_id'],
            ':cid'  => (string)$d['class_arm_id'],
            ':dt'   => (string)$d['attendance_date'],
            ':st'   => (string)($d['status'] ?? 'present'),
            ':rec'  => (string)($d['recorded_by'] ?? ($userId !== '' ? $userId : 'system')),
            ':now1' => $serverNowMs,
            ':now2' => $serverNowMs,
            ':del'  => (int)($d['is_deleted'] ?? 0),
            ':tid1' => $tenantId, ':tid2' => $tenantId, ':tid3' => $tenantId,
            ':cts1' => $clientTs, ':cts2' => $clientTs,
        ]);
    }

    private function upsertFeeStructure(PDO $pdo, string $tenantId, array $d, int $clientTs, int $serverNowMs): void {
        Phase8Migrator::ensure($pdo);
        $allowedCats = ['tuition', 'levy', 'exam', 'boarding', 'transport', 'uniform_books', 'ict_lab', 'other'];
        $rawCat = strtolower(trim((string)($d['category'] ?? 'tuition')));
        $cat = in_array($rawCat, $allowedCats, true) ? $rawCat : 'tuition';
        $dueDate = !empty($d['due_date']) && preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)$d['due_date']) ? (string)$d['due_date'] : null;

        $stmt = $pdo->prepare("
            INSERT INTO fee_structures
                (id, tenant_id, class_arm_id, academic_year, term_label, title, amount, category, fee_code, is_mandatory, due_date, late_fee_amount, discount_pct, notes, updated_at, is_deleted)
            VALUES
                (:id, :tid, :cid, :yr, :term, :title, :amt, :cat, :fcode, :mand, :due, :late, :disc, :notes, :now1, :del)
            ON DUPLICATE KEY UPDATE
                class_arm_id    = IF(tenant_id = :tid0 AND :cts0 >= updated_at, VALUES(class_arm_id), class_arm_id),
                title           = IF(tenant_id = :tid1 AND :cts1 >= updated_at, VALUES(title), title),
                amount          = IF(tenant_id = :tid2 AND :cts2 >= updated_at, VALUES(amount), amount),
                category        = IF(tenant_id = :tid5 AND :cts5 >= updated_at, VALUES(category), category),
                fee_code        = IF(tenant_id = :tid6 AND :cts6 >= updated_at, VALUES(fee_code), fee_code),
                is_mandatory    = IF(tenant_id = :tid7 AND :cts7 >= updated_at, VALUES(is_mandatory), is_mandatory),
                due_date        = IF(tenant_id = :tid8 AND :cts8 >= updated_at, VALUES(due_date), due_date),
                late_fee_amount = IF(tenant_id = :tid9 AND :cts9 >= updated_at, VALUES(late_fee_amount), late_fee_amount),
                discount_pct    = IF(tenant_id = :tid10 AND :cts10 >= updated_at, VALUES(discount_pct), discount_pct),
                notes           = IF(tenant_id = :tid11 AND :cts11 >= updated_at, VALUES(notes), notes),
                is_deleted      = IF(tenant_id = :tid3 AND :cts3 >= updated_at, VALUES(is_deleted), is_deleted),
                updated_at      = IF(tenant_id = :tid4, GREATEST(updated_at, :now2), updated_at)
        ");
        $stmt->execute([
            ':id'    => (string)$d['id'],
            ':tid'   => $tenantId,
            ':cid'   => !empty($d['class_arm_id']) ? (string)$d['class_arm_id'] : null,
            ':yr'    => (string)$d['academic_year'],
            ':term'  => (string)$d['term_label'],
            ':title' => (string)$d['title'],
            ':amt'   => (float)$d['amount'],
            ':cat'   => $cat,
            ':fcode' => !empty($d['fee_code']) ? substr(trim((string)$d['fee_code']), 0, 32) : null,
            ':mand'  => array_key_exists('is_mandatory', $d) ? (!empty($d['is_mandatory']) ? 1 : 0) : 1,
            ':due'   => $dueDate,
            ':late'  => max(0.0, (float)($d['late_fee_amount'] ?? 0)),
            ':disc'  => max(0.0, min(100.0, (float)($d['discount_pct'] ?? 0))),
            ':notes' => !empty($d['notes']) ? substr(trim((string)$d['notes']), 0, 255) : null,
            ':now1'  => $serverNowMs,
            ':now2'  => $serverNowMs,
            ':del'   => (int)($d['is_deleted'] ?? 0),
            ':tid0'  => $tenantId, ':tid1' => $tenantId, ':tid2' => $tenantId, ':tid3' => $tenantId, ':tid4' => $tenantId,
            ':tid5'  => $tenantId, ':tid6' => $tenantId, ':tid7' => $tenantId, ':tid8' => $tenantId, ':tid9' => $tenantId,
            ':tid10' => $tenantId, ':tid11' => $tenantId,
            ':cts0'  => $clientTs, ':cts1' => $clientTs, ':cts2' => $clientTs, ':cts3' => $clientTs,
            ':cts5'  => $clientTs, ':cts6' => $clientTs, ':cts7' => $clientTs, ':cts8' => $clientTs,
            ':cts9'  => $clientTs, ':cts10' => $clientTs, ':cts11' => $clientTs,
        ]);
    }

    private function insertImmutableLedgerEntry(PDO $pdo, string $tenantId, array $d, string $userId, int $clientTs, int $serverNowMs): void {
        Phase8Migrator::ensure($pdo);
        $dueDate = !empty($d['due_date']) && preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)$d['due_date']) ? (string)$d['due_date'] : null;
        // Append-only: INSERT IGNORE guarantees financial entries are never mutated once written
        $stmt = $pdo->prepare("
            INSERT IGNORE INTO bursary_ledger_entries
            (id, tenant_id, student_id, entry_type, amount, academic_year, term_label, title, receipt_no, invoice_no, due_date, fee_category, payment_channel, external_reference, recorded_by, created_at_ms, updated_at)
            VALUES (:id, :tid, :sid, :etype, :amt, :yr, :term, :title, :rct, :inv, :due, :fcat, :chan, :ref, :rec, :cts, :now)
        ");
        $stmt->execute([
            ':id'    => (string)$d['id'],
            ':tid'   => $tenantId,
            ':sid'   => (string)$d['student_id'],
            ':etype' => ($d['entry_type'] ?? 'debit') === 'credit' ? 'credit' : 'debit',
            ':amt'   => (float)$d['amount'],
            ':yr'    => (string)$d['academic_year'],
            ':term'  => (string)$d['term_label'],
            ':title' => (string)$d['title'],
            ':rct'   => !empty($d['receipt_no']) ? (string)$d['receipt_no'] : null,
            ':inv'   => !empty($d['invoice_no']) ? substr(trim((string)$d['invoice_no']), 0, 48) : null,
            ':due'   => $dueDate,
            ':fcat'  => !empty($d['fee_category']) ? substr(trim((string)$d['fee_category']), 0, 40) : null,
            ':chan'  => (string)($d['payment_channel'] ?? 'cash'),
            ':ref'   => !empty($d['external_reference']) ? (string)$d['external_reference'] : null,
            ':rec'   => (string)($d['recorded_by'] ?? ($userId !== '' ? $userId : 'system')),
            ':cts'   => (int)($d['created_at_ms'] ?? $clientTs),
            ':now'   => $serverNowMs,
        ]);
    }

    private function upsertTerminalDevice(PDO $pdo, string $tenantId, array $d, string $userId, int $clientTs, int $serverNowMs): void {
        $stmt = $pdo->prepare("
            INSERT INTO terminal_devices
            (id, tenant_id, device_fingerprint, device_label, is_authorized, registered_by, last_seen_at, updated_at, is_deleted)
            VALUES (:id, :tid, :fp, :lbl, :auth, :reg, :seen, :now1, :del)
            ON DUPLICATE KEY UPDATE
                device_label  = IF(tenant_id = :tid1 AND :cts1 >= updated_at, VALUES(device_label), device_label),
                is_authorized = IF(tenant_id = :tid2 AND :cts2 >= updated_at, VALUES(is_authorized), is_authorized),
                last_seen_at  = IF(tenant_id = :tid3, GREATEST(last_seen_at, VALUES(last_seen_at)), last_seen_at),
                is_deleted    = IF(tenant_id = :tid4 AND :cts3 >= updated_at, VALUES(is_deleted), is_deleted),
                updated_at    = IF(tenant_id = :tid5, GREATEST(updated_at, :now2), updated_at)
        ");
        $stmt->execute([
            ':id'   => (string)$d['id'],
            ':tid'  => $tenantId,
            ':fp'   => (string)$d['device_fingerprint'],
            ':lbl'  => (string)($d['device_label'] ?? 'Shared Terminal'),
            ':auth' => (int)($d['is_authorized'] ?? 1),
            ':reg'  => (string)($d['registered_by'] ?? ($userId !== '' ? $userId : 'system')),
            ':seen' => (int)($d['last_seen_at'] ?? $clientTs),
            ':now1' => $serverNowMs,
            ':now2' => $serverNowMs,
            ':del'  => (int)($d['is_deleted'] ?? 0),
            ':tid1' => $tenantId, ':tid2' => $tenantId, ':tid3' => $tenantId, ':tid4' => $tenantId, ':tid5' => $tenantId,
            ':cts1' => $clientTs, ':cts2' => $clientTs, ':cts3' => $clientTs,
        ]);
    }

    private function insertTerminalAuditLog(PDO $pdo, string $tenantId, array $d, string $userId, int $clientTs): void {
        $stmt = $pdo->prepare("
            INSERT IGNORE INTO terminal_audit_logs
            (id, tenant_id, terminal_device_id, user_id, event_type, occurred_at_ms)
            VALUES (:id, :tid, :dev, :uid, :ev, :ts)
        ");
        $stmt->execute([
            ':id'  => (string)$d['id'],
            ':tid' => $tenantId,
            ':dev' => !empty($d['terminal_device_id']) ? (string)$d['terminal_device_id'] : null,
            ':uid' => (string)($d['user_id'] ?? $userId),
            ':ev'  => (string)($d['event_type'] ?? 'pin_unlock'),
            ':ts'  => (int)($d['occurred_at_ms'] ?? $clientTs),
        ]);
    }

    private function upsertReportCardRemark(PDO $pdo, string $tenantId, array $d, string $userId, int $clientTs, int $serverNowMs): void {
        $stmt = $pdo->prepare("
            INSERT INTO report_card_remarks
            (id, tenant_id, student_id, class_arm_id, academic_year, term_label, teacher_remark, principal_remark, updated_by, updated_at, is_deleted)
            VALUES (:id, :tid, :sid, :cid, :yr, :term, :trem, :prem, :uby, :now1, :del)
            ON DUPLICATE KEY UPDATE
                teacher_remark   = IF(tenant_id = :tid1 AND :cts1 >= updated_at, VALUES(teacher_remark), teacher_remark),
                principal_remark = IF(tenant_id = :tid2 AND :cts2 >= updated_at, VALUES(principal_remark), principal_remark),
                updated_by       = IF(tenant_id = :tid3 AND :cts3 >= updated_at, VALUES(updated_by), updated_by),
                is_deleted       = IF(tenant_id = :tid4 AND :cts4 >= updated_at, VALUES(is_deleted), is_deleted),
                updated_at       = IF(tenant_id = :tid5, GREATEST(updated_at, :now2), updated_at)
        ");
        $stmt->execute([
            ':id'   => (string)$d['id'],
            ':tid'  => $tenantId,
            ':sid'  => (string)$d['student_id'],
            ':cid'  => (string)$d['class_arm_id'],
            ':yr'   => (string)$d['academic_year'],
            ':term' => (string)$d['term_label'],
            ':trem' => isset($d['teacher_remark']) ? (string)$d['teacher_remark'] : null,
            ':prem' => isset($d['principal_remark']) ? (string)$d['principal_remark'] : null,
            ':uby'  => (string)($d['updated_by'] ?? ($userId !== '' ? $userId : 'system')),
            ':now1' => $serverNowMs,
            ':now2' => $serverNowMs,
            ':del'  => (int)($d['is_deleted'] ?? 0),
            ':tid1' => $tenantId, ':tid2' => $tenantId, ':tid3' => $tenantId, ':tid4' => $tenantId, ':tid5' => $tenantId,
            ':cts1' => $clientTs, ':cts2' => $clientTs, ':cts3' => $clientTs, ':cts4' => $clientTs,
        ]);
    }

    private function upsertCbtExam(PDO $pdo, string $tenantId, array $d, string $userId, int $clientTs, int $serverNowMs): void {
        $status = in_array($d['status'] ?? 'draft', ['draft', 'published', 'closed'], true) ? (string)$d['status'] : 'draft';
        $stmt = $pdo->prepare("
            INSERT INTO cbt_exams
            (id, tenant_id, title, class_arm_id, subject_id, academic_year, term_label, assessment_column_key, max_gradebook_score, duration_minutes, randomize_questions, status, questions_json, created_by, updated_at, is_deleted)
            VALUES (:id, :tid, :title, :cid, :sub, :yr, :term, :col, :mgs, :dur, :rand, :st, :qjson, :cby, :now1, :del)
            ON DUPLICATE KEY UPDATE
                title                 = IF(tenant_id = :tid1 AND :cts1 >= updated_at, VALUES(title), title),
                assessment_column_key = IF(tenant_id = :tid2 AND :cts2 >= updated_at, VALUES(assessment_column_key), assessment_column_key),
                max_gradebook_score   = IF(tenant_id = :tid3 AND :cts3 >= updated_at, VALUES(max_gradebook_score), max_gradebook_score),
                duration_minutes      = IF(tenant_id = :tid4 AND :cts4 >= updated_at, VALUES(duration_minutes), duration_minutes),
                randomize_questions   = IF(tenant_id = :tid5 AND :cts5 >= updated_at, VALUES(randomize_questions), randomize_questions),
                status                = IF(tenant_id = :tid6 AND :cts6 >= updated_at, VALUES(status), status),
                questions_json        = IF(tenant_id = :tid7 AND :cts7 >= updated_at, VALUES(questions_json), questions_json),
                is_deleted            = IF(tenant_id = :tid8 AND :cts8 >= updated_at, VALUES(is_deleted), is_deleted),
                updated_at            = IF(tenant_id = :tid9, GREATEST(updated_at, :now2), updated_at)
        ");
        $stmt->execute([
            ':id'    => (string)$d['id'],
            ':tid'   => $tenantId,
            ':title' => (string)$d['title'],
            ':cid'   => (string)$d['class_arm_id'],
            ':sub'   => (string)$d['subject_id'],
            ':yr'    => (string)($d['academic_year'] ?? '2026/2027'),
            ':term'  => (string)($d['term_label'] ?? 'First Term'),
            ':col'   => (string)($d['assessment_column_key'] ?? 'exam'),
            ':mgs'   => (float)($d['max_gradebook_score'] ?? 60),
            ':dur'   => max(1, (int)($d['duration_minutes'] ?? 30)),
            ':rand'  => !empty($d['randomize_questions']) ? 1 : 0,
            ':st'    => $status,
            ':qjson' => is_string($d['questions_json'] ?? null) ? $d['questions_json'] : json_encode($d['questions_json'] ?? []),
            ':cby'   => (string)($d['created_by'] ?? ($userId !== '' ? $userId : 'system')),
            ':now1'  => $serverNowMs,
            ':now2'  => $serverNowMs,
            ':del'   => (int)($d['is_deleted'] ?? 0),
            ':tid1'  => $tenantId, ':tid2' => $tenantId, ':tid3' => $tenantId, ':tid4' => $tenantId, ':tid5' => $tenantId,
            ':tid6'  => $tenantId, ':tid7' => $tenantId, ':tid8' => $tenantId, ':tid9' => $tenantId,
            ':cts1'  => $clientTs, ':cts2' => $clientTs, ':cts3' => $clientTs, ':cts4' => $clientTs,
            ':cts5'  => $clientTs, ':cts6' => $clientTs, ':cts7' => $clientTs, ':cts8' => $clientTs,
        ]);
    }

    private function upsertCbtAttempt(PDO $pdo, string $tenantId, array $d, int $clientTs, int $serverNowMs): void {
        $status = in_array($d['status'] ?? 'submitted', ['in_progress', 'submitted', 'synced_to_gradebook'], true)
            ? (string)$d['status']
            : 'submitted';
        $stmt = $pdo->prepare("
            INSERT INTO cbt_attempts
            (id, tenant_id, exam_id, student_id, answers_json, objective_score, manual_score, max_score, scaled_score, started_at_ms, submitted_at_ms, status, updated_at, is_deleted)
            VALUES (:id, :tid, :eid, :sid, :ans, :oscore, :mscore, :maxs, :scaled, :start, :sub, :st, :now1, :del)
            ON DUPLICATE KEY UPDATE
                answers_json    = IF(tenant_id = :tid1 AND :cts1 >= updated_at, VALUES(answers_json), answers_json),
                objective_score = IF(tenant_id = :tid2 AND :cts2 >= updated_at, VALUES(objective_score), objective_score),
                manual_score    = IF(tenant_id = :tid3 AND :cts3 >= updated_at, VALUES(manual_score), manual_score),
                max_score       = IF(tenant_id = :tid4 AND :cts4 >= updated_at, VALUES(max_score), max_score),
                scaled_score    = IF(tenant_id = :tid5 AND :cts5 >= updated_at, VALUES(scaled_score), scaled_score),
                submitted_at_ms = IF(tenant_id = :tid6 AND :cts6 >= updated_at, VALUES(submitted_at_ms), submitted_at_ms),
                status          = IF(tenant_id = :tid7 AND :cts7 >= updated_at, VALUES(status), status),
                is_deleted      = IF(tenant_id = :tid8 AND :cts8 >= updated_at, VALUES(is_deleted), is_deleted),
                updated_at      = IF(tenant_id = :tid9, GREATEST(updated_at, :now2), updated_at)
        ");
        $stmt->execute([
            ':id'     => (string)$d['id'],
            ':tid'    => $tenantId,
            ':eid'    => (string)$d['exam_id'],
            ':sid'    => (string)$d['student_id'],
            ':ans'    => is_string($d['answers_json'] ?? null) ? $d['answers_json'] : json_encode($d['answers_json'] ?? []),
            ':oscore' => (float)($d['objective_score'] ?? 0),
            ':mscore' => (float)($d['manual_score'] ?? 0),
            ':maxs'   => (float)($d['max_score'] ?? 100),
            ':scaled' => (float)($d['scaled_score'] ?? 0),
            ':start'  => (int)($d['started_at_ms'] ?? $clientTs),
            ':sub'    => !empty($d['submitted_at_ms']) ? (int)$d['submitted_at_ms'] : null,
            ':st'     => $status,
            ':now1'   => $serverNowMs,
            ':now2'   => $serverNowMs,
            ':del'    => (int)($d['is_deleted'] ?? 0),
            ':tid1'   => $tenantId, ':tid2' => $tenantId, ':tid3' => $tenantId, ':tid4' => $tenantId, ':tid5' => $tenantId,
            ':tid6'   => $tenantId, ':tid7' => $tenantId, ':tid8' => $tenantId, ':tid9' => $tenantId,
            ':cts1'   => $clientTs, ':cts2' => $clientTs, ':cts3' => $clientTs, ':cts4' => $clientTs,
            ':cts5'   => $clientTs, ':cts6' => $clientTs, ':cts7' => $clientTs, ':cts8' => $clientTs,
        ]);
    }
}
