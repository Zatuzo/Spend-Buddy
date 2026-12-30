"use client";

import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { CheckCircle2, CircleAlert, Download, HardDrive, Upload, X } from "lucide-react";
import { db, clearAllData, exportBackupJSON, importBackupJSON, seedDemoData } from "@/lib/db";
import type { Personality } from "@/lib/db";
import { Button, Card } from "@/components/ui";

const personalities: { value: Personality; name: string; description: string }[] = [
  { value: "roast", name: "Straight Talk", description: "Direct advice that protects your wallet." },
  { value: "honest", name: "Honest Friend", description: "Warm, practical advice without judgment." },
  { value: "coach", name: "Calm Coach", description: "Gentle guidance focused on your priorities." },
];

type RetryAction = "demo" | "clear" | "export" | "import" | "personality" | null;

export default function Settings() {
  const settings = useLiveQuery(() => db.settings.toArray(), []);
  const fileInput = useRef<HTMLInputElement>(null);
  const clearDialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [retryAction, setRetryAction] = useState<RetryAction>(null);
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [retryPersonality, setRetryPersonality] = useState<Personality | null>(null);
  const demoMode = settings?.find((setting) => setting.key === "demoMode")?.value === "true";
  const personality = (settings?.find((setting) => setting.key === "activePersonality")?.value ?? "honest") as Personality;

  useEffect(() => {
    const dialog = clearDialog.current;
    if (!dialog) return;
    if (clearConfirmOpen && !dialog.open) dialog.showModal();
    if (!clearConfirmOpen && dialog.open) dialog.close();
  }, [clearConfirmOpen]);

  async function setDemoMode(enabled: boolean) {
    setError("");
    setMessage("");
    setRetryAction(null);
    if (!enabled) {
      setClearConfirmOpen(true);
      return;
    }
    if (!window.confirm("Load demo data? This replaces the data currently saved in this browser.")) return;
    setBusy(true);
    try {
      await seedDemoData();
      setMessage("Demo data loaded. Your entries stay on this device.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not load demo data.");
      setRetryAction("demo");
    } finally {
      setBusy(false);
    }
  }

  async function clearData() {
    setBusy(true);
    setError("");
    setMessage("");
    setRetryAction(null);
    try {
      await clearAllData();
      setClearConfirmOpen(false);
      setMessage("Your local data has been cleared. You’re ready for a fresh start.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not clear local data.");
      setRetryAction("clear");
    } finally {
      setBusy(false);
    }
  }

  async function importBackup(file: File) {
    setBusy(true);
    setError("");
    setMessage("");
    setRetryAction(null);
    try {
      await importBackupJSON(file);
      setImportFile(null);
      if (fileInput.current) fileInput.current.value = "";
      setMessage("Backup restored successfully.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not restore this backup.");
      setRetryAction("import");
    } finally {
      setBusy(false);
    }
  }

  function handleImport(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setImportFile(file);
    void importBackup(file);
  }

  async function savePersonality(value: Personality) {
    setError("");
    setMessage("");
    setRetryAction(null);
    try {
      await db.settings.put({ id: "activePersonality", key: "activePersonality", value });
      setMessage("Your tone preference has been saved.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save your tone preference.");
      setRetryPersonality(value);
      setRetryAction("personality");
    }
  }

  async function exportBackup() {
    setError("");
    setMessage("");
    setRetryAction(null);
    try {
      await exportBackupJSON();
      setMessage("Your backup has been downloaded.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not export your backup.");
      setRetryAction("export");
    }
  }

  function retry() {
    const action = retryAction;
    setError("");
    setRetryAction(null);
    if (action === "demo") void setDemoMode(true);
    if (action === "clear") setClearConfirmOpen(true);
    if (action === "export") void exportBackup();
    if (action === "import" && importFile) void importBackup(importFile);
    if (action === "personality" && retryPersonality) void savePersonality(retryPersonality);
  }

  return (
    <div className="settings-page">
      <header className="activity-page-heading"><h1>Settings</h1></header>
      {settings === undefined ? (
        <div className="settings-loading" role="status" aria-label="Loading settings">
          <span className="skeleton-bar skeleton-heading" />
          <span className="skeleton-bar skeleton-panel" />
          <span className="skeleton-bar skeleton-panel" />
          <span className="sr-only">Loading your settings…</span>
        </div>
      ) : (
        <>
          <div className="settings-grid">
            <Card className="settings-card settings-demo-card">
              <div className="settings-card-head"><h2>Demo data</h2></div>
              <p className="settings-description">Try Spend Buddy with sample student finances, or clear everything and start fresh with your own numbers.</p>
              <div className="demo-status">
                {demoMode && <CheckCircle2 size={18} className="demo-status-icon" aria-hidden="true" />}
                <div><strong>{demoMode ? "Sample data is on" : "Using your own data"}</strong><span>{demoMode ? "Bank Jago, OVO, bills, and more" : "Your data is stored only on this device"}</span></div>
              </div>
              <div className="demo-controls">
                <Button type="button" variant={demoMode ? "secondary" : "primary"} disabled={busy || demoMode} onClick={() => void setDemoMode(true)}>
                  {busy ? "Working…" : "Load demo data"}
                </Button>
                <Button type="button" variant="ghost" disabled={busy} onClick={() => void setDemoMode(false)}>Clear &amp; start fresh</Button>
              </div>
              <div className="caution-note"><span>ⓘ</span> Loading demo data replaces current entries. Clearing removes all local financial records and preferences.</div>
            </Card>

            <Card className="settings-card">
              <div className="settings-card-head"><h2>Consultation tone</h2></div>
              <p className="settings-description">Choose how purchase advice is worded. This preference is shared with Consult and saved locally.</p>
              <div className="personality-options" role="group" aria-label="Choose your consultation tone">
                {personalities.map((option) => (
                  <button
                    type="button"
                    className={`personality-option ${personality === option.value ? "personality-selected" : ""}`}
                    key={option.value}
                    onClick={() => void savePersonality(option.value)}
                    aria-pressed={personality === option.value}
                    disabled={busy}
                  >
                    <span className="personality-radio">{personality === option.value && <i />}</span>
                    <span className="personality-copy"><strong>{option.name}</strong><small>{option.description}</small></span>
                  </button>
                ))}
              </div>
            </Card>
          </div>

          <Card className="backup-card">
            <div className="backup-heading"><HardDrive size={18} aria-hidden="true" /><div><h2>Local backup</h2><p>Export a JSON file to move your data between devices.</p></div></div>
            <div className="backup-actions">
              <Button type="button" variant="secondary" disabled={busy} onClick={() => void exportBackup()}><Download size={16} /> Export JSON backup</Button>
              <Button type="button" variant="secondary" disabled={busy} onClick={() => fileInput.current?.click()}><Upload size={16} /> Import JSON backup</Button>
              <input ref={fileInput} type="file" accept="application/json,.json" className="visually-hidden" onChange={handleImport} />
            </div>
            <div className="backup-privacy">No account or cloud sync. This backup is a file you control.</div>
          </Card>
        </>
      )}

      {message && !clearConfirmOpen && <div className="notice-success flex items-center gap-2" role="status"><CheckCircle2 size={16} />{message}</div>}
      {error && !clearConfirmOpen && (
        <div className="settings-error" role="alert">
          <span className="inline-flex items-center gap-2"><CircleAlert size={17} />{error}</span>
          {retryAction && <Button type="button" variant="secondary" disabled={busy} onClick={retry}>Try again</Button>}
        </div>
      )}
      <div className="settings-footnote">Spend Buddy stores your financial data in this browser’s IndexedDB. Clearing browser data will remove it, so keep a backup somewhere safe.</div>

      <dialog
        ref={clearDialog}
        className="activity-sheet"
        aria-labelledby="clear-data-title"
        onClose={() => setClearConfirmOpen(false)}
        onCancel={(event) => {
          event.preventDefault();
          setClearConfirmOpen(false);
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget && !busy) setClearConfirmOpen(false);
        }}
      >
        <div className="activity-sheet-content">
          <div className="activity-sheet-heading">
            <div><span className="eyebrow">LOCAL DATA</span><h2 id="clear-data-title">Clear &amp; start fresh?</h2></div>
            <button type="button" className="icon-button activity-sheet-close" onClick={() => setClearConfirmOpen(false)} aria-label="Close clear data confirmation" disabled={busy}>
              <X size={19} />
            </button>
          </div>
          <p className="clear-data-description">This removes accounts, bills, debts, goals, transactions, saved warungs, menu items, and preferences from this browser. Export a backup first if you might need these later.</p>
          {message && <p className="notice-success flex items-center gap-2" role="status"><CheckCircle2 size={16} />{message}</p>}
          {error && (
            <div className="settings-error" role="alert">
              <span className="inline-flex items-center gap-2"><CircleAlert size={17} />{error}</span>
              {retryAction === "export" && <Button type="button" variant="secondary" disabled={busy} onClick={retry}>Retry export</Button>}
            </div>
          )}
          <div className="clear-data-actions">
            <Button type="button" variant="secondary" disabled={busy} onClick={() => void exportBackup()}>
              <Download size={16} /> Export backup first
            </Button>
            <Button type="button" variant="danger" disabled={busy} onClick={() => void clearData()}>
              {busy ? "Clearing…" : retryAction === "clear" ? "Try clearing again" : "Clear local data"}
            </Button>
          </div>
        </div>
      </dialog>
    </div>
  );
}
