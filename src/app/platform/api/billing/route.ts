import { getDb } from "@/db/client";
import { UserError } from "@/server/errors";
import { handle } from "@/server/http";
import { billingCallback } from "@/server/platformOps";

/** For a payment provider. Off until the server has a shared secret, and every message must be signed with it. */
export const POST = (req: Request) => handle(async () => {
  const secret = process.env.BILLING_WEBHOOK_SECRET;
  if (!secret || secret.length < 16) throw new UserError("Not found.", 404);
  if (Number(req.headers.get("content-length") ?? 0) > 20_000) throw new UserError("The message is too large.", 413);
  const body = await req.text();
  if (body.length > 20_000) throw new UserError("The message is too large.", 413);
  return billingCallback(await getDb(), body, req.headers.get("x-signature") ?? "", secret);
});
