/**
 * PerfectIQ overlay for YouTube.
 *
 * Channel pages get an inline "Quick channel stats" card (5 metric tiles +
 * similar channels) inserted under the channel header, like VidIQ.
 * Watch pages get a fixed right-hand panel with Views / Overview / AI Coach
 * tabs, a cumulative-views chart, a changes timeline and thumbnail shortcuts.
 *
 * Everything is rendered inside shadow roots so YouTube's CSS cannot leak in.
 */

import type { Channel, ChannelPanelData, ChangeEvent, KeywordReport, Video, VideoPanelData } from "../../shared/types";
import { buildCoachActions, type CoachActionResult } from "../../shared/coachActions";
import { parsePlayerResponseScript } from "../../shared/media";
import type { PlayerMedia } from "../../shared/media";
import { analyzeMetadata } from "../../shared/score";
import { buildViewSeries, inferKeyword, median } from "../../shared/insights";
import { estMonthlyRevenue, secondsFromLabel } from "../../shared/estimate";
import { demoSimilarChannels } from "../../shared/demo";
import type { ViewPoint, ViewRange } from "../../shared/insights";
import { openChannelStats } from "./channelStats";
import { syncFeedBadges } from "./feedBadges";
import { mountShortsScorecard, refreshShortsScorecard, removeShortsScorecard } from "./shorts";
import { mountVideoFilters, openVideoFilters } from "./videoFilters";
import { mountTranscriptTools, removeTranscriptTools } from "./transcriptTools";
import { buildDiagnosticReport, recordDiagnosticError } from "./diagnostics";
import { DOWNLOAD_PAGE, checkForUpdate } from "./updates";
import { isExtensionContextLost } from "../../shared/runtimeErrors";

const PANEL_HOST_ID = "perfectiq-watch-panel";
const CARD_HOST_ID = "perfectiq-channel-stats";

const VERSION = (() => {
  try {
    const manifest = (chrome.runtime as unknown as { getManifest?: () => { version?: string } }).getManifest?.();
    return manifest?.version ?? "";
  } catch {
    return "";
  }
})();
const BLUE = "#c9ff4a";
const GREEN = "#c9ff4a";
const MUTED = "#98a2ab";
const PURPLE = "#8fa0ad";

let panelHost: HTMLElement | null = null;
let panelShadow: ShadowRoot | null = null;
let cardHost: HTMLElement | null = null;
let cardShadow: ShadowRoot | null = null;

let lastKey = "";
let lastPageUrl = "";
let hidden = false;
let collapsed = false;
let channelCollapsed = false;
let channelClosed = false;
let panelTab: "views" | "overview" | "keywords" | "coach" = "views";
let range: ViewRange = "28d";
let channelTrend: "views" | "subscribers" = "views";
let showVphTip = false;
let showOutlierTip = false;
let changeFilter: "newest" | "all" = "newest";
let current: VideoPanelData | null = null;
let coachResult: CoachActionResult | null = null;
let coachBusy = false;
let coachError = "";
let keywordReport: KeywordReport | null = null;
let keywordKey = "";
let keywordBusy = false;
let keywordError = "";
let latestVersion = "";
let disconnected = false;

function compact(n: number): string {
  if (!Number.isFinite(n)) return "0";
  if (Math.abs(n) < 10_000) return new Intl.NumberFormat("en-US").format(Math.round(n));
  return new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(n);
}

function pct(n: number | null, digits = 2): string {
  if (n === null || !Number.isFinite(n)) return "—";
  const sign = n > 0 ? "+" : "";
  return `${sign}${n.toFixed(digits)}%`;
}

function money(n: number): string {
  if (!Number.isFinite(n)) return "$0";
  if (n >= 1000) return `$${compact(n)}`;
  return `$${n.toFixed(n < 10 ? 1 : 0)}`;
}

function durationMinutes(seconds: number): string {
  if (!seconds) return "—";
  const m = Math.round(seconds / 60);
  return `${m} minute${m === 1 ? "" : "s"}`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function context(): { kind: "watch" | "shorts"; videoId: string } | { kind: "channel"; query: string } | null {
  if (!/(^|\.)youtube\.com$/i.test(location.hostname)) return null;
  const url = new URL(location.href);

  if (url.pathname === "/watch") {
    const id = url.searchParams.get("v");
    return id ? { kind: "watch", videoId: id } : null;
  }

  const short = url.pathname.match(/^\/shorts\/([A-Za-z0-9_-]+)(?:\/|$)/);
  if (short?.[1]) return { kind: "shorts", videoId: short[1] };

  const video = url.pathname.match(/^\/(?:live|embed)\/([A-Za-z0-9_-]+)(?:\/|$)/);
  if (video?.[1]) return { kind: "watch", videoId: video[1] };

  if (url.pathname === "/results" || url.pathname === "/feed" || url.pathname === "/") return null;

  const channelMatch = url.pathname.match(/^\/channel\/(UC[\w-]{22})/);
  if (channelMatch?.[1]) return { kind: "channel", query: channelMatch[1] };

  const handleMatch = url.pathname.match(/^\/@([^/]+)/);
  if (handleMatch?.[1]) return { kind: "channel", query: `@${handleMatch[1]}` };

  const legacy = url.pathname.match(/^\/(c|user)\/([^/]+)/);
  if (legacy?.[2]) return { kind: "channel", query: legacy[2] };

  return null;
}

function send<T>(message: unknown): Promise<T> {
  return new Promise((resolve, reject) => {
    try {
      chrome.runtime.sendMessage(message, (response: any) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message ?? "Extension error"));
          return;
        }
        if (!response) {
          reject(new Error("No response"));
          return;
        }
        if (response.error) {
          reject(new Error(response.error));
          return;
        }
        resolve(response.data as T);
      });
    } catch (error) {
      reject(error instanceof Error ? error : new Error("Extension error"));
    }
  });
}

function openStudio(route: string) {
  if (!/^[a-z-]+$/.test(route)) return;
  window.open(`https://perfectiq.us.ci/#/${route}`, "_blank", "noopener,noreferrer");
}

/* ------------------------------------------------------------------ */
/* Shared styles                                                       */
/* ------------------------------------------------------------------ */

const SHARED_STYLE = `
* { box-sizing: border-box; }
.wrap {
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display",
    "Segoe UI Variable Display", "Segoe UI", Inter, system-ui, sans-serif;
  color: #f2f5f7; font-size: 12px; line-height: 1.45;
  -webkit-font-smoothing: antialiased; letter-spacing: -0.005em;
}
button { font-family: inherit; }
.piql { display: grid; place-items: center; border-radius: 8px;
  background: #c9ff4a; color: #0b0d0f;
  font-weight: 800; font-size: 11px; letter-spacing: -.04em; }
.up { color: ${GREEN}; }
.down { color: #ff8f99; }
.mut { color: ${MUTED}; }
.pill { display: inline-flex; align-items: center; gap: 4px; padding: 2px 7px;
  border-radius: 999px; font-size: 10.5px; font-weight: 650; }
.pill.g { background: rgba(74,222,128,.14); color: ${GREEN}; }
.pill.r { background: rgba(255,143,153,.14); color: #ff8f99; }
.pill.v { background: rgba(139,124,255,.16); color: #b3a8ff; }
.iconb { border: 0; background: transparent; color: ${MUTED}; cursor: pointer;
  border-radius: 6px; padding: 3px 6px; font-size: 12px; line-height: 1; }
.iconb:hover { background: rgba(255,255,255,.08); color: #e8edf6; }
.link { border: 0; background: transparent; color: ${BLUE}; cursor: pointer;
  font-size: 11.5px; padding: 0; }
.link:hover { text-decoration: underline; }
`;

/* ------------------------------------------------------------------ */
/* Channel page: inline "Quick channel stats" card                     */
/* ------------------------------------------------------------------ */

