import Dexie, { type EntityTable } from "dexie";
import { dateOffsetLocal, todayLocalISO } from "@/lib/dates";

export type AccountType = "cash" | "bank" | "ewallet";
export type Personality = "roast" | "honest" | "coach";
export type TransactionType = "expense" | "income";

export interface Account {
  id?: number;
  name: string;
  type: AccountType;
  balance: number;
  updatedAt: number;
}

export interface Bill {
  id?: number;
  name: string;
  amount: number;
  dueDate: string;
  category: string;
  isPaid: boolean;
  priority: "urgent" | "normal";
}

export interface Debt {
  id?: number;
  name: string;
  totalRemaining: number;
  monthlyPayment: number;
  dueDay: number;
  monthsLeft: number;
  interestRate?: number;
}

export interface Goal {
  id?: number;
  name: string;
  targetAmount: number;
  savedAmount: number;
  monthlyContribution: number;
}

export interface Transaction {
  id?: number;
  title: string;
  amount: number;
  category: string;
  type: TransactionType;
  date: string;
  note?: string;
}

export interface IncomeSchedule {
  id?: number;
  source: string;
  amount: number;
  expectedDay: number;
  isRecurring: boolean;
}

export interface Setting {
  id: string;
  key: string;
  value: string;
}

export interface Cooldown {
  id?: number;
  itemName: string;
  price: number;
  reason: string;
  verdict: "buy" | "wait" | "skip";
  createdAt: number;
  expiresAt: number;
  status: "cooling" | "bought" | "skipped";
}

export interface Warung {
  id?: number;
  name: string;
  location?: string;
  category: string;
  updatedAt: number;
}

export interface MenuItem {
  id?: number;
  warungId: number;
  name: string;
  price: number;
  category?: string;
  isFavorite?: boolean;
  note?: string;
}

export class SpendBuddyDB extends Dexie {
  accounts!: EntityTable<Account, "id">;
  bills!: EntityTable<Bill, "id">;
  debts!: EntityTable<Debt, "id">;
  goals!: EntityTable<Goal, "id">;
  transactions!: EntityTable<Transaction, "id">;
  incomeSchedule!: EntityTable<IncomeSchedule, "id">;
  settings!: EntityTable<Setting, "id">;
  cooldowns!: EntityTable<Cooldown, "id">;
  warungs!: EntityTable<Warung, "id">;
  menuItems!: EntityTable<MenuItem, "id">;

  constructor() {
    super("SpendBuddyDB");
    this.version(1).stores({
      accounts: "++id, name, type",
      bills: "++id, dueDate, isPaid, priority",
      debts: "++id, dueDay",
      goals: "++id, name",
      transactions: "++id, date, type, category",
      incomeSchedule: "++id, expectedDay, isRecurring",
      settings: "id, key",
    });
    this.version(2).stores({
      accounts: "++id, name, type",
      bills: "++id, dueDate, isPaid, priority",
      debts: "++id, dueDay",
      goals: "++id, name",
      transactions: "++id, date, type, category",
      incomeSchedule: "++id, expectedDay, isRecurring",
      settings: "id, key",
      cooldowns: "++id, status, expiresAt, createdAt",
    });
    this.version(3).stores({
      accounts: "++id, name, type",
      bills: "++id, dueDate, isPaid, priority",
      debts: "++id, dueDay",
      goals: "++id, name",
      transactions: "++id, date, type, category",
      incomeSchedule: "++id, expectedDay, isRecurring",
      settings: "id, key",
      cooldowns: "++id, status, expiresAt, createdAt",
      warungs: "++id, name, category, updatedAt",
      menuItems: "++id, warungId, price, category, isFavorite",
    });
  }
}

export const db = new SpendBuddyDB();

const demoAccounts: Omit<Account, "updatedAt">[] = [
  { name: "Bank Jago", type: "bank", balance: 1_850_000 },
  { name: "OVO", type: "ewallet", balance: 285_000 },
  { name: "GoPay", type: "ewallet", balance: 142_000 },
  { name: "Cash", type: "cash", balance: 175_000 },
];

function dateOffset(days: number): string {
  return dateOffsetLocal(days);
}

