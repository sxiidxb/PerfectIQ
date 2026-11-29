import type { Snapshot, Video, VideoPanelData } from "../../shared/types";
import { buildShortsMetrics, shortTimeline } from "../../shared/shorts";
import type { ShortsMetrics } from "../../shared/shorts";

type ShortsPanelData = VideoPanelData & { cohort?: Video[] };
type ApiResponse<T> = { data?: T; error?: string };

const HOST_ID = "perfectiq-shorts-scorecard";
const DESKTOP_WIDTH = 1180;
const LIME = "#c9ff4a";

let host: HTMLElement | null = null;
let shadow: ShadowRoot | null = null;
let currentVideoId = "";
let currentData: ShortsPanelData | null = null;
let checkedAt = 0;
let collapsed = false;
let closed = false;
let busy = false;
let error = "";
let requestVersion = 0;
let placementObserver: MutationObserver | null = null;
let pendingRefresh: { videoId: string; promise: Promise<void> } | null = null;

const STYLE = `
  :host { all: initial; display: block; color-scheme: dark; }
  :host(.piq-docked) {
    position: fixed; top: 76px; left: 16px; width: 304px;
    max-height: calc(100vh - 92px); overflow: auto; z-index: 1000;
    scrollbar-width: thin; scrollbar-color: #3b4348 transparent;
  }
  :host(.piq-inline) {
    display: block; width: 100%; max-width: 680px;
    margin: 10px auto 18px;
  }
  :host(.piq-inline.piq-closed) {
    width: fit-content; max-width: 100%; margin: 8px 0 16px;
  }
  * { box-sizing: border-box; }
  [hidden] { display: none !important; }
  .wrap {
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, system-ui, sans-serif;
    color: #f3f5f2; font-size: 12px; line-height: 1.45;
    -webkit-font-smoothing: antialiased;
  }
  button, a { font: inherit; }
  button { cursor: pointer; }
  button:focus-visible, a:focus-visible {
    outline: 2px solid ${LIME}; outline-offset: 2px;
  }
  .card {
    overflow: hidden; border: 1px solid #343b3f; border-radius: 14px;
    background: #14181a; box-shadow: 0 16px 44px rgba(0,0,0,.34);
  }
  .head {
    display: flex; align-items: center; gap: 8px; min-height: 52px;
    padding: 9px 10px 9px 12px; border-bottom: 1px solid #2b3134;
    background: #191e20;
  }
  .logo {
    display: grid; place-items: center; flex: 0 0 27px; height: 27px;
    border-radius: 7px; background: ${LIME}; color: #10140c;
    font-size: 11px; font-weight: 900; letter-spacing: -.06em;
  }
  .brand { display: flex; flex: 1; min-width: 0; flex-direction: column; }
  .brand b { font-size: 12px; font-weight: 750; letter-spacing: -.02em; }
  .brand span { color: #929c9f; font-size: 9px; letter-spacing: .06em; text-transform: uppercase; }
  .icon {
    display: grid; place-items: center; flex: 0 0 27px; width: 27px; height: 27px;
    padding: 0; border: 1px solid transparent; border-radius: 7px;
    background: transparent; color: #aab3b5; font-size: 17px; line-height: 1;
  }
  .icon:hover:not(:disabled) { border-color: #3b4347; background: #242a2d; color: #fff; }
  .icon:disabled { cursor: default; opacity: .42; }
  .icon.refreshing { color: ${LIME}; }
  .icon.refreshing svg { animation: piq-spin .9s linear infinite; }
  .icon svg { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 1.8; }
  .body { padding: 12px; }
  .card.collapsed .body { display: none; }
  .source {
    display: flex; align-items: center; gap: 6px; margin-bottom: 12px;
    color: #aab3b5; font-size: 9.5px;
  }
  .source-dot { width: 6px; height: 6px; border-radius: 50%; background: ${LIME}; }
  .source.demo .source-dot { background: #929c9f; }
  .source strong { color: #e5e9e6; font-weight: 650; }
  .source .grow { flex: 1; }
  .source .refreshing { color: ${LIME}; }
  .hero { display: grid; grid-template-columns: minmax(0, 1fr) 116px; gap: 9px; }
  .views, .outlier {
    min-width: 0; padding: 11px 12px; border: 1px solid #30373a;
    border-radius: 11px; background: #1b2022;
  }
  .views > span, .outlier > span, .metric span, .date span {
    display: block; color: #98a2a5; font-size: 9.5px;
  }
  .views strong {
    display: block; margin-top: 2px; font-size: 29px; font-weight: 720;
    line-height: 1.15; letter-spacing: -.045em; font-variant-numeric: tabular-nums;
  }
  .outlier { border-color: rgba(201,255,74,.24); background: rgba(201,255,74,.055); }
  .outlier strong {
    display: block; margin-top: 2px; color: ${LIME}; font-size: 23px;
    font-weight: 720; line-height: 1.15; letter-spacing: -.035em;
  }
  .outlier small { display: block; margin-top: 4px; color: #aeb7a4; font-size: 8.5px; line-height: 1.3; }
  .score-card {
    display: flex; align-items: center; gap: 11px; margin-top: 9px;
    padding: 11px 12px; border: 1px solid #30373a; border-radius: 11px;
    background: #1b2022;
  }
  .score-ring {
    display: grid; place-items: center; flex: 0 0 58px; width: 58px; height: 58px;
    border-radius: 50%; background: conic-gradient(${LIME} var(--score), #343b3e 0);
  }
  .score-ring > div {
    display: flex; align-items: baseline; justify-content: center;
    width: 46px; height: 46px; padding-top: 11px; border-radius: 50%;
    background: #1b2022;
  }
  .score-ring strong { font-size: 21px; font-weight: 750; letter-spacing: -.04em; }
  .score-ring span { margin-left: 1px; color: #8f999c; font-size: 8px; }
  .score-copy { min-width: 0; }
  .score-copy > span { color: #98a2a5; font-size: 9.5px; }
  .score-copy b { display: block; margin: 1px 0 2px; font-size: 12px; font-weight: 680; }
  .score-copy small { display: block; color: #8f999c; font-size: 9px; line-height: 1.35; }
  .metrics { display: grid; grid-template-columns: 1fr 1fr; gap: 9px; margin-top: 9px; }
  .metric { min-width: 0; padding: 10px 11px; border: 1px solid #30373a; border-radius: 10px; }
  .metric strong {
    display: block; margin: 2px 0; font-size: 18px; font-weight: 680;
    letter-spacing: -.025em; font-variant-numeric: tabular-nums;
  }
  .metric small { display: block; color: #8f999c; font-size: 8.5px; line-height: 1.35; }
  .baseline {
    margin-top: 9px; padding: 9px 10px; border-left: 2px solid ${LIME};
    border-radius: 0 8px 8px 0; background: rgba(201,255,74,.055);
  }
  .baseline b { display: block; color: #dfe7d7; font-size: 9.5px; font-weight: 650; }
  .baseline span { display: block; margin-top: 1px; color: #a4ada5; font-size: 9px; line-height: 1.4; }
  .section { margin-top: 12px; padding-top: 11px; border-top: 1px solid #2b3134; }
  .section-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .section-head b { font-size: 10px; font-weight: 650; }
  .section-head span { color: #8f999c; font-size: 8.5px; }
  .timeline { display: block; width: 100%; height: auto; margin-top: 6px; overflow: visible; }
  .chart-axis { display: flex; justify-content: space-between; margin-top: -2px; color: #8f999c; font-size: 8px; }
  .timeline-note { margin: 5px 0 0; color: #8f999c; font-size: 8.5px; }
  .timeline-wait {
    margin-top: 10px; padding: 9px 10px; border: 1px dashed #363e41;
    border-radius: 8px; color: #98a2a5; font-size: 9px;
  }
  .dates { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 12px; }
  .date { min-width: 0; }
  .date strong { display: block; margin-top: 2px; color: #dfe4e1; font-size: 9.5px; font-weight: 550; }
  .channel {
    display: flex; align-items: center; gap: 8px; margin-top: 12px;
    padding: 9px 10px; border: 1px solid #343c3f; border-radius: 9px;
    color: #e7ebe8; text-decoration: none; background: #202628;
  }
  .channel:hover { border-color: rgba(201,255,74,.45); background: #252d2b; }
  .channel .channel-mark {
    display: grid; place-items: center; flex: 0 0 23px; height: 23px;
    border-radius: 50%; background: #343d3f; color: ${LIME}; font-size: 10px; font-weight: 750;
  }
  .channel .channel-name { overflow: hidden; flex: 1; text-overflow: ellipsis; white-space: nowrap; font-size: 10px; }
  .channel .arrow { color: ${LIME}; font-size: 13px; }
  .foot { margin: 10px 1px 0; color: #7f898c; font-size: 8.5px; line-height: 1.45; }
  .demo-note { margin: 8px 0 0; color: #b5bdb9; font-size: 9px; line-height: 1.4; }
  .error-banner {
    margin-bottom: 10px; padding: 8px 9px; border: 1px solid rgba(255,143,153,.24);
    border-radius: 8px; background: rgba(255,143,153,.07); color: #ffb4bb;
    font-size: 9px; line-height: 1.4;
  }
  .state { padding: 16px 8px 10px; text-align: center; }
  .state-mark {
    display: grid; place-items: center; width: 32px; height: 32px; margin: 0 auto 9px;
    border: 1px solid #3c4548; border-radius: 50%; color: ${LIME}; font-size: 15px;
  }
  .state h2 { margin: 0; font-size: 13px; font-weight: 650; }
  .state p { margin: 6px auto 12px; max-width: 240px; color: #9da6a8; font-size: 10px; }
  .retry {
    padding: 7px 12px; border: 0; border-radius: 8px;
    background: ${LIME}; color: #11150d; font-size: 10px; font-weight: 700;
  }
  .show {
    display: inline-flex; align-items: center; gap: 7px; padding: 7px 10px;
    border: 1px solid #3a4346; border-radius: 9px; background: #191e20;
    color: #e9ede9; box-shadow: 0 8px 24px rgba(0,0,0,.24); font-size: 10px; font-weight: 600;
  }
  .show:hover { border-color: ${LIME}; }
  .show .logo { width: 20px; height: 20px; flex-basis: 20px; border-radius: 5px; font-size: 8px; }
  .loading-line {
    height: 10px; margin-top: 10px; overflow: hidden; border-radius: 5px;
    background: #242b2e;
  }
  .loading-line::after {
    display: block; width: 42%; height: 100%; border-radius: inherit;
    background: linear-gradient(90deg, transparent, rgba(201,255,74,.24), transparent);
    animation: piq-slide 1.2s ease-in-out infinite; content: "";
  }
  @keyframes piq-spin { to { transform: rotate(360deg); } }
  @keyframes piq-slide { from { transform: translateX(-110%); } to { transform: translateX(340%); } }
  @media (max-width: 420px) {
    .body { padding: 10px; }
    .hero { grid-template-columns: minmax(0, 1fr) 108px; }
    .views, .outlier { padding: 10px; }
    .views strong { font-size: 26px; }
    .dates { grid-template-columns: 1fr; gap: 7px; }
  }
  @media (prefers-reduced-motion: reduce) {
    .icon.refreshing svg, .loading-line::after { animation: none; }
  }
`;

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function compact(value: unknown): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  if (Math.abs(value) < 10_000) return new Intl.NumberFormat("en-US").format(Math.round(value));
  return new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(value);
}

