# Lifecare HR — the idea

A web HR system for Lifecare Hospital Arua (about 100 staff). It replaces paper HR records and approvals. Later it should serve other hospitals too, each with its own separate data.

## Who uses it

- **Staff**: see their own record, request leave, see their roster, payslips, tasks and notifications.
- **Department heads**: plan their department's roster and review their team's requests.
- **HR officers / hospital In-Charge**: keep records, give final approvals, run payroll, produce reports.
- **Hospital administrator**: full access, gives out roles, checks the activity log.

Each role gets one inbox showing what is waiting for them and who has to act next.

## Modules

See the [Stockmaster review and organisation module plan](MODULES.md) for the expanded catalogue, administrator controls, dependencies and rollout.

1. **Staff records**: one record per employee, with job, department, contract, status and history (transfers, suspension, rehire). Personal, medical and bank details are visible only to the right people.
2. **Leave**: leave types and policies, allowances per employee and year, a leave ledger that explains every balance, and approval by the department head and then HR.
3. **Contracts & documents**: contract files kept private, expiry tracking and renewal reminders.
4. **Duty roster & attendance**: department heads draft day, week or month rosters, the In-Charge returns or approves them, and they are published to staff. Staff clock in and out on mobile or a biometric reader. There is a daily register (expected, late, absent), punch corrections with approval, shift swaps, and cover when someone goes on leave.
5. **Payroll**: base pay, allowances and deductions in UGX. Statements are generated each month and approved by a second HR officer, and staff can download a PDF payslip.
6. **Performance**: goals and appraisals (KPI, OKR, scorecard).
7. **Service desk / tasks**: send tasks to colleagues, resolve them and confirm, with evidence.
8. **Recruitment**: public vacancies, applications, interviews and the hiring decision.
9. **Lifecycle**: induction checklists, resignations, exit interviews.
10. **Organisation**: companies, branches and departments.
11. **Reports & audit**: headcount, leave balances, pending approvals, contracts expiring soon, CSV and PDF downloads, and a full activity log.

## Built the Business Central way

The system should work and feel like Microsoft Dynamics 365 Business Central. Every module is built from the same few page types and follows the same rules.

### Look and feel

- **Role Center**: a home page for each role, with tiles that show live counts. Clicking a tile opens the filtered list.
- **List pages**: fast tables you can sort, filter, search and save views on. A row opens its card.
- **Card pages**: one record in tabbed sections. There is no Save button: a field saves when you leave it.
- **Document pages**: a header with lines, a status (Open, Pending approval, Released, Posted) and actions.
- **FactBoxes**: a side panel with related facts (balance, attachments, recent activity).
- **Action bar**: actions grouped as Home, Process, Approve, Report and Navigate.
- **Tell Me (Alt+Q)**: jump to any page, action or report by typing.
- **Keyboard first**: Tab between fields and use shortcuts for new and delete.
- **Fluent design**: built with Fluent UI React v9, Microsoft's own design system, so it looks familiar while still looking like Lifecare.
- **Smooth**: autosave with a "Saved" indicator, instant navigation that keeps filters, fast lists, changes shown before the server confirms, no full page reloads.

### How it works underneath

1. **Setup pages** for each module, so HR configures behaviour instead of us hard-coding it.
2. **Number series** for every document type (EMP-0001, LV-2026-0001, PAY-2026-01).
3. **Draft, then post**: drafts can be edited. Posting writes ledger entries that can never be changed, and a mistake is fixed with a reversing entry. A balance is always the sum of its ledger entries.
4. **Journals** for batch entry: yearly leave allocations, payroll batches, attendance imports.
5. **Approval workflows** with approvers, substitutes, and an approval history on each document.
6. **Dimensions**: Department, Branch and Cost centre tags that every report can filter by.
7. **Permission sets** assigned to users, limiting which pages, records and fields they can see.
8. **Change log** on sensitive fields.
9. **Companies**: one environment can hold several branches or hospitals with their data kept separate.
10. **Drill-down and Excel**: click any number to see the records behind it, and export lists or import them back.

### Build order

1. Framework and app shell
2. Staff records
3. Leave, the first module to use posting and approvals
4. Contracts
5. Duty roster and attendance
6. Payroll
7. Performance, service desk, recruitment, lifecycle, reports

## Principles

- Enter data once and reuse it everywhere.
- Every approval shows who decided, when, and on whose behalf.
- Privacy comes first: people see only what their role allows.
- Use Kampala dates, keep it mobile friendly and simple for busy hospital staff.
- Build and finish one module at a time.
