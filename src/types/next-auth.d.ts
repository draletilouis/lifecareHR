import type {DefaultSession} from "next-auth";
declare module "next-auth" {interface Session{user:DefaultSession["user"]&{id:string;role:string;mustChangePassword:boolean}} interface User{role:string;mustChangePassword:boolean}}
declare module "next-auth/jwt" {interface JWT{uid?:string;sessionId?:string;role?:string;mustChangePassword?:boolean}}
