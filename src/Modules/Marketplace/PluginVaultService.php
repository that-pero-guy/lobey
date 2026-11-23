<?php
declare(strict_types=1);

namespace Lobey\Modules\Marketplace;

use Lobey\Core\CryptoVault;
use Lobey\Core\PlanEntitlementGuard;
use Lobey\Database\Phase5Migrator;
use Lobey\Database\Phase9Migrator;
use Lobey\Database\TenantDB;
use PDO;
use PDOException;
use RuntimeException;
use Throwable;

class PluginVaultService {
    private TenantDB $tenantDb;
    private string $masterKey;

    private const APP_STORE_DEFAULTS = [
        'core_directory' => [
            'icon_class'      => 'fa-solid fa-address-book',
            'developer_name'  => 'Lobey Core',
            'short_tagline'   => 'Offline-first student admissions, guardian contacts, and class arm rosters.',
            'offline_capable' => true,
            'features'        => [
                'Instant offline student admissions with STD-XXXX codes',
                'Fast local search across students, admission numbers, and guardians',
                'Multi-staff shared terminal PIN hydration via Web Crypto',
                'Automatic background delta sync when connectivity returns',
            ],
            'screenshots'     => [
                ['title' => 'Student Directory', 'caption' => 'Searchable roster with instant class arm filtering'],
                ['title' => 'Offline Admissions', 'caption' => 'Admit students with 0ms delay during internet outages'],
            ],
        ],
        'core_academics' => [
            'icon_class'      => 'fa-solid fa-book-open',
            'developer_name'  => 'Lobey Core',
            'short_tagline'   => 'Dynamic curriculum gradebooks, continuous assessments, attendance, and report cards.',
            'offline_capable' => true,
            'features'        => [
                'Dynamic CA and Exam columns mapped to your curriculum preset',
                'Live total summation, grade letter, GPA, and remark calculation',
                'One-tap daily attendance roll-call with Mark All Present',
                'Customizable per-school assessment column weights',
            ],
            'screenshots'     => [
                ['title' => 'Assessment Grid', 'caption' => 'Auto-saving CA & Exam score sheet with instant grades'],
                ['title' => 'Daily Attendance', 'caption' => 'One-tap present, absent, late, and excused logging'],
            ],
        ],
        'bursary_ledger' => [
            'icon_class'      => 'fa-solid fa-vault',
            'developer_name'  => 'Lobey Finance',
            'short_tagline'   => 'Append-only fee ledgers, bulk termly billing, and instant 0ms offline receipts.',
            'offline_capable' => true,
            'features'        => [
                'Immutable append-only debit and credit student fee ledgers',
                'One-click bulk termly billing per class arm or whole school',
                '0ms offline receipt minting with branded printable receipts',
                'Real-time billed, collected, and outstanding balance aggregation',
            ],
            'screenshots'     => [
                ['title' => 'Append-Only Ledger', 'caption' => 'Tamper-evident timeline of every debit, credit, and receipt'],
                ['title' => 'Bulk Term Billing', 'caption' => 'Configure tuition and levies and bill active students in seconds'],
            ],
        ],
        'paystack_gateway' => [
            'icon_class'      => 'fa-solid fa-credit-card',
            'developer_name'  => 'Paystack Integration',
            'short_tagline'   => 'Online fee checkout with direct split-subaccount settlement to your school bank.',
            'offline_capable' => false,
            'features'        => [
                'Direct settlement via optional Paystack Split Subaccount codes',
                'AES-256-GCM server-side encryption for secret keys (never sent to browsers)',
                'Idempotent callback verification into the bursary ledger',
                'Automatic failure recovery with offline bursary fallback',
            ],
            'screenshots'     => [
                ['title' => 'Unified Checkout', 'caption' => '3-step fee checkout with partial payment support'],
                ['title' => 'Instant Verification', 'caption' => 'Server-verified receipts credited automatically'],
            ],
        ],
        'mono_direct_debit' => [
            'icon_class'      => 'fa-solid fa-building-columns',
            'developer_name'  => 'Mono Integration',
            'short_tagline'   => 'Automated installment tuition mandates and direct debit collection.',
            'offline_capable' => false,
            'features'        => [
                'Structured 2, 3, or 4-month direct debit tuition schedules',
                'Bank account lookup and mandate authorization tracking',
                'Vaulted AES-256-GCM API credentials per school',
                'Seamless ledger reconciliation upon mandate settlement',
            ],
            'screenshots'     => [
                ['title' => 'Installment Mandates', 'caption' => 'Flexible monthly tuition debit schedules for parents'],
            ],
        ],
        'custom_smtp_mailer' => [
            'icon_class'      => 'fa-solid fa-paper-plane',
            'developer_name'  => 'Lobey Communications',
            'short_tagline'   => 'Dispatch official fee receipts and academic notices from your school domain.',
            'offline_capable' => false,
            'features'        => [
                'Custom school SMTP host, port, and username support',
                'Encrypted SMTP password storage in AES-256-GCM vault',
                'Branded transactional dispatch for receipts and notices',
                'Compatible with Google Workspace, Microsoft 365, and cPanel Mail',
            ],
            'screenshots'     => [
                ['title' => 'SMTP Vault Config', 'caption' => 'Secure school-owned email dispatch settings'],
            ],
        ],
        'teacher_portal' => [
            'icon_class'      => 'fa-solid fa-chalkboard-user',
            'developer_name'  => 'Lobey Portals',
            'short_tagline'   => 'Dedicated teacher workspace for assigned classes, daily roll-call, and grade entry.',
            'offline_capable' => true,
            'features'        => [
                'Class-scoped and subject-scoped teacher dashboard',
                'One-tap daily attendance and continuous assessment shortcuts',
                'Live grading completion tracker per assigned subject',
                'Works 100% offline with shared terminal PIN switching',
            ],
            'screenshots'     => [
                ['title' => 'Teacher Home', 'caption' => 'Assigned classes, subjects, and grading progress at a glance'],
            ],
        ],
        'student_portal' => [
            'icon_class'      => 'fa-solid fa-user-graduate',
            'developer_name'  => 'Lobey Portals',
            'short_tagline'   => 'Student self-service dashboard for grades, attendance, fees, and toggleable CBT access.',
            'offline_capable' => true,
            'features'        => [
                'Student self-service login using Admission Number or email',
                'Live Activate / Deactivate switch for Student CBT Exam Portal',
                'Termly report card viewer and attendance summary',
                'Prerequisite for CBT & Offline Exams and student fee checkout',
            ],
            'screenshots'     => [
                ['title' => 'Student Dashboard', 'caption' => 'Grades, attendance, fees, and toggleable CBT exam runner'],
            ],
        ],
        'parent_portal' => [
            'icon_class'      => 'fa-solid fa-people-roof',
            'developer_name'  => 'Lobey Portals',
            'short_tagline'   => 'Multi-child guardian dashboard for report cards, attendance tracking, and online fee payments.',
            'offline_capable' => true,
            'features'        => [
                'Single guardian account linked to multiple siblings seamlessly',
                'Real-time fee ledger, payment receipts, and online checkout support',
                'Instant attendance visibility and printable term report cards',
                'Satisfies portal prerequisite for Paystack Collections & Mono Direct Debit',
            ],
            'screenshots'     => [
                ['title' => 'Guardian Dashboard', 'caption' => 'Switch between linked children for academics and fee receipts'],
            ],
        ],
        'result_pin_checker' => [
            'icon_class'      => 'fa-solid fa-ticket',
            'developer_name'  => 'Lobey Academics',
            'short_tagline'   => 'Scratch-card style Result PIN generator, usage-capped verifier, and instant report card lookup.',
            'offline_capable' => false,
            'features'        => [
                'Batch generate scratch-card Result PINs with unique serial numbers',
                'Automatic first-use binding to student admission number with usage cap',
                'Printable A4 scratch-card sheet for school bursary distribution',
                'Instant PIN revocation and audit tracking',
            ],
            'screenshots'     => [
                ['title' => 'Result PIN Verifier', 'caption' => 'Secure Admission No. + Term + PIN lookup with instant A4 print'],
            ],
        ],
        'ai_migration_copilot' => [
            'icon_class'      => 'fa-solid fa-wand-magic-sparkles',
            'developer_name'  => 'Lobey AI',
            'short_tagline'   => 'Optional Gemini, OpenAI, or Ollama copilot for schema mapping, onboarding setup, and workspace configuration.',
            'offline_capable' => false,
            'features'        => [
                'Privacy-safe schema mapping (sends headers + masked sample rows only)',
                'Natural-language school configuration with Before/After diff & 1-click Undo',
                'AES-256-GCM encrypted Bring-Your-Own-Key vault per school',
                'Automatic offline fallback to deterministic local rules & parsers',
            ],
            'screenshots'     => [
                ['title' => 'AI Config Runner', 'caption' => 'Preview Before/After diffs and apply configurations safely'],
            ],
        ],
    ];

