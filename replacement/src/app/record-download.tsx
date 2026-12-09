"use client";
import {Download} from "lucide-react";
export function RecordDownload({title,name,fields}:{title:string;name:string;fields:string[][]}){
 async function download(){
  const {jsPDF}=await import("jspdf");const pdf=new jsPDF();
  pdf.setProperties({title});let y=18;
  function write(s:string,size:number,bold:boolean){
   pdf.setFont("helvetica",bold?"bold":"normal");pdf.setFontSize(size);
   for(const line of pdf.splitTextToSize(s||"—",174)){if(y>277){pdf.addPage();y=18;}pdf.text(String(line),18,y);y+=size*.48;}
  }
  write("Lifecare HR",12,true);y+=3;write(title,18,true);y+=5;
  for(const [label,value] of fields){if(y>265){pdf.addPage();y=18;}write(label,10,true);write(value,11,false);y+=4;}
  pdf.save(name+".pdf");
 }
 return <button type="button" className="btn small secondary" onClick={download}><Download size={15}/> Download record PDF</button>
}
