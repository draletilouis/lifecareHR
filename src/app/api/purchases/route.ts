import { withTenant } from "@/db/client";
import { requireUser } from "@/server/session";
import { handle } from "@/server/http";
import { UserError } from "@/server/errors";
import { readPurchases, updatePurchases } from "@/server/purchases";

export function GET() {
  return handle(async () => {
    const user = await requireUser();
    return withTenant(user.tenantId,tx=>readPurchases(tx,user));
  });
}

export function POST(req:Request) {
  return handle(async () => {
    const user = await requireUser();
    if (req.headers.get("content-type")?.split(";")[0]!=="application/json") throw new UserError("Expected JSON.");
    const input = await req.json().catch(()=>null);
    if (!input || typeof input!=="object" || "tenantId" in input) throw new UserError("Invalid request.");
    return withTenant(user.tenantId,tx=>updatePurchases(tx,user,input));
  });
}

