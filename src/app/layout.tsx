import type { Metadata } from "next";
import { productName } from "@/shared/product";
import { currentTenant } from "@/server/session";
import { Providers } from "./providers";
import "./globals.css";

/** The browser tab shows the organisation of this web address. */
export async function generateMetadata(): Promise<Metadata> {
  const tenant = await currentTenant().catch(() => null);
  const title = tenant ? `${tenant.name} · ${productName}` : productName;
  return { title, description: title };
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
