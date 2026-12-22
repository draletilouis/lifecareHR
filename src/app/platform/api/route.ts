import { cookies } from "next/headers";
import { getDb } from "@/db/client";
import { handle } from "@/server/http";
import { directory, lifetime, loginPlatform, logoutPlatform, manageOrganisation, recentChanges } from "@/server/platform";
import { consoleInput, platformCookie as cookie, platformToken } from "@/server/platformRequest";

export function GET(req: Request) {
  return handle(async () => {
    const db = await getDb();
    const token = await platformToken();
    const id = new URL(req.url).searchParams.get("history");
    return id === null ? directory(db,token) : recentChanges(db,token,id);
  });
}

export function POST(req: Request) {
  return handle(async () => {
    const input = await consoleInput(req);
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
