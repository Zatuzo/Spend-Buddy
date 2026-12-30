"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { CircleAlert, TriangleAlert, X } from "lucide-react";
import { db } from "@/lib/db";
import type { AccountType } from "@/lib/db";
import { todayLocalISO } from "@/lib/dates";
import { MoneyTextInput } from "@/components/ui";

export type QuickAddType = "transaction" | "account" | "bill" | "debt";

const typeOptions: { value: QuickAddType; label: string }[] = [
  { value: "transaction", label: "Transaction" },
  { value: "account", label: "Account" },
  { value: "bill", label: "Bill" },
  { value: "debt", label: "Debt" },
];

const labels: Record<QuickAddType, string> = {
  transaction: "Add transaction",
  account: "Add account",
  bill: "Add a bill",
  debt: "Add debt",
};

const expenseCategories = ["Food", "Transport", "Utilities", "Bills", "Debt", "Shopping", "Other"];
const incomeCategories = ["Allowance", "Other"];

export default function QuickAdd({
  type,
  onClose,
}: {
  type: QuickAddType | null;
  onClose: () => void;
}) {
  if (!type) return null;
  return <QuickAddInner key={type} initialType={type} onClose={onClose} />;
}

function QuickAddInner({
  initialType,
  onClose,
}: {
  initialType: QuickAddType;
  onClose: () => void;
}) {
  const [activeType, setActiveType] = useState<QuickAddType>(initialType);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [pendingSwitchType, setPendingSwitchType] = useState<QuickAddType | null>(null);

  const [amountDigits, setAmountDigits] = useState("");
  const [monthlyDigits, setMonthlyDigits] = useState("");
  const [nameInput, setNameInput] = useState("");
  const [txType, setTxType] = useState<"expense" | "income">("expense");
  const [category, setCategory] = useState("Food");
  const [dateInput, setDateInput] = useState(() => todayLocalISO());

  const dialogRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return () => {
      previousFocus?.focus();
    };
  }, []);

  const isDirty = Boolean(amountDigits.trim() || monthlyDigits.trim() || nameInput.trim());

  function requestClose() {
    if (isDirty && !confirmDiscard) {
      setConfirmDiscard(true);
      setPendingSwitchType(null);
      return;
    }
    setConfirmDiscard(false);
    setPendingSwitchType(null);
    onClose();
  }

  function requestTypeSwitch(next: QuickAddType) {
    if (next === activeType) return;
    if (isDirty && !confirmDiscard) {
      setConfirmDiscard(true);
      setPendingSwitchType(next);
      return;
    }
    setConfirmDiscard(false);
    setPendingSwitchType(null);
    setError("");
    setAmountDigits("");
    setMonthlyDigits("");
    setNameInput("");
    setActiveType(next);
  }

  function handleDiscardConfirm() {
    if (pendingSwitchType) {
      const next = pendingSwitchType;
      setConfirmDiscard(false);
      setPendingSwitchType(null);
      setError("");
      setAmountDigits("");
      setMonthlyDigits("");
      setNameInput("");
      setActiveType(next);
    } else {
      setConfirmDiscard(false);
      onClose();
    }
  }

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        if (isDirty && !confirmDiscard) {
          setConfirmDiscard(true);
          setPendingSwitchType(null);
        } else {
          setConfirmDiscard(false);
          setPendingSwitchType(null);
          onClose();
        }
        return;
      }
      if (event.key !== "Tab" || !dialogRef.current) return;
      const focusable = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isDirty, confirmDiscard, onClose]);

  const categoryChoices = txType === "expense" ? expenseCategories : incomeCategories;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSaving(true);
    const data = new FormData(event.currentTarget);
    const name = nameInput.trim();
    const amount = Number(amountDigits);
    const monthlyPaymentInput = Number(monthlyDigits);
    try {
      if (!name || !Number.isFinite(amount) || amount <= 0) {
        throw new Error("Enter a description and an amount above zero.");
      }
      if (activeType === "account") {
        await db.accounts.add({
          name,
          type: String(data.get("accountType")) as AccountType,
          balance: amount,
          updatedAt: Date.now(),
        });
      } else if (activeType === "bill") {
        const dueDate = String(data.get("dueDate"));
        await db.bills.add({
          name,
          amount,
          dueDate,
          category: String(data.get("category") || "Other"),
          isPaid: false,
          priority: String(data.get("priority")) === "urgent" ? "urgent" : "normal",
        });
      } else if (activeType === "debt") {
        const monthsLeft = Number(data.get("monthsLeft"));
        await db.debts.add({
          name,
          totalRemaining: amount,
          monthlyPayment: monthlyPaymentInput || amount / Math.max(1, monthsLeft),
          dueDay: Number(data.get("dueDay")) || 1,
          monthsLeft,
        });
      } else {
        await db.transactions.add({
          title: name,
          amount,
          category: category || "Other",
          type: txType,
          date: dateInput || todayLocalISO(),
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
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) requestClose();
      }}
    >
      <section
        ref={dialogRef}
        className="quick-modal flex flex-col max-h-[92dvh] p-0 overflow-hidden"
        role="dialog"
        aria-modal="true"
        aria-labelledby="quick-modal-title"
      >
        <div className="flex items-center justify-between gap-3 px-5 pt-4 pb-3 border-b border-zinc-800 shrink-0">
          <h2 id="quick-modal-title" className="text-lg font-semibold text-white">
            {labels[activeType]}
          </h2>
          <button
            type="button"
            className="min-w-[44px] min-h-[44px] grid place-items-center rounded-lg border border-zinc-800 text-zinc-300 hover:bg-zinc-800"
            onClick={requestClose}
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>

        <div className="px-5 pt-3 shrink-0">
          <div className="grid grid-cols-4 gap-1 rounded-lg border border-zinc-800 bg-zinc-950 p-1" role="tablist" aria-label="Entry type">
            {typeOptions.map((opt) => (
              <button
                key={opt.value}
                type="button"
                role="tab"
                aria-selected={activeType === opt.value}
                onClick={() => requestTypeSwitch(opt.value)}
                className={`min-h-[44px] rounded-md text-xs font-semibold transition ${
                  activeType === opt.value
                    ? "bg-zinc-800 text-[#9cdeb8]"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {confirmDiscard && (
          <div className="mx-5 mt-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-100 shrink-0" role="alert">
              <p className="font-medium mb-2 flex items-center gap-2"><TriangleAlert size={16} />Discard your typed input?</p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setConfirmDiscard(false);
                  setPendingSwitchType(null);
                }}
                className="min-h-[44px] flex-1 rounded-lg border border-zinc-700 bg-zinc-900 px-3 text-xs font-semibold text-zinc-100"
              >
                Keep editing
              </button>
              <button
                type="button"
                onClick={handleDiscardConfirm}
                className="min-h-[44px] flex-1 rounded-lg border border-rose-500/40 bg-rose-500/20 px-3 text-xs font-semibold text-rose-200"
              >
                Discard
              </button>
            </div>
          </div>
        )}

        <form onSubmit={submit} className="flex flex-col flex-1 min-h-0">
          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
            {activeType === "transaction" ? (
              <>
                <label className="block space-y-1.5 text-sm font-medium text-zinc-200">
                  <span>Amount</span>
                  <div className="money-input min-h-[46px]">
                    <span>Rp</span>
                    <MoneyTextInput
                      name="amount"
                      value={amountDigits}
                      onValueChange={setAmountDigits}
                      placeholder="25.000"
                      required
                      autoFocus
                    />
                  </div>
                </label>

                <label className="block space-y-1.5 text-sm font-medium text-zinc-200">
                  <span>Description</span>
                  <input
                    name="name"
                    value={nameInput}
                    onChange={(e) => setNameInput(e.target.value)}
                    placeholder="e.g. Nasi ayam Bu Sari"
                    required
                    className="w-full min-h-[44px] rounded-lg border border-zinc-700 bg-zinc-950 px-3 text-base text-white"
                  />
                </label>

                <div className="space-y-1.5">
                  <span className="block text-sm font-medium text-zinc-200">Type</span>
                  <div className="grid grid-cols-2 gap-2" role="group" aria-label="Transaction type">
                    {(["expense", "income"] as const).map((kind) => (
                      <button
                        key={kind}
                        type="button"
                        aria-pressed={txType === kind}
                        onClick={() => {
                          setTxType(kind);
                          if (kind === "income" && !incomeCategories.includes(category)) {
                            setCategory("Allowance");
                          } else if (kind === "expense" && !expenseCategories.includes(category)) {
                            setCategory("Food");
                          }
                        }}
                        className={`min-h-[44px] rounded-lg border text-sm font-semibold transition ${
                          txType === kind
                            ? "border-[#3b5845] bg-[#1a2a20] text-[#9cdeb8]"
                            : "border-zinc-700 bg-zinc-950 text-zinc-300"
                        }`}
                      >
                        {kind === "expense" ? "Expense" : "Income"}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="block text-sm font-medium text-zinc-200">Category</span>
                  <div className="flex flex-wrap gap-2" role="group" aria-label="Category">
                    {categoryChoices.map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        aria-pressed={category === cat}
                        onClick={() => setCategory(cat)}
                        className={`min-h-[44px] rounded-lg border px-3.5 text-sm font-medium transition ${
                          category === cat
                            ? "border-[#3b5845] bg-[#1a2a20] text-[#9cdeb8]"
                            : "border-zinc-700 bg-zinc-950 text-zinc-300"
                        }`}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="block space-y-1.5 text-sm font-medium text-zinc-200">
                  <span>Date</span>
                  <input
                    name="date"
                    type="date"
                    value={dateInput}
                    onChange={(e) => setDateInput(e.target.value)}
                    className="w-full min-h-[44px] rounded-lg border border-zinc-700 bg-zinc-950 px-3 text-base text-white"
                  />
                </label>
              </>
            ) : (
              <>
                <label className="block space-y-1.5 text-sm font-medium text-zinc-200">
                  <span>{activeType === "account" ? "Current balance" : activeType === "bill" ? "Bill amount" : "Remaining balance"}</span>
                  <div className="money-input min-h-[46px]">
                    <span>Rp</span>
                    <MoneyTextInput
                      name="amount"
                      value={amountDigits}
                      onValueChange={setAmountDigits}
                      placeholder="250.000"
                      required
                      autoFocus
                    />
                  </div>
                </label>

                <label className="block space-y-1.5 text-sm font-medium text-zinc-200">
                  <span>{activeType === "account" ? "Account name" : "Name"}</span>
                  <input
                    name="name"
                    value={nameInput}
                    onChange={(e) => setNameInput(e.target.value)}
                    placeholder={activeType === "account" ? "e.g. BCA" : activeType === "bill" ? "e.g. Internet kos" : "e.g. Cicilan laptop"}
                    required
                    className="w-full min-h-[44px] rounded-lg border border-zinc-700 bg-zinc-950 px-3 text-base text-white"
                  />
                </label>

                {activeType === "account" && (
                  <label className="block space-y-1.5 text-sm font-medium text-zinc-200">
                    <span>Account type</span>
                    <select name="accountType" className="w-full min-h-[44px] rounded-lg border border-zinc-700 bg-zinc-950 px-3 text-base text-white">
                      <option value="bank">Bank</option>
                      <option value="ewallet">E-wallet</option>
                      <option value="cash">Cash</option>
                    </select>
                  </label>
                )}

                {activeType === "bill" && (
                  <>
                    <div className="grid grid-cols-2 gap-3">
                      <label className="block space-y-1.5 text-sm font-medium text-zinc-200">
                        <span>Due date</span>
                        <input name="dueDate" type="date" required defaultValue={todayLocalISO()} className="w-full min-h-[44px] rounded-lg border border-zinc-700 bg-zinc-950 px-3 text-base text-white" />
                      </label>
                      <label className="block space-y-1.5 text-sm font-medium text-zinc-200">
                        <span>Priority</span>
                        <select name="priority" className="w-full min-h-[44px] rounded-lg border border-zinc-700 bg-zinc-950 px-3 text-base text-white">
                          <option value="normal">Normal</option>
                          <option value="urgent">Urgent</option>
                        </select>
                      </label>
                    </div>
                    <label className="block space-y-1.5 text-sm font-medium text-zinc-200">
                      <span>Category</span>
                      <input name="category" placeholder="Utilities" defaultValue="Utilities" className="w-full min-h-[44px] rounded-lg border border-zinc-700 bg-zinc-950 px-3 text-base text-white" />
                    </label>
                  </>
                )}

                {activeType === "debt" && (
                  <div className="grid grid-cols-2 gap-3">
                    <label className="col-span-2 block space-y-1.5 text-sm font-medium text-zinc-200">
                      <span>Monthly payment</span>
                      <div className="money-input min-h-[46px]">
                        <span>Rp</span>
                        <MoneyTextInput name="monthlyPayment" value={monthlyDigits} onValueChange={setMonthlyDigits} placeholder="400.000" />
                      </div>
                    </label>
                    <label className="block space-y-1.5 text-sm font-medium text-zinc-200">
                      <span>Months left</span>
                      <input name="monthsLeft" type="number" inputMode="numeric" min="1" defaultValue="6" required className="w-full min-h-[44px] rounded-lg border border-zinc-700 bg-zinc-950 px-3 text-base text-white" />
                    </label>
                    <label className="block space-y-1.5 text-sm font-medium text-zinc-200">
                      <span>Due day</span>
                      <input name="dueDay" type="number" inputMode="numeric" min="1" max="31" defaultValue="15" className="w-full min-h-[44px] rounded-lg border border-zinc-700 bg-zinc-950 px-3 text-base text-white" />
                    </label>
                  </div>
                )}
              </>
            )}

            {error && (
              <p className="form-error flex items-start gap-2" role="alert">
                <CircleAlert size={16} className="mt-0.5 shrink-0" />
                {error}
              </p>
            )}
          </div>

          <div className="px-5 pt-3 pb-[calc(14px+env(safe-area-inset-bottom))] border-t border-zinc-800 bg-[#15181e] shrink-0">
            <button
              type="submit"
              disabled={saving}
              className="button button-primary w-full min-h-[46px] text-sm font-bold"
            >
              {saving ? "Saving…" : "Save"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
