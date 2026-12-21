import { currentUser } from "@/server/session";
import { available } from "@/shared/modules";
import { notFound, redirect } from "next/navigation";
import { pages, tables } from "@/shared/meta";
import { CardPage } from "@/components/CardPage";

export default async function Page({ params, searchParams }: PageProps<"/p/[page]/[id]">) {
  const { page, id } = await params;
  const user = await currentUser();
  if (!user) redirect("/signin");
  const def = pages[page];
  if (def && !available(user.modules, def.table)) notFound();
  if (!def || def.kind !== "card") notFound();
  // A new record can start with fixed option values, e.g. ?v.partyType=vendor from the Vendor Contracts list.
  const presets: Record<string, string> = {};
  if (id === "new") {
    for (const [key, value] of Object.entries(await searchParams)) {
      const field = tables[def.table].fields.find((f) => "v." + f.name === key);
      if (field?.type === "option" && typeof value === "string" && field.options?.some((o) => o.value === value)) presets[field.name] = value;
    }
  }
  return <CardPage key={`${def.id}-${id}-${new URLSearchParams(presets)}`} page={def} id={id} presets={presets} />;
}
