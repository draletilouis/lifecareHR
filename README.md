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

## Hosting on Railway

`.railway/railway.ts` describes the whole Railway project (app service, Postgres, volume, domain). The app builds with `npm run build`, runs `npm run db:migrate` before each release, starts with `npm run start` and waits for `/api/ready` to answer before switching traffic. Railway no longer reads `railway.json`. After changing the file, preview with `railway config plan` and apply with `railway config apply`. The file lists every resource in the project, and an apply deletes any resource left out of it. The service needs:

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

## How the framework works

- `src/shared/meta.ts` describes every table, page, role, Role Center and permission set. A new module is mostly new entries here plus its database table.
- **Tenants.** `src/db/tenancy.ts` finds the tenant of a web address and runs work inside it (`inTenant`, or `withTenant` in `src/db/client.ts`): one transaction that sets `app.tenant_id` and switches to the `lefori_app` role. Every table except `tenants` has a `tenant_id` filled in by the database and a row-level security policy, so Postgres itself hides other tenants' rows and refuses writes into them, even where a query forgets a filter. Business keys (No., Code, email) are unique per tenant, number series count per tenant, and attachments are stored in a folder per tenant. **A new table needs `tenantId: tenantId()` in the schema and `ENABLE ROW LEVEL SECURITY` plus a `tenant_isolation` policy in its migration**; `tests/tenancy.test.ts` fails until it has them.
- `src/db/schema.ts` holds the database tables. After changing it, run `npm run db:generate` to create a migration in `drizzle/`. Production runs `npm run db:migrate` at release time.
- `src/server/records.ts` is the one place records are read and written. It checks permissions, validates fields and writes the change log. Record scope (own records, my department) and hidden fields are enforced here, so the browser never receives what a role may not see.
- `src/server/hooks.ts` holds table rules, like Business Central triggers: employee numbering, full names, employment history, and refusing unsafe changes.
- `src/server/session.ts` and `src/server/password.ts` handle sign-in, always inside the tenant of the web address, so an account or session of one tenant never works at another's address: scrypt password hashes, hashed session tokens, 1-hour idle and 12-hour absolute timeouts, and a 15-minute lock after 5 failed attempts.
- Tables can have **actions** (like Activate, Renew, Terminate on a contract), run by `runAction` in `records.ts` in one transaction, and a **lock** that makes a record read-only once it leaves Draft.
- `src/server/files.ts` keeps attachments outside the web folder (`.data/files`, or `STORAGE_DIR`). The file type is read from the content, only PDF, Word, JPEG and PNG up to 10 MB are accepted, and downloads check the same permissions as the record.
- `src/server/noSeries.ts` hands out document numbers (EMP-0001, CON-0001, CTR-2026-0001) safely.
- `AppShell` provides search, contract alerts, personalisation and account controls. `NavBar` groups the work areas, Reports and Setup in a single row below it. All menus exposes the full set of destinations for the current role, including those hidden on smaller screens. The areas and permissions are defined in `src/shared/meta.ts`.
