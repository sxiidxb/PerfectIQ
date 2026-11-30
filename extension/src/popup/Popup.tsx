import { useEffect, useMemo, useRef, useState } from "react";
import type { ApiStatus, Channel, Video } from "../../../shared/types";
import type { MediaFormat, PlayerMedia } from "../../../shared/media";
import { extensionAuthConfig, formatPairingCode } from "../../../shared/extensionAuth";
import { formatDiagnosticReport, type DiagnosticReport } from "../diagnostics";
import { send } from "../../../src/lib/extension";
import { Logo } from "../../../src/components/Logo";
import { compact, initials, hueFrom, money, pct, scoreTone, timeAgo } from "../../../src/lib/format";
import "./popup.css";

type PageContext =
  | { kind: "watch" | "shorts"; videoId: string }
  | { kind: "channel"; query: string }
  | null;

type LastTarget =
  | { kind: "video"; value: string; isShort: boolean }
  | { kind: "channel"; value: string }
  | null;

type PopupStatus = ApiStatus & Record<string, unknown>;
type ToolAction = "filters" | "transcript" | "download" | "adblock" | "shorts" | "coach";
type Notice = { tone: "error" | "success"; text: string } | null;
type IconName =
  | "search"
  | "settings"
  | "chevron"
  | "competitors"
  | "views"
  | "audit"
  | "keyword"
  | "ideas"
  | "chat"
  | "thumbnail"
  | "filters"
  | "transcript"
  | "download"
  | "shield"
  | "trophy"
  | "studio"
  | "refresh"
  | "play"
  | "user";

const ICON_PATHS: Record<IconName, string> = {
  search: "M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM20 20l-4.4-4.4",
  settings: "M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7ZM19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06-2.86 2.86-.06-.06A1.7 1.7 0 0 0 15 19.4a1.7 1.7 0 0 0-1 .6 1.7 1.7 0 0 0-.4 1.1V21H9.6v-.09A1.7 1.7 0 0 0 8.5 19.4a1.7 1.7 0 0 0-1.88.34l-.06.06-2.86-2.86.06-.06A1.7 1.7 0 0 0 4.1 15a1.7 1.7 0 0 0-.6-1 1.7 1.7 0 0 0-1.1-.4H2.3V9.6h.09A1.7 1.7 0 0 0 4.1 8.5a1.7 1.7 0 0 0-.34-1.88l-.06-.06L6.56 3.7l.06.06A1.7 1.7 0 0 0 8.5 4.1a1.7 1.7 0 0 0 1-.6 1.7 1.7 0 0 0 .4-1.1V2.3h4v.09A1.7 1.7 0 0 0 15 4.1a1.7 1.7 0 0 0 1.88-.34l.06-.06 2.86 2.86-.06.06A1.7 1.7 0 0 0 19.4 8.5c.15.38.35.72.6 1 .3.3.7.5 1.1.4h.09v4h-.09a1.7 1.7 0 0 0-1.7 1.1Z",
  chevron: "m9 5 7 7-7 7",
  competitors: "M4 20V10M10 20V4M16 20v-7M3 20h18",
  views: "M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6ZM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z",
  audit: "M9 4h6M10 2h4M9 20h6M10 22h4M8 7h8v10H8zM10.5 10.5l1.5 1.5 2.5-3",
  keyword: "M4 4h8l8 8-8 8-8-8V4ZM8 8h.01",
  ideas: "M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.5.4.8 1 .8 1.6V17h5.4v-1.5c0-.6.3-1.2.8-1.6A6 6 0 0 0 12 3Z",
  chat: "M4 4h16v12H9l-5 4V4ZM8 8h8M8 12h5",
  thumbnail: "M3 5h18v14H3V5ZM3 16l5-5 4 4 3-3 6 6M8 9h.01",
  filters: "M4 6h16M7 12h10M10 18h4",
  transcript: "M5 3h10l4 4v14H5V3ZM14 3v5h5M8 12h8M8 16h6",
  download: "M12 3v12M7 10l5 5 5-5M4 20h16",
  shield: "M12 3 4.5 6v6c0 4.2 3.2 7.3 7.5 8 4.3-.7 7.5-3.8 7.5-8V6L12 3ZM9 12l2 2 4-4",
  trophy: "M8 3h8v5a4 4 0 0 1-8 0V3ZM8 5H4v2a4 4 0 0 0 4 4M16 5h4v2a4 4 0 0 1-4 4M12 12v5M8 21h8M9 17h6v4H9z",
  studio: "M4 4h7v7H4V4ZM13 4h7v4h-7V4ZM13 11h7v9h-7v-9ZM4 14h7v6H4v-6Z",
  refresh: "M20 7v5h-5M4 17v-5h5M6.1 8a7 7 0 0 1 11.6-2L20 8M4 16l2.3 2A7 7 0 0 0 18 16",
  play: "m9 6 9 6-9 6V6Z",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 21a8 8 0 0 1 16 0",
};

