<?php
declare(strict_types=1);

namespace Lobey\Database;

use PDO;
use Throwable;

/**
 * Idempotent Phase 16 Single-Tenant Bursary Migrator.
 *
 * Transitions `fee_structures` and `bursary_ledger_entries` to a strictly
 * single-tenant schema (zero `tenant_id` column or scoping) and provisions
 * `bursary_document_templates` for pure raw-HTML contract, invoice, and
 * receipt templates (zero JavaScript allowed).
 */
class Phase16SingleTenantBursaryMigrator {
    private static bool $attempted = false;

    public const DEFAULT_INVOICE_TEMPLATE_HTML = <<<'HTML'
<section class="doc-sheet">
    <header class="doc-hdr">
        <div class="doc-hdr-left">
            <div>
                <h1 class="doc-school">{{school_name}}</h1>
                <div class="doc-meta">{{academic_year}} &bull; {{term_label}}</div>
            </div>
        </div>
        <div class="doc-badge">{{invoice_no}}</div>
    </header>
    <div class="doc-title-bar">
        <span class="doc-title-label">TERMLY FEE INVOICE</span>
        <span class="doc-meta">Due Date: {{due_date}}</span>
    </div>
    <div class="doc-profile-grid">
        <div><div class="k">Student</div><div class="v">{{student_name}}</div></div>
        <div><div class="k">Admission No.</div><div class="v doc-mono">{{admission_no}}</div></div>
        <div><div class="k">Class Arm</div><div class="v">{{class_arm}}</div></div>
    </div>
    <div class="doc-table-wrap">{{line_items_html}}</div>
    <div class="doc-total-box">
        <span>Net Balance Payable</span>
        <span class="doc-mono">{{net_balance}}</span>
    </div>
    <footer class="doc-sig-row">
        <div>Please quote Admission No. {{admission_no}} on all bank transfers and online settlements.</div>
        <div class="doc-sig-box">
            <div class="doc-sig-line"></div>
            <div class="doc-sig-name">{{signatory_name}}</div>
            <div>Bursary Office</div>
        </div>
    </footer>
</section>
HTML;

    public const DEFAULT_RECEIPT_TEMPLATE_HTML = <<<'HTML'
<section class="doc-sheet">
    <header class="doc-hdr">
        <div class="doc-hdr-left">
            <div>
                <h1 class="doc-school">{{school_name}}</h1>
                <div class="doc-meta">{{academic_year}} &bull; {{term_label}}</div>
            </div>
        </div>
        <div class="doc-badge">{{receipt_no}}</div>
    </header>
    <div class="doc-title-bar">
        <span class="doc-title-label">OFFICIAL FEE RECEIPT</span>
        <span class="doc-paid-stamp">PAID</span>
    </div>
    <div class="doc-kv-row"><span class="doc-kv-k">Student</span><span class="doc-kv-v">{{student_name}} ({{admission_no}})</span></div>
    <div class="doc-kv-row"><span class="doc-kv-k">Class Arm</span><span class="doc-kv-v">{{class_arm}}</span></div>
    <div class="doc-kv-row"><span class="doc-kv-k">Description</span><span class="doc-kv-v">{{title}}</span></div>
    <div class="doc-kv-row"><span class="doc-kv-k">Payment Channel</span><span class="doc-kv-v">{{payment_channel}}</span></div>
    <div class="doc-kv-row"><span class="doc-kv-k">Issued On</span><span class="doc-kv-v">{{date}}</span></div>
    <div class="doc-total-box">
        <span>Amount Received</span>
        <span class="doc-mono">{{amount}}</span>
    </div>
    <div class="doc-kv-row"><span class="doc-kv-k">Balance After Payment</span><span class="doc-kv-v doc-mono">{{balance_after}}</span></div>
    <footer class="doc-sig-row">
        <div>Official computer-generated receipt. Valid without alteration.</div>
        <div class="doc-sig-box">
            <div class="doc-sig-line"></div>
            <div class="doc-sig-name">{{signatory_name}}</div>
            <div>Authorized Bursar</div>
        </div>
    </footer>
</section>
HTML;

