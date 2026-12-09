import {createHmac,timingSafeEqual} from "node:crypto";
import {z} from "zod";
import {ready,id} from "../../../../server/hr";
// A trusted reader/gateway authenticates the person locally. Only the employee ID is sent.
export async function POST(request:Request){
 const secret=process.env.ATTENDANCE_DEVICE_SECRET,branch=process.env.ATTENDANCE_DEVICE_BRANCH;
 if(!secret||secret.length<32||!branch)return new Response("Reader not configured",{status:503});
 const raw=await request.text(),signature=request.headers.get("x-reader-signature")||"";
 if(!/^[a-f0-9]{64}$/.test(signature)||!timingSafeEqual(Buffer.from(signature,"hex"),createHmac("sha256",secret).update(raw).digest()))return new Response("Unauthorized",{status:401});
 let data;
 try{data=z.object({event:z.string().uuid(),employee:z.string().min(1).max(100),direction:z.enum(["in","out"]),timestamp:z.string().datetime()}).parse(JSON.parse(raw))}catch{return new Response("Invalid event",{status:400})}
 if(Math.abs(Date.now()-Date.parse(data.timestamp))>300000)return new Response("Stale event",{status:400});
 const db=await ready();
 try{await db.transaction(async q=>{
  const person=await q("select id from hr_users where id=$1 and active and branch_id=$2 for update",[data.employee,branch]);if(!person.rows.length)throw Error();
  const ack=await q("insert into hr_device_events values($1,$2) on conflict do nothing returning event",[branch,data.event]);if(!ack.rows.length)return;
  if(data.direction==="in")await q("insert into hr_time(id,employee,started) values($1,$2,$3)",[id(),data.employee,data.timestamp]);
  else if(!(await q("update hr_time set ended=$2 where employee=$1 and ended is null and started<=$2 returning id",[data.employee,data.timestamp])).rows.length)throw Error();
  await q("insert into hr_events(actor,action,record) values($1,$2,$3)",[data.employee,"Reader clock "+data.direction,data.event]);
 });return Response.json({accepted:true})}catch{return new Response("Event conflicts with employee or shift state",{status:409})}
}