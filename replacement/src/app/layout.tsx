import "./globals.css";
import { session } from "../server/hr";
import { WorkspaceShell } from "./workspace-shell";

export const metadata = { title: "Lifecare HR", description: "Lifecare Hospital HR workspace" };
export const dynamic = "force-dynamic";

export default async function Layout({children}: {children: React.ReactNode}) {
  const user = await session();
  return <html lang="en" suppressHydrationWarning><body>
    <WorkspaceShell user={user ? {name: user.first_name+" "+user.last_name, role:user.role} : null}>
      {children}
    </WorkspaceShell>
  </body></html>;
}