const CARD_STYLE = `${SHARED_STYLE}
:host { all: initial; display: block; }
.card {
  margin: 0 0 16px; border: 1px solid #2f5c8f; border-radius: 12px;
  background: #0d1421; overflow: hidden;
}
.card-head { display: flex; align-items: center; gap: 8px; padding: 10px 14px; }
.card-title { font-size: 13px; font-weight: 700; letter-spacing: -.01em; }
.card-head .grow { flex: 1; }
.card-body { padding: 0 14px 14px; display: flex; flex-direction: column; gap: 12px; }
.card.collapsed .card-body { display: none; }
.revenue-callout { display: flex; align-items: center; justify-content: center; gap: 12px;
  padding: 10px 14px; border-radius: 10px; background: rgba(201,255,74,.07);
  border: 1px solid rgba(201,255,74,.16); text-align: center; }
.revenue-callout span { display: block; color: ${MUTED}; font-size: 9.5px; }
.revenue-callout strong { display: block; margin-top: 2px; color: #dcff6b;
  font-size: 18px; font-weight: 700; letter-spacing: -.02em; }
.tiles, .overview-tiles { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 10px; }
.overview-tiles { grid-template-columns: repeat(3, minmax(0, 1fr)); }
@media (max-width: 1000px) { .tiles { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
@media (max-width: 720px) {
  .tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .overview-tiles { grid-template-columns: 1fr; }
}
.tile { padding: 12px; border-radius: 10px; background: #18212f;
  border: 1px solid rgba(255,255,255,.05); min-width: 0;
  display: flex; flex-direction: column; align-items: center; text-align: center; }
.tile-label { display: flex; align-items: center; justify-content: center; gap: 5px; width: 100%;
  font-size: 10.5px; color: ${MUTED}; margin-bottom: 4px; white-space: nowrap; overflow: hidden;
  text-overflow: ellipsis; }
.tile-value { font-size: 19px; font-weight: 700; letter-spacing: -.02em;
  font-variant-numeric: tabular-nums; }
.tile-sub { margin-top: 3px; font-size: 10.5px; color: ${MUTED}; display: flex;
  align-items: center; justify-content: center; gap: 5px; flex-wrap: wrap; }
.section-label { color: ${MUTED}; font-size: 9px; font-weight: 650;
  letter-spacing: .11em; text-transform: uppercase; text-align: center; }
.similar { display: flex; flex-direction: column; align-items: center; gap: 8px;
  width: 100%; max-width: 860px; margin-inline: auto; }
.similar-label { font-size: 11px; font-weight: 650; color: ${MUTED}; text-align: center; }
.history-panel { display: grid; grid-template-columns: 150px 1fr; gap: 12px; align-items: center;
  padding: 10px 12px; border-radius: 10px; background: #171c20; border: 1px solid rgba(255,255,255,.06); }
.history-copy { min-width: 0; }
.history-title { font-size: 11.5px; font-weight: 650; }
.history-sub { margin-top: 2px; color: ${MUTED}; font-size: 10px; line-height: 1.45; }
.history-toggle { display: inline-flex; gap: 3px; margin-top: 7px; padding: 2px; border-radius: 999px;
  background: rgba(255,255,255,.05); }
.history-toggle button { border: 0; border-radius: 999px; background: transparent; color: ${MUTED};
  padding: 3px 8px; font: inherit; font-size: 9.5px; font-weight: 650; cursor: pointer; }
.history-toggle button.active { background: ${BLUE}; color: #0b0d0f; }
.history-chart { width: 100%; height: 54px; display: block; }
.pulse { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.pulse-item { padding: 8px 10px; border-radius: 9px; background: #171c20; border: 1px solid rgba(255,255,255,.06); min-width: 0; }
.pulse-item span { display: block; color: ${MUTED}; font-size: 9.5px; }
.pulse-item b { display: block; margin-top: 2px; font-size: 11.5px; font-weight: 650; white-space: nowrap;
  overflow: hidden; text-overflow: ellipsis; }
.card-note { color: ${MUTED}; font-size: 9.5px; line-height: 1.5; }
@media (max-width: 720px) { .history-panel { grid-template-columns: 1fr; } .pulse { grid-template-columns: 1fr; } }
.similar-row { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
@media (max-width: 900px) { .similar-row { grid-template-columns: 1fr; } }
.scard { display: flex; align-items: center; gap: 9px; padding: 8px 10px;
  border-radius: 10px; background: #131c29; border: 1px solid rgba(255,255,255,.05); }
.scard img { width: 34px; height: 34px; border-radius: 50%; object-fit: cover; flex-shrink: 0; }
.scard .txt { min-width: 0; flex: 1; }
.scard .nm { font-size: 12px; font-weight: 600; white-space: nowrap; overflow: hidden;
  text-overflow: ellipsis; }
.scard .sb { font-size: 10.5px; color: ${MUTED}; }
.follow { border: 1px solid rgba(255,255,255,.16); background: rgba(255,255,255,.04);
  color: #e8edf6; border-radius: 7px; padding: 4px 9px; font-size: 11px;
  font-weight: 600; cursor: pointer; }
.follow:hover { border-color: ${BLUE}; color: #fff; }
.loading { padding: 14px; font-size: 12px; color: ${MUTED}; }
.err { color: #ff6961; }

/* Creator's Control Room */
.card {
  background: #12161a; border: 1px solid rgba(255,255,255,.08);
  border-radius: 14px; box-shadow: 0 18px 40px rgba(0,0,0,.45);
  margin: 0 0 14px; max-width: 1180px;
}
:host { display: flex; justify-content: center; width: 100%; min-width: 0; margin-top: 8px; }
.card-head { padding: 11px 14px; }
.card-title { font-weight: 600; letter-spacing: -.01em; }
.grow { flex: 1; }
.card { width: 100%; margin-inline: auto; }
/* Same score strip as the watch panel, so both cards read as one product. */
.chero { display: flex; align-items: center; gap: 12px; padding: 0 14px 12px; }
.chero .score-badge { width: 46px; height: 46px; flex-shrink: 0; border-radius: 13px;
  display: grid; place-items: center; font-size: 18px; font-weight: 750; letter-spacing: -.04em;
  color: #0b0d0f; background: #c9ff4a; box-shadow: 0 0 18px rgba(201,255,74,.26); }
.chero .score-badge.mid { background: #ffd489; box-shadow: none; }
.chero .score-badge.low { background: #ff9b9b; box-shadow: none; }
.chero .hero-txt { flex: 1; min-width: 0; }
.chero .hero-label { font-size: 9px; letter-spacing: .11em; text-transform: uppercase;
  color: ${MUTED}; font-weight: 600; }
.chero .hero-sub { font-size: 12px; font-weight: 600; color: #dcff6b; margin-top: 2px; }
.chero .hero-sub.mid { color: #ffd489; }
.chero .hero-sub.low { color: #ffa3a3; }
.chero .hero-stat { text-align: right; font-size: 10px; color: ${MUTED}; }
.chero .hero-stat b { display: block; font-size: 13px; font-weight: 650; color: #f2f5f7; }
.tile { background: #171c20; border-color: rgba(255,255,255,.06); border-radius: 10px; }
.tile-value { font-weight: 650; letter-spacing: -.02em; }
.scard { background: #171c20; border-color: rgba(255,255,255,.06); border-radius: 10px; }
.scard .nm { font-weight: 590; }
.follow { border-radius: 8px; background: rgba(255,255,255,.05);
  border-color: rgba(255,255,255,.12); font-weight: 600; }
.follow:hover { border-color: rgba(201,255,74,.6); background: rgba(201,255,74,.12); color: #e8ffb0; }
.similar-label { font-weight: 590; color: ${MUTED}; }
.pill { font-weight: 590; }
.pill.g { background: rgba(201,255,74,.14); color: #dcff6b; }
.pill.r { background: rgba(255,122,122,.12); color: #ffa3a3; }
.pill.v { background: rgba(143,160,173,.14); color: #c2ccd4; }
.iconb { border-radius: 8px; }
.link { font-weight: 500; }
`;

function ensureCard(): ShadowRoot {
  if (cardHost && cardShadow && document.documentElement.contains(cardHost)) return cardShadow;
  cardHost = document.createElement("div");
  cardHost.id = CARD_HOST_ID;
  cardShadow = cardHost.attachShadow({ mode: "open" });
  cardShadow.innerHTML = `<style>${CARD_STYLE}</style><div class="wrap"><div class="card" hidden></div></div>`;
  return cardShadow;
}

function mountCard(): boolean {
  if (!cardHost) return false;
  const header =
    document.querySelector<HTMLElement>("#page-header") ??
    document.querySelector<HTMLElement>("ytd-c4-tabbed-header-renderer #page-header");
  const tabs = document.querySelector<HTMLElement>("#page-tabs");
  if (!header) return false;
  if (cardHost.parentElement) return true;
  if (tabs?.parentElement) tabs.parentElement.insertBefore(cardHost, tabs);
  else header.parentElement?.insertBefore(cardHost, header.nextSibling);
  return Boolean(cardHost.parentElement);
}

function cardState(text: string, isError = false) {
  const root = ensureCard();
  const card = root.querySelector(".card") as HTMLElement;
  card.hidden = channelClosed;
  card.innerHTML = `<div class="loading ${isError ? "err" : ""}">${escapeHtml(text)}</div>`;
}

function historySparkline(history: ChannelPanelData["metrics"]["history"], metric: "views" | "subscribers"): string {
  if (history.length < 2) return `<div class="empty">Not enough saved history yet.</div>`;
  const values = history.map((point) => metric === "views" ? point.views : point.subscribers);
  const max = Math.max(1, ...values);
  const min = Math.min(...values);
  const span = Math.max(1, max - min);
  const line = values
    .map((value, index) => {
      const x = (index / (values.length - 1)) * 280;
      const y = 48 - ((value - min) / span) * 40;
      return `${index ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  return `<svg class="history-chart" viewBox="0 0 280 54" preserveAspectRatio="none" role="img" aria-label="Saved ${metric} trend">
    <path d="${line} L280,54 L0,54 Z" fill="rgba(201,255,74,.1)" />
    <path d="${line}" fill="none" stroke="${BLUE}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
    <circle cx="280" cy="${(48 - ((values[values.length - 1]! - min) / span) * 40).toFixed(1)}" r="3" fill="${BLUE}" />
  </svg>`;
}

function renderChannelCard(data: ChannelPanelData) {
  const root = ensureCard();
  const card = root.querySelector(".card") as HTMLElement;
  const { channel, similar, metrics, videos } = data;
  card.hidden = channelClosed;
  card.classList.toggle("collapsed", channelCollapsed);

  const trendPill = (value: number | null) =>
    value === null
      ? `<span class="mut">collecting history</span>`
      : `<span class="pill ${value >= 0 ? "g" : "r"}">${pct(value)}</span>`;
  const topUpload = [...videos].sort((a, b) => b.views - a.views)[0];
  const totalViews = channel.views || videos.reduce((sum, video) => sum + video.views, 0);
  const score = Math.round(channel.score);
  const tone = score >= 70 ? "" : score >= 45 ? "mid" : "low";
  const historyNote = channel.source === "demo"
    ? "Demo trend · sample data"
    : metrics.hasHistory
    ? "Seven-day change from snapshots saved on this device"
    : "Snapshots are saved every six hours; seven-day changes appear after enough history";

  card.innerHTML = `
    <div class="card-head">
      <span class="piql" style="width:22px;height:22px">IQ</span>
      <span class="card-title">Quick channel stats</span>
      <span class="pill v">${channel.source === "live" ? "Live public data" : "Demo data"}</span>
      <span class="grow"></span>
      <button class="link" data-act="all">View all</button>
      <button class="iconb" data-act="settings" title="PerfectIQ settings">⚙</button>
      <button class="iconb" data-act="collapse" title="Collapse">${channelCollapsed ? "+" : "–"}</button>
      <button class="iconb" data-act="close" title="Close quick stats">×</button>
    </div>
    <div class="chero">
      <div class="score-badge ${tone}">${score}</div>
      <div class="hero-txt">
        <div class="hero-label">Channel score</div>
        <div class="hero-sub ${tone}">${compact(channel.subscribers)} subscribers</div>
      </div>
      <div class="hero-stat"><b>${compact(channel.videos)}</b>videos</div>
    </div>
    <div class="card-body">
      <div class="overview-tiles">
        <div class="tile">
          <div class="tile-label">Subscribers</div>
          <div class="tile-value">${compact(channel.subscribers)}</div>
        </div>
        <div class="tile">
          <div class="tile-label">Total views</div>
          <div class="tile-value">${compact(totalViews)}</div>
        </div>
        <div class="tile">
          <div class="tile-label">Videos</div>
          <div class="tile-value">${compact(channel.videos)}</div>
        </div>
      </div>
      <div class="revenue-callout">
        <div><span>Estimated monthly earnings</span><strong>${money(channel.estimatedMonthlyRevenue)}</strong></div>
        <span>public-view estimate · recent uploads</span>
      </div>
      <div class="section-label">Channel performance</div>
      <div class="tiles">
        <div class="tile">
          <div class="tile-label">Views gained (7 days)</div>
          <div class="tile-value">${metrics.views7d === null ? "—" : compact(metrics.views7d)}</div>
          <div class="tile-sub">${trendPill(metrics.views7dDelta)}</div>
        </div>
        <div class="tile">
          <div class="tile-label">Subscribers</div>
          <div class="tile-value">${compact(channel.subscribers)}</div>
          <div class="tile-sub">${trendPill(metrics.subsDelta)}</div>
        </div>
        <div class="tile">
          <div class="tile-label">Avg. video length</div>
          <div class="tile-value">${durationMinutes(metrics.avgVideoLengthSeconds)}</div>
          <div class="tile-sub"><span class="mut">last ${videos.length} uploads</span></div>
        </div>
        <div class="tile">
          <div class="tile-label">Upload frequency</div>
          <div class="tile-value">~${metrics.uploadsPerWeek.toFixed(1)}</div>
          <div class="tile-sub"><span class="mut">uploads / week · last 28 days</span></div>
        </div>
      </div>
      <div class="history-panel">
        <div class="history-copy">
          <div class="history-title">Saved channel trend</div>
          <div class="history-sub">${historyNote}</div>
          <div class="history-toggle">
            <button class="${channelTrend === "views" ? "active" : ""}" data-trend="views">Views</button>
            <button class="${channelTrend === "subscribers" ? "active" : ""}" data-trend="subscribers">Subscribers</button>
          </div>
        </div>
        ${historySparkline(metrics.history, channelTrend)}
      </div>
      <div class="pulse">
        <div class="pulse-item"><span>Uploads · last 7 days</span><b>${metrics.uploads7d}</b></div>
        <div class="pulse-item"><span>Recent median views</span><b>${metrics.medianViews ? compact(metrics.medianViews) : "—"}</b></div>
        <div class="pulse-item"><span>Weighted engagement</span><b>${metrics.engagementRate.toFixed(2)}%</b></div>
      </div>
      ${
        topUpload
          ? `<div class="card-note"><strong>Top upload in this sample:</strong> ${escapeHtml(topUpload.title)} · ${compact(topUpload.views)} views</div>`
          : ""
      }
      ${
        similar.length
          ? `<div class="similar">
              <div class="similar-label">Channel alternatives <span class="mut">· matched by shared video topics</span></div>
              <div class="similar-row">
                ${similar
                  .slice(0, 3)
                  .map(
                    (c: Channel) => `
                  <div class="scard">
                    ${c.thumbnail ? `<img src="${escapeHtml(c.thumbnail)}" alt="" />` : `<span class="piql" style="width:34px;height:34px;border-radius:50%">${escapeHtml(c.title.slice(0, 2))}</span>`}
                    <div class="txt">
                      <div class="nm">${escapeHtml(c.title)}</div>
                      <div class="sb">${compact(c.subscribers)} subscribers</div>
                      <div class="sb">${compact(c.avgViews)} avg. views</div>
                    </div>
                    <button class="follow" data-follow="${escapeHtml(c.handle || c.id)}" aria-label="Open ${escapeHtml(c.title)}">Open</button>
                  </div>`
                  )
                  .join("")}
              </div>
            </div>`
          : ""
      }
    </div>
  `;

  card.querySelector("[data-act='all']")?.addEventListener("click", () => {
    if (data) openChannelStats(data.channel, data.videos, data.similar);
  });
  card.querySelector("[data-act='settings']")?.addEventListener("click", () => {
    chrome.runtime.sendMessage({ type: "piq:open-options" });
  });
  card.querySelector("[data-act='collapse']")?.addEventListener("click", () => {
    channelCollapsed = !channelCollapsed;
    if (lastChannelData) renderChannelCard(lastChannelData);
  });
  card.querySelector("[data-act='close']")?.addEventListener("click", () => {
    channelClosed = true;
    card.hidden = true;
    mountChannelStatsButton();
  });
  card.querySelectorAll<HTMLElement>("[data-trend]").forEach((button) => {
    button.addEventListener("click", () => {
      channelTrend = button.dataset.trend === "subscribers" ? "subscribers" : "views";
      renderChannelCard(data);
    });
  });
  card.querySelectorAll<HTMLElement>("[data-follow]").forEach((button) => {
    button.addEventListener("click", () => {
      const ref = button.dataset.follow ?? "";
      if (!ref) return;
      const url = /^UC[\w-]{22}$/.test(ref)
        ? `https://www.youtube.com/channel/${ref}`
        : `https://www.youtube.com/${ref.startsWith("@") ? ref : `@${ref}`}`;
      window.open(url, "_blank", "noopener,noreferrer");
    });
  });
}

