export interface FeedVideoRecord {
  id: string;
  title: string;
  channel: string;
  views: number;
  vph: number;
  outlier: number;
  publishedAt: string;
  durationSeconds: number;
  isShort: boolean;
  thumbnail?: string;
  url?: string;
}

export type FilterSort = "default" | "views" | "vph" | "outlier" | "newest" | "oldest";

export interface VideoFilters {
  query: string;
  format: "all" | "long" | "short";
  minViews: number;
  maxViews: number;
  minVph: number;
  minOutlier: number;
  maxAgeDays: number;
  minAgeDays: number;
  sort: FilterSort;
}

export const DEFAULT_VIDEO_FILTERS: VideoFilters = {
  query: "",
  format: "all",
  minViews: 0,
  maxViews: 0,
  minVph: 0,
  minOutlier: 0,
  maxAgeDays: 0,
  minAgeDays: 0,
  sort: "default",
};

export const FILTER_PRESETS: Array<{
  id: string;
  title: string;
  description: string;
  icon: string;
  filters: Partial<VideoFilters>;
}> = [
  {
    id: "recent-uploads",
    title: "Recent uploads",
    description: "Videos published in the last seven days.",
    icon: "clock",
    filters: { maxAgeDays: 7, sort: "newest" },
  },
  {
    id: "underdogs",
    title: "Underdogs",
    description: "Low-view videos earning strong hourly velocity.",
    icon: "sprout",
    filters: { maxViews: 10_000, minVph: 100, sort: "vph" },
  },
  {
    id: "todays-top",
    title: "Today's top",
    description: "Highest-viewed videos published in the last 24 hours.",
    icon: "flame",
    filters: { maxAgeDays: 1, sort: "views" },
  },
  {
    id: "trending-shorts",
    title: "Trending Shorts",
    description: "Shorts with fast current views per hour.",
    icon: "video",
    filters: { format: "short", minVph: 250, sort: "vph" },
  },
  {
    id: "blowing-up",
    title: "Blowing up",
    description: "High velocity from videos beating their channel baseline.",
    icon: "rocket",
    filters: { minVph: 500, minOutlier: 2, sort: "vph" },
  },
  {
    id: "hidden-gems",
    title: "Hidden gems",
    description: "Strong outliers that have not accumulated large view counts.",
    icon: "gem",
    filters: { maxViews: 10_000, minOutlier: 1.5, sort: "outlier" },
  },
  {
    id: "evergreen",
    title: "Evergreen",
    description: "Videos at least one year old, ordered by total views.",
    icon: "infinity",
    filters: { minAgeDays: 365, sort: "views" },
  },
  {
    id: "all",
    title: "All videos",
    description: "Every video with no active filters.",
    icon: "grid",
    filters: { ...DEFAULT_VIDEO_FILTERS },
  },
];

const DAY_MS = 86_400_000;
const LONG_FORM_SECONDS = 181;

/** Parse a clock label (M:SS or H:MM:SS) or a YouTube ISO-8601 duration. */
export function parseDurationToSeconds(label: string): number {
  const value = (label ?? "").trim();
  if (!value) return 0;

  const clock = /^(\d+):(\d+)(?::(\d+))?$/.exec(value);
  if (clock) {
    const first = Number(clock[1]);
    const second = Number(clock[2]);
    const third = clock[3] === undefined ? null : Number(clock[3]);
    if (second >= 60 || (third !== null && third >= 60)) return 0;
    return third === null ? first * 60 + second : first * 3600 + second * 60 + third;
  }

  const iso = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i.exec(value);
  if (!iso || (!iso[1] && !iso[2] && !iso[3] && !iso[4])) return 0;
  return (
    Number(iso[1] ?? 0) * 86_400 +
    Number(iso[2] ?? 0) * 3_600 +
    Number(iso[3] ?? 0) * 60 +
    Number(iso[4] ?? 0)
  );
}

/** Whole and fractional days since publication; future dates have age zero. */
export function relativeAgeDays(publishedAt: string, now = Date.now()): number {
  const published = Date.parse(publishedAt);
  if (!Number.isFinite(published) || !Number.isFinite(now)) return Number.POSITIVE_INFINITY;
  return Math.max(0, (now - published) / DAY_MS);
}

export function matchVideoFilter(
  record: FeedVideoRecord,
  filters: VideoFilters,
  now = Date.now()
): boolean {
  const query = filters.query.trim().toLowerCase();
  if (query && !record.title.toLowerCase().includes(query) && !record.channel.toLowerCase().includes(query)) {
    return false;
  }

  if (filters.format === "short" && !record.isShort) return false;
  if (filters.format === "long" && record.durationSeconds <= LONG_FORM_SECONDS) return false;

  if (filters.minViews > 0 && record.views < filters.minViews) return false;
  if (filters.maxViews > 0 && record.views > filters.maxViews) return false;
  if (filters.minVph > 0 && record.vph < filters.minVph) return false;
  if (filters.minOutlier > 0 && !(record.outlier > 0 && record.outlier >= filters.minOutlier)) return false;

  const hasAgeFilter = filters.minAgeDays > 0 || filters.maxAgeDays > 0;
  if (hasAgeFilter) {
    const ageDays = relativeAgeDays(record.publishedAt, now);
    if (!Number.isFinite(ageDays)) return false;
    if (filters.maxAgeDays > 0 && ageDays > filters.maxAgeDays) return false;
    if (filters.minAgeDays > 0 && ageDays < filters.minAgeDays) return false;
  }

  return true;
}

function publishedTime(record: FeedVideoRecord): number {
  const time = Date.parse(record.publishedAt);
  return Number.isFinite(time) ? time : Number.NEGATIVE_INFINITY;
}

export function applyVideoFilters(
  records: FeedVideoRecord[],
  filters: VideoFilters,
  now = Date.now()
): FeedVideoRecord[] {
  const filtered = records.filter((record) => matchVideoFilter(record, filters, now));

  switch (filters.sort) {
    case "views":
      return filtered.sort((a, b) => b.views - a.views);
    case "vph":
      return filtered.sort((a, b) => b.vph - a.vph);
    case "outlier":
      return filtered.sort((a, b) => b.outlier - a.outlier);
    case "newest":
      return filtered.sort((a, b) => {
        if (a.publishedAt === b.publishedAt) return 0;
        return publishedTime(b) - publishedTime(a);
      });
    case "oldest":
      return filtered.sort((a, b) => {
        if (a.publishedAt === b.publishedAt) return 0;
        return publishedTime(a) - publishedTime(b);
      });
    default:
      return filtered;
  }
}
