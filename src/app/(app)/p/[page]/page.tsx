import { Suspense } from "react";
import { currentUser } from "@/server/session";
import { Inventory } from "@/components/inventory/Inventory";
import { Purchases } from "@/components/purchases/Purchases";
import { Sales } from "@/components/sales/Sales";
import { Finance } from "@/components/finance/Finance";
import {Time} from "@/components/Time";
import {Payroll,Personal} from "@/components/payroll/Payroll";
import { payrollAccess,available, canFinance, canSell, canPurchase, canSeeStock, canTransfer, canRequisition, canCashbook, canCashflow, canDeposits } from "@/shared/modules";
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
