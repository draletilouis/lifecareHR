import {session} from "../../../../server/hr";
import {privileged,type Module} from "../../../../server/operations";
import {register} from "../../../../server/registers";
export async function GET(request:Request,{params}:{params:Promise<{module:string}>}){
 const u=await session();if(!u||!privileged(u))return new Response("Forbidden",{status:403});
 const name=(await params).module;if(!["payroll","attendance","performance","lifecycle","organisation","recruitment"].includes(name))return new Response(null,{status:404});
 const rows=await register(name as Module,u);
 const columns=Object.keys(rows[0]||{}).filter(k=>k!=="id");
 function cell(value:unknown){let s=String(value??"");if(/^[=+@\-\t\r]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"'}
 return new Response([columns,...rows.map(r=>columns.map(c=>r[c]))].map(row=>row.map(cell).join(",")).join("\r\n"),{headers:{"Content-Type":"text/csv; charset=utf-8","Content-Disposition":"attachment; filename="+name+".csv","Cache-Control":"no-store"}});
}