let lastChannelData: ChannelPanelData | null = null;

/** Styles for the page-level "View channel stats" button (outside any shadow root). */
function ensurePageStyles() {
  if (document.getElementById("piq-page-styles")) return;
  const style = document.createElement("style");
  style.id = "piq-page-styles";
  style.textContent = `
    #piq-stats-btn {
      display: inline-flex; align-items: center; gap: 7px;
      height: 36px; padding: 0 15px; margin-left: 8px;
      border: 1px solid rgba(201,255,74,.5); border-radius: 999px;
      background: #c9ff4a; color: #0b0d0f;
      font-family: Inter, -apple-system, "Segoe UI", sans-serif;
      font-size: 13px; font-weight: 650; letter-spacing: -0.01em; cursor: pointer;
      box-shadow: 0 6px 18px rgba(0,0,0,.35);
    }
    #piq-stats-btn:hover { background: #d6ff6b; }
    #piq-stats-btn .dot { width: 7px; height: 7px; border-radius: 50%; background: #0b0d0f; opacity: .7; }
  `;
  document.documentElement.appendChild(style);
}

/** vidIQ puts its stats button beside Subscribe; so do we. */
function mountChannelStatsButton() {
  if (!lastChannelData) return;
  ensurePageStyles();
  if (document.getElementById("piq-stats-btn")) {
    updateChannelStatsButton();
    return;
  }
  const header = document.querySelector<HTMLElement>("#page-header");
  if (!header) return;
  const buttons =
    header.querySelector<HTMLElement>("#buttons") ??
    header.querySelector<HTMLElement>("ytd-subscribe-button-renderer")?.parentElement ??
    null;
  if (!buttons) return;
  const button = document.createElement("button");
  button.id = "piq-stats-btn";
  button.type = "button";
  button.addEventListener("click", () => {
    if (channelClosed) {
      channelClosed = false;
      mountCard();
      if (lastChannelData) renderChannelCard(lastChannelData);
      updateChannelStatsButton();
      return;
    }
    if (lastChannelData) openChannelStats(lastChannelData.channel, lastChannelData.videos, lastChannelData.similar);
  });
  buttons.appendChild(button);
  updateChannelStatsButton();
}

function updateChannelStatsButton() {
  const button = document.getElementById("piq-stats-btn");
  if (!button) return;
  button.innerHTML = `<span class="dot"></span><span class="label">${channelClosed ? "Show quick stats" : "View channel stats"}</span>`;
  button.title = channelClosed ? "Show PerfectIQ quick channel stats" : "PerfectIQ channel stats";
}

/**
 * Minimal card for when the background worker is an older build: real public
 * numbers only, plus a pointer to reload for the trend tiles.
 */
function renderChannelFallback(channel: Channel, videos: Video[]) {
  const root = ensureCard();
  const card = root.querySelector(".card") as HTMLElement;
  card.hidden = channelClosed;
  card.classList.toggle("collapsed", channelCollapsed);
  const totalViews = channel.views || videos.reduce((sum, v) => sum + v.views, 0);
  const score = Math.round(channel.score);
  const tone = score >= 70 ? "" : score >= 45 ? "mid" : "low";

  card.innerHTML = `
    <div class="card-head">
      <span class="piql" style="width:22px;height:22px">IQ</span>
      <span class="card-title">Quick channel stats</span>
      <span class="grow"></span>
      <button class="link" data-act="all">View all</button>
      <button class="iconb" data-act="collapse" title="Collapse">${channelCollapsed ? "+" : "–"}</button>
      <button class="iconb" data-act="close" title="Close quick stats">×</button>
    </div>
    <div class="chero">
      <div class="score-badge ${tone}">${score}</div>
      <div class="hero-txt">
        <div class="hero-label">Channel score</div>
        <div class="hero-sub ${tone}">${compact(channel.subscribers)} subscribers</div>
      </div>
      <div class="hero-stat"><b>${compact(channel.videos)}</b>videos</div>
    </div>
    <div class="card-body">
      <div class="tiles" style="grid-template-columns:repeat(3,minmax(0,1fr))">
        <div class="tile"><div class="tile-label">Subscribers</div><div class="tile-value">${compact(
          channel.subscribers
        )}</div></div>
        <div class="tile"><div class="tile-label">Total views</div><div class="tile-value">${compact(
          totalViews
        )}</div></div>
        <div class="tile"><div class="tile-label">Videos</div><div class="tile-value">${compact(
          channel.videos
        )}</div></div>
      </div>
      <div class="revenue-callout">
        <div><span>Estimated monthly earnings</span><strong>${money(
          channel.estimatedMonthlyRevenue || estMonthlyRevenue(videos)
        )}</strong></div>
        <span>public-view estimate · recent uploads</span>
      </div>
      <div class="loading">Public channel data loaded. More history becomes available as PerfectIQ saves snapshots on this device.</div>
    </div>
  `;

  card.querySelector("[data-act='all']")?.addEventListener("click", () => openChannelStats(channel, videos));
  card.querySelector("[data-act='collapse']")?.addEventListener("click", () => {
    channelCollapsed = !channelCollapsed;
    renderChannelFallback(channel, videos);
  });
  card.querySelector("[data-act='close']")?.addEventListener("click", () => {
    channelClosed = true;
    card.hidden = true;
    mountChannelStatsButton();
  });
}

/* ------------------------------------------------------------------ */
/* Watch page: right-hand panel                                        */
/* ------------------------------------------------------------------ */

