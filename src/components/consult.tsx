"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, startTransition } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import {
  AudioLines,
  Check,
  CheckCircle2,
  Clock3,
  CircleAlert,
  Mic,
  MicOff,
  Pause,
  ShieldCheck,
  Wallet,
  X,
} from "lucide-react";
import { Button, Card, IDR, MoneyTextInput, RouteSwitch } from "@/components/ui";
import { db } from "@/lib/db";
import type { Cooldown, Personality } from "@/lib/db";
import { todayLocalISO } from "@/lib/dates";
import type { ConsultationRequest, ConsultationResult } from "@/lib/consultation";
import { computeFinancialHealth, simulatePurchaseAffordability } from "@/lib/finance";
import { formatIDR } from "@/lib/format";
import { useCurrentDate } from "@/lib/use-current-date";
import { useOnlineStatus } from "@/lib/use-online";

interface SpeechRecognitionResultEvent {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
}

interface SpeechRecognitionErrorEvent {
  error: string;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionResultEvent) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

declare global {
  interface Window {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  }
}

const personalityOptions: { value: Personality; label: string }[] = [
  { value: "roast", label: "Straight Talk" },
  { value: "honest", label: "Honest Friend" },
  { value: "coach", label: "Calm Coach" },
];

function formatRemaining(milliseconds: number): string {
  if (milliseconds <= 0) return "Cooldown complete";
  const totalSeconds = Math.ceil(milliseconds / 1000);
  const days = Math.floor(totalSeconds / 86_400);
  const hours = Math.floor((totalSeconds % 86_400) / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  const seconds = totalSeconds % 60;
  if (days > 0) return `${days}d ${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}h ${minutes}m ${seconds}s`;
  return `${minutes}m ${seconds}s`;
}

function isConsultationResult(value: unknown): value is ConsultationResult {
  if (typeof value !== "object" || value === null) return false;
  const result = value as Record<string, unknown>;
  return (
    (result.verdict === "buy" || result.verdict === "wait" || result.verdict === "skip") &&
    typeof result.headline === "string" &&
    typeof result.reasoning === "string" &&
    typeof result.alternative === "string" &&
    typeof result.cooldownHours === "number" &&
    typeof result.spokenReply === "string"
  );
}

export default function Consult() {
  const online = useOnlineStatus();
  const accounts = useLiveQuery(() => db.accounts.toArray(), []);
  const bills = useLiveQuery(() => db.bills.toArray(), []);
  const debts = useLiveQuery(() => db.debts.toArray(), []);
  const goals = useLiveQuery(() => db.goals.toArray(), []);
  const income = useLiveQuery(() => db.incomeSchedule.toArray(), []);
  const settings = useLiveQuery(() => db.settings.toArray(), []);
  const cooldowns = useLiveQuery(() => db.cooldowns.orderBy("createdAt").reverse().toArray(), []);
  const today = useCurrentDate();
  const [query, setQuery] = useState("");
  const [priceText, setPriceText] = useState("");
  const [consultation, setConsultation] = useState<ConsultationResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [cooldownBusy, setCooldownBusy] = useState(false);
  const [cooldownCreated, setCooldownCreated] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [now, setNow] = useState(0);
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [voiceLang, setVoiceLang] = useState<"mixed" | "id-ID" | "en-US">("mixed");
  const [showSentDrawer, setShowSentDrawer] = useState(false);
  const [speechAvailable, setSpeechAvailable] = useState(false);
  const [recorderAvailable, setRecorderAvailable] = useState(false);
  const [synthesisAvailable, setSynthesisAvailable] = useState(false);
  const [missingPrice, setMissingPrice] = useState<Record<number, string>>({});
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recordTimeoutRef = useRef<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const recognitionSupported = Boolean(window.SpeechRecognition ?? window.webkitSpeechRecognition);
    const mediaRecorderSupported = Boolean(
      typeof navigator !== "undefined" &&
      typeof navigator.mediaDevices?.getUserMedia === "function" &&
      typeof MediaRecorder !== "undefined",
    );
    const synthesisSupported = "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;
    startTransition(() => {
      setSpeechAvailable(recognitionSupported);
      setRecorderAvailable(mediaRecorderSupported);
      setSynthesisAvailable(synthesisSupported);
    });
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    return () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  function stopMediaCleanup() {
    if (recordTimeoutRef.current !== null) {
      window.clearTimeout(recordTimeoutRef.current);
      recordTimeoutRef.current = null;
    }
    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        track.stop();
      }
      mediaStreamRef.current = null;
    }
  }

  useEffect(() => () => {
    abortRef.current?.abort();
    recognitionRef.current?.stop();
    recognitionRef.current = null;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      mediaRecorderRef.current.stop();
    }
    mediaRecorderRef.current = null;
    stopMediaCleanup();
  }, []);

  const personalitySetting = settings?.find((setting) => setting.key === "activePersonality")?.value;
  const personality: Personality =
    personalitySetting === "roast" || personalitySetting === "coach" ? personalitySetting : "honest";
  const autoSpeak = settings?.find((setting) => setting.key === "autoSpeakReplies")?.value === "true";
  const price = Number(priceText);
  const hasPrice = Number.isFinite(price) && price > 0;

  const health = useMemo(
    () => computeFinancialHealth(
      accounts ?? [],
      bills ?? [],
      debts ?? [],
      [],
      income ?? [],
      today ?? new Date("2000-01-01T00:00:00.000Z"),
    ),
    [accounts, bills, debts, income, today],
  );
  const purchaseImpact = useMemo(
    () => hasPrice ? simulatePurchaseAffordability(price, health, goals ?? []) : undefined,
    [hasPrice, price, health, goals],
  );
  const activeCooldowns = (cooldowns ?? []).filter((cooldown) => cooldown.status === "cooling");
  const skippedCooldowns = (cooldowns ?? []).filter((cooldown) => cooldown.status === "skipped");
  const skippedTotal = skippedCooldowns.reduce((sum, cooldown) => sum + cooldown.price, 0);
  const loading = accounts === undefined || bills === undefined || debts === undefined ||
    goals === undefined || income === undefined || settings === undefined || cooldowns === undefined || today === null;

  const exactSentPayload = useMemo(() => {
    const summary: ConsultationRequest["financialSummary"] = {
      totalCash: health.totalCash,
      freeCash: health.freeCash,
      safeDailyAllowance: health.safeDailyAllowance,
      status: health.status,
      unpaidBillsTotal: health.unpaidBillsTotal,
      monthlyDebtTotal: health.monthlyDebtTotal,
      daysUntilNextIncome: health.daysUntilNextIncome,
      activeGoals: (goals ?? [])
        .filter((goal) => goal.targetAmount > goal.savedAmount)
        .map((goal) => ({
          targetAmount: goal.targetAmount,
          savedAmount: goal.savedAmount,
          monthlyContribution: goal.monthlyContribution,
        })),
    };
    const impact = hasPrice && purchaseImpact ? {
      amount: price,
      newFreeCash: purchaseImpact.newFreeCash,
      newSafeDailyAllowance: purchaseImpact.newSafeDailyAllowance,
      newStatus: purchaseImpact.newStatus,
      opportunityCostDays: purchaseImpact.opportunityCostDays.map((goal) => goal.days),
    } : undefined;
    return {
      query: query.trim() || "(your question text)",
      personality,
      financialSummary: summary,
      ...(impact ? { purchaseImpact: impact } : {}),
    };
  }, [health, goals, hasPrice, purchaseImpact, price, query, personality]);

  async function startMediaRecorderFallback() {
    if (recording) {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
        mediaRecorderRef.current.stop();
      }
      return;
    }
    setError("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      const candidateTypes = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/aac"];
      const chosenMimeType =
        typeof MediaRecorder.isTypeSupported === "function"
          ? candidateTypes.find((type) => MediaRecorder.isTypeSupported(type)) ?? ""
          : "";
      const recorder = chosenMimeType
        ? new MediaRecorder(stream, { mimeType: chosenMimeType })
        : new MediaRecorder(stream);
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) chunks.push(event.data);
      };
      recorder.onerror = () => {
        stopMediaCleanup();
        setRecording(false);
        setError("Microphone recording failed. Please try again or type your question.");
      };
      recorder.onstop = async () => {
        stopMediaCleanup();
        setRecording(false);
        const finalMime = recorder.mimeType || chosenMimeType || "audio/mp4";
        const blob = new Blob(chunks, { type: finalMime });
        if (blob.size === 0) return;
        setTranscribing(true);
        try {
          const audioBase64 = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () => reject(new Error("Could not read recorded audio."));
            reader.readAsDataURL(blob);
          });
          const response = await fetch("/api/transcribe", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ audioBase64, mimeType: finalMime, languageHint: voiceLang }),
          });
          const data = await response.json();
          if (!response.ok) {
            setError(typeof data?.error === "string" ? data.error : "Voice transcription failed.");
            return;
          }
          const transcript = typeof data?.transcript === "string" ? data.transcript.trim() : "";
          if (transcript) {
            setQuery((current) => `${current} ${transcript}`.trim());
          } else {
            setError("No speech was detected in the recording. Please try again.");
          }
        } catch {
          setError("Could not transcribe your recording. Check your connection or type your question.");
        } finally {
          setTranscribing(false);
        }
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
      recordTimeoutRef.current = window.setTimeout(() => {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state === "recording") {
          mediaRecorderRef.current.stop();
        }
      }, 30_000);
    } catch (caught) {
      stopMediaCleanup();
      setRecording(false);
      const errName = caught instanceof DOMException ? caught.name : "";
      if (errName === "NotAllowedError" || errName === "PermissionDeniedError") {
        setError("Microphone access was denied. Allow microphone access or type your question.");
      } else if (errName === "NotFoundError") {
        setError("No microphone was found on this device.");
      } else {
        setError("Could not start microphone recording. Please try again or type your question.");
      }
    }
  }

  function startVoiceInput() {
    const Recognition = window.SpeechRecognition ?? window.webkitSpeechRecognition;
    if (!Recognition) {
      if (recorderAvailable) {
        void startMediaRecorderFallback();
      } else {
        setError("Voice input is not available in this browser. You can still type your question.");
      }
      return;
    }
    if (recording) {
      recognitionRef.current?.stop();
      return;
    }
    setError("");
    const recognizer = new Recognition();
    recognizer.lang = voiceLang === "en-US" ? "en-US" : "id-ID";
    recognizer.interimResults = false;
    recognizer.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript?.trim();
      if (transcript) setQuery((current) => `${current} ${transcript}`.trim());
    };
    recognizer.onerror = (event) => {
      const code = event.error;
      if (code === "not-allowed" || code === "service-not-allowed") {
        setError("Microphone access was denied. Allow microphone access or type your question.");
      } else if (code === "no-speech") {
        setError("No speech was detected. Try speaking closer to the mic or type your question.");
      } else {
        setError(`Voice input stopped (${code}). Please try again or type your question.`);
      }
      setRecording(false);
    };
    recognizer.onend = () => setRecording(false);
    recognitionRef.current = recognizer;
    try {
      recognizer.start();
      setRecording(true);
    } catch {
      setError("Could not start voice input. Please try again or type your question.");
    }
  }

  function speakReply(reply: string) {
    if (!("speechSynthesis" in window) || !("SpeechSynthesisUtterance" in window)) {
      setError("Spoken replies are not supported in this browser.");
      return;
    }
    window.speechSynthesis.cancel();
    const speech = new SpeechSynthesisUtterance(reply);
    speech.lang = navigator.language || "id-ID";
    window.speechSynthesis.speak(speech);
  }

  async function toggleAutoSpeak() {
    setError("");
    try {
      await db.settings.put({
        id: "autoSpeakReplies",
        key: "autoSpeakReplies",
        value: autoSpeak ? "false" : "true",
      });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save the speech preference.");
    }
  }

  async function runConsultation() {
    setError("");
    setNotice("");
    if (!query.trim()) {
      setError("Describe the purchase you’re considering.");
      return;
    }
    if (priceText.trim() && (!Number.isFinite(price) || price <= 0)) {
      setError("Enter a price above zero, or leave the price blank.");
      return;
    }
    if (loading) {
      setError("Your local money summary is still loading. Try again in a moment.");
      return;
    }
    if (!online) {
      setError("Purchase consultation needs an internet connection. Quick math works offline.");
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const body: ConsultationRequest = {
      ...exactSentPayload,
      query: query.trim(),
    };

    setBusy(true);
    setConsultation(null);
    setCooldownCreated(false);
    try {
      const response = await fetch("/api/consult", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify(body),
      });
      let responseBody: unknown;
      try {
        responseBody = await response.json();
      } catch {
        throw new Error("The consultation service returned an unreadable response.");
      }
      if (!response.ok) {
        const message = typeof responseBody === "object" && responseBody !== null &&
          "error" in responseBody && typeof responseBody.error === "string"
          ? responseBody.error
          : "The consultation could not be completed. Please try again.";
        throw new Error(message);
      }
      if (!isConsultationResult(responseBody)) {
        throw new Error("The consultation response was incomplete. Please try again.");
      }
      setConsultation(responseBody);
      if (autoSpeak && synthesisAvailable) speakReply(responseBody.spokenReply);
    } catch (caught) {
      if (caught instanceof DOMException && caught.name === "AbortError") {
        setError("Consultation cancelled.");
      } else {
        setError(caught instanceof Error ? caught.message : "The consultation could not be completed.");
      }
    } finally {
      setBusy(false);
    }
  }

  function submitConsultation(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void runConsultation();
  }

  async function startCooldown() {
    if (!consultation || consultation.verdict === "buy" || cooldownCreated) return;
    setCooldownBusy(true);
    setError("");
    try {
      const createdAt = Date.now();
      await db.cooldowns.add({
        itemName: query.trim().slice(0, 120),
        price: hasPrice ? price : 0,
        reason: consultation.reasoning,
        verdict: consultation.verdict,
        createdAt,
        expiresAt: createdAt + consultation.cooldownHours * 60 * 60 * 1000,
        status: "cooling",
      });
      setCooldownCreated(true);
      setNotice("Added to On pause.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save this cooldown.");
    } finally {
      setCooldownBusy(false);
    }
  }

  async function markBought(cooldown: Cooldown) {
    if (cooldown.id === undefined) return;
    const actualPrice = cooldown.price || Number(missingPrice[cooldown.id]);
    if (!Number.isFinite(actualPrice) || actualPrice <= 0) {
      setError("Add the purchase price before logging it as an expense.");
      return;
    }
    setError("");
    setNotice("");
    try {
      await db.transaction("rw", [db.cooldowns, db.transactions], async () => {
        await db.transactions.add({
          title: `Bought anyway: ${cooldown.itemName}`,
          amount: actualPrice,
          category: "Shopping",
          type: "expense",
          date: todayLocalISO(),
        });
        await db.cooldowns.update(cooldown.id!, { status: "bought", price: actualPrice });
      });
      setNotice("Logged as bought.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not record this purchase.");
    }
  }

  async function markSkipped(cooldown: Cooldown) {
    if (cooldown.id === undefined) return;
    setError("");
    setNotice("");
    try {
      await db.cooldowns.update(cooldown.id, { status: "skipped" });
      setNotice("Marked as skipped.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not mark this item as skipped.");
    }
  }

  return (
    <>
      <RouteSwitch
        ariaLabel="Check section"
        activeHref="/consult"
        items={[
          { href: "/simulator", label: "Quick math" },
          { href: "/consult", label: "Purchase check" },
        ]}
      />
      <h1 className="text-2xl font-bold tracking-tight text-white mb-3">Purchase check</h1>

      {error && (
        <div className="notice-error space-y-2" role="alert">
          <p className="my-0 flex items-start gap-2"><CircleAlert size={17} className="mt-0.5 shrink-0" />{error}</p>
          <div className="flex flex-wrap gap-2">
            {online && (
              <button
                type="button"
                onClick={() => void runConsultation()}
                className="min-h-[44px] rounded-lg border border-rose-400/40 bg-rose-500/20 px-3 text-xs font-semibold text-rose-100"
              >
                Retry
              </button>
            )}
            <Link
              href="/simulator"
              className="min-h-[44px] inline-flex items-center rounded-lg border border-zinc-700 bg-zinc-900 px-3 text-xs font-semibold text-zinc-100"
            >
              Use Quick math offline
            </Link>
          </div>
        </div>
      )}
      {notice && <div className="notice-success flex items-center gap-2" role="status" aria-live="polite"><CheckCircle2 size={16} />{notice}</div>}

      <div className="consult-layout">
        <div className="consult-main-column">
          <Card className="p-4 space-y-3">
            <form onSubmit={submitConsultation} className="space-y-3">
              <div className="consult-query-wrap mt-0">
                <textarea
                  id="purchase-query"
                  aria-label="What are you thinking of buying?"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  maxLength={500}
                  placeholder="What are you thinking of buying?"
                  rows={2}
                  className="!text-base !min-h-[76px]"
                />
                <button
                  type="button"
                  className={`mic-button !w-[44px] !h-[44px] !top-2 !right-2 ${recording ? "mic-recording" : ""}`}
                  onClick={startVoiceInput}
                  disabled={(!speechAvailable && !recorderAvailable) || busy || transcribing}
                  aria-label={recording ? "Stop voice input" : "Speak your question"}
                >
                  {recording ? <MicOff size={18} /> : <Mic size={18} />}
                </button>
              </div>
              {recording && (
                <div className="speech-hint recording-hint">
                  <span className="recording-dot" /> Listening…
                </div>
              )}
              {transcribing && <div className="speech-hint">Transcribing voice note…</div>}

              <div className="space-y-1">
                <label className="text-xs font-medium text-zinc-300 flex items-center justify-between" htmlFor="purchase-price">
                  <span>Price</span>
                  <span className="text-zinc-400">Optional</span>
                </label>
                <div className="money-input min-h-[44px]">
                  <span>Rp</span>
                  <MoneyTextInput id="purchase-price" value={priceText} onValueChange={setPriceText} placeholder="250.000" />
                </div>
              </div>

              {busy ? (
                <div className="flex gap-2">
                  <div className="flex-1 min-h-[46px] rounded-lg border border-zinc-700 bg-zinc-900 px-4 flex items-center justify-center gap-2 text-sm font-medium text-zinc-200">
                    <span className="button-spinner border-emerald-400/30 border-t-emerald-400" />
                    Thinking it through…
                  </div>
                  <button
                    type="button"
                    onClick={() => abortRef.current?.abort()}
                    className="min-h-[46px] rounded-lg border border-zinc-700 bg-zinc-950 px-4 text-sm font-semibold text-zinc-200"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <Button className="w-full min-h-[46px] text-sm font-bold" disabled={loading || !online}>
                  {online ? "Get a second opinion" : "Needs internet"}
                </Button>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Tone">
                  {personalityOptions.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      className={`min-h-[44px] rounded-lg px-2.5 text-xs font-semibold border transition ${
                        personality === option.value
                          ? "border-[#3b5845] bg-[#1a2a20] text-[#9cdeb8]"
                          : "border-zinc-800 bg-zinc-950 text-zinc-300"
                      }`}
                      onClick={() => void db.settings.put({ id: "activePersonality", key: "activePersonality", value: option.value })}
                      aria-pressed={personality === option.value}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
                <select
                  aria-label="Voice language"
                  value={voiceLang}
                  onChange={(e) => setVoiceLang(e.target.value as "mixed" | "id-ID" | "en-US")}
                  className="min-h-[44px] rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 text-sm text-zinc-200"
                >
                  <option value="mixed">Indo + Eng</option>
                  <option value="id-ID">Indonesian</option>
                  <option value="en-US">English</option>
                </select>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-zinc-800 text-xs text-zinc-400">
                <span>Only your question &amp; totals are sent.</span>
                <button
                  type="button"
                  onClick={() => setShowSentDrawer(true)}
                  className="min-h-[44px] inline-flex items-center gap-1.5 text-[#9cdeb8] font-semibold underline underline-offset-4"
                >
                  <ShieldCheck size={14} /> See what&apos;s sent
                </button>
              </div>
            </form>
          </Card>

          {consultation && (
            <Card className={`verdict-card verdict-${consultation.verdict} space-y-3`} aria-live="polite">
              <div className="verdict-topline">
                <span className={`verdict-badge verdict-badge-${consultation.verdict}`}>
                  {consultation.verdict === "buy" ? <Check size={13} /> : <Pause size={13} />}
                  {consultation.verdict === "buy" ? "BUY" : consultation.verdict === "wait" ? "WAIT" : "SKIP"}
                </span>
                <span className="text-xs text-zinc-300">
                  {personalityOptions.find((option) => option.value === personality)?.label}
                </span>
              </div>

              <h2 className="text-xl font-bold text-white !m-0">{consultation.headline}</h2>

              {purchaseImpact && (
                <div className={`impact-preview impact-${purchaseImpact.newStatus}`}>
                  <Wallet size={17} className="impact-preview-icon" aria-hidden="true" />
                  <div className="impact-preview-copy">
                    <span className="text-xs text-zinc-300">Money impact</span>
                    <strong className="text-sm"><IDR value={purchaseImpact.newFreeCash} /> free cash after</strong>
                    <small className="text-xs text-zinc-300">{formatIDR(purchaseImpact.newSafeDailyAllowance)}/day safe spend</small>
                  </div>
                  {purchaseImpact.opportunityCostDays.length > 0 && (
                    <div className="impact-goal-days">
                      <span>Goal delay</span>
                      <strong>{purchaseImpact.opportunityCostDays.map((goal) => `${goal.days}d`).join(" · ")}</strong>
                    </div>
                  )}
                </div>
              )}

              <p className="text-sm text-zinc-200 leading-relaxed">{consultation.reasoning}</p>

              <div className="verdict-alternative !mt-0">
                <span className="text-xs font-semibold text-zinc-400">Next step</span>
                <p className="text-sm text-zinc-200 mt-1">{consultation.alternative}</p>
              </div>

              <div className="verdict-actions">
                <Button variant="secondary" className="min-h-[44px]" onClick={() => speakReply(consultation.spokenReply)} disabled={!synthesisAvailable}>
                  <AudioLines size={15} /> Speak reply
                </Button>
                {consultation.verdict !== "buy" && !cooldownCreated && (
                  <Button variant="secondary" className="min-h-[44px]" onClick={() => void startCooldown()} disabled={cooldownBusy}>
                    <Clock3 size={15} /> {cooldownBusy ? "Starting…" : `Pause ${consultation.cooldownHours}h`}
                  </Button>
                )}
                {cooldownCreated && <span className="cooldown-confirmed"><Check size={14} /> On pause</span>}
                <label className={`auto-speak-toggle min-h-[44px] ${!synthesisAvailable ? "toggle-disabled" : ""}`}>
                  <input type="checkbox" checked={autoSpeak} onChange={() => void toggleAutoSpeak()} disabled={!synthesisAvailable} />
                  <span className="toggle-track"><i /></span>
                  <span>Auto-speak</span>
                </label>
              </div>
            </Card>
          )}

          {!consultation && purchaseImpact && (
            <Card className={`impact-preview impact-${purchaseImpact.newStatus}`}>
              <Wallet size={17} className="impact-preview-icon" aria-hidden="true" />
              <div className="impact-preview-copy">
                <span className="text-xs text-zinc-300">Local math preview</span>
                <strong className="text-sm"><IDR value={purchaseImpact.newFreeCash} /> free cash after</strong>
                <small className="text-xs text-zinc-300">{formatIDR(purchaseImpact.newSafeDailyAllowance)}/day safe spend</small>
              </div>
              {purchaseImpact.opportunityCostDays.length > 0 && (
                <div className="impact-goal-days">
                  <span>Goal delay</span>
                  <strong>{purchaseImpact.opportunityCostDays.map((goal) => `${goal.days}d`).join(" · ")}</strong>
                </div>
              )}
            </Card>
          )}
        </div>

        <aside className="consult-side-column">
          <Card className="p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-white">On pause</h2>
              <span className="cooldown-count">{activeCooldowns.length}</span>
            </div>
            {activeCooldowns.length === 0 ? (
              <p className="text-sm text-zinc-400">No items on pause right now.</p>
            ) : (
              <div className="cooldown-list">
                {activeCooldowns.map((cooldown) => {
                  const remaining = cooldown.expiresAt - now;
                  const draftPrice = missingPrice[cooldown.id ?? -1] ?? "";
                  return (
                    <article className="cooldown-item" key={cooldown.id}>
                      <div className="cooldown-item-top">
                        <div className="cooldown-item-mark"><Clock3 size={15} /></div>
                        <div className="cooldown-item-title">
                          <strong className="text-sm">{cooldown.itemName}</strong>
                          <span className="text-xs">{cooldown.verdict} · {cooldown.price > 0 ? formatIDR(cooldown.price) : "price not set"}</span>
                        </div>
                      </div>
                      <div className={`cooldown-timer ${remaining <= 0 ? "timer-done" : ""}`}>
                        <span>{remaining <= 0 ? "Ready" : "Time left"}</span>
                        <strong>{now ? formatRemaining(remaining) : "Starting…"}</strong>
                      </div>
                      {cooldown.price <= 0 && (
                        <label className="cooldown-price-field text-xs">
                          <span>Actual purchase price</span>
                          <div className="consult-price-input min-h-[44px]">
                            <b>Rp</b>
                            <MoneyTextInput
                              value={draftPrice}
                              onValueChange={(digits) =>
                                cooldown.id !== undefined &&
                                setMissingPrice((current) => ({ ...current, [cooldown.id!]: digits }))
                              }
                              placeholder="Needed to log"
                            />
                          </div>
                        </label>
                      )}
                      <div className="grid grid-cols-2 gap-2 mt-2.5">
                        <button
                          type="button"
                          className="min-h-[44px] rounded-lg border border-zinc-700 bg-zinc-900 px-2 text-xs font-semibold text-zinc-200 flex items-center justify-center gap-1.5"
                          onClick={() => void markBought(cooldown)}
                        >
                          <Check size={14} /> Bought it
                        </button>
                        <button
                          type="button"
                          className="min-h-[44px] rounded-lg border border-zinc-700 bg-zinc-900 px-2 text-xs font-semibold text-zinc-200 flex items-center justify-center gap-1.5"
                          onClick={() => void markSkipped(cooldown)}
                        >
                          <ShieldCheck size={14} /> Skipped it
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </Card>

          {skippedTotal > 0 && (
            <Card className="saved-money-card">
              <div>
                <span>Money kept</span>
                <strong><IDR value={skippedTotal} /></strong>
                <small>{skippedCooldowns.length} skipped {skippedCooldowns.length === 1 ? "item" : "items"}</small>
              </div>
            </Card>
          )}
        </aside>
      </div>

      {showSentDrawer && (
        <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setShowSentDrawer(false); }}>
          <section className="quick-modal flex flex-col max-h-[90dvh] p-0 overflow-hidden" role="dialog" aria-modal="true" aria-labelledby="sent-payload-title">
            <div className="flex items-center justify-between px-5 pt-4 pb-3 border-b border-zinc-800">
              <h2 id="sent-payload-title" className="text-lg font-semibold text-white">What&apos;s sent to the AI</h2>
              <button
                type="button"
                className="min-w-[44px] min-h-[44px] grid place-items-center rounded-lg border border-zinc-800 text-zinc-300"
                onClick={() => setShowSentDrawer(false)}
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>
            <div className="p-5 overflow-y-auto space-y-3">
              <p className="text-sm text-zinc-300">
                Only this JSON payload is sent to <code>/api/consult</code>. Account names, transaction history, and goal names never leave your device.
              </p>
              <pre className="rounded-lg border border-zinc-800 bg-zinc-950 p-3 text-xs text-zinc-200 overflow-auto max-h-80">
                {JSON.stringify(exactSentPayload, null, 2)}
              </pre>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
