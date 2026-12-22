import { linkedRoute } from "@/server/route";
import { consignmentAlerts, readConsignments, updateConsignments } from "@/server/consignments";

export const { GET, POST } = linkedRoute((db, user, query) => query.get("view") === "alerts" ? consignmentAlerts(db, user) : readConsignments(db, user), updateConsignments);
