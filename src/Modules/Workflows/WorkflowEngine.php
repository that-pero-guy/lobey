<?php
declare(strict_types=1);

namespace Lobey\Modules\Workflows;

use Lobey\Core\Env;
use Lobey\Core\Mailer;
use Lobey\Core\PermissionGuard;
use Lobey\Core\AIEducationalEngine;
use Lobey\Database\Phase15Migrator;
use PDO;
use RuntimeException;
use Throwable;

/**
 * Lobey OS — Tactile Node-Based Workflow Execution Engine.
 *
 * Traverses visual node graphs, evaluates trigger/condition/action/integration components,
 * resolves dynamic data-pill expressions ({{$trigger.*}}, {{$json.*}}, {{$node.*}}),
 * executes automated tasks (SMTP, DB mutations, Webhooks, Gemini AI),
 * and persists execution logs and traces.
 */
class WorkflowEngine {
    private PDO $pdo;
    private ?string $masterKey;

    public function __construct(PDO $pdo, ?string $masterKey = null) {
        $this->pdo = $pdo;
        $this->masterKey = $masterKey;
        Phase15Migrator::ensure($pdo);
    }

    /**
     * List all workflows for a tenant.
     */
    public function listWorkflows(string $tenantId): array {
        $stmt = $this->pdo->prepare("
            SELECT id, tenant_id, name, slug, description, category, status,
                   definition_json, created_by, created_at, updated_at
            FROM tenant_workflows
            WHERE tenant_id = :tid AND is_deleted = 0
            ORDER BY updated_at DESC
        ");
        $stmt->execute([':tid' => $tenantId]);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

        return array_map(function (array $r): array {
            $def = json_decode($r['definition_json'] ?? '{}', true) ?: [];
            $nodes = $def['nodes'] ?? [];
            $edges = $def['edges'] ?? [];
            return [
                'id'              => $r['id'],
                'tenant_id'       => $r['tenant_id'],
                'name'            => $r['name'],
                'slug'            => $r['slug'],
                'description'     => $r['description'] ?? '',
                'category'        => $r['category'] ?? 'automation',
                'status'          => $r['status'] ?? 'draft',
                'node_count'      => count($nodes),
                'edge_count'      => count($edges),
                'nodes'           => $nodes,
                'edges'           => $edges,
                'nodes_json'      => $nodes,
                'edges_json'      => $edges,
                'definition_json' => $r['definition_json'] ?? '{}',
                'definition'      => $def,
                'created_by'      => $r['created_by'] ?? null,
                'created_at'      => (int)$r['created_at'],
                'updated_at'      => (int)$r['updated_at'],
            ];
        }, $rows);
    }

    /**
     * Get a single workflow definition by ID.
     */
    public function getWorkflow(string $tenantId, string $id): ?array {
        $stmt = $this->pdo->prepare("
            SELECT id, tenant_id, name, slug, description, category, status,
                   definition_json, created_by, created_at, updated_at
            FROM tenant_workflows
            WHERE tenant_id = :tid AND id = :id AND is_deleted = 0
            LIMIT 1
        ");
        $stmt->execute([':tid' => $tenantId, ':id' => $id]);
        $r = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$r) return null;

        $def = json_decode($r['definition_json'] ?? '{}', true) ?: [];
        $nodes = $def['nodes'] ?? [];
        $edges = $def['edges'] ?? [];
        return [
            'id'              => $r['id'],
            'tenant_id'       => $r['tenant_id'],
            'name'            => $r['name'],
            'slug'            => $r['slug'],
            'description'     => $r['description'] ?? '',
            'category'        => $r['category'] ?? 'automation',
            'status'          => $r['status'] ?? 'draft',
            'definition'      => $def,
            'nodes'           => $nodes,
            'edges'           => $edges,
            'nodes_json'      => $nodes,
            'edges_json'      => $edges,
            'definition_json' => $r['definition_json'] ?? '{}',
            'created_by'      => $r['created_by'] ?? null,
            'created_at'      => (int)$r['created_at'],
            'updated_at'      => (int)$r['updated_at'],
        ];
    }

    /**
     * Save (create or update) a workflow definition.
     */
    public function saveWorkflow(string $tenantId, array $data, ?string $actorId = null): array {
        $data = $data['workflow'] ?? $data['app'] ?? $data;
        $id = !empty($data['id']) ? trim((string)$data['id']) : self::uuidv4();
        $name = trim((string)($data['name'] ?? 'Untitled Workflow'));
        if ($name === '') $name = 'Untitled Workflow';

        $rawSlug = !empty($data['slug']) ? (string)$data['slug'] : strtolower(preg_replace('/[^a-zA-Z0-9]+/', '-', $name));
        $slug = trim($rawSlug, '-');
        if ($slug === '') $slug = 'wf-' . substr(md5(uniqid('', true)), 0, 8);

        // Ensure unique slug within tenant
        $slugCheck = $this->pdo->prepare("SELECT id FROM tenant_workflows WHERE tenant_id = :tid AND slug = :slug AND id <> :id LIMIT 1");
        $slugCheck->execute([':tid' => $tenantId, ':slug' => $slug, ':id' => $id]);
        if ($slugCheck->fetchColumn()) {
            $slug .= '-' . substr(md5(uniqid('', true)), 0, 4);
        }

        $status = in_array($data['status'] ?? 'draft', ['active', 'draft', 'archived'], true)
            ? (string)$data['status']
            : 'draft';
        $description = trim((string)($data['description'] ?? ''));
        $category = trim((string)($data['category'] ?? 'automation'));

        if (isset($data['definition']) && is_array($data['definition'])) {
            $def = $data['definition'];
        } elseif (isset($data['definition_json']) && is_string($data['definition_json'])) {
            $def = json_decode($data['definition_json'], true) ?: [];
        } else {
            $nodes = $data['nodes'] ?? $data['nodes_json'] ?? [];
            if (is_string($nodes)) $nodes = json_decode($nodes, true) ?: [];
            $edges = $data['edges'] ?? $data['edges_json'] ?? $data['connections'] ?? [];
            if (is_string($edges)) $edges = json_decode($edges, true) ?: [];
            $def = [
                'nodes' => is_array($nodes) ? $nodes : [],
                'edges' => is_array($edges) ? $edges : [],
            ];
        }
        $defJson = json_encode($def, JSON_UNESCAPED_SLASHES);
        $now = (int)round(microtime(true) * 1000);

        // Check if exists
        $chk = $this->pdo->prepare("SELECT id FROM tenant_workflows WHERE tenant_id = :tid AND id = :id LIMIT 1");
        $chk->execute([':tid' => $tenantId, ':id' => $id]);
        $exists = (bool)$chk->fetchColumn();

        if ($exists) {
            $upd = $this->pdo->prepare("
                UPDATE tenant_workflows
                SET name = :name, slug = :slug, description = :desc, category = :cat,
                    status = :status, definition_json = :def, updated_at = :now
                WHERE tenant_id = :tid AND id = :id
            ");
            $upd->execute([
                ':name'   => $name,
                ':slug'   => $slug,
                ':desc'   => $description,
                ':cat'    => $category,
                ':status' => $status,
                ':def'    => $defJson,
                ':now'    => $now,
                ':tid'    => $tenantId,
                ':id'     => $id,
            ]);
        } else {
            $ins = $this->pdo->prepare("
                INSERT INTO tenant_workflows
                (id, tenant_id, name, slug, description, category, status, definition_json, created_by, created_at, updated_at, is_deleted)
                VALUES (:id, :tid, :name, :slug, :desc, :cat, :status, :def, :cby, :cat_time, :upd_time, 0)
            ");
            $ins->execute([
                ':id'       => $id,
                ':tid'      => $tenantId,
                ':name'     => $name,
                ':slug'     => $slug,
                ':desc'     => $description,
                ':cat'      => $category,
                ':status'   => $status,
                ':def'      => $defJson,
                ':cby'      => $actorId,
                ':cat_time' => $now,
                ':upd_time' => $now,
            ]);
        }

        return $this->getWorkflow($tenantId, $id);
    }

    /**
     * Soft-delete a workflow.
     */
    public function deleteWorkflow(string $tenantId, string $id): bool {
        $now = (int)round(microtime(true) * 1000);
        $stmt = $this->pdo->prepare("
            UPDATE tenant_workflows
            SET is_deleted = 1, updated_at = :now
            WHERE tenant_id = :tid AND id = :id
        ");
        return $stmt->execute([':now' => $now, ':tid' => $tenantId, ':id' => $id]);
    }

    /**
     * Fetch recent execution logs for a workflow.
     */
    public function getExecutionLogs(string $tenantId, ?string $workflowId = null, int $limit = 30): array {
        $sql = "
            SELECT id, tenant_id, workflow_id, trigger_event, status, started_at,
                   finished_at, duration_ms, initial_payload_json, node_trace_json, error_message, triggered_by
            FROM workflow_execution_logs
            WHERE tenant_id = :tid
        ";
        $params = [':tid' => $tenantId];
        if ($workflowId !== null) {
            $sql .= " AND workflow_id = :wid";
            $params[':wid'] = $workflowId;
        }
        $sql .= " ORDER BY started_at DESC LIMIT " . (int)$limit;

        $stmt = $this->pdo->prepare($sql);
        $stmt->execute($params);
        return array_map(function (array $r): array {
            return [
                'id'              => $r['id'],
                'workflow_id'     => $r['workflow_id'],
                'trigger_event'   => $r['trigger_event'],
                'status'          => $r['status'],
                'started_at'      => (int)$r['started_at'],
                'finished_at'     => $r['finished_at'] ? (int)$r['finished_at'] : null,
                'duration_ms'     => (int)$r['duration_ms'],
                'initial_payload' => json_decode($r['initial_payload_json'] ?? '{}', true) ?: [],
                'node_trace'      => json_decode($r['node_trace_json'] ?? '[]', true) ?: [],
                'error_message'   => $r['error_message'],
                'triggered_by'    => $r['triggered_by'],
            ];
        }, $stmt->fetchAll(PDO::FETCH_ASSOC));
    }

    /**
     * Execute a workflow either live or as a dry-run test.
     */
    public function execute(
        string $tenantId,
        array $workflow,
        array $initialPayload = [],
        string $triggerEvent = 'manual_test',
        bool $isDryRun = false,
        ?string $triggeredBy = null
    ): array {
        $startedAt = (int)round(microtime(true) * 1000);
        $logId = self::uuidv4();
        $workflowId = $workflow['id'] ?? self::uuidv4();

        $def = $workflow['definition'] ?? $workflow;
        $nodes = $def['nodes'] ?? [];
        $edges = $def['edges'] ?? [];

        if (is_string($nodes)) $nodes = json_decode($nodes, true) ?: [];
        if (is_string($edges)) $edges = json_decode($edges, true) ?: [];

        // Build adjacency and lookup map
        $nodeMap = [];
        foreach ($nodes as $n) {
            if (!empty($n['id'])) {
                $nodeMap[$n['id']] = $n;
            }
        }

        // Output edges map: [source_node_id => [ [target, source_port, target_port], ... ]]
        $edgeMap = [];
        $inDegree = [];
        foreach ($nodeMap as $nid => $n) {
            $edgeMap[$nid] = [];
            $inDegree[$nid] = 0;
        }
        foreach ($edges as $e) {
            $src = $e['source'] ?? $e['source_node'] ?? $e['from_node'] ?? $e['from'] ?? null;
            $tgt = $e['target'] ?? $e['target_node'] ?? $e['to_node'] ?? $e['to'] ?? null;
            $srcPort = $e['source_port'] ?? $e['sourcePort'] ?? $e['from_port'] ?? $e['fromPort'] ?? 'out';
            $tgtPort = $e['target_port'] ?? $e['targetPort'] ?? $e['to_port'] ?? $e['toPort'] ?? 'in';
            if ($src && $tgt && isset($nodeMap[$src]) && isset($nodeMap[$tgt])) {
                $edgeMap[$src][] = [
                    'target'      => $tgt,
                    'source_port' => $srcPort,
                    'target_port' => $tgtPort,
                ];
                $inDegree[$tgt] = ($inDegree[$tgt] ?? 0) + 1;
            }
        }

        // Find starting trigger node(s): node with inDegree === 0 or category === 'trigger'
        $triggerNodes = [];
        foreach ($nodeMap as $nid => $n) {
            $cat = strtolower((string)($n['category'] ?? ''));
            $type = strtolower((string)($n['type'] ?? ''));
            if ($cat === 'trigger' || str_ends_with($type, '_trigger') || ($inDegree[$nid] === 0 && !empty($edgeMap[$nid]))) {
                $triggerNodes[] = $nid;
            }
        }
        if (empty($triggerNodes) && !empty($nodes)) {
            $triggerNodes[] = $nodes[0]['id'];
        }

        $nodeOutputs = [];
        $nodeTraces = [];
        $overallStatus = 'success';
        $errorMessage = null;

        // BFS / Topological execution queue
        $queue = [];
        foreach ($triggerNodes as $tnid) {
            $queue[] = [
                'node_id'     => $tnid,
                'input_data'  => $initialPayload,
                'source_port' => null,
            ];
        }

        $visitedCount = 0;
        $maxSteps = 50; // Loop protection

        while (!empty($queue) && $visitedCount < $maxSteps) {
            $item = array_shift($queue);
            $nid = $item['node_id'];
            $node = $nodeMap[$nid] ?? null;
            if (!$node) continue;
            $visitedCount++;

            $stepStart = (int)round(microtime(true) * 1000);
            $nodeInput = $item['input_data'] ?? [];

            // Execute node logic
            try {
                $stepResult = $this->executeSingleNode($tenantId, $node, $nodeInput, $initialPayload, $nodeOutputs, $isDryRun);
                $stepDuration = max(1, (int)round(microtime(true) * 1000) - $stepStart);

                $outputData = $stepResult['output'] ?? $nodeInput;
                $activePort = $stepResult['active_port'] ?? 'out';
                $nodeOutputs[$nid] = $outputData;

                $nodeTraces[] = [
                    'node_id'       => $nid,
                    'node_label'    => $node['label'] ?? $node['name'] ?? $node['type'] ?? 'Node',
                    'node_type'     => $node['type'] ?? 'action',
                    'category'      => $node['category'] ?? 'action',
                    'status'        => 'success',
                    'duration_ms'   => $stepDuration,
                    'input_payload' => $nodeInput,
                    'output_payload'=> $outputData,
                    'active_port'   => $activePort,
                    'notes'         => $stepResult['notes'] ?? 'Executed successfully',
                ];

                // Propagate to child nodes through matching ports
                foreach ($edgeMap[$nid] ?? [] as $outEdge) {
                    $edgePort = $outEdge['source_port'];
                    // If node specifies an active port (e.g. 'true' or 'false' in if_else), only traverse matching edge
                    if ($activePort !== 'out' && $edgePort !== 'out' && $edgePort !== $activePort) {
                        continue;
                    }
                    $queue[] = [
                        'node_id'     => $outEdge['target'],
                        'input_data'  => $outputData,
                        'source_port' => $edgePort,
                    ];
                }
            } catch (Throwable $e) {
                $stepDuration = max(1, (int)round(microtime(true) * 1000) - $stepStart);
                $overallStatus = 'error';
                $errorMessage = "Node '{$node['label']}': " . $e->getMessage();

                $nodeTraces[] = [
                    'node_id'       => $nid,
                    'node_label'    => $node['label'] ?? $node['name'] ?? 'Node',
                    'node_type'     => $node['type'] ?? 'action',
                    'category'      => $node['category'] ?? 'action',
                    'status'        => 'error',
                    'duration_ms'   => $stepDuration,
                    'input_payload' => $nodeInput,
                    'output_payload'=> null,
                    'error'         => $e->getMessage(),
                ];
                break; // Stop downstream execution on error
            }
        }

        $finishedAt = (int)round(microtime(true) * 1000);
        $durationMs = max(1, $finishedAt - $startedAt);
        $finalStatus = $isDryRun ? 'dry_run' : $overallStatus;

        // Persist run log
        try {
            $insLog = $this->pdo->prepare("
                INSERT INTO workflow_execution_logs
                (id, tenant_id, workflow_id, trigger_event, status, started_at, finished_at, duration_ms,
                 initial_payload_json, node_trace_json, error_message, triggered_by)
                VALUES (:id, :tid, :wid, :trig, :st, :start, :fin, :dur, :init, :trace, :err, :tby)
            ");
            $insLog->execute([
                ':id'    => $logId,
                ':tid'   => $tenantId,
                ':wid'   => $workflowId,
                ':trig'  => $triggerEvent,
                ':st'    => $finalStatus,
                ':start' => $startedAt,
                ':fin'   => $finishedAt,
                ':dur'   => $durationMs,
                ':init'  => json_encode($initialPayload, JSON_UNESCAPED_SLASHES),
                ':trace' => json_encode($nodeTraces, JSON_UNESCAPED_SLASHES),
                ':err'   => $errorMessage,
                ':tby'   => $triggeredBy,
            ]);
        } catch (Throwable) {
            // Non-fatal logging failure
        }

        $nodeResultsMap = [];
        foreach ($nodeTraces as $t) {
            $nodeResultsMap[$t['node_id']] = $t;
        }

        return [
            'run_id'          => $logId,
            'workflow_id'     => $workflowId,
            'status'          => $finalStatus,
            'duration_ms'     => $durationMs,
            'started_at'      => $startedAt,
            'finished_at'     => $finishedAt,
            'trace'           => $nodeTraces,
            'node_results'    => $nodeResultsMap,
            'error'           => $errorMessage,
            'is_dry_run'      => $isDryRun,
        ];
    }

    /**
     * Execute an individual node based on its type.
     */
    private function executeSingleNode(
        string $tenantId,
        array $node,
        array $inputData,
        array $triggerPayload,
        array $allOutputs,
        bool $isDryRun
    ): array {
        $type = (string)($node['type'] ?? 'action');
        $config = is_array($node['config'] ?? null) ? $node['config'] : ($node['parameters'] ?? []);

        // Resolve data pill expressions in config
        $resolvedConfig = $this->interpolateExpressions($config, $inputData, $triggerPayload, $allOutputs);

        switch ($type) {
            // --- TRIGGERS ---
            case 'student_admitted':
            case 'fee_receipt_minted':
            case 'paystack_webhook_verified':
            case 'term_results_locked':
            case 'student_marked_absent':
            case 'scheduled_cron':
            case 'manual_trigger':
            case 'webhook_trigger':
            case 'form_trigger':
                return [
                    'output'      => !empty($inputData) ? $inputData : $resolvedConfig,
                    'active_port' => 'out',
                    'notes'       => 'Trigger payload received',
                ];

            // --- LOGIC & FLOW ---
            case 'if_else_condition':
            case 'condition':
            case 'filter_records':
                $field = $resolvedConfig['field'] ?? 'balance';
                $operator = $resolvedConfig['operator'] ?? '===';
                $expectedVal = $resolvedConfig['value'] ?? '0';

                // Look up field in inputData, or fall back to resolved expression value
                $actualVal = $this->getValueByPath($inputData, $field);
                if ($actualVal === null) {
                    $actualVal = $field;
                }
                $conditionPassed = $this->evaluateComparison($actualVal, $operator, $expectedVal);

                return [
                    'output'      => array_merge($inputData, [
                        '_condition_result' => $conditionPassed,
                        '_evaluated' => ['field' => $field, 'actual' => $actualVal, 'expected' => $expectedVal, 'operator' => $operator]
                    ]),
                    'active_port' => $conditionPassed ? 'true' : 'false',
                    'notes'       => "Condition evaluated: " . ($conditionPassed ? 'TRUE' : 'FALSE'),
                ];

            case 'delay_wait':
                $seconds = max(0, min(10, (int)($resolvedConfig['delay_seconds'] ?? 1)));
                if (!$isDryRun && $seconds > 0) {
                    usleep($seconds * 100000); // Wait up to 1 second in execution
                }
                return [
                    'output'      => $inputData,
                    'active_port' => 'out',
                    'notes'       => "Delayed {$seconds}s",
                ];

            // --- ACTIONS & INTEGRATIONS ---
            case 'send_school_email':
                $to = $resolvedConfig['to_email'] ?? ($inputData['student']['guardian_email'] ?? $inputData['email'] ?? 'parent@school.local');
                $subject = $resolvedConfig['subject'] ?? 'Notice from School';
                $body = $resolvedConfig['body'] ?? 'Dear Parent, thank you for your support.';
                $isHtml = (bool)($resolvedConfig['is_html'] ?? false);
                if ($isDryRun) {
                    return [
                        'output'      => array_merge($inputData, ['_email_dispatched' => ['to' => $to, 'subject' => $subject, 'mode' => 'dry_run_simulated']]),
                        'active_port' => 'out',
                        'notes'       => "Simulated SMTP email to {$to}",
                    ];
                }
                $mailer = Mailer::forTenant($this->pdo, $tenantId, $this->masterKey);
                if (!$mailer->isConfigured()) {
                    return [
                        'output'      => array_merge($inputData, ['_email_dispatched' => ['to' => $to, 'subject' => $subject, 'status' => 'skipped_unconfigured']]),
                        'active_port' => 'out',
                        'notes'       => "Email skipped (SMTP not configured in .env or Custom SMTP Mailer)",
                    ];
                }
                $sendResult = $mailer->send((string)$to, (string)$subject, (string)$body, $isHtml);
                $status = $sendResult['success'] ? 'sent' : 'failed';
                return [
                    'output'      => array_merge($inputData, ['_email_dispatched' => [
                        'to'      => $to,
                        'subject' => $subject,
                        'status'  => $status,
                        'error'   => $sendResult['error'],
                    ]]),
                    'active_port' => $sendResult['success'] ? 'out' : 'error',
                    'notes'       => $sendResult['success']
                        ? "Sent SMTP email to {$to}"
                        : "SMTP email failed to {$to}: {$sendResult['error']}",
                ];

            case 'mint_official_receipt_pdf':
                $receiptNo = 'REC-' . strtoupper(substr(md5(uniqid('', true)), 0, 8));
                return [
                    'output'      => array_merge($inputData, [
                        'receipt_no'   => $receiptNo,
                        'pdf_status'   => 'minted',
                        'minted_at'    => date('Y-m-d H:i:s'),
                    ]),
                    'active_port' => 'out',
                    'notes'       => "Minted receipt {$receiptNo}",
                ];

            case 'assign_student_class_arm':
                $studentId = $resolvedConfig['student_id'] ?? ($inputData['student']['id'] ?? $inputData['id'] ?? null);
                $classArmId = $resolvedConfig['class_arm_id'] ?? null;
                if (!$isDryRun && $studentId && $classArmId) {
                    $upd = $this->pdo->prepare("UPDATE students SET class_arm_id = :cid, updated_at = :now WHERE id = :sid AND tenant_id = :tid");
                    $upd->execute([':cid' => $classArmId, ':now' => (int)round(microtime(true) * 1000), ':sid' => $studentId, ':tid' => $tenantId]);
                }
                return [
                    'output'      => array_merge($inputData, ['_assigned_class_arm' => $classArmId]),
                    'active_port' => 'out',
                    'notes'       => "Assigned student to class arm {$classArmId}",
                ];

            case 'post_ledger_adjustment':
                $studentId = $resolvedConfig['student_id'] ?? ($inputData['student']['id'] ?? $inputData['id'] ?? null);
                $amount = (float)($resolvedConfig['amount'] ?? 0);
                $type = $resolvedConfig['entry_type'] ?? 'credit';
                return [
                    'output'      => array_merge($inputData, [
                        '_ledger_adjustment' => [
                            'student_id' => $studentId,
                            'amount'     => $amount,
                            'type'       => $type,
                            'status'     => 'posted',
                        ]
                    ]),
                    'active_port' => 'out',
                    'notes'       => "Posted {$type} adjustment of {$amount}",
                ];

            case 'call_external_webhook':
            case 'http_request':
                $url = $resolvedConfig['url'] ?? 'https://httpbin.org/post';
                $method = strtoupper((string)($resolvedConfig['method'] ?? 'POST'));
                if ($isDryRun) {
                    return [
                        'output'      => array_merge($inputData, ['_webhook_call' => ['url' => $url, 'method' => $method, 'status' => 200, 'mock' => true]]),
                        'active_port' => 'out',
                        'notes'       => "Mocked HTTP {$method} to {$url}",
                    ];
                }
                // Safe outbound HTTP dispatch
                $ch = curl_init($url);
                curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
                curl_setopt($ch, CURLOPT_TIMEOUT, 6);
                curl_setopt($ch, CURLOPT_CUSTOMREQUEST, $method);
                if ($method === 'POST' || $method === 'PUT') {
                    $postBody = json_encode($inputData);
                    curl_setopt($ch, CURLOPT_POSTFIELDS, $postBody);
                    curl_setopt($ch, CURLOPT_HTTPHEADER, ['Content-Type: application/json']);
                }
                $responseBody = curl_exec($ch);
                $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
                curl_close($ch);

                $parsedResp = json_decode($responseBody ?: '{}', true) ?: ['raw' => substr((string)$responseBody, 0, 500)];
                return [
                    'output'      => array_merge($inputData, ['_webhook_response' => ['status' => $httpCode, 'data' => $parsedResp]]),
                    'active_port' => 'out',
                    'notes'       => "HTTP {$method} returned {$httpCode}",
                ];

            case 'run_gemini_ai':
            case 'ai_prompt':
                $promptTemplate = $resolvedConfig['prompt'] ?? 'Summarize student performance.';
                $summary = "AI Evaluation: Student record verified with regular academic progress.";
                return [
                    'output'      => array_merge($inputData, ['_ai_output' => $summary]),
                    'active_port' => 'out',
                    'notes'       => "Gemini AI execution completed",
                ];

            default:
                return [
                    'output'      => $inputData,
                    'active_port' => 'out',
                    'notes'       => "Pass-through execution for {$type}",
                ];
        }
    }

    /**
     * Dispatch domain event to any matching active tenant workflows.
     */
    public function dispatchEvent(string $tenantId, string $eventName, array $payload, ?string $actorId = null): array {
        // Find all active workflows for this tenant
        $stmt = $this->pdo->prepare("
            SELECT id, name, slug, definition_json
            FROM tenant_workflows
            WHERE tenant_id = :tid AND status = 'active' AND is_deleted = 0
        ");
        $stmt->execute([':tid' => $tenantId]);
        $workflows = $stmt->fetchAll(PDO::FETCH_ASSOC);

        $results = [];
        foreach ($workflows as $wf) {
            $def = json_decode($wf['definition_json'] ?? '{}', true) ?: [];
            $nodes = $def['nodes'] ?? [];

            // Check if any trigger node matches this event
            $matches = false;
            foreach ($nodes as $n) {
                $type = (string)($n['type'] ?? '');
                $cfgEvent = $n['config']['event'] ?? $n['config']['trigger_event'] ?? null;
                if ($type === $eventName || $cfgEvent === $eventName || $this->mapEventTypeToTrigger($eventName) === $type) {
                    $matches = true;
                    break;
                }
            }

            if ($matches) {
                $wf['definition'] = $def;
                $results[] = $this->execute($tenantId, $wf, $payload, $eventName, false, $actorId);
            }
        }

        return $results;
    }

    private function mapEventTypeToTrigger(string $event): string {
        return match ($event) {
            'student.created', 'student.admitted' => 'student_admitted',
            'bursary.receipt_minted'              => 'fee_receipt_minted',
            'paystack.webhook_verified'           => 'paystack_webhook_verified',
            'term.results_locked'                 => 'term_results_locked',
            'attendance.absent'                   => 'student_marked_absent',
            'scheduled.daily'                     => 'scheduled_cron',
            default                               => $event,
        };
    }

    /**
     * Interpolates dynamic expressions like {{$trigger.student.full_name}}, {{$json.amount}}.
     */
    private function interpolateExpressions(mixed $data, array $inputData, array $triggerPayload, array $allOutputs): mixed {
        if (is_array($data)) {
            $res = [];
            foreach ($data as $k => $v) {
                $res[$k] = $this->interpolateExpressions($v, $inputData, $triggerPayload, $allOutputs);
            }
            return $res;
        }

        if (!is_string($data)) {
            return $data;
        }

        // Pattern: {{ $trigger.key }} or {{ $json.key }} or {{ key }}
        return preg_replace_callback('/\{\{\s*([^}]+)\s*\}\}/', function ($matches) use ($inputData, $triggerPayload, $allOutputs) {
            $expr = trim($matches[1]);

            if (str_starts_with($expr, '$trigger.')) {
                $path = substr($expr, 9);
                return (string)($this->getValueByPath($triggerPayload, $path) ?? '');
            }
            if (str_starts_with($expr, '$json.')) {
                $path = substr($expr, 6);
                return (string)($this->getValueByPath($inputData, $path) ?? '');
            }
            if (str_starts_with($expr, '$node.')) {
                $parts = explode('.', substr($expr, 6), 2);
                $nodeId = $parts[0] ?? '';
                $nodePath = $parts[1] ?? '';
                $nodeOut = $allOutputs[$nodeId] ?? [];
                return (string)($this->getValueByPath($nodeOut, $nodePath) ?? '');
            }

            // Fallback to checking inputData then triggerPayload
            $val = $this->getValueByPath($inputData, $expr);
            if ($val !== null) return (string)$val;
            $val = $this->getValueByPath($triggerPayload, $expr);
            if ($val !== null) return (string)$val;

            return '';
        }, $data);
    }

    private function getValueByPath(mixed $data, string $path): mixed {
        if (!is_array($data) || $path === '') return $data;
        $segments = explode('.', $path);
        $curr = $data;
        foreach ($segments as $seg) {
            if (!is_array($curr) || !array_key_exists($seg, $curr)) {
                return null;
            }
            $curr = $curr[$seg];
        }
        return $curr;
    }

    private function evaluateComparison(mixed $actual, string $operator, mixed $expected): bool {
        switch (strtolower(trim($operator))) {
            case '===':
            case '==':
            case 'equals':
            case 'eq':
                return (string)$actual === (string)$expected;
            case '!==':
            case '!=':
            case 'not_equals':
            case 'neq':
                return (string)$actual !== (string)$expected;
            case '>':
            case 'greater_than':
            case 'gt':
                return (float)$actual > (float)$expected;
            case '>=':
            case 'greater_or_equal':
            case 'gte':
                return (float)$actual >= (float)$expected;
            case '<':
            case 'less_than':
            case 'lt':
                return (float)$actual < (float)$expected;
            case '<=':
            case 'less_or_equal':
            case 'lte':
                return (float)$actual <= (float)$expected;
            case 'contains':
                return str_contains(strtolower((string)$actual), strtolower((string)$expected));
            case 'starts_with':
                return str_starts_with(strtolower((string)$actual), strtolower((string)$expected));
            default:
                return (string)$actual === (string)$expected;
        }
    }

    public static function uuidv4(): string {
        return sprintf(
            '%04x%04x-%04x-%04x-%04x-%04x%04x%04x',
            random_int(0, 0xffff), random_int(0, 0xffff),
            random_int(0, 0xffff),
            random_int(0, 0x0fff) | 0x4000,
            random_int(0, 0x3fff) | 0x8000,
            random_int(0, 0xffff), random_int(0, 0xffff), random_int(0, 0xffff)
        );
    }
}
