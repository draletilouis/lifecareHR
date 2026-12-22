# Payroll and navigation proposal

For review. See [the original brief](IDEA.md), [module dependencies](MODULES.md) and [the clickable example](docs/payroll-preview.html). The first target is one monthly UGX payroll for roughly 100 staff per organisation.

## Navigation

Group pages by work. Menu headings do not grant access or change which modules each organisation purchases or enables. Keep the existing routes, Alt+Q search, All menus and direct links. Show the current page and remember the last list filters. On narrow screens use a single labelled section selector and keep the main action visible.

| Main menu | Groups and destinations |
| --- | --- |
| Home | Role-specific shortcuts, pending approvals and exceptions as simple list links |
| Work | My tasks and inquiries, approvals, My payslips, My details, My team when permitted |
| People | Staff and departments, employment history, contracts, Payroll. Later add leave, time and performance |
| Operations | Inventory, Sales, Purchases. Each keeps its own lists, documents and setup |
| Finance | Accounts, Banking, Assets, Tax, Reports. Keep a single Finance module |
| Administration | Organisation modules, users and access, numbering, shared setup, change history |

Move setup and reports into their owning area. Keep global search for every permitted report. Hide empty groups, link directly when there is one destination, and let frequent users pin pages on Home. Keep platform administration separate. Do not expose unpublished payroll or staff names in search suggestions.

| Finance section | Existing pages and proposed links |
| --- | --- |
| Accounts | Chart of accounts, G/L entries, general journal, expenses, receivables and payables, periods |
| Banking | Cash book, bank reconciliation, approved payroll payment batches |
| Assets | Fixed asset register, acquisition and depreciation schedule |
| Tax | Tax balances, VAT filing, payroll obligations and remittance history as distinct destinations |
| Reports | Trial balance, profit and loss, balance sheet, cash flow and payroll cost by department |

## People → Payroll

Default to **Pay runs**. Keep four local tabs. Put settings behind a setup action, and keep contextual actions on the selected document.

| Tab | Content |
| --- | --- |
| Pay runs | Month, run number, type, status, staff count, net amount, next approver. Open a document with General, Employee lines, Exceptions and Approval history |
| Employee pay | Eligible employees and effective-dated pay profiles. Open one employee for salary history, recurring pay items, statutory details, payment method and masked account |
| Inputs | Batch journal for overtime, duty and night shifts, on-call, transport, housing, bonuses, unpaid time, arrears, advances, loan repayments and deductions. Validate CSV imports before applying |
| Reports | Payroll register, variance, earnings and deductions, liabilities, department cost, contribution schedules, payment status and year-to-date totals. Restrict identifiable exports |

