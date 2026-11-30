import type { Channel, Video } from "./types";

/**
 * Local watchlist for competitors.
 *
 * Unlike hosted competitor trackers this has no seat limit, no plan and no
 * server: entries and their growth history live in the browser, checks run on a
 * background alarm, and alerts are desktop notifications.
 */
export interface WatchSnapshot {
  at: number;
  subscribers: number;
  views: number;
}

export interface WatchEntry {
  id: string;
  title: string;
  handle: string;
  thumbnail: string;
  addedAt: number;
  lastVideoId: string | null;
  lastCheckedAt: number | null;
  newCount: number;
  subscribers: number;
  views: number;
  videos: number;
  score: number;
  history: WatchSnapshot[];
}

export const WATCH_HISTORY_LIMIT = 30;
export const WATCH_MAX_CHANNELS = 500;

function numeric(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
}

export function latestVideo(videos: Video[]): Video | null {
  let latest: Video | null = null;
  let latestAt = -Infinity;
  for (const video of videos) {
    const at = new Date(video.publishedAt).getTime();
    if (Number.isFinite(at) && at > latestAt) {
      latestAt = at;
      latest = video;
    }
  }
  return latest;
}

export function createWatchEntry(channel: Channel, videos: Video[], now = Date.now()): WatchEntry {
  return {
    id: channel.id,
    title: channel.title,
    handle: channel.handle,
    thumbnail: channel.thumbnail,
    addedAt: now,
    lastVideoId: latestVideo(videos)?.id ?? null,
    lastCheckedAt: now,
    newCount: 0,
    subscribers: numeric(channel.subscribers),
    views: numeric(channel.views),
    videos: numeric(channel.videos),
    score: numeric(channel.score),
    history: [{ at: now, subscribers: numeric(channel.subscribers), views: numeric(channel.views) }],
  };
}

function pushHistory(history: WatchSnapshot[], channel: Channel, now: number): WatchSnapshot[] {
  const next = [...history, { at: now, subscribers: numeric(channel.subscribers), views: numeric(channel.views) }];
  return next.length > WATCH_HISTORY_LIMIT ? next.slice(next.length - WATCH_HISTORY_LIMIT) : next;
}

/**
 * Compare a fresh fetch with the stored entry. A video counts as new only when
 * it was published after the previous check, so a first run or a long gap does
 * not flood the user with alerts for old uploads.
 */
export function checkWatchEntry(
  entry: WatchEntry,
  channel: Channel,
  videos: Video[],
  now = Date.now()
): { entry: WatchEntry; newVideos: Video[] } {
  const lastChecked = entry.lastCheckedAt ?? 0;
  // Ignore anything older than a week even if the browser was closed for
  // longer: opening PerfectIQ should not produce a wall of stale alerts.
  const floor = now - 7 * 864e5;
  const cutoff = Math.max(lastChecked, floor);
  const fresh = videos.filter((video) => {
    if (video.id === entry.lastVideoId) return false;
    const published = new Date(video.publishedAt).getTime();
    return Number.isFinite(published) && published > cutoff;
  });
  const latest = latestVideo(videos);

  return {
    entry: {
      ...entry,
      title: channel.title || entry.title,
      handle: channel.handle || entry.handle,
      thumbnail: channel.thumbnail || entry.thumbnail,
      subscribers: numeric(channel.subscribers),
      views: numeric(channel.views),
      videos: numeric(channel.videos),
      score: numeric(channel.score),
      lastCheckedAt: now,
      lastVideoId: latest?.id ?? entry.lastVideoId,
      newCount: entry.newCount + fresh.length,
      history: pushHistory(entry.history, channel, now),
    },
    newVideos: fresh,
  };
}

export function summarizeWatchlist(entries: WatchEntry[]): {
  channels: number;
  newUploads: number;
  lastCheckedAt: number | null;
} {
  let newUploads = 0;
  let lastCheckedAt: number | null = null;
  for (const entry of entries) {
    newUploads += entry.newCount;
    if (entry.lastCheckedAt && (!lastCheckedAt || entry.lastCheckedAt > lastCheckedAt)) {
      lastCheckedAt = entry.lastCheckedAt;
    }
  }
  return { channels: entries.length, newUploads, lastCheckedAt };
}
