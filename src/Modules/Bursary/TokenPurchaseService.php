<?php
declare(strict_types=1);

namespace Lobey\Modules\Bursary;

use InvalidArgumentException;
use Lobey\Core\AIUsageTracker;
use Lobey\Core\PermissionGuard;
use Lobey\Database\Phase12Migrator;
use PDO;

/**
 * Lobey OS - AI Token Purchase & Bursary Gateway Service.
 * Manages quota purchase fulfillment, ledger crediting and immutable NDPA-compliant audit logging.
 */
class TokenPurchaseService {
    private PDO $pdo;

    public const PACKAGES = [
        [
            'id'          => 'pack_500',
            'tokens'      => 500,
            'price_ngn'   => 2500,
            'label'       => 'Starter Pack (500 Tokens)',
            'description' => 'Ideal for initial setup, onboarding wizard, and basic CSV migration.',
        ],
        [
            'id'          => 'pack_2000',
            'tokens'      => 2000,
            'price_ngn'   => 8000,
            'label'       => 'Growth Pack (2,000 Tokens)',
            'description' => 'Recommended for multi-term broadsheet imports and full curriculum setup.',
            'popular'     => true,
        ],
        [
            'id'          => 'pack_10000',
            'tokens'      => 10000,
            'price_ngn'   => 30000,
            'label'       => 'Enterprise Pack (10,000 Tokens)',
            'description' => 'Unlimited natural-language workspace copilot and bulk historical migrations.',
        ],
    ];

    public function __construct(PDO $pdo) {
        $this->pdo = $pdo;
    }

    /**
     * Return available AI token packages.
     */
    public function listPackages(): array {
        return self::PACKAGES;
    }

    /**
     * Calculate price for given token count based on predefined packages or custom rate.
     */
    public function calculatePrice(int $tokens): array {
        if ($tokens <= 0) {
            throw new InvalidArgumentException('Token quantity must be greater than zero.', 400);
        }

        foreach (self::PACKAGES as $pkg) {
            if ($pkg['tokens'] === $tokens) {
                $priceNgn = (float)$pkg['price_ngn'];
                return [
                    'tokens'     => $tokens,
                    'price_ngn'  => $priceNgn,
                    'price_kobo' => (int)round($priceNgn * 100),
                    'package_id' => $pkg['id'],
                    'label'      => $pkg['label'],
                ];
            }
        }

        // Custom token quantity: NGN 4.5 per token
        $priceNgn = (float)round($tokens * 4.5);
        return [
            'tokens'     => $tokens,
            'price_ngn'  => $priceNgn,
            'price_kobo' => (int)round($priceNgn * 100),
            'package_id' => 'custom',
            'label'      => "Custom Pack ({$tokens} Tokens)",
        ];
    }

