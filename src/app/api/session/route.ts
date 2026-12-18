import { cookies } from "next/headers";
import { roles } from "@/shared/meta";
import { ROLE_COOKIE } from "@/server/session";
import { handle } from "@/server/http";
import { UserError } from "@/server/records";

export async function POST(req: Request) {
  const { role } = (await req.json().catch(() => ({}))) as { role?: string };
  return handle(async () => {
    if (!role || !(role in roles)) throw new UserError("Unknown role.");
    (await cookies()).set(ROLE_COOKIE, role, { httpOnly: true, sameSite: "lax", path: "/" });
    return { ok: true };
  });
}
