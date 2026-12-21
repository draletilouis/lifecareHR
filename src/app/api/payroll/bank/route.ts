import {withTenant} from "@/db/client";
import {requireUser} from "@/server/session";
import {handle} from "@/server/http";
import {UserError} from "@/server/errors";
import {bankFile} from "@/server/payroll";

export async function POST(req:Request){
  const response=await handle(async()=>{
    const u=await requireUser();
    if(req.headers.get("content-type")?.split(";")[0]!=="application/json")throw new UserError("Expected JSON.");
    const body=await req.json();
    return withTenant(u.tenantId,db=>bankFile(db,u,body.id,body.revision));
  });
  response.headers.set("Cache-Control","private, no-store");
  return response;
}
