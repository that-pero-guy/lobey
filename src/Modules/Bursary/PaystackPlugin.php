<?php
declare(strict_types=1);

namespace Lobey\Modules\Bursary;

use Lobey\Database\Phase16SingleTenantBursaryMigrator;
use Lobey\Database\TenantDB;
use Lobey\Modules\Marketplace\PluginVaultService;
use PDO;
use RuntimeException;

/**
 * Lobey OS - Single-Tenant Paystack Gateway Plugin.
 *
 * Enforces:
 * - Zero `tenant_id` scoping in ledger SQL or gateway metadata.
 * - Strict integer minor-unit (kobo) conversion via BursaryController::toMinorUnits().
 * - TLS certificate and hostname verification on all Paystack HTTPS calls.
 * - Idempotent append-only ledger crediting via `INSERT IGNORE` + canonical lookup.
 */
class PaystackPlugin {
    private PDO $pdo;
    private PluginVaultService $vault;

    public function __construct(PDO|TenantDB $db, PluginVaultService $vault) {
        $this->pdo = $db instanceof TenantDB ? $db->getPdo() : $db;
        $this->vault = $vault;
        Phase16SingleTenantBursaryMigrator::ensure($this->pdo);
    }

    public function initializePayment(array $params): array {
        $secrets = $this->vault->getDecryptedSecrets('paystack_gateway');
        $public = $this->vault->getPublicSettings('paystack_gateway');
        $secretKey = trim((string)($secrets['secret_key'] ?? ''));

        if ($secretKey === '') {
            throw new RuntimeException('Paystack Secret Key is not configured in the Module Marketplace.');
        }

        $amountKobo = isset($params['amount_minor'])
            ? (int)$params['amount_minor']
            : BursaryController::toMinorUnits($params['amount'] ?? 0);

        if ($amountKobo <= 0) {
            throw new RuntimeException('Payment amount must be greater than zero.');
        }

        $email = filter_var(trim((string)($params['email'] ?? '')), FILTER_VALIDATE_EMAIL);
        if ($email === false) {
            throw new RuntimeException('Valid payer email address is required.');
        }

        $studentId = trim((string)($params['student_id'] ?? ''));
        if ($studentId === '') {
            throw new RuntimeException('Valid student_id is required.');
        }

        $callbackUrl = BursaryController::validateCallbackUrl((string)($params['callback_url'] ?? ''));
        $reference = 'LBY-' . strtoupper(bin2hex(random_bytes(6)));

        $payload = [
            'email'        => $email,
            'amount'       => $amountKobo,
            'reference'    => $reference,
            'callback_url' => $callbackUrl,
            'metadata'     => [
                'student_id'    => $studentId,
                'admission_no'  => (string)($params['admission_no'] ?? ''),
                'student_name'  => (string)($params['student_name'] ?? ''),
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
            CURLOPT_SSL_VERIFYPEER => true,
            CURLOPT_SSL_VERIFYHOST => 2,
            CURLOPT_POSTFIELDS     => json_encode($payload, JSON_UNESCAPED_SLASHES),
            CURLOPT_HTTPHEADER     => [
                "Authorization: Bearer {$secretKey}",
                'Content-Type: application/json',
            ],
        ]);
        $raw = curl_exec($ch);
        $curlErr = curl_error($ch);
        $httpCode = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);

        if ($raw === false) {
            throw new RuntimeException('Unable to reach Paystack API: ' . $curlErr);
        }

        $decoded = json_decode((string)$raw, true);
        if ($httpCode >= 400 || empty($decoded['status']) || empty($decoded['data']['authorization_url'])) {
            throw new RuntimeException((string)($decoded['message'] ?? 'Paystack initialization failed.'));
        }

