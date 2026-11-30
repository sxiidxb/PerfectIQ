import type { Channel, KeywordMetric, KeywordReport, Video } from "./types";
import {
  clamp,
  engagementRate,
  estMonthlyRevenue,
  estRevenue,
  estimateGrowth,
  mulberry,
  seedFrom,
  videoScore,
  viewsPerHour,
} from "./estimate";
import { fromBase64Url, toBase64Url } from "./codec";
import { median } from "./insights";

/**
 * Demo mode: deterministic, plausible sample data so every screen works
 * before a YouTube API key is added. The handle is encoded into the demo
 * channel ID so a channel and its catalogue always agree.
 */

const TOPICS = [
  "YouTube SEO", "Shorts Strategy", "Thumbnail Design", "Audience Retention",
  "Studio Lighting", "Budget Cameras", "Editing Workflow", "Hook Writing",
  "Channel Branding", "AI Tools", "Monetization", "Analytics",
];

const PATTERNS: ((a: string, b: string) => string)[] = [
  (t) => `I Tried ${t} for 30 Days (Here's What Happened)`,
  (t) => `${t} — The Complete 2026 Guide`,
  (t) => `Why Your ${t} Is Not Working`,
  (t, b) => `${t} vs ${b}: Which Actually Wins?`,
  (t) => `7 ${t} Mistakes Killing Your Growth`,
  (t) => `How I Fixed My ${t} in One Week`,
  (t) => `The Truth About ${t} Nobody Tells You`,
  (t) => `${t} Tier List: Ranked Worst to Best`,
  (t) => `Stop Doing This With ${t}`,
  (t) => `${t}: From Zero to Pro in 12 Minutes`,
  (t) => `I Tested 5 Viral ${t} Ideas`,
  (t) => `This ${t} Trick Doubled My Views`,
];

const TAGS = [
  "youtube growth", "youtube tips", "creator economy", "youtube algorithm",
  "video marketing", "youtube shorts", "channel growth", "content strategy",
  "youtube seo", "video editing",
];

