/**
 * "View channel stats" — the expanded channel panel for the PerfectIQ overlay.
 *
 * Opens from the button next to Subscribe on a channel page (and from the
 * quick-stats card's "View all"). It is a docked sheet, not a floating card:
 * charcoal surface, slate hairlines, electric-lime charts, and only data that
 * is genuinely available from public YouTube data (no invented analytics).
 */

import type { Channel, Video } from "../../shared/types";
import { secondsFromLabel } from "../../shared/estimate";
import { median } from "../../shared/insights";

const HOST_ID = "perfectiq-channel-sheet";

function esc(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function compact(n: number): string {
  if (!Number.isFinite(n)) return "—";
  const abs = Math.abs(n);
  if (abs >= 1e9) return `${(n / 1e9).toFixed(1)}B`;
  if (abs >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (abs >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
  return String(Math.round(n));
}

function currency(n: number): string {
  if (!Number.isFinite(n)) return "$0";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: n >= 1000 ? 0 : 2,
  }).format(n);
}

function send<T>(message: unknown): Promise<T> {
  return new Promise((resolve, reject) => {
    try {
      chrome.runtime.sendMessage(message, (response: any) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message ?? "Extension error"));
          return;
        }
        if (!response) return reject(new Error("No response from PerfectIQ."));
        if (response.error) return reject(new Error(String(response.error)));
        resolve(response.data as T);
      });
    } catch (e) {
      reject(e instanceof Error ? e : new Error("Extension error"));
    }
  });
}

/* ------------------------------------------------------------------ */
/* Charts                                                             */
/* ------------------------------------------------------------------ */

function areaChart(values: number[], labels: string[]): string {
  const w = 560;
  const h = 156;
  const padL = 6;
  const padR = 44;
  const padT = 10;
  const padB = 20;
  const innerW = w - padL - padR;
  const innerH = h - padT - padB;
  if (!values.length) return `<div class="na">No uploads in this window.</div>`;

  const max = Math.max(1, ...values);
  const x = (i: number) => padL + (innerW * i) / Math.max(1, values.length - 1);
  const y = (v: number) => padT + innerH - (innerH * v) / max;
  const line = values.map((v, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const area = `${line} L${x(values.length - 1).toFixed(1)},${(padT + innerH).toFixed(1)} L${padL},${(
    padT + innerH
  ).toFixed(1)} Z`;

  const grid = [0, 0.5, 1]
    .map((f) => {
      const yy = padT + innerH * f;
      const value = max * (1 - f);
      return `<line x1="${padL}" y1="${yy}" x2="${padL + innerW}" y2="${yy}" stroke="rgba(255,255,255,.06)" />
        <text x="${w - padR + 6}" y="${yy + 3}" fill="#6f7a83" font-size="9" font-family="Inter, sans-serif">${compact(
          value
        )}</text>`;
    })
    .join("");

  const marks = labels
    .map((label, i) => {
      if (!label) return "";
      return `<text x="${x(i)}" y="${h - 6}" fill="#6f7a83" font-size="9" text-anchor="${
        i === 0 ? "start" : i === labels.length - 1 ? "end" : "middle"
      }" font-family="Inter, sans-serif">${esc(label)}</text>`;
    })
    .join("");

  return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="img">
    <defs><linearGradient id="piq-sheet-area" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#c9ff4a" stop-opacity="0.4" />
      <stop offset="100%" stop-color="#c9ff4a" stop-opacity="0.02" />
    </linearGradient></defs>
    ${grid}
    <path d="${area}" fill="url(#piq-sheet-area)" />
    <path d="${line}" fill="none" stroke="#c9ff4a" stroke-width="1.8" stroke-linejoin="round" />
    ${marks}
  </svg>`;
}

function barChart(items: { label: string; value: number }[]): string {
  const w = 560;
  const h = 156;
  const padB = 22;
  const padT = 10;
  const padR = 44;
  const innerH = h - padT - padB;
  const max = Math.max(1, ...items.map((i) => i.value));
  const slot = (w - padR - 6) / Math.max(1, items.length);
  const bars = items
    .map((item, i) => {
      const barH = (innerH * item.value) / max;
      const x = 6 + i * slot + slot * 0.22;
      const bw = slot * 0.56;
      return `<rect x="${x.toFixed(1)}" y="${(padT + innerH - barH).toFixed(1)}" width="${bw.toFixed(
        1
      )}" height="${Math.max(1, barH).toFixed(1)}" rx="3" fill="rgba(201,255,74,.55)" />
        <text x="${(x + bw / 2).toFixed(1)}" y="${h - 6}" fill="#6f7a83" font-size="9" text-anchor="middle" font-family="Inter, sans-serif">${esc(
        item.label
      )}</text>`;
    })
    .join("");

  return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="img">
    <line x1="6" y1="${padT + innerH}" x2="${w - padR}" y2="${padT + innerH}" stroke="rgba(255,255,255,.08)" />
    ${bars}
    <text x="${w - padR + 6}" y="${padT + 6}" fill="#6f7a83" font-size="9" font-family="Inter, sans-serif">${compact(
    max
  )}</text>
    <text x="${w - padR + 6}" y="${padT + innerH}" fill="#6f7a83" font-size="9" font-family="Inter, sans-serif">0</text>
  </svg>`;
}

