import type {
  ApiStatus,
  ChangeEvent,
  Channel,
  ChannelPanelData,
  Snapshot,
  Video,
  VideoPanelData,
} from "../../shared/types";
import { YoutubeClient } from "../../shared/youtube";
import {
  demoChannel,
  demoChannelVideos,
  demoKeywordReport,
  demoSimilarChannels,
  demoTrending,
  demoVideos,
} from "../../shared/demo";
import { generateText } from "../../shared/gemini";
import { fetchFreeImage } from "../../shared/freeimage";
import { buildCoachActions } from "../../shared/coachActions";
import {
  createDeviceId,
  exchangePairingCode,
  extensionAuthConfig,
  isExtensionAccount,
} from "../../shared/extensionAuth";
import type { ExtensionAccount } from "../../shared/types";
import {
  downloadExtension,
  isAllowedMediaUrl,
  parsePlayerResponse,
  parsePlayerResponseScript,
  safeDownloadFilename,
} from "../../shared/media";
import type { MediaFormat, PlayerMedia } from "../../shared/media";
import {
  buildTranscriptBundle,
  captionJsonUrl,
  parseTranscriptJson3,
  parseTranscriptXml,
} from "../../shared/transcript";
import type { CaptionTrack, TranscriptBundle, TranscriptSegment } from "../../shared/transcript";
import { YOUTUBE_AD_HOST_RULES, YOUTUBE_AD_PATH_RULES } from "./adBlockRules";
import {
  coachPrompt,
  localCoach,
  localSuggestions,
  parseSuggestions,
  suggestPrompt,
} from "../../shared/coach";
import type { SuggestInput } from "../../shared/coach";
import { estMonthlyRevenue, secondsFromLabel } from "../../shared/estimate";
import { buildVideoBaseline, median } from "../../shared/insights";
import { checkWatchEntry, createWatchEntry, summarizeWatchlist } from "../../shared/watchlist";
import type { WatchEntry } from "../../shared/watchlist";

const DEFAULT_CHANNEL = "@YouTubeCreators";
const VIDEO_SNAPSHOT_KEY = (id: string) => `piq:v:${id}`;
const CHANNEL_SNAPSHOT_KEY = (id: string) => `piq:ch:${id}`;
const SNAPSHOT_LIMIT = 60;
const TRANSCRIPT_CACHE_TTL = 6 * 3_600_000;
const CAPTION_RESPONSE_LIMIT = 8 * 1024 * 1024;
const AD_RULE_IDS = [...YOUTUBE_AD_HOST_RULES, ...YOUTUBE_AD_PATH_RULES].map((rule) => rule.id);
const DOWNLOAD_MENU_ROOT = "piq-download";
const DOWNLOAD_VIDEO_MENU = "piq-download-video";
const DOWNLOAD_AUDIO_MENU = "piq-download-audio";
let badgeTimer: ReturnType<typeof setTimeout> | undefined;

/**
 * Public reads are cached briefly. The YouTube Data API costs quota per call,
 * and panels re-request the same channel and video lists constantly, so five
 * minutes of reuse keeps a free key viable for normal browsing.
 */
const WATCH_KEY = "piq:watchlist";
const WATCH_ALARM = "piq:watchlist-check";
const READ_CACHE_TTL = 5 * 60_000;
const readCache = new Map<string, { at: number; value: unknown }>();

async function readWatchlist(): Promise<WatchEntry[]> {
  const saved = await storeGet<WatchEntry[]>(WATCH_KEY);
  return Array.isArray(saved) ? saved : [];
}

async function writeWatchlist(entries: WatchEntry[]): Promise<void> {
  await storeSet(WATCH_KEY, entries);
}

function notifyWatch(channel: string, videoId: string, title: string, message: string): void {
  try {
    chrome.notifications?.create(`piq:watch:${channel}:${videoId}`, {
      type: "basic",
      iconUrl: "icons/icon128.png",
      title,
      message,
      contextMessage: "PerfectIQ watchlist · local alert",
      priority: 1,
    });
  } catch {
    // Notifications are best effort; the watchlist still records the upload.
  }
}

function ensureWatchAlarm(): void {
  try {
    chrome.alarms?.create(WATCH_ALARM, { periodInMinutes: 60, delayInMinutes: 5 });
  } catch {
    // Alarms are unavailable outside the extension runtime.
  }
}

async function checkWatchlist(force = false): Promise<{ entries: WatchEntry[]; summary: ReturnType<typeof summarizeWatchlist>; checked: number }> {
  const entries = await readWatchlist();
  const key = await keyFor("youtubeApiKey");
  if (!entries.length || !key) {
    return { entries, summary: summarizeWatchlist(entries), checked: 0 };
  }

  const now = Date.now();
  let notified = 0;
  const updated: WatchEntry[] = [];

  for (const entry of entries) {
    const due = force || !entry.lastCheckedAt || now - entry.lastCheckedAt > 20 * 60_000;
    if (!due) {
      updated.push(entry);
      continue;
    }
    try {
      const channel = await client(key).fetchChannel(entry.id);
      const videos = await client(key).fetchChannelVideos(entry.id, 15);
      const result = checkWatchEntry(entry, channel, videos, now);
      updated.push(result.entry);
      for (const video of result.newVideos.slice(0, 3)) {
        if (notified >= 4) break;
        notified++;
        notifyWatch(entry.id, video.id, `New from ${entry.title}`, video.title || "New upload");
      }
    } catch {
      updated.push(entry);
    }
  }

  await writeWatchlist(updated);
  return { entries: updated, summary: summarizeWatchlist(updated), checked: updated.length };
}