export function prettifyName(input: string): string {
  const s = input.replace(/^@/, "").trim();
  if (!s) return "Creator Labs";
  return (
    s
      .replace(/[-_]+/g, " ")
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => (/^[A-Z]/.test(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
      .join(" ") || "Creator Labs"
  );
}

export function demoChannelId(handle: string): string {
  return "UCdemo" + toBase64Url(handle);
}

export function demoHandleFromId(id: string): string {
  if (!id.startsWith("UCdemo")) return "";
  return fromBase64Url(id.slice(6));
}

export function demoSubscribers(handle: string): number {
  const rand = mulberry(seedFrom(handle.toLowerCase() + ":subs"));
  return Math.round((25_000 + rand() * 850_000) / 500) * 500;
}

function isoDaysAgo(days: number): string {
  return new Date(Date.now() - days * 864e5).toISOString();
}

export function demoVideos(
  seed: string,
  channelId: string,
  channelTitle: string,
  subscribers: number,
  count = 48,
  keyword?: string
): Video[] {
  const rand = mulberry(seedFrom(seed + channelId));
  const out: Video[] = [];
  const base = Math.max(500, subscribers);

  for (let i = 0; i < count; i++) {
    const a = TOPICS[Math.floor(rand() * TOPICS.length)]!;
    const b = TOPICS[Math.floor(rand() * TOPICS.length)]!;
    const title = keyword
      ? `${keyword} ${["Tutorial", "Explained", "in 2026", "for Beginners", "Checklist", "Mistakes", "Case Study"][i % 7]}: ${PATTERNS[i % PATTERNS.length]!(a, b).slice(0, 42)}`
      : PATTERNS[Math.floor(rand() * PATTERNS.length)]!(a, b);

    const daysAgo = Math.round(i * i * 0.42 + rand() * 9);
    const publishedAt = isoDaysAgo(daysAgo);

    const decay = Math.max(0.3, 1 - i / (count * 1.6));
    const viral = rand() > 0.9 ? 3 + rand() * 5 : 1;
    const views = Math.round(base * (0.06 + rand() * 0.9) * decay * viral);
    const likes = Math.round(views * (0.018 + rand() * 0.055));
    const comments = Math.round(views * (0.0008 + rand() * 0.004));
    const durSeconds = Math.round(40 + rand() * 780);
    const mins = Math.floor(durSeconds / 60);
    const secs = durSeconds % 60;
    const hashtag = a.replace(/\s+/g, "").toLowerCase();

    const description =
      `${title}\n\n` +
      `In this video I break down the exact workflow I use for ${a.toLowerCase()}. ` +
      `We cover what actually moves the needle, what to ignore, and how to measure it.\n\n` +
      `00:00 Intro\n01:20 The setup\n04:05 What nobody tells you\n08:40 Results\n\n` +
      `Watch next: https://youtube.com/@${channelTitle.replace(/\s+/g, "")}\n` +
      `#${hashtag} #creators #youtubetips`;

    const tags = [
      ...(keyword ? [keyword.toLowerCase()] : []),
      a.toLowerCase(),
      ...TAGS.slice(Math.floor(rand() * 4), Math.floor(rand() * 4) + 5),
    ];

    out.push({
      id: `demo-${toBase64Url(seed).slice(0, 12)}-${i}`,
      channelId,
      channelTitle,
      title,
      description,
      thumbnail: "",
      publishedAt,
      duration: `${mins}:${String(secs).padStart(2, "0")}`,
      isShort: durSeconds <= 61,
      views,
      likes,
      comments,
      engagementRate: engagementRate(views, likes, comments),
      viewsPerHour: viewsPerHour(views, publishedAt),
      score: videoScore({ views, likes, comments, publishedAt, title, description, tags }),
      estRevenue: estRevenue(views),
      tags,
      source: "demo",
    });
  }

  return out.sort((x, y) => +new Date(y.publishedAt) - +new Date(x.publishedAt));
}

export function demoChannel(input: string): Channel {
  const handle = input.replace(/^@/, "").trim() || "YouTubeCreators";
  const title = prettifyName(handle);
  const rand = mulberry(seedFrom(handle.toLowerCase()));
  const id = demoChannelId(handle);
  const subscribers = demoSubscribers(handle);

  const videos = demoVideos(handle, id, title, subscribers, 60);
  const totalViews = Math.round(subscribers * (16 + rand() * 80));
  const videoCount = Math.round(60 + rand() * 340);
  const avgViews = Math.round(totalViews / videoCount);
  const engagement = videos.reduce((a, v) => a + v.engagementRate, 0) / Math.max(1, videos.length);

  return {
    id,
    title,
    handle: `@${handle}`,
    description:
      `${title} makes videos about growing a YouTube channel: strategy, analytics, thumbnails and the boring work that compounds. New uploads every week.`,
    thumbnail: "",
    country: "US",
    publishedAt: isoDaysAgo(500 + Math.round(rand() * 1800)),
    subscribers,
    views: totalViews,
    videos: videoCount,
    avgViews,
    engagementRate: engagement,
    uploadsPerWeek: Math.round((0.8 + rand() * 2.6) * 10) / 10,
    score: Math.round(videos.reduce((a, v) => a + v.score, 0) / Math.max(1, videos.length)),
    estimatedMonthlyRevenue: Math.round(estMonthlyRevenue(videos)),
    growth: estimateGrowth(id, subscribers, totalViews),
    recentMedianViews: Math.round(median(videos.map((video) => video.views))),
    recentSampleSize: videos.length,
    source: "demo",
  };
}

export function demoChannelVideos(channelId: string): Video[] {
  const handle = demoHandleFromId(channelId) || "YouTubeCreators";
  return demoVideos(handle, channelId, prettifyName(handle), demoSubscribers(handle), 60);
}

const KW_SUFFIXES = [
  "tutorial", "for beginners", "2026", "tips", "strategy", "checklist",
  "mistakes", "examples", "free", "course", "shorts", "case study",
];
const KW_PREFIXES = ["best", "how to", "why", "top"];

export function demoKeywordReport(query: string): KeywordReport {
  const q = query.trim() || "youtube growth";
  const rand = mulberry(seedFrom(q.toLowerCase()));

  const volume = clamp(Math.round(35 + rand() * 60), 1, 100);
  const competition = clamp(Math.round(20 + rand() * 70), 1, 100);
  const opportunity = clamp(Math.round(volume * (1 - competition / 130) + (100 - competition) * 0.25), 1, 100);
  const avgViews = Math.round(Math.pow(10, volume / 18) * 3);

  const related: KeywordMetric[] = [];
  for (let i = 0; i < 12; i++) {
    const r = mulberry(seedFrom(`${q}:${i}`));
    const term =
      i % 4 === 0
        ? `${KW_PREFIXES[i % KW_PREFIXES.length]} ${q}`
        : `${q} ${KW_SUFFIXES[i % KW_SUFFIXES.length]}`;
    const v = clamp(Math.round(volume * (0.45 + r() * 0.75) - i * 2), 1, 100);
    const c = clamp(Math.round(competition * (0.5 + r() * 0.9) + i), 1, 100);
    related.push({
      term,
      volume: v,
      competition: c,
      opportunity: clamp(Math.round(v * (1 - c / 130) + (100 - c) * 0.2), 1, 100),
    });
  }

  const channelId = demoChannelId(q);
  const topVideos = demoVideos(q, channelId, "Creator Labs", Math.max(1000, avgViews * 3), 12, q);

  return {
    keyword: q,
    volume,
    competition,
    opportunity,
    avgViews,
    totalResults: Math.round(Math.pow(10, competition / 12)),
    topVideos,
    related,
    updatedAt: new Date().toISOString(),
  };
}

const SIMILAR_POOL = [
  "Creator Labs",
  "Studio Notes",
  "Growth Daily",
  "Frame by Frame",
  "The Edit Room",
  "Signal & Noise",
  "Shortform HQ",
  "Retention Lab",
];

export function demoSimilarChannels(seed: string, limit = 3): Channel[] {
  const rand = mulberry(seedFrom(seed + ":similar"));
  const start = Math.floor(rand() * SIMILAR_POOL.length);
  const out: Channel[] = [];
  for (let i = 0; i < limit; i++) {
    const name = SIMILAR_POOL[(start + i) % SIMILAR_POOL.length]!;
    if (prettifyName(seed).toLowerCase() === name.toLowerCase()) continue;
    out.push(demoChannel(name));
  }
  return out;
}

const TREND_CHANNELS = ["Creator Labs", "Studio Notes", "Growth Daily", "Frame by Frame", "The Edit Room", "Signal & Noise"];

export function demoTrending(region: string, category: string): Video[] {
  const rand = mulberry(seedFrom(`${region}:${category}`));
  const out: Video[] = [];
  for (let i = 0; i < 24; i++) {
    const a = TOPICS[Math.floor(rand() * TOPICS.length)]!;
    const title = PATTERNS[Math.floor(rand() * PATTERNS.length)]!(a, TOPICS[Math.floor(rand() * TOPICS.length)]!);
    const channelTitle = TREND_CHANNELS[Math.floor(rand() * TREND_CHANNELS.length)]!;
    const publishedAt = isoDaysAgo(rand() * 4);
    const views = Math.round((300_000 + rand() * 9_000_000) * (1 - i / 40));
    const likes = Math.round(views * (0.03 + rand() * 0.05));
    const comments = Math.round(views * (0.002 + rand() * 0.004));
    const durSeconds = Math.round(45 + rand() * 900);
    const tags = [a.toLowerCase(), "trending", "youtube"];
    const description = `${title}\n\nTrending in ${region}. #${a.replace(/\s+/g, "").toLowerCase()} #trending`;

    out.push({
      id: `demo-trend-${region}-${i}`,
      channelId: `UCtrend${i}`,
      channelTitle,
      title,
      description,
      thumbnail: "",
      publishedAt,
      duration: `${Math.floor(durSeconds / 60)}:${String(durSeconds % 60).padStart(2, "0")}`,
      isShort: durSeconds <= 61,
      views,
      likes,
      comments,
      engagementRate: engagementRate(views, likes, comments),
      viewsPerHour: viewsPerHour(views, publishedAt),
      score: videoScore({ views, likes, comments, publishedAt, title, description, tags }),
      estRevenue: estRevenue(views),
      tags,
      source: "demo",
    });
  }
  return out.sort((a, b) => b.views - a.views);
}
