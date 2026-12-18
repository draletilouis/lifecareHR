import { handle } from "@/server/http";
import { changeOwnPassword, requireUser } from "@/server/session";

/** The signed-in user changes their own password. */
export async function POST(req: Request) {
  const { current, password } = (await req.json().catch(() => ({}))) as { current?: string; password?: string };
  return handle(async () => {
    await changeOwnPassword(await requireUser(), String(current ?? ""), String(password ?? ""));
    return { ok: true };
  });
}
