# Lefori HR

A multi-tenant HR system by Lefori, built the Business Central way. Each customer organisation is a tenant with its own data; Life Care Hospital Arua is the first. "Lefori HR" is a working name. See [IDEA.md](IDEA.md) for the plan.

## Run it

```powershell
npm install
npm run dev
```

Open http://localhost:3100. With no `DATABASE_URL`, data is kept in an embedded database in `.data/`, created and filled with fictional departments, employees and test accounts on first start. Press **Alt+Q** anywhere to search for pages and actions.

The sample database has two tenants. http://localhost:3100 (or http://lifecare.localhost:3100) opens Life Care Hospital: sign in as daniel@example.test (Administrator), grace@example.test (HR Officer), ruth@example.test (Department Head, Nursing) or joel@example.test (Staff). http://nile.localhost:3100 opens Nile Clinic: alice@example.test (Administrator) or ben@example.test (Staff). All use the password `Lifecare-demo-2026` and are listed on the sign-in page (local sample database only).

For a real installation set `DATABASE_URL`, plus `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` (at least 10 characters) for the first administrator. On an empty database these also create the first tenant (`SEED_TENANT_SLUG`, default `main`, and `SEED_TENANT_NAME`). Administrators create the other users and set their passwords from the Users page.

## Platform administration

