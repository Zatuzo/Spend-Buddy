"use client";

import { useState, type FormEvent } from "react";
import { X } from "lucide-react";
import { db } from "@/lib/db";
import type { AccountType } from "@/lib/db";
import { todayLocalISO } from "@/lib/dates";
import { MoneyTextInput } from "@/components/ui";

export type QuickAddType = "account" | "bill" | "debt" | "transaction";

const labels: Record<QuickAddType, string> = {
  account: "Add account",
  bill: "Add a bill",
  debt: "Add debt",
  transaction: "Add transaction",
};

export default function QuickAdd({
  type,
  onClose,
}: {
  type: QuickAddType | null;
  onClose: () => void;
}) {
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [amountDigits, setAmountDigits] = useState("");
  const [monthlyDigits, setMonthlyDigits] = useState("");
  if (!type) return null;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSaving(true);
    const data = new FormData(event.currentTarget);
    const name = String(data.get("name") ?? "").trim();
    const amount = Number(amountDigits);
    const monthlyPaymentInput = Number(monthlyDigits);
    try {
      if (!name || !Number.isFinite(amount) || amount <= 0) throw new Error("Enter a name and an amount above zero.");
      if (type === "account") {
        await db.accounts.add({ name, type: String(data.get("accountType")) as AccountType, balance: amount, updatedAt: Date.now() });
      } else if (type === "bill") {
        const dueDate = String(data.get("dueDate"));
        await db.bills.add({
          name, amount, dueDate, category: String(data.get("category") || "Other"),
          isPaid: false, priority: String(data.get("priority")) === "urgent" ? "urgent" : "normal",
        });
      } else if (type === "debt") {
        const monthsLeft = Number(data.get("monthsLeft"));
        await db.debts.add({
          name, totalRemaining: amount, monthlyPayment: monthlyPaymentInput || amount / Math.max(1, monthsLeft),
          dueDay: Number(data.get("dueDay")) || 1, monthsLeft,
        });
      } else {
        const transactionType = String(data.get("transactionType")) === "income" ? "income" : "expense";
        await db.transactions.add({
          title: name, amount, category: String(data.get("category") || "Other"),
          type: transactionType, date: String(data.get("date") || todayLocalISO()),
        });
      }
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save this item.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="quick-modal" role="dialog" aria-modal="true" aria-labelledby="quick-modal-title">
        <div className="modal-heading">
          <div><div className="eyebrow">QUICK ADD</div><h2 id="quick-modal-title">{labels[type]}</h2></div>
          <button className="icon-button" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        <form onSubmit={submit} className="form-stack">
          <label>{type === "account" ? "Account name" : type === "transaction" ? "Description" : "Name"}
            <input name="name" placeholder={type === "account" ? "e.g. BCA" : type === "bill" ? "e.g. Internet kos" : type === "debt" ? "e.g. Laptop installment" : "e.g. Lunch"} required autoFocus />
          </label>
          <label>{type === "account" ? "Current balance" : type === "bill" ? "Bill amount" : type === "debt" ? "Remaining balance" : "Amount"}
            <div className="money-input">
              <span>Rp</span>
              <MoneyTextInput name="amount" value={amountDigits} onValueChange={setAmountDigits} placeholder="250.000" required />
            </div>
          </label>
          {type === "account" && <label>Account type<select name="accountType"><option value="bank">Bank</option><option value="ewallet">E-wallet</option><option value="cash">Cash</option></select></label>}
          {type === "bill" && <>
            <div className="form-grid">
              <label>Due date<input name="dueDate" type="date" required defaultValue={todayLocalISO()} /></label>
              <label>Priority<select name="priority"><option value="normal">Normal</option><option value="urgent">Urgent</option></select></label>
            </div>
            <label>Category<input name="category" placeholder="Utilities" defaultValue="Utilities" /></label>
          </>}
          {type === "debt" && <div className="form-grid">
            <label>Monthly payment
              <div className="money-input">
                <span>Rp</span>
                <MoneyTextInput name="monthlyPayment" value={monthlyDigits} onValueChange={setMonthlyDigits} placeholder="400.000" />
              </div>
            </label>
            <label>Months left<input name="monthsLeft" type="number" min="1" defaultValue="6" required /></label>
            <label>Due day<input name="dueDay" type="number" min="1" max="31" defaultValue="15" /></label>
          </div>}
          {type === "transaction" && <>
            <div className="form-grid">
              <label>Type<select name="transactionType"><option value="expense">Expense</option><option value="income">Income</option></select></label>
              <label>Category<input name="category" defaultValue="Food" /></label>
            </div>
            <label>Date<input name="date" type="date" defaultValue={todayLocalISO()} /></label>
          </>}
          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="modal-actions"><button type="button" className="button button-ghost" onClick={onClose}>Cancel</button><button className="button button-primary" disabled={saving}>{saving ? "Saving…" : "Save entry"}</button></div>
        </form>
      </section>
    </div>
  );
}
