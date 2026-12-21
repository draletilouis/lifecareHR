import type { MetadataRoute } from "next";
import { productName } from "@/shared/product";

/** Lets the app be installed on phones and computers, with the blue Lefori icon. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: productName,
    short_name: productName,
    description: `${productName}: people, contracts and HR records.`,
    id: "/",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#1A3862",
    icons: [
      { src: "/icons/lefori-34-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/lefori-34-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
