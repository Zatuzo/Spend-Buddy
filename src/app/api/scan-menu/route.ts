import { GoogleGenAI, Type } from "@google/genai";
import { getGeminiModel } from "@/lib/gemini";

const MAX_BASE64_LENGTH = 7_000_000;
const MAX_DAILY_BUDGET = 1_000_000_000;
const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
]);

type Personality = "roast" | "honest" | "coach";
type ValueScore = "great" | "fair" | "overpriced";

export interface ScannedMenuItem {
  name: string;
  price: number;
  valueScore: ValueScore;
  note: string;
}

export interface ScanMenuResponse {
  warungNameGuess: string;
  items: ScannedMenuItem[];
  bestPick: {
    name: string;
    price: number;
    reason: string;
  };
  eatAtHomeAlternative: string;
  spokenReply: string;
}

const responseSchema = {
  type: Type.OBJECT,
  properties: {
    warungNameGuess: {
      type: Type.STRING,
      description: "Warung or restaurant name if visible on the menu, otherwise empty string.",
    },
    items: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          price: { type: Type.NUMBER },
          valueScore: {
            type: Type.STRING,
            format: "enum",
            enum: ["great", "fair", "overpriced"],
          },
          note: { type: Type.STRING },
        },
        required: ["name", "price", "valueScore", "note"],
      },
    },
    bestPick: {
      type: Type.OBJECT,
      properties: {
        name: { type: Type.STRING },
        price: { type: Type.NUMBER },
        reason: { type: Type.STRING },
      },
      required: ["name", "price", "reason"],
    },
    eatAtHomeAlternative: {
      type: Type.STRING,
      description: "Short realistic eat-at-home suggestion if budget is tight.",
    },
    spokenReply: {
      type: Type.STRING,
      description: "One or two natural sentences for TTS, without markdown or emoji.",
    },
  },
  required: ["warungNameGuess", "items", "bestPick", "eatAtHomeAlternative", "spokenReply"],
};

const personalityInstructions: Record<Personality, string> = {
  roast: "Be a witty, sarcastic Indonesian/English Gen-Z friend who protects the user's wallet from overpriced menu items. Keep it playful, never cruel.",
  honest: "Be a straight-shooting, practical friend. Give clear value-for-money advice with zero fluff.",
  coach: "Be a calm, supportive financial coach. Focus on nutrition, value, and staying within the daily allowance.",
};

