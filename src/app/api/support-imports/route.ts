import { moduleRoute } from "@/server/route";
import { decideImport, readImports } from "@/server/platformOps";

export const { GET, POST } = moduleRoute((tx, user) => readImports(tx, user), decideImport);
