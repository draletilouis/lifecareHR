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
- `src/server/noSeries.ts` hands out document numbers (EMP-0001, LV-2026-0001) safely.
- `src/components/` holds the shared page parts: `AppShell` (header, navigation, user menu), `SignIn`, `PasswordDialogs`, `TellMe`, `RoleCenter`, `ListPage`, `CardPage`, `FieldControl`, `ActionBar` and `FactBoxes`.
