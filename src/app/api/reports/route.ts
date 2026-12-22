import { moduleRoute } from "@/server/route";
import { readReports, updateReports } from "@/server/reports";

export const { GET, POST } = moduleRoute(readReports, updateReports);
