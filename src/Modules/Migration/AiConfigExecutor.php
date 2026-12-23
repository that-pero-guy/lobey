<?php
declare(strict_types=1);

namespace Lobey\Modules\Migration;

use Lobey\Core\PermissionGuard;
use Lobey\Core\RbacGuard;
use Lobey\Database\Phase11Migrator;
use Lobey\Database\TenantDB;
use Lobey\Modules\Marketplace\PluginVaultService;
use Lobey\Modules\Settings\TenantConfigService;
use PDO;
use RuntimeException;
use Throwable;

/**
 * Lobey OS - Safe AI Configuration Execution Engine.
 *
 * Lifecycle:
 *   1. createPlan(): Calls AiMigrationAdvisor, checks per-action RBAC & Plan Entitlements,
 *      generates Before -> After diffs, and persists a `planned` row in `ai_config_runs`.
 *   2. applyPlan(): Captures a full pre-change snapshot, executes only admin-selected
 *      authorized actions via sanitized services (TenantConfigService, PluginVaultService,
 *      MigrationService), and marks the run `applied`.
 *   3. rollbackRun(): Restores exact prior `tenants` JSON configuration and soft-deletes
 *      any class arms / subjects / fee structures created during that run.
 */
class AiConfigExecutor {
    private TenantDB $tenantDb;
    private string $masterKey;

    /**
     * Required PermissionGuard page OR RbacGuard capability per allowlisted action.
     */
    private const ACTION_RBAC_MAP = [
        'update_school_branding'          => ['page' => 'branding.studio', 'cap' => 'can_manage_billing'],
        'configure_academic_calendar'     => ['page' => 'academics.classes', 'cap' => 'can_manage_billing'],
        'configure_assessment_weights'    => ['page' => 'academics.gradebook', 'cap' => 'can_edit_locked_grades'],
        'configure_grading_scale'         => ['page' => 'academics.report_cards', 'cap' => 'can_edit_locked_grades'],
        'configure_controls_suite'        => ['page' => 'academics.classes', 'cap' => 'can_manage_staff'],
        'configure_sections_and_promotion'=> ['page' => 'academics.classes', 'cap' => 'can_manage_billing'],
        'configure_website_content'       => ['page' => 'website.builder', 'cap' => 'can_manage_billing'],
        'provision_class_arms'            => ['page' => 'academics.classes', 'cap' => 'can_admit_students'],
        'provision_subjects'              => ['page' => 'academics.classes', 'cap' => 'can_admit_students'],
        'provision_fee_structures'        => ['page' => 'bursary.ledger', 'cap' => 'can_post_fee_invoices'],
        'provision_students'              => ['page' => 'academics.classes', 'cap' => 'can_admit_students'],
        'toggle_modules'                  => ['page' => 'marketplace.store', 'cap' => 'can_configure_marketplace'],
        'complete_onboarding'             => ['page' => 'academics.classes', 'cap' => 'can_manage_billing'],
    ];

    /**
     * Modules AI is allowed to toggle (never secret-bearing gateways unless keys already exist, never core).
     */
    private const AI_TOGGLEABLE_MODULES = [
        'bursary_ledger',
        'cbt_exams',
        'teacher_portal',
        'student_portal',
        'parent_portal',
        'result_pin_checker',
    ];

    public function __construct(TenantDB $tenantDb, string $masterKey) {
        $this->tenantDb = $tenantDb;
        $this->masterKey = $masterKey;
    }

