import { pages, roles, type RoleDef, type SessionUser } from "./meta.ts";
import { canReports } from "./reports.ts";

export const catalogue = [
  { id: "people", name: "People", description: "Departments, employee records and employment history.", requires: [] },
  { id: "contracts", name: "Contracts", description: "Vendors, agreements, renewals and expiry alerts.", requires: ["people"] },
  { id: "inventory", name: "Inventory", description: "Items, locations, lot tracking, stock journals and valuation.", requires: [] },
  { id: "transfers", name: "Transfers", description: "Dispatch stock between locations, track what is in transit, confirm receipt, reject or write off shortages.", requires: ["inventory"] },
  { id: "supplies", name: "Department supplies", description: "Ward and department requisitions, head approval, issue from stores, returns and consumption by cost centre.", requires: ["inventory", "people"] },
  { id: "purchases", name: "Purchases", description: "Vendors, quotes, orders, receiving, invoices and payments. Uses Inventory access.", requires: ["inventory"] },
  { id: "sales", name: "Sales", description: "Customers, quotes, orders, invoices, collections and credit notes. Uses Inventory access.", requires: ["inventory"] },
  { id: "services", name: "Services", description: "A catalogue of priced services sold on the same invoices as stock, without stock movements.", requires: ["sales"] },
  { id: "deals", name: "Deals", description: "Sales pipeline and tenders: owners, follow-ups, costs, targets, forecasts, and quotes that become sales orders.", requires: ["sales"] },
  { id: "restaurant", name: "Restaurant", description: "Menu, table checks, kitchen queue, refires and voids, bulk orders with proformas, and settlement through Sales.", requires: ["services"] },
  { id: "signatures", name: "Signatures", description: "Authorised signers sign a fixed version of a sales or purchase document. Shows when a document changed after signing.", requires: [] },
  { id: "finance", name: "Finance", description: "Accounting, bank reconciliation, fixed assets, tax filing and financial reports. Includes financial history across modules.", requires: [] },
  { id: "tax", name: "Tax management", description: "VAT codes, receipt tax, withholding and tax registers in Inventory.", requires: [] },
  { id:"payroll", name:"Payroll", description:"Monthly pay runs, independent approval and private payslips. Assign Payroll access on user cards.", requires:["people"] },
  { id:"attendance", name:"Attendance", description:"Biometric CSV imports, clocking, daily registers and corrections.", requires:["people"] },
  { id:"leave", name:"Leave", description:"Requests, cover, approvals, annual allowances and ledger.", requires:["people"] },
  { id:"roster", name:"Duty roster", description:"Shift planning, publication and swaps.", requires:["people"] },
  { id: "performance", name: "Performance", description: "Goals, KPIs and OKRs, review cycles with a weighted scorecard, and results shared after a second check.", requires: ["people"] },
  { id: "recruitment", name: "Recruitment", description: "Vacancies, a public careers page you switch on per vacancy, applications, interviews, offers and hiring into People.", requires: [] },
  { id: "lifecycle", name: "Joining & leaving", description: "Induction checklists, resignations, exit checklists and exit interviews.", requires: ["people"] },
  { id: "expenses", name: "Expense claims", description: "Staff claim money spent for the organisation with receipts. Someone else approves, Finance reimburses.", requires: [] },
  { id: "deposits", name: "Deposits", description: "Customer and supplier deposits and opening balances: receipts, application to invoices and refunds approved by a second person.", requires: [] },
  { id: "cashbook", name: "Cashbook", description: "Cash and bank accounts with running balances: receipts, payments and transfers between funds.", requires: ["finance"] },
  { id: "cashflow", name: "Cash flow", description: "Monthly budgets against actuals and a cash forecast from funds, receivables, payables and budgets.", requires: ["cashbook"] },
  { id: "reports", name: "Advanced reports", description: "Reports across modules with CSV, Excel and PDF exports, and scheduled reports for chosen people.", requires: [] },
  { id: "communications", name: "External sharing", description: "Links to single documents that expire and can be revoked, and email delivery. Both stay off until an administrator turns them on.", requires: [] },
  { id: "enterprise", name: "Linked organisations", description: "Share chosen figures with another organisation by agreement, compare them side by side, and act in a shop that allowed it. Removing this ends every link.", requires: [] },
  { id: "tasks", name: "Tasks & Inquiries", description: "Assign work, answer questions, attach evidence and approve results.", requires: [] },
];

export const defaultModules = catalogue.map(mod => mod.id);

