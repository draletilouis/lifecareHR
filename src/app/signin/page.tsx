import { redirect } from "next/navigation";
import { currentTenant, currentUser, sharedSignIn } from "@/server/session";
import { SignIn } from "@/components/SignIn";
import { usesSampleDatabase } from "@/db/client";

export const metadata = { title: "Sign in · Lefori" };

export default async function SignInPage() {
  if (await currentUser()) redirect("/");
  if (await sharedSignIn()) return <SignIn shared available />;
  const tenant = await currentTenant();
  return <SignIn available={!!tenant} sample={usesSampleDatabase() ? tenant?.slug : undefined} />;
}
