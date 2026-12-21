import { usesSampleDatabase } from "@/db/client";
import { PlatformConsole } from "./PlatformConsole";
import { productName } from "@/shared/product";

export const metadata = { title: "Platform administration · " + productName, robots: {index:false} };

export default function Page() {
  return <PlatformConsole demo={usesSampleDatabase()} domain={process.env.PLATFORM_DOMAIN || (usesSampleDatabase() ? "localhost" : "")}/>;
}
