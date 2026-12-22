import { linkedRoute } from "@/server/route";
import { readEnterprise, updateEnterprise } from "@/server/enterprise";

export const { GET, POST } = linkedRoute(readEnterprise, updateEnterprise);