export async function seedDemoData(): Promise<void> {
  await db.transaction(
    "rw",
    [db.accounts, db.bills, db.debts, db.goals, db.transactions, db.incomeSchedule, db.settings, db.cooldowns, db.warungs, db.menuItems],
    async () => {
      await Promise.all([
        db.accounts.clear(),
        db.bills.clear(),
        db.debts.clear(),
        db.goals.clear(),
        db.transactions.clear(),
        db.incomeSchedule.clear(),
        db.cooldowns.clear(),
        db.warungs.clear(),
        db.menuItems.clear(),
      ]);
      await db.accounts.bulkAdd(demoAccounts.map((account) => ({ ...account, updatedAt: Date.now() })));
      await db.bills.bulkAdd([
        { name: "Internet kos", amount: 275_000, dueDate: dateOffset(2), category: "Utilities", isPaid: false, priority: "urgent" },
        { name: "Listrik", amount: 120_000, dueDate: dateOffset(8), category: "Utilities", isPaid: false, priority: "normal" },
        { name: "Paket data", amount: 65_000, dueDate: dateOffset(12), category: "Utilities", isPaid: true, priority: "normal" },
      ]);
      await db.debts.add({
        name: "Cicilan laptop",
        totalRemaining: 2_400_000,
        monthlyPayment: 400_000,
        dueDay: 15,
        monthsLeft: 6,
      });
      await db.goals.add({
        name: "Dana darurat",
        targetAmount: 5_000_000,
        savedAmount: 1_650_000,
        monthlyContribution: 500_000,
      });
      await db.transactions.bulkAdd([
        { title: "Nasi ayam Bu Sari", amount: 22_000, category: "Food", type: "expense", date: dateOffset(-1), note: "Warung dekat kampus" },
        { title: "Kopi dan roti", amount: 28_000, category: "Food", type: "expense", date: dateOffset(-2) },
        { title: "Uang saku bulanan", amount: 2_500_000, category: "Allowance", type: "income", date: dateOffset(-4) },
        { title: "Makan malam warung", amount: 18_000, category: "Food", type: "expense", date: dateOffset(-5) },
        { title: "Ojek ke kampus", amount: 16_000, category: "Transport", type: "expense", date: dateOffset(-6) },
      ]);
      await db.incomeSchedule.put({ id: 1, source: "Uang saku", amount: 2_500_000, expectedDay: 5, isRecurring: true });
      await db.settings.bulkPut([
        { id: "demoMode", key: "demoMode", value: "true" },
        { id: "activePersonality", key: "activePersonality", value: "honest" },
        { id: "dailyFoodBudget", key: "dailyFoodBudget", value: "60000" },
      ]);
      const now = Date.now();
      const wartegId = await db.warungs.add({
        name: "Warteg Bahari Cisitu",
        location: "Cisitu Lama, Bandung",
        category: "Warteg",
        updatedAt: now,
      });
      const mieAyamId = await db.warungs.add({
        name: "Mie Ayam Bakso Mas Yanto",
        location: "Dago Atas, Bandung",
        category: "Mie & Bakso",
        updatedAt: now,
      });
      const nasgorId = await db.warungs.add({
        name: "Nasi Goreng Mafia Dipatiukur",
        location: "Dipatiukur, Bandung",
        category: "Nasi Goreng",
        updatedAt: now,
      });
      const seblakId = await db.warungs.add({
        name: "Seblak Teh Rini",
        location: "Tamansari, Bandung",
        category: "Seblak",
        updatedAt: now,
      });
      await db.menuItems.bulkAdd([
        { warungId: wartegId!, name: "Nasi + Telur Dadar + Sayur", price: 12_000, category: "Warteg", isFavorite: true, note: "Paling hemat" },
        { warungId: wartegId!, name: "Nasi + Ayam Goreng + Tempe", price: 18_000, category: "Warteg", isFavorite: false },
        { warungId: wartegId!, name: "Nasi + Rendang + Es Teh", price: 25_000, category: "Warteg", isFavorite: false },
        { warungId: mieAyamId!, name: "Mie Ayam Polos", price: 13_000, category: "Mie & Bakso", isFavorite: true },
        { warungId: mieAyamId!, name: "Mie Ayam Bakso", price: 18_000, category: "Mie & Bakso", isFavorite: true, note: "Porsi kenyang" },
        { warungId: mieAyamId!, name: "Mie Ayam Bakso Spesial + Pangsit", price: 24_000, category: "Mie & Bakso", isFavorite: false },
        { warungId: nasgorId!, name: "Nasi Goreng Biasa", price: 16_000, category: "Nasi Goreng", isFavorite: false },
        { warungId: nasgorId!, name: "Nasi Goreng Ayam + Telur", price: 22_000, category: "Nasi Goreng", isFavorite: true },
        { warungId: nasgorId!, name: "Nasi Goreng Spesial Komplit", price: 29_000, category: "Nasi Goreng", isFavorite: false },
        { warungId: seblakId!, name: "Seblak Original Kerupuk + Telur", price: 10_000, category: "Seblak", isFavorite: false },
        { warungId: seblakId!, name: "Seblak Ceker + Bakso + Sosis", price: 17_000, category: "Seblak", isFavorite: true },
        { warungId: seblakId!, name: "Seblak Komplit Seafood", price: 26_000, category: "Seblak", isFavorite: false },
      ]);
    },
  );
}

