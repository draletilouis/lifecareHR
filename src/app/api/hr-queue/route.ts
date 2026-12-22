import { withTenant } from "@/db/client";
import { handle } from "@/server/http";
import { hrQueue } from "@/server/hrReports";
import { requireUser } from "@/server/session";

export const GET = () => handle(async () => {
  const user = await requireUser();
  return withTenant(user.tenantId, tx => hrQueue(tx, user));
});
