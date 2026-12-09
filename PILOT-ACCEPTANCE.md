# Arua pilot acceptance worksheet

Draft for the HR lead and IT owner. The matrix and examples below are proposals for sign-off, not hospital policy. Use fictional records when collecting evidence. Record approver, date, policy version, exceptions and evidence before release.

| Field or action | Employee | Department manager | HR officer | Hospital administrator |
|---|---|---|---|---|
| Name, title, department, work contact | Read directory | Read directory | Maintain | Maintain |
| Home address, personal phone, emergency contact | Edit own | Own only | Read for a recorded purpose | Same purpose restriction |
| Birth date, national ID | Request own correction | Own only | Verify and correct | Audit access |
| Bank details | Request verified change | No team access | Named authorized officers only | Explicit privileged access |
| Job, employee number, start date, employment status | Read own | Read current direct reports | Maintain effective-dated changes | Maintain and audit |
| Leave dates and availability | Own history and shared availability | Review own department | Review all | Exception review with reason |
| Sick leave reason or evidence | Submit own | Minimum decision information | Restricted case owner | Exceptional audited access |
| Contract file and expiry | Read own | Own only | Upload, renew and archive | Same plus audit |
| Published policy | Read published version | Read | Publish and supersede | Audit |
| Role grants, suspension, exports | No grants | No grants | Request changes, scoped reporting | Approve role grants, log exports |

HR decisions to record: which directory contact is public internally, who verifies bank changes, who can see sick leave evidence, when transferred managers lose access, retention after departure, and who reviews privileged access. Compare these target rules with the app before inviting real staff.

| Leave acceptance case | Proposed result to approve |
|---|---|
| 1. Annual leave Monday–Friday with 10 days available | Charge five working days after approval. Show both reviewers and five remaining. |
| 2. Nurse assigned a Saturday shift and Monday rest day | Charge the scheduled Saturday and exclude Monday. HR supplies the authoritative working calendar. |
| 3. Public holiday during annual leave | Exclude it if the approved employee calendar marks it nonworking. Record the calendar version. |
| 4. Employee requests two days with one available | Flag insufficient balance and prevent final approval unless the policy permits a separately recorded override. |
| 5. Two reviewers act on competing requests for the last day | Only one day can be consumed. The losing reviewer sees the updated balance. |
| 6. Leave crosses 31 December | Show the allocation charged to each year and preserve any signed carryover rule. Current app requires separate requests. |
| 7. Acting department head submits their own leave | Route to another authorized reviewer. Delegation expires on the agreed date. |
| 8. Employee transfers while a request is pending | Preserve the original assignment and record who assumes responsibility. HR selects the routing rule. |
| 9. Approved leave is cancelled after a balance has been charged | Record the reversal, actor and reason. Reconcile to the original balance. |
| 10. Rehire with a previous employment period | Preserve the previous period's ledger. Apply the new period's signed opening balance exactly once. |

Roster reconciliation: agree the source of employee numbers, preserve leading zeros, identify duplicates by employee number, log row errors and compare headcount by status and department. Confirm each opening allowance by employee, leave type and year. Record any exception with an owner.

## Engineering rehearsal

From `replacement/`, use `npm run migrate` against an explicitly selected PostgreSQL database before starting the app. Railway runs the migration as a pre-deploy command. For managed deployments set the schema-owner connection in `MIGRATION_DATABASE_URL` and use a separately provisioned application role in `DATABASE_URL`. Grant application DML and schema usage explicitly. PGlite installs the same migrations when a local connection opens. The readiness probe at `/api/ready` checks the installed migration.

Run `./scripts/rehearse-restore.ps1` in PowerShell with PostgreSQL 17 installed. The drill creates a fresh loopback cluster, applies migrations twice, backs up synthetic employee and contract data, restores to a separate database and file directory, and checks ownership linkage and SHA-256. The temporary directory printed on success contains synthetic evidence. For a real backup, coordinate the file snapshot with the database recovery point, encrypt backups, restrict access, and verify restoration through the application as both an authorized and an unauthorized user.

Local rehearsal measures the procedure on a tiny fixture. Measure recovery time and the newest recoverable transaction independently on Railway staging with representative data. Record the backup ID, file snapshot ID, start/end time, restored employee totals, file digest, application access checks, incident owner and sign-off.

**Recorded 3 December 2026.** The local PostgreSQL 17 rehearsal applied the baseline twice, restored one employee and one associated contract into an independent database and file directory, and verified the restored file digest. The restore and SQL/file verification took 1.09 seconds. The separate embedded-database upgrade test preserved an existing employee across migration and replay. Production recovery targets and HR policy sign-off remain open.
