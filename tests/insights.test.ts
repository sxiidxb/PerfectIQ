import assert from "node:assert/strict";
import test from "node:test";
import { buildVideoBaseline, buildViewSeries, median, percentileRank } from "../shared/insights.ts";
import type { Snapshot, Video } from "../shared/types.ts";

const NOW = Date.parse("2026-11-29T12:00:00.000Z");
const DAY = 86_400_000;

function video(overrides: Partial<Video> = {}): Video {
  return {
    id: "video-1",
    channelId: "channel-1",
    channelTitle: "Creator",
    title: "How to Grow a YouTube Channel",
    description: "A useful guide about YouTube growth.",
    thumbnail: "",
    publishedAt: new Date(NOW - 30 * DAY).toISOString(),
    duration: "10:00",
    isShort: false,
    views: 30_000,
    likes: 900,
    comments: 90,
    engagementRate: 3.3,
    viewsPerHour: 50,
    score: 72,
    estRevenue: 60,
    tags: ["youtube growth"],
    source: "live",
    ...overrides,
  };
}

test("median handles empty, odd and even samples", () => {
  assert.equal(median([]), 0);
  assert.equal(median([9, 1, 5]), 5);
  assert.equal(median([10, 2, 8, 4]), 6);
});

test("percentile rank includes samples equal to the value", () => {
  assert.equal(percentileRank([], 10), 0);
  assert.equal(percentileRank([10, 20, 30, 40], 30), 75);
});

test("video baseline needs three positive samples and ignores zero views", () => {
  const current = video({ views: 250 });
  assert.equal(buildVideoBaseline(current, [current, video({ views: 0 })]), null);
  const baseline = buildVideoBaseline(current, [
    current,
    video({ views: 100 }),
    video({ views: 200 }),
    video({ views: 0 }),
  ]);
  assert.deepEqual(baseline, { medianViews: 200, sampleSize: 3, percentile: 100 });
});

test("first-seven-days window ends seven days after publication", () => {
  const current = video();
  const points = buildViewSeries(current, [], "7d", NOW);
  assert.equal(points[0]!.at, NOW - 30 * DAY);
  assert.equal(points[points.length - 1]!.at, NOW - 23 * DAY);
  assert.equal(points.some((point) => point.at === NOW), false);
  assert.equal(points.every((point) => !point.actual), true);
});

test("all-age series preserves every nearby snapshot and anchors the current total", () => {
  const current = video();
  const history: Snapshot[] = [
    { at: NOW - 2 * DAY, views: 12_000, likes: 300, thumbnail: "a" },
    { at: NOW - 2 * DAY + 1000, views: 12_100, likes: 305, thumbnail: "a" },
    { at: NOW - DAY, views: 20_000, likes: 600, thumbnail: "b" },
  ];
  const points = buildViewSeries(current, history, "all", NOW);
  for (const snapshot of history) {
    const saved = points.find((point) => point.at === snapshot.at);
    assert.equal(saved?.actual, true);
    assert.equal(saved?.views, snapshot.views);
  }
  assert.equal(points[points.length - 1]!.at, NOW);
  assert.equal(points[points.length - 1]!.views, current.views);
  assert.equal(points[points.length - 1]!.actual, true);
});

test("future publication dates do not create a reversed timeline", () => {
  const points = buildViewSeries(video({ publishedAt: new Date(NOW + DAY).toISOString() }), [], "all", NOW);
  assert.equal(points[0]!.at, NOW);
  assert.equal(points[points.length - 1]!.at, NOW);
  assert.equal(points.every((point) => point.at === NOW), true);
});
