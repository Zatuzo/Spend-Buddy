"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import {
  Banknote,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Sparkles,
  WalletCards,
} from "lucide-react";
import { db } from "@/lib/db";
import type { Bill, Debt } from "@/lib/db";
import { dateOffsetLocal, formatLocalISO, todayLocalISO } from "@/lib/dates";
import { computeFinancialHealth } from "@/lib/finance";
import { formatCount, formatIDR, formatShortDate } from "@/lib/format";
import { useCurrentDate } from "@/lib/use-current-date";
import { Card, EmptyState, IDR, PageHeading, ProgressBar, StatusBadge } from "@/components/ui";

const accountIcons = { bank: WalletCards, ewallet: Smartphone, cash: Banknote };

interface AccountSnapshot {
  id: number;
  balance: number;
  updatedAt: number;
}

type UndoRecord =
  | {
      kind: "bill";
      label: string;
      billId: number;
      transactionId: number;
      accounts: AccountSnapshot[];
    }
  | {
      kind: "debt";
      label: string;
      debtId: number;
      previousRemaining: number;
      previousMonthsLeft: number;
      transactionId: number;
      accounts: AccountSnapshot[];
    };

function nextDebtDueISO(dueDay: number, today: Date): string {
  const currentDay = today.getDate();
  const year = today.getFullYear();
  const month = today.getMonth() + (dueDay < currentDay ? 1 : 0);
  const lastDayOfMonth = new Date(year, month + 1, 0).getDate();
  const clampedDay = Math.min(Math.max(1, dueDay), lastDayOfMonth);
  return formatLocalISO(new Date(year, month, clampedDay));
}

async function debitAccountsWithSnapshot(amount: number): Promise<AccountSnapshot[]> {
  const accounts = await db.accounts.toArray();
  if (accounts.reduce((sum, account) => sum + account.balance, 0) < amount) {
    throw new Error("There is not enough cash across your accounts to make this payment.");
  }
  const snapshots: AccountSnapshot[] = [];
  let remaining = amount;
  const sorted = [...accounts].filter((a) => a.balance > 0).sort((a, b) => b.balance - a.balance);
  for (const account of sorted) {
    if (remaining <= 0 || account.id === undefined) break;
    const debit = Math.min(account.balance, remaining);
    if (debit > 0) {
      snapshots.push({ id: account.id, balance: account.balance, updatedAt: account.updatedAt });
      await db.accounts.update(account.id, { balance: account.balance - debit, updatedAt: Date.now() });
      remaining -= debit;
    }
  }
  return snapshots;
}

type PayNextItem =
  | { kind: "bill"; id: string; dueISO: string; bill: Bill }
  | { kind: "debt"; id: string; dueISO: string; debt: Debt; amount: number };