async function cachedRead<T>(key: string, load: () => Promise<T>): Promise<T> {
  const hit = readCache.get(key);
  if (hit && Date.now() - hit.at < READ_CACHE_TTL) return hit.value as T;
  const value = await load();
  readCache.set(key, { at: Date.now(), value });
  if (readCache.size > 60) {
    const oldest = [...readCache.entries()].sort((a, b) => a[1].at - b[1].at)[0];
    if (oldest) readCache.delete(oldest[0]);
  }
  return value;
}

function storageResult(callback: () => void): void {
  void chrome.runtime.lastError;
  callback();
}

async function syncAdBlockRules(): Promise<void> {
  const enabled = (await storeGet<boolean>("piq:adBlockEnabled")) ?? true;
  const rules = await new Promise<chrome.declarativeNetRequest.Rule[]>((resolve) => {
    chrome.declarativeNetRequest.getDynamicRules((current) => {
      storageResult(() => resolve(Array.isArray(current) ? current : []));
    });
  });
  const removeRuleIds = rules.filter((rule) => AD_RULE_IDS.includes(rule.id)).map((rule) => rule.id);
  await new Promise<void>((resolve, reject) => {
    chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds,
      addRules: enabled ? [...YOUTUBE_AD_HOST_RULES, ...YOUTUBE_AD_PATH_RULES] : [],
    }, () => {
      const error = chrome.runtime.lastError;
      if (error) reject(new Error(error.message ?? "The ad-block rules could not be updated."));
      else resolve();
    });
  });
}

function sendToYouTubeTabs(message: unknown): void {
  chrome.tabs.query({ url: "https://www.youtube.com/*" }, (tabs) => {
    for (const tab of tabs) {
      if (tab.id === undefined) continue;
      try {
        chrome.tabs.sendMessage(tab.id, message, () => {
          void chrome.runtime.lastError;
        });
      } catch {
        continue;
      }
    }
  });
}

async function setAdBlockEnabled(enabled: boolean): Promise<{ enabled: boolean }> {
  await storeSet("piq:adBlockEnabled", enabled);
  await syncAdBlockRules();
  sendToYouTubeTabs({ type: "piq:adblock-changed", enabled });
  return { enabled };
}

function menuCreate(properties: chrome.contextMenus.ContextMenuCreateProperties): Promise<void> {
  return new Promise((resolve, reject) => {
    chrome.contextMenus.create(properties, () => {
      const error = chrome.runtime.lastError;
      if (error) reject(new Error(error.message ?? "The download menu could not be created."));
      else resolve();
    });
  });
}

async function ensureDownloadMenus(): Promise<void> {
  await new Promise<void>((resolve) => chrome.contextMenus.removeAll(() => storageResult(resolve)));
  const base = {
    contexts: ["video", "link"] as Array<"video" | "link">,
    documentUrlPatterns: ["https://www.youtube.com/*"],
  };
  await menuCreate({ ...base, id: DOWNLOAD_MENU_ROOT, title: "Download with PerfectIQ" });
  await menuCreate({ ...base, id: DOWNLOAD_VIDEO_MENU, parentId: DOWNLOAD_MENU_ROOT, title: "Video quality" });
  await menuCreate({ ...base, id: DOWNLOAD_AUDIO_MENU, parentId: DOWNLOAD_MENU_ROOT, title: "Audio quality" });
  for (const [suffix, title] of [
    ["best", "Best available"],
    ["2160", "2160p (4K) or lower"],
    ["1440", "1440p or lower"],
    ["1080", "1080p or lower"],
    ["720", "720p or lower"],
    ["480", "480p or lower"],
    ["360", "360p or lower"],
  ]) {
    await menuCreate({ ...base, id: `piq-video-${suffix}`, parentId: DOWNLOAD_VIDEO_MENU, title });
  }
  for (const [suffix, title] of [
    ["best", "Best available"],
    ["160", "160 kbps or lower"],
    ["128", "128 kbps or lower"],
    ["70", "70 kbps or lower"],
  ]) {
    await menuCreate({ ...base, id: `piq-audio-${suffix}`, parentId: DOWNLOAD_AUDIO_MENU, title });
  }
}