/* ------------------------------------------------------------------ */
/* Sheet                                                              */
/* ------------------------------------------------------------------ */

const STYLE = `
:host { all: initial; }
* { box-sizing: border-box; }
.backdrop {
  position: fixed; inset: 0; z-index: 2147483500; background: rgba(4, 6, 8, 0.62);
  display: grid; place-items: center; padding: 24px; font-family: Inter, -apple-system, "Segoe UI", sans-serif;
  color: #f2f5f7; letter-spacing: -0.006em; -webkit-font-smoothing: antialiased;
}
.sheet {
  width: min(780px, 100%); max-height: min(86vh, 900px); overflow-y: auto;
  background: #0e1114; border: 1px solid rgba(255,255,255,.1); border-radius: 18px;
  box-shadow: 0 30px 80px rgba(0,0,0,.6);
}
.head { display: flex; align-items: center; gap: 12px; padding: 16px 18px;
  border-bottom: 1px solid rgba(255,255,255,.07); position: sticky; top: 0;
  background: #0e1114; z-index: 2; }
.head img, .head .ph { width: 40px; height: 40px; border-radius: 50%; object-fit: cover;
  background: #171c20; display: grid; place-items: center; font-size: 12px; color: #98a2ab; flex-shrink: 0; }
.head .txt { min-width: 0; flex: 1; }
.head h2 { margin: 0; font-size: 16px; font-weight: 650; letter-spacing: -.02em;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.head p { margin: 1px 0 0; font-size: 11.5px; color: #98a2ab; }
.tag { font-size: 9px; font-weight: 700; letter-spacing: .09em; text-transform: uppercase;
  color: #dcff6b; background: rgba(201,255,74,.12); border: 1px solid rgba(201,255,74,.22);
  padding: 3px 7px; border-radius: 999px; }
.close { width: 30px; height: 30px; border-radius: 9px; border: 1px solid rgba(255,255,255,.1);
  background: rgba(255,255,255,.04); color: #f2f5f7; cursor: pointer; font-size: 14px; line-height: 1; }
.close:hover { background: rgba(255,255,255,.1); }
.body { padding: 16px 18px 20px; display: flex; flex-direction: column; gap: 16px; }
.tiles { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
@media (max-width: 900px) { .tiles { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
@media (max-width: 520px) { .tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
.tile { background: #171c20; border: 1px solid rgba(255,255,255,.06); border-radius: 11px; padding: 10px 11px;
  display: flex; flex-direction: column; align-items: center; text-align: center; }
.tile span { display: block; font-size: 9.5px; letter-spacing: .07em; text-transform: uppercase;
  color: #6f7a83; margin-bottom: 5px; }
.tile b { font-size: 17px; font-weight: 650; letter-spacing: -.02em; font-variant-numeric: tabular-nums; }
.tile em { display: block; margin-top: 3px; font-size: 10px; font-style: normal; color: #98a2ab; }
.compare { display: flex; gap: 8px; }
.compare input { flex: 1; height: 34px; padding: 0 10px; border-radius: 9px;
  border: 1px solid rgba(255,255,255,.1); background: #101417; color: #f2f5f7;
  font: inherit; font-size: 12px; outline: none; }
.compare input:focus { border-color: rgba(201,255,74,.55); box-shadow: 0 0 0 3px rgba(201,255,74,.1); }
.compare button { height: 34px; padding: 0 14px; border: 0; border-radius: 9px;
  background: #c9ff4a; color: #0b0d0f; font: inherit; font-size: 12px; font-weight: 700; cursor: pointer; }
.compare button:hover { background: #d6ff6b; }
.chips { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
.chip { display: flex; align-items: center; gap: 8px; padding: 6px 10px; border-radius: 9px;
  background: #171c20; border: 1px solid rgba(255,255,255,.07); font-size: 11.5px; }
.chip b { color: #dcff6b; font-weight: 650; }
.chip span { color: #98a2ab; }
.similar-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(210px, 100%), 1fr)); gap: 8px; justify-content: center; }
@media (max-width: 640px) { .similar-grid { grid-template-columns: 1fr; } }
.similar-card { display: flex; align-items: center; gap: 9px; padding: 9px; border-radius: 10px;
  background: #171c20; border: 1px solid rgba(255,255,255,.06); min-width: 0; }
.similar-card img, .similar-card .ph { width: 34px; height: 34px; border-radius: 50%; object-fit: cover;
  display: grid; place-items: center; flex-shrink: 0; background: #22292f; color: #98a2ab; font-size: 10px; }
.similar-card .txt { flex: 1; min-width: 0; }
.similar-card .nm { font-size: 11.5px; font-weight: 650; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.similar-card .sb { color: #98a2ab; font-size: 10px; }
.similar-card button { border: 1px solid rgba(201,255,74,.25); border-radius: 7px; padding: 4px 7px;
  background: rgba(201,255,74,.08); color: #dcff6b; font: inherit; font-size: 10px; cursor: pointer; }
.top-upload { display: flex; align-items: center; gap: 10px; padding: 10px; border-radius: 10px;
  background: rgba(201,255,74,.07); border: 1px solid rgba(201,255,74,.14); }
.top-upload .label { color: #98a2ab; font-size: 9.5px; text-transform: uppercase; letter-spacing: .07em; }
.top-upload .title { flex: 1; min-width: 0; font-size: 12px; font-weight: 650; }
.top-upload .views { color: #dcff6b; font-size: 12px; font-weight: 650; white-space: nowrap; }
.card { border: 1px solid rgba(255,255,255,.07); border-radius: 12px; padding: 12px 12px 8px; background: #12161a; }
.card h3 { margin: 0 0 2px; font-size: 12px; font-weight: 600; display: flex; align-items: center; gap: 8px; }
.card h3 b { font-size: 12px; color: #dcff6b; font-weight: 650; }
.card p { margin: 0 0 8px; font-size: 10.5px; color: #6f7a83; }
.similar-section { text-align: center; }
.similar-section h3, .similar-section p { justify-content: center; text-align: center; }
.similar-section .similar-grid { max-width: 720px; margin-inline: auto; }
.card svg { width: 100%; height: 156px; display: block; }
.na { padding: 18px 0; font-size: 11.5px; color: #6f7a83; }
.err { padding: 8px 10px; border-radius: 8px; background: rgba(255,122,122,.1);
  border: 1px solid rgba(255,122,122,.22); color: #ffa3a3; font-size: 11.5px; }
.foot { font-size: 10.5px; line-height: 1.5; color: #6f7a83; }
`;

