<?php
declare(strict_types=1);

namespace Lobey\Modules\Bursary;

use InvalidArgumentException;
use Lobey\Core\JwtStateless;
use Lobey\Core\PermissionGuard;
use Lobey\Database\Phase16SingleTenantBursaryMigrator;
use Lobey\Modules\Marketplace\PluginVaultService;
use PDO;
use RuntimeException;
use Throwable;

/**
 * Lobey OS - Single-Tenant Bursary & Fee Ledger Controller.
 *
 * Enforces:
 * 1. Strictly single-tenant PDO prepared statements (zero tenant_id scoping).
 * 2. Deterministic minor-unit (kobo/cents) integer arithmetic with strict float precision.
 * 3. Automatic financial KPI masking for non-bursary roles from JWT permissions_matrix_json.
 * 4. Hardened Paystack & Mono integration endpoints (TLS peer verification, callback URL
 *    origin validation, AES-256-GCM vault decryption, idempotent append-only credits).
 * 5. Pure raw-HTML storage for contract, invoice, and receipt templates (zero JS permitted).
 */
class BursaryController {
    private PDO $pdo;
    private string $masterKey;

    private const ALLOWED_CATEGORIES = [
        'tuition',
        'levy',
        'exam',
        'boarding',
        'transport',
        'uniform_books',
        'ict_lab',
        'other',
    ];

    private const ALLOWED_CHANNELS = [
        'invoice',
        'cash',
        'bank_transfer',
        'pos',
        'paystack',
        'mono',
        'mono_direct_debit',
        'waiver',
    ];

    private const ALLOWED_TEMPLATE_TYPES = [
        'invoice',
        'receipt',
        'contract',
    ];

    private const BURSARY_UNMASKED_ROLES = [
        'school_owner',
        'platform_superadmin',
        'principal',
        'bursar',
        'senior_bursar',
    ];

    public function __construct(PDO $pdo, string $masterKey) {
        $this->pdo = $pdo;
        $this->masterKey = $masterKey;
        Phase16SingleTenantBursaryMigrator::ensure($this->pdo);
    }

    // =========================================================================
    // 1. STRICT CURRENCY PRECISION ENGINE (MINOR-UNIT INTEGER MATH)
    // =========================================================================

    /**
     * Convert major currency units (e.g. NGN 1250.50) into exact integer minor units (125050 kobo).
     */
    public static function toMinorUnits(float|int|string $amount): int {
        if (is_string($amount)) {
            $trimmed = trim($amount);
            if ($trimmed === '' || !is_numeric($trimmed)) {
                throw new InvalidArgumentException('Invalid numeric currency value.', 422);
            }
            $val = (float)$trimmed;
        } else {
            $val = (float)$amount;
        }

        if (!is_finite($val)) {
            throw new InvalidArgumentException('Currency value must be finite.', 422);
        }

        return (int)round($val * 100.0, 0, PHP_ROUND_HALF_UP);
    }

    /**
     * Convert integer minor units (kobo/cents) back into strict 2-decimal major float.
     */
    public static function toMajorUnits(int $minorUnits): float {
        return round($minorUnits / 100.0, 2, PHP_ROUND_HALF_UP);
    }

    /**
     * Normalize any currency input to an exact 2-decimal float via minor-unit rounding.
     */
    public static function normalizeCurrency(float|int|string $amount): float {
        return self::toMajorUnits(self::toMinorUnits($amount));
    }

    /**
     * Compute discounted major-unit amount using exact minor-unit rounding.
     */
    public static function computeDiscountedAmount(float|int|string $baseAmount, float|int|string $discountPct): float {
        $baseMinor = self::toMinorUnits($baseAmount);
        $pct = max(0.0, min(100.0, (float)$discountPct));
        $netMinor = (int)round($baseMinor * (1.0 - ($pct / 100.0)), 0, PHP_ROUND_HALF_UP);
        return self::toMajorUnits(max(0, $netMinor));
    }

    // =========================================================================
    // 2. STATELESS JWT & permissions_matrix_json RBAC / KPI MASKING
    // =========================================================================

    /**
     * Extract and verify stateless HMAC-SHA256 JWT claims from Authorization header or cookie.
     */
    public function verifyRequestClaims(?string $explicitToken = null): ?array {
        $token = $explicitToken ?? JwtStateless::extractBearerToken();
        if ($token === null || $token === '') {
            return null;
        }
        return JwtStateless::verify($token, $this->masterKey);
    }

    /**
     * Decode `permissions_matrix_json` from verified JWT claims (or structured `permissions_matrix`),
     * falling back to the legacy role preset when absent.
     */
    public static function parsePermissionsMatrix(?array $claims): array {
        if ($claims === null) {
            return PermissionGuard::defaultMatrixForLegacyRole('guest');
        }

        $rawMatrix = null;
        if (!empty($claims['permissions_matrix_json']) && is_string($claims['permissions_matrix_json'])) {
            $decoded = json_decode($claims['permissions_matrix_json'], true);
            if (is_array($decoded)) {
                $rawMatrix = $decoded;
            }
        } elseif (isset($claims['permissions_matrix']) && is_array($claims['permissions_matrix'])) {
            $rawMatrix = $claims['permissions_matrix'];
        }

        if ($rawMatrix !== null) {
            return PermissionGuard::sanitizeMatrix($rawMatrix);
        }

        $role = strtolower((string)($claims['role_slug'] ?? $claims['role'] ?? 'guest'));
        if ($role === 'senior_bursar') {
            $role = 'bursar';
        }
        return PermissionGuard::defaultMatrixForLegacyRole($role);
    }