function videoIdFromUrl(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) return "";
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || !/(^|\.)youtube\.com$/i.test(url.hostname) && url.hostname !== "youtu.be") return "";
    if (url.hostname === "youtu.be") return url.pathname.split("/").filter(Boolean)[0] ?? "";
    if (url.pathname === "/watch") return url.searchParams.get("v") ?? "";
    const match = url.pathname.match(/^\/(?:shorts|embed|live)\/([A-Za-z0-9_-]+)/);
    return match?.[1] ?? "";
  } catch {
    return "";
  }
}

function sendToTab<T>(tabId: number, message: unknown): Promise<T> {
  return new Promise((resolve, reject) => {
    try {
      chrome.tabs.sendMessage(tabId, message, (response: any) => {
        const error = chrome.runtime.lastError;
        if (error) {
          reject(new Error(error.message ?? "This YouTube tab did not answer."));
          return;
        }
        if (!response) {
          reject(new Error("This YouTube tab did not return media data."));
          return;
        }
        if (response.error) {
          reject(new Error(String(response.error)));
          return;
        }
        resolve((response.data ?? response) as T);
      });
    } catch (error) {
      reject(error instanceof Error ? error : new Error("This YouTube tab did not answer."));
    }
  });
}

async function extractMedia(videoId: string, tabId?: number): Promise<PlayerMedia> {
  if (tabId !== undefined) {
    try {
      const media = await sendToTab<PlayerMedia | null>(tabId, { type: "piq:extract-media", videoId });
      if (media?.videoId === videoId && media.formats.length) return media;
    } catch {
      // Fetch the watch page below when the tab has no player response yet.
    }
  }
  const response = await fetch(`https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`, {
    credentials: "omit",
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`YouTube returned ${response.status} while reading the video.`);
  const html = await response.text();
  const media = parsePlayerResponseScript(html);
  if (!media || media.videoId !== videoId) {
    throw new Error("Open the video and start playback, then choose the download quality again.");
  }
  return media;
}

function chooseMediaFormat(media: PlayerMedia, kind: "video" | "audio", quality: string): MediaFormat {
  const formats = media.formats.filter((format) => format.kind === kind);
  if (!formats.length) throw new Error(`No ${kind} formats are available for this video.`);
  if (kind === "audio") {
    if (quality === "best") return formats[0]!;
    const bitrate = Number(quality) * 1000;
    return formats.find((format) => format.bitrate > 0 && format.bitrate <= bitrate) ?? formats.at(-1)!;
  }
  if (quality === "best") return formats[0]!;
  const height = Number(quality);
  return formats.find((format) => format.height > 0 && format.height <= height) ?? formats.at(-1)!;
}

/**
 * Chrome reports "File wasn't available on site" without saying why. Ask the
 * media host for two bytes first so an expired or blocked link becomes a clear
 * message in PerfectIQ instead of a failed download in the browser.
 */
async function probeMediaUrl(url: string): Promise<"ok" | "expired" | "unreachable"> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const response = await fetch(url, {
      method: "GET",
      headers: { Range: "bytes=0-1" },
      credentials: "omit",
      cache: "no-store",
      referrerPolicy: "no-referrer",
      signal: controller.signal,
    });
    await response.body?.cancel().catch(() => undefined);
    if (response.ok || response.status === 206 || response.status === 416) return "ok";
    if (response.status === 401 || response.status === 403 || response.status === 410) return "expired";
    return "unreachable";
  } catch {
    return "unreachable";
  } finally {
    clearTimeout(timer);
  }
}

function watchDownload(downloadId: number, filename: string): void {
  const listener = (delta: chrome.downloads.DownloadDelta): void => {
    if (delta.id !== downloadId) return;
    const state = delta.state?.current;
    if (state === "complete") {
      chrome.downloads.onChanged.removeListener(listener);
      return;
    }
    if (state !== "interrupted") return;
    chrome.downloads.onChanged.removeListener(listener);
    const reason = String(delta.error?.current ?? "").toUpperCase();
    const blocked = /NETWORK|SERVER|FORBIDDEN|UNAUTHORIZED|ACCESS_DENIED/.test(reason);
    const message = blocked
      ? "YouTube blocked this stream partway through. Reload the video and try another quality."
      : `The download stopped${reason ? ` (${reason.replace(/_/g, " ").toLowerCase()})` : ""}. Try again.`;
    showDownloadError(new Error(message));
    try {
      chrome.notifications?.create?.(`piq-download-${downloadId}`, {
        type: "basic",
        iconUrl: "icons/icon128.png",
        title: "PerfectIQ download failed",
        message: `${message} ${filename}`.slice(0, 240),
      });
    } catch {
      // The badge and toolbar title already carry the same message.
    }
  };
  chrome.downloads.onChanged.addListener(listener);
}

async function freshFormat(videoId: string, format: Partial<MediaFormat>): Promise<MediaFormat | null> {
  try {
    const media = await extractMedia(videoId);
    return media.formats.find((item) => item.itag === String(format.itag))
      ?? media.formats.find((item) => item.kind === format.kind && item.height === format.height && item.hasAudio === format.hasAudio)
      ?? media.formats.find((item) => item.kind === format.kind && item.height === format.height)
      ?? null;
  } catch {
    return null;
  }
}

