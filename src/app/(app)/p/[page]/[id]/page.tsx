import { notFound } from "next/navigation";
import { pages } from "@/shared/meta";
import { CardPage } from "@/components/CardPage";

export default async function Page({ params }: PageProps<"/p/[page]/[id]">) {
  const { page, id } = await params;
  const def = pages[page];
  if (!def || def.kind !== "card") notFound();
  return <CardPage key={`${def.id}-${id}`} page={def} id={id} />;
}