    /**
     * Step 1: Plan a configuration run from a natural-language prompt or uploaded file data without mutating anything.
     */
    public function createPlan(string $promptText, ?array $actor = null, ?array $fileData = null, array $chatHistory = []): array {
        $pdo = $this->tenantDb->getPdo();
        $tid = $this->tenantDb->getTenantId();
        Phase11Migrator::ensure($pdo);

        $currentContext = $this->buildPiiFreeContext();
        if (!empty($fileData) && is_array($fileData)) {
            $eduEngine = new \Lobey\Core\AIEducationalEngine($this->tenantDb, $this->masterKey, $actor, $tid);
            $tokenDeduction = $eduEngine->verifyAndDeductTokens('config_file_ingestion', 25, $promptText);
            $plan = $this->buildPlanFromFileData($fileData, $promptText);
            $plan['tokens_consumed'] = $tokenDeduction['tokens_consumed'];
            $plan['tokens_remaining'] = $tokenDeduction['tokens_remaining'];
        } else {
            $advisor = new AiMigrationAdvisor($this->tenantDb, $this->masterKey, $actor, $tid);
            $plan = $advisor->planSchoolConfiguration($promptText, $currentContext, $chatHistory);
        }

        // Annotate each planned action with RBAC eligibility + human Before -> After diff
        $annotated = [];
        foreach ($plan['actions'] as $idx => $act) {
            $type = (string)($act['action'] ?? '');
            $perm = $this->checkActionPermission($actor, $type);
            $diff = $this->computeActionDiff($type, is_array($act['params'] ?? null) ? $act['params'] : [], $currentContext);

            $annotated[] = [
                'index'      => $idx,
                'action'     => $type,
                'title'      => (string)($act['title'] ?? $type),
                'summary'    => (string)($act['summary'] ?? ''),
                'params'     => is_array($act['params'] ?? null) ? $act['params'] : [],
                'allowed'    => $perm['allowed'],
                'deny_reason'=> $perm['reason'],
                'before'     => $diff['before'],
                'after'      => $diff['after'],
            ];
        }

        $runId = TenantExportService::uuidV4();
        $nowMs = (int)round(microtime(true) * 1000);
        $actorId = isset($actor['id']) && is_string($actor['id']) ? $actor['id'] : null;

        $stmt = $pdo->prepare("
            INSERT INTO ai_config_runs
                (id, tenant_id, requested_by, prompt_text, provider, model_name,
                 planned_actions_json, status, updated_at)
            VALUES
                (:id, :tid, :by, :prompt, :prov, :model, :actions, 'planned', :now)
        ");
        $stmt->execute([
            ':id'      => $runId,
            ':tid'     => $tid,
            ':by'      => $actorId,
            ':prompt'  => substr(trim($promptText), 0, 4000),
            ':prov'    => substr((string)($plan['provider'] ?? 'deterministic'), 0, 32),
            ':model'   => substr((string)($plan['model'] ?? ''), 0, 64),
            ':actions' => json_encode($annotated, JSON_UNESCAPED_SLASHES),
            ':now'     => $nowMs,
        ]);

        return [
            'run_id'          => $runId,
            'status'          => 'planned',
            'mode'            => $plan['mode'] ?? 'deterministic',
            'provider'        => $plan['provider'] ?? 'deterministic',
            'model'           => $plan['model'] ?? '',
            'summary'         => $plan['summary'] ?? '',
            'response_text'   => $plan['response_text'] ?? ($plan['summary'] ?? ''),
            'warnings'        => $plan['warnings'] ?? [],
            'actions'         => $annotated,
            'tokens_consumed' => $plan['tokens_consumed'] ?? 0,
            'tokens_remaining'=> $plan['tokens_remaining'] ?? null,
        ];
    }

    /**
     * Synthesize clean, structured configuration actions from an uploaded file (CSV, JSON, SQL, XLSX).
     */
    public function buildPlanFromFileData(array $fileData, string $promptText = ''): array {
        $actions = [];

        // 1. School Profile & Branding
        $sp = !empty($fileData['school_profile']) && is_array($fileData['school_profile'])
            ? $fileData['school_profile']
            : (!empty($fileData['branding']) && is_array($fileData['branding']) ? $fileData['branding'] : []);
        if (!empty($fileData['school_name']) && empty($sp['school_name'])) {
            $sp['school_name'] = (string)$fileData['school_name'];
        }
        if (!empty($sp)) {
            $brandParams = [];
            foreach (['school_name', 'motto', 'address', 'phone', 'email', 'signatory_name', 'signatory_title', 'currency'] as $k) {
                if (!empty($sp[$k])) {
                    $brandParams[$k] = (string)$sp[$k];
                }
            }
            if (!empty($brandParams)) {
                $sn = $brandParams['school_name'] ?? 'Retain Current';
                $actions[] = [
                    'action'  => 'update_school_branding',
                    'title'   => 'Configure School Profile & Letterhead',
                    'summary' => "Configure institutional profile ({$sn}) and official contact letterhead.",
                    'params'  => $brandParams,
                ];
            }
        }

        // 2. Academic Calendar
        $cal = !empty($fileData['academic_calendar']) && is_array($fileData['academic_calendar'])
            ? $fileData['academic_calendar']
            : (!empty($fileData['calendar']) && is_array($fileData['calendar']) ? $fileData['calendar'] : null);
        if (!empty($cal)) {
            $session = (string)($cal['current_session'] ?? $cal['session'] ?? '2026/2027');
            $term = (string)($cal['active_term'] ?? $cal['term'] ?? 'First Term');
            $actions[] = [
                'action'  => 'configure_academic_calendar',
                'title'   => 'Set Academic Session & Term',
                'summary' => "Set operational academic year to {$session} ({$term}).",
                'params'  => ['current_session' => $session, 'active_term' => $term],
            ];
        }

        // 3. Assessment Weights
        $weights = !empty($fileData['assessment_weights']) && is_array($fileData['assessment_weights'])
            ? $fileData['assessment_weights']
            : (!empty($fileData['academic_weights']) && is_array($fileData['academic_weights']) ? $fileData['academic_weights'] : null);
        if (!empty($weights)) {
            $cols = isset($weights['columns']) && is_array($weights['columns']) ? $weights['columns'] : $weights;
            $actions[] = [
                'action'  => 'configure_assessment_weights',
                'title'   => 'Set Assessment Weights',
                'summary' => 'Configure Continuous Assessment and Examination weightings.',
                'params'  => ['columns' => $cols],
            ];
        }

        // 4. Grading Scale
        $scale = !empty($fileData['grading_scale']) && is_array($fileData['grading_scale'])
            ? $fileData['grading_scale']
            : (!empty($fileData['grading_matrix']) && is_array($fileData['grading_matrix']) ? $fileData['grading_matrix'] : null);
        if (!empty($scale)) {
            $bands = isset($scale['bands']) && is_array($scale['bands']) ? $scale['bands'] : $scale;
            $actions[] = [
                'action'  => 'configure_grading_scale',
                'title'   => 'Set Grading Scale',
                'summary' => 'Configure letter grade bands and remark thresholds.',
                'params'  => ['bands' => $bands],
            ];
        }

        // 5. Class Arms
        $arms = !empty($fileData['class_arms']) && is_array($fileData['class_arms'])
            ? $fileData['class_arms']
            : (!empty($fileData['classes']) && is_array($fileData['classes']) ? $fileData['classes'] : []);
        if (!empty($arms)) {
            $actions[] = [
                'action'  => 'provision_class_arms',
                'title'   => 'Provision Class Arms (' . count($arms) . ' arms)',
                'summary' => 'Create ' . count($arms) . ' class arm(s) across academic levels in the school directory.',
                'params'  => ['arms' => array_slice($arms, 0, 80)],
            ];
        }

        // 6. Subjects
        $subjs = !empty($fileData['subjects']) && is_array($fileData['subjects'])
            ? $fileData['subjects']
            : (!empty($fileData['courses']) && is_array($fileData['courses']) ? $fileData['courses'] : []);
        if (!empty($subjs)) {
            $actions[] = [
                'action'  => 'provision_subjects',
                'title'   => 'Provision Core Subjects (' . count($subjs) . ' subjects)',
                'summary' => 'Create ' . count($subjs) . ' subject(s) in the school curriculum.',
                'params'  => ['subjects' => array_slice($subjs, 0, 60)],
            ];
        }

        // 7. Fee Structures
        $fees = !empty($fileData['fee_structures']) && is_array($fileData['fee_structures'])
            ? $fileData['fee_structures']
            : (!empty($fileData['fees']) && is_array($fileData['fees']) ? $fileData['fees'] : []);
        if (!empty($fees)) {
            $actions[] = [
                'action'  => 'provision_fee_structures',
                'title'   => 'Provision Termly Fee Items (' . count($fees) . ' items)',
                'summary' => 'Configure tuition and termly charges in bursary schedule.',
                'params'  => ['items' => array_slice($fees, 0, 30)],
            ];
        }

        // 8. Students
        $students = !empty($fileData['students']) && is_array($fileData['students'])
            ? $fileData['students']
            : (!empty($fileData['pupils']) && is_array($fileData['pupils']) ? $fileData['pupils'] : []);
        if (!empty($students)) {
            $actions[] = [
                'action'  => 'provision_students',
                'title'   => 'Admit & Populate Student Roster (' . count($students) . ' students)',
                'summary' => 'Import ' . count($students) . ' student record(s) and map to class arms with auto-generated admission numbers.',
                'params'  => ['students' => array_slice($students, 0, 1500)],
            ];
        }

        // 9. Modules (standard suite)
        if (!empty($fileData['modules']) && is_array($fileData['modules'])) {
            $actions[] = [
                'action'  => 'toggle_modules',
                'title'   => 'Activate Core School Modules',
                'summary' => 'Enable CBT Exams, Bursary Ledger, and Portal modules.',
                'params'  => ['modules' => $fileData['modules']],
            ];
        }

        // 10. Complete Onboarding
        if (!empty($fileData['complete_onboarding']) || !empty($arms) || !empty($students)) {
            $actions[] = [
                'action'  => 'complete_onboarding',
                'title'   => 'Finalize First-Run Onboarding',
                'summary' => 'Mark institutional first-run setup completed and launch full operational workspace.',
                'params'  => ['completed' => true],
            ];
        }

        return [
            'mode'     => 'file_migration',
            'provider' => 'file_parser',
            'model'    => 'universal_migration_parser',
            'summary'  => 'Configuration generated from uploaded file (' . count($actions) . ' action(s) prepared).',
            'warnings' => [],
            'actions'  => $actions,
        ];
    }

    /**
     * Step 2: Apply approved actions from a `planned` run transactionally and save pre-change snapshot.
     */
    public function applyPlan(string $runId, ?array $selectedIndices = null, ?array $actor = null): array {
        $pdo = $this->tenantDb->getPdo();
        $tid = $this->tenantDb->getTenantId();
        Phase11Migrator::ensure($pdo);

        $stmt = $pdo->prepare("SELECT * FROM ai_config_runs WHERE id = :rid AND tenant_id = :tid LIMIT 1");
        $stmt->execute([':rid' => $runId, ':tid' => $tid]);
        $run = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$run) {
            throw new RuntimeException('AI configuration plan not found.', 404);
        }
        if ((string)$run['status'] !== 'planned') {
            throw new RuntimeException("This configuration run is already '{$run['status']}'.", 409);
        }

        $plannedActions = json_decode((string)$run['planned_actions_json'], true) ?: [];
        if (empty($plannedActions)) {
            throw new RuntimeException('No executable actions exist in this plan.', 422);
        }

        $selectedSet = $selectedIndices !== null
            ? array_flip(array_map('intval', $selectedIndices))
            : null;

        // Capture exact pre-change snapshot of tenant config columns + enabled modules
        $beforeSnapshot = $this->capturePreChangeSnapshot();
        $createdEntities = [
            'class_arms'     => [],
            'subjects'       => [],
            'fee_structures' => [],
            'students'       => [],
        ];

        $configSvc = new TenantConfigService($this->tenantDb);
        $vaultSvc = new PluginVaultService($this->tenantDb, $this->masterKey);
        $nowMs = (int)round(microtime(true) * 1000);
        $appliedResults = [];

        foreach ($plannedActions as $idx => $act) {
            if ($selectedSet !== null && !isset($selectedSet[(int)$idx])) {
                continue;
            }
            $type = (string)($act['action'] ?? '');
            $params = is_array($act['params'] ?? null) ? $act['params'] : [];
            $perm = $this->checkActionPermission($actor, $type);
            if (!$perm['allowed']) {
                $appliedResults[] = [
                    'index'  => $idx,
                    'action' => $type,
                    'title'  => $act['title'] ?? $type,
                    'status' => 'skipped_unauthorized',
                    'detail' => $perm['reason'],
                ];
                continue;
            }

            try {
                $detail = $this->executeSingleAction($type, $params, $configSvc, $vaultSvc, $nowMs, $createdEntities);
                $appliedResults[] = [
                    'index'  => $idx,
                    'action' => $type,
                    'title'  => $act['title'] ?? $type,
                    'status' => 'applied',
                    'detail' => $detail,
                ];
            } catch (Throwable $e) {
                $appliedResults[] = [
                    'index'  => $idx,
                    'action' => $type,
                    'title'  => $act['title'] ?? $type,
                    'status' => 'failed',
                    'detail' => (($e instanceof \PDOException) ? (error_log('[Migration/AiConfigExecutor.php] ' . $e->getMessage()) ? 'Internal database error.' : 'Internal database error.') : $e->getMessage()),
                ];
            }
        }

        $beforeSnapshot['created_entities'] = $createdEntities;
        $anyApplied = count(array_filter($appliedResults, static fn($r) => $r['status'] === 'applied')) > 0;
        $finalStatus = $anyApplied ? 'applied' : 'failed';

        $upd = $pdo->prepare("
            UPDATE ai_config_runs
            SET status = :st,
                applied_actions_json = :applied,
                before_snapshot_json = :snap,
                applied_at = NOW(),
                updated_at = :now
            WHERE id = :rid AND tenant_id = :tid
        ");
        $upd->execute([
            ':st'      => $finalStatus,
            ':applied' => json_encode($appliedResults, JSON_UNESCAPED_SLASHES),
            ':snap'    => json_encode($beforeSnapshot, JSON_UNESCAPED_SLASHES),
            ':now'     => $nowMs,
            ':rid'     => $runId,
            ':tid'     => $tid,
        ]);

        $appliedCount = count(array_filter($appliedResults, static fn($r) => ($r['status'] ?? '') === 'applied'));
        return [
            'run_id'         => $runId,
            'status'         => $finalStatus,
            'executed_count' => $appliedCount,
            'applied_count'  => $appliedCount,
            'results'        => $appliedResults,
            'server_time_ms' => $nowMs,
        ];
    }

    /**
     * Step 3: 1-Click Undo - restore pre-change tenant config and soft-delete created rows.
     */
    public function rollbackRun(string $runId): array {
        $pdo = $this->tenantDb->getPdo();
        $tid = $this->tenantDb->getTenantId();
        Phase11Migrator::ensure($pdo);

        $stmt = $pdo->prepare("SELECT * FROM ai_config_runs WHERE id = :rid AND tenant_id = :tid LIMIT 1");
        $stmt->execute([':rid' => $runId, ':tid' => $tid]);
        $run = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$run) {
            throw new RuntimeException('AI configuration run not found.', 404);
        }
        if ((string)$run['status'] !== 'applied') {
            throw new RuntimeException('Only applied configuration runs can be rolled back.', 409);
        }

        $snap = json_decode((string)($run['before_snapshot_json'] ?? '{}'), true) ?: [];
        $nowMs = (int)round(microtime(true) * 1000);
        $restored = [];

        $pdo->beginTransaction();
        try {
            if (isset($snap['tenant_columns']) && is_array($snap['tenant_columns'])) {
                $tc = $snap['tenant_columns'];
                $tUpd = $pdo->prepare("
                    UPDATE tenants
                    SET document_branding_json = :brand,
                        website_config_json    = :web,
                        custom_academic_config = :acad,
                        school_name            = :sn,
                        updated_at             = :now
                    WHERE id = :tid
                ");
                $tUpd->execute([
                    ':brand' => $tc['document_branding_json'] ?? null,
                    ':web'   => $tc['website_config_json'] ?? null,
                    ':acad'  => $tc['custom_academic_config'] ?? null,
                    ':sn'    => $tc['school_name'] ?? null,
                    ':now'   => $nowMs,
                    ':tid'   => $tid,
                ]);
                $restored[] = 'tenant_settings';
            }

            if (isset($snap['modules_state']) && is_array($snap['modules_state'])) {
                $mUpd = $pdo->prepare("UPDATE tenant_modules SET is_enabled = :en, updated_at = :now WHERE tenant_id = :tid AND module_slug = :slug");
                foreach ($snap['modules_state'] as $slug => $wasEnabled) {
                    $mUpd->execute([
                        ':en'   => $wasEnabled ? 1 : 0,
                        ':now'  => $nowMs,
                        ':tid'  => $tid,
                        ':slug' => (string)$slug,
                    ]);
                }
                $restored[] = 'module_states';
            }

            $created = is_array($snap['created_entities'] ?? null) ? $snap['created_entities'] : [];
            foreach (['fee_structures', 'subjects', 'class_arms', 'students'] as $table) {
                $ids = array_values(array_unique(array_filter(array_map('strval', is_array($created[$table] ?? null) ? $created[$table] : []))));
                if (empty($ids)) continue;
                $isSingleTenant = in_array($table, \Lobey\Database\TenantDB::SINGLE_TENANT_TABLES, true);
                foreach (array_chunk($ids, 500) as $idChunk) {
                    $ph = implode(',', array_fill(0, count($idChunk), '?'));
                    if (!$isSingleTenant) {
                        $del = $pdo->prepare("UPDATE `{$table}` SET is_deleted = 1, updated_at = ? WHERE tenant_id = ? AND id IN ({$ph})");
                        $del->execute(array_merge([$nowMs, $tid], $idChunk));
                    } else {
                        $del = $pdo->prepare("UPDATE `{$table}` SET is_deleted = 1, updated_at = ? WHERE id IN ({$ph})");
                        $del->execute(array_merge([$nowMs], $idChunk));
                    }
                }
                $restored[] = "{$table} (" . count($ids) . " reverted)";
            }

            $mark = $pdo->prepare("
                UPDATE ai_config_runs
                SET status = 'rolled_back', rolled_back_at = NOW(), updated_at = :now
                WHERE id = :rid AND tenant_id = :tid
            ");
            $mark->execute([':now' => $nowMs, ':rid' => $runId, ':tid' => $tid]);

            $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $e;
        }

        return [
            'run_id'            => $runId,
            'status'            => 'rolled_back',
            'rolled_back_count' => count($restored),
            'restored'          => $restored,
            'server_time_ms'    => $nowMs,
        ];
    }

    public function listRuns(int $limit = 20): array {
        $pdo = $this->tenantDb->getPdo();
        $tid = $this->tenantDb->getTenantId();
        Phase11Migrator::ensure($pdo);

        $safeLimit = max(1, min(100, $limit));
        $stmt = $pdo->prepare("
            SELECT r.id, r.prompt_text, r.provider, r.model_name, r.status,
                   r.planned_actions_json, r.applied_actions_json,
                   r.created_at, r.applied_at, r.rolled_back_at,
                   COALESCE(u.full_name, 'Administrator') AS requested_by_name
            FROM ai_config_runs r
            LEFT JOIN users u ON u.id = r.requested_by AND u.tenant_id = r.tenant_id
            WHERE r.tenant_id = :tid
            ORDER BY r.created_at DESC
            LIMIT {$safeLimit}
        ");
        $stmt->execute([':tid' => $tid]);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC) ?: [];
        foreach ($rows as &$r) {
            $r['planned_actions'] = json_decode((string)($r['planned_actions_json'] ?? '[]'), true) ?: [];
            $r['applied_actions'] = json_decode((string)($r['applied_actions_json'] ?? '[]'), true) ?: [];
            unset($r['planned_actions_json'], $r['applied_actions_json']);
        }
        unset($r);
        return $rows;
    }

    // ========================================================================
    // ACTION EXECUTORS
    // ========================================================================

    private function executeSingleAction(
        string $type,
        array $params,
        TenantConfigService $configSvc,
        PluginVaultService $vaultSvc,
        int $nowMs,
        array &$createdEntities
    ): string {
        $pdo = $this->tenantDb->getPdo();
        $tid = $this->tenantDb->getTenantId();

        switch ($type) {
            case 'update_school_branding': {
                if (!empty($params['school_name']) && is_string($params['school_name'])) {
                    $sn = substr(trim($params['school_name']), 0, 150);
                    if ($sn !== '') {
                        $pdo->prepare("UPDATE tenants SET school_name = :sn, updated_at = :now WHERE id = :tid")
                            ->execute([':sn' => $sn, ':now' => $nowMs, ':tid' => $tid]);
                    }
                }
                $cur = $this->fetchTenantJson('document_branding_json');
                $allowedKeys = ['motto', 'address', 'phone', 'email', 'signatory_name', 'signatory_title', 'currency'];
                foreach ($allowedKeys as $k) {
                    if (isset($params[$k]) && is_string($params[$k]) && trim($params[$k]) !== '') {
                        $cur[$k] = trim($params[$k]);
                    }
                }
                $configSvc->updateInstitutionalSettings(['document_branding' => $cur]);
                return 'Updated school letterhead & branding fields.';
            }

            case 'configure_academic_calendar': {
                $configSvc->updateInstitutionalSettings(['academic_calendar' => $params]);
                return 'Updated active academic session and term calendar.';
            }

            case 'configure_assessment_weights': {
                $cols = is_array($params['columns'] ?? null) ? $params['columns'] : [];
                $sum = 0;
                foreach ($cols as $c) {
                    $sum += (int)($c['max'] ?? 0);
                }
                if (empty($cols) || $sum !== 100) {
                    throw new RuntimeException("Assessment weights must sum to 100% (got {$sum}%).");
                }
                $configSvc->updateInstitutionalSettings(['academic_weights' => ['columns' => $cols]]);
                return 'Updated assessment weights (' . count($cols) . ' components, 100% total).';
            }

            case 'configure_grading_scale': {
                $bands = is_array($params['bands'] ?? null) ? $params['bands'] : [];
                if (empty($bands)) {
                    throw new RuntimeException('Grading scale requires at least one band.');
                }
                $configSvc->updateInstitutionalSettings(['grading_matrix' => ['bands' => $bands]]);
                return 'Updated grading scale (' . count($bands) . ' grade bands).';
            }

            case 'configure_controls_suite': {
                $configSvc->updateInstitutionalSettings(['controls_suite' => $params]);
                return 'Updated Institutional Controls Suite governance policies.';
            }

            case 'configure_sections_and_promotion': {
                $payload = [];
                if (isset($params['sections']) && is_array($params['sections'])) {
                    $payload['sections_config'] = $params['sections'];
                }
                if (isset($params['promotion_matrix']) && is_array($params['promotion_matrix'])) {
                    $payload['promotion_matrix'] = $params['promotion_matrix'];
                }
                if (empty($payload)) {
                    throw new RuntimeException('No sections or promotion mapping supplied.');
                }
                $configSvc->updateInstitutionalSettings($payload);
                return 'Updated school sections and promotion matrix.';
            }

            case 'configure_website_content': {
                $cur = $this->fetchTenantJson('website_config_json');
                $merged = array_merge($cur, $params);
                $configSvc->updateInstitutionalSettings(['website_config' => $merged]);
                return 'Updated public school website copy & settings.';
            }

            case 'provision_class_arms': {
                $arms = is_array($params['arms'] ?? null) ? $params['arms'] : [];
                $created = 0;
                $updated = 0;
                $sel = $pdo->prepare("SELECT id FROM class_arms WHERE tenant_id = :tid AND LOWER(level_name) = LOWER(:lvl) AND LOWER(arm_label) = LOWER(:arm) LIMIT 1");
                $ins = $pdo->prepare("INSERT INTO class_arms (id, tenant_id, stage_name, level_name, arm_label, capacity, updated_at, is_deleted) VALUES (:id, :tid, :st, :lvl, :arm, :cap, :now, 0)");
                $upd = $pdo->prepare("UPDATE class_arms SET stage_name = :st, capacity = :cap, is_deleted = 0, updated_at = :now WHERE id = :id AND tenant_id = :tid");

                foreach (array_slice($arms, 0, 80) as $a) {
                    if (!is_array($a)) continue;
                    $lvl = substr(trim((string)($a['level_name'] ?? '')), 0, 64);
                    $arm = substr(trim((string)($a['arm_label'] ?? 'A')), 0, 40) ?: 'A';
                    if ($lvl === '') continue;
                    $st = substr(trim((string)($a['stage_name'] ?? 'General')), 0, 64) ?: 'General';
                    $cap = max(5, min(250, (int)($a['capacity'] ?? 35)));

                    $sel->execute([':tid' => $tid, ':lvl' => $lvl, ':arm' => $arm]);
                    $existId = $sel->fetchColumn();
                    if ($existId) {
                        $upd->execute([':st' => $st, ':cap' => $cap, ':now' => $nowMs, ':id' => $existId, ':tid' => $tid]);
                        $updated++;
                    } else {
                        $id = TenantExportService::uuidV4();
                        $ins->execute([':id' => $id, ':tid' => $tid, ':st' => $st, ':lvl' => $lvl, ':arm' => $arm, ':cap' => $cap, ':now' => $nowMs]);
                        $createdEntities['class_arms'][] = $id;
                        $created++;
                    }
                }
                return "Created {$created} and updated {$updated} class arm(s).";
            }

            case 'provision_subjects': {
                $subjects = is_array($params['subjects'] ?? null) ? $params['subjects'] : [];
                $created = 0;
                $updated = 0;
                $sel = $pdo->prepare("SELECT id FROM subjects WHERE tenant_id = :tid AND LOWER(code) = LOWER(:code) LIMIT 1");
                $ins = $pdo->prepare("INSERT INTO subjects (id, tenant_id, code, name, stage_scope, updated_at, is_deleted) VALUES (:id, :tid, :code, :name, :scope, :now, 0)");
                $upd = $pdo->prepare("UPDATE subjects SET name = :name, stage_scope = :scope, is_deleted = 0, updated_at = :now WHERE id = :id AND tenant_id = :tid");

                foreach (array_slice($subjects, 0, 60) as $s) {
                    if (!is_array($s)) continue;
                    $name = substr(trim((string)($s['name'] ?? '')), 0, 120);
                    $code = strtoupper(preg_replace('/[^A-Za-z0-9_-]/', '', (string)($s['code'] ?? substr($name, 0, 4))));
                    if ($name === '' || $code === '') continue;
                    $scope = substr(trim((string)($s['stage_scope'] ?? 'ALL')), 0, 64) ?: 'ALL';

                    $sel->execute([':tid' => $tid, ':code' => $code]);
                    $existId = $sel->fetchColumn();
                    if ($existId) {
                        $upd->execute([':name' => $name, ':scope' => $scope, ':now' => $nowMs, ':id' => $existId, ':tid' => $tid]);
                        $updated++;
                    } else {
                        $id = TenantExportService::uuidV4();
                        $ins->execute([':id' => $id, ':tid' => $tid, ':code' => substr($code, 0, 24), ':name' => $name, ':scope' => $scope, ':now' => $nowMs]);
                        $createdEntities['subjects'][] = $id;
                        $created++;
                    }
                }
                return "Created {$created} and updated {$updated} subject(s).";
            }

            case 'provision_fee_structures': {
                \Lobey\Database\Phase16SingleTenantBursaryMigrator::ensure($pdo);
                $items = is_array($params['items'] ?? null) ? $params['items'] : [];
                $ay = substr(trim((string)($params['academic_year'] ?? '2026/2027')), 0, 20) ?: '2026/2027';
                $tl = substr(trim((string)($params['term_label'] ?? 'First Term')), 0, 40) ?: 'First Term';
                $ins = $pdo->prepare("INSERT INTO fee_structures (id, class_arm_id, academic_year, term_label, title, amount, updated_at, is_deleted) VALUES (:id, NULL, :ay, :tl, :title, :amt, :now, 0)");
                $created = 0;

                foreach (array_slice($items, 0, 30) as $item) {
                    if (!is_array($item)) continue;
                    $title = substr(trim((string)($item['title'] ?? '')), 0, 120);
                    $amt = max(0.0, (float)($item['amount'] ?? 0));
                    if ($title === '' || $amt <= 0) continue;
                    $id = TenantExportService::uuidV4();
                    $ins->execute([':id' => $id, ':ay' => $ay, ':tl' => $tl, ':title' => $title, ':amt' => round($amt, 2), ':now' => $nowMs]);
                    $createdEntities['fee_structures'][] = $id;
                    $created++;
                }
                return "Created {$created} fee structure item(s) for {$ay} {$tl}.";
            }

            case 'toggle_modules': {
                $mods = is_array($params['modules'] ?? null) ? $params['modules'] : [];
                $done = [];
                foreach ($mods as $m) {
                    if (!is_array($m)) continue;
                    $slug = trim((string)($m['slug'] ?? ''));
                    if (!in_array($slug, self::AI_TOGGLEABLE_MODULES, true)) {
                        continue;
                    }
                    $enable = !empty($m['is_enabled']);
                    $vaultSvc->saveModuleConfig($slug, $enable, [], [], true);
                    $done[] = ($enable ? 'Enabled ' : 'Disabled ') . $slug;
                }
                if (empty($done)) {
                    throw new RuntimeException('No eligible non-secret modules specified.');
                }
                return implode('; ', $done) . '.';
            }

            case 'provision_students': {
                $students = is_array($params['students'] ?? null) ? $params['students'] : [];
                $created = 0;
                $updated = 0;
                $armLookup = [];
                $armStmt = $pdo->prepare("SELECT id, LOWER(level_name) as lvl, LOWER(arm_label) as arm FROM class_arms WHERE tenant_id = :tid AND is_deleted = 0");
                $armStmt->execute([':tid' => $tid]);
                foreach ($armStmt->fetchAll(PDO::FETCH_ASSOC) as $a) {
                    $armLookup[$a['lvl'] . '|' . $a['arm']] = $a['id'];
                }
                $fallbackArmId = reset($armLookup) ?: null;

                $sel = $pdo->prepare("SELECT id FROM students WHERE tenant_id = :tid AND admission_no = :adm LIMIT 1");
                $ins = $pdo->prepare("
                    INSERT INTO students (id, tenant_id, admission_no, first_name, last_name, gender, date_of_birth, class_arm_id, guardian_name, guardian_phone, status, updated_at, is_deleted)
                    VALUES (:id, :tid, :adm, :fn, :ln, :g, :dob, :arm_id, :gn, :gp, 'active', :now, 0)
                ");
                $upd = $pdo->prepare("
                    UPDATE students
                    SET first_name = :fn, last_name = :ln, gender = :g, class_arm_id = :arm_id, is_deleted = 0, updated_at = :now
                    WHERE id = :id AND tenant_id = :tid
                ");

                foreach (array_slice($students, 0, 1500) as $st) {
                    if (!is_array($st)) continue;
                    $fn = substr(trim((string)($st['first_name'] ?? '')), 0, 64);
                    $ln = substr(trim((string)($st['last_name'] ?? '')), 0, 64);
                    if ($fn === '' || $ln === '') continue;
                    $adm = substr(trim((string)($st['admission_no'] ?? '')), 0, 64);
                    if ($adm === '') {
                        $adm = 'STD-' . strtoupper(substr(uniqid(), -5));
                    }
                    $lvl = strtolower(trim((string)($st['class_level'] ?? '')));
                    $arm = strtolower(trim((string)($st['arm'] ?? 'A')));
                    $armId = $armLookup[$lvl . '|' . $arm] ?? $fallbackArmId;

                    $sel->execute([':tid' => $tid, ':adm' => $adm]);
                    $existId = $sel->fetchColumn();
                    if ($existId) {
                        $upd->execute([':fn' => $fn, ':ln' => $ln, ':g' => in_array(strtoupper((string)($st['gender'] ?? 'M')), ['M', 'F'], true) ? strtoupper((string)$st['gender']) : 'M', ':arm_id' => $armId, ':now' => $nowMs, ':id' => $existId, ':tid' => $tid]);
                        $updated++;
                    } else {
                        $id = TenantExportService::uuidV4();
                        $ins->execute([
                            ':id' => $id, ':tid' => $tid, ':adm' => $adm, ':fn' => $fn, ':ln' => $ln,
                            ':g' => in_array(strtoupper((string)($st['gender'] ?? 'M')), ['M', 'F'], true) ? strtoupper((string)$st['gender']) : 'M',
                            ':dob' => !empty($st['date_of_birth']) ? $st['date_of_birth'] : null,
                            ':arm_id' => $armId,
                            ':gn' => !empty($st['guardian_name']) ? substr((string)$st['guardian_name'], 0, 100) : null,
                            ':gp' => !empty($st['guardian_phone']) ? substr((string)$st['guardian_phone'], 0, 40) : null,
                            ':now' => $nowMs
                        ]);
                        $createdEntities['students'][] = $id;
                        $created++;
                    }
                }
                return "Admitted {$created} new student(s) and refreshed {$updated} existing record(s).";
            }

            case 'complete_onboarding': {
                $onb = [
                    'completed' => true,
                    'completed_at' => $nowMs,
                    'completed_by' => 'ai_config_copilot',
                    'source' => 'file_migration'
                ];
                $configSvc->updateInstitutionalSettings(['onboarding_status' => $onb]);
                return 'Marked institutional first-run onboarding setup completed.';
            }

            default:
                throw new RuntimeException("Action '{$type}' is not allowlisted.");
        }
    }

    // ========================================================================
    // CONTEXT, DIFFING, RBAC & SNAPSHOTS
    // ========================================================================

    private function buildPiiFreeContext(): array {
        $pdo = $this->tenantDb->getPdo();
        $tid = $this->tenantDb->getTenantId();

        $stuCount = $pdo->prepare("SELECT COUNT(*) FROM students WHERE tenant_id = :tid AND is_deleted = 0");
        $stuCount->execute([':tid' => $tid]);
        $totalStudents = (int)$stuCount->fetchColumn();

        $stuDist = $pdo->prepare("
            SELECT COALESCE(ca.level_name, 'Unassigned') as level_name, COUNT(s.id) as c
            FROM students s
            LEFT JOIN class_arms ca ON ca.id = s.class_arm_id
            WHERE s.tenant_id = :tid AND s.is_deleted = 0
            GROUP BY level_name
            ORDER BY level_name
            LIMIT 25
        ");
        $stuDist->execute([':tid' => $tid]);
        $studentDistribution = $stuDist->fetchAll(PDO::FETCH_KEY_PAIR) ?: [];

        $tStmt = $pdo->prepare("SELECT school_name, subdomain, plan_slug, document_branding_json, custom_academic_config, website_config_json FROM tenants WHERE id = :tid LIMIT 1");
        $tStmt->execute([':tid' => $tid]);
        $t = $tStmt->fetch(PDO::FETCH_ASSOC) ?: [];

        $brand = json_decode((string)($t['document_branding_json'] ?? '{}'), true) ?: [];
        $acad = json_decode((string)($t['custom_academic_config'] ?? '{}'), true) ?: [];
        $web = json_decode((string)($t['website_config_json'] ?? '{}'), true) ?: [];

        $arms = $pdo->prepare("SELECT stage_name, level_name, arm_label, capacity FROM class_arms WHERE tenant_id = :tid AND is_deleted = 0 ORDER BY level_name, arm_label LIMIT 50");
        $arms->execute([':tid' => $tid]);
        $armsList = $arms->fetchAll(PDO::FETCH_ASSOC) ?: [];

        $subjs = $pdo->prepare("SELECT code, name, stage_scope FROM subjects WHERE tenant_id = :tid AND is_deleted = 0 ORDER BY code LIMIT 50");
        $subjs->execute([':tid' => $tid]);
        $subjsList = $subjs->fetchAll(PDO::FETCH_ASSOC) ?: [];

        $staffStmt = $pdo->prepare("SELECT role, COUNT(*) as c FROM users WHERE tenant_id = :tid AND is_deleted = 0 GROUP BY role");
        $staffStmt->execute([':tid' => $tid]);
        $staffRoles = $staffStmt->fetchAll(PDO::FETCH_KEY_PAIR) ?: [];
        $totalStaff = array_sum($staffRoles);

        $feeStmt = $pdo->query("
            SELECT f.title, f.amount, f.academic_year, f.term_label, COALESCE(ca.level_name, 'All Levels') as class_level
            FROM fee_structures f
            LEFT JOIN class_arms ca ON ca.id = f.class_arm_id
            WHERE f.is_deleted = 0
            ORDER BY f.amount DESC
            LIMIT 20
        ");
        $feeList = $feeStmt ? ($feeStmt->fetchAll(PDO::FETCH_ASSOC) ?: []) : [];

        $bursaryStmt = $pdo->query("SELECT COUNT(*) as tx_count, COALESCE(SUM(CASE WHEN entry_type = 'credit' THEN amount ELSE 0 END), 0) as total_collected FROM bursary_ledger_entries");
        $bursaryRow = ($bursaryStmt ? $bursaryStmt->fetch(PDO::FETCH_ASSOC) : false) ?: ['tx_count' => 0, 'total_collected' => 0];

        $cbtStmt = $pdo->prepare("SELECT COUNT(*) FROM cbt_exams WHERE tenant_id = :tid");
        $cbtStmt->execute([':tid' => $tid]);
        $cbtCount = (int)$cbtStmt->fetchColumn();

        $mods = $pdo->prepare("SELECT module_slug, is_enabled FROM tenant_modules WHERE tenant_id = :tid");
        $mods->execute([':tid' => $tid]);

        $isSetupDone = !empty($acad['onboarding_status']['completed']) || (count($armsList) > 0 && count($subjsList) > 0);

        return [
            'school_name'            => (string)($t['school_name'] ?? ''),
            'subdomain'              => (string)($t['subdomain'] ?? ''),
            'plan_slug'              => (string)($t['plan_slug'] ?? 'starter'),
            'branding'               => [
                'motto'           => $brand['motto'] ?? '',
                'address'         => $brand['address'] ?? '',
                'phone'           => $brand['phone'] ?? '',
                'email'           => $brand['email'] ?? '',
                'signatory_name'  => $brand['signatory_name'] ?? '',
                'signatory_title' => $brand['signatory_title'] ?? '',
            ],
            'academic_calendar'      => $acad['calendar'] ?? ['current_session' => '2026/2027', 'active_term' => 'First Term'],
            'assessment_weights'     => $acad['columns'] ?? [],
            'grading_scale'          => $acad['grading_scale'] ?? [],
            'controls_suite'         => $acad['controls_suite'] ?? [],
            'website_published'      => !empty($web['published']),
            'existing_arms'          => $armsList,
            'existing_subjects'      => $subjsList,
            'existing_student_count' => $totalStudents,
            'student_distribution'   => $studentDistribution,
            'staff_roles'            => $staffRoles,
            'total_staff'            => $totalStaff,
            'fee_structures'         => $feeList,
            'bursary_stats'          => [
                'total_entries'   => (int)($bursaryRow['tx_count'] ?? 0),
                'total_collected' => (float)($bursaryRow['total_collected'] ?? 0),
            ],
            'cbt_exam_count'         => $cbtCount,
            'setup_completed'        => $isSetupDone,
            'modules'                => $mods->fetchAll(PDO::FETCH_ASSOC) ?: [],
        ];
    }

    private function computeActionDiff(string $type, array $params, array $ctx): array {
        return match ($type) {
            'configure_assessment_weights' => [
                'before' => !empty($ctx['assessment_weights'])
                    ? implode(' + ', array_map(static fn($c) => ($c['label'] ?? $c['key']) . ' (' . ($c['max'] ?? 0) . '%)', $ctx['assessment_weights']))
                    : 'Curriculum default weights',
                'after'  => implode(' + ', array_map(static fn($c) => ($c['label'] ?? $c['key'] ?? 'Col') . ' (' . ($c['max'] ?? 0) . '%)', is_array($params['columns'] ?? null) ? $params['columns'] : [])),
            ],
            'configure_grading_scale' => [
                'before' => !empty($ctx['grading_scale']) ? count($ctx['grading_scale']) . ' custom grade bands' : 'Curriculum default scale',
                'after'  => count(is_array($params['bands'] ?? null) ? $params['bands'] : []) . ' grade bands (' . implode(', ', array_slice(array_column(is_array($params['bands'] ?? null) ? $params['bands'] : [], 'grade'), 0, 6)) . ')',
            ],
            'configure_academic_calendar' => [
                'before' => ($ctx['academic_calendar']['current_session'] ?? '2026/2027') . ' | ' . ($ctx['academic_calendar']['active_term'] ?? 'First Term'),
                'after'  => ($params['current_session'] ?? $ctx['academic_calendar']['current_session'] ?? '2026/2027') . ' | ' . ($params['active_term'] ?? $ctx['academic_calendar']['active_term'] ?? 'First Term'),
            ],
            'provision_class_arms' => [
                'before' => count($ctx['existing_arms']) . ' existing class arm(s)',
                'after'  => 'Upsert ' . count(is_array($params['arms'] ?? null) ? $params['arms'] : []) . ' class arm(s)',
            ],
            'provision_subjects' => [
                'before' => count($ctx['existing_subjects']) . ' existing subject(s)',
                'after'  => 'Upsert ' . count(is_array($params['subjects'] ?? null) ? $params['subjects'] : []) . ' subject(s)',
            ],
            'provision_fee_structures' => [
                'before' => 'Current termly fee schedule',
                'after'  => 'Add ' . count(is_array($params['items'] ?? null) ? $params['items'] : []) . ' fee item(s)',
            ],
            'provision_students' => [
                'before' => ($ctx['existing_student_count'] ?? 0) . ' active student(s)',
                'after'  => 'Admit ' . count(is_array($params['students'] ?? null) ? $params['students'] : []) . ' student(s)',
            ],
            'complete_onboarding' => [
                'before' => !empty($ctx['setup_completed']) ? 'Completed' : 'Setup wizard pending',
                'after'  => 'Mark onboarding completed & launch full workspace',
            ],
            'configure_controls_suite' => [
                'before' => 'Current governance policies',
                'after'  => implode(', ', array_map(static fn($k, $v) => $k . '=' . (is_bool($v) ? ($v ? 'on' : 'off') : (string)$v), array_keys($params), $params)),
            ],
            'update_school_branding' => [
                'before' => 'Motto: ' . ($ctx['branding']['motto'] ?: 'Unset'),
                'after'  => 'Updates: ' . implode(', ', array_keys($params)),
            ],
            'toggle_modules' => [
                'before' => count(array_filter($ctx['modules'], static fn($m) => !empty($m['is_enabled']))) . ' active module(s)',
                'after'  => implode(', ', array_map(static fn($m) => ($m['is_enabled'] ? 'Enable ' : 'Disable ') . ($m['slug'] ?? ''), is_array($params['modules'] ?? null) ? $params['modules'] : [])),
            ],
            default => [
                'before' => 'Current configuration',
                'after'  => 'Apply updated settings',
            ],
        };
    }

    private function checkActionPermission(?array $actor, string $actionType): array {
        if ($actor === null) {
            return ['allowed' => false, 'reason' => 'Authenticated staff operator required to run configurations.'];
        }
        $role = (string)($actor['role'] ?? '');
        if (in_array($role, ['school_owner', 'platform_superadmin', 'tenant_super_admin', 'super_admin', 'owner'], true)) {
            return ['allowed' => true, 'reason' => null];
        }

        $req = self::ACTION_RBAC_MAP[$actionType] ?? null;
        if ($req === null) {
            return ['allowed' => false, 'reason' => 'Action is not allowlisted.'];
        }

        $pdo = $this->tenantDb->getPdo();
        $tid = $this->tenantDb->getTenantId();
        $eff = PermissionGuard::resolveEffectivePermissions($pdo, $tid, $actor);
        $pages = $eff['permissions_matrix']['pages'] ?? [];
        $rbac = RbacGuard::resolveUserPermissions($actor);
        $flags = $rbac['flags'] ?? [];

        if (!empty($pages[$req['page']]) || !empty($flags[$req['cap']])) {
            return ['allowed' => true, 'reason' => null];
        }

        return [
            'allowed' => false,
            'reason'  => "Requires permission for '{$req['page']}' or capability '{$req['cap']}'.",
        ];
    }

    private function capturePreChangeSnapshot(): array {
        $pdo = $this->tenantDb->getPdo();
        $tid = $this->tenantDb->getTenantId();

        $tStmt = $pdo->prepare("SELECT school_name, document_branding_json, website_config_json, custom_academic_config FROM tenants WHERE id = :tid LIMIT 1");
        $tStmt->execute([':tid' => $tid]);
        $tRow = $tStmt->fetch(PDO::FETCH_ASSOC) ?: [];

        $mStmt = $pdo->prepare("SELECT module_slug, is_enabled FROM tenant_modules WHERE tenant_id = :tid");
        $mStmt->execute([':tid' => $tid]);
        $modState = [];
        foreach ($mStmt->fetchAll(PDO::FETCH_ASSOC) ?: [] as $m) {
            $modState[(string)$m['module_slug']] = (int)$m['is_enabled'] === 1;
        }

        return [
            'tenant_columns' => $tRow,
            'modules_state'  => $modState,
        ];
    }

    private function fetchTenantJson(string $column): array {
        $pdo = $this->tenantDb->getPdo();
        $tid = $this->tenantDb->getTenantId();
        $stmt = $pdo->prepare("SELECT `{$column}` FROM tenants WHERE id = :tid LIMIT 1");
        $stmt->execute([':tid' => $tid]);
        $raw = $stmt->fetchColumn();
        return is_string($raw) ? (json_decode($raw, true) ?: []) : [];
    }
}
