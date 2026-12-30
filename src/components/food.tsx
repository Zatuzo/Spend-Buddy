"use client";

import { useLiveQuery } from "dexie-react-hooks";
import {
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  CircleAlert,
  Heart,
  Home,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  Volume2,
  WifiOff,
  X,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { db, type MenuItem, type Personality, type Warung } from "@/lib/db";
import { formatLocalISO, todayLocalISO } from "@/lib/dates";
import { computeFinancialHealth } from "@/lib/finance";
import { formatCount, formatIDR } from "@/lib/format";
import { useCurrentDate } from "@/lib/use-current-date";
import { useOnlineStatus } from "@/lib/use-online";
import { IDR, MoneyTextInput } from "@/components/ui";
import type { ScanMenuResponse, ScannedMenuItem } from "@/app/api/scan-menu/route";

type ActiveTab = "warungs" | "scan";
type PriceMode = "15000" | "25000" | "50000" | "daily" | "custom";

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

function getAffordabilityBadge(price: number, safeDailyAllowance: number): { label: string; className: string; icon: LucideIcon } {
  if (safeDailyAllowance <= 0 || price > safeDailyAllowance) {
    return { label: "Over daily budget", className: "bg-rose-500/15 text-rose-300 border border-rose-500/30", icon: CircleAlert };
  }
  if (price <= safeDailyAllowance * 0.5) {
    return { label: "Great fit", className: "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30", icon: Check };
  }
  return { label: "Tight fit", className: "bg-amber-500/15 text-amber-300 border border-amber-500/30", icon: CircleAlert };
}

export default function FoodPicker() {
  const today = useCurrentDate();
  const online = useOnlineStatus();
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

  // Scan Menu state
  const [previewUrl, setPreviewUrl] = useState<string>("");
  const [imageMimeType, setImageMimeType] = useState<string>("image/jpeg");
  const [isScanning, setIsScanning] = useState(false);
  const [scanError, setScanError] = useState<string>("");
  const [scanResult, setScanResult] = useState<ScanMenuResponse | null>(null);
  const [editableItems, setEditableItems] = useState<ScannedMenuItem[]>([]);
  const [warungNameInput, setWarungNameInput] = useState<string>("");
  const [statusMessage, setStatusMessage] = useState<string>("");
  const scanAbortRef = useRef<AbortController | null>(null);

  // My Warungs state
  const [priceMode, setPriceMode] = useState<PriceMode>("daily");
  const [customMaxPrice, setCustomMaxPrice] = useState<number>(35_000);
  const [categoryFilter, setCategoryFilter] = useState<string>("All");
  const [pickedMeal, setPickedMeal] = useState<{ item: MenuItem; warung?: Warung; reason: string } | null>(null);
  const [expandedWarungIds, setExpandedWarungIds] = useState<Record<number, boolean>>({});
  const [confirmDeleteWarungId, setConfirmDeleteWarungId] = useState<number | null>(null);

  // Add warung sheet
  const [showAddWarung, setShowAddWarung] = useState(false);
  const [newWarungName, setNewWarungName] = useState("");
  const [newWarungLocation, setNewWarungLocation] = useState("");
  const [newWarungCategory, setNewWarungCategory] = useState("Warteg");

  // Add menu item inline
  const [addingItemForWarung, setAddingItemForWarung] = useState<number | null>(null);
  const [newItemName, setNewItemName] = useState("");
  const [newItemPriceDigits, setNewItemPriceDigits] = useState("");

  const effectiveMaxPrice = useMemo(() => {
    if (priceMode === "15000") return 15_000;
    if (priceMode === "25000") return 25_000;
    if (priceMode === "50000") return 50_000;
    if (priceMode === "custom") return customMaxPrice;
    return safeDailyAllowance || 50_000;
  }, [priceMode, customMaxPrice, safeDailyAllowance]);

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
    if (!online) {
      setScanError("Scanning menus needs an internet connection. Use My Warungs offline.");
      return;
    }
    scanAbortRef.current?.abort();
    const controller = new AbortController();
    scanAbortRef.current = controller;

    setIsScanning(true);
    setScanError("");
    setStatusMessage("");
    try {
      const response = await fetch("/api/scan-menu", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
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
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setScanError("Menu scan cancelled.");
      } else {
        setScanError("Network error while scanning menu. Please try again.");
      }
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
      setStatusMessage("No saved menu items fit that budget and category.");
      return;
    }

    const favorites = candidates.filter((c) => c.isFavorite);
    const pickedFromFavorites = favorites.length > 0 && Math.random() < 0.6;
    const pool = pickedFromFavorites ? favorites : candidates;
    const chosen = pool[Math.floor(Math.random() * pool.length)];
    const fitLabel = getAffordabilityBadge(chosen.price, safeDailyAllowance).label.toLowerCase();
    const reason = chosen.isFavorite
      ? `Favorite pick within ${formatIDR(effectiveMaxPrice)} (${fitLabel}).`
      : `Fits your ${formatIDR(effectiveMaxPrice)} limit (${fitLabel}).`;

    setPickedMeal({ item: chosen, warung: warungMap.get(chosen.warungId), reason });
    setStatusMessage("");
  }

  async function handleAddWarung(event: FormEvent) {
    event.preventDefault();
    if (!newWarungName.trim()) return;
    const id = await db.warungs.add({
      name: newWarungName.trim(),
      location: newWarungLocation.trim() || undefined,
      category: newWarungCategory.trim() || "Warteg",
      updatedAt: Date.now(),
    });
    setNewWarungName("");
    setNewWarungLocation("");
    setShowAddWarung(false);
    if (id) setExpandedWarungIds((prev) => ({ ...prev, [id]: true }));
    setStatusMessage("Warung added.");
  }

  async function handleDeleteWarung(warungId: number) {
    await db.transaction("rw", [db.warungs, db.menuItems], async () => {
      await db.menuItems.where("warungId").equals(warungId).delete();
      await db.warungs.delete(warungId);
    });
    setConfirmDeleteWarungId(null);
    setStatusMessage("Warung removed.");
  }

  async function handleAddMenuItem(warungId: number, category?: string) {
    const price = Number(newItemPriceDigits);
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
    setNewItemPriceDigits("");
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

  const priceChips: { key: PriceMode; label: string }[] = [
    { key: "15000", label: "Rp15.000" },
    { key: "25000", label: "Rp25.000" },
    { key: "50000", label: "Rp50.000" },
    { key: "daily", label: "Daily limit" },
    { key: "custom", label: "Custom" },
  ];
  const bestPickAffordability = scanResult
    ? getAffordabilityBadge(scanResult.bestPick.price, safeDailyAllowance)
    : null;
  const BestPickAffordabilityIcon = bestPickAffordability?.icon;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-2xl font-bold tracking-tight text-white">Food</h1>
        <div className="text-sm font-medium text-emerald-300 whitespace-nowrap">
          Safe daily: <strong className="idr-amount"><IDR value={safeDailyAllowance} /></strong>
        </div>
      </div>

      <div className="route-switch" role="tablist" aria-label="Food mode">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "warungs"}
          onClick={() => setActiveTab("warungs")}
          className={`route-switch-link ${activeTab === "warungs" ? "active" : ""}`}
        >
          My Warungs ({warungs.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "scan"}
          onClick={() => setActiveTab("scan")}
          className={`route-switch-link ${activeTab === "scan" ? "active" : ""}`}
        >
          Scan Menu
        </button>
      </div>

      {statusMessage && (
        <div role="status" aria-live="polite" className="notice-success flex items-center gap-2 text-sm">
          <Check size={16} className="shrink-0" />
          <span>{statusMessage}</span>
        </div>
      )}

      {activeTab === "scan" && (
        <div className="space-y-4">
          {!online && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200 flex items-center gap-2">
              <WifiOff size={16} className="shrink-0" />
              <span>Needs internet to scan menus. Switch to My Warungs to pick offline.</span>
            </div>
          )}

          <div className="rounded-xl border border-zinc-800 bg-[#14171d] p-4 space-y-4">
            <label className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-zinc-700 bg-zinc-950/60 p-5 text-center cursor-pointer hover:border-emerald-500/50 transition min-h-[120px]">
              <Camera className="text-emerald-400" size={26} />
              <span className="text-sm font-medium text-zinc-100">
                Take a menu photo or upload an image
              </span>
              <span className="text-xs text-zinc-400">
                Compressed client-side (max 1280px JPEG) • Never stored unless you save
              </span>
              <input
                type="file"
                accept="image/*"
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
                  className="max-h-64 w-full rounded-xl object-contain bg-zinc-950 border border-zinc-800"
                />
                {isScanning ? (
                  <div className="flex gap-2">
                    <div className="flex-1 min-h-[46px] rounded-lg border border-zinc-700 bg-zinc-900 px-4 flex items-center justify-center gap-2 text-sm font-medium text-zinc-200">
                      <span className="button-spinner border-emerald-400/30 border-t-emerald-400" />
                      Reading menu prices…
                    </div>
                    <button
                      type="button"
                      onClick={() => scanAbortRef.current?.abort()}
                      className="min-h-[46px] rounded-lg border border-zinc-700 bg-zinc-950 px-4 text-sm font-semibold text-zinc-200"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={handleScanMenu}
                    disabled={!online}
                    className="button button-primary w-full min-h-[46px] text-sm font-bold"
                  >
                    <Camera size={16} />
                    {online ? "Scan & Pick Best Value" : "Needs internet"}
                  </button>
                )}
              </div>
            )}

            {scanError && (
              <div role="alert" className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200 space-y-2">
                <p className="flex items-start gap-2"><CircleAlert size={17} className="mt-0.5 shrink-0" aria-hidden="true" />{scanError}</p>
                <div className="flex flex-wrap gap-2">
                  {previewUrl && online && (
                    <button
                      type="button"
                      onClick={handleScanMenu}
                      className="min-h-[44px] rounded-lg border border-rose-400/40 bg-rose-500/20 px-3 text-xs font-semibold text-rose-100"
                    >
                      Retry
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setActiveTab("warungs")}
                    className="min-h-[44px] rounded-lg border border-zinc-700 bg-zinc-900 px-3 text-xs font-semibold text-zinc-100"
                  >
                    Use My Warungs offline
                  </button>
                </div>
              </div>
            )}
          </div>

          {scanResult && (
            <div className="space-y-4">
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-emerald-300">
                    <Check size={14} aria-hidden="true" />
                    Best Value
                  </span>
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium ${
                      bestPickAffordability?.className
                    }`}
                  >
                    {BestPickAffordabilityIcon && <BestPickAffordabilityIcon size={14} aria-hidden="true" />}
                    {bestPickAffordability?.label}
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-4">
                  <h2 className="text-lg font-bold text-white">{scanResult.bestPick.name}</h2>
                  <span className="text-lg font-bold text-emerald-300 idr-amount">
                    <IDR value={scanResult.bestPick.price} />
                  </span>
                </div>
                <p className="text-sm text-zinc-200">{scanResult.bestPick.reason}</p>
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      handleOrderItem(scanResult.bestPick.name, scanResult.bestPick.price, warungNameInput)
                    }
                    className="min-h-[44px] rounded-lg border border-emerald-500/40 bg-emerald-500/20 px-3.5 text-sm font-semibold text-emerald-200"
                  >
                    I Ordered This
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSpeakReply(scanResult.spokenReply)}
                    className="min-h-[44px] rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 text-sm font-medium text-zinc-200 flex items-center gap-1.5"
                  >
                    <Volume2 size={15} />
                    Speak
                  </button>
                </div>
              </div>

              <div className="rounded-xl border border-zinc-800 bg-[#14171d] p-4 flex items-start gap-3">
                <Home className="text-zinc-300 shrink-0 mt-0.5" size={18} />
                <div className="text-sm">
                  <div className="font-semibold text-zinc-200">Eat at Home Alternative</div>
                  <p className="text-zinc-300 mt-0.5">{scanResult.eatAtHomeAlternative}</p>
                </div>
              </div>

              <div className="rounded-xl border border-zinc-800 bg-[#14171d] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <input
                    type="text"
                    value={warungNameInput}
                    onChange={(e) => setWarungNameInput(e.target.value)}
                    placeholder="Warung name"
                    aria-label="Warung name"
                    className="min-h-[44px] flex-1 min-w-[160px] rounded-lg border border-zinc-700 bg-zinc-950 px-3 text-base font-medium text-white"
                  />
                  <button
                    type="button"
                    onClick={handleSaveScannedMenu}
                    className="min-h-[44px] rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 text-sm font-semibold text-zinc-100 flex items-center gap-1.5"
                  >
                    <Save size={15} />
                    Save to Warungs
                  </button>
                </div>

                <p className="text-xs text-zinc-400">Review or edit any scanned item or price below:</p>

                <div className="space-y-2.5">
                  {editableItems.map((item, idx) => (
                    <div
                      key={`${idx}-${item.valueScore}`}
                      className="scan-edit-row space-y-2"
                    >
                      <input
                        type="text"
                        aria-label={`Item ${idx + 1} name`}
                        value={item.name}
                        onChange={(e) => {
                          const next = [...editableItems];
                          next[idx] = { ...next[idx], name: e.target.value };
                          setEditableItems(next);
                        }}
                        className="w-full min-h-[44px] rounded-lg border border-zinc-800 bg-zinc-900 px-3 text-base text-white"
                      />
                      <div className="flex items-center gap-2">
                        <div className="money-input min-h-[44px] flex-1">
                          <span>Rp</span>
                          <MoneyTextInput
                            value={item.price > 0 ? String(Math.round(item.price)) : ""}
                            onValueChange={(digits) => {
                              const next = [...editableItems];
                              next[idx] = { ...next[idx], price: Number(digits) || 0 };
                              setEditableItems(next);
                            }}
                            placeholder="15.000"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => handleOrderItem(item.name, item.price, warungNameInput)}
                          className="min-h-[44px] rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 text-xs font-semibold text-emerald-300 whitespace-nowrap"
                        >
                          Order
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
        <div className="space-y-4">
          <div className="rounded-xl border border-zinc-800 bg-[#14171d] p-4 space-y-3.5">
            <div className="flex flex-wrap gap-2" role="group" aria-label="Max price filter">
              {priceChips.map((chip) => (
                <button
                  key={chip.key}
                  type="button"
                  onClick={() => setPriceMode(chip.key)}
                  aria-pressed={priceMode === chip.key}
                  className={`min-h-[44px] rounded-full px-3.5 text-sm font-medium border transition ${
                    priceMode === chip.key
                      ? "border-[#3b5845] bg-[#1a2a20] text-[#9cdeb8]"
                      : "border-zinc-700 bg-zinc-950 text-zinc-300"
                  }`}
                >
                  {chip.label}
                </button>
              ))}
            </div>

            {priceMode === "custom" && (
              <label className="block space-y-1.5 text-sm text-zinc-300">
                <div className="flex justify-between">
                  <span>Custom limit</span>
                  <strong className="idr-amount text-white"><IDR value={customMaxPrice} /></strong>
                </div>
                <input
                  type="range"
                  min={5000}
                  max={Math.max(50000, safeDailyAllowance * 2)}
                  step={1000}
                  value={customMaxPrice}
                  onChange={(e) => setCustomMaxPrice(Number(e.target.value))}
                  className="w-full min-h-[44px] accent-[#9cdeb8]"
                />
              </label>
            )}

            <label className="block space-y-1.5 text-sm text-zinc-300">
              <span>Category</span>
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="w-full min-h-[44px] rounded-lg border border-zinc-700 bg-zinc-950 px-3 text-base text-white"
              >
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              onClick={handlePickMyMeal}
              className="button button-primary w-full min-h-[46px] text-sm font-bold"
            >
              <RefreshCw size={16} />
              Pick My Meal
            </button>

            {pickedMeal && (
              <div className="picked-meal-result space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-emerald-300">
                      {pickedMeal.warung?.name ?? "Saved Warung"}
                    </div>
                    <div className="text-lg font-bold text-white">{pickedMeal.item.name}</div>
                  </div>
                  <div className="text-base font-bold text-emerald-200 idr-amount shrink-0">
                    <IDR value={pickedMeal.item.price} />
                  </div>
                </div>
                <p className="text-sm text-zinc-200">{pickedMeal.reason}</p>
                <button
                  type="button"
                  onClick={() =>
                    handleOrderItem(pickedMeal.item.name, pickedMeal.item.price, pickedMeal.warung?.name)
                  }
                  className="min-h-[44px] w-full rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 text-sm font-semibold text-emerald-200"
                >
                  Log Meal
                </button>
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-white">Saved warungs</h2>
            <button
              type="button"
              onClick={() => setShowAddWarung(true)}
              className="button button-secondary min-h-[44px] px-3.5 text-sm font-semibold"
            >
              <Plus size={16} />
              Add warung
            </button>
          </div>

          {warungs.length === 0 ? (
            <div className="rounded-xl border border-zinc-800 bg-[#14171d] p-5 text-center space-y-3">
              <p className="text-sm text-zinc-300">No warungs saved yet.</p>
              <button
                type="button"
                onClick={() => setShowAddWarung(true)}
                className="button button-secondary min-h-[44px] px-4 text-sm"
              >
                <Plus size={15} /> Add warung
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {warungs.map((warung) => {
                const items = menuItems.filter((item) => item.warungId === warung.id);
                const isExpanded = Boolean(warung.id && expandedWarungIds[warung.id]);
                const isConfirmingDelete = confirmDeleteWarungId === warung.id;
                return (
                  <div key={warung.id} className="rounded-xl border border-zinc-800 bg-[#14171d] overflow-hidden">
                    <button
                      type="button"
                      onClick={() =>
                        warung.id &&
                        setExpandedWarungIds((prev) => ({ ...prev, [warung.id!]: !prev[warung.id!] }))
                      }
                      aria-expanded={isExpanded}
                      className="flex w-full min-h-[56px] items-center justify-between gap-3 p-4 text-left"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-white truncate">{warung.name}</div>
                        <div className="text-xs text-zinc-400">
                          {warung.category}
                          {warung.location ? ` • ${warung.location}` : ""} • {formatCount(items.length, "item")}
                        </div>
                      </div>
                      {isExpanded ? <ChevronUp size={18} className="shrink-0" /> : <ChevronDown size={18} className="shrink-0" />}
                    </button>

                    {isExpanded && (
                      <div className="border-t border-zinc-800 p-4 space-y-2.5">
                        {items.map((item) => (
                          <div
                            key={item.id}
                            className="warung-menu-row flex flex-wrap items-center justify-between gap-2 px-1 py-2"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="text-sm font-medium text-white">{item.name}</div>
                              <div className="text-xs text-emerald-300 idr-amount"><IDR value={item.price} /></div>
                            </div>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleToggleFavorite(item)}
                                aria-label={`Favorite ${item.name}`}
                                className={`min-w-[44px] min-h-[44px] grid place-items-center rounded-lg ${
                                  item.isFavorite ? "text-rose-400" : "text-zinc-400 hover:text-zinc-200"
                                }`}
                              >
                                <Heart size={16} fill={item.isFavorite ? "currentColor" : "none"} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOrderItem(item.name, item.price, warung.name)}
                                className="min-h-[44px] rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 text-xs font-semibold text-emerald-300"
                              >
                                Log Meal
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteMenuItem(item.id)}
                                aria-label={`Delete ${item.name}`}
                                className="min-w-[44px] min-h-[44px] grid place-items-center rounded-lg text-zinc-400 hover:text-rose-400"
                              >
                                <Trash2 size={15} />
                              </button>
                            </div>
                          </div>
                        ))}

                        {addingItemForWarung === warung.id ? (
                          <div className="space-y-2 pt-2">
                            <input
                              type="text"
                              placeholder="Item name"
                              value={newItemName}
                              onChange={(e) => setNewItemName(e.target.value)}
                              className="w-full min-h-[44px] rounded-lg border border-zinc-700 bg-zinc-950 px-3 text-base text-white"
                            />
                            <div className="flex gap-2">
                              <div className="money-input min-h-[44px] flex-1">
                                <span>Rp</span>
                                <MoneyTextInput
                                  value={newItemPriceDigits}
                                  onValueChange={setNewItemPriceDigits}
                                  placeholder="18.000"
                                />
                              </div>
                              <button
                                type="button"
                                onClick={() => warung.id && handleAddMenuItem(warung.id, warung.category)}
                                className="min-h-[44px] rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-4 text-sm font-semibold text-emerald-200"
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setAddingItemForWarung(null);
                                  setNewItemName("");
                                  setNewItemPriceDigits("");
                                }}
                                className="min-h-[44px] rounded-lg border border-zinc-700 bg-zinc-900 px-3 text-sm text-zinc-300"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => setAddingItemForWarung(warung.id ?? null)}
                              className="min-h-[44px] text-sm font-medium text-[#9cdeb8] flex items-center gap-1.5 px-2"
                            >
                              <Plus size={15} />
                              Add menu item
                            </button>

                            {!isConfirmingDelete ? (
                              <button
                                type="button"
                                onClick={() => warung.id && setConfirmDeleteWarungId(warung.id)}
                                className="min-h-[44px] text-sm font-medium text-rose-300 flex items-center gap-1.5 px-2"
                              >
                                <Trash2 size={15} />
                                Delete warung
                              </button>
                            ) : (
                              <div className="w-full rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 space-y-2">
                                <p className="text-sm text-rose-200">Delete {warung.name} and all its items?</p>
                                <div className="flex gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteWarungId(null)}
                                    className="min-h-[44px] flex-1 rounded-lg border border-zinc-700 bg-zinc-900 text-xs font-semibold text-zinc-100"
                                  >
                                    Cancel
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => warung.id && handleDeleteWarung(warung.id)}
                                    className="min-h-[44px] flex-1 rounded-lg border border-rose-500/40 bg-rose-500/20 text-xs font-semibold text-rose-100"
                                  >
                                    Delete
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {showAddWarung && (
        <div
          className="modal-backdrop"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setShowAddWarung(false);
          }}
        >
          <section className="quick-modal flex flex-col max-h-[90dvh] p-0 overflow-hidden" role="dialog" aria-modal="true" aria-labelledby="add-warung-title">
            <div className="flex items-center justify-between px-5 pt-4 pb-3 border-b border-zinc-800">
              <h2 id="add-warung-title" className="text-lg font-semibold text-white">Add warung</h2>
              <button
                type="button"
                onClick={() => setShowAddWarung(false)}
                aria-label="Close"
                className="min-w-[44px] min-h-[44px] grid place-items-center rounded-lg border border-zinc-800 text-zinc-300"
              >
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleAddWarung} className="p-5 space-y-4">
              <label className="block space-y-1.5 text-sm font-medium text-zinc-200">
                <span>Warung name</span>
                <input
                  type="text"
                  required
                  autoFocus
                  placeholder="e.g. Warteg Bahari"
                  value={newWarungName}
                  onChange={(e) => setNewWarungName(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-zinc-700 bg-zinc-950 px-3 text-base text-white"
                />
              </label>
              <label className="block space-y-1.5 text-sm font-medium text-zinc-200">
                <span>Location (optional)</span>
                <input
                  type="text"
                  placeholder="e.g. Cisitu Lama"
                  value={newWarungLocation}
                  onChange={(e) => setNewWarungLocation(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-zinc-700 bg-zinc-950 px-3 text-base text-white"
                />
              </label>
              <label className="block space-y-1.5 text-sm font-medium text-zinc-200">
                <span>Category</span>
                <input
                  type="text"
                  placeholder="e.g. Warteg"
                  value={newWarungCategory}
                  onChange={(e) => setNewWarungCategory(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-zinc-700 bg-zinc-950 px-3 text-base text-white"
                />
              </label>
              <button
                type="submit"
                className="button button-primary w-full min-h-[46px] text-sm font-bold"
              >
                Save warung
              </button>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}
