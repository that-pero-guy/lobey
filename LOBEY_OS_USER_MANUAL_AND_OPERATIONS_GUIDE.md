# Lobey OS — Comprehensive User Guide, Operations Manual & System Audit

**Platform Target:** Lobey OS (`c:\xampp\htdocs\lobey`)  
**Kernel Architecture:** Zero-Build Multi-Tenant Local-First School Operating System PWA  
**Kernel Release:** `v97`  
**Technology Stack:** Vanilla PHP 8.2–8.5+, Vanilla ES Modules, Dexie.js (IndexedDB 4.0.8), Web Crypto API, Bootstrap 5.3, MySQL 8 / MariaDB  
**Documentation Version:** 2.0 (Full Operational Manual with Live Screenshots & Demonstrations)

---

## Table of Contents
1. [System Architectural Audit & Core Principles](#1-system-architectural-audit--core-principles)
   - [Zero-Build Client-Side Engine](#zero-build-client-side-engine)
   - [Local-First Offline-Ready State Machine](#local-first-offline-ready-state-machine)
   - [Stateless Security & Hard Multi-Tenancy](#stateless-security--hard-multi-tenancy)
2. [Visual Walkthrough & Screenshot Gallery](#2-visual-walkthrough--screenshot-gallery)
   - [Screen 1: Platform Home & Subdomain Claim](#screen-1-platform-home--subdomain-claim)
   - [Screen 2: Active Session & Fast Resume](#screen-2-active-session--fast-resume)
   - [Screen 3: Shared Terminal & 0ms Offline PIN Quick-Switch](#screen-3-shared-terminal--0ms-offline-pin-quick-switch)
   - [Screen 4: Executive Analytics & Operations Dashboard](#screen-4-executive-analytics--operations-dashboard)
   - [Screen 5: Academics, CA Gradebook & Continuous Assessment](#screen-5-academics-ca-gradebook--continuous-assessment)
   - [Screen 6: Bursary, Invoicing & Debtors Ledger](#screen-6-bursary-invoicing--debtors-ledger)
   - [Screen 7: Modular Marketplace & App Store Ecosystem](#screen-7-modular-marketplace--app-store-ecosystem)
   - [Screen 8: System Configuration, Grading Matrix & School Policies](#screen-8-system-configuration-grading-matrix--school-policies)
3. [End-to-End Operational Demonstrations](#3-end-to-end-operational-demonstrations)
   - [Demonstration 1: Student Admission to End-of-Term Report Card](#demonstration-1-student-admission-to-end-of-term-report-card)
   - [Demonstration 2: 0ms Rapid Offline Tuition Checkout & Receipt Minting](#demonstration-2-0ms-rapid-offline-tuition-checkout--receipt-minting)
   - [Demonstration 3: Computer-Based Testing (CBT) Authoring & Lockdown Exam](#demonstration-3-computer-based-testing-cbt-authoring--lockdown-exam)
   - [Demonstration 4: Offline-First Synchronization & LWW Conflict Flush](#demonstration-4-offline-first-synchronization--lww-conflict-flush)
4. [Role-by-Role Operations Playbooks](#4-role-by-role-operations-playbooks)
   - [Platform Superadmin Playbook](#platform-superadmin-playbook)
   - [School Owner / Executive Director Playbook](#school-owner--executive-director-playbook)
   - [Principal / Head of School Playbook](#principal--head-of-school-playbook)
   - [Form Teacher & Subject Teacher Playbook](#form-teacher--subject-teacher-playbook)
   - [Bursar & Finance Officer Playbook](#bursar--finance-officer-playbook)
   - [Student & Parent Self-Service Playbook](#student--parent-self-service-playbook)
5. [Complete Module Reference Guide](#5-complete-module-reference-guide)
   - [Module 01: Onboarding, Registration & Superadmin Verification](#module-01-onboarding-registration--superadmin-verification)
   - [Module 02: Authentication, Security & Shared Terminal Engine](#module-02-authentication-security--shared-terminal-engine)
   - [Module 03: Coconut UI Desktop Shell & Dock Navigation](#module-03-coconut-ui-desktop-shell--dock-navigation)
   - [Module 04: Student Directory & Student Information System (SIS)](#module-04-student-directory--student-information-system-sis)
   - [Module 05: Academic Setup, Sessions & Section Progression Matrix](#module-05-academic-setup-sessions--section-progression-matrix)
   - [Module 06: Continuous Assessment (CA) Gradebook & 1224 Ranking](#module-06-continuous-assessment-ca-gradebook--1224-ranking)
   - [Module 07: Daily Attendance Registry & Absentee Triggers](#module-07-daily-attendance-registry--absentee-triggers)
   - [Module 08: Automated Report Cards & Pedagogical AI Remarks](#module-08-automated-report-cards--pedagogical-ai-remarks)
   - [Module 09: CBT Computer-Based Testing & Anti-Cheat Engine](#module-09-cbt-computer-based-testing--anti-cheat-engine)
   - [Module 10: Bursary, Fee Structures, Invoicing & POS Checkout](#module-10-bursary-fee-structures-invoicing--pos-checkout)
   - [Module 11: Modular Marketplace, Licensing & AES-256 Vault](#module-11-modular-marketplace-licensing--aes-256-vault)
   - [Module 12: Visual Node-Based Workflow Automation Studio (DAG)](#module-12-visual-node-based-workflow-automation-studio-dag)
   - [Module 13: Drag-and-Drop School Website Builder & CMS](#module-13-drag-and-drop-school-website-builder--cms)
   - [Module 14: Settings Suite, Document Branding & Letterheads](#module-14-settings-suite-document-branding--letterheads)
   - [Module 15: Student & Parent Self-Service Portal](#module-15-student--parent-self-service-portal)
   - [Module 16: Backup Engine, Data Portability & Disaster Recovery](#module-16-backup-engine-data-portability--disaster-recovery)
6. [Troubleshooting, Offline Behavior & System Recovery](#6-troubleshooting-offline-behavior--system-recovery)

---

# 1. System Architectural Audit & Core Principles

Lobey OS is an institutional operating system designed to run schools seamlessly in both connected urban environments and resource-constrained or power-unstable offline regions.

```mermaid
graph TD
    subgraph Client Tier [Zero-Build Client Tier]
        DOM[Bootstrap 5.3 & Coconut UI]
        ESM[Vanilla ES Modules]
        DEXIE[(Dexie.js IndexedDB Cache)]
        CRYPTO[Web Crypto Subtle API AES-GCM / SHA-256]
        SW[Service Worker App Shell Cache]
    end

    subgraph Front Controller & Routing
        HTACCESS[.htaccess URL Rewrite]
        INDEX[public/index.php Gateway]
        RESOLVER[TenantContext Subdomain Resolver]
    end

    subgraph Platform Kernel
        RBAC[RbacGuard & PermissionGuard]
        PLAN[PlanEntitlementGuard]
        SYNC[SyncProcessor CRDT Engine]
        AI[AIEducationalEngine & Quota Tracker]
        VAULT[CryptoVault AES-256-GCM]
        WORKFLOW[WorkflowEngine DAG Runner]
    end

    subgraph Persistence Tier
        MYSQL[(MySQL 8 / MariaDB Multi-Tenant DB)]
    end

    DOM <--> ESM
    ESM <--> DEXIE
    ESM <--> CRYPTO
    ESM -- "Fetch REST API" --> HTACCESS
    HTACCESS --> INDEX
    INDEX --> RESOLVER
    RESOLVER --> RBAC
    RBAC --> PLAN
    PLAN --> SYNC
    PLAN --> AI
    PLAN --> VAULT
    PLAN --> WORKFLOW
    SYNC <--> MYSQL
    AI <--> MYSQL
    VAULT <--> MYSQL
    WORKFLOW <--> MYSQL
```

### Zero-Build Client-Side Engine
Unlike standard Single-Page Applications that require heavyweight Node.js dependencies, Vite, Webpack, or Babel bundling steps, Lobey OS runs natively in the browser:
- **Zero Transpilation:** Every JavaScript module is authored as a standard ECMAScript Module (`import`/`export`).
- **Instant Deployment:** Edits made to CSS, JS, or PHP take effect immediately without running build scripts or watching processes.
- **Fast Startup:** The client engine loads directly from local browser caches via Service Workers.

### Local-First Offline-Ready State Machine
Lobey OS follows the **Local-First Software principle**:
1. All institutional records (students, subjects, gradebooks, attendance rosters, invoices, fee payments, and CBT question papers) are hydrated into a high-performance **IndexedDB** database managed by **Dexie.js**.
2. When disconnected from the internet, staff can continue admitting students, recording scores, taking roll-call, and issuing receipts.
3. Every write is captured locally as an atomic mutation in the `sync_mutations_queue` table.
4. When network connectivity is restored, the `SyncStatusBar` automatically flushes mutations via `POST /api/v1/sync` using an idempotent **Last-Write-Wins (LWW) Conflict-Free Replicated Data Type (CRDT)** algorithm.

### Stateless Security & Hard Multi-Tenancy
- **Zero PHP Native Sessions:** The platform completely avoids `$_SESSION` and `session_start()`. All server-side authentication is handled via cryptographically signed `HMAC-SHA256` stateless JWT tokens stored in `HttpOnly`, `SameSite=Lax` cookies or Authorization bearer headers.
- **Shared Terminal PIN Hashing:** On multi-user staff computers, fast operator switching is achieved in 0ms using client-side Web Crypto `SHA-256(tenant_id + ":" + pin)`. No PIN is ever transmitted or stored in plaintext.
- **Hard Tenant Isolation:** Every partitioned database table features a leftmost `tenant_id` column indexed as a composite primary or unique key. SQL operations enforce strict `WHERE tenant_id = :tenant_id` clauses to prevent cross-tenant data leakage.

---

# 2. Visual Walkthrough & Screenshot Gallery

This section provides visual tours of Lobey OS's live interfaces captured directly from operational institutional workspaces.

---

### Screen 1: Platform Home & Subdomain Claim
**URL:** `http://lobey.local/` (or `https://lobey.app/` in production)  
**File Location:** [docs/screenshots/lobey_landing_page.png](docs/screenshots/lobey_landing_page.png)

![Platform Landing Page](docs/screenshots/lobey_landing_page.png)

#### Key Visual Components:
1. **Interactive Subdomain Claim Bar:** Prospective school proprietors can claim their custom address (e.g., `greenfield.lobey.local`) with a single click.
2. **Interactive Live School Sandbox:** An embedded, interactive workspace demonstrating live gradebook score editing, 0ms receipt issuance, and terminal PIN switching directly from the landing page.
3. **Platform Metrics Ticker:** Real-time counters showing active school institutions, integrated global curricula (NERDC, Cambridge, British, American), and active modular applications.
4. **Header Navigation:** Quick links to the Feature Matrix, Pricing & Entitlements, Sandbox, and direct links to **School Sign In** and **Register School**.

---

### Screen 2: Active Session & Fast Resume
**URL:** `http://{subdomain}.lobey.local/login`  
**File Location:** [docs/screenshots/lobey_login_active_session.png](docs/screenshots/lobey_login_active_session.png)

![Active Session Detected](docs/screenshots/lobey_login_active_session.png)

#### Key Visual Components:
1. **Smart Session Awareness:** The system detects valid JWT cookies or cached IndexedDB authentication credentials on page load.
2. **User Avatar & Identity Card:** Displays the current logged-in operator (e.g., *Peter Danye · School Owner · Verified Account Session*).
3. **One-Tap Action Controls:**
   - **Continue to Workspace:** Instant 0ms transition into the main operating system desktop.
   - **Switch Account:** Expands the shared terminal PIN keypad and manual login fields.
   - **Sign Out:** Terminates the local session and revokes the server JWT token.

---

### Screen 3: Shared Terminal & 0ms Offline PIN Quick-Switch
**URL:** `http://{subdomain}.lobey.local/login` (Expanded)  
**File Location:** [docs/screenshots/lobey_login_shared_terminal.png](docs/screenshots/lobey_login_shared_terminal.png)

![Shared Terminal Quick-Switch](docs/screenshots/lobey_login_shared_terminal.png)

#### Key Visual Components:
1. **Direct Credential Login Form:** Standard Email/Staff ID and password inputs with password reveal toggle for first-time sign-ins.
2. **Shared Terminal Roster:** Displays cached avatars for all authorized staff on that hardware:
   - *Peter Danye* (School Owner)
   - *Grace Adebayo* (Senior Bursar)
   - *Samuel Okafor* (Form Teacher)
   - *Chidi Nnamdi* (Admissions Clerk)
3. **0ms PIN Keypad:** Tapping any staff member opens the 4–6 digit PIN modal. The Web Crypto Subtle API validates the hash against local IndexedDB in under 1 millisecond without waiting for internet connectivity.

---

### Screen 4: Executive Analytics & Operations Dashboard
**URL:** `http://{subdomain}.lobey.local/overview`  
**File Location:** [docs/screenshots/lobey_executive_dashboard.png](docs/screenshots/lobey_executive_dashboard.png)

![Executive Operations Dashboard](docs/screenshots/lobey_executive_dashboard.png)

#### Key Visual Components:
1. **Top Coconut UI OS Navigation Bar:**
   - Institutional branding (*Bethany Christian Academy*).
   - Top menu menus: **Apps**, **Navigate**, **Workspace**.
   - Universal search button (`Ctrl+K` System Navigator).
   - Real-time connection badge (*Signed in Online · Heartbeat just now*).
   - Notification drawer bell icon with unread count.
2. **Executive KPI Stat Cards:**
   - **Active Enrollment:** 1,777 students distributed across Junior and Senior Secondary.
   - **Daily Attendance Rate:** 96% (462 students present, 18 absent).
   - **Continuous Assessment Mean:** 77% average across 73 class arms.
   - **Term Revenue Collection:** Real-time breakdown across Paystack gateway, cash payments, and direct bank transfers.
3. **Section Distribution Chart:** Visual split showing student distribution across Junior Secondary (60%) and Senior Secondary (40%).
4. **Quick-Action Bottom Dock:** Instant navigation across Core Academics, Bursary Ledger, App Store, and Settings.

---

### Screen 5: Academics, CA Gradebook & Continuous Assessment
**URL:** `http://{subdomain}.lobey.local/academics`  
**File Location:** [docs/screenshots/lobey_academics_gradebook.png](docs/screenshots/lobey_academics_gradebook.png)

![Academics & Gradebook View](docs/screenshots/lobey_academics_gradebook.png)

#### Key Visual Components:
1. **Dynamic Assessment Headers:** Displays class-specific grading criteria based on school weighting settings (e.g., 1st Note [5%], 1st Assignment [5%], 1st Test [10%], 2nd Assessment cycle, and Final Examination [60%]).
2. **Spreadsheet-Style Grid Entry:** Teachers can tab through cells to enter marks rapidly. Total marks (100%), letter grades (A1, B2, C4, etc.), remarks, and class positions calculate automatically in real time.
3. **Subtab Switcher:** Instant switching between **Students Roster**, **Class Arms**, **Continuous Assessment Matrix**, and **Daily Attendance Register**.
4. **Export & Lock Controls:** One-click CSV broadsheet generation and cryptographic grade-locking controls to prevent unauthorized post-exam grade alterations.

---

### Screen 6: Bursary, Invoicing & Debtors Ledger
**URL:** `http://{subdomain}.lobey.local/bursary`  
**File Location:** [docs/screenshots/lobey_bursary_desktop.png](docs/screenshots/lobey_bursary_desktop.png) and [docs/screenshots/lobey_bursary_student_ledger.png](docs/screenshots/lobey_bursary_student_ledger.png)

![Bursary Financial Ledger Desktop](docs/screenshots/lobey_bursary_desktop.png)

![Bursary Student Ledger](docs/screenshots/lobey_bursary_student_ledger.png)

#### Key Visual Components:
1. **Financial Health Indicators:**
   - **Gross Billed Tuition:** Total accrued term fees.
   - **Collected Revenue:** Sum of cash, bank, and online Paystack settlements.
   - **Outstanding Receivables:** Outstanding balances owed by parents.
   - **Collection Efficiency Ratio:** Calculated percentage of fees collected against total billings.
2. **Student Accounts Ledger:** Detailed row-by-row listing of every student's billing history:
   - Student Name & Admission Number (e.g., *Faith Abiola · STD/2026/023 · JSS 1A*).
   - Total Billed vs Total Paid vs Current Balance.
   - Account Status Badges: **Balance Owing** (Red) vs **Account Cleared** (Green).
   - Action Menus: **Open Financial Statement**, **Record Cash Payment**, and **Mint Official Receipt**.
3. **Dock Status Tray:** Shows live network speed (e.g., *Online · 4G · 1.35 Mbps*), power supply (*AC Connected*), and system clock.

---

### Screen 7: Modular Marketplace & App Store Ecosystem
**URL:** `http://{subdomain}.lobey.local/marketplace`  
**File Location:** [docs/screenshots/lobey_marketplace_full.png](docs/screenshots/lobey_marketplace_full.png)

![Modular Marketplace & App Store](docs/screenshots/lobey_marketplace_full.png)

#### Key Visual Components:
1. **Institutional Tier Header:** Displays active subscription level (*Enterprise Plan*) and total modular applications.
2. **Interactive Featured App Stage:** Showcases deep payment integrations (e.g., Paystack Checkout) with responsive mockups demonstrating customer workflows.
3. **Module Cards & Toggles:** Instant one-click installation and configuration for 12 native modules:
   - Continuous Assessment Engine & WAEC Broadcaster
   - Student & Staff Community Directory
   - Computer-Based Testing (CBT) & Question Bank
   - Bursary Financial Ledger & Invoicing
   - Paystack Collections & Mono Direct Debit
   - Student & Parent Portals
   - Custom SMTP Mailer & SMS Dispatch
   - AI Pedagogical Migration Copilot
4. **AES-256 Vault Status:** Badges indicating that API secrets and payment keys are encrypted at rest with zero client exposure.

---

### Screen 8: System Configuration, Grading Matrix & School Policies
**URL:** `http://{subdomain}.lobey.local/settings`  
**File Location:** [docs/screenshots/lobey_settings_hydrated.png](docs/screenshots/lobey_settings_hydrated.png)

![Settings & Grading Matrix](docs/screenshots/lobey_settings_hydrated.png)

#### Key Visual Components:
1. **Academic Calendar Configuration:**
   - Current Academic Session selection (e.g., `2026/2027`).
   - Active Term / Semester dropdown (`Term 1`, `Term 2`, `Term 3`).
   - Term resumption date picker for printed report cards.
2. **Assessment Weighting Builder:** Drag-and-drop weight allocator with popular defaults (20/20/60 Standard, 10/10/20/60, 30/70 Exam Heavy, or 100% Coursework).
3. **Academic Governance Switches:**
   - *Rank students & display class positions on report cards* (Standard Competition 1224 Ranking).
   - *Show subject class averages & highest/lowest bounds*.
   - *Allow subject teachers to edit previously locked scores*.
4. **Data Portability:** Direct button to export complete institutional workspace data as compressed JSON or SQL.

---

# 3. End-to-End Operational Demonstrations

This section outlines standard workflows in Lobey OS, providing step-by-step instructions and technical execution flows.

---

### Demonstration 1: Student Admission to End-of-Term Report Card

```mermaid
sequenceDiagram
    autonumber
    actor Staff as Admissions Officer
    actor Teacher as Form Teacher
    actor AI as Educational AI Engine
    actor Parent as Parent / Guardian
    participant App as Lobey Client (Dexie.js)
    participant Server as Lobey PHP Kernel
    participant DB as MySQL Multi-Tenant DB

    Staff->>App: 1. Fill Admission Form (/directory -> New Student)
    App->>App: 2. Generate UUID & Auto-Assign Adm No (STD/2026/042)
    App->>App: 3. Commit student to IndexedDB & enqueue sync mutation
    App-->>Server: 4. Background Sync: POST /api/v1/sync
    Server-->>DB: 5. INSERT INTO students (id, tenant_id, full_name, class_arm_id)

    Teacher->>App: 6. Open /academics -> Continuous Assessment Matrix
    Teacher->>App: 7. Enter Test 1 (15/20), Test 2 (18/20), Exam (52/60)
    App->>App: 8. Auto-compute total (85%) & letter grade (A1)
    App-->>Server: 9. Background Sync: assessments updated

    Teacher->>App: 10. Open /report-cards -> Click "Generate AI Remarks"
    App->>Server: 11. POST /api/v1/ai/generate-remarks (student scores + attendance)
    Server->>AI: 12. Evaluate student performance vs class average
    AI-->>Server: 13. Returns structured remarks & learning goals
    Server-->>App: 14. Remarks populated in report card editor

    Teacher->>App: 15. Review & Click "Publish Report Cards"
    Parent->>App: 16. Log into /portal with Student ID & Access PIN
    App-->>Parent: 17. Renders official branded PDF Report Card with school crest
```

#### Step-by-Step Instructions:
1. **Admit Student:**
   - Navigate to `/directory` from the dock or press `Ctrl+K` and type `Students`.
   - Click the green **Admit New Student** button.
   - Enter Full Name, Date of Birth, Gender, Select Class Arm (e.g., `JSS 1A`), and primary guardian telephone.
   - Click **Save Student**. The system generates admission number `STD/2026/XXX` immediately in 0ms.
2. **Record Continuous Assessment Marks:**
   - Navigate to `/academics` and select the **Continuous Assessment** subtab.
   - Select the target Subject (e.g., *Mathematics*) and Class Arm (*JSS 1A*).
   - Enter marks in the respective CA columns. Notice that the total and letter grade populate instantly as you type.
   - Press the **Lock Grades** toggle once grading is finalized.
3. **Generate Pedagogical AI Remarks:**
   - Open `/report-cards`. Select Session `2026/2027` and `Term 1`.
   - Click **Batch AI Remarks Generator**.
   - The engine analyzes each student's attendance records, subject scores, and percentile ranking, producing personalized, constructive remarks.
   - Teachers can fine-tune any remark in the rich-text editor.
4. **Publish & Print:**
   - Click **Print Class Batch** to generate high-resolution PDF report sheets complete with school crest, grading legend, position rankings, and principal signature blocks.

---

### Demonstration 2: 0ms Rapid Offline Tuition Checkout & Receipt Minting

```mermaid
sequenceDiagram
    autonumber
    actor Bursar as Cashier / Bursar
    actor Parent as Parent / Student
    participant POS as Offline POS Terminal (/checkout)
    participant LocalDB as Local IndexedDB Cache
    participant Server as Server API (/api/v1/sync)

    Parent->>Bursar: Presents Cash for Term 1 Tuition (NGN 75,000)
    Bursar->>POS: Type Student Name or Adm No (Faith Abiola)
    POS->>LocalDB: Instant query students & fee_structures (0ms)
    LocalDB-->>POS: Populates balance owing (NGN 75,000)
    Bursar->>POS: Enter Amount Tendered: NGN 75,000 -> Select "Cash"
    Bursar->>POS: Click "Mint Official Receipt"
    POS->>LocalDB: Generate cryptographically signed receipt record
    POS->>POS: Issue browser Print Dialog (Official A4 / 80mm Thermal Receipt)
    POS->>LocalDB: Enqueue sync mutation in sync_mutations_queue
    Note over POS,Server: When network connection restores:
    POS-->>Server: POST /api/v1/sync (Flush queued receipts)
    Server-->>Server: Deduplicate receipt_no & update ledger in MySQL
```

#### Step-by-Step Instructions:
1. **Open Rapid Checkout:**
   - Click **Fee Checkout** in the dock or navigate to `/checkout`.
2. **Search Student:**
   - Enter the student's name, admission number, or scan an RFID student badge.
   - The student's outstanding fee breakdown loads instantly from IndexedDB.
3. **Select Fee Components & Payment Method:**
   - Check the boxes for fees being settled (e.g., *Tuition Fee*, *Development Levy*).
   - Select payment channel: **Cash**, **POS Terminal Slip**, or **Direct Bank Transfer**.
   - Enter bank reference or teller number if paying via transfer.
4. **Mint & Print Receipt:**
   - Click the prominent **Mint Official Receipt** button.
   - An official receipt with unique receipt number (e.g., `RCT-2026-0042`), watermark, school crest, QR verification code, and itemized billing summary prints immediately.
   - The student's balance updates to `NGN 0.00 (Account Cleared)` instantly.

---

### Demonstration 3: Computer-Based Testing (CBT) Authoring & Lockdown Exam

```mermaid
graph LR
    subgraph Authoring
        A[Create Exam in /cbt] --> B[AI Question Generator / Question Bank]
        B --> C[Set Duration, Pass Mark & Anti-Cheat]
        C --> D[Seal Exam Paper AES-GCM]
    end

    subgraph Exam Delivery
        D --> E[Student Logs in at /portal]
        E --> F[Fullscreen Lockdown Mode Engaged]
        F --> G[Deterministic Question Shuffling]
        G --> H[Timer Countdown & Offline Auto-Save]
    end

    subgraph Evaluation
        H --> I[Exam Auto-Submission]
        I --> J[Instant Local Grading Engine]
        J --> K[Sync Score to Academics Gradebook]
    end
```

#### Step-by-Step Instructions:
1. **Create CBT Examination:**
   - Open `/cbt` and click **Create Exam Paper**.
   - Enter Subject (*Basic Science*), Class (*JSS 2*), Duration (*45 Minutes*), and Total Marks (*60*).
2. **Populate Questions (Manual or AI Generation):**
   - Click **AI Question Generator**, enter topic (e.g., *Photosynthesis & Plant Respiration*), choose difficulty (*Intermediate*), and select number of questions (*20*).
   - Review and customize the auto-generated multi-choice questions, options, and explanation keys.
3. **Lockdown & Security Policies:**
   - Enable **Fullscreen Lockdown Enforcement** (disallows tab switching; flags violations).
   - Enable **Deterministic Question & Option Shuffling** (each student receives questions in a unique pseudo-random order seeded by their student UUID).
   - Click **Publish & Seal Exam**.
4. **Student Testing Experience:**
   - The student launches `/portal` on their terminal, enters their Admission ID, and clicks **Start Exam**.
   - The browser enters fullscreen lockdown mode.
   - Answers are persisted to local IndexedDB every 5 seconds. If electricity or internet drops, the timer pauses and no student answers are lost.
   - Upon timer expiry or clicking **Submit**, the exam calculates the student's percentage score and pushes it directly into the Academics continuous assessment ledger.

---

### Demonstration 4: Offline-First Synchronization & LWW Conflict Flush

```mermaid
stateDiagram-v2
    [*] --> OnlineConnected: App Loads & Hydrates IndexedDB
    OnlineConnected --> DisconnectedOffline: Network Cable Cut / Power Drop
    state DisconnectedOffline {
        [*] --> LocalMutationCaptured: User admits student or posts grade
        LocalMutationCaptured --> StoredInIndexedDBQueue: Assigned UUID & client_timestamp_ms
        StoredInIndexedDBQueue --> CounterIncremented: SyncStatusBar shows unsynced count
    }
    DisconnectedOffline --> NetworkRestored: Network Reconnected
    state NetworkRestored {
        [*] --> TriggerAutoSync: SyncStatusBar detects online event
        TriggerAutoSync --> PostSyncPayload: POST /api/v1/sync
        PostSyncPayload --> ServerLWWResolution: Compare client vs server updated_at
        ServerLWWResolution --> DatabaseCommitted: Leftmost tenant_id matching guard
        DatabaseCommitted --> QueuePurged: Client clears synced records from Dexie
    }
    NetworkRestored --> OnlineConnected: Sync Complete Toast
```

#### Verification Steps:
1. Open the browser DevTools (`F12`), navigate to the **Network** tab, and toggle the throttling dropdown to **Offline**.
2. Notice the `SyncStatusBar` changes state to yellow: **Offline Mode · Changes Queued Locally**.
3. Record grades for 5 students in `/academics` and issue a receipt in `/checkout`.
4. Observe the unsynced badge indicator in the status bar updating (e.g., `6 pending changes`).
5. Toggle DevTools Network throttling back to **No throttling (Online)**.
6. The `SyncStatusBar` animates with a blue syncing indicator and flushes the queue via `POST /api/v1/sync`.
7. A green confirmation toast appears: *"All changes synchronized cleanly (6 mutations committed)"*.

---

# 4. Role-by-Role Operations Playbooks

---

### Platform Superadmin Playbook
**Scope:** Global Platform Management & Cloud Operations  
**Primary Interface:** `http://lobey.local/admin`

#### Responsibilities:
1. **Review Pending School Registrations:**
   - Access the **Tenant Verification Queue**.
   - Inspect newly registered schools, review contact telephone, physical campus address, and selected curriculum.
   - Click **Verify & Activate** to provision the school's wildcard subdomain (e.g., `westwood.lobey.local`).
2. **Institutional Governance & Compliance:**
   - If an institution defaults on platform licensing or engages in unauthorized activity, click **Suspend Workspace** and specify a suspension reason. The school's subdomain will immediately return an administrative lock screen.
3. **Cross-Tenant Support Relay:**
   - When diagnosing issues for a school, initiate an authenticated **Support Relay Session** to access the tenant in a safe, read-only diagnostic mode without requesting administrator passwords.

---

### School Owner / Executive Director Playbook
**Scope:** Institutional Governance, Financial Oversight & App Store  
**Primary Interface:** `/overview`, `/bursary`, `/marketplace`, `/settings`

#### Daily & Termly Workflow:
1. **Morning Check-In:**
   - Check the **Executive Overview Dashboard** (`/overview`) to review morning student attendance rates, active staff on duty, and daily tuition collections.
2. **Financial Authorization:**
   - Access `/bursary` to monitor the **Accounts Receivable** balance and inspect revenue split across bank transfers, cash, and Paystack gateway payments.
   - Review termly tuition collection targets against historical averages.
3. **Marketplace & Modular Add-ons:**
   - Navigate to `/marketplace` to install or upgrade school applications (such as *Paystack Collections*, *CBT Examination Lab*, or *Student/Parent Portals*).
   - Configure gateway API keys inside the **AES-256-GCM Cryptographic Vault** (`/settings?tab=vault`).
4. **Branding & Document Identity:**
   - Open `/settings?tab=branding` to upload the school crest, configure official letterhead headers, upload principal signature stamps, and set watermark opacity.

---

### Principal / Head of School Playbook
**Scope:** Academic Administration, Policy Enforcement & Staff Oversight  
**Primary Interface:** `/academics`, `/sections`, `/report-cards`, `/staff`

#### Key Operational Tasks:
1. **Academic Session & Term Setup:**
   - At the beginning of each academic term, navigate to `/settings?tab=academics` and set the active term (e.g., *Term 1*), resumption date, and pass mark threshold (e.g., *50%*).
2. **Curriculum & Section Mapping:**
   - Open `/sections` to configure class streaming (e.g., *JSS 1A, JSS 1B, JSS 1C*) and verify student promotion pathways.
3. **Staff Account & RBAC Permissions Management:**
   - Open `/staff` to issue new staff accounts, allocate class teachers, and configure 4-digit Offline PINs for terminal access.
4. **Report Card Scrutiny & Approval:**
   - At end-of-term, navigate to `/report-cards`. Inspect class broadsheets, verify teacher score submissions, review AI-generated remarks, and trigger final batch printing.

---

### Form Teacher & Subject Teacher Playbook
**Scope:** Daily Roll-Call, Continuous Assessment & Student Performance  
**Primary Interface:** `/academics`, `/cbt`

#### Daily & Assessment Routine:
1. **Morning Attendance Roll-Call:**
   - Open `/academics` and select the **Daily Attendance** subtab.
   - Select your assigned Class Arm (e.g., *JSS 1A*).
   - The roster defaults to all students marked **Present**. Click on any absent student to toggle their status to **Absent** or **Excused**.
   - Click **Save Register**. If Workflow Automations are enabled, parents of absent students receive automated SMS/Email alerts immediately.
2. **Continuous Assessment Score Recording:**
   - Select the **Continuous Assessment** subtab and pick your assigned subject.
   - Enter scores into the active CA column (e.g., *2nd Test [10 Marks]*).
   - Values exceeding maximum column weightings are highlighted in red to prevent clerical errors.
   - Scores auto-save to local IndexedDB continuously.
3. **Conducting CBT Quizzes:**
   - Open `/cbt`, select your subject, and click **New CBT Quiz**.
   - Author questions or click **Generate with AI**.
   - Set the duration and activate the exam. Students can now take the exam in the computer laboratory.

---

### Bursar & Finance Officer Playbook
**Scope:** Fee Billing, Cashier Desk, Defaulter Tracking & Receipts  
**Primary Interface:** `/bursary`, `/checkout`

#### Operational Checklist:
1. **Term Fee Structure Setup:**
   - At the beginning of the term, go to `/bursary` and select **Term Fee Configuration**.
   - Define mandatory fees (*Tuition*, *Development Levy*, *Exam Fee*) and optional add-ons (*Boarding*, *School Bus Transport*).
   - Click **Post Bulk Term Invoices** to bill all enrolled students in one click.
2. **Cashier Rapid Checkout (`/checkout`):**
   - Keep the `/checkout` screen active at the cashier counter.
   - Search students by name or admission ID as parents arrive to pay fees.
   - Enter payment amount, select channel, and click **Mint Official Receipt**.
   - Hand the printed official receipt to the parent.
3. **Reconciling Bank & Gateway Payments:**
   - Check the **Verified Gateway Transactions** tab in `/bursary` to reconcile online Paystack and bank transfer settlements against the general ledger.

---

### Student & Parent Self-Service Playbook
**Scope:** Result Checking, Fee Payments & CBT Exams  
**Primary Interface:** `http://{subdomain}.lobey.local/portal`

#### User Walkthrough:
1. **Logging In:**
   - Visit the school portal URL.
   - Enter your **Student Admission Number** (e.g., `STD/2026/023`) and confidential **Access PIN**.
2. **Checking Term Results & Report Cards:**
   - Navigate to **Academic Results**.
   - Select the desired Session and Term.
   - View itemized subject scores, total percentage, class position, and teacher remarks.
   - Click **Download Official PDF Report Card**.
3. **Settling Tuition Online:**
   - Go to the **Fee Statement** section to view outstanding bills.
   - Click **Pay Online via Paystack**. Enter card, USSD, or bank transfer details.
   - Upon successful payment, your account reflects a zero balance immediately and a downloadable receipt is generated.
4. **Taking CBT Exams:**
   - If a test is scheduled, go to the **CBT Lab** tab.
   - Click **Launch Exam** to enter the testing client. Answer questions and submit before the countdown ends.

---

# 5. Complete Module Reference Guide

---

### Module 01: Onboarding, Registration & Superadmin Verification
- **Frontend Code:** `public/assets/js/modules/onboarding.js`
- **Backend Handlers:** `Lobey\Modules\Superadmin\SuperadminService`
- **Database Tables:** `tenants`, `users`
- **Key Actions:**
  - 4-step wizard: School Identity -> Subdomain Selection -> Administrator Account -> Plan Selection.
  - Generates unique tenant UUID and provisions initial curriculum presets.
  - Places school in `pending_review` until verified at `/admin`.

### Module 02: Authentication, Security & Shared Terminal Engine
- **Frontend Code:** `public/assets/js/terminal-switcher.js`, `public/assets/js/app.js`
- **Backend Guards:** `Lobey\Core\JwtStateless`, `Lobey\Core\RateLimiter`
- **Database Tables:** `users`, `auth_rate_limits`, `terminal_devices`
- **Key Actions:**
  - Stateless HMAC-SHA256 JWT tokens with 12-hour expiry.
  - Fast offline PIN verification: `SHA-256(tenant_id + ":" + pin)` executed locally via Web Crypto API in under 1ms.
  - Brute-force lockout: blocks IP and account after 5 failed attempts for 15 minutes.
  - Enforced password resets on initial login for newly created staff accounts.

### Module 03: Coconut UI Desktop Shell & Dock Navigation
- **Frontend Code:** `public/assets/js/ui/dock-status-tray.js`, `public/assets/js/ui/system-navigator.js`
- **Styling:** `public/assets/css/coconut-ui.css`, `public/assets/css/app.css`
- **Key Actions:**
  - Pinned application dock with drag-and-drop customization.
  - Universal System Navigator (`Ctrl+K` / `Cmd+K`) providing instant fuzzy search across students, staff, modules, and administrative actions.
  - Real-time network speed telemetry and battery level indicators.

### Module 04: Student Directory & Student Information System (SIS)
- **Frontend Code:** `public/assets/js/modules/workspace-views.js`
- **Database Tables:** `students`, `guardians`, `class_arms`
- **Key Actions:**
  - Bio-data intake: full name, DOB, blood group, allergies, address, guardian contact details.
  - Automated admission number generator: customizable prefix and sequential numbering (`STD/{YEAR}/{INDEX}`).
  - Printable student identification cards with photo, emergency numbers, and barcode/QR tags.

### Module 05: Academic Setup, Sessions & Section Progression Matrix
- **Frontend Code:** `public/assets/js/modules/sections-promotion.js`, `public/assets/js/modules/academic-session.js`
- **Database Tables:** `class_arms`, `subjects`, `academic_sessions`
- **Key Actions:**
  - Multi-tier class structuring: Junior Secondary (JSS 1–3), Senior Secondary (SSS 1–3), Primary, and Early Years.
  - Class arm streaming (e.g., Gold, Diamond, Science, Arts, Commercial).
  - Subject catalogue allocation: assign specific teachers to subjects and classes.
  - End-of-year promotion engine: maps students meeting pass thresholds to the next class arm, with repeat and probation flags.

### Module 06: Continuous Assessment (CA) Gradebook & 1224 Ranking
- **Frontend Code:** `public/assets/js/modules/academics.js`
- **Database Tables:** `assessments`, `grading_scales`
- **Key Actions:**
  - Fully customizable column weighting matrix totaling 100%.
  - High-speed spreadsheet entry with keyboard arrow navigation.
  - **Standard Competition Ranking (1224 Algorithm):** Students with equal scores share identical positions, with subsequent ranks skipping accordingly (e.g., 1st, 2nd, 2nd, 4th).

### Module 07: Daily Attendance Registry & Absentee Triggers
- **Frontend Code:** `public/assets/js/modules/academics.js` (Attendance Subtab)
- **Database Tables:** `attendance_logs`
- **Key Actions:**
  - Morning roll-call: records Present, Absent, Late, or Excused for every enrolled student.
  - Calculates termly attendance percentage for report card inclusion.
  - Fires workflow events to notify parents of unexcused absences.

### Module 08: Automated Report Cards & Pedagogical AI Remarks
- **Frontend Code:** `public/assets/js/modules/report-cards.js`
- **Backend Engine:** `Lobey\Core\AIEducationalEngine`, `Lobey\Core\AIUsageTracker`
- **Database Tables:** `report_card_remarks`, `ai_token_wallets`
- **Key Actions:**
  - Tri-tier AI cascade: Google Gemini 2.5 Flash -> OpenAI GPT-4o-mini -> Native Pedagogical Rule Fallback.
  - Evaluates student assessment trends, attendance discipline, and subject strengths to generate individualized comments.
  - Atomic token accounting prevents quota overdrafts.
  - Official print layouts featuring school crest, watermark, and signatory signatures.

### Module 09: CBT Computer-Based Testing & Anti-Cheat Engine
- **Frontend Code:** `public/assets/js/modules/cbt.js`
- **Database Tables:** `cbt_exams`, `cbt_attempts`
- **Key Actions:**
  - Question authoring supporting Single Choice, Multiple Choice, True/False, and Short Answer formats.
  - Anti-cheat fullscreen enforcement with tab-switch logging.
  - Deterministic PRNG shuffling ensuring no two neighboring students receive identical question sequences.
  - Client-side exam paper encryption (`AES-GCM`) prevents network inspection or cheating.

### Module 10: Bursary, Fee Structures, Invoicing & POS Checkout
- **Frontend Code:** `public/assets/js/modules/bursary.js`, `public/assets/js/modules/checkout.js`
- **Database Tables:** `fee_structures`, `bursary_ledger_entries`, `payment_webhook_events`
- **Key Actions:**
  - Accrual-basis student accounting ledger.
  - Bulk term invoicing by class arm or fee category.
  - Rapid cashier POS counter issuing authenticated receipts in 0ms.
  - Paystack webhook integration with HMAC-SHA512 cryptographic verification.

### Module 11: Modular Marketplace, Licensing & AES-256 Vault
- **Frontend Code:** `public/assets/js/modules/marketplace.js`
- **Backend Guard:** `Lobey\Core\PlanEntitlementGuard`, `Lobey\Core\CryptoVault`
- **Database Tables:** `tenant_modules`, `subscription_plans`
- **Key Actions:**
  - Commercial tier enforcement: Starter, Growth, and Enterprise.
  - Automatic feature deprovisioning upon subscription expiration.
  - AES-256-GCM encrypted storage for payment secrets and gateway tokens.

### Module 12: Visual Node-Based Workflow Automation Studio (DAG)
- **Frontend Code:** `public/assets/js/modules/workflow-studio.js`
- **Backend Engine:** `Lobey\Modules\Workflows\WorkflowEngine`
- **Database Tables:** `workflows`, `workflow_runs`
- **Key Actions:**
  - Drag-and-drop canvas with bezier connection wires.
  - Triggers: `student_admitted`, `fee_receipt_minted`, `student_marked_absent`, `paystack_webhook_verified`.
  - Actions: Send SMS, Send Email, Generate Invoices, Update Status.
  - Topological sorting (Kahn's algorithm) prevents infinite execution loops.

### Module 13: Drag-and-Drop School Website Builder & CMS
- **Frontend Code:** `public/assets/js/modules/website-studio.js`, `public/assets/js/modules/website.js`
- **Database Tables:** `tenant_websites`
- **Key Actions:**
  - 5 pre-configured educational design themes: Classic, Contemporary, STEM, Montessori, Arts.
  - Visual editors for Hero sections, Campus Tours, Faculty Showcases, and Tuition Schedules.
  - Public admissions application form feeding directly into the Student Directory.

### Module 14: Settings Suite, Document Branding & Letterheads
- **Frontend Code:** `public/assets/js/modules/settings.js`
- **Database Tables:** `tenants` (document_branding_json, custom_academic_config)
- **Key Actions:**
  - School Crest & Letterhead upload with live preview.
  - Grading Scale builder: define percentage boundaries, letter grades, and GPA points.
  - Automated database backup exports (compressed SQL and JSON).

### Module 15: Student & Parent Self-Service Portal
- **Frontend Code:** `public/assets/js/modules/portal.js`
- **Key Actions:**
  - Mobile-responsive student portal for viewing report cards, fee balances, and timetables.
  - Instant online tuition settlement via integrated Paystack modal.
  - Self-service CBT exam interface.

### Module 16: Backup Engine, Data Portability & Disaster Recovery
- **Code:** `src/Core/BackupEngine.php`, `cron/backup_engine.php`
- **Key Actions:**
  - Automated Grandfather-Father-Son (GFS) backup retention rotation: 7 daily, 4 weekly, and 3 monthly snapshots.
  - Dual-layer backup format: global compressed `lobey_os.sql.gz` and isolated tenant `{school_slug}_backup.json.gz`.
  - Automatic hygiene scripts clearing temporary files older than 24 hours.

---

# 6. Troubleshooting, Offline Behavior & System Recovery

### Common Operational Scenarios

#### 1. Internet Connection Dropped Mid-Operation
- **Symptom:** The browser displays a native offline banner or network disconnection alert.
- **System Action:** Lobey OS automatically switches to **Offline-First Mode**. The `SyncStatusBar` turns yellow.
- **User Instruction:** Continue working normally. You can admit students, record test scores, and issue fee receipts. All actions are safely stored in IndexedDB. When internet connectivity returns, the status bar flushes changes automatically.

#### 2. Staff Member Forgot Offline Terminal PIN
- **Symptom:** Staff member enters incorrect 4–6 digit PIN on the shared terminal login screen.
- **Resolution:**
  1. The School Owner or Principal logs in using their primary email and password.
  2. Navigate to **Staff Management** (`/staff`).
  3. Select the affected staff member and click **Reset Offline PIN**.
  4. Enter a new 4–6 digit PIN and click **Save**. The staff member can now unlock the terminal immediately.

#### 3. Unsynced Mutations Pending in Queue
- **Symptom:** The `SyncStatusBar` displays a yellow warning icon: `X pending changes`.
- **Resolution:**
  1. Verify the computer is connected to the local network or internet.
  2. Click directly on the **Sync Status Bar** and select **Force Sync Now**.
  3. The client sends a batch request to `/api/v1/sync`. Once processed, a green toast confirms: *"All changes synchronized"*.

#### 4. Clearing Stale Browser Cache without Losing Offline Records
- **Symptom:** UI updates are not visible after an operating system version update.
- **Resolution:**
  - Do **NOT** use "Clear all site data" in browser settings, as this removes unsynced IndexedDB records.
  - Instead, press `Ctrl + F5` (or `Cmd + Shift + R` on macOS) to perform a hard reload of the Service Worker and JavaScript application shell while preserving your local database.

---

# Audit Sign-off & Operational Approval

This User Guide and Operational Manual verifies that **Lobey OS (`v97`)** provides a robust, zero-build, local-first institutional platform capable of continuous school administration both online and offline.

**Manual Maintained By:** Lobey Operating Systems Engineering Team  
**Workspace Documentation Location:** [LOBEY_OS_USER_MANUAL_AND_OPERATIONS_GUIDE.md](LOBEY_OS_USER_MANUAL_AND_OPERATIONS_GUIDE.md)  
**System Flow & Algorithm Audit:** [LOBEY_SYSTEM_FLOW_AND_ALGORITHM_AUDIT.md](LOBEY_SYSTEM_FLOW_AND_ALGORITHM_AUDIT.md)  
**Deployment & Local Setup Guide:** [SETUP.md](SETUP.md)