const PANEL_STYLE = `${SHARED_STYLE}
:host { all: initial; display: block; }
.panel {
  position: static; width: 100%; max-height: none; margin: 0 0 12px;
  display: flex; flex-direction: column;
  border-radius: 14px; overflow: hidden; background: #0e1114;
  border: 1px solid rgba(255,255,255,.09); box-shadow: none;
}
.panel.docked .body { max-height: 420px; }
.head { display: flex; align-items: center; gap: 8px; padding: 8px 10px;
  border-bottom: 1px solid rgba(255,255,255,.07); background: #12161a; }
.head .tabs { flex: 1; padding: 0; border: 0; background: transparent; gap: 2px; }
.head .tab { border-radius: 999px; padding: 5px 8px; }
.head .tab.active { background: #c9ff4a; color: #0b0d0f; }
.head .grow { flex: 1; }
.brandname { font-size: 12px; font-weight: 700; letter-spacing: -.01em; }
.ver { font-size: 9px; color: ${MUTED}; margin-left: 2px; }

/* Score strip: one big number, one short reason, then the tabs. */
.hero { display: flex; align-items: center; gap: 11px; padding: 11px 12px;
  border-bottom: 1px solid rgba(255,255,255,.07); }
.score-badge { width: 48px; height: 48px; flex-shrink: 0; border-radius: 14px;
  display: grid; place-items: center; font-size: 19px; font-weight: 750;
  letter-spacing: -.04em; color: #0b0d0f; background: #c9ff4a;
  box-shadow: 0 0 20px rgba(201,255,74,.28); font-variant-numeric: tabular-nums; }
.score-badge.mid { background: #ffd489; box-shadow: 0 0 18px rgba(255,200,87,.2); }
.score-badge.low { background: #ff9b9b; box-shadow: none; }
.hero-txt { flex: 1; min-width: 0; }
.hero-label { font-size: 9px; letter-spacing: .11em; text-transform: uppercase;
  color: ${MUTED}; font-weight: 600; }
.hero-sub { font-size: 11.5px; font-weight: 600; color: #dcff6b; margin-top: 2px;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.hero-sub.mid { color: #ffd489; }
.hero-sub.low { color: #ffa3a3; }
.hero-stat { text-align: right; flex-shrink: 0; }
.hero-stat b { display: block; font-size: 13px; font-weight: 650; letter-spacing: -.02em;
  font-variant-numeric: tabular-nums; }
.hero-stat span { font-size: 8.5px; letter-spacing: .07em; text-transform: uppercase;
  color: ${MUTED}; }
.ring { width: 50px; height: 50px; flex-shrink: 0; overflow: visible; }
.ring .bg { fill: none; stroke: rgba(255,255,255,.1); stroke-width: 4; }
.ring .fg { fill: none; stroke: #c9ff4a; stroke-width: 4; stroke-linecap: round;
  transform: rotate(-90deg); transform-origin: 50% 50%;
  filter: drop-shadow(0 0 5px rgba(201,255,74,.35)); }
.ring.mid .fg { stroke: #ffd489; filter: none; }
.ring.low .fg { stroke: #ff9b9b; filter: none; }
.ring text { fill: #f4f7f9; font-size: 17px; font-weight: 750; letter-spacing: -.05em;
  text-anchor: middle; font-variant-numeric: tabular-nums; }
.hero-meta { display: flex; flex-wrap: wrap; gap: 2px 9px; margin-top: 3px;
  font-size: 9.5px; color: ${MUTED}; }
.hero-meta b { color: #dfe7ee; font-weight: 650; }
.kw-tiles { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.kw-tile { padding: 9px 6px; border-radius: 9px; background: #171c20;
  border: 1px solid rgba(255,255,255,.06); text-align: center; }
.kw-tile span { display: block; font-size: 8.5px; letter-spacing: .08em;
  text-transform: uppercase; color: ${MUTED}; }
.kw-tile strong { display: block; margin-top: 3px; font-size: 16px; font-weight: 700;
  letter-spacing: -.03em; font-variant-numeric: tabular-nums; }
.kw-list { display: flex; flex-direction: column; gap: 6px; }
.kw-row { display: grid; grid-template-columns: 1fr 34px; gap: 8px; align-items: center;
  padding: 7px 8px; border-radius: 8px; background: #171c20;
  border: 1px solid rgba(255,255,255,.05); }
.kw-row .term { font-size: 11px; font-weight: 600; white-space: nowrap;
  overflow: hidden; text-overflow: ellipsis; }
.kw-bar { margin-top: 4px; height: 4px; border-radius: 999px;
  background: rgba(255,255,255,.08); overflow: hidden; }
.kw-bar i { display: block; height: 100%; border-radius: 999px; background: #c9ff4a; }
.kw-bar.mid i { background: #ffd489; }
.kw-bar.low i { background: #ff9b9b; }
.kw-row b { font-size: 11px; text-align: right; font-variant-numeric: tabular-nums; }

.tabs { display: flex; gap: 4px; padding: 8px; background: #0e1114;
  border-bottom: 1px solid rgba(255,255,255,.07); }
.tab { flex: 1; border: 0; border-radius: 7px; background: transparent; color: ${MUTED};
  padding: 6px 4px; font-size: 11px; font-weight: 600; cursor: pointer; }
.tab:hover { color: #f2f5f7; background: rgba(255,255,255,.04); }
.tab.active { color: #eaffbb; background: rgba(201,255,74,.14); }
.body { padding: 12px; overflow-y: auto; display: flex; flex-direction: column; gap: 12px; }
.panel.collapsed .tabs, .panel.collapsed .body, .panel.collapsed .foot { display: none; }
.metrics { display: grid; grid-template-columns: 1fr auto 1fr; gap: 8px; align-items: end; }
.metric { padding: 4px 6px; border-radius: 8px; background: transparent; border: 0; text-align: center; }
.metric span { display: flex; align-items: center; justify-content: center; gap: 4px;
  font-size: 10px; color: ${MUTED}; margin-bottom: 3px; }
.metric strong { font-size: 18px; font-variant-numeric: tabular-nums; font-weight: 700; letter-spacing: -.03em; }
.metric .info { border: 0; background: transparent; color: ${MUTED}; cursor: pointer;
  width: 14px; height: 14px; border-radius: 50%; font-size: 9px; line-height: 1; padding: 0; }
.outlier-pill { display: inline-flex; align-items: center; justify-content: center;
  min-width: 72px; padding: 7px 14px; border-radius: 999px; background: #c9ff4a; color: #0b0d0f;
  font-size: 15px; font-weight: 750; letter-spacing: -.03em; }
.tip { position: relative; }
.tipbox { position: absolute; right: 0; top: calc(100% + 6px); width: 210px; z-index: 3;
  padding: 8px 10px; border-radius: 10px; background: #1c2228; border: 1px solid rgba(201,255,74,.35);
  color: #e7edf1; font-size: 11px; line-height: 1.45; text-align: left; box-shadow: 0 12px 30px rgba(0,0,0,.45); }
.tipbox b { color: #c9ff4a; }
.ranges { display: flex; gap: 4px; }
.range { flex: 1; border: 1px solid rgba(255,255,255,.1); background: transparent;
  color: ${MUTED}; border-radius: 7px; padding: 5px 4px; font-size: 10.5px;
  font-weight: 600; cursor: pointer; }
.range:hover { color: #dfe7f3; border-color: rgba(255,255,255,.22); }
.range.active { background: rgba(59,143,245,.16); border-color: ${BLUE}; color: #dfe9ff; }
.chartbox { border: 1px solid rgba(255,255,255,.06); border-radius: 10px;
  background: #111a26; padding: 9px 10px 4px; }
.chart-title { font-size: 12.5px; font-weight: 700; letter-spacing: -.01em; }
.chart-sub { font-size: 10px; color: ${MUTED}; margin-top: 1px; }
.chartbox svg { display: block; width: 100%; height: 122px; }
.vrow { display: flex; gap: 9px; align-items: flex-start; padding: 8px;
  border-radius: 9px; background: #131c29; border: 1px solid rgba(255,255,255,.05); }
.vrow img { width: 86px; aspect-ratio: 16/9; border-radius: 6px; object-fit: cover;
  flex-shrink: 0; background: #1b2432; }
.vrow .t { min-width: 0; }
.vrow .vt { font-size: 11.5px; font-weight: 600; line-height: 1.35;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical;
  overflow: hidden; }
.vrow .vm { font-size: 10.5px; color: ${MUTED}; margin-top: 3px; }
.sect { border-top: 1px solid rgba(255,255,255,.07); padding-top: 10px;
  display: flex; flex-direction: column; gap: 8px; }
.sect-head { display: flex; align-items: center; gap: 6px; }
.sect-title { font-size: 12px; font-weight: 700; }
.change { display: flex; flex-direction: column; gap: 6px; padding: 8px;
  border-radius: 10px; background: #171c20; border: 1px solid rgba(255,255,255,.05); }
.pair { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
.pair img { width: 100%; aspect-ratio: 16/9; border-radius: 6px; object-fit: cover; background: #1b2432; }
.change .ct { font-size: 11px; font-weight: 650; }
.change .cd { font-size: 10.5px; color: ${MUTED}; margin-top: 2px; line-height: 1.4; }
.change .fromto { color: #d5dde6; }
.seg { display: inline-flex; border-radius: 999px; background: #171c20; padding: 2px; gap: 2px; }
.seg button { border: 0; background: transparent; color: ${MUTED}; border-radius: 999px;
  padding: 3px 8px; font-size: 10px; font-weight: 650; cursor: pointer; }
.seg button.on { background: rgba(201,255,74,.16); color: #e8ffb0; }
.empty { font-size: 11px; color: ${MUTED}; line-height: 1.5; }
.foot { border-top: 1px solid rgba(255,255,255,.07); padding: 9px 12px;
  display: flex; align-items: center; justify-content: space-between; }
.scorewrap { display: flex; align-items: center; gap: 8px; }
.track { flex: 1; height: 5px; border-radius: 999px; background: rgba(255,255,255,.09);
  overflow: hidden; }
.track i { display: block; height: 100%; border-radius: 999px;
  background: linear-gradient(90deg, ${BLUE}, ${PURPLE}); }
.kv { display: flex; align-items: center; justify-content: space-between;
  font-size: 11.5px; padding: 4px 0; border-bottom: 1px dashed rgba(255,255,255,.06); }
.kv:last-child { border-bottom: 0; }
.kv span { color: ${MUTED}; }
.kv strong { font-variant-numeric: tabular-nums; }
.advice { margin: 0; padding-left: 16px; font-size: 11.5px; line-height: 1.6; color: #d6deec; }
.advice li { margin-bottom: 5px; }
.coach-summary { margin: 0; color: #d6deec; font-size: 11.5px; line-height: 1.6; }
.coach-actions { display: flex; flex-direction: column; gap: 9px; }
.coach-action { position: relative; padding: 11px 11px 10px 38px;
  border-radius: 10px; background: #171c20; border: 1px solid rgba(255,255,255,.07); }
.coach-action-rank { position: absolute; left: 10px; top: 11px; display: grid; place-items: center;
  width: 20px; height: 20px; border-radius: 6px; background: rgba(201,255,74,.13);
  color: #dcff6b; font-size: 10px; font-weight: 800; }
.coach-action-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
.coach-action h3 { margin: 0; color: #f1f5f8; font-size: 11.5px; line-height: 1.4; font-weight: 680; }
.coach-priority { flex-shrink: 0; padding: 2px 6px; border-radius: 999px;
  background: rgba(255,255,255,.06); color: #aab6c2; font-size: 8.5px; font-weight: 700; text-transform: uppercase; }
.coach-priority.high { background: rgba(201,255,74,.14); color: #dcff6b; }
.coach-priority.medium { background: rgba(255,212,137,.12); color: #ffd489; }
.coach-action p { margin: 6px 0 0; color: #c9d3df; font-size: 11px; line-height: 1.55; }
.coach-evidence { margin-top: 8px; padding-top: 7px; border-top: 1px solid rgba(255,255,255,.06);
  color: #8f9da9; font-size: 9.5px; line-height: 1.45; }
.primary { border: 0; border-radius: 8px; padding: 8px 12px; cursor: pointer;
  background: linear-gradient(180deg, #4d9bff, #2f7ce0); color: #fff;
  font-size: 11.5px; font-weight: 700; }
.primary:disabled { opacity: .6; cursor: default; }
.ghost { border: 1px solid rgba(255,255,255,.14); background: rgba(255,255,255,.03);
  color: #dfe7f3; border-radius: 8px; padding: 7px 10px; font-size: 11px;
  font-weight: 600; cursor: pointer; }
.ghost:hover { border-color: ${BLUE}; }
.ai-note { font-size: 10px; color: ${MUTED}; line-height: 1.5; }
.data-note { padding: 8px 10px; border-radius: 9px; background: rgba(201,255,74,.08);
  border: 1px solid rgba(201,255,74,.16); color: #dce8bd; font-size: 10.5px; line-height: 1.45; }
.checks { display: flex; flex-direction: column; gap: 6px; }
.check { display: grid; grid-template-columns: 18px 1fr; gap: 7px; align-items: start;
  padding: 7px 8px; border-radius: 8px; background: #171c20; border: 1px solid rgba(255,255,255,.05); }
.check-mark { display: grid; place-items: center; width: 16px; height: 16px; border-radius: 50%;
  font-size: 10px; font-weight: 800; }
.check.pass .check-mark { color: #dcff6b; background: rgba(201,255,74,.14); }
.check.warn .check-mark { color: #ffd489; background: rgba(255,212,137,.12); }
.check.fail .check-mark { color: #ffa3a3; background: rgba(255,122,122,.12); }
.check-label { font-size: 11px; font-weight: 650; }
.check-detail { margin-top: 1px; color: ${MUTED}; font-size: 10px; line-height: 1.4; }
.baseline-note { font-size: 10px; color: ${MUTED}; line-height: 1.45; }

/* Creator's Control Room */
.panel {
  background: #12161a;
  border: 1px solid rgba(255,255,255,.09); border-radius: 14px;
  box-shadow: 0 22px 55px rgba(0,0,0,.5);
}
.head { background: transparent; border-bottom-color: rgba(255,255,255,.08); }
.tabs { background: transparent; border-bottom-color: rgba(255,255,255,.08); }
.tab { font-weight: 590; }
.head .tab.active { background: #c9ff4a; color: #0b0d0f; }
.metric, .vrow, .chartbox { background: #171c20; border-color: rgba(255,255,255,.06);
  border-radius: 10px; }
.metric strong, .chart-title, .sect-title { font-weight: 600; }
.range { border-radius: 8px; border-color: rgba(255,255,255,.12); }
.range.active { background: rgba(201,255,74,.14); border-color: rgba(201,255,74,.5); color: #e8ffb0; }
.track i { background: #c9ff4a; }
.primary { background: #c9ff4a; color: #0b0d0f; border-radius: 8px; font-weight: 700; }
.primary:hover:not(:disabled) { background: #d6ff6b; }
.ghost { border-radius: 8px; background: rgba(255,255,255,.05); font-weight: 600; }
.ghost:hover { border-color: rgba(255,255,255,.28); }
.iconb { border-radius: 8px; }
.pill { font-weight: 590; }
.pill.g { background: rgba(201,255,74,.14); color: #dcff6b; }
.pill.v { background: rgba(143,160,173,.14); color: #c2ccd4; }
.foot { border-top-color: rgba(255,255,255,.08); }
.link { font-weight: 500; }

/* Readability: a roomier docked panel, and a floating panel when the page's
   right column is too narrow to fit it without squeezing every row. */
.body { padding: 14px; gap: 13px; }
.panel.docked .body { max-height: clamp(320px, calc(100vh - 300px), 560px); }
.panel.floating { border-radius: 16px; box-shadow: 0 24px 60px rgba(0,0,0,.55); }
.panel.floating .body { max-height: calc(100vh - 320px); }
.panel.floating .head { padding: 10px 12px; }
.panel.floating .body { padding: 14px 15px; }
.vrow { padding: 9px; }
.vrow img { width: 96px; }
.vrow .vt { font-size: 12px; }
.vrow .vm { font-size: 11px; }
.metric strong { font-size: 20px; }
.hero-sub { font-size: 12px; }
.chart-title { font-size: 13px; }
.chart-sub { font-size: 10.5px; }
.tab { padding: 7px 5px; font-size: 11.5px; }
.sect-title { font-size: 12.5px; }
.foot { padding: 10px 14px; }
.empty, .baseline-note, .ai-note, .data-note { font-size: 11.5px; line-height: 1.55; }
`;

