import { GoogleGenAI, Type } from "@google/genai";
import { getGeminiModel } from "@/lib/gemini";

const MAX_AUDIO_BASE64_LENGTH = 7_000_000;
const ALLOWED_AUDIO_MIME_TYPES = new Set([
  "audio/mp4",
  "audio/webm",
  "audio/ogg",
  "audio/wav",
  "audio/mpeg",
  "audio/aac",
  "audio/x-m4a",
]);

const responseSchema = {
  type: Type.OBJECT,
  properties: {
    transcript: {
      type: Type.STRING,
      description: "Clean verbatim transcription of the spoken audio in Indonesian or English.",
    },
  },
  required: ["transcript"],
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
    return errorResponse("Invalid transcription payload.", 400);
  }

  const { audioBase64, mimeType, languageHint } = body;
  const hint =
    languageHint === "id-ID" || languageHint === "en-US" || languageHint === "mixed"
      ? languageHint
      : "mixed";
  if (typeof audioBase64 !== "string" || audioBase64.trim().length === 0) {
    return errorResponse("Audio recording is required.", 400);
  }
  if (audioBase64.length > MAX_AUDIO_BASE64_LENGTH) {
    return errorResponse("Audio recording is too large. Keep recordings under 30 seconds.", 413);
  }
  if (typeof mimeType !== "string") {
    return errorResponse("A valid audio mimeType is required.", 400);
  }

  const normalizedMime = mimeType.split(";")[0].trim().toLowerCase();
  if (!ALLOWED_AUDIO_MIME_TYPES.has(normalizedMime)) {
    return errorResponse("Unsupported audio format for transcription.", 400);
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return errorResponse("Voice transcription is unavailable because GEMINI_API_KEY is not configured on the server.", 503);
  }

  const base64Data = extractBase64Payload(audioBase64);
  if (base64Data.length === 0) {
    return errorResponse("Audio payload is empty.", 400);
  }

  try {
    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
      model: getGeminiModel(),
      contents: [
        {
          role: "user",
          parts: [
            { inlineData: { data: base64Data, mimeType: normalizedMime } },
            {
              text:
                hint === "id-ID"
                  ? "Transcribe this Indonesian spoken purchase question verbatim. Keep Indonesian slang or English product names natural. If no speech is audible, return an empty string."
                  : hint === "en-US"
                    ? "Transcribe this English spoken purchase question verbatim. If no speech is audible, return an empty string."
                    : "Transcribe this spoken purchase question verbatim in Indonesian, English, or mixed Indonesian-English code-switching. If no speech is audible, return an empty string.",
            },
          ],
        },
      ],
      config: {
        temperature: 0.1,
        maxOutputTokens: 400,
        responseMimeType: "application/json",
        responseSchema,
      },
    });

    const text = response.text;
    if (!text) {
      return errorResponse("The AI returned an empty transcription. Please try again.", 502);
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return errorResponse("The AI returned an unreadable transcription response.", 502);
    }

    if (!isRecord(parsed) || typeof parsed.transcript !== "string") {
      return errorResponse("The AI response did not match the transcription format.", 502);
    }

    return Response.json({ transcript: parsed.transcript.trim().slice(0, 500) });
  } catch (error) {
    console.error("Gemini transcription failed.", error);
    return errorResponse("Could not transcribe audio. Check your connection and try again.", 502);
  }
}
