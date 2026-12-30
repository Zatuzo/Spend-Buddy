"use client";

import { useMemo, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { ArrowDownRight, ArrowRight, CircleCheck, CircleDollarSign, Gauge, TriangleAlert } from "lucide-react";
import { db } from "@/lib/db";
import { computeFinancialHealth, simulateInstallmentDebt, simulatePurchaseAffordability } from "@/lib/finance";
import { formatIDR } from "@/lib/format";
import { useCurrentDate } from "@/lib/use-current-date";
import { Card, IDR, MoneyTextInput, RouteSwitch, StatusBadge } from "@/components/ui";

export default function Simulator() {
  const accounts = useLiveQuery(() => db.accounts.toArray(), []);
  const bills = useLiveQuery(() => db.bills.toArray(), []);
  const debts = useLiveQuery(() => db.debts.toArray(), []);
  const goals = useLiveQuery(() => db.goals.toArray(), []);
  const transactions = useLiveQuery(() => db.transactions.toArray(), []);
  const income = useLiveQuery(() => db.incomeSchedule.toArray(), []);
  const today = useCurrentDate();
  const [tab, setTab] = useState<"purchase" | "installment">("purchase");
  const [amount, setAmount] = useState("250000");
  const [itemName, setItemName] = useState("");
  const [totalAmount, setTotalAmount] = useState("2400000");
  const [months, setMonths] = useState(6);
  const [interest, setInterest] = useState("0");

  const health = useMemo(
    () => computeFinancialHealth(accounts ?? [], bills ?? [], debts ?? [], transactions ?? [], income ?? [], today ?? new Date(2000, 0, 1)),
    [accounts, bills, debts, transactions, income, today],
  );
  const purchase = useMemo(
    () => simulatePurchaseAffordability(Number(amount) || 0, health, goals ?? []),
    [amount, health, goals],
  );
  const projection = useMemo(
    () => simulateInstallmentDebt(Number(totalAmount) || 0, months, Number(interest) || 0, health.monthlyDebtTotal, health.freeCash),
    [totalAmount, months, interest, health.monthlyDebtTotal, health.freeCash],
  );
  const loading = accounts === undefined || bills === undefined || debts === undefined || goals === undefined || today === null;

  return (
    <>
      <RouteSwitch
        ariaLabel="Check section"
        activeHref="/simulator"
        items={[
          { href: "/simulator", label: "Quick math" },
          { href: "/consult", label: "Ask Buddy" },
        ]}
      />
      <h1 className="text-2xl font-bold tracking-tight text-white mb-3">Quick math</h1>

      {loading ? (
        <div className="space-y-3" aria-busy="true">
          <div className="h-44 rounded-xl bg-zinc-900/70 border border-zinc-800 animate-pulse" />
          <div className="h-44 rounded-xl bg-zinc-900/70 border border-zinc-800 animate-pulse" />
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-1 rounded-xl border border-zinc-800 bg-[#111419] p-1" role="tablist" aria-label="Simulator mode">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "purchase"}
              className={`min-h-[44px] rounded-lg px-3 text-sm font-semibold flex items-center justify-center gap-2 ${
                tab === "purchase" ? "bg-[#252a31] text-white" : "text-zinc-400"
              }`}
              onClick={() => setTab("purchase")}
            >
              <CircleDollarSign size={16} /> One-time
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "installment"}
              className={`min-h-[44px] rounded-lg px-3 text-sm font-semibold flex items-center justify-center gap-2 ${
                tab === "installment" ? "bg-[#252a31] text-white" : "text-zinc-400"
              }`}
              onClick={() => setTab("installment")}
            >
              <Gauge size={16} /> Installment
            </button>
          </div>

          {tab === "purchase" ? (
            <div className="space-y-4">
              <Card className="p-4 space-y-3.5">
                <label className="block space-y-1.5 text-sm font-medium text-zinc-200">
                  <span>What are you thinking of buying?</span>
                  <input
                    value={itemName}
                    onChange={(event) => setItemName(event.target.value)}
                    placeholder="e.g. New headphones"
                    className="w-full min-h-[44px] rounded-lg border border-zinc-700 bg-zinc-950 px-3 text-base text-white"
                  />
                </label>

                <label className="block space-y-1.5 text-sm font-medium text-zinc-200">
                  <span>How much?</span>
                  <div className="money-input min-h-[46px]">
                    <span>Rp</span>
                    <MoneyTextInput value={amount} onValueChange={setAmount} placeholder="250.000" />
                  </div>
                </label>

                <div className="flex flex-wrap gap-2">
                  {[50_000, 150_000, 500_000].map((value) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setAmount(String(value))}
                      className="min-h-[44px] rounded-lg border border-zinc-700 bg-zinc-950 px-3 text-xs font-semibold text-zinc-200 hover:border-zinc-500"
                    >
                      {formatIDR(value)}
                    </button>
                  ))}
                </div>
              </Card>

              <Card className="p-4 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-base font-semibold text-white">
                    {itemName ? `If you buy ${itemName}` : "Impact"}
                  </h2>
                  <StatusBadge status={purchase.newStatus} />
                </div>

                <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                  <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-3 min-w-0">
                    <div className="text-xs text-zinc-400">Before</div>
                    <div className="text-base font-bold text-white mt-1 idr-amount">
                      <IDR value={health.freeCash} />
                    </div>
                    <div className="text-xs text-zinc-400 mt-1">{formatIDR(health.safeDailyAllowance)}/day</div>
                  </div>

                  <div className="grid place-items-center text-zinc-400">
                    <ArrowRight size={16} />
                  </div>

                  <div className={`rounded-xl border p-3 min-w-0 after-${purchase.newStatus}`}>
                    <div className="text-xs text-zinc-300">After</div>
                    <div className="text-base font-bold text-white mt-1 idr-amount">
                      <IDR value={purchase.newFreeCash} />
                    </div>
                    <div className="text-xs text-zinc-300 mt-1">{formatIDR(purchase.newSafeDailyAllowance)}/day</div>
                  </div>
                </div>

                <div className={`sim-callout callout-${purchase.newStatus} !mt-0`}>
                  {purchase.newStatus === "green" ? <CircleCheck size={18} className="shrink-0" /> : <TriangleAlert size={18} className="shrink-0" />}
                  <div>
                    <strong className="text-sm">
                      {purchase.newStatus === "green"
                        ? "Manageable"
                        : purchase.newStatus === "yellow"
                          ? "Tighter budget"
                          : "Under pressure"}
                    </strong>
                    <span className="text-xs">
                      {purchase.newStatus === "green"
                        ? "You’d still have a comfortable daily buffer."
                        : "Consider waiting until your next income arrives."}
                    </span>
                  </div>
                </div>

                <div className="pt-2 border-t border-zinc-800 space-y-2">
                  <div className="flex items-center justify-between text-xs font-semibold text-zinc-300">
                    <span className="inline-flex items-center gap-1.5"><ArrowDownRight size={14} /> Goal delay</span>
                    <span className="text-zinc-400 font-normal">At current saving pace</span>
                  </div>
                  {(goals ?? []).length ? (
                    (goals ?? []).map((goal, index) => (
                      <div className="flex items-center justify-between text-sm py-1 border-t border-zinc-800/70" key={goal.id}>
                        <span className="text-zinc-200">{goal.name}</span>
                        <strong className="text-amber-300">{purchase.opportunityCostDays[index]?.days ?? 0} days later</strong>
                      </div>
                    ))
                  ) : (
                    <p className="text-xs text-zinc-400">Add a goal to see potential delays.</p>
                  )}
                </div>
              </Card>
            </div>
          ) : (
            <div className="space-y-4">
              <Card className="p-4 space-y-3.5">
                <label className="block space-y-1.5 text-sm font-medium text-zinc-200">
                  <span>Total price</span>
                  <div className="money-input min-h-[46px]">
                    <span>Rp</span>
                    <MoneyTextInput value={totalAmount} onValueChange={setTotalAmount} placeholder="2.400.000" />
                  </div>
                </label>

                <div className="space-y-1.5">
                  <span className="block text-sm font-medium text-zinc-200">Tenor</span>
                  <div className="grid grid-cols-3 gap-2">
                    {[3, 6, 12].map((value) => (
                      <button
                        key={value}
                        type="button"
                        className={`min-h-[48px] rounded-lg border text-sm font-bold flex flex-col items-center justify-center ${
                          months === value
                            ? "border-[#7f6fb4] bg-[#242136] text-[#c5baf0]"
                            : "border-zinc-700 bg-zinc-950 text-zinc-300"
                        }`}
                        onClick={() => setMonths(value)}
                      >
                        {value} <span className="text-[11px] font-normal text-zinc-400">months</span>
                      </button>
                    ))}
                  </div>
                </div>

                <label className="block space-y-1.5 text-sm font-medium text-zinc-200">
                  <span>Monthly interest rate (optional)</span>
                  <div className="percent-input min-h-[44px]">
                    <input
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="0.1"
                      value={interest}
                      onChange={(event) => setInterest(event.target.value)}
                    />
                    <span>% / month</span>
                  </div>
                </label>
              </Card>

              <Card className="p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-semibold text-white">Monthly preview</h2>
                  <span className="projection-tenor">{months} MONTHS</span>
                </div>

                <div className="grid grid-cols-2 gap-3 py-3 border-y border-zinc-800">
                  <div>
                    <div className="text-xs text-zinc-400">Est. monthly payment</div>
                    <strong className="text-sm text-white idr-amount"><IDR value={projection[0]?.monthlyPayment ?? 0} /></strong>
                  </div>
                  <div>
                    <div className="text-xs text-zinc-400">With current debt</div>
                    <strong className="text-sm text-white idr-amount"><IDR value={projection[0]?.totalMonthlyDebtBurden ?? 0} /></strong>
                  </div>
                  <div className="col-span-2">
                    <div className="text-xs text-zinc-400">Buffer after payment</div>
                    <strong className={`text-sm idr-amount ${health.freeCash - (projection[0]?.totalMonthlyDebtBurden ?? 0) < 0 ? "text-rose-400" : "text-white"}`}>
                      <IDR value={projection[0]?.remainingCashBuffer ?? health.freeCash} />
                    </strong>
                  </div>
                </div>

                <div className="projection-table-wrap">
                  <table className="projection-table">
                    <thead>
                      <tr>
                        <th>MONTH</th>
                        <th>NEW PAYMENT</th>
                        <th>TOTAL DEBT / MO</th>
                        <th>BUFFER</th>
                      </tr>
                    </thead>
                    <tbody>
                      {projection.map((row) => (
                        <tr key={row.month}>
                          <td>Month {row.month}</td>
                          <td>{formatIDR(row.monthlyPayment)}</td>
                          <td>{formatIDR(row.totalMonthlyDebtBurden)}</td>
                          <td className={row.remainingCashBuffer < 0 ? "text-rose" : ""}>{formatIDR(row.remainingCashBuffer)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            </div>
          )}
        </div>
      )}
    </>
  );
}