function ensurePanel(): ShadowRoot {
  if (panelHost && panelShadow && document.documentElement.contains(panelHost)) return panelShadow;
  panelHost = document.createElement("div");
  panelHost.id = PANEL_HOST_ID;
  panelShadow = panelHost.attachShadow({ mode: "open" });
  panelShadow.innerHTML = `<style>${PANEL_STYLE}</style><div class="wrap"><div class="panel" hidden></div></div>`;
  document.documentElement.appendChild(panelHost);
  dockPanel();
  return panelShadow;
}

/**
 * Watch pages: sit in YouTube's own right column, above "Up next", instead of
 * floating over the player. Everything else keeps the fixed corner card.
 */
const watchedRails = new WeakSet<Element>();

function floatPanel(): void {
  if (!panelHost) return;
  panelHost.style.position = "fixed";
  panelHost.style.right = "16px";
  panelHost.style.top = "76px";
  panelHost.style.bottom = "auto";
  panelHost.style.width = "min(392px, calc(100vw - 24px))";
  panelHost.style.maxHeight = "calc(100vh - 96px)";
  panelHost.style.zIndex = "2147483000";
}

function resetPanelPosition(): void {
  if (!panelHost) return;
  panelHost.style.position = "";
  panelHost.style.right = "";
  panelHost.style.top = "";
  panelHost.style.bottom = "";
  panelHost.style.width = "";
  panelHost.style.maxHeight = "";
  panelHost.style.zIndex = "";
}

function dockPanel() {
  if (!panelHost) return;
  const panel = panelShadow?.querySelector<HTMLElement>(".panel");
  const inner =
    document.querySelector<HTMLElement>("ytd-watch-flexy #secondary #secondary-inner") ??
    document.querySelector<HTMLElement>("ytd-watch-flexy #secondary");
  panelHost.style.display = "block";

  if (inner && typeof ResizeObserver !== "undefined" && !watchedRails.has(inner)) {
    watchedRails.add(inner);
    new ResizeObserver(() => dockPanel()).observe(inner);
  }

  // Highest slot in the rail: above the playlist/queue cards and "Up next".
  if (location.pathname === "/watch" && panel && inner) {
    const railWidth = inner.clientWidth || 0;
    // A 250px rail squeezes every row, so float at a readable width instead.
    if (railWidth > 0 && railWidth < 300) {
      panel.classList.remove("docked");
      panel.classList.add("floating");
      if (panelHost.parentElement !== document.documentElement) document.documentElement.appendChild(panelHost);
      floatPanel();
      return;
    }
    resetPanelPosition();
    panel.classList.remove("floating");
    panel.classList.add("docked");
    if (panelHost.parentElement !== inner) inner.insertBefore(panelHost, inner.firstChild);
    panelHost.style.display = "block";
    return;
  }

  resetPanelPosition();
  panel?.classList.remove("docked");
  panel?.classList.remove("floating");
  panelHost.style.display = "none";
}

function friendly(error: unknown, fallback: string): string {
  if (isExtensionContextLost(error)) return "Reload this page to reconnect PerfectIQ.";
  return error instanceof Error && error.message ? error.message : fallback;
}

function panelState(text: string, isError = false) {
  if (isError) recordDiagnosticError("panel", text);
  const root = ensurePanel();
  const panel = root.querySelector(".panel") as HTMLElement;
  dockPanel();
  panel.hidden = false;
  panel.classList.toggle("collapsed", collapsed);
  panel.innerHTML = `
    <div class="head">
      <span class="piql" style="width:22px;height:22px">IQ</span>
      <span class="brandname">PerfectIQ</span>
      <span class="ver">v${VERSION}</span>
      <span class="grow"></span>
      <button class="iconb" data-act="collapse">${collapsed ? "+" : "–"}</button>
      <button class="iconb" data-act="hide">×</button>
    </div>
    <div class="loading ${isError ? "err" : ""}" style="padding:14px">${escapeHtml(text)}</div>
  `;
  panel.querySelector("[data-act='collapse']")?.addEventListener("click", () => {
    collapsed = !collapsed;
    if (current) renderPanel();
    else panelState(text, isError);
  });
  panel.querySelector("[data-act='hide']")?.addEventListener("click", () => {
    hidden = true;
    panel.hidden = true;
  });
}

function reloadAction(): string {
  return `<button data-act="reload" style="justify-self:start;border:0;border-radius:7px;background:${BLUE};color:#0b0d0f;font:inherit;font-size:11.5px;font-weight:650;padding:6px 12px;cursor:pointer">Reload page</button>`;
}

/** The extension was updated or reloaded, so this tab's script can no longer reach it. */
function panelOffline(): void {
  disconnected = true;
  const root = ensurePanel();
  const panel = root.querySelector(".panel") as HTMLElement;
  dockPanel();
  panel.hidden = false;
  panel.classList.remove("collapsed");
  panel.innerHTML = `
    <div class="head">
      <span class="piql" style="width:22px;height:22px">IQ</span>
      <span class="brandname">PerfectIQ</span>
      <span class="ver">v${VERSION}</span>
      <span class="grow"></span>
      <button class="iconb" data-act="hide">×</button>
    </div>
    <div style="padding:14px;display:grid;gap:9px">
      <strong style="font-size:12.5px;color:#e9eef7">Reload this page to reconnect</strong>
      <span style="font-size:11px;line-height:1.5;color:${MUTED}">
        PerfectIQ was updated or reloaded, so this tab lost its connection to the extension.
        Your saved key, channel and watchlist are untouched.
      </span>
      ${reloadAction()}
    </div>
  `;
  panel.querySelector("[data-act='hide']")?.addEventListener("click", () => {
    hidden = true;
    panel.hidden = true;
  });
  panel.querySelector("[data-act='reload']")?.addEventListener("click", () => location.reload());
}

function cardOffline(): void {
  disconnected = true;
  const root = ensureCard();
  const card = root.querySelector(".card") as HTMLElement;
  card.hidden = channelClosed;
  card.innerHTML = `<div class="loading" style="display:grid;gap:9px">
    <strong style="font-size:12.5px;color:#e9eef7">Reload this page to reconnect</strong>
    <span style="font-size:11px;line-height:1.5">PerfectIQ was updated or reloaded, so this tab lost its connection to the extension. Nothing was lost.</span>
    ${reloadAction()}
  </div>`;
  card.querySelector("[data-act='reload']")?.addEventListener("click", () => location.reload());
}

