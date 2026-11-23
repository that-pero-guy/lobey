USE lobey_os;

-- 1. SaaS Subscription Plans
CREATE TABLE IF NOT EXISTS subscription_plans (
    slug VARCHAR(32) PRIMARY KEY,               -- 'starter', 'growth', 'enterprise'
    name VARCHAR(80) NOT NULL,
    tagline VARCHAR(160) NOT NULL,
    price_termly DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    currency VARCHAR(8) NOT NULL DEFAULT 'NGN',
    max_students INT UNSIGNED DEFAULT NULL,     -- NULL = Unlimited
    allowed_modules_json JSON NOT NULL,         -- Array of module slugs unlocked by this tier
    highlights_json JSON NOT NULL,
    sort_order INT UNSIGNED DEFAULT 1
) ENGINE=InnoDB;

-- 2. Extend Tenants with Active Plan, Document Branding & Public Website Config
ALTER TABLE tenants
    ADD COLUMN plan_slug VARCHAR(32) NOT NULL DEFAULT 'starter' AFTER curriculum_preset_id,
    ADD COLUMN plan_updated_at TIMESTAMP NULL DEFAULT NULL AFTER plan_slug,
    ADD COLUMN document_branding_json JSON DEFAULT NULL AFTER theme_config,
    ADD COLUMN website_config_json JSON DEFAULT NULL AFTER document_branding_json;

-- 3. Tag Marketplace Modules with Minimum Required Plan Tier
ALTER TABLE marketplace_modules
    ADD COLUMN min_plan_slug VARCHAR(32) NOT NULL DEFAULT 'starter' AFTER is_core_mandatory;

-- Seed Default Subscription Plans
INSERT INTO subscription_plans (slug, name, tagline, price_termly, currency, max_students, allowed_modules_json, highlights_json, sort_order) VALUES
(
    'starter',
    'Starter',
    'Essential offline academic and directory operations for growing schools.',
    0.00,
    'NGN',
    250,
    '["core_directory", "core_academics", "custom_smtp_mailer"]',
    '["Up to 250 active students", "Offline PWA & Shared Terminal PINs", "Global Curriculum & Assessment Grid", "Custom School Website & Letterhead Branding"]',
    1
),
(
    'growth',
    'Growth',
    'Complete academic, bursary ledger, and online fee collection suite.',
    75000.00,
    'NGN',
    1000,
    '["core_directory", "core_academics", "custom_smtp_mailer", "bursary_ledger", "paystack_gateway"]',
    '["Up to 1,000 active students", "Append-Only Bursary & Fee Ledger", "Offline Receipt Minting", "Paystack Split-Subaccount Integration"]',
    2
),
(
    'enterprise',
    'Enterprise',
    'Unlimited capacity with automated direct debit mandates and priority support.',
    180000.00,
    'NGN',
    NULL,
    '["core_directory", "core_academics", "custom_smtp_mailer", "bursary_ledger", "paystack_gateway", "mono_direct_debit"]',
    '["Unlimited students & staff terminals", "All Growth modules included", "Mono Direct Debit Tuition Mandates", "Custom Domain & Dedicated Onboarding"]',
    3
)
ON DUPLICATE KEY UPDATE
    name = VALUES(name),
    tagline = VALUES(tagline),
    price_termly = VALUES(price_termly),
    max_students = VALUES(max_students),
    allowed_modules_json = VALUES(allowed_modules_json),
    highlights_json = VALUES(highlights_json),
    sort_order = VALUES(sort_order);

-- Map Modules to Plan Tiers
UPDATE marketplace_modules SET min_plan_slug = 'starter' WHERE slug IN ('core_directory', 'core_academics', 'custom_smtp_mailer');
UPDATE marketplace_modules SET min_plan_slug = 'growth' WHERE slug IN ('bursary_ledger', 'paystack_gateway');
UPDATE marketplace_modules SET min_plan_slug = 'enterprise' WHERE slug IN ('mono_direct_debit');

ALTER TABLE tenants
    ADD CONSTRAINT fk_tenant_plan FOREIGN KEY (plan_slug) REFERENCES subscription_plans(slug);