    private const DEFAULT_DEPENDENCIES = [
        'cbt_exams'          => ['requires_all' => ['student_portal'], 'requires_any' => []],
        'paystack_gateway'   => ['requires_all' => ['bursary_ledger'], 'requires_any' => ['parent_portal', 'student_portal']],
        'mono_direct_debit'  => ['requires_all' => ['bursary_ledger'], 'requires_any' => ['parent_portal', 'student_portal']],
        'teacher_portal'     => ['requires_all' => ['core_academics'], 'requires_any' => []],
        'student_portal'     => ['requires_all' => ['core_academics'], 'requires_any' => []],
        'parent_portal'      => ['requires_all' => ['core_directory'], 'requires_any' => []],
        'result_pin_checker' => ['requires_all' => ['core_academics'], 'requires_any' => []],
    ];

    public function __construct(TenantDB $tenantDb, string $masterKey) {
        $this->tenantDb = $tenantDb;
        $this->masterKey = $masterKey;
    }

    public function getTenantPlanInfo(): array {
        $pdo = $this->tenantDb->getPdo();
        $tid = $this->tenantDb->getTenantId();
        $entitlement = PlanEntitlementGuard::evaluateAndEnforce($pdo, $tid);

        $sql = "
            SELECT p.*
            FROM tenants t
            JOIN subscription_plans p ON t.plan_slug = p.slug
            WHERE t.id = :tid
            LIMIT 1
        ";

        try {
            $stmt = $pdo->prepare($sql);
            $stmt->execute([':tid' => $tid]);
            $plan = $stmt->fetch();
        } catch (PDOException $e) {
            if (in_array((string)$e->getCode(), ['42S02', '42S22'], true) && Phase5Migrator::ensure($pdo)) {
                $stmt = $pdo->prepare($sql);
                $stmt->execute([':tid' => $tid]);
                $plan = $stmt->fetch();
            } else {
                $plan = [
                    'slug'            => $entitlement['subscribed_plan_slug'],
                    'name'            => $entitlement['subscribed_plan_name'],
                    'highlights_json' => '[]',
                ];
            }
        }

        if (!$plan) {
            throw new RuntimeException('Active subscription plan not found.');
        }

        // Enforce effective allowed modules (falls back to baseline/starter when plan is expired)
        $plan['allowed_modules'] = $entitlement['allowed_modules'];
        $plan['subscribed_allowed_modules'] = $entitlement['subscribed_allowed_modules'];
        $plan['subscribed_plan_slug'] = $entitlement['subscribed_plan_slug'];
        $plan['subscribed_plan_name'] = $entitlement['subscribed_plan_name'];
        $plan['effective_plan_slug'] = $entitlement['effective_plan_slug'];
        $plan['effective_plan_name'] = $entitlement['effective_plan_name'];
        $plan['plan_expires_at'] = $entitlement['plan_expires_at'];
        $plan['is_expired'] = $entitlement['is_expired'];
        $plan['plan_status'] = $entitlement['plan_status'];
        $plan['days_remaining'] = $entitlement['days_remaining'];
        $plan['revoked_modules'] = $entitlement['revoked_modules'];
        $plan['highlights'] = json_decode($plan['highlights_json'] ?? '[]', true) ?: [];
        return $plan;
    }