async function startDownload(
  formatValue: unknown,
  titleValue: unknown,
  videoIdValue?: unknown
): Promise<{ downloadId: number; filename: string }> {
  await requirePairing();
  if (!formatValue || typeof formatValue !== "object") throw new Error("Choose a download quality first.");
  const format = formatValue as Partial<MediaFormat>;
  let url = String(format.url ?? "");
  if (!isAllowedMediaUrl(url)) throw new Error("This media URL is not supported.");
  if (format.kind !== "video" && format.kind !== "audio") throw new Error("Choose video or audio.");
  const title = typeof titleValue === "string" ? titleValue : "YouTube video";
  const quality = format.kind === "audio"
    ? format.label || format.qualityLabel || "audio"
    : `${format.label || format.qualityLabel || `${format.height || "video"}p`}${format.kind === "video" && !format.hasAudio ? " video-only" : ""}`;
  const filename = safeDownloadFilename(
    title,
    format.kind,
    quality,
    downloadExtension(format.kind, String(format.mimeType ?? ""))
  );

  let probe = await probeMediaUrl(url);
  const videoId = typeof videoIdValue === "string" && /^[A-Za-z0-9_-]{6,64}$/.test(videoIdValue) ? videoIdValue : "";
  if (probe === "expired" && videoId) {
    // Signed media links expire; read the video again and retry with a fresh one.
    const fresh = await freshFormat(videoId, format);
    if (fresh?.url) {
      url = fresh.url;
      probe = await probeMediaUrl(url);
    }
  }
  if (probe === "expired") {
    throw new Error("This media link expired. Reload the video, open it again, and retry the download.");
  }
  if (probe === "unreachable") {
    throw new Error("YouTube's media server did not answer. Check your connection and try again.");
  }

  const downloadId = await new Promise<number>((resolve, reject) => {
    chrome.downloads.download({
      url,
      filename,
      saveAs: false,
      conflictAction: "uniquify",
    }, (id) => {
      const error = chrome.runtime.lastError;
      if (error) reject(new Error(error.message ?? "The download could not be started."));
      else resolve(id);
    });
  });
  watchDownload(downloadId, filename);
  return { downloadId, filename };
}

function showDownloadError(error: unknown): void {
  const message = error instanceof Error ? error.message : "The download could not be started.";
  chrome.action.setBadgeBackgroundColor({ color: "#c9ff4a" });
  chrome.action.setBadgeText({ text: "!" });
  chrome.action.setTitle({ title: `PerfectIQ download: ${message}` });
  if (badgeTimer !== undefined) clearTimeout(badgeTimer);
  badgeTimer = setTimeout(() => {
    chrome.action.setBadgeText({ text: "" });
    chrome.action.setTitle({ title: "PerfectIQ" });
  }, 8_000);
}

async function downloadFromContext(
  info: chrome.contextMenus.OnClickData,
  tab?: chrome.tabs.Tab
): Promise<void> {
  const id = String(info.menuItemId);
  const match = id.match(/^piq-(video|audio)-(best|\d+)$/);
  if (!match) return;
  const kind = match[1] as "video" | "audio";
  const quality = match[2]!;
  const videoId = videoIdFromUrl(info.linkUrl) || videoIdFromUrl(info.pageUrl);
  if (!videoId) throw new Error("Right-click a YouTube video or its link to download it.");
  const media = await extractMedia(videoId, tab?.id);
  const format = chooseMediaFormat(media, kind, quality);
  await startDownload(format, media.title);
}

function transcriptCacheKey(videoId: string, language: string): string {
  return `piq:transcript:${videoId}:${language}`;
}

async function transcriptBundle(message: any): Promise<TranscriptBundle> {
  const videoId = String(message.videoId ?? "").trim();
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(videoId)) throw new Error("Missing video ID.");
  const tracks: CaptionTrack[] = (Array.isArray(message.tracks) ? message.tracks : [])
    .filter((track: unknown) => track && typeof track === "object")
    .map((track: any) => ({
      baseUrl: String(track.baseUrl ?? ""),
      languageCode: String(track.languageCode ?? ""),
      languageName: String(track.languageName ?? ""),
      ...(track.kind === "asr" || track.kind === "forced" ? { kind: track.kind } : {}),
      isTranslatable: track.isTranslatable === true,
    }));
  if (!tracks.length) throw new Error("This video has no public caption tracks.");
  const language = String(message.language ?? "").trim().toLowerCase();
  const track = tracks.find((candidate) => candidate.languageCode.toLowerCase() === language) ?? tracks[0]!;
  const url = captionJsonUrl(track);
  if (!url) throw new Error("The caption track URL is not supported.");
  const title = String(message.title ?? "YouTube video");
  const key = transcriptCacheKey(videoId, track.languageCode);
  const cached = await storeGet<{ at: number; bundle: TranscriptBundle }>(key);
  if (cached && Date.now() - cached.at < TRANSCRIPT_CACHE_TTL) return cached.bundle;

  const response = await fetch(url, {
    credentials: "omit",
    cache: "no-store",
    signal: AbortSignal.timeout(25_000),
  });
  if (!response.ok) throw new Error(`YouTube returned ${response.status} while loading captions.`);
  const length = Number(response.headers.get("content-length") ?? 0);
  if (length > CAPTION_RESPONSE_LIMIT) throw new Error("The caption response is too large.");
  const text = await response.text();
  if (text.length > CAPTION_RESPONSE_LIMIT) throw new Error("The caption response is too large.");
  let segments: TranscriptSegment[];
  try {
    segments = parseTranscriptJson3(JSON.parse(text));
  } catch {
    segments = [];
  }
  if (!segments.length) segments = parseTranscriptXml(text);
  if (!segments.length) throw new Error("No usable captions were found for this language.");
  const bundle = buildTranscriptBundle(segments, title, track.languageCode);
  await storeSet(key, { at: Date.now(), bundle });
  return bundle;
}

