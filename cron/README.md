# Lobey OS — Cron Job Architecture & CLI Automation Guide

Lobey OS incorporates automated background engines built to run under standard cPanel and Linux cron schedulers, guaranteeing **data disaster recovery**, **strict tenant isolation**, **resource safety on shared hosting**, and **NDPA/GDPR compliance**.

---

## 1. Security Architecture & CLI Enforcement

Every script within the `cron/` directory hard-codes an immutable CLI execution guard:

```php
if (php_sapi_name() !== 'cli') {
    http_response_code(403);
    exit("Unauthorized\n");
}
```

### Why this matters:
- If a web server misconfiguration or directory exposure occurs, attempts to trigger the backup engine or maintenance scripts via an HTTP GET/POST request (e.g. `https://school.lobey.app/cron/backup_engine.php`) are immediately aborted with **HTTP 403 Unauthorized**.
- Execution requires direct shell invocation by the server operating system.

### Runtime Memory & Execution Buffers:
To safeguard execution on restrictive shared hosting environments, both engines automatically expand resource bounds:

```php
if (function_exists('set_time_limit')) {
    @set_time_limit(0);
}
@ini_set('memory_limit', '512M');
```

---

## 2. Automated Enterprise Backup Engine (`cron/backup_engine.php`)

### Dual-Layer Backup Strategy:
1. **Layer 1: Global Database Snapshot (`mysqldump`)**
   - Automatically detects whether `shell_exec` and `mysqldump` are permitted by the host.
   - When available, generates a full, compressed `lobey_os.sql.gz` snapshot of the entire multi-tenant database using InnoDB-optimized flags (`--single-transaction --quick --skip-lock-tables`).
   - If `shell_exec` is disabled (common on rigid shared hosting), the script logs the status gracefully and relies on Layer 2.

2. **Layer 2: Native PHP Chunked Per-Tenant JSON Snapshots (Fallback & Portability)**
   - Queries all verified and active institutions from the `tenants` table.
   - Streams every tenant table (`students`, `assessments`, `bursary_ledger_entries`, `class_arms`, `fee_structures`, etc.) strictly isolated by `tenant_id`.
   - Employs a low-memory chunked fetch (streaming 500 records per query batch) piped directly into a native GZIP stream (`gzopen` / `gzwrite`).
   - Produces compressed `{school_slug}_backup.json.gz` archives with **peak RAM consumption under 16 MB** even for tens of thousands of continuous assessment entries.
   - All secret columns (`password_hash`, `offline_pin_hash`, `encrypted_credentials`, etc.) are stripped.

3. **Layer 3: GFS (Grandfather-Father-Son) Retention Rotation**
   Backups are stored outside the public webroot in `lobey/backups/` and organized into three rotation tiers:
   - **Daily Tier** (`backups/daily/YYYY-MM-DD/`): Retained for **7 days**. Older daily folders are automatically deleted with `unlink()`.
   - **Weekly Tier** (`backups/weekly/YYYY-MM-DD/`): Checkpointed every Sunday and retained for **4 weeks (28 days)**.
   - **Monthly Tier** (`backups/monthly/YYYY-MM-DD/`): Checkpointed on the 1st of every month and retained for **3 months (90 days)**.
   - Prevents disk space exhaustion on shared hosting storage quotas.

### CLI Flags Reference:
```bash
# Standard automated run
php cron/backup_engine.php

# Target a specific school subdomain
php cron/backup_engine.php --tenant=bca

# Override retention tiers
php cron/backup_engine.php --retention-daily=14 --retention-weekly=35 --retention-monthly=120

# Force native PHP export only (simulate shared hosting without mysqldump)
php cron/backup_engine.php --force-php

# Specify custom storage location
php cron/backup_engine.php --out=/var/backups/lobey
```

---

## 3. Platform Maintenance & Hygiene Engine (`cron/maintenance.php`)

Executes lightweight daily platform hygiene tasks:
1. **Stale Session & Token Pruning**:
   - Deletes expired read-only support impersonation sessions (`platform_support_sessions WHERE expires_at < NOW()`).
   - Prunes stale user presence records (`user_sessions_presence`) where users have been logged out or inactive for over 30 days.
   - Clears expired brute-force authentication lockouts and sliding-window rate limit counters.
   - Prunes expired password reset tokens and stateless JWT refresh tokens.
2. **Orphaned File Cleanup**:
   - Scans the temporary exports directory (`lobey/storage/temp/`).
   - Automatically unlinks any temporary CSV, PDF, or ZIP export files older than **24 hours**, preserving directory `.gitignore` markers.
3. **Idempotency Log Truncation**:
   - Deletes rows in `sync_mutations_log` older than **30 days** (`processed_at < DATE_SUB(NOW(), INTERVAL 30 DAY)`).
   - Keeps the bi-directional sync lookup table compact and lightning-fast.

---

## 4. cPanel Cron Configuration Guide

Log into your cPanel account and open **Cron Jobs** (under the **Advanced** section).

### Step 1: Verify PHP CLI Path
In cPanel Terminal or SSH, confirm your PHP 8.2+ CLI binary:
```bash
which php
# Output: /usr/local/bin/php or /usr/bin/php

# For CloudLinux / EasyApache 4 multi-PHP:
/usr/local/bin/ea-php82 -v
```

### Step 2: Configure Cron Tasks

#### 1. Daily Enterprise Backup (Executes at 02:00 AM server time):
- **Minute**: `0`
- **Hour**: `2`
- **Day**: `*`
- **Month**: `*`
- **Weekday**: `*`
- **Command**:
```cron
0 2 * * * /usr/local/bin/php /home/YOUR_CPANEL_USER/lobey/cron/backup_engine.php >/dev/null 2>&1
```

*(Optional with logging:)*
```cron
0 2 * * * /usr/local/bin/php /home/YOUR_CPANEL_USER/lobey/cron/backup_engine.php >> /home/YOUR_CPANEL_USER/lobey/backups/backup_cron.log 2>&1
```

#### 2. Daily Platform Hygiene & Maintenance (Executes at 03:00 AM server time):
- **Minute**: `0`
- **Hour**: `3`
- **Day**: `*`
- **Month**: `*`
- **Weekday**: `*`
- **Command**:
```cron
0 3 * * * /usr/local/bin/php /home/YOUR_CPANEL_USER/lobey/cron/maintenance.php >/dev/null 2>&1
```

*(Optional with logging:)*
```cron
0 3 * * * /usr/local/bin/php /home/YOUR_CPANEL_USER/lobey/cron/maintenance.php >> /home/YOUR_CPANEL_USER/lobey/backups/maintenance_cron.log 2>&1
```

---

## 5. Disaster Recovery: Restoring from Backups

### Restoring Global Platform Snapshot:
```bash
gunzip -c /home/YOUR_CPANEL_USER/lobey/backups/daily/2026-11-21/lobey_os.sql.gz | mysql -u DB_USER -p DB_NAME
```

### Restoring Individual Tenant:
Every `{school_slug}_backup.json.gz` contains pure tenant-isolated records. School data can be inspected or imported via the Lobey OS Superadmin or Data Tools portal at `https://school.lobey.app/data-tools?tab=import`.
