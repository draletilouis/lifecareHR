"use client";
import {useState} from "react";
import type {readSales} from "@/server/sales";
import {methods} from "@/shared/purchases";
import {num,type Save} from "../inventory/common";

export type Data=Awaited<ReturnType<typeof readSales>>;
export type View="orders"|"customers"|"services"|"invoices"|"returns"|"tax";
export type Props={data:Data;manager:boolean;write:boolean;save:Save;open:(tab:View,id?:string,customer?:string)=>void;discard:()=>boolean};
export const amount=(n:number)=>num(n/1000);
export function PaymentFields(){
  const [method,set]=useState("Cash");
  return <>
    <label>Payment method<select name="method" value={method} onChange={e=>set(e.target.value)}>
      <option>Cash</option>{methods.filter(m=>m!=="Cash").map(m=><option key={m}>{m}</option>)}</select></label>
    <label>Payment reference<input name="paymentRef" maxLength={100} required={method!=="Cash"}/></label>
  </>;
}
