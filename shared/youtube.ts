import type { Channel, KeywordMetric, KeywordReport, Video } from "./types";
import {
  clamp,
  engagementRate,
  estMonthlyRevenue,
  estRevenue,
  parseDuration,
  videoScore,
  viewsPerHour,
} from "./estimate";

import { median } from "./insights";

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const API = "https://www.googleapis.com/youtube/v3";

type KeyProvider = () => string;
type CacheEntry = { at: number; value: unknown };

interface YTChannel {
  id: string;
  snippet: {
    title: string;
    description: string;
    customUrl?: string;
    publishedAt?: string;
    country?: string;
    thumbnails?: { high?: { url: string }; medium?: { url: string }; default?: { url: string } };
  };
  statistics: { viewCount?: string; subscriberCount?: string; videoCount?: string };
}

interface YTVideo {
  id: string;
  snippet: {
    title: string;
    description: string;
    publishedAt: string;
    channelId: string;
    channelTitle: string;
    tags?: string[];
    categoryId?: string;
    thumbnails?: { high?: { url: string }; medium?: { url: string }; default?: { url: string } };
  };
  statistics: { viewCount?: string; likeCount?: string; commentCount?: string };
  contentDetails: { duration?: string };
}

interface ThumbSet {
  high?: { url: string };
  medium?: { url: string };
  default?: { url: string };
}

function thumbOf(t?: ThumbSet): string {
  return t?.high?.url ?? t?.medium?.url ?? t?.default?.url ?? "";
}

function monthsSince(iso?: string): number {
  if (!iso) return 24;
  return Math.max(1, (Date.now() - new Date(iso).getTime()) / (864e5 * 30));
}

export function normalizeChannelInput(input: string): string {
  let s = (input || "").trim();
  if (!s) return "";
  s = s.replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/^m\./i, "");
  if (/^(youtube\.com|youtu\.be)\//i.test(s)) {
    s = s.slice(s.indexOf("/") + 1);
    s = s.replace(/^(channel|c|user)\//i, "");
    s = s.split(/[/?#]/)[0];
  }
  return s;
}

function toChannel(item: YTChannel): Channel {
  const subs = Number(item.statistics.subscriberCount ?? 0);
  const views = Number(item.statistics.viewCount ?? 0);
  const videos = Number(item.statistics.videoCount ?? 0);
  const handle = item.snippet.customUrl ?? "";
  return {
    id: item.id,
    title: item.snippet.title,
    handle: handle.startsWith("@") ? handle : handle ? `@${handle}` : "",
    description: item.snippet.description ?? "",
    thumbnail: thumbOf(item.snippet.thumbnails),
    country: item.snippet.country,
    publishedAt: item.snippet.publishedAt,
    subscribers: subs,
    views,
    videos,
    avgViews: videos ? Math.round(views / videos) : 0,
    engagementRate: 0,
    uploadsPerWeek: 0,
    score: 0,
    estimatedMonthlyRevenue: Math.round(
      estRevenue(Math.max(1, views / monthsSince(item.snippet.publishedAt)))
    ),
    growth: [],
    recentMedianViews: 0,
    recentSampleSize: 0,
    source: "live",
  };
}

function toVideo(item: YTVideo): Video {
  const views = Number(item.statistics.viewCount ?? 0);
  const likes = Number(item.statistics.likeCount ?? 0);
  const comments = Number(item.statistics.commentCount ?? 0);
  const dur = parseDuration(item.contentDetails.duration ?? "");
  const description = item.snippet.description ?? "";
  const tags = item.snippet.tags ?? [];
  const title = item.snippet.title;

  return {
    id: item.id,
    channelId: item.snippet.channelId,
    channelTitle: item.snippet.channelTitle,
    title,
    description,
    thumbnail: thumbOf(item.snippet.thumbnails),
    publishedAt: item.snippet.publishedAt,
    duration: dur.label,
    isShort: dur.seconds > 0 && dur.seconds <= 61,
    views,
    likes,
    comments,
    engagementRate: engagementRate(views, likes, comments),
    viewsPerHour: viewsPerHour(views, item.snippet.publishedAt),
    score: videoScore({ views, likes, comments, publishedAt: item.snippet.publishedAt, title, description, tags }),
    estRevenue: estRevenue(views),
    tags,
    categoryId: item.snippet.categoryId,
    source: "live",
  };
}

const STOPWORDS = new Set([
  "the", "a", "an", "and", "or", "for", "to", "of", "in", "on", "with", "my", "your", "how",
  "this", "that", "is", "are", "it", "i", "you", "we", "at", "from", "by", "be", "do", "does",
  "new", "best", "vs", "what", "why", "when", "who", "not", "no", "all", "just", "about",
]);

function keywordsFromTitles(titles: string[]): KeywordMetric[] {
  const counts = new Map<string, number>();
  for (const title of titles) {
    const words = title
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, " ")
      .split(/\s+/)
      .filter((w) => w.length > 2 && !STOPWORDS.has(w));
    for (let i = 0; i < words.length; i++) {
      for (let size = 1; size <= 2; size++) {
        const phrase = words.slice(i, i + size).join(" ");
        if (phrase.split(" ").length !== size) continue;
        if (size === 1 && words.length > 8) continue;
        counts.set(phrase, (counts.get(phrase) ?? 0) + 1);
      }
    }
  }
  return [...counts.entries()]
    .filter(([phrase, n]) => n >= 2 && phrase.length >= 5)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([term, n], i) => {
      const volume = clamp(Math.round(28 + n * 9 - i * 2), 1, 100);
      const competition = clamp(Math.round(30 + i * 5 + (term.length % 7) * 2), 1, 100);
      return {
        term,
        volume,
        competition,
        opportunity: clamp(Math.round(volume * (1 - competition / 130) + (100 - competition) * 0.2), 1, 100),
      };
    });
}

