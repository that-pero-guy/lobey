<?php
declare(strict_types=1);

namespace Lobey\Modules\Bursary;

use Lobey\Database\Phase7Migrator;
use Lobey\Database\TenantDB;
use Lobey\Modules\Marketplace\PluginVaultService;
use PDO;
use PDOException;
use RuntimeException;

/**
 * Verifies signed Paystack (HMAC-SHA512) and Mono webhooks and credits student
 * bursary ledgers idempotently even if the parent closes their browser mid-checkout.
 */
class WebhookHandler {
    private PDO $pdo;
    private string $masterKey;

    public function __construct(PDO $pdo, string $masterKey) {
        $this->pdo = $pdo;
        $this->masterKey = $masterKey;
    }

    public function handlePaystack(string $rawBody, string $signatureHeader, ?string $resolvedTenantId = null): array {
        $payload = json_decode($rawBody, true);
        if (!is_array($payload)) {
            throw new RuntimeException('Invalid JSON webhook payload.', 400);
        }

        $event = (string)($payload['event'] ?? 'unknown');
        $data = is_array($payload['data'] ?? null) ? $payload['data'] : [];
        $meta = is_array($data['metadata'] ?? null) ? $data['metadata'] : [];
        $reference = (string)($data['reference'] ?? '');
        $tenantId = $resolvedTenantId ?: (string)($meta['tenant_id'] ?? '');

        // 1. Check for Central Company Paystack Token Purchases (Platform direct settlement)
        $companySecret = CompanyPaystackService::getSecretKey();
        $isCompanySig = ($companySecret !== '' && $signatureHeader !== '')
            && hash_equals(hash_hmac('sha512', $rawBody, $companySecret), $signatureHeader);

        $isTokenPurchase = !empty($meta['token_purchase'])
            || ($meta['type'] ?? '') === 'token_purchase'
            || str_starts_with($reference, 'LBY-TOK-');

        if ($isCompanySig || ($isTokenPurchase && CompanyPaystackService::isTestMode())) {
            $this->auditEvent($tenantId ?: null, 'company_paystack', $event, $reference, true, $rawBody);
            $companyPaystack = new CompanyPaystackService($this->pdo);
            return $companyPaystack->fulfillWebhook($payload);
        }

        if ($tenantId === '') {
            throw new RuntimeException('Unable to resolve tenant for Paystack webhook.', 400);
        }

        $tenantDb = new TenantDB($this->pdo, $tenantId);
        $vault = new PluginVaultService($tenantDb, $this->masterKey);
        $secrets = $vault->getDecryptedSecrets('paystack_gateway');
        $secretKey = (string)($secrets['secret_key'] ?? '');

        if ($secretKey === '') {
            $this->auditEvent($tenantId, 'paystack', $event, $reference, false, $rawBody);
            throw new RuntimeException('Paystack secret key not configured for tenant.', 400);
        }

        $expected = hash_hmac('sha512', $rawBody, $secretKey);
        $isValid = $signatureHeader !== '' && hash_equals($expected, $signatureHeader);
        $this->auditEvent($tenantId, 'paystack', $event, $reference, $isValid, $rawBody);

        if (!$isValid) {
            throw new RuntimeException('Invalid X-Paystack-Signature.', 401);
        }

        if ($event !== 'charge.success' || ($data['status'] ?? '') !== 'success') {
            return ['status' => 'ignored', 'event' => $event];
        }

        $studentId = (string)($meta['student_id'] ?? '');
        if ($studentId === '' || $reference === '') {
            return ['status' => 'acknowledged_no_student', 'reference' => $reference];
        }

        $amountMajor = ((float)($data['amount'] ?? 0)) / 100.0;
        $receiptNo = 'PSK-' . strtoupper(substr(preg_replace('/[^A-Za-z0-9]/', '', $reference), -8));
        $nowMs = (int)round(microtime(true) * 1000);

        $this->creditLedgerIdempotent(
            $tenantId,
            $studentId,
            $amountMajor,
            (string)($meta['academic_year'] ?? '2026/2027'),
            (string)($meta['term_label'] ?? 'First Term'),
            (string)($meta['title'] ?? 'Online Fee Payment (Webhook)'),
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

    public function handleMono(string $rawBody, string $secretHeader, ?string $resolvedTenantId = null): array {
        $payload = json_decode($rawBody, true);
        if (!is_array($payload)) {
            throw new RuntimeException('Invalid JSON webhook payload.', 400);
        }

        $event = (string)($payload['event'] ?? 'unknown');
        $data = is_array($payload['data'] ?? null) ? $payload['data'] : [];
        $meta = is_array($data['meta'] ?? ($data['metadata'] ?? null)) ? ($data['meta'] ?? $data['metadata']) : [];
        $reference = (string)($data['reference'] ?? ($data['id'] ?? ''));
        $tenantId = $resolvedTenantId ?: (string)($meta['tenant_id'] ?? '');

        if ($tenantId === '') {
            throw new RuntimeException('Unable to resolve tenant for Mono webhook.', 400);
        }

        $tenantDb = new TenantDB($this->pdo, $tenantId);
        $vault = new PluginVaultService($tenantDb, $this->masterKey);
        $secrets = $vault->getDecryptedSecrets('mono_direct_debit');
        $webhookSecret = (string)($secrets['mono_webhook_secret'] ?? ($secrets['mono_secret_key'] ?? ''));

        if ($webhookSecret === '') {
            $this->auditEvent($tenantId, 'mono', $event, $reference, false, $rawBody);
            throw new RuntimeException('Mono webhook secret not configured for tenant.', 400);
        }

        $isValid = $secretHeader !== '' && hash_equals($webhookSecret, $secretHeader);
        $this->auditEvent($tenantId, 'mono', $event, $reference, $isValid, $rawBody);

        if (!$isValid) {
            throw new RuntimeException('Invalid mono-webhook-secret header.', 401);
        }

        if (!in_array($event, ['mono.events.direct_debit.payment_successful', 'direct_debit.payment_successful', 'payment.successful'], true)) {
            return ['status' => 'ignored', 'event' => $event];
        }

        $studentId = (string)($meta['student_id'] ?? '');
        if ($studentId === '' || $reference === '') {
            return ['status' => 'acknowledged_no_student', 'reference' => $reference];
        }

        $rawAmount = (float)($data['amount'] ?? 0);
        $amountMajor = $rawAmount > 0 ? ($rawAmount / 100.0) : 0.0;
        $receiptNo = 'MNO-' . strtoupper(substr(preg_replace('/[^A-Za-z0-9]/', '', $reference), -8));
        $nowMs = (int)round(microtime(true) * 1000);

        $this->creditLedgerIdempotent(
            $tenantId,
            $studentId,
            $amountMajor,
            (string)($meta['academic_year'] ?? '2026/2027'),
            (string)($meta['term_label'] ?? 'First Term'),
            (string)($meta['title'] ?? 'Mono Direct Debit Installment'),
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

    private function creditLedgerIdempotent(
        string $tenantId,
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
        $exists = $this->pdo->prepare("
            SELECT 1 FROM bursary_ledger_entries
            WHERE tenant_id = :tid AND (external_reference = :ref OR receipt_no = :rct)
            LIMIT 1
        ");
        $exists->execute([':tid' => $tenantId, ':ref' => $externalRef, ':rct' => $receiptNo]);
        if ($exists->fetchColumn()) {
            return;
        }

        $entryId = sprintf(
            '%04x%04x-%04x-%04x-%04x-%04x%04x%04x',
            random_int(0, 0xffff), random_int(0, 0xffff),
            random_int(0, 0xffff),
            random_int(0, 0x0fff) | 0x4000,
            random_int(0, 0x3fff) | 0x8000,
            random_int(0, 0xffff), random_int(0, 0xffff), random_int(0, 0xffff)
        );

        $ins = $this->pdo->prepare("
            INSERT IGNORE INTO bursary_ledger_entries
            (id, tenant_id, student_id, entry_type, amount, academic_year, term_label, title, receipt_no, payment_channel, external_reference, recorded_by, created_at_ms, updated_at)
            VALUES (:id, :tid, :sid, 'credit', :amt, :yr, :term, :title, :rct, :chan, :ref, :rec, :now1, :now2)
        ");
        $ins->execute([
            ':id'    => $entryId,
            ':tid'   => $tenantId,
            ':sid'   => $studentId,
            ':amt'   => $amount,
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
    }

    private function auditEvent(?string $tenantId, string $provider, string $eventType, string $reference, bool $valid, string $rawPayload): void {
        $id = sprintf(
            '%04x%04x-%04x-%04x-%04x-%04x%04x%04x',
            random_int(0, 0xffff), random_int(0, 0xffff),
            random_int(0, 0xffff),
            random_int(0, 0x0fff) | 0x4000,
            random_int(0, 0x3fff) | 0x8000,
            random_int(0, 0xffff), random_int(0, 0xffff), random_int(0, 0xffff)
        );
        $sql = "
            INSERT INTO payment_webhook_events (id, tenant_id, provider, event_type, reference, signature_valid, payload_json)
            VALUES (:id, :tid, :prov, :ev, :ref, :sig, :payload)
        ";
        $params = [
            ':id'      => $id,
            ':tid'     => $tenantId ?: null,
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