    /**
     * Determine whether financial KPIs must be automatically masked based on the JWT
     * `permissions_matrix_json` and role classification.
     */
    public static function shouldMaskFinancials(?array $claims): bool {
        if ($claims === null) {
            return true;
        }

        $role = strtolower((string)($claims['role_slug'] ?? $claims['role'] ?? ''));
        if (($role === 'school_owner' || $role === 'platform_superadmin') && empty($claims['is_support_read_only'])) {
            $matrix = self::parsePermissionsMatrix($claims);
            return !empty($matrix['data_rules']['actions']['mask_financial_figures']);
        }

        $matrix = self::parsePermissionsMatrix($claims);
        if (!empty($matrix['data_rules']['actions']['mask_financial_figures'])) {
            return true;
        }

        $isBursaryRole = in_array($role, self::BURSARY_UNMASKED_ROLES, true);
        $hasOverviewPage = !empty($matrix['pages']['bursary.overview']);

        if (!$isBursaryRole && !$hasOverviewPage) {
            return true;
        }

        return !$hasOverviewPage;
    }

    /**
     * Assert granular Bursary page and action permissions from JWT claims.
     */
    public static function assertPermission(?array $claims, string $requiredPage, ?string $requiredAction = null): void {
        if ($claims === null) {
            throw new RuntimeException('Authentication required: valid HMAC-SHA256 JWT missing.', 401);
        }

        $controlMode = (string)($claims['control_mode'] ?? '');
        $isFullControl = $controlMode === 'full_control' || !empty($claims['is_support_override']);
        if ($requiredAction !== null && !empty($claims['is_impersonating']) && !$isFullControl) {
            throw new RuntimeException('Support accounts have read-only access.', 403);
        }

        $role = strtolower((string)($claims['role_slug'] ?? $claims['role'] ?? ''));
        if (($role === 'school_owner' || $role === 'platform_superadmin') && (empty($claims['is_impersonating']) || $isFullControl)) {
            return;
        }

        $matrix = self::parsePermissionsMatrix($claims);
        $pages = $matrix['pages'] ?? [];

        // Allow bursary.overview, bursary.ledger, or bursary.receipts when checking general bursary read access
        if ($requiredPage === 'bursary.any') {
            $anyBursary = !empty($pages['bursary.overview']) || !empty($pages['bursary.ledger']) || !empty($pages['bursary.receipts']);
            if (!$anyBursary) {
                throw new RuntimeException('Access denied: role lacks Bursary module permission.', 403);
            }
        } elseif (empty($pages[$requiredPage])) {
            throw new RuntimeException("Access denied: missing '{$requiredPage}' permission.", 403);
        }

        if ($requiredAction !== null && empty($matrix['data_rules']['actions'][$requiredAction])) {
            throw new RuntimeException("Access denied: missing '{$requiredAction}' privilege.", 403);
        }
    }

    // =========================================================================
    // 3. RAW HTML TEMPLATE SANITIZER (ZERO JAVASCRIPT PERMITTED)
    // =========================================================================

