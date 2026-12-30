import type {
  Account,
  Bill,
  Cooldown,
  Debt,
  Goal,
  IncomeSchedule,
  Transaction,
} from "@/lib/db";

export type HealthStatus = "green" | "yellow" | "red";

export interface FinancialHealth {
  totalCash: number;
  unpaidBillsTotal: number;
  urgentBillsTotal: number;
  monthlyDebtTotal: number;
  freeCash: number;
  daysUntilNextIncome: number;
  safeDailyAllowance: number;
  status: HealthStatus;
}

function daysUntilDay(day: number, today = new Date()): number {
  const currentDay = today.getDate();
  const target = new Date(today.getFullYear(), today.getMonth(), day);
  if (day < currentDay) target.setMonth(target.getMonth() + 1);
  return Math.max(1, Math.ceil((target.getTime() - today.getTime()) / 86_400_000));
}

function daysBetween(today: Date, date: string): number {
  const due = new Date(`${date}T00:00:00`);
  if (Number.isNaN(due.getTime())) return Number.POSITIVE_INFINITY;
  return Math.ceil((due.getTime() - new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()) / 86_400_000);
}

export function computeFinancialHealth(
  accounts: Account[] = [],
  bills: Bill[] = [],
  debts: Debt[] = [],
  _transactions: Transaction[] = [],
  incomeSchedule: IncomeSchedule[] = [],
  today = new Date(),
): FinancialHealth {
  void _transactions;
  const totalCash = accounts.reduce((sum, account) => sum + account.balance, 0);
  const unpaidBills = bills.filter((bill) => !bill.isPaid);
  const unpaidBillsTotal = unpaidBills.reduce((sum, bill) => sum + bill.amount, 0);
  const urgentBillsTotal = unpaidBills
    .filter((bill) => bill.priority === "urgent" && daysBetween(today, bill.dueDate) <= 5)
    .reduce((sum, bill) => sum + bill.amount, 0);
  const monthlyDebtTotal = debts
    .filter((debt) => debt.totalRemaining > 0 && debt.monthsLeft > 0)
    .reduce((sum, debt) => sum + debt.monthlyPayment, 0);
  const freeCash = totalCash - unpaidBillsTotal - monthlyDebtTotal;
  const nextIncomeDays = incomeSchedule.length
    ? Math.min(...incomeSchedule.map((income) => daysUntilDay(income.expectedDay, today)))
    : 30;
  const daysUntilNextIncome = Math.max(1, nextIncomeDays);
  const safeDailyAllowance = Math.floor(freeCash / daysUntilNextIncome);
  const status: HealthStatus =
    freeCash <= 0 || safeDailyAllowance < 25_000
      ? "red"
      : safeDailyAllowance < 60_000 || urgentBillsTotal > 0
        ? "yellow"
        : "green";

  return {
    totalCash,
    unpaidBillsTotal,
    urgentBillsTotal,
    monthlyDebtTotal,
    freeCash,
    daysUntilNextIncome,
    safeDailyAllowance,
    status,
  };
}

export interface PurchaseSimulation {
  newFreeCash: number;
  newSafeDailyAllowance: number;
  newStatus: HealthStatus;
  opportunityCostDays: { goalName: string; days: number }[];
}

export function simulatePurchaseAffordability(
  amount: number,
  health: FinancialHealth,
  goals: Goal[],
): PurchaseSimulation {
  const safeAmount = Math.max(0, amount);
  const newFreeCash = health.freeCash - safeAmount;
  const newSafeDailyAllowance = Math.floor(newFreeCash / Math.max(1, health.daysUntilNextIncome));
  const newStatus: HealthStatus =
    newFreeCash <= 0 || newSafeDailyAllowance < 25_000
      ? "red"
      : newSafeDailyAllowance < 60_000 || health.urgentBillsTotal > 0
        ? "yellow"
        : "green";

  return {
    newFreeCash,
    newSafeDailyAllowance,
    newStatus,
    opportunityCostDays: goals.map((goal) => ({
      goalName: goal.name,
      days: goal.monthlyContribution > 0
        ? Math.ceil((safeAmount / goal.monthlyContribution) * 30)
        : 0,
    })),
  };
}

export interface InstallmentProjection {
  month: number;
  monthlyPayment: number;
  totalMonthlyDebtBurden: number;
  remainingCashBuffer: number;
}

export function simulateInstallmentDebt(
  totalAmount: number,
  months: number,
  monthlyInterestRate: number,
  existingMonthlyDebt: number,
  freeCash: number,
): InstallmentProjection[] {
  if (totalAmount <= 0 || !Number.isInteger(months) || months <= 0) return [];
  const rate = Math.max(0, monthlyInterestRate) / 100;
  const monthlyPayment = rate === 0
    ? totalAmount / months
    : totalAmount * (rate * (1 + rate) ** months) / ((1 + rate) ** months - 1);
  return Array.from({ length: months }, (_, index) => ({
    month: index + 1,
    monthlyPayment: Math.ceil(monthlyPayment),
    totalMonthlyDebtBurden: Math.ceil(monthlyPayment) + existingMonthlyDebt,
    remainingCashBuffer: freeCash - (Math.ceil(monthlyPayment) + existingMonthlyDebt),
  }));
}

export interface WeeklyCategoryStat {
  category: string;
  total: number;
  count: number;
  share: number;
}

export interface WeeklyDayStat {
  day: string;
  total: number;
  count: number;
}

