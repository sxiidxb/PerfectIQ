import { Hono } from "hono";
import { generateText } from "../shared/gemini";
import { fetchFreeImage } from "../shared/freeimage";
import {
  coachPrompt,
  localCoach,
  localSuggestions,
  parseSuggestions,
  suggestPrompt,
} from "../shared/coach";
import type { SuggestInput } from "../shared/coach";

/**
 * Thumbnail, AI Coach and suggestion routes for the web app.
 *
 * Everything works free: thumbnails use the keyless free engine, the coach and
 * suggestions use local generators. A free Gemini key upgrades the writing.
 */
export function generatedMediaRoutes() {
  const app = new Hono();

  app.post("/thumbnail", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      prompt?: string;
      seed?: number;
    };

    const prompt = (body.prompt ?? "").trim();
    if (!prompt) return c.json({ error: "Write a prompt first." }, 400);

    const image = await fetchFreeImage(prompt, { seed: body.seed, width: 1280, height: 720 });
    return c.json({ image: image.dataUrl, model: "Free engine", engine: "free", seed: image.seed });
  });

  app.post("/coach", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const input = {
      title: String(body.title ?? ""),
      channelTitle: body.channelTitle ? String(body.channelTitle) : undefined,
      views: Number(body.views ?? 0),
      likes: Number(body.likes ?? 0),
      comments: Number(body.comments ?? 0),
      engagementRate: Number(body.engagementRate ?? 0),
      viewsPerHour: Number(body.viewsPerHour ?? 0),
      score: Number(body.score ?? 0),
      ageDays: Number(body.ageDays ?? 0),
      tags: Array.isArray(body.tags) ? body.tags.map(String) : undefined,
    };

    const key = (process.env.GEMINI_API_KEY ?? "").trim();
    if (!key) return c.json({ text: localCoach(input), source: "local" });

    try {
      const text = await generateText(coachPrompt(input), { key });
      return c.json({ text, source: "ai" });
    } catch {
      return c.json({ text: localCoach(input), source: "local" });
    }
  });

  app.post("/suggest", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as Partial<SuggestInput>;
    const input: SuggestInput = {
      kind: body.kind === "tags" || body.kind === "description" ? body.kind : "title",
      topic: String(body.topic ?? "").trim(),
      channel: body.channel ? String(body.channel) : undefined,
      current: body.current ? String(body.current) : undefined,
      count: Number(body.count) || undefined,
    };
    if (!input.topic) return c.json({ error: "Describe the video first." }, 400);

    const local = localSuggestions(input);
    const key = (process.env.GEMINI_API_KEY ?? "").trim();
    if (!key) return c.json(local);

    try {
      const text = await generateText(suggestPrompt(input), { key, timeoutMs: 40_000 });
      const items = parseSuggestions(text, input.kind);
      return c.json(items.length ? { items, source: "ai" } : local);
    } catch {
      return c.json(local);
    }
  });

  return app;
}
