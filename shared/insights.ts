import type { Snapshot, Video, VideoBaseline } from "./types";

export type ViewRange = "24h" | "7d" | "28d" | "all";

export interface ViewPoint {
  at: number;
  views: number;
  actual: boolean;
}

const STOPWORDS = new Set([
  "the", "a", "an", "and", "or", "for", "to", "of", "in", "on", "with", "my", "your",
  "how", "this", "that", "is", "are", "it", "i", "you", "we", "at", "from", "by", "be",
  "do", "does", "new", "best", "vs", "what", "why", "when", "who", "not", "no", "all",
  "just", "about", "take", "next", "level",
]);

export function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

export function percentileRank(values: number[], value: number): number {
  if (!values.length) return 0;
  const atOrBelow = values.filter((sample) => sample <= value).length;
  return Math.round((atOrBelow / values.length) * 100);
}

export function buildVideoBaseline(video: Video, videos: Video[]): VideoBaseline | null {
  const sample = videos.filter((item) => item.views > 0).map((item) => item.views);
  if (sample.length < 3) return null;
  return {
    medianViews: median(sample),
    sampleSize: sample.length,
    percentile: percentileRank(sample, video.views),
  };
}

export function inferKeyword(title: string): string {
  const words = title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((word) => word.length > 2 && !STOPWORDS.has(word));
  return words.slice(0, 3).join(" ");
}

export function buildViewSeries(
  video: Video,
  history: Snapshot[],
  range: ViewRange,
  now = Date.now()
): ViewPoint[] {
  const publishedAt = new Date(video.publishedAt).getTime();
  const safePublishedAt = Number.isFinite(publishedAt) ? Math.min(publishedAt, now) : now;
  const ageHours = Math.max(1 / 60, (now - safePublishedAt) / 3_600_000);
  const windowHours = range === "24h" ? 24 : range === "7d" ? 168 : range === "28d" ? 672 : ageHours;
  const spanHours = Math.min(windowHours, ageHours);
  const start = safePublishedAt;
  const end = range === "all" || ageHours <= windowHours ? now : start + spanHours * 3_600_000;
  const steps = range === "24h" ? 24 : 28;

  const points: ViewPoint[] = Array.from({ length: steps + 1 }, (_, index) => {
    const at = start + ((end - start) * index) / steps;
    const elapsedHours = Math.max(1 / 60, (at - safePublishedAt) / 3_600_000);
    const share = Math.pow(Math.min(1, elapsedHours / ageHours), 0.62);
    return { at, views: Math.max(0, video.views * share), actual: false };
  });

  for (const snapshot of history) {
    if (snapshot.at < start || snapshot.at > end) continue;
    points.push({ at: snapshot.at, views: Math.max(0, snapshot.views), actual: true });
  }
  if (end === now) points.push({ at: now, views: Math.max(0, video.views), actual: true });

  const unique = new Map<number, ViewPoint>();
  for (const point of points.sort((a, b) => a.at - b.at)) {
    if (!unique.has(point.at) || point.actual) unique.set(point.at, point);
  }
  return [...unique.values()];
}
