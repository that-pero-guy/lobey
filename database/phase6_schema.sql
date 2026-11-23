USE lobey_os;

-- Phase 6: App Store Rich Metadata for Marketplace Modules
ALTER TABLE marketplace_modules
    ADD COLUMN icon_class VARCHAR(64) NOT NULL DEFAULT 'fa-solid fa-cube' AFTER category,
    ADD COLUMN developer_name VARCHAR(80) NOT NULL DEFAULT 'Lobey Core' AFTER icon_class,
    ADD COLUMN short_tagline VARCHAR(180) NOT NULL DEFAULT '' AFTER developer_name,
    ADD COLUMN long_description TEXT DEFAULT NULL AFTER short_tagline,
    ADD COLUMN features_json JSON DEFAULT NULL AFTER long_description,
    ADD COLUMN screenshots_json JSON DEFAULT NULL AFTER features_json,
    ADD COLUMN offline_capable TINYINT(1) NOT NULL DEFAULT 1 AFTER screenshots_json;

UPDATE marketplace_modules SET
    icon_class = 'fa-solid fa-address-book',
    developer_name = 'Lobey Core',
    short_tagline = 'Offline-first student admissions, guardian contacts, and class arm rosters.',
    long_description = 'Manage your complete student and staff directory with zero-latency local search, client-generated admission numbers (STD-XXXX), class arm assignments, and shared office terminal PIN profiles.',
    features_json = '["Instant offline student admissions with STD-XXXX codes","Fast local search across students, admission numbers, and guardians","Multi-staff shared terminal PIN hydration via Web Crypto","Automatic background delta sync when connectivity returns"]',
    screenshots_json = '[{"title":"Student Directory","caption":"Searchable roster with instant class arm filtering"},{"title":"Offline Admissions","caption":"Admit students with 0ms delay during internet outages"}]',
    offline_capable = 1,
    min_plan_slug = 'starter'
WHERE slug = 'core_directory';

UPDATE marketplace_modules SET
    icon_class = 'fa-solid fa-book-open',
    developer_name = 'Lobey Core',
    short_tagline = 'Dynamic curriculum gradebooks, continuous assessments, attendance, and report cards.',
    long_description = 'Adapt effortlessly to NERDC/WAEC, British IGCSE, US K-12, or IB grading schemes. Teachers enter CA and exam scores in a spreadsheet-style offline grid with automatic max-score clamping, grading, and branded termly report cards.',
    features_json = '["Dynamic CA and Exam columns mapped to your curriculum preset","Live total summation, grade letter, GPA, and remark calculation","One-tap daily attendance roll-call with Mark All Present","Customizable per-school assessment column weights"]',
    screenshots_json = '[{"title":"Assessment Grid","caption":"Auto-saving CA & Exam score sheet with instant grade calculation"},{"title":"Daily Attendance","caption":"One-tap present, absent, late, and excused logging"}]',
    offline_capable = 1,
    min_plan_slug = 'starter'
WHERE slug = 'core_academics';

UPDATE marketplace_modules SET
    icon_class = 'fa-solid fa-vault',
    developer_name = 'Lobey Finance',
    short_tagline = 'Append-only fee ledgers, bulk termly billing, and instant 0ms offline receipts.',
    long_description = 'Eliminate balance tampering with an immutable append-only debit and credit ledger. Bill entire classes in one click, mint official receipts offline with your school letterhead, and reconcile partial installments automatically.',
    features_json = '["Immutable append-only debit and credit student fee ledgers","One-click bulk termly billing per class arm or whole school","0ms offline receipt minting with branded printable receipts","Real-time billed, collected, and outstanding balance aggregation"]',
    screenshots_json = '[{"title":"Append-Only Ledger","caption":"Tamper-evident timeline of every debit, credit, and receipt"},{"title":"Bulk Term Billing","caption":"Configure tuition and levies and bill active students in seconds"}]',
    offline_capable = 1,
    min_plan_slug = 'growth'
WHERE slug = 'bursary_ledger';

UPDATE marketplace_modules SET
    icon_class = 'fa-solid fa-credit-card',
    developer_name = 'Paystack Integration',
    short_tagline = 'Online fee checkout with direct split-subaccount settlement to your school bank.',
    long_description = 'Accept card, bank transfer, and USSD tuition payments using your school''s own Paystack API keys sealed in our AES-256-GCM server vault. Completed callbacks verify server-side and credit the append-only ledger idempotently.',
    features_json = '["Direct settlement via optional Paystack Split Subaccount codes","AES-256-GCM server-side encryption for secret keys (never sent to browsers)","Idempotent callback verification into the bursary ledger","Automatic failure recovery with offline bursary fallback"]',
    screenshots_json = '[{"title":"Unified Checkout","caption":"3-step fee checkout with partial payment support"},{"title":"Instant Verification","caption":"Server-verified receipts credited automatically"}]',
    offline_capable = 0,
    min_plan_slug = 'growth'
WHERE slug = 'paystack_gateway';

UPDATE marketplace_modules SET
    icon_class = 'fa-solid fa-building-columns',
    developer_name = 'Mono Integration',
    short_tagline = 'Automated installment tuition mandates and direct debit collection.',
    long_description = 'Enable families to spread termly fees across structured monthly installments via Mono Direct Debit mandates, reducing fee arrears while maintaining complete auditability inside your bursary ledger.',
    features_json = '["Structured 2, 3, or 4-month direct debit tuition schedules","Bank account lookup and mandate authorization tracking","Vaulted AES-256-GCM API credentials per school","Seamless ledger reconciliation upon mandate settlement"]',
    screenshots_json = '[{"title":"Installment Mandates","caption":"Flexible monthly tuition debit schedules for parents"}]',
    offline_capable = 0,
    min_plan_slug = 'enterprise'
WHERE slug = 'mono_direct_debit';

UPDATE marketplace_modules SET
    icon_class = 'fa-solid fa-paper-plane',
    developer_name = 'Lobey Communications',
    short_tagline = 'Dispatch official fee receipts and academic notices from your school domain.',
    long_description = 'Connect your institution''s custom SMTP server so every payment receipt, report card notice, and administrative update arrives directly from your school''s official email address.',
    features_json = '["Custom school SMTP host, port, and username support","Encrypted SMTP password storage in AES-256-GCM vault","Branded transactional dispatch for receipts and notices","Compatible with Google Workspace, Microsoft 365, and cPanel Mail"]',
    screenshots_json = '[{"title":"SMTP Vault Config","caption":"Secure school-owned email dispatch settings"}]',
    offline_capable = 0,
    min_plan_slug = 'starter'
WHERE slug = 'custom_smtp_mailer';
