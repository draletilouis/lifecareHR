import {ready,type Person} from "./hr";
import {privileged,type Module} from "./operations";
export const titles:Record<Module,string>={payroll:"Payroll",attendance:"Attendance",performance:"Performance",recruitment:"Recruitment",lifecycle:"Employee lifecycle",organisation:"Companies & branches",reports:"Reports",inbox:"Notifications",audit:"Activity log","leave-policy":"Leave policies"};
export function accessible(module:Module,user:Person){
  return privileged(user)||["payroll","attendance","performance","lifecycle","inbox"].includes(module);
}
const employee="concat_ws(' ',u.first_name,u.last_name)";
const scope="($2::boolean or u.id=$1)";
const stamp=(column:string)=>"to_char("+column+" at time zone 'Africa/Kampala','DD Mon YYYY HH24:MI')";
export async function register(module:Module,user:Person){
  if(!accessible(module,user))throw Error("Access denied");
  const queries:Partial<Record<Module,string>>={
    payroll:`select p.id,${employee} employee,to_char(period,'YYYY-MM') period,base,allowance,(base+allowance) gross,coalesce((select string_agg((item->>\'label\')||\': \'||(item->>\'amount\'),\', \' order by ord) from jsonb_array_elements(p.items) with ordinality as lines(item,ord)),\'—\') as "deduction types",deduction,(base+allowance-deduction) net,case when approved_by is null then 'Draft' else 'Approved' end status from hr_pay p join hr_users u on u.id=p.employee where ($2::boolean or (u.id=$1 and approved_by is not null)) order by period desc,employee`,
    attendance:`select t.id,${employee} employee,${stamp("started")} arrival,${stamp("ended")} departure,round(extract(epoch from coalesce(ended,now())-started)/3600,2) hours from hr_time t join hr_users u on u.id=t.employee where ${scope} order by started desc`,
    performance:`select r.id,${employee} employee,framework,goal,target,actual,feedback,to_char(due,'YYYY-MM-DD') due from hr_reviews r join hr_users u on u.id=r.employee where ${scope} order by due`,
    lifecycle:`select t.id,${employee} employee,kind,title,to_char(due,'YYYY-MM-DD') due,case when done is null then 'Open' else 'Complete' end status from hr_tasks t join hr_users u on u.id=t.employee where ${scope} order by due`,
    recruitment:"select c.id,j.title vacancy,c.name applicant,c.email,c.stage,to_char(c.interview,'YYYY-MM-DD') interview from hr_candidates c join hr_jobs j on j.id=c.job_id order by j.title,c.name",
    organisation:"select b.id,company,branch,count(u.id) employees from hr_branches b left join hr_users u on u.branch_id=b.id and u.active group by b.id order by company,branch",
    inbox:`select id,message,${stamp("created_at")} received,case when seen then 'Read' else 'New' end status from hr_notices where employee=$1 order by id desc`,
    audit:`select e.id,coalesce(u.email,'System') actor,action,record,${stamp("e.created_at")} occurred from hr_events e left join hr_users u on u.id=e.actor order by e.id desc`,
    "leave-policy":"select type,case when manager_first then 'Manager then HR' else 'HR only' end workflow from hr_leave_policy order by type"
  };
  const sql=queries[module];if(!sql)return [];
  return (await(await ready()).query(sql,sql.includes("$2")?[user.id,privileged(user)]:sql.includes("$1")?[user.id]:[])).rows;
}