function storeGet<T>(key: string): Promise<T | null> {
  return new Promise((resolve) => {
    chrome.storage.local.get([key], (items) => resolve((items[key] as T) ?? null));
  });
}

function storeSet(key: string, value: unknown): Promise<void> {
  return new Promise((resolve) => {
    chrome.storage.local.set({ [key]: value }, () => resolve());
  });
}

function storeRemove(key: string): Promise<void> {
  return new Promise((resolve) => {
    chrome.storage.local.remove(key, () => resolve());
  });
}

async function currentDeviceId(): Promise<string> {
  const saved = await storeGet<string>("piq:deviceId");
  if (saved && /^[A-Za-z0-9._:-]{8,128}$/.test(saved)) return saved;
  const deviceId = createDeviceId();
  await storeSet("piq:deviceId", deviceId);
  return deviceId;
}

async function requirePairing(): Promise<void> {
  if (!extensionAuthConfig) return;
  const account = await storeGet<unknown>("piq:account");
  const token = await storeGet<string>("piq:deviceToken");
  if (!isExtensionAccount(account) || !token) {
    throw new Error("Connect your PerfectIQ account in extension settings before using this feature.");
  }
}

async function pairAccount(code: unknown): Promise<ExtensionAccount> {
  if (!extensionAuthConfig) throw new Error("Account pairing is not configured in this PerfectIQ build yet.");
  if (typeof code !== "string") throw new Error("Enter the pairing code from the PerfectIQ website.");
  const result = await exchangePairingCode(extensionAuthConfig, code, await currentDeviceId());
  await storeSet("piq:account", result.account);
  await storeSet("piq:deviceToken", result.deviceToken);
  return result.account;
}

async function unpairAccount(): Promise<boolean> {
  await Promise.all([storeRemove("piq:account"), storeRemove("piq:deviceToken")]);
  return true;
}

async function keyFor(name: string): Promise<string> {
  const values = await new Promise<Record<string, unknown>>((resolve) => {
    chrome.storage.local.get([name], (items) => resolve(items));
  });
  return String(values[name] ?? "").trim();
}

let ytClient: YoutubeClient | null = null;
let ytKey = "";

function client(key: string): YoutubeClient {
  if (!ytClient || ytKey !== key) {
    ytClient = new YoutubeClient(() => ytKey);
    ytKey = key;
  }
  return ytClient;
}

async function status(): Promise<ApiStatus> {
  const key = await keyFor("youtubeApiKey");
  const gemini = await keyFor("geminiApiKey");
  return {
    mode: key ? "live" : "demo",
    hasKey: Boolean(key),
    message: key
      ? gemini
        ? "Live YouTube data · free AI tools ready."
        : "Live YouTube data. AI tools run free and unlimited; add a free Google AI key for Gemini-written suggestions."
      : "Demo mode — sample data. Add your YouTube API key in PerfectIQ settings for live data.",
    region: "US",
    extension: true,
  };
}

async function resolveChannel(query: string, key: string): Promise<Channel> {
  const q = query.trim() || DEFAULT_CHANNEL;
  return key ? client(key).fetchChannel(q) : demoChannel(q);
}

async function resolveVideos(channelId: string, key: string, limit = 50): Promise<Video[]> {
  return key ? client(key).fetchChannelVideos(channelId, limit) : demoChannelVideos(channelId);
}

function demoWatch(videoId: string): { video: Video; channel: Channel; videos: Video[] } {
  const channel = demoChannel("CreatorLabs");
  const videos = demoVideos(videoId, channel.id, channel.title, channel.subscribers, 20);
  return { video: { ...videos[0]!, id: videoId }, channel, videos };
}

