"use client";

import { useLiveQuery } from "dexie-react-hooks";
import {
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Heart,
  Home,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
  UtensilsCrossed,
  Volume2,
} from "lucide-react";
import { useEffect, useMemo, useState, type ChangeEvent } from "react";
import { db, type MenuItem, type Personality, type Warung } from "@/lib/db";
import { formatLocalISO, todayLocalISO } from "@/lib/dates";
import { computeFinancialHealth } from "@/lib/finance";
import { formatCount, formatIDR } from "@/lib/format";
import { useCurrentDate } from "@/lib/use-current-date";
import { IDR, PageHeading } from "@/components/ui";
import type { ScanMenuResponse, ScannedMenuItem } from "@/app/api/scan-menu/route";

type ActiveTab = "scan" | "warungs";

function compressImageToJpeg(file: File, maxWidth = 1280, quality = 0.75): Promise<{ dataUrl: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read the selected image."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Could not decode the selected image."));
      img.onload = () => {
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const width = Math.round(img.width * scale);
        const height = Math.round(img.height * scale);
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Canvas context is unavailable."));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL("image/jpeg", quality);
        resolve({ dataUrl, mimeType: "image/jpeg" });
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

function getAffordabilityBadge(price: number, safeDailyAllowance: number): { label: string; className: string } {
  if (safeDailyAllowance <= 0 || price > safeDailyAllowance) {
    return { label: "Over daily budget", className: "bg-rose-500/15 text-rose-400 border border-rose-500/30" };
  }
  if (price <= safeDailyAllowance * 0.5) {
    return { label: "Great fit", className: "bg-emerald-500/15 text-emerald-400 border border-emerald-500/30" };
  }
  return { label: "Tight fit", className: "bg-amber-500/15 text-amber-400 border border-amber-500/30" };
}

export default function FoodPicker() {
  const today = useCurrentDate();
  const [activeTab, setActiveTab] = useState<ActiveTab>("warungs");

  const accounts = useLiveQuery(() => db.accounts.toArray(), [], []);
  const bills = useLiveQuery(() => db.bills.toArray(), [], []);
  const debts = useLiveQuery(() => db.debts.toArray(), [], []);
  const incomeSchedule = useLiveQuery(() => db.incomeSchedule.toArray(), [], []);
  const settings = useLiveQuery(() => db.settings.toArray(), [], []);
  const warungs = useLiveQuery(() => db.warungs.orderBy("updatedAt").reverse().toArray(), [], []);
  const menuItems = useLiveQuery(() => db.menuItems.toArray(), [], []);

  const summary = useMemo(
    () =>
      today
        ? computeFinancialHealth(accounts, bills, debts, [], incomeSchedule, today)
        : {
            totalCash: 0,
            unpaidBillsTotal: 0,
            urgentBillsTotal: 0,
            monthlyDebtTotal: 0,
            freeCash: 0,
            daysUntilNextIncome: 30,
            safeDailyAllowance: 0,
            status: "green" as const,
          },
    [accounts, bills, debts, incomeSchedule, today],
  );

  const personality = (settings.find((s) => s.key === "activePersonality")?.value as Personality | undefined) ?? "honest";
  const safeDailyAllowance = Math.max(0, Math.round(summary.safeDailyAllowance));

  useEffect(() => {
    return () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  // Tab 1: Scan Menu state
  const [previewUrl, setPreviewUrl] = useState<string>("");
  const [imageMimeType, setImageMimeType] = useState<string>("image/jpeg");
  const [isScanning, setIsScanning] = useState(false);
  const [scanError, setScanError] = useState<string>("");
  const [scanResult, setScanResult] = useState<ScanMenuResponse | null>(null);
  const [editableItems, setEditableItems] = useState<ScannedMenuItem[]>([]);
  const [warungNameInput, setWarungNameInput] = useState<string>("");
  const [statusMessage, setStatusMessage] = useState<string>("");

  // Tab 2: My Warungs state
  const [maxPriceFilter, setMaxPriceFilter] = useState<number>(0);
  const [categoryFilter, setCategoryFilter] = useState<string>("All");
  const [pickedMeal, setPickedMeal] = useState<{ item: MenuItem; warung?: Warung } | null>(null);
  const [expandedWarungIds, setExpandedWarungIds] = useState<Record<number, boolean>>({});
  const [newWarungName, setNewWarungName] = useState("");
  const [newWarungLocation, setNewWarungLocation] = useState("");
  const [newWarungCategory, setNewWarungCategory] = useState("Warteg");
  const [addingItemForWarung, setAddingItemForWarung] = useState<number | null>(null);
  const [newItemName, setNewItemName] = useState("");
  const [newItemPrice, setNewItemPrice] = useState("");

  const effectiveMaxPrice = maxPriceFilter > 0 ? maxPriceFilter : safeDailyAllowance || 50_000;

  const categories = useMemo(() => {
    const set = new Set<string>(["All"]);
    for (const w of warungs) {
      if (w.category) set.add(w.category);
    }
    return Array.from(set);
  }, [warungs]);

  async function handleImageChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setScanError("");
    setStatusMessage("");
    setScanResult(null);
    try {
      const compressed = await compressImageToJpeg(file, 1280, 0.75);
      setPreviewUrl(compressed.dataUrl);
      setImageMimeType(compressed.mimeType);
    } catch (error) {
      setScanError(error instanceof Error ? error.message : "Could not process the image.");
    }
  }

  async function handleScanMenu() {
    if (!previewUrl) {
      setScanError("Please select or capture a menu photo first.");
      return;
    }
    setIsScanning(true);
    setScanError("");
    setStatusMessage("");
    try {
      const response = await fetch("/api/scan-menu", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imageBase64: previewUrl,
          mimeType: imageMimeType,
          dailyBudget: safeDailyAllowance,
          personality,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        setScanError(typeof data?.error === "string" ? data.error : "Menu scan failed.");
        return;
      }
      const result = data as ScanMenuResponse;
      setScanResult(result);
      setEditableItems(result.items ?? []);
      setWarungNameInput(result.warungNameGuess || "Scanned Warung");
    } catch {
      setScanError("Network error while scanning menu. Please try again.");
    } finally {
      setIsScanning(false);
    }
  }

  function handleSpeakReply(text: string) {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "id-ID";
    window.speechSynthesis.speak(utterance);
  }

  async function handleOrderItem(name: string, price: number, warungName?: string) {
    await db.transactions.add({
      title: name,
      amount: Math.max(0, Math.round(price)),
      category: "Food",
      type: "expense",
      date: today ? formatLocalISO(today) : todayLocalISO(),
      note: warungName ? `Ordered from ${warungName}` : "Logged from Food Picker",
    });
    setStatusMessage(`Logged "${name}" (${formatIDR(price)}) to Food expenses.`);
  }

  async function handleSaveScannedMenu() {
    if (editableItems.length === 0) return;
    const name = warungNameInput.trim() || "Scanned Warung";
    const warungId = await db.warungs.add({
      name,
      category: "Scanned",
      updatedAt: Date.now(),
    });
    await db.menuItems.bulkAdd(
      editableItems.map((item) => ({
        warungId: warungId!,
        name: item.name.trim() || "Menu Item",
        price: Math.max(0, Math.round(Number(item.price) || 0)),
        category: "Scanned",
        isFavorite: false,
        note: item.note,
      })),
    );
    setStatusMessage(`Saved "${name}" with ${editableItems.length} items to My Warungs.`);
  }

  function handlePickMyMeal() {
    const warungMap = new Map(warungs.map((w) => [w.id, w]));
    const candidates = menuItems.filter((item) => {
      if (item.price > effectiveMaxPrice) return false;
      if (categoryFilter !== "All") {
        const w = warungMap.get(item.warungId);
        if (w?.category !== categoryFilter && item.category !== categoryFilter) return false;
      }
      return true;
    });

    if (candidates.length === 0) {
      setPickedMeal(null);
      setStatusMessage("No saved menu items fit that budget/category filter.");
      return;
    }

    const favorites = candidates.filter((c) => c.isFavorite);
    const pool = favorites.length > 0 && Math.random() < 0.6 ? favorites : candidates;
    const chosen = pool[Math.floor(Math.random() * pool.length)];
    setPickedMeal({ item: chosen, warung: warungMap.get(chosen.warungId) });
    setStatusMessage("");
  }

  async function handleAddWarung() {
    if (!newWarungName.trim()) return;
    const id = await db.warungs.add({
      name: newWarungName.trim(),
      location: newWarungLocation.trim() || undefined,
      category: newWarungCategory.trim() || "Warteg",
      updatedAt: Date.now(),
    });
    setNewWarungName("");
    setNewWarungLocation("");
    if (id) setExpandedWarungIds((prev) => ({ ...prev, [id]: true }));
  }

  async function handleDeleteWarung(warungId: number) {
    await db.transaction("rw", [db.warungs, db.menuItems], async () => {
      await db.menuItems.where("warungId").equals(warungId).delete();
      await db.warungs.delete(warungId);
    });
  }

  async function handleAddMenuItem(warungId: number, category?: string) {
    const price = Number(newItemPrice);
    if (!newItemName.trim() || !Number.isFinite(price) || price <= 0) return;
    await db.menuItems.add({
      warungId,
      name: newItemName.trim(),
      price: Math.round(price),
      category,
      isFavorite: false,
    });
    await db.warungs.update(warungId, { updatedAt: Date.now() });
    setNewItemName("");
    setNewItemPrice("");
    setAddingItemForWarung(null);
  }

  async function handleToggleFavorite(item: MenuItem) {
    if (!item.id) return;
    await db.menuItems.update(item.id, { isFavorite: !item.isFavorite });
  }

  async function handleDeleteMenuItem(itemId?: number) {
    if (!itemId) return;
    await db.menuItems.delete(itemId);
  }

  return (
    <div className="space-y-6">
      <PageHeading
        eyebrow="EAT SMART"
        title="Food Picker & Menu Scanner"
        description="Find the best value meal without breaking your daily allowance."
        action={
          <div className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-4 py-1.5 text-sm font-medium text-emerald-300">
            Safe Daily: <strong><IDR value={safeDailyAllowance} /></strong>
          </div>
        }
      />

      <div className="flex gap-2 border-b border-zinc-800 pb-2">
        <button
          type="button"
          onClick={() => setActiveTab("warungs")}
          className={`rounded-lg px-4 py-2 text-sm font-medium transition ${
            activeTab === "warungs" ? "bg-emerald-500 text-zinc-950" : "bg-zinc-900 text-zinc-300 hover:bg-zinc-800"
          }`}
        >
          My Warungs ({warungs.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("scan")}
          className={`rounded-lg px-4 py-2 text-sm font-medium transition ${
            activeTab === "scan" ? "bg-emerald-500 text-zinc-950" : "bg-zinc-900 text-zinc-300 hover:bg-zinc-800"
          }`}
        >
          Scan Menu (Vision)
        </button>
      </div>

      {statusMessage && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200 flex items-center gap-2">
          <Check size={16} />
          <span>{statusMessage}</span>
        </div>
      )}

      {activeTab === "scan" && (
        <div className="space-y-5">
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 space-y-4">
            <label className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-zinc-700 bg-zinc-950/60 p-6 text-center cursor-pointer hover:border-emerald-500/50 transition">
              <Camera className="text-emerald-400" size={28} />
              <span className="text-sm font-medium text-zinc-200">
                Tap to take a menu photo or upload an image
              </span>
              <span className="text-xs text-zinc-500">
                Compressed client-side (max 1280px JPEG) • Never stored unless you save
              </span>
              <input
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handleImageChange}
                className="hidden"
              />
            </label>

            {previewUrl && (
              <div className="space-y-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={previewUrl}
                  alt="Selected menu preview"
                  className="max-h-72 w-full rounded-xl object-contain bg-zinc-950 border border-zinc-800"
                />
                <button
                  type="button"
                  onClick={handleScanMenu}
                  disabled={isScanning}
                  className="w-full rounded-xl bg-emerald-500 px-4 py-3 text-sm font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  <Sparkles size={16} />
                  {isScanning ? "Scanning Menu..." : "Scan & Pick Best Value"}
                </button>
              </div>
            )}

            {scanError && (
              <div role="alert" className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
                {scanError}
              </div>
            )}
          </div>

          {scanResult && (
            <div className="space-y-4">
              <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-emerald-300">
                    Best Value
                  </span>
                  <span
                    className={`rounded-full px-3 py-0.5 text-xs font-medium ${
                      getAffordabilityBadge(scanResult.bestPick.price, safeDailyAllowance).className
                    }`}
                  >
                    {getAffordabilityBadge(scanResult.bestPick.price, safeDailyAllowance).label}
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-4">
                  <h2 className="text-xl font-bold text-white">{scanResult.bestPick.name}</h2>
                  <span className="text-lg font-bold text-emerald-300">
                    {formatIDR(scanResult.bestPick.price)}
                  </span>
                </div>
                <p className="text-sm text-zinc-200">{scanResult.bestPick.reason}</p>
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      handleOrderItem(scanResult.bestPick.name, scanResult.bestPick.price, warungNameInput)
                    }
                    className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
                  >
                    I Ordered This
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSpeakReply(scanResult.spokenReply)}
                    className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 flex items-center gap-1.5"
                  >
                    <Volume2 size={14} />
                    Speak Reply
                  </button>
                </div>
              </div>

              <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-4 flex items-start gap-3">
                <Home className="text-amber-400 shrink-0 mt-0.5" size={18} />
                <div className="text-sm">
                  <div className="font-semibold text-zinc-200">Eat at Home Alternative</div>
                  <p className="text-zinc-400">{scanResult.eatAtHomeAlternative}</p>
                </div>
              </div>

              <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <input
                    type="text"
                    value={warungNameInput}
                    onChange={(e) => setWarungNameInput(e.target.value)}
                    placeholder="Warung name"
                    className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-sm font-medium text-white"
                  />
                  <button
                    type="button"
                    onClick={handleSaveScannedMenu}
                    className="rounded-lg bg-zinc-100 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-white flex items-center gap-1.5"
                  >
                    <Save size={14} />
                    Save Menu to My Warungs
                  </button>
                </div>

                <div className="space-y-2">
                  {editableItems.map((item, idx) => (
                    <div
                      key={`${idx}-${item.valueScore}`}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-zinc-950/70 p-3"
                    >
                      <div className="flex flex-1 flex-wrap items-center gap-2 min-w-[200px]">
                        <input
                          type="text"
                          value={item.name}
                          onChange={(e) => {
                            const next = [...editableItems];
                            next[idx] = { ...next[idx], name: e.target.value };
                            setEditableItems(next);
                          }}
                          className="flex-1 min-w-[140px] rounded border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-sm text-white"
                        />
                        <input
                          type="number"
                          value={item.price}
                          onChange={(e) => {
                            const next = [...editableItems];
                            next[idx] = { ...next[idx], price: Number(e.target.value) || 0 };
                            setEditableItems(next);
                          }}
                          className="w-28 rounded border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-sm text-white"
                        />
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs uppercase tracking-wide text-zinc-400">{item.valueScore}</span>
                        <button
                          type="button"
                          onClick={() => handleOrderItem(item.name, item.price, warungNameInput)}
                          className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20"
                        >
                          I Ordered This
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {activeTab === "warungs" && (
        <div className="space-y-6">
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-white">Pick My Meal (Offline)</h2>
                <p className="text-xs text-zinc-400">
                  Deterministic picker using your saved warungs within {formatIDR(effectiveMaxPrice)}.
                </p>
              </div>
              <button
                type="button"
                onClick={handlePickMyMeal}
                className="rounded-xl bg-emerald-500 px-4 py-2 text-sm font-semibold text-zinc-950 hover:bg-emerald-400 flex items-center gap-2"
              >
                <RefreshCw size={15} />
                Pick My Meal
              </button>
            </div>

            <div className="flex flex-wrap gap-2">
              {[15_000, 25_000, safeDailyAllowance].filter((v, idx, arr) => v > 0 && arr.indexOf(v) === idx).map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => setMaxPriceFilter(chip)}
                  className={`rounded-full px-3 py-1 text-xs font-medium border transition ${
                    effectiveMaxPrice === chip
                      ? "border-emerald-500 bg-emerald-500/20 text-emerald-200"
                      : "border-zinc-700 bg-zinc-950 text-zinc-300 hover:border-zinc-500"
                  }`}
                >
                  ≤ {formatIDR(chip)}
                </button>
              ))}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-xs text-zinc-400 space-y-1">
                <span>Max price: {formatIDR(effectiveMaxPrice)}</span>
                <input
                  type="range"
                  min={5000}
                  max={Math.max(50000, safeDailyAllowance * 2)}
                  step={1000}
                  value={effectiveMaxPrice}
                  onChange={(e) => setMaxPriceFilter(Number(e.target.value))}
                  className="w-full accent-emerald-500"
                />
              </label>
              <label className="text-xs text-zinc-400 space-y-1">
                <span>Category</span>
                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-sm text-white"
                >
                  {categories.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {pickedMeal && (
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-xs text-emerald-300 font-medium">
                    {pickedMeal.warung?.name ?? "Saved Warung"}
                  </div>
                  <div className="text-lg font-bold text-white">{pickedMeal.item.name}</div>
                  <div className="text-sm text-emerald-200">{formatIDR(pickedMeal.item.price)}</div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    handleOrderItem(pickedMeal.item.name, pickedMeal.item.price, pickedMeal.warung?.name)
                  }
                  className="rounded-lg bg-emerald-500 px-3 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
                >
                  Log Meal
                </button>
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 space-y-3">
            <h3 className="text-sm font-semibold text-zinc-200">Add a Warung</h3>
            <div className="grid gap-2 sm:grid-cols-4">
              <input
                type="text"
                placeholder="Warung name"
                value={newWarungName}
                onChange={(e) => setNewWarungName(e.target.value)}
                className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-white"
              />
              <input
                type="text"
                placeholder="Location (optional)"
                value={newWarungLocation}
                onChange={(e) => setNewWarungLocation(e.target.value)}
                className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-white"
              />
              <input
                type="text"
                placeholder="Category"
                value={newWarungCategory}
                onChange={(e) => setNewWarungCategory(e.target.value)}
                className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-white"
              />
              <button
                type="button"
                onClick={handleAddWarung}
                className="rounded-lg bg-zinc-100 px-3 py-2 text-sm font-semibold text-zinc-950 hover:bg-white flex items-center justify-center gap-1.5"
              >
                <Plus size={15} />
                Add Warung
              </button>
            </div>
          </div>

          <div className="space-y-3">
            {warungs.map((warung) => {
              const items = menuItems.filter((item) => item.warungId === warung.id);
              const isExpanded = Boolean(warung.id && expandedWarungIds[warung.id]);
              return (
                <div key={warung.id} className="rounded-2xl border border-zinc-800 bg-zinc-900/60 overflow-hidden">
                  <div className="flex items-center justify-between gap-3 p-4">
                    <button
                      type="button"
                      onClick={() =>
                        warung.id &&
                        setExpandedWarungIds((prev) => ({ ...prev, [warung.id!]: !prev[warung.id!] }))
                      }
                      className="flex flex-1 items-center justify-between text-left"
                    >
                      <div>
                        <div className="font-semibold text-white">{warung.name}</div>
                        <div className="text-xs text-zinc-400">
                          {warung.category}
                          {warung.location ? ` • ${warung.location}` : ""} • {formatCount(items.length, "item")}
                        </div>
                      </div>
                      {isExpanded ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                    </button>
                    <button
                      type="button"
                      onClick={() => warung.id && handleDeleteWarung(warung.id)}
                      aria-label={`Delete ${warung.name}`}
                      className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-800 hover:text-rose-400"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>

                  {isExpanded && (
                    <div className="border-t border-zinc-800 bg-zinc-950/50 p-4 space-y-2">
                      {items.map((item) => (
                        <div
                          key={item.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-800/80 bg-zinc-900/60 px-3 py-2"
                        >
                          <div>
                            <div className="text-sm font-medium text-white">{item.name}</div>
                            <div className="text-xs text-emerald-400">{formatIDR(item.price)}</div>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleToggleFavorite(item)}
                              aria-label="Toggle favorite"
                              className={`rounded-lg p-1.5 ${
                                item.isFavorite ? "text-rose-400" : "text-zinc-500 hover:text-zinc-300"
                              }`}
                            >
                              <Heart size={15} fill={item.isFavorite ? "currentColor" : "none"} />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleOrderItem(item.name, item.price, warung.name)}
                              className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20"
                            >
                              Log Meal
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteMenuItem(item.id)}
                              aria-label={`Delete ${item.name}`}
                              className="rounded-lg p-1.5 text-zinc-500 hover:text-rose-400"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>
                      ))}

                      {addingItemForWarung === warung.id ? (
                        <div className="flex flex-wrap gap-2 pt-2">
                          <input
                            type="text"
                            placeholder="Item name"
                            value={newItemName}
                            onChange={(e) => setNewItemName(e.target.value)}
                            className="flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-sm text-white"
                          />
                          <input
                            type="number"
                            placeholder="Price (IDR)"
                            value={newItemPrice}
                            onChange={(e) => setNewItemPrice(e.target.value)}
                            className="w-32 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-sm text-white"
                          />
                          <button
                            type="button"
                            onClick={() => warung.id && handleAddMenuItem(warung.id, warung.category)}
                            className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-zinc-950"
                          >
                            Save
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setAddingItemForWarung(warung.id ?? null)}
                          className="text-xs font-medium text-emerald-400 hover:text-emerald-300 flex items-center gap-1 pt-1"
                        >
                          <Plus size={14} />
                          Add menu item
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
