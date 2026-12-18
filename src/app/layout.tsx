import type { Metadata } from "next";
import { Providers } from "./providers";
import { AppShell } from "@/components/AppShell";
import { currentUser } from "@/server/session";
import "./globals.css";

export const metadata: Metadata = {
  title: "Lifecare HR",
  description: "Human resources for Lifecare Hospital Arua",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  return (
    <html lang="en">
      <body>
        <Providers>
          <AppShell roleId={user.id}>{children}</AppShell>
        </Providers>
      </body>
    </html>
  );
}
