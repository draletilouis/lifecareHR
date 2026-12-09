# Lifecare HR

The [pilot acceptance worksheet](PILOT-ACCEPTANCE.md) contains the draft access matrix, leave cases and local PostgreSQL recovery procedure. For PostgreSQL outside Railway, run `npm --prefix replacement run migrate` from the repository root with the migration connection set before starting the server. Railway runs this step before deployment.

The active application is in `replacement/`. It uses the same technical stack as `C:\Users\hp\Desktop\chocolate-production-system`: Next.js 16 App Router, React 19, TypeScript, Tailwind CSS 4, PostgreSQL via `pg`, and PGlite for local use. The earlier Prisma/Auth.js code is preserved in `src/` but is no longer used by the root commands.

Run `npm --prefix replacement ci` then `npm run dev`. Open http://127.0.0.1:3100. With no `DATABASE_URL`, local data is stored in `replacement/.data/`. Set `SEED_ADMIN_EMAIL` and a 12-character `SEED_PASSWORD` in `replacement/.env.local` before first run. Use `npm run typecheck` and `npm run build` for validation.

For Railway, create a PostgreSQL service, set `DATABASE_URL`, `SEED_ADMIN_EMAIL`, `SEED_PASSWORD`, and `STORAGE_DIR=/data/documents` on the web service, and mount a volume at `/data/documents`. The root `railway.json` installs and builds the replacement app. The local PGlite fallback is blocked on Railway without a volume or PostgreSQL.

Set APP_URL to the public HTTPS origin and configure RESEND_API_KEY and EMAIL_FROM for password recovery. Reset links expire after 30 minutes and invalidate existing sessions when used. HR can assign leave allowances by employee, year and type. Approval enforces configured allowances. A type without an allowance has no cap. Requests spanning two years must be submitted separately. Suspended and terminated records retain their history and cannot sign in. For fictional local data, set DEMO_MODE=true before initializing an empty embedded database. This creates 1 administrator, 2 HR officers, 3 managers and 10 staff. From replacement/, run node tests/walkthrough.mjs after the build to exercise sign-in and approvals and generate screenshots using installed Edge.

For contract reminders, configure a separate Railway cron service using the same PostgreSQL database and run node replacement/scripts/reminders.mjs daily after the web service has initialized its schema. Set RESEND_API_KEY and EMAIL_FROM to a verified sender. Active HR and Super Admin users receive reminders 30, 14, and 7 days before expiry, using the Kampala calendar date.

For a repeatable board walkthrough, run `.\scripts\start-board-demo.ps1` and follow [BOARD-DEMO-RUNBOOK.md](BOARD-DEMO-RUNBOOK.md). It starts an isolated fictional demo database with HR, department-head, and staff accounts.


## HR operations

Open **HR operations** after signing in. Employees see their own payroll statements, attendance, appraisals, tasks and notifications. HR officers and hospital administrators share group-wide operational access. Companies and branches are administrative units within one trusted group. Use separate deployments, credentials, databases and storage for unrelated customers.

- Payroll supports recurring base pay, allowances and deductions in whole UGX. Generate each monthly period once per employee. A different HR officer must approve a statement before the employee can see it. Payroll accepts configured deductions; it does not calculate statutory PAYE or pension obligations, transfer money or submit tax returns.
- Attendance uses server timestamps for mobile browser punches. A verified reader gateway can POST to /api/attendance/device with the employee ID, direction (in/out), event UUID and UTC ISO timestamp. Sign the exact JSON bytes with HMAC-SHA256 and send the hexadecimal digest in x-reader-signature. Configure a random ATTENDANCE_DEVICE_SECRET (at least 32 characters) and ATTENDANCE_DEVICE_BRANCH. The gateway performs the biometric match. Events outside five minutes are refused. Repeating an accepted event is safe.
- Performance records a target, measured result and feedback under KPI, OKR, balanced scorecard or a custom framework. Recruitment has public vacancies at /careers, applications, interview dates and hiring decisions. Provision the selected employee through Staff directory.
- Lifecycle covers dated induction tasks, resignation notices, exit interviews and completion. Deactivate the employment record separately after an authorized exit.
- Reports download CSV registers. Use Leave policies to define a type and HR-only or manager-then-HR routing. Existing requests retain their routing. Employee notifications are persisted when actions occur and appear on the inbox's next page load.
- Generate DOCUMENT_KEY with a cryptographically secure generator (32 random bytes encoded as 64 hexadecimal characters). New uploads use AES-256-GCM. Back up this key separately and protect it as a production secret; loss prevents decryption. Earlier uploads remain readable in their existing format. Migrate existing documents under an approved retention/backup procedure. Confirm host, PostgreSQL, volume and backup encryption separately. The activity log records changes; restrict administrative database access.
- Run node tests/walkthrough.mjs from replacement/ after building. The isolated demo verifies payroll separation of duties, monthly generation, signed reader retries, appraisals, public applications, lifecycle, reporting access, organisation assignments, both leave paths, and the authorized decryption and unauthorized denial of a contract download. Screenshots are saved in screenshots/ at repository root.
