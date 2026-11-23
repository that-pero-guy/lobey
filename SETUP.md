# Lobey OS — Deployment, Wildcard Subdomains & End-to-End Verification Guide

Zero-build multi-tenant, local-first School Operating System PWA built with **Vanilla PHP 8.2 - 8.5+**, **MySQL 8 / MariaDB**, **Bootstrap 5.3**, **Font Awesome 6**, and **Vanilla ES Modules + Dexie.js**.

> **CI/CD & Environments**: Full GitHub Actions pipelines and separate Development/Production setups are documented in [CI_CD_ENVIRONMENTS.md](CI_CD_ENVIRONMENTS.md).

---

## 1. Local XAMPP Setup (Wildcard Subdomains)

### A. Apache VirtualHost (`C:\xampp\apache\conf\extra\httpd-vhosts.conf`)
Point `DocumentRoot` directly to `lobey/public/` so `.htaccess` enforces extensionless routing and blocks direct `.php` requests:

```apache
<VirtualHost *:80>
    ServerName lobey.local
    ServerAlias *.lobey.local
    DocumentRoot "C:/xampp/htdocs/lobey/public"

    <Directory "C:/xampp/htdocs/lobey/public">
        Options -Indexes +FollowSymLinks
        AllowOverride All
        Require all granted
    </Directory>
</VirtualHost>
```

### B. Apache SSL VirtualHost (`C:\xampp\apache\conf\extra\httpd-vhosts.conf`)
Point port 443 with wildcard SSL certificates generated for `lobey.local` and `*.lobey.local`:

```apache
<VirtualHost *:443>
    ServerName lobey.local
    ServerAlias *.lobey.local localhost 127.0.0.1
    DocumentRoot "C:/xampp/htdocs/lobey/public"

    SSLEngine on
    SSLCertificateFile "C:/xampp/apache/conf/ssl.crt/lobey.crt"
    SSLCertificateKeyFile "C:/xampp/apache/conf/ssl.key/lobey.key"

    <Directory "C:/xampp/htdocs/lobey/public">
        Options -Indexes +FollowSymLinks
        AllowOverride All
        Require all granted
    </Directory>
</VirtualHost>
```

### C. Installing & Trusting the SSL Certificate in Windows
The RSA 2048-bit wildcard certificate (`C:\xampp\apache\conf\ssl.crt\lobey.crt`) covers `lobey.local`, `*.lobey.local`, `localhost`, and `127.0.0.1` for 10 years (until 2036). To eliminate browser security warnings:

1. **GUI Method (Recommended)**:
   - Navigate to `C:\xampp\apache\conf\ssl.crt\` in File Explorer and double-click `lobey.crt`.
   - Click **Install Certificate...**
   - Select **Current User** (or **Local Machine** if admin), then click **Next**.
   - Choose **Place all certificates in the following store** and click **Browse...**.
   - Select **Trusted Root Certification Authorities** and click **OK**.
   - Click **Next** -> **Finish** -> Click **Yes** on the Windows Security Warning dialog.

2. **PowerShell Administrator Command**:
   ```powershell
   Import-Certificate -FilePath "C:\xampp\apache\conf\ssl.crt\lobey.crt" -CertStoreLocation Cert:\LocalMachine\Root
   ```

### D. Windows Hosts File (`C:\Windows\System32\drivers\etc\hosts`)
Add the platform root and any local test school subdomains:

```text
127.0.0.1   lobey.local
127.0.0.1   www.lobey.local
127.0.0.1   admin.lobey.local
127.0.0.1   westwood.lobey.local
127.0.0.1   bca.lobey.local
```

Restart **Apache** and **MySQL** in the XAMPP Control Panel.

---

## 2. Production cPanel Setup (`*.lobey.app`)

1. **DNS A-Record**: Create an `A` record for `@` (`lobey.app`) and wildcard `*` (`*.lobey.app`) pointing to your cPanel server IP.
2. **cPanel Subdomain**: Create a wildcard subdomain `*` with Document Root pointed directly to `lobey/public`.
3. **Environment (`.env`)**: Update `APP_BASE_DOMAIN=lobey.app`, production MySQL credentials, and generate a strong 64-char hex `APP_MASTER_KEY`:
   ```bash
   php -r "echo bin2hex(random_bytes(32)) . PHP_EOL;"
   ```
4. **SSL**: Issue a wildcard SSL certificate (Let's Encrypt / AutoSSL) for `lobey.app` and `*.lobey.app`. `public/.htaccess` automatically enforces HTTPS 301 redirects, HSTS, CSP, `X-Frame-Options: DENY`, and `X-Content-Type-Options: nosniff` on non-local hosts.
5. **Payment Webhooks**: Configure your school's Paystack webhook URL to `https://{subdomain}.lobey.app/api/v1/webhooks/paystack` (`X-Paystack-Signature` HMAC-SHA512 verified) and Mono webhook URL to `https://{subdomain}.lobey.app/api/v1/webhooks/mono`.
6. **Automated Server Backups & Maintenance (cPanel Cron Jobs)**:
   Configure the nightly disaster recovery backup and daily hygiene tasks in cPanel Cron Jobs:
   ```cron
   # Automated Dual-Layer Backup Engine (Nightly at 2:00 AM)
   0 2 * * * /usr/local/bin/php /home/YOUR_CPANEL_USER/lobey/cron/backup_engine.php >/dev/null 2>&1

   # Platform Maintenance & Stale Data Cleanup (Daily at 3:00 AM)
   0 3 * * * /usr/local/bin/php /home/YOUR_CPANEL_USER/lobey/cron/maintenance.php >/dev/null 2>&1
   ```
   - **Backup Engine**: Generates compressed global `lobey_os.sql.gz` snapshots via `mysqldump` and native PHP chunked per-tenant `{school_slug}_backup.json.gz` archives with strict 7-day daily, 4-week weekly, and 3-month monthly retention rotation.
   - **Maintenance Engine**: Prunes expired support sessions, unlinks temporary export files in `lobey/storage/temp/` older than 24h, and truncates `sync_mutations_log` older than 30 days. See `cron/README.md` for full options.

