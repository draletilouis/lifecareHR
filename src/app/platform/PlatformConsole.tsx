"use client";

import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ActionBar } from "@/components/ActionBar";
import { Add20Regular, ArrowClockwise20Regular } from "@fluentui/react-icons";
import { Button } from "@fluentui/react-components";
import { LeforiMark } from "@/components/LeforiMark";
import { catalogue } from "@/shared/modules";
import type { directory, recentChanges } from "@/server/platform";
import "./platform.css";

type Directory = Awaited<ReturnType<typeof directory>>;
type Organisation = Directory["organisations"][number];
type History = Awaited<ReturnType<typeof recentChanges>>;
type Payload = Record<string,unknown>;
type Confirm = {title:string; message:string; button:string; data:Payload};

async function api<T>(body?:Payload, suffix=""): Promise<T> {
  const response = await fetch("/platform/api"+suffix,{
    method:body ? "POST" : "GET", cache:"no-store",
    headers:{"content-type":"application/json","x-lefori-console":"1"},
    body:body ? JSON.stringify(body) : undefined,
  });
  const result = await response.json();
  if (!response.ok) {
    if (response.status === 401 && !body && !suffix) return null as T;
    if (response.status === 401 && body?.action !== "login") window.location.replace("/platform");
    throw new Error(result.error || "Could not complete this request.");
  }
  return result;
}

function HistoryList({id}: {id:string}) {
  const history = useQuery({queryKey:["platform-history",id],queryFn:()=>api<History>(undefined,"?history="+id),retry:false});
  return <section className="pc-card"><h3>Recent changes</h3>
    {history.error && <p role="alert">{history.error.message}</p>}
    {history.isPending && <p>Loading history…</p>}
    {history.data?.length === 0 && <p>No organisation or module changes yet.</p>}
    {history.data?.map(row => <div key={row.id} className="pc-row">
      <div><strong>{row.name}</strong> · {row.field} {row.before && row.before+" → "}{row.after}
        <small>{row.actor}</small></div>
      <small>{new Date(row.date).toLocaleString("en-GB")}</small>
    </div>)}
  </section>;
}

function ModuleRow({org,mod,ask}: {org:Organisation;mod:typeof catalogue[number];ask:(c:Confirm)=>void}) {
  const enabled = org.enabled.includes(mod.id);
  const restricted = org.restricted.includes(mod.id);
  const blocker = enabled ? catalogue.find(d=>d.requires.includes(mod.id) && org.enabled.includes(d.id)) :
    catalogue.find(d=>mod.requires.includes(d.id) && !org.enabled.includes(d.id));
  function choose(mode:"enable"|"restrict"|"release") {
    const button = mode === "enable" ? "Add" : mode === "release" ? "Allow local setup" : enabled ? "Remove" : "Restrict";
    ask({title:button+" · "+mod.name, button,
      message:mode === "restrict" ? "Access will be blocked and records retained. Organisation admins cannot add this module back until you release it."
        : mode === "release" ? "This module will stay off. Organisation admins will be able to add it."
        : "This module will be enabled for users with permission. Organisation admins can manage it.",
      data:{action:"module", mode, id:mod.id, revision:org.revision},
    });
  }
  return <div className="pc-row">
    <div><strong>{mod.name}</strong> <span className="lc-status" data-state={enabled?"active":restricted?"suspended":""}>
      {enabled?"Enabled":restricted?"Restricted":"Available"}</span>
      <small>{mod.description}</small>
      {blocker && <small>{enabled?"Remove":"Add"} {blocker.name} first.</small>}
    </div>
    <div className="pc-actions">
      {!enabled && <Button size="small" onClick={()=>choose(restricted?"release":"restrict")}>{restricted?"Allow local setup":"Restrict"}</Button>}
      <Button disabled={!!blocker} appearance={enabled?"secondary":"primary"} onClick={()=>choose(enabled?"restrict":"enable")}>{enabled?"Remove":"Add"}</Button>
    </div>
  </div>;
}

