import { GoogleGenAI, Type } from "@google/genai";
import { getGeminiModel } from "@/lib/gemini";

type Personality = "roast" | "honest" | "coach";

export interface ReflectRequestPayload {
  totalSpent: number;
  totalIncome: number;
  netCashflow: number;
  previousTotalSpent: number;
  spentChangePercent: number | null;
  topCategories: { category: string; total: number; count: number; share: number }[];
  topDays: { day: string; total: number; count: number }[];
  biggestExpenseAmount: number | null;
  biggestExpenseCategory: string | null;
  cooldownStats: {
    skippedCount: number;
    skippedSavedTotal: number;
    boughtCount: number;
  };
  recurringTriggers: string[];
  personality: Personality;
}

export interface ReflectResponsePayload {
  headline: string;
  summary: string;
  triggers: string[];
  nextWeekActions: string[];
  spokenReply: string;
}

const responseSchema = {
  type: Type.OBJECT,
  properties: {
    headline: {
      type: Type.STRING,
      description: "Short punchy title, maximum 8 words.",
    },
    summary: {
      type: Type.STRING,
      description: "2-3 concise sentences interpreting the week's numbers.",
    },
    triggers: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: "2-3 short strings identifying likely spending triggers.",
    },
    nextWeekActions: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: "2-3 concrete, realistic adjustments for next week.",
    },
    spokenReply: {
      type: Type.STRING,
      description: "1-2 natural sentences for TTS, without markdown or emoji.",
    },
  },
  required: ["headline", "summary", "triggers", "nextWeekActions", "spokenReply"],
};

const personalityInstructions: Record<Personality, string> = {
  roast: "Be a witty, sarcastic Indonesian/English Gen-Z friend roasting the user's weekly spending habits. Keep it playful, never cruel.",
  honest: "Be a straight-shooting, practical friend. Give clear observations and actionable adjustments with zero fluff.",
  coach: "Be a calm, supportive financial coach. Highlight wins (like skipped cooldowns) and gently reframe triggers.",
};