export default function Dashboard() {
  const accounts = useLiveQuery(() => db.accounts.toArray(), []);
  const bills = useLiveQuery(() => db.bills.toArray(), []);
  const debts = useLiveQuery(() => db.debts.toArray(), []);
  const goals = useLiveQuery(() => db.goals.toArray(), []);
  const transactions = useLiveQuery(() => db.transactions.toArray(), []);
  const income = useLiveQuery(() => db.incomeSchedule.toArray(), []);
  const today = useCurrentDate();
  const [actionError, setActionError] = useState("");
  const [undoRecord, setUndoRecord] = useState<UndoRecord | null>(null);
  const [showFormula, setShowFormula] = useState(false);
  const [showAllPayNext, setShowAllPayNext] = useState(false);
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

  const payNextItems = useMemo<PayNextItem[]>(() => {
    if (!today) return [];
    const billItems: PayNextItem[] = (bills ?? [])
      .filter((bill) => !bill.isPaid)
      .map((bill) => ({
        kind: "bill",
        id: `bill-${bill.id}`,
        dueISO: bill.dueDate,
        bill,
      }));
    const debtItems: PayNextItem[] = (debts ?? [])
      .filter((debt) => debt.totalRemaining > 0 && debt.monthsLeft > 0)
      .map((debt) => ({
        kind: "debt",
        id: `debt-${debt.id}`,
        dueISO: nextDebtDueISO(debt.dueDay, today),
        debt,
        amount: Math.min(debt.monthlyPayment, debt.totalRemaining),
      }));
    return [...billItems, ...debtItems].sort((a, b) => a.dueISO.localeCompare(b.dueISO));
  }, [bills, debts, today]);

  const ready = accounts !== undefined && bills !== undefined && debts !== undefined && goals !== undefined && today !== null;

  const paydayLabel = useMemo(() => {
    if (!today) return "";
    return formatShortDate(dateOffsetLocal(health.daysUntilNextIncome));
  }, [today, health.daysUntilNextIncome]);

  async function payBill(billId: number, title: string, amount: number) {
    setActionError("");
    setUndoRecord(null);
    try {
      const undo = await db.transaction("rw", [db.accounts, db.bills, db.transactions], async (): Promise<UndoRecord> => {
        const bill = await db.bills.get(billId);
        if (!bill || bill.isPaid) {
          throw new Error("This bill has already been paid.");
        }
        const snapshots = await debitAccountsWithSnapshot(amount);
        await db.bills.update(billId, { isPaid: true });
        const txId = await db.transactions.add({
          title: `Paid: ${title}`,
          amount,
          category: "Bills",
          type: "expense",
          date: todayLocalISO(),
        });
        return { kind: "bill", label: `Paid ${title} (${formatIDR(amount)})`, billId, transactionId: txId!, accounts: snapshots };
      });
      setUndoRecord(undo);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Could not record this payment.");
    }
  }

  async function payDebt(debt: Debt) {
    if (debt.id === undefined) return;
    const amount = Math.min(debt.monthlyPayment, debt.totalRemaining);
    setActionError("");
    setUndoRecord(null);
    try {
      const undo = await db.transaction("rw", [db.accounts, db.debts, db.transactions], async (): Promise<UndoRecord> => {
        const current = await db.debts.get(debt.id!);
        if (!current || current.totalRemaining <= 0 || current.monthsLeft <= 0) {
          throw new Error("This debt has already been settled.");
        }
        const snapshots = await debitAccountsWithSnapshot(amount);
        await db.debts.update(debt.id!, {
          totalRemaining: Math.max(0, current.totalRemaining - amount),
          monthsLeft: Math.max(0, current.monthsLeft - 1),
        });
        const txId = await db.transactions.add({
          title: `Debt payment: ${debt.name}`,
          amount,
          category: "Debt",
          type: "expense",
          date: todayLocalISO(),
        });
        return {
          kind: "debt",
          label: `Paid ${debt.name} (${formatIDR(amount)})`,
          debtId: debt.id!,
          previousRemaining: current.totalRemaining,
          previousMonthsLeft: current.monthsLeft,
          transactionId: txId!,
          accounts: snapshots,
        };
      });
      setUndoRecord(undo);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Could not record this payment.");
    }
  }

  async function handleUndo() {
    if (!undoRecord) return;
    setActionError("");
    try {
      await db.transaction("rw", [db.accounts, db.bills, db.debts, db.transactions], async () => {
        for (const snap of undoRecord.accounts) {
          await db.accounts.update(snap.id, { balance: snap.balance, updatedAt: snap.updatedAt });
        }
        await db.transactions.delete(undoRecord.transactionId);
        if (undoRecord.kind === "bill") {
          await db.bills.update(undoRecord.billId, { isPaid: false });
        } else {
          await db.debts.update(undoRecord.debtId, {
            totalRemaining: undoRecord.previousRemaining,
            monthsLeft: undoRecord.previousMonthsLeft,
          });
        }
      });
      setUndoRecord(null);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Could not undo this payment.");
    }
  }

  const visiblePayNext = showAllPayNext ? payNextItems : payNextItems.slice(0, 3);

  return (
    <>
      <PageHeading
        eyebrow="TODAY"
        title="Today"
        description={today ? new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "short" }).format(today) : ""}
      />

      {!ready ? (
        <div className="space-y-3" aria-busy="true" aria-label="Loading Today">
          <div className="h-36 rounded-xl bg-zinc-900/70 border border-zinc-800 animate-pulse" />
          <div className="h-28 rounded-xl bg-zinc-900/70 border border-zinc-800 animate-pulse" />
        </div>
      ) : (
        <div className="space-y-3">
          <section className={`health-banner health-${health.status}`}>
            <div className="health-copy w-full">
              <div className="text-xs font-semibold text-zinc-300">
                Safe to spend per day <span className="text-zinc-400 font-normal">· until {paydayLabel}</span>
              </div>
              <div className="health-title text-3xl sm:text-4xl font-bold tracking-tight mt-1.5">
                <IDR value={health.safeDailyAllowance} />
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <StatusBadge status={health.status} />
                <span className="text-sm text-zinc-200">{statusReason}</span>
              </div>
              <button
                type="button"
                onClick={() => setShowFormula((v) => !v)}
                aria-expanded={showFormula}
                className="mt-2.5 min-h-[44px] inline-flex items-center gap-1.5 text-sm font-medium text-zinc-200 hover:text-white underline underline-offset-4"
              >
                How is this worked out? {showFormula ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
              </button>
              {showFormula && (
                <div className="mt-2 rounded-lg border border-white/10 bg-black/30 p-3 text-sm text-zinc-200 space-y-1.5">
                  <div className="flex justify-between gap-3"><span>Cash</span><strong className="idr-amount">{formatIDR(health.totalCash)}</strong></div>
                  <div className="flex justify-between gap-3"><span>Minus unpaid bills</span><strong className="idr-amount">−{formatIDR(health.unpaidBillsTotal)}</strong></div>
                  <div className="flex justify-between gap-3"><span>Minus monthly debt</span><strong className="idr-amount">−{formatIDR(health.monthlyDebtTotal)}</strong></div>
                  <div className="flex justify-between gap-3 pt-1.5 border-t border-white/10"><span>Equals free cash</span><strong className="idr-amount">{formatIDR(health.freeCash)}</strong></div>
                  <div className="flex justify-between gap-3 text-zinc-300"><span>Days until payday ({paydayLabel})</span><strong>{formatCount(health.daysUntilNextIncome, "day")}</strong></div>
                </div>
              )}
            </div>
            <div className="health-orbit orbit-one" />
            <div className="health-orbit orbit-two" />
          </section>

          {undoRecord && (
            <div className="notice-success flex items-center justify-between gap-3" role="status" aria-live="polite">
              <span className="text-sm">{undoRecord.label}</span>
              <button
                type="button"
                onClick={() => void handleUndo()}
                className="min-h-[44px] inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 text-xs font-bold text-emerald-200 shrink-0"
              >
                <RotateCcw size={14} /> Undo
              </button>
            </div>
          )}

          {actionError && <p className="notice-error" role="alert">{actionError}</p>}

          <Card className="p-4">
            <div className="flex items-center justify-between gap-2 mb-2">
              <h2 className="text-base font-semibold text-white">Pay next</h2>
              <span className="count-pill">{payNextItems.length}</span>
            </div>

            {payNextItems.length === 0 ? (
              <EmptyState title="All caught up" body="No unpaid bills or installments due." />
            ) : (
              <>
                <div className="priority-list">
                  {visiblePayNext.map((item) => {
                    if (item.kind === "bill") {
                      const { bill } = item;
                      return (
                        <div className="priority-row" key={item.id}>
                          <div className={`priority-icon ${bill.priority === "urgent" ? "priority-icon-urgent" : ""}`}>
                            <CalendarDays size={16} />
                          </div>
                          <div className="priority-info">
                            <strong>{bill.name}</strong>
                            <span>
                              Due {formatShortDate(item.dueISO)}
                              {bill.priority === "urgent" && <em>Urgent</em>}
                            </span>
                          </div>
                          <div className="priority-amount"><IDR value={bill.amount} /></div>
                          <button
                            type="button"
                            className="mark-button"
                            onClick={() => bill.id !== undefined && void payBill(bill.id, bill.name, bill.amount)}
                            aria-label={`Pay ${bill.name}`}
                          >
                            <Check size={15} /> <span>Pay</span>
                          </button>
                        </div>
                      );
                    }
                    const { debt, amount } = item;
                    return (
                      <div className="priority-row" key={item.id}>
                        <div className="priority-icon priority-icon-debt"><ShieldCheck size={16} /></div>
                        <div className="priority-info">
                          <strong>{debt.name}</strong>
                          <span>Due {formatShortDate(item.dueISO)} · Installment</span>
                        </div>
                        <div className="priority-amount"><IDR value={amount} /></div>
                        <button
                          type="button"
                          className="mark-button"
                          onClick={() => void payDebt(debt)}
                          aria-label={`Pay ${debt.name}`}
                        >
                          <Check size={15} /> <span>Pay</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
                {payNextItems.length > 3 && (
                  <button
                    type="button"
                    onClick={() => setShowAllPayNext((v) => !v)}
                    className="mt-2 min-h-[44px] w-full rounded-lg border border-zinc-800 bg-zinc-950/60 text-sm font-medium text-[#9cdeb8] hover:bg-zinc-900"
                  >
                    {showAllPayNext ? "Show fewer" : `See all (${payNextItems.length})`}
                  </button>
                )}
              </>
            )}
          </Card>

          <Link
            href="/consult"
            className="button button-secondary w-full min-h-[46px] text-sm font-semibold"
          >
            <Sparkles size={16} /> Check a purchase
          </Link>

          <Card className="p-4">
            <button
              type="button"
              onClick={() => setShowAccounts((v) => !v)}
              aria-expanded={showAccounts}
              className="flex w-full min-h-[44px] items-center justify-between text-left"
            >
              <div>
                <div className="text-xs font-semibold text-zinc-400">Cash &amp; accounts</div>
                <div className="text-base font-semibold text-white mt-0.5">
                  <IDR value={health.totalCash} /> · <span className="text-zinc-400 font-normal text-sm">{formatCount(accounts?.length ?? 0, "account")}</span>
                </div>
              </div>
              {showAccounts ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
            </button>
            {showAccounts && (
              <div className="mt-3 pt-3 border-t border-zinc-800 space-y-2.5">
                {(accounts ?? []).map((account) => {
                  const Icon = accountIcons[account.type];
                  return (
                    <div key={account.id} className="flex items-center justify-between text-sm">
                      <span className="inline-flex items-center gap-2 text-zinc-200">
                        <Icon size={15} className="text-emerald-400" />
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
              aria-expanded={showGoals}
              className="flex w-full min-h-[44px] items-center justify-between text-left"
            >
              <div>
                <div className="text-xs font-semibold text-zinc-400">Goals</div>
                <div className="text-base font-semibold text-white mt-0.5">{formatCount(goals?.length ?? 0, "active goal")}</div>
              </div>
              {showGoals ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
            </button>
            {showGoals && (
              <div className="mt-3 pt-3 border-t border-zinc-800 space-y-3">
                {(goals ?? []).length === 0 ? (
                  <p className="text-sm text-zinc-400">No savings goals added yet.</p>
                ) : (
                  (goals ?? []).map((goal) => {
                    const progress = goal.targetAmount > 0 ? Math.round((goal.savedAmount / goal.targetAmount) * 100) : 0;
                    return (
                      <div key={goal.id} className="space-y-1.5">
                        <div className="flex justify-between text-sm">
                          <strong className="text-zinc-200">{goal.name}</strong>
                          <span className="text-emerald-300 font-semibold">{progress}%</span>
                        </div>
                        <ProgressBar value={progress} />
                        <div className="flex justify-between text-xs text-zinc-400">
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
      )}
    </>
  );
}
