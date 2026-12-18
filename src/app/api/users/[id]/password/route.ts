import { handle } from "@/server/http";
import { UserError } from "@/server/errors";
import { requireUser, setPassword } from "@/server/session";
import { canWrite, tables } from "@/shared/meta";
import { getDb } from "@/db/client";
import { changeLogEntries, users } from "@/db/schema";
import { eq } from "drizzle-orm";

/** An administrator sets another user's password. The user is signed out everywhere. */
export async function POST(req: Request, ctx: RouteContext<"/api/users/[id]/password">) {
  const { id } = await ctx.params;
  const { password } = (await req.json().catch(() => ({}))) as { password?: string };
  return handle(async () => {
    const user = await requireUser();
    if (!canWrite(user.role, tables.users)) throw new UserError("Only administrators can set passwords.", 403);
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new UserError("The user does not exist.", 404);
    await setPassword(id, String(password ?? ""), id === user.id);
    const db = await getDb();
    const [u] = await db.select({ email: users.email }).from(users).where(eq(users.id, id));
    await db.insert(changeLogEntries).values({
      tableId: "users",
      recordId: id,
      recordKey: u?.email ?? "",
      type: "Modify",
      field: "Password",
      oldValue: "",
      newValue: "(set by administrator)",
      userName: user.fullName,
    });
    return { ok: true };
  });
}