---

## 3. Sequential MySQL Database Migrations

Import the migration scripts in order (or import `database/lobey_os_schema.sql` followed by `phase6_schema.sql` and `phase7_schema.sql` on a fresh database):

```bash
mysql -u root < database/phase1_schema.sql
mysql -u root < database/phase2_schema.sql
mysql -u root < database/phase3_schema.sql
mysql -u root < database/phase4_schema.sql
mysql -u root < database/phase5_schema.sql
mysql -u root < database/phase6_schema.sql
mysql -u root < database/phase7_schema.sql
```

> **Note**: `Lobey\Database\Phase5Migrator` and `Lobey\Database\Phase7Migrator` automatically provision missing Phase 5–7 tables (`subscription_plans`, `report_card_remarks`, `cbt_exams`, `cbt_attempts`, `auth_rate_limits`, `payment_webhook_events`, and the `cbt_exams` App Store listing) on first request.

---

## 4. End-to-End Verification Checklist

1. **Superadmin Provisioning & Verification Gate**:
   - Visit `http://lobey.local/register` and register a new school (leave immediate activation unchecked so status is `pending_review`).
   - Confirm visiting `http://{subdomain}.lobey.local` returns **HTTP 403** with the awaiting-verification screen and status tracker link.
   - Approve the school at `http://lobey.local/admin`.
2. **Shared Terminal Offline PIN & Sync**:
   - Visit `http://{subdomain}.lobey.local/login` while online so Dexie.js hydrates `tenants`, `staff_terminals`, and workspace snapshots.
   - Switch browser DevTools Network tab to **Offline**.
   - Unlock the terminal with your 4–6 digit Offline PIN (verified locally via Web Crypto `SHA-256(tenant_id + ':' + pin)`).
   - Admit a student (`STD-0001`), configure Sections & Promotion Mapping Matrix (`/sections`), record continuous assessment scores & attendance (`/academics`), and issue an offline fee receipt (`/checkout` or `/bursary`).
3. **Plan Upgrade, AES-256-GCM Marketplace Vault & Sync Flush**:
   - Re-enable online connectivity in DevTools and watch the `SyncStatusBar` flush queued offline mutations cleanly via `POST /api/v1/sync` with a deduplicated summary toast.
   - Open **Settings → Subscription & Plan** (`/settings?tab=plan`) and switch from **Starter** to **Growth**.
   - Open **Marketplace** (`/marketplace`) and verify `bursary_ledger` and `paystack_gateway` unlock immediately.
   - Save Paystack credentials (encrypted at rest via `AES-256-GCM` in `tenant_modules.encrypted_credentials`, never returned to the browser).
   - Upload a school crest in **Settings → Document & Receipt Branding** and print an official receipt offline to verify the letterhead, address, and signatory block.


---

## 5. Autonomous Educational AI Engine & Real-Time Token Gating

Lobey OS features a versatile educational AI engine (`Lobey\Core\AIEducationalEngine`) powered by Google Gemini 2.5 Flash / OpenAI models with a native deep pedagogical fallback.

### A. Capabilities & Operational Endpoints
1. **Student Report Card Remarks (`POST /api/v1/ai/generate-remarks`)**:
   Generates individualized, constructive form teacher remarks, principal commendations, conduct summaries, and next-term learning goals based on continuous assessment scores, class averages, and attendance.
2. **CBT Exam & Quiz Question Generator (`POST /api/v1/ai/generate-cbt-questions`)**:
   Synthesizes national curriculum (WAEC, NECO, Cambridge) multiple-choice questions with 4 distinct options (A–D), correct answer key, Bloom taxonomy classification, and step-by-step explanatory notes.
3. **Executive School Diagnostics & SWOT (`POST /api/v1/ai/executive-insights`)**:
   Performs live telemetry audits across enrolled students, class arms, bursary fee invoices, actual cash collections, outstanding debtor balances, and schoolwide continuous assessment pass rates.
4. **Conversational Policy Consultant & Assistant (`POST /api/v1/ai/chat`)**:
   Serves as an articulate pedagogical advisor for school owners, answering operational queries, grading matrix designs, lesson plan advice, and platform configuration questions.
5. **Workspace Configuration Planner (`POST /api/v1/ai/configure/plan`)**:
   Formulates cryptographic Before -> After configuration diffs from natural language or uploaded school files without mutating live database state until approved.

### B. Strict Real-Time Token Gating (`ai_usage` Ledger)
- **Token Deduction**: Every AI operation deducts tokens from the tenant's atomic ledger in MySQL (`ai_usage`).
- **Quota Enforcement**: If `tokens_remaining < required_tokens`, the engine rejects the request with **HTTP 400 (`AI token quota exhausted – purchase more tokens.`)** and logs an immutable audit event in `audit_log`.
- **Live UI Balance Badge**: The AI Copilot header badge synchronizes live after every operation using `tokens_remaining` returned in the response payload.
- **Paystack Token Packs**: Schools recharge tokens directly via the platform Paystack drawer (`Starter: 500`, `Growth: 2,000`, `Enterprise: 10,000`).
