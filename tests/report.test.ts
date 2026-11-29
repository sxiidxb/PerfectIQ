import assert from "node:assert/strict";
import test from "node:test";
import { buildPublishReport } from "../shared/report.ts";
import type { Video } from "../shared/types.ts";

const NOW = Date.parse("2026-11-29T12:00:00.000Z");
const DAY = 86_400_000;

function video(index: number, overrides: Partial<Video> = {}): Video {
  return {
    id: `video-${index}`,
    channelId: "UC1234567890123456789012",
    channelTitle: "Creator Labs",
    title: `How to Edit YouTube Videos: ${index + 1} Practical Tips`,
    description: "A practical YouTube editing guide.",
    thumbnail: "",
    publishedAt: new Date(NOW - (30 + index) * DAY).toISOString(),
    duration: "10:00",
    isShort: false,
    views: 10_000 + index * 5_000,
    likes: 400,
    comments: 40,
    engagementRate: 4.4,
    viewsPerHour: 50,
    score: 70,
    estRevenue: 30,
    tags: ["youtube editing", "video editing"],
    source: "live",
    ...overrides,
  };
}

const input = {
  title: "How to Edit YouTube Videos Faster in 2026",
  description: "A practical editing guide. Subscribe for the next tutorial.",
  tags: ["youtube editing"],
  keyword: "youtube editing",
};

test("publish report stays useful with fewer than five uploads", () => {
  const report = buildPublishReport(input, [video(0), video(1)], "Creator Labs", NOW);
  assert.equal(report.fit.insufficient, true);
  assert.equal(report.score, report.metadata.score);
  assert.equal(report.forecast.high, 0);
  assert.ok(report.fixes.length > 0);
  assert.match(report.note, /not YouTube impressions/);
});

test("publish report prefers five or more uploads at least fourteen days old", () => {
  const mature = Array.from({ length: 5 }, (_, index) => video(index));
  const recent = [video(5, { views: 9_000_000, publishedAt: new Date(NOW - 2 * DAY).toISOString() })];
  const report = buildPublishReport(input, [...mature, ...recent], "Creator Labs", NOW);
  assert.deepEqual(report.cohort, { total: 6, mature: 5, used: 5 });
  assert.ok(report.forecast.high < 9_000_000);
  assert.equal(report.forecast.points.length, 5);
  assert.equal(report.forecast.points[0]!.percentile, 0);
  assert.equal(report.forecast.points[4]!.percentile, 1);
});

test("publish report falls back to all uploads when mature history is too small", () => {
  const videos = [
    ...Array.from({ length: 4 }, (_, index) => video(index)),
    video(4, { publishedAt: new Date(NOW - DAY).toISOString() }),
  ];
  const report = buildPublishReport(input, videos, "Creator Labs", NOW);
  assert.equal(report.cohort.mature, 4);
  assert.equal(report.cohort.used, 5);
  assert.equal(report.fit.insufficient, false);
});

test("combined score weights metadata and creator fit", () => {
  const report = buildPublishReport(input, Array.from({ length: 6 }, (_, index) => video(index)), "Creator Labs", NOW);
  assert.ok(report.fit.score != null);
  assert.equal(report.score, Math.round(report.metadata.score * 0.55 + report.fit.score! * 0.45));
  assert.ok(report.fixes.every((fix) => ["title", "description", "tags", "keyword"].includes(fix.kind)));
  assert.ok(report.findings.length > 0);
});
