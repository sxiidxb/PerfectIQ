import type { Snapshot, Video } from "./types.ts";

export interface ShortsMetrics {
  views: number;
  viewsPerHour: number;
  outlier: number;
  engagementRate: number;
  cohortSize: number;
  score: number;
  sampleMeasured: boolean;
}

const HOUR_MS = 3_600_000;
const MIN_AGE_HOURS = 1 / 60;
const MIN_BASELINE_SAMPLES = 3;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function nonNegativeFinite(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

function publicEngagementRate(video: Video, views: number): number {
  const likes = nonNegativeFinite(video.likes);
  const comments = nonNegativeFinite(video.comments);
  if (likes !== null || comments !== null) {
    return views > 0 ? (((likes ?? 0) + (comments ?? 0)) / views) * 100 : 0;
  }
  return nonNegativeFinite(video.engagementRate) ?? 0;
}

function elapsedHours(publishedAt: string, now: number): number {
  const published = Date.parse(publishedAt);
  if (!Number.isFinite(published) || !Number.isFinite(now) || now <= published) return 0;
  return Math.max(MIN_AGE_HOURS, (now - published) / HOUR_MS);
}

export function buildShortsMetrics(
  video: Video,
  cohort: Video[],
  history: Snapshot[],
  now = Date.now()
): ShortsMetrics {
  void history;

  const views = nonNegativeFinite(video.views) ?? 0;
  const ageHours = elapsedHours(video.publishedAt, now);
  const viewsPerHour = ageHours > 0 ? views / ageHours : 0;
  const engagementRate = publicEngagementRate(video, views);

  const cohortViews = cohort
    .filter(
      (item) =>
        item.id !== video.id &&
        item.channelId === video.channelId &&
        item.isShort &&
        nonNegativeFinite(item.views) !== null
    )
    .map((item) => nonNegativeFinite(item.views)!);
  const cohortSize = cohortViews.length;
  const medianViews = median(cohortViews);
  const outlier = medianViews > 0 && views > 0 ? views / medianViews : 0;
  const sampleMeasured = cohortSize >= MIN_BASELINE_SAMPLES;

  const relativePoints = 50 * clamp(outlier / 5, 0, 1);
  const velocityPoints = 30 * clamp(Math.log10(viewsPerHour + 1) / 4, 0, 1);
  const engagementPoints = 20 * clamp(engagementRate / 10, 0, 1);
  const score = Math.round(clamp(relativePoints + velocityPoints + engagementPoints, 0, 100));

  return {
    views,
    viewsPerHour,
    outlier,
    engagementRate,
    cohortSize,
    score,
    sampleMeasured,
  };
}

export function shortTimeline(history: Snapshot[]): Snapshot[] {
  const measured = new Map<number, Snapshot>();

  for (const snapshot of history) {
    if (!snapshot || !Number.isFinite(snapshot.at) || snapshot.at < 0) continue;
    if (nonNegativeFinite(snapshot.views) === null || nonNegativeFinite(snapshot.likes) === null) continue;
    if ((snapshot as Snapshot & { actual?: boolean }).actual === false) continue;
    measured.set(snapshot.at, snapshot);
  }

  return [...measured.values()].sort((a, b) => a.at - b.at);
}