function formatVph(value: number): string {
  if (!Number.isFinite(value)) return "—";
  if (Math.abs(value) >= 10_000) return compact(value);
  if (Math.abs(value) >= 100) return Math.round(value).toLocaleString("en-US");
  return value.toFixed(1);
}

function formatPercent(value: number): string {
  return Number.isFinite(value) ? `${value.toFixed(2)}%` : "—";
}

function formatDate(value: string | number, withTime = false): string {
  const at = typeof value === "number" ? value : Date.parse(value);
  if (!Number.isFinite(at)) return "Not available";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    ...(withTime ? { hour: "numeric", minute: "2-digit" } : {}),
  }).format(at);
}

function routeVideoId(): string | null {
  if (!/^(www\.|m\.)?youtube\.com$/i.test(location.hostname)) return null;
  const match = location.pathname.match(/^\/shorts\/([A-Za-z0-9_-]+)(?:\/|$)/);
  return match?.[1] ?? null;
}

function send<T>(message: unknown): Promise<T> {
  return new Promise((resolve, reject) => {
    if (typeof chrome === "undefined" || !chrome.runtime?.sendMessage) {
      reject(new Error("PerfectIQ extension runtime is unavailable."));
      return;
    }
    try {
      chrome.runtime.sendMessage(message, (rawResponse: unknown) => {
        const response = rawResponse as ApiResponse<T> | undefined;
        const runtimeError = chrome.runtime.lastError;
        if (runtimeError) {
          reject(new Error(runtimeError.message || "PerfectIQ extension error."));
          return;
        }
        if (!response) {
          reject(new Error("PerfectIQ did not respond."));
          return;
        }
        if (response.error) {
          reject(new Error(response.error));
          return;
        }
        resolve(response.data as T);
      });
    } catch (cause) {
      reject(cause instanceof Error ? cause : new Error("PerfectIQ request failed."));
    }
  });
}