    public const DEFAULT_CONTRACT_TEMPLATE_HTML = <<<'HTML'
<section class="doc-sheet">
    <header class="doc-hdr">
        <div class="doc-hdr-left">
            <div>
                <h1 class="doc-school">{{school_name}}</h1>
                <div class="doc-meta">Enrollment &amp; Tuition Payment Undertaking &bull; {{academic_year}}</div>
            </div>
        </div>
        <div class="doc-badge">TUITION CONTRACT</div>
    </header>
    <div class="doc-box">
        <div class="doc-box-title">1. Parties &amp; Student Identification</div>
        <p>This Tuition &amp; Fee Undertaking covers <strong>{{student_name}}</strong> (Admission No: <strong>{{admission_no}}</strong>, Class: <strong>{{class_arm}}</strong>) for the <strong>{{academic_year}} ({{term_label}})</strong> session.</p>
    </div>
    <div class="doc-box">
        <div class="doc-box-title">2. Settlement Schedule &amp; Policy</div>
        <p>All mandatory tuition and institutional levies totaling <strong>{{net_balance}}</strong> are payable on or before <strong>{{due_date}}</strong> via approved channels (Paystack Split Settlement, Mono Direct Debit Mandate, POS, or Verified Bank Transfer).</p>
    </div>
    <footer class="doc-sig-row">
        <div>
            <div class="doc-sig-line"></div>
            <div class="doc-sig-name">Parent / Legal Guardian Signature</div>
            <div>Date: {{date}}</div>
        </div>
        <div class="doc-sig-box">
            <div class="doc-sig-line"></div>
            <div class="doc-sig-name">{{signatory_name}}</div>
            <div>For {{school_name}} Bursary</div>
        </div>
    </footer>
</section>
HTML;

