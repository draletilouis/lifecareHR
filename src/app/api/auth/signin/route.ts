import { handle } from "@/server/http";
import { signIn } from "@/server/session";

export async function POST(req: Request) {
  const { email, password } = (await req.json().catch(() => ({}))) as { email?: string; password?: string };
  return handle(async () => {
    await signIn(String(email ?? ""), String(password ?? ""));
    return { ok: true };
  });
}
