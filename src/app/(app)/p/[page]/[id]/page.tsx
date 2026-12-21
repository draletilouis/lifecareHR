import { currentUser } from "@/server/session";
import { available } from "@/shared/modules";
import { notFound, redirect } from "next/navigation";
import { pages } from "@/shared/meta";
import { CardPage } from "@/components/CardPage";

export default async function Page({ params }: PageProps<"/p/[page]/[id]">) {
  const { page, id } = await params;
  const user = await currentUser();
  if (!user) redirect("/signin");
  const def = pages[page];
  if (def && !available(user.modules, def.table)) notFound();
  if (!def || def.kind !== "card") notFound();
  return <CardPage key={`${def.id}-${id}`} page={def} id={id} />;
}
