"use server";
import {redirect} from "next/navigation";
import {revalidatePath} from "next/cache";
import {ZodError} from "zod";
import {requireUser,ready} from "../server/hr";
import {schedule,requestCorrection,decide,DutyError} from "../server/duty";
import {plan,edit} from "../server/planner";
import {designate,submitPeriod,decidePeriod} from "../server/roster-review";
import {requestSwap,decideSwap} from "../server/swaps";
async function run(form:FormData,action:typeof schedule,path:string){
  const u=await requireUser();let message="Saved.";
  try{await(await ready()).transaction(q=>action(q,u,form))}
  catch(e){
    if(e instanceof DutyError)message=e.message;
    else if((e as {code?:string}).code==="LC001")message="This shift overlaps approved leave. No roster changes were saved.";
    else if(e instanceof ZodError)message="Check the dates, times and required fields.";
    else if((e as {code?:string}).code==="23505")message="A matching record already exists.";
    else throw e;
  }
  for(const route of ["/roster","/planner","/corrections","/work/attendance","/swaps","/roster-approvals","/work/inbox","/work/audit"])revalidatePath(route);
  if(path==="/planner"){
    const query=new URLSearchParams({day:String(form.get("day")||""),view:String(form.get("view")||"week"),message});
    redirect(path+"?"+query);
  }
  const day=String(form.get("start")||"").slice(0,10);
  redirect(path+"?message="+encodeURIComponent(message)+(path==="/roster"&&/^\d{4}-\d\d-\d\d$/.test(day)?"&day="+day:""));
}
export async function addDuty(f:FormData){await run(f,schedule,"/roster")}
export async function ask(f:FormData){await run(f,requestCorrection,"/corrections")}
export async function review(f:FormData){await run(f,decide,"/corrections")}
export async function planShifts(f:FormData){await run(f,plan,"/planner")}
export async function editShifts(f:FormData){await run(f,edit,"/planner")}
export async function submitRoster(f:FormData){await run(f,submitPeriod,"/roster-approvals")}
export async function reviewRoster(f:FormData){await run(f,decidePeriod,"/roster-approvals")}
export async function setInCharge(f:FormData){await run(f,designate,"/roster-approvals")}
export async function applySwap(f:FormData){await run(f,requestSwap,"/swaps")}
export async function reviewSwap(f:FormData){await run(f,decideSwap,"/swaps")}