function inlinePlayerAnchor(): HTMLElement | null {
  const root = document.querySelector<HTMLElement>("ytd-shorts");
  if (!root) return null;
  const active =
    root.querySelector<HTMLElement>("ytd-reel-video-renderer[is-active]") ??
    root.querySelector<HTMLElement>("ytd-reel-video-renderer.is-active") ??
    root.querySelector<HTMLElement>("ytd-shorts-lockup-view-model[is-active]") ??
    root.querySelector<HTMLElement>("ytd-shorts-lockup-view-model.is-active");
  return (
    active?.querySelector<HTMLElement>("#player-container") ??
    root.querySelector<HTMLElement>("#player-container") ??
    active?.querySelector<HTMLElement>("ytd-player") ??
    root.querySelector<HTMLElement>("ytd-player") ??
    null
  );
}

function dockHost(): void {
  if (!host) return;
  const routeId = routeVideoId();
  if (!routeId || routeId !== currentVideoId) {
    host.remove();
    return;
  }
  const docked = !closed && window.innerWidth >= DESKTOP_WIDTH;
  host.classList.toggle("piq-docked", docked);
  host.classList.toggle("piq-inline", !docked);
  host.dataset.layout = docked ? "docked" : "inline";

  if (docked) {
    if (host.parentElement !== document.documentElement) document.documentElement.appendChild(host);
    return;
  }

  const anchor = inlinePlayerAnchor();
  if (anchor?.parentElement) {
    if (host.previousElementSibling !== anchor) anchor.insertAdjacentElement("afterend", host);
    return;
  }

  const root = document.querySelector<HTMLElement>("ytd-shorts");
  const container = root?.querySelector<HTMLElement>("#content") ?? root;
  if (container) {
    if (host.parentElement !== container) container.appendChild(host);
  } else if (host.parentElement !== document.body) {
    document.body.appendChild(host);
  }
}