Open **Platform administration** from the sign-in page or visit [the local console](http://localhost:3100/platform). The embedded demo includes `platform@example.test` with the demo password `Lifecare-demo-2026`. Organisation administrator logins cannot open the console. Platform sessions are separate and expire after 30 minutes of inactivity or eight hours in total.

For production, run `npm run db:migrate` before starting the new version. Set `SEED_PLATFORM_EMAIL` and `SEED_PLATFORM_PASSWORD` for the first startup, using an email up to 90 characters and a unique password of 10–200 characters. Open the console over HTTPS. Remove the seed password from the environment once the account exists. Seeding runs only while the platform administrator table is empty. The production console has no default login. The application database owner needs access to the new `platform` schema. Keep the tenant role `lefori_app` outside that schema.

Before adding a second organisation, configure `PLATFORM_DOMAIN` with working subdomain routing and TLS, or use individually configured custom domains. Set `DEFAULT_TENANT` to the original slug if the original organisation should keep using an unmatched address. A short name such as `green` resolves at `green.localhost:3100` locally. Creating an organisation does not configure DNS or send email. Share the first organisation administrator's password privately and have them change it after signing in.

Search for an organisation and check the selected name and short name before confirming a change. The console shows the last 20 organisation and module changes for that organisation.

| Action | Result |
| --- | --- |
| Add | Activates a module and allows local management. |
| Remove | Disables access, retains data and blocks local reactivation. The same dependency and unfinished work checks apply as in local Setup. |
| Restrict | Prevents local activation of a module that is already off. |
| Allow local setup | Removes the restriction without enabling the module. |
| Suspend | Signs out the organisation's users and prevents sign-in until reactivation. |

Use `node tests/platform-smoke.mjs` with the disposable demo setup described below. It creates an organisation and changes module settings.

## Organisation modules

Sign in as an administrator at the organisation's address and open **Setup → Organisation modules** or **Manage modules** on Home. All modules start enabled, including People, Contracts and Tasks & Inquiries. Explicit removals and platform restrictions persist across restarts. Removal keeps the records. Remove Contracts before People, and close outstanding work before removing Tasks & Inquiries. User accounts, module administration and audit remain available. Changes are recorded in Change history.

In **Work → Tasks & Inquiries**, choose **New task or inquiry** and assign it to another active account. Participants can reply and attach evidence. The assignee submits a response. The requester approves it or returns it with a reason. Administrators can see and cancel work across their own organisation. Other users see only their own requests and assignments. The notification bell shows unread activity. Attachments are locked during review and after closure.

The server checks module availability on each operation. Open clients check for configuration changes every minute. A change reloads the workspace, so finish unsaved work before changing modules.

Run the migration before starting an upgraded PostgreSQL installation. The embedded demo migrates at startup. For browser tests, use a fresh directory in `LIFECARE_SAMPLE_DIR` with no database URL and set `LIFECARE_TEST_PORT` to the isolated server's port. With Playwright and Chrome available, run `node tests/modules-smoke.mjs`.

## Attendance, leave and duty roster

Apply migrations through 0019 in journal order. The local demo migrates automatically. Each organisation can turn Attendance, Leave and Duty roster on or off separately while People is enabled. Removing access preserves records. Time records and approvals are independent of payroll.

- **People → Leave** lets HR set yearly policies and add holidays. Weekdays exclude weekends and configured holidays. Calendar counts every date. Roster counts published shift dates. Enter policy days as a suggestion, then use **Balances → Allocate days** to post actual allowances for one person or all unallocated active staff. No statutory entitlement is assumed. Negative entries correct allocations. Use separate requests for different calendar years.
- **Work → My leave** lets staff select dates and optional cover. Pending paid requests reserve days. A department head (or administrator) reviews first, then a different HR officer or administrator. The applicant, preparer and nominated cover cannot approve. Review history on the request. Approved requests can be cancelled by HR with a reason. The cover employee sees dates without the leave note.
- **People → Duty roster** creates one shift per day, repeated across up to 31 duty days. Submit drafts to a different HR officer or administrator for review, then publish. The schedule shows seven days from the selected date. **Work → My duty roster** lets staff request exchanges. The counterpart accepts before a manager approves. Overnight shifts belong to their start date.
- **Work → My attendance** records one clock pair per day in Kampala time. Correct a missing or mistaken punch through **Corrections**. Managers can import up to 500 completed pairs per CSV with columns `no,day,startTime,finish` (YYYY-MM-DD, HH:mm). Approved leave appears on the charged dates in the daily register and monthly timesheets. Conflicting biometric punches are flagged in the preview and cannot be approved while the leave stands. Imported pairs and corrections require independent approval. This is a file interface for device exports. Use **Timesheets** to export a month. Print uses the browser print dialog, including Save as PDF. Expand paged tables before printing.
- Leave uses whole days. Payroll adjustments are maintained separately.

For the local demo, Grace can allocate annual days, Joel can submit a leave request, Ruth can review Nursing requests and Grace can give final approval. Use `tests/time-smoke.mjs` only on disposable sample data.

## Performance, recruitment, joining and leaving

Migration 0026 adds three modules and turns them on for every organisation. Performance and **Joining & leaving** need People. Nobody decides on their own record in any of them, administrators included.

- **Performance.** HR opens a cycle with a weighted scorecard and says how much goals count. Goals, KPIs and OKRs are agreed with the line manager and carry measured progress. A review goes from self assessment to the manager, then to someone else in HR, and only then to the employee, who sees no score before it is shared. Closing a cycle cancels unfinished reviews.
- **Recruitment.** Department heads request vacancies and HR opens them. A vacancy appears at `/careers/<organisation short name>` only when HR ticks **Show on the public careers page**. Applicants can attach one PDF or Word CV of up to 5 MB. Interviewers see the applicant and their own scores. An offer needs an interview score, and a second person in HR confirms the hire, which creates the employee and starts the induction. No email is sent. **Erase personal details** clears a rejected or withdrawn application once its files are removed.
- **Joining & leaving.** Checklists for HR, the manager and the employee, which HR edits under **Checklists**. Staff resign here and can withdraw until HR accepts. Only the employee and HR read the exit interview. **Finish and end employment** works on or after the last day when every step is done. It does not block the sign-in account, and the page says when one is still active.
- **Reports** adds Leave balances and Pending approvals. Home counts what waits for you in every module, including leave requests. Leave keeps its own approval by the department head and then HR.

Run `node tests/hr-growth-smoke.mjs` against a disposable demo.

## Navigation and monthly payroll

Apply migrations 0016 and 0017 in order after 0015, and 0027 for pay cycles, before upgrading a PostgreSQL installation. The local demo migrates automatically. **Work** contains tasks and personal payslips. **People** groups employee records, contracts and payroll. **Operations** opens Inventory, Sales and Purchases. **Finance** groups Accounts, Banking, Assets, Tax and Reports. Administration contains Users, numbering, modules and audit. Use Alt+Q or All menus to reach permitted pages directly.

Payroll requires People. Assign **Payroll access** on each User Card. The preparer maintains profiles, reviews monthly inputs, submits and posts. A separate reviewer returns a run with a reason or approves it. The payment officer needs the payment permission plus Finance posting access. The module starts enabled where People is available. Ordinary HR and Finance access do not unlock the payroll register.

1. In **People → Payroll → Employee pay**, choose an employee, choose a pay cycle (monthly by default, twice a month or weekly) and enter base, allowances and recurring deductions in whole UGX for one pay period, starting from the effective month. Current active employees and employees terminated during the month are included based on employment dates. Check suspended staff and historical status manually. Base and allowances are prorated by inclusive calendar days. Recurring deductions apply in full.
2. Check **Employee pay** before processing. Defaults assume resident primary employment, all cash wages taxable, NSSF coverage and local service tax based on pay after preliminary PAYE. Select exemptions and assessment amounts per employee. The first posted July–October assessment sets the annual LST amount, collected in quarters during those four months. Review joiners and any missed instalments separately. Confirm assessments with your local council. LST reduces the final PAYE base.
3. In **Loans**, schedule principal only for an existing employee receivable in 1450. Post advances separately. Only posted runs recover instalments. In **Time adjustments**, enter monthly overtime hours, rate and unpaid days or import the template. A different officer approves these records. Clear overlapping manual overtime in Inputs. Recalculate affected drafts.
4. Create a pay run for one pay cycle. Only staff on that cycle are included. Twice a month covers the 1st to 15th and the 16th to month end. A weekly run covers seven days from the date you choose, is paid no later than seven days after it ends and counts in the month it is paid. PAYE, NSSF, LST and loan instalments are worked out for the whole month and spread over the runs paid in it, so the last run brings them to the exact monthly amounts. Post runs of one cycle in date order. A day already paid by a posted run is never paid again. Review **Uganda deductions and adjustments**, then verify the lines. For adjustments, **Inputs** accepts employee number, extra pay, manual overtime, other deductions and a note. Enter zero where appropriate. Inspect employee bank details before submission. The approved details are frozen for payment.
5. A separate officer reviews the run. Changes require returning it to Draft. Post on or after the pay date. Posting creates private employee PDFs and, with Finance enabled, a summary journal without employee details. Payroll supports one run for each pay period, a full reversal before payment and a replacement run. Reverse later runs for the same staff first. Runs posted while Finance is off require separate journal reconciliation.
6. In **Finance → Banking → Payroll payments**, open a batch. The payment officer can export a generic CSV of outstanding balances. Import account numbers as text and check the format with your bank. Record confirmed transfers by employee and amount or settle all remaining balances together. Each reference must be unique. Reconcile in Finance. The app does not transmit payments or file statutory returns. A payment blocks reversal.

The payroll engine uses the [URA rates](https://ura.go.ug/en/domestic-taxes/paye-rates/), [July 2026 transition](https://ura.go.ug/en/changes-to-paye-return-form-following-the-income-tax-amendment-act-2026/), [URA employment income guidance](https://ura.go.ug/en/employment-income/), [NSSF membership guidance](https://www.nssfug.org/about-us/membership/) and [KCCA local service tax schedule](https://www.kcca.go.ug/uploads/Local_Service_Tax_FAQs.pdf). Confirm eligibility and any special treatment before live use.

For the local Life Care demo use Daniel to prepare and post, Grace to approve and Joel for **Work → My payslips**. Fresh Life Care demos include eva@example.test for payments and fictional bank details. Existing organisations keep their users and bank details. The [fictional sample inputs](docs/demo-payroll-inputs.csv) match the original 11 active employees. Never import these illustrative figures into live records. Test with `node tests/payroll-smoke.mjs` on a disposable demo.

## Finance

Apply migrations 0014 and 0015 before starting the PostgreSQL app. Finance starts enabled for each organisation. Administrators can remove it and restore it without losing journals. In **Users → Finance access**, grant **View books and reports** or **Manage and post**. Administrators have full access and alone can permanently close completed days. Finance access includes historical financial activity and party names across all modules. Opening a source document also requires access to its module.

Select **Finance → Chart of accounts** and an account number to inspect entries. Select a document for both sides of the posting. Operational entries are calculated from posted invoices, payments and stock movements, including those recorded before Finance was enabled. Correct these in the source module. Manual journals and expenses use GL numbers, support one linked reversal and remain in the ledger. Amounts are stored in thousandths of UGX. In the chart, debits are positive and credits are negative.

- Sales recognise net revenue, VAT, withheld credits, receivables and cost of sales. Purchases use receipt valuation, recoverable input VAT, withholding payable and vendor balances. Cash, bank, mobile money and card payments clear the corresponding balance.
- Opening stock offsets equity. Standalone receipts use Unmatched receipts until cleared by journal. Counts, issues, disposals and adjustments outside invoicing use Inventory adjustments. Transfers have no net financial impact.
- **Record expense** posts a paid expense. Use **New journal** to split input VAT or record a tax remittance. Journal adjustments affect tax account balances only. Invoice VAT registers remain tied to the original documents.
- Ageing and the balance sheet use an as-of date. The cash flow report shows movement by payment account. Trial balance shows closing balances and profit and loss uses the selected interval. Export the filtered rows with **Export CSV**.

### Bank reconciliation

Use **Finance → Bank reconciliation** for the 1010 Bank account. Import the CSV template with Date, Reference and Amount columns or enter individual lines. Dates are YYYY-MM-DD. Deposits are positive and withdrawals negative. Include the opening entry on the first statement. Subsequent statements start at the previous closing balance. Review suggested matches and resolve unmatched lines before finishing. Outstanding book entries carry forward. Keep the exported matches with the original statement.

### Fixed assets

**Finance → Fixed assets** records a new acquisition against a payment account or opening equity. Do not register a previously posted acquisition again. The schedule allocates cost less residual value over the useful life in whole months, starting in the month of service. Select the asset and a date, check the charge and post month-end journals (5400 expense and 1510 accumulated depreciation). Post due charges before closing a period. Acquisitions and posted depreciation cannot be reversed from general journals.

### VAT filing

Use **Finance → Tax filing → Tax setup** to maintain the same organisation settings used by sales and purchases. Completed months support administrator submission after review. The VAT preview is derived from operational postings including credits and reversals. Review manual tax entries separately and file those periods through the portal. Withholding figures are for reconciliation only. The review CSV is a working paper. **Record portal filing** keeps a snapshot and an externally obtained receipt.

Provider submission is off by default. Configure the server-only environment variable `FINANCE_FILING_PROVIDERS` with a JSON object keyed by tenant UUID. Each entry needs an HTTPS `url` and bearer `token` for an authorised adapter. The application sends an HTTP POST after administrator confirmation with `{id,type:"VAT",report}`. The report includes month, TIN, currency, scale, totals and supporting entries. Amounts are thousandths of UGX. The provider must transform and validate the report for the destination, honour the `Idempotency-Key` header and return a successful response with `{id,status:"accepted",receipt}` only after acceptance. An unconfirmed request remains pending. Verify its status before retrying with the same identifier. No live provider or credentials are bundled.

Run `node tests/finance-smoke.mjs` on an isolated demo. The test posts financial entries.

## Sales

Open **Sales** and choose **New sale**, or open the Sample Community Clinic quote in the Life Care demo. Select a customer for credit terms or use a walk-in sale. Scan a barcode or select an item. Prices and discounts are per base unit, including when selling a pack. Convert a quote to an order, optionally release it for review, then post the invoice. Only posting issues stock. A sale uses one location and the earliest available unexpired lots unless you select a lot.

Operators can prepare quotes and orders. Managers maintain customers, post sales, record payments and issue full credit notes. Confirm refunds separately before restocking. Payment entries record activity only. The Sales VAT register uses invoice and credit dates and preserves the original rates. For withholding, record the certificate when settling a named customer's invoice in full at posting.

Sales requires Inventory. Apply migration 0013 on PostgreSQL. It enables Sales for organisations with Inventory. Reopen released orders or post them before removing Sales or changing module availability for Taxes. Run `node tests/sales-smoke.mjs` against a disposable demo as described above.

## Deals, Restaurant, Signatures, Reports and External sharing

Migration 0024 adds these modules and turns each on where the modules it needs are active. Nothing is shared outside the organisation until an administrator allows it.

- **Deals** requires Sales. Operators work their own deals and managers see all of them, reassign owners and set monthly targets. A quote made on a deal is an ordinary Sales quote. A manager wins the deal, which turns the quote into a sales order. Costs on a deal are for judging it and post nothing to Finance.
- **Restaurant** requires Services. A dish is kept as a service and a counter item is a stock item, so settling a check posts one Sales invoice. Kitchen and bar items join the queue when the order is sent. Only a manager voids something already sent, and only a manager settles. Bulk orders can have a proforma, which becomes the invoice.
- **Signatures** covers quotes, orders and invoices. An administrator authorises signers. Signing needs the signer's password and keeps a copy of exactly what was signed. The page shows when a document changed afterwards. This is an internal record of approval, not a certified electronic signature.
- **Reports** exports CSV, Excel and PDF. A schedule runs with its owner's access and delivers to people who may open the report. Removing a source module stops the schedules that use it, and they need an explicit restart. The server checks for due reports every minute.
- **External sharing** makes a link to one document as it stood at that moment. A link expires after 7, 30 or 90 days, can be revoked, and ends for good when links or a source module are turned off. Only a hash of the link is stored.

Email stays unavailable until `MAIL_API_KEY` and `MAIL_FROM` are set for a [Resend](https://resend.com/docs/api-reference/emails/send-email) account and an administrator turns it on. Failed messages are tried three times. Scheduled report emails say a report is ready and hold no figures.

Run `node tests/release-f-smoke.mjs` against a disposable demo.

## Linked organisations and platform operations

Migration 0025 adds these and turns **Linked organisations** on for every organisation. Nothing is shared until an administrator agrees a link.

- **Linking.** The organisation that shares chooses the areas under **Administration → Linked organisations → Links** and gets a code that works once, for seven days. The other administrator joins with it. Either side ends the link at any time, and records, totals and actions disappear for the other side with the next request. Removing the module ends every link for good.
- **Access.** Administrators can view what is shared. Other people need a grant, and selling or approving there always needs **View and act**, for administrators too. The server reads each organisation separately, checks the link again on every request and only then adds figures up. Links live in the `platform` schema, which the tenant database role cannot open.
- **Linked transfers** move stock between two organisations. Account 1480 holds the value on both sides and cancels out when the two are read together. The sender can take back or write off what is still on the way, even after the link ends.
- **Platform console.** `/platform` has Registrations, Billing, Growth, Support, Service and Team. The public form at `/register` starts closed, and a request creates nothing until someone verifies it. Billing records what organisations pay Lefori and never switches an organisation off by itself. A user limit applies to new and reactivated users. Lists prepared by support create nothing until the organisation's administrator accepts them under **Organisation modules**.
- **Payment callback.** `POST /platform/api/billing` answers 404 until `BILLING_WEBHOOK_SECRET` is set. Each message needs an HMAC-SHA256 signature, is applied once, and waits for a person when it does not match a subscription.

Run `node tests/release-g-smoke.mjs` against a disposable demo.

## Purchases

Open **Purchases** beside Inventory, or use Alt+Q for purchase orders, vendors and posted invoices. The embedded Life Care demo includes a fictional vendor and an unposted quotation. Other organisations start with empty purchase lists. Apply migration 0012 before starting a PostgreSQL installation.

Purchases requires Inventory and starts enabled where Inventory is active. Platform and organisation administrators can control it per organisation. Inventory viewers can see purchase costs, vendor details, statements and payments. Operators can prepare and edit quotes and draft orders. Inventory managers and organisation administrators maintain vendors, release orders, post deliveries, record payments and reverse invoices. Receive or close released and partially received orders before disabling Purchases or Tax management. Removing Purchases retains its history.

1. Set up an active vendor with payment terms in days. Use **New order** or **From replenishment**. Suggestions cover all locations and deduct outstanding quantities on released and partially received orders. Review and remove items for other vendors. Enter unit costs in UGX per base unit, including when ordering packs.
2. Save an order or quotation, attach supporting files and review the totals. **Convert & release** turns a quotation into an approved order with the same document number. **Release** makes a draft available to receive. Neither changes stock. Reopen before the first delivery to revise the order.
3. Use **Receive & invoice** once per vendor invoice. Enter the quantities delivered, using zero for deferred lines. Each item may appear once, with one lot per delivery for tracked stock. Each partial delivery requires its own vendor invoice number. Posting creates a linked stock receipt and invoice in the same transaction. Do not also enter a manual inventory receipt.
4. For full payment at receipt, enter the payment method and reference. Optional withholding uses the existing tax setup. Otherwise record payment later from Posted invoices, including instalments. The vendor statement shows outstanding amounts and due dates. Recording payments does not transfer funds or create general ledger entries.
5. Use **Reverse** on the invoice to correct an entire delivery. First resolve any later movements on the affected stock and confirm that recorded payments have been refunded or voided. The reversal offsets stock and tax and restores outstanding quantities unless the order was closed. **Close remainder** cancels undelivered quantities only.

Run tests/purchases-smoke.mjs only against a disposable demo on LIFECARE_TEST_PORT. It posts test purchases, records a payment and reverses the test invoice.

## Inventory

Open **Inventory** from Home or use Alt+Q to find items, journals, availability, ledger entries, replenishment and setup. Inventory starts enabled. Organisation administrators have manager access. On a User Card, choose **Inventory access** to grant another user read access (including costs), journal preparation, or management and posting. Changing this permission ends that user's sessions. Removing Inventory requires all drafts and pending journals to be resolved. Restoring it retains stock and ledger history.

1. Add locations, units and categories in Setup. Each organisation starts with MAIN, GENERAL and seven units. Life Care’s local demo includes fictional inventory. Production organisations start empty.
2. Create an item or import up to 200 cards from the CSV template. Item numbers can be automatic or manually supplied. Each item has a fixed base unit, an optional pack with an integer conversion factor and optional lot tracking. Select these carefully before saving. Block an obsolete item to prevent further posting. This keeps historical entries intact.
3. Open **New journal**, select Opening or Receipt and add lines. Enter quantities in the selected unit and costs in whole UGX per base unit. Tracked receipts need a lot number and expiry date. A keyboard barcode scanner can enter codes into the journal. Print a Code 128 label from the item card.
4. Save a draft and attach evidence. A preparer submits the journal for manager approval. A manager can post a draft directly. A submitted journal requires a different manager from the creator to post it. Managers can return it for corrections. Stock changes only on posting.
5. For Issue and Transfer, leave the lot blank to split across unexpired lots in order of expiry. Transfers post both locations in the same organisation together. Use Disposal for expired stock. For Count enter the actual quantity, including zero. If another posting changes that balance before posting, recount and save the updated draft.
6. Review the item ledger and follow document numbers to the posted journals. Reversal adds opposite entries and requires a reason. If the affected stock has moved again, use a separate correcting journal.

Quantity and value use thousandths internally. Outbound stock uses the weighted average cost of its location and lot. Transfers move that value with the stock. Valuation includes expired inventory until disposal. Replenishment excludes expired quantities and uses the item target and default cost. All monetary values are UGX. These journals do not post to a general ledger.

### Purchase taxes

Tax management starts enabled per organisation. The platform console can restrict it. Resolve draft and pending receipts before removing it. Existing postings retain their original valuation. The tax register is available inside Inventory and shares its read permissions.

1. As an organisation admin, open **Inventory → Taxes → Tax setup**. Confirm registration, TIN, rates, default treatment, input VAT eligibility and whether receipt costs and selling prices include VAT. Registration and recovery start off and the initial treatment is out of scope.
2. Choose an override on each item if needed. Retail and wholesale previews use the organisation’s sales settings. The organisation can record supplier VAT even when it cannot recover it.
3. On a Receipt, enter the supplier invoice number under External reference. Review each line’s VAT treatment and eligibility. Recoverable VAT is excluded from stock cost. Other VAT stays in stock. For eligible purchases paid in full at receipt, explicitly select withholding and check the rate on the pre-VAT total. Record a certificate reference if available.
4. Review the breakdown before posting. If tax setup changes, review and save outstanding receipts again. Posted receipts retain their original rates. Reversals offset the original amounts on the reversal date. Filter the register by date and treatment and export CSV. Clear the treatment filter for document-level withholding.

These entries do not initiate payments, issue certificates, file returns, remit taxes or record sales. Confirm applicable rates and eligibility before using the presets.

The inventory workspace fetches the organisation’s inventory and ledger together, with local search and filtering. Use `node tests/inventory-smoke.mjs` against a disposable demo for the browser test. Do not run the smoke test against business data.

## Hosting on Railway

`.railway/railway.ts` describes the whole Railway project (app service, Postgres, volume, domain). The app builds with `npm run build`, runs `npm run db:migrate` before each release, starts with `npm run start` and waits for `/api/ready` before switching traffic. That address answers 200 only when the database holds the newest migration of the running version. Railway no longer reads `railway.json`. After changing the file, preview with `railway config plan` and apply with `railway config apply`. The file lists every resource in the project, and an apply deletes any resource left out of it. The service needs:

- `DATABASE_URL`: the Railway PostgreSQL connection (a reference to the Postgres service's variable).
- `STORAGE_DIR`: a folder on a Railway volume for attached files, for example the volume's mount path.
- `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD`: the first administrator, created once while there are no users. Remove the password variable after the first sign-in.
- `PLATFORM_DOMAIN` (optional): the domain under which each tenant gets an address `<slug>.<PLATFORM_DOMAIN>`. A tenant can also have its own domain (the `domain` column of `tenants`).
- `DEFAULT_TENANT` (optional): the slug of the tenant served at addresses no tenant claims. While there is only one tenant, every address serves it.

The database user must be allowed to create the `lefori_app` role in the tenants migration (Railway's `postgres` user is).

Without `DATABASE_URL` a production start refuses to serve, so the sample accounts can never appear on a real installation. `LIFECARE_DEMO=1` turns that guard off for a sample-data demo.

On this Windows machine Application Control blocks Next.js's native compiler, so `scripts/next.mjs` switches to the WebAssembly compiler with webpack. Hosting on Linux uses the normal compiler.

## Checks

```powershell
npm run typecheck
npm test
npm run build
```

The browser tests in `tests/*-smoke.mjs` each need a fresh demo server. `stock-requests-smoke.mjs` covers Transfers and Department supplies. `cash-smoke.mjs` covers Expenses, Cashbook, Deposits and Cash flow.

## How the framework works

- `src/shared/meta.ts` describes every table, page, role, Role Center and permission set. A new module is mostly new entries here plus its database table.
- **Tenants.** `src/db/tenancy.ts` finds the tenant of a web address and runs work inside it using `inTenant` or `withTenant`. The transaction sets `app.tenant_id` and switches to `lefori_app`. Every public application table except `tenants` has a database-assigned tenant ID and a row-level security policy. Business keys, number series and attachments are scoped to each tenant. **A new tenant table needs `tenantId: tenantId()` in the schema and `ENABLE ROW LEVEL SECURITY` plus a `tenant_isolation` policy in its migration.** Platform accounts and sessions live in a separate schema. The platform service checks its own session before selecting an organisation and uses tenant transactions for module changes.
- `src/db/schema.ts` holds the database tables. After changing it, run `npm run db:generate` to create a migration in `drizzle/`. Production runs `npm run db:migrate` at release time.
- `src/server/records.ts` is the one place records are read and written. It checks permissions, validates fields and writes the change log. Record scope (own records, my department) and hidden fields are enforced here, so the browser never receives what a role may not see.
- `src/server/hooks.ts` holds table rules, like Business Central triggers: employee numbering, full names, employment history, and refusing unsafe changes.
- `src/server/session.ts` and `src/server/password.ts` handle sign-in, always inside the tenant of the web address, so an account or session of one tenant never works at another's address: scrypt password hashes, hashed session tokens, 1-hour idle and 12-hour absolute timeouts, and a 15-minute lock after 5 failed attempts.
- Tables can have **actions** (like Activate, Renew, Terminate on a contract), run by `runAction` in `records.ts` in one transaction, and a **lock** that makes a record read-only once it leaves Draft.
- `src/server/files.ts` keeps attachments outside the web folder (`.data/files`, or `STORAGE_DIR`). The file type is read from the content, only PDF, Word, JPEG and PNG up to 10 MB are accepted, and downloads check the same permissions as the record.
- `src/server/noSeries.ts` hands out document numbers (EMP-0001, CON-0001, CTR-2026-0001) safely.
- `AppShell` provides search, contract alerts, personalisation and account controls. `NavBar` groups the work areas, Reports and Setup in a single row below it. All menus exposes the full set of destinations for the current role, including those hidden on smaller screens. The areas and permissions are defined in `src/shared/meta.ts`.
