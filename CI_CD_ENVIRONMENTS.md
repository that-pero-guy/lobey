# Lobey OS — CI/CD Pipeline & Dual Environment Architecture

This document describes the automated **CI/CD pipeline**, **Git branching strategy**, and **Dual-Environment Architecture (Development & Production)** for Lobey OS.

---

## 1. Branching Strategy & Workflow Matrix

The repository implements a clean Git Flow model separating in-flight development from rock-solid production releases:

```
feature/* ──> [PR] ──> develop (Development Environment)
                         │
                         └──> [PR / Release] ──> main (Production Environment)
```

| Branch | Target Environment | Automation Trigger | Deployment Destination |
| :--- | :--- | :--- | :--- |
| `develop` | **Development / Staging** | Push / Merge to `develop` | `https://dev.lobey.app` or dev staging cluster |
| `main` | **Production** | Push / Release Tag (`v*`) | `https://lobey.app` (Zero-Downtime Atomic Symlink) |
| `feature/*` / PRs | **Continuous Integration** | Open PR to `develop`/`main` | Ephemeral CI test runner (PHP 8.2 - 8.5 + MySQL) |

---

## 2. GitHub Actions CI/CD Workflows

All workflows are located in [`.github/workflows/`](.github/workflows/):

### 1. `ci.yml` — Continuous Integration (Lint, Validate & Test)
- **Triggers**: Pushes and Pull Requests targeting `main` or `develop`.
- **PHP Matrix**: Tests under PHP versions `8.2`, `8.3`, `8.4`, and `8.5` (snapshot).
- **Lint Job**: Scans the entire codebase for syntax errors using `php -l` and ensures no `.env` or sensitive assets are committed across PHP 8.2 to 8.5.
- **Test Job**: Spins up a clean **MySQL 8.0** service container, applies base schema and sequential phase migrations (`Phase 1` through `Phase 12`), and runs the complete automated test suite (`tests/`) across both baseline PHP 8.2 and PHP 8.5.

### 2. `cd-development.yml` — Continuous Deployment (Development)
- **Triggers**: Automatically on push/merge to `develop`, or manual dispatch.
- **Environment**: Targets GitHub Environment `development`.
- **Packaging**: Builds `lobey-dev-build-<sha>.tar.gz` excluding local tests, scratch logs, and secrets.
- **Deployment**: Supports SSH/rsync or webhook deployment to the staging server.

### 3. `cd-production.yml` — Continuous Deployment (Production)
- **Triggers**: Push to `main`, GitHub Release published, or manual workflow dispatch with confirmation prompt (`DEPLOY_PRODUCTION`).
- **Environment**: Targets GitHub Environment `production` with optional reviewer approvals.
- **Packaging**: Builds `lobey-prod-release.tar.gz` production artifact.
- **Atomic Deployment**: Deploys via zero-downtime release directory structure:
  ```text
  /var/www/lobey.app/
  ├── current -> releases/<commit-sha>   # Atomic symlink
  ├── releases/
  │   ├── <commit-sha-1>/
  │   └── <commit-sha-2>/
  └── shared/
      ├── .env
      ├── storage/
      └── backups/
  ```
- **Rollback**: Instant rollback possible by pointing `current` to the previous release folder.

### 4. `security-audit.yml` — Security & Code Hygiene
- **Triggers**: Pushes, PRs, and weekly scheduled scan (Mondays at 04:00 UTC).
- **Checks**: Scans git history with **Gitleaks** for leaked credentials and audits `public/` directory permissions to verify zero exposure of private keys or SQL dumps.

---

## 3. Environment Configuration Comparison

| Setting | Development (`.env.development.example`) | Production (`.env.production.example`) |
| :--- | :--- | :--- |
| **`APP_ENV`** | `development` | `production` |
| **`APP_DEBUG`** | `true` (Full stack traces, debug logs) | `false` (Customer-safe error screens) |
| **`APP_BASE_DOMAIN`**| `lobey.local` or `dev.lobey.app` | `lobey.app` |
| **`DB_HOST` / `DB_NAME`** | `127.0.0.1` / `lobey_os_dev` | Isolated RDS/MySQL / `lobey_os_prod` |
| **`APP_MASTER_KEY`** | Local 64-char hex key | High-entropy production vault key |
| **Paystack Keys** | `pk_test_...` / `sk_test_...` | `pk_live_...` / `sk_live_...` |
| **Security Headers** | Standard | Strict HSTS, CSP, X-Frame-Options |
| **Backup Automation** | On-demand | Nightly 2:00 AM Cron (`cron/backup_engine.php`) |

---

## 4. Docker Quickstart (Local & Cloud Environments)

### Development Environment (Hot Reload + phpMyAdmin):
```bash
docker compose up -d --build
```
- Web Application: [http://localhost:8080](http://localhost:8080)
- phpMyAdmin: [http://localhost:8081](http://localhost:8081)
- MySQL Host: `localhost:3307` (user: `root`, password: `rootpassword`)

### Production Environment:
```bash
docker compose -f docker-compose.prod.yml up -d --build
```

---

## 5. GitHub Environments & Secrets Setup

Configure the following secrets in **GitHub Repository Settings → Secrets and variables → Actions**:

### Development Environment Secrets (`development`):
- `DEV_SSH_HOST`: Development server hostname or IP.
- `DEV_SSH_USER`: SSH username.
- `DEV_SSH_KEY`: Private SSH deployment key.
- `DEV_APP_URL`: (Variable) `https://dev.lobey.app`

### Production Environment Secrets (`production`):
- `PROD_SSH_HOST`: Production server hostname or IP.
- `PROD_SSH_USER`: Production SSH username.
- `PROD_SSH_KEY`: Production private SSH deployment key.
- `PROD_APP_URL`: (Variable) `https://lobey.app`