function chart(points: ViewPoint[]): string {
  const w = 316;
  const h = 122;
  const padL = 2;
  const padR = 34;
  const padT = 8;
  const padB = 22;
  const innerW = w - padL - padR;
  const innerH = h - padT - padB;

  if (!points.length) return "";
  const max = Math.max(1, ...points.map((p) => p.views));
  const firstAt = points[0]!.at;
  const lastAt = points[points.length - 1]!.at;
  const span = Math.max(1, lastAt - firstAt);
  const x = (at: number) => padL + (innerW * (at - firstAt)) / span;
  const y = (v: number) => padT + innerH - (innerH * v) / max;

  const line = points.map((p, i) => `${i === 0 ? "M" : "L"}${x(p.at).toFixed(1)},${y(p.views).toFixed(1)}`).join(" ");
  const area = `${line} L${x(lastAt).toFixed(1)},${(padT + innerH).toFixed(1)} L${x(firstAt).toFixed(1)},${(padT + innerH).toFixed(1)} Z`;

  const grid = [0, 0.5, 1]
    .map((f) => {
      const yy = padT + innerH * f;
      return `<line x1="${padL}" y1="${yy}" x2="${padL + innerW}" y2="${yy}" stroke="rgba(255,255,255,.06)" stroke-width="1" />`;
    })
    .join("");

  const labels = [1, 0.5, 0]
    .map((f) => {
      const value = max * f;
      const yy = padT + innerH * (1 - f) + 3.5;
      return `<text x="${w - padR + 4}" y="${yy}" fill="${MUTED}" font-size="9" font-family="Inter, sans-serif">${compact(value)}</text>`;
    })
    .join("");

  const mark = (p: ViewPoint, anchor: "start" | "middle" | "end") =>
    `<text x="${x(p.at)}" y="${h - 4}" fill="${MUTED}" font-size="8" text-anchor="${anchor}" font-family="Inter, sans-serif">${new Date(
      p.at
    ).toLocaleDateString("en-US", { month: "numeric", day: "numeric" })}</text>`;
  const dates =
    points.length > 2
      ? mark(points[0]!, "start") +
        mark(points[Math.floor(points.length / 2)]!, "middle") +
        mark(points[points.length - 1]!, "end")
      : "";
  const observations = points
    .filter((point) => point.actual)
    .map((point) => `<circle cx="${x(point.at).toFixed(1)}" cy="${y(point.views).toFixed(1)}" r="3" fill="${BLUE}" stroke="#12161a" stroke-width="1.5"><title>Saved observation: ${compact(point.views)} views</title></circle>`)
    .join("");

  return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="img" aria-label="Estimated cumulative views with saved observations">
    <defs>
      <linearGradient id="piq-area" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${BLUE}" stop-opacity="0.45" />
        <stop offset="100%" stop-color="${BLUE}" stop-opacity="0.02" />
      </linearGradient>
    </defs>
    ${grid}
    ${dates}
    <path d="${area}" fill="url(#piq-area)" />
    <path d="${line}" fill="none" stroke="${BLUE}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" />
    ${observations}
    ${labels}
  </svg>`;
}

function changeRow(change: ChangeEvent): string {
  const delta = change.viewsAfter - change.viewsBefore;
  const when = new Date(change.at).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  const badge =
    delta > 0 ? `<span class="pill g">+${compact(delta)} views</span>` : `<span class="mut">no view change yet</span>`;
  if (change.kind === "title") {
    return `
    <div class="change">
      <div class="ct">Title change</div>
      <div class="cd fromto">${escapeHtml(change.before)}</div>
      <div class="cd fromto">→ ${escapeHtml(change.after)}</div>
      <div class="cd">${when} · ${badge}</div>
    </div>`;
  }
  return `
    <div class="change">
      <div class="pair">
        <img src="${escapeHtml(change.before)}" alt="Thumbnail before" />
        <img src="${escapeHtml(change.after)}" alt="Thumbnail after" />
      </div>
      <div class="ct">Thumbnail change</div>
      <div class="cd">${when} · ${badge}</div>
    </div>`;
}

function scoreRing(score: number): string {
  const value = Math.max(0, Math.min(100, Math.round(score)));
  const radius = 22;
  const circumference = 2 * Math.PI * radius;
  const dash = (circumference * value) / 100;
  const tone = value >= 65 ? "" : value >= 45 ? "mid" : "low";
  return `<svg class="ring ${tone}" viewBox="0 0 56 56" role="img" aria-label="PerfectIQ score ${value} out of 100">
    <circle class="bg" cx="28" cy="28" r="${radius}" />
    <circle class="fg" cx="28" cy="28" r="${radius}" stroke-dasharray="${dash.toFixed(1)} ${circumference.toFixed(1)}" />
    <text x="28" y="33.5">${value}</text>
  </svg>`;
}

function renderViewsTab(data: VideoPanelData): string {
  const { video, changes, baseline } = data;
  const points = buildViewSeries(video, data.history, range);
  const ranges: { id: typeof range; label: string }[] = [
    { id: "24h", label: "First 24h" },
    { id: "7d", label: "First 7 days" },
    { id: "28d", label: "First 28 days" },
    { id: "all", label: "All" },
  ];

  const outlier = baseline && baseline.medianViews > 0
    ? `${(video.views / baseline.medianViews).toFixed(1)}×`
    : "—";
  const shown = changeFilter === "newest" ? changes.slice(0, 2) : changes;
  const lastChecked = data.history[data.history.length - 1]?.at;

  return `
    <div class="data-note">${video.source === "live" ? "Live public YouTube metrics" : "Demo metrics · sample data, not this video"}</div>
    <div class="metrics">
      <div class="metric"><span>Engagement</span><strong>${video.engagementRate.toFixed(2)}%</strong></div>
      <div class="metric tip"><span>Outlier <button class="info" data-act="outlier" title="How Outlier is calculated">i</button></span><strong class="outlier-pill">${outlier}</strong>
        ${showOutlierTip ? `<div class="tipbox"><b>Outlier</b> compares this video with the median views of up to 20 recent channel uploads. ${baseline ? `This video is in the ${baseline.percentile}th percentile.` : "At least three uploads are needed."}</div>` : ""}
      </div>
      <div class="metric tip">
        <span>VPH <button class="info" data-act="vph" title="What VPH means">i</button></span>
        <strong>${video.viewsPerHour >= 100 ? compact(video.viewsPerHour) : video.viewsPerHour.toFixed(1)}</strong>
        ${
          showVphTip
            ? `<div class="tipbox"><b>VPH</b> is views per hour since publication. It is a pace metric, not a forecast.</div>`
            : ""
        }
      </div>
    </div>
    <div class="baseline-note">${baseline ? `Outlier baseline: ${compact(baseline.medianViews)} median views across ${baseline.sampleSize} recent uploads · ${baseline.percentile}th percentile` : "Open more channel uploads to build an Outlier baseline."}</div>
    <div class="ranges">
      ${ranges.map((r) => `<button class="range ${r.id === range ? "active" : ""}" data-range="${r.id}">${r.label}</button>`).join("")}
    </div>
    <div class="chartbox">
      <div class="chart-title">${compact(video.views)} total views</div>
      <div class="chart-sub">${range === "all" ? "Since publication" : range === "24h" ? "First 24 hours" : range === "7d" ? "First 7 days" : "First 28 days"} · estimated curve, with saved observations as dots</div>
      ${chart(points)}
    </div>
    <div class="vrow">
      ${video.thumbnail ? `<img src="${escapeHtml(video.thumbnail)}" alt="" />` : `<div style="width:86px;aspect-ratio:16/9;border-radius:6px;background:#1b2432"></div>`}
      <div class="t">
        <div class="vt">${escapeHtml(video.title)}</div>
        <div class="vm">Published ${new Date(video.publishedAt).toLocaleDateString("en-US", {
          month: "short",
          day: "numeric",
          year: "numeric",
        })}${lastChecked ? ` · checked ${new Date(lastChecked).toLocaleDateString("en-US", { month: "short", day: "numeric" })}` : ""}</div>
      </div>
    </div>
    <button class="ghost" data-act="thumbs">See similar thumbnails ↗</button>
    <div class="sect">
      <div class="sect-head">
        <span class="sect-title">Changes</span>
        <span class="grow" style="flex:1"></span>
        <span class="seg">
          <button class="${changeFilter === "newest" ? "on" : ""}" data-changes="newest">Newest</button>
          <button class="${changeFilter === "all" ? "on" : ""}" data-changes="all">All changes</button>
        </span>
      </div>
      ${
        shown.length
          ? shown.map(changeRow).join("")
          : `<div class="empty">No thumbnail or title edits recorded yet. PerfectIQ saves a snapshot each time you open this video, then shows the before and after here.</div>`
      }
    </div>
  `;
}

function renderOverviewTab(data: VideoPanelData): string {
  const { video, channel, baseline } = data;
  const ageDays = Math.max(0, (Date.now() - new Date(video.publishedAt).getTime()) / 864e5);
  const keyword = inferKeyword(video.title);
  const metadata = analyzeMetadata({
    title: video.title,
    description: video.description,
    tags: video.tags,
    keyword,
  });
  const rows: [string, string][] = [
    ["Views", compact(video.views)],
    ["Likes", compact(video.likes)],
    ["Comments", compact(video.comments)],
    ["Engagement rate", `${video.engagementRate.toFixed(2)}%`],
    ["Views per hour", compact(video.viewsPerHour)],
    ["PerfectIQ score", `${video.score}/100`],
    ["Est. revenue", money(video.estRevenue)],
    ["Age", `${ageDays < 1 ? "<1" : Math.round(ageDays)} days`],
  ];

  const advice: string[] = [];
  const fixes = metadata.checks.filter((check) => check.status !== "pass");
  if (fixes.length) advice.push(...fixes.slice(0, 3).map((check) => `${check.label}: ${check.detail}`));
  if (video.engagementRate < 2) advice.push("Engagement is under 2% — add one explicit comment prompt near the start.");
  if (baseline && baseline.medianViews && video.views < baseline.medianViews * 0.5)
    advice.push("This video is below half the recent channel median. Review its packaging before promoting it.");
  if (!fixes.length && video.engagementRate >= 2) advice.push("Metadata checks pass and engagement is above 2%. Reuse this title structure for the next upload.");

  return `
    <div class="data-note">${video.source === "live" ? "Public metrics" : "Demo metrics"} · Metadata score ${metadata.score}/100 (${metadata.grade}) · target “${escapeHtml(keyword || "not detected")}”</div>
    <div class="chartbox" style="padding:11px 12px">
      <div class="scorewrap">
        <span class="mut" style="font-size:10px;letter-spacing:.06em">SCORE</span>
        <div class="track"><i style="width:${Math.max(4, Math.min(100, video.score))}%"></i></div>
        <strong style="font-size:12px">${video.score}</strong>
      </div>
    </div>
    ${rows.map(([k, v]) => `<div class="kv"><span>${k}</span><strong>${v}</strong></div>`).join("")}
    <div class="sect">
      <div class="sect-head"><span class="sect-title">What to fix</span></div>
      <ul class="advice">${advice.slice(0, 4).map((a) => `<li>${escapeHtml(a)}</li>`).join("")}</ul>
    </div>
    <div class="sect">
      <div class="sect-head"><span class="sect-title">Metadata checklist</span><span class="grow" style="flex:1"></span><span class="mut">${metadata.checks.filter((check) => check.status === "pass").length}/${metadata.checks.length} passed</span></div>
      <div class="checks">
        ${metadata.checks.map((check) => `<div class="check ${check.status}">
          <span class="check-mark">${check.status === "pass" ? "✓" : check.status === "warn" ? "!" : "×"}</span>
          <div><div class="check-label">${escapeHtml(check.label)}</div><div class="check-detail">${escapeHtml(check.detail)}</div></div>
        </div>`).join("")}
      </div>
    </div>
    <div class="baseline-note">CTR, retention, watch time and private subscriber history are not available from the public YouTube API. Revenue and the curve are estimates.</div>
    ${channel ? `<button class="ghost" data-act="channel">Open channel stats →</button>` : ""}
    <button class="ghost" data-act="studio">Open in PerfectIQ studio →</button>
  `;
}

function renderKeywordsTab(data: VideoPanelData): string {
  const keyword = inferKeyword(data.video.title) || data.video.title;
  const report = keywordReport;
  if (keywordBusy && !report) {
    return `
      <div class="data-note">Target keyword inferred from this title: “${escapeHtml(keyword)}”</div>
      <div class="empty">Researching demand, competition and related terms…</div>`;
  }
  if (!report) {
    return `
      <div class="data-note">Target keyword inferred from this title: “${escapeHtml(keyword)}”</div>
      ${keywordError ? `<div class="empty">${escapeHtml(keywordError)}</div>` : `<div class="empty">See demand, competition and related terms for this video's topic.</div>`}
      <button class="primary" data-act="kw-load" ${keywordBusy ? "disabled" : ""}>Research this keyword</button>
      <div class="ai-note">Volume and competition are PerfectIQ estimates derived from public search results, not YouTube Analytics.</div>
      <button class="link" data-act="kw-site">Open keyword research in PerfectIQ ↗</button>`;
  }
  const related = report.related ?? [];
  const tags = data.video.tags ?? [];
  return `
    <div class="data-note">Target “${escapeHtml(report.keyword)}” · ${compact(report.totalResults)} competing results · updated ${new Date(report.updatedAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</div>
    <div class="kw-tiles">
      <div class="kw-tile"><span>Volume</span><strong>${compact(report.volume)}</strong></div>
      <div class="kw-tile"><span>Competition</span><strong>${Math.round(report.competition)}</strong></div>
      <div class="kw-tile"><span>Opportunity</span><strong>${Math.round(report.opportunity)}</strong></div>
    </div>
    <div class="sect">
      <div class="sect-head"><span class="sect-title">Related keywords</span><span style="flex:1"></span><span class="mut">${related.length}</span></div>
      <div class="kw-list">
        ${related.slice(0, 8).map((term) => {
          const tone = term.opportunity >= 65 ? "" : term.opportunity >= 45 ? "mid" : "low";
          return `<div class="kw-row">
            <div><div class="term">${escapeHtml(term.term)}</div><div class="kw-bar ${tone}"><i style="width:${Math.max(3, Math.min(100, term.opportunity))}%"></i></div></div>
            <b class="mut">${Math.round(term.opportunity)}</b>
          </div>`;
        }).join("") || `<div class="empty">No related terms returned.</div>`}
      </div>
    </div>
    ${tags.length ? `<div class="sect"><div class="sect-head"><span class="sect-title">Tags on this video</span><span style="flex:1"></span><span class="mut">${tags.length}</span></div><div class="ai-note">${tags.slice(0, 12).map(escapeHtml).join(" · ")}</div></div>` : ""}
    <div class="ai-note">Volume, competition and opportunity are estimates from public search results. They are not YouTube Analytics data.</div>
    <button class="ghost" data-act="kw-load" ${keywordBusy ? "disabled" : ""}>Refresh keyword data</button>
    <button class="link" data-act="kw-site">Open keyword research in PerfectIQ ↗</button>`;
}

async function loadKeywords(): Promise<void> {
  if (!current || keywordBusy) return;
  const keyword = inferKeyword(current.video.title) || current.video.title;
  if (!keyword.trim()) return;
  if (keywordReport && keywordKey === keyword) return;
  keywordBusy = true;
  keywordError = "";
  renderPanel();
  try {
    const report = await send<KeywordReport>({ type: "piq:api", method: "keywords", q: keyword });
    if (!current) return;
    if ((inferKeyword(current.video.title) || current.video.title) !== keyword) return;
    if (!report || typeof report.volume !== "number") {
      throw new Error("PerfectIQ returned an incomplete keyword report.");
    }
    keywordReport = report;
    keywordKey = keyword;
  } catch (error) {
    keywordError = isExtensionContextLost(error)
      ? "Reload this page to reconnect PerfectIQ."
      : /unknown method/i.test(error instanceof Error ? error.message : "")
        ? "Keyword research is unavailable in this build. Update the extension."
        : friendly(error, "Could not load keyword data.");
  } finally {
    keywordBusy = false;
    renderPanel();
  }
}

function renderCoachTab(data: VideoPanelData): string {
  const actions = coachResult?.actions ?? [];
  return `
    <div class="data-note">${data.video.source === "live" ? "Based on this video's public metrics" : "Based on demo metrics · sample data"}</div>
    ${
      coachBusy
        ? `<div class="empty">Building ranked actions from the score, pace, channel baseline and metadata…</div>`
        : coachResult
        ? `<p class="coach-summary">${escapeHtml(coachResult.summary)}</p>
           <div class="coach-actions">
             ${actions.map((action, index) => `
               <article class="coach-action">
                 <span class="coach-action-rank">${index + 1}</span>
                 <div class="coach-action-head">
                   <h3>${escapeHtml(action.title)}</h3>
                   <span class="coach-priority ${escapeHtml(action.priority)}">${escapeHtml(action.priority)}</span>
                 </div>
                 <p>${escapeHtml(action.detail)}</p>
                 <div class="coach-evidence">${escapeHtml(action.evidence)}</div>
               </article>`).join("")}
           </div>`
        : `<div class="empty">Get ranked, evidence-backed actions for this video from its public metrics, recent-channel baseline and metadata checks.</div>`
    }
    ${coachResult && !coachBusy ? `<div class="ai-note">${coachResult.source === "ai" ? "Written by Gemini with your configured key." : "Built locally by PerfectIQ. Add a Gemini key in settings for model-written coaching."}</div>` : ""}
    ${coachError ? `<div class="empty err">${escapeHtml(coachError)}</div>` : ""}
    <button class="primary" data-act="coach" ${coachBusy ? "disabled" : ""}>${
      coachBusy ? "Thinking…" : coachResult ? "Generate again" : "Ask the AI coach"
    }</button>
    <div class="ai-note">Actions use supplied public metrics only. CTR, retention and watch time are not inferred.</div>
    <button class="link" data-act="coach-site">Open AI Coach in PerfectIQ ↗</button>
  `;
}

function renderPanel() {
  if (!current) return;
  const root = ensurePanel();
  dockPanel();
  const panel = root.querySelector(".panel") as HTMLElement;
  const data = current;
  panel.hidden = hidden;
  panel.classList.toggle("collapsed", collapsed);

  const body =
    panelTab === "views"
      ? renderViewsTab(data)
      :     panelTab === "overview"
      ? renderOverviewTab(data)
      : panelTab === "keywords"
      ? renderKeywordsTab(data)
      : renderCoachTab(data);

  const score = Math.round(data.video.score);
  const grade = score >= 80 ? "Excellent" : score >= 65 ? "Strong" : score >= 45 ? "Average" : "Needs work";
  const outlier = data.baseline && data.baseline.medianViews > 0
    ? `${(data.video.views / data.baseline.medianViews).toFixed(1)}× recent-channel median`
    : "no channel baseline yet";

  panel.innerHTML = `
    <div class="head">
      <span class="piql" style="width:22px;height:22px" title="PerfectIQ ${grade} · ${outlier}">IQ</span>
      <div class="tabs" role="tablist" aria-label="PerfectIQ panels">
        ${(
          [
            ["views", "Views"],
            ["overview", "Overview"],
            ["keywords", "Keywords"],
            ["coach", "AI Coach"],
          ] as const
        )
          .map(
            ([id, label]) =>
              `<button class="tab ${panelTab === id ? "active" : ""}" data-tab="${id}" role="tab" id="piq-tab-${id}" aria-selected="${panelTab === id}" aria-controls="piq-tab-body" tabindex="${panelTab === id ? "0" : "-1"}">${label}</button>`
          )
          .join("")}
      </div>
      <button class="iconb" data-act="collapse" title="Collapse">${collapsed ? "+" : "–"}</button>
      <button class="iconb" data-act="hide" title="Hide">×</button>
    </div>
    <div class="hero">
      ${scoreRing(score)}
      <div class="hero-txt">
        <div class="hero-label">PerfectIQ score</div>
        <div class="hero-sub ${score >= 65 ? "" : score >= 45 ? "mid" : "low"}">${grade} · ${escapeHtml(outlier)}</div>
        <div class="hero-meta">
          ${data.channel ? `<span><b>${compact(data.channel.subscribers)}</b> subscribers</span><span><b>${compact(data.channel.views)}</b> channel views</span>` : ""}
          <span><b>${money(data.channel ? data.channel.estimatedMonthlyRevenue : data.video.estRevenue)}</b> est. monthly</span>
        </div>
      </div>
    </div>
    <div class="body" id="piq-tab-body" role="tabpanel" aria-labelledby="piq-tab-${panelTab}">${body}</div>
    <div class="foot">
      <button class="link" data-act="timeline">View full timeline (${data.changes.length})</button>
      <span style="display:inline-flex;align-items:center;gap:8px">
        ${latestVersion ? `<button class="link" data-act="update">Update v${latestVersion} ↗</button>` : ""}
        <span class="mut" style="font-size:10px">Score ${score}</span>
      </span>
    </div>
  `;

  panel.querySelectorAll<HTMLElement>("[data-tab]").forEach((button) => {
    button.addEventListener("click", () => {
      panelTab = (button.dataset.tab as typeof panelTab) ?? "views";
      renderPanel();
      if (panelTab === "keywords" && !keywordReport && !keywordBusy) void loadKeywords();
    });
  });

  panel.querySelector<HTMLElement>(".tabs")?.addEventListener("keydown", (event) => {
    const order = ["views", "overview", "keywords", "coach"] as const;
    const keys = ["ArrowRight", "ArrowLeft", "Home", "End"];
    if (!keys.includes(event.key)) return;
    event.preventDefault();
    const index = order.indexOf(panelTab);
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
        ? order.length - 1
        : event.key === "ArrowRight"
        ? (index + 1) % order.length
        : (index - 1 + order.length) % order.length;
    panelTab = order[next]!;
    renderPanel();
    panel.querySelector<HTMLElement>(`#piq-tab-${panelTab}`)?.focus();
    if (panelTab === "keywords" && !keywordReport && !keywordBusy) void loadKeywords();
  });

  panel.querySelectorAll<HTMLElement>("[data-range]").forEach((button) => {
    button.addEventListener("click", () => {
      range = (button.dataset.range as typeof range) ?? "7d";
      renderPanel();
    });
  });

  panel.querySelector("[data-act='collapse']")?.addEventListener("click", () => {
    collapsed = !collapsed;
    renderPanel();
  });
  panel.querySelector("[data-act='hide']")?.addEventListener("click", () => {
    hidden = true;
    panel.hidden = true;
  });
  panel.querySelectorAll("[data-act='studio']").forEach((el) =>
    el.addEventListener("click", () => openStudio("dashboard"))
  );
  panel.querySelector("[data-act='channel']")?.addEventListener("click", () => {
    if (data.channel) openChannelStats(data.channel, []);
  });
  panel.querySelector("[data-act='thumbs']")?.addEventListener("click", () => openStudio("thumbnails"));
  panel.querySelector("[data-act='vph']")?.addEventListener("click", () => {
    showVphTip = !showVphTip;
    renderPanel();
  });
  panel.querySelector("[data-act='outlier']")?.addEventListener("click", () => {
    showOutlierTip = !showOutlierTip;
    renderPanel();
  });
  panel.querySelectorAll<HTMLElement>("[data-changes]").forEach((button) => {
    button.addEventListener("click", () => {
      changeFilter = button.dataset.changes === "all" ? "all" : "newest";
      renderPanel();
    });
  });
  panel.querySelector("[data-act='timeline']")?.addEventListener("click", () => {
    panelTab = "views";
    changeFilter = "all";
    renderPanel();
  });
  panel.querySelectorAll("[data-act='kw-load']").forEach((el) =>
    el.addEventListener("click", () => void loadKeywords())
  );
  panel.querySelector("[data-act='kw-site']")?.addEventListener("click", () => openWeb("keywords"));
  panel.querySelector("[data-act='update']")?.addEventListener("click", () =>
    window.open(DOWNLOAD_PAGE, "_blank", "noopener,noreferrer")
  );
  panel.querySelector("[data-act='coach']")?.addEventListener("click", () => void runCoach());
  panel.querySelector("[data-act='coach-site']")?.addEventListener("click", () => openWeb("coach"));
}

