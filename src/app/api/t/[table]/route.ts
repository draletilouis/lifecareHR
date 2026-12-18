import { handle } from "@/server/http";
import { insertRecord, listRecords } from "@/server/records";
import { requireUser } from "@/server/session";

export async function GET(req: Request, ctx: RouteContext<"/api/t/[table]">) {
  const { table } = await ctx.params;
  const sp = new URL(req.url).searchParams;
  const filters: Record<string, string> = {};
  for (const [k, v] of sp) if (k.startsWith("f.")) filters[k.slice(2)] = v;
  return handle(async () =>
    listRecords(await requireUser(), table, {
      q: sp.get("q") ?? undefined,
      sort: sp.get("sort") ?? undefined,
      dir: sp.get("dir") === "desc" ? "desc" : "asc",
      filters,
      limit: Math.min(Math.max(sp.has("limit") ? Number(sp.get("limit")) || 0 : 100, 0), 500),
      offset: Math.max(Number(sp.get("offset")) || 0, 0),
    }),
  );
}

export async function POST(req: Request, ctx: RouteContext<"/api/t/[table]">) {
  const { table } = await ctx.params;
  const body = (await req.json().catch(() => ({}))) as { values?: Record<string, unknown> };
  return handle(async () => insertRecord(await requireUser(), table, body.values ?? {}));
}