function Icon({ name, size = 17 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={ICON_PATHS[name]} />
    </svg>
  );
}

function parseContext(url?: string): PageContext {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    if (!/(^|\.)youtube\.com$/i.test(parsed.hostname)) return null;

    if (parsed.pathname === "/watch") {
      const id = parsed.searchParams.get("v");
      return id ? { kind: "watch", videoId: id } : null;
    }

    // Shorts must be recognized before handle/channel routes.
    const short = parsed.pathname.match(/^\/shorts\/([^/]+)/);
    if (short?.[1]) return { kind: "shorts", videoId: short[1] };

    const live = parsed.pathname.match(/^\/(?:live|embed)\/([^/]+)/);
    if (live?.[1]) return { kind: "watch", videoId: live[1] };

    const channel = parsed.pathname.match(/^\/(?:channel\/(UC[\w-]{22})|@([^/]+)|c\/([^/]+)|user\/([^/]+))/);
    const query = channel?.[1] ?? channel?.[2] ?? channel?.[3] ?? channel?.[4];
    return query ? { kind: "channel", query: channel?.[1] ? query : `@${query}` } : null;
  } catch {
    return null;
  }
}

function isYouTubeUrl(url?: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return (
      (parsed.protocol === "https:" || parsed.protocol === "http:") &&
      /(^|\.)youtube\.com$/i.test(parsed.hostname)
    );
  } catch {
    return false;
  }
}

function activeTab(): Promise<{ id?: number; url?: string }> {
  return new Promise((resolve) => {
    try {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        const error = chrome.runtime.lastError;
        resolve(error ? {} : { id: tabs?.[0]?.id, url: tabs?.[0]?.url });
      });
    } catch {
      resolve({});
    }
  });
}

function messageTab<T>(tabId: number, message: unknown): Promise<T> {
  return new Promise((resolve, reject) => {
    try {
      const tabs = chrome.tabs as typeof chrome.tabs & {
        sendMessage(
          tabId: number,
          message: unknown,
          callback: (response: unknown) => void
        ): void;
      };
      tabs.sendMessage(tabId, message, (response: unknown) => {
        const error = chrome.runtime.lastError;
        if (error) {
          reject(new Error(error.message ?? "Could not message this tab."));
          return;
        }
        if (response && typeof response === "object" && "error" in response) {
          const text = (response as { error?: unknown }).error;
          reject(new Error(typeof text === "string" ? text : "This YouTube tab could not complete the action."));
          return;
        }
        const data =
          response && typeof response === "object" && "data" in response
            ? (response as { data: T }).data
            : response;
        resolve(data as T);
      });
    } catch (error) {
      reject(error instanceof Error ? error : new Error("Could not message this tab."));
    }
  });
}

function storageGet<T>(key: string): Promise<T | undefined> {
  return new Promise((resolve) => {
    try {
      chrome.storage.local.get([key], (items) => {
        const error = chrome.runtime.lastError;
        resolve(error ? undefined : (items[key] as T | undefined));
      });
    } catch {
      resolve(undefined);
    }
  });
}

function storageSet(key: string, value: unknown): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      chrome.storage.local.set({ [key]: value }, () => resolve(!chrome.runtime.lastError));
    } catch {
      resolve(false);
    }
  });
}