/** Open one of PerfectIQ's own pages, from a content-script panel. */
function openWeb(route: string): void {
  try {
    chrome.runtime.sendMessage({ type: "piq:open-panel", route });
  } catch {
    window.open(chrome.runtime.getURL(`panel.html#/${route}`), "_blank", "noopener");
  }
}

async function runCoach() {
  if (!current || coachBusy) return;
  coachBusy = true;
  coachError = "";
  renderPanel();
  const video = current.video;
  const input = {
    title: video.title,
    channelTitle: current.channel?.title ?? video.channelTitle,
    views: video.views,
    likes: video.likes,
    comments: video.comments,
    engagementRate: video.engagementRate,
    viewsPerHour: video.viewsPerHour,
    score: video.score,
    ageDays: Math.max(0, (Date.now() - new Date(video.publishedAt).getTime()) / 864e5),
    tags: video.tags,
    outlier: current.baseline?.medianViews ? video.views / current.baseline.medianViews : undefined,
  };
  try {
    const result = await send<CoachActionResult>({ type: "piq:api", method: "coach", ...input });
    if (!result || !Array.isArray(result.actions) || typeof result.summary !== "string") {
      throw new Error("PerfectIQ returned an incomplete coach response.");
    }
    coachResult = result;
  } catch (error) {
    // The coach must never dead-end: fall back to the deterministic local
    // action set for any transport or provider failure.
    try {
      coachResult = buildCoachActions(input);
      coachError = "";
    } catch {
      coachError = error instanceof Error ? error.message : "The AI coach could not answer.";
    }
  } finally {
    coachBusy = false;
    renderPanel();
  }
}

