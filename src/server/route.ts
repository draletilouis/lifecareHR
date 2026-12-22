import "server-only";
import { getDb, withTenant, type Db } from "@/db/client";
import type { SessionUser } from "@/shared/meta";
import { UserError } from "./errors";
import { handle } from "./http";
import { requireUser } from "./session";

async function body(req: Request): Promise<Record<string, unknown>> {
  if (req.headers.get("content-type")?.split(";")[0] !== "application/json") throw new UserError("Expected JSON.");
  const input = await req.json().catch(() => null);
  if (!input || typeof input !== "object" || Array.isArray(input) || "tenantId" in input) throw new UserError("Invalid request.");
  return input;
}

/** GET and POST handlers for a module page: signed-in, inside the user's own tenant, JSON objects only. */
export function moduleRoute(read: (tx: Db, user: SessionUser, query: URLSearchParams) => Promise<unknown>,
  write: (tx: Db, user: SessionUser, input: Record<string, unknown>, req: Request) => Promise<unknown>) {
  return {
    GET: (req: Request) => handle(async () => {
      const user = await requireUser();
      return withTenant(user.tenantId, tx => read(tx, user, new URL(req.url).searchParams));
    }),
    POST: (req: Request) => handle(async () => {
      const user = await requireUser();
      const input = await body(req);
      return withTenant(user.tenantId, tx => write(tx, user, input, req));
    }),
  };
}

/** The same for work that spans organisations by agreement. The service itself steps into one organisation at a time. */
export function linkedRoute(read: (db: Db, user: SessionUser, query: URLSearchParams) => Promise<unknown>, write: (db: Db, user: SessionUser, input: Record<string, unknown>) => Promise<unknown>) {
  return {
    GET: (req: Request) => handle(async () => read(await getDb(), await requireUser(), new URL(req.url).searchParams)),
    POST: (req: Request) => handle(async () => {
      const user = await requireUser();
      return write(await getDb(), user, await body(req));
    }),
  };
}