    public static function ensure(PDO $pdo, bool $force = false): bool {
        if (!$force && (self::$attempted || MigrationStampCache::isFresh($pdo, self::class, __FILE__))) {
            self::$attempted = true;
            return true;
        }
        self::$attempted = true;

        @set_time_limit(300);

        try {
            Phase8Migrator::ensure($pdo);

            // 1. Migrate fee_structures to strictly single-tenant (drop tenant_id & legacy FKs/indexes)
            if (self::tableExists($pdo, 'fee_structures')) {
                self::addColumnIfMissing($pdo, 'fee_structures', 'category', "VARCHAR(40) NOT NULL DEFAULT 'tuition'");
                self::addColumnIfMissing($pdo, 'fee_structures', 'fee_code', 'VARCHAR(32) DEFAULT NULL');
                self::addColumnIfMissing($pdo, 'fee_structures', 'is_mandatory', 'TINYINT(1) NOT NULL DEFAULT 1');
                self::addColumnIfMissing($pdo, 'fee_structures', 'due_date', 'DATE DEFAULT NULL');
                self::addColumnIfMissing($pdo, 'fee_structures', 'late_fee_amount', 'DECIMAL(12,2) NOT NULL DEFAULT 0.00');
                self::addColumnIfMissing($pdo, 'fee_structures', 'discount_pct', 'DECIMAL(5,2) NOT NULL DEFAULT 0.00');
                self::addColumnIfMissing($pdo, 'fee_structures', 'notes', 'VARCHAR(255) DEFAULT NULL');

                if (self::columnExists($pdo, 'fee_structures', 'tenant_id')) {
                    self::dropForeignKeyIfExists($pdo, 'fee_structures', 'fk_fee_struct_tenant');
                    self::dropIndexIfExists($pdo, 'fee_structures', 'idx_tenant_fee_struct');
                    self::dropIndexIfExists($pdo, 'fee_structures', 'idx_tenant_fee_sync');
                    $pdo->exec('ALTER TABLE `fee_structures` DROP COLUMN `tenant_id`');
                }

                self::addIndexIfMissing($pdo, 'fee_structures', 'idx_fee_struct_period', '(`academic_year`, `term_label`)');
                self::addIndexIfMissing($pdo, 'fee_structures', 'idx_fee_struct_class', '(`class_arm_id`, `academic_year`, `term_label`)');
                self::addIndexIfMissing($pdo, 'fee_structures', 'idx_fee_struct_sync', '(`updated_at`)');
            } else {
                $pdo->exec("
                    CREATE TABLE IF NOT EXISTS fee_structures (
                        id CHAR(36) PRIMARY KEY,
                        class_arm_id CHAR(36) DEFAULT NULL,
                        academic_year VARCHAR(20) NOT NULL,
                        term_label VARCHAR(40) NOT NULL,
                        title VARCHAR(120) NOT NULL,
                        amount DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
                        category VARCHAR(40) NOT NULL DEFAULT 'tuition',
                        fee_code VARCHAR(32) DEFAULT NULL,
                        is_mandatory TINYINT(1) NOT NULL DEFAULT 1,
                        due_date DATE DEFAULT NULL,
                        late_fee_amount DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
                        discount_pct DECIMAL(5, 2) NOT NULL DEFAULT 0.00,
                        notes VARCHAR(255) DEFAULT NULL,
                        updated_at BIGINT UNSIGNED NOT NULL,
                        is_deleted TINYINT(1) NOT NULL DEFAULT 0,
                        INDEX idx_fee_struct_period (academic_year, term_label),
                        INDEX idx_fee_struct_class (class_arm_id, academic_year, term_label),
                        INDEX idx_fee_struct_sync (updated_at)
                    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
                ");
            }

            // 2. Migrate bursary_ledger_entries to strictly single-tenant
            if (self::tableExists($pdo, 'bursary_ledger_entries')) {
                self::addColumnIfMissing($pdo, 'bursary_ledger_entries', 'invoice_no', 'VARCHAR(48) DEFAULT NULL');
                self::addColumnIfMissing($pdo, 'bursary_ledger_entries', 'due_date', 'DATE DEFAULT NULL');
                self::addColumnIfMissing($pdo, 'bursary_ledger_entries', 'fee_category', 'VARCHAR(40) DEFAULT NULL');

                // Widen payment_channel & recorded_by for paystack/mono_direct_debit webhook actors
                try {
                    $pdo->exec("ALTER TABLE `bursary_ledger_entries` MODIFY COLUMN `payment_channel` VARCHAR(32) NOT NULL DEFAULT 'cash'");
                    $pdo->exec("ALTER TABLE `bursary_ledger_entries` MODIFY COLUMN `recorded_by` VARCHAR(64) NOT NULL");
                } catch (Throwable) {}

                if (self::columnExists($pdo, 'bursary_ledger_entries', 'tenant_id')) {
                    self::dropForeignKeyIfExists($pdo, 'bursary_ledger_entries', 'fk_ledger_tenant');
                    self::dropIndexIfExists($pdo, 'bursary_ledger_entries', 'uq_tenant_receipt');
                    self::dropIndexIfExists($pdo, 'bursary_ledger_entries', 'idx_tenant_student_ledger');
                    self::dropIndexIfExists($pdo, 'bursary_ledger_entries', 'idx_tenant_ledger_sync');
                    $pdo->exec('ALTER TABLE `bursary_ledger_entries` DROP COLUMN `tenant_id`');
                }

                self::addUniqueIndexIfMissing($pdo, 'bursary_ledger_entries', 'uq_receipt_no', '(`receipt_no`)');
                self::addIndexIfMissing($pdo, 'bursary_ledger_entries', 'idx_external_reference', '(`external_reference`)');
                self::addIndexIfMissing($pdo, 'bursary_ledger_entries', 'idx_student_ledger', '(`student_id`, `created_at_ms`)');
                self::addIndexIfMissing($pdo, 'bursary_ledger_entries', 'idx_ledger_period', '(`academic_year`, `term_label`)');
                self::addIndexIfMissing($pdo, 'bursary_ledger_entries', 'idx_ledger_sync', '(`updated_at`)');
            } else {
                $pdo->exec("
                    CREATE TABLE IF NOT EXISTS bursary_ledger_entries (
                        id CHAR(36) PRIMARY KEY,
                        student_id CHAR(36) NOT NULL,
                        entry_type ENUM('debit', 'credit') NOT NULL,
                        amount DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
                        academic_year VARCHAR(20) NOT NULL,
                        term_label VARCHAR(40) NOT NULL,
                        title VARCHAR(140) NOT NULL,
                        receipt_no VARCHAR(64) DEFAULT NULL,
                        invoice_no VARCHAR(48) DEFAULT NULL,
                        due_date DATE DEFAULT NULL,
                        fee_category VARCHAR(40) DEFAULT NULL,
                        payment_channel VARCHAR(32) NOT NULL DEFAULT 'cash',
                        external_reference VARCHAR(120) DEFAULT NULL,
                        recorded_by VARCHAR(64) NOT NULL,
                        created_at_ms BIGINT UNSIGNED NOT NULL,
                        updated_at BIGINT UNSIGNED NOT NULL,
                        UNIQUE KEY uq_receipt_no (receipt_no),
                        INDEX idx_external_reference (external_reference),
                        INDEX idx_student_ledger (student_id, created_at_ms),
                        INDEX idx_ledger_period (academic_year, term_label),
                        INDEX idx_ledger_sync (updated_at)
                    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
                ");
            }

            // 3. Provision single-tenant bursary_document_templates table (strictly raw HTML)
            if (!self::tableExists($pdo, 'bursary_document_templates')) {
                $pdo->exec("
                    CREATE TABLE IF NOT EXISTS bursary_document_templates (
                        id CHAR(36) PRIMARY KEY,
                        template_type ENUM('invoice', 'receipt', 'contract') NOT NULL,
                        name VARCHAR(120) NOT NULL,
                        raw_html LONGTEXT NOT NULL,
                        is_default TINYINT(1) NOT NULL DEFAULT 0,
                        updated_by VARCHAR(64) NOT NULL DEFAULT 'system',
                        updated_at BIGINT UNSIGNED NOT NULL,
                        is_deleted TINYINT(1) NOT NULL DEFAULT 0,
                        INDEX idx_bdt_type_default (template_type, is_default, is_deleted),
                        INDEX idx_bdt_sync (updated_at)
                    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
                ");
            }

            // Seed default raw-HTML templates idempotently
            $count = (int)$pdo->query("SELECT COUNT(*) FROM bursary_document_templates")->fetchColumn();
            if ($count === 0) {
                $nowMs = (int)round(microtime(true) * 1000);
                $seedStmt = $pdo->prepare("
                    INSERT IGNORE INTO bursary_document_templates
                    (id, template_type, name, raw_html, is_default, updated_by, updated_at, is_deleted)
                    VALUES (:id, :ttype, :name, :html, 1, 'system', :now, 0)
                ");
                $seeds = [
                    ['id' => 'tpl-bursary-invoice-default-00000001',  'type' => 'invoice',  'name' => 'Standard Termly Fee Invoice',   'html' => self::DEFAULT_INVOICE_TEMPLATE_HTML],
                    ['id' => 'tpl-bursary-receipt-default-00000002',  'type' => 'receipt',  'name' => 'Official Thermal & A4 Receipt', 'html' => self::DEFAULT_RECEIPT_TEMPLATE_HTML],
                    ['id' => 'tpl-bursary-contract-default-00000003', 'type' => 'contract', 'name' => 'Tuition Payment Undertaking',   'html' => self::DEFAULT_CONTRACT_TEMPLATE_HTML],
                ];
                foreach ($seeds as $s) {
                    $seedStmt->execute([
                        ':id'    => $s['id'],
                        ':ttype' => $s['type'],
                        ':name'  => $s['name'],
                        ':html'  => $s['html'],
                        ':now'   => $nowMs,
                    ]);
                }
            }

            MigrationStampCache::markFresh($pdo, self::class, __FILE__);
            return true;
        } catch (Throwable $e) {
            error_log('Phase16SingleTenantBursaryMigrator failed: ' . $e->getMessage());
            return false;
        }
    }

    public static function columnExists(PDO $pdo, string $table, string $column): bool {
        try {
            $stmt = $pdo->prepare("SHOW COLUMNS FROM `{$table}` LIKE :col");
            $stmt->execute([':col' => $column]);
            return (bool)$stmt->fetch();
        } catch (Throwable) {
            return false;
        }
    }

    private static function tableExists(PDO $pdo, string $table): bool {
        try {
            $stmt = $pdo->prepare('SHOW TABLES LIKE :tbl');
            $stmt->execute([':tbl' => $table]);
            return (bool)$stmt->fetchColumn();
        } catch (Throwable) {
            return false;
        }
    }

    private static function addColumnIfMissing(PDO $pdo, string $table, string $column, string $definition): void {
        if (!self::columnExists($pdo, $table, $column)) {
            try {
                $pdo->exec("ALTER TABLE `{$table}` ADD COLUMN `{$column}` {$definition}");
            } catch (Throwable) {}
        }
    }

    private static function dropForeignKeyIfExists(PDO $pdo, string $table, string $fkName): void {
        try {
            $stmt = $pdo->prepare("
                SELECT CONSTRAINT_NAME
                FROM information_schema.TABLE_CONSTRAINTS
                WHERE TABLE_SCHEMA = DATABASE()
                  AND TABLE_NAME = :tbl
                  AND CONSTRAINT_NAME = :fk
                  AND CONSTRAINT_TYPE = 'FOREIGN KEY'
                LIMIT 1
            ");
            $stmt->execute([':tbl' => $table, ':fk' => $fkName]);
            if ($stmt->fetchColumn()) {
                $pdo->exec("ALTER TABLE `{$table}` DROP FOREIGN KEY `{$fkName}`");
            }
        } catch (Throwable) {}
    }

    private static function dropIndexIfExists(PDO $pdo, string $table, string $indexName): void {
        try {
            $stmt = $pdo->prepare("SHOW INDEX FROM `{$table}` WHERE Key_name = :k");
            $stmt->execute([':k' => $indexName]);
            if ($stmt->fetch()) {
                $pdo->exec("ALTER TABLE `{$table}` DROP INDEX `{$indexName}`");
            }
        } catch (Throwable) {}
    }

    private static function addIndexIfMissing(PDO $pdo, string $table, string $indexName, string $columnsExpr): void {
        try {
            $stmt = $pdo->prepare("SHOW INDEX FROM `{$table}` WHERE Key_name = :k");
            $stmt->execute([':k' => $indexName]);
            if (!$stmt->fetch()) {
                $pdo->exec("ALTER TABLE `{$table}` ADD INDEX `{$indexName}` {$columnsExpr}");
            }
        } catch (Throwable) {}
    }

    private static function addUniqueIndexIfMissing(PDO $pdo, string $table, string $indexName, string $columnsExpr): void {
        try {
            $stmt = $pdo->prepare("SHOW INDEX FROM `{$table}` WHERE Key_name = :k");
            $stmt->execute([':k' => $indexName]);
            if (!$stmt->fetch()) {
                $pdo->exec("ALTER TABLE `{$table}` ADD UNIQUE KEY `{$indexName}` {$columnsExpr}");
            }
        } catch (Throwable) {}
    }
}