/* ------------------------------------------------------------------ */
/* Data loading + routing                                              */
/* ------------------------------------------------------------------ */

function clearVideoUi() {
  panelHost?.remove();
  panelHost = null;
  panelShadow = null;
  removeShortsScorecard();
  removeTranscriptTools();
  current = null;
  coachResult = null;
  coachError = "";
  keywordReport = null;
  keywordKey = "";
  keywordBusy = false;
  keywordError = "";
  showVphTip = false;
  showOutlierTip = false;
}

function teardown() {
  document.getElementById("piq-stats-btn")?.remove();
  cardHost?.remove();
  cardHost = null;
  cardShadow = null;
  clearVideoUi();
}

async function refresh(force = false) {
  const ctx = context();
  if (!ctx) {
    teardown();
    lastKey = "";
    lastPageUrl = location.href;
    return;
  }

  const key = `${ctx.kind}:${location.href}`;
  if (!force && key === lastKey) return;
  lastKey = key;
  lastPageUrl = location.href;

  if (disconnected) {
    if (ctx.kind === "channel") {
      channelClosed = false;
      ensureCard();
      cardOffline();
      mountCard();
    } else if (ctx.kind === "watch") {
      panelOffline();
    }
    return;
  }

  if (ctx.kind === "channel") {
    clearVideoUi();
    channelClosed = false;
    channelCollapsed = false;
    ensureCard();
    cardState("Loading channel stats…");
    setTimeout(() => {
      if (context()?.kind === "channel") mountCard();
    }, 0);
    try {
      const data = await send<ChannelPanelData>({ type: "piq:api", method: "channelPanel", q: ctx.query });
      if (key !== lastKey) return;
      lastChannelData = data;
      renderChannelCard(data);
    } catch (error) {
      if (key !== lastKey) return;
      if (isExtensionContextLost(error)) {
        cardOffline();
        mountCard();
        return;
      }
      if (/unknown method/i.test(error instanceof Error ? error.message : "")) {
        const channel = await send<Channel>({ type: "piq:api", method: "channel", q: ctx.query });
        const result = await send<{ videos: Video[] }>({
          type: "piq:api",
          method: "videos",
          id: channel.id,
        });
        if (key !== lastKey) return;
        lastChannelData = {
          channel,
          videos: result.videos,
          similar: [],
          metrics: {
            views7d: null,
            views7dDelta: null,
            subsDelta: null,
            avgVideoLengthSeconds: 0,
            uploadsPerWeek: 0,
            uploads7d: 0,
            medianViews: 0,
            engagementRate: 0,
            hasHistory: false,
            history: [],
          },
        };
        renderChannelFallback(channel, result.videos);
      } else {
        cardState(friendly(error, "Could not load channel stats."), true);
      }
    }
    mountCard();
    mountChannelStatsButton();
    if (requestAnimationFrame) requestAnimationFrame(() => mountCard());
    return;
  }

  clearVideoUi();
  hidden = false;
  coachResult = null;
  coachError = "";
  showVphTip = false;
  showOutlierTip = false;
  mountTranscriptTools(ctx.videoId);

  if (ctx.kind === "shorts") {
    mountShortsScorecard(ctx.videoId);
    return;
  }

  panelState("Loading video analytics…");
  try {
    const data = await send<VideoPanelData>({ type: "piq:api", method: "videoPanel", videoId: ctx.videoId });
    if (key !== lastKey) return;
    current = data;
    renderPanel();
  } catch (error) {
    if (key !== lastKey) return;
    if (isExtensionContextLost(error)) {
      panelOffline();
      return;
    }
    if (/unknown method/i.test(error instanceof Error ? error.message : "")) {
      try {
        const core = await send<Pick<VideoPanelData, "video" | "channel">>({
          type: "piq:api",
          method: "watch",
          videoId: ctx.videoId,
        });
        if (key !== lastKey) return;
        current = { video: core.video, channel: core.channel ?? null, history: [], changes: [] };
        renderPanel();
        return;
      } catch {
        // Show the original worker error below.
      }
    }
    current = null;
    recordDiagnosticError("videoPanel", error);
    panelState(friendly(error, "Could not load video analytics."), true);
  }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "piq:open-coach") {
    const ctx = context();
    if (!ctx || ctx.kind !== "watch") {
      sendResponse({ error: "Open a YouTube video first." });
      return;
    }
    if (!current) {
      sendResponse({ error: "Video insights are still loading. Try again in a moment." });
      return;
    }
    collapsed = false;
    panelTab = "coach";
    renderPanel();
    if (!coachResult && !coachBusy) void runCoach();
    sendResponse({ data: true });
    return;
  }
  if (message?.type === "piq:diagnostics") {
    sendResponse({ data: buildDiagnosticReport() });
    return;
  }
  if (message?.type === "piq:open-filters") {
    openVideoFilters();
    sendResponse({ data: true });
    return;
  }
  if (message?.type === "piq:open-transcript") {
    const ctx = context();
    if (!ctx || ctx.kind === "channel") {
      sendResponse({ error: "Open a YouTube video or Short first." });
      return;
    }
    mountTranscriptTools(ctx.videoId);
    sendResponse({ data: true });
    return;
  }
  if (message?.type === "piq:open-shorts") {
    const ctx = context();
    if (!ctx || ctx.kind !== "shorts") {
      sendResponse({ error: "Open a YouTube Short first." });
      return;
    }
    mountShortsScorecard(ctx.videoId);
    void refreshShortsScorecard();
    sendResponse({ data: true });
    return;
  }
  if (message?.type === "piq:extract-media") {
    let media: PlayerMedia | null = null;
    for (const script of document.querySelectorAll<HTMLScriptElement>("script")) {
      media = parsePlayerResponseScript(script.textContent ?? "");
      if (media) break;
    }
    if (!media) {
      sendResponse({ error: "Start playback, then try the download again." });
      return;
    }
    sendResponse({ data: media });
  }
});

window.addEventListener("yt-navigate-finish", () => setTimeout(() => void refresh(true), 400));
window.addEventListener("yt-navigate-start", () => setTimeout(() => void refresh(true), 400));
window.addEventListener("hashchange", () => setTimeout(() => void refresh(true), 400));
window.addEventListener("popstate", () => setTimeout(() => void refresh(true), 400));

// Safety net: YouTube sometimes swaps the URL without firing an event. Slower
// cadence than before, paused in background tabs, and it only re-docks when the
// host actually lost its place so it never fights video playback.
setInterval(() => {
  if (document.hidden) return;
  if (location.href !== lastPageUrl) void refresh();
  syncFeedBadges();
  if (context()?.kind === "channel" && cardHost && !cardHost.parentElement) mountCard();
  if (panelHost && !panelHost.isConnected) dockPanel();
  if (context()?.kind === "channel") mountChannelStatsButton();
  else document.getElementById("piq-stats-btn")?.remove();
}, 2000);

window.addEventListener("resize", () => {
  if (panelHost) dockPanel();
}, { passive: true });

mountVideoFilters();
void checkForUpdate().then((info) => {
  if (!info?.updateAvailable) return;
  latestVersion = info.latest;
  if (current) renderPanel();
});
setTimeout(() => void refresh(true), 900);
