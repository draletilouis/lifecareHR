import "./globals.css";
import { Outfit } from "next/font/google";
import { session, ready } from "../server/hr";
import { WorkspaceShell } from "./workspace-shell";

const outfit = Outfit({ subsets: ["latin"], variable: "--font-outfit", display: "swap" });

export const metadata = { title: "Lifecare HR", description: "Lifecare Hospital HR workspace" };
export const dynamic = "force-dynamic";

export default async function Layout({children}: {children: React.ReactNode}) {
  const user = await session();
  let unread = 0;
  if (user) {
    const {rows} = await (await ready()).query<{count: string}>("select count(*)::text count from hr_notices where employee=$1 and not coalesce(seen,false)", [user.id]);
    unread = Number(rows[0]?.count ?? 0);
  }
  const roleLabel: Record<string, string> = {SUPER_ADMIN: "Administrator", HR: "HR Officer", MANAGER: "Department head", STAFF: "Staff"};
  return <html lang="en" className={outfit.variable} suppressHydrationWarning><head>
    <script dangerouslySetInnerHTML={{__html: "try{if(localStorage.getItem('dark-mode')==='true')document.documentElement.classList.add('dark')}catch(e){}"}}/>
  </head><body>
    <WorkspaceShell unread={unread} user={user ? {name: user.first_name + " " + user.last_name, role: user.role, title: user.job_title || roleLabel[user.role] || user.role} : null}>
      {children}
    </WorkspaceShell>
  </body></html>;
}
