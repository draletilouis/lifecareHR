import { handle } from "@/server/http";
import { signOut } from "@/server/session";

export async function POST() {
  return handle(async () => {
    await signOut();
    return { ok: true };
  });
}
