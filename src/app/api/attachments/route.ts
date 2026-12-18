import { handle } from "@/server/http";
import { UserError } from "@/server/errors";
import { addAttachment, listAttachments } from "@/server/files";
import { requireUser } from "@/server/session";

export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  return handle(async () => listAttachments(await requireUser(), String(sp.get("table")), String(sp.get("record"))));
}

export async function POST(req: Request) {
  return handle(async () => {
    const user = await requireUser();
    const form = await req.formData().catch(() => {
      throw new UserError("The upload could not be read. Try again.");
    });
    const file = form.get("file");
    if (!(file instanceof File)) throw new UserError("Choose a file to attach.");
    return addAttachment(user, String(form.get("table")), String(form.get("record")), file);
  });
}
