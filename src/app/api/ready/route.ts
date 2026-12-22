import { getDb } from "@/db/client";
import { databaseReady } from "@/db/ready";

export const dynamic = "force-dynamic";

/** Health check for the hosting platform: ready once the database answers with this version's newest migration applied. Reveals nothing else. */
export async function GET() {
  try {
    if (!await databaseReady(await getDb())) throw new Error("The database is missing migrations. Run npm run db:migrate.");
    return Response.json({ ok: true }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.error("Readiness check failed:", e);
    return Response.json({ ok: false }, { status: 503, headers: { "cache-control": "no-store" } });
  }
}
