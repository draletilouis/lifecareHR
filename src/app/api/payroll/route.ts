import {withTenant} from "@/db/client";
import {requireUser} from "@/server/session";
import {handle} from "@/server/http";
import {UserError} from "@/server/errors";
import {payrollQueue,readPayroll,batches,slips,updatePayroll} from "@/server/payroll";

export async function GET(req:Request){
  const res=await handle<unknown>(async()=>{
    const u=await requireUser(),view=new URL(req.url).searchParams.get("view");
    return withTenant<unknown>(u.tenantId,db=>view==="queue"?payrollQueue(db,u):view==="mine"?slips(db,u):view==="payments"?batches(db,u):readPayroll(db,u));
  });
  res.headers.set("Cache-Control","private, no-store");
  return res;
}
export function POST(req:Request){
  return handle(async()=>{
    const user=await requireUser();
    if(req.headers.get("content-type")?.split(";")[0]!=="application/json")throw new UserError("Expected JSON.");
    const input=await req.json().catch(()=>null);
    if(!input||typeof input!=="object"||"tenantId" in input)throw new UserError("Invalid request.");
    return withTenant(user.tenantId,db=>updatePayroll(db,user,input));
  });
}