interface SheetState {
  channel: Channel;
  videos: Video[];
  similar: Channel[];
  compared: { title: string; subscribers: number; avgViews: number }[];
  error: string;
  host: HTMLElement;
  shadow: ShadowRoot;
  returnFocus: HTMLElement | null;
}

let sheet: SheetState | null = null;
let sheetKeyHandler: ((event: KeyboardEvent) => void) | null = null;

function monthKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function monthLabel(date: Date): string {
  return date.toLocaleDateString("en-US", { month: "short" });
}

function render() {
  if (!sheet) return;
  const { channel, videos, similar, compared, error } = sheet;
  const wrap = sheet.shadow.querySelector<HTMLElement>(".wrap");
  if (!wrap) return;

  const sorted = [...videos].sort(
    (a, b) => new Date(a.publishedAt).getTime() - new Date(b.publishedAt).getTime()
  );
  const recent = sorted.slice(-12);
  const viewsSeries = recent.map((v) => v.views);
  const labels = recent.map((v, i) => {
    const date = new Date(v.publishedAt);
    if (i === 0 || i === recent.length - 1 || i === Math.floor(recent.length / 2)) {
      return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
    }
    return "";
  });

  const engagement = recent.map((v) => v.engagementRate);

  const months: { label: string; value: number }[] = [];
  const now = new Date();
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = monthKey(d);
    months.push({
      label: monthLabel(d),
      value: videos.filter((v) => monthKey(new Date(v.publishedAt)) === key).length,
    });
  }

  const avgViews = videos.length ? videos.reduce((sum, v) => sum + v.views, 0) / videos.length : 0;
  const recentMedian = median(videos.filter((video) => video.views > 0).map((video) => video.views));
  const avgDuration = videos.length
    ? videos.reduce((sum, video) => sum + secondsFromLabel(video.duration), 0) / videos.length
    : 0;
  const durationLabel = avgDuration
    ? `${Math.round(avgDuration / 60)}m`
    : "—";
  const topUpload = [...videos].sort((a, b) => b.views - a.views)[0];
  const weightedEngagement = videos.reduce((sum, video) => sum + video.views, 0)
    ? (videos.reduce((sum, video) => sum + video.likes + video.comments, 0) /
        videos.reduce((sum, video) => sum + video.views, 0)) * 100
    : 0;
  const uploadsPerWeek = videos.length
    ? (() => {
        const times = videos.map((v) => new Date(v.publishedAt).getTime()).sort((a, b) => a - b);
        const spanWeeks = Math.max(1, (times[times.length - 1]! - times[0]!) / (7 * 864e5));
        return (videos.length / spanWeeks).toFixed(1);
      })()
    : "0";

  const avatar = channel.thumbnail
    ? `<img src="${esc(channel.thumbnail)}" alt="" />`
    : `<div class="ph">${esc(channel.title.slice(0, 2))}</div>`;

  wrap.innerHTML = `
    <div class="backdrop" data-act="backdrop">
      <div class="sheet" role="dialog" aria-modal="true" aria-label="Channel stats">
        <div class="head">
          ${avatar}
          <div class="txt">
            <h2>${esc(channel.title)}</h2>
            <p>${esc(channel.handle || channel.id)} · ${compact(channel.subscribers)} subscribers · ${compact(
    channel.videos
  )} videos</p>
          </div>
          <span class="tag">${channel.source === "demo" ? "Demo data" : "Public data"}</span>
          <button class="close" data-act="close" aria-label="Close">×</button>
        </div>
        <div class="body">
          <div class="tiles">
            <div class="tile"><span>Subscribers</span><b>${compact(channel.subscribers)}</b></div>
            <div class="tile"><span>Total views</span><b>${compact(channel.views)}</b></div>
            <div class="tile"><span>Videos</span><b>${compact(channel.videos)}</b><em>${durationLabel} avg length</em></div>
            <div class="tile"><span>Avg. views</span><b>${compact(
              channel.avgViews || avgViews
            )}</b><em>per upload</em></div>
            <div class="tile"><span>Recent median</span><b>${recentMedian ? compact(recentMedian) : "—"}</b><em>views / upload</em></div>
            <div class="tile"><span>Est. monthly</span><b>${currency(channel.estimatedMonthlyRevenue)}</b><em>public-view estimate</em></div>
            <div class="tile"><span>Uploads</span><b>~${
              channel.uploadsPerWeek ? channel.uploadsPerWeek.toFixed(0) : uploadsPerWeek
            }</b><em>per week</em></div>
          </div>

          <div>
            <div class="compare">
              <input id="piq-compare" type="text" placeholder="Compare a channel, @handle or URL" />
              <button data-act="compare">Compare</button>
            </div>
            ${
              error
                ? `<div class="chips"><div class="err">${esc(error)}</div></div>`
                : compared.length
                ? `<div class="chips">${compared
                    .map(
                      (c) => `<div class="chip"><b>${compact(c.subscribers)}</b> ${esc(
                        c.title
                      )} <span>${compact(c.avgViews)} avg</span></div>`
                    )
                    .join("")}</div>`
                : ""
            }
          </div>

          ${
            topUpload
              ? `<div class="top-upload"><div><div class="label">Top upload in sample</div><div class="title">${esc(topUpload.title)}</div></div><span class="views">${compact(topUpload.views)} views</span></div>`
              : ""
          }

          ${
            similar.length
              ? `<div class="card similar-section"><h3>Similar channels <b>${similar.length}</b></h3><p>Channels appearing for topics shared with this channel's recent uploads</p>
                  <div class="similar-grid">${similar.slice(0, 6).map((item) => `
                    <div class="similar-card">
                      ${item.thumbnail ? `<img src="${esc(item.thumbnail)}" alt="" />` : `<div class="ph">${esc(item.title.slice(0, 2))}</div>`}
                      <div class="txt"><div class="nm">${esc(item.title)}</div><div class="sb">${compact(item.subscribers)} subscribers · ${item.uploadsPerWeek.toFixed(1)}/wk</div></div>
                      <button data-open-channel="${esc(item.handle || item.id)}">Open</button>
                    </div>`).join("")}</div>
                </div>`
              : ""
          }

          <div class="card">
            <h3>Views by upload <b>${compact(viewsSeries.reduce((a, b) => a + b, 0))}</b></h3>
            <p>Last ${recent.length} uploads · measured from the video list</p>
            ${areaChart(viewsSeries, labels)}
          </div>

          <div class="card">
            <h3>Uploads per month <b>${months.reduce((a, b) => a + b.value, 0)}</b></h3>
            <p>Last 6 months · publish dates</p>
            ${barChart(months)}
          </div>

          <div class="card">
            <h3>Engagement per upload <b>${videos.length ? `${weightedEngagement.toFixed(2)}%` : "—"}</b></h3>
            <p>Likes and comments per view, per upload · headline is weighted by views</p>
            ${areaChart(engagement, labels)}
          </div>

          <div class="foot">
            Built from public channel and video data — no private analytics. Subscriber history is
            unavailable, and estimated monthly earnings use only recent public upload views.
          </div>
        </div>
      </div>
    </div>
  `;

  wrap.querySelector("[data-act='close']")?.addEventListener("click", closeChannelStats);
  wrap.querySelector(".backdrop")?.addEventListener("click", (event) => {
    if (event.target === event.currentTarget) closeChannelStats();
  });
  wrap.querySelector("[data-act='compare']")?.addEventListener("click", () => void runCompare());
  wrap.querySelectorAll<HTMLElement>("[data-open-channel]").forEach((button) => {
    button.addEventListener("click", () => {
      const ref = button.dataset.openChannel ?? "";
      const url = /^UC[\w-]{22}$/.test(ref)
        ? `https://www.youtube.com/channel/${ref}`
        : /^@?[\w.-]+$/.test(ref)
        ? `https://www.youtube.com/${ref.startsWith("@") ? ref : `@${ref}`}`
        : "";
      if (url) window.open(url, "_blank", "noopener,noreferrer");
    });
  });
  wrap.querySelector("#piq-compare")?.addEventListener("keydown", (event) => {
    if ((event as KeyboardEvent).key === "Enter") void runCompare();
  });
}

