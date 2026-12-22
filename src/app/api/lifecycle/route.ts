import { moduleRoute } from "@/server/route";
import { readLifecycle, updateLifecycle } from "@/server/lifecycle";

export const { GET, POST } = moduleRoute((tx, user) => readLifecycle(tx, user), updateLifecycle);
