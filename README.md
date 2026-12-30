# Spend Buddy

**Spend Buddy** is a local-first personal finance PWA built with Next.js, TypeScript, Tailwind CSS, and Dexie (IndexedDB). It helps you track real spendable cash, stress-test purchases before buying, scan warung menus for the best bang for your buck, and reflect on weekly spending triggers — all without a cloud database.

---

## Key Features

- **Dashboard (`/`)**: Live `freeCash`, `safeDailyAllowance`, and financial health status (`green` / `yellow` / `red`), plus accounts, upcoming bills, debts, goals, and quick expense/income logging.
- **Purchase Simulator (`/simulator`)**: Deterministic affordability and installment debt projections before you commit.
- **AI Purchase Consultant (`/consult`)**:
  - Personality-driven advice (**Strict Roast**, **Honest Friend**, **Calm Coach**) with cooldown tracking and TTS (`speechSynthesis`).
  - Voice input with `SpeechRecognition` fast path and a `MediaRecorder` + Gemini transcription fallback (`/api/transcribe`) for iPhone Safari.
- **Menu Vision & Warung Picker (`/food`)**:
  - **Scan Menu**: Client-side image compression + Gemini Vision extraction to pick the best value meal under your `safeDailyAllowance`.
  - **My Warungs**: Offline deterministic meal picker and local warung menu manager.
- **Weekly Reflection (`/reflect`)**: 7-day deterministic cashflow breakdown, category bars, rule-based trigger detection, and privacy-safe AI weekly roast/reflection.
- **History & Settings (`/history`, `/settings`)**: Full transaction log, Demo Mode (pre-seeded Indonesian student accounts & Bandung warung menus), and JSON export/import backups (v1–v3).
- **Installable PWA**: Configured with a standalone web manifest, dark-matte theme (`#0b0d10`), and production service worker.

---

## Architecture & Privacy Model

- **Local-First Storage**: All accounts, bills, debts, goals, transactions, cooldowns, warungs, and menu items live in the browser's IndexedDB via Dexie (`SpendBuddyDB` v3).
- **Privacy-Preserving AI Routes**:
  - `/api/consult` receives only your question text and computed numeric summaries (never raw transaction history or account names).
  - `/api/reflect` receives only aggregated 7-day numeric and category summaries.
  - `/api/scan-menu` receives only the compressed menu photo and your `safeDailyAllowance`; images are never persisted to IndexedDB.
  - `/api/transcribe` transcribes short voice notes (< 30s) when `SpeechRecognition` is unavailable without storing audio.

---

## Tech Stack

- **Framework**: Next.js 16 (App Router, Turbopack) + React 19 + TypeScript
- **Local Database**: Dexie + `dexie-react-hooks` (IndexedDB)
- **AI**: `@google/genai` (default `gemini-2.5-flash`, configurable via `GEMINI_MODEL`)
- **Styling & Icons**: Tailwind CSS + `lucide-react`

---

## Run Locally

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

To enable AI routes (`/api/consult`, `/api/scan-menu`, `/api/reflect`, `/api/transcribe`), create `.env.local`:

```text
GEMINI_API_KEY=your_key_here
# Optional: override the default Gemini model (gemini-2.5-flash)
# GEMINI_MODEL=gemini-2.5-flash
```

Keep `GEMINI_API_KEY` server-only (never prefix with `NEXT_PUBLIC_`). All offline features—including Dashboard, Simulator, My Warungs picker, History, Backups, and the 7-day Weekly Reflection summary—work without an API key.
