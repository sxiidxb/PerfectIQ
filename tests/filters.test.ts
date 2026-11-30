import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_VIDEO_FILTERS,
  FILTER_PRESETS,
  applyVideoFilters,
  matchVideoFilter,
  parseDurationToSeconds,
  relativeAgeDays,
} from "../shared/filters.ts";
import type { FeedVideoRecord, VideoFilters } from "../shared/filters.ts";

const NOW = Date.parse("2026-11-29T12:00:00.000Z");
const DAY = 86_400_000;

function record(id: string, overrides: Partial<FeedVideoRecord> = {}): FeedVideoRecord {
  return {
    id,
    title: `Video ${id}`,
    channel: "Creator Labs",
    views: 1_000,
    vph: 100,
    outlier: 1.5,
    publishedAt: new Date(NOW - DAY).toISOString(),
    durationSeconds: 600,
    isShort: false,
    ...overrides,
  };
}

function filters(overrides: Partial<VideoFilters> = {}): VideoFilters {
  return { ...DEFAULT_VIDEO_FILTERS, ...overrides };
}

test("default filters keep every record in input order", () => {
  const records = [record("b"), record("a"), record("c")];
  assert.deepEqual(applyVideoFilters(records, DEFAULT_VIDEO_FILTERS, NOW).map((item) => item.id), ["b", "a", "c"]);
  assert.deepEqual(records.map((item) => item.id), ["b", "a", "c"]);
});

test("query searches title and channel case-insensitively", () => {
  const target = record("target", { title: "How to Edit Faster", channel: "Studio Channel" });
  assert.equal(matchVideoFilter(target, filters({ query: "  EDIT faster " }), NOW), true);
  assert.equal(matchVideoFilter(target, filters({ query: "studio" }), NOW), true);
  assert.equal(matchVideoFilter(target, filters({ query: "missing" }), NOW), false);
});

test("format uses the Shorts flag and the long-form 181-second boundary", () => {
  const short = record("short", { isShort: true, durationSeconds: 180 });
  const boundary = record("boundary", { durationSeconds: 181 });
  const long = record("long", { durationSeconds: 182 });

  assert.equal(matchVideoFilter(short, filters({ format: "short" }), NOW), true);
  assert.equal(matchVideoFilter(long, filters({ format: "short" }), NOW), false);
  assert.equal(matchVideoFilter(boundary, filters({ format: "long" }), NOW), false);
  assert.equal(matchVideoFilter(long, filters({ format: "long" }), NOW), true);
  assert.equal(matchVideoFilter(short, filters({ format: "all" }), NOW), true);
});

test("minimum and maximum views are inclusive and zero disables the maximum", () => {
  const target = record("target", { views: 200 });
  assert.equal(matchVideoFilter(target, filters({ minViews: 200 }), NOW), true);
  assert.equal(matchVideoFilter(target, filters({ minViews: 201 }), NOW), false);
  assert.equal(matchVideoFilter(target, filters({ maxViews: 200 }), NOW), true);
  assert.equal(matchVideoFilter(target, filters({ maxViews: 199 }), NOW), false);
  assert.equal(matchVideoFilter(record("large", { views: 9_000_000 }), filters({ maxViews: 0 }), NOW), true);
});

test("minimum VPH is inclusive", () => {
  const target = record("target", { vph: 250 });
  assert.equal(matchVideoFilter(target, filters({ minVph: 250 }), NOW), true);
  assert.equal(matchVideoFilter(target, filters({ minVph: 251 }), NOW), false);
});

test("unknown outliers do not match a positive outlier threshold", () => {
  const threshold = filters({ minOutlier: 2 });
  assert.equal(matchVideoFilter(record("exact", { outlier: 2 }), threshold, NOW), true);
  assert.equal(matchVideoFilter(record("above", { outlier: 2.5 }), threshold, NOW), true);
  assert.equal(matchVideoFilter(record("below", { outlier: 1.9 }), threshold, NOW), false);
  assert.equal(matchVideoFilter(record("unknown-zero", { outlier: 0 }), threshold, NOW), false);
  assert.equal(matchVideoFilter(record("unknown-negative", { outlier: -1 }), threshold, NOW), false);
  assert.equal(matchVideoFilter(record("unknown-nan", { outlier: Number.NaN }), threshold, NOW), false);
  assert.equal(matchVideoFilter(record("unknown-zero", { outlier: 0 }), filters(), NOW), true);
});

