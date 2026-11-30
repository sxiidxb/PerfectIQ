import type {
  ApiStatus,
  Channel,
  CoachRequest,
  KeywordReport,
  SuggestRequest,
  SuggestResult,
  ThumbnailRequest,
  ThumbnailResult,
  Video,
} from "../../shared/types";
import { localCoach, localSuggestions } from "../../shared/coach";
import {
  demoChannel,
  demoChannelVideos,
  demoKeywordReport,
  demoTrending,
} from "../../shared/demo";
import { extensionApi } from "./extension";

export interface RestApi {
  status(): Promise<ApiStatus>;
  channel(q: string): Promise<Channel>;
  videos(id: string): Promise<{ videos: Video[] }>;
  keywords(q: string): Promise<KeywordReport>;
  trending(region: string, category: string): Promise<{ videos: Video[] }>;
  compare(queries: string[]): Promise<{ channels: Channel[] }>;
  thumbnail(input: ThumbnailRequest): Promise<ThumbnailResult>;
  coach(input: CoachRequest): Promise<{ text: string; source?: "ai" | "local" }>;
  suggest(input: SuggestRequest): Promise<SuggestResult>;
}

async function get<T>(path: string): Promise<T> {
  const res = await fetch(path);
  const text = await res.text();
  let body: unknown = {};
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    body = {};
  }
  if (!res.ok) {
    const message = (body as { error?: string })?.error ?? `Request failed (${res.status})`;
    throw new Error(message);
  }
  return body as T;
}

async function post<T>(path: string, payload: unknown): Promise<T> {
  const res = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const text = await res.text();
  let body: unknown = {};
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    body = {};
  }
  if (!res.ok) {
    const message = (body as { error?: string })?.error ?? `Request failed (${res.status})`;
    throw new Error(message);
  }
  return body as T;
}

const httpApi: RestApi = {
  status: () => get<ApiStatus>("/api/status"),
  channel: (q) => get<Channel>(`/api/channel?q=${encodeURIComponent(q)}`),
  videos: (id) => get<{ videos: Video[] }>(`/api/channel/${encodeURIComponent(id)}/videos`),
  keywords: (q) => get<KeywordReport>(`/api/keywords?q=${encodeURIComponent(q)}`),
  trending: (region, category) =>
    get<{ videos: Video[] }>(
      `/api/trending?region=${encodeURIComponent(region)}&category=${encodeURIComponent(category)}`
    ),
  compare: (queries) =>
    get<{ channels: Channel[] }>(`/api/compare?ids=${encodeURIComponent(queries.join(","))}`),
  thumbnail: (input) => post<ThumbnailResult>("/api/thumbnail", input),
  coach: (input) => post<{ text: string; source?: "ai" | "local" }>("/api/coach", input),
  suggest: (input) => post<SuggestResult>("/api/suggest", input),
};

function xml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function localThumbnail(input: ThumbnailRequest): ThumbnailResult {
  const prompt = input.prompt.trim().replace(/\s+/g, " ").slice(0, 90) || "Your next YouTube video";
  const words = prompt.split(" ");
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    if (`${line} ${word}`.trim().length > 24) {
      lines.push(line);
      line = word;
    } else {
      line = `${line} ${word}`.trim();
    }
  }
  if (line) lines.push(line);
  const text = lines.slice(0, 3).map((value, index) =>
    `<text x="640" y="${330 + index * 82}" text-anchor="middle" font-family="Arial, sans-serif" font-size="${index === 0 ? 62 : 54}" font-weight="800" fill="#f2f5f7">${xml(value)}</text>`
  ).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720">
    <defs><radialGradient id="g" cx="20%" cy="10%" r="100%"><stop offset="0" stop-color="#263118"/><stop offset="1" stop-color="#0e1114"/></radialGradient></defs>
    <rect width="1280" height="720" fill="url(#g)"/>
    <circle cx="1080" cy="120" r="230" fill="#c9ff4a" opacity=".08"/>
    <circle cx="170" cy="620" r="260" fill="#c9ff4a" opacity=".05"/>
    <rect x="52" y="52" width="1176" height="616" rx="36" fill="none" stroke="#c9ff4a" stroke-opacity=".28" stroke-width="2"/>
    <text x="640" y="180" text-anchor="middle" font-family="Arial, sans-serif" font-size="28" font-weight="700" letter-spacing="8" fill="#c9ff4a">PERFECTIQ</text>
    ${text}
    <text x="640" y="610" text-anchor="middle" font-family="Arial, sans-serif" font-size="22" fill="#8d9aad">LOCAL THUMBNAIL PREVIEW</text>
  </svg>`;
  return {
    image: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
    model: "PerfectIQ local preview",
    engine: "free",
  };
}

const demoApi: RestApi = {
  status: async () => ({
    mode: "demo",
    hasKey: false,
    message: "Static demo mode. Install the extension and add a YouTube API key for live public data.",
    region: "US",
    extension: false,
  }),
  channel: async (q) => demoChannel(q),
  videos: async (id) => ({ videos: demoChannelVideos(id) }),
  keywords: async (q) => demoKeywordReport(q),
  trending: async (region, category) => ({ videos: demoTrending(region, category) }),
  compare: async (queries) => ({ channels: queries.slice(0, 4).map(demoChannel) }),
  thumbnail: async (input) => localThumbnail(input),
  coach: async (input) => ({ text: localCoach(input), source: "local" }),
  suggest: async (input) => localSuggestions(input),
};

function withDemoFallback(live: RestApi): RestApi {
  return {
    status: () => live.status().catch(demoApi.status),
    channel: (q) => live.channel(q).catch(() => demoApi.channel(q)),
    videos: (id) => live.videos(id).catch(() => demoApi.videos(id)),
    keywords: (q) => live.keywords(q).catch(() => demoApi.keywords(q)),
    trending: (region, category) => live.trending(region, category).catch(() => demoApi.trending(region, category)),
    compare: (queries) => live.compare(queries).catch(() => demoApi.compare(queries)),
    thumbnail: (input) => live.thumbnail(input).catch(() => demoApi.thumbnail(input)),
    coach: (input) => live.coach(input).catch(() => demoApi.coach(input)),
    suggest: (input) => live.suggest(input).catch(() => demoApi.suggest(input)),
  };
}

/** Inside the browser extension there is no API server, so calls go direct. */
export const isExtension =
  typeof chrome !== "undefined" && Boolean(chrome?.runtime?.id);

const localStudio = /^(localhost|127\.0\.0\.1)$/.test(window.location.hostname);
export const api: RestApi = isExtension ? extensionApi : localStudio ? withDemoFallback(httpApi) : demoApi;
