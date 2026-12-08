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
     * Assert that tenant has at least $requiredTokens remaining, or throw HTTP 400 RuntimeException.
     */
    public function verifyBalance(string $tenantId, int $requiredTokens = 1): void {
        if (!$this->hasSufficientBalance($tenantId, $requiredTokens)) {
            throw new RuntimeException('AI token quota exhausted - purchase more tokens.', 400);
        }
    }
}
