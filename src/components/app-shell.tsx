"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ArrowUpRight,
  BrainCircuit,
  CircleHelp,
  LayoutDashboard,
  PlusCircle,
  ReceiptText,
  Settings2,
  Sparkles,
  UtensilsCrossed,
  WalletCards,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { db, persistStorage, seedDemoData } from "@/lib/db";
import QuickAdd, { type QuickAddType } from "@/components/quick-add";

const navigation = [
  { href: "/", label: "Today", icon: LayoutDashboard },
  { href: "/food", label: "Food", icon: UtensilsCrossed },
  { href: "/simulator", label: "Simulator", icon: CircleHelp },
  { href: "/consult", label: "Check", icon: BrainCircuit },
  { href: "/reflect", label: "Reflect", icon: Sparkles },
  { href: "/history", label: "Activity", icon: ReceiptText },
  { href: "/settings", label: "Settings", icon: Settings2 },
];

export default function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [initError, setInitError] = useState("");
  const [quickAdd, setQuickAdd] = useState<QuickAddType | null>(null);

  useEffect(() => {
    async function initialize() {
      try {
        try {
          await persistStorage();
        } catch (error) {
          console.warn("The browser could not grant persistent storage.", error);
        }
        const demoSetting = await db.settings.get("demoMode");
        const recordCounts = await Promise.all([
          db.accounts.count(),
          db.bills.count(),
          db.debts.count(),
          db.goals.count(),
          db.transactions.count(),
          db.incomeSchedule.count(),
          db.cooldowns.count(),
          db.warungs.count(),
          db.menuItems.count(),
        ]);
        if (!demoSetting && recordCounts.every((count) => count === 0)) await seedDemoData();
      } catch (error) {
        setInitError(error instanceof Error ? error.message : "Could not initialize local data.");
      }
    }
    void initialize();
  }, []);

  return (
    <div className="app-frame">
      <aside className="sidebar">
        <Link href="/" className="brand">
          <span className="brand-mark"><WalletCards size={20} /></span>
          <span>spend<span className="brand-light">buddy</span></span>
        </Link>
        <div className="workspace-label">YOUR MONEY, IN FOCUS</div>
        <nav className="side-nav" aria-label="Main navigation">
          {navigation.map(({ href, label, icon: Icon }) => (
            <Link key={href} href={href} className={`nav-link ${pathname === href ? "active" : ""}`}>
              <Icon size={18} strokeWidth={1.8} />
              <span>{label}</span>
              {pathname === href && <span className="nav-indicator" />}
            </Link>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="local-note"><span className="live-dot" />Your data stays on this device</div>
          <div className="sidebar-version">SPEND BUDDY <span>v1.0</span></div>
        </div>
      </aside>

      <div className="app-main">
        <header className="topbar">
          <div className="mobile-brand"><span className="brand-mark"><WalletCards size={18} /></span> spend<span className="brand-light">buddy</span></div>
          <div className="topbar-location"><span className="live-dot" /> LOCAL MODE</div>
          <Link href="/settings" className="avatar-link" aria-label="Open settings">
            <span className="avatar-badge" aria-hidden="true">Z</span>
          </Link>
        </header>
        <main className="page-content">
          {initError && <div className="notice-error" role="alert">Local data could not be initialized: {initError}</div>}
          {children}
        </main>
      </div>

      <nav className="bottom-nav" aria-label="Mobile navigation">
        <Link href="/" className={`bottom-nav-link ${pathname === "/" ? "active" : ""}`}>
          <LayoutDashboard size={19} strokeWidth={1.9} />
          <span>Today</span>
        </Link>
        <Link href="/food" className={`bottom-nav-link ${pathname === "/food" ? "active" : ""}`}>
          <UtensilsCrossed size={19} strokeWidth={1.9} />
          <span>Food</span>
        </Link>
        <button
          type="button"
          className="bottom-nav-link"
          onClick={() => setQuickAdd("transaction")}
          aria-label="Add expense or income"
        >
          <PlusCircle size={21} strokeWidth={2} />
          <span>Add</span>
        </button>
        <Link href="/consult" className={`bottom-nav-link ${pathname === "/consult" || pathname === "/simulator" ? "active" : ""}`}>
          <BrainCircuit size={19} strokeWidth={1.9} />
          <span>Check</span>
        </Link>
        <Link href="/history" className={`bottom-nav-link ${pathname === "/history" || pathname === "/reflect" ? "active" : ""}`}>
          <ReceiptText size={19} strokeWidth={1.9} />
          <span>Activity</span>
        </Link>
      </nav>
      <Link href="/simulator" className="floating-help" aria-label="Open simulator"><ArrowUpRight size={17} /></Link>
      <QuickAdd type={quickAdd} onClose={() => setQuickAdd(null)} />
    </div>
  );
}
