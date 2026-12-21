import { withTenant } from "@/db/client";
import { requireUser } from "@/server/session";
import { handle } from "@/server/http";
import { UserError } from "@/server/errors";
import { stockCues, readInventory, updateInventory } from "@/server/inventory";

export function GET(req:Request) {
  return handle(async () => {
    const user = await requireUser();
    if (new URL(req.url).searchParams.has("cues")) return withTenant(user.tenantId,tx=>stockCues(tx,user));
    return withTenant(user.tenantId,tx=>readInventory(tx,user));
  });
}

export function POST(req:Request) {
  return handle(async () => {
    const user = await requireUser();
    if (req.headers.get("content-type")?.split(";")[0]!=="application/json") throw new UserError("Expected JSON.");
    const input = await req.json().catch(()=>null);
    if (!input || typeof input!=="object" || "tenantId" in input) throw new UserError("Invalid request.");
    return withTenant(user.tenantId,tx=>updateInventory(tx,user,input));
  });
}
