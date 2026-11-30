import { fromBase64Url, toBase64Url } from "../../shared/codec.ts";
import type { Channel, Video } from "../../shared/types";

/**
 * A shared report is self-contained: the numbers travel inside the link. No
 * account, no database and no server-side copy of anyone's channel.
 */
export interface ShareSnapshot {
  v: 1;
  at: string;
  channel: {
    title: string;
    handle: string;
    subscribers: number;
    views: number;
    videos: number;
    engagementRate: number;
    score: number;
    estimatedMonthlyRevenue: number;
    source: "live" | "demo";
  };
  videos: {
    title: string;
    views: number;
    viewsPerHour: number;
    score: number;
    publishedAt: string;
  }[];
}

const MAX_VIDEOS = 5;
const MAX_TEXT = 160;

function clampNumber(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
}

function cleanText(value: unknown, max = MAX_TEXT): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

export function encodeShare(channel: Channel, videos: Video[], now = new Date()): string {
  const snapshot: ShareSnapshot = {
    v: 1,
    at: now.toISOString(),
    channel: {
      title: cleanText(channel.title, 100),
      handle: cleanText(channel.handle, 60),
      subscribers: clampNumber(channel.subscribers),
      views: clampNumber(channel.views),
      videos: clampNumber(channel.videos),
      engagementRate: Number.isFinite(channel.engagementRate) ? Number(channel.engagementRate.toFixed(2)) : 0,
      score: clampNumber(channel.score),
      estimatedMonthlyRevenue: clampNumber(channel.estimatedMonthlyRevenue),
      source: channel.source === "live" ? "live" : "demo",
    },
    videos: [...videos]
      .sort((a, b) => b.views - a.views)
      .slice(0, MAX_VIDEOS)
      .map((video) => ({
        title: cleanText(video.title, 120),
        views: clampNumber(video.views),
        viewsPerHour: Number.isFinite(video.viewsPerHour) ? Number(video.viewsPerHour.toFixed(1)) : 0,
        score: clampNumber(video.score),
        publishedAt: cleanText(video.publishedAt, 40),
      })),
  };
  return toBase64Url(JSON.stringify(snapshot));
}

export function decodeShare(code: string): ShareSnapshot | null {
  if (!code || code.length > 4000) return null;
  const raw = fromBase64Url(code);
  if (!raw) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!data || typeof data !== "object") return null;
  const record = data as Record<string, unknown>;
  const channel = record.channel as Record<string, unknown> | undefined;
  if (!channel || typeof channel !== "object") return null;
  if (record.v !== 1) return null;

  const at = cleanText(record.at, 40);
  if (!at || Number.isNaN(new Date(at).getTime())) return null;

  const title = cleanText(channel.title, 100);
  if (!title) return null;

  const list = Array.isArray(record.videos) ? record.videos : [];
  return {
    v: 1,
    at,
    channel: {
      title,
      handle: cleanText(channel.handle, 60),
      subscribers: clampNumber(Number(channel.subscribers)),
      views: clampNumber(Number(channel.views)),
      videos: clampNumber(Number(channel.videos)),
      engagementRate: Number.isFinite(Number(channel.engagementRate)) ? Number(Number(channel.engagementRate).toFixed(2)) : 0,
      score: clampNumber(Number(channel.score)),
      estimatedMonthlyRevenue: clampNumber(Number(channel.estimatedMonthlyRevenue)),
      source: channel.source === "live" ? "live" : "demo",
    },
    videos: list.slice(0, MAX_VIDEOS).map((entry) => {
      const video = (entry ?? {}) as Record<string, unknown>;
      return {
        title: cleanText(video.title, 120),
        views: clampNumber(Number(video.views)),
        viewsPerHour: Number.isFinite(Number(video.viewsPerHour)) ? Number(Number(video.viewsPerHour).toFixed(1)) : 0,
        score: clampNumber(Number(video.score)),
        publishedAt: cleanText(video.publishedAt, 40),
      };
    }),
  };
}

export function shareUrl(code: string): string {
  return `${window.location.origin}${window.location.pathname}#/share/${code}`;
}
