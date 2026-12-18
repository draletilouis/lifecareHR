# Lifecare HR

HR system for Lifecare Hospital Arua, built the Business Central way. See [IDEA.md](IDEA.md) for the plan.

## Run it

```powershell
npm install
npm run dev
```

Open http://localhost:3100. With no `DATABASE_URL`, data is kept in an embedded database in `.data/`, created and filled with fictional departments, employees and test accounts on first start. Press **Alt+Q** anywhere to search for pages and actions.

Sign in with one of the local test accounts listed on the sign-in page (local sample database only): daniel@example.test (Administrator), grace@example.test (HR Officer), ruth@example.test (Department Head, Nursing) or joel@example.test (Staff), all with the password `Lifecare-demo-2026`.

For a real installation set `DATABASE_URL`, plus `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` (at least 10 characters) for the first administrator. Administrators create the other users and set their passwords from the Users page.

## Hosting on Railway

`.railway/railway.ts` describes the whole Railway project (app service, Postgres, volume, domain). The app builds with `npm run build`, runs `npm run db:migrate` before each release, starts with `npm run start` and waits for `/api/ready` to answer before switching traffic. Railway no longer reads `railway.json`. After changing the file, preview with `railway config plan` and apply with `railway config apply`. The file lists every resource in the project, and an apply deletes any resource left out of it. The service needs:

- `DATABASE_URL`: the Railway PostgreSQL connection (a reference to the Postgres service's variable).
- `STORAGE_DIR`: a folder on a Railway volume for attached files, for example the volume's mount path.
- `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD`: the first administrator, created once while there are no users. Remove the password variable after the first sign-in.

Without `DATABASE_URL` a production start refuses to serve, so the sample accounts can never appear on a real installation. `LIFECARE_DEMO=1` turns that guard off for a sample-data demo.

On this Windows machine Application Control blocks Next.js's native compiler, so `scripts/next.mjs` switches to the WebAssembly compiler with webpack. Hosting on Linux uses the normal compiler.

## Checks

```powershell
npm run typecheck
npm test
npm run build
```

## How the framework works

- `src/shared/meta.ts` describes every table, page, role, Role Center and permission set. A new module is mostly new entries here plus its database table.
- `src/db/schema.ts` holds the database tables. After changing it, run `npm run db:generate` to create a migration in `drizzle/`. Production runs `npm run db:migrate` at release time.
- `src/server/records.ts` is the one place records are read and written. It checks permissions, validates fields and writes the change log. Record scope (own records, my department) and hidden fields are enforced here, so the browser never receives what a role may not see.
- `src/server/hooks.ts` holds table rules, like Business Central triggers: employee numbering, full names, employment history, and refusing unsafe changes.
- `src/server/session.ts` and `src/server/password.ts` handle sign-in: scrypt password hashes, hashed session tokens, 1-hour idle and 12-hour absolute timeouts, and a 15-minute lock after 5 failed attempts.
- Tables can have **actions** (like Activate, Renew, Terminate on a contract), run by `runAction` in `records.ts` in one transaction, and a **lock** that makes a record read-only once it leaves Draft.
- `src/server/files.ts` keeps attachments outside the web folder (`.data/files`, or `STORAGE_DIR`). The file type is read from the content, only PDF, Word, JPEG and PNG up to 10 MB are accepted, and downloads check the same permissions as the record.
- `src/server/noSeries.ts` hands out document numbers (EMP-0001, CON-0001, CTR-2026-0001) safely.
- `AppShell` provides search, contract alerts, personalisation and account controls. `NavBar` groups the work areas, Reports and Setup in a single row below it. All menus exposes the full set of destinations for the current role, including those hidden on smaller screens. The areas and permissions are defined in `src/shared/meta.ts`.