/** Browser-safe YouTube Data API client. Works in extension pages and workers. */
export class YoutubeClient {
  private keyProvider: KeyProvider;
  private cache = new Map<string, CacheEntry>();
  private ttl = 5 * 60_000;

  constructor(keyProvider: KeyProvider) {
    this.keyProvider = keyProvider;
  }

  private async request<T>(path: string, params: Record<string, string | number | undefined>): Promise<T> {
    const key = (this.keyProvider() || "").trim();
    if (!key) throw new HttpError(401, "Add a YouTube Data API key in PerfectIQ settings.");

    const url = new URL(API + path);
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== "") url.searchParams.set(k, String(v));
    }
    const href = url.toString();
    const hit = this.cache.get(href);
    if (hit && Date.now() - hit.at < this.ttl) return hit.value as T;

    url.searchParams.set("key", key);
    let res: Response;
    try {
      res = await fetch(url.toString());
    } catch {
      throw new HttpError(502, "Could not reach the YouTube API. Check your connection.");
    }
    if (!res.ok) {
      const body = await res.text();
      let message = `YouTube API error (${res.status})`;
      try {
        const parsed = JSON.parse(body) as {
          error?: { message?: string; errors?: { reason?: string }[] };
        };
        const reason = parsed.error?.errors?.[0]?.reason;
        if (parsed.error?.message) message = `${reason ?? "error"}: ${parsed.error.message}`;
      } catch {
        message = `${message}: ${body.slice(0, 180)}`;
      }
      if (res.status === 403) throw new HttpError(429, `Quota or permission problem — ${message}`);
      if (res.status === 400) throw new HttpError(400, message);
      throw new HttpError(res.status, message);
    }
    const json = (await res.json()) as T;
    this.cache.set(href, { at: Date.now(), value: json });
    return json;
  }

  async fetchVideo(id: string): Promise<Video> {
    if (!id) throw new HttpError(400, "Missing video ID.");
    const data = await this.request<{ items?: YTVideo[] }>("/videos", {
      part: "snippet,statistics,contentDetails",
      id,
      maxResults: 1,
    });
    const item = data.items?.[0];
    if (!item) throw new HttpError(404, "Video not found.");
    return toVideo(item);
  }

  async fetchVideosByIds(ids: string[]): Promise<Video[]> {
    const chunks: string[][] = [];
    for (let i = 0; i < ids.length; i += 50) chunks.push(ids.slice(i, i + 50));
    const all: Video[] = [];
    for (const chunk of chunks) {
      if (!chunk.length) continue;
      const data = await this.request<{ items?: YTVideo[] }>("/videos", {
        part: "snippet,statistics,contentDetails",
        id: chunk.join(","),
        maxResults: 50,
      });
      for (const item of data.items ?? []) all.push(toVideo(item));
    }
    const order = new Map(ids.map((id, i) => [id, i]));
    return all.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
  }

  async fetchChannel(input: string): Promise<Channel> {
    const raw = normalizeChannelInput(input);
    if (!raw) throw new HttpError(400, "Enter a channel URL, @handle or channel ID.");

    const part = "snippet,statistics,contentDetails";
    let data: { items?: YTChannel[] };

    if (/^UC[\w-]{22}$/.test(raw)) {
      data = await this.request<{ items?: YTChannel[] }>("/channels", { part, id: raw });
    } else if (raw.startsWith("@")) {
      data = await this.request<{ items?: YTChannel[] }>("/channels", { part, forHandle: raw });
    } else {
      data = await this.request<{ items?: YTChannel[] }>("/channels", { part, forHandle: `@${raw}` });
    }

    if (!data.items?.length) {
      const search = await this.request<{ items?: { id?: { channelId?: string } }[] }>("/search", {
        part: "snippet",
        q: raw.replace(/^@/, ""),
        type: "channel",
        maxResults: 1,
      });
      const id = search.items?.[0]?.id?.channelId;
      if (!id) throw new HttpError(404, `No channel found for "${input}".`);
      data = await this.request<{ items?: YTChannel[] }>("/channels", { part, id });
    }

    const item = data.items?.[0];
    if (!item) throw new HttpError(404, `No channel found for "${input}".`);

    const channel = toChannel(item);
    try {
      const videos = await this.fetchChannelVideos(channel.id, 20);
      if (videos.length) {
        const samples = videos.filter((video) => video.views > 0);
        channel.engagementRate = videos.reduce((a, v) => a + v.engagementRate, 0) / videos.length;
        channel.recentMedianViews = Math.round(median(samples.map((video) => video.views)));
        channel.recentSampleSize = samples.length;
        const week = 7 * 864e5;
        channel.uploadsPerWeek =
          videos.filter((v) => Date.now() - new Date(v.publishedAt).getTime() < 4 * week).length / 4;
        channel.estimatedMonthlyRevenue = Math.round(estMonthlyRevenue(videos));
        channel.score = Math.round(videos.reduce((a, v) => a + v.score, 0) / videos.length);
      }
    } catch {
      // Best effort enrichment.
    }

    return channel;
  }

  async fetchChannelVideos(channelId: string, limit = 50): Promise<Video[]> {
    const uploads = channelId.startsWith("UC") ? `UU${channelId.slice(2)}` : "";
    if (!uploads) throw new HttpError(400, "Not a valid channel ID.");
    const items = await this.request<{ items?: { contentDetails?: { videoId?: string } }[] }>(
      "/playlistItems",
      { part: "contentDetails", playlistId: uploads, maxResults: Math.min(limit, 50) }
    );
    const ids = (items.items ?? [])
      .map((i) => i.contentDetails?.videoId)
      .filter((id): id is string => Boolean(id));
    return this.fetchVideosByIds(ids);
  }

  /**
   * Channels that look like this one: search a topic from the channel's own
   * tags, then collect the distinct channels ranking for it.
   */
  async fetchSimilarChannels(channel: Channel, videos: Video[], limit = 3): Promise<Channel[]> {
    const tagCount = new Map<string, number>();
    for (const video of videos) {
      for (const tag of video.tags) {
        const clean = tag.trim().toLowerCase();
        if (clean.length < 4 || clean.length > 40) continue;
        tagCount.set(clean, (tagCount.get(clean) ?? 0) + 1);
      }
    }
    const seed =
      [...tagCount.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? channel.title;

    const search = await this.request<{
      items?: { snippet?: { channelId?: string } }[];
    }>("/search", { part: "snippet", q: seed, type: "video", maxResults: 15 });

    const ids = [
      ...new Set(
        (search.items ?? [])
          .map((item) => item.snippet?.channelId)
          .filter((id): id is string => Boolean(id) && id !== channel.id)
      ),
    ].slice(0, 12);

    if (!ids.length) return [];

    const data = await this.request<{ items?: YTChannel[] }>("/channels", {
      part: "snippet,statistics",
      id: ids.join(","),
      maxResults: 12,
    });

    return (data.items ?? [])
      .map((item) => toChannel(item))
      .filter((c) => c.id !== channel.id)
      .slice(0, limit);
  }

  async fetchTrending(region: string, category: string): Promise<Video[]> {
    const data = await this.request<{ items?: YTVideo[] }>("/videos", {
      part: "snippet,statistics,contentDetails",
      chart: "mostPopular",
      regionCode: region || "US",
      videoCategoryId: category && category !== "0" ? category : undefined,
      maxResults: 30,
    });
    return (data.items ?? []).map(toVideo);
  }

  async fetchKeywordReport(query: string): Promise<KeywordReport> {
    const q = query.trim();
    if (!q) throw new HttpError(400, "Enter a keyword to research.");

    const search = await this.request<{
      items?: { id?: { videoId?: string } }[];
      pageInfo?: { totalResults?: number };
    }>("/search", {
      part: "snippet",
      q,
      type: "video",
      maxResults: 25,
      order: "relevance",
      relevanceLanguage: "en",
    });

    const ids = (search.items ?? [])
      .map((i) => i.id?.videoId)
      .filter((id): id is string => Boolean(id));
    const top = ids.length ? await this.fetchVideosByIds(ids) : [];
    const total = Number(search.pageInfo?.totalResults ?? 0);
    const avgViews = top.length ? top.reduce((a, v) => a + v.views, 0) / top.length : 0;

    const volume = clamp(Math.round(18 * Math.log10(avgViews + 10)), 1, 100);
    const competition = clamp(Math.round(16 * Math.log10(total + 10)), 1, 100);
    const opportunity = clamp(Math.round(volume * (1 - competition / 130) + (100 - competition) * 0.25), 1, 100);

    return {
      keyword: q,
      volume,
      competition,
      opportunity,
      avgViews: Math.round(avgViews),
      totalResults: total,
      topVideos: top.slice(0, 12),
      related: keywordsFromTitles(top.map((v) => v.title)),
      updatedAt: new Date().toISOString(),
    };
  }
}
