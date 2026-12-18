import { redirect } from "next/navigation";
import { currentUser } from "@/server/session";
import { SignIn } from "@/components/SignIn";
import { usesSampleDatabase } from "@/db/client";

export default async function SignInPage() {
  if (await currentUser()) redirect("/");
  return <SignIn showLocalAccounts={usesSampleDatabase()} />;
}
