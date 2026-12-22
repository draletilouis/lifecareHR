import { moduleRoute } from "@/server/route";
import { readSignatures, updateSignatures } from "@/server/signatures";

export const { GET, POST } = moduleRoute((tx, user) => readSignatures(tx, user), updateSignatures);
