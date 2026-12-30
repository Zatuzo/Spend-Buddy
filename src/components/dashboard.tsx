"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import {
  ArrowDownLeft,
  Banknote,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronUp,
  Plus,
  ShieldCheck,
  Smartphone,
  Sparkles,
  WalletCards,
} from "lucide-react";
import { db } from "@/lib/db";
import type { Debt } from "@/lib/db";
import { dateOffsetLocal, todayLocalISO } from "@/lib/dates";
import { computeFinancialHealth } from "@/lib/finance";
import { formatCount, formatIDR, formatShortDate } from "@/lib/format";
import { useCurrentDate } from "@/lib/use-current-date";
import { Button, Card, EmptyState, IDR, PageHeading, ProgressBar, StatusBadge } from "@/components/ui";
import QuickAdd, { type QuickAddType } from "@/components/quick-add";

const accountIcons = { bank: WalletCards, ewallet: Smartphone, cash: Banknote };

async function debitAccounts(amount: number): Promise<void> {
  const accounts = await db.accounts.toArray();
  if (accounts.reduce((sum, account) => sum + account.balance, 0) < amount) {
    throw new Error("There is not enough cash across your accounts to make this payment.");
  }
  let remaining = amount;
  const sorted = [...accounts].filter((a) => a.balance > 0).sort((a, b) => b.balance - a.balance);
  for (const account of sorted) {
    if (remaining <= 0 || account.id === undefined) break;
    const debit = Math.min(account.balance, remaining);
    if (debit > 0) {
      await db.accounts.update(account.id, { balance: account.balance - debit, updatedAt: Date.now() });
      remaining -= debit;
    }
  }
}

