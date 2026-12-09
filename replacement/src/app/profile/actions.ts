"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { ready, requireUser, hashPassword, verifyPassword, logout } from "../../server/hr";

export async function saveContact(form: FormData) {
  const user = await requireUser();
  const fields = z.object({
    phone: z.string().trim().max(40),
    address: z.string().trim().max(300),
    emergency: z.string().trim().max(200)
  }).parse(Object.fromEntries(form));
  const db = await ready();
  await db.query("update hr_users set phone=$2, address=$3, emergency=$4 where id=$1",
    [user.id, fields.phone, fields.address, fields.emergency]);
  redirect("/profile?saved=1");
}

export async function changePassword(form: FormData) {
  const user = await requireUser();
  const password = z.string().min(12).max(128).safeParse(form.get("newPassword"));
  if (!password.success || password.data !== form.get("confirm")) redirect("/profile?password=invalid");
  const db = await ready();
  const changed = await db.transaction(async query => {
    const { rows } = await query<{password_hash: string}>("select password_hash from hr_users where id=$1 for update", [user.id]);
    if (!verifyPassword(String(form.get("current")), rows[0].password_hash)) return false;
    await query("update hr_users set password_hash=$2 where id=$1", [user.id, hashPassword(password.data)]);
    await query("delete from hr_sessions where user_id=$1", [user.id]);
    return true;
  });
  if (!changed) redirect("/profile?password=invalid");
  await logout();
  redirect("/login");
}