async function channelPanel(query: string, key: string): Promise<ChannelPanelData> {
  const channel = await resolveChannel(query, key);
  const videos = await resolveVideos(channel.id, key, 20);

  let similar: Channel[] = [];
  if (key) {
    try {
      similar = await client(key).fetchSimilarChannels(channel, videos);
    } catch {
      similar = [];
    }
  } else {
    similar = demoSimilarChannels(channel.id);
  }

  const now = Date.now();
  const week = 7 * 864e5;
  const recent = videos.filter((v) => now - new Date(v.publishedAt).getTime() < 28 * 864e5);
  channel.estimatedMonthlyRevenue = Math.round(estMonthlyRevenue(videos, now));
  const uploads7d = videos.filter((v) => now - new Date(v.publishedAt).getTime() < week).length;
  const avgVideoLengthSeconds = videos.length
    ? Math.round(videos.reduce((sum, v) => sum + secondsFromLabel(v.duration), 0) / videos.length)
    : 0;
  const totalViews = videos.reduce((sum, video) => sum + video.views, 0);
  const interactions = videos.reduce((sum, video) => sum + video.likes + video.comments, 0);
  const medianViews = Math.round(median(videos.filter((video) => video.views > 0).map((video) => video.views)));

  let snapshots: { at: number; views: number; subs: number }[];
  if (channel.source === "demo") {
    snapshots = channel.growth.map((point) => ({
      at: new Date(`${point.date}T12:00:00`).getTime(),
      views: point.views,
      subs: point.subscribers,
    }));
  } else {
    const historyKey = CHANNEL_SNAPSHOT_KEY(channel.id);
    snapshots = (await storeGet<{ at: number; views: number; subs: number }[]>(historyKey)) ?? [];
    const last = snapshots[snapshots.length - 1];
    if (!last || now - last.at > 6 * 3_600_000) {
      snapshots.push({ at: now, views: channel.views, subs: channel.subscribers });
      await storeSet(historyKey, snapshots.slice(-SNAPSHOT_LIMIT));
    }
  }

  const history = snapshots.map((snapshot) => ({
    date: new Date(snapshot.at).toISOString(),
    subscribers: snapshot.subs,
    views: snapshot.views,
  }));
  channel.growth = history;
  channel.recentMedianViews = medianViews;
  channel.recentSampleSize = videos.filter((video) => video.views > 0).length;

  const weekAgo = now - week;
  const older = [...snapshots].reverse().find((snapshot) => snapshot.at <= weekAgo);
  const hasHistory =
    channel.source === "demo" ||
    Boolean(older && snapshots.length > 1 && Math.abs(older.at - weekAgo) <= 864e5);
  const latest = snapshots[snapshots.length - 1];
  const views7d = hasHistory && older && latest ? Math.max(0, latest.views - older.views) : null;
  const views7dDelta =
    hasHistory && older && latest && older.views
      ? ((latest.views - older.views) / older.views) * 100
      : null;
  const subsDelta =
    hasHistory && older && latest && older.subs
      ? ((latest.subs - older.subs) / older.subs) * 100
      : null;

  return {
    channel,
    videos,
    similar,
    metrics: {
      views7d,
      views7dDelta,
      subsDelta,
      avgVideoLengthSeconds,
      uploadsPerWeek: recent.length / 4,
      uploads7d,
      medianViews,
      engagementRate: totalViews ? (interactions / totalViews) * 100 : 0,
      hasHistory,
      history,
    },
  };
}

function buildChanges(history: Snapshot[]): ChangeEvent[] {
  const changes: ChangeEvent[] = [];
  for (let i = 1; i < history.length; i++) {
    const prev = history[i - 1]!;
    const next = history[i]!;
    if (prev.thumbnail && next.thumbnail && prev.thumbnail !== next.thumbnail) {
      changes.push({
        at: next.at,
        kind: "thumbnail",
        before: prev.thumbnail,
        after: next.thumbnail,
        viewsBefore: prev.views,
        viewsAfter: next.views,
      });
    }
    if (prev.title && next.title && prev.title !== next.title) {
      changes.push({
        at: next.at,
        kind: "title",
        before: prev.title,
        after: next.title,
        viewsBefore: prev.views,
        viewsAfter: next.views,
      });
    }
  }
  return changes.reverse();
}

async function recordVideoSnapshot(video: Video): Promise<Snapshot[]> {
  const key = VIDEO_SNAPSHOT_KEY(video.id);
  const history = (await storeGet<Snapshot[]>(key)) ?? [];
  const last = history[history.length - 1];
  const changed =
    !last ||
    last.thumbnail !== video.thumbnail ||
    last.title !== video.title ||
    Date.now() - last.at > 15 * 60_000;

  if (changed) {
    history.push({
      at: Date.now(),
      views: video.views,
      likes: video.likes,
      comments: video.comments,
      thumbnail: video.thumbnail,
      title: video.title,
    });
    await storeSet(key, history.slice(-SNAPSHOT_LIMIT));
    return history.slice(-SNAPSHOT_LIMIT);
  }
  return history;
}

