import { Suspense } from "react";
import { notFound } from "next/navigation";
import { pages } from "@/shared/meta";
import { ListPage } from "@/components/ListPage";

export default async function Page({ params }: PageProps<"/p/[page]">) {
  const { page } = await params;
  const def = pages[page];
  if (!def || def.kind !== "list") notFound();
  return (
    <Suspense>
      <ListPage key={def.id} page={def} />
    </Suspense>
  );
}
