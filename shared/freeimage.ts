/**
 * Free, keyless thumbnail engine.
 *
 * Google's Gemini image models are not available on the free tier, so
 * PerfectIQ ships a no-key, no-card image backend as the default. It is a
 * plain GET URL that returns a JPEG, which works from the extension worker
 * and from the local server without any credentials.
 */

export const FREE_IMAGE_ENGINE = "free";
export const GEMINI_IMAGE_ENGINE = "gemini";

export type ThumbnailEngine = typeof FREE_IMAGE_ENGINE | typeof GEMINI_IMAGE_ENGINE;

export interface FreeImageOptions {
  width?: number;
  height?: number;
  seed?: number;
  model?: string;
}

/** Build the public image URL. Same prompt + seed returns the same picture. */
export function freeImageUrl(prompt: string, options: FreeImageOptions = {}): string {
  const width = options.width ?? 1280;
  const height = options.height ?? 720;
  const seed = options.seed ?? Math.floor(Math.random() * 1_000_000);
  // Keep the request minimal: the anonymous tier only reliably serves its
  // classic endpoint, and extra model/enhance parameters can return 5xx.
  const params = new URLSearchParams({
    width: String(width),
    height: String(height),
    seed: String(seed),
    safe: "true",
  });
  if (options.model) params.set("model", options.model);
  return `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?${params.toString()}`;
}

function toBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/**
 * Fetch the free image and return it as a data URL so it can be previewed,
 * downloaded and (where the page allows) handed to YouTube's uploader.
 */
export async function fetchFreeImage(
  prompt: string,
  options: FreeImageOptions & { timeoutMs?: number } = {}
): Promise<{ dataUrl: string; url: string; seed: number; model: string }> {
  const seed = options.seed ?? Math.floor(Math.random() * 1_000_000);
  const url = freeImageUrl(prompt, { ...options, seed });
  // The public engine occasionally answers 5xx while its workers warm up, so
  // retry the same seeded URL a couple of times before giving up.
  let response: Response | null = null;
  let lastStatus = 0;
  for (let attempt = 0; attempt < 3; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 75_000);
    try {
      response = await fetch(url, { cache: "no-store", signal: controller.signal });
      lastStatus = response.status;
    } catch {
      response = null;
      lastStatus = controller.signal.aborted ? 504 : 0;
    } finally {
      clearTimeout(timer);
    }

    if (response?.ok) break;
    if (lastStatus === 402 || lastStatus === 429) break;
    if (attempt < 2) await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
  }

  if (!response) {
    throw new Error("Could not reach the free image engine. Check your connection and try again.");
  }

  if (!response.ok) {
    if (response.status === 402 || response.status === 429) {
      throw new Error(
        "The free image engine is busy (it allows about one image every 45 seconds). Wait a moment and generate again — it costs nothing."
      );
    }
    throw new Error(
      `The free image engine is busy right now (${response.status}). Wait a few seconds and press Generate again — it costs nothing.`
    );
  }

  const buffer = await response.arrayBuffer();
  if (!buffer.byteLength) throw new Error("The free image engine returned an empty image.");
  const mime = response.headers.get("content-type") ?? "image/jpeg";
  return {
    dataUrl: `data:${mime.split(";")[0]};base64,${toBase64(buffer)}`,
    url,
    seed,
    model: options.model ?? "Free engine",
  };
}
