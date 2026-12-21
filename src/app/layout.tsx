import type { Metadata, Viewport } from "next";
import { productName } from "@/shared/product";
import { currentTenant } from "@/server/session";
import { Providers } from "./providers";
import "./globals.css";
import "./controls.css";

/** The browser tab shows the organisation of this web address. */
export async function generateMetadata(): Promise<Metadata> {
  const tenant = await currentTenant().catch(() => null);
  const title = tenant ? `${tenant.name} · ${productName}` : productName;
  return { title, description: title, appleWebApp: { capable: true, title: productName, statusBarStyle: "default" } };
}

/** The installed app's title bar matches the header. */
export const viewport: Viewport = { themeColor: "#1A3862" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
