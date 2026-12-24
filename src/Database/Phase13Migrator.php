<?php
declare(strict_types=1);

namespace Lobey\Database;

use PDO;
use Throwable;

/**
 * Idempotent Phase 13 auto-migrator.
 * Provisions:
 *  - platform_content (Legals, Privacy, NDPA Compliance & FAQs)
 *  - platform_changelogs (What's New release manager)
 *  - support_impersonation_logs (Immutable audit trail for support logins)
 */
class Phase13Migrator {
    private static bool $attempted = false;

    public static function ensure(PDO $pdo): bool {
        if (self::$attempted || MigrationStampCache::isFresh($pdo, self::class, __FILE__)) {
            self::$attempted = true;
            return true;
        }
        self::$attempted = true;

        @set_time_limit(300);

        try {
            // 1. platform_content
            $pdo->exec("
                CREATE TABLE IF NOT EXISTS platform_content (
                    document_slug VARCHAR(64) PRIMARY KEY,
                    title VARCHAR(255) NOT NULL,
                    content_json JSON NOT NULL,
                    last_updated_at BIGINT NOT NULL,
                    published_by CHAR(36) NULL,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    INDEX idx_pc_updated (last_updated_at)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            ");

            // 2. platform_changelogs
            $pdo->exec("
                CREATE TABLE IF NOT EXISTS platform_changelogs (
                    id CHAR(36) PRIMARY KEY,
                    version_tag VARCHAR(32) NOT NULL UNIQUE,
                    release_date_ms BIGINT NOT NULL,
                    title VARCHAR(255) NOT NULL,
                    features_json JSON NOT NULL,
                    is_published TINYINT NOT NULL DEFAULT 0,
                    created_at BIGINT NOT NULL,
                    updated_at BIGINT NOT NULL,
                    INDEX idx_pcl_published (is_published, release_date_ms)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            ");

            // 3. support_impersonation_logs
            $pdo->exec("
                CREATE TABLE IF NOT EXISTS support_impersonation_logs (
                    id CHAR(36) PRIMARY KEY,
                    superadmin_user_id CHAR(36) NOT NULL,
                    target_tenant_id CHAR(36) NOT NULL,
                    token_hash VARCHAR(64) NOT NULL UNIQUE,
                    issued_at_ms BIGINT NOT NULL,
                    expires_at_ms BIGINT NOT NULL,
                    consumed_at_ms BIGINT NULL DEFAULT NULL,
                    ip_address VARCHAR(45) NOT NULL,
                    user_agent VARCHAR(255) NULL,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    INDEX idx_sil_tenant (target_tenant_id, issued_at_ms),
                    INDEX idx_sil_admin (superadmin_user_id, issued_at_ms),
                    INDEX idx_sil_hash (token_hash)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            ");
            try {
                $pdo->exec("ALTER TABLE support_impersonation_logs ADD COLUMN IF NOT EXISTS control_mode VARCHAR(24) NOT NULL DEFAULT 'read_only'");
            } catch (Throwable) {
                $col = $pdo->query("SHOW COLUMNS FROM support_impersonation_logs LIKE 'control_mode'");
                if (!$col || !$col->fetch()) {
                    $pdo->exec("ALTER TABLE support_impersonation_logs ADD COLUMN control_mode VARCHAR(24) NOT NULL DEFAULT 'read_only'");
                }
            }

            // Seed default platform content if empty
            self::seedDefaultContent($pdo);
            self::seedDefaultChangelog($pdo);

            MigrationStampCache::markFresh($pdo, self::class, __FILE__);
            return true;
        } catch (Throwable $e) {
            error_log('Phase13Migrator error: ' . $e->getMessage());
            return false;
        }
    }

    public static function reseedMissingDefaults(PDO $pdo): void {
        self::seedDefaultContent($pdo, true);
    }

    private static function seedDefaultContent(PDO $pdo, bool $insertMissingOnly = false): void {
        if (!$insertMissingOnly) {
            $count = (int)$pdo->query("SELECT COUNT(*) FROM platform_content")->fetchColumn();
            if ($count > 0) {
                return;
            }
        }

        $now = (int)(microtime(true) * 1000);
        $docs = [
            'terms_of_service' => [
                'title' => 'Lobey OS - Platform Terms of Service',
                'content' => [
                    [
                        'heading' => '1. Institutional License & Workspace Scope',
                        'body' => 'Lobey OS provides school operating system software licensed to educational institutions, school owners, and authorized operators. The platform grants tenants a non-exclusive, non-transferable, revocable license to manage student academic broadsheets, bursary receipts, admissions, and offline synchronization.'
                    ],
                    [
                        'heading' => '2. Data Sovereignty & Offline Storage',
                        'body' => 'All student continuous assessments, grades, ledger transactions, and offline records stored locally in browser IndexedDB remain the property of the licensed educational institution. Lobey OS encrypts synchronization pipelines with TLS 1.3 and authenticates state with HMAC-SHA256 tokens.'
                    ],
                    [
                        'heading' => '3. Bursary, Fees & Financial Transactions',
                        'body' => 'Lobey OS provides deterministic waterfall allocations and receipt verification. Institutions are responsible for configuring local tuition rates, discount policies, and bank account details. Platform transaction fees are assessed according to the active subscription plan tier.'
                    ],
                    [
                        'heading' => '4. Acceptable Use & Account Security',
                        'body' => 'School operators must safeguard their administrative passwords, staff PINs, and terminal authorizations. Unauthorized tampering, automated scraping, or reverse engineering of cryptographic tokens is strictly prohibited.'
                    ],
                    [
                        'heading' => '5. Termination & Data Portability',
                        'body' => 'Tenants may export their complete school database, broadsheets, and bursary statements at any time via standard JSON and CSV data tools. Upon subscription termination, institutions retain offline read access to cached records on authorized devices.'
                    ]
                ]
            ],
            'privacy_policy' => [
                'title' => 'Lobey OS - Student & Staff Privacy Policy',
                'content' => [
                    [
                        'heading' => '1. Scope & Privacy Commitment',
                        'body' => 'This Privacy Policy governs the processing of personal data within Lobey OS. We strictly adhere to student privacy protections, institutional confidentiality, and applicable data privacy statutes including the Nigeria Data Protection Act (NDPA).'
                    ],
                    [
                        'heading' => '2. Information We Collect',
                        'body' => 'Lobey OS collects student identity data (names, admission numbers, gender, date of birth), guardian contact information, continuous assessment scores, termly attendance roll-calls, and fee payment receipts entered by authorized school staff.'
                    ],
                    [
                        'heading' => '3. Zero Commercialization of Student Data',
                        'body' => 'We never sell, rent, monetize, or share student records or performance analytics with third-party advertisers. All academic records are maintained strictly to provide institutional operating system services.'
                    ],
                    [
                        'heading' => '4. Data Storage & Encryption',
                        'body' => 'Sensitive credentials and third-party gateway API keys are encrypted at rest with AES-256-GCM. Local offline database snapshots are stored in client-side IndexedDB and synchronized securely via audited mutation pipelines.'
                    ],
                    [
                        'heading' => '5. Guardian & Student Rights',
                        'body' => 'Guardians and students may inspect and request corrections to their academic profile records through their school administration office.'
                    ]
                ]
            ],
            'ndpa_compliance' => [
                'title' => 'Nigeria Data Protection Act (NDPA) Compliance Statement',
                'content' => [
                    [
                        'heading' => '1. Statutory Alignment',
                        'body' => 'Lobey OS is architected to comply with the Nigeria Data Protection Act (NDPA) 2023 and Nigeria Data Protection Commission (NDPC) guidelines for educational institutions and data controllers.'
                    ],
                    [
                        'heading' => '2. Lawful Basis of Processing',
                        'body' => 'Student and staff information is processed under the lawful basis of educational contract performance, institutional administration, and legitimate educational interests.'
                    ],
                    [
                        'heading' => '3. Audit Logging & Access Verification',
                        'body' => 'The platform maintains immutable, cryptographically verifiable audit logs for all administrative record modifications, superadmin support access, and report card edits.'
                    ],
                    [
                        'heading' => '4. Security Measures & Support Impersonation',
                        'body' => 'Technical safeguards include role-based access control (RBAC), multi-tenant data isolation, AES-256-GCM encryption of secrets, automated daily backup snapshots, and short-lived, read-only support impersonation tokens.'
                    ]
                ]
            ],
            'faqs' => [
                'title' => 'Frequently Asked Questions (FAQs)',
                'content' => [
                    [
                        'category' => 'General',
                        'question' => 'What is Lobey OS?',
                        'answer' => 'Lobey OS is an offline-first School Operating System designed for African and global K-12 schools, combining real-time continuous assessment gradebooks, deterministic bursary waterfall statements, public website building, and cloud synchronization.'
                    ],
                    [
                        'category' => 'Offline & Security',
                        'question' => 'Does Lobey OS work without internet access?',
                        'answer' => 'Yes. Lobey OS operates with 0ms latency directly inside modern browsers using IndexedDB. Teachers can grade students, take attendance, and mint receipts completely offline. When an internet connection is detected, changes sync automatically to the cloud.'
                    ],
                    [
                        'category' => 'Bursary & Billing',
                        'question' => 'How does the Bursary Waterfall Statement work?',
                        'answer' => 'The waterfall algorithm allocates student payments deterministically: either FIFO (oldest term arrears first) or GL Priority (tuition first, followed by development levies and exams). This eliminates balance disputes between parents and bursars.'
                    ],
                    [
                        'category' => 'Academics',
                        'question' => 'Can report cards support custom score components?',
                        'answer' => 'Yes. Broadsheets and report cards support flexible continuous assessment configurations (e.g. 1st Test, 2nd Test, Assignments, Projects, Class Notes, and Exams) with automatic grade letter computation and ranking.'
                    ],
                    [
                        'category' => 'Support & Privacy',
                        'question' => 'Can Lobey staff alter school grades or balances?',
                        'answer' => 'No. When Lobey engineers provide technical assistance, they use the Support Impersonation Engine in Read-Only Audit Mode with 5-minute single-use tokens. All write, update, delete, and sync mutations are physically blocked at the API gateway.'
                    ]
                ]
            ]
        ];

        $stmt = $pdo->prepare("
            INSERT IGNORE INTO platform_content (document_slug, title, content_json, last_updated_at, published_by)
            VALUES (:slug, :title, :content, :now, NULL)
        ");

        foreach ($docs as $slug => $doc) {
            $stmt->execute([
                ':slug'    => $slug,
                ':title'   => $doc['title'],
                ':content' => json_encode($doc['content'], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
                ':now'     => $now
            ]);
        }
    }

    private static function seedDefaultChangelog(PDO $pdo): void {
        $count = (int)$pdo->query("SELECT COUNT(*) FROM platform_changelogs")->fetchColumn();
        if ($count > 0) {
            return;
        }

        $now = (int)(microtime(true) * 1000);
        $features = [
            [
                'category' => 'Security',
                'title' => 'Support Impersonation Engine',
                'description' => 'Superadmins can now provide instant, passwordless technical assistance with 5-minute single-use tokens and a strict read-only audit guard that physically blocks all modifications.'
            ],
            [
                'category' => 'CMS',
                'title' => 'Global Platform Content CMS',
                'description' => 'Manage platform Terms of Service, Privacy Policy, NDPA Compliance, and FAQs directly from the Superadmin Command Center with structured JSON validation and zero raw HTML injection.'
            ],
            [
                'category' => 'Release',
                'title' => "What's New Release Manager",
                'description' => "Superadmins can draft and publish platform updates. School staff automatically receive celebratory announcements on login."
            ],
            [
                'category' => 'UI',
                'title' => 'Optimized Drawers & Submenus',
                'description' => 'Wide expandable view toggles, three-dots context menus, sticky subtabs, and institutional category kickers across all workspace drawers.'
            ]
        ];

        $stmt = $pdo->prepare("
            INSERT INTO platform_changelogs (id, version_tag, release_date_ms, title, features_json, is_published, created_at, updated_at)
            VALUES (:id, :ver, :rel, :title, :features, 1, :now_created, :now_updated)
        ");

        $id = sprintf(
            '%04x%04x-%04x-%04x-%04x-%04x%04x%04x',
            mt_rand(0, 0xffff), mt_rand(0, 0xffff),
            mt_rand(0, 0xffff),
            mt_rand(0, 0x0fff) | 0x4000,
            mt_rand(0, 0x3fff) | 0x8000,
            mt_rand(0, 0xffff), mt_rand(0, 0xffff), mt_rand(0, 0xffff)
        );

        $stmt->execute([
            ':id'       => $id,
            ':ver'      => 'v2.4.0',
            ':rel'      => $now,
            ':title'    => 'Lobey OS 2.4.0 - Global Content CMS & Support Impersonation Engine',
            ':features'    => json_encode($features, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
            ':now_created' => $now,
            ':now_updated' => $now
        ]);
    }
}