export default function Dashboard() {
  const accounts = useLiveQuery(() => db.accounts.toArray(), []);
  const bills = useLiveQuery(() => db.bills.toArray(), []);
  const debts = useLiveQuery(() => db.debts.toArray(), []);
  const goals = useLiveQuery(() => db.goals.toArray(), []);
  const transactions = useLiveQuery(() => db.transactions.toArray(), []);
  const income = useLiveQuery(() => db.incomeSchedule.toArray(), []);
  const today = useCurrentDate();
  const [quickAdd, setQuickAdd] = useState<QuickAddType | null>(null);
  const [actionError, setActionError] = useState("");
  const [showFormula, setShowFormula] = useState(false);
  const [showAccounts, setShowAccounts] = useState(false);
  const [showGoals, setShowGoals] = useState(false);

  const health = useMemo(
    () => computeFinancialHealth(accounts ?? [], bills ?? [], debts ?? [], transactions ?? [], income ?? [], today ?? new Date(2000, 0, 1)),
    [accounts, bills, debts, transactions, income, today],
  );

  const statusReason =
    health.status === "green"
      ? "Bills and monthly debt are covered with a healthy daily buffer."
      : health.status === "yellow"
        ? "Cover upcoming essentials first, then check before larger spends."
        : "Upcoming commitments are tight against your available cash.";

  const unsettledBills = (bills ?? []).filter((bill) => !bill.isPaid).sort((a, b) => {
    if (a.priority !== b.priority) return a.priority === "urgent" ? -1 : 1;
    return a.dueDate.localeCompare(b.dueDate);
  });
  const activeDebts = (debts ?? []).filter((debt) => debt.totalRemaining > 0 && debt.monthsLeft > 0);
  const ready = accounts !== undefined && bills !== undefined && debts !== undefined && goals !== undefined && today !== null;

  const paydayLabel = useMemo(() => {
    if (!today) return "";
    return formatShortDate(dateOffsetLocal(health.daysUntilNextIncome));
  }, [today, health.daysUntilNextIncome]);

  const nextBill = unsettledBills[0] ?? null;

  async function payBill(billId: number, title: string, amount: number) {
    setActionError("");
    try {
      await db.transaction("rw", [db.accounts, db.bills, db.transactions], async () => {
        const bill = await db.bills.get(billId);
        if (!bill || bill.isPaid) {
          throw new Error("This bill has already been paid.");
        }
        await debitAccounts(amount);
        await db.bills.update(billId, { isPaid: true });
        await db.transactions.add({ title: `Paid: ${title}`, amount, category: "Bills", type: "expense", date: todayLocalISO() });
      });
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Could not record this payment.");
    }
  }

  async function payDebt(debt: Debt) {
    if (debt.id === undefined) return;
    const amount = Math.min(debt.monthlyPayment, debt.totalRemaining);
    setActionError("");
    try {
      await db.transaction("rw", [db.accounts, db.debts, db.transactions], async () => {
        await debitAccounts(amount);
        await db.debts.update(debt.id!, {
          totalRemaining: Math.max(0, debt.totalRemaining - amount),
          monthsLeft: Math.max(0, debt.monthsLeft - 1),
        });
        await db.transactions.add({ title: `Debt payment: ${debt.name}`, amount, category: "Debt", type: "expense", date: todayLocalISO() });
      });
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Could not record this payment.");
    }
  }

  return (
    <>
      <PageHeading
        eyebrow="TODAY"
        title="Calm Today"
        description={today ? new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "short" }).format(today) : "Your daily money snapshot"}
        action={
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" onClick={() => setQuickAdd("transaction")}>
              <Plus size={15} /> Add expense
            </Button>
            <Link href="/consult" className="button button-secondary">
              <Sparkles size={15} /> Check a purchase
            </Link>
          </div>
        }
      />

      {!ready ? <div className="loading-card">Getting your money picture ready…</div> : (
        <>
          <section className={`health-banner health-${health.status}`}>
            <div className="health-copy">
              <div className="health-label">
                <span className="health-indicator" /> SAFE TO SPEND PER DAY <span className="health-period">· until {paydayLabel}</span>
              </div>
              <div className="health-title text-3xl sm:text-4xl font-bold tracking-tight mt-2">
                <IDR value={health.safeDailyAllowance} />
              </div>
              <p>{statusReason}</p>
              <div className="flex flex-wrap items-center gap-3">
                <StatusBadge status={health.status} />
                <button
                  type="button"
                  onClick={() => setShowFormula((v) => !v)}
                  className="text-xs font-medium text-zinc-300 hover:text-white inline-flex items-center gap-1 underline underline-offset-4"
                >
                  How is this worked out? {showFormula ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                </button>
              </div>
              {showFormula && (
                <div className="mt-3 rounded-lg border border-white/10 bg-black/25 p-3 text-xs text-zinc-200 space-y-1">
                  <div>Total cash ({formatIDR(health.totalCash)}) − Unpaid bills ({formatIDR(health.unpaidBillsTotal)}) − Monthly debt ({formatIDR(health.monthlyDebtTotal)}) = <strong>{formatIDR(health.freeCash)} free cash</strong></div>
                  <div>{formatIDR(health.freeCash)} ÷ {formatCount(health.daysUntilNextIncome, "day")} until payday ({paydayLabel}) = <strong>{formatIDR(health.safeDailyAllowance)}/day</strong></div>
                </div>
              )}
            </div>

            <div className="health-metrics">
              <div>
                <span>FREE CASH</span>
                <strong><IDR value={health.freeCash} /></strong>
                <small>after bills &amp; debt</small>
              </div>
              <div className="health-metric-divider" />
              <div>
                <span>NEXT PAYDAY</span>
                <strong>{paydayLabel}</strong>
                <small>{formatCount(health.daysUntilNextIncome, "day")} left</small>
              </div>
            </div>
            <div className="health-orbit orbit-one" /><div className="health-orbit orbit-two" />
          </section>

          <Card className="p-4 mb-4">
            <div className="eyebrow mb-3">TIMELINE</div>
            <div className="grid gap-3 sm:grid-cols-3 items-center">
              <div className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-3">
                <div className="text-[11px] font-semibold text-emerald-400">TODAY</div>
                <div className="text-sm font-semibold text-white mt-0.5">{formatShortDate(todayLocalISO())}</div>
                <div className="text-xs text-zinc-400">Daily budget: {formatIDR(health.safeDailyAllowance)}</div>
              </div>
              <div className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-3">
                <div className="text-[11px] font-semibold text-amber-400">NEXT BILL</div>
                <div className="text-sm font-semibold text-white mt-0.5">
                  {nextBill ? `${nextBill.name} · ${formatShortDate(nextBill.dueDate)}` : "No unpaid bills"}
                </div>
                <div className="text-xs text-zinc-400">{nextBill ? formatIDR(nextBill.amount) : "All clear"}</div>
              </div>
              <div className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-3">
                <div className="text-[11px] font-semibold text-blue-300">PAYDAY</div>
                <div className="text-sm font-semibold text-white mt-0.5">{paydayLabel}</div>
                <div className="text-xs text-zinc-400">In {formatCount(health.daysUntilNextIncome, "day")}</div>
              </div>
            </div>
          </Card>

          <div className="dashboard-columns">
            <Card className="priority-card">
              <div className="section-heading">
                <div><div className="eyebrow">PAY NEXT</div><h2>Upcoming bills &amp; debt</h2><p>Handle commitments in due-date order.</p></div>
                <span className="count-pill">{unsettledBills.length + activeDebts.length}</span>
              </div>
              {actionError && <p className="form-error inline-error" role="alert">{actionError}</p>}
              {unsettledBills.length === 0 && activeDebts.length === 0 ? <EmptyState title="All caught up" body="No outstanding bills or debt payments right now." /> : (
                <div className="priority-list">
                  {unsettledBills.slice(0, 4).map((bill) => (
                    <div className="priority-row" key={`bill-${bill.id}`}>
                      <div className={`priority-icon ${bill.priority === "urgent" ? "priority-icon-urgent" : ""}`}><CalendarDays size={16} /></div>
                      <div className="priority-info"><strong>{bill.name}</strong><span>{bill.category} <i>·</i> Due {formatShortDate(bill.dueDate)}{bill.priority === "urgent" && <em>Urgent</em>}</span></div>
                      <div className="priority-amount"><IDR value={bill.amount} /></div>
                      <button className="mark-button" onClick={() => bill.id !== undefined && void payBill(bill.id, bill.name, bill.amount)} aria-label={`Mark ${bill.name} as paid`}><Check size={15} /> <span>Pay</span></button>
                    </div>
                  ))}
                  {activeDebts.slice(0, Math.max(0, 4 - unsettledBills.length)).map((debt) => (
                    <div className="priority-row" key={`debt-${debt.id}`}>
                      <div className="priority-icon priority-icon-debt"><ShieldCheck size={16} /></div>
                      <div className="priority-info"><strong>{debt.name}</strong><span>Monthly installment <i>·</i> Day {debt.dueDay}</span></div>
                      <div className="priority-amount"><IDR value={debt.monthlyPayment} /></div>
                      <button className="mark-button" onClick={() => void payDebt(debt)} aria-label={`Pay ${debt.name}`}><Check size={15} /> <span>Pay</span></button>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <div className="space-y-3">
              <Card className="p-4">
                <button
                  type="button"
                  onClick={() => setShowAccounts((v) => !v)}
                  className="flex w-full items-center justify-between text-left"
                >
                  <div>
                    <div className="eyebrow">CASH &amp; ACCOUNTS</div>
                    <div className="text-lg font-semibold text-white mt-1"><IDR value={health.totalCash} /></div>
                    <div className="text-xs text-zinc-400">{formatCount(accounts?.length ?? 0, "account")}</div>
                  </div>
                  {showAccounts ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                </button>
                {showAccounts && (
                  <div className="mt-3 pt-3 border-t border-zinc-800 space-y-2">
                    {(accounts ?? []).map((account) => {
                      const Icon = accountIcons[account.type];
                      return (
                        <div key={account.id} className="flex items-center justify-between text-xs">
                          <span className="inline-flex items-center gap-2 text-zinc-200">
                            <Icon size={14} className="text-emerald-400" />
                            {account.name}
                          </span>
                          <span className="font-semibold text-white"><IDR value={account.balance} /></span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </Card>

              <Card className="p-4">
                <button
                  type="button"
                  onClick={() => setShowGoals((v) => !v)}
                  className="flex w-full items-center justify-between text-left"
                >
                  <div>
                    <div className="eyebrow">GOALS</div>
                    <div className="text-sm font-semibold text-white mt-1">{formatCount(goals?.length ?? 0, "active goal")}</div>
                  </div>
                  {showGoals ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                </button>
                {showGoals && (
                  <div className="mt-3 pt-3 border-t border-zinc-800 space-y-3">
                    {(goals ?? []).length === 0 ? (
                      <p className="text-xs text-zinc-400">No savings goals added yet.</p>
                    ) : (
                      (goals ?? []).map((goal) => {
                        const progress = goal.targetAmount > 0 ? Math.round((goal.savedAmount / goal.targetAmount) * 100) : 0;
                        return (
                          <div key={goal.id} className="space-y-1">
                            <div className="flex justify-between text-xs">
                              <strong className="text-zinc-200">{goal.name}</strong>
                              <span className="text-emerald-300 font-semibold">{progress}%</span>
                            </div>
                            <ProgressBar value={progress} />
                            <div className="flex justify-between text-[11px] text-zinc-400">
                              <span>{formatIDR(goal.savedAmount)} saved</span>
                              <span>of {formatIDR(goal.targetAmount)}</span>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                )}
              </Card>
            </div>
          </div>

          <section className="quick-actions">
            <div className="quick-actions-title"><span className="eyebrow">QUICK ADD</span><span>Record or update</span></div>
            {(["account", "bill", "debt", "transaction"] as QuickAddType[]).map((type) => (
              <button className="quick-action" key={type} onClick={() => setQuickAdd(type)}><span><Plus size={15} /></span>{type === "account" ? "Account" : type === "bill" ? "Bill" : type === "debt" ? "Debt" : "Transaction"}</button>
            ))}
          </section>
        </>
      )}
      <QuickAdd type={quickAdd} onClose={() => setQuickAdd(null)} />
    </>
  );
}
