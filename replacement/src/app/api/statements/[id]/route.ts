import {jsPDF} from "jspdf";
import {session} from "../../../../server/hr";
import {statement,statementLines} from "../../../../server/payroll";
export async function GET(_:Request,{params}:{params:Promise<{id:string}>}){
 const u=await session();if(!u)return new Response(null,{status:403});
 const p=await statement((await params).id,u);if(!p)return new Response(null,{status:404});
 const pdf=new jsPDF();pdf.setProperties({title:"Pay statement "+p.period});
 function header(){
  pdf.setFont("helvetica","bold");pdf.setTextColor(25,52,88);pdf.setFontSize(19);pdf.text("Lifecare HR | Pay statement",18,25);
  pdf.setFontSize(12);pdf.text(p!.period+"  /  "+p!.status,18,36);pdf.setFont("helvetica","normal");
 }
 header();const employee=pdf.splitTextToSize(p.employee,174);pdf.text(employee,18,47);let y=55+employee.length*5;
 for(const [i,[label,value]] of statementLines(p).entries()){
  const bold=[2,3+p.items.length,4+p.items.length].includes(i);
  pdf.setFont("helvetica",bold?"bold":"normal");pdf.setFontSize(11);
  const wrapped=pdf.splitTextToSize(label,113),height=7+5*wrapped.length;
  if(y+height>274){pdf.addPage();header();y=48;}
  pdf.setDrawColor(218,226,235);pdf.line(18,y,192,y);pdf.text(wrapped,20,y+7);pdf.text(value,191,y+7,{align:"right"});y+=height;
 }
 return new Response(pdf.output("arraybuffer"),{headers:{"Content-Type":"application/pdf","Content-Disposition":'attachment; filename="pay-statement-'+p.period+'-'+p.id+'.pdf"',"Cache-Control":"private, no-store"}});
}