test("minimum and maximum age boundaries are inclusive", () => {
  const oneDay = record("one-day", { publishedAt: new Date(NOW - DAY).toISOString() });
  const sevenDays = record("seven-days", { publishedAt: new Date(NOW - 7 * DAY).toISOString() });

  assert.equal(matchVideoFilter(oneDay, filters({ maxAgeDays: 1 }), NOW), true);
  assert.equal(matchVideoFilter(oneDay, filters({ maxAgeDays: 0.5 }), NOW), false);
  assert.equal(matchVideoFilter(oneDay, filters({ minAgeDays: 1 }), NOW), true);
  assert.equal(matchVideoFilter(oneDay, filters({ minAgeDays: 2 }), NOW), false);
  assert.equal(matchVideoFilter(sevenDays, filters({ minAgeDays: 7, maxAgeDays: 7 }), NOW), true);
  assert.equal(matchVideoFilter(sevenDays, filters({ minAgeDays: 8, maxAgeDays: 7 }), NOW), false);
});

test("unknown publication dates do not satisfy active age filters", () => {
  const target = record("unknown", { publishedAt: "invalid" });
  assert.equal(matchVideoFilter(target, filters({ maxAgeDays: 7 }), NOW), false);
  assert.equal(matchVideoFilter(target, filters({ minAgeDays: 7 }), NOW), false);
  assert.equal(matchVideoFilter(target, filters(), NOW), true);
});

test("relativeAgeDays handles exact, fractional, future and invalid dates", () => {
  assert.equal(relativeAgeDays(new Date(NOW - DAY).toISOString(), NOW), 1);
  assert.equal(relativeAgeDays(new Date(NOW - DAY / 2).toISOString(), NOW), 0.5);
  assert.equal(relativeAgeDays(new Date(NOW + DAY).toISOString(), NOW), 0);
  assert.equal(relativeAgeDays("invalid", NOW), Number.POSITIVE_INFINITY);
});

test("all numeric and date sorts are descending or ascending as named", () => {
  const a = record("a", { views: 100, vph: 10, outlier: 1, publishedAt: new Date(NOW - 10 * DAY).toISOString() });
  const b = record("b", { views: 300, vph: 30, outlier: 3, publishedAt: new Date(NOW - 3 * DAY).toISOString(), isShort: true });
  const c = record("c", { views: 200, vph: 20, outlier: 2, publishedAt: new Date(NOW - DAY).toISOString() });
  const records = [b, a, c];

  assert.deepEqual(applyVideoFilters(records, filters({ sort: "views" }), NOW).map((item) => item.id), ["b", "c", "a"]);
  assert.deepEqual(applyVideoFilters(records, filters({ sort: "vph" }), NOW).map((item) => item.id), ["b", "c", "a"]);
  assert.deepEqual(applyVideoFilters(records, filters({ sort: "outlier" }), NOW).map((item) => item.id), ["b", "c", "a"]);
  assert.deepEqual(applyVideoFilters(records, filters({ sort: "newest" }), NOW).map((item) => item.id), ["c", "b", "a"]);
  assert.deepEqual(applyVideoFilters(records, filters({ sort: "oldest" }), NOW).map((item) => item.id), ["a", "b", "c"]);
  assert.deepEqual(records.map((item) => item.id), ["b", "a", "c"]);
});

test("filter presets expose the complete named set and all resets filtering", () => {
  assert.deepEqual(
    FILTER_PRESETS.map((preset) => preset.id),
    ["recent-uploads", "underdogs", "todays-top", "trending-shorts", "blowing-up", "hidden-gems", "evergreen", "all"]
  );
  for (const preset of FILTER_PRESETS) {
    assert.ok(preset.title.length > 0);
    assert.ok(preset.description.length > 0);
    assert.ok(preset.icon.length > 0);
    assert.equal(typeof preset.filters, "object");
  }
  assert.deepEqual(FILTER_PRESETS.find((preset) => preset.id === "all")!.filters, DEFAULT_VIDEO_FILTERS);

  const records = [record("short", { isShort: true, vph: 500 }), record("long")];
  const trending = FILTER_PRESETS.find((preset) => preset.id === "trending-shorts")!;
  assert.deepEqual(
    applyVideoFilters(records, filters(trending.filters), NOW).map((item) => item.id),
    ["short"]
  );
});

test("duration parsing supports clock and ISO labels", () => {
  assert.equal(parseDurationToSeconds("0:00"), 0);
  assert.equal(parseDurationToSeconds("1:23"), 83);
  assert.equal(parseDurationToSeconds("1:02:03"), 3_723);
  assert.equal(parseDurationToSeconds(" 62:03 "), 3_723);
  assert.equal(parseDurationToSeconds("PT1M2S"), 62);
  assert.equal(parseDurationToSeconds("PT1H2M3S"), 3_723);
  assert.equal(parseDurationToSeconds("P1DT2H"), 93_600);
});

test("duration parsing rejects malformed labels", () => {
  assert.equal(parseDurationToSeconds(""), 0);
  assert.equal(parseDurationToSeconds("later"), 0);
  assert.equal(parseDurationToSeconds("1:60"), 0);
  assert.equal(parseDurationToSeconds("1:00:60"), 0);
  assert.equal(parseDurationToSeconds("PT"), 0);
});
