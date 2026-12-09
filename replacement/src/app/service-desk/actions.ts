"use server";
import {redirect} from "next/navigation";
import {revalidatePath} from "next/cache";
import {ZodError} from "zod";
import {requireUser,ready} from "../../server/hr";
import {DutyError} from "../../server/duty";
import {saveTicket} from "../../server/service-desk";
export async function updateRequest(form:FormData){
 const u=await requireUser();let ticket=String(form.get("ticket")||""),message="";
 try{ticket=await(await ready()).transaction(q=>saveTicket(q,u,form));}
 catch(e){if(e instanceof DutyError)message=e.message;else if(e instanceof ZodError)message="Check all required fields and dates.";else throw e;}
 for(const path of ["/service-desk","/work/performance","/work/inbox","/work/audit"])revalidatePath(path);
 const params=new URLSearchParams();if(ticket)params.set("ticket",ticket);if(message)params.set("message",message);
 if(!message&&form.get("action")==="assign")redirect("/service-desk?view=assigned&reassigned=1");
 redirect("/service-desk?"+params);
}