function accountLabel(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  let candidate: unknown = value;
  if (typeof candidate === "string") {
    const text = candidate.trim();
    if (!text) return null;
    try {
      candidate = JSON.parse(text) as unknown;
    } catch {
      return text.includes("@") ? text : "Paired account";
    }
  }
  if (candidate && typeof candidate === "object") {
    const record = candidate as Record<string, unknown>;
    const user = record.user && typeof record.user === "object" ? record.user as Record<string, unknown> : null;
    const email = record.email ?? user?.email;
    if (typeof email === "string" && email.trim()) return email.trim();
    return "Paired account";
  }
  return "Paired account";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function numberValue(value: unknown): number {
  const number = typeof value === "string" ? Number(value) : value;
  return typeof number === "number" && Number.isFinite(number) ? number : 0;
}

function normalizeFormat(value: unknown): MediaFormat | null {
  if (!isRecord(value)) return null;
  const itag = String(value.itag ?? "").trim();
  const mimeType = String(value.mimeType ?? "");
  if (!itag || !mimeType) return null;
  const kind = value.kind === "audio" || mimeType.toLowerCase().startsWith("audio/") ? "audio" : "video";
  return {
    itag,
    kind,
    mimeType,
    label: String(value.label ?? value.qualityLabel ?? ""),
    qualityLabel: String(value.qualityLabel ?? ""),
    bitrate: numberValue(value.bitrate),
    width: numberValue(value.width),
    height: numberValue(value.height),
    hasAudio: Boolean(value.hasAudio ?? (kind === "audio" || mimeType.toLowerCase().startsWith("audio/"))),
    hasVideo: Boolean(value.hasVideo ?? (kind === "video" || mimeType.toLowerCase().startsWith("video/"))),
    url: String(value.url ?? ""),
    ...(value.contentLength === undefined ? {} : { contentLength: numberValue(value.contentLength) }),
  };
}

function normalizeMedia(value: unknown): PlayerMedia | null {
  if (!isRecord(value)) return null;
  const candidate = isRecord(value.media) ? value.media : isRecord(value.playerMedia) ? value.playerMedia : value;
  if (!Array.isArray(candidate.formats)) return null;
  const byItag = new Map<string, MediaFormat>();
  for (const entry of candidate.formats) {
    const format = normalizeFormat(entry);
    if (format) byItag.set(format.itag, format);
  }
  const formats = [...byItag.values()];
  if (!formats.length) return null;
  return {
    videoId: String(candidate.videoId ?? ""),
    title: String(candidate.title ?? ""),
    author: String(candidate.author ?? ""),
    durationSeconds: numberValue(candidate.durationSeconds),
    formats,
  };
}

function preferredFormat(formats: MediaFormat[]): string {
  const combined = formats
    .filter((format) => format.kind === "video" && format.hasAudio && format.hasVideo)
    .sort((a, b) => b.height - a.height || b.bitrate - a.bitrate)[0];
  return combined?.itag ?? formats.find((format) => format.kind === "video")?.itag ?? formats[0]?.itag ?? "";
}

function formatName(format: MediaFormat): string {
  if (format.kind === "audio") {
    return format.bitrate > 0 ? `${Math.round(format.bitrate / 1000)} kbps` : format.label || "Audio";
  }
  return format.qualityLabel || format.label || (format.height > 0 ? `${format.height}p` : "Video");
}

function formatNote(format: MediaFormat): string {
  if (format.kind === "audio" || !format.hasVideo) return "Audio only";
  return format.hasAudio ? "Audio + video" : "Video only · no audio";
}

function friendlyError(error: unknown, fallback: string): string {
  const raw = error instanceof Error ? error.message : fallback;
  if (/receiving end does not exist|could not establish connection|message port closed/i.test(raw)) {
    return "This YouTube tab needs a refresh before PerfectIQ can connect.";
  }
  return raw || fallback;
}

function MenuButton({
  icon,
  label,
  detail,
  onClick,
  disabled = false,
}: {
  icon: IconName;
  label: string;
  detail: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button type="button" className="piq-menu-row" onClick={onClick} disabled={disabled}>
      <span className="piq-menu-icon" aria-hidden="true"><Icon name={icon} /></span>
      <span className="piq-menu-copy">
        <strong>{label}</strong>
        <small>{detail}</small>
      </span>
      <span className="piq-row-chevron" aria-hidden="true"><Icon name="chevron" size={14} /></span>
    </button>
  );
}

export default function Popup() {
  const [status, setStatus] = useState<PopupStatus | null>(null);
  const [channel, setChannel] = useState<Channel | null>(null);
  const [currentVideo, setCurrentVideo] = useState<Video | null>(null);
  const [videos, setVideos] = useState<Video[]>([]);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [sourceLabel, setSourceLabel] = useState("");
  const [lastTarget, setLastTarget] = useState<LastTarget>(null);
  const [account, setAccount] = useState<string | null>(null);
  const [accountError, setAccountError] = useState("");
  const [pairCode, setPairCode] = useState("");
  const [pairBusy, setPairBusy] = useState(false);
  const [adBlockEnabled, setAdBlockEnabled] = useState(true);
  const [toolAction, setToolAction] = useState<ToolAction | null>(null);
  const [diagBusy, setDiagBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const [routeBusy, setRouteBusy] = useState<string | null>(null);
  const [media, setMedia] = useState<PlayerMedia | null>(null);
  const [selectedFormat, setSelectedFormat] = useState("");
  const requestId = useRef(0);

  const videoFormats = useMemo(() => media?.formats.filter((format) => format.kind === "video") ?? [], [media]);
  const audioFormats = useMemo(() => media?.formats.filter((format) => format.kind === "audio") ?? [], [media]);

  async function loadChannel(q: string, label: string) {
    const id = ++requestId.current;
    setBusy(true);
    setError(null);
    setCurrentVideo(null);
    try {
      const nextChannel = await send<Channel>({ type: "piq:api", method: "channel", q });
      if (id !== requestId.current) return;
      setChannel(nextChannel);
      setSourceLabel(label);
      setLastTarget({ kind: "channel", value: q });
      void storageSet("lastChannel", q);
      const result = await send<{ videos: Video[] }>({ type: "piq:api", method: "videos", id: nextChannel.id });
      if (id === requestId.current) setVideos((result.videos ?? []).slice(0, 3));
    } catch (loadError) {
      if (id !== requestId.current) return;
      setError(friendlyError(loadError, "Could not load that channel."));
      setChannel(null);
      setVideos([]);
    } finally {
      if (id === requestId.current) setBusy(false);
    }
  }

  async function loadVideo(videoId: string, isShort: boolean) {
    const id = ++requestId.current;
    setBusy(true);
    setError(null);
    try {
      const result = await send<{ video: Video | null; channel: Channel | null }>({
        type: "piq:api",
        method: "watch",
        videoId,
      });
      if (id !== requestId.current) return;
      const video = result.video ? { ...result.video, isShort: isShort || result.video.isShort } : null;
      setCurrentVideo(video);
      setChannel(result.channel);
      setSourceLabel(isShort ? "This Short" : "This video");
      setLastTarget({ kind: "video", value: videoId, isShort });
      if (result.channel) {
        void storageSet("lastChannel", result.channel.handle || result.channel.title);
        let recent: Video[] = [];
        try {
          const list = await send<{ videos: Video[] }>({
            type: "piq:api",
            method: "videos",
            id: result.channel.id,
          });
          recent = list.videos ?? [];
        } catch {
          recent = [];
        }
        if (id !== requestId.current) return;
        setVideos((video ? [video, ...recent.filter((item) => item.id !== video.id)] : recent).slice(0, 3));
      } else {
        setVideos(video ? [video] : []);
      }
    } catch (loadError) {
      if (id !== requestId.current) return;
      setError(friendlyError(loadError, "Could not read this video."));
      setCurrentVideo(null);
      setChannel(null);
      setVideos([]);
    } finally {
      if (id === requestId.current) setBusy(false);
    }
  }

  useEffect(() => {
    void (async () => {
      const statusRequest = send<PopupStatus>({ type: "piq:api", method: "status" }).catch(() => null);
      const tab = await activeTab();
      const nextStatus = await statusRequest;
      setStatus(nextStatus);
      const context = parseContext(tab.url);
      if (context?.kind === "watch" || context?.kind === "shorts") {
        await loadVideo(context.videoId, context.kind === "shorts");
      } else if (context?.kind === "channel") {
        await loadChannel(context.query, "This channel");
      } else {
        const saved = await storageGet<string>("lastChannel");
        await loadChannel(saved || "@YouTubeCreators", saved ? "Last analyzed" : "Sample channel");
      }
    })();
  }, []);

  useEffect(() => {
    void (async () => {
      setAccount(accountLabel(await storageGet("piq:account")));
      const saved = await storageGet<boolean>("piq:adBlockEnabled");
      setAdBlockEnabled(typeof saved === "boolean" ? saved : true);
    })();
  }, []);

  function refresh() {
    if (!lastTarget) return;
    if (lastTarget.kind === "video") void loadVideo(lastTarget.value, lastTarget.isShort);
    else void loadChannel(lastTarget.value, sourceLabel || "Last analyzed");
  }

  async function openPanel(route: string) {
    if (routeBusy) return;
    setRouteBusy(route);
    setNotice(null);
    try {
      await send<boolean>({ type: "piq:open-panel", route });
    } catch (openError) {
      setNotice({ tone: "error", text: friendlyError(openError, "The Studio could not be opened.") });
    } finally {
      setRouteBusy(null);
    }
  }

  async function openPageTool(type: "piq:open-shorts" | "piq:open-coach", label: string) {
    if (toolAction) return;
    setToolAction(type === "piq:open-shorts" ? "shorts" : "coach");
    setNotice(null);
    try {
      const tab = await activeTab();
      const context = parseContext(tab.url);
      if (tab.id === undefined || !context || (type === "piq:open-shorts" ? context.kind !== "shorts" : context.kind !== "watch")) {
        setNotice({
          tone: "error",
          text: type === "piq:open-shorts"
            ? "Open a YouTube Short to use the Shorts scorecard."
            : "Open a YouTube video to use AI Coach.",
        });
        return;
      }
      await messageTab(tab.id, { type });
      setNotice({ tone: "success", text: `${label} opened on this YouTube tab.` });
    } catch (toolError) {
      setNotice({ tone: "error", text: friendlyError(toolError, `${label} could not be opened.`) });
    } finally {
      setToolAction(null);
    }
  }

  function openSettings() {
    try {
      chrome.runtime.openOptionsPage();
    } catch {
      void send<boolean>({ type: "piq:open-options" }).catch((openError: unknown) => {
        setNotice({ tone: "error", text: friendlyError(openError, "Settings could not be opened.") });
      });
    }
  }

  async function diagnose() {
    if (diagBusy) return;
    setDiagBusy(true);
    setNotice(null);
    try {
      const tab = await activeTab();
      if (tab.id === undefined || !isYouTubeUrl(tab.url)) {
        setNotice({ tone: "error", text: "Open a YouTube or Studio tab, then run diagnostics." });
        return;
      }
      const report = await messageTab<DiagnosticReport>(tab.id, { type: "piq:diagnostics" });
      const passed = report.checks.filter((entry) => entry.ok).length;
      const summary = `${passed}/${report.checks.length} checks passed on ${report.surface}.`;
      try {
        await navigator.clipboard.writeText(formatDiagnosticReport(report));
        setNotice({ tone: "success", text: `${summary} Report copied to the clipboard.` });
      } catch {
        setNotice({ tone: "success", text: summary });
      }
    } catch (diagnosticError) {
      setNotice({ tone: "error", text: friendlyError(diagnosticError, "Diagnostics could not run on this tab.") });
    } finally {
      setDiagBusy(false);
    }
  }

  async function connectAccount() {
    if (pairBusy) return;
    setPairBusy(true);
    setAccountError("");
    try {
      const result = await send<unknown>({ type: "piq:pair", code: pairCode });
      const label = accountLabel(result);
      if (!label) throw new Error("The pairing service returned an invalid account.");
      setAccount(label);
      setPairCode("");
    } catch (pairError) {
      setAccountError(friendlyError(pairError, "The account could not be connected."));
    } finally {
      setPairBusy(false);
    }
  }

  async function disconnect() {
    setAccountError("");
    try {
      await send<boolean>({ type: "piq:unpair" });
      setAccount(null);
    } catch {
      setAccountError("The account could not be disconnected. Try again.");
    }
  }

  async function requireYouTubeTab(action: ToolAction): Promise<number | null> {
    const tab = await activeTab();
    if (tab.id === undefined || !isYouTubeUrl(tab.url)) {
      const labels: Record<ToolAction, string> = {
        filters: "Video filters",
        transcript: "Transcript & summary",
        download: "Media download",
        adblock: "The ad blocker",
        shorts: "The Shorts scorecard",
        coach: "AI Coach",
      };
      setNotice({
        tone: "error",
        text: `${labels[action]} ${action === "adblock" ? "is" : "are"} available only on YouTube. Open a YouTube tab and try again.`,
      });
      return null;
    }
    return tab.id;
  }

  async function openFilters() {
    if (toolAction) return;
    setToolAction("filters");
    setNotice(null);
    try {
      const tabId = await requireYouTubeTab("filters");
      if (tabId === null) return;
      await messageTab(tabId, { type: "piq:open-filters" });
      setNotice({ tone: "success", text: "Video filters opened on this YouTube tab." });
    } catch (toolError) {
      setNotice({ tone: "error", text: friendlyError(toolError, "Video filters could not be opened.") });
    } finally {
      setToolAction(null);
    }
  }

  async function openTranscript() {
    if (toolAction) return;
    setToolAction("transcript");
    setNotice(null);
    try {
      const tabId = await requireYouTubeTab("transcript");
      if (tabId === null) return;
      await messageTab(tabId, { type: "piq:open-transcript" });
      setNotice({ tone: "success", text: "Transcript & summary opened on this YouTube tab." });
    } catch (toolError) {
      setNotice({ tone: "error", text: friendlyError(toolError, "The transcript could not be opened.") });
    } finally {
      setToolAction(null);
    }
  }

  async function loadMedia() {
    if (toolAction) return;
    setToolAction("download");
    setNotice(null);
    try {
      const tabId = await requireYouTubeTab("download");
      if (tabId === null) {
        setMedia(null);
        setSelectedFormat("");
        return;
      }
      const extracted = await messageTab<unknown>(tabId, { type: "piq:extract-media" });
      const nextMedia = normalizeMedia(extracted);
      if (!nextMedia) {
        setMedia(null);
        setSelectedFormat("");
        setNotice({ tone: "error", text: "No downloadable media was found. Start playback, then try again." });
        return;
      }
      const format = nextMedia.formats.some((item) => item.itag === selectedFormat)
        ? selectedFormat
        : preferredFormat(nextMedia.formats);
      setMedia(nextMedia);
      setSelectedFormat(format);
      setNotice({ tone: "success", text: "Choose a video or audio quality, then start the download." });
    } catch (toolError) {
      setNotice({ tone: "error", text: friendlyError(toolError, "The media qualities could not be loaded.") });
    } finally {
      setToolAction(null);
    }
  }

  async function downloadSelected() {
    if (toolAction) return;
    const selected = media?.formats.find((format) => format.itag === selectedFormat);
    if (!media || !selected) {
      setNotice({ tone: "error", text: "Choose a download quality first." });
      return;
    }
    setToolAction("download");
    setNotice(null);
    try {
      await send<unknown>({ type: "piq:download", format: selected, title: media.title, videoId: media.videoId });
      setNotice({
        tone: "success",
        text: `Download started: ${formatName(selected)} · ${formatNote(selected)}.`,
      });
    } catch (toolError) {
      setNotice({ tone: "error", text: friendlyError(toolError, "The media could not be downloaded.") });
    } finally {
      setToolAction(null);
    }
  }

  async function toggleAdBlock() {
    if (toolAction) return;
    const enabled = !adBlockEnabled;
    setToolAction("adblock");
    setNotice(null);
    const saved = await storageSet("piq:adBlockEnabled", enabled);
    if (!saved) {
      setNotice({ tone: "error", text: "The ad blocker setting could not be saved." });
      setToolAction(null);
      return;
    }
    setAdBlockEnabled(enabled);
    try {
      await send<unknown>({ type: "piq:adblock", enabled });
      setNotice({ tone: "success", text: `YouTube ad blocker ${enabled ? "enabled" : "disabled"}.` });
    } catch (toolError) {
      setNotice({
        tone: "error",
        text: `Setting saved. ${friendlyError(toolError, "Open a fresh YouTube tab to apply it.")}`,
      });
    } finally {
      setToolAction(null);
    }
  }

  const hue = channel ? hueFrom(channel.title) : 155;
  const modeLabel = status?.mode === "live" ? "Live API" : status ? "Demo data" : "API offline";

  return (
    <main className="piq-popup">
      <header className="piq-header">
        <div className="piq-brand-row">
          <Logo />
          <div className="piq-header-actions">
            <span className="piq-free-badge">Free · unlimited</span>
            <button type="button" className="piq-icon-button" onClick={openSettings} aria-label="Open settings" title="Settings">
              <Icon name="settings" size={18} />
            </button>
          </div>
        </div>
        <div className="piq-account-row">
          <span className="piq-account-avatar" aria-hidden="true">
            {account ? initials(account) : <Icon name="user" size={16} />}
          </span>
          <span className="piq-account-copy">
            <strong title={account ?? "Local workspace"}>{account ?? "Local workspace"}</strong>
            <small>{account ? "Device connected" : extensionAuthConfig ? "Optional account" : "Saved on this device"}</small>
          </span>
          {account && (
            <button type="button" className="piq-disconnect" onClick={() => void disconnect()}>Disconnect</button>
          )}
        </div>
        {!account && extensionAuthConfig && (
          <form
            className="piq-pair-form"
            onSubmit={(event) => {
              event.preventDefault();
              void connectAccount();
            }}
          >
            <label htmlFor="piq-pair-code">Pairing code</label>
            <div>
              <input
                id="piq-pair-code"
                value={pairCode}
                onChange={(event) => setPairCode(formatPairingCode(event.target.value).slice(0, 11))}
                placeholder="ABCDE FGHJK"
                autoComplete="one-time-code"
                spellCheck={false}
                maxLength={11}
              />
              <button type="submit" disabled={pairBusy || pairCode.replace(/\s/g, "").length !== 10}>
                {pairBusy ? "Connecting…" : "Connect"}
              </button>
            </div>
          </form>
        )}
        {accountError && <p className="piq-account-error" role="alert">{accountError}</p>}
      </header>

      <form
        className="piq-search"
        onSubmit={(event) => {
          event.preventDefault();
          if (query.trim()) void loadChannel(query.trim(), "Searched");
        }}
      >
        <Icon name="search" size={16} />
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="@handle, channel URL or ID"
          aria-label="Analyze a YouTube channel"
          autoComplete="off"
          spellCheck={false}
        />
        <button type="submit" disabled={busy || !query.trim()}>Go</button>
      </form>

      {error && <p className="piq-notice piq-notice-error" role="alert">{error}</p>}

      <section className="piq-context" aria-label="YouTube context">
        {busy && !channel && !currentVideo ? (
          <div className="piq-context-loading" role="status"><span className="piq-spinner" aria-hidden="true" /> Reading YouTube…</div>
        ) : currentVideo || channel ? (
          <>
            <div className="piq-context-heading">
              <span>{sourceLabel || "Public stats"}</span>
              <div className="piq-context-tools">
                <span className={`piq-mode ${status?.mode === "live" ? "is-live" : ""}`}>{modeLabel}</span>
                <button type="button" onClick={refresh} disabled={busy} aria-label="Refresh public stats" title="Refresh">
                  <Icon name="refresh" size={14} />
                </button>
              </div>
            </div>

            {currentVideo && (
              <article className={`piq-video-card ${lastTarget?.kind === "video" && lastTarget.isShort ? "is-short" : ""}`}>
                <div className="piq-video-main">
                  <div className="piq-video-thumb" style={{ background: `linear-gradient(135deg, hsl(${hueFrom(currentVideo.id)} 45% 25%), hsl(${(hueFrom(currentVideo.id) + 55) % 360} 48% 12%))` }}>
                    {currentVideo.thumbnail ? <img src={currentVideo.thumbnail} alt="" /> : <Icon name="play" size={20} />}
                  </div>
                  <div className="piq-video-copy">
                    <span className="piq-eyebrow">{currentVideo.isShort ? "Short" : "Video"}</span>
                    <h2>{currentVideo.title}</h2>
                    <p>{currentVideo.channelTitle || channel?.title}</p>
                  </div>
                  <div className={`piq-score tone-${scoreTone(currentVideo.score)}`} aria-label={`PerfectIQ score ${currentVideo.score} out of 100`}>
                    <strong>{currentVideo.score}</strong><span>score</span>
                  </div>
                </div>
                <div className="piq-video-stats">
                  <div><strong>{compact(currentVideo.views)}</strong><span>views</span></div>
                  <div><strong>{compact(currentVideo.viewsPerHour)}</strong><span>views / hour</span></div>
                  <div><strong>{pct(currentVideo.engagementRate, 1)}</strong><span>engagement</span></div>
                </div>
                {currentVideo.isShort && (
                  <button type="button" className="piq-shorts-button" onClick={() => void openPageTool("piq:open-shorts", "Shorts scorecard")} disabled={Boolean(toolAction)}>
                    <Icon name="play" size={15} /> Open Shorts scorecard
                  </button>
                )}
              </article>
            )}

            {channel && (
              <>
                <article className="piq-channel-card">
                  <div className="piq-channel-main">
                    <span className="piq-channel-avatar" style={{ background: `linear-gradient(140deg, hsl(${hue} 55% 38%), hsl(${(hue + 55) % 360} 55% 22%))` }}>
                      {channel.thumbnail ? <img src={channel.thumbnail} alt="" /> : initials(channel.title)}
                    </span>
                    <span className="piq-channel-copy">
                      <strong title={channel.title}>{channel.title}</strong>
                      <small>{channel.handle || "YouTube channel"}</small>
                    </span>
                    <span className={`piq-score tone-${scoreTone(channel.score)}`} aria-label={`Channel score ${channel.score} out of 100`}>
                      <strong>{channel.score}</strong><span>score</span>
                    </span>
                  </div>
                  <div className="piq-channel-stats">
                    <div><strong>{compact(channel.subscribers)}</strong><span>subscribers</span></div>
                    <div><strong>{compact(channel.views)}</strong><span>total views</span></div>
                    <div><strong>{pct(channel.engagementRate, 1)}</strong><span>engagement</span></div>
                    <div><strong>{money(channel.estimatedMonthlyRevenue)}</strong><span>est. / month</span></div>
                  </div>
                </article>

                <div className="piq-recent-heading"><h3>Recent videos</h3><span>{videos.length ? `${videos.length} shown` : "Public uploads"}</span></div>
                <ul className="piq-recent-list">
                  {videos.map((video) => (
                    <li key={video.id}>
                      <span className="piq-recent-thumb" style={{ background: `linear-gradient(135deg, hsl(${hueFrom(video.id)} 42% 24%), hsl(${(hueFrom(video.id) + 60) % 360} 45% 11%))` }}>
                        {video.thumbnail ? <img src={video.thumbnail} alt="" /> : <Icon name="play" size={14} />}
                      </span>
                      <span className="piq-recent-copy"><strong>{video.title}</strong><small>{compact(video.views)} views · {timeAgo(video.publishedAt)}</small></span>
                      <span className={`piq-video-score tone-${scoreTone(video.score)}`}>{video.score}</span>
                    </li>
                  ))}
                  {!videos.length && <li className="piq-recent-empty">No public videos found.</li>}
                </ul>
              </>
            )}
          </>
        ) : null}
      </section>

      <nav className="piq-menu" aria-label="PerfectIQ quick access">
        <section className="piq-menu-section" aria-labelledby="piq-research-title">
          <h2 id="piq-research-title">Research</h2>
          <div className="piq-menu-panel">
            <MenuButton icon="views" label="Watchlist" detail="Unlimited channels · local alerts" onClick={() => void openPanel("watchlist")} disabled={Boolean(routeBusy)} />
            <MenuButton icon="competitors" label="Competitors" detail="Compare channels side by side" onClick={() => void openPanel("competitors")} disabled={Boolean(routeBusy)} />
            <MenuButton icon="views" label="Most viewed" detail="Rank uploads by public views" onClick={() => void openPanel("videos")} disabled={Boolean(routeBusy)} />
            <MenuButton icon="audit" label="Channel audit" detail="Find public-data growth gaps" onClick={() => void openPanel("dashboard")} disabled={Boolean(routeBusy)} />
            <MenuButton icon="keyword" label="Keyword inspector" detail="Check demand and competition" onClick={() => void openPanel("keywords")} disabled={Boolean(routeBusy)} />
          </div>
        </section>

        <section className="piq-menu-section" aria-labelledby="piq-create-title">
          <h2 id="piq-create-title">Create</h2>
          <div className="piq-menu-panel">
            <MenuButton icon="ideas" label="Daily ideas" detail="Fresh topics for your next video" onClick={() => void openPanel("ideas")} disabled={Boolean(routeBusy)} />
            <MenuButton icon="chat" label="AI chat" detail="Open the current video's AI Coach" onClick={() => void openPageTool("piq:open-coach", "AI Coach")} disabled={Boolean(toolAction)} />
            <MenuButton icon="thumbnail" label="Thumbnail preview" detail="Build and preview thumbnail concepts" onClick={() => void openPanel("thumbnails")} disabled={Boolean(routeBusy)} />
          </div>
        </section>

        <section className="piq-menu-section" aria-labelledby="piq-tools-title">
          <h2 id="piq-tools-title">Tools</h2>
          <div className="piq-menu-panel">
            <MenuButton icon="audit" label="Diagnose" detail={diagBusy ? "Collecting checks…" : "Copy a report of what mounted"} onClick={() => void diagnose()} disabled={diagBusy} />
            <MenuButton icon="filters" label="Video filters" detail="Filter the current YouTube results" onClick={() => void openFilters()} disabled={Boolean(toolAction)} />
            <MenuButton icon="transcript" label="Transcript & summary" detail="Open the current video transcript" onClick={() => void openTranscript()} disabled={Boolean(toolAction)} />
            <MenuButton icon="download" label="Download video/audio" detail={toolAction === "download" ? "Checking media…" : "Choose from available media qualities"} onClick={() => void loadMedia()} disabled={Boolean(toolAction)} />
            <button
              type="button"
              className="piq-menu-row piq-switch-row"
              role="switch"
              aria-checked={adBlockEnabled}
              aria-label="YouTube ad blocker"
              onClick={() => void toggleAdBlock()}
              disabled={Boolean(toolAction)}
            >
              <span className="piq-menu-icon" aria-hidden="true"><Icon name="shield" /></span>
              <span className="piq-menu-copy"><strong>YouTube ad blocker</strong><small>{toolAction === "adblock" ? "Saving setting…" : adBlockEnabled ? "On · hide YouTube ads" : "Off · show YouTube ads"}</small></span>
              <span className={`piq-switch ${adBlockEnabled ? "is-on" : ""}`} aria-hidden="true"><span /></span>
            </button>
          </div>

          {media && (
            <div className="piq-quality-picker">
              <div className="piq-quality-heading"><strong>Download quality</strong><span>{media.title || "Current video"}</span></div>
              {videoFormats.length > 0 && (
                <fieldset>
                  <legend>Video</legend>
                  {videoFormats.map((format) => (
                    <label key={format.itag} className={selectedFormat === format.itag ? "is-selected" : ""}>
                      <input type="radio" name="piq-media-format" value={format.itag} checked={selectedFormat === format.itag} onChange={() => setSelectedFormat(format.itag)} />
                      <span><strong>{formatName(format)}</strong><small>{formatNote(format)}</small></span>
                    </label>
                  ))}
                </fieldset>
              )}
              {audioFormats.length > 0 && (
                <fieldset>
                  <legend>Audio</legend>
                  {audioFormats.map((format) => (
                    <label key={format.itag} className={selectedFormat === format.itag ? "is-selected" : ""}>
                      <input type="radio" name="piq-media-format" value={format.itag} checked={selectedFormat === format.itag} onChange={() => setSelectedFormat(format.itag)} />
                      <span><strong>{formatName(format)}</strong><small>{formatNote(format)}</small></span>
                    </label>
                  ))}
                </fieldset>
              )}
              <button type="button" className="piq-download-selected" onClick={() => void downloadSelected()} disabled={Boolean(toolAction) || !selectedFormat}>
                {toolAction === "download" ? "Starting download…" : "Download selected quality"}
              </button>
            </div>
          )}

          {notice && <p className={`piq-notice ${notice.tone === "error" ? "piq-notice-error" : "piq-notice-success"}`} role={notice.tone === "error" ? "alert" : "status"}>{notice.text}</p>}
        </section>
      </nav>

      <section className="piq-utility" aria-label="Workspace links">
        <button type="button" onClick={() => void openPanel("dna")} disabled={Boolean(routeBusy)}><Icon name="audit" size={16} /> Title DNA</button>
        <button type="button" onClick={openSettings}><Icon name="settings" size={16} /> Extension settings</button>
        <button type="button" className="piq-studio-button" onClick={() => void openPanel("dashboard")} disabled={Boolean(routeBusy)}><Icon name="studio" size={16} /> Open full studio</button>
      </section>

      <footer className="piq-footer">Insights are inline on YouTube and in Studio.</footer>
    </main>
  );
}
