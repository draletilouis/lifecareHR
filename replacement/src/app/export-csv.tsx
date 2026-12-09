"use client";
import {Download} from "lucide-react";
export function ExportCsv({name,headers,rows,label="Download CSV"}:{name:string;headers:string[];rows:(string|number)[][];label?:string}){
 function download(){
  const cell=(v:string|number)=>{let s=String(v);if(typeof v==="string"&&/^\s*[=+@-]|^[\t\r\n]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"'};
  const data=[headers,...rows].map(row=>row.map(cell).join(",")).join("\r\n");
  const url=URL.createObjectURL(new Blob(["\uFEFF",data],{type:"text/csv;charset=utf-8"}));
  const a=document.createElement("a");a.href=url;a.download=name+".csv";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 }
 return <button className="btn secondary" style={{marginTop:0}} type="button" onClick={download}><Download size={15} aria-hidden/> {label}</button>
}
