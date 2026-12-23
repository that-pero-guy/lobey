<?php
declare(strict_types=1);

namespace Lobey\Modules\Bursary;

use Lobey\Database\Phase7Migrator;
use Lobey\Database\Phase16SingleTenantBursaryMigrator;
use Lobey\Database\TenantDB;
use Lobey\Modules\Marketplace\PluginVaultService;
use PDO;
use PDOException;
use RuntimeException;

/**
 * Verifies signed Paystack (HMAC-SHA512) and Mono webhooks and credits student
 * bursary ledgers idempotently in single-tenant school deployments (zero `tenant_id`
 * ledger scoping) with strict integer minor-unit precision.
 */
class WebhookHandler {
    private PDO $pdo;
    private string $masterKey;

    public function __construct(PDO $pdo, string $masterKey) {
        $this->pdo = $pdo;
        $this->masterKey = $masterKey;
        Phase16SingleTenantBursaryMigrator::ensure($this->pdo);
    }

    public function handlePaystack(string $rawBody, string $signatureHeader, ?string $resolvedContextId = null): array {
        $payload = json_decode($rawBody, true);
        if (!is_array($payload)) {
            throw new RuntimeException('Invalid JSON webhook payload.', 400);
        }

        $event = (string)($payload['event'] ?? 'unknown');
        $data = is_array($payload['data'] ?? null) ? $payload['data'] : [];
        $meta = is_array($data['metadata'] ?? null) ? $data['metadata'] : [];
        $reference = trim((string)($data['reference'] ?? ''));

        // 1. Check for Central Company Paystack Token Purchases (Platform direct settlement)
        $companySecret = CompanyPaystackService::getSecretKey();
        $isCompanySig = ($companySecret !== '' && $signatureHeader !== '')
            && hash_equals(hash_hmac('sha512', $rawBody, $companySecret), $signatureHeader);

        $isTokenPurchase = !empty($meta['token_purchase'])
            || ($meta['type'] ?? '') === 'token_purchase'
            || str_starts_with($reference, 'LBY-TOK-');

        if ($isCompanySig) {
            $this->auditEvent('company_paystack', $event, $reference, true, $rawBody, $resolvedContextId);
            $companyPaystack = new CompanyPaystackService($this->pdo);
            return $companyPaystack->fulfillWebhook($payload);
        }

        if ($isTokenPurchase) {
            $this->auditEvent('company_paystack', $event, $reference, false, $rawBody, $resolvedContextId);
            if ($companySecret === '') {
                throw new RuntimeException('Company Paystack secret key is not configured.', 400);
            }
            throw new RuntimeException('Invalid X-Paystack-Signature.', 401);
        }

        $vaultContextId = $this->resolveSchoolVaultContextId($resolvedContextId);
        $vault = new PluginVaultService(new TenantDB($this->pdo, $vaultContextId), $this->masterKey);
        $secrets = $vault->getDecryptedSecrets('paystack_gateway');
        $secretKey = trim((string)($secrets['webhook_secret'] ?? ($secrets['secret_key'] ?? '')));

        if ($secretKey === '') {
            $this->auditEvent('paystack', $event, $reference, false, $rawBody, $vaultContextId);
            throw new RuntimeException('Paystack secret key is not configured for this school.', 400);
        }

        $expected = hash_hmac('sha512', $rawBody, $secretKey);
        $isValid = $signatureHeader !== '' && hash_equals($expected, $signatureHeader);
        $this->auditEvent('paystack', $event, $reference, $isValid, $rawBody, $vaultContextId);

        if (!$isValid) {
            throw new RuntimeException('Invalid X-Paystack-Signature.', 401);
        }

        if ($event !== 'charge.success' || ($data['status'] ?? '') !== 'success') {
            return ['status' => 'ignored', 'event' => $event];
        }

        $studentId = trim((string)($meta['student_id'] ?? ''));
        if ($studentId === '' || $reference === '') {
            return ['status' => 'acknowledged_no_student', 'reference' => $reference];
        }

        $amountMinor = (int)round((float)($data['amount'] ?? 0), 0, PHP_ROUND_HALF_UP);
        if ($amountMinor <= 0) {
            return ['status' => 'ignored_zero_amount', 'reference' => $reference];
        }
        $amountMajor = BursaryController::toMajorUnits($amountMinor);
        $receiptNo = 'PSK-' . strtoupper(substr((string)preg_replace('/[^A-Za-z0-9]/', '', $reference), -8));
        $nowMs = (int)round(microtime(true) * 1000);

        $this->creditLedgerIdempotent(
            $studentId,
            $amountMajor,
            substr(trim((string)($meta['academic_year'] ?? '2026/2027')), 0, 20),
            substr(trim((string)($meta['term_label'] ?? 'First Term')), 0, 40),
            substr(trim((string)($meta['title'] ?? 'Online Fee Payment (Webhook)')), 0, 140),
            $receiptNo,
            'paystack',
            $reference,
            $nowMs
        );

        return [
            'status'     => 'credited',
            'provider'   => 'paystack',
            'reference'  => $reference,
            'receipt_no' => $receiptNo,
            'amount'     => $amountMajor,
        ];
    }

