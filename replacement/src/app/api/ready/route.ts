import { getDb } from "@/server/db";
import { versions } from "../../../../scripts/migrations.mjs";

export const dynamic = "force-dynamic";
export async function GET() {
  try {
    const db = await getDb();
    const { rows } = await db.query("select version from hr_migrations where version=$1", [versions.at(-1)]);
    if (rows.length) return Response.json({ready:true});
  } catch {
    // Keep connection details out of the public health endpoint.
  }
  return Response.json({ready:false}, {status:503});
}
