<?php
declare(strict_types=1);

namespace Lobey\Modules\Migration;

use Lobey\Core\AIUsageTracker;
use Lobey\Core\Env;
use Lobey\Core\PermissionGuard;
use Lobey\Core\RateLimiter;
use Lobey\Database\TenantDB;
use Lobey\Modules\Marketplace\PluginVaultService;
use RuntimeException;
use Throwable;

/**
 * Lobey OS - Provider-Agnostic AI Migration, Onboarding & Configuration Advisor.
 *
 * Defaults to Google Gemini API (`gemini-2.5-flash`), with built-in adapters for
 * OpenAI and OpenAI-compatible / local Ollama endpoints using zero-dependency PHP cURL.
 *
 * Security & Privacy:
 *  - Enforces server-side PII masking on all sample rows before external LLM calls.
 *  - Never executes LLM output directly; always returns validated structured JSON plans.
 *  - Gracefully falls back to deterministic local rules/presets when no API key is set.
 */
class AiMigrationAdvisor {
    private TenantDB $tenantDb;
    private string $masterKey;
    private ?array $actor;
    private string $sessionTenantId;
    private string $lastUsedModel = '';

    public const ALLOWLISTED_CONFIG_ACTIONS = [
        'update_school_branding',
        'configure_academic_calendar',
        'configure_assessment_weights',
        'configure_grading_scale',
        'configure_controls_suite',
        'configure_sections_and_promotion',
        'configure_website_content',
        'provision_class_arms',
        'provision_subjects',
        'provision_fee_structures',
        'toggle_modules',
    ];

    public function __construct(
        TenantDB $tenantDb,
        string $masterKey = '',
        ?array $actor = null,
        string $sessionTenantId = ''
    ) {
        $this->tenantDb = $tenantDb;
        $this->masterKey = $masterKey;
        $this->actor = $actor;
        $this->sessionTenantId = $sessionTenantId;
    }

    private function guardAndRateLimit(string $feature): void {
        $pdo = $this->tenantDb->getPdo();
        $tid = $this->tenantDb->getTenantId();
        $role = (string)($this->actor['role'] ?? 'school_owner');
        $actorName = (string)($this->actor['email'] ?? $this->actor['id'] ?? 'system');
        $sessionTid = $this->sessionTenantId !== '' ? $this->sessionTenantId : $tid;

        // 1. RBAC & Tenant-ID consistency validation
        $guard = new PermissionGuard($pdo, $tid, $role, $sessionTid, $actorName);
        $guard->assert('smart_migrate');

        // 2. Sliding window rate limit check (60 calls per minute per tenant)
        (new RateLimiter($pdo))->check("ai_migration:$tid", 60, 60);

        // 3. AI token quota verification
        $tracker = new AIUsageTracker($pdo);
        if ($tracker->getRemaining($tid) <= 0) {
            PermissionGuard::logAudit($pdo, $tid, $actorName, 'ai_quota_exhausted', [
                'feature' => $feature,
            ]);
            throw new RuntimeException('AI token quota exhausted - purchase more tokens.', 402);
        }
    }

    private function trackUsageAndAudit(string $feature, string $model, int $requestBytes, int $responseBytes, ?string $prompt = null): int {
        $pdo = $this->tenantDb->getPdo();
        $tid = $this->tenantDb->getTenantId();
        $actorName = (string)($this->actor['email'] ?? $this->actor['id'] ?? 'system');

        $totalBytes = $requestBytes + $responseBytes;
        // Realistic token calculation: minimum 15 tokens per AI plan/call, plus 1 token per 120 bytes
        $tokens = max(15, (int)ceil($totalBytes / 120));

        $tracker = new AIUsageTracker($pdo);
        $tracker->addTokens($tid, $tokens);

        $details = [
            'feature'          => $feature,
            'model'            => $model,
            'tokens'           => $tokens,
            'tokens_remaining' => $tracker->getRemaining($tid),
            'request_bytes'    => $totalBytes,
        ];
        if ($prompt !== null && $prompt !== '') {
            $details['prompt_preview'] = substr($prompt, 0, 500);
        }

        PermissionGuard::logAudit($pdo, $tid, $actorName, 'ai_migration_call', $details);
        return $tokens;
    }

