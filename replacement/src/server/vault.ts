import {createCipheriv,createDecipheriv,randomBytes} from "node:crypto";
function key(){
 const value=process.env.DOCUMENT_KEY;
 if(!value||!/^[a-f0-9]{64}$/i.test(value))throw Error("Configure a persistent 32-byte DOCUMENT_KEY in hex");
 return Buffer.from(value,"hex");
}
export function seal(data:Buffer){
 const iv=randomBytes(12),cipher=createCipheriv("aes-256-gcm",key(),iv);
 const body=Buffer.concat([cipher.update(data),cipher.final()]);
 return Buffer.concat([iv,cipher.getAuthTag(),body]);
}
export function unseal(data:Buffer){
 const cipher=createDecipheriv("aes-256-gcm",key(),data.subarray(0,12));
 cipher.setAuthTag(data.subarray(12,28));return Buffer.concat([cipher.update(data.subarray(28)),cipher.final()]);
}