function errorResponse(message: string, status: number): Response {
  return Response.json({ error: message }, { status });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function extractBase64Payload(input: string): string {
  const commaIndex = input.indexOf(",");
  if (input.startsWith("data:") && commaIndex !== -1) {
    return input.slice(commaIndex + 1).trim();
  }
  return input.trim();
}

export async function POST(request: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse("Request body must be valid JSON.", 400);
  }

  if (!isRecord(body)) {
    return errorResponse("Invalid request payload.", 400);
  }

  const { imageBase64, mimeType, dailyBudget, personality } = body;
  if (typeof imageBase64 !== "string" || imageBase64.trim().length === 0) {
    return errorResponse("Menu image is required.", 400);
  }
  if (imageBase64.length > MAX_BASE64_LENGTH) {
    return errorResponse("Menu image is too large. Please use a smaller photo.", 413);
  }
  if (typeof mimeType !== "string" || !ALLOWED_MIME_TYPES.has(mimeType.toLowerCase())) {
    return errorResponse("Unsupported image format. Please use JPEG, PNG, or WebP.", 400);
  }
  if (typeof dailyBudget !== "number" || !Number.isFinite(dailyBudget) || dailyBudget < 0 || dailyBudget > MAX_DAILY_BUDGET) {
    return errorResponse("A valid dailyBudget number is required.", 400);
  }
  if (personality !== "roast" && personality !== "honest" && personality !== "coach") {
    return errorResponse("Personality must be roast, honest, or coach.", 400);
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return errorResponse("Menu scanning is unavailable because GEMINI_API_KEY is not configured on the server.", 503);
  }

  const base64Data = extractBase64Payload(imageBase64);
  if (base64Data.length === 0) {
    return errorResponse("Menu image payload is empty.", 400);
  }
  const systemInstruction = [
    "You are Spend Buddy's Menu Vision Scanner. Extract food/drink items and prices in Indonesian Rupiah (IDR) from the menu image.",
    personalityInstructions[personality],
    `The user's safe daily allowance is Rp${Math.round(dailyBudget).toLocaleString("id-ID")}.`,
    "Convert shorthand prices like '15k' or '15.000' or '15' (when clearly thousands) into integer IDR (e.g. 15000).",
    "Score each item's valueScore as 'great', 'fair', or 'overpriced' relative to typical Indonesian student/warung pricing and the user's dailyBudget.",
    "Pick the single best bang-for-the-buck item under dailyBudget for bestPick (or the cheapest reasonable item if all exceed dailyBudget, noting that it exceeds the budget).",
    "Provide a short, realistic eatAtHomeAlternative.",
    "spokenReply must be 1-2 natural sentences for TTS with no markdown and no emojis.",
  ].join("\n");

  try {
    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
      model: getGeminiModel(),
      contents: [
        {
          role: "user",
          parts: [
            { inlineData: { data: base64Data, mimeType } },
            { text: "Scan this menu and recommend the best value meal within my daily budget." },
          ],
        },
      ],
      config: {
        systemInstruction,
        temperature: 0.3,
        maxOutputTokens: 1600,
        responseMimeType: "application/json",
        responseSchema,
      },
    });

    const text = response.text;
    if (!text) {
      return errorResponse("The AI returned an empty menu scan. Please try again.", 502);
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return errorResponse("The AI returned an unreadable menu response. Please try again.", 502);
    }

    if (
      !isRecord(parsed) ||
      !Array.isArray(parsed.items) ||
      !isRecord(parsed.bestPick) ||
      typeof parsed.eatAtHomeAlternative !== "string" ||
      typeof parsed.spokenReply !== "string"
    ) {
      return errorResponse("The AI response did not match the expected menu format.", 502);
    }

    const sanitizedItems: ScannedMenuItem[] = parsed.items
      .filter((item): item is Record<string, unknown> => isRecord(item) && typeof item.name === "string" && item.name.trim().length > 0)
      .slice(0, 60)
      .map((item) => {
        const rawPrice = typeof item.price === "number" && Number.isFinite(item.price) ? item.price : 0;
        const valueScore: ValueScore =
          item.valueScore === "great" || item.valueScore === "fair" || item.valueScore === "overpriced"
            ? item.valueScore
            : "fair";
        return {
          name: String(item.name).trim().slice(0, 120),
          price: Math.min(MAX_DAILY_BUDGET, Math.max(0, Math.round(rawPrice))),
          valueScore,
          note: typeof item.note === "string" ? item.note.trim().slice(0, 200) : "",
        };
      });

    const bestPickPrice =
      typeof parsed.bestPick.price === "number" && Number.isFinite(parsed.bestPick.price)
        ? Math.min(MAX_DAILY_BUDGET, Math.max(0, Math.round(parsed.bestPick.price)))
        : 0;

    const sanitizedResponse: ScanMenuResponse = {
      warungNameGuess: typeof parsed.warungNameGuess === "string" ? parsed.warungNameGuess.trim().slice(0, 100) : "",
      items: sanitizedItems,
      bestPick: {
        name: typeof parsed.bestPick.name === "string" && parsed.bestPick.name.trim() ? parsed.bestPick.name.trim().slice(0, 120) : "Best Value Pick",
        price: bestPickPrice,
        reason: typeof parsed.bestPick.reason === "string" ? parsed.bestPick.reason.trim().slice(0, 300) : "",
      },
      eatAtHomeAlternative: parsed.eatAtHomeAlternative.trim().slice(0, 240),
      spokenReply: parsed.spokenReply.trim().slice(0, 320),
    };

    return Response.json(sanitizedResponse);
  } catch (error) {
    console.error("Gemini menu scan failed.", error);
    return errorResponse("The menu scanner could not respond. Check your connection and try again.", 502);
  }
}
