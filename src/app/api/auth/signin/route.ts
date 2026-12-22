import { handle } from "@/server/http";
import { signIn } from "@/server/session";

export async function POST(req: Request) {
  const { email, password, organisation } = (await req.json().catch(() => ({}))) as { email?: string; password?: string; organisation?: string };
  return handle(async () => {
    await signIn(String(email ?? ""), String(password ?? ""), typeof organisation === "string" ? organisation : "");
    return { ok: true };
  });
}
