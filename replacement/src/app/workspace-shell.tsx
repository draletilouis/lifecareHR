"use client";

import Link from "next/link";
import {usePathname} from "next/navigation";
import {useEffect,useRef,useState} from "react";
import {Activity,BriefcaseBusiness,CalendarDays,ChartColumn,ChevronDown,Clock,FileText,Menu,Moon,PanelLeftClose,PanelLeftOpen,Settings,Sun,Users,X,Bell} from "lucide-react";
import {signOut} from "./actions";

const groups = [
  {name:"Attendance",icon:Clock,items:[["Duty roster","/roster"],["Roster planner","/planner"],["Roster approvals","/roster-approvals"],["Shift swaps","/swaps"],["Punch corrections","/corrections"]]},
  {name:"People",icon:Users,items:[["Staff directory","/staff"],["My profile","/profile"],["Performance","/work/performance"],["Employee lifecycle","/work/lifecycle"],["Recruitment","/work/recruitment"]]},
  {name:"Leave & approvals",icon:CalendarDays,items:[["Leave applications","/leave"],["Leave policies","/work/leave-policy"]]},
  {name:"HR operations",icon:FileText,items:[["Employee service desk","/service-desk"],["Documents","/documents"],["Payroll","/work/payroll"],["Notifications","/work/inbox"]]},
  {name:"Administration",icon:Settings,items:[["Companies & branches","/work/organisation"],["Reports","/work/reports"],["Activity log","/work/audit"]]}
];
const restricted = new Set(["/work/recruitment","/work/leave-policy","/work/organisation","/work/reports","/work/audit"]);
type User = {name:string;role:string};

export function WorkspaceShell({user,children}:{user:User|null;children:React.ReactNode}){
  const path=usePathname();
  const active=(href:string)=>path===href || (href==="/staff" && path.startsWith("/staff/"));
  const activeGroup=groups.find(g=>g.items.some(([,href])=>active(href)))?.name;
  const [group,setGroup]=useState(activeGroup||"");
  const [collapsed,setCollapsed]=useState(false);
  const [dark,setDark]=useState(false);
  const drawer=useRef<HTMLDialogElement>(null);
  const profile=useRef<HTMLDetailsElement>(null);
  useEffect(()=>{
    setCollapsed(localStorage.getItem("hr-sidebar-expanded")==="false");
    setDark(localStorage.getItem("dark-mode")==="true");
  },[]);
  useEffect(()=>{
    setGroup(activeGroup||"");drawer.current?.close();if(profile.current)profile.current.open=false;
  },[path,activeGroup]);
  useEffect(()=>{document.documentElement.classList.toggle("dark",dark)},[dark]);
  function expand(value:boolean){setCollapsed(!value);localStorage.setItem("hr-sidebar-expanded",String(value))}
  function theme(){setDark(!dark);localStorage.setItem("dark-mode",String(!dark))}
  const isHR=user && ["SUPER_ADMIN","HR"].includes(user.role);
  const title=path==="/"?"HR Dashboard":path==="/work/attendance"?"Clocking":groups.flatMap(g=>g.items).find(([,href])=>active(href))?.[0]||"HR workspace";
  function sidebar(mobile:boolean){
    const compact=!mobile&&collapsed;
    function primary(label:string,href:string,icon:React.ReactNode){return <Link className="side-item" href={href} aria-current={active(href)?"page":undefined} aria-label={label} title={label}>{icon}<span>{label}</span></Link>}
    return <><div className="brand"><Link href="/" aria-label="Lifecare HR dashboard"><b>HR Manager</b><span className="brand-mark"><Activity size={34}/></span><strong>Lifecare Hospital Arua</strong></Link></div>
      <nav aria-label="HR navigation">{primary("Dashboard","/",<BriefcaseBusiness/>)}{primary("Clocking","/work/attendance",<Clock/>)}
      {groups.map(g=>{
        const items=g.items.filter(([,href])=>isHR || !restricted.has(href));if(!items.length)return null;
        const open=group===g.name&&!compact;
        return <div key={g.name} className="nav-group"><button type="button" className="side-item" title={g.name} aria-label={g.name} aria-expanded={open} data-highlight={open||activeGroup===g.name} onClick={()=>{if(compact)expand(true);setGroup(open?"":g.name)}}><g.icon/><span>{g.name}</span><ChevronDown className="chevron"/></button>
        {open&&<div className="children">{items.map(([label,href])=><Link key={href} href={href} aria-current={active(href)?"page":undefined}>{label}</Link>)}</div>}</div>
      })}</nav>{!mobile&&<button className="collapse" type="button" aria-label={compact?"Expand sidebar":"Collapse sidebar"} onClick={()=>expand(compact)}>{compact?<PanelLeftOpen/>:<PanelLeftClose/>}</button>}</>;
  }
  const themeButton=<button type="button" className="icon-button" onClick={theme} aria-label={dark?"Use light theme":"Use dark theme"}>{dark?<Sun/>:<Moon/>}</button>;
  if(!user||["/login","/recovery","/careers"].includes(path))return <div className="public"><header><span className="public-brand"><Activity/> Lifecare HR</span>{themeButton}</header>{children}</div>;
  return <div className="app-shell"><aside className={"side desktop"+(collapsed?" compact":"")}>{sidebar(false)}</aside>
    <dialog ref={drawer} aria-label="HR navigation" className="drawer" onClick={e=>{if(e.target===drawer.current)drawer.current.close()}}><aside className="side"><button className="drawer-close icon-button" onClick={()=>drawer.current?.close()} aria-label="Close navigation"><X/></button>{sidebar(true)}</aside></dialog>
    <div className="content"><header className="topbar"><button className="mobile-menu icon-button" onClick={()=>drawer.current?.showModal()} aria-label="Open navigation"><Menu/></button><div className="heading"><small>Lifecare HR</small><strong>{title}</strong></div>
    <div className="header-tools"><Link className="icon-button" href="/work/inbox" aria-label="Notifications"><Bell/></Link>{themeButton}<details ref={profile} className="profile-menu" onKeyDown={e=>{if(e.key==="Escape")profile.current?.removeAttribute("open")}}><summary><span className="avatar">{user.name.split(" ").map(n=>n[0]).slice(0,2).join("")}</span><span>{user.name}</span><ChevronDown size={14}/></summary><div><Link href="/profile">My profile</Link><form action={signOut}><button>Sign out</button></form></div></details></div></header>
    <div className="body-content">{children}</div><footer>Copyright {new Date().getFullYear()} Lifecare Hospital Arua. All Rights Reserved</footer></div></div>;
}
