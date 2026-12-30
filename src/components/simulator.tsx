"use client";

import { useMemo, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { ArrowDownRight, ArrowRight, CircleCheck, CircleDollarSign, Gauge, Sparkles, TriangleAlert } from "lucide-react";
import { db } from "@/lib/db";
import { computeFinancialHealth, simulateInstallmentDebt, simulatePurchaseAffordability } from "@/lib/finance";
import { formatIDR } from "@/lib/format";
import { useCurrentDate } from "@/lib/use-current-date";
import { Card, PageHeading, StatusBadge } from "@/components/ui";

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
      <PageHeading eyebrow="THINK IT THROUGH" title="The money lab." description="A little clarity before you commit. No pressure, just the numbers." />
      {loading ? <div className="loading-card">Loading your numbers…</div> : <>
        <div className="simulator-tabs" role="tablist" aria-label="Simulator mode">
          <button role="tab" aria-selected={tab === "purchase"} className={tab === "purchase" ? "selected" : ""} onClick={() => setTab("purchase")}><CircleDollarSign size={17} /> One-time purchase</button>
          <button role="tab" aria-selected={tab === "installment"} className={tab === "installment" ? "selected" : ""} onClick={() => setTab("installment")}><Gauge size={17} /> Installment plan</button>
        </div>

        {tab === "purchase" ? (
          <div className="simulator-layout">
            <Card className="sim-input-card">
              <div className="sim-card-heading"><div className="sim-icon sim-icon-mint"><Sparkles size={18} /></div><div><div className="eyebrow">BEFORE YOU BUY</div><h2>Can I afford this?</h2></div></div>
              <p className="sim-explainer">See what a purchase does to the rest of your month. Try a number — nothing is saved.</p>
              <label className="form-label">What are you thinking of buying?
                <input value={itemName} onChange={(event) => setItemName(event.target.value)} placeholder="e.g. New headphones" />
              </label>
              <label className="form-label">How much?
                <div className="money-input"><span>Rp</span><input type="number" min="0" inputMode="numeric" value={amount} onChange={(event) => setAmount(event.target.value)} /></div>
              </label>
              <div className="quick-amounts"><span>QUICK TRY</span>{[50_000, 150_000, 500_000].map((value) => <button key={value} onClick={() => setAmount(String(value))}>{formatIDR(value)}</button>)}</div>
              <div className="privacy-hint"><span className="live-dot" /> Just a simulation. Your data never leaves this device.</div>
            </Card>
            <Card className="sim-result-card">
              <div className="sim-result-heading"><div><div className="eyebrow">YOUR MONEY PICTURE</div><h2>{itemName ? `If you buy ${itemName}…` : "Here’s the impact"}</h2></div><StatusBadge status={purchase.newStatus} /></div>
              <div className="sim-comparison">
                <div className="comparison-block"><span>BEFORE · FREE CASH</span><strong>{formatIDR(health.freeCash)}</strong><div className="comparison-sub"><span>Daily spend</span><b>{formatIDR(health.safeDailyAllowance)}</b></div></div>
                <div className="comparison-arrow"><ArrowRight size={17} /></div>
                <div className={`comparison-block after-${purchase.newStatus}`}><span>AFTER · FREE CASH</span><strong>{formatIDR(purchase.newFreeCash)}</strong><div className="comparison-sub"><span>Daily spend</span><b>{formatIDR(purchase.newSafeDailyAllowance)}</b></div></div>
              </div>
              <div className={`sim-callout callout-${purchase.newStatus}`}>
                {purchase.newStatus === "green" ? <CircleCheck size={18} /> : <TriangleAlert size={18} />}
                <div><strong>{purchase.newStatus === "green" ? "This looks manageable." : purchase.newStatus === "yellow" ? "This would make things tighter." : "This would put your budget under pressure."}</strong><span>{purchase.newStatus === "green" ? "You’d still have a comfortable daily buffer." : "Consider waiting until your next income arrives."}</span></div>
              </div>
              <div className="opportunity-section">
                <div className="opportunity-heading"><span><ArrowDownRight size={15} /> GOAL TRADE-OFF</span><small>At the current saving pace</small></div>
                {(goals ?? []).length ? (goals ?? []).map((goal, index) => <div className="opportunity-row" key={goal.id}><span className="goal-small-mark">{index === 0 ? "◉" : "○"}</span><span>{goal.name}</span><strong>{purchase.opportunityCostDays[index]?.days ?? 0} days later</strong></div>) : <p className="muted-small">Add a goal to see what this purchase might delay.</p>}
              </div>
              <p className="disclaimer">A helpful estimate, not a financial rule. You know your real priorities best.</p>
            </Card>
          </div>
        ) : (
          <div className="debt-simulator-layout">
            <Card className="sim-input-card">
              <div className="sim-card-heading"><div className="sim-icon sim-icon-lilac"><Gauge size={18} /></div><div><div className="eyebrow">PLAN AHEAD</div><h2>Model an installment</h2></div></div>
              <p className="sim-explainer">Preview the monthly load before you say yes. Interest is an optional monthly rate.</p>
              <label className="form-label">Total price
                <div className="money-input"><span>Rp</span><input type="number" min="1" value={totalAmount} onChange={(event) => setTotalAmount(event.target.value)} /></div>
              </label>
              <label className="form-label">Tenor</label>
              <div className="tenor-picker">{[3, 6, 12].map((value) => <button key={value} className={months === value ? "active" : ""} onClick={() => setMonths(value)}>{value}<small>months</small></button>)}</div>
              <label className="form-label">Monthly interest rate <span className="optional-label">OPTIONAL</span>
                <div className="percent-input"><input type="number" min="0" step="0.1" value={interest} onChange={(event) => setInterest(event.target.value)} /><span>% / month</span></div>
              </label>
              <div className="privacy-hint"><span className="live-dot" /> Estimate only — your actual lender terms may vary.</div>
            </Card>
            <Card className="projection-card">
              <div className="sim-result-heading"><div><div className="eyebrow">MONTH-BY-MONTH PREVIEW</div><h2>Your projected commitment</h2></div><span className="projection-tenor">{months} MONTHS</span></div>
              <div className="projection-summary">
                <div><span>EST. MONTHLY PAYMENT</span><strong>{formatIDR(projection[0]?.monthlyPayment ?? 0)}</strong></div>
                <div><span>WITH CURRENT DEBT</span><strong>{formatIDR(projection[0]?.totalMonthlyDebtBurden ?? 0)}</strong></div>
                <div><span>BUFFER AFTER PAYMENT</span><strong className={health.freeCash - (projection[0]?.totalMonthlyDebtBurden ?? 0) < 0 ? "text-rose" : ""}>{formatIDR(projection[0]?.remainingCashBuffer ?? health.freeCash)}</strong></div>
              </div>
              <div className="projection-table-wrap">
                <table className="projection-table"><thead><tr><th>MONTH</th><th>NEW PAYMENT</th><th>TOTAL DEBT / MO</th><th>CASH BUFFER*</th></tr></thead>
                  <tbody>{projection.map((row) => <tr key={row.month}><td>Month {row.month}</td><td>{formatIDR(row.monthlyPayment)}</td><td>{formatIDR(row.totalMonthlyDebtBurden)}</td><td className={row.remainingCashBuffer < 0 ? "text-rose" : ""}>{formatIDR(row.remainingCashBuffer)}</td></tr>)}</tbody>
                </table>
              </div>
              <div className="projection-note"><span>*</span> Buffer subtracts this installment and your current monthly debt from today’s free cash. It’s a comparison, not a cash-flow forecast.</div>
            </Card>
          </div>
        )}
      </>}
    </>
  );
}