export const ownership: Record<string, string> = {
  attendance:"attendance", leave:"leave", roster:"roster",
  performance: "performance", recruitment: "recruitment", lifecycle: "lifecycle",
  employees: "people", departments: "people", employmentHistory: "people",
  vendors: "contracts", contracts: "contracts", tasks: "tasks", inventory: "inventory", transfers: "transfers", requisitions: "supplies", services: "services", expenses: "expenses", cashbook: "cashbook", deposits: "deposits", budgets: "cashflow", deals: "deals", restaurant: "restaurant", signatures: "signatures", reports: "reports", communications: "communications", enterprise: "enterprise", stockJournal: "inventory", tax:"tax", purchases:"purchases", sales:"sales", finance:"finance", payroll:"payroll",
};

export function available(enabled: string[], table: string) {
  return !ownership[table] || enabled.includes(ownership[table]);
}

export function visibleField(user: SessionUser, table: string, name: string) {
  if(table==="users"&&name==="payrollRole") return user.modules.includes("payroll");
  if(table==="users"&&name==="financeRole") return user.modules.includes("finance");
  if (table === "users" && name === "inventoryRole") return user.modules.includes("inventory");
  return table !== "users" || name !== "employeeNo" || user.modules.includes("people");
}

export function stockAccess(user: SessionUser) {
  return user.role === "admin" ? "manager" : user.inventoryRole ?? "";
}
export function canSeeStock(user: SessionUser) {
  return user.modules.includes("inventory") && ["manager","operator","view"].includes(stockAccess(user));
}

export function canTransfer(user:SessionUser) {
  return canSeeStock(user) && user.modules.includes("transfers");
}
// Store staff work every requisition. Administrators and department members raise and approve their own.
export function canRequisition(user:SessionUser) {
  return user.modules.includes("supplies") && user.modules.includes("inventory") &&
    (canSeeStock(user) || user.role==="admin" || !!user.departmentCode);
}

export function canPurchase(user:SessionUser) {
  return canSeeStock(user) && user.modules.includes("purchases");
}

export function canSell(user:SessionUser) {
  return canSeeStock(user) && user.modules.includes("sales");
}

export function canDeals(user:SessionUser){
  return canSell(user)&&user.modules.includes("deals");
}
export function canRestaurant(user:SessionUser){
  return canSell(user)&&user.modules.includes("services")&&user.modules.includes("restaurant");
}
// Signatures and shared links cover sales and purchase documents, whichever the user already works with.
export function canSign(user:SessionUser){
  return user.modules.includes("signatures")&&(canSell(user)||canPurchase(user));
}
export function canShare(user:SessionUser){
  return user.modules.includes("communications")&&(user.role==="admin"||(stockAccess(user)==="manager"&&(canSell(user)||canPurchase(user))));
}

// Administrators manage links. Anyone else opens only the linked organisations they were given.
export function canEnterprise(user:SessionUser){
  return user.modules.includes("enterprise")&&(user.role==="admin"||!!user.enterprise);
}

export function canFinance(user:SessionUser){
  return user.modules.includes("finance")&&(user.role==="admin"||["view","post"].includes(user.financeRole??""));
}

export function canCashbook(user:SessionUser){
  return canFinance(user)&&user.modules.includes("cashbook");
}

export function canCashflow(user:SessionUser){
  return canCashbook(user)&&user.modules.includes("cashflow");
}

// Deposits follow the party: customers come with Sales, suppliers with Purchases.
export function canDeposits(user:SessionUser){
  return user.modules.includes("deposits")&&((user.modules.includes("sales")&&(canFinance(user)||canSell(user)))||(user.modules.includes("purchases")&&(canFinance(user)||canPurchase(user))));
}

