import type { Metadata, Viewport } from "next";
import { productName } from "@/shared/product";
import { Providers } from "./providers";
import "./globals.css";
import "./controls.css";

export const metadata: Metadata = {
  title: productName,
  description: "Sign in to your organisation’s Lefori workspace.",
  appleWebApp: { capable: true, title: productName, statusBarStyle: "default" },
};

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
