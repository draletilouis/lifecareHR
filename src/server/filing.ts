import type {Filing} from "../shared/operations.ts";
import {UserError} from "./errors.ts";

// Each deployment supplies its own authorised filing adapter. No browser-controlled destination.
export function provider(tenant:string){
  try{
    const p=JSON.parse(process.env.FINANCE_FILING_PROVIDERS||"{}")[tenant];
    if(typeof p?.token==="string"&&p.token&&typeof p.url==="string"&&new URL(p.url).protocol==="https:")
      return {url:p.url as string,token:p.token as string};
  }catch{ /* No usable connection */ }
  return null;
}
export async function submit(tenant:string,id:string,report:Filing["report"]){
  const connection=provider(tenant);
  if(!connection) throw new UserError("No filing provider connected.");
  try{
    const response=await fetch(connection.url,{method:"POST",redirect:"error",signal:AbortSignal.timeout(15000),
      headers:{"Authorization":"Bearer "+connection.token,"Content-Type":"application/json","Idempotency-Key":id},
      body:JSON.stringify({id,type:"VAT",report})});
    const result=await response.json();
    if(response.ok&&result.status==="accepted"&&result.id===id&&typeof result.receipt==="string"&&result.receipt.trim()&&result.receipt.length<=120)
      return result.receipt.trim() as string;
  }catch{ /* Keep the original request for a safe retry. */ }
  throw new UserError("Acceptance unconfirmed. Check the provider before retrying. The original submission ID is retained.",502);
}