export function payrollAccess(u:SessionUser){
  return u.modules.includes("payroll")&&u.modules.includes("people")?u.payrollRole||"":"";
}
// Everyone with a staff record has goals and a checklist of their own. Recruitment is for HR, heads of department and interviewers.
export function canPerform(user:SessionUser){
  return user.modules.includes("performance")&&user.modules.includes("people")&&(!!user.employeeNo||["admin","hr"].includes(user.role));
}
export function canLifecycle(user:SessionUser){
  return user.modules.includes("lifecycle")&&user.modules.includes("people")&&(!!user.employeeNo||["admin","hr"].includes(user.role));
}
export function canRecruit(user:SessionUser){
  return user.modules.includes("recruitment");
}
export function moduleRole(user: SessionUser): RoleDef {
  const role = roles[user.role];
  const visible = (item: { page: string; query?: Record<string,string> }) =>
    available(user.modules, item.query?.["f.tableId"] ?? pages[item.page]?.table);
  const areas:RoleDef["areas"]=[];
  const actions=role.actions.filter(visible);
  const work:RoleDef["areas"][number]={caption:"Work",items:[]};
  const people:RoleDef["areas"][number]={caption:"People",items:[],setup:[],reports:[]};
  const admin:RoleDef["areas"][number]={caption:"Administration",items:[],setup:[],reports:[]};
  if(user.modules.includes("tasks")){
    const item={page:"tasks",caption:"Tasks & Inquiries"};
    work.items.push(item);actions.unshift(item);
  }
  for(const a of role.areas){
    const target=a.caption==="Administration"?admin:user.role==="staff"||a.caption==="My team"?work:people;
    target.items.push(...a.items.filter(visible));
    for(const i of a.setup?.filter(visible)??[]){
      if(i.page==="no-series"){
        if(!admin.items.some(x=>x.page===i.page)) admin.items.push(i);
      }else people.setup!.push(i);
    }
    for(const i of a.reports?.filter(visible)??[]){
      if(i.page==="change-log"){
        if(!admin.reports!.some(x=>x.caption===i.caption)) admin.reports!.push(i);
      }else people.reports!.push(i);
    }
  }
  if(user.role==="admin"){
    admin.setup!.push({page:"modules",caption:"Organisation modules"});
    actions.push({page:"modules",caption:"Manage modules"});
  }
  for(const page of ["attendance","leave","roster"]){
    if(!user.modules.includes(page)) continue;
    const caption=catalogue.find(m=>m.id===page)!.name;
    if(user.employeeNo) work.items.push({page,caption:"My "+caption.toLowerCase(),query:{scope:"me"}});
    if(user.role!=="staff") people.items.push({page,caption});
  }
  const staffPages=[...(canPerform(user)?[{page:"performance",caption:"Performance"}]:[]),...(canRecruit(user)?[{page:"recruitment",caption:"Recruitment"}]:[]),...(canLifecycle(user)?[{page:"lifecycle",caption:"Joining & leaving"}]:[])];
  (user.role==="staff"?work:people).items.push(...staffPages);
  if(payrollAccess(user)&&user.payrollRole!=="pay"){
    people.items.push({page:"payroll",caption:"Payroll"});
    actions.push({page:"payroll",caption:"Payroll"});
  }
  if(user.employeeNo&&user.modules.includes("payroll")) work.items.push({page:"payslips",caption:"My payslips"});
  const operations=[
    ...(canSeeStock(user)?[{page:"inventory",caption:"Inventory"}]:[]),
    ...(canSell(user)?[{page:"sales",caption:"Sales"}]:[]),
    ...(canDeals(user)?[{page:"deals",caption:"Deals"}]:[]),
    ...(canRestaurant(user)?[{page:"restaurant",caption:"Restaurant"}]:[]),
    ...(canPurchase(user)?[{page:"purchases",caption:"Purchases"}]:[]),
    ...(canTransfer(user)?[{page:"transfers",caption:"Transfers"}]:[]),
    ...(canRequisition(user)&&canSeeStock(user)?[{page:"supplies",caption:"Department supplies"}]:[]),
    ...(canDeposits(user)&&!canFinance(user)?[{page:"deposits",caption:"Deposits"}]:[]),
    ...(canSign(user)?[{page:"signatures",caption:"Signatures"}]:[]),
    ...(canShare(user)?[{page:"communications",caption:"External sharing"}]:[])
  ];
  if(canRequisition(user)&&!canSeeStock(user)) work.items.push({page:"supplies",caption:"Department supplies"});
  if(user.modules.includes("expenses")) work.items.push({page:"expenses",caption:"Expense claims"});
  if(canReports(user)) work.items.push({page:"reports",caption:"Reports"});
  if(canEnterprise(user)) (user.role==="admin"?admin:work).items.push({page:"enterprise",caption:"Linked organisations"});
  if(work.items.length) areas.push(work);
  if(people.items.length) areas.push(people);
  if(operations.length){
    areas.push({caption:"Operations",items:operations});
    actions.push(...operations);
  }
  if(canFinance(user)){
    const item={page:"finance",caption:"Finance"};
    areas.push({caption:"Finance",items:[item,...(canCashbook(user)?[{page:"cashbook",caption:"Cashbook"}]:[]),
      ...(canCashflow(user)?[{page:"cashflow",caption:"Cash flow"}]:[]),...(canDeposits(user)?[{page:"deposits",caption:"Deposits"}]:[])]});
    actions.push(item);
  }
  if(admin.items.length) areas.push(admin);
  return { ...role, areas, actions, cues: role.cues.map(g => ({ ...g, items: g.items.filter(visible) })) };
}