function errorResponse(message: string, status: number): Response {
  return Response.json({ error: message }, { status });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export async function POST(request: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse("Request body must be valid JSON.", 400);
  }

  if (!isRecord(body)) {
    return errorResponse("Invalid reflection payload.", 400);
  }

  const {
    totalSpent,
    totalIncome,
    netCashflow,
    previousTotalSpent,
    spentChangePercent,
    topCategories,
    topDays,
    biggestExpenseAmount,
    biggestExpenseCategory,
    cooldownStats,
    recurringTriggers,
    personality,
  } = body;

  if (
    !isFiniteNumber(totalSpent) ||
    !isFiniteNumber(totalIncome) ||
    !isFiniteNumber(netCashflow) ||
    !isFiniteNumber(previousTotalSpent) ||
    (spentChangePercent !== null && !isFiniteNumber(spentChangePercent)) ||
    !Array.isArray(topCategories) ||
    !Array.isArray(topDays) ||
    !isRecord(cooldownStats) ||
    !Array.isArray(recurringTriggers) ||
    (personality !== "roast" && personality !== "honest" && personality !== "coach")
  ) {
    return errorResponse("Reflection summary fields are invalid.", 400);
  }

  const validCategories = topCategories.every(
    (c) =>
      isRecord(c) &&
      typeof c.category === "string" &&
      isFiniteNumber(c.total) &&
      isFiniteNumber(c.count) &&
      isFiniteNumber(c.share),
  );
  const validDays = topDays.every(
    (d) => isRecord(d) && typeof d.day === "string" && isFiniteNumber(d.total) && isFiniteNumber(d.count),
  );
  const validCooldowns =
    isFiniteNumber(cooldownStats.skippedCount) &&
    isFiniteNumber(cooldownStats.skippedSavedTotal) &&
    isFiniteNumber(cooldownStats.boughtCount);

  if (!validCategories || !validDays || !validCooldowns) {
    return errorResponse("Reflection summary contains invalid numeric or category values.", 400);
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return errorResponse("Weekly reflection AI is unavailable because GEMINI_API_KEY is not configured on the server.", 503);
  }

  const sanitizedInput: ReflectRequestPayload = {
    totalSpent,
    totalIncome,
    netCashflow,
    previousTotalSpent,
    spentChangePercent,
    topCategories: topCategories.slice(0, 8).map((c) => ({
      category: String((c as Record<string, unknown>).category ?? "Other"),
      total: Number((c as Record<string, unknown>).total ?? 0),
      count: Number((c as Record<string, unknown>).count ?? 0),
      share: Number((c as Record<string, unknown>).share ?? 0),
    })),
    topDays: topDays.slice(0, 7).map((d) => ({
      day: String((d as Record<string, unknown>).day ?? ""),
      total: Number((d as Record<string, unknown>).total ?? 0),
      count: Number((d as Record<string, unknown>).count ?? 0),
    })),
    biggestExpenseAmount: isFiniteNumber(biggestExpenseAmount) ? biggestExpenseAmount : null,
    biggestExpenseCategory: typeof biggestExpenseCategory === "string" ? biggestExpenseCategory : null,
    cooldownStats: {
      skippedCount: Number(cooldownStats.skippedCount ?? 0),
      skippedSavedTotal: Number(cooldownStats.skippedSavedTotal ?? 0),
      boughtCount: Number(cooldownStats.boughtCount ?? 0),
    },
    recurringTriggers: recurringTriggers.slice(0, 6).map(String),
    personality,
  };

  const systemInstruction = [
    "You are Spend Buddy's Weekly Reflection assistant. Analyze the user's aggregated 7-day financial summary in IDR.",
    personalityInstructions[personality],
    "Ground your observations strictly in the provided numeric and category summaries. Do not invent transactions or account names.",
    "Return valid JSON matching the schema: headline (max 8 words), summary (2-3 concise sentences), triggers (2-3 short strings), nextWeekActions (2-3 concrete adjustments), and spokenReply (1-2 natural sentences for TTS with no markdown or emojis).",
  ].join("\n");

  try {
    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
      model: getGeminiModel(),
      contents: JSON.stringify(sanitizedInput),
      config: {
        systemInstruction,
        temperature: 0.6,
        maxOutputTokens: 700,
        responseMimeType: "application/json",
        responseSchema,
      },
    });

    const text = response.text;
    if (!text) {
      return errorResponse("The AI returned an empty reflection. Please try again.", 502);
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return errorResponse("The AI returned an unreadable reflection response.", 502);
    }

    if (
      !isRecord(parsed) ||
      typeof parsed.headline !== "string" ||
      parsed.headline.trim().length === 0 ||
      typeof parsed.summary !== "string" ||
      parsed.summary.trim().length === 0 ||
      !Array.isArray(parsed.triggers) ||
      !Array.isArray(parsed.nextWeekActions) ||
      typeof parsed.spokenReply !== "string" ||
      parsed.spokenReply.trim().length === 0
    ) {
      return errorResponse("The AI response did not match the reflection format.", 502);
    }

    const sanitizedResponse: ReflectResponsePayload = {
      headline: parsed.headline.trim().slice(0, 120),
      summary: parsed.summary.trim().slice(0, 600),
      triggers: parsed.triggers.filter((t): t is string => typeof t === "string" && t.trim().length > 0).slice(0, 5),
      nextWeekActions: parsed.nextWeekActions.filter((a): a is string => typeof a === "string" && a.trim().length > 0).slice(0, 5),
      spokenReply: parsed.spokenReply.trim().slice(0, 320),
    };

    return Response.json(sanitizedResponse);
  } catch (error) {
    console.error("Gemini weekly reflection failed.", error);
    return errorResponse("The reflection service could not respond. Check your connection and try again.", 502);
  }
}
