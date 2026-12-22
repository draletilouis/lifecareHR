import { and, arrayContains, eq } from "drizzle-orm";
import { withTenant } from "@/db/client";
import { reportRuns } from "@/db/schema";
import { mayRead, reportOf } from "@/shared/reports";
import { UserError } from "@/server/errors";
import { toCsv, toPdf, toXlsx } from "@/server/exports";
import { calendarDay, validId } from "@/server/input";
import { guard } from "@/server/modules";
import { buildReport } from "@/server/reports";
import { requireUser } from "@/server/session";

const types: Record<string, string> = { csv: "text/csv; charset=utf-8", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", pdf: "application/pdf" };

/** A report as a file: a live one by its dates, or a scheduled run by its id. */
export async function GET(req: Request) {
  try {
    const user = await requireUser(), q = new URL(req.url).searchParams, format = q.get("format") ?? "", run = q.get("run");
    if (!types[format]) throw new UserError("Choose CSV, Excel or PDF.");
    const table = await withTenant(user.tenantId, async tx => {
      if (!run) return buildReport(tx, user, q.get("report") ?? "", calendarDay(q.get("from")), calendarDay(q.get("to")));
      await guard(tx, user, "reports");
      const [r] = validId(run) ? await tx.select().from(reportRuns).where(and(eq(reportRuns.id, run), arrayContains(reportRuns.recipients, [user.id]))) : [];
      if (!r || !mayRead(user, r.report)) throw new UserError("This report is not available to you.", 404);
      return r.content;
    });
    const body = format === "csv" ? toCsv(table) : format === "xlsx" ? toXlsx(table) : await toPdf(table, user.tenantName);
    const name = (reportOf(q.get("report"))?.id ?? "report") + "-" + (q.get("to") ?? "run").replace(/[^\w-]/g, "") + "." + format;
    return new Response(typeof body === "string" ? body : new Uint8Array(body), { headers: { "content-type": types[format], "content-disposition": `attachment; filename="${name}"`, "cache-control": "private, no-store", "x-content-type-options": "nosniff" } });
  } catch (e) {
    if (!(e instanceof UserError)) console.error(e);
    return Response.json({ error: e instanceof UserError ? e.message : "The report could not be exported." }, { status: e instanceof UserError ? e.status : 500 });
  }
}