    /**
     * Record a verified purchase of AI tokens for a school tenant.
     * Credits tenant quota in `ai_usage` and writes immutable entry to `audit_log`.
     * Idempotent by `orderId`: repeated requests for the same order reference will not double-credit.
     *
     * @param string      $tenantId        School tenant UUID
     * @param int         $tokens          Number of AI tokens to credit
     * @param string      $orderId         Gateway or system transaction reference
     * @param string      $paymentProvider Gateway identifier (e.g., 'company_paystack', 'paystack', 'simulated')
     * @param string|null $actor           User email or operator ID executing/authorizing purchase
     * @param float       $amountNgn       Amount in NGN (optional, auto-calculated if 0)
     * @return array                       Status payload containing new balance and updated ledger figures
     */
    public function recordPurchase(
        string $tenantId,
        int $tokens,
        string $orderId,
        string $paymentProvider = 'company_paystack',
        ?string $actor = null,
        float $amountNgn = 0.0
    ): array {
        if ($tokens <= 0) {
            throw new InvalidArgumentException('Token quantity must be greater than zero.', 400);
        }

        Phase12Migrator::ensure($this->pdo);

        $tracker = new AIUsageTracker($this->pdo);

        if ($amountNgn <= 0.0) {
            $calc = $this->calculatePrice($tokens);
            $amountNgn = $calc['price_ngn'];
        }
        $actorEmail = $actor ?: 'school_admin';

        // 1-3. Atomic claim: ensure a row exists for this order (UNIQUE order_id), lock it,
        // and only credit if it has not yet transitioned to 'success'. Prevents double-credit
        // when webhook + client verify race each other.
        $ownTx = !$this->pdo->inTransaction();
        if ($ownTx) {
            $this->pdo->beginTransaction();
        }
        try {
            $this->pdo->prepare("
                INSERT INTO token_purchases
                (id, tenant_id, order_id, tokens, amount_ngn, payment_provider, paystack_reference, status, actor, raw_metadata)
                VALUES (:id, :tid, :oid, :tokens, :amt, :prov, :ref, 'pending', :actor, NULL)
                ON DUPLICATE KEY UPDATE id = id
            ")->execute([
                ':id'     => PermissionGuard::uuidv4(),
                ':tid'    => $tenantId,
                ':oid'    => $orderId,
                ':tokens' => $tokens,
                ':amt'    => $amountNgn,
                ':prov'   => $paymentProvider,
                ':ref'    => $orderId,
                ':actor'  => $actorEmail,
            ]);

            $lock = $this->pdo->prepare("
                SELECT * FROM token_purchases
                WHERE order_id = :oid OR paystack_reference = :ref
                ORDER BY (status = 'success') DESC
                LIMIT 1 FOR UPDATE
            ");
            $lock->execute([':oid' => $orderId, ':ref' => $orderId]);
            $existing = $lock->fetch(PDO::FETCH_ASSOC);

            if ($existing && $existing['status'] === 'success') {
                if ($ownTx) {
                    $this->pdo->commit();
                }
                $usage = $tracker->getUsage($tenantId);
                return [
                    'status'           => 'ok',
                    'already_credited' => true,
                    'tenant_id'        => $tenantId,
                    'order_id'         => $orderId,
                    'tokens_added'     => (int)$existing['tokens'],
                    'new_balance'      => $tracker->getRemaining($tenantId),
                    'tokens_used'      => $usage['tokens_used'],
                    'tokens_purchased' => $usage['tokens_purchased'],
                    'year_month'       => $usage['year_month'],
                ];
            }

            // Credit tokens in ai_usage atomically (same transaction as the status flip)
            $tracker->addPurchasedTokens($tenantId, $tokens);

            $this->pdo->prepare("
                UPDATE token_purchases
                SET status = 'success', tokens = :tokens, amount_ngn = :amt, payment_provider = :prov,
                    actor = :actor, raw_metadata = :meta, updated_at = CURRENT_TIMESTAMP
                WHERE order_id = :oid
            ")->execute([
                ':tokens' => $tokens,
                ':amt'    => $amountNgn,
                ':prov'   => $paymentProvider,
                ':actor'  => $actorEmail,
                ':oid'    => $orderId,
                ':meta'   => json_encode([
                    'payment_provider' => $paymentProvider,
                    'order_id'         => $orderId,
                    'tokens'           => $tokens,
                    'amount_ngn'       => $amountNgn,
                    'actor'            => $actorEmail,
                    'purchased_at'     => date('c'),
                ], JSON_UNESCAPED_SLASHES),
            ]);

            if ($ownTx) {
                $this->pdo->commit();
            }
        } catch (\Throwable $e) {
            if ($ownTx && $this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }

        // 4. Log immutable audit trail entry
        PermissionGuard::logAudit($this->pdo, $tenantId, $actorEmail, 'ai_tokens_purchased', [
            'tokens'           => $tokens,
            'order_id'         => $orderId,
            'payment_provider' => $paymentProvider,
            'amount_ngn'       => $amountNgn,
            'purchased_at'     => date('c'),
        ]);

        $usage = $tracker->getUsage($tenantId);

        return [
            'status'           => 'ok',
            'tenant_id'        => $tenantId,
            'order_id'         => $orderId,
            'tokens_added'     => $tokens,
            'new_balance'      => $tracker->getRemaining($tenantId),
            'tokens_used'      => $usage['tokens_used'],
            'tokens_purchased' => $usage['tokens_purchased'],
            'year_month'       => $usage['year_month'],
        ];
    }
}
