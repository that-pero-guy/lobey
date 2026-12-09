<?php
declare(strict_types=1);

namespace Lobey\Core;

use Lobey\Database\Phase12Migrator;
use PDO;
use PDOException;
use RuntimeException;

/**
 * Lobey OS - Per-Tenant AI Token Usage, Monthly Quota & Balance Tracker.
 * Manages atomic monthly token consumption and purchases in `ai_usage`.
 */
class AIUsageTracker {
    private PDO $pdo;

    public function __construct(PDO $pdo) {
        $this->pdo = $pdo;
    }

    /**
     * Increment used tokens for the current month (atomic upsert).
     */
    public function addTokens(string $tenantId, int $tokens): void {
        if ($tokens <= 0) {
            return;
        }
        $ym = date('Y-m');

        try {
            $stmt = $this->pdo->prepare("
                INSERT INTO ai_usage (tenant_id, `year_month`, tokens_used)
                VALUES (:tid, :ym, :t)
                ON DUPLICATE KEY UPDATE tokens_used = tokens_used + VALUES(tokens_used)
            ");
            $stmt->execute([':tid' => $tenantId, ':ym' => $ym, ':t' => $tokens]);
        } catch (PDOException $e) {
            if ((string)$e->getCode() === '42S02') {
                Phase12Migrator::ensure($this->pdo);
                $stmt = $this->pdo->prepare("
                    INSERT INTO ai_usage (tenant_id, `year_month`, tokens_used)
                    VALUES (:tid, :ym, :t)
                    ON DUPLICATE KEY UPDATE tokens_used = tokens_used + VALUES(tokens_used)
                ");
                $stmt->execute([':tid' => $tenantId, ':ym' => $ym, ':t' => $tokens]);
            } else {
                throw $e;
            }
        }
    }

    /**
     * Credit purchased tokens for the current month (atomic upsert).
     */
    public function addPurchasedTokens(string $tenantId, int $tokens): void {
        if ($tokens <= 0) {
            return;
        }
        $ym = date('Y-m');

        try {
            $stmt = $this->pdo->prepare("
                INSERT INTO ai_usage (tenant_id, `year_month`, tokens_purchased)
                VALUES (:tid, :ym, :t)
                ON DUPLICATE KEY UPDATE tokens_purchased = tokens_purchased + VALUES(tokens_purchased)
            ");
            $stmt->execute([':tid' => $tenantId, ':ym' => $ym, ':t' => $tokens]);
        } catch (PDOException $e) {
            if ((string)$e->getCode() === '42S02') {
                Phase12Migrator::ensure($this->pdo);
                $stmt = $this->pdo->prepare("
                    INSERT INTO ai_usage (tenant_id, `year_month`, tokens_purchased)
                    VALUES (:tid, :ym, :t)
                    ON DUPLICATE KEY UPDATE tokens_purchased = tokens_purchased + VALUES(tokens_purchased)
                ");
                $stmt->execute([':tid' => $tenantId, ':ym' => $ym, ':t' => $tokens]);
            } else {
                throw $e;
            }
        }
    }

    /**
     * Return total remaining unspent tokens across all ledger months.
     */
    public function getRemaining(string $tenantId): int {
        try {
            $stmt = $this->pdo->prepare("
                SELECT (CAST(COALESCE(SUM(tokens_purchased), 0) AS SIGNED) - CAST(COALESCE(SUM(tokens_used), 0) AS SIGNED)) AS remaining
                FROM ai_usage
                WHERE tenant_id = :tid
            ");
            $stmt->execute([':tid' => $tenantId]);
            $remaining = $stmt->fetchColumn();
            return $remaining !== false ? max(0, (int)$remaining) : 0;
        } catch (PDOException $e) {
            if ((string)$e->getCode() === '42S02' && Phase12Migrator::ensure($this->pdo)) {
                return 0;
            }
            return 0;
        }
    }

    /**
     * Fetch complete usage details for tenant (current month activity + cumulative balance).
     */
    public function getUsage(string $tenantId): array {
        $ym = date('Y-m');

        try {
            $stmt = $this->pdo->prepare("
                SELECT
                    COALESCE(SUM(tokens_purchased), 0) AS total_purchased,
                    COALESCE(SUM(tokens_used), 0) AS total_used,
                    COALESCE(SUM(CASE WHEN `year_month` = :ym1 THEN tokens_used ELSE 0 END), 0) AS month_used,
                    COALESCE(SUM(CASE WHEN `year_month` = :ym2 THEN tokens_purchased ELSE 0 END), 0) AS month_purchased
                FROM ai_usage
                WHERE tenant_id = :tid
            ");
            $stmt->execute([':tid' => $tenantId, ':ym1' => $ym, ':ym2' => $ym]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);
        } catch (PDOException $e) {
            if ((string)$e->getCode() === '42S02' && Phase12Migrator::ensure($this->pdo)) {
                $row = null;
            } else {
                $row = null;
            }
        }

        $totalPurchased = $row ? (int)$row['total_purchased'] : 0;
        $totalUsed = $row ? (int)$row['total_used'] : 0;
        $remaining = max(0, $totalPurchased - $totalUsed);

        return [
            'tenant_id'        => $tenantId,
            'year_month'       => $ym,
            'tokens_used'      => $row ? (int)$row['month_used'] : 0,
            'tokens_purchased' => $row ? (int)$row['month_purchased'] : 0,
            'tokens_remaining' => $remaining,
            'total_used'       => $totalUsed,
            'total_purchased'  => $totalPurchased,
        ];
    }

    /**
     * Check if tenant has at least $requiredTokens remaining.
     */
    public function hasSufficientBalance(string $tenantId, int $requiredTokens = 1): bool {
        return $this->getRemaining($tenantId) >= $requiredTokens;
    }

    /**
     * Assert that tenant has at least $requiredTokens remaining, or throw HTTP 402 RuntimeException.
     */
    public function verifyBalance(string $tenantId, int $requiredTokens = 1): void {
        if (!$this->hasSufficientBalance($tenantId, $requiredTokens)) {
            throw new RuntimeException('AI token quota exhausted - purchase more tokens.', 402);
        }
    }

    /**
     * Atomically verify and deduct prepaid AI tokens with optional idempotency key.
     * Throws RuntimeException with code 402 if remaining balance is insufficient.
     */
    public function consumePrepaid(
        string $tenantId,
        int $tokens,
        string $actionSlug,
        ?string $idempotencyKey = null,
        ?string $actorId = null
    ): array {
        if ($tokens <= 0) {
            throw new RuntimeException('Token deduction amount must be greater than zero.', 422);
        }

        $ym = date('Y-m');
        $cleanKey = ($idempotencyKey !== null && trim($idempotencyKey) !== '') ? trim($idempotencyKey) : null;

        $this->pdo->exec("
            CREATE TABLE IF NOT EXISTS ai_token_idempotency (
                id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
                tenant_id VARCHAR(64) NOT NULL,
                idempotency_key VARCHAR(128) NOT NULL,
                action_slug VARCHAR(100) NOT NULL,
                tokens INT NOT NULL,
                actor_id VARCHAR(64) NULL,
                created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                UNIQUE KEY uq_tenant_idem (tenant_id, idempotency_key)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        ");

        $startedTx = !$this->pdo->inTransaction();
        if ($startedTx) {
            $this->pdo->beginTransaction();
        }

        try {
            if ($cleanKey !== null) {
                $idemStmt = $this->pdo->prepare("
                    SELECT tokens FROM ai_token_idempotency
                    WHERE tenant_id = :tid AND idempotency_key = :ikey
                    LIMIT 1
                ");
                $idemStmt->execute([':tid' => $tenantId, ':ikey' => $cleanKey]);
                $existing = $idemStmt->fetch(PDO::FETCH_ASSOC);
                if ($existing !== false) {
                    $balStmt = $this->pdo->prepare("
                        SELECT (CAST(COALESCE(SUM(tokens_purchased), 0) AS SIGNED) - CAST(COALESCE(SUM(tokens_used), 0) AS SIGNED)) AS remaining
                        FROM ai_usage
                        WHERE tenant_id = :tid
                    ");
                    $balStmt->execute([':tid' => $tenantId]);
                    $rem = max(0, (int)$balStmt->fetchColumn());
                    if ($startedTx) {
                        $this->pdo->commit();
                    }
                    return [
                        'tokens_deducted'   => 0,
                        'remaining'         => $rem,
                        'idempotent_replay' => true,
                    ];
                }
            }

            $lockStmt = $this->pdo->prepare("
                SELECT
                    COALESCE(SUM(tokens_purchased), 0) AS total_purchased,
                    COALESCE(SUM(tokens_used), 0) AS total_used
                FROM ai_usage
                WHERE tenant_id = :tid
                FOR UPDATE
            ");
            $lockStmt->execute([':tid' => $tenantId]);
            $row = $lockStmt->fetch(PDO::FETCH_ASSOC) ?: ['total_purchased' => 0, 'total_used' => 0];
            $remaining = max(0, (int)$row['total_purchased'] - (int)$row['total_used']);

            if ($remaining < $tokens) {
                if ($startedTx && $this->pdo->inTransaction()) {
                    $this->pdo->rollBack();
                }
                throw new RuntimeException('INSUFFICIENT_AI_TOKENS: Purchase more prepaid AI tokens to continue.', 402);
            }

            $updStmt = $this->pdo->prepare("
                INSERT INTO ai_usage (tenant_id, `year_month`, tokens_used, tokens_purchased)
                VALUES (:tid, :ym, :used, 0)
                ON DUPLICATE KEY UPDATE tokens_used = tokens_used + VALUES(tokens_used)
            ");
            $updStmt->execute([
                ':tid'  => $tenantId,
                ':ym'   => $ym,
                ':used' => $tokens,
            ]);

            if ($cleanKey !== null) {
                $insIdem = $this->pdo->prepare("
                    INSERT INTO ai_token_idempotency (tenant_id, idempotency_key, action_slug, tokens, actor_id)
                    VALUES (:tid, :ikey, :slug, :tok, :aid)
                ");
                $insIdem->execute([
                    ':tid'  => $tenantId,
                    ':ikey' => $cleanKey,
                    ':slug' => $actionSlug,
                    ':tok'  => $tokens,
                    ':aid'  => $actorId,
                ]);
            }

            if ($startedTx) {
                $this->pdo->commit();
            }

            return [
                'tokens_deducted' => $tokens,
                'remaining'       => $remaining - $tokens,
            ];
        } catch (Throwable $e) {
            if ($startedTx && $this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }
    }
}