    public function listCatalogForTenant(): array {
        $pdo = $this->tenantDb->getPdo();
        Phase9Migrator::ensure($pdo);
        PlanEntitlementGuard::ensureSchema($pdo);
        $tid = $this->tenantDb->getTenantId();
        $plan = $this->getTenantPlanInfo();
        $allowedSlugs = $plan['allowed_modules'];

        $richSql = "
            SELECT m.slug, m.name, m.category, m.icon_class, m.developer_name,
                   m.short_tagline, m.long_description, m.features_json, m.screenshots_json, m.offline_capable,
                   m.description, m.is_core_mandatory, m.min_plan_slug, m.config_fields_schema, m.dependencies_json, m.version,
                   tm.id AS installation_id,
                   tm.is_enabled,
                   tm.revoked_reason,
                   tm.revoked_at,
                   tm.public_settings,
                   CASE WHEN tm.encrypted_credentials IS NOT NULL AND tm.encrypted_credentials != '' THEN 1 ELSE 0 END AS has_secrets
            FROM marketplace_modules m
            LEFT JOIN tenant_modules tm ON tm.module_slug = m.slug AND tm.tenant_id = :tid
            ORDER BY m.is_core_mandatory DESC, m.category ASC, m.name ASC
        ";

        $baseSql = "
            SELECT m.slug, m.name, m.category,
                   m.description, m.is_core_mandatory, m.min_plan_slug, m.config_fields_schema, m.version,
                   tm.id AS installation_id,
                   tm.is_enabled,
                   NULL AS revoked_reason,
                   NULL AS revoked_at,
                   tm.public_settings,
                   CASE WHEN tm.encrypted_credentials IS NOT NULL AND tm.encrypted_credentials != '' THEN 1 ELSE 0 END AS has_secrets
            FROM marketplace_modules m
            LEFT JOIN tenant_modules tm ON tm.module_slug = m.slug AND tm.tenant_id = :tid
            ORDER BY m.is_core_mandatory DESC, m.category ASC, m.name ASC
        ";

        try {
            $stmt = $pdo->prepare($richSql);
            $stmt->execute([':tid' => $tid]);
            $rows = $stmt->fetchAll();
        } catch (PDOException $e) {
            if (in_array((string)$e->getCode(), ['42S02', '42S22'], true) && Phase5Migrator::ensure($pdo)) {
                Phase9Migrator::ensure($pdo);
                PlanEntitlementGuard::ensureSchema($pdo);
                try {
                    $stmt = $pdo->prepare($richSql);
                    $stmt->execute([':tid' => $tid]);
                    $rows = $stmt->fetchAll();
                } catch (PDOException) {
                    $stmt = $pdo->prepare($baseSql);
                    $stmt->execute([':tid' => $tid]);
                    $rows = $stmt->fetchAll();
                }
            } else {
                $stmt = $pdo->prepare($baseSql);
                $stmt->execute([':tid' => $tid]);
                $rows = $stmt->fetchAll();
            }
        }

        $hierarchy = PlanEntitlementGuard::getPlanHierarchy($pdo);
        $nameBySlug = [];
        $installedSet = [];
        foreach ($rows as &$row) {
            $slug = (string)$row['slug'];
            $nameBySlug[$slug] = (string)$row['name'];
            $fallback = self::APP_STORE_DEFAULTS[$slug] ?? [
                'icon_class'      => 'fa-solid fa-cube',
                'developer_name'  => 'Lobey Core',
                'short_tagline'   => (string)($row['description'] ?? ''),
                'offline_capable' => true,
                'features'        => [],
                'screenshots'     => [],
            ];

            $rawSchema = json_decode($row['config_fields_schema'] ?? '[]', true);
            $row['config_fields_schema'] = is_array($rawSchema) && array_is_list($rawSchema) ? $rawSchema : [];
            $row['public_settings'] = json_decode($row['public_settings'] ?? '{}', true) ?: [];
            $minSlug = strtolower(trim((string)($row['min_plan_slug'] ?? 'starter')));
            $row['min_plan_slug'] = $minSlug;
            $row['is_core_mandatory'] = (int)$row['is_core_mandatory'] === 1;
            $row['min_plan_rank'] = $row['is_core_mandatory'] ? 1 : ($hierarchy[$minSlug]['rank'] ?? 1);
            $row['min_plan_name'] = $row['is_core_mandatory']
                ? 'All Tiers'
                : ($hierarchy[$minSlug]['name'] ?? ucfirst($minSlug));
            $row['has_secrets'] = (int)$row['has_secrets'] === 1;
            $row['is_unlocked_by_plan'] = in_array($slug, $allowedSlugs, true) || $row['is_core_mandatory'];
            $row['is_installed'] = $row['is_unlocked_by_plan'] && $row['installation_id'] !== null && (int)$row['is_enabled'] === 1;
            $row['revoked_reason'] = !empty($row['revoked_reason']) ? (string)$row['revoked_reason'] : null;
            $row['revoked_at'] = !empty($row['revoked_at']) ? (string)$row['revoked_at'] : null;
            $row['is_revoked_by_expiry'] = !$row['is_installed'] && !$row['is_unlocked_by_plan'] && $row['revoked_reason'] === 'plan_expired';
            $row['is_revoked'] = !$row['is_installed'] && $row['revoked_reason'] !== null;
            $row['can_uninstall'] = !$row['is_core_mandatory'] && ($row['is_installed'] || $row['installation_id'] !== null);
            if ($row['is_installed'] || $row['is_core_mandatory']) {
                $installedSet[$slug] = true;
            }

            $parsedDeps = json_decode((string)($row['dependencies_json'] ?? '{}'), true);
            $defaultDeps = self::DEFAULT_DEPENDENCIES[$slug] ?? ['requires_all' => [], 'requires_any' => []];
            $reqAll = is_array($parsedDeps['requires_all'] ?? null) ? array_values($parsedDeps['requires_all']) : $defaultDeps['requires_all'];
            $reqAny = is_array($parsedDeps['requires_any'] ?? null) ? array_values($parsedDeps['requires_any']) : $defaultDeps['requires_any'];
            $row['dependencies'] = [
                'requires_all' => $reqAll,
                'requires_any' => $reqAny,
            ];

            $row['icon_class'] = !empty($row['icon_class']) && $row['icon_class'] !== 'fa-solid fa-cube'
                ? $row['icon_class']
                : $fallback['icon_class'];
            $row['developer_name'] = !empty($row['developer_name']) && $row['developer_name'] !== 'Lobey Core'
                ? $row['developer_name']
                : $fallback['developer_name'];
            $row['short_tagline'] = !empty($row['short_tagline']) ? $row['short_tagline'] : $fallback['short_tagline'];
            $row['long_description'] = !empty($row['long_description']) ? $row['long_description'] : ($row['description'] ?? $fallback['short_tagline']);

            $parsedFeatures = json_decode($row['features_json'] ?? '[]', true);
            $row['features'] = (!empty($parsedFeatures) && is_array($parsedFeatures)) ? $parsedFeatures : $fallback['features'];

            $parsedShots = json_decode($row['screenshots_json'] ?? '[]', true);
            $row['screenshots'] = (!empty($parsedShots) && is_array($parsedShots)) ? $parsedShots : $fallback['screenshots'];

            $row['offline_capable'] = isset($row['offline_capable'])
                ? ((int)$row['offline_capable'] === 1 && $fallback['offline_capable'])
                : (bool)$fallback['offline_capable'];
        }
        unset($row);

        // Second pass: evaluate live dependency_status & active dependents for every app
        foreach ($rows as &$row) {
            $slug = (string)$row['slug'];
            $reqAll = $row['dependencies']['requires_all'];
            $reqAny = $row['dependencies']['requires_any'];

            $missingAll = [];
            foreach ($reqAll as $depSlug) {
                if (empty($installedSet[$depSlug])) {
                    $missingAll[] = ['slug' => $depSlug, 'name' => $nameBySlug[$depSlug] ?? $depSlug];
                }
            }

            $anyMet = empty($reqAny);
            foreach ($reqAny as $depSlug) {
                if (!empty($installedSet[$depSlug])) {
                    $anyMet = true;
                    break;
                }
            }
            $missingAny = [];
            if (!$anyMet) {
                foreach ($reqAny as $depSlug) {
                    $missingAny[] = ['slug' => $depSlug, 'name' => $nameBySlug[$depSlug] ?? $depSlug];
                }
            }

            // Active dependents that would break if $slug is disabled
            $dependentsActive = [];
            foreach ($rows as $other) {
                if ($other['slug'] === $slug || !$other['is_installed']) continue;
                $oAll = $other['dependencies']['requires_all'] ?? [];
                $oAny = $other['dependencies']['requires_any'] ?? [];
                if (in_array($slug, $oAll, true)) {
                    $dependentsActive[] = ['slug' => $other['slug'], 'name' => $other['name']];
                } elseif (in_array($slug, $oAny, true)) {
                    $otherInstalledOptions = array_filter($oAny, static fn($s) => $s !== $slug && !empty($installedSet[$s]));
                    if (empty($otherInstalledOptions)) {
                        $dependentsActive[] = ['slug' => $other['slug'], 'name' => $other['name']];
                    }
                }
            }

            $row['dependency_status'] = [
                'satisfied'         => empty($missingAll) && empty($missingAny),
                'missing_all'       => $missingAll,
                'missing_any'       => $missingAny,
                'dependents_active' => $dependentsActive,
            ];
        }
        unset($row);

        return $rows;
    }

