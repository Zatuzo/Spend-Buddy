"use client";

import { useLiveQuery } from "dexie-react-hooks";
import { AlertTriangle, CheckCircle2, Flame, ShieldCheck, Sparkles, TrendingDown, TrendingUp, Volume2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { db, type Personality } from "@/lib/db";
import { computeWeeklySummary, type WeeklySummary } from "@/lib/finance";
import { formatIDR, formatShortDate } from "@/lib/format";
import { useCurrentDate } from "@/lib/use-current-date";
import type { ReflectResponsePayload } from "@/app/api/reflect/route";

const emptySummary: WeeklySummary = {
  totalSpent: 0,
  totalIncome: 0,
  netCashflow: 0,
  previousTotalSpent: 0,
  spentChangePercent: null,
  topCategories: [],
  topDays: [],
  biggestExpense: null,
  cooldownStats: { skippedCount: 0, skippedSavedTotal: 0, boughtCount: 0 },
  recurringTriggers: [],
};

const personalityOptions: { value: Personality; label: string }[] = [
  { value: "roast", label: "Strict Roast" },
  { value: "honest", label: "Honest Friend" },
  { value: "coach", label: "Calm Coach" },
];

export default function ReflectView() {
  const today = useCurrentDate();
  const transactions = useLiveQuery(() => db.transactions.toArray(), [], []);
  const cooldowns = useLiveQuery(() => db.cooldowns.toArray(), [], []);
  const settings = useLiveQuery(() => db.settings.toArray(), [], []);

  const personality = (settings.find((s) => s.key === "activePersonality")?.value as Personality | undefined) ?? "honest";

  const weekly = useMemo(
    () => (today ? computeWeeklySummary(transactions, cooldowns, today) : emptySummary),
    [transactions, cooldowns, today],
  );

  const [isGenerating, setIsGenerating] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [reflection, setReflection] = useState<ReflectResponsePayload | null>(null);

  useEffect(() => {
    return () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  async function handlePersonalityChange(next: Personality) {
    await db.settings.put({ id: "activePersonality", key: "activePersonality", value: next });
  }

  async function handleGenerateReflection() {
    setIsGenerating(true);
    setErrorMessage("");
    try {
      const response = await fetch("/api/reflect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          totalSpent: weekly.totalSpent,
          totalIncome: weekly.totalIncome,
          netCashflow: weekly.netCashflow,
          previousTotalSpent: weekly.previousTotalSpent,
          spentChangePercent: weekly.spentChangePercent,
          topCategories: weekly.topCategories,
          topDays: weekly.topDays,
          biggestExpenseAmount: weekly.biggestExpense?.amount ?? null,
          biggestExpenseCategory: weekly.biggestExpense?.category ?? null,
          cooldownStats: weekly.cooldownStats,
          recurringTriggers: weekly.recurringTriggers,
          personality,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        setErrorMessage(typeof data?.error === "string" ? data.error : "Could not generate weekly reflection.");
        return;
      }
      setReflection(data as ReflectResponsePayload);
    } catch {
      setErrorMessage("Network error while generating reflection. Please try again.");
    } finally {
      setIsGenerating(false);
    }
  }

  function handleSpeakReply(text: string) {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "id-ID";
    window.speechSynthesis.speak(utterance);
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <Sparkles className="text-emerald-400" size={22} />
            Weekly Reflection
          </h1>
          <p className="text-sm text-zinc-400">
            Last 7 days of spending patterns, triggers, and cooldown wins — computed locally.
          </p>
        </div>
        {weekly.spentChangePercent !== null && (
          <div
            className={`rounded-full px-3.5 py-1 text-xs font-medium flex items-center gap-1.5 border ${
              weekly.spentChangePercent <= 0
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                : "border-rose-500/30 bg-rose-500/10 text-rose-300"
            }`}
          >
            {weekly.spentChangePercent <= 0 ? <TrendingDown size={14} /> : <TrendingUp size={14} />}
            {weekly.spentChangePercent > 0 ? `+${weekly.spentChangePercent}%` : `${weekly.spentChangePercent}%`} vs prior 7d
          </div>
        )}
      </header>

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4">
          <div className="text-xs text-zinc-400">7-Day Spent</div>
          <div className="mt-1 text-xl font-bold text-white">{formatIDR(weekly.totalSpent)}</div>
        </div>
        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4">
          <div className="text-xs text-zinc-400">7-Day Income</div>
          <div className="mt-1 text-xl font-bold text-emerald-400">{formatIDR(weekly.totalIncome)}</div>
        </div>
        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4">
          <div className="text-xs text-zinc-400">Net Cashflow</div>
          <div className={`mt-1 text-xl font-bold ${weekly.netCashflow >= 0 ? "text-emerald-300" : "text-rose-400"}`}>
            {weekly.netCashflow >= 0 ? "+" : ""}
            {formatIDR(weekly.netCashflow)}
          </div>
        </div>
        <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4">
          <div className="text-xs text-emerald-300 flex items-center gap-1">
            <ShieldCheck size={14} />
            Saved via Skipped Cooldowns
          </div>
          <div className="mt-1 text-xl font-bold text-white">{formatIDR(weekly.cooldownStats.skippedSavedTotal)}</div>
          <div className="text-xs text-emerald-200/80">{weekly.cooldownStats.skippedCount} impulse(s) skipped</div>
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 space-y-4">
          <h2 className="text-base font-semibold text-white">Spending by Category (7 Days)</h2>
          {weekly.topCategories.length === 0 ? (
            <p className="text-sm text-zinc-500">No expenses recorded in the last 7 days.</p>
          ) : (
            <div className="space-y-3">
              {weekly.topCategories.map((cat) => (
                <div key={cat.category} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-zinc-200">
                      {cat.category} <span className="text-zinc-500">({cat.count}x)</span>
                    </span>
                    <span className="text-zinc-300">
                      {formatIDR(cat.total)} <span className="text-zinc-500">({cat.share}%)</span>
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-800">
                    <div
                      className="h-full rounded-full bg-emerald-500 transition-all"
                      style={{ width: `${Math.min(100, Math.max(4, cat.share))}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 space-y-4">
          <h2 className="text-base font-semibold text-white">Biggest Expense &amp; Triggers</h2>
          {weekly.biggestExpense ? (
            <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4">
              <div className="text-xs uppercase tracking-wider text-zinc-500">Biggest Single Expense</div>
              <div className="mt-1 flex items-baseline justify-between gap-2">
                <span className="font-semibold text-white">{weekly.biggestExpense.title}</span>
                <span className="font-bold text-rose-400">{formatIDR(weekly.biggestExpense.amount)}</span>
              </div>
              <div className="mt-1 text-xs text-zinc-400">
                {weekly.biggestExpense.category} • {formatShortDate(weekly.biggestExpense.date)}
              </div>
            </div>
          ) : (
            <p className="text-sm text-zinc-500">No expenses logged this week yet.</p>
          )}

          <div className="space-y-2">
            <div className="text-xs font-medium text-zinc-400">Detected Spending Triggers</div>
            {weekly.recurringTriggers.length === 0 ? (
              <p className="text-xs text-zinc-500">No strong trigger patterns detected yet.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {weekly.recurringTriggers.map((trigger) => (
                  <span
                    key={trigger}
                    className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-xs text-amber-200"
                  >
                    <AlertTriangle size={12} />
                    {trigger}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-white flex items-center gap-2">
              <Flame className="text-amber-400" size={18} />
              AI Weekly Roast &amp; Reflection
            </h2>
            <p className="text-xs text-zinc-400">
              Only aggregated category totals and counts are sent — never raw transaction titles or account names.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {personalityOptions.map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => handlePersonalityChange(option.value)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  personality === option.value
                    ? "bg-emerald-500 text-zinc-950"
                    : "bg-zinc-950 text-zinc-300 border border-zinc-800 hover:bg-zinc-800"
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={handleGenerateReflection}
          disabled={isGenerating}
          className="w-full sm:w-auto rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50 flex items-center justify-center gap-2"
        >
          <Sparkles size={16} />
          {isGenerating ? "Generating Reflection..." : "Generate Weekly Roast / Reflection"}
        </button>

        {errorMessage && (
          <div role="alert" className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
            {errorMessage}
          </div>
        )}

        {reflection && (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <h3 className="text-lg font-bold text-white">{reflection.headline}</h3>
              <button
                type="button"
                onClick={() => handleSpeakReply(reflection.spokenReply)}
                className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 flex items-center gap-1.5"
              >
                <Volume2 size={14} />
                Speak Reply
              </button>
            </div>
            <p className="text-sm text-zinc-200 leading-relaxed">{reflection.summary}</p>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <div className="text-xs font-semibold uppercase tracking-wider text-amber-300">Likely Triggers</div>
                <ul className="space-y-1.5 text-sm text-zinc-300">
                  {reflection.triggers.map((item, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <AlertTriangle size={14} className="text-amber-400 shrink-0 mt-1" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="space-y-2">
                <div className="text-xs font-semibold uppercase tracking-wider text-emerald-300">Next Week Actions</div>
                <ul className="space-y-1.5 text-sm text-zinc-300">
                  {reflection.nextWeekActions.map((item, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <CheckCircle2 size={14} className="text-emerald-400 shrink-0 mt-1" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
