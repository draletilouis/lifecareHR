import { withTenant } from "@/db/client";
import { handle } from "@/server/http";
import { moduleRoute } from "@/server/route";
import { readRecruitment, updateRecruitment } from "@/server/recruitment";
import { currentTenant, requireUser } from "@/server/session";

export const { POST } = moduleRoute((tx, user) => readRecruitment(tx, user), updateRecruitment);
export const GET = () => handle(async () => {
  const user = await requireUser();
  // Looked up before the transaction opens. The careers page is addressed by the organisation's short name.
  const slug = (await currentTenant())?.slug ?? "";
  return { ...await withTenant(user.tenantId, tx => readRecruitment(tx, user)), slug };
});
