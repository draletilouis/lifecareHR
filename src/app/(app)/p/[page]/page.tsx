import { Suspense } from "react";
import { currentUser } from "@/server/session";
import { Inventory } from "@/components/inventory/Inventory";
import { Purchases } from "@/components/purchases/Purchases";
import { Sales } from "@/components/sales/Sales";
import { Finance } from "@/components/finance/Finance";
import {Time} from "@/components/Time";
import {Payroll,Personal} from "@/components/payroll/Payroll";
import { payrollAccess,available, canFinance, canSell, canPurchase, canSeeStock, canTransfer, canRequisition, canCashbook, canCashflow, canDeposits, canDeals, canRestaurant, canSign, canShare, canEnterprise, canPerform, canRecruit, canLifecycle } from "@/shared/modules";
import { canReports } from "@/shared/reports";
import { Performance } from "@/components/people/Performance";
import { Recruitment } from "@/components/people/Recruitment";
import { Lifecycle } from "@/components/people/Lifecycle";
import { Enterprise } from "@/components/enterprise/Enterprise";
import { LinkedTransfers } from "@/components/enterprise/LinkedTransfers";
import { Deals } from "@/components/deals/Deals";
import { Restaurant } from "@/components/restaurant/Restaurant";
import { Signatures } from "@/components/Signatures";
import { Communications } from "@/components/Communications";
import { Reports } from "@/components/Reports";
import { Deposits } from "@/components/finance/Deposits";
import { Cashflow } from "@/components/finance/Cashflow";
import { Expenses } from "@/components/Expenses";
import { Cashbook } from "@/components/finance/Cashbook";
import { Supplies, Transfers } from "@/components/Supplies";
import { Modules, Tasks } from "@/components/Workspace";
import { notFound, redirect } from "next/navigation";
import { pages } from "@/shared/meta";
import { ListPage } from "@/components/ListPage";

export default async function Page({ params }: PageProps<"/p/[page]">) {
  const { page } = await params;
  const user = await currentUser();
  if (!user) redirect("/signin");
  if (page === "modules" && user.role === "admin") return <Modules />;
  if(["attendance","leave","roster"].includes(page)&&user.modules.includes(page)&&(user.employeeNo||user.role==="admin"||user.role==="hr"))return <Suspense><Time page={page}/></Suspense>;
  if(page==="payroll"&&["prepare","approve"].includes(payrollAccess(user)))return <Suspense><Payroll/></Suspense>;
  if(page==="payslips"&&user.employeeNo&&user.modules.includes("payroll"))return <Personal/>;
  if (page === "finance" && canFinance(user)) return <Suspense><Finance /></Suspense>;
  if (page === "sales" && canSell(user)) return <Suspense><Sales /></Suspense>;
  if (page === "purchases" && canPurchase(user)) return <Suspense><Purchases /></Suspense>;
  if (page === "inventory" && canSeeStock(user)) return <Suspense><Inventory /></Suspense>;
  if (page === "transfers" && canTransfer(user)) return <Suspense><Transfers /></Suspense>;
  if (page === "supplies" && canRequisition(user)) return <Suspense><Supplies /></Suspense>;
  if (page === "expenses" && user.modules.includes("expenses")) return <Suspense><Expenses /></Suspense>;
  if (page === "cashbook" && canCashbook(user)) return <Suspense><Cashbook /></Suspense>;
  if (page === "deposits" && canDeposits(user)) return <Suspense><Deposits /></Suspense>;
  if (page === "cashflow" && canCashflow(user)) return <Suspense><Cashflow /></Suspense>;
  if (page === "deals" && canDeals(user)) return <Suspense><Deals /></Suspense>;
  if (page === "restaurant" && canRestaurant(user)) return <Suspense><Restaurant /></Suspense>;
  if (page === "signatures" && canSign(user)) return <Suspense><Signatures /></Suspense>;
  if (page === "communications" && canShare(user)) return <Communications />;
  if (page === "reports" && canReports(user)) return <Suspense><Reports /></Suspense>;
  if (page === "performance" && canPerform(user)) return <Suspense><Performance /></Suspense>;
  if (page === "recruitment" && canRecruit(user)) return <Suspense><Recruitment /></Suspense>;
  if (page === "lifecycle" && canLifecycle(user)) return <Suspense><Lifecycle /></Suspense>;
  if (page === "enterprise" && canEnterprise(user)) return <Enterprise />;
  if (page === "linked-transfers" && canTransfer(user)) return <Suspense><LinkedTransfers /></Suspense>;
  if (page === "tasks" && user.modules.includes("tasks")) return <Suspense><Tasks /></Suspense>;
  const def = pages[page];
  if (def && !available(user.modules, def.table)) notFound();
  if (!def || def.kind !== "list") notFound();
  return (
    <Suspense>
      <ListPage key={def.id} page={def} />
    </Suspense>
  );
}