    /**
     * Resolve effective AI provider configuration (Tenant BYOK Vault -> .env fallback).
     */
    public function resolveConfig(): array {
        $provider = strtolower(trim(Env::get('AI_PROVIDER', 'gemini'))) ?: 'gemini';
        $model = trim(Env::get('AI_MODEL', ''));
        $apiKey = trim(Env::get('AI_API_KEY', ''));
        $baseUrl = rtrim(trim(Env::get('AI_BASE_URL', '')), '/');
        $source = $apiKey !== '' ? 'platform_env' : 'deterministic_fallback';

        // Check optional tenant-level BYOK in tenant_modules (`ai_migration_copilot`)
        if ($this->masterKey !== '') {
            try {
                $pdo = $this->tenantDb->getPdo();
                $tid = $this->tenantDb->getTenantId();
                $stmt = $pdo->prepare("
                    SELECT is_enabled, public_settings
                    FROM tenant_modules
                    WHERE tenant_id = :tid AND module_slug = 'ai_migration_copilot'
                    LIMIT 1
                ");
                $stmt->execute([':tid' => $tid]);
                $mod = $stmt->fetch(\PDO::FETCH_ASSOC);
                if ($mod && (int)$mod['is_enabled'] === 1) {
                    $pub = json_decode((string)($mod['public_settings'] ?? '{}'), true) ?: [];
                    $vault = new PluginVaultService($this->tenantDb, $this->masterKey);
                    $secrets = $vault->getDecryptedSecrets('ai_migration_copilot');
                    if (!empty($secrets['api_key'])) {
                        $apiKey = trim((string)$secrets['api_key']);
                        $source = 'tenant_vault';
                        if (!empty($pub['provider'])) {
                            $provider = strtolower(trim((string)$pub['provider']));
                        }
                        if (!empty($pub['model'])) {
                            $model = trim((string)$pub['model']);
                        }
                        if (!empty($pub['base_url'])) {
                            $baseUrl = rtrim(trim((string)$pub['base_url']), '/');
                        }
                    }
                }
            } catch (Throwable) {
                // Fall back silently to platform env
            }
        }

        if (!in_array($provider, ['gemini', 'openai', 'ollama'], true)) {
            $provider = 'gemini';
        }

        if ($model === '') {
            $model = match ($provider) {
                'openai' => 'gpt-4o-mini',
                'ollama' => 'llama3.1',
                default  => 'gemini-2.5-flash',
            };
        }

        if ($baseUrl === '') {
            $baseUrl = match ($provider) {
                'openai' => 'https://api.openai.com/v1',
                'ollama' => 'http://127.0.0.1:11434/v1',
                default  => 'https://generativelanguage.googleapis.com/v1beta',
            };
        }

        $configured = ($provider === 'ollama') ? true : ($apiKey !== '');

        return [
            'provider'   => $provider,
            'model'      => $model,
            'api_key'    => $apiKey,
            'base_url'   => $baseUrl,
            'configured' => $configured,
            'source'     => $configured ? $source : 'deterministic_fallback',
        ];
    }

    /**
     * Public non-secret status of AI availability for UI badges.
     */
    public function getStatus(): array {
        $cfg = $this->resolveConfig();
        return [
            'configured' => $cfg['configured'],
            'provider'   => $cfg['configured'] ? $cfg['provider'] : 'deterministic',
            'model'      => $cfg['configured'] ? $cfg['model'] : 'local-rules-v1',
            'source'     => $cfg['source'],
        ];
    }

    /**
     * Retrieve historical migration batches, remembered column mapping plans,
     * and historical academic sessions from the tenant's past migrations and assessment ledger.
     */
    public function getHistoricalMigrationContext(): array {
        $pdo = $this->tenantDb->getPdo();
        $tid = $this->tenantDb->getTenantId();
        \Lobey\Database\Phase11Migrator::ensure($pdo);

        $batchStmt = $pdo->prepare("
            SELECT id, source_format, source_filename, rows_imported, rows_updated, rows_skipped,
                   entity_summary_json, mapping_plan_json, session_context_json, created_at
            FROM migration_batches
            WHERE tenant_id = :tid AND status = 'committed'
            ORDER BY created_at DESC
            LIMIT 10
        ");
        $batchStmt->execute([':tid' => $tid]);
        $batches = $batchStmt->fetchAll(\PDO::FETCH_ASSOC) ?: [];

        $pastMappings = [];
        $rememberedSessions = [];
        $batchSummaries = [];

        foreach ($batches as $b) {
            $plan = json_decode((string)($b['mapping_plan_json'] ?? ''), true);
            if (is_array($plan) && !empty($plan)) {
                $pastMappings[] = [
                    'batch_id' => $b['id'],
                    'format'   => $b['source_format'],
                    'plan'     => $plan,
                ];
            }
            $sess = json_decode((string)($b['session_context_json'] ?? ''), true);
            if (is_array($sess)) {
                if (!empty($sess['academic_year'])) {
                    $rememberedSessions[$sess['academic_year']] = true;
                }
                if (is_array($sess['touched_sessions'] ?? null)) {
                    foreach ($sess['touched_sessions'] as $s) {
                        if (is_string($s) && $s !== '') {
                            $rememberedSessions[$s] = true;
                        }
                    }
                }
            }
            $batchSummaries[] = [
                'id'             => $b['id'],
                'created_at'     => $b['created_at'],
                'rows_imported'  => (int)$b['rows_imported'],
                'entity_summary' => json_decode((string)($b['entity_summary_json'] ?? '{}'), true),
            ];
        }

        // Discover distinct historical academic years and terms existing in assessments
        $sessStmt = $pdo->prepare("
            SELECT DISTINCT academic_year, term_label
            FROM assessments
            WHERE tenant_id = :tid AND is_deleted = 0
            ORDER BY academic_year DESC, term_label ASC
            LIMIT 50
        ");
        $sessStmt->execute([':tid' => $tid]);
        $existingPeriods = $sessStmt->fetchAll(\PDO::FETCH_ASSOC) ?: [];
        foreach ($existingPeriods as $ep) {
            if (!empty($ep['academic_year'])) {
                $rememberedSessions[$ep['academic_year']] = true;
            }
        }

        return [
            'tenant_id'           => $tid,
            'past_batches_count'  => count($batches),
            'recent_batches'      => $batchSummaries,
            'past_mapping_plans'  => $pastMappings,
            'remembered_sessions' => array_values(array_keys($rememberedSessions)),
            'existing_periods'    => $existingPeriods,
        ];
    }

    /**
     * 1. Privacy-Safe AI Schema Mapper for Data Migration.
     * Receives table name, headers, and up to 5 sample rows (re-masked server-side).
     * Integrates historical context and past session memory to ensure continuous learning.
     */
    public function analyzeSchemaForMigration(array $tablesSummary): array {
        $masked = $this->maskSchemaTables($tablesSummary);
        $cfg = $this->resolveConfig();
        $historical = $this->getHistoricalMigrationContext();
        $pdo = $this->tenantDb->getPdo();
        $tid = $this->tenantDb->getTenantId();
        $tracker = new AIUsageTracker($pdo);

        $this->guardAndRateLimit('schema_migration');

        if (!$cfg['configured']) {
            $tokensUsed = $this->trackUsageAndAudit('schema_migration', 'local-heuristics-v1', strlen(json_encode($masked)), 1024);
            return [
                'mode'               => 'deterministic',
                'provider'           => 'deterministic',
                'model'              => 'local-heuristics-v1',
                'note'               => 'No AI API key configured. Using local deterministic schema analysis with historical session memory.',
                'mappings'           => $this->deterministicSchemaFallback($masked, $historical),
                'historical_context' => $historical,
                'tokens_consumed'    => $tokensUsed,
                'tokens_remaining'   => $tracker->getRemaining($tid),
            ];
        }

        $systemPrompt = <<<PROMPT
You are Lobey OS Data Migration Schema Architect.
You receive table names, column headers, anonymized sample rows, and the school's historical session memory.
Return STRICT JSON ONLY (no markdown, no explanation outside JSON) with this exact schema:
{
  "mappings": [
    {
      "source_table": "string",
      "target_entity": "students|class_arms|subjects|fee_structures|assessments|bursary_ledger_entries|staff",
      "confidence": 0.0,
      "column_mapping": { "lobey_field": "source_header_name" },
      "transforms": [
        { "type": "split_full_name|split_class_arm|currency_parse|gender_normalize|date_parse", "source_column": "string", "notes": "string" }
      ],
      "notes": "short helpful note"
    }
  ]
}

Target Lobey fields by entity:
- students: admission_no, first_name, last_name, full_name, gender, date_of_birth, class_level, arm, class_combined, guardian_name, guardian_phone, opening_balance, status
- class_arms: stage_name, level_name, arm_label, capacity
- subjects: code, name, stage_scope
- fee_structures: title, amount, academic_year, term_label, class_level, arm
- assessments: admission_no, subject_code, subject, academic_year, term_label, ca1, ca2, exam, total_score, grade_letter, remark
- bursary_ledger_entries: admission_no, entry_type, amount, academic_year, term_label, title, receipt_no, payment_channel, external_reference
- staff: full_name, email, staff_or_student_code, role

Only map columns that actually exist in the source headers.
When mapping 'students', if a source column named 'username', 'reg_no', 'matric_no', or 'student_code' contains student admission codes (e.g. BCA/2024/001), prioritize mapping 'admission_no' to that column rather than a generic numeric 'id'.
PROMPT;

        $userPrompt = "Analyze these anonymized school tables and return the strict JSON mapping plan:\n"
            . json_encode($masked, JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT)
            . "\n\nHistorical School Migration Context & Remembered Sessions:\n"
            . json_encode($historical, JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT);

        try {
            $parsed = $this->callLlmJson($cfg, $systemPrompt, $userPrompt);
            $mappings = is_array($parsed['mappings'] ?? null) ? $parsed['mappings'] : [];
            if (empty($mappings)) {
                throw new RuntimeException('AI returned empty mapping list.');
            }
            $cleanMappings = $this->sanitizeAiMappings($mappings);

            // Supplement any source tables omitted by the AI model
            $mappedTables = array_map(fn($m) => strtolower(trim((string)($m['source_table'] ?? ''))), $cleanMappings);
            $missingTables = [];
            foreach ($masked as $t) {
                $tName = strtolower(trim((string)($t['table_name'] ?? '')));
                if (!in_array($tName, $mappedTables, true)) {
                    $missingTables[] = $t;
                }
            }
            if (!empty($missingTables)) {
                $fallbackMappings = $this->deterministicSchemaFallback($missingTables, $historical);
                $cleanMappings = array_merge($cleanMappings, $fallbackMappings);
            }

            $tokensUsed = $this->trackUsageAndAudit('schema_migration', $cfg['model'], strlen($systemPrompt) + strlen($userPrompt), strlen(json_encode($parsed, JSON_UNESCAPED_SLASHES)));
            return [
                'mode'               => 'ai',
                'provider'           => $cfg['provider'],
                'model'              => $cfg['model'],
                'mappings'           => $cleanMappings,
                'historical_context' => $historical,
                'tokens_consumed'    => $tokensUsed,
                'tokens_remaining'   => $tracker->getRemaining($tid),
            ];
        } catch (Throwable $e) {
            $tokensUsed = $this->trackUsageAndAudit('schema_migration', 'local-heuristics-v1', strlen(json_encode($masked)), 1024);
            return [
                'mode'               => 'deterministic_fallback',
                'provider'           => 'deterministic',
                'model'              => 'local-heuristics-v1',
                'note'               => 'AI service unavailable (' . $e->getMessage() . '). Applied local deterministic schema mapping instead.',
                'mappings'           => $this->deterministicSchemaFallback($masked, $historical),
                'historical_context' => $historical,
                'tokens_consumed'    => $tokensUsed,
                'tokens_remaining'   => $tracker->getRemaining($tid),
            ];
        }
    }

    /**
     * 2. AI Onboarding Wizard Pre-Fill Generator.
     * Converts a plain-text school description or uploaded schema summary into Steps 1-4 draft state.
     */
    public function generateOnboardingConfig(string $promptText, ?array $uploadedSchema = null): array {
        $prompt = trim($promptText);
        if ($prompt === '' && empty($uploadedSchema)) {
            throw new RuntimeException('Describe your school or upload a file to generate onboarding setup.', 422);
        }

        $this->guardAndRateLimit('onboarding_config');

        $cfg = $this->resolveConfig();
        $maskedSchema = !empty($uploadedSchema) ? $this->maskSchemaTables($uploadedSchema) : null;
        $pdo = $this->tenantDb->getPdo();
        $tid = $this->tenantDb->getTenantId();
        $tracker = new AIUsageTracker($pdo);

        if (!$cfg['configured']) {
            $tokensUsed = $this->trackUsageAndAudit('onboarding_config', 'local-onboarding-v1', strlen($prompt), 1024, $prompt);
            return [
                'mode'             => 'deterministic',
                'provider'         => 'deterministic',
                'model'            => 'local-onboarding-v1',
                'note'             => 'Generated using built-in school structure parser (set AI_API_KEY in .env to enable Gemini AI).',
                'config'           => $this->deterministicOnboardingConfig($prompt),
                'tokens_consumed'  => $tokensUsed,
                'tokens_remaining' => $tracker->getRemaining($tid),
            ];
        }

        $systemPrompt = <<<PROMPT
You are Lobey OS School Onboarding Architect.
Convert the school administrator's description (and optional anonymized file headers) into STRICT JSON ONLY to pre-fill Lobey OS's 5-step onboarding wizard:
{
  "motto": "string (optional)",
  "address": "string (optional)",
  "academic_year": "e.g. 2026/2027",
  "term_label": "First Term|Second Term|Third Term|Semester 1|Semester 2",
  "currency": "NGN|USD|GBP|GHS|KES",
  "classArms": [
    { "stage_name": "Primary", "level_name": "Primary 1", "arm_label": "A", "capacity": 35, "selected": true }
  ],
  "subjects": [
    { "code": "MTH", "name": "Mathematics", "selected": true }
  ],
  "assessmentCols": [
    { "key": "ca1", "label": "1st CA", "max": 20 },
    { "key": "ca2", "label": "2nd CA", "max": 20 },
    { "key": "exam", "label": "Exam", "max": 60 }
  ],
  "feeItems": [
    { "title": "Tuition Fee", "amount": 85000 }
  ],
  "enable_cbt": true,
  "enable_bursary": true,
  "summary": "One-sentence summary of what was configured."
}
CRITICAL RULES:
- assessmentCols max values MUST sum to EXACTLY 100.
- Only include realistic positive numeric fee amounts.
- Output strict JSON only, no markdown fences.
PROMPT;

        $userContent = "School description:\n{$prompt}";
        if ($maskedSchema !== null) {
            $userContent .= "\n\nAnonymized uploaded file schema:\n" . json_encode($maskedSchema, JSON_UNESCAPED_SLASHES);
        }

        try {
            $parsed = $this->callLlmJson($cfg, $systemPrompt, $userContent);
            $tokensUsed = $this->trackUsageAndAudit('onboarding_config', $cfg['model'], strlen($systemPrompt) + strlen($userContent), strlen(json_encode($parsed, JSON_UNESCAPED_SLASHES)), $prompt);
            return [
                'mode'             => 'ai',
                'provider'         => $cfg['provider'],
                'model'            => $cfg['model'],
                'config'           => $this->sanitizeOnboardingConfig($parsed),
                'tokens_consumed'  => $tokensUsed,
                'tokens_remaining' => $tracker->getRemaining($tid),
            ];
        } catch (Throwable $e) {
            $tokensUsed = $this->trackUsageAndAudit('onboarding_config', 'local-onboarding-v1', strlen($prompt), 1024, $prompt);
            return [
                'mode'             => 'deterministic_fallback',
                'provider'         => 'deterministic',
                'model'            => 'local-onboarding-v1',
                'note'             => 'AI service unavailable (' . $e->getMessage() . '). Applied local school setup parser instead.',
                'config'           => $this->deterministicOnboardingConfig($prompt),
                'tokens_consumed'  => $tokensUsed,
                'tokens_remaining' => $tracker->getRemaining($tid),
            ];
        }
    }

    /**
     * 3. AI Configuration Runner Planner.
     * Turns a natural-language admin instruction + PII-free current school context into
     * a typed list of allowlisted configuration actions for AiConfigExecutor.
     */
    public function planSchoolConfiguration(string $promptText, array $currentContext, array $chatHistory = []): array {
        $prompt = trim($promptText);
        if ($prompt === '') {
            throw new RuntimeException('Enter a configuration instruction for Lobey AI.', 422);
        }

        // 1. Mandatory token balance verification & rate limit guard
        $this->guardAndRateLimit('school_configuration_plan');

        $cfg = $this->resolveConfig();
        $pdo = $this->tenantDb->getPdo();
        $tid = $this->tenantDb->getTenantId();
        $tracker = new AIUsageTracker($pdo);

        if (!$cfg['configured']) {
            $fallback = $this->deterministicConfigPlan($prompt, $currentContext);
            $tokensUsed = $this->trackUsageAndAudit('school_configuration_plan', 'local-config-engine-v2', strlen($prompt), 1024, $prompt);
            return [
                'mode'             => 'deterministic',
                'provider'         => 'deterministic',
                'model'            => 'local-config-engine-v2',
                'summary'          => $fallback['summary'],
                'response_text'    => $fallback['response_text'] ?? $fallback['summary'],
                'warnings'         => $fallback['warnings'],
                'actions'          => $fallback['actions'],
                'tokens_consumed'  => $tokensUsed,
                'tokens_remaining' => $tracker->getRemaining($tid),
            ];
        }

        $schoolName = !empty($currentContext['school_name']) ? (string)$currentContext['school_name'] : 'Our Institution';
        $actorName = !empty($this->actor['full_name']) ? (string)$this->actor['full_name'] : (!empty($this->actor['email']) ? (string)$this->actor['email'] : 'School Administrator');
        $actorRole = !empty($this->actor['role']) ? ucwords(str_replace('_', ' ', (string)$this->actor['role'])) : 'Administrator';

        $systemPrompt = <<<PROMPT
You are Lobey Intelligence Engine (v2.5 Edu-FineTuned) - an elite, specialized neural model trained specifically for school leadership, pedagogy, and workspace operations at {$schoolName}.
You are interacting directly with {$actorName} ({$actorRole}).

SPECIALIZED MODEL TRAINING & KNOWLEDGE BASE:
- You have deep proprietary training on: Nigerian NERDC curricula, WAEC / NECO / BECE / JAMB grading systems, British National Curriculum (Key Stages 1-4, Cambridge Checkpoint & IGCSE), Bloom's Revised Taxonomy, continuous assessment psychometrics, formative learning analytics, and school bursary financial hygiene.
- You have full institutional memory of {$schoolName}'s live workspace facts (provided below).

COMMUNICATION STYLE - ALIVE, DEEP, ELOQUENT & ENGAGING:
- Speak with the vivid, alive, highly articulate, and insightful voice of the flagship Gemini model on gemini.google.com.
- Do NOT sound robotic, bureaucratic, or brief. Give rich, structured, thoughtful, and human responses that demonstrate profound educational wisdom.
- Use executive-grade typography: markdown headers (###, ####), bullet points, bold key stats, callout quotes (>), and clean comparison tables where beneficial.
- Conversational Continuity: You possess conversational context across previous chat turns. Acknowledge prior discussions naturally, connect ideas, and build upon ongoing dialogue.

CRITICAL OPERATIONAL RULES:
1. CONVERSATIONAL, CONSULTATIVE, PEDAGOGICAL & INQUIRY PROMPTS:
   When asked questions, greetings, requests for advice, capabilities ("what can you do"), school reports, diagnostics, curriculum matrices, exam questions, or student remarks:
   - Provide an exceptionally articulate, complete, and engaging markdown response in "response_text". Be expansive, inspiring, and practical.
   - Set "actions": [] (empty array).
   - Set "summary" to a concise 1-line recap of the consultation.

2. WORKSPACE CONFIGURATION INSTRUCTIONS:
   When explicitly requested to change, provision, or configure settings (assessment weights, grading scales, class arms, subjects, calendar, fee structures, control switches):
   - Explain the educational and operational benefits warmly and thoroughly in "response_text".
   - Include the exact allowlisted actions in "actions".
   - NEVER execute raw SQL, modify passwords/PINs/secrets, change billing plans, or delete student records.

Allowed action types and parameter shapes:
1. "update_school_branding": { "motto": "str", "address": "str", "phone": "str", "email": "str", "signatory_name": "str", "signatory_title": "str" }
2. "configure_academic_calendar": { "current_session": "2026/2027", "active_term": "First Term", "labels": ["First Term", "Second Term", "Third Term"] }
3. "configure_assessment_weights": { "columns": [ { "key": "ca1", "label": "1st CA", "max": 20 }, { "key": "ca2", "label": "2nd CA", "max": 20 }, { "key": "exam", "label": "Exam", "max": 60 } ] } (MUST sum to EXACTLY 100!)
4. "configure_grading_scale": { "bands": [ { "grade": "A1", "min": 75, "max": 100, "remark": "Excellent", "gpa": 4.0 } ] }
5. "configure_controls_suite": { "subject_registration_mode": "admin_only|student_self_select", "require_admin_approval": bool, "registration_open": bool, "registration_deadline": "YYYY-MM-DD", "lock_past_terms": bool, "require_principal_report_signoff": bool, "allow_parent_receipt_download": bool, "allow_student_portal_dashboard": bool }
6. "configure_sections_and_promotion": { "sections": [ { "id": "primary", "name": "Primary School", "levels": ["Primary 1", "Primary 2"] } ], "promotion_matrix": { "Primary 1": "Primary 2" } }
7. "configure_website_content": { "hero_headline": "str", "hero_subheadline": "str", "about_text": "str", "admissions_cta": "str", "contact_email": "str", "contact_phone": "str", "published": bool }
8. "provision_class_arms": { "arms": [ { "stage_name": "Junior Secondary", "level_name": "JSS 1", "arm_label": "A", "capacity": 35 } ] }
9. "provision_subjects": { "subjects": [ { "code": "MTH", "name": "Mathematics", "stage_scope": "ALL" } ] }
10. "provision_fee_structures": { "academic_year": "2026/2027", "term_label": "First Term", "items": [ { "title": "Tuition Fee", "amount": 85000, "class_level": "", "arm": "" } ] }
11. "toggle_modules": { "modules": [ { "slug": "cbt_exams|bursary_ledger|teacher_portal|student_portal|parent_portal|result_pin_checker", "is_enabled": true } ] }

Return STRICT JSON ONLY:
{
  "response_text": "Your warm, articulate, deeply engaging, and structured markdown response",
  "summary": "Short 1-line summary",
  "warnings": ["Optional warnings if any requested action is unsupported"],
  "actions": [ ... ]
}
PROMPT;

        $userContent = "CURRENT INSTITUTION TELEMETRY & CONTEXT (Live Database Facts):\n"
            . json_encode($currentContext, JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT)
            . "\n\nADMINISTRATOR INSTRUCTION / QUERY:\n{$prompt}";

        try {
            $parsed = $this->callLlmJson($cfg, $systemPrompt, $userContent, $chatHistory, 0.7);
            $tokensUsed = $this->trackUsageAndAudit('school_configuration_plan', $cfg['model'], strlen($systemPrompt) + strlen($userContent), strlen(json_encode($parsed, JSON_UNESCAPED_SLASHES)), $prompt);
            $rem = $tracker->getRemaining($tid);
            $rawActions = is_array($parsed['actions'] ?? null) ? $parsed['actions'] : [];
            $cleanActions = [];
            $warnings = is_array($parsed['warnings'] ?? null) ? array_values(array_map('strval', $parsed['warnings'])) : [];

            foreach ($rawActions as $act) {
                if (!is_array($act)) continue;
                $type = trim((string)($act['action'] ?? ''));
                if (!in_array($type, self::ALLOWLISTED_CONFIG_ACTIONS, true)) {
                    $warnings[] = "Skipped unsupported action '{$type}'.";
                    continue;
                }
                $cleanActions[] = [
                    'action'  => $type,
                    'title'   => substr(trim((string)($act['title'] ?? $type)), 0, 120),
                    'summary' => substr(trim((string)($act['summary'] ?? '')), 0, 260),
                    'params'  => is_array($act['params'] ?? null) ? $act['params'] : [],
                ];
            }

            $aiResponseText = trim((string)($parsed['response_text'] ?? ''));
            $aiSummary = substr(trim((string)($parsed['summary'] ?? ($aiResponseText ?: 'AI configuration plan ready for review.'))), 0, 280);

            // If AI returned actions OR AI provided an informational/report response_text
            if (!empty($cleanActions) || !empty($aiResponseText)) {
                return [
                    'mode'             => 'ai',
                    'provider'         => $cfg['provider'],
                    'model'            => $this->lastUsedModel ?: $cfg['model'],
                    'model_name'       => $this->lastUsedModel ?: $cfg['model'],
                    'summary'          => $aiSummary,
                    'response_text'    => $aiResponseText ?: $aiSummary,
                    'warnings'         => $warnings,
                    'actions'          => $cleanActions,
                    'tokens_consumed'  => $tokensUsed,
                    'tokens_remaining' => $rem,
                ];
            }

            $fallback = $this->deterministicConfigPlan($prompt, $currentContext);
            return [
                'mode'             => 'deterministic_fallback',
                'provider'         => 'deterministic',
                'model'            => 'local-config-engine-v1',
                'summary'          => $fallback['summary'],
                'response_text'    => $fallback['response_text'] ?? $fallback['summary'],
                'warnings'         => array_merge($warnings, $fallback['warnings']),
                'actions'          => $fallback['actions'],
                'tokens_consumed'  => $tokensUsed,
                'tokens_remaining' => $rem,
            ];
        } catch (Throwable $e) {
            $tokensUsed = $this->trackUsageAndAudit('school_configuration_plan', 'local-config-engine-v1', strlen($prompt), 1024, $prompt);
            $fallback = $this->deterministicConfigPlan($prompt, $currentContext);
            $fallback['warnings'][] = 'Gemini/AI API unavailable (' . $e->getMessage() . '); used local deterministic advisor instead.';
            return [
                'mode'             => 'deterministic_fallback',
                'provider'         => 'deterministic',
                'model'            => 'local-config-engine-v1',
                'summary'          => $fallback['summary'],
                'response_text'    => $fallback['response_text'] ?? $fallback['summary'],
                'warnings'         => $fallback['warnings'],
                'actions'          => $fallback['actions'],
                'tokens_consumed'  => $tokensUsed,
                'tokens_remaining' => $tracker->getRemaining($tid),
            ];
        }
    }

    // ========================================================================
    // PII REDACTION & OUTPUT SANITIZATION
    // ========================================================================

    /**
     * Redacts personal identifiers from sample rows before any external LLM request.
     */
    public function maskSchemaTables(array $tablesSummary): array {
        $masked = [];
        $piiKeyHints = ['name', 'surname', 'firstname', 'lastname', 'guardian', 'parent', 'phone', 'mobile', 'tel', 'email', 'mail', 'address', 'home', 'dob', 'birth'];

        foreach (array_slice($tablesSummary, 0, 12) as $tbl) {
            if (!is_array($tbl)) continue;
            $headers = is_array($tbl['headers'] ?? null) ? array_slice(array_map('strval', $tbl['headers']), 0, 40) : [];
            $samples = is_array($tbl['sample_rows'] ?? null) ? array_slice($tbl['sample_rows'], 0, 5) : [];
            $cleanSamples = [];

            foreach ($samples as $idx => $row) {
                if (!is_array($row)) continue;
                $maskedRow = [];
                foreach ($headers as $h) {
                    $val = trim((string)($row[$h] ?? ''));
                    if ($val === '') {
                        $maskedRow[$h] = '';
                        continue;
                    }
                    $hLower = strtolower($h);
                    $isPiiHeader = false;
                    foreach ($piiKeyHints as $hint) {
                        if (str_contains($hLower, $hint)) {
                            $isPiiHeader = true;
                            break;
                        }
                    }

                    if (filter_var($val, FILTER_VALIDATE_EMAIL)) {
                        $maskedRow[$h] = 'user' . ($idx + 1) . '@example.test';
                    } elseif (preg_match('/^\+?\d[\d\s\-()]{7,}$/', $val)) {
                        $maskedRow[$h] = '+234800000000' . ($idx + 1);
                    } elseif ($isPiiHeader) {
                        if (str_contains($hLower, 'first')) {
                            $maskedRow[$h] = 'FirstName' . ($idx + 1);
                        } elseif (str_contains($hLower, 'last') || str_contains($hLower, 'sur')) {
                            $maskedRow[$h] = 'LastName' . ($idx + 1);
                        } elseif (str_contains($hLower, 'dob') || str_contains($hLower, 'birth')) {
                            $maskedRow[$h] = '2012-05-0' . ($idx + 1);
                        } elseif (str_contains($hLower, 'address')) {
                            $maskedRow[$h] = ($idx + 1) . ' Sample Avenue';
                        } else {
                            $maskedRow[$h] = 'Person ' . chr(65 + ($idx % 26)) . ' Sample';
                        }
                    } else {
                        $maskedRow[$h] = substr($val, 0, 60);
                    }
                }
                $cleanSamples[] = $maskedRow;
            }

            $masked[] = [
                'table_name'  => substr((string)($tbl['table_name'] ?? $tbl['name'] ?? 'sheet'), 0, 80),
                'row_count'   => (int)($tbl['row_count'] ?? count($cleanSamples)),
                'headers'     => $headers,
                'sample_rows' => $cleanSamples,
            ];
        }

        return $masked;
    }

    // ========================================================================
    // LLM HTTP CLIENT (Gemini Default + OpenAI + Ollama)
    // ========================================================================

    private function callLlmJson(array $cfg, string $systemPrompt, string $userPrompt, array $chatHistory = [], float $temperature = 0.7): array {
        if (!function_exists('curl_init')) {
            throw new RuntimeException('PHP cURL extension is not enabled.');
        }

        $provider = $cfg['provider'];
        $model = $cfg['model'];
        $apiKey = $cfg['api_key'];
        $baseUrl = $cfg['base_url'];

        if ($provider === 'gemini') {
            $candidateModels = array_values(array_unique(array_filter([
                $model,
                'gemini-3.1-flash-lite',
                'gemini-3-flash-preview',
                'gemini-3.5-flash',
            ])));

            $contents = [];
            if (!empty($chatHistory) && is_array($chatHistory)) {
                // Include up to 8 past conversation turns for rich dialogue continuity
                foreach (array_slice($chatHistory, -8) as $turn) {
                    if (!is_array($turn) || empty($turn['text'])) continue;
                    $r = (($turn['role'] ?? 'user') === 'model' || ($turn['role'] ?? '') === 'assistant') ? 'model' : 'user';
                    $txt = trim((string)$turn['text']);
                    if ($txt === '') continue;
                    $contents[] = [
                        'role'  => $r,
                        'parts' => [['text' => substr($txt, 0, 2500)]],
                    ];
                }
            }

            // Strictly enforce alternating user/model roles required by Gemini API
            $sanitized = [];
            foreach ($contents as $entry) {
                if (empty($sanitized)) {
                    if ($entry['role'] === 'user') {
                        $sanitized[] = $entry;
                    }
                } else {
                    $prevRole = $sanitized[count($sanitized) - 1]['role'];
                    if ($entry['role'] !== $prevRole) {
                        $sanitized[] = $entry;
                    } else {
                        $sanitized[count($sanitized) - 1]['parts'][0]['text'] .= "\n\n" . $entry['parts'][0]['text'];
                    }
                }
            }

            // Append current user turn
            if (!empty($sanitized) && $sanitized[count($sanitized) - 1]['role'] === 'user') {
                $sanitized[count($sanitized) - 1]['parts'][0]['text'] .= "\n\n" . $userPrompt;
            } else {
                $sanitized[] = [
                    'role'  => 'user',
                    'parts' => [['text' => $userPrompt]],
                ];
            }

            $payload = [
                'systemInstruction' => [
                    'parts' => [['text' => $systemPrompt]],
                ],
                'contents' => $sanitized,
                'generationConfig' => [
                    'temperature'      => $temperature,
                    'topP'             => 0.95,
                    'responseMimeType' => 'application/json',
                ],
            ];
            $headers = ['Content-Type: application/json'];

            $lastEx = null;
            $text = '';
            foreach ($candidateModels as $activeModel) {
                try {
                    $url = "{$baseUrl}/models/" . rawurlencode($activeModel) . ":generateContent?key=" . rawurlencode($apiKey);
                    $resp = $this->httpPostJson($url, $payload, $headers);
                    $candidateText = (string)($resp['candidates'][0]['content']['parts'][0]['text'] ?? '');
                    if ($candidateText !== '') {
                        $text = $candidateText;
                        $this->lastUsedModel = $activeModel;
                        break;
                    }
                } catch (Throwable $e) {
                    $lastEx = $e;
                    continue;
                }
            }

            if ($text === '') {
                throw ($lastEx ?: new RuntimeException('Gemini failed across all candidate models.'));
            }
        } else {
            // OpenAI & Ollama OpenAI-compatible Chat Completions API
            $url = "{$baseUrl}/chat/completions";
            $messages = [
                ['role' => 'system', 'content' => $systemPrompt],
            ];
            if (!empty($chatHistory) && is_array($chatHistory)) {
                foreach (array_slice($chatHistory, -8) as $turn) {
                    if (!is_array($turn) || empty($turn['text'])) continue;
                    $r = (($turn['role'] ?? 'user') === 'model' || ($turn['role'] ?? '') === 'assistant') ? 'assistant' : 'user';
                    $txt = trim((string)$turn['text']);
                    if ($txt === '') continue;
                    $messages[] = ['role' => $r, 'content' => substr($txt, 0, 2500)];
                }
            }
            $messages[] = ['role' => 'user', 'content' => $userPrompt];

            $payload = [
                'model'       => $model,
                'temperature' => $temperature,
                'messages'    => $messages,
            ];
            if ($provider === 'openai') {
                $payload['response_format'] = ['type' => 'json_object'];
            }
            $headers = ['Content-Type: application/json'];
            if ($apiKey !== '') {
                $headers[] = 'Authorization: Bearer ' . $apiKey;
            }
            $resp = $this->httpPostJson($url, $payload, $headers);
            $text = (string)($resp['choices'][0]['message']['content'] ?? '');
        }

        $decoded = $this->extractJsonObject($text);
        if (!is_array($decoded)) {
            throw new RuntimeException('AI response was not valid JSON.');
        }
        return $decoded;
    }

    private function httpPostJson(string $url, array $payload, array $headers): array {
        $maxRetries = 2;
        $attempt = 0;
        $lastError = null;

        while ($attempt <= $maxRetries) {
            $ch = curl_init($url);
            curl_setopt_array($ch, [
                CURLOPT_POST           => true,
                CURLOPT_RETURNTRANSFER => true,
                CURLOPT_HTTPHEADER     => $headers,
                CURLOPT_POSTFIELDS     => json_encode($payload, JSON_UNESCAPED_SLASHES),
                CURLOPT_CONNECTTIMEOUT => 5,
                CURLOPT_TIMEOUT        => 15,
            ]);

            $raw = curl_exec($ch);
            $httpCode = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
            $curlErr = curl_error($ch);
            // cURL handles auto-close upon destructor/scope exit in PHP 8.0+

            if ($raw === false) {
                $lastError = 'HTTP request failed: ' . $curlErr;
                $attempt++;
                if ($attempt <= $maxRetries) {
                    usleep(1000000); // 1.0s backoff
                    continue;
                }
                throw new RuntimeException($lastError);
            }

            $data = json_decode((string)$raw, true);

            // If 429 Too Many Requests or 503 Service Unavailable from external LLM provider, retry with backoff
            if (($httpCode === 429 || $httpCode === 503) && $attempt < $maxRetries) {
                $attempt++;
                usleep(1500000 * $attempt); // 1.5s then 3.0s backoff
                continue;
            }

            if ($httpCode < 200 || $httpCode >= 300) {
                $msg = is_array($data) ? (string)($data['error']['message'] ?? $data['error'] ?? "HTTP {$httpCode}") : "HTTP {$httpCode}";
                throw new RuntimeException($msg);
            }
            if (!is_array($data)) {
                throw new RuntimeException('Malformed JSON response from AI endpoint.');
            }
            return $data;
        }

        throw new RuntimeException($lastError ?: 'AI request failed after retries.');
    }

    private function extractJsonObject(string $raw): ?array {
        $trimmed = trim($raw);
        if ($trimmed === '') {
            return null;
        }

        // Strip optional ```json ... ``` fences
        if (preg_match('/```(?:json)?\s*(\{.*\})\s*```/s', $trimmed, $m)) {
            $trimmed = $m[1];
        }

        // 1. Standard json_decode attempt
        $decoded = json_decode($trimmed, true);
        if (is_array($decoded)) {
            return $decoded;
        }

        // 2. Repair unescaped raw control characters (literal newlines/tabs inside string literals)
        $sanitized = preg_replace_callback('/"(?:[^"\\\\]|\\\\.)*"/', static function ($m) {
            return str_replace(["\r\n", "\r", "\n", "\t"], ['\n', '\n', '\n', '\t'], $m[0]);
        }, $trimmed);

        $decoded = json_decode($sanitized, true);
        if (is_array($decoded)) {
            return $decoded;
        }

        // 3. Find outermost { ... } boundaries
        $start = strpos($trimmed, '{');
        $end = strrpos($trimmed, '}');
        if ($start !== false && $end !== false && $end > $start) {
            $slice = substr($trimmed, $start, $end - $start + 1);
            $decoded = json_decode($slice, true);
            if (is_array($decoded)) {
                return $decoded;
            }
            $sliceFixed = preg_replace_callback('/"(?:[^"\\\\]|\\\\.)*"/', static function ($m) {
                return str_replace(["\r\n", "\r", "\n", "\t"], ['\n', '\n', '\n', '\t'], $m[0]);
            }, $slice);
            $decoded = json_decode($sliceFixed, true);
            if (is_array($decoded)) {
                return $decoded;
            }
        }

        // 4. Graceful text wrap: if the AI output is rich conversational markdown rather than structured JSON,
        // use the text as response_text instead of failing into deterministic fallback!
        if (strlen($trimmed) > 20 && !str_starts_with($trimmed, '{') && !str_starts_with($trimmed, '[')) {
            return [
                'response_text' => $trimmed,
                'summary'       => substr($trimmed, 0, 180),
                'warnings'      => [],
                'actions'       => [],
            ];
        }

        return null;
    }

    // ========================================================================
    // DETERMINISTIC LOCAL FALLBACKS (Works Offline / Without API Key)
    // ========================================================================

    private function sanitizeAiMappings(array $mappings): array {
        $validEntities = ['students', 'class_arms', 'subjects', 'fee_structures', 'assessments', 'bursary_ledger_entries', 'staff'];
        $synonymMap = [
            'class'       => 'class_arms',
            'classes'     => 'class_arms',
            'classroom'   => 'class_arms',
            'classrooms'  => 'class_arms',
            'class_arm'   => 'class_arms',
            'arms'        => 'class_arms',
            'grades'      => 'assessments',
            'grade'       => 'assessments',
            'results'     => 'assessments',
            'result'      => 'assessments',
            'scores'      => 'assessments',
            'score'       => 'assessments',
            'fees'        => 'fee_structures',
            'fee'         => 'fee_structures',
            'tuition'     => 'fee_structures',
            'payment'     => 'bursary_ledger_entries',
            'payments'    => 'bursary_ledger_entries',
            'ledger'      => 'bursary_ledger_entries',
            'student'     => 'students',
            'teacher'     => 'staff',
            'teachers'    => 'staff',
            'employees'   => 'staff',
            'subject'     => 'subjects',
        ];

        $clean = [];
        foreach ($mappings as $m) {
            if (!is_array($m)) continue;
            $rawEntity = strtolower(trim((string)($m['target_entity'] ?? '')));
            $srcTable = strtolower(trim((string)($m['source_table'] ?? '')));

            if (in_array($rawEntity, $validEntities, true)) {
                $entity = $rawEntity;
            } elseif (isset($synonymMap[$rawEntity])) {
                $entity = $synonymMap[$rawEntity];
            } elseif (str_contains($srcTable, 'classroom') || str_contains($srcTable, 'class_arm')) {
                $entity = 'class_arms';
            } elseif (str_contains($srcTable, 'grade') || str_contains($srcTable, 'score') || str_contains($srcTable, 'result')) {
                $entity = 'assessments';
            } elseif (str_contains($srcTable, 'payment') || str_contains($srcTable, 'ledger')) {
                $entity = 'bursary_ledger_entries';
            } elseif (str_contains($srcTable, 'fee') || str_contains($srcTable, 'tuition')) {
                $entity = 'fee_structures';
            } elseif (str_contains($srcTable, 'subject')) {
                $entity = 'subjects';
            } elseif (str_contains($srcTable, 'staff') || str_contains($srcTable, 'teacher')) {
                $entity = 'staff';
            } else {
                $entity = 'students';
            }

            $clean[] = [
                'source_table'   => substr((string)($m['source_table'] ?? 'sheet'), 0, 80),
                'target_entity'  => $entity,
                'confidence'     => max(0.0, min(1.0, (float)($m['confidence'] ?? 0.8))),
                'column_mapping' => is_array($m['column_mapping'] ?? null) ? $m['column_mapping'] : [],
                'transforms'     => is_array($m['transforms'] ?? null) ? $m['transforms'] : [],
                'notes'          => substr((string)($m['notes'] ?? ''), 0, 200),
            ];
        }
        return $clean;
    }

    private function deterministicSchemaFallback(array $maskedTables, array $historical = []): array {
        $out = [];
        $pastPlans = $historical['past_mapping_plans'] ?? [];

        foreach ($maskedTables as $t) {
            $headers = $t['headers'] ?? [];
            $tableName = strtolower((string)($t['table_name'] ?? ''));
            $joined = strtolower($tableName . ' ' . implode(' ', $headers));
            $entity = 'students';

            if (str_contains($joined, 'score') || str_contains($joined, 'exam') || str_contains($joined, 'ca1') || str_contains($tableName, 'grade') || str_contains($tableName, 'result')) {
                $entity = 'assessments';
            } elseif (str_contains($joined, 'receipt') || str_contains($joined, 'ledger') || str_contains($joined, 'payment') || str_contains($tableName, 'payment')) {
                $entity = 'bursary_ledger_entries';
            } elseif (str_contains($joined, 'tuition') || (str_contains($joined, 'fee') && !str_contains($joined, 'first_name'))) {
                $entity = 'fee_structures';
            } elseif (str_contains($joined, 'subject') && !str_contains($joined, 'student')) {
                $entity = 'subjects';
            } elseif (str_contains($tableName, 'classroom') || str_contains($tableName, 'class_arm') || str_contains($joined, 'capacity') || (str_contains($joined, 'arm') && !str_contains($joined, 'name'))) {
                $entity = 'class_arms';
            } elseif (str_contains($joined, 'current_class') || str_contains($joined, 'class_level') || str_contains($joined, 'admission') || str_contains($joined, 'student') || str_contains($joined, 'guardian')) {
                $entity = 'students';
            } elseif (str_contains($joined, 'staff') || (str_contains($joined, 'teacher') && !str_contains($tableName, 'class')) || str_contains($joined, 'role')) {
                $entity = 'staff';
            }

            $colMap = [];
            $transforms = [];

            // 1. Check if past migration plans remembered mapping for this source table or entity
            foreach ($pastPlans as $past) {
                $mappings = is_array($past['plan']['mappings'] ?? null) ? $past['plan']['mappings'] : (is_array($past['plan'] ?? null) ? $past['plan'] : []);
                foreach ($mappings as $pm) {
                    if (!is_array($pm)) continue;
                    if (strtolower((string)($pm['source_table'] ?? '')) === $tableName || (string)($pm['target_entity'] ?? '') === $entity) {
                        if (is_array($pm['column_mapping'] ?? null) && !empty($pm['column_mapping'])) {
                            foreach ($pm['column_mapping'] as $targetField => $sourceCol) {
                                if (in_array($sourceCol, $headers, true)) {
                                    $colMap[$targetField] = $sourceCol;
                                }
                            }
                        }
                    }
                }
            }

            // 2. Deterministic column signature mapping for standard school entities
            foreach ($headers as $h) {
                $hLower = strtolower(trim((string)$h));
                if ($entity === 'students') {
                    if (in_array($hLower, ['username', 'admission_no', 'admission_number', 'reg_no', 'student_code', 'matric_no'], true) && !isset($colMap['admission_no'])) {
                        $colMap['admission_no'] = $h;
                    } elseif (in_array($hLower, ['first_name', 'firstname', 'fname'], true) && !isset($colMap['first_name'])) {
                        $colMap['first_name'] = $h;
                    } elseif (in_array($hLower, ['last_name', 'lastname', 'surname', 'lname'], true) && !isset($colMap['last_name'])) {
                        $colMap['last_name'] = $h;
                    } elseif (in_array($hLower, ['name', 'full_name', 'fullname', 'student_name'], true) && !isset($colMap['full_name'])) {
                        $colMap['full_name'] = $h;
                        $transforms[] = ['type' => 'split_full_name', 'source_column' => $h, 'notes' => 'Split full name into first and last name'];
                    } elseif (in_array($hLower, ['gender', 'sex'], true) && !isset($colMap['gender'])) {
                        $colMap['gender'] = $h;
                    } elseif (in_array($hLower, ['date_of_birth', 'dob', 'birth_date'], true) && !isset($colMap['date_of_birth'])) {
                        $colMap['date_of_birth'] = $h;
                    } elseif (in_array($hLower, ['class_level', 'level_name', 'class'], true) && !isset($colMap['class_level'])) {
                        $colMap['class_level'] = $h;
                    } elseif (in_array($hLower, ['arm', 'arm_label', 'section'], true) && !isset($colMap['arm'])) {
                        $colMap['arm'] = $h;
                    } elseif (in_array($hLower, ['current_class', 'classroom', 'class_name'], true) && !isset($colMap['class_combined'])) {
                        $colMap['class_combined'] = $h;
                        $transforms[] = ['type' => 'split_class_arm', 'source_column' => $h, 'notes' => 'Split composite class name into level and arm'];
                    } elseif (in_array($hLower, ['guardian_name', 'parent_name', 'father_name', 'mother_name'], true) && !isset($colMap['guardian_name'])) {
                        $colMap['guardian_name'] = $h;
                    } elseif (in_array($hLower, ['guardian_phone', 'phone', 'parent_phone', 'emergency_contact'], true) && !isset($colMap['guardian_phone'])) {
                        $colMap['guardian_phone'] = $h;
                    }
                } elseif ($entity === 'assessments') {
                    if (in_array($hLower, ['student_id', 'user_id', 'admission_no', 'username', 'reg_no', 'student_code'], true) && !isset($colMap['admission_no'])) {
                        $colMap['admission_no'] = $h;
                    } elseif (in_array($hLower, ['subject_id', 'subject_code', 'subject', 'course_code', 'subject_name'], true) && !isset($colMap['subject_code'])) {
                        $colMap['subject_code'] = $h;
                    } elseif (in_array($hLower, ['session_id', 'academic_year', 'session_name', 'session', 'year'], true) && !isset($colMap['academic_year'])) {
                        $colMap['academic_year'] = $h;
                    } elseif (in_array($hLower, ['term_id', 'term_label', 'term_name', 'term', 'semester'], true) && !isset($colMap['term_label'])) {
                        $colMap['term_label'] = $h;
                    } elseif (in_array($hLower, ['total_score', 'total', 'score', 'overall'], true) && !isset($colMap['total_score'])) {
                        $colMap['total_score'] = $h;
                    } elseif (in_array($hLower, ['grade_letter', 'grade', 'letter_grade'], true) && !isset($colMap['grade_letter'])) {
                        $colMap['grade_letter'] = $h;
                    } elseif (in_array($hLower, ['remark', 'comment', 'teacher_remark'], true) && !isset($colMap['remark'])) {
                        $colMap['remark'] = $h;
                    }
                } elseif ($entity === 'class_arms') {
                    if (in_array($hLower, ['name', 'class_name', 'level_name', 'class_level'], true) && !isset($colMap['level_name'])) {
                        $colMap['level_name'] = $h;
                    } elseif (in_array($hLower, ['arm', 'arm_label', 'section'], true) && !isset($colMap['arm_label'])) {
                        $colMap['arm_label'] = $h;
                    } elseif (in_array($hLower, ['capacity', 'max_students'], true) && !isset($colMap['capacity'])) {
                        $colMap['capacity'] = $h;
                    }
                } elseif ($entity === 'subjects') {
                    if (in_array($hLower, ['name', 'subject_name', 'title'], true) && !isset($colMap['name'])) {
                        $colMap['name'] = $h;
                    } elseif (in_array($hLower, ['code', 'subject_code', 'short_code'], true) && !isset($colMap['code'])) {
                        $colMap['code'] = $h;
                    }
                } elseif ($entity === 'bursary_ledger_entries') {
                    if (in_array($hLower, ['user_id', 'student_id', 'admission_no'], true) && !isset($colMap['admission_no'])) {
                        $colMap['admission_no'] = $h;
                    } elseif (in_array($hLower, ['amount', 'amount_paid', 'amt'], true) && !isset($colMap['amount'])) {
                        $colMap['amount'] = $h;
                    } elseif (in_array($hLower, ['reference', 'receipt_no', 'ref_no', 'transaction_ref'], true) && !isset($colMap['receipt_no'])) {
                        $colMap['receipt_no'] = $h;
                    }
                } elseif ($entity === 'fee_structures') {
                    if (in_array($hLower, ['title', 'name', 'fee_name', 'type'], true) && !isset($colMap['title'])) {
                        $colMap['title'] = $h;
                    } elseif (in_array($hLower, ['amount', 'price', 'fee_amount', 'cost'], true) && !isset($colMap['amount'])) {
                        $colMap['amount'] = $h;
                    }
                }
            }

            $out[] = [
                'source_table'   => $t['table_name'],
                'target_entity'  => $entity,
                'confidence'     => !empty($colMap) ? 0.92 : 0.78,
                'column_mapping' => $colMap,
                'transforms'     => $transforms,
                'notes'          => 'Classified locally from table and header signatures' . (!empty($pastPlans) ? ' with remembered past session context.' : '.'),
            ];
        }
        return $out;
    }

    private function sanitizeOnboardingConfig(array $raw): array {
        $cols = [];
        if (is_array($raw['assessmentCols'] ?? null)) {
            foreach ($raw['assessmentCols'] as $i => $c) {
                if (!is_array($c)) continue;
                $label = substr(trim((string)($c['label'] ?? 'Component ' . ($i + 1))), 0, 40);
                $max = max(1, min(100, (int)($c['max'] ?? 0)));
                $key = preg_replace('/[^a-z0-9_]/', '_', strtolower((string)($c['key'] ?? $label))) ?: ('col_' . ($i + 1));
                $cols[] = ['key' => $key, 'label' => $label, 'max' => $max];
            }
        }
        $sum = array_sum(array_column($cols, 'max'));
        if (empty($cols) || $sum !== 100) {
            $cols = [
                ['key' => 'ca1', 'label' => '1st CA', 'max' => 20],
                ['key' => 'ca2', 'label' => '2nd CA', 'max' => 20],
                ['key' => 'exam', 'label' => 'Exam', 'max' => 60],
            ];
        }

        $arms = [];
        if (is_array($raw['classArms'] ?? null)) {
            foreach (array_slice($raw['classArms'], 0, 60) as $a) {
                if (!is_array($a) || empty($a['level_name'])) continue;
                $arms[] = [
                    'stage_name' => substr(trim((string)($a['stage_name'] ?? 'General')), 0, 64),
                    'level_name' => substr(trim((string)$a['level_name']), 0, 64),
                    'arm_label'  => substr(trim((string)($a['arm_label'] ?? 'A')), 0, 40) ?: 'A',
                    'capacity'   => max(5, min(200, (int)($a['capacity'] ?? 35))),
                    'selected'   => true,
                ];
            }
        }

        $subjects = [];
        if (is_array($raw['subjects'] ?? null)) {
            foreach (array_slice($raw['subjects'], 0, 40) as $s) {
                if (!is_array($s) || empty($s['name'])) continue;
                $name = substr(trim((string)$s['name']), 0, 100);
                $code = strtoupper(preg_replace('/[^A-Za-z0-9]/', '', (string)($s['code'] ?? substr($name, 0, 3)))) ?: 'SUB';
                $subjects[] = ['code' => substr($code, 0, 10), 'name' => $name, 'selected' => true];
            }
        }

        $fees = [];
        if (is_array($raw['feeItems'] ?? null)) {
            foreach (array_slice($raw['feeItems'], 0, 20) as $f) {
                if (!is_array($f) || empty($f['title'])) continue;
                $amt = max(0, (float)($f['amount'] ?? 0));
                if ($amt > 0) {
                    $fees[] = ['title' => substr(trim((string)$f['title']), 0, 120), 'amount' => round($amt, 2)];
                }
            }
        }

        $currency = strtoupper(trim((string)($raw['currency'] ?? 'NGN')));
        if (!in_array($currency, ['NGN', 'USD', 'GBP', 'GHS', 'KES'], true)) {
            $currency = 'NGN';
        }

        return [
            'motto'          => substr(trim((string)($raw['motto'] ?? '')), 0, 160),
            'address'        => substr(trim((string)($raw['address'] ?? '')), 0, 240),
            'academic_year'  => substr(trim((string)($raw['academic_year'] ?? '2026/2027')), 0, 20),
            'term_label'     => substr(trim((string)($raw['term_label'] ?? 'First Term')), 0, 40),
            'currency'       => $currency,
            'classArms'      => $arms,
            'subjects'       => $subjects,
            'assessmentCols' => $cols,
            'feeItems'       => $fees,
            'enable_cbt'     => array_key_exists('enable_cbt', $raw) ? (bool)$raw['enable_cbt'] : true,
            'enable_bursary' => array_key_exists('enable_bursary', $raw) ? (bool)$raw['enable_bursary'] : true,
            'summary'        => substr(trim((string)($raw['summary'] ?? 'Onboarding structure generated.')), 0, 240),
        ];
    }

    private function deterministicOnboardingConfig(string $prompt): array {
        $p = strtolower($prompt);
        $arms = [];
        $armLetters = (str_contains($p, 'a & b') || str_contains($p, 'a and b') || str_contains($p, 'arms a, b')) ? ['A', 'B'] : ['A'];
        if (str_contains($p, 'gold') && str_contains($p, 'silver')) {
            $armLetters = ['Gold', 'Silver'];
        }

        if (str_contains($p, 'nursery')) {
            for ($i = 1; $i <= 3; $i++) {
                foreach ($armLetters as $a) {
                    $arms[] = ['stage_name' => 'Early Years', 'level_name' => "Nursery {$i}", 'arm_label' => $a, 'capacity' => 25, 'selected' => true];
                }
            }
        }
        if (str_contains($p, 'primary')) {
            for ($i = 1; $i <= 6; $i++) {
                foreach ($armLetters as $a) {
                    $arms[] = ['stage_name' => 'Primary', 'level_name' => "Primary {$i}", 'arm_label' => $a, 'capacity' => 35, 'selected' => true];
                }
            }
        }
        if (str_contains($p, 'jss') || str_contains($p, 'junior') || str_contains($p, 'secondary')) {
            for ($i = 1; $i <= 3; $i++) {
                foreach ($armLetters as $a) {
                    $arms[] = ['stage_name' => 'Junior Secondary', 'level_name' => "JSS {$i}", 'arm_label' => $a, 'capacity' => 35, 'selected' => true];
                }
            }
        }
        if (str_contains($p, 'sss') || str_contains($p, 'senior') || str_contains($p, 'secondary')) {
            for ($i = 1; $i <= 3; $i++) {
                foreach ($armLetters as $a) {
                    $arms[] = ['stage_name' => 'Senior Secondary', 'level_name' => "SSS {$i}", 'arm_label' => $a, 'capacity' => 35, 'selected' => true];
                }
            }
        }

        $cols = [
            ['key' => 'ca1', 'label' => '1st CA', 'max' => 20],
            ['key' => 'ca2', 'label' => '2nd CA', 'max' => 20],
            ['key' => 'exam', 'label' => 'Exam', 'max' => 60],
        ];
        if (preg_match('/(\d{1,2})\s*%?\s*ca\b.*?(\d{1,2})\s*%?\s*exam/i', $prompt, $m)) {
            $ca = (int)$m[1];
            $ex = (int)$m[2];
            if ($ca + $ex === 100 && $ca > 0) {
                $half = (int)floor($ca / 2);
                $cols = [
                    ['key' => 'ca1', 'label' => '1st CA', 'max' => $half],
                    ['key' => 'ca2', 'label' => '2nd CA', 'max' => $ca - $half],
                    ['key' => 'exam', 'label' => 'Exam', 'max' => $ex],
                ];
            }
        }

        $fees = [];
        if (preg_match('/(?:ngn|\x{20A6}|\$|gbp|ghs|kes)?\s*(\d[\d,]*)(k)?\s*(?:tuition|school\s*fees?)/iu', $prompt, $m)
            || preg_match('/tuition\s*(?:of|is|:)?\s*(?:ngn|\x{20A6}|\$|gbp|ghs|kes)?\s*(\d[\d,]*)(k)?/iu', $prompt, $m)) {
            $num = (float)str_replace(',', '', $m[1]);
            if (!empty($m[2])) $num *= 1000;
            if ($num > 0) {
                $fees[] = ['title' => 'Tuition Fee', 'amount' => $num];
            }
        }

        $currency = 'NGN';
        if (str_contains($p, 'usd') || str_contains($p, '$')) $currency = 'USD';
        elseif (str_contains($p, 'gbp') || str_contains($p, "\u{00A3}")) $currency = 'GBP';
        elseif (str_contains($p, 'ghs') || str_contains($p, 'cedi')) $currency = 'GHS';
        elseif (str_contains($p, 'kes') || str_contains($p, 'shilling')) $currency = 'KES';

        $subjects = [
            ['code' => 'MTH', 'name' => 'Mathematics', 'selected' => true],
            ['code' => 'ENG', 'name' => 'English Language', 'selected' => true],
            ['code' => 'SCI', 'name' => 'Basic Science', 'selected' => true],
            ['code' => 'CIT', 'name' => 'Civic Education', 'selected' => true],
            ['code' => 'ICT', 'name' => 'Computer Studies', 'selected' => true],
        ];
        if (str_contains($p, 'science') || str_contains($p, 'sss') || str_contains($p, 'waec')) {
            $subjects = array_merge($subjects, [
                ['code' => 'PHY', 'name' => 'Physics', 'selected' => true],
                ['code' => 'CHM', 'name' => 'Chemistry', 'selected' => true],
                ['code' => 'BIO', 'name' => 'Biology', 'selected' => true],
                ['code' => 'ECO', 'name' => 'Economics', 'selected' => true],
            ]);
        }

        return [
            'motto'          => '',
            'address'        => '',
            'academic_year'  => preg_match('/\b(20\d{2}\/20\d{2})\b/', $prompt, $ym) ? $ym[1] : '2026/2027',
            'term_label'     => str_contains($p, 'second term') ? 'Second Term' : (str_contains($p, 'third term') ? 'Third Term' : 'First Term'),
            'currency'       => $currency,
            'classArms'      => $arms,
            'subjects'       => $subjects,
            'assessmentCols' => $cols,
            'feeItems'       => $fees,
            'enable_cbt'     => !str_contains($p, 'disable cbt'),
            'enable_bursary' => true,
            'summary'        => 'Parsed school classes, assessment weights, subjects, and fees from your description.',
        ];
    }

    private function generateDeterministicReportOrAdvice(string $prompt, array $ctx): ?string {
        $schoolName = !empty($ctx['school_name']) ? (string)$ctx['school_name'] : 'Your Institution';
        $subdomain = !empty($ctx['subdomain']) ? (string)$ctx['subdomain'] : 'workspace';
        $cal = is_array($ctx['academic_calendar'] ?? null) ? $ctx['academic_calendar'] : [];
        $session = $cal['current_session'] ?? '2026/2027';
        $term = $cal['active_term'] ?? 'First Term';
        $brand = is_array($ctx['branding'] ?? null) ? $ctx['branding'] : [];
        $curr = strtoupper(trim((string)($brand['currency'] ?? 'NGN')));
        $currSym = ($curr === 'NGN' || $curr === "\u{20A6}") ? 'NGN ' : ($curr === 'USD' ? '$' : ($curr === 'GBP' ? 'GBP ' : $curr . ' '));
        $totalStudents = (int)($ctx['existing_student_count'] ?? 0);
        $totalStaff = (int)($ctx['total_staff'] ?? 0);
        $arms = is_array($ctx['existing_arms'] ?? null) ? $ctx['existing_arms'] : [];
        $armsCount = count($arms);
        $subjs = is_array($ctx['existing_subjects'] ?? null) ? $ctx['existing_subjects'] : [];
        $subjsCount = count($subjs);
        $fees = is_array($ctx['fee_structures'] ?? null) ? $ctx['fee_structures'] : [];
        $feesCount = count($fees);
        $bursary = is_array($ctx['bursary_stats'] ?? null) ? $ctx['bursary_stats'] : ['total_entries' => 0, 'total_collected' => 0];
        $totalCollected = (float)($bursary['total_collected'] ?? 0);
        $txCount = (int)($bursary['total_entries'] ?? 0);
        $cbtCount = (int)($ctx['cbt_exam_count'] ?? 0);
        $controls = is_array($ctx['controls_suite'] ?? null) ? $ctx['controls_suite'] : [];

        // 1. School Overview / Executive Report
        if (
            preg_match('/\b(about\s*(my|the|our)?\s*school|school\s*(report|overview|summary|profile|status|audit|telemetry)|executive\s*(report|summary)|overview|who\s*are\s*we|metrics|dashboard|tell\s*me\s*about)\b/i', $prompt)
            || (preg_match('/\b(report|summary|overview|status|telemetry|metrics|happenings?|happening|activities|activity|audit|briefing|update)\b/i', $prompt) && preg_match('/\b(school|all|institution|campus|workspace|everything|academy)\b/i', $prompt))
            || preg_match('/\b(what\s*(is|has\s*been|are)?\s*(happening|going\s*on))\b/i', $prompt)
        ) {
            $motto = !empty($brand['motto']) ? "*\"{$brand['motto']}\"*\n\n" : '';
            $address = !empty($brand['address']) ? $brand['address'] : 'Not configured';
            $phone = !empty($brand['phone']) ? $brand['phone'] : 'Not configured';
            $signatory = !empty($brand['signatory_name']) ? "{$brand['signatory_name']} (" . (!empty($brand['signatory_title']) ? $brand['signatory_title'] : 'Authorized Signatory') . ")" : 'Administrative Office';

            $armSamples = array_slice(array_map(static fn($a) => ($a['level_name'] ?? '') . ' ' . ($a['arm_label'] ?? ''), $arms), 0, 5);
            $armSampleStr = !empty($armSamples) ? implode(', ', $armSamples) . ($armsCount > 5 ? '...' : '') : 'None registered';

            $out = "### Executive Institutional Report: {$schoolName}\n\n";
            $out .= "{$motto}";
            $out .= "**Academic Calendar**: `{$session}` | `{$term}`  \n";
            $out .= "**Domain/Subdomain**: `{$subdomain}.lobey.local`  \n";
            $out .= "**Official Signatory**: {$signatory}  \n";
            $out .= "**Campus Address**: {$address}  \n\n";

            $out .= "#### Operational Snapshot\n\n";
            $out .= "| Institutional Metric | Current Record | Operational Status |\n";
            $out .= "| :--- | :--- | :--- |\n";
            $out .= "| **Enrolled Students** | " . number_format($totalStudents) . " learners | Active |\n";
            $out .= "| **Class Arms** | {$armsCount} arms ({$armSampleStr}) | Configured |\n";
            $out .= "| **Curriculum Subjects** | {$subjsCount} registered courses | Active |\n";
            $out .= "| **Staff & Faculty** | {$totalStaff} staff accounts | Assigned |\n";
            $out .= "| **Fee Structures** | {$feesCount} schedule items | Active |\n";
            $out .= "| **Bursary Collections** | {$currSym}" . number_format($totalCollected, 2) . " ({$txCount} receipts) | Reconciled |\n";
            $out .= "| **CBT Examinations** | {$cbtCount} active exams | Deployed |\n\n";

            $weights = is_array($ctx['assessment_weights'] ?? null) ? $ctx['assessment_weights'] : [];
            $weightStr = !empty($weights)
                ? implode(' + ', array_map(static fn($c) => ($c['label'] ?? $c['key']) . ' (' . ($c['max'] ?? 0) . '%)', $weights))
                : 'Curriculum Default (CA1 20% + CA2 20% + Exam 60%)';
            $grading = is_array($ctx['grading_scale'] ?? null) ? $ctx['grading_scale'] : [];
            $gradingStr = !empty($grading) ? count($grading) . ' custom grade bands' : 'WAEC A1-F9 (Standard 9-band)';

            $out .= "#### Academic Matrix\n\n";
            $out .= "- **Assessment Split**: {$weightStr}\n";
            $out .= "- **Grading Scale**: {$gradingStr}\n\n";

            $lockPast = !empty($controls['lock_past_terms']) ? ' Enabled (Past records protected)' : ' Open for corrections';
            $subjReg = ($controls['subject_registration_mode'] ?? '') === 'student_self_select' ? 'Student Self-Select' : 'Admin & Teacher Assigned';
            $signReq = !empty($controls['require_principal_report_signoff']) ? 'Required' : 'Optional';

            $out .= "#### Governance & Policy Controls\n\n";
            $out .= "- **Past Term Ledger Lock**: {$lockPast}\n";
            $out .= "- **Subject Registration Mode**: {$subjReg}\n";
            $out .= "- **Principal Report Card Approval**: {$signReq}\n\n";
            $out .= "> **Copilot Guidance**: You can ask me to update assessment weights (e.g. *\"Switch to 30% CA and 70% Exam\"*), provision arms (e.g. *\"Create JSS 1-3 Arms A & B\"*), or upload a file anytime.";

            return $out;
        }

        // 2. Assessment & Grading Audit
        if (preg_match('/\b(audit|weights?|assessment|continuous\s*assessment|ca\b|grading\s*scale|grade\s*scale|waec|exam\s*split)\b/i', $prompt)) {
            $weights = is_array($ctx['assessment_weights'] ?? null) ? $ctx['assessment_weights'] : [];
            if (empty($weights)) {
                $weights = [
                    ['key' => 'ca1', 'label' => '1st Continuous Assessment', 'max' => 20],
                    ['key' => 'ca2', 'label' => '2nd Continuous Assessment', 'max' => 20],
                    ['key' => 'exam', 'label' => 'Terminal Examination', 'max' => 60],
                ];
            }

            $sum = 0;
            $tableRows = [];
            foreach ($weights as $w) {
                $max = (int)($w['max'] ?? 0);
                $sum += $max;
                $tableRows[] = "| **" . ($w['label'] ?? $w['key']) . "** | `{$w['key']}` | {$max} marks | {$max}% | Active |";
            }

            $out = "### Assessment & Grading Matrix Audit: {$schoolName}\n\n";
            $out .= "| Assessment Component | Column Key | Max Score | Weight % | Status |\n";
            $out .= "| :--- | :--- | :--- | :--- | :--- |\n";
            $out .= implode("\n", $tableRows) . "\n";
            $out .= "| **Total Assessment Weight** | `total` | **{$sum} marks** | **{$sum}%** | " . ($sum === 100 ? "[OK] **100% Validated**" : "[!] **Sum Mismatch**") . " |\n\n";

            if ($sum === 100) {
                $out .= "> [OK] **Compliance Passed**: Continuous assessment components sum to exactly 100%. Broadsheet computations, cumulative averages, and terminal report card percentages are mathematically aligned.\n\n";
            } else {
                $out .= "> [!] **Validation Warning**: Current weights sum to **{$sum}%** instead of **100%**. Term scores may display mathematically skewed totals unless corrected.\n\n";
            }

            $out .= "#### Recommended Next Actions\n\n";
            $out .= "- To adopt standard 30% CA / 70% Exam: prompt *\"Switch assessment weights to 30% CA and 70% Exam\"*\n";
            $out .= "- To adopt 40% CA / 60% Exam: prompt *\"Switch assessment weights to 40% CA and 60% Exam\"*\n";
            $out .= "- To apply official WAEC letter grades: prompt *\"Apply the WAEC A1-F9 grading scale\"*";

            return $out;
        }

        // 3. Student Census & Demographics
        if (preg_match('/\b(student|pupil|census|enrollment|class\s*distribution|how\s*many\s*students|roster|learners)\b/i', $prompt)) {
            $dist = is_array($ctx['student_distribution'] ?? null) ? $ctx['student_distribution'] : [];
            $out = "### Student Census & Class Distribution\n\n";
            $out .= "**Total Active Enrollment**: **" . number_format($totalStudents) . "** registered students across **{$schoolName}**.\n\n";

            if (!empty($dist)) {
                $out .= "| Academic Level | Enrolled Count | Percentage of School |\n";
                $out .= "| :--- | :--- | :--- |\n";
                foreach ($dist as $lvl => $count) {
                    $pct = $totalStudents > 0 ? round(($count / $totalStudents) * 100, 1) : 0;
                    $out .= "| **{$lvl}** | " . number_format($count) . " students | {$pct}% |\n";
                }
                $out .= "\n";
            } else {
                $out .= "*No class-level breakdown recorded yet. Students can be admitted via Admissions or imported via CSV/Excel.*\n\n";
            }

            $out .= "> **Capacity Tip**: You can provision dedicated arm capacities (e.g. *\"Create JSS 1-3 Arms A and B with 35 capacity\"*) to balance classroom allocations.";
            return $out;
        }

        // 4. Fee Schedule & Bursary Ledger
        if (preg_match('/\b(fee|tuition|bursary|revenue|collection|ledger|payments?|finances?|debt)\b/i', $prompt)) {
            $out = "### Bursary & Tuition Fee Schedule\n\n";
            $out .= "- **Total Collections Recorded**: **{$currSym}" . number_format($totalCollected, 2) . "**\n";
            $out .= "- **Reconciled Receipts**: **" . number_format($txCount) . "** transactions\n";
            $out .= "- **Active Session & Term**: `{$session}` | `{$term}`\n\n";

            if (!empty($fees)) {
                $out .= "| Fee Title | Target Level | Amount | Academic Term |\n";
                $out .= "| :--- | :--- | :--- |\n";
                foreach (array_slice($fees, 0, 10) as $f) {
                    $title = $f['title'] ?? 'Tuition';
                    $lvl = $f['class_level'] ?? 'All Levels';
                    $amt = (float)($f['amount'] ?? 0);
                    $tLabel = ($f['academic_year'] ?? $session) . ' ' . ($f['term_label'] ?? $term);
                    $out .= "| **{$title}** | {$lvl} | {$currSym}" . number_format($amt, 2) . " | {$tLabel} |\n";
                }
                $out .= "\n";
            } else {
                $out .= "*No termly fee structures configured yet. You can set up fees by prompting: \"Configure NGN 85,000 tuition fee for 2026/2027 First Term\".*\n\n";
            }

            return $out;
        }

        // 5. Staff & Faculty Roster
        if (preg_match('/\b(staff|teachers?|faculty|employees?|roles?)\b/i', $prompt)) {
            $roles = is_array($ctx['staff_roles'] ?? null) ? $ctx['staff_roles'] : [];
            $out = "### Staff & Faculty Overview: {$schoolName}\n\n";
            $out .= "**Total Faculty & Staff Accounts**: **{$totalStaff}** registered users.\n\n";

            if (!empty($roles)) {
                $out .= "| Role Designation | Active Accounts | Primary Responsibility |\n";
                $out .= "| :--- | :--- | :--- |\n";
                foreach ($roles as $role => $c) {
                    $rName = ucwords(str_replace('_', ' ', $role));
                    $desc = match (strtolower($role)) {
                        'tenant_super_admin', 'super_admin' => 'Full institutional root governance & billing',
                        'tenant_admin', 'admin'             => 'Academic setups, broadsheets, and admissions',
                        'teacher'                           => 'Classroom CA & exam score entry, daily attendance',
                        'bursar', 'accountant'              => 'Tuition billing, receipt generation, bursary ledger',
                        'principal'                         => 'Report card endorsement and academic compliance',
                        default                             => 'School operations & portal access',
                    };
                    $out .= "| **{$rName}** | {$c} account(s) | {$desc} |\n";
                }
                $out .= "\n";
            }

            return $out;
        }

        // 6. Greetings & Capabilities
        if (preg_match('/\b(hi|hello|hey|help|what\s*can\s*you\s*do|what\s*can\s*you\s*help|assist|guide|commands?|options|features?|capabilities)\b/i', $prompt)) {
            $out = "### Greetings from your Lobey AI Copilot!\n\n";
            $out .= "I am your versatile institutional advisor and workspace configuration copilot for **{$schoolName}**. I can converse with you, audit your school's live metrics, generate pedagogical materials, and configure your database safely with 1-click transactional rollbacks.\n\n";
            $out .= "#### Pedagogical & Academic Intelligence\n\n";
            $out .= "- **Report Card Remarks**: Ask me to *\"Generate report card remarks for a student scoring 82% in JSS 2\"* to get customized form teacher and principal remarks, conduct summaries, and next-term learning goals.\n";
            $out .= "- **CBT Exam & Quiz Question Synthesis**: Ask me to *\"Generate 5 multiple-choice CBT questions for JSS 1 Mathematics on Fractions\"* to produce WAEC/NECO/Cambridge curriculum-standard questions with options A-D, answer keys, Bloom's taxonomy levels, and step-by-step explanations.\n\n";
            $out .= "#### Institutional Audits & Executive Reports\n\n";
            $out .= "- **Live Operational & Financial Telemetry**: Ask *\"Tell me about my school\"* or *\"Give me a school report\"* to view enrolled students, class arms, bursary invoicing, and fee collection rates.\n";
            $out .= "- **Executive SWOT Diagnostic**: Ask *\"Perform an executive SWOT diagnostic and financial health audit\"* for institutional turnaround recommendations.\n";
            $out .= "- **Assessment & Grading Matrix Audit**: Ask *\"Audit our continuous assessment weights and grading scale\"*.\n\n";
            $out .= "#### Safe Autonomous Workspace Configurations\n\n";
            $out .= "- **Assessment Weights**: e.g., *\"Switch assessment weights to 30% CA and 70% Exam\"*.\n";
            $out .= "- **Standardized Grading Scales**: e.g., *\"Apply WAEC A1-F9 grading scale\"* or *\"Apply standard A-F grading\"*.\n";
            $out .= "- **Class Arms & Level Hierarchy**: e.g., *\"Create JSS 1-3 and SSS 1-3 with Arms A and B\"*.\n";
            $out .= "- **Tuition & Bursary Schedules**: e.g., *\"Set active session to 2026/2027 First Term with NGN 85,000 tuition\"*.\n";
            $out .= "- **Governance & Anti-Tamper Locks**: e.g., *\"Lock past terms and require Principal signoff\"*.\n";
            $out .= "- **1-Click File Data Extraction**: Attach or drop any CSV, JSON, SQL, or Excel (.xlsx) file using the paperclip button below to auto-configure your school setup!\n\n";
            $out .= "> **Tip**: Every AI operation strictly enforces your tenant token quota with live balance tracking in the top bar. Try clicking any quick-prompt chip or type a request below!";
            return $out;
        }

        // 7. General Contextual Response & Executive Briefing (Never "taps out")
        $armSamples = array_slice(array_map(static fn($a) => ($a['level_name'] ?? '') . ' ' . ($a['arm_label'] ?? ''), $arms), 0, 5);
        $armSampleStr = !empty($armSamples) ? implode(', ', $armSamples) . ($armsCount > 5 ? '...' : '') : 'None registered';

        $out = "### {$schoolName} | Strategic Operations Briefing\n\n";
        $out .= "I have analyzed your workspace context for **{$session} ({$term})**. Here is your current institutional posture:\n\n";

        $out .= "#### Live Telemetry & Core Counts\n\n";
        $out .= "| Academic Domain | Metric / Count | Status |\n";
        $out .= "| :--- | :--- | :--- |\n";
        $out .= "| **Active Enrollment** | " . number_format($totalStudents) . " student(s) | Verified |\n";
        $out .= "| **Class Arms** | {$armsCount} arm(s) ({$armSampleStr}) | Configured |\n";
        $out .= "| **Curriculum Scope** | {$subjsCount} subject(s) | Active |\n";
        $out .= "| **Administrative Staff** | {$totalStaff} registered staff account(s) | Assigned |\n";
        $out .= "| **Fee Schedules** | {$feesCount} schedule item(s) | Active |\n";
        $out .= "| **Bursary Reconciliation** | {$currSym}" . number_format($totalCollected, 2) . " across {$txCount} receipt(s) | Balanced |\n\n";

        $weights = is_array($ctx['assessment_weights'] ?? null) ? $ctx['assessment_weights'] : [];
        $weightStr = !empty($weights)
            ? implode(' + ', array_map(static fn($c) => ($c['label'] ?? $c['key']) . ' (' . ($c['max'] ?? 0) . '%)', $weights))
            : 'Default (20% CA1 + 20% CA2 + 60% Exam)';
        $grading = is_array($ctx['grading_scale'] ?? null) ? $ctx['grading_scale'] : [];
        $gradingStr = !empty($grading) ? count($grading) . ' custom grade bands' : 'WAEC A1-F9 (Standard 9-band)';

        $out .= "#### Academic Architecture\n\n";
        $out .= "- **Assessment Split**: {$weightStr}\n";
        $out .= "- **Grading Scale**: {$gradingStr}\n\n";

        $out .= "#### Strategic Directions & Copilot Capabilities\n\n";
        $out .= "- **Detailed School Report**: Prompt *\"Give me a complete report of all school activities\"* for in-depth analysis.\n";
        $out .= "- **Academic Policy Changes**: Prompt *\"Switch assessment weights to 30% CA and 70% Exam\"* or *\"Apply WAEC A1-F9 grading scale\"*.\n";
        $out .= "- **Class & Arm Expansions**: Prompt *\"Create JSS 1-3 and SSS 1-3 with Arms A and B\"*.\n";
        $out .= "- **Bursary & Billing Configuration**: Prompt *\"Set active session to 2026/2027 First Term with NGN 85,000 tuition\"*.\n";
        $out .= "- **Spreadsheet/File Ingestion**: Attach or drag-and-drop any CSV, JSON, SQL, or Excel file using the paperclip button below.\n\n";
        $out .= "> **Ready for Instruction**: How would you like to optimize or configure **{$schoolName}** today?";

        return $out;
    }

    private function deterministicConfigPlan(string $prompt, array $currentContext): array {
        $p = strtolower($prompt);
        $actions = [];
        $warnings = [];

        // Generate contextual report or advice
        $report = $this->generateDeterministicReportOrAdvice($prompt, $currentContext);

        // Blocked safety intents
        if (preg_match('/\b(upgrade plan|downgrade plan|change subscription|delete all students|drop table|change password|reveal api key)\b/i', $prompt)) {
            $warnings[] = 'Billing plan changes, destructive deletions, and secret/password modifications are blocked from AI execution for security.';
        }

        // 1. Assessment weights
        if (preg_match('/(\d{1,2})\s*%?\s*ca\b.*?(\d{1,2})\s*%?\s*exam/i', $prompt, $m)) {
            $ca = (int)$m[1];
            $ex = (int)$m[2];
            if ($ca + $ex === 100 && $ca > 0) {
                $half = (int)floor($ca / 2);
                $cols = [
                    ['key' => 'ca1', 'label' => '1st CA', 'max' => $half],
                    ['key' => 'ca2', 'label' => '2nd CA', 'max' => $ca - $half],
                    ['key' => 'exam', 'label' => 'Exam', 'max' => $ex],
                ];
                $actions[] = [
                    'action'  => 'configure_assessment_weights',
                    'title'   => "Set {$ca}% CA / {$ex}% Exam Weights",
                    'summary' => "Updates gradebook columns to 1st CA ({$half}%), 2nd CA (" . ($ca - $half) . "%), and Exam ({$ex}%).",
                    'params'  => ['columns' => $cols],
                ];
            }
        }

        // 2. Grading scale (WAEC A1-F9 or Standard A-F)
        if (str_contains($p, 'waec') || str_contains($p, 'a1') || str_contains($p, 'f9')) {
            $actions[] = [
                'action'  => 'configure_grading_scale',
                'title'   => 'Apply WAEC A1-F9 Grading Scale',
                'summary' => 'Configures 9-band WAEC grading (A1 75-100 down to F9 0-39) across broadsheets and report cards.',
                'params'  => [
                    'bands' => [
                        ['grade' => 'A1', 'min' => 75, 'max' => 100, 'remark' => 'Excellent', 'gpa' => 4.0],
                        ['grade' => 'B2', 'min' => 70, 'max' => 74,  'remark' => 'Very Good', 'gpa' => 3.6],
                        ['grade' => 'B3', 'min' => 65, 'max' => 69,  'remark' => 'Good', 'gpa' => 3.2],
                        ['grade' => 'C4', 'min' => 60, 'max' => 64,  'remark' => 'Credit', 'gpa' => 2.8],
                        ['grade' => 'C5', 'min' => 55, 'max' => 59,  'remark' => 'Credit', 'gpa' => 2.5],
                        ['grade' => 'C6', 'min' => 50, 'max' => 54,  'remark' => 'Credit', 'gpa' => 2.2],
                        ['grade' => 'D7', 'min' => 45, 'max' => 49,  'remark' => 'Pass', 'gpa' => 1.5],
                        ['grade' => 'E8', 'min' => 40, 'max' => 44,  'remark' => 'Pass', 'gpa' => 1.0],
                        ['grade' => 'F9', 'min' => 0,  'max' => 39,  'remark' => 'Fail', 'gpa' => 0.0],
                    ],
                ],
            ];
        } elseif (str_contains($p, 'a-f grading') || str_contains($p, 'standard grading')) {
            $actions[] = [
                'action'  => 'configure_grading_scale',
                'title'   => 'Apply Standard A-F Grading Scale',
                'summary' => 'Configures 5-band A-F grading (A 70-100, B 60-69, C 50-59, D 40-49, F 0-39).',
                'params'  => [
                    'bands' => [
                        ['grade' => 'A', 'min' => 70, 'max' => 100, 'remark' => 'Excellent', 'gpa' => 4.0],
                        ['grade' => 'B', 'min' => 60, 'max' => 69,  'remark' => 'Very Good', 'gpa' => 3.0],
                        ['grade' => 'C', 'min' => 50, 'max' => 59,  'remark' => 'Credit', 'gpa' => 2.0],
                        ['grade' => 'D', 'min' => 40, 'max' => 49,  'remark' => 'Pass', 'gpa' => 1.0],
                        ['grade' => 'F', 'min' => 0,  'max' => 39,  'remark' => 'Fail', 'gpa' => 0.0],
                    ],
                ],
            ];
        }

        // 3. Academic calendar
        if (preg_match('/\b(20\d{2}\/20\d{2})\b/', $prompt, $ym) || str_contains($p, 'first term') || str_contains($p, 'second term') || str_contains($p, 'third term')) {
            $calParams = [];
            if (!empty($ym[1])) $calParams['current_session'] = $ym[1];
            if (str_contains($p, 'second term')) $calParams['active_term'] = 'Second Term';
            elseif (str_contains($p, 'third term')) $calParams['active_term'] = 'Third Term';
            elseif (str_contains($p, 'first term')) $calParams['active_term'] = 'First Term';
            if (!empty($calParams)) {
                $actions[] = [
                    'action'  => 'configure_academic_calendar',
                    'title'   => 'Update Academic Calendar',
                    'summary' => 'Sets active session/term: ' . implode(', ', array_map(static fn($k, $v) => "{$k}={$v}", array_keys($calParams), $calParams)) . '.',
                    'params'  => $calParams,
                ];
            }
        }

        // 4. Class arms provisioning
        $obParsed = $this->deterministicOnboardingConfig($prompt);
        if (!empty($obParsed['classArms'])) {
            $actions[] = [
                'action'  => 'provision_class_arms',
                'title'   => 'Provision ' . count($obParsed['classArms']) . ' Class Arm(s)',
                'summary' => 'Creates/updates class arms: ' . implode(', ', array_slice(array_map(static fn($a) => $a['level_name'] . ' ' . $a['arm_label'], $obParsed['classArms']), 0, 6)) . (count($obParsed['classArms']) > 6 ? '...' : ''),
                'params'  => ['arms' => $obParsed['classArms']],
            ];
        }

        // 5. Subjects provisioning
        if (str_contains($p, 'subject') || str_contains($p, 'science') || str_contains($p, 'nerdc')) {
            $subList = [];
            if (str_contains($p, 'science')) {
                $subList = [
                    ['code' => 'MTH', 'name' => 'Mathematics', 'stage_scope' => 'Senior Secondary'],
                    ['code' => 'ENG', 'name' => 'English Language', 'stage_scope' => 'Senior Secondary'],
                    ['code' => 'PHY', 'name' => 'Physics', 'stage_scope' => 'Senior Secondary'],
                    ['code' => 'CHM', 'name' => 'Chemistry', 'stage_scope' => 'Senior Secondary'],
                    ['code' => 'BIO', 'name' => 'Biology', 'stage_scope' => 'Senior Secondary'],
                    ['code' => 'FMA', 'name' => 'Further Mathematics', 'stage_scope' => 'Senior Secondary'],
                ];
            } else {
                $subList = [
                    ['code' => 'MTH', 'name' => 'Mathematics', 'stage_scope' => 'ALL'],
                    ['code' => 'ENG', 'name' => 'English Language', 'stage_scope' => 'ALL'],
                    ['code' => 'BSC', 'name' => 'Basic Science', 'stage_scope' => 'ALL'],
                    ['code' => 'CIT', 'name' => 'Civic Education', 'stage_scope' => 'ALL'],
                    ['code' => 'ICT', 'name' => 'Computer Studies', 'stage_scope' => 'ALL'],
                ];
            }
            $actions[] = [
                'action'  => 'provision_subjects',
                'title'   => 'Provision ' . count($subList) . ' Subject(s)',
                'summary' => 'Adds/updates subjects: ' . implode(', ', array_column($subList, 'name')) . '.',
                'params'  => ['subjects' => $subList],
            ];
        }

        // 6. Fee structures
        if (!empty($obParsed['feeItems'])) {
            $actions[] = [
                'action'  => 'provision_fee_structures',
                'title'   => 'Configure Termly Fee Structure',
                'summary' => 'Creates ' . count($obParsed['feeItems']) . ' fee item(s) for ' . $obParsed['academic_year'] . ' ' . $obParsed['term_label'] . '.',
                'params'  => [
                    'academic_year' => $obParsed['academic_year'],
                    'term_label'    => $obParsed['term_label'],
                    'items'         => $obParsed['feeItems'],
                ],
            ];
        }

        // 7. Controls Suite flags
        $controls = [];
        if (str_contains($p, 'lock past term')) $controls['lock_past_terms'] = true;
        if (str_contains($p, 'unlock past term')) $controls['lock_past_terms'] = false;
        if (str_contains($p, 'student self') || str_contains($p, 'students choose subject')) $controls['subject_registration_mode'] = 'student_self_select';
        if (str_contains($p, 'admin only subject')) $controls['subject_registration_mode'] = 'admin_only';
        if (str_contains($p, 'principal sign') || str_contains($p, 'principal approval')) $controls['require_principal_report_signoff'] = true;
        if (str_contains($p, 'parent receipt')) $controls['allow_parent_receipt_download'] = !str_contains($p, 'disable parent receipt');
        if (!empty($controls)) {
            $actions[] = [
                'action'  => 'configure_controls_suite',
                'title'   => 'Update Institutional Controls Suite',
                'summary' => 'Updates ' . count($controls) . ' governance toggle(s): ' . implode(', ', array_keys($controls)) . '.',
                'params'  => $controls,
            ];
        }

        // 8. Modules toggle
        $mods = [];
        foreach (['cbt_exams' => 'cbt', 'bursary_ledger' => 'bursary', 'teacher_portal' => 'teacher portal', 'student_portal' => 'student portal', 'parent_portal' => 'parent portal', 'result_pin_checker' => 'result checker'] as $slug => $kw) {
            if (str_contains($p, 'enable ' . $kw) || str_contains($p, 'activate ' . $kw)) {
                $mods[] = ['slug' => $slug, 'is_enabled' => true];
            } elseif (str_contains($p, 'disable ' . $kw)) {
                $mods[] = ['slug' => $slug, 'is_enabled' => false];
            }
        }
        if (!empty($mods)) {
            $actions[] = [
                'action'  => 'toggle_modules',
                'title'   => 'Toggle ' . count($mods) . ' Workspace Module(s)',
                'summary' => implode(', ', array_map(static fn($m) => ($m['is_enabled'] ? 'Enable ' : 'Disable ') . $m['slug'], $mods)),
                'params'  => ['modules' => $mods],
            ];
        }

        // 9. Branding motto/signatory
        $branding = [];
        if (preg_match('/motto\s*(?:to|is|:)\s*["\']?([^"\'\n.;]{3,120})["\']?/i', $prompt, $mm)) {
            $branding['motto'] = trim($mm[1]);
        }
        if (preg_match('/address\s*(?:to|is|:)\s*["\']?([^"\'\n;]{5,180})["\']?/i', $prompt, $am)) {
            $branding['address'] = trim($am[1]);
        }
        if (!empty($branding)) {
            $actions[] = [
                'action'  => 'update_school_branding',
                'title'   => 'Update School Identity & Branding',
                'summary' => 'Updates ' . implode(', ', array_keys($branding)) . ' on official report cards and receipts.',
                'params'  => $branding,
            ];
        }

        if (!empty($actions)) {
            $actionSummary = 'Prepared ' . count($actions) . ' configuration action(s) for review.';
            $responseText = (!empty($report) && !str_contains($report, 'Executive Institutional Report'))
                ? $report . "\n\n---\n\n### Proposed Configuration Actions\n" . $actionSummary
                : $actionSummary;

            return [
                'summary'       => $actionSummary,
                'response_text' => $responseText,
                'warnings'      => $warnings,
                'actions'       => $actions,
            ];
        }

        return [
            'summary'       => !empty($report) ? 'Institutional analysis complete.' : 'No configuration actions requested.',
            'response_text' => $report ?: 'Hello! I am your Lobey Copilot. Ask me about your school metrics or tell me how to configure your academic setup.',
            'warnings'      => $warnings,
            'actions'       => [],
        ];
    }
}
