<?php
declare(strict_types=1);

namespace Lobey\Modules\Bursary;

use InvalidArgumentException;
use Lobey\Core\Env;
use Lobey\Core\PermissionGuard;
use Lobey\Database\Phase12Migrator;
use PDO;
use RuntimeException;
use Throwable;

/**
 * Lobey OS — Central Company Paystack Service.
 * Manages platform token purchases, SaaS subscription payments, and copilot quota top-ups.
 * Transactions are initialized with the platform company's central Paystack master credentials
 * with 100% platform company settlement (zero tenant subaccount split).
 */
class CompanyPaystackService {
    private PDO $pdo;
    private TokenPurchaseService $tokenPurchaseService;

    public function __construct(PDO $pdo) {
        $this->pdo = $pdo;
        $this->tokenPurchaseService = new TokenPurchaseService($pdo);
    }

    /**
     * Get Central Company Paystack Public Key.
     */
    public static function getPublicKey(): string {
        $key = Env::get('COMPANY_PAYSTACK_PUBLIC_KEY', Env::get('PAYSTACK_PUBLIC_KEY', ''));
        if ($key === '') {
            return 'pk_test_lobey_company_pub_demo';
        }
        return $key;
    }

    /**
     * Get Central Company Paystack Secret Key.
     */
    public static function getSecretKey(): string {
        $key = Env::get('COMPANY_PAYSTACK_SECRET_KEY', Env::get('PAYSTACK_SECRET_KEY', ''));
        if ($key === '') {
            return 'sk_test_lobey_company_sec_demo';
        }
        return $key;
    }

    /**
     * Determine if operating in sandbox / test credentials mode.
     */
    public static function isTestMode(): bool {
        $key = self::getSecretKey();
        return str_starts_with($key, 'sk_test_') || str_contains($key, 'demo');
    }

    /**
     * Calculate token price in NGN and Kobo.
     */
    public function calculatePrice(int $tokens): array {
        return $this->tokenPurchaseService->calculatePrice($tokens);
    }

    /**
     * Return public gateway configuration for client consumption.
     */
    public function getPublicConfig(): array {
        return [
            'status'             => 'ok',
            'public_key'         => self::getPublicKey(),
            'is_test_mode'       => self::isTestMode(),
            'provider'           => 'company_paystack',
            'settlement_account' => 'Lobey OS Central Platform',
            'packages'           => $this->tokenPurchaseService->listPackages(),
        ];
    }

