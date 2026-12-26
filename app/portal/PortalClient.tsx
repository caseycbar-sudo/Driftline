"use client";

import { useState } from "react";
import "./portal.css";
import "./AdminTheme.css";
import AdminCalendar from "./AdminCalendar";
import StaffManager from "./StaffManager";
import ChefApplications from "./ChefApplications";
import PrivateChefLeads from "./PrivateChefLeads";
import AdminDispatch from "./AdminDispatch";
import MarketControl from "./MarketControl";
import BillingManager from "./BillingManager";
import AccountingLedger from "./AccountingLedger";
import CookbookManager from "./CookbookManager";
import ReviewsManager from "./ReviewsManager";
import BrandLogo from "../BrandLogo";
import ChefFieldApp from "./ChefFieldApp";
import Link from "next/link";

type Staff = { email: string; fullName: string; role: "chef" | "admin" };
const tabs = [
  { key: "Dispatch", label: "Dispatch", icon: "⌂" },
  { key: "Calendar", label: "Calendar", icon: "□" },
  { key: "Requests", label: "Inquiries", icon: "✉" },
  { key: "Billing", label: "Billing", icon: "$" },
  { key: "Cookbook", label: "Cookbook", icon: "❧" },
  { key: "Market", label: "Market", icon: "◎" },
  { key: "Reviews", label: "Reviews", icon: "★" },
  { key: "Staff", label: "Staff", icon: "☺" },
] as const;
type Tab = typeof tabs[number]["key"];

export default function Portal({ staff }: { staff: Staff }) {
  // Render only real role workspaces; the old unreachable sample chef dashboard
  // contained example customers, visits, notifications and earnings.
  if (staff.role === "chef") return <ChefFieldApp staff={staff} />;
  return <AdminPortal staff={staff} />;
}

function AdminPortal({ staff }: { staff: Staff }) {
  const [tab, setTab] = useState<Tab>("Dispatch");
  const initials = staff.fullName.split(" ").map(p => p[0]).join("").slice(0, 2).toUpperCase();
  return (
    <main className="portal ops-admin">
      <header className="portal-top">
        <Link className="portal-brand" href="/" aria-label="Driftline public website"><BrandLogo /></Link>
        <div className="staff-role-label">Owner workspace</div>
        <Link className="staff-home-link" href="/">Public website ↗</Link>
        <div className="portal-user">
          <span aria-hidden="true">{initials}</span>
          <div><strong>{staff.fullName}</strong><small>Administrator</small></div>
        </div>
        <Link className="staff-password-link" href="/account/password">Password</Link>
        <a className="staff-signout" href="/signout?return_to=%2Fstaff">Sign out</a>
      </header>
      <aside className="portal-side">
        <div className="side-title"><small>DRIFTLINE OPERATIONS</small><strong>North Coast</strong></div>
        <nav aria-label="Owner workspace">
          {tabs.map(item => (
            <button key={item.key} type="button" className={tab === item.key ? "active" : ""} aria-current={tab===item.key ? "page" : undefined} onClick={() => setTab(item.key)}>
              <span className="p-icon" aria-hidden="true">{item.icon}</span><span>{item.label}</span>
            </button>
          ))}
        </nav>
      </aside>
      <section className="portal-main" aria-label={tabs.find(t => t.key === tab)?.label}>
        {tab === "Dispatch" && <AdminDispatch onOpenCalendar={() => setTab("Calendar")} onOpenPeople={() => setTab("Staff")} onOpenInquiries={() => setTab("Requests")} />}
        {tab === "Calendar" && <AdminCalendar onOpenPeople={() => setTab("Staff")} onOpenDispatch={() => setTab("Dispatch")} />}
        {tab === "Requests" && <PrivateChefLeads onOpenCalendar={() => setTab("Calendar")} />}
        {tab === "Billing" && <BillingArea />}
        {tab === "Cookbook" && <CookbookManager />}
        {tab === "Market" && <MarketControl />}
        {tab === "Reviews" && <ReviewsManager />}
        {tab === "Staff" && <StaffArea />}
      </section>
    </main>
  );
}

function StaffArea() {
  const [view,setView]=useState<"roster"|"applications">("roster");
  return <>
    <div className="ops-area-switcher" role="group" aria-label="Staff workspace">
      <span>TEAM</span>
      <button type="button" aria-pressed={view==="roster"} onClick={()=>setView("roster")}>Staff roster</button>
      <button type="button" aria-pressed={view==="applications"} onClick={()=>setView("applications")}>Chef applications</button>
    </div>
    {view==="roster"?<StaffManager/>:<ChefApplications onOpenRoster={()=>setView("roster")}/>}
  </>;
}
function BillingArea() {
  const [view,setView]=useState<"payments"|"accounting">("payments");
  return <>
    <div className="ops-area-switcher" role="group" aria-label="Billing workspace">
      <span>FINANCES</span>
      <button type="button" aria-pressed={view==="payments"} onClick={()=>setView("payments")}>Payments</button>
      <button type="button" aria-pressed={view==="accounting"} onClick={()=>setView("accounting")}>Accounting evidence</button>
    </div>
    {view==="payments"?<BillingManager/>:<AccountingLedger/>}
  </>;
}
