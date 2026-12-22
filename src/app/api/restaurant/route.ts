import { moduleRoute } from "@/server/route";
import { readRestaurant, updateRestaurant } from "@/server/restaurant";

export const { GET, POST } = moduleRoute((tx, user) => readRestaurant(tx, user), updateRestaurant);