    /**
     * Detect any JavaScript tags, executable embeds, inline event handlers, or script URIs.
     */
    public static function containsExecutableMarkup(string $html): bool {
        $decoded = html_entity_decode($html, ENT_QUOTES | ENT_HTML5, 'UTF-8');
        foreach ([$html, $decoded] as $candidate) {
            $clean = preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F]+/', '', $candidate) ?? $candidate;
            if (preg_match('/<\s*\/?\s*(script|iframe|object|embed|applet|base|meta)\b/i', $clean)) {
                return true;
            }
            if (preg_match('/\bon[a-z0-9_]+\s*=/i', $clean)) {
                return true;
            }
            if (preg_match('/(?:javascript|vbscript)\s*:/i', $clean)) {
                return true;
            }
            if (preg_match('/data\s*:\s*text\/html/i', $clean)) {
                return true;
            }
        }
        return false;
    }

    /**
     * Validate and sanitize a contract, invoice, or receipt template into pure raw HTML.
     * Throws 422 InvalidArgumentException if executable code is detected when $rejectOnViolation is true.
     */
    public static function sanitizeRawHtmlTemplate(string $html, bool $rejectOnViolation = true): string {
        $trimmed = trim($html);
        if ($trimmed === '') {
            throw new InvalidArgumentException('Template raw HTML content cannot be empty.', 422);
        }

        if (self::containsExecutableMarkup($trimmed)) {
            if ($rejectOnViolation) {
                throw new InvalidArgumentException(
                    'Security violation: JavaScript, inline event handlers, and executable tags are strictly prohibited in saved templates.',
                    422
                );
            }
        }

        // Defense-in-depth strip pass even after validation
        $sanitized = preg_replace('#<\s*(script|iframe|object|embed|applet)\b[^>]*>.*?<\s*/\s*\1\s*>#is', '', $trimmed) ?? $trimmed;
        $sanitized = preg_replace('#<\s*/?\s*(script|iframe|object|embed|applet|base|meta)\b[^>]*>#i', '', $sanitized) ?? $sanitized;
        $sanitized = preg_replace('/\s+on[a-z0-9_]+\s*=\s*(?:"[^"]*"|\'[^\']*\'|[^\s>]+)/i', '', $sanitized) ?? $sanitized;
        $sanitized = preg_replace('/(?:javascript|vbscript)\s*:/i', 'blocked:', $sanitized) ?? $sanitized;

        return trim($sanitized);
    }

    // =========================================================================
    // 4. SINGLE-TENANT SNAPSHOT, KPI AGGREGATION & SYNC MUTATIONS
    // =========================================================================

    /**
     * Compute exact GAAP Bursary KPIs in minor units, automatically masking figures
     * for non-bursary roles according to JWT `permissions_matrix_json`.
     */
    public static function computeKpiSummary(array $ledgerEntries, ?array $claims, string $currency = 'NGN'): array {
        $grossBilledMinor = 0;
        $cashCollectedMinor = 0;
        $waiversMinor = 0;
        $studentBalances = [];

        foreach ($ledgerEntries as $row) {
            $amtMinor = self::toMinorUnits($row['amount'] ?? 0);
            $sid = (string)($row['student_id'] ?? '');
            if (!isset($studentBalances[$sid])) {
                $studentBalances[$sid] = ['debit' => 0, 'credit' => 0];
            }

            if (($row['entry_type'] ?? 'debit') === 'debit') {
                $grossBilledMinor += $amtMinor;
                $studentBalances[$sid]['debit'] += $amtMinor;
            } else {
                $studentBalances[$sid]['credit'] += $amtMinor;
                if (($row['payment_channel'] ?? '') === 'waiver') {
                    $waiversMinor += $amtMinor;
                } else {
                    $cashCollectedMinor += $amtMinor;
                }
            }
        }

        $receivablesMinor = 0;
        $prepaymentsMinor = 0;
        foreach ($studentBalances as $bal) {
            $net = $bal['debit'] - $bal['credit'];
            if ($net > 0) {
                $receivablesMinor += $net;
            } elseif ($net < 0) {
                $prepaymentsMinor += abs($net);
            }
        }

        $totalCreditsMinor = $cashCollectedMinor + $waiversMinor;
        $netFundEquityMinor = $grossBilledMinor - $waiversMinor;
        $efficiencyPct = $grossBilledMinor > 0
            ? round(min(100.0, ($totalCreditsMinor / $grossBilledMinor) * 100.0), 2, PHP_ROUND_HALF_UP)
            : 0.0;

        $masked = self::shouldMaskFinancials($claims);
        if ($masked) {
            return [
                'masked'                    => true,
                'currency'                  => $currency,
                'entries_count'             => count($ledgerEntries),
                'gross_billed'              => "\u{2022}\u{2022}\u{2022}\u{2022}\u{2022}\u{2022}",
                'total_collected'           => "\u{2022}\u{2022}\u{2022}\u{2022}\u{2022}\u{2022}",
                'waivers_granted'           => "\u{2022}\u{2022}\u{2022}\u{2022}\u{2022}\u{2022}",
                'accounts_receivable'       => "\u{2022}\u{2022}\u{2022}\u{2022}\u{2022}\u{2022}",
                'unearned_prepayments'      => "\u{2022}\u{2022}\u{2022}\u{2022}\u{2022}\u{2022}",
                'net_fund_equity'           => "\u{2022}\u{2022}\u{2022}\u{2022}\u{2022}\u{2022}",
                'collection_efficiency_pct' => "\u{2022}\u{2022}%",
            ];
        }

        return [
            'masked'                    => false,
            'currency'                  => $currency,
            'entries_count'             => count($ledgerEntries),
            'gross_billed'              => self::toMajorUnits($grossBilledMinor),
            'total_collected'           => self::toMajorUnits($totalCreditsMinor),
            'cash_collected'            => self::toMajorUnits($cashCollectedMinor),
            'waivers_granted'           => self::toMajorUnits($waiversMinor),
            'accounts_receivable'       => self::toMajorUnits($receivablesMinor),
            'unearned_prepayments'      => self::toMajorUnits($prepaymentsMinor),
            'net_fund_equity'           => self::toMajorUnits($netFundEquityMinor),
            'collection_efficiency_pct' => $efficiencyPct,
        ];
    }

    /**
     * Fetch single-tenant Bursary snapshot (`fee_structures`, `bursary_ledger_entries`,
     * `bursary_document_templates`) + role-masked KPIs for Dexie `bulkPut()` hydration.
     */
    public function getSnapshot(int $sinceMs = 0, ?array $claims = null, string $currency = 'NGN'): array {
        $safeSince = max(0, $sinceMs);

        $fsStmt = $this->pdo->prepare("
            SELECT id, class_arm_id, academic_year, term_label, title, amount, category,
                   fee_code, is_mandatory, due_date, late_fee_amount, discount_pct, notes,
                   updated_at, is_deleted
            FROM fee_structures
            WHERE updated_at >= :since
            ORDER BY updated_at ASC
            LIMIT 5000
        ");
        $fsStmt->execute([':since' => $safeSince]);
        $feeStructures = array_map([$this, 'normalizeFeeStructureRow'], $fsStmt->fetchAll(PDO::FETCH_ASSOC) ?: []);

        $ledStmt = $this->pdo->prepare("
            SELECT id, student_id, entry_type, amount, academic_year, term_label, title,
                   receipt_no, invoice_no, due_date, fee_category, payment_channel,
                   external_reference, recorded_by, created_at_ms, updated_at
            FROM bursary_ledger_entries
            WHERE updated_at >= :since
            ORDER BY created_at_ms DESC
            LIMIT 20000
        ");
        $ledStmt->execute([':since' => $safeSince]);
        $rawLedger = $ledStmt->fetchAll(PDO::FETCH_ASSOC) ?: [];
        $ledgerEntries = array_map([$this, 'normalizeLedgerRow'], $rawLedger);

        $tplStmt = $this->pdo->prepare("
            SELECT id, template_type, name, raw_html, is_default, updated_by, updated_at, is_deleted
            FROM bursary_document_templates
            WHERE updated_at >= :since
            ORDER BY updated_at ASC
            LIMIT 200
        ");
        $tplStmt->execute([':since' => $safeSince]);
        $templates = array_map(static function (array $row): array {
            $row['raw_html'] = self::sanitizeRawHtmlTemplate((string)$row['raw_html'], false);
            $row['is_default'] = (int)$row['is_default'];
            $row['updated_at'] = (int)$row['updated_at'];
            $row['is_deleted'] = (int)$row['is_deleted'];
            return $row;
        }, $tplStmt->fetchAll(PDO::FETCH_ASSOC) ?: []);

        // Compute global KPI summary across all entries in the single-tenant ledger
        $allLedStmt = $safeSince === 0
            ? $ledgerEntries
            : ($this->pdo->query("SELECT student_id, entry_type, amount, payment_channel FROM bursary_ledger_entries")->fetchAll(PDO::FETCH_ASSOC) ?: []);

        $kpis = self::computeKpiSummary($allLedStmt, $claims, $currency);

        return [
            'status'                     => 'ok',
            'server_time_ms'             => (int)round(microtime(true) * 1000),
            'kpis'                       => $kpis,
            'fee_structures'             => $feeStructures,
            'bursary_ledger_entries'     => $ledgerEntries,
            'bursary_document_templates' => $templates,
        ];
    }

    /**
     * Persist a batch of offline-first Bursary mutations inside a single atomic transaction
     * with zero `tenant_id` scoping and strict minor-unit float precision.
     */
    public function syncMutations(array $mutations, int $lastSyncMs = 0, ?array $claims = null): array {
        self::assertPermission($claims, 'bursary.any');

        $serverNowMs = (int)round(microtime(true) * 1000);
        $actorId = (string)($claims['sub'] ?? $claims['user_id'] ?? 'bursary_operator');
        $ackIds = [];
        $errors = [];

        $checkLog = $this->pdo->prepare("SELECT 1 FROM sync_mutations_log WHERE mutation_id = :mid LIMIT 1");
        $insertLog = $this->pdo->prepare("
            INSERT IGNORE INTO sync_mutations_log
            (mutation_id, tenant_id, user_id, module_slug, entity_table, entity_id, client_timestamp)
            VALUES (:mid, 'single-school', :uid, 'bursary_ledger', :tbl, :eid, :cts)
        ");

        $this->pdo->beginTransaction();
        try {
            foreach ($mutations as $mut) {
                if (!is_array($mut)) {
                    continue;
                }
                $mutationId = trim((string)($mut['mutation_id'] ?? ''));
                $entity = trim((string)($mut['entity_table'] ?? ''));
                $clientTs = (int)($mut['client_timestamp'] ?? $serverNowMs);
                $payload = is_array($mut['payload'] ?? null) ? $mut['payload'] : [];

                if ($mutationId === '' || $entity === '') {
                    continue;
                }

                $checkLog->execute([':mid' => $mutationId]);
                if ($checkLog->fetchColumn()) {
                    $ackIds[] = $mutationId;
                    continue;
                }

                try {
                    if ($entity === 'fee_structures') {
                        $isDelete = !empty($payload['is_deleted']);
                        self::assertPermission($claims, 'bursary.ledger', $isDelete ? 'can_delete' : 'can_edit');
                        $this->upsertFeeStructure($payload, $clientTs, $serverNowMs);
                    } elseif ($entity === 'bursary_ledger_entries') {
                        self::assertPermission($claims, 'bursary.receipts', 'can_create');
                        $this->insertImmutableLedgerEntry($payload, $actorId, $clientTs, $serverNowMs);
                    } elseif ($entity === 'bursary_document_templates') {
                        $isDelete = !empty($payload['is_deleted']);
                        self::assertPermission($claims, 'bursary.ledger', $isDelete ? 'can_delete' : 'can_edit');
                        $this->upsertDocumentTemplate($payload, $actorId, $clientTs, $serverNowMs);
                    } else {
                        throw new InvalidArgumentException("Unsupported Bursary entity table: {$entity}", 422);
                    }

                    $insertLog->execute([
                        ':mid' => $mutationId,
                        ':uid' => $actorId,
                        ':tbl' => $entity,
                        ':eid' => (string)($mut['entity_id'] ?? $payload['id'] ?? $mutationId),
                        ':cts' => $clientTs,
                    ]);
                    $ackIds[] = $mutationId;
                } catch (Throwable $itemErr) {
                    $errors[] = [
                        'mutation_id'  => $mutationId,
                        'entity_table' => $entity,
                        'message'      => (($itemErr instanceof \PDOException) ? (error_log('[Bursary/BursaryController.php] ' . $itemErr->getMessage()) ? 'Internal database error.' : 'Internal database error.') : $itemErr->getMessage()),
                    ];
                }
            }

            $this->pdo->commit();
        } catch (Throwable $txErr) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $txErr;
        }

        $delta = $this->getSnapshot($lastSyncMs, $claims);
        return [
            'status'           => empty($errors) ? 'ok' : 'partial',
            'server_time_ms'   => $serverNowMs,
            'ack_mutation_ids' => $ackIds,
            'errors'           => $errors,
            'kpis'             => $delta['kpis'],
            'deltas'           => [
                'fee_structures'             => $delta['fee_structures'],
                'bursary_ledger_entries'     => $delta['bursary_ledger_entries'],
                'bursary_document_templates' => $delta['bursary_document_templates'],
            ],
        ];
    }

    /**
     * Upsert a single-tenant fee structure record with strict currency precision.
     */
    public function upsertFeeStructure(array $d, int $clientTs, int $serverNowMs): void {
        $id = trim((string)($d['id'] ?? ''));
        $title = substr(trim((string)($d['title'] ?? '')), 0, 120);
        if ($id === '' || $title === '') {
            throw new InvalidArgumentException('Fee structure id and title are required.', 422);
        }

        $amount = self::normalizeCurrency($d['amount'] ?? 0);
        if ($amount < 0.0) {
            throw new InvalidArgumentException('Fee structure amount cannot be negative.', 422);
        }
        $lateFee = max(0.0, self::normalizeCurrency($d['late_fee_amount'] ?? 0));
        $discountPct = round(max(0.0, min(100.0, (float)($d['discount_pct'] ?? 0))), 2, PHP_ROUND_HALF_UP);

        $rawCat = strtolower(trim((string)($d['category'] ?? 'tuition')));
        $cat = in_array($rawCat, self::ALLOWED_CATEGORIES, true) ? $rawCat : 'tuition';
        $dueDate = !empty($d['due_date']) && preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)$d['due_date'])
            ? (string)$d['due_date']
            : null;

        $stmt = $this->pdo->prepare("
            INSERT INTO fee_structures
                (id, class_arm_id, academic_year, term_label, title, amount, category, fee_code,
                 is_mandatory, due_date, late_fee_amount, discount_pct, notes, updated_at, is_deleted)
            VALUES
                (:id, :cid, :yr, :term, :title, :amt, :cat, :fcode,
                 :mand, :due, :late, :disc, :notes, :now1, :del)
            ON DUPLICATE KEY UPDATE
                class_arm_id    = IF(:cts0 >= updated_at, VALUES(class_arm_id), class_arm_id),
                title           = IF(:cts1 >= updated_at, VALUES(title), title),
                amount          = IF(:cts2 >= updated_at, VALUES(amount), amount),
                category        = IF(:cts3 >= updated_at, VALUES(category), category),
                fee_code        = IF(:cts4 >= updated_at, VALUES(fee_code), fee_code),
                is_mandatory    = IF(:cts5 >= updated_at, VALUES(is_mandatory), is_mandatory),
                due_date        = IF(:cts6 >= updated_at, VALUES(due_date), due_date),
                late_fee_amount = IF(:cts7 >= updated_at, VALUES(late_fee_amount), late_fee_amount),
                discount_pct    = IF(:cts8 >= updated_at, VALUES(discount_pct), discount_pct),
                notes           = IF(:cts9 >= updated_at, VALUES(notes), notes),
                is_deleted      = IF(:cts10 >= updated_at, VALUES(is_deleted), is_deleted),
                updated_at      = GREATEST(updated_at, :now2)
        ");

        $stmt->execute([
            ':id'    => $id,
            ':cid'   => !empty($d['class_arm_id']) ? (string)$d['class_arm_id'] : null,
            ':yr'    => substr(trim((string)($d['academic_year'] ?? '2026/2027')), 0, 20),
            ':term'  => substr(trim((string)($d['term_label'] ?? 'First Term')), 0, 40),
            ':title' => $title,
            ':amt'   => $amount,
            ':cat'   => $cat,
            ':fcode' => !empty($d['fee_code']) ? substr(trim((string)$d['fee_code']), 0, 32) : null,
            ':mand'  => array_key_exists('is_mandatory', $d) ? (!empty($d['is_mandatory']) ? 1 : 0) : 1,
            ':due'   => $dueDate,
            ':late'  => $lateFee,
            ':disc'  => $discountPct,
            ':notes' => !empty($d['notes']) ? substr(trim((string)$d['notes']), 0, 255) : null,
            ':now1'  => $serverNowMs,
            ':now2'  => $serverNowMs,
            ':del'   => !empty($d['is_deleted']) ? 1 : 0,
            ':cts0'  => $clientTs, ':cts1' => $clientTs, ':cts2' => $clientTs,
            ':cts3'  => $clientTs, ':cts4' => $clientTs, ':cts5' => $clientTs,
            ':cts6'  => $clientTs, ':cts7' => $clientTs, ':cts8' => $clientTs,
            ':cts9'  => $clientTs, ':cts10' => $clientTs,
        ]);
    }

    /**
     * Append an immutable debit or credit entry into `bursary_ledger_entries` (single-tenant).
     */
    public function insertImmutableLedgerEntry(array $d, string $actorId, int $clientTs, int $serverNowMs): void {
        $id = trim((string)($d['id'] ?? ''));
        $studentId = trim((string)($d['student_id'] ?? ''));
        $title = substr(trim((string)($d['title'] ?? '')), 0, 140);
        if ($id === '' || $studentId === '' || $title === '') {
            throw new InvalidArgumentException('Ledger entry id, student_id, and title are required.', 422);
        }

        $amountMinor = self::toMinorUnits($d['amount'] ?? 0);
        if ($amountMinor <= 0) {
            throw new InvalidArgumentException('Ledger entry amount must be strictly greater than zero.', 422);
        }
        $amountMajor = self::toMajorUnits($amountMinor);

        $entryType = ($d['entry_type'] ?? 'debit') === 'credit' ? 'credit' : 'debit';
        $rawChannel = strtolower(trim((string)($d['payment_channel'] ?? ($entryType === 'debit' ? 'invoice' : 'cash'))));
        $channel = in_array($rawChannel, self::ALLOWED_CHANNELS, true) ? $rawChannel : 'cash';
        $dueDate = !empty($d['due_date']) && preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)$d['due_date'])
            ? (string)$d['due_date']
            : null;

        $stmt = $this->pdo->prepare("
            INSERT IGNORE INTO bursary_ledger_entries
                (id, student_id, entry_type, amount, academic_year, term_label, title,
                 receipt_no, invoice_no, due_date, fee_category, payment_channel,
                 external_reference, recorded_by, created_at_ms, updated_at)
            VALUES
                (:id, :sid, :etype, :amt, :yr, :term, :title,
                 :rct, :inv, :due, :fcat, :chan,
                 :ref, :rec, :cts, :now)
        ");
        $stmt->execute([
            ':id'    => $id,
            ':sid'   => $studentId,
            ':etype' => $entryType,
            ':amt'   => $amountMajor,
            ':yr'    => substr(trim((string)($d['academic_year'] ?? '2026/2027')), 0, 20),
            ':term'  => substr(trim((string)($d['term_label'] ?? 'First Term')), 0, 40),
            ':title' => $title,
            ':rct'   => !empty($d['receipt_no']) ? substr(trim((string)$d['receipt_no']), 0, 64) : null,
            ':inv'   => !empty($d['invoice_no']) ? substr(trim((string)$d['invoice_no']), 0, 48) : null,
            ':due'   => $dueDate,
            ':fcat'  => !empty($d['fee_category']) ? substr(trim((string)$d['fee_category']), 0, 40) : null,
            ':chan'  => $channel,
            ':ref'   => !empty($d['external_reference']) ? substr(trim((string)$d['external_reference']), 0, 120) : null,
            ':rec'   => substr(trim((string)($d['recorded_by'] ?? ($actorId !== '' ? $actorId : 'system'))), 0, 64),
            ':cts'   => (int)($d['created_at_ms'] ?? $clientTs),
            ':now'   => $serverNowMs,
        ]);
    }

    /**
     * Save or update a strictly raw-HTML contract, invoice, or receipt template.
     */
    public function saveTemplate(array $body, ?array $claims): array {
        self::assertPermission($claims, 'bursary.ledger', 'can_edit');

        $actorId = (string)($claims['sub'] ?? $claims['user_id'] ?? 'bursar');
        $nowMs = (int)round(microtime(true) * 1000);
        $id = trim((string)($body['id'] ?? '')) ?: self::uuidV4();
        $payload = [
            'id'            => $id,
            'template_type' => $body['template_type'] ?? 'receipt',
            'name'          => $body['name'] ?? 'Custom Financial Template',
            'raw_html'      => $body['raw_html'] ?? '',
            'is_default'    => !empty($body['is_default']) ? 1 : 0,
            'is_deleted'    => !empty($body['is_deleted']) ? 1 : 0,
        ];

        $this->upsertDocumentTemplate($payload, $actorId, $nowMs, $nowMs);

        $stmt = $this->pdo->prepare("SELECT * FROM bursary_document_templates WHERE id = :id LIMIT 1");
        $stmt->execute([':id' => $id]);
        $saved = $stmt->fetch(PDO::FETCH_ASSOC);

        return [
            'status'   => 'saved',
            'template' => $saved,
        ];
    }

    /**
     * Upsert raw-HTML template into `bursary_document_templates` after strict JS sanitization.
     */
    public function upsertDocumentTemplate(array $d, string $actorId, int $clientTs, int $serverNowMs): void {
        $id = trim((string)($d['id'] ?? ''));
        $type = strtolower(trim((string)($d['template_type'] ?? 'receipt')));
        $name = substr(trim((string)($d['name'] ?? '')), 0, 120);

        if ($id === '' || $name === '' || !in_array($type, self::ALLOWED_TEMPLATE_TYPES, true)) {
            throw new InvalidArgumentException('Valid template id, name, and template_type (invoice|receipt|contract) are required.', 422);
        }

        $isDeleted = !empty($d['is_deleted']) ? 1 : 0;
        $cleanHtml = $isDeleted === 1 && empty($d['raw_html'])
            ? '<section></section>'
            : self::sanitizeRawHtmlTemplate((string)($d['raw_html'] ?? ''), true);
        $isDefault = !empty($d['is_default']) ? 1 : 0;

        if ($isDefault === 1 && $isDeleted === 0) {
            $clearStmt = $this->pdo->prepare("
                UPDATE bursary_document_templates
                SET is_default = 0, updated_at = :now
                WHERE template_type = :ttype AND id != :id
            ");
            $clearStmt->execute([':now' => $serverNowMs, ':ttype' => $type, ':id' => $id]);
        }

        $stmt = $this->pdo->prepare("
            INSERT INTO bursary_document_templates
                (id, template_type, name, raw_html, is_default, updated_by, updated_at, is_deleted)
            VALUES
                (:id, :ttype, :name, :html, :def, :uby, :now1, :del)
            ON DUPLICATE KEY UPDATE
                template_type = IF(:cts1 >= updated_at, VALUES(template_type), template_type),
                name          = IF(:cts2 >= updated_at, VALUES(name), name),
                raw_html      = IF(:cts3 >= updated_at, VALUES(raw_html), raw_html),
                is_default    = IF(:cts4 >= updated_at, VALUES(is_default), is_default),
                updated_by    = IF(:cts5 >= updated_at, VALUES(updated_by), updated_by),
                is_deleted    = IF(:cts6 >= updated_at, VALUES(is_deleted), is_deleted),
                updated_at    = GREATEST(updated_at, :now2)
        ");

        $stmt->execute([
            ':id'    => $id,
            ':ttype' => $type,
            ':name'  => $name,
            ':html'  => $cleanHtml,
            ':def'   => $isDefault,
            ':uby'   => substr($actorId !== '' ? $actorId : 'system', 0, 64),
            ':now1'  => $serverNowMs,
            ':now2'  => $serverNowMs,
            ':del'   => $isDeleted,
            ':cts1'  => $clientTs, ':cts2' => $clientTs, ':cts3' => $clientTs,
            ':cts4'  => $clientTs, ':cts5' => $clientTs, ':cts6' => $clientTs,
        ]);
    }

    // =========================================================================
    // 5. HARDENED PAYSTACK & MONO GATEWAY INTEGRATIONS
    // =========================================================================

    /**
     * Validate callback URL against open-redirect and SSRF vectors.
     */
    public static function validateCallbackUrl(string $callbackUrl, string $expectedHost = ''): string {
        $trimmed = trim($callbackUrl);
        if ($trimmed === '') {
            throw new InvalidArgumentException('Callback URL is required.', 422);
        }

        $parts = parse_url($trimmed);
        $scheme = strtolower((string)($parts['scheme'] ?? ''));
        $host = strtolower((string)($parts['host'] ?? ''));

        if (!in_array($scheme, ['https', 'http'], true) || $host === '') {
            throw new InvalidArgumentException('Callback URL must be a valid HTTP/HTTPS origin.', 422);
        }

        $isLocal = in_array($host, ['localhost', '127.0.0.1'], true) || str_ends_with($host, '.local');
        if ($scheme !== 'https' && !$isLocal) {
            throw new InvalidArgumentException('Callback URL must enforce HTTPS in non-local environments.', 422);
        }

        if ($expectedHost !== '') {
            $cleanExpected = strtolower((string)explode(':', $expectedHost)[0]);
            if ($cleanExpected !== '' && $host !== $cleanExpected && !str_ends_with($host, '.' . $cleanExpected)) {
                throw new InvalidArgumentException('Callback URL host must match this school institution domain.', 422);
            }
        }

        return $trimmed;
    }

    /**
     * Verify that the target student exists in this school's single-tenant database.
     */
    public function assertStudentExists(string $studentId): array {
        $cleanId = trim($studentId);
        if ($cleanId === '') {
            throw new InvalidArgumentException('Valid student_id is required.', 422);
        }

        $stmt = $this->pdo->prepare("
            SELECT id, admission_no, first_name, last_name
            FROM students
            WHERE id = :sid AND is_deleted = 0
            LIMIT 1
        ");
        $stmt->execute([':sid' => $cleanId]);
        $student = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$student) {
            throw new InvalidArgumentException('Student record was not found or is inactive.', 404);
        }

        return $student;
    }

    /**
     * Initialize a Paystack online fee checkout using vaulted school credentials.
     */
    public function initializePaystack(
        array $body,
        ?array $claims,
        PluginVaultService $vault,
        string $expectedHost = ''
    ): array {
        if ($claims !== null) {
            self::assertPermission($claims, 'bursary.any');
        }

        $student = $this->assertStudentExists((string)($body['student_id'] ?? ''));
        $email = filter_var(trim((string)($body['email'] ?? '')), FILTER_VALIDATE_EMAIL);
        if ($email === false) {
            throw new InvalidArgumentException('A valid payer email address is required.', 422);
        }

        $amountMinor = self::toMinorUnits($body['amount'] ?? 0);
        if ($amountMinor < 10000) { // Minimum 100.00 major units
            throw new InvalidArgumentException('Online checkout amount must be at least 100.00.', 422);
        }

        $callbackUrl = self::validateCallbackUrl((string)($body['callback_url'] ?? ''), $expectedHost);
        $paystack = new PaystackPlugin($this->pdo, $vault);

        return $paystack->initializePayment([
            'email'         => $email,
            'amount'        => self::toMajorUnits($amountMinor),
            'amount_minor'  => $amountMinor,
            'student_id'    => $student['id'],
            'student_name'  => trim($student['first_name'] . ' ' . $student['last_name']),
            'admission_no'  => $student['admission_no'],
            'academic_year' => substr(trim((string)($body['academic_year'] ?? '2026/2027')), 0, 20),
            'term_label'    => substr(trim((string)($body['term_label'] ?? 'First Term')), 0, 40),
            'title'         => substr(trim((string)($body['title'] ?? 'School Fee Payment')), 0, 140),
            'callback_url'  => $callbackUrl,
        ]);
    }

    /**
     * Verify a Paystack transaction reference and credit the append-only ledger idempotently.
     */
    public function verifyPaystack(array $body, ?array $claims, PluginVaultService $vault): array {
        if ($claims !== null && !empty($claims['is_impersonating'])) {
            $controlMode = (string)($claims['control_mode'] ?? '');
            $isFullControl = $controlMode === 'full_control' || !empty($claims['is_support_override']);
            if (!$isFullControl) throw new RuntimeException('Support accounts have read-only access.', 403);
        }

        $reference = trim((string)($body['reference'] ?? ''));
        if ($reference === '' || !preg_match('/^[A-Za-z0-9_-]{4,100}$/', $reference)) {
            throw new InvalidArgumentException('Valid Paystack transaction reference is required.', 422);
        }

        $recordedBy = (string)($claims['sub'] ?? $body['recorded_by'] ?? 'paystack');
        $paystack = new PaystackPlugin($this->pdo, $vault);
        return $paystack->verifyAndCreditLedger($reference, $recordedBy);
    }

    /**
     * Initialize a Mono Direct Debit tuition installment mandate securely.
     */
    public function initializeMonoMandate(
        array $body,
        ?array $claims,
        PluginVaultService $vault,
        string $expectedHost = ''
    ): array {
        if ($claims !== null) {
            self::assertPermission($claims, 'bursary.any');
        }

        $studentId = trim((string)($body['student_id'] ?? ''));
        $student = $studentId !== '' ? $this->assertStudentExists($studentId) : null;

        $amountMinor = self::toMinorUnits($body['amount'] ?? 0);
        if ($amountMinor <= 0) {
            throw new InvalidArgumentException('Mono mandate amount must be greater than zero.', 422);
        }

        $installments = max(1, min(12, (int)($body['installments'] ?? 3)));
        $installmentMinor = (int)ceil($amountMinor / $installments);

        if (!empty($body['callback_url'])) {
            self::validateCallbackUrl((string)$body['callback_url'], $expectedHost);
        }

        $secrets = $vault->getDecryptedSecrets('mono_direct_debit');
        $public = $vault->getPublicSettings('mono_direct_debit');
        $monoSecret = trim((string)($secrets['mono_secret_key'] ?? ''));
        $monoPublic = trim((string)($public['mono_public_key'] ?? ''));

        if ($monoSecret === '' || $monoPublic === '') {
            throw new RuntimeException('Mono Direct Debit API keys are not configured in Integrations.', 400);
        }

        $mandateRef = 'MNO-' . strtoupper(bin2hex(random_bytes(6)));

        return [
            'status'             => 'mandate_ready',
            'mandate_ref'        => $mandateRef,
            'mono_public_key'    => $monoPublic,
            'student_id'         => $student['id'] ?? null,
            'amount'             => self::toMajorUnits($amountMinor),
            'amount_minor'       => $amountMinor,
            'installments'       => $installments,
            'installment_amount' => self::toMajorUnits($installmentMinor),
            'academic_year'      => substr(trim((string)($body['academic_year'] ?? '2026/2027')), 0, 20),
            'term_label'         => substr(trim((string)($body['term_label'] ?? 'First Term')), 0, 40),
        ];
    }

    /**
     * Verify a Mono Direct Debit mandate/payment status with Mono v2 API using TLS peer verification.
     */
    public function verifyMonoMandate(array $body, ?array $claims, PluginVaultService $vault): array {
        self::assertPermission($claims, 'bursary.any');

        $mandateId = trim((string)($body['mandate_id'] ?? $body['reference'] ?? ''));
        if ($mandateId === '' || !preg_match('/^[A-Za-z0-9_-]{4,100}$/', $mandateId)) {
            throw new InvalidArgumentException('Valid Mono mandate_id or reference is required.', 422);
        }

        $secrets = $vault->getDecryptedSecrets('mono_direct_debit');
        $monoSecret = trim((string)($secrets['mono_secret_key'] ?? ''));
        if ($monoSecret === '') {
            throw new RuntimeException('Mono Secret Key is missing from encrypted vault.', 400);
        }

        $ch = curl_init('https://api.withmono.com/v3/mms/mandates/' . rawurlencode($mandateId));
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT        => 20,
            CURLOPT_SSL_VERIFYPEER => true,
            CURLOPT_SSL_VERIFYHOST => 2,
            CURLOPT_HTTPHEADER     => [
                'Accept: application/json',
                "mono-sec-key: {$monoSecret}",
            ],
        ]);
        $raw = curl_exec($ch);
        $curlErr = curl_error($ch);
        $httpCode = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);

        if ($raw === false) {
            throw new RuntimeException('Unable to reach Mono API: ' . $curlErr, 502);
        }

        $decoded = json_decode((string)$raw, true);
        if ($httpCode >= 400 || !is_array($decoded)) {
            throw new RuntimeException((string)($decoded['message'] ?? 'Mono mandate verification failed.'), 400);
        }

        $data = is_array($decoded['data'] ?? null) ? $decoded['data'] : $decoded;
        return [
            'status'         => 'ok',
            'mandate_id'     => $mandateId,
            'mandate_status' => (string)($data['status'] ?? 'pending'),
            'approved'       => (bool)($data['approved'] ?? (($data['status'] ?? '') === 'approved')),
        ];
    }

    // =========================================================================
    // INTERNAL NORMALIZERS
    // =========================================================================

    private function normalizeFeeStructureRow(array $row): array {
        $row['amount'] = self::normalizeCurrency($row['amount'] ?? 0);
        $row['late_fee_amount'] = self::normalizeCurrency($row['late_fee_amount'] ?? 0);
        $row['discount_pct'] = round((float)($row['discount_pct'] ?? 0), 2, PHP_ROUND_HALF_UP);
        $row['is_mandatory'] = (int)($row['is_mandatory'] ?? 1);
        $row['updated_at'] = (int)($row['updated_at'] ?? 0);
        $row['is_deleted'] = (int)($row['is_deleted'] ?? 0);
        return $row;
    }

    private function normalizeLedgerRow(array $row): array {
        $row['amount'] = self::normalizeCurrency($row['amount'] ?? 0);
        $row['created_at_ms'] = (int)($row['created_at_ms'] ?? 0);
        $row['updated_at'] = (int)($row['updated_at'] ?? 0);
        return $row;
    }

    public static function uuidV4(): string {
        $bytes = random_bytes(16);
        $bytes[6] = chr((ord($bytes[6]) & 0x0f) | 0x40);
        $bytes[8] = chr((ord($bytes[8]) & 0x3f) | 0x80);
        return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($bytes), 4));
    }
}
