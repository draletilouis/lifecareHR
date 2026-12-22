import { withTenant } from "@/db/client";
import { readCommunications, updateCommunications } from "@/server/communications";
import { UserError } from "@/server/errors";
import { handle } from "@/server/http";
import { currentTenant, requireUser } from "@/server/session";

export const GET = () => handle(async () => {
  const user = await requireUser();
  return withTenant(user.tenantId, tx => readCommunications(tx, user));
});

export const POST = (req: Request) => handle(async () => {
  const user = await requireUser(), tenant = await currentTenant();
  if (!tenant || tenant.id !== user.tenantId) throw new UserError("Your session has ended. Sign in again.", 401);
  if (req.headers.get("content-type")?.split(";")[0] !== "application/json") throw new UserError("Expected JSON.");
  const input = await req.json().catch(() => null);
  if (!input || typeof input !== "object" || Array.isArray(input) || "tenantId" in input) throw new UserError("Invalid request.");
  const host = (req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? "").split(",")[0].trim();
  const scheme = (req.headers.get("x-forwarded-proto") ?? new URL(req.url).protocol.replace(":", "")).split(",")[0].trim();
  return withTenant(user.tenantId, tx => updateCommunications(tx, user, input, tenant.slug, scheme + "://" + host));
});