async function runCompare() {
  if (!sheet) return;
  const input = sheet.shadow.querySelector<HTMLInputElement>("#piq-compare");
  const query = (input?.value ?? "").trim();
  if (!query) return;
  sheet.error = "";
  try {
    const result = await send<{ channels: Channel[] }>({
      type: "piq:api",
      method: "compare",
      queries: [sheet.channel.handle || sheet.channel.title, query],
    });
    sheet.compared = result.channels.slice(1).map((c) => ({
      title: c.title,
      subscribers: c.subscribers,
      avgViews: c.avgViews,
    }));
  } catch (error) {
    sheet.error = error instanceof Error ? error.message : "Could not compare that channel.";
  }
  render();
}

export function closeChannelStats() {
  if (sheetKeyHandler) window.removeEventListener("keydown", sheetKeyHandler);
  sheetKeyHandler = null;
  const returnFocus = sheet?.returnFocus;
  sheet?.host.remove();
  sheet = null;
  if (returnFocus?.isConnected) returnFocus.focus();
}

export function openChannelStats(channel: Channel, videos: Video[], similar: Channel[] = []) {
  closeChannelStats();
  const host = document.createElement("div");
  host.id = HOST_ID;
  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = `<style>${STYLE}</style><div class="wrap"></div>`;
  document.documentElement.appendChild(host);
  const returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  sheet = { channel, videos, similar, compared: [], error: "", host, shadow, returnFocus };
  render();

  sheetKeyHandler = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      closeChannelStats();
      return;
    }
    if (event.key !== "Tab" || !sheet) return;
    const focusable = [...sheet.shadow.querySelectorAll<HTMLElement>("button, input, a[href]")].filter(
      (element) => !element.hasAttribute("disabled")
    );
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (!first || !last) return;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };
  window.addEventListener("keydown", sheetKeyHandler);
  shadow.querySelector<HTMLButtonElement>("[data-act='close']")?.focus();
}
