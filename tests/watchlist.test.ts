import assert from "node:assert/strict";
import test from "node:test";
import {
  WATCH_HISTORY_LIMIT,
  checkWatchEntry,
  createWatchEntry,
  latestVideo,
  summarizeWatchlist,
} from "../shared/watchlist.ts";
import type { Channel, Video } from "../shared/types.ts";

function channel(overrides: Partial<Channel> = {}): Channel {
  return {
    id: "UC1234567890123456789012",
    title: "Watched Channel",
    handle: "@watched",
    description: "",
    thumbnail: "",
    subscribers: 10_000,
    views: 1_000_000,
    videos: 100,
    avgViews: 10_000,
    engagementRate: 3,
    uploadsPerWeek: 2,
    score: 70,
    estimatedMonthlyRevenue: 200,
    growth: [],
    recentMedianViews: 9_000,
    recentSampleSize: 20,
    source: "live",
    ...overrides,
  };
}

function video(id: string, publishedAt: string, views = 1_000): Video {
  return {
    id,
    channelId: "UC1234567890123456789012",
    channelTitle: "Watched Channel",
    title: `Video ${id}`,
    description: "",
    thumbnail: "",
    publishedAt,
    duration: "PT5M",
    isShort: false,
    views,
    likes: 10,
    comments: 1,
    engagementRate: 1,
    viewsPerHour: 5,
    score: 60,
    estRevenue: 1,
    tags: [],
    source: "live",
  };
}

test("latestVideo picks the newest publish date, not array order", () => {
  const latest = latestVideo([
    video("old", "2026-11-01T00:00:00Z"),
    video("new", "2026-11-20T00:00:00Z"),
    video("mid", "2026-11-10T00:00:00Z"),
  ]);
  assert.equal(latest?.id, "new");
  assert.equal(latestVideo([]), null);
});

test("adding seeds the entry without counting old uploads as new", () => {
  const now = new Date("2026-11-30T12:00:00Z").getTime();
  const entry = createWatchEntry(channel(), [video("a", "2026-11-01T00:00:00Z")], now);
  assert.equal(entry.lastVideoId, "a");
  assert.equal(entry.newCount, 0);
  assert.equal(entry.history.length, 1);
  assert.equal(entry.handle, "@watched");
});

test("a check only counts uploads published after the previous check", () => {
  const first = new Date("2026-11-28T12:00:00Z").getTime();
  const entry = createWatchEntry(channel(), [video("a", "2026-11-01T00:00:00Z")], first);

  const second = new Date("2026-11-30T12:00:00Z").getTime();
  const result = checkWatchEntry(
    entry,
    channel({ subscribers: 11_000 }),
    [
      video("a", "2026-11-01T00:00:00Z"),
      video("b", "2026-11-29T00:00:00Z"),
      video("c", "2026-11-30T09:00:00Z"),
    ],
    second
  );

  assert.deepEqual(result.newVideos.map((item) => item.id).sort(), ["b", "c"]);
  assert.equal(result.entry.newCount, 2);
  assert.equal(result.entry.subscribers, 11_000);
  assert.equal(result.entry.history.length, 2);
  assert.equal(result.entry.lastVideoId, "c");
});

test("a long gap does not backfill alerts for old uploads", () => {
  const first = new Date("2026-11-01T00:00:00Z").getTime();
  const entry = createWatchEntry(channel(), [], first);
  const later = new Date("2026-11-30T00:00:00Z").getTime();
  const result = checkWatchEntry(
    entry,
    channel(),
    [video("old", "2026-11-02T00:00:00Z"), video("fresh", "2026-11-29T00:00:00Z")],
    later
  );
  assert.deepEqual(result.newVideos.map((item) => item.id), ["fresh"]);
});

test("history is capped and summaries add up", () => {
  let entry = createWatchEntry(channel(), [], 1);
  for (let i = 0; i < WATCH_HISTORY_LIMIT + 5; i++) {
    entry = checkWatchEntry(entry, channel({ subscribers: 10_000 + i }), [], i + 2).entry;
  }
  assert.equal(entry.history.length, WATCH_HISTORY_LIMIT);
  const summary = summarizeWatchlist([entry, { ...entry, newCount: 3, lastCheckedAt: 999 }]);
  assert.equal(summary.channels, 2);
  assert.equal(summary.newUploads, 3);
  assert.equal(summary.lastCheckedAt, 999);
});
