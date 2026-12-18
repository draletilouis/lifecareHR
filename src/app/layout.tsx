import type { Metadata } from "next";
import { facilityName } from "@/shared/facility";
import { Providers } from "./providers";
import "./globals.css";

export const metadata: Metadata = {
  title: facilityName,
  description: facilityName,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
