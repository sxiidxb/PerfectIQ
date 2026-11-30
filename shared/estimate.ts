export function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n));
}

export function seedFrom(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Small deterministic PRNG so the same channel always produces the same demo numbers. */
export function mulberry(seed: number): () => number {
  let a = seed || 1;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function engagementRate(views: number, likes: number, comments: number): number {
  if (!views) return 0;
  return (((likes + comments) / views) * 100);
}

export function viewsPerHour(views: number, publishedAt: string): number {
  const hours = Math.max(1, (Date.now() - new Date(publishedAt).getTime()) / 3_600_000);
  return views / hours;
}

/** Rough ad revenue estimate. YouTube keeps ~45%, creator CPM assumed $2.40. */
export function estRevenue(views: number, cpm = 2.4): number {
  return (views / 1000) * cpm * 0.55;
}

export function estMonthlyRevenue(
  uploads: { views: number; publishedAt: string }[],
  now = Date.now()
): number {
  const window = 28 * 864e5;
  const recentViews = uploads.reduce((sum, upload) => {
    const age = now - new Date(upload.publishedAt).getTime();
    return age >= 0 && age <= window ? sum + upload.views : sum;
  }, 0);
  return estRevenue((recentViews / window) * 30 * 864e5);
}

export function parseDuration(iso: string): { seconds: number; label: string } {
  const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso || "");
  if (!m) return { seconds: 0, label: "0:00" };
  const seconds = Number(m[1] || 0) * 86400 + Number(m[2] || 0) * 3600 + Number(m[3] || 0) * 60 + Number(m[4] || 0);
  const h = Math.floor(seconds / 3600);
  const min = Math.floor((seconds % 3600) / 60);
  const sec = seconds % 60;
  const label = h > 0
    ? `${h}:${String(min).padStart(2, "0")}:${String(sec).padStart(2, "0")}`
    : `${min}:${String(sec).padStart(2, "0")}`;
  return { seconds, label };
}

export function secondsFromLabel(label: string): number {
  const parts = (label || "").split(":").map((p) => Number(p));
  if (!parts.length || parts.some((n) => !Number.isFinite(n))) return 0;
  return parts.reduce((total, n) => total * 60 + n, 0);
}

interface ScoreInput {
  views: number;
  likes: number;
  comments: number;
  publishedAt: string;
  title: string;
  description: string;
  tags: string[];
}

/**
 * PerfectIQ Score (0-100): how well a video is performing relative to the
 * signals vidIQ-style tools weigh — engagement, reach, metadata and freshness.
 */
export function videoScore(v: ScoreInput): number {
  const eng = engagementRate(v.views, v.likes, v.comments);
  const engPts = clamp(eng / 12, 0, 1) * 40;

  const reach = Math.log10(v.views + 1) / 7; // 10M views -> 1
  const reachPts = clamp(reach, 0, 1) * 25;

  const title = v.title.trim();
  let meta = 0;
  if (title.length >= 30 && title.length <= 70) meta += 4;
  else if (title.length >= 18 && title.length <= 90) meta += 2;
  if (/[0-9]|\bhow\b|\bwhy\b|\bbest\b|\bvs\b|\?|\|/i.test(title)) meta += 3;
  if (v.description.length >= 250) meta += 3;
  else if (v.description.length >= 80) meta += 1.5;
  if (v.tags.length >= 5 && v.tags.length <= 20) meta += 2;
  const metaPts = clamp(meta, 0, 12);

  const ageDays = Math.max(0.5, (Date.now() - new Date(v.publishedAt).getTime()) / 864e5);
  const freshness = ageDays < 7 ? 6 : ageDays < 30 ? 12 : ageDays < 180 ? 10 : 6;

  return Math.round(clamp(engPts + reachPts + metaPts + freshness, 0, 100));
}

/**
 * Growth history is estimated on the client this way because the public
 * YouTube Data API only exposes current totals, never a time series.
 */
export function estimateGrowth(
  seed: string,
  subscribers: number,
  totalViews: number,
  days = 30
) {
  const rand = mulberry(seedFrom(seed + ":growth"));
  const points: { date: string; subscribers: number; views: number }[] = [];
  const subStep = Math.max(1, Math.round(subscribers * (0.002 + rand() * 0.004)));
  const viewStep = Math.max(10, Math.round(totalViews * (0.002 + rand() * 0.005)));

  let subs = Math.max(0, subscribers - subStep * days * 0.85);
  let views = Math.max(0, totalViews - viewStep * days * 0.85);

  for (let i = days; i >= 0; i--) {
    const d = new Date(Date.now() - i * 864e5);
    const wobble = 0.55 + rand() * 0.95;
    points.push({
      date: d.toISOString().slice(0, 10),
      subscribers: Math.round(subs),
      views: Math.round(views),
    });
    subs += subStep * wobble;
    views += viewStep * wobble;
  }

  // Anchor the final point on the real totals so the chart never contradicts the header.
  const last = points[points.length - 1];
  last.subscribers = subscribers;
  last.views = totalViews;
  if (points.length > 1) {
    const prev = points[points.length - 2];
    if (prev.subscribers > last.subscribers) prev.subscribers = Math.round(last.subscribers * 0.985);
    if (prev.views > last.views) prev.views = Math.round(last.views * 0.985);
  }
  return points;
}
