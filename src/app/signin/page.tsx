import { redirect } from "next/navigation";
import { currentUser } from "@/server/session";
import { SignIn } from "@/components/SignIn";

export default async function SignInPage() {
  if (await currentUser()) redirect("/");
  return <SignIn showLocalAccounts={!process.env.DATABASE_URL} />;
}
