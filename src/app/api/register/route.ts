import { getDb } from "@/db/client";
import { UserError } from "@/server/errors";
import { handle } from "@/server/http";
import { register } from "@/server/platformOps";

/** Asks for an organisation. Lefori checks the request before anything is created. */
export const POST = (req: Request) => handle(async () => {
  if (req.headers.get("content-type")?.split(";")[0] !== "application/json" || ![null, "same-origin"].includes(req.headers.get("sec-fetch-site"))) throw new UserError("Use the registration form.", 403);
  const input = await req.json().catch(() => null);
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new UserError("Invalid request.");
  return register(await getDb(), input);
});