    public function saveModuleConfig(string $slug, bool $isEnabled, array $publicSettings, array $newSecrets, bool $autoInstallDependencies = false): void {
        $plan = $this->getTenantPlanInfo();
        $catalog = $this->listCatalogForTenant();
        $bySlug = [];
        foreach ($catalog as $item) {
            $bySlug[$item['slug']] = $item;
        }
        $target = $bySlug[$slug] ?? null;

        if (!$target) {
            throw new RuntimeException("App '{$slug}' was not found in the marketplace catalog.", 404);
        }

        if (!$isEnabled && !empty($target['is_core_mandatory'])) {
            throw new RuntimeException("Core system app '{$target['name']}' is mandatory and cannot be disabled.", 403);
        }

        if ($isEnabled && empty($target['is_core_mandatory']) && !in_array($slug, $plan['allowed_modules'], true)) {
            if (!empty($plan['is_expired'])) {
                throw new RuntimeException(
                    "Your '{$plan['subscribed_plan_name']}' plan expired. Access to '{$target['name']}' is revoked until you renew your plan.",
                    403
                );
            }
            throw new RuntimeException(
                "Your current '{$plan['effective_plan_name']}' plan does not include '{$target['name']}'. Please upgrade your plan first.",
                403
            );
        }

        if ($target) {
            $depStatus = $target['dependency_status'] ?? ['satisfied' => true, 'missing_all' => [], 'missing_any' => [], 'dependents_active' => []];

            if ($isEnabled && !$depStatus['satisfied']) {
                if ($autoInstallDependencies) {
                    // Auto-install unlocked prerequisites in order
                    foreach ($depStatus['missing_all'] as $dep) {
                        $depItem = $bySlug[$dep['slug']] ?? null;
                        if (!$depItem || !$depItem['is_unlocked_by_plan']) {
                            throw new RuntimeException("Required dependency '{$dep['name']}' requires a plan upgrade before installing {$target['name']}.", 403);
                        }
                        $defaults = $dep['slug'] === 'student_portal' ? ['cbt_portal_enabled' => true, 'allow_report_download' => true] : [];
                        $this->saveModuleConfig($dep['slug'], true, $defaults, [], true);
                    }
                    if (!empty($depStatus['missing_any'])) {
                        $installedOne = false;
                        foreach ($depStatus['missing_any'] as $dep) {
                            $depItem = $bySlug[$dep['slug']] ?? null;
                            if ($depItem && $depItem['is_unlocked_by_plan']) {
                                $defaults = $dep['slug'] === 'student_portal'
                                    ? ['cbt_portal_enabled' => true, 'allow_report_download' => true]
                                    : ['allow_online_fee_payment' => true, 'show_attendance_alerts' => true];
                                $this->saveModuleConfig($dep['slug'], true, $defaults, [], true);
                                $installedOne = true;
                                break;
                            }
                        }
                        if (!$installedOne) {
                            $names = implode(' or ', array_column($depStatus['missing_any'], 'name'));
                            throw new RuntimeException("{$target['name']} requires {$names} to be installed first.", 422);
                        }
                    }
                } else {
                    $parts = [];
                    if (!empty($depStatus['missing_all'])) {
                        $parts[] = implode(' and ', array_column($depStatus['missing_all'], 'name'));
                    }
                    if (!empty($depStatus['missing_any'])) {
                        $parts[] = implode(' or ', array_column($depStatus['missing_any'], 'name'));
                    }
                    throw new RuntimeException(
                        "{$target['name']} requires " . implode(' plus ', $parts) . " to be installed and active first.",
                        422
                    );
                }
            }

            if (!$isEnabled && !empty($depStatus['dependents_active'])) {
                $depNames = implode(', ', array_column($depStatus['dependents_active'], 'name'));
                throw new RuntimeException(
                    "Cannot disable {$target['name']} while dependent app(s) are active: {$depNames}. Disable those app(s) first.",
                    422
                );
            }
        }

        // Preserve existing public settings when only a partial update is sent
        $existingPub = $target['public_settings'] ?? [];
        if ($slug === 'student_portal' && !array_key_exists('cbt_portal_enabled', $publicSettings) && !array_key_exists('cbt_portal_enabled', $existingPub)) {
            $publicSettings['cbt_portal_enabled'] = true;
        }
        $mergedPublic = array_merge($existingPub, $publicSettings);

        $pdo = $this->tenantDb->getPdo();
        $tid = $this->tenantDb->getTenantId();
        PlanEntitlementGuard::ensureSchema($pdo);

        // Merge with any previously saved secrets so blank password inputs don't wipe existing keys
        $existingSecrets = $this->getDecryptedSecrets($slug);
        foreach ($newSecrets as $k => $v) {
            if ($v !== null && $v !== '') {
                $existingSecrets[$k] = $v;
            }
        }

        $encryptedPayload = !empty($existingSecrets)
            ? CryptoVault::encryptJson($existingSecrets, $this->masterKey)
            : null;

        $nowMs = (int)round(microtime(true) * 1000);
        try {
            $stmt = $pdo->prepare("
                INSERT INTO tenant_modules (id, tenant_id, module_slug, is_enabled, revoked_reason, revoked_at, public_settings, encrypted_credentials, updated_at)
                VALUES (UUID(), :tid, :slug, :enabled, NULL, NULL, :pub, :enc, :now)
                ON DUPLICATE KEY UPDATE
                    is_enabled = VALUES(is_enabled),
                    revoked_reason = NULL,
                    revoked_at = NULL,
                    public_settings = VALUES(public_settings),
                    encrypted_credentials = COALESCE(VALUES(encrypted_credentials), encrypted_credentials),
                    updated_at = VALUES(updated_at)
            ");
            $stmt->execute([
                ':tid'     => $tid,
                ':slug'    => $slug,
                ':enabled' => $isEnabled ? 1 : 0,
                ':pub'     => json_encode($mergedPublic, JSON_UNESCAPED_SLASHES),
                ':enc'     => $encryptedPayload,
                ':now'     => $nowMs,
            ]);
        } catch (Throwable) {
            $stmt = $pdo->prepare("
                INSERT INTO tenant_modules (id, tenant_id, module_slug, is_enabled, public_settings, encrypted_credentials, updated_at)
                VALUES (UUID(), :tid, :slug, :enabled, :pub, :enc, :now)
                ON DUPLICATE KEY UPDATE
                    is_enabled = VALUES(is_enabled),
                    public_settings = VALUES(public_settings),
                    encrypted_credentials = COALESCE(VALUES(encrypted_credentials), encrypted_credentials),
                    updated_at = VALUES(updated_at)
            ");
            $stmt->execute([
                ':tid'     => $tid,
                ':slug'    => $slug,
                ':enabled' => $isEnabled ? 1 : 0,
                ':pub'     => json_encode($mergedPublic, JSON_UNESCAPED_SLASHES),
                ':enc'     => $encryptedPayload,
                ':now'     => $nowMs,
            ]);
        }
    }

    /**
     * Uninstall an optional marketplace app from this tenant.
     * - Blocks core mandatory apps (403).
     * - Optionally cascades uninstall to active dependent apps when $cascadeDependents = true.
     * - When $purgeConfig = true (default), deletes the tenant_modules row (including vaulted API secrets)
     *   while preserving all historical school records (students, ledgers, exams).
     * - When $purgeConfig = false, disables the app and clears revocation flags while keeping vaulted settings.
     */
    public function uninstallModule(string $slug, bool $purgeConfig = true, bool $cascadeDependents = false): array {
        $pdo = $this->tenantDb->getPdo();
        $tid = $this->tenantDb->getTenantId();
        PlanEntitlementGuard::ensureSchema($pdo);

        $catalog = $this->listCatalogForTenant();
        $bySlug = [];
        foreach ($catalog as $item) {
            $bySlug[$item['slug']] = $item;
        }
        $target = $bySlug[$slug] ?? null;

        if (!$target) {
            throw new RuntimeException("App '{$slug}' was not found in the marketplace catalog.", 404);
        }
        if (!empty($target['is_core_mandatory'])) {
            throw new RuntimeException("Core system app '{$target['name']}' is mandatory and cannot be uninstalled.", 403);
        }

        $dependentsActive = $target['dependency_status']['dependents_active'] ?? [];
        $uninstalledSlugs = [];

        if (!empty($dependentsActive)) {
            if (!$cascadeDependents) {
                $depNames = implode(', ', array_column($dependentsActive, 'name'));
                throw new RuntimeException(
                    "Cannot uninstall {$target['name']} while dependent app(s) are installed: {$depNames}. Uninstall those first or choose cascade uninstall.",
                    422
                );
            }
            foreach ($dependentsActive as $dep) {
                $childRes = $this->uninstallModule((string)$dep['slug'], $purgeConfig, true);
                foreach ($childRes['uninstalled_slugs'] as $s) {
                    if (!in_array($s, $uninstalledSlugs, true)) {
                        $uninstalledSlugs[] = $s;
                    }
                }
            }
        }

        if ($purgeConfig) {
            $del = $pdo->prepare("DELETE FROM tenant_modules WHERE tenant_id = :tid AND module_slug = :slug");
            $del->execute([':tid' => $tid, ':slug' => $slug]);
        } else {
            $nowMs = (int)round(microtime(true) * 1000);
            try {
                $upd = $pdo->prepare("
                    UPDATE tenant_modules
                    SET is_enabled = 0, revoked_reason = NULL, revoked_at = NULL, updated_at = :now
                    WHERE tenant_id = :tid AND module_slug = :slug
                ");
                $upd->execute([':now' => $nowMs, ':tid' => $tid, ':slug' => $slug]);
            } catch (Throwable) {
                $upd = $pdo->prepare("
                    UPDATE tenant_modules
                    SET is_enabled = 0, updated_at = :now
                    WHERE tenant_id = :tid AND module_slug = :slug
                ");
                $upd->execute([':now' => $nowMs, ':tid' => $tid, ':slug' => $slug]);
            }
        }

        $uninstalledSlugs[] = $slug;

        return [
            'slug'              => $slug,
            'name'              => (string)$target['name'],
            'purged_config'     => $purgeConfig,
            'uninstalled_slugs' => array_values(array_unique($uninstalledSlugs)),
        ];
    }

    public function getDecryptedSecrets(string $slug): array {
        $pdo = $this->tenantDb->getPdo();
        $tid = $this->tenantDb->getTenantId();

        $stmt = $pdo->prepare("SELECT encrypted_credentials FROM tenant_modules WHERE tenant_id = :tid AND module_slug = :slug LIMIT 1");
        $stmt->execute([':tid' => $tid, ':slug' => $slug]);
        $row = $stmt->fetch();

        if (!$row || empty($row['encrypted_credentials'])) {
            return [];
        }

        return CryptoVault::decryptJson($row['encrypted_credentials'], $this->masterKey);
    }

    public function getPublicSettings(string $slug): array {
        $pdo = $this->tenantDb->getPdo();
        $tid = $this->tenantDb->getTenantId();

        $stmt = $pdo->prepare("SELECT public_settings FROM tenant_modules WHERE tenant_id = :tid AND module_slug = :slug AND is_enabled = 1 LIMIT 1");
        $stmt->execute([':tid' => $tid, ':slug' => $slug]);
        $row = $stmt->fetch();

        return $row ? (json_decode($row['public_settings'] ?? '{}', true) ?: []) : [];
    }
}
