# Spend Buddy

Spend Buddy is a local-first personal finance PWA built with Next.js, TypeScript, Tailwind CSS, and Dexie (IndexedDB). It helps you track real spendable cash, stress-test purchases, scan warung menus for best value, and reflect on weekly spending triggers — all without requiring a cloud database.

## Features

- **Dashboard (`/`)**: Live `freeCash`, `safeDailyAllowance`, health status (`green` / `yellow` / `red`), accounts, upcoming bills, debts, goals, and quick expense logging.
- **Purchase Simulator (`/simulator`)**: Deterministic affordability and installment debt projections before you commit.
- **AI Purchase Consultant (`/consult`)**: Personality-driven (`Strict Roast`, `Honest Friend`, `Calm Coach`) purchase advice with cooldown tracking and TTS (`speechSynthesis`).
- **Menu Vision & Warung Picker (`/food`)**:
  - **Scan Menu**: Client-side image compression + Gemini Vision extraction to find the best bang for your buck under `safeDailyAllowance`.
  - **My Warungs**: Offline deterministic meal picker and local warung menu manager.
- **Weekly Reflection (`/reflect`)**: 7-day deterministic cashflow breakdown, category bars, rule-based trigger detection, and privacy-safe AI weekly roast/reflection.
- **History & Settings (`/history`, `/settings`)**: Full transaction log, Demo Mode (pre-seeded Indonesian student accounts & Bandung warung menus), and JSON export/import backups (v1–v3).

## Architecture & Privacy Model

- **Local-First Storage**: All accounts, bills, debts, goals, transactions, cooldowns, warungs, and menu items live in the browser's IndexedDB via Dexie (`SpendBuddyDB` v3).
- **Zero Raw Data Leakage**:
  - `/api/consult` and `/api/reflect` receive only aggregated numeric/category summaries — never raw transaction lists, notes, or account names.
  - `/api/scan-menu` sends only the compressed menu photo and your `safeDailyAllowance`; images are never persisted to IndexedDB.

## Run Locally

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

To enable AI routes (`/api/consult`, `/api/scan-menu`, `/api/reflect`), set `GEMINI_API_KEY` in `.env.local`:

```text
GEMINI_API_KEY=your_key_here
```

Keep `GEMINI_API_KEY` server-only (never prefix with `NEXT_PUBLIC_`). All offline features—including Dashboard, Simulator, My Warungs picker, History, Backups, and the 7-day Weekly Reflection summary—work without an API key.
