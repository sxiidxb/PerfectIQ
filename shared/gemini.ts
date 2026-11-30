/**
 * Google Gemini (Nano Banana) client — image generation + text advice.
 * Runs in extension pages/workers and on the local server.
 */

export interface ImageModel {
  id: string;
  label: string;
  note: string;
}

export const IMAGE_MODELS: ImageModel[] = [
  {
    id: "gemini-3.1-flash-lite-image",
    label: "Nano Banana 2 Lite",
    note: "Optional paid engine — the free keyless engine is the default.",
  },
  {
    id: "gemini-nano-banana-2.1",
    label: "Nano Banana 2.1",
    note: "Optional paid engine for best prompt adherence.",
  },
  {
    id: "gemini-3.1-flash-image",
    label: "Nano Banana 2",
    note: "Optional paid engine, higher resolution.",
  },
  {
    id: "gemini-2.5-flash-image",
    label: "Nano Banana (legacy)",
    note: "Deprecated — shuts down March 2027.",
  },
];

export const DEFAULT_IMAGE_MODEL = "gemini-3.1-flash-lite-image";
export const DEFAULT_TEXT_MODEL = "gemini-2.5-flash";

/** True when the model can run on a key without billing (text only). */
export const IMAGE_GENERATION_IS_PAID = true;

export const IMAGE_PRICING_NOTE =
  "Gemini image models are billed per image and unavailable on the free tier, so PerfectIQ defaults to its free keyless engine. AI Coach and suggestions use the free Flash text model.";

const BASE = "https://generativelanguage.googleapis.com/v1beta/models";

export class GeminiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

interface Part {
  text?: string;
  inlineData?: { mimeType?: string; data?: string };
}

interface GeminiResponse {
  candidates?: { content?: { parts?: Part[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
  error?: { message?: string; status?: string };
}

export interface GenerateImageOptions {
  key: string;
  model?: string;
  aspectRatio?: "16:9" | "1:1" | "4:3" | "3:4" | "9:16";
  /** Data URL of a reference image (e.g. a face or previous thumbnail). */
  reference?: string;
  timeoutMs?: number;
}

export interface GeneratedImage {
  dataUrl: string;
  model: string;
  text: string;
}

function splitDataUrl(dataUrl: string): { mimeType: string; data: string } {
  const match = /^data:([^;]+);base64,(.*)$/s.exec(dataUrl);
  if (!match) throw new GeminiError(400, "Reference image is not a valid data URL.");
  return { mimeType: match[1]!, data: match[2]! };
}

async function callGemini(
  model: string,
  key: string,
  body: unknown,
  timeoutMs: number
): Promise<GeminiResponse> {
  if (!key.trim()) {
    throw new GeminiError(
      401,
      "No Google AI key saved. Add one in PerfectIQ settings (Google AI Studio → Get API key)."
    );
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let response: Response;
  try {
    response = await fetch(`${BASE}/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": key.trim(),
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (error) {
    if (controller.signal.aborted) {
      throw new GeminiError(504, "Google AI took too long to respond. Try again.");
    }
    throw new GeminiError(502, "Could not reach the Google AI API. Check your connection.");
  } finally {
    clearTimeout(timer);
  }

  const text = await response.text();
  let json: GeminiResponse = {};
  try {
    json = text ? (JSON.parse(text) as GeminiResponse) : {};
  } catch {
    json = {};
  }

  if (!response.ok) {
    const detail = json.error?.message ?? text.slice(0, 220);
    if (response.status === 400 && /api key/i.test(detail)) {
      throw new GeminiError(401, "That Google AI key was rejected. Check it in settings.");
    }
    if (response.status === 403) {
      throw new GeminiError(403, `This key cannot use ${model}. ${detail}`);
    }
    if (response.status === 429) {
      throw new GeminiError(
        429,
        `Quota exceeded for ${model}. Image models on the Gemini API usually need billing enabled — check Google AI Studio usage. ${detail}`
      );
    }
    if (response.status === 404) {
      throw new GeminiError(404, `${model} is not available on this key. ${detail}`);
    }
    throw new GeminiError(response.status, detail || `Google AI error (${response.status}).`);
  }

  if (json.promptFeedback?.blockReason) {
    throw new GeminiError(400, `Google blocked this prompt (${json.promptFeedback.blockReason}).`);
  }

  return json;
}

export async function generateImage(
  prompt: string,
  options: GenerateImageOptions
): Promise<GeneratedImage> {
  const model = options.model ?? DEFAULT_IMAGE_MODEL;
  const parts: Part[] = [];

  if (options.reference) {
    const { mimeType, data } = splitDataUrl(options.reference);
    parts.push({ inlineData: { mimeType, data } });
  }
  parts.push({ text: prompt });

  const json = await callGemini(
    model,
    options.key,
    {
      contents: [{ role: "user", parts }],
      generationConfig: {
        responseModalities: ["TEXT", "IMAGE"],
        imageConfig: { aspectRatio: options.aspectRatio ?? "16:9" },
      },
    },
    options.timeoutMs ?? 90_000
  );

  const responseParts = json.candidates?.[0]?.content?.parts ?? [];
  const imagePart = responseParts.find((p) => p.inlineData?.data);
  const textPart = responseParts.find((p) => p.text)?.text ?? "";

  if (!imagePart?.inlineData?.data) {
    const reason = json.candidates?.[0]?.finishReason;
    throw new GeminiError(
      422,
      reason === "SAFETY" || reason === "PROHIBITED_CONTENT"
        ? "Google blocked this image. Try a different prompt."
        : "Google returned no image. Try rephrasing, or pick another model."
    );
  }

  return {
    dataUrl: `data:${imagePart.inlineData.mimeType ?? "image/png"};base64,${imagePart.inlineData.data}`,
    model,
    text: textPart,
  };
}

export async function generateText(
  prompt: string,
  options: { key: string; model?: string; timeoutMs?: number }
): Promise<string> {
  const model = options.model ?? DEFAULT_TEXT_MODEL;
  const json = await callGemini(
    model,
    options.key,
    { contents: [{ role: "user", parts: [{ text: prompt }] }] },
    options.timeoutMs ?? 45_000
  );
  const text = (json.candidates?.[0]?.content?.parts ?? [])
    .map((p) => p.text ?? "")
    .join("")
    .trim();
  if (!text) throw new GeminiError(422, "Google returned an empty answer. Try again.");
  return text;
}