        return [
            'authorization_url' => (string)$decoded['data']['authorization_url'],
            'reference'         => $reference,
            'amount'            => BursaryController::toMajorUnits($amountKobo),
        ];
    }

    public function verifyAndCreditLedger(string $reference, string $recordedBy): array {
        $cleanRef = trim($reference);
        if ($cleanRef === '' || !preg_match('/^[A-Za-z0-9_-]{4,100}$/', $cleanRef)) {
            throw new RuntimeException('Invalid transaction reference format.');
        }

        $secrets = $this->vault->getDecryptedSecrets('paystack_gateway');
        $secretKey = trim((string)($secrets['secret_key'] ?? ''));
        if ($secretKey === '') {
            throw new RuntimeException('Paystack Secret Key is missing.');
        }

        $ch = curl_init('https://api.paystack.co/transaction/verify/' . rawurlencode($cleanRef));
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT        => 25,
            CURLOPT_SSL_VERIFYPEER => true,
            CURLOPT_SSL_VERIFYHOST => 2,
            CURLOPT_HTTPHEADER     => [
                "Authorization: Bearer {$secretKey}",
            ],
        ]);
        $raw = curl_exec($ch);
        $curlErr = curl_error($ch);

        if ($raw === false) {
            throw new RuntimeException('Unable to verify with Paystack API: ' . $curlErr);
        }

        $decoded = json_decode((string)$raw, true);
        if (empty($decoded['status']) || ($decoded['data']['status'] ?? '') !== 'success') {
            throw new RuntimeException('Payment verification failed or transaction was not completed.');
        }

        $tx = $decoded['data'];
        $meta = is_array($tx['metadata'] ?? null) ? $tx['metadata'] : [];

        $amountMinor = (int)round((float)($tx['amount'] ?? 0), 0, PHP_ROUND_HALF_UP);
        if ($amountMinor <= 0) {
            throw new RuntimeException('Verified Paystack transaction has non-positive amount.');
        }
        $amountMajor = BursaryController::toMajorUnits($amountMinor);

        $nowMs = (int)round(microtime(true) * 1000);
        $receiptNo = 'PSK-' . strtoupper(substr((string)preg_replace('/[^A-Za-z0-9]/', '', $cleanRef), -8));
        $entryId = BursaryController::uuidV4();

        $academicYear = substr(trim((string)($meta['academic_year'] ?? '2026/2027')), 0, 20);
        $termLabel = substr(trim((string)($meta['term_label'] ?? 'First Term')), 0, 40);
        $title = substr(trim((string)($meta['title'] ?? 'Online Fee Payment')), 0, 140);
        $studentId = trim((string)($meta['student_id'] ?? ''));

        if ($studentId === '') {
            throw new RuntimeException('Student reference missing from transaction metadata.');
        }

        $stmt = $this->pdo->prepare("
            INSERT IGNORE INTO bursary_ledger_entries
                (id, student_id, entry_type, amount, academic_year, term_label, title,
                 receipt_no, payment_channel, external_reference, recorded_by, created_at_ms, updated_at)
            VALUES
                (:id, :sid, 'credit', :amt, :yr, :term, :title,
                 :rct, 'paystack', :ref, :rec, :now1, :now2)
        ");
        $stmt->execute([
            ':id'    => $entryId,
            ':sid'   => $studentId,
            ':amt'   => $amountMajor,
            ':yr'    => $academicYear,
            ':term'  => $termLabel,
            ':title' => $title,
            ':rct'   => $receiptNo,
            ':ref'   => $cleanRef,
            ':rec'   => $recordedBy !== '' ? substr($recordedBy, 0, 64) : 'paystack',
            ':now1'  => $nowMs,
            ':now2'  => $nowMs,
        ]);

        // Fetch canonical persisted entry (idempotent if callback URL is refreshed)
        $fetchStmt = $this->pdo->prepare("
            SELECT id, student_id, entry_type, amount, academic_year, term_label, title,
                   receipt_no, invoice_no, due_date, fee_category, payment_channel,
                   external_reference, recorded_by, created_at_ms, updated_at
            FROM bursary_ledger_entries
            WHERE receipt_no = :rct OR external_reference = :ref
            LIMIT 1
        ");
        $fetchStmt->execute([':rct' => $receiptNo, ':ref' => $cleanRef]);
        $entry = $fetchStmt->fetch(PDO::FETCH_ASSOC) ?: [
            'id'                 => $entryId,
            'student_id'         => $studentId,
            'entry_type'         => 'credit',
            'amount'             => $amountMajor,
            'academic_year'      => $academicYear,
            'term_label'         => $termLabel,
            'title'              => $title,
            'receipt_no'         => $receiptNo,
            'payment_channel'    => 'paystack',
            'external_reference' => $cleanRef,
            'recorded_by'        => $recordedBy !== '' ? $recordedBy : 'paystack',
            'created_at_ms'      => $nowMs,
            'updated_at'         => $nowMs,
        ];
        $entry['amount'] = BursaryController::normalizeCurrency($entry['amount'] ?? $amountMajor);

        return [
            'status'     => 'verified',
            'receipt_no' => $entry['receipt_no'] ?? $receiptNo,
            'amount'     => $entry['amount'],
            'reference'  => $cleanRef,
            'currency'   => strtoupper((string)($tx['currency'] ?? 'NGN')),
            'paid_at'    => $tx['paid_at'] ?? date('c'),
            'entry'      => $entry,
        ];
    }
}