async function videoPanel(videoId: string, key: string): Promise<VideoPanelData> {
  let video: Video;
  let channel: Channel | null = null;
  let channelVideos: Video[] = [];

  if (key) {
    const c = client(key);
    video = await c.fetchVideo(videoId);
    try {
      channel = await c.fetchChannel(video.channelId);
    } catch {
      channel = null;
    }
    try {
      channelVideos = await c.fetchChannelVideos(video.channelId, 20);
    } catch {
      channelVideos = [];
    }
  } else {
    const demo = demoWatch(videoId);
    video = demo.video;
    channel = demo.channel;
    channelVideos = demo.videos;
  }

  const history = await recordVideoSnapshot(video);
  return {
    video,
    channel,
    history,
    changes: buildChanges(history),
    baseline: buildVideoBaseline(video, channelVideos) ?? undefined,
    cohort: channelVideos,
  };
}

async function handle(message: any): Promise<unknown> {
  const key = await keyFor("youtubeApiKey");
  if (message.method !== "status") await requirePairing();

  switch (message.method) {
    case "status":
      return status();

    case "channel": {
      const query = String(message.q ?? "");
      return cachedRead(`channel:${key ? "live" : "demo"}:${query}`, () => resolveChannel(query, key));
    }

    case "videos": {
      const id = String(message.id ?? "");
      return cachedRead(`videos:${key ? "live" : "demo"}:${id}`, async () => ({
        videos: await resolveVideos(id, key),
      }));
    }

    case "keywords": {
      const q = String(message.q ?? "").trim();
      return cachedRead(`keywords:${key ? "live" : "demo"}:${q}`, async () => {
        if (!key) return demoKeywordReport(q);
        return client(key).fetchKeywordReport(q);
      });
    }

    case "trending": {
      const region = String(message.region ?? "US");
      const category = String(message.category ?? "0");
      return cachedRead(`trending:${key ? "live" : "demo"}:${region}:${category}`, async () => {
        if (!key) return { videos: demoTrending(region, category) };
        return { videos: await client(key).fetchTrending(region, category) };
      });
    }

    case "compare": {
      const queries = (Array.isArray(message.queries) ? message.queries : [])
        .map((q: unknown) => String(q).trim())
        .filter(Boolean)
        .slice(0, 4);
      if (!queries.length) throw new Error("Add at least one channel to compare.");
      return cachedRead(`compare:${key ? "live" : "demo"}:${queries.join("|")}`, async () => {
        if (!key) return { channels: queries.map((q: string) => demoChannel(q)) };
        const c = client(key);
        return { channels: await Promise.all(queries.map((q: string) => c.fetchChannel(q))) };
      });
    }

    case "channelPanel":
      return channelPanel(String(message.q ?? ""), key);

    case "videoPanel":
      return videoPanel(String(message.videoId ?? ""), key);

    case "watch": {
      const videoId = String(message.videoId ?? "");
      if (!videoId) throw new Error("Missing video ID.");
      if (!key) {
        const demo = demoWatch(videoId);
        return { video: demo.video, channel: demo.channel };
      }
      const c = client(key);
      const video = await c.fetchVideo(videoId);
      let channel: Channel | null = null;
      try {
        channel = await c.fetchChannel(video.channelId);
      } catch {
        channel = null;
      }
      return { video, channel };
    }

    case "transcript":
      return transcriptBundle(message);

    case "thumbnail": {
      const prompt = String(message.prompt ?? "").trim();
      if (!prompt) throw new Error("Write a thumbnail prompt first.");
      const seed = Number.isFinite(Number(message.seed)) ? Number(message.seed) : undefined;
      const result = await fetchFreeImage(prompt, { seed, width: 1280, height: 720 });
      return { image: result.dataUrl, model: "Free engine", engine: "free", seed: result.seed };
    }

    case "coach": {
      const gkey = await keyFor("geminiApiKey");
      let text: string;
      let source: "ai" | "local";
      if (!gkey) {
        text = localCoach(message);
        source = "local";
      } else {
        try {
          text = await generateText(coachPrompt(message), { key: gkey });
          source = "ai";
        } catch {
          text = localCoach(message);
          source = "local";
        }
      }
      const result = buildCoachActions({ ...message, coachText: text });
      return { ...result, text: result.summary };
    }

    case "suggest": {
      const input: SuggestInput = {
        kind: message.kind === "tags" || message.kind === "description" ? message.kind : "title",
        topic: String(message.topic ?? "").trim(),
        channel: message.channel ? String(message.channel) : undefined,
        current: message.current ? String(message.current) : undefined,
        count: Number(message.count) || undefined,
      };
      const local = localSuggestions(input);
      const gkey = await keyFor("geminiApiKey");
      if (!gkey) return local;
      try {
        const text = await generateText(suggestPrompt(input), { key: gkey, timeoutMs: 40_000 });
        const items = parseSuggestions(text, input.kind);
        return items.length ? { items, source: "ai" } : local;
      } catch {
        return local;
      }
    }

    case "watch:list": {
      const entries = await readWatchlist();
      return { entries, summary: summarizeWatchlist(entries) };
    }

    case "watch:add": {
      const query = String(message.q ?? "").trim();
      if (!query) throw new Error("Enter a channel handle, URL or ID to watch.");
      if (!key) throw new Error("Add your YouTube API key in settings to watch real channels.");
      const list = await readWatchlist();
      const exists = list.find((entry) => entry.id === query || entry.handle === query);
      if (exists) return { entries: list, added: false, summary: summarizeWatchlist(list) };
      const channel = await resolveChannel(query, key);
      const videos = await resolveVideos(channel.id, key, 15);
      if (list.some((entry) => entry.id === channel.id)) {
        return { entries: list, added: false, summary: summarizeWatchlist(list) };
      }
      if (list.length >= 500) throw new Error("The watchlist already holds 500 channels on this device.");
      const next = [...list, createWatchEntry(channel, videos)];
      await writeWatchlist(next);
      return { entries: next, added: true, summary: summarizeWatchlist(next) };
    }

    case "watch:remove": {
      const id = String(message.id ?? "").trim();
      const next = (await readWatchlist()).filter((entry) => entry.id !== id);
      await writeWatchlist(next);
      return { entries: next, summary: summarizeWatchlist(next) };
    }

    case "watch:check":
      return checkWatchlist(Boolean(message.force));

    case "watch:seen": {
      const next = (await readWatchlist()).map((entry) => ({ ...entry, newCount: 0 }));
      await writeWatchlist(next);
      return { entries: next, summary: summarizeWatchlist(next) };
    }

    case "open-options":
      chrome.runtime.openOptionsPage();
      return { opened: true };

    default:
      throw new Error(`Unknown method: ${message.method}`);
  }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "piq:pair") {
    pairAccount(message.code)
      .then((data) => sendResponse({ data }))
      .catch((error) => sendResponse({ error: error instanceof Error ? error.message : "The account could not be connected." }));
    return true;
  }

  if (message?.type === "piq:unpair") {
    unpairAccount()
      .then((data) => sendResponse({ data }))
      .catch((error) => sendResponse({ error: error instanceof Error ? error.message : "The account could not be disconnected." }));
    return true;
  }

  if (message?.type === "piq:download") {
    startDownload(message.format, message.title, message.videoId)
      .then((data) => sendResponse({ data }))
      .catch((error) =>
        sendResponse({ error: error instanceof Error ? error.message : "The download could not be started." })
      );
    return true;
  }

  if (message?.type === "piq:adblock") {
    if (typeof message.enabled !== "boolean") {
      sendResponse({ error: "The ad-block setting must be on or off." });
      return;
    }
    setAdBlockEnabled(message.enabled)
      .then((data) => sendResponse({ data }))
      .catch((error) =>
        sendResponse({ error: error instanceof Error ? error.message : "The ad blocker could not be updated." })
      );
    return true;
  }

  if (message?.type === "piq:open-panel") {
    const route = typeof message.route === "string" ? message.route.replace(/[^a-z]/gi, "") : "dashboard";
    chrome.tabs.create({ url: chrome.runtime.getURL(`panel.html#/${route || "dashboard"}`) });
    sendResponse({ data: true });
    return true;
  }

  if (message?.type === "piq:open-options") {
    chrome.runtime.openOptionsPage();
    sendResponse({ data: true });
    return true;
  }

  if (message?.type !== "piq:api") return;

  handle(message)
    .then((data) => sendResponse({ data }))
    .catch((error) =>
      sendResponse({ error: error instanceof Error ? error.message : "Request failed." })
    );

  return true;
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (!String(info.menuItemId).startsWith("piq-")) return;
  void downloadFromContext(info, tab).catch(showDownloadError);
});