function ensureHost(): ShadowRoot {
  if (host && shadow) {
    dockHost();
    return shadow;
  }
  host = document.createElement("div");
  host.id = HOST_ID;
  host.dataset.perfectiq = "shorts-scorecard";
  shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = `
    <style>${STYLE}</style>
    <div class="wrap">
      <button class="show" type="button" data-action="show" hidden>
        <span class="logo" aria-hidden="true">IQ</span>
        <span>Show scorecard</span>
      </button>
      <section class="card" aria-label="PerfectIQ Shorts scorecard" hidden>
        <header class="head">
          <span class="logo" aria-hidden="true">IQ</span>
          <div class="brand"><b>PerfectIQ</b><span>Shorts scorecard</span></div>
          <button class="icon" type="button" data-action="refresh" title="Refresh public metrics" aria-label="Refresh public metrics">
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M16.5 7A7 7 0 1 0 17 12M16.5 3v4h-4" /></svg>
          </button>
          <button class="icon collapse" type="button" data-action="collapse" title="Collapse scorecard" aria-label="Collapse scorecard">−</button>
          <button class="icon" type="button" data-action="close" title="Close scorecard" aria-label="Close scorecard">×</button>
        </header>
        <div class="body"></div>
      </section>
    </div>
  `;
  shadow.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) return;
    const button = event.target.closest<HTMLButtonElement>("[data-action]");
    if (!button) return;
    event.preventDefault();
    event.stopPropagation();
    const action = button.dataset.action;
    if (action === "show") {
      closed = false;
      render();
      shadow?.querySelector<HTMLElement>(".card")?.focus({ preventScroll: true });
    } else if (action === "close") {
      closed = true;
      render();
      shadow?.querySelector<HTMLButtonElement>("[data-action='show']")?.focus({ preventScroll: true });
    } else if (action === "collapse") {
      collapsed = !collapsed;
      render();
      shadow?.querySelector<HTMLButtonElement>("[data-action='collapse']")?.focus({ preventScroll: true });
    } else if (action === "refresh") {
      void refreshShortsScorecard();
    }
  });
  window.addEventListener("resize", dockHost);
  placementObserver = new MutationObserver(() => dockHost());
  placementObserver.observe(document.documentElement, { childList: true, subtree: true });
  dockHost();
  return shadow;
}

