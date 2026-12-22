import { getDb } from "@/db/client";
import { handle } from "@/server/http";
import { readOperations, updateOperations } from "@/server/platformOps";
import { consoleInput, platformToken } from "@/server/platformRequest";

export const GET = () => handle(async () => readOperations(await getDb(), await platformToken()));
export const POST = (req: Request) => handle(async () => updateOperations(await getDb(), await platformToken(), await consoleInput(req)));
