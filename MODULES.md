# Organisation modules for Lefori

**Proposal for review.** Give every organisation its own selection of modules. Start by making the existing HR features configurable. Then deliver Tasks and Inquiries as the first new module and Inventory with Purchasing as the first stock workflow. A hospital can run stores without a till, and an HR-only customer can keep its current experience.

## What the repositories show

Reviewed [Stockmaster v2, master at be464a3](https://github.com/draletilouis/stockmaster-v2/tree/be464a33bf728ff2c4b9ecf23a3f71dc7a595b6b) against Lefori HR at `013a615`. This is a static review of route registrations, handlers, services, configuration and menus. Coverage below describes workflows to bring across. It does not certify production behaviour or imply a shared database.

| Stockmaster evidence | What to carry forward |
| --- | --- |
| [Route registry](https://github.com/draletilouis/stockmaster-v2/blob/be464a33bf728ff2c4b9ecf23a3f71dc7a595b6b/src/routes/index.js), public/index.html and src/modules/finance/finance-routes.js | Include background operations and reports as well as visible menu items. Finance has its own route tree. |
| [Admin routes](https://github.com/draletilouis/stockmaster-v2/blob/be464a33bf728ff2c4b9ecf23a3f71dc7a595b6b/src/routes/admin.js) and src/services/*-access.js | Eight business switches cover services, deposits, signatures, deals, tasks/inquiries, customer photos, dual pricing and multiple currencies. Provide module switches and smaller settings within modules. |
| [Deals access](https://github.com/draletilouis/stockmaster-v2/blob/be464a33bf728ff2c4b9ecf23a3f71dc7a595b6b/src/services/deals-access.js), src/config/plans.js, business-types.js and ui-permissions.js | Deals combines plan eligibility, activation, action grants and record scope. Use that separation everywhere. Keep pricing and plan names open. |
| src/routes/enterprise.js, enterprise-shop-gateway.js, admin-growth.js and both portal directories | Separate enterprise operations, platform administration and ordinary organisation work. |
| [Lefori metadata](src/shared/meta.ts), [records](src/server/records.ts), [hooks](src/server/hooks.ts) and [tenancy](src/db/tenancy.ts) | Reuse Role Centers, lists, cards, actions, field visibility, department and self scope, tenant transactions and PostgreSQL row security. Port workflows into this framework. |

Lefori already has departments, employees, employment history, contractors, contracts, users, numbering, attachments and change history. The rest of the [HR roadmap](IDEA.md) remains planned. Stockmaster staff accounts map to users and permissions. They must never automatically expose employee pay, medical details or personnel files.

## Administrator experience

An organisation means one existing tenant. A branch, store or department is a scope inside it. A linked enterprise spans tenants only by explicit agreement.

* **Platform administrator** selects an organisation under Organisations → Modules, sets which released modules it may use, and can activate or withdraw them. This requires a new, separately authenticated platform permission. Existing hospital administrators never acquire access to other organisations.
* **Organisation administrator** opens Setup → Modules for their own tenant. They can add and remove eligible modules, configure settings and assign access. The platform can reserve a module for central management. Staff and department heads have no module-management rights.
* **Core stays on** for sign-in, organisation identity, users, permissions, module management, audit, basic settings and shared infrastructure. Optional modules do not grant rights to one another's data.

Show the organisation name and domain above a searchable, grouped catalogue. Each row shows status, purpose, requirements, roles with access, and last change. Distinguish Active, Available, Setup required, Disabled, Restricted and Coming soon. Explain locked controls. Provide templates such as HR only, Hospital stores, Retail, Services and Restaurant. Applying a template previews a difference and preserves unrelated selections by default.

1. **Add.** Preview prerequisites, affected menus, setup fields and proposed role grants. Require explicit acceptance for each added dependency. Save incomplete setup without opening operational access. Initialise numbering and defaults once. Enable after setup passes. Default new operational grants to none until reviewed.
2. **Remove.** Show dependent modules, open work, pending approvals, public links and scheduled jobs. Block removal while required dependants or unresolved obligations remain. Give authorised users links to resolve them. Allow one reviewed batch removal in dependency order. Never silently cancel orders, settle balances or delete records.
3. **Confirm.** Display the tenant, before and after selection and reason. Recheck eligibility, blockers and configuration version in the transaction. Save the change and audit event together. Refresh open clients and invalidate that tenant's caches.
4. **After removal.** Hide all entry points and deny new operations. Pause jobs and revoke public links. Keep records, files, numbering and posted history. Keep only minimal audit metadata visible in Core. Re-enabling restores existing data after grant review. Require explicit restart of schedules and new public links. Permanent erasure is a separate process.
5. **Emergency suspension.** A platform operator can immediately freeze access, including affected dependants, despite open work. Record the reason and outstanding obligations for controlled recovery. Plan expiry uses the same access checks and must never erase data.

For example, Life Care can enable Inventory, Batches and Purchasing while Nile Clinic remains HR only. Removing Inventory lists Purchasing and Batches as blockers. After disabling both and resolving outstanding stock work, removing Inventory leaves all three histories intact. Nile Clinic sees no change.

## Proposed catalogue

Each bold name is an independently selectable module unless marked Core. Requirements are proposed for Lefori. Optional links appear only when both modules are active and the user has permission. Split settings such as barcode printing from full modules.

### People and shared work

| Module | Scope and links | Requires |
| --- | --- | --- |
| **People** | Departments, employees, history, transfers, status and self-service. Extend to branches and lifecycle checklists, induction, resignations and exit interviews. | Core |
| **Contracts** | Existing employee and contractor agreements, private files, renewals, termination, expiry reminders | People initially |
| **Tasks and Inquiries** | Teams, queues, assignments, subtasks, participants, replies, evidence, related records, duplicate checks, recurrence, approvals with versioned snapshots, escalation, SLA monitoring, archive, restore and reports | Core users. Employee and customer links optional |
| **Leave** | Policies, entitlements, ledger, department and HR decisions, cover | People |
| **Roster** and **Attendance** | Draft, approve, publish and swap shifts. Mobile or biometric punches, corrections and daily register. Compare with expected shifts if Roster is active. | People each |
| **Payroll** | UGX pay, allowances, deductions, second approval, private payslips. Optional approved time inputs and summary journals. | People |
| **Performance** | Goals, reviews, scorecards and appraisal cycles | People |
| **Recruitment** | Public openings, applicants, interviews and decisions. Hire into People only with authority. | Core |

### Stores and procurement

| Module | Scope and links | Requires |
| --- | --- | --- |
| **Inventory** | Items, categories, units and conversions, locations, opening stock, barcodes and labels, adjustments, movement history, low-stock alerts and valuation | Core |
| **Batches** | Lots, expiry dates, expiry alerts, batch movements and traceability. Block disabling with remaining tracked stock. | Inventory |
| **Suppliers** | Supplier profiles, contacts, terms, history and related files | Core |
| **Purchasing** | Supplier quotations, attachments, purchase orders, approval, partial receipts, direct purchases and outstanding quantities. Optional payable posting. | Suppliers and Inventory |
| **Transfers** | Dispatch, in-transit quantities, confirmation, rejection and reconciliation. Require explicit linkage for cross-organisation transfers. | Inventory at both ends |
| **Department supplies** | Proposed hospital extension for requisitions, approval, issue to wards, returns and consumption by cost centre | Inventory and department directory |

### Commercial operations

| Module | Scope and links | Requires |
| --- | --- | --- |
| **Customers** | Contacts, activities, optional photos, account history and statements where permitted | Core |
| **Services** | Service catalogue, pricing and availability without stock movements | Core |
| **Sales and POS** | Quick sale, mixed lines, barcode entry, discount caps and overrides, dual pricing, payments, receipts and seller totals. Include returns, independent approval, refund and restock decisions. | Inventory or Services. Customers for named sales |
| **Quotations** | Customer quotes, status, PDF and spreadsheet output, conversion with source links | Customers and at least one catalogue. Sales for sale conversion |
| **Invoicing** | Individual and combined invoices, payments, status, PDFs and conversion from outstanding charges | Receivables |
| **Deals** | Pipelines, owners, activities, tenders, bid fees, costs, targets, monitoring, win/loss, reopening, forecasts and exports. Optional quotation, sale and expense links. | Customers |
| **Restaurant** | Menu items, checks, counter items, kitchen queue, refire, void, settlement and bulk orders with proformas and invoices | Sales and POS with a configured menu |
| **Signatures** | Authorised signers, versioned document snapshots, stamps and signature history | At least one of Quotations, Purchasing or Invoicing |

### Money and reporting

| Module | Scope and links | Requires |
| --- | --- | --- |
| **Receivables** | Customer balances, ageing, collections, statements, instalments, reminders, late interest and consolidation. Credit sale requires Sales too. | Customers |
| **Payables** | Supplier balances, ageing, due dates, payments and statements | Suppliers |
| **Deposits** | Customer and supplier opening balances, receipts, applications and separately authorised refunds | Customers or Suppliers for the relevant side |
| **Expenses** | Categories, books, evidence, submission, approval and reimbursement | Core |
| **Cashbook** | Cash and bank accounts, entries, receipts, payments and running balances | Core |
| **Cash flow** | Reconciliation, budgets, bills, loans, assets, goals and forecasts | Cashbook |
| **Finance** | Chart of accounts, balanced journals, reversals, period locks, ledger, trial balance, profit and loss, balance sheet and cash flow statement | Core |
| **Tax** | Codes, sales tax, transaction summaries, VAT returns, withholding and remittances. Validate local rules before release. | Finance |
| **Advanced reports** | Cross-module dashboards, profit analysis, CSV, workbook and PDF exports, scheduled reports and owner digests | At least one authorised source. Basic reports stay in each module |

### Shared services, enterprise and platform

* **Core infrastructure** includes numbering, attachments, option lists, branding, notifications, audit, imports and exports. For imports support templates, mapping, preview, validation, commit, reconciliation and safe rollback. Each operation inherits the source module and record scope.
* **Communication settings** control email, SMS quotas, receipt sharing, reminders, revocable public documents, delivery history and retries. Disable external delivery by default. Protect private HR files from commercial sharing.
* **Currency and pricing settings** cover base currency, multi-currency, rate snapshots, dual pricing and discount limits. Preserve historical amounts when settings change. Block unsupported currency changes with unsettled balances.
* **Enterprise** provides linked businesses, comparative dashboards, consolidated stock, statements, ledger, receivables, payables, expenses and approvals, alerts, staff access, reports and audit. Add central POS and shop operations only with explicit per-shop grants. Evaluate each tenant separately before aggregation. Never give enterprise accounts unrestricted database access.
* **Platform operations** cover registration, verification, provisioning, onboarding, organisation status, subscriptions, payment history, provider callbacks, usage limits, delegated monitors, service health, errors, audit and support imports. Keep payment integrations optional. Separate platform billing from tenant sales.
* **Growth administration** covers agents, referrals, funnel events, rewards and commissions. Keep this outside tenant menus. Do not implement data reset or hard deletion as module controls.

## Implementation sequence

### 1. Make current HR configurable

1. Introduce a typed registry in `src/shared/modules.ts` with stable keys, release status, required and alternative dependencies, settings, setup checks, blockers and owned resources. Validate missing keys, cycles and unowned resources in tests. Never use captions as IDs.
2. Extend [schema.ts](src/db/schema.ts) and Drizzle migrations with tenant module state keyed by tenant and module, scoped grants, a tenant revision and append-only module events. Store eligibility separately from activation. Restrict eligibility writes to the platform service. Record actor, authority, time, tenant, reason and before/after state. Use tenant IDs, tenant-local keys and row security for every tenant table. Test through the application role.
3. Enable all released modules by default and preserve explicit removals, platform restrictions and existing user permissions. Apply schema upgrades to all tenants, seed module data only on activation, and keep seeds repeatable.
4. Add a server resolver using [session.ts](src/server/session.ts) and [tenancy.ts](src/db/tenancy.ts). Derive the organisation from the authenticated host and session. The separate platform path must authorise the selected target before entering its tenant transaction. Deny unknown keys. Check eligibility, active state, dependencies, role or explicit grant, record scope and field permissions together.
5. Add module ownership to [meta.ts](src/shared/meta.ts). Guard list, get, insert, modify, delete, actions and attachment access in [records.ts](src/server/records.ts), plus direct queries, hooks, lookups, reports and files. Review employee lookups on Users, draft contract updates in [hooks.ts](src/server/hooks.ts), contract alerts, number series and audit payloads. Preserve integrity checks without leaking disabled records.
6. Filter the signed-in layout, dynamic pages, AppShell, NavBar, All menus, TellMe, RoleCenter, FactBoxes, saved views and shortcuts. Check requests independently of UI state. Refresh on revision change. Refuse stale configuration edits and serialise changes against affected posting operations.
7. Deliver organisation and platform screens with preview, apply and history. Preview and apply run the same validation. Apply checks the expected revision and re-evaluates blockers. Use distinct permissions for module changes, grants and sensitive actions such as refunds or journal posting.

### 2. Deliver workflows in testable releases

Releases A to G are built, and so are Performance, Recruitment and lifecycle. The [README](README.md) describes how each works. Payroll still needs its owner's confirmation and a parallel run before live use ([PAYROLL.md](PAYROLL.md)).

| Release | Deliverable | Exit demonstration |
| --- | --- | --- |
| A | Core controls above | Remove and restore Contracts for just one sample tenant. Existing users keep their roles and history. |
| B | Tasks and Inquiries, shared approvals and notifications | Assign a request, return it, resubmit evidence, approve the correct version and verify escalation stops. Leave and HR workflows keep their own approvals and appear together on Home and in Pending approvals. |
| C | Inventory, Suppliers, Batches, Purchasing, internal transfers and department supplies | Receive a partial order into two lots, transfer stock, issue to a ward and reconcile the quantity with movement history. |
| D | Customers, Services, Sales, returns, Quotations, Expenses and Cashbook | Complete stock and service sales, reject an excessive discount and refund once with correct restocking. |
| E | Receivables, Payables, Invoicing, Deposits, Finance, Tax and Cash flow | Reconcile a credit invoice, partial settlement and deposit, reverse a posting and test a locked period. |
| F | Deals, Signatures, Restaurant, advanced reports and external communications | Convert a deal, verify a signed version, settle a check and cancel a scheduled report by disabling its source. |
| G | Enterprise, cross-tenant transfers, broader platform operations and growth | Revoke one linked organisation and verify its records, totals and shop actions disappear immediately. |

Continue Leave, Roster, Attendance, Payroll, Performance, Recruitment and lifecycle work alongside these releases as capacity allows. Keep native approvals available without requiring Tasks. Build basic reports and audit with each release.

### 3. Data and operational safeguards

* Use immutable stock movements and balanced financial postings. Link each to its source and reversal. Enforce unique operation keys for retries, transactional quantity checks, precise decimal amounts and consistent rounding. Implement these rules before the first relevant posting workflow.
* Define which integrations are mandatory per tenant. If automatic accounting is configured, block disabling Finance until the integration is safely disconnected and reconciled. Never silently skip required postings. Preserve authorised historical statements without allowing drill-through to disabled records.
* Background jobs, queued emails, downloads, public links, integrations and enterprise calls must recheck status at execution. For external payments already in flight, retain verified events for reconciliation and prevent duplicate application.
* Treat any Stockmaster data migration as a separate opt-in project. Map business IDs to tenants explicitly, dry-run imports, reconcile quantities by lot, party balances and open documents, retain source identifiers and test replay. No live data movement is required for this plan.
* Roll out first to the two demo tenants, then one pilot organisation. Compare navigation, record counts, audit and access against the baseline. On failure suspend the affected module, restore the previous reviewed selection and reconcile pending jobs before resuming. Keep data and migrations intact.

## Acceptance tests for the first release

Extend [tenancy tests](tests/tenancy.test.ts), [contract tests](tests/contracts.test.ts), [staff tests](tests/staffRecords.test.ts) and [UI smoke tests](tests/ui-smoke.mjs). Add module policy and lifecycle suites.

- Existing tenants retain access after migration and a repeated seed. New organisations start with every released module enabled. Core cannot be removed.
- An organisation admin cannot target a different tenant or unlock a restricted module. HR, head and staff cannot change activation. A platform admin can select the intended organisation without receiving HR record access.
- Disable Contracts with a second browser session open. Verify menus, counts, search, direct URLs, API reads and writes, renewals, downloads, related lookups and reminders all respect the change. The other tenant continues normally.
- Reject disabling People while Contracts depends on it. Resolve blockers, review both changes and commit once. A stale preview or failed audit write leaves the original state untouched.
- Restore Contracts and verify original IDs, files, status, number sequence, field restrictions and department scope. No duplicate defaults, reopened public links or duplicate reminders.
- Verify a Core-only organisation can still sign in, administer users, view module history and enable People. Run typecheck, automated tests, UI smoke checks and production build before rollout.
