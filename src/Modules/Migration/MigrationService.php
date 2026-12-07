<?php
declare(strict_types=1);

namespace Lobey\Modules\Migration;

use Lobey\Core\PlanEntitlementGuard;
use Lobey\Database\Phase11Migrator;
use Lobey\Database\TenantDB;
use PDO;
use RuntimeException;
use SimpleXMLElement;
use Throwable;
use ZipArchive;

/**
 * Lobey OS — Multi-Format Bulk Migration Service.
 *
 * Capabilities:
 *  - Zero-dependency .xlsx parser (PHP ZipArchive + SimpleXML) with zip-bomb/row caps
 *  - Transactional tenant-scoped bulk commit for:
 *      class_arms, subjects, students (+ opening balances), fee_structures,
 *      assessments, bursary_ledger_entries, staff
 *  - Batch history & 1-click rollback via migration_batches.rollback_manifest_json
 */
class MigrationService {
    private TenantDB $tenantDb;

    private const MAX_XLSX_BYTES = 15 * 1024 * 1024; // 15 MB
    private const MAX_ROWS_PER_SHEET = 25000;

    public function __construct(TenantDB $tenantDb) {
        $this->tenantDb = $tenantDb;
    }

    /**
     * Parse an uploaded .xlsx file into normalized sheet datasets:
     * [['name' => 'Students', 'headers' => [...], 'records' => [...]], ...]
     */
    public function parseXlsxFile(string $filePath): array {
        if (!class_exists('ZipArchive')) {
            throw new RuntimeException('PHP ZipArchive extension is required to parse Excel (.xlsx) files.', 500);
        }
        if (!is_file($filePath)) {
            throw new RuntimeException('Uploaded Excel file could not be read.', 400);
        }
        $fileSize = (int)filesize($filePath);
        if ($fileSize <= 0 || $fileSize > self::MAX_XLSX_BYTES) {
            throw new RuntimeException('Excel file must be between 1 byte and 15 MB.', 422);
        }

        $zip = new ZipArchive();
        if ($zip->open($filePath) !== true) {
            throw new RuntimeException('Invalid or corrupted .xlsx workbook.', 422);
        }

        try {
            $sharedStrings = $this->readXlsxSharedStrings($zip);
            $sheetDefs = $this->readXlsxWorkbookSheets($zip);
            if (empty($sheetDefs)) {
                // Fallback to sheet1.xml
                $sheetDefs = [['name' => 'Sheet1', 'target' => 'xl/worksheets/sheet1.xml']];
            }

            $datasets = [];
            foreach ($sheetDefs as $def) {
                $xmlStr = $zip->getFromName($def['target']);
                if ($xmlStr === false || strlen($xmlStr) > 60 * 1024 * 1024) {
                    continue;
                }
                $rows = $this->parseXlsxSheetXml($xmlStr, $sharedStrings);
                $parsed = $this->normalizeMatrixToDataset($def['name'], $rows);
                if (!empty($parsed['headers']) || !empty($parsed['records'])) {
                    $datasets[] = $parsed;
                }
            }

            if (empty($datasets)) {
                throw new RuntimeException('No tabular data rows were found in the uploaded Excel workbook.', 422);
            }

            return $datasets;
        } finally {
            $zip->close();
        }
    }

