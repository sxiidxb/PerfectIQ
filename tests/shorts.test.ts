import assert from "node:assert/strict";
import test from "node:test";
import { buildShortsMetrics, shortTimeline } from "../shared/shorts.ts";
import type { ShortsMetrics } from "../shared/shorts.ts";
import type { Snapshot, Video } from "../shared/types.ts";

const NOW = Date.parse("2026-11-29T12:00:00.000Z");
const HOUR = 3_600_000;

function video(id: string, overrides: Partial<Video> = {}): Video {
  return {
    id,
    channelId: "channel-1",
    channelTitle: "Creator",
    title: `Short ${id}`,
    description: "",
    thumbnail: "",
    publishedAt: new Date(NOW - 2 * HOUR).toISOString(),
    duration: "0:30",
    isShort: true,
    views: 1_200,
    likes: 120,
    comments: 30,
    engagementRate: 99,
    viewsPerHour: 1,
    score: 1,
    estRevenue: 0,
    tags: [],
    source: "live",
    ...overrides,
  };
}

function snapshot(at: number, views: number, likes = views / 10): Snapshot {
  return { at, views, likes, thumbnail: "" };
}

test("Shorts metrics use current public totals, age-based VPH and channel Shorts median", () => {
  const current = video("current");
  const cohort = [
    current,
    video("current"),
    video("short-100", { views: 100 }),
    video("short-200", { views: 200 }),
    video("short-300", { views: 300 }),
    video("long", { views: 9_000_000, isShort: false }),
    video("other-channel", { channelId: "channel-2", views: 8_000_000 }),
  ];

  const metrics = buildShortsMetrics(current, cohort, [snapshot(NOW, 999_999)], NOW);

  assert.equal(metrics.views, 1_200);
  assert.equal(metrics.viewsPerHour, 600);
  assert.equal(metrics.engagementRate, 12.5);
  assert.equal(metrics.cohortSize, 3);
  assert.equal(metrics.outlier, 6);
  assert.equal(metrics.sampleMeasured, true);
  assert.ok(Number.isInteger(metrics.score));
  assert.ok(metrics.score >= 0 && metrics.score <= 100);
});

test("Shorts median handles even cohorts and flags samples below three", () => {
  const current = video("current", { views: 600 });
  const even = buildShortsMetrics(
    current,
    [100, 200, 400, 800].map((views) => video(`short-${views}`, { views })),
    [],
    NOW
  );
  assert.equal(even.cohortSize, 4);
  assert.equal(even.outlier, 2);
  assert.equal(even.sampleMeasured, true);

  const small = buildShortsMetrics(current, [video("a", { views: 200 }), video("b", { views: 400 })], [], NOW);
  assert.equal(small.cohortSize, 2);
  assert.equal(small.outlier, 2);
  assert.equal(small.sampleMeasured, false);
});

test("Shorts metrics keep unknown baselines at zero and scores bounded", () => {
  const empty = buildShortsMetrics(video("current"), [], [], NOW);
  assert.equal(empty.outlier, 0);
  assert.equal(empty.cohortSize, 0);
  assert.equal(empty.sampleMeasured, false);

  const zeroBaseline = buildShortsMetrics(
    video("current"),
    [video("a", { views: 0 }), video("b", { views: 0 }), video("c", { views: 0 })],
    [],
    NOW
  );
  assert.equal(zeroBaseline.cohortSize, 3);
  assert.equal(zeroBaseline.outlier, 0);
  assert.equal(zeroBaseline.sampleMeasured, true);

  const extreme = buildShortsMetrics(
    video("current", { views: 9_000_000_000, likes: 9_000_000_000, comments: 9_000_000_000 }),
    [video("a", { views: 1 }), video("b", { views: 1 }), video("c", { views: 1 })],
    [],
    NOW
  );
  assert.equal(extreme.score, 100);
});

test("Shorts engagement prefers public counts and falls back when counts are unavailable", () => {
  const measured = buildShortsMetrics(video("current"), [], [], NOW);
  assert.equal(measured.engagementRate, 12.5);

  const fallback = buildShortsMetrics(
    video("current", {
      likes: undefined as unknown as number,
      comments: undefined as unknown as number,
      engagementRate: 4.25,
    }),
    [],
    [],
    NOW
  );
  assert.equal(fallback.engagementRate, 4.25);
});

test("Shorts VPH handles sub-hour ages and unknown publication dates without inventing velocity", () => {
  const halfHour = buildShortsMetrics(
    video("current", { views: 300, publishedAt: new Date(NOW - HOUR / 2).toISOString() }),
    [],
    [],
    NOW
  );
  assert.equal(halfHour.viewsPerHour, 600);

  const unknown = buildShortsMetrics(video("current", { publishedAt: "not-a-date" }), [], [], NOW);
  assert.equal(unknown.viewsPerHour, 0);
});

test("Shorts score rewards relative performance, velocity and public engagement", () => {
  const cohort = [video("a", { views: 100 }), video("b", { views: 100 }), video("c", { views: 100 })];
  const low = buildShortsMetrics(video("current", { views: 100, likes: 0, comments: 0 }), cohort, [], NOW);
  const high = buildShortsMetrics(video("current", { views: 1_000, likes: 100, comments: 0 }), cohort, [], NOW);
  assert.ok(high.score > low.score);
});

test("shortTimeline returns only measured observations, sorted and deduplicated", () => {
  const first = snapshot(NOW - 3 * HOUR, 100);
  const replacement = snapshot(NOW - HOUR, 500, 55);
  const latest = snapshot(NOW, 700);
  const synthetic = { ...snapshot(NOW - 2 * HOUR, 999), actual: false };
  const history: Snapshot[] = [
    latest,
    first,
    synthetic,
    snapshot(NOW - HOUR, 400, 45),
    replacement,
    snapshot(Number.NaN, 10),
    snapshot(NOW - 4 * HOUR, -1),
  ];
  const originalOrder = [...history];

  const timeline = shortTimeline(history);

  assert.deepEqual(timeline, [first, replacement, latest]);
  assert.equal(timeline[1], replacement);
  assert.deepEqual(history, originalOrder);
});

test("shortTimeline never fabricates points for empty or invalid history", () => {
  assert.deepEqual(shortTimeline([]), []);
  assert.deepEqual(shortTimeline([snapshot(Number.POSITIVE_INFINITY, 100)]), []);
});

test("Shorts metrics expose the complete numeric contract", () => {
  const metrics: ShortsMetrics = buildShortsMetrics(video("current"), [], [], NOW);
  assert.deepEqual(Object.keys(metrics).sort(), [
    "cohortSize",
    "engagementRate",
    "outlier",
    "sampleMeasured",
    "score",
    "views",
    "viewsPerHour",
  ]);
});
