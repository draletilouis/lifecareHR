import {PDFDocument,StandardFonts,rgb} from "pdf-lib";
import {withTenant} from "@/db/client";
import {requireUser} from "@/server/session";
import {slips} from "@/server/payroll";
import {UserError} from "@/server/errors";
import {components} from "@/shared/payroll";

export async function GET(req:Request){
  try{
    const u=await requireUser(),no=new URL(req.url).searchParams.get("no");
    const slip=await withTenant(u.tenantId,async tx=>(await slips(tx,u)).find(s=>s.no===no));
    if(!slip)throw new UserError("Payslip unavailable.",404);
    const pdf=await PDFDocument.create(),page=pdf.addPage([595,842]);
    const normal=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold);
    function draw(value:string,y:number,strong=false,right=false,size=11){
      const font=strong?bold:normal;
      const label=value.replace(/[^\x20-\x7e\xa0-\xff]/g,"?").slice(0,85);
      const width=font.widthOfTextAtSize(label,size);
      page.drawText(label,{x:right?545-width:50,y,font,size:Math.min(size,size*490/Math.max(1,width)),color:rgb(.1,.21,.34)});
    }
    const {pay:p,amounts:a}=slip;
    draw(u.tenantName,780,true,false,17);
    draw("Confidential payslip   /   "+no+"   /   "+slip.day,748,true);
    draw(p.no+"   "+p.name,714,true);
    draw(p.department+"   /   "+slip.period+"   /   "+p.days+" of "+p.monthDays+" calendar days",692);
    let y=650;
    function row(label:string,n:number,strong=false){
      draw(label,y,strong);draw(n.toLocaleString("en-GB"),y,strong,true);y-=25;
    }
    draw("UGX",674,true,true);
    row("Base pay",p.base);row("Allowances",p.allowance);row(components.extra,p.extra);row(components.overtime,p.overtime);
    row("Attendance overtime",p.timePay);row("Unpaid time",-p.unpaid||0);
    row("Gross pay",a.gross,true);y-=12;
    row("Recurring deductions",p.deduction);row("PAYE",p.paye);row("Employee NSSF",p.social);row("Local service tax",p.local);row("Other deductions",p.other);
    row("Loan repayment",p.loan);
    row("Total deductions",a.deductions,true);y-=12;row("Net pay",a.net,true);y-=24;row("Employer NSSF (additional cost)",p.employer);
    draw("Payroll statement only. Payment is recorded separately.",100);
    return new Response(new Uint8Array(await pdf.save()),{headers:{"Content-Type":"application/pdf","Cache-Control":"private, no-store",
      "Content-Disposition":'attachment; filename="'+no+'.pdf"'}});
  }catch(e){
    return new Response("Payslip unavailable.",{status:e instanceof UserError?e.status:500});
  }
}