    /**
     * Transactionally commit one or more mapped entity datasets into the authenticated tenant.
     * Enforces tenant_id on EVERY record and captures a rollback manifest.
     */
    public function commitBatch(array $datasets, array $options = [], ?array $actor = null): array {
        $pdo = $this->tenantDb->getPdo();
        $tid = $this->tenantDb->getTenantId();
        Phase11Migrator::ensure($pdo);
        \Lobey\Database\Phase16SingleTenantBursaryMigrator::ensure($pdo);

        if (empty($datasets)) {
            throw new RuntimeException('No migration datasets provided.', 422);
        }

        $sourceFormat = strtolower(trim((string)($options['source_format'] ?? 'csv')));
        if (!in_array($sourceFormat, ['csv', 'tsv', 'json', 'sql', 'xlsx', 'lobey_archive'], true)) {
            $sourceFormat = 'csv';
        }
        $sourceFilename = substr(trim((string)($options['source_filename'] ?? 'migration_import')), 0, 180) ?: 'migration_import';
        $duplicatePolicy = (($options['duplicate_policy'] ?? 'skip') === 'update') ? 'update' : 'skip';
        $usedAi = !empty($options['used_ai_mapping']) ? 1 : 0;
        $academicYear = substr(trim((string)($options['academic_year'] ?? '2026/2027')), 0, 20) ?: '2026/2027';
        $termLabel = substr(trim((string)($options['term_label'] ?? 'First Term')), 0, 40) ?: 'First Term';
        $actorId = isset($actor['id']) && is_string($actor['id']) ? $actor['id'] : null;

        // Check student plan quota before importing students
        $entitlement = PlanEntitlementGuard::evaluateAndEnforce($pdo, $tid);
        $maxStudents = $entitlement['max_students'] ?? null;

        $nowMs = (int)round(microtime(true) * 1000);
        $batchId = TenantExportService::uuidV4();
        $manifest = [
            'class_arms'             => [],
            'subjects'               => [],
            'students'               => [],
            'fee_structures'         => [],
            'assessments'            => [],
            'bursary_ledger_entries' => [],
            'users'                  => [],
        ];
        $entitySummary = [];
        $totalImported = 0;
        $totalUpdated = 0;
        $totalSkipped = 0;

        // Enforce topological import order so parents exist before children
        $orderRank = [
            'class_arms'             => 1,
            'subjects'               => 2,
            'staff'                  => 3,
            'students'               => 4,
            'fee_structures'         => 5,
            'assessments'            => 6,
            'bursary_ledger_entries' => 7,
        ];
        usort($datasets, static function (array $a, array $b) use ($orderRank): int {
            $ra = $orderRank[(string)($a['entity'] ?? '')] ?? 99;
            $rb = $orderRank[(string)($b['entity'] ?? '')] ?? 99;
            return $ra <=> $rb;
        });

        // Preload tenant lookups
        $armLookup = $this->loadClassArmLookup($pdo, $tid);
        $subjLookup = $this->loadSubjectLookup($pdo, $tid);
        $stuLookup = $this->loadStudentLookup($pdo, $tid);
        $touchedSessions = [];

        $pdo->beginTransaction();
        try {
            foreach ($datasets as $ds) {
                $entity = strtolower(trim((string)($ds['entity'] ?? '')));
                $rows = is_array($ds['rows'] ?? null) ? $ds['rows'] : [];
                if ($entity === '' || empty($rows)) {
                    continue;
                }

                $stats = ['imported' => 0, 'updated' => 0, 'skipped' => 0];

                switch ($entity) {
                    case 'class_arms':
                        $stats = $this->importClassArms($pdo, $tid, $rows, $duplicatePolicy, $nowMs, $armLookup, $manifest);
                        break;

                    case 'subjects':
                        $stats = $this->importSubjects($pdo, $tid, $rows, $duplicatePolicy, $nowMs, $subjLookup, $manifest);
                        break;

                    case 'students':
                        $stats = $this->importStudents(
                            $pdo, $tid, $rows, $duplicatePolicy, $nowMs, $academicYear, $actorId,
                            $maxStudents, $armLookup, $stuLookup, $manifest
                        );
                        break;

                    case 'fee_structures':
                        $stats = $this->importFeeStructures($pdo, $tid, $rows, $nowMs, $academicYear, $termLabel, $armLookup, $manifest);
                        break;

                    case 'assessments':
                        $stats = $this->importAssessments(
                            $pdo, $tid, $rows, $duplicatePolicy, $nowMs, $academicYear, $termLabel, $actorId,
                            $stuLookup, $subjLookup, $manifest, $options, $touchedSessions
                        );
                        break;

                    case 'bursary_ledger_entries':
                        $stats = $this->importBursaryEntries(
                            $pdo, $tid, $rows, $nowMs, $academicYear, $termLabel, $actorId, $stuLookup, $manifest
                        );
                        break;

                    case 'staff':
                        $stats = $this->importStaff($pdo, $tid, $rows, $duplicatePolicy, $nowMs, $manifest);
                        break;

                    default:
                        continue 2;
                }

                $entitySummary[$entity] = $stats;
                $totalImported += $stats['imported'];
                $totalUpdated += $stats['updated'];
                $totalSkipped += $stats['skipped'];
            }

            $mappingPlan = $options['mapping_plan'] ?? $options['plan'] ?? null;
            $sessionContext = [
                'academic_year'    => $academicYear,
                'term_label'       => $termLabel,
                'touched_sessions' => !empty($touchedSessions) ? array_values(array_keys($touchedSessions)) : [$academicYear],
            ];

            $batchStmt = $pdo->prepare("
                INSERT INTO migration_batches
                    (id, tenant_id, source_format, source_filename, entity_summary_json,
                     rows_imported, rows_updated, rows_skipped, used_ai_mapping,
                     rollback_manifest_json, mapping_plan_json, session_context_json, status, created_by, updated_at)
                VALUES
                    (:id, :tid, :fmt, :fname, :summary, :imp, :upd, :skp, :ai, :manifest, :plan, :sess_ctx, 'committed', :by, :now)
            ");
            $batchStmt->execute([
                ':id'       => $batchId,
                ':tid'      => $tid,
                ':fmt'      => $sourceFormat,
                ':fname'    => $sourceFilename,
                ':summary'  => json_encode($entitySummary, JSON_UNESCAPED_SLASHES),
                ':imp'      => $totalImported,
                ':upd'      => $totalUpdated,
                ':skp'      => $totalSkipped,
                ':ai'       => $usedAi,
                ':manifest' => json_encode($manifest, JSON_UNESCAPED_SLASHES),
                ':plan'     => $mappingPlan !== null ? json_encode($mappingPlan, JSON_UNESCAPED_SLASHES) : null,
                ':sess_ctx' => json_encode($sessionContext, JSON_UNESCAPED_SLASHES),
                ':by'       => $actorId,
                ':now'      => $nowMs,
            ]);

            $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $e;
        }

        return [
            'batch_id'       => $batchId,
            'status'         => 'committed',
            'rows_imported'  => $totalImported,
            'rows_updated'   => $totalUpdated,
            'rows_skipped'   => $totalSkipped,
            'entity_summary' => $entitySummary,
            'server_time_ms' => $nowMs,
        ];
    }

    /**
     * Roll back newly created records from a committed migration batch.
     */
    public function rollbackBatch(string $batchId): array {
        $pdo = $this->tenantDb->getPdo();
        $tid = $this->tenantDb->getTenantId();
        Phase11Migrator::ensure($pdo);

        $stmt = $pdo->prepare("
            SELECT id, status, rollback_manifest_json
            FROM migration_batches
            WHERE id = :bid AND tenant_id = :tid
            LIMIT 1
        ");
        $stmt->execute([':bid' => $batchId, ':tid' => $tid]);
        $batch = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$batch) {
            throw new RuntimeException('Migration batch not found.', 404);
        }
        if ((string)$batch['status'] === 'rolled_back') {
            throw new RuntimeException('This migration batch has already been rolled back.', 409);
        }

        $manifest = json_decode((string)($batch['rollback_manifest_json'] ?? '{}'), true) ?: [];
        $nowMs = (int)round(microtime(true) * 1000);
        $reverted = [];

        $softDeleteTables = ['assessments', 'students', 'fee_structures', 'subjects', 'class_arms', 'users'];
        \Lobey\Database\Phase16SingleTenantBursaryMigrator::ensure($pdo);

        $pdo->beginTransaction();
        try {
            foreach ($softDeleteTables as $table) {
                $ids = is_array($manifest[$table] ?? null) ? array_values(array_filter($manifest[$table], 'is_string')) : [];
                if (empty($ids)) {
                    continue;
                }
                $count = 0;
                $hasTenantCol = \Lobey\Database\Phase16SingleTenantBursaryMigrator::columnExists($pdo, $table, 'tenant_id');
                // Batched IN(...) updates (chunks of 500) instead of one UPDATE per id
                foreach (array_chunk($ids, 500) as $chunk) {
                    $ph = implode(',', array_fill(0, count($chunk), '?'));
                    if ($hasTenantCol) {
                        $upd = $pdo->prepare("UPDATE `{$table}` SET is_deleted = 1, updated_at = ? WHERE tenant_id = ? AND id IN ({$ph})");
                        $upd->execute(array_merge([$nowMs, $tid], $chunk));
                    } else {
                        $upd = $pdo->prepare("UPDATE `{$table}` SET is_deleted = 1, updated_at = ? WHERE id IN ({$ph})");
                        $upd->execute(array_merge([$nowMs], $chunk));
                    }
                    $count += $upd->rowCount();
                }
                if ($count > 0) {
                    $reverted[$table] = $count;
                }
            }

            // Bursary ledger is append-only; insert offsetting reversal entries for imported debits/credits
            $ledgerIds = is_array($manifest['bursary_ledger_entries'] ?? null) ? $manifest['bursary_ledger_entries'] : [];
            if (!empty($ledgerIds)) {
                \Lobey\Database\Phase16SingleTenantBursaryMigrator::ensure($pdo);
                $revCount = 0;
                $ledgerIds = array_values(array_unique(array_filter(array_map('strval', $ledgerIds), static fn(string $v): bool => $v !== '')));
                // Pre-fetch all original entries in batched IN(...) queries instead of one SELECT per id
                $origById = [];
                foreach (array_chunk($ledgerIds, 500) as $chunk) {
                    $ph = implode(',', array_fill(0, count($chunk), '?'));
                    $sel = $pdo->prepare("SELECT * FROM bursary_ledger_entries WHERE id IN ({$ph})");
                    $sel->execute($chunk);
                    foreach ($sel->fetchAll(PDO::FETCH_ASSOC) as $row) {
                        $origById[(string)$row['id']] = $row;
                    }
                }
                $ins = $pdo->prepare("
                    INSERT INTO bursary_ledger_entries
                        (id, student_id, entry_type, amount, academic_year, term_label, title,
                         receipt_no, payment_channel, external_reference, recorded_by, created_at_ms, updated_at)
                    VALUES
                        (:id, :sid, :etype, :amt, :ay, :tl, :title, NULL, 'reversal', :ext, :rec, :cms, :now)
                ");
                foreach ($ledgerIds as $lid) {
                    $orig = $origById[$lid] ?? null;
                    if (!$orig) {
                        continue;
                    }
                    $opposite = ((string)$orig['entry_type'] === 'debit') ? 'credit' : 'debit';
                    $ins->execute([
                        ':id'    => TenantExportService::uuidV4(),
                        ':sid'   => $orig['student_id'],
                        ':etype' => $opposite,
                        ':amt'   => $orig['amount'],
                        ':ay'    => $orig['academic_year'],
                        ':tl'    => $orig['term_label'],
                        ':title' => 'Migration Rollback Reversal: ' . substr((string)($orig['title'] ?? ''), 0, 120),
                        ':ext'   => 'ROLLBACK-' . substr($batchId, 0, 8) . '-' . substr((string)$lid, 0, 8),
                        ':rec'   => $orig['recorded_by'] ?: 'system',
                        ':cms'   => $nowMs,
                        ':now'   => $nowMs,
                    ]);
                    $revCount++;
                }
                if ($revCount > 0) {
                    $reverted['bursary_reversals'] = $revCount;
                }
            }

            $mark = $pdo->prepare("
                UPDATE migration_batches
                SET status = 'rolled_back', rolled_back_at = NOW(), updated_at = :now
                WHERE id = :bid AND tenant_id = :tid
            ");
            $mark->execute([':now' => $nowMs, ':bid' => $batchId, ':tid' => $tid]);

            $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $e;
        }

        return [
            'batch_id'       => $batchId,
            'status'         => 'rolled_back',
            'reverted'       => $reverted,
            'server_time_ms' => $nowMs,
        ];
    }

    public function listBatches(int $limit = 20): array {
        $pdo = $this->tenantDb->getPdo();
        $tid = $this->tenantDb->getTenantId();
        Phase11Migrator::ensure($pdo);

        $safeLimit = max(1, min(100, $limit));
        $stmt = $pdo->prepare("
            SELECT b.id, b.source_format, b.source_filename, b.entity_summary_json,
                   b.rows_imported, b.rows_updated, b.rows_skipped, b.used_ai_mapping,
                   b.mapping_plan_json, b.session_context_json,
                   b.status, b.created_at, b.rolled_back_at,
                   COALESCE(u.full_name, 'Administrator') AS created_by_name
            FROM migration_batches b
            LEFT JOIN users u ON u.id = b.created_by AND u.tenant_id = b.tenant_id
            WHERE b.tenant_id = :tid
            ORDER BY b.created_at DESC
            LIMIT {$safeLimit}
        ");
        $stmt->execute([':tid' => $tid]);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC) ?: [];
        foreach ($rows as &$r) {
            $r['entity_summary'] = json_decode((string)($r['entity_summary_json'] ?? '{}'), true) ?: [];
            unset($r['entity_summary_json']);
            $r['mapping_plan'] = json_decode((string)($r['mapping_plan_json'] ?? ''), true);
            $r['session_context'] = json_decode((string)($r['session_context_json'] ?? ''), true);
            unset($r['mapping_plan_json'], $r['session_context_json']);
            $r['rows_imported'] = (int)$r['rows_imported'];
            $r['rows_updated'] = (int)$r['rows_updated'];
            $r['rows_skipped'] = (int)$r['rows_skipped'];
            $r['used_ai_mapping'] = (int)$r['used_ai_mapping'] === 1;
        }
        unset($r);
        return $rows;
    }

    // ========================================================================
    // ENTITY IMPORTERS (Strictly tenant-scoped)
    // ========================================================================

    private function importClassArms(PDO $pdo, string $tid, array $rows, string $dupPolicy, int $nowMs, array &$armLookup, array &$manifest): array {
        $imported = 0;
        $updated = 0;
        $skipped = 0;

        $ins = $pdo->prepare("
            INSERT INTO class_arms (id, tenant_id, stage_name, level_name, arm_label, capacity, updated_at, is_deleted)
            VALUES (:id, :tid, :stage, :lvl, :arm, :cap, :now, 0)
        ");
        $upd = $pdo->prepare("
            UPDATE class_arms SET stage_name = :stage, capacity = :cap, is_deleted = 0, updated_at = :now
            WHERE id = :id AND tenant_id = :tid
        ");

        foreach ($rows as $row) {
            if (!is_array($row)) continue;
            $level = substr(trim((string)($row['level_name'] ?? $row['class_level'] ?? '')), 0, 64);
            $arm = substr(trim((string)($row['arm_label'] ?? $row['arm'] ?? 'A')), 0, 40) ?: 'A';
            if ($level === '') {
                $skipped++;
                continue;
            }
            $stage = substr(trim((string)($row['stage_name'] ?? $this->inferStage($level))), 0, 64) ?: 'General';
            $cap = max(5, min(300, (int)($row['capacity'] ?? 40)));
            $key = strtolower($level . '|' . $arm);

            if (isset($armLookup[$key])) {
                if ((int)($armLookup[$key]['is_deleted'] ?? 0) === 1 || $dupPolicy === 'update') {
                    $upd->execute([':stage' => $stage, ':cap' => $cap, ':now' => $nowMs, ':id' => $armLookup[$key]['id'], ':tid' => $tid]);
                    if ((int)($armLookup[$key]['is_deleted'] ?? 0) === 1) {
                        $armLookup[$key]['is_deleted'] = 0;
                        $manifest['class_arms'][] = $armLookup[$key]['id'];
                        $imported++;
                    } else {
                        $updated++;
                    }
                } else {
                    $skipped++;
                }
                continue;
            }

            $id = $this->validUuidOrNew($row['id'] ?? null);
            $ins->execute([
                ':id'    => $id,
                ':tid'   => $tid,
                ':stage' => $stage,
                ':lvl'   => $level,
                ':arm'   => $arm,
                ':cap'   => $cap,
                ':now'   => $nowMs,
            ]);
            $armLookup[$key] = ['id' => $id, 'level_name' => $level, 'arm_label' => $arm];
            $manifest['class_arms'][] = $id;
            $imported++;
        }

        return ['imported' => $imported, 'updated' => $updated, 'skipped' => $skipped];
    }

    private function importSubjects(PDO $pdo, string $tid, array $rows, string $dupPolicy, int $nowMs, array &$subjLookup, array &$manifest): array {
        $imported = 0;
        $updated = 0;
        $skipped = 0;

        $ins = $pdo->prepare("
            INSERT INTO subjects (id, tenant_id, code, name, stage_scope, updated_at, is_deleted)
            VALUES (:id, :tid, :code, :name, :scope, :now, 0)
        ");
        $upd = $pdo->prepare("
            UPDATE subjects SET name = :name, stage_scope = :scope, is_deleted = 0, updated_at = :now
            WHERE id = :id AND tenant_id = :tid
        ");

        foreach ($rows as $row) {
            if (!is_array($row)) continue;
            $name = substr(trim((string)($row['name'] ?? '')), 0, 120);
            $rawCode = strtoupper(preg_replace('/[^A-Za-z0-9_-]/', '', (string)($row['code'] ?? '')));
            if ($name === '' && $rawCode === '') {
                $skipped++;
                continue;
            }
            if ($name === '') $name = $rawCode;
            if ($rawCode === '') {
                $rawCode = strtoupper(substr(preg_replace('/[^A-Za-z0-9]/', '', $name), 0, 4)) ?: ('SUB' . ($imported + 1));
            }
            $code = substr($rawCode, 0, 24);
            $scope = substr(trim((string)($row['stage_scope'] ?? 'ALL')), 0, 64) ?: 'ALL';
            $key = strtolower($code);

            if (isset($subjLookup[$key])) {
                if ((int)($subjLookup[$key]['is_deleted'] ?? 0) === 1 || $dupPolicy === 'update') {
                    $upd->execute([':name' => $name, ':scope' => $scope, ':now' => $nowMs, ':id' => $subjLookup[$key]['id'], ':tid' => $tid]);
                    if ((int)($subjLookup[$key]['is_deleted'] ?? 0) === 1) {
                        $subjLookup[$key]['is_deleted'] = 0;
                        $manifest['subjects'][] = $subjLookup[$key]['id'];
                        $imported++;
                    } else {
                        $updated++;
                    }
                } else {
                    $skipped++;
                }
                continue;
            }

            $id = $this->validUuidOrNew($row['id'] ?? null);
            $ins->execute([
                ':id'    => $id,
                ':tid'   => $tid,
                ':code'  => $code,
                ':name'  => $name,
                ':scope' => $scope,
                ':now'   => $nowMs,
            ]);
            $subjInfo = ['id' => $id, 'code' => $code, 'name' => $name];
            $subjLookup[$key] = $subjInfo;
            $subjLookup[strtolower($name)] = $subjInfo;
            if (!empty($row['id'])) {
                $subjLookup[strtolower(trim((string)$row['id']))] = $subjInfo;
            }
            if (!empty($row['subject_id'])) {
                $subjLookup[strtolower(trim((string)$row['subject_id']))] = $subjInfo;
            }
            $manifest['subjects'][] = $id;
            $imported++;
        }

        return ['imported' => $imported, 'updated' => $updated, 'skipped' => $skipped];
    }

    private function importStudents(
        PDO $pdo,
        string $tid,
        array $rows,
        string $dupPolicy,
        int $nowMs,
        string $academicYear,
        ?string $actorId,
        ?int $maxStudents,
        array &$armLookup,
        array &$stuLookup,
        array &$manifest
    ): array {
        $imported = 0;
        $updated = 0;
        $skipped = 0;

        $countStmt = $pdo->prepare("SELECT COUNT(*) FROM students WHERE tenant_id = :tid AND is_deleted = 0 AND COALESCE(status, 'active') = 'active'");
        $countStmt->execute([':tid' => $tid]);
        $activeCount = (int)$countStmt->fetchColumn();
        $nextSeq = count($stuLookup) + 1;

        $insArm = $pdo->prepare("
            INSERT INTO class_arms (id, tenant_id, stage_name, level_name, arm_label, capacity, updated_at, is_deleted)
            VALUES (:id, :tid, :stage, :lvl, :arm, 40, :now, 0)
            ON DUPLICATE KEY UPDATE is_deleted = 0, updated_at = VALUES(updated_at)
        ");
        $reviveArm = $pdo->prepare("
            UPDATE class_arms SET is_deleted = 0, updated_at = :now WHERE id = :id AND tenant_id = :tid
        ");
        $insStu = $pdo->prepare("
            INSERT INTO students
                (id, tenant_id, admission_no, first_name, last_name, gender, date_of_birth,
                 class_arm_id, guardian_name, guardian_phone, status, updated_at, is_deleted)
            VALUES
                (:id, :tid, :adm, :fn, :ln, :gen, :dob, :arm_id, :gname, :gphone, :st, :now, 0)
        ");
        $updStu = $pdo->prepare("
            UPDATE students
            SET first_name = :fn, last_name = :ln, gender = :gen, date_of_birth = :dob,
                class_arm_id = :arm_id, guardian_name = :gname, guardian_phone = :gphone,
                status = :st, is_deleted = 0, updated_at = :now
            WHERE id = :id AND tenant_id = :tid
        ");
        \Lobey\Database\Phase16SingleTenantBursaryMigrator::ensure($pdo);
        $insLed = $pdo->prepare("
            INSERT INTO bursary_ledger_entries
                (id, student_id, entry_type, amount, academic_year, term_label, title,
                 receipt_no, payment_channel, external_reference, recorded_by, created_at_ms, updated_at)
            VALUES
                (:id, :sid, 'debit', :amt, :ay, 'Opening Balance',
                 'Historical Brought-Forward Balance (Migration Import)', NULL, 'invoice', :ext, :rec, :cms, :now)
        ");

        foreach ($rows as $row) {
            if (!is_array($row)) continue;
            $fn = substr(trim((string)($row['first_name'] ?? '')), 0, 80);
            $ln = substr(trim((string)($row['last_name'] ?? '')), 0, 80);
            if ($fn === '' && $ln === '') {
                $fullName = trim((string)($row['full_name'] ?? $row['name'] ?? ''));
                if ($fullName !== '') {
                    $parts = preg_split('/\s+/', $fullName, 2);
                    $fn = substr(trim($parts[0] ?? ''), 0, 80);
                    $ln = substr(trim($parts[1] ?? $parts[0]), 0, 80);
                }
            }
            if ($fn === '' || $ln === '') {
                $skipped++;
                continue;
            }

            $adm = strtoupper(substr(trim((string)($row['admission_no'] ?? $row['username'] ?? $row['reg_no'] ?? $row['student_code'] ?? '')), 0, 50));
            if ($adm === '') {
                do {
                    $adm = 'STD-' . str_pad((string)$nextSeq++, 4, '0', STR_PAD_LEFT);
                } while (isset($stuLookup[strtolower($adm)]));
            }

            $admKey = strtolower($adm);
            $existing = $stuLookup[$admKey] ?? null;
            $existingDeleted = $existing && (int)($existing['is_deleted'] ?? 0) === 1;

            if ($existing && !$existingDeleted && $dupPolicy === 'skip') {
                $skipped++;
                continue;
            }

            if ((!$existing || $existingDeleted) && $maxStudents !== null && ($activeCount + $imported) >= $maxStudents) {
                throw new RuntimeException(
                    "Plan limit reached: your subscription allows up to {$maxStudents} active students. Upgrade your plan to import more.",
                    403
                );
            }

            $level = trim((string)($row['class_level'] ?? $row['level_name'] ?? ''));
            $arm = trim((string)($row['arm'] ?? $row['arm_label'] ?? ''));
            if ($level === '') {
                $combined = trim((string)($row['current_class'] ?? $row['class'] ?? $row['classroom'] ?? $row['class_arm'] ?? 'Primary 1 A'));
                if (preg_match('/^(.*?)\s+([A-Za-z0-9\-_]+)$/', $combined, $m)) {
                    $level = $m[1];
                    $arm = $m[2];
                } else {
                    $level = $combined ?: 'Primary 1';
                    $arm = $arm ?: 'A';
                }
            }
            $level = substr($level ?: 'Primary 1', 0, 64);
            $arm = substr($arm ?: 'A', 0, 40);
            $armKey = strtolower($level . '|' . $arm);
            if (!isset($armLookup[$armKey])) {
                $newArmId = TenantExportService::uuidV4();
                $insArm->execute([
                    ':id'    => $newArmId,
                    ':tid'   => $tid,
                    ':stage' => $this->inferStage($level),
                    ':lvl'   => $level,
                    ':arm'   => $arm,
                    ':now'   => $nowMs,
                ]);
                $armLookup[$armKey] = ['id' => $newArmId, 'level_name' => $level, 'arm_label' => $arm, 'is_deleted' => 0];
                $manifest['class_arms'][] = $newArmId;
            } elseif ((int)($armLookup[$armKey]['is_deleted'] ?? 0) === 1) {
                $reviveArm->execute([':now' => $nowMs, ':id' => $armLookup[$armKey]['id'], ':tid' => $tid]);
                $armLookup[$armKey]['is_deleted'] = 0;
                $manifest['class_arms'][] = $armLookup[$armKey]['id'];
            }
            $armId = $armLookup[$armKey]['id'];

            $genRaw = strtoupper(trim((string)($row['gender'] ?? 'M')));
            $gender = str_starts_with($genRaw, 'F') ? 'F' : 'M';

            $dobRaw = trim((string)($row['date_of_birth'] ?? ''));
            $dob = preg_match('/^\d{4}-\d{2}-\d{2}$/', $dobRaw) ? $dobRaw : null;

            $gName = substr(trim((string)($row['guardian_name'] ?? '')), 0, 120) ?: null;
            $gPhone = substr(trim((string)($row['guardian_phone'] ?? '')), 0, 40) ?: null;
            $statusRaw = strtolower(trim((string)($row['status'] ?? 'active')));
            $status = in_array($statusRaw, ['active', 'graduated', 'withdrawn', 'suspended'], true) ? $statusRaw : 'active';

            if ($existing) {
                $stuId = $existing['id'];
                $updStu->execute([
                    ':fn'     => $fn,
                    ':ln'     => $ln,
                    ':gen'    => $gender,
                    ':dob'    => $dob,
                    ':arm_id' => $armId,
                    ':gname'  => $gName,
                    ':gphone' => $gPhone,
                    ':st'     => $status,
                    ':now'    => $nowMs,
                    ':id'     => $stuId,
                    ':tid'    => $tid,
                ]);
                if ($existingDeleted) {
                    $stuLookup[$admKey]['is_deleted'] = 0;
                    $manifest['students'][] = $stuId;
                    $imported++;
                } else {
                    $updated++;
                }
            } else {
                $stuId = $this->validUuidOrNew($row['id'] ?? null);
                $insStu->execute([
                    ':id'     => $stuId,
                    ':tid'    => $tid,
                    ':adm'    => $adm,
                    ':fn'     => $fn,
                    ':ln'     => $ln,
                    ':gen'    => $gender,
                    ':dob'    => $dob,
                    ':arm_id' => $armId,
                    ':gname'  => $gName,
                    ':gphone' => $gPhone,
                    ':st'     => $status,
                    ':now'    => $nowMs,
                ]);
                $manifest['students'][] = $stuId;
                $imported++;
            }

            $stuInfo = ['id' => $stuId, 'admission_no' => $adm, 'class_arm_id' => $armId, 'first_name' => $fn, 'last_name' => $ln];
            $stuLookup[$admKey] = $stuInfo;
            if (!empty($row['id'])) {
                $stuLookup[strtolower(trim((string)$row['id']))] = $stuInfo;
            }
            if (!empty($row['student_id'])) {
                $stuLookup[strtolower(trim((string)$row['student_id']))] = $stuInfo;
            }
            $stuLookup[strtolower(trim($fn . ' ' . $ln))] = $stuInfo;
            $stuLookup[strtolower(trim($ln . ' ' . $fn))] = $stuInfo;

            $openBal = (float)preg_replace('/[^0-9.]/', '', (string)($row['opening_balance'] ?? '0'));
            if ($openBal > 0) {
                $ledId = TenantExportService::uuidV4();
                $insLed->execute([
                    ':id'  => $ledId,
                    ':sid' => $stuId,
                    ':amt' => \Lobey\Modules\Bursary\BursaryController::normalizeCurrency($openBal),
                    ':ay'  => $academicYear,
                    ':ext' => 'MIG-OPEN-' . $adm,
                    ':rec' => $actorId ?: 'system',
                    ':cms' => $nowMs,
                    ':now' => $nowMs,
                ]);
                $manifest['bursary_ledger_entries'][] = $ledId;
            }
        }

        return ['imported' => $imported, 'updated' => $updated, 'skipped' => $skipped];
    }

    private function importFeeStructures(PDO $pdo, string $tid, array $rows, int $nowMs, string $defaultYear, string $defaultTerm, array $armLookup, array &$manifest): array {
        \Lobey\Database\Phase16SingleTenantBursaryMigrator::ensure($pdo);
        $imported = 0;
        $skipped = 0;

        $ins = $pdo->prepare("
            INSERT INTO fee_structures (id, class_arm_id, academic_year, term_label, title, amount, updated_at, is_deleted)
            VALUES (:id, :arm_id, :ay, :tl, :title, :amt, :now, 0)
        ");

        foreach ($rows as $row) {
            if (!is_array($row)) continue;
            $title = substr(trim((string)($row['title'] ?? '')), 0, 120);
            $amt = (float)preg_replace('/[^0-9.]/', '', (string)($row['amount'] ?? '0'));
            if ($title === '' || $amt <= 0) {
                $skipped++;
                continue;
            }
            $ay = substr(trim((string)($row['academic_year'] ?? $defaultYear)), 0, 20) ?: $defaultYear;
            $tl = substr(trim((string)($row['term_label'] ?? $defaultTerm)), 0, 40) ?: $defaultTerm;

            $armId = null;
            $lvl = trim((string)($row['class_level'] ?? $row['level_name'] ?? ''));
            $arm = trim((string)($row['arm'] ?? $row['arm_label'] ?? 'A'));
            if ($lvl !== '' && isset($armLookup[strtolower($lvl . '|' . $arm)])) {
                $armId = $armLookup[strtolower($lvl . '|' . $arm)]['id'];
            }

            $id = TenantExportService::uuidV4();
            $ins->execute([
                ':id'     => $id,
                ':arm_id' => $armId,
                ':ay'     => $ay,
                ':tl'     => $tl,
                ':title'  => $title,
                ':amt'    => \Lobey\Modules\Bursary\BursaryController::normalizeCurrency($amt),
                ':now'    => $nowMs,
            ]);
            $manifest['fee_structures'][] = $id;
            $imported++;
        }

        return ['imported' => $imported, 'updated' => 0, 'skipped' => $skipped];
    }

    private function importAssessments(
        PDO $pdo,
        string $tid,
        array $rows,
        string $dupPolicy,
        int $nowMs,
        string $defaultYear,
        string $defaultTerm,
        ?string $actorId,
        array $stuLookup,
        array $subjLookup,
        array &$manifest,
        array $options = [],
        array &$touchedSessions = []
    ): array {
        $imported = 0;
        $updated = 0;
        $skipped = 0;

        $sessionMap = is_array($options['session_map'] ?? null) ? $options['session_map'] : [];
        $termMap = is_array($options['term_map'] ?? null) ? $options['term_map'] : [];

        $reservedCols = [
            'id', 'tenant_id', 'student_id', 'admission_no', 'username', 'reg_no', 'student_code',
            'class_arm_id', 'subject_id', 'subject_code', 'subject', 'code', 'subject_name',
            'academic_year', 'term_label', 'total_score', 'total', 'grade_letter', 'grade',
            'remark', 'scores_json', 'recorded_by', 'updated_at', 'is_deleted',
            'session_id', 'term_id', 'session_name', 'session', 'term_name', 'term',
            'classroom_id', 'teacher_id', 'sync_uuid', 'graded_at', 'created_at'
        ];

        // Process in high-performance chunks of 500 rows to easily scale to millions of rows
        $CHUNK_SIZE = 500;
        $chunk = [];

        $flushChunk = function(array &$chunk) use (
            $pdo, $tid, $dupPolicy, $nowMs, $actorId,
            &$imported, &$updated, &$skipped, &$manifest
        ): void {
            if (empty($chunk)) {
                return;
            }

            // 1. Single query to check existence of all items in this chunk
            $tupleClauses = [];
            $tupleParams = [$tid];
            foreach ($chunk as $item) {
                $tupleClauses[] = "(?, ?, ?, ?)";
                $tupleParams[] = $item['student_id'];
                $tupleParams[] = $item['subject_id'];
                $tupleParams[] = $item['academic_year'];
                $tupleParams[] = $item['term_label'];
            }

            $checkSql = "SELECT student_id, subject_id, academic_year, term_label, id
                         FROM assessments
                         WHERE tenant_id = ?
                           AND (student_id, subject_id, academic_year, term_label) IN (" . implode(', ', $tupleClauses) . ")";
            $checkStmt = $pdo->prepare($checkSql);
            $checkStmt->execute($tupleParams);

            $existingMap = [];
            while ($ex = $checkStmt->fetch(PDO::FETCH_ASSOC)) {
                $key = $ex['student_id'] . '|' . $ex['subject_id'] . '|' . $ex['academic_year'] . '|' . $ex['term_label'];
                $existingMap[$key] = $ex['id'];
            }

            // 2. Partition items into inserts vs updates
            $upsertPlaceholders = [];
            $upsertParams = [];

            foreach ($chunk as $item) {
                $key = $item['student_id'] . '|' . $item['subject_id'] . '|' . $item['academic_year'] . '|' . $item['term_label'];
                $exists = isset($existingMap[$key]);

                if ($exists) {
                    if ($dupPolicy === 'update') {
                        $id = $existingMap[$key];
                        $upsertPlaceholders[] = "(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)";
                        array_push(
                            $upsertParams,
                            $id, $tid, $item['student_id'], $item['class_arm_id'], $item['subject_id'],
                            $item['academic_year'], $item['term_label'], $item['scores_json'],
                            $item['total_score'], $item['grade_letter'], $item['remark'],
                            $actorId ?: 'system', $nowMs
                        );
                        $updated++;
                    } else {
                        $skipped++;
                    }
                } else {
                    $id = TenantExportService::uuidV4();
                    $manifest['assessments'][] = $id;
                    $upsertPlaceholders[] = "(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)";
                    array_push(
                        $upsertParams,
                        $id, $tid, $item['student_id'], $item['class_arm_id'], $item['subject_id'],
                        $item['academic_year'], $item['term_label'], $item['scores_json'],
                        $item['total_score'], $item['grade_letter'], $item['remark'],
                        $actorId ?: 'system', $nowMs
                    );
                    $imported++;
                }
            }

            // 3. Multi-row upsert execution
            if (!empty($upsertPlaceholders)) {
                $upsertSql = "INSERT INTO assessments
                    (id, tenant_id, student_id, class_arm_id, subject_id, academic_year, term_label,
                     scores_json, total_score, grade_letter, remark, recorded_by, updated_at, is_deleted)
                    VALUES " . implode(', ', $upsertPlaceholders) . "
                    ON DUPLICATE KEY UPDATE
                        scores_json = VALUES(scores_json),
                        total_score = VALUES(total_score),
                        grade_letter = VALUES(grade_letter),
                        remark = VALUES(remark),
                        class_arm_id = COALESCE(VALUES(class_arm_id), assessments.class_arm_id),
                        is_deleted = 0,
                        updated_at = VALUES(updated_at)";
                $stmt = $pdo->prepare($upsertSql);
                $stmt->execute($upsertParams);
            }

            $chunk = [];
        };

        foreach ($rows as $row) {
            if (!is_array($row)) continue;
            $adm = strtolower(trim((string)($row['admission_no'] ?? $row['username'] ?? $row['reg_no'] ?? $row['student_code'] ?? $row['student_id'] ?? '')));
            $subjKey = strtolower(trim((string)($row['subject_code'] ?? $row['subject'] ?? $row['code'] ?? $row['name'] ?? $row['subject_id'] ?? '')));
            $stu = $stuLookup[$adm] ?? null;
            if (!$stu && !empty($row['name'])) {
                $stu = $stuLookup[strtolower(trim((string)$row['name']))] ?? null;
            }
            if (!$stu && !empty($row['full_name'])) {
                $stu = $stuLookup[strtolower(trim((string)$row['full_name']))] ?? null;
            }
            $sub = $subjLookup[$subjKey] ?? null;
            if (!$stu || !$sub) {
                $skipped++;
                continue;
            }

            // Dynamic session and term resolution with memory/mapping support
            $rawAy = $row['academic_year'] ?? $row['session_name'] ?? $row['session'] ?? null;
            if ($rawAy === null && isset($row['session_id']) && isset($sessionMap[(string)$row['session_id']])) {
                $rawAy = $sessionMap[(string)$row['session_id']];
            }
            $ay = substr(trim((string)($rawAy ?: $defaultYear)), 0, 20) ?: $defaultYear;

            $rawTl = $row['term_label'] ?? $row['term_name'] ?? $row['term'] ?? null;
            if ($rawTl === null && isset($row['term_id']) && isset($termMap[(string)$row['term_id']])) {
                $rawTl = $termMap[(string)$row['term_id']];
            }
            $tl = substr(trim((string)($rawTl ?: $defaultTerm)), 0, 40) ?: $defaultTerm;

            $touchedSessions[$ay] = true;

            $scores = is_array($row['scores_json'] ?? null) ? $row['scores_json'] : [];
            // Dynamically harvest all continuous assessment score columns
            foreach ($row as $k => $v) {
                $kLower = strtolower(trim((string)$k));
                if (in_array($kLower, $reservedCols, true)) {
                    continue;
                }
                if ($v !== null && $v !== '' && is_numeric($v)) {
                    $scores[$kLower] = (float)$v;
                }
            }
            if (isset($row['ca1']) && $row['ca1'] !== '' && is_numeric($row['ca1'])) $scores['ca1'] = (float)$row['ca1'];
            if (isset($row['ca2']) && $row['ca2'] !== '' && is_numeric($row['ca2'])) $scores['ca2'] = (float)$row['ca2'];
            if (isset($row['exam']) && $row['exam'] !== '' && is_numeric($row['exam'])) $scores['exam'] = (float)$row['exam'];

            $totalRaw = $row['total_score'] ?? $row['total'] ?? null;
            $total = ($totalRaw !== null && $totalRaw !== '' && is_numeric($totalRaw))
                ? (float)$totalRaw
                : array_sum(array_map('floatval', $scores));
            $total = max(0.0, min(100.0, round($total, 2)));
            $grade = substr(trim((string)($row['grade_letter'] ?? $row['grade'] ?? $this->defaultGrade($total))), 0, 10);
            $remark = substr(trim((string)($row['remark'] ?? $this->defaultRemark($total))), 0, 40);

            // Deduplicate within chunk to avoid duplicate keys in single SQL statement
            $itemKey = $stu['id'] . '|' . $sub['id'] . '|' . $ay . '|' . $tl;
            $chunk[$itemKey] = [
                'student_id'   => $stu['id'],
                'class_arm_id' => $stu['class_arm_id'],
                'subject_id'   => $sub['id'],
                'academic_year'=> $ay,
                'term_label'   => $tl,
                'scores_json'  => json_encode($scores, JSON_UNESCAPED_SLASHES),
                'total_score'  => $total,
                'grade_letter' => $grade,
                'remark'       => $remark,
            ];

            if (count($chunk) >= $CHUNK_SIZE) {
                $flushChunk($chunk);
            }
        }

        if (!empty($chunk)) {
            $flushChunk($chunk);
        }

        return ['imported' => $imported, 'updated' => $updated, 'skipped' => $skipped];
    }

    private function importBursaryEntries(
        PDO $pdo,
        string $tid,
        array $rows,
        int $nowMs,
        string $defaultYear,
        string $defaultTerm,
        ?string $actorId,
        array $stuLookup,
        array &$manifest
    ): array {
        \Lobey\Database\Phase16SingleTenantBursaryMigrator::ensure($pdo);
        $imported = 0;
        $skipped = 0;

        $ins = $pdo->prepare("
            INSERT INTO bursary_ledger_entries
                (id, student_id, entry_type, amount, academic_year, term_label, title,
                 receipt_no, payment_channel, external_reference, recorded_by, created_at_ms, updated_at)
            VALUES
                (:id, :sid, :etype, :amt, :ay, :tl, :title, :rno, :chan, :ext, :rec, :cms, :now)
        ");

        foreach ($rows as $row) {
            if (!is_array($row)) continue;
            $adm = strtolower(trim((string)($row['admission_no'] ?? '')));
            $stu = $stuLookup[$adm] ?? null;
            $amt = (float)preg_replace('/[^0-9.]/', '', (string)($row['amount'] ?? '0'));
            if (!$stu || $amt <= 0) {
                $skipped++;
                continue;
            }

            $rawType = strtolower(trim((string)($row['entry_type'] ?? 'debit')));
            $entryType = in_array($rawType, ['credit', 'payment', 'paid', 'receipt'], true) ? 'credit' : 'debit';
            $ay = substr(trim((string)($row['academic_year'] ?? $defaultYear)), 0, 20) ?: $defaultYear;
            $tl = substr(trim((string)($row['term_label'] ?? $defaultTerm)), 0, 40) ?: $defaultTerm;
            $title = substr(trim((string)($row['title'] ?? ($entryType === 'credit' ? 'Imported Fee Payment' : 'Imported Fee Charge'))), 0, 140);
            $rno = substr(trim((string)($row['receipt_no'] ?? '')), 0, 40) ?: null;
            $chan = substr(trim((string)($row['payment_channel'] ?? ($entryType === 'credit' ? 'bank_transfer' : 'invoice'))), 0, 32);
            $ext = substr(trim((string)($row['external_reference'] ?? '')), 0, 80) ?: null;

            $id = TenantExportService::uuidV4();
            $ins->execute([
                ':id'    => $id,
                ':sid'   => $stu['id'],
                ':etype' => $entryType,
                ':amt'   => \Lobey\Modules\Bursary\BursaryController::normalizeCurrency($amt),
                ':ay'    => $ay,
                ':tl'    => $tl,
                ':title' => $title,
                ':rno'   => $rno,
                ':chan'  => $chan,
                ':ext'   => $ext,
                ':rec'   => $actorId ?: 'system',
                ':cms'   => $nowMs,
                ':now'   => $nowMs,
            ]);
            $manifest['bursary_ledger_entries'][] = $id;
            $imported++;
        }

        return ['imported' => $imported, 'updated' => 0, 'skipped' => $skipped];
    }

    private function importStaff(PDO $pdo, string $tid, array $rows, string $dupPolicy, int $nowMs, array &$manifest): array {
        $imported = 0;
        $updated = 0;
        $skipped = 0;

        $check = $pdo->prepare("SELECT id FROM users WHERE tenant_id = :tid AND LOWER(email) = LOWER(:em) LIMIT 1");
        $ins = $pdo->prepare("
            INSERT INTO users
                (id, tenant_id, full_name, email, staff_or_student_code, password_hash, offline_pin_hash, role, is_active, updated_at, is_deleted)
            VALUES
                (:id, :tid, :name, :em, :code, :pw, NULL, :role, 1, :now, 0)
        ");
        $upd = $pdo->prepare("
            UPDATE users SET full_name = :name, role = :role, is_deleted = 0, updated_at = :now
            WHERE id = :id AND tenant_id = :tid
        ");

        $allowedRoles = ['principal', 'bursar', 'teacher'];
        $seq = 1;

        foreach ($rows as $row) {
            if (!is_array($row)) continue;
            $name = substr(trim((string)($row['full_name'] ?? trim((string)($row['first_name'] ?? '') . ' ' . (string)($row['last_name'] ?? '')))), 0, 140);
            $email = strtolower(substr(trim((string)($row['email'] ?? '')), 0, 150));
            if ($name === '' || $email === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
                $skipped++;
                continue;
            }
            $roleRaw = strtolower(trim((string)($row['role'] ?? 'teacher')));
            $role = in_array($roleRaw, $allowedRoles, true) ? $roleRaw : 'teacher';
            $code = strtoupper(substr(trim((string)($row['staff_or_student_code'] ?? $row['staff_code'] ?? '')), 0, 50));
            if ($code === '') {
                $code = 'STF-' . str_pad((string)($seq++ + random_int(100, 999)), 4, '0', STR_PAD_LEFT);
            }

            $check->execute([':tid' => $tid, ':em' => $email]);
            $existId = $check->fetchColumn();
            if ($existId) {
                if ($dupPolicy === 'update') {
                    $upd->execute([':name' => $name, ':role' => $role, ':now' => $nowMs, ':id' => $existId, ':tid' => $tid]);
                    $updated++;
                } else {
                    $skipped++;
                }
                continue;
            }

            // Generate a strong random password (admin resets or invites staff to set their own)
            $tempPwHash = password_hash(bin2hex(random_bytes(16)), PASSWORD_BCRYPT);
            $id = TenantExportService::uuidV4();
            $ins->execute([
                ':id'   => $id,
                ':tid'  => $tid,
                ':name' => $name,
                ':em'   => $email,
                ':code' => $code,
                ':pw'   => $tempPwHash,
                ':role' => $role,
                ':now'  => $nowMs,
            ]);
            $manifest['users'][] = $id;
            $imported++;
        }

        return ['imported' => $imported, 'updated' => $updated, 'skipped' => $skipped];
    }

    // ========================================================================
    // XLSX XML PARSING HELPERS (Zero External Dependencies)
    // ========================================================================

    private function readXlsxSharedStrings(ZipArchive $zip): array {
        $xmlStr = $zip->getFromName('xl/sharedStrings.xml');
        if ($xmlStr === false) {
            return [];
        }
        $prev = libxml_use_internal_errors(true);
        $xml = simplexml_load_string($xmlStr, SimpleXMLElement::class, LIBXML_NONET | LIBXML_COMPACT);
        libxml_clear_errors();
        libxml_use_internal_errors($prev);
        if (!$xml) {
            return [];
        }

        $strings = [];
        foreach ($xml->si as $si) {
            if (isset($si->t)) {
                $strings[] = (string)$si->t;
            } elseif (isset($si->r)) {
                $buf = '';
                foreach ($si->r as $run) {
                    $buf .= (string)$run->t;
                }
                $strings[] = $buf;
            } else {
                $strings[] = '';
            }
        }
        return $strings;
    }

    private function readXlsxWorkbookSheets(ZipArchive $zip): array {
        $wbStr = $zip->getFromName('xl/workbook.xml');
        $relsStr = $zip->getFromName('xl/_rels/workbook.xml.rels');
        if ($wbStr === false) {
            return [];
        }

        $prev = libxml_use_internal_errors(true);
        $wb = simplexml_load_string($wbStr, SimpleXMLElement::class, LIBXML_NONET);
        $rels = $relsStr !== false ? simplexml_load_string($relsStr, SimpleXMLElement::class, LIBXML_NONET) : false;
        libxml_clear_errors();
        libxml_use_internal_errors($prev);

        if (!$wb || !isset($wb->sheets->sheet)) {
            return [];
        }

        $relMap = [];
        if ($rels && isset($rels->Relationship)) {
            foreach ($rels->Relationship as $rel) {
                $attrs = $rel->attributes();
                if ($attrs && isset($attrs['Id'], $attrs['Target'])) {
                    $target = ltrim((string)$attrs['Target'], '/');
                    if (!str_starts_with($target, 'xl/')) {
                        $target = 'xl/' . $target;
                    }
                    $relMap[(string)$attrs['Id']] = $target;
                }
            }
        }

        $sheets = [];
        $idx = 1;
        foreach ($wb->sheets->sheet as $sh) {
            $attrs = $sh->attributes();
            $rAttrs = $sh->attributes('http://schemas.openxmlformats.org/officeDocument/2006/relationships');
            $name = $attrs && isset($attrs['name']) ? (string)$attrs['name'] : "Sheet{$idx}";
            $rid = $rAttrs && isset($rAttrs['id']) ? (string)$rAttrs['id'] : '';
            $target = $relMap[$rid] ?? "xl/worksheets/sheet{$idx}.xml";
            $sheets[] = ['name' => $name, 'target' => $target];
            $idx++;
        }
        return $sheets;
    }

    private function parseXlsxSheetXml(string $xmlStr, array $sharedStrings): array {
        $prev = libxml_use_internal_errors(true);
        $xml = simplexml_load_string($xmlStr, SimpleXMLElement::class, LIBXML_NONET | LIBXML_COMPACT);
        libxml_clear_errors();
        libxml_use_internal_errors($prev);
        if (!$xml || !isset($xml->sheetData->row)) {
            return [];
        }

        $matrix = [];
        $rowCount = 0;
        foreach ($xml->sheetData->row as $row) {
            if ($rowCount >= self::MAX_ROWS_PER_SHEET) {
                break;
            }
            $rowVals = [];
            $maxCol = -1;
            foreach ($row->c as $cell) {
                $attrs = $cell->attributes();
                $ref = $attrs && isset($attrs['r']) ? (string)$attrs['r'] : '';
                $type = $attrs && isset($attrs['t']) ? (string)$attrs['t'] : '';
                $colIdx = $ref !== '' ? $this->excelColToIndex($ref) : ($maxCol + 1);
                $maxCol = max($maxCol, $colIdx);

                $val = '';
                if ($type === 's') {
                    $sIdx = (int)$cell->v;
                    $val = $sharedStrings[$sIdx] ?? '';
                } elseif ($type === 'inlineStr') {
                    $val = isset($cell->is->t) ? (string)$cell->is->t : '';
                } elseif (isset($cell->v)) {
                    $val = (string)$cell->v;
                }
                $rowVals[$colIdx] = trim($val);
            }

            if ($maxCol >= 0) {
                $dense = [];
                $hasNonEmpty = false;
                for ($c = 0; $c <= $maxCol; $c++) {
                    $v = $rowVals[$c] ?? '';
                    if ($v !== '') $hasNonEmpty = true;
                    $dense[] = $v;
                }
                if ($hasNonEmpty) {
                    $matrix[] = $dense;
                    $rowCount++;
                }
            }
        }
        return $matrix;
    }

    private function excelColToIndex(string $cellRef): int {
        $letters = preg_replace('/[^A-Z]/', '', strtoupper($cellRef));
        $idx = 0;
        $len = strlen($letters);
        for ($i = 0; $i < $len; $i++) {
            $idx = ($idx * 26) + (ord($letters[$i]) - ord('A') + 1);
        }
        return max(0, $idx - 1);
    }

    private function normalizeMatrixToDataset(string $name, array $matrix): array {
        if (empty($matrix)) {
            return ['name' => $name, 'headers' => [], 'records' => []];
        }
        // Auto-skip leading 1-column title banner rows if row 2 has >= 2 populated cells
        $headerIdx = 0;
        for ($i = 0; $i < min(5, count($matrix)); $i++) {
            $nonEmpty = count(array_filter($matrix[$i], static fn($v) => trim((string)$v) !== ''));
            if ($nonEmpty >= 2) {
                $headerIdx = $i;
                break;
            }
        }
        $rawHeaders = $matrix[$headerIdx];
        $headers = [];
        $seen = [];
        foreach ($rawHeaders as $i => $h) {
            $label = trim((string)$h);
            if ($label === '') {
                $label = 'column_' . ($i + 1);
            }
            if (isset($seen[$label])) {
                $seen[$label]++;
                $label .= '_' . $seen[$label];
            } else {
                $seen[$label] = 1;
            }
            $headers[] = $label;
        }

        $records = [];
        for ($r = $headerIdx + 1; $r < count($matrix); $r++) {
            $row = $matrix[$r];
            $obj = [];
            $hasData = false;
            foreach ($headers as $cIdx => $h) {
                $val = isset($row[$cIdx]) ? trim((string)$row[$cIdx]) : '';
                if ($val !== '') $hasData = true;
                $obj[$h] = $val;
            }
            if ($hasData) {
                $records[] = $obj;
            }
        }

        return [
            'name'    => $name,
            'headers' => $headers,
            'records' => $records,
        ];
    }

    // ========================================================================
    // LOOKUPS & UTILITIES
    // ========================================================================

    private function loadClassArmLookup(PDO $pdo, string $tid): array {
        $stmt = $pdo->prepare("SELECT id, level_name, arm_label, is_deleted FROM class_arms WHERE tenant_id = :tid");
        $stmt->execute([':tid' => $tid]);
        $map = [];
        foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) ?: [] as $r) {
            $map[strtolower($r['level_name'] . '|' . $r['arm_label'])] = $r;
            $map[strtolower($r['level_name'] . ' ' . $r['arm_label'])] = $r;
            $map[strtolower((string)$r['id'])] = $r;
        }
        return $map;
    }

    private function loadSubjectLookup(PDO $pdo, string $tid): array {
        $stmt = $pdo->prepare("SELECT id, code, name, is_deleted FROM subjects WHERE tenant_id = :tid");
        $stmt->execute([':tid' => $tid]);
        $map = [];
        foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) ?: [] as $r) {
            $map[strtolower($r['code'])] = $r;
            $map[strtolower($r['name'])] = $r;
            $map[strtolower((string)$r['id'])] = $r;
        }
        return $map;
    }

    private function loadStudentLookup(PDO $pdo, string $tid): array {
        $stmt = $pdo->prepare("SELECT id, admission_no, first_name, last_name, class_arm_id, is_deleted FROM students WHERE tenant_id = :tid");
        $stmt->execute([':tid' => $tid]);
        $map = [];
        foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) ?: [] as $r) {
            $adm = strtolower((string)$r['admission_no']);
            $id = strtolower((string)$r['id']);
            $map[$adm] = $r;
            $map[$id] = $r;
            $fullName = strtolower(trim($r['first_name'] . ' ' . $r['last_name']));
            if ($fullName !== '') {
                $map[$fullName] = $r;
            }
        }
        return $map;
    }

    private function inferStage(string $level): string {
        $l = strtolower($level);
        if (str_contains($l, 'nursery') || str_contains($l, 'kg') || str_contains($l, 'creche') || str_contains($l, 'pre')) {
            return 'Early Years';
        }
        if (str_contains($l, 'primary') || str_contains($l, 'basic 1') || str_contains($l, 'basic 2') || str_contains($l, 'basic 3') || str_contains($l, 'basic 4') || str_contains($l, 'basic 5') || str_contains($l, 'basic 6')) {
            return 'Primary';
        }
        if (str_contains($l, 'jss') || str_contains($l, 'junior')) {
            return 'Junior Secondary';
        }
        if (str_contains($l, 'sss') || str_contains($l, 'ss ') || str_contains($l, 'senior')) {
            return 'Senior Secondary';
        }
        return 'General';
    }

    private function validUuidOrNew(mixed $candidate): string {
        if (is_string($candidate) && preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i', $candidate)) {
            return strtolower($candidate);
        }
        return TenantExportService::uuidV4();
    }

    private function defaultGrade(float $score): string {
        return match (true) {
            $score >= 75 => 'A1',
            $score >= 70 => 'B2',
            $score >= 65 => 'B3',
            $score >= 60 => 'C4',
            $score >= 55 => 'C5',
            $score >= 50 => 'C6',
            $score >= 45 => 'D7',
            $score >= 40 => 'E8',
            default      => 'F9',
        };
    }

    private function defaultRemark(float $score): string {
        return match (true) {
            $score >= 75 => 'Excellent',
            $score >= 70 => 'Very Good',
            $score >= 65 => 'Good',
            $score >= 50 => 'Credit',
            $score >= 40 => 'Pass',
            default      => 'Fail',
        };
    }
}
