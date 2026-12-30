"use client";

import { useMemo, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { ArrowDownLeft, ArrowUpRight, Banknote, CalendarDays, Check, ChevronRight, CircleAlert, Plus, ShieldCheck, WalletCards } from "lucide-react";
import { db } from "@/lib/db";
import type { Debt } from "@/lib/db";
import { todayLocalISO } from "@/lib/dates";
import { computeFinancialHealth } from "@/lib/finance";
import { formatIDR, formatShortDate } from "@/lib/format";
import { useCurrentDate } from "@/lib/use-current-date";
import { Card, EmptyState, PageHeading, ProgressBar, StatusBadge } from "@/components/ui";
import QuickAdd, { type QuickAddType } from "@/components/quick-add";

const accountIcons = { bank: WalletCards, ewallet: CircleAlert, cash: Banknote };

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
  const health = useMemo(
    () => computeFinancialHealth(accounts ?? [], bills ?? [], debts ?? [], transactions ?? [], income ?? [], today ?? new Date(2000, 0, 1)),
    [accounts, bills, debts, transactions, income, today],
  );
  const statusCaption = health.status === "green" ? "Looking steady" : health.status === "yellow" ? "A little caution goes a long way" : "Let’s protect your essentials";
  const unsettledBills = (bills ?? []).filter((bill) => !bill.isPaid).sort((a, b) => {
    if (a.priority !== b.priority) return a.priority === "urgent" ? -1 : 1;
    return a.dueDate.localeCompare(b.dueDate);
  });
  const activeDebts = (debts ?? []).filter((debt) => debt.totalRemaining > 0 && debt.monthsLeft > 0);
  const ready = accounts !== undefined && bills !== undefined && debts !== undefined && goals !== undefined && today !== null;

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
        eyebrow="YOUR MONEY, TODAY"
        title="Good to see you."
        description={today ? new Intl.DateTimeFormat("en", { weekday: "long", month: "long", day: "numeric" }).format(today) : "Your daily money snapshot"}
        action={<button className="button button-secondary add-entry-button" onClick={() => setQuickAdd("transaction")}><Plus size={16} /> Add transaction</button>}
      />
      {!ready ? <div className="loading-card">Getting your money picture ready…</div> : (
        <>
          <section className={`health-banner health-${health.status}`}>
            <div className="health-copy">
              <div className="health-label"><span className="health-indicator" /> FINANCIAL HEALTH <span className="health-period">· THIS MONTH</span></div>
              <div className="health-title">{statusCaption}</div>
              <p>{health.status === "green" ? "You’re in a good spot. Keep spending with intention." : health.status === "yellow" ? "Cover the essentials first, then check in before larger spends." : "Your upcoming commitments are higher than your available buffer."}</p>
              <StatusBadge status={health.status} />
            </div>
            <div className="health-metrics">
              <div><span>FREE CASH</span><strong>{formatIDR(health.freeCash)}</strong><small>after bills & debt</small></div>
              <div className="health-metric-divider" />
              <div><span>SAFE DAILY SPEND</span><strong>{formatIDR(health.safeDailyAllowance)}</strong><small>for {health.daysUntilNextIncome} days</small></div>
            </div>
            <div className="health-orbit orbit-one" /><div className="health-orbit orbit-two" />
          </section>

          <div className="summary-grid">
            <Card className="summary-card">
              <div className="card-topline"><span className="summary-icon icon-mint"><WalletCards size={17} /></span><span className="card-label">TOTAL CASH</span><span className="trend-mark"><ArrowUpRight size={14} /></span></div>
              <div className="summary-value">{formatIDR(health.totalCash)}</div>
              <div className="summary-foot">{accounts?.length ?? 0} active accounts</div>
              <div className="account-chips">{accounts?.map((account) => {
                const Icon = accountIcons[account.type];
                return <span key={account.id} className="account-chip"><Icon size={12} /> {account.name}</span>;
              })}</div>
            </Card>
            <Card className="summary-card">
              <div className="card-topline"><span className="summary-icon icon-amber"><CalendarDays size={17} /></span><span className="card-label">UPCOMING BILLS</span><span className={`tiny-status ${(health.urgentBillsTotal > 0) ? "tiny-urgent" : ""}`}>{health.urgentBillsTotal > 0 ? "DUE SOON" : "THIS MONTH"}</span></div>
              <div className="summary-value">{formatIDR(health.unpaidBillsTotal)}</div>
              <div className="summary-foot">{unsettledBills.length} bills unpaid <span className="foot-separator">·</span> {formatIDR(health.urgentBillsTotal)} urgent</div>
              <div className="mini-bars"><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /></div>
            </Card>
            <Card className="summary-card">
              <div className="card-topline"><span className="summary-icon icon-rose"><ArrowDownLeft size={17} /></span><span className="card-label">MONTHLY DEBT LOAD</span><span className="card-label-muted">FIXED</span></div>
              <div className="summary-value">{formatIDR(health.monthlyDebtTotal)}</div>
              <div className="summary-foot">{activeDebts.length} active {activeDebts.length === 1 ? "installment" : "installments"}</div>
              <div className="debt-meter"><span style={{ width: `${Math.min(100, health.totalCash ? health.monthlyDebtTotal / health.totalCash * 100 : 0)}%` }} /></div>
            </Card>
          </div>

          <div className="dashboard-columns">
            <Card className="priority-card">
              <div className="section-heading">
                <div><div className="eyebrow">STAY AHEAD</div><h2>What should I pay first?</h2><p>Handle the important things, one at a time.</p></div>
                <span className="count-pill">{unsettledBills.length + activeDebts.length}</span>
              </div>
              {actionError && <p className="form-error inline-error" role="alert">{actionError}</p>}
              {unsettledBills.length === 0 && (debts?.length ?? 0) === 0 ? <EmptyState title="All caught up" body="No outstanding bills or debt payments right now." /> : (
                <div className="priority-list">
                  {unsettledBills.slice(0, 4).map((bill) => (
                    <div className="priority-row" key={`bill-${bill.id}`}>
                      <div className={`priority-icon ${bill.priority === "urgent" ? "priority-icon-urgent" : ""}`}><CalendarDays size={16} /></div>
                      <div className="priority-info"><strong>{bill.name}</strong><span>{bill.category} <i>·</i> Due {formatShortDate(bill.dueDate)}{bill.priority === "urgent" && <em>Urgent</em>}</span></div>
                      <div className="priority-amount">{formatIDR(bill.amount)}</div>
                      <button className="mark-button" onClick={() => bill.id !== undefined && void payBill(bill.id, bill.name, bill.amount)} aria-label={`Mark ${bill.name} as paid`}><Check size={15} /> <span>Pay</span></button>
                    </div>
                  ))}
                  {activeDebts.slice(0, Math.max(0, 4 - unsettledBills.length)).map((debt) => (
                    <div className="priority-row" key={`debt-${debt.id}`}>
                      <div className="priority-icon priority-icon-debt"><ShieldCheck size={16} /></div>
                      <div className="priority-info"><strong>{debt.name}</strong><span>Monthly installment <i>·</i> Day {debt.dueDay}</span></div>
                      <div className="priority-amount">{formatIDR(debt.monthlyPayment)}</div>
                      <button className="mark-button" onClick={() => void payDebt(debt)} aria-label={`Pay ${debt.name}`}><Check size={15} /> <span>Pay</span></button>
                    </div>
                  ))}
                </div>
              )}
            </Card>
            <Card className="goals-card">
              <div className="section-heading goal-heading"><div><div className="eyebrow">LITTLE BY LITTLE</div><h2>Your goals</h2></div><span className="goal-spark">✳</span></div>
              {(goals ?? []).length === 0 ? <EmptyState title="Make a little plan" body="Add a savings goal when you’re ready." /> : (goals ?? []).map((goal) => {
                const progress = goal.targetAmount > 0 ? Math.round(goal.savedAmount / goal.targetAmount * 100) : 0;
                return <div className="goal-item" key={goal.id}>
                  <div className="goal-name-line"><div><span className="goal-icon">◉</span><strong>{goal.name}</strong></div><span className="goal-percent">{progress}%</span></div>
                  <ProgressBar value={progress} />
                  <div className="goal-detail"><span>{formatIDR(goal.savedAmount)} saved</span><span>of {formatIDR(goal.targetAmount)}</span></div>
                  <div className="goal-monthly"><ArrowDownLeft size={13} /> {formatIDR(goal.monthlyContribution)} monthly target</div>
                </div>;
              })}
              <button className="text-link" onClick={() => setQuickAdd("transaction")}>Small steps add up <ChevronRight size={15} /></button>
            </Card>
          </div>

          <section className="quick-actions">
            <div className="quick-actions-title"><span className="eyebrow">MAKE IT YOURS</span><span>Quick add</span></div>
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