    public function handleMono(string $rawBody, string $secretHeader, ?string $resolvedContextId = null): array {
        $payload = json_decode($rawBody, true);
        if (!is_array($payload)) {
            throw new RuntimeException('Invalid JSON webhook payload.', 400);
        }

        $event = (string)($payload['event'] ?? 'unknown');
        $data = is_array($payload['data'] ?? null) ? $payload['data'] : [];
        $meta = is_array($data['meta'] ?? ($data['metadata'] ?? null)) ? ($data['meta'] ?? $data['metadata']) : [];
        $reference = trim((string)($data['reference'] ?? ($data['id'] ?? '')));

        $vaultContextId = $this->resolveSchoolVaultContextId($resolvedContextId);
        $vault = new PluginVaultService(new TenantDB($this->pdo, $vaultContextId), $this->masterKey);
        $secrets = $vault->getDecryptedSecrets('mono_direct_debit');
        $webhookSecret = trim((string)($secrets['mono_webhook_secret'] ?? ($secrets['mono_secret_key'] ?? '')));

        if ($webhookSecret === '') {
            $this->auditEvent('mono', $event, $reference, false, $rawBody, $vaultContextId);
            throw new RuntimeException('Mono webhook secret is not configured for this school.', 400);
        }

        // Accept either exact secret match or HMAC-SHA512 signature for Mono v2/v3 compatibility
        $hmacExpected = hash_hmac('sha512', $rawBody, $webhookSecret);
        $isValid = $secretHeader !== ''
            && (hash_equals($webhookSecret, $secretHeader) || hash_equals($hmacExpected, $secretHeader));
        $this->auditEvent('mono', $event, $reference, $isValid, $rawBody, $vaultContextId);

        if (!$isValid) {
            throw new RuntimeException('Invalid mono-webhook-secret header.', 401);
        }

        if (!in_array($event, ['mono.events.direct_debit.payment_successful', 'direct_debit.payment_successful', 'payment.successful'], true)) {
            return ['status' => 'ignored', 'event' => $event];
        }

        $studentId = trim((string)($meta['student_id'] ?? ''));
        if ($studentId === '' || $reference === '') {
            return ['status' => 'acknowledged_no_student', 'reference' => $reference];
        }

        $amountMinor = (int)round((float)($data['amount'] ?? 0), 0, PHP_ROUND_HALF_UP);
        if ($amountMinor <= 0) {
            return ['status' => 'ignored_zero_amount', 'reference' => $reference];
        }
        $amountMajor = BursaryController::toMajorUnits($amountMinor);
        $receiptNo = 'MNO-' . strtoupper(substr((string)preg_replace('/[^A-Za-z0-9]/', '', $reference), -8));
        $nowMs = (int)round(microtime(true) * 1000);

        $this->creditLedgerIdempotent(
            $studentId,
            $amountMajor,
            substr(trim((string)($meta['academic_year'] ?? '2026/2027')), 0, 20),
            substr(trim((string)($meta['term_label'] ?? 'First Term')), 0, 40),
            substr(trim((string)($meta['title'] ?? 'Mono Direct Debit Installment')), 0, 140),
            $receiptNo,
            'mono_direct_debit',
            $reference,
            $nowMs
        );

        return [
            'status'     => 'credited',
            'provider'   => 'mono',
            'reference'  => $reference,
            'receipt_no' => $receiptNo,
            'amount'     => $amountMajor,
        ];
    }

    /**
     * Resolve the single-school configuration record ID without requiring `tenant_id` in webhook payloads.
     */
    private function resolveSchoolVaultContextId(?string $explicitId): string {
        if ($explicitId !== null && trim($explicitId) !== '') {
            return trim($explicitId);
        }
        try {
            $id = $this->pdo->query("SELECT id FROM tenants ORDER BY created_at ASC LIMIT 1")->fetchColumn();
            if (is_string($id) && $id !== '') {
                return $id;
            }
        } catch (\Throwable) {}

        return 'single-school';
    }

