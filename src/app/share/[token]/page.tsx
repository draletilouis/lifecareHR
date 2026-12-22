import type { Metadata } from "next";
import { getDb } from "@/db/client";
import { openLink } from "@/server/communications";
import "./share.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Shared document · Lefori", robots: { index: false, follow: false }, referrer: "no-referrer" };

const ugx = (thousandths: number) => (thousandths / 1000).toLocaleString("en-GB", { maximumFractionDigits: 3 });

/** One document for someone without an account. Shows the copy made when the link was created. */
export default async function SharedDocument({ params }: PageProps<"/share/[token]">) {
  const { token } = await params;
  const shared = await openLink(await getDb(), decodeURIComponent(token)).catch(() => null);
  if (!shared) return <main className="share"><h1>This link is not available</h1><p>It may have expired or been withdrawn. Ask the sender for a new one.</p></main>;
  const { snapshot: d, signatures, organisation } = shared;
  return <main className="share">
    <header><small>{organisation}</small><h1>{d.kind} {d.no}</h1><p>For {d.party}{d.date && " · " + d.date}{d.reference && " · " + d.reference}</p></header>
    {shared.changed && <p role="status" className="share-note">This document has changed since the link was created. Ask {organisation} for the latest version.</p>}
    <div className="share-scroll"><table aria-label="Lines"><thead><tr><th>Item</th><th>Quantity</th><th>Price</th><th>Discount</th><th>Amount</th></tr></thead>
      <tbody>{d.lines.map((l, i) => <tr key={i}><td>{l.name}</td><td>{l.quantity.toLocaleString("en-GB")} {l.unit}</td><td>{l.price.toLocaleString("en-GB")}</td><td>{l.discount.toLocaleString("en-GB")}</td><td>{ugx(l.gross)}</td></tr>)}</tbody></table></div>
    <dl><div><dt>Net</dt><dd>{ugx(d.net)}</dd></div><div><dt>VAT</dt><dd>{ugx(d.vat)}</dd></div><div><dt>Total UGX</dt><dd>{ugx(d.gross)}</dd></div></dl>
    <section><h2>Signatures</h2>
      {!signatures.length ? <p>This version is not signed.</p> : signatures.map(s => <p key={s.code} className="share-sign"><strong>{s.name}</strong>, {s.title}{s.stamp && " · " + s.stamp}
        <small>Signed version {s.version} on {new Date(s.signedAt).toLocaleString("en-GB", { timeZone: "Africa/Kampala", dateStyle: "medium", timeStyle: "short" })} · code {s.code}</small></p>)}
    </section>
    <footer>This link works until {shared.expiresOn}.</footer>
  </main>;
}