export interface WeeklySummary {
  totalSpent: number;
  totalIncome: number;
  netCashflow: number;
  previousTotalSpent: number;
  spentChangePercent: number | null;
  topCategories: WeeklyCategoryStat[];
  topDays: WeeklyDayStat[];
  biggestExpense: {
    title: string;
    amount: number;
    category: string;
    date: string;
  } | null;
  cooldownStats: {
    skippedCount: number;
    skippedSavedTotal: number;
    boughtCount: number;
  };
  recurringTriggers: string[];
}

export function computeWeeklySummary(
  transactions: Transaction[] = [],
  cooldowns: Cooldown[] = [],
  today = new Date(),
): WeeklySummary {
  const endOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 23, 59, 59, 999);
  const startOfLast7 = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6, 0, 0, 0, 0);
  const startOfPrev7 = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 13, 0, 0, 0, 0);

  const last7Tx: Transaction[] = [];
  const prev7Expenses: Transaction[] = [];

  for (const tx of transactions) {
    const parsed = new Date(`${tx.date}T12:00:00`);
    if (Number.isNaN(parsed.getTime())) continue;
    if (parsed >= startOfLast7 && parsed <= endOfToday) {
      last7Tx.push(tx);
    } else if (parsed >= startOfPrev7 && parsed < startOfLast7 && tx.type === "expense") {
      prev7Expenses.push(tx);
    }
  }

  let totalSpent = 0;
  let totalIncome = 0;
  const categoryMap = new Map<string, { total: number; count: number }>();
  const dayMap = new Map<string, { total: number; count: number }>();
  let biggestExpense: WeeklySummary["biggestExpense"] = null;
  let weekendSpent = 0;

  const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

  for (const tx of last7Tx) {
    if (tx.type === "income") {
      totalIncome += tx.amount;
      continue;
    }
    totalSpent += tx.amount;
    const cat = tx.category || "Other";
    const prevCat = categoryMap.get(cat) ?? { total: 0, count: 0 };
    categoryMap.set(cat, { total: prevCat.total + tx.amount, count: prevCat.count + 1 });

    const parsed = new Date(`${tx.date}T12:00:00`);
    if (!Number.isNaN(parsed.getTime())) {
      const dayIdx = parsed.getDay();
      const dayName = dayNames[dayIdx];
      const prevDay = dayMap.get(dayName) ?? { total: 0, count: 0 };
      dayMap.set(dayName, { total: prevDay.total + tx.amount, count: prevDay.count + 1 });
      if (dayIdx === 0 || dayIdx === 6) {
        weekendSpent += tx.amount;
      }
    }

    if (!biggestExpense || tx.amount > biggestExpense.amount) {
      biggestExpense = {
        title: tx.title,
        amount: tx.amount,
        category: cat,
        date: tx.date,
      };
    }
  }

  const previousTotalSpent = prev7Expenses.reduce((sum, tx) => sum + tx.amount, 0);
  const spentChangePercent =
    previousTotalSpent > 0 ? Math.round(((totalSpent - previousTotalSpent) / previousTotalSpent) * 100) : null;

  const topCategories: WeeklyCategoryStat[] = Array.from(categoryMap.entries())
    .map(([category, stat]) => ({
      category,
      total: stat.total,
      count: stat.count,
      share: totalSpent > 0 ? Math.round((stat.total / totalSpent) * 100) : 0,
    }))
    .sort((a, b) => b.total - a.total);

  const topDays: WeeklyDayStat[] = Array.from(dayMap.entries())
    .map(([day, stat]) => ({
      day,
      total: stat.total,
      count: stat.count,
    }))
    .sort((a, b) => b.total - a.total);

  const last7StartMs = startOfLast7.getTime();
  const last7Cooldowns = cooldowns.filter((c) => c.createdAt >= last7StartMs);
  const skipped = last7Cooldowns.filter((c) => c.status === "skipped");
  const bought = last7Cooldowns.filter((c) => c.status === "bought");

  const cooldownStats = {
    skippedCount: skipped.length,
    skippedSavedTotal: skipped.reduce((sum, c) => sum + c.price, 0),
    boughtCount: bought.length,
  };

  const recurringTriggers: string[] = [];
  for (const cat of topCategories) {
    if (cat.count >= 3) {
      recurringTriggers.push(`Frequent ${cat.category} spending (${cat.count}x this week)`);
    }
    if (cat.category.toLowerCase() === "food" && totalSpent > 0 && cat.share > 40) {
      recurringTriggers.push(`Food took ${cat.share}% of weekly spending`);
    }
  }
  if (totalSpent > 0 && weekendSpent / totalSpent > 0.45) {
    recurringTriggers.push(`Weekend spike (${Math.round((weekendSpent / totalSpent) * 100)}% spent Sat–Sun)`);
  }
  if (spentChangePercent !== null && spentChangePercent >= 25) {
    recurringTriggers.push(`Spending up ${spentChangePercent}% vs previous 7 days`);
  }
  if (cooldownStats.boughtCount > 0) {
    recurringTriggers.push(`${cooldownStats.boughtCount} cooldown item(s) still purchased`);
  }

  return {
    totalSpent,
    totalIncome,
    netCashflow: totalIncome - totalSpent,
    previousTotalSpent,
    spentChangePercent,
    topCategories,
    topDays,
    biggestExpense,
    cooldownStats,
    recurringTriggers,
  };
}
