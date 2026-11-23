-- ============================================================================
-- LOBEY OS — Phase 12 Schema:
-- Comprehensive Audit Logging, AI Token Usage Tracking & DB Rate Limiting
-- ============================================================================

USE lobey_os;

-- 1. Immutable Platform & Tenant Audit Log
CREATE TABLE IF NOT EXISTS audit_log (
    id CHAR(36) PRIMARY KEY,
    tenant_id CHAR(36) NOT NULL,
    actor VARCHAR(128) NOT NULL,
    action VARCHAR(128) NOT NULL,
    details JSON NOT NULL,
    created_at BIGINT NOT NULL,
    INDEX idx_al_tenant_time (tenant_id, created_at),
    INDEX idx_al_tenant_action (tenant_id, action, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. Per-Tenant Monthly AI Token Usage & Purchased Quota Ledger
CREATE TABLE IF NOT EXISTS ai_usage (
    tenant_id CHAR(36) NOT NULL,
    `year_month` CHAR(7) NOT NULL,
    tokens_used BIGINT UNSIGNED NOT NULL DEFAULT 0,
    tokens_purchased BIGINT UNSIGNED NOT NULL DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (tenant_id, `year_month`),
    INDEX idx_au_tenant (tenant_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. High-Throughput DB-Backed Sliding Window Rate Limiter
CREATE TABLE IF NOT EXISTS rate_limits (
    `key` VARCHAR(128) NOT NULL,
    ts INT NOT NULL,
    INDEX idx_rl_key_ts (`key`, ts)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. Convenient Current Month Token Balance View (with Lifetime Unspent Rollover)
CREATE OR REPLACE VIEW tenant_token_balance AS
SELECT
    u.tenant_id,
    (CAST(COALESCE(SUM(u.tokens_purchased), 0) AS SIGNED) - CAST(COALESCE(SUM(u.tokens_used), 0) AS SIGNED)) AS tokens_remaining,
    COALESCE(SUM(CASE WHEN u.`year_month` = DATE_FORMAT(NOW(), '%Y-%m') THEN u.tokens_used ELSE 0 END), 0) AS tokens_used,
    COALESCE(SUM(CASE WHEN u.`year_month` = DATE_FORMAT(NOW(), '%Y-%m') THEN u.tokens_purchased ELSE 0 END), 0) AS tokens_purchased,
    DATE_FORMAT(NOW(), '%Y-%m') AS `year_month`
FROM ai_usage u
GROUP BY u.tenant_id;