function detachScorecard(): void {
  requestVersion += 1;
  pendingRefresh = null;
  busy = false;
  placementObserver?.disconnect();
  placementObserver = null;
  if (host) {
    window.removeEventListener("resize", dockHost);
    host.remove();
  }
  host = null;
  shadow = null;
  currentVideoId = "";
  currentData = null;
  checkedAt = 0;
  collapsed = false;
  error = "";
}

function timelineMarkup(points: Snapshot[]): string {
  if (points.length < 2) {
    return `<div class="timeline-wait">Measured timeline appears after 2 saved checks.</div>`;
  }
  const width = 280;
  const height = 96;
  const left = 3;
  const right = 30;
  const top = 7;
  const bottom = 12;
  const innerWidth = width - left - right;
  const innerHeight = height - top - bottom;
  const firstAt = points[0]!.at;
  const lastAt = points[points.length - 1]!.at;
  const span = Math.max(1, lastAt - firstAt);
  const max = Math.max(1, ...points.map((point) => point.views));
  const x = (at: number) => left + (innerWidth * (at - firstAt)) / span;
  const y = (views: number) => top + innerHeight - (innerHeight * views) / max;
  const line = points.map((point, index) => `${index ? "L" : "M"}${x(point.at).toFixed(1)},${y(point.views).toFixed(1)}`).join(" ");
  const grid = [0, 0.5, 1]
    .map((fraction) => {
      const gridY = top + innerHeight * (1 - fraction);
      const label = compact(max * fraction);
      return `<line x1="${left}" y1="${gridY.toFixed(1)}" x2="${left + innerWidth}" y2="${gridY.toFixed(1)}" stroke="#30373a" stroke-width="1" /><text x="${width - right + 5}" y="${(gridY + 3).toFixed(1)}" fill="#8f999c" font-size="8" font-family="system-ui, sans-serif">${label}</text>`;
    })
    .join("");
  const dots = points
    .map(
      (point) =>
        `<circle cx="${x(point.at).toFixed(1)}" cy="${y(point.views).toFixed(1)}" r="3" fill="${LIME}" stroke="#14181a" stroke-width="1.5"><title>${escapeHtml(formatDate(point.at, true))} · ${compact(point.views)} views</title></circle>`
    )
    .join("");
  return `
    <section class="section" aria-labelledby="piq-shorts-timeline-title">
      <div class="section-head">
        <b id="piq-shorts-timeline-title">Measured timeline</b>
        <span>${points.length} saved checks</span>
      </div>
      <svg class="timeline" viewBox="0 0 ${width} ${height}" role="img" aria-label="Measured public views from ${points.length} saved snapshots">
        ${grid}
        <path d="${line}" fill="none" stroke="${LIME}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
        ${dots}
      </svg>
      <div class="chart-axis"><span>${escapeHtml(formatDate(firstAt))}</span><span>${escapeHtml(formatDate(lastAt))}</span></div>
      <p class="timeline-note">Saved observations only · no projected points</p>
    </section>
  `;
}

function channelHref(data: ShortsPanelData): string {
  const id = data.channel?.id || data.video.channelId;
  if (!id) return "";
  try {
    return `https://www.youtube.com/channel/${encodeURIComponent(id)}`;
  } catch {
    return "";
  }
}