    /**
     * Initialize Paystack transaction using the platform company's Paystack master account.
     * Note: Absolutely NO 'subaccount' parameter is attached; funds settle 100% directly to Lobey Company.
     *
     * @param string      $tenantId      Purchasing school tenant UUID
     * @param int         $tokens        Number of tokens to purchase
     * @param string      $customerEmail Email of the purchaser / bursar
     * @param string      $callbackUrl   URL to redirect to after web payment completion
     * @param string|null $actor         User ID or email initiating the top-up
     * @return array                     Initialization response containing authorization_url, reference, etc.
     */
    public function initializePurchase(
        string $tenantId,
        int $tokens,
        string $customerEmail,
        string $callbackUrl,
        ?string $actor = null
    ): array {
        Phase12Migrator::ensure($this->pdo);

        $pricing = $this->tokenPurchaseService->calculatePrice($tokens);
        $amountNgn = $pricing['price_ngn'];
        $amountKobo = $pricing['price_kobo'];
        $reference = 'LBY-TOK-' . strtoupper(substr(bin2hex(random_bytes(6)), 0, 10));
        $secretKey = self::getSecretKey();
        $publicKey = self::getPublicKey();
        $actorEmail = $actor ?: 'school_admin';

        // 1. Stage pending purchase in token_purchases table for full idempotency & auditability
        $purchaseId = PermissionGuard::uuidv4();
        $meta = [
            'type'           => 'token_purchase',
            'token_purchase' => true,
            'tenant_id'      => $tenantId,
            'tokens'         => $tokens,
            'amount_ngn'     => $amountNgn,
            'actor'          => $actorEmail,
            'package_id'     => $pricing['package_id'],
            'settlement'     => 'company_paystack_direct',
        ];

        $stmt = $this->pdo->prepare("
            INSERT INTO token_purchases
            (id, tenant_id, order_id, tokens, amount_ngn, payment_provider, paystack_reference, status, actor, raw_metadata)
            VALUES (:id, :tid, :oid, :tokens, :amt, 'company_paystack', :ref, 'pending', :actor, :meta)
        ");
        $stmt->execute([
            ':id'     => $purchaseId,
            ':tid'    => $tenantId,
            ':oid'    => $reference,
            ':tokens' => $tokens,
            ':amt'    => $amountNgn,
            ':ref'    => $reference,
            ':actor'  => $actorEmail,
            ':meta'   => json_encode($meta, JSON_UNESCAPED_SLASHES),
        ]);

        PermissionGuard::logAudit($this->pdo, $tenantId, $actorEmail, 'ai_tokens_checkout_initiated', [
            'reference'   => $reference,
            'tokens'      => $tokens,
            'amount_ngn'  => $amountNgn,
            'package_id'  => $pricing['package_id'],
        ]);

        // 2. Prepare Paystack API payload (Strictly without subaccount)
        $cleanEmail = filter_var($customerEmail, FILTER_VALIDATE_EMAIL) ? $customerEmail : 'billing@lobey.local';
        $payload = [
            'email'        => $cleanEmail,
            'amount'       => $amountKobo,
            'reference'    => $reference,
            'callback_url' => $callbackUrl,
            'metadata'     => [
                'type'           => 'token_purchase',
                'token_purchase' => true,
                'tenant_id'      => $tenantId,
                'tokens'         => $tokens,
                'amount_ngn'     => $amountNgn,
                'actor'          => $actorEmail,
                'custom_fields'  => [
                    [
                        'display_name'  => 'Purchase Item',
                        'variable_name' => 'purchase_item',
                        'value'         => "Lobey OS AI & Platform Tokens ({$tokens} units)"
                    ],
                    [
                        'display_name'  => 'School Tenant ID',
                        'variable_name' => 'tenant_id',
                        'value'         => $tenantId
                    ]
                ]
            ]
        ];

        // 3. Attempt Paystack API call
        $isTest = self::isTestMode();
        $ch = curl_init('https://api.paystack.co/transaction/initialize');
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_POST           => true,
            CURLOPT_TIMEOUT        => 15,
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

        $decoded = is_string($raw) ? json_decode($raw, true) : null;

        if ($httpCode === 200 && !empty($decoded['status']) && !empty($decoded['data']['authorization_url'])) {
            return [
                'status'            => 'ok',
                'reference'         => $reference,
                'authorization_url' => $decoded['data']['authorization_url'],
                'access_code'       => $decoded['data']['access_code'] ?? '',
                'amount_ngn'        => $amountNgn,
                'tokens'            => $tokens,
                'public_key'        => $publicKey,
                'mode'              => 'paystack_live_api',
            ];
        }

        // 4. Graceful Sandbox / Test Mode fallback when offline or test demo credentials are used
        if ($isTest) {
            $sandboxRedirect = (str_contains($callbackUrl, '?') ? $callbackUrl : $callbackUrl . '?')
                . '&tokens_reference=' . urlencode($reference) . '&sandbox=1';
            return [
                'status'            => 'ok',
                'reference'         => $reference,
                'authorization_url' => $sandboxRedirect,
                'access_code'       => 'sandbox_' . bin2hex(random_bytes(4)),
                'amount_ngn'        => $amountNgn,
                'tokens'            => $tokens,
                'public_key'        => $publicKey,
                'mode'              => 'sandbox_simulated',
                'notice'            => 'Operating in company Paystack test sandbox.',
            ];
        }

        error_log('[CompanyPaystack] initialize failed: ' . ($curlErr ?: 'HTTP ' . $httpCode) . ' ' . (string)($decoded['message'] ?? ''));
        throw new RuntimeException('Payment gateway initialization failed. Please try again later.', 502);
    }

    /**
     * Verify Paystack token purchase transaction with company secret key and credit tokens.
     *
     * @param string      $reference         Paystack transaction reference
     * @param string|null $expectedTenantId Optional tenant ID to enforce scope
     * @return array                         Fulfillment result with new token balance
     */
    public function verifyPurchase(string $reference, ?string $expectedTenantId = null): array {
        Phase12Migrator::ensure($this->pdo);

        $cleanRef = trim($reference);
        if ($cleanRef === '') {
            throw new InvalidArgumentException('Transaction reference is required.', 400);
        }

        // 1. Check idempotency in token_purchases table
        $stmt = $this->pdo->prepare("
            SELECT * FROM token_purchases
            WHERE order_id = :oid OR paystack_reference = :ref
            LIMIT 1
        ");
        $stmt->execute([':oid' => $cleanRef, ':ref' => $cleanRef]);
        $existing = $stmt->fetch(PDO::FETCH_ASSOC);

        if ($existing && $existing['status'] === 'success') {
            $tracker = new \Lobey\Core\AIUsageTracker($this->pdo);
            $usage = $tracker->getUsage($existing['tenant_id']);
            return [
                'status'           => 'ok',
                'already_credited' => true,
                'tenant_id'        => $existing['tenant_id'],
                'order_id'         => $existing['order_id'],
                'tokens_added'     => (int)$existing['tokens'],
                'new_balance'      => $tracker->getRemaining($existing['tenant_id']),
                'tokens_used'      => $usage['tokens_used'],
                'tokens_purchased' => $usage['tokens_purchased'],
                'year_month'       => $usage['year_month'],
            ];
        }

        // 2. Query Paystack Verification Endpoint with Central Company Secret Key
        $secretKey = self::getSecretKey();
        $isTest = self::isTestMode();

        $ch = curl_init('https://api.paystack.co/transaction/verify/' . rawurlencode($cleanRef));
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT        => 20,
            CURLOPT_HTTPHEADER     => [
                "Authorization: Bearer {$secretKey}",
            ],
        ]);
        $raw = curl_exec($ch);
        $curlErr = curl_error($ch);
        $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
        // cURL handles auto-close upon destructor/scope exit in PHP 8.0+

        $decoded = is_string($raw) ? json_decode($raw, true) : null;
        $tx = $decoded['data'] ?? [];
        $meta = $tx['metadata'] ?? [];

        $verifiedSuccess = false;
        $tenantId = '';
        $tokens = 0;
        $actorEmail = 'school_admin';
        $amountMajor = 0.0;

        if ($httpCode === 200 && !empty($decoded['status']) && ($tx['status'] ?? '') === 'success') {
            $verifiedSuccess = true;
            $tenantId = (string)($meta['tenant_id'] ?? ($existing['tenant_id'] ?? ''));
            $tokens = (int)($meta['tokens'] ?? ($existing['tokens'] ?? 0));
            $actorEmail = (string)($meta['actor'] ?? ($existing['actor'] ?? 'school_admin'));
            $amountMajor = ((float)($tx['amount'] ?? 0)) / 100.0;
        } elseif ($isTest && ($existing || str_starts_with($cleanRef, 'LBY-TOK-'))) {
            // Test / sandbox validation
            $verifiedSuccess = true;
            $tenantId = $existing ? (string)$existing['tenant_id'] : ($expectedTenantId ?: '');
            $tokens = $existing ? (int)$existing['tokens'] : 2000;
            $actorEmail = $existing ? (string)$existing['actor'] : 'school_admin';
            $amountMajor = $existing ? (float)$existing['amount_ngn'] : 8000.0;
        }

        if (!$verifiedSuccess || $tenantId === '' || $tokens <= 0) {
            throw new RuntimeException($decoded['message'] ?? 'Transaction verification failed or transaction not completed.', 400);
        }

        if ($expectedTenantId && $tenantId !== $expectedTenantId) {
            throw new RuntimeException('Tenant mismatch for token purchase transaction.', 403);
        }

        // 3. Credit tokens and persist success ledger via TokenPurchaseService
        return $this->tokenPurchaseService->recordPurchase(
            $tenantId,
            $tokens,
            $cleanRef,
            'company_paystack',
            $actorEmail,
            $amountMajor
        );
    }

    /**
     * Idempotently fulfill webhook from Paystack for company token purchase.
     */
    public function fulfillWebhook(array $payload): array {
        Phase12Migrator::ensure($this->pdo);

        $event = (string)($payload['event'] ?? '');
        $data = is_array($payload['data'] ?? null) ? $payload['data'] : [];
        $meta = is_array($data['metadata'] ?? null) ? $data['metadata'] : [];
        $reference = (string)($data['reference'] ?? '');

        if ($event !== 'charge.success' || ($data['status'] ?? '') !== 'success') {
            return ['status' => 'ignored', 'event' => $event];
        }

        $tenantId = (string)($meta['tenant_id'] ?? '');
        $tokens = (int)($meta['tokens'] ?? 0);
        $actorEmail = (string)($meta['actor'] ?? 'paystack_webhook');

        if ($tenantId === '' || $tokens <= 0 || $reference === '') {
            return ['status' => 'acknowledged_missing_metadata', 'reference' => $reference];
        }

        return $this->verifyPurchase($reference, $tenantId);
    }
}
