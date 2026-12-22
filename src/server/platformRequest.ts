import "server-only";
import { cookies } from "next/headers";
import { UserError } from "./errors";

export const platformCookie = process.env.NODE_ENV === "production" ? "__Host-lefori_platform" : "lefori_platform";
export const platformToken = async () => (await cookies()).get(platformCookie)?.value ?? "";

/** A change sent by the console itself, from the same site. */
export async function consoleInput(req: Request): Promise<Record<string, unknown>> {
  if (req.headers.get("content-type")?.split(";")[0] !== "application/json" ||
    req.headers.get("x-lefori-console") !== "1" || ![null,"same-origin"].includes(req.headers.get("sec-fetch-site"))) {
    throw new UserError("Use the platform console for this action.",403);
  }
  const input = await req.json().catch(() => null);
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new UserError("Invalid request.");
  return input;
}
