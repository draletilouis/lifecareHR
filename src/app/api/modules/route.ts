import { withTenant } from "@/db/client";
import { handle } from "@/server/http";
import { requireUser } from "@/server/session";
import { UserError } from "@/server/errors";
import { changeModule } from "@/server/modules";

export function GET() {
  return handle(async () => {
    const user = await requireUser(false);
    return { revision: user.moduleRevision };
  });
}

export function POST(req: Request) {
  return handle(async () => {
    const user = await requireUser();
    if (req.headers.get("content-type")?.split(";")[0] !== "application/json") throw new UserError("Expected JSON.");
    const input = await req.json().catch(() => null);
    if (!input || typeof input !== "object") throw new UserError("Invalid request.");
    const {enabled,restricted,revision} = await withTenant(user.tenantId, db => changeModule(db, user, input));
    return {enabled,restricted,revision};
  });
}
