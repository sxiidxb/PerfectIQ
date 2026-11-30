import assert from "node:assert/strict";
import test from "node:test";
import { decodeShare, encodeShare } from "../src/lib/share.ts";
import type { Channel, Video } from "../shared/types.ts";

function channel(overrides: Partial<Channel> = {}): Channel {
  return {
    id: "UC1234567890123456789012",
    title: "Test Channel",
    handle: "@test",
    description: "",
    thumbnail: "",
    subscribers: 12_345,
    views: 678_901,
    videos: 42,
    avgViews: 1_000,
    engagementRate: 3.21,
    uploadsPerWeek: 1.5,
    score: 77,
    estimatedMonthlyRevenue: 250,
    growth: [],
    recentMedianViews: 900,
    recentSampleSize: 20,
    source: "live",
    ...overrides,
  };
}

function videos(count: number): Video[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `v${index}`,
    channelId: "UC1234567890123456789012",
    channelTitle: "Test Channel",
    title: `Video number ${index}`,
    description: "",
    thumbnail: "",
    publishedAt: "2026-11-01T00:00:00Z",
    duration: "PT5M",
    isShort: false,
    views: 1_000 * (index + 1),
    likes: 10,
    comments: 2,
    engagementRate: 1.2,
    viewsPerHour: 5.5,
    score: 60 + index,
    estRevenue: 1,
    tags: [],
    source: "live" as const,
  }));
}

test("a share link round-trips the channel snapshot and keeps five uploads", () => {
  const code = encodeShare(channel(), videos(7));
  const decoded = decodeShare(code);
  assert.ok(decoded);
  assert.equal(decoded.channel.title, "Test Channel");
  assert.equal(decoded.channel.score, 77);
  assert.equal(decoded.channel.subscribers, 12_345);
  assert.equal(decoded.videos.length, 5);
  assert.equal(decoded.videos[0]!.views, 7_000);
  assert.ok(code.length < 1_200, "links must stay short enough to paste");
});

test("share decoding rejects edited, truncated and oversized links", () => {
  assert.equal(decodeShare(""), null);
  assert.equal(decodeShare("not-a-real-code"), null);
  assert.equal(decodeShare("x".repeat(4_001)), null);

  const code = encodeShare(channel(), videos(3));
  assert.equal(decodeShare(code.slice(0, code.length - 8)), null);
});

test("shared text is clamped so a link cannot carry enormous titles", () => {
  const code = encodeShare(channel({ title: `<script>${"a".repeat(300)}</script>`, handle: "  @x  " }), videos(1));
  const decoded = decodeShare(code);
  assert.ok(decoded);
  // Text stays literal data; React escapes it on render, and the length cap
  // keeps a hostile link from turning into a multi-kilobyte payload.
  assert.ok(decoded.channel.title.length <= 100);
  assert.equal(decoded.channel.handle, "@x");
});
