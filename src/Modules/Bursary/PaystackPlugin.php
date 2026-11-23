<?php
declare(strict_types=1);

namespace Lobey\Modules\Bursary;

use Lobey\Database\TenantDB;
use Lobey\Modules\Marketplace\PluginVaultService;
use RuntimeException;

class PaystackPlugin {
    private TenantDB $tenantDb;
    private PluginVaultService $vault;

    public function __construct(TenantDB $tenantDb, PluginVaultService $vault) {
        $this->tenantDb = $tenantDb;
        $this->vault = $vault;
    }

    public function initializePayment(array $params): array {
        $secrets = $this->vault->getDecryptedSecrets('paystack_gateway');
        $public = $this->vault->getPublicSettings('paystack_gateway');
        $secretKey = $secrets['secret_key'] ?? '';

        if ($secretKey === '') {
            throw new RuntimeException('Paystack Secret Key is not configured in the Module Marketplace.');
        }

        $amountMajor = (float)($params['amount'] ?? 0);
        if ($amountMajor <= 0) {
            throw new RuntimeException('Payment amount must be greater than zero.');
        }

        $amountKobo = (int)round($amountMajor * 100);
        $reference = 'LBY-' . strtoupper(bin2hex(random_bytes(6)));

        $payload = [
            'email'        => (string)$params['email'],
            'amount'       => $amountKobo,
            'reference'    => $reference,
            'callback_url' => (string)$params['callback_url'],
            'metadata'     => [
                'tenant_id'     => $this->tenantDb->getTenantId(),
                'student_id'    => (string)$params['student_id'],
                'academic_year' => (string)($params['academic_year'] ?? '2026/2027'),
                'term_label'    => (string)($params['term_label'] ?? 'First Term'),
                'title'         => (string)($params['title'] ?? 'School Fee Payment'),
            ],
        ];

        if (!empty($public['subaccount_code'])) {
            $payload['subaccount'] = trim((string)$public['subaccount_code']);
        }

        $ch = curl_init('https://api.paystack.co/transaction/initialize');
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_POST           => true,
            CURLOPT_TIMEOUT        => 25,
            CURLOPT_POSTFIELDS     => json_encode($payload),
            CURLOPT_HTTPHEADER     => [
                "Authorization: Bearer {$secretKey}",
                'Content-Type: application/json',
            ],
        ]);
        $raw = curl_exec($ch);
        $curlErr = curl_error($ch);
        $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
        // cURL handles auto-close upon destructor/scope exit in PHP 8.0+

        if ($raw === false) {
            throw new RuntimeException('Unable to reach Paystack API: ' . $curlErr);
        }

        $decoded = json_decode((string)$raw, true);
        if ($httpCode >= 400 || empty($decoded['status'])) {
            throw new RuntimeException($decoded['message'] ?? 'Paystack initialization failed.');
        }

        return [
            'authorization_url' => $decoded['data']['authorization_url'],
            'reference'         => $reference,
        ];
    }

    public function verifyAndCreditLedger(string $reference, string $recordedBy): array {
        $secrets = $this->vault->getDecryptedSecrets('paystack_gateway');
        $secretKey = $secrets['secret_key'] ?? '';
        if ($secretKey === '') {
            throw new RuntimeException('Paystack Secret Key is missing.');
        }

        $ch = curl_init('https://api.paystack.co/transaction/verify/' . rawurlencode($reference));
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT        => 25,
            CURLOPT_HTTPHEADER     => [
                "Authorization: Bearer {$secretKey}",
            ],
        ]);
        $raw = curl_exec($ch);
        $curlErr = curl_error($ch);
        // cURL handles auto-close upon destructor/scope exit in PHP 8.0+

        if ($raw === false) {
            throw new RuntimeException('Unable to verify with Paystack API: ' . $curlErr);
        }

        $decoded = json_decode((string)$raw, true);
        if (empty($decoded['status']) || ($decoded['data']['status'] ?? '') !== 'success') {
            throw new RuntimeException('Payment verification failed or transaction was not completed.');
        }

        $tx = $decoded['data'];
        $meta = $tx['metadata'] ?? [];
        $tid = $this->tenantDb->getTenantId();

        if (!empty($meta['tenant_id']) && $meta['tenant_id'] !== $tid) {
            throw new RuntimeException('Transaction tenant mismatch.');
        }

        $amountMajor = ((float)$tx['amount']) / 100;
        $nowMs = (int)round(microtime(true) * 1000);
        $receiptNo = 'PSK-' . strtoupper(substr(preg_replace('/[^A-Za-z0-9]/', '', $reference), -8));

        $pdo = $this->tenantDb->getPdo();
        $entryId = sprintf(
            '%04x%04x-%04x-%04x-%04x-%04x%04x%04x',
            random_int(0, 0xffff), random_int(0, 0xffff),
            random_int(0, 0xffff),
            random_int(0, 0x0fff) | 0x4000,
            random_int(0, 0x3fff) | 0x8000,
            random_int(0, 0xffff), random_int(0, 0xffff), random_int(0, 0xffff)
        );
        $academicYear = (string)($meta['academic_year'] ?? '2026/2027');
        $termLabel = (string)($meta['term_label'] ?? 'First Term');
        $title = (string)($meta['title'] ?? 'Online Fee Payment');
        $studentId = (string)($meta['student_id'] ?? '');

        if ($studentId === '') {
            throw new RuntimeException('Student reference missing from transaction metadata.');
        }

        $stmt = $pdo->prepare("
            INSERT IGNORE INTO bursary_ledger_entries
            (id, tenant_id, student_id, entry_type, amount, academic_year, term_label, title, receipt_no, payment_channel, external_reference, recorded_by, created_at_ms, updated_at)
            VALUES (:id, :tid, :sid, 'credit', :amt, :yr, :term, :title, :rct, 'paystack', :ref, :rec, :now1, :now2)
        ");
        $stmt->execute([
            ':id'    => $entryId,
            ':tid'   => $tid,
            ':sid'   => $studentId,
            ':amt'   => $amountMajor,
            ':yr'    => $academicYear,
            ':term'  => $termLabel,
            ':title' => $title,
            ':rct'   => $receiptNo,
            ':ref'   => $reference,
            ':rec'   => $recordedBy !== '' ? $recordedBy : 'paystack',
            ':now1'  => $nowMs,
            ':now2'  => $nowMs,
        ]);

        // Fetch canonical persisted entry (idempotent if callback URL is refreshed)
        $fetchStmt = $pdo->prepare("
            SELECT * FROM bursary_ledger_entries
            WHERE tenant_id = :tid AND (receipt_no = :rct OR external_reference = :ref)
            LIMIT 1
        ");
        $fetchStmt->execute([':tid' => $tid, ':rct' => $receiptNo, ':ref' => $reference]);
        $entry = $fetchStmt->fetch() ?: [
            'id'                 => $entryId,
            'tenant_id'          => $tid,
            'student_id'         => $studentId,
            'entry_type'         => 'credit',
            'amount'             => $amountMajor,
            'academic_year'      => $academicYear,
            'term_label'         => $termLabel,
            'title'              => $title,
            'receipt_no'         => $receiptNo,
            'payment_channel'    => 'paystack',
            'external_reference' => $reference,
            'recorded_by'        => $recordedBy,
            'created_at_ms'      => $nowMs,
            'updated_at'         => $nowMs,
        ];

        return [
            'status'     => 'verified',
            'receipt_no' => $entry['receipt_no'] ?? $receiptNo,
            'amount'     => (float)$entry['amount'],
            'reference'  => $reference,
            'currency'   => strtoupper((string)($tx['currency'] ?? 'NGN')),
            'paid_at'    => $tx['paid_at'] ?? date('c'),
            'entry'      => $entry,
        ];
    }
}
