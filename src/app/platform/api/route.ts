import { cookies } from "next/headers";
import { getDb } from "@/db/client";
import { handle } from "@/server/http";
import { UserError } from "@/server/errors";
import { directory, lifetime, loginPlatform, logoutPlatform, manageOrganisation, recentChanges } from "@/server/platform";

const cookie = process.env.NODE_ENV === "production" ? "__Host-lefori_platform" : "lefori_platform";

export function GET(req: Request) {
  return handle(async () => {
    const db = await getDb();
    const token = (await cookies()).get(cookie)?.value ?? "";
    const id = new URL(req.url).searchParams.get("history");
    return id === null ? directory(db,token) : recentChanges(db,token,id);
  });
}

export function POST(req: Request) {
  return handle(async () => {
    if (req.headers.get("content-type")?.split(";")[0] !== "application/json" ||
      req.headers.get("x-lefori-console") !== "1" || ![null,"same-origin"].includes(req.headers.get("sec-fetch-site"))) {
      throw new UserError("Use the platform console for this action.",403);
    }
    const input = await req.json().catch(() => null);
    if (!input || typeof input !== "object") throw new UserError("Invalid request.");
    const jar = await cookies();
    const db = await getDb();
    const token = jar.get(cookie)?.value ?? "";
    const options = { httpOnly:true,secure:process.env.NODE_ENV === "production",sameSite:"strict" as const,path:"/" };
    if (input.action === "login") {
      const session = await loginPlatform(db,String(input.email ?? ""),String(input.password ?? ""));
      jar.set(cookie,session,{...options,maxAge:lifetime});
      return {ok:true};
    }
    if (input.action === "logout") {
      await logoutPlatform(db,token);
      jar.set(cookie,"",{...options,maxAge:0});
      return {ok:true};
    }
    return manageOrganisation(db,token,input);
  });
}
