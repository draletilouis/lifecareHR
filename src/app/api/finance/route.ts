import { withTenant } from "@/db/client";
import { requireUser } from "@/server/session";
import { handle } from "@/server/http";
import { UserError } from "@/server/errors";
import {submit} from "@/server/filing";
import { acceptFiling,readFinance, updateFinance } from "@/server/finance";

export function GET() {
  return handle(async () => {
    const user = await requireUser();
    return withTenant(user.tenantId,tx=>readFinance(tx,user));
  });
}

export function POST(req:Request) {
  return handle(async () => {
    const user = await requireUser();
    if (req.headers.get("content-type")?.split(";")[0]!=="application/json") throw new UserError("Expected JSON.");
    const input = await req.json().catch(()=>null);
    if (!input || typeof input!=="object" || "tenantId" in input) throw new UserError("Invalid request.");
    const result=await withTenant(user.tenantId,tx=>updateFinance(tx,user,input));
    if("delivery" in result&&result.delivery){
      const {id,report}=result.delivery;
      const receipt=await submit(user.tenantId,id,report);
      await withTenant(user.tenantId,tx=>acceptFiling(tx,user,id,receipt));
    }
    return {no:result.no};
  });
}

