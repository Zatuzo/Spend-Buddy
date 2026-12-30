"use client";

import { useLiveQuery } from "dexie-react-hooks";
import { CheckCircle2, ShieldCheck, Sparkles, TrendingDown, TrendingUp, Volume2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { db, type Personality } from "@/lib/db";
import { computeFinancialHealth, computeWeeklySummary } from "@/lib/finance";
import { formatCount, formatIDR, formatShortDate } from "@/lib/format";
import { useCurrentDate } from "@/lib/use-current-date";
import { useOnlineStatus } from "@/lib/use-online";
import { Button, Card, IDR, RouteSwitch } from "@/components/ui";
import QuickAdd from "@/components/quick-add";
import type { ReflectResponsePayload } from "@/app/api/reflect/route";

const personalityOptions: { value: Personality; label: string }[] = [
  { value: "roast", label: "Straight Talk" },
  { value: "honest", label: "Honest Friend" },
  { value: "coach", label: "Calm Coach" },
];

export default function ReflectView() {
  const today = useCurrentDate();
  const transactions = useLiveQuery(() => db.transactions.toArray(), []);
  const cooldowns = useLiveQuery(() => db.cooldowns.toArray(), []);
  const settings = useLiveQuery(() => db.settings.toArray(), []);
  const accounts = useLiveQuery(() => db.accounts.toArray(), []);
  const bills = useLiveQuery(() => db.bills.toArray(), []);
  const debts = useLiveQuery(() => db.debts.toArray(), []);
  const income = useLiveQuery(() => db.incomeSchedule.toArray(), []);
  const online = useOnlineStatus();
  const [isGenerating, setIsGenerating] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [statusMessage, setStatusMessage] = useState("");
  const [reflection, setReflection] = useState<ReflectResponsePayload | null>(null);
  const [adding, setAdding] = useState(false);
  const requestRef = useRef<AbortController | null>(null);

  const personality = (settings?.find((setting) => setting.key === "activePersonality")?.value ?? "honest") as Personality;
  const loading = today === null || transactions === undefined || cooldowns === undefined ||
    settings === undefined || accounts === undefined || bills === undefined || debts === undefined ||
    income === undefined;
  const weekly = useMemo(
    () => computeWeeklySummary(transactions ?? [], cooldowns ?? [], today ?? new Date(2000, 0, 1)),
    [transactions, cooldowns, today],
  );
  const health = useMemo(
    () => computeFinancialHealth(
      accounts ?? [],
      bills ?? [],
      debts ?? [],
      transactions ?? [],
      income ?? [],
      today ?? new Date(2000, 0, 1),
    ),
    [accounts, bills, debts, transactions, income, today],
  );

  useEffect(() => {
    return () => {
      requestRef.current?.abort();
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  async function handlePersonalityChange(next: Personality) {
    setErrorMessage("");
    setStatusMessage("");
    try {
      await db.settings.put({ id: "activePersonality", key: "activePersonality", value: next });
      setStatusMessage("Reflection tone saved.");
    } catch (caught) {
      setErrorMessage(caught instanceof Error ? caught.message : "Could not save the reflection tone.");
    }
  }

  async function handleGenerateReflection() {
    if (!online) {
      setErrorMessage("Connect to the internet to generate an AI reflection. Your local summary is still available.");
      return;
    }
    const controller = new AbortController();
    requestRef.current = controller;
    setIsGenerating(true);
    setErrorMessage("");
    setStatusMessage("");
    try {
      const response = await fetch("/api/reflect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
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
      setStatusMessage("Weekly reflection ready.");
    } catch (caught) {
      if (controller.signal.aborted) {
        setStatusMessage("Reflection generation cancelled. Your local summary is still available.");
      } else {
        setErrorMessage(caught instanceof Error ? caught.message : "Network error while generating reflection. Try again.");
      }
    } finally {
      if (requestRef.current === controller) {
        requestRef.current = null;
        setIsGenerating(false);
      }
    }
  }

  function cancelReflection() {
    requestRef.current?.abort();
  }

  function handleSpeakReply(text: string) {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "id-ID";
    window.speechSynthesis.speak(utterance);
  }

  return (
    <div className="activity-page">
      <RouteSwitch
        ariaLabel="Activity section"
        activeHref="/reflect"
        items={[
          { href: "/history", label: "History" },
          { href: "/reflect", label: "Reflect" },
        ]}
      />
      <header className="activity-page-heading"><h1>Reflect</h1></header>

      {loading ? (
        <div className="reflect-loading" role="status" aria-label="Loading weekly reflection">
          <span className="skeleton-bar skeleton-heading" />
          <div className="reflect-skeleton-grid">
            <span className="skeleton-bar" />
            <span className="skeleton-bar" />
            <span className="skeleton-bar" />
            <span className="skeleton-bar" />
          </div>
          <span className="skeleton-bar skeleton-panel" />
          <span className="skeleton-bar skeleton-panel" />
          <span className="sr-only">Loading your local activity summary…</span>
        </div>
      ) : (
        <>
          <Card className="reflect-summary-card">
            <div className="reflect-summary-heading">
              <div><span className="eyebrow">LAST 7 DAYS</span><h2>Your money, this week</h2></div>
              {weekly.spentChangePercent !== null && (
                <span className={`reflect-spending-change ${weekly.spentChangePercent <= 0 ? "change-down" : "change-up"}`}>
                  {weekly.spentChangePercent <= 0 ? <TrendingDown size={15} /> : <TrendingUp size={15} />}
                  {weekly.spentChangePercent > 0 ? `+${weekly.spentChangePercent}%` : `${weekly.spentChangePercent}%`} vs prior week
                </span>
              )}
            </div>
            <div className="reflect-summary-metrics">
              <div><span>SPENT</span><strong><IDR value={weekly.totalSpent} /></strong></div>
              <div><span>SAFE PER DAY</span><strong><IDR value={health.safeDailyAllowance} /></strong></div>
              <div><span>INCOME</span><strong className="text-green"><IDR value={weekly.totalIncome} /></strong></div>
              <div>
                <span>NET</span>
                <strong className={weekly.netCashflow < 0 ? "text-rose" : "text-green"}>
                  <IDR value={weekly.netCashflow} />
                </strong>
              </div>
            </div>
            {weekly.cooldownStats.skippedSavedTotal > 0 && (
              <div className="reflect-cooldown-savings">
                <ShieldCheck size={17} aria-hidden="true" />
                <span>Saved by pausing</span>
                <strong><IDR value={weekly.cooldownStats.skippedSavedTotal} /></strong>
                <small>{formatCount(weekly.cooldownStats.skippedCount, "decision")}</small>
              </div>
            )}
          </Card>

          <section className="reflect-detail-grid">
            <Card className="reflect-detail-card">
              <h2>Spending by category</h2>
              {weekly.topCategories.length === 0 ? (
                <div className="reflect-empty">
                  <p>No spending recorded this week yet.</p>
                  <Button type="button" variant="secondary" onClick={() => setAdding(true)}>Add transaction</Button>
                </div>
              ) : (
                <div className="reflect-category-list">
                  {weekly.topCategories.map((category) => (
                    <div className="reflect-category" key={category.category}>
                      <div className="reflect-category-label">
                        <span>{category.category} <small>({category.count}×)</small></span>
                        <span>{formatIDR(category.total)} <small>({category.share}%)</small></span>
                      </div>
                      <div className="reflect-category-track">
                        <div style={{ width: `${Math.min(100, Math.max(4, category.share))}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <Card className="reflect-detail-card">
              <h2>Biggest expense &amp; patterns</h2>
              {weekly.biggestExpense ? (
                <div className="reflect-biggest-expense">
                  <span>Biggest single expense</span>
                  <strong>{weekly.biggestExpense.title}</strong>
                  <b><IDR value={weekly.biggestExpense.amount} /></b>
                  <small>{weekly.biggestExpense.category} · {formatShortDate(weekly.biggestExpense.date)}</small>
                </div>
              ) : (
                <p className="reflect-empty-copy">No expenses recorded this week.</p>
              )}
              <div className="reflect-patterns">
                <h3>Patterns</h3>
                {weekly.recurringTriggers.length === 0 ? (
                  <p className="reflect-empty-copy">No recurring patterns detected yet.</p>
                ) : (
                  <div className="reflect-pattern-pills">
                    {weekly.recurringTriggers.map((trigger) => <span key={trigger}>{trigger}</span>)}
                  </div>
                )}
              </div>
            </Card>
          </section>

          <Card className="reflect-ai-card">
            <div className="reflect-ai-heading">
              <div>
                <h2><Sparkles size={18} aria-hidden="true" /> Weekly reflection</h2>
                <p>Only aggregated category totals and counts are sent—never raw transaction titles or account names.</p>
              </div>
              <div className="reflect-tone-options" role="group" aria-label="Reflection tone">
                {personalityOptions.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => void handlePersonalityChange(option.value)}
                    className={personality === option.value ? "selected" : ""}
                    aria-pressed={personality === option.value}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="reflect-ai-actions">
              {isGenerating ? (
                <>
                  <div className="reflect-ai-progress" role="status" aria-live="polite">
                    <span className="button-spinner" /> Generating your weekly reflection…
                  </div>
                  <Button type="button" variant="secondary" onClick={cancelReflection}>Cancel</Button>
                </>
              ) : (
                <Button
                  type="button"
                  className="reflect-generate-button"
                  onClick={() => void handleGenerateReflection()}
                  disabled={!online}
                >
                  <Sparkles size={16} />
                  {online ? (errorMessage ? "Try again" : "Generate reflection") : "Needs internet"}
                </Button>
              )}
            </div>
            {!online && <p className="reflect-offline-note" role="status">AI reflections need internet. Your local summary still works offline.</p>}
            {errorMessage && <p className="notice-error" role="alert">{errorMessage}</p>}
            {statusMessage && <p className="reflect-status-message" role="status">{statusMessage}</p>}

            {reflection && (
              <div className="reflect-result" aria-live="polite">
                <div className="reflect-result-heading">
                  <h3>{reflection.headline}</h3>
                  <Button type="button" variant="secondary" onClick={() => handleSpeakReply(reflection.spokenReply)}>
                    <Volume2 size={16} /> Speak
                  </Button>
                </div>
                <p>{reflection.summary}</p>
                <div className="reflect-result-columns">
                  <div>
                    <h4>Observed patterns</h4>
                    {reflection.triggers.length ? (
                      <ul>{reflection.triggers.map((item, index) => <li key={`${item}-${index}`}>{item}</li>)}</ul>
                    ) : <p>No patterns to share yet.</p>}
                  </div>
                  <div>
                    <h4>Next week</h4>
                    {reflection.nextWeekActions.length ? (
                      <ul>{reflection.nextWeekActions.map((item, index) => <li key={`${item}-${index}`}><CheckCircle2 size={15} />{item}</li>)}</ul>
                    ) : <p>No suggested actions yet.</p>}
                  </div>
                </div>
              </div>
            )}
          </Card>
        </>
      )}
      <QuickAdd type={adding ? "transaction" : null} onClose={() => setAdding(false)} />
    </div>
  );
}