chrome.runtime.onInstalled.addListener(() => {
  void ensureDownloadMenus().catch(showDownloadError);
  void syncAdBlockRules().catch(showDownloadError);
  ensureWatchAlarm();
  void checkWatchlist().catch(() => undefined);
});

chrome.runtime.onStartup.addListener(() => {
  void syncAdBlockRules().catch(() => undefined);
  ensureWatchAlarm();
  void checkWatchlist().catch(() => undefined);
});

// Local watchlist alerts: an hourly alarm, no server and no email service.
ensureWatchAlarm();
try {
  chrome.alarms?.onAlarm.addListener((alarm) => {
    if (alarm.name === WATCH_ALARM) void checkWatchlist().catch(() => undefined);
  });
} catch {
  // Alarms are unavailable outside the extension runtime.
}

try {
  chrome.notifications?.onClicked.addListener((id) => {
    const match = /^piq:watch:([^:]+):([^:]+)$/.exec(id);
    if (!match) return;
    const videoId = match[2]!;
    chrome.tabs.create({ url: `https://www.youtube.com/watch?v=${videoId}` });
    try {
      chrome.notifications.clear(id);
    } catch {
      // Clearing is cosmetic.
    }
  });
} catch {
  // Notifications are optional.
}

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === "local" && changes["piq:adBlockEnabled"]) {
    void syncAdBlockRules().catch(() => undefined);
  }
});

void syncAdBlockRules().catch(() => undefined);
