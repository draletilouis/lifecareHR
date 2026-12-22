import { UserError } from "@/server/errors";
import { applyWithFile } from "@/server/files";
import { handle } from "@/server/http";

const limit = 6 * 1024 * 1024;

/** A job application from the public careers page. */
export const POST = (req: Request) => handle(async () => {
  if (![null, "same-origin"].includes(req.headers.get("sec-fetch-site"))) throw new UserError("Use the application form.", 403);
  const tooLarge = () => new UserError("Your CV can be at most 5 MB.", 413);
  if (Number(req.headers.get("content-length") ?? 0) > limit) throw tooLarge();
  // Counted while reading, because anyone can call this and the declared size may be missing.
  const parts: Uint8Array[] = [], reader = req.body?.getReader();
  for (let size = 0; reader;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) { await reader.cancel().catch(() => undefined); throw tooLarge(); }
    parts.push(value);
  }
  const form = await new Response(Buffer.concat(parts), { headers: { "content-type": req.headers.get("content-type") ?? "" } }).formData().catch(() => null);
  if (!form) throw new UserError("Invalid request.");
  const cv = form.get("cv"), input = Object.fromEntries([...form].filter(([, v]) => typeof v === "string"));
  // A field people never see. Only an automatic form filler completes it.
  if (input.website) return { ok: true };
  return applyWithFile(String(input.org ?? ""), input, cv instanceof File ? cv : null);
});
