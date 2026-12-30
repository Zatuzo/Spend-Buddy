import type { HealthStatus, PurchaseSimulation } from "@/lib/finance";
import type { Personality } from "@/lib/db";

export interface ConsultationFinancialSummary {
  totalCash: number;
  freeCash: number;
  safeDailyAllowance: number;
  status: HealthStatus;
  unpaidBillsTotal: number;
  monthlyDebtTotal: number;
  daysUntilNextIncome: number;
  activeGoals: {
    targetAmount: number;
    savedAmount: number;
    monthlyContribution: number;
  }[];
}

export type ConsultationPurchaseImpact = Pick<
  PurchaseSimulation,
  "newFreeCash" | "newSafeDailyAllowance" | "newStatus"
> & {
  amount: number;
  opportunityCostDays: number[];
};

export interface ConsultationRequest {
  query: string;
  personality: Personality;
  financialSummary: ConsultationFinancialSummary;
  purchaseImpact?: ConsultationPurchaseImpact;
}

export type ConsultationVerdict = "buy" | "wait" | "skip";

export interface ConsultationResult {
  verdict: ConsultationVerdict;
  headline: string;
  reasoning: string;
  alternative: string;
  cooldownHours: number;
  spokenReply: string;
}
