import { moduleRoute } from "@/server/route";
import { readPerformance, updatePerformance } from "@/server/performance";

export const { GET, POST } = moduleRoute((tx, user) => readPerformance(tx, user), updatePerformance);
