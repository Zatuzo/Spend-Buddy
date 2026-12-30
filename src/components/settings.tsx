"use client";

import { useRef, useState, type ChangeEvent } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { Download, HardDrive, ShieldCheck, SlidersHorizontal, Upload } from "lucide-react";
import { db, clearAllData, exportBackupJSON, importBackupJSON, seedDemoData } from "@/lib/db";
import type { Personality } from "@/lib/db";
import { Button, Card, PageHeading } from "@/components/ui";

const personalities: { value: Personality; name: string; description: string; sample: string }[] = [
  { value: "roast", name: "Straight Talk", description: "Direct, candid, and protects your wallet.", sample: "Bestie, the math is mathing. Maybe skip this one." },
  { value: "honest", name: "Honest Friend", description: "Warm, candid, and on your side.", sample: "You can do this — just make sure the essentials are covered first." },
  { value: "coach", name: "Calm Coach", description: "Gentle guidance, no judgment.", sample: "Let’s pause and see how this fits your priorities." },
];

export default function Settings() {
  const settings = useLiveQuery(() => db.settings.toArray(), []);
  const fileInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const demoMode = settings?.find((setting) => setting.key === "demoMode")?.value === "true";
  const personality = (settings?.find((setting) => setting.key === "activePersonality")?.value ?? "honest") as Personality;

  async function setDemoMode(enabled: boolean) {
    setError("");
    setMessage("");
    if (enabled && !window.confirm("Load demo data? This replaces the data currently saved in this browser.")) return;
    if (!enabled && !window.confirm("Before clearing, consider exporting a JSON backup.\n\nClear all accounts, bills, debts, goals, transactions, income schedule, cooldowns, saved warungs, menu items, and preferences from this browser?")) return;
    setBusy(true);
    try {
      if (enabled) {
        await seedDemoData();
        setMessage("Demo data is ready. Explore around — it all stays on this device.");
      } else {
        await clearAllData();
        setMessage("Your local data has been cleared. You’re ready for a fresh start.");
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not update demo data.");
    } finally {
      setBusy(false);
    }
  }

  async function handleImport(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await importBackupJSON(file);
      setMessage("Backup restored successfully.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not restore this backup.");
    } finally {
      setBusy(false);
      event.target.value = "";
    }
  }

  async function savePersonality(value: Personality) {
    setError("");
    try {
      await db.settings.put({ id: "activePersonality", key: "activePersonality", value });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save your preference.");
    }
  }

  async function exportBackup() {
    setError("");
    try {
      await exportBackupJSON();
      setMessage("Your backup has been downloaded.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not export your backup.");
    }
  }

  return (
    <>
      <PageHeading eyebrow="YOUR SPACE, YOUR RULES" title="Keep it yours." description="Your preferences and your data, right here on this device." />
      {settings === undefined ? <div className="loading-card">Loading your preferences…</div> : <>
        <div className="settings-grid">
          <Card className="settings-card settings-demo-card">
            <div className="settings-card-head"><div className="settings-icon settings-icon-amber"><SlidersHorizontal size={18} /></div><div><div className="eyebrow">GETTING STARTED</div><h2>Demo mode</h2></div></div>
            <p className="settings-description">Try Spend Buddy with sample student finances, or clear everything and start fresh with your own numbers.</p>
            <div className="demo-status"><span className={`demo-indicator ${demoMode ? "demo-on" : ""}`} /><div><strong>{demoMode ? "Sample data is on" : "Using your own data"}</strong><span>{demoMode ? "Bank Jago, OVO, bills, and more" : "Your data is stored only on this device"}</span></div><span className={`demo-tag ${demoMode ? "demo-tag-on" : ""}`}>{demoMode ? "ON" : "OFF"}</span></div>
            <div className="demo-controls">
              <Button variant={demoMode ? "secondary" : "primary"} disabled={busy || demoMode} onClick={() => void setDemoMode(true)}>{busy ? "Working…" : "Load demo data"}</Button>
              <Button variant="ghost" disabled={busy} onClick={() => void setDemoMode(false)}>Clear & start fresh</Button>
            </div>
            <div className="caution-note"><span>ⓘ</span> Clearing removes all accounts, bills, debts, goals, transactions, income schedule, cooldowns, saved warungs, menu items, and preferences. Export a backup first if you want to keep them.</div>
          </Card>

          <Card className="settings-card">
            <div className="settings-card-head"><div className="settings-icon settings-icon-blue"><ShieldCheck size={18} /></div><div><div className="eyebrow">YOUR CONSULTATION STYLE</div><h2>Your money voice</h2></div></div>
            <p className="settings-description">Choose how Spend Buddy talks through a purchase with you. This preference is shared with the Consult page and saved locally.</p>
            <div className="personality-options">
              {personalities.map((option) => <button className={`personality-option ${personality === option.value ? "personality-selected" : ""}`} key={option.value} onClick={() => void savePersonality(option.value)}>
                <span className="personality-radio">{personality === option.value && <i />}</span>
                <span className="personality-copy"><strong>{option.name}</strong><small>{option.description}</small><em>“{option.sample}”</em></span>
                {personality === option.value && <span className="selected-label">SELECTED</span>}
              </button>)}
            </div>
          </Card>
        </div>

        <Card className="backup-card">
          <div className="backup-heading"><div className="settings-icon settings-icon-green"><HardDrive size={18} /></div><div><div className="eyebrow">YOUR DATA, YOUR BACKUP</div><h2>Local backup</h2><p>Move your data between devices with a private JSON file.</p></div></div>
          <div className="backup-actions">
            <Button variant="secondary" disabled={busy} onClick={() => void exportBackup()}><Download size={16} /> Export JSON backup</Button>
            <Button variant="secondary" disabled={busy} onClick={() => fileInput.current?.click()}><Upload size={16} /> Import JSON backup</Button>
            <input ref={fileInput} type="file" accept="application/json,.json" className="visually-hidden" onChange={(event) => void handleImport(event)} />
          </div>
          <div className="backup-privacy"><span className="live-dot" /> No account. No cloud. Only a file you control.</div>
        </Card>
      </>}
      {message && <div className="notice-success" role="status">{message}</div>}
      {error && <div className="notice-error" role="alert">{error}</div>}
      <div className="settings-footnote">Spend Buddy stores your financial data in this browser’s IndexedDB. Clearing browser data will remove it, so keep a backup somewhere safe.</div>
    </>
  );
}
