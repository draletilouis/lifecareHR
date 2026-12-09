import type {Db} from "./db";
export async function seedDemo(db:Db,passwordHash:string){
  if(db.kind!=="embedded"||process.env.DEMO_MODE!=="true")return;
  const names=["Grace Amani","Daniel Okello","Ruth Akello","Peter Luta","Miriam Ayo","Joel Tako","Sarah Adia","Isaac Kato","Anna Lema","David Ouma","Faith Aro","Samuel Lado","Mary Amia","James Ido","Esther Naki"];
  await db.transaction(async query=>{
    for(const [i,name] of names.entries()){
      const [first,last]=name.split(" ");const index=i<2?0:(i-2)%3;
      const department=i<2?"Human Resources":["Nursing","Diagnostics","Outpatient"][index];
      const role=i<2?"HR":i<5?"MANAGER":"STAFF";
      await query(`insert into hr_users(id,email,password_hash,role,first_name,last_name,department,job_title)
        values($1,$2,$3,$4,$5,$6,$7,$8) on conflict(id) do nothing`,["demo-"+i,first.toLowerCase()+"@example.test",passwordHash,role,first,last,department,role==="HR"?"HR Officer":role==="MANAGER"?"Department Head":["Registered Nurse","Lab Technologist","Clinical Officer"][index]]);
      await query("insert into hr_allowance values($1,extract(year from current_date), 'ANNUAL',21) on conflict do nothing",["demo-"+i]);
    }
    await query("update hr_roster_office set approver=\'demo-0\' where approver is null");
    await query("insert into hr_leave(id,staff_id,type,start_date,end_date,days,status) values('demo-current','demo-7','ANNUAL',current_date-2,current_date+2,3,'APPROVED') on conflict do nothing");
  });
}