export async function clearAllData(): Promise<void> {
  await db.transaction(
    "rw",
    [db.accounts, db.bills, db.debts, db.goals, db.transactions, db.incomeSchedule, db.settings, db.cooldowns, db.warungs, db.menuItems],
    async () => {
      await Promise.all([
        db.accounts.clear(),
        db.bills.clear(),
        db.debts.clear(),
        db.goals.clear(),
        db.transactions.clear(),
        db.incomeSchedule.clear(),
        db.settings.clear(),
        db.cooldowns.clear(),
        db.warungs.clear(),
        db.menuItems.clear(),
      ]);
      await db.settings.put({ id: "demoMode", key: "demoMode", value: "false" });
    },
  );
}

export interface BackupData {
  version: 3;
  exportedAt: string;
  accounts: Account[];
  bills: Bill[];
  debts: Debt[];
  goals: Goal[];
  transactions: Transaction[];
  incomeSchedule: IncomeSchedule[];
  settings: Setting[];
  cooldowns: Cooldown[];
  warungs: Warung[];
  menuItems: MenuItem[];
}

export async function exportBackupJSON(): Promise<void> {
  const backup: BackupData = {
    version: 3,
    exportedAt: new Date().toISOString(),
    accounts: await db.accounts.toArray(),
    bills: await db.bills.toArray(),
    debts: await db.debts.toArray(),
    goals: await db.goals.toArray(),
    transactions: await db.transactions.toArray(),
    incomeSchedule: await db.incomeSchedule.toArray(),
    settings: await db.settings.toArray(),
    cooldowns: await db.cooldowns.toArray(),
    warungs: await db.warungs.toArray(),
    menuItems: await db.menuItems.toArray(),
  };
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `spend-buddy-backup-${todayLocalISO()}.json`;
  anchor.click();
  URL.revokeObjectURL(url);
}

export async function importBackupJSON(file: File): Promise<void> {
  const parsed: unknown = JSON.parse(await file.text());
  if (!parsed || typeof parsed !== "object" || !("version" in parsed) || (parsed.version !== 1 && parsed.version !== 2 && parsed.version !== 3)) {
    throw new Error("This backup file is invalid or uses an unsupported version.");
  }
  const backupVersion = parsed.version;
  const candidate = parsed as Partial<Omit<BackupData, "version">>;
  const collections: (keyof Pick<BackupData, "accounts" | "bills" | "debts" | "goals" | "transactions" | "incomeSchedule" | "settings">)[] = [
    "accounts", "bills", "debts", "goals", "transactions", "incomeSchedule", "settings",
  ];
  if (collections.some((key) => !Array.isArray(candidate[key]))) {
    throw new Error("This backup is missing one or more data collections.");
  }
  if ((backupVersion === 2 || backupVersion === 3) && !Array.isArray(candidate.cooldowns)) {
    throw new Error("This backup is missing cooldown data.");
  }
  if (backupVersion === 3 && (!Array.isArray(candidate.warungs) || !Array.isArray(candidate.menuItems))) {
    throw new Error("This backup is missing warung or menu item data.");
  }
  await db.transaction(
    "rw",
    [db.accounts, db.bills, db.debts, db.goals, db.transactions, db.incomeSchedule, db.settings, db.cooldowns, db.warungs, db.menuItems],
    async () => {
      await Promise.all([
        db.accounts.clear(),
        db.bills.clear(),
        db.debts.clear(),
        db.goals.clear(),
        db.transactions.clear(),
        db.incomeSchedule.clear(),
        db.settings.clear(),
        db.cooldowns.clear(),
        db.warungs.clear(),
        db.menuItems.clear(),
      ]);
      await Promise.all([
        db.accounts.bulkPut(candidate.accounts!),
        db.bills.bulkPut(candidate.bills!),
        db.debts.bulkPut(candidate.debts!),
        db.goals.bulkPut(candidate.goals!),
        db.transactions.bulkPut(candidate.transactions!),
        db.incomeSchedule.bulkPut(candidate.incomeSchedule!),
        db.settings.bulkPut(candidate.settings!),
        db.cooldowns.bulkPut(candidate.cooldowns ?? []),
        db.warungs.bulkPut(candidate.warungs ?? []),
        db.menuItems.bulkPut(candidate.menuItems ?? []),
      ]);
    },
  );
}

export async function persistStorage(): Promise<void> {
  if (typeof navigator !== "undefined" && navigator.storage?.persist) {
    await navigator.storage.persist();
  }
}
