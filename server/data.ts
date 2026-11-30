import type { ApiStatus, Channel, KeywordReport, Video } from "../shared/types";
import {
  demoChannel,
  demoChannelVideos,
  demoKeywordReport,
  demoTrending,
} from "../shared/demo";
import {
  HttpError,
  fetchChannel,
  fetchChannelVideos,
  fetchKeywordReport,
  fetchTrending,
  hasKey,
} from "./youtube";

export function status(): ApiStatus {
  const live = hasKey();
  return {
    mode: live ? "live" : "demo",
    hasKey: live,
    message: live
      ? "Connected to the YouTube Data API."
      : "Demo mode — sample data. Add YOUTUBE_API_KEY to .env for live YouTube data.",
    region: process.env.PERFECTIQ_REGION ?? "US",
  };
}

/** Cache resolved channels so repeat visits don't burn API quota. */
const channelCache = new Map<string, { at: number; channel: Channel }>();
const CHANNEL_TTL = 10 * 60_000;

export async function getChannel(input: string): Promise<Channel> {
  const query = (input || "").trim() || "@YouTubeCreators";
  if (!hasKey()) return demoChannel(query);

  const cached = channelCache.get(query.toLowerCase());
  if (cached && Date.now() - cached.at < CHANNEL_TTL) return cached.channel;

  const channel = await fetchChannel(query);
  channelCache.set(query.toLowerCase(), { at: Date.now(), channel });
  return channel;
}

export async function getChannelVideos(channelId: string): Promise<Video[]> {
  if (!hasKey()) return demoChannelVideos(channelId);
  return fetchChannelVideos(channelId, 50);
}

export async function getKeywordReport(query: string): Promise<KeywordReport> {
  if (!hasKey()) return demoKeywordReport(query);
  if (!query.trim()) throw new HttpError(400, "Enter a keyword to research.");
  return fetchKeywordReport(query);
}

export async function getTrending(region: string, category: string): Promise<Video[]> {
  if (!hasKey()) return demoTrending(region, category);
  return fetchTrending(region, category);
}

export async function compareChannels(queries: string[]): Promise<Channel[]> {
  const list = queries.map((q) => q.trim()).filter(Boolean).slice(0, 4);
  if (!list.length) throw new HttpError(400, "Add at least one channel to compare.");
  return Promise.all(list.map((q) => getChannel(q)));
}
