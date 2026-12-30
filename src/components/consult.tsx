"use client";

import { useEffect, useMemo, useRef, useState, startTransition } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import {
  AudioLines,
  Check,
  Clock3,
  Mic,
  MicOff,
  MessageCircle,
  Pause,
  ShieldCheck,
  Sparkles,
  Wallet,
} from "lucide-react";
import { Button, Card, EmptyState, IDR, MoneyTextInput, PageHeading } from "@/components/ui";
import { db } from "@/lib/db";
import type { Cooldown, Personality } from "@/lib/db";
import { todayLocalISO } from "@/lib/dates";
import type { ConsultationRequest, ConsultationResult } from "@/lib/consultation";
import { computeFinancialHealth, simulatePurchaseAffordability } from "@/lib/finance";
import { formatIDR } from "@/lib/format";
import { useCurrentDate } from "@/lib/use-current-date";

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

const personalityOptions: { value: Personality; label: string; short: string; description: string }[] = [
  { value: "roast", label: "Straight Talk", short: "Direct", description: "A candid friend guarding your wallet." },
  { value: "honest", label: "Honest Friend", short: "Honest", description: "Practical advice, no fluff." },
  { value: "coach", label: "Calm Coach", short: "Coach", description: "Gentle perspective, long-term focus." },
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
  const skippedTotal = skippedCooldowns
    .reduce((sum, cooldown) => sum + cooldown.price, 0);
  const loading = accounts === undefined || bills === undefined || debts === undefined ||
    goals === undefined || income === undefined || settings === undefined || cooldowns === undefined || today === null;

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

      const candidateTypes = [
        "audio/mp4",
        "audio/webm;codecs=opus",
        "audio/webm",
        "audio/ogg;codecs=opus",
        "audio/aac",
      ];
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
        setError("Microphone access was denied. Allow microphone access in Safari/browser settings or type your question.");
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

  async function submitConsultation(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    if (!query.trim()) {
      setError("Tell your money buddy what you’re thinking about buying.");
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
    const body: ConsultationRequest = {
      query: query.trim(),
      personality,
      financialSummary: summary,
      ...(impact ? { purchaseImpact: impact } : {}),
    };

    setBusy(true);
    setConsultation(null);
    setCooldownCreated(false);
    try {
      const response = await fetch("/api/consult", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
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
      setError(caught instanceof Error ? caught.message : "The consultation could not be completed.");
    } finally {
      setBusy(false);
    }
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
      setNotice("Cooldown started. Give the decision a little room to breathe.");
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
      setNotice("Purchase logged in your local transaction history.");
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
      setNotice(`${formatIDR(cooldown.price)} stays in your pocket. Nice call.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not mark this item as skipped.");
    }
  }

  return (
    <>
      <PageHeading
        eyebrow="A PAUSE BEFORE THE PAY BUTTON"
        title="Talk it through."
        description="A thoughtful second opinion, using only your local money summary."
      />
      {error && <div className="notice-error consult-error" role="alert">{error}</div>}
      {notice && <div className="notice-success consult-notice" role="status">{notice}</div>}

      <div className="consult-layout">
        <div className="consult-main-column">
          <Card className="consult-input-card">
            <div className="consult-card-title">
              <div className="consult-mark"><MessageCircle size={18} /></div>
              <div><div className="eyebrow">PURCHASE CHECK</div><h2>What’s on your mind?</h2></div>
              <button
                type="button"
                onClick={() => setShowSentDrawer(true)}
                className="local-summary-mark cursor-pointer hover:border-emerald-500/50"
              >
                <ShieldCheck size={14} /> See what’s sent
              </button>
            </div>
            <p className="consult-intro">Ask about a purchase, a splurge, or anything you’re hesitating on. This is a judgment-free pause.</p>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-zinc-950/60 px-3 py-2">
              <span className="text-[11px] font-semibold text-zinc-400">TONE</span>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Consultation personality">
                {personalityOptions.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                      personality === option.value
                        ? "bg-emerald-500 text-zinc-950 font-semibold"
                        : "bg-zinc-900 text-zinc-300 hover:bg-zinc-800"
                    }`}
                    onClick={() => void db.settings.put({ id: "activePersonality", key: "activePersonality", value: option.value }).catch((caught: unknown) => {
                      setError(caught instanceof Error ? caught.message : "Could not save your personality.");
                    })}
                    aria-pressed={personality === option.value}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
            <form onSubmit={(event) => void submitConsultation(event)}>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label className="consult-query-label mb-0" htmlFor="purchase-query">Tell me what you’re thinking of buying</label>
                <select
                  aria-label="Voice language"
                  value={voiceLang}
                  onChange={(e) => setVoiceLang(e.target.value as "mixed" | "id-ID" | "en-US")}
                  className="rounded border border-zinc-700 bg-zinc-950 px-2 py-0.5 text-[11px] text-zinc-300"
                >
                  <option value="mixed">Indo + Eng</option>
                  <option value="id-ID">Indonesian</option>
                  <option value="en-US">English</option>
                </select>
              </div>
              <div className="consult-query-wrap">
                <textarea
                  id="purchase-query"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  maxLength={500}
                  placeholder="“I’ve been eyeing a new pair of headphones…”"
                  rows={3}
                />
                <button
                  type="button"
                  className={`mic-button ${recording ? "mic-recording" : ""}`}
                  onClick={startVoiceInput}
                  disabled={(!speechAvailable && !recorderAvailable) || busy || transcribing}
                  title={speechAvailable || recorderAvailable ? (recording ? "Stop voice input" : "Speak your question") : "Voice input is not supported here"}
                  aria-label={recording ? "Stop voice input" : speechAvailable || recorderAvailable ? "Speak your question" : "Voice input is not supported"}
                >
                  {recording ? <MicOff size={17} /> : <Mic size={17} />}
                </button>
              </div>
              {!speechAvailable && !recorderAvailable && <div className="speech-hint">Voice input isn’t supported in this browser — typing works just as well.</div>}
              {recording && <div className="speech-hint recording-hint"><span className="recording-dot" /> Listening… speak naturally in Indonesian or English{!speechAvailable ? " (tap mic to stop, max 30s)" : ""}.</div>}
              {transcribing && <div className="speech-hint">Transcribing your voice note…</div>}
              <div className="consult-price-and-action">
                <label className="consult-price-label" htmlFor="purchase-price">Price <span>OPTIONAL</span>
                  <div className="consult-price-input"><b>Rp</b><MoneyTextInput id="purchase-price" value={priceText} onValueChange={setPriceText} placeholder="250.000" /></div>
                </label>
                <Button className="consult-submit" disabled={busy || loading}>
                  {busy ? <><span className="button-spinner" /> Thinking it through…</> : <><Sparkles size={15} /> Ask Spend Buddy</>}
                </Button>
              </div>
              <div className="consult-privacy"><span className="live-dot" /> Your question text and calculated money summary are sent to the AI. Transaction history stays here.</div>
            </form>
          </Card>

          {consultation && <Card className={`verdict-card verdict-${consultation.verdict}`} aria-live="polite">
            <div className="verdict-topline">
              <span className={`verdict-badge verdict-badge-${consultation.verdict}`}>
                {consultation.verdict === "buy" ? <Check size={13} /> : <Pause size={13} />}
                {consultation.verdict === "buy" ? "BUY" : consultation.verdict === "wait" ? "WAIT" : "SKIP"}
              </span>
              <span className="verdict-personality">{personalityOptions.find((option) => option.value === personality)?.label}</span>
              <span className="gemini-note"><Sparkles size={12} /> Gemini · {health.status.toUpperCase()}</span>
            </div>
            <h2>{consultation.headline}</h2>
            {purchaseImpact && (
              <div className={`impact-preview impact-${purchaseImpact.newStatus} my-3`}>
                <div className="impact-preview-icon"><Wallet size={16} /></div>
                <div className="impact-preview-copy">
                  <span>MONEY IMPACT</span>
                  <strong><IDR value={purchaseImpact.newFreeCash} /> free cash after this</strong>
                  <small>{formatIDR(purchaseImpact.newSafeDailyAllowance)}/day safe spend</small>
                </div>
                {purchaseImpact.opportunityCostDays.length > 0 && <div className="impact-goal-days"><span>GOAL DELAY</span><strong>{purchaseImpact.opportunityCostDays.map((goal) => `${goal.days}d`).join(" · ")}</strong></div>}
              </div>
            )}
            <p className="verdict-reasoning">{consultation.reasoning}</p>
            <div className="verdict-alternative"><span>NEXT STEP</span><p>{consultation.alternative}</p></div>
            <div className="verdict-actions">
              <Button variant="secondary" onClick={() => speakReply(consultation.spokenReply)} disabled={!synthesisAvailable}>
                <AudioLines size={15} /> Speak reply
              </Button>
              {consultation.verdict !== "buy" && !cooldownCreated && <Button onClick={() => void startCooldown()} disabled={cooldownBusy}>
                <Clock3 size={15} /> {cooldownBusy ? "Starting…" : `Start ${consultation.cooldownHours}h cooldown`}
              </Button>}
              {cooldownCreated && <span className="cooldown-confirmed"><Check size={14} /> Cooldown started</span>}
              <label className={`auto-speak-toggle ${!synthesisAvailable ? "toggle-disabled" : ""}`}>
                <input type="checkbox" checked={autoSpeak} onChange={() => void toggleAutoSpeak()} disabled={!synthesisAvailable} />
                <span className="toggle-track"><i /></span>
                <span>Auto-speak replies</span>
              </label>
            </div>
          </Card>}

          {!consultation && purchaseImpact && <Card className={`impact-preview impact-${purchaseImpact.newStatus}`}>
            <div className="impact-preview-icon"><Wallet size={16} /></div>
            <div className="impact-preview-copy">
              <span>LOCAL MATH PREVIEW</span>
              <strong><IDR value={purchaseImpact.newFreeCash} /> free cash after this</strong>
              <small>{formatIDR(purchaseImpact.newSafeDailyAllowance)} safe daily spend · {purchaseImpact.newStatus.toUpperCase()}</small>
            </div>
            {purchaseImpact.opportunityCostDays.length > 0 && <div className="impact-goal-days"><span>GOAL DELAY</span><strong>{purchaseImpact.opportunityCostDays.map((goal) => `${goal.days}d`).join(" · ")}</strong></div>}
          </Card>}
        </div>

        <aside className="consult-side-column">
          <Card className="cooldowns-card">
            <div className="cooldowns-header">
              <div><div className="eyebrow">LET IT BREATHE</div><h2>On pause</h2></div>
              <span className="cooldown-count">{activeCooldowns.length}</span>
            </div>
            <p className="cooldowns-description">A little space between wanting and buying.</p>
            {activeCooldowns.length === 0 ? (
              <EmptyState title="No active cooldowns" body="Items you choose to wait on will show up here." />
            ) : (
              <div className="cooldown-list">
                {activeCooldowns.map((cooldown) => {
                  const remaining = cooldown.expiresAt - now;
                  const draftPrice = missingPrice[cooldown.id ?? -1] ?? "";
                  return <article className="cooldown-item" key={cooldown.id}>
                    <div className="cooldown-item-top">
                      <div className="cooldown-item-mark"><Clock3 size={15} /></div>
                      <div className="cooldown-item-title"><strong>{cooldown.itemName}</strong><span>{cooldown.verdict} recommendation · {cooldown.price > 0 ? formatIDR(cooldown.price) : "price not set"}</span></div>
                    </div>
                    <div className={`cooldown-timer ${remaining <= 0 ? "timer-done" : ""}`}>
                      <span>{remaining <= 0 ? "COOLDOWN FINISHED" : "TIME TO THINK"}</span>
                      <strong>{now ? formatRemaining(remaining) : "Starting…"}</strong>
                    </div>
                    {cooldown.reason && <p className="cooldown-reason">{cooldown.reason}</p>}
                    {cooldown.price <= 0 && <label className="cooldown-price-field">Actual purchase price
                      <div className="consult-price-input"><b>Rp</b><input type="number" min="1" inputMode="numeric" value={draftPrice} onChange={(event) => cooldown.id !== undefined && setMissingPrice((current) => ({ ...current, [cooldown.id!]: event.target.value }))} placeholder="Needed to log an expense" /></div>
                    </label>}
                    <div className="cooldown-actions">
                      <button className="cooldown-bought-button" onClick={() => void markBought(cooldown)}><Check size={13} /> Bought it</button>
                      <button className="cooldown-saved-button" onClick={() => void markSkipped(cooldown)}><ShieldCheck size={13} /> Skipped it</button>
                    </div>
                  </article>;
                })}
              </div>
            )}
          </Card>
          {skippedTotal > 0 && (
            <Card className="saved-money-card">
              <div className="saved-money-icon"><ShieldCheck size={18} /></div>
              <div><span>MONEY YOU KEPT</span><strong><IDR value={skippedTotal} /></strong><small>{skippedCooldowns.length} thoughtful {skippedCooldowns.length === 1 ? "decision" : "decisions"}</small></div>
              <div className="saved-spark">✳</div>
            </Card>
          )}
          <div className="consult-local-note"><ShieldCheck size={14} /> Transaction history and account names are never sent to the AI. Only your question text and computed account, bill, debt, and goal totals are shared for this consultation.</div>
        </aside>
      </div>

      {showSentDrawer && (
        <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setShowSentDrawer(false); }}>
          <section className="quick-modal" role="dialog" aria-modal="true" aria-labelledby="sent-payload-title">
            <div className="modal-heading">
              <div><div className="eyebrow">PRIVACY PREVIEW</div><h2 id="sent-payload-title">What’s sent to the AI</h2></div>
              <button className="button button-ghost" onClick={() => setShowSentDrawer(false)}>Close</button>
            </div>
            <p className="text-xs text-zinc-400 mb-3">Only this payload is sent to <code>/api/consult</code>. Account names, transaction logs, and goal names never leave your device.</p>
            <pre className="rounded-lg border border-zinc-800 bg-zinc-950 p-3 text-[11px] text-zinc-200 overflow-auto max-h-80">
              {JSON.stringify(
                {
                  query: query.trim() || "(your question text)",
                  personality,
                  financialSummary: {
                    totalCash: health.totalCash,
                    freeCash: health.freeCash,
                    safeDailyAllowance: health.safeDailyAllowance,
                    status: health.status,
                    unpaidBillsTotal: health.unpaidBillsTotal,
                    monthlyDebtTotal: health.monthlyDebtTotal,
                    daysUntilNextIncome: health.daysUntilNextIncome,
                    activeGoalsCount: (goals ?? []).filter((g) => g.targetAmount > g.savedAmount).length,
                  },
                  ...(hasPrice && purchaseImpact ? { purchaseImpact } : {}),
                },
                null,
                2,
              )}
            </pre>
          </section>
        </div>
      )}
    </>
  );
}
