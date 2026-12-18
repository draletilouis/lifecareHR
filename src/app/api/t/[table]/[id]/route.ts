import { handle } from "@/server/http";
import { deleteRecord, getRecord, modifyRecord } from "@/server/records";
import { requireUser } from "@/server/session";

export async function GET(_req: Request, ctx: RouteContext<"/api/t/[table]/[id]">) {
  const { table, id } = await ctx.params;
  return handle(async () => getRecord(await requireUser(), table, id));
}

export async function PATCH(req: Request, ctx: RouteContext<"/api/t/[table]/[id]">) {
  const { table, id } = await ctx.params;
  const body = (await req.json().catch(() => ({}))) as { field?: string; value?: unknown };
  return handle(async () => modifyRecord(await requireUser(), table, id, String(body.field ?? ""), body.value));
}

export async function DELETE(_req: Request, ctx: RouteContext<"/api/t/[table]/[id]">) {
  const { table, id } = await ctx.params;
  return handle(async () => {
    await deleteRecord(await requireUser(), table, id);
    return { ok: true };
  });
}
