import { redirect } from "next/navigation";
import { currentTenant, currentUser } from "@/server/session";
import { SignIn } from "@/components/SignIn";
import { usesSampleDatabase } from "@/db/client";

export default async function SignInPage() {
  if (await currentUser()) redirect("/");
  const tenant = await currentTenant();
  return <SignIn tenant={tenant && { slug: tenant.slug, name: tenant.name }} showLocalAccounts={usesSampleDatabase()} />;
}
