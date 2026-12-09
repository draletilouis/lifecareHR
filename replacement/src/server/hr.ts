import {seedDemo} from "./demo";

import {getDb} from "./db";import {randomBytes,scryptSync,timingSafeEqual,createHash} from "node:crypto";import {cookies} from "next/headers";
export type Role="SUPER_ADMIN"|"HR"|"MANAGER"|"STAFF";export type Person=Record<string,unknown>&{id:string;email:string;first_name:string;last_name:string;department:string;job_title:string;role:Role};
const id=()=>randomBytes(16).toString("hex");const digest=(x:string)=>createHash("sha256").update(x).digest("hex");
export function hashPassword(password:string){const salt=randomBytes(16).toString("hex");return salt+":"+scryptSync(password,salt,64).toString("hex")}
export function verifyPassword(password:string,stored:string){const [salt,hash]=stored.split(":");if(!salt||!hash)return false;const a=scryptSync(password,salt,64),b=Buffer.from(hash,"hex");return a.length===b.length&&timingSafeEqual(a,b)}
export const ready = getDb;
export async function bootstrap(){const db=await ready();const rows=await db.query<{count:string}>("select count(*)::text as count from hr_users");if(Number(rows.rows[0]?.count))return;const email=process.env.SEED_ADMIN_EMAIL,password=process.env.SEED_PASSWORD;const demo=process.env.DEMO_MODE==="true"&&!process.env.DATABASE_URL;if(!email||!password||password.length<(demo?4:12))return;await db.query("insert into hr_users(id,email,password_hash,role,first_name,last_name,department,job_title) values($1,$2,$3,'SUPER_ADMIN','System','Administrator','Administration','Administrator')",[id(),email.toLowerCase(),hashPassword(password)]);await seedDemo(db,hashPassword(password))}
export async function session(){await bootstrap();const token=(await cookies()).get("lifecare_session")?.value;if(!token)return null;const db=await ready();const r=await db.query<Person>("select u.id,u.email,u.first_name,u.last_name,u.department,u.branch_id,u.job_title,u.role from hr_sessions s join hr_users u on u.id=s.user_id where s.token_hash=$1 and s.expires_at>now() and u.active=true",[digest(token)]);return r.rows[0]??null}
export async function login(email:string,password:string){await bootstrap();const db=await ready();const r=await db.query<Person&{password_hash:string}>("select * from hr_users where lower(email)=lower($1) and active=true",[email]);const user=r.rows[0];if(!user||!verifyPassword(password,user.password_hash))return false;const token=randomBytes(32).toString("hex");await db.query("insert into hr_sessions(token_hash,user_id,expires_at) values($1,$2,now()+interval '8 hours')",[digest(token),user.id]);(await cookies()).set("lifecare_session",token,{httpOnly:true,secure:process.env.NODE_ENV==="production",sameSite:"lax",path:"/",maxAge:28800});return true}
export async function logout(){const token=(await cookies()).get("lifecare_session")?.value;if(token)await(await ready()).query("delete from hr_sessions where token_hash=$1",[digest(token)]);(await cookies()).delete("lifecare_session")}
export async function requireUser(roles?:Role[]){const user=await session();if(!user||roles&&!roles.includes(user.role))throw new Error("Not authorized");return user}
export {id};





