import { handle } from "@/server/http";
import { runAction } from "@/server/records";
import { requireUser } from "@/server/session";

export async function POST(req: Request, ctx: RouteContext<"/api/t/[table]/[id]/actions/[action]">) {
  const { table, id, action } = await ctx.params;
  const body = (await req.json().catch(() => ({}))) as { params?: Record<string, unknown> };
  return handle(async () => runAction(await requireUser(), table, id, action, body.params ?? {}));
}
