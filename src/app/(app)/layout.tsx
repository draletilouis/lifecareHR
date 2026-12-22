import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { currentUser } from "@/server/session";
import { productName } from "@/shared/product";
import { cache } from "react";

const signedInUser = cache(() => currentUser());
export async function generateMetadata() {
  const user = await signedInUser();
  return { title: user ? user.tenantName + " · " + productName : productName };
}

/** Every page in here needs a signed-in user. */
export default async function SignedInLayout({ children }: { children: React.ReactNode }) {
  const user = await signedInUser();
  if (!user) redirect("/signin");
  return <AppShell user={user}>{children}</AppShell>;
}
