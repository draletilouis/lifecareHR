# Board demo runbook

Start the fictional, isolated demo with the command below. It builds the app on first run; after pulling or changing code, add `-Build` to rebuild:

```powershell
.\scripts\start-board-demo.ps1
```

Open `http://127.0.0.1:3118/login`. Sign in as `info@lifecarehospital.co.ug` with password `password`, or click any account under **Demo logins** on the sign-in page. All demo accounts use `password`.

1. **Dashboard**. Show active staff, departments, approved leave, and expiring contracts.
2. **Roster submission**. As `ruth@example.test`, create a Nursing day, week, or month roster in Attendance → Roster planner and submit it.
3. **Hospital approval**. As `grace@example.test`, open Attendance → Roster approvals, return the roster with a comment, then approve the revision. Staff receive the published roster in Notifications.
4. **Attendance**. Open the daily register for expected, late, and absent staff. Use Punch corrections to show the approval trail.
5. **Leave coverage**. Approve leave for a rostered employee and show the released shift and cover notice.
6. **Payroll**. Prepare an itemised statement, approve it with a second HR account, and open the employee PDF statement.
7. **Service desk and performance**. Send a task to a colleague, resolve and confirm it, then link the completed work to an appraisal goal.
8. **Reports and audit**. Download the relevant CSV or PDF and finish in Activity log.

| Account | Role | Use it for |
| --- | --- | --- |
| `info@lifecarehospital.co.ug` | Administrator | full access, everything below |
| `grace@example.test` | HR / hospital In-Charge | approvals, payroll, reports, audit |
| `ruth@example.test` | Nursing department head | roster submission |
| `peter@example.test` | Diagnostics department head | a second department submission |
| `joel@example.test` | Staff | roster, leave, corrections, payroll, service desk |

The demo uses fictional data and a fresh `.data\board-demo-*` directory each time it starts. Railway secrets, SMTP, external attendance readers, statutory payroll calculations, and operational backups remain outside this presentation scope.
