import { handle } from "@/server/http";
import { deleteAttachment, readAttachment } from "@/server/files";
import { requireUser } from "@/server/session";
import { UserError } from "@/server/errors";

export async function GET(_req: Request, ctx: RouteContext<"/api/attachments/[id]">) {
  const { id } = await ctx.params;
  try {
    const f = await readAttachment(await requireUser(), id);
    return new Response(new Uint8Array(f.buf), {
      headers: {
        "content-type": f.contentType,
        "content-length": String(f.buf.length),
        "content-disposition": `attachment; filename="${f.fileName.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "")}"; filename*=UTF-8''${encodeURIComponent(f.fileName)}`,
        "x-content-type-options": "nosniff",
        "content-security-policy": "sandbox",
        "cache-control": "private, no-store",
      },
    });
  } catch (e) {
    const status = e instanceof UserError ? e.status : 500;
    const message = e instanceof UserError ? e.message : "The file could not be sent.";
    return new Response(message, { status, headers: { "content-type": "text/plain; charset=utf-8" } });
  }
}

export async function DELETE(_req: Request, ctx: RouteContext<"/api/attachments/[id]">) {
  const { id } = await ctx.params;
  return handle(async () => {
    await deleteAttachment(await requireUser(), id);
    return { ok: true };
  });
}
