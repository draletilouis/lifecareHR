import { moduleRoute } from "@/server/route";
import { readDeals, updateDeals } from "@/server/deals";

export const { GET, POST } = moduleRoute((tx, user) => readDeals(tx, user), updateDeals);
