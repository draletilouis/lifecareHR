import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getDb } from "@/db/client";
import { openings } from "@/server/recruitment";
import { ApplyForm } from "./ApplyForm";
import "../../platform/platform.css";

export const dynamic = "force-dynamic";
const load = async (params: Promise<{ org: string }>) => openings(await getDb(), decodeURIComponent((await params).org).toLowerCase());

export async function generateMetadata({ params }: PageProps<"/careers/[org]">): Promise<Metadata> {
  return { title: "Careers · " + ((await load(params))?.name ?? "Lefori") };
}

/** Vacancies HR chose to show in public. Works without signing in, at any address of the service. */
export default async function Careers({ params }: PageProps<"/careers/[org]">) {
  const data = await load(params);
  if (!data) notFound();
  return <div className="pc"><header><strong>{data.name}</strong><span>Careers</span></header><main>
    <h1>Work with us</h1>{!data.vacancies.length && <p>There are no open vacancies at the moment.</p>}
    {data.vacancies.map(v => <article key={v.id} className="pc-card pc-job" aria-label={v.title}><h2>{v.title}</h2>
      <p><small>{[v.department, v.employment, v.places === 1 ? "1 place" : v.places + " places", "apply by " + v.closesOn].filter(Boolean).join(" · ")}</small></p>
      <p className="pc-text">{v.description}</p>{v.requirements && <><h3>Requirements</h3><p className="pc-text">{v.requirements}</p></>}
      <ApplyForm org={data.slug} name={data.name} vacancy={v.id} title={v.title}/></article>)}
  </main></div>;
}