    /**
     * Credit single-tenant `bursary_ledger_entries` idempotently (zero `tenant_id` scoping).
     */
    private function creditLedgerIdempotent(
        string $studentId,
        float $amount,
        string $academicYear,
        string $termLabel,
        string $title,
        string $receiptNo,
        string $channel,
        string $externalRef,
        int $nowMs
    ): void {
        $startedTx = !$this->pdo->inTransaction();
        if ($startedTx) {
            $this->pdo->beginTransaction();
        }
        try {
            $exists = $this->pdo->prepare("
                SELECT 1 FROM bursary_ledger_entries
                WHERE external_reference = :ref
                LIMIT 1
                FOR UPDATE
            ");
            $exists->execute([':ref' => $externalRef]);
            if ($exists->fetchColumn()) {
                if ($startedTx) {
                    $this->pdo->commit();
                }
                return;
            }

            $entryId = BursaryController::uuidV4();
            $normalizedAmount = BursaryController::normalizeCurrency($amount);

            $ins = $this->pdo->prepare("
                INSERT IGNORE INTO bursary_ledger_entries
                    (id, student_id, entry_type, amount, academic_year, term_label, title,
                     receipt_no, payment_channel, external_reference, recorded_by, created_at_ms, updated_at)
                VALUES
                    (:id, :sid, 'credit', :amt, :yr, :term, :title,
                     :rct, :chan, :ref, :rec, :now1, :now2)
            ");
            $ins->execute([
                ':id'    => $entryId,
                ':sid'   => $studentId,
                ':amt'   => $normalizedAmount,
                ':yr'    => $academicYear,
                ':term'  => $termLabel,
                ':title' => $title,
                ':rct'   => $receiptNo,
                ':chan'  => $channel,
                ':ref'   => $externalRef,
                ':rec'   => $channel . '_webhook',
                ':now1'  => $nowMs,
                ':now2'  => $nowMs,
            ]);

            if ($startedTx) {
                $this->pdo->commit();
            }
        } catch (\Throwable $e) {
            if ($startedTx && $this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }

        // INSERT IGNORE + UNIQUE(receipt_no) makes concurrent duplicate deliveries safe. If nothing was
        // inserted but no entry carries this external reference, the 8-char receipt suffix collided with a
        // different transaction: retry once with a reference-hash derived receipt so the payment is not lost.
        if ($ins->rowCount() === 0) {
            $byRef = $this->pdo->prepare("SELECT 1 FROM bursary_ledger_entries WHERE external_reference = :ref LIMIT 1");
            $byRef->execute([':ref' => $externalRef]);
            if (!$byRef->fetchColumn()) {
                $prefix = strstr($receiptNo, '-', true) ?: 'WHK';
                $ins->execute([
                    ':id'    => BursaryController::uuidV4(),
                    ':sid'   => $studentId,
                    ':amt'   => $normalizedAmount,
                    ':yr'    => $academicYear,
                    ':term'  => $termLabel,
                    ':title' => $title,
                    ':rct'   => $prefix . '-' . strtoupper(substr(hash('sha256', $externalRef), 0, 16)),
                    ':chan'  => $channel,
                    ':ref'   => $externalRef,
                    ':rec'   => $channel . '_webhook',
                    ':now1'  => $nowMs,
                    ':now2'  => $nowMs,
                ]);
            }
        }
    }

    private function auditEvent(string $provider, string $eventType, string $reference, bool $valid, string $rawPayload, ?string $contextId = null): void {
        $id = BursaryController::uuidV4();
        $sql = "
            INSERT INTO payment_webhook_events (id, tenant_id, provider, event_type, reference, signature_valid, payload_json)
            VALUES (:id, :tid, :prov, :ev, :ref, :sig, :payload)
        ";
        $params = [
            ':id'      => $id,
            ':tid'     => $contextId ?: null,
            ':prov'    => $provider,
            ':ev'      => substr($eventType, 0, 80),
            ':ref'     => $reference !== '' ? substr($reference, 0, 120) : null,
            ':sig'     => $valid ? 1 : 0,
            ':payload' => $rawPayload,
        ];
        try {
            $this->pdo->prepare($sql)->execute($params);
        } catch (PDOException $e) {
            if ((string)$e->getCode() === '42S02' && Phase7Migrator::ensure($this->pdo)) {
                $this->pdo->prepare($sql)->execute($params);
            }
        }
    }
}
