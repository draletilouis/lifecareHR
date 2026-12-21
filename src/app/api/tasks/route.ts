import { withTenant } from "@/db/client";
import { handle } from "@/server/http";
import { requireUser } from "@/server/session";
import { UserError } from "@/server/errors";
import { readWork, updateWork } from "@/server/work";

export function GET(req: Request) {
  return handle(async () => {
    const user = await requireUser(false);
    return withTenant(user.tenantId, db => readWork(db, user, new URL(req.url).searchParams.get("id")));
  });
}

export function POST(req: Request) {
  return handle(async () => {
    const user = await requireUser();
    if (req.headers.get("content-type")?.split(";")[0] !== "application/json") throw new UserError("Expected JSON.");
    const input = await req.json().catch(() => null);
    if (!input || typeof input !== "object") throw new UserError("Invalid request.");
    return withTenant(user.tenantId, db => updateWork(db, user, input));
  });
}