function dataMarkup(data: ShortsPanelData): string {
  const metrics: ShortsMetrics = buildShortsMetrics(data.video, data.cohort ?? [], data.history);
  const timeline = shortTimeline(data.history);
  const href = channelHref(data);
  const channelTitle = data.channel?.title || data.video.channelTitle || "Open channel";
  const demo = data.video.source !== "live";
  const scoreStyle = `--score:${Math.max(0, Math.min(100, metrics.score))}%`;
  const baselineTitle = metrics.sampleMeasured ? "Median cohort sample" : "Baseline is building";
  const baselineDetail = metrics.sampleMeasured
    ? `${metrics.cohortSize} comparable channel Short${metrics.cohortSize === 1 ? "" : "s"} · Outlier uses this cohort's median public views.`
    : `${metrics.cohortSize}/3 comparable channel Shorts · at least 3 are needed for a measured baseline.`;
  return `
    ${error ? `<div class="error-banner" role="status">${escapeHtml(error)} Showing the last loaded metrics.</div>` : ""}
    <div class="source ${demo ? "demo" : ""}">
      <span class="source-dot" aria-hidden="true"></span>
      <strong>${demo ? "Demo public metrics" : "Live public metrics"}</strong>
      <span class="grow"></span>
      ${busy ? `<span class="refreshing">Refreshing…</span>` : ""}
    </div>
    <div class="hero">
      <div class="views"><span>Public views</span><strong>${compact(metrics.views)}</strong></div>
      <div class="outlier">
        <span>Outlier</span>
        <strong>${metrics.cohortSize ? `${metrics.outlier.toFixed(1)}×` : "—"}</strong>
        <small>vs channel Shorts median${metrics.sampleMeasured ? "" : " · provisional"}</small>
      </div>
    </div>
    <div class="score-card">
      <div class="score-ring" style="${scoreStyle}" role="img" aria-label="PerfectIQ Shorts score ${metrics.score} out of 100">
        <div><strong>${metrics.score}</strong><span>/100</span></div>
      </div>
      <div class="score-copy">
        <span>PerfectIQ score</span>
        <b>${metrics.sampleMeasured ? "Public-metric score" : "Provisional score"}</b>
        <small>Outlier, VPH and public engagement</small>
      </div>
    </div>
    <div class="metrics">
      <div class="metric">
        <span>Views per hour</span><strong>${formatVph(metrics.viewsPerHour)}</strong>
        <small>Public views since publication</small>
      </div>
      <div class="metric">
        <span>Public engagement</span><strong>${formatPercent(metrics.engagementRate)}</strong>
        <small>Likes + comments ÷ views</small>
      </div>
    </div>
    <div class="baseline"><b>${baselineTitle}</b><span>${escapeHtml(baselineDetail)}</span></div>
    ${timelineMarkup(timeline)}
    <div class="dates">
      <div class="date"><span>Published</span><strong>${escapeHtml(formatDate(data.video.publishedAt))}</strong></div>
      <div class="date"><span>Last checked</span><strong>${escapeHtml(formatDate(checkedAt, true))}</strong></div>
    </div>
    ${href ? `<a class="channel" href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer"><span class="channel-mark" aria-hidden="true">▶</span><span class="channel-name">${escapeHtml(channelTitle)}</span><span class="arrow" aria-hidden="true">↗</span></a>` : ""}
    <p class="foot">Public metrics only. Retention, CTR and watch time are not available here and are not estimated.</p>
    ${demo ? `<p class="demo-note">Sample data from PerfectIQ demo mode, not this Short's live metrics.</p>` : ""}
  `;
}

function stateMarkup(): string {
  if (error) {
    return `
      <div class="state">
        <span class="state-mark" aria-hidden="true">!</span>
        <h2>Shorts metrics unavailable</h2>
        <p>${escapeHtml(error)}</p>
        <button class="retry" type="button" data-action="refresh">Try again</button>
      </div>
    `;
  }
  return `
    <div class="state" role="status" aria-live="polite">
      <span class="state-mark" aria-hidden="true">IQ</span>
      <h2>Loading public metrics</h2>
      <p>Checking this Short and its channel cohort.</p>
      <div class="loading-line"></div>
      <div class="loading-line"></div>
      <div class="loading-line"></div>
    </div>
  `;
}

function render(): void {
  if (!host || !shadow) return;
  const root = shadow;
  const card = root.querySelector<HTMLElement>(".card");
  const show = root.querySelector<HTMLButtonElement>("[data-action='show']");
  const body = root.querySelector<HTMLElement>(".body");
  const refresh = root.querySelector<HTMLButtonElement>("[data-action='refresh']");
  const collapse = root.querySelector<HTMLButtonElement>("[data-action='collapse']");
  if (!card || !show || !body || !refresh || !collapse) return;
  card.hidden = closed;
  show.hidden = !closed;
  card.classList.toggle("collapsed", collapsed);
  card.tabIndex = -1;
  collapse.textContent = collapsed ? "+" : "−";
  collapse.title = collapsed ? "Expand scorecard" : "Collapse scorecard";
  collapse.setAttribute("aria-label", collapse.title);
  collapse.setAttribute("aria-expanded", String(!collapsed));
  refresh.disabled = busy;
  refresh.classList.toggle("refreshing", busy);
  refresh.setAttribute("aria-busy", String(busy));
  body.innerHTML = currentData ? dataMarkup(currentData) : stateMarkup();
  dockHost();
}

async function performRefresh(videoId: string, version: number): Promise<void> {
  busy = true;
  error = "";
  render();
  try {
    const data = await send<ShortsPanelData>({ type: "piq:api", method: "videoPanel", videoId });
    if (version !== requestVersion || videoId !== currentVideoId || routeVideoId() !== videoId) return;
    if (!data?.video || !Array.isArray(data.history)) throw new Error("PerfectIQ returned an incomplete Shorts response.");
    if (data.video.id && data.video.id !== videoId) throw new Error("PerfectIQ returned data for a different Short.");
    const video: Video = { ...data.video, id: videoId, isShort: true };
    const cohort = Array.isArray(data.cohort)
      ? data.cohort.filter((item): item is Video => Boolean(item) && typeof item === "object")
      : [];
    currentData = { ...data, video, history: data.history, cohort };
    checkedAt = Date.now();
  } catch (cause) {
    if (version !== requestVersion || videoId !== currentVideoId) return;
    error = cause instanceof Error && cause.message ? cause.message : "PerfectIQ could not load this Short.";
  } finally {
    if (version === requestVersion && videoId === currentVideoId) {
      busy = false;
      render();
    }
  }
}

export function mountShortsScorecard(videoId: string): void {
  if (typeof document === "undefined") return;
  const routeId = routeVideoId();
  const requestedId = videoId.trim();
  if (!routeId || (requestedId && requestedId !== routeId)) {
    detachScorecard();
    return;
  }
  const id = requestedId || routeId;
  if (!host || currentVideoId !== id) {
    detachScorecard();
    currentVideoId = id;
  }
  ensureHost();
  render();
  void refreshShortsScorecard();
}

export function refreshShortsScorecard(): Promise<void> {
  const routeId = routeVideoId();
  if (!routeId) {
    detachScorecard();
    return Promise.resolve();
  }
  if (!host || currentVideoId !== routeId) {
    mountShortsScorecard(routeId);
    return pendingRefresh?.promise ?? Promise.resolve();
  }
  if (pendingRefresh?.videoId === currentVideoId) return pendingRefresh.promise;
  const videoId = currentVideoId;
  const version = ++requestVersion;
  const pending: { videoId: string; promise: Promise<void> } = {
    videoId,
    promise: Promise.resolve(),
  };
  pending.promise = performRefresh(videoId, version).finally(() => {
    if (pendingRefresh === pending) pendingRefresh = null;
  });
  pendingRefresh = pending;
  return pending.promise;
}

export function removeShortsScorecard(): void {
  detachScorecard();
  closed = false;
}

if (typeof window !== "undefined") {
  const syncRoute = () => {
    const id = routeVideoId();
    if (!id) {
      detachScorecard();
      return;
    }
    if (!host || currentVideoId !== id) mountShortsScorecard(id);
    else dockHost();
  };
  window.addEventListener("yt-navigate-finish", syncRoute);
  window.addEventListener("yt-navigate-start", syncRoute);
  window.addEventListener("popstate", syncRoute);
  window.addEventListener("hashchange", syncRoute);
  syncRoute();
}
