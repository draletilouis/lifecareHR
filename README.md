# Lifecare HR

HR system for Lifecare Hospital Arua, built the Business Central way. See [IDEA.md](IDEA.md) for the plan.

## Run it

```powershell
npm install
npm run dev
```

Open http://localhost:3100. With no `DATABASE_URL`, data is kept in an embedded database in `.data/`, created and filled with sample departments on first start. Press **Alt+Q** anywhere to search for pages and actions.

Until sign-in is built (with Staff records), choose who you are from the avatar menu: Administrator, HR Officer, Department Head or Staff.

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
- `src/server/records.ts` is the one place records are read and written. It checks permissions, validates fields and writes the change log.
- `src/server/noSeries.ts` hands out document numbers (EMP-0001, LV-2026-0001) safely.
- `src/components/` holds the shared page parts: `AppShell` (header, navigation, role switcher), `TellMe`, `RoleCenter`, `ListPage`, `CardPage`, `FieldControl`, `ActionBar` and `FactBoxes`.