export function PlatformConsole({demo,domain}: {demo:boolean;domain:string}) {
  const qc = useQueryClient();
  const result = useQuery({queryKey:["platform"],queryFn:()=>api<Directory|null>(),retry:false,staleTime:0,refetchOnWindowFocus:false});
  const data = result.data;
  const [selected,setSelected] = useState("");
  const [search,setSearch] = useState("");
  const [edit,setEdit] = useState<"create"|"rename"|null>(null);
  const [confirm,ask] = useState<Confirm|null>(null);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [notice,setNotice] = useState("");
  const organisations = data?.organisations ?? [];
  const filtered = organisations.filter(o=>[o.name,o.slug,o.domain,o.status].join(" ").toLowerCase().includes(search.toLowerCase()));
  const org = filtered.find(o=>o.id === selected) ?? filtered[0];
  const active = organisations.filter(o=>o.status==="active").length;
  function reset() {
    setEdit(null); ask(null); setError(""); setNotice("");
  }
  async function submit(payload:Payload) {
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await api<{id?:string}>(payload);
      if (payload.action === "logout") { qc.clear(); window.location.replace("/platform"); return; }
      reset();
      if (response.id) {
        setSearch(""); setSelected(response.id);
        setNotice(payload.action === "create" ? "Organisation created. All modules are enabled." : "Changes saved.");
        await qc.invalidateQueries({queryKey:["platform-history",response.id]});
      }
      await result.refetch();
    } catch(e) {setError((e as Error).message);}
    finally {setBusy(false);}
  }
  function form(event:FormEvent<HTMLFormElement>,action:string) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    void submit({action,...values,...(action==="rename"?{tenantId:org.id,previous:org.name}:{})});
  }
  const address = (o:Organisation) => o.domain || (domain ? o.slug+"."+domain : o.slug);
  return <div className="pc">
    <header><LeforiMark front="#fff" back="#96c2f8"/><strong>Lefori</strong><span>Platform administration</span>
      {data && <><span className="pc-email">{data.email}</span><button disabled={busy} onClick={()=>submit({action:"logout"})}>Sign out</button></>}
    </header>
    {result.isPending ? <p>Loading console…</p> : result.error ? <p role="alert">{result.error.message} <Button onClick={()=>result.refetch()}>Retry</Button></p> :
      !data ? <form className="pc-card pc-login" onSubmit={e=>form(e,"login")}>
        <h1>Platform sign-in</h1><p>Use your platform administrator account to manage organisations and modules.</p>
        <label>Email<input name="email" type="email" autoComplete="username" required/></label>
        <label>Password<input name="password" type="password" autoComplete="current-password" required/></label>
        {error && <p role="alert">{error}</p>}
        <Button appearance="primary" type="submit" disabled={busy}>Sign in</Button>
        {demo && <p>Local demo only<br/>platform@example.test<br/><code>Lifecare-demo-2026</code></p>}
        <a href="/signin">Organisation sign-in</a>
      </form> :
      <main>
        <div className="pc-top"><div><h1>Organisations</h1><small>{active} active · {organisations.length-active} suspended</small></div>
          <ActionBar label="Organisation actions" groups={[[
            {key:"new",caption:"New organisation",primary:true,disabled:busy,icon:<Add20Regular/>,onClick:()=>{reset();setEdit("create");}},
            {key:"refresh",caption:"Refresh",disabled:busy,icon:<ArrowClockwise20Regular/>,onClick:()=>{reset();void result.refetch();void qc.invalidateQueries({queryKey:["platform-history"]});}}
          ]]}/></div>
        <div className="pc-grid">
          <aside className="pc-card">
            <input type="search" aria-label="Search organisations" placeholder="Search organisations" value={search} disabled={busy}
              onChange={e=>{reset();setSearch(e.target.value);}}/>
            {filtered.map(o=><button key={o.id} disabled={busy} aria-pressed={org?.id===o.id && edit!=="create"}
              onClick={()=>{reset();setSelected(o.id);}}><strong>{o.name}</strong><small>{address(o)}</small>
              <small>{o.status==="active" ? o.enabled.length+" optional modules enabled" : "Suspended"}</small></button>)}
            {!filtered.length && <p>{organisations.length?"No matches.":"Create your first organisation."}</p>}
          </aside>
          <div>
            {error && <p role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}
            {edit ? <form key={edit} className="pc-card" onSubmit={e=>form(e,edit)}>
              <h2>{edit==="create"?"New organisation":"Rename "+org.name}</h2>
              <label>Organisation name<input name="name" defaultValue={edit==="rename"?org.name:""} required maxLength={120}/></label>
              {edit==="create" && <>
                <label>Short name<input name="slug" placeholder="e.g. west-clinic" required maxLength={40}/></label>
                <small>{domain ? "The address will be short-name."+domain : "Configure a platform domain or provide a custom domain to route this organisation."}</small>
                <label>Custom domain (optional)<input name="domain" placeholder="hr.example.org" maxLength={120}/></label>
                <h3>First organisation administrator</h3>
                <label>Email<input name="email" type="email" required maxLength={120} autoComplete="off"/></label>
                <label>Initial password<input name="password" type="password" minLength={10} maxLength={200} required autoComplete="new-password"/></label>
                <small>Use at least 10 characters. Share it privately. No email is sent.</small>
              </>}
              <div className="pc-actions"><Button disabled={busy} onClick={reset} type="button">Cancel</Button>
                <Button appearance="primary" type="submit" disabled={busy}>{edit==="create"?"Create organisation":"Save name"}</Button></div>
            </form> : org && <>
              <section className="pc-card">
                <div className="pc-top"><div><h2>{org.name}</h2><small>Organisation code <strong>{org.slug}</strong> · {org.status}{address(org)!==org.slug && " · "+address(org)}</small></div>
                  <div className="pc-actions"><Button disabled={busy} onClick={()=>{reset();setEdit("rename");}}>Rename</Button>
                    <Button disabled={busy} onClick={()=>{
                      const suspend = org.status==="active";
                      reset(); setSelected(org.id); ask({title:suspend?"Suspend organisation":"Reactivate organisation",button:suspend?"Suspend":"Reactivate",
                        message:suspend?"All users will be signed out. Records and module settings will be retained.":"Users will be able to sign in again.",
                        data:{action:suspend?"suspend":"resume",previous:org.status}});
                    }}>{org.status==="active"?"Suspend":"Reactivate"}</Button>
                  </div>
                </div>
                {confirm && <div className="pc-confirm">
                  <strong>{confirm.title} · {org.name} ({org.slug})</strong><p>{confirm.message}</p>
                  <div className="pc-actions"><Button disabled={busy} onClick={reset}>Cancel</Button>
                    <Button appearance="primary" disabled={busy} onClick={()=>submit({...confirm.data,tenantId:org.id})}>Confirm</Button></div>
                </div>}
                <h3>Modules</h3>
                <div className="pc-row"><strong>Core</strong><span className="lc-status">Always on</span></div>
                <div inert={busy}>{catalogue.map(m=><ModuleRow key={m.id} mod={m} org={org} ask={c=>{reset();setSelected(org.id);ask(c);}}/>)}</div>
              </section>
              <HistoryList id={org.id}/>
            </>}
          </div>
        </div>
      </main>}
  </div>;
}