**Payroll setup** holds pay calendars, cutoff, pay day, rounding and proration choices, pay components, dated statutory rules, approval assignments and Finance mappings. Review rules with a payroll owner before production. Use official [URA PAYE guidance](https://ura.go.ug/en/domestic-taxes/paye-rates/) and [NSSF membership and contributions](https://www.nssfug.org/about-us/membership/) for the applicable period. Review local service tax applicability and collection with the relevant local authority. Store rule source, effective dates, version and approver. Never default missing rules to zero. Keep PAYE and contributions separate from VAT and supplier withholding.

## Monthly run

1. **Prepare.** Choose month and pay date, assign a PAY number and snapshot eligible staff and effective terms. Check hires, transfers, termination dates, suspensions, rehires and final pay. Keep contractors outside the employee run unless explicitly classified. One regular run per organisation and period. Use linked supplemental or correction runs for differences.
2. **Calculate.** Split at effective changes using the organisation's approved proration method. Classify components separately for cash, taxable income, contribution basis, employer cost and G/L posting. Include non-cash benefits only in applicable bases. Use exact amounts and explicit rounding. Show each calculation and compare to the prior posted run. Recalculate drafts safely without duplicating inputs or consuming loan instalments.
3. **Review.** Block overlaps, missing profiles or rules, duplicate inputs, missing required payment details and negative net pay. Explain warnings for large changes, unusual hours, changed bank details and zero pay. Show the affected employees first. Reconcile headcount and total cash earnings less employee deductions to net pay. Employer contributions are additional cost.
4. **Approve.** Freeze the reviewed version. A different authorised HR officer can return with a reason or approve. A preparer, editor or substitute who contributed to the run cannot approve it. Record actor, time, version and comment. Changes invalidate approval. Recheck source revisions before posting. Native approval works without Tasks.
5. **Post and publish.** Write immutable employee entries, pay component lines, loan movements and a balanced summary journal in one tenant transaction when Finance integration is configured. Check open periods and mappings first. Reject repeated posting. Publish PDF payslips only from posted snapshots. Corrections preserve original entries, document links, payslips and approvals.
6. **Pay and reconcile.** Finance sees salary payable, employer costs and statutory liabilities by authorised dimension. Debit wage and employer expense accounts and credit net wages, deductions and contribution liabilities. Clear liabilities against the payment account only on payment. Give individually authorised payment staff a restricted bank file, with separate review for changed accounts. Track failed or returned payments and retries per employee. Reconcile the bank batch to actual payment entries. Record remittances and receipts separately. Exporting a payment file does not mark it paid.

Track document status separately from payment status. Suggested document states are Draft, Pending approval, Approved, Posted and Reversed. Payment states are Unpaid, Part paid, Paid and Returned. Display only relevant actions. If Finance is off, keep the payroll ledger and an authorised summary export. When Finance returns, explicitly reconcile historical batches before importing any journals.

## Access and rollout

- Payroll requires People. Default it on for eligible organisations under the existing module controls. Require explicit prepare, approve, post, pay and sensitive-export permissions. HR, manager, Finance and platform access alone must not expose individual pay. Employee self-service uses the authenticated employee link and tenant on every download. No public file links, salary amounts in notifications or sensitive bank details in audit logs.
- Protect every table with tenant row security. Keep salary profiles separate from the general employee list. Use unique keys for pay period, input origin, run revision, employee entry and posting/payment references. Record access to sensitive exports. Prevent normal removal while approvals or unsettled obligations remain. Retain history and enforce the module guard on screens, APIs, exports and jobs.
- **First release** covers profiles, pay items, dated rules, manual and validated batch inputs, calculation, variance checks, second approval, posting, employee PDFs, summary journals, bank export and core reports. Test one prior month against the authorised payroll register before a live rollout.
- **Next** keep payroll independent of leave and attendance. Consider richer final settlements, statutory submission adapters and bank integrations. Preserve manual inputs with duplicate-source checks.
- **Acceptance checks** include mid-month starts and exits, multiple rate changes, rounding boundaries, benefit treatment, tax thresholds, rejected runs, competing approvals, stale edits, duplicate posts, closed periods, partial payments, failed transfers, reversal, module disablement, two organisations and attempts to read another employee's payslip.

## Rules confirmed on 22 December 2026

The payroll review accepted the rules below as built, with one change: each employee has a pay cycle. Monthly is the default, and payroll staff can set twice a month or weekly.

- **Part periods:** base pay and allowances by calendar days. Recurring deductions in full.
- **Pay rises:** apply to the whole month they start from.
- **Unpaid days:** reduce base pay only.
- **Who is included:** active staff and those who left during the period. Suspended staff and contractors are left out.
- **Overtime:** approved hours at a rate entered for each person. On-call, night and duty pay go under Additional earnings.
- **Tax and NSSF:** all cash pay counts. Everyone is resident, in their main job and covered by NSSF until their pay profile says otherwise. Nobody has their main job elsewhere, so the second-job rule was left as it is.
- **Local service tax:** set from pay after PAYE and taken from July to October.
- **Approval, payslips, bank file and access:** as described in the [README](README.md).

Still needed before live payroll: the sign-off and the parallel run for one past month.

## Decisions to confirm before live payroll

Confirm the local service tax bands with the hospital's own council, the file format with the bank, and who stands in for an absent approver or payment officer. Use anonymised examples for testing.
