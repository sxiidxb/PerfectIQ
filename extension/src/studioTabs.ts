/**
 * PerfectIQ inside YouTube Studio — navigation, content tabs and inline tools.
 *
 * Adds, in PerfectIQ's Control Room theme:
 *  - Content tabs: Optimize · A/B Tests · CSV Export (+ Engaged views card)
 *  - Insights shortcuts: Outliers · Keywords · Optimize
 *  - Sidebar entries: Daily Ideas · Thumbnail Preview · More Tools
 *  - Community: Comment insights card
 *  - Upload dialog: inline upload insights are owned by studio.ts
 *
 * Every injection is defensive: if YouTube changes its DOM, the block is skipped
 * instead of breaking the page.
 */

import type { Channel, KeywordReport, Video } from "../../shared/types";
import { buildDna, scoreTitle } from "../../shared/dna";
import { creatorFit } from "../../shared/fit";
import type { FitResult } from "../../shared/fit";

const PREFIX = "piq-studio";

const state: {
  videos: Video[] | null;
  videosFor: string;
  sheet: { host: HTMLElement; shadow: ShadowRoot; title: string; body: () => string } | null;
  seoTitle: string;
} = { videos: null, videosFor: "", sheet: null, seoTitle: "" };

/* ------------------------------------------------------------------ */
/* Helpers                                                            */
/* ------------------------------------------------------------------ */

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

function esc(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function compact(n: number): string {
  if (!Number.isFinite(n)) return "—";
  const abs = Math.abs(n);
  if (abs >= 1e9) return `${(n / 1e9).toFixed(1)}B`;
  if (abs >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (abs >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
  return String(Math.round(n));
}

function channelId(): string {
  const match = location.pathname.match(/\/channel\/(UC[\w-]{22})/);
  return match?.[1] ?? "";
}

/** Every tool opens inside Studio — no trip to the extension's own page. */
const TOOL_TITLES: Record<string, string> = {
  fit: "Creator Fit",
  dna: "Title DNA",
  keywords: "Keyword research",
  trending: "Trends",
  seo: "SEO score",
  thumb: "AI thumbnail",
  compare: "Compare channels",
  optimize: "Optimize",
  ideas: "Daily Ideas",
  thumbs: "Thumbnail Preview",
  tools: "PerfectIQ tools",
  ab: "A/B Tests",
  csv: "CSV Export",
};

function openTool(kind: string) {
  openSheet(TOOL_TITLES[kind] ?? "PerfectIQ", () => sheetBody(kind));
  const shadow = state.sheet?.shadow;
  if (!shadow) return;
  if (kind === "fit") bindFitSheet();
  if (kind === "dna") bindDnaSheet();
  if (kind === "keywords") bindKeywordsSheet();
  if (kind === "trending") void loadTrending();
  if (kind === "seo") bindSeoSheet();
  if (kind === "thumb") bindThumbSheet();
  if (kind === "compare") bindCompareSheet();
  if (kind === "ideas") void loadIdeas();
  if (kind === "tools") bindTools();
  if (kind === "ab") bindAbSheet();
  if (kind === "csv") bindCsvSheet();
  if (kind === "optimize") bindOptimizeSheet();
}

async function getVideos(): Promise<Video[]> {
  const id = channelId();
  if (!id) return [];
  if (state.videos && state.videosFor === id) return state.videos;
  try {
    const result = await send<{ videos: Video[] }>({ type: "piq:api", method: "videos", id });
    state.videos = result.videos;
    state.videosFor = id;
    return result.videos;
  } catch {
    return [];
  }
}

function readTitle(): string {
  const box = document.querySelector<HTMLElement>(
    "ytcp-video-title #textbox[contenteditable], ytcp-uploads-dialog #textbox[contenteditable]"
  );
  return (box?.textContent ?? "").trim();
}

/* ------------------------------------------------------------------ */
/* Page-level styles                                                  */
/* ------------------------------------------------------------------ */

const PAGE_CSS = `
.piqtabs { display: flex; align-items: center; gap: 22px; padding: 10px 0 12px; }
.piqtabs button {
  display: inline-flex; align-items: center; gap: 8px; border: 0; background: none;
  padding: 2px 0; cursor: pointer; color: #98a2ab;
  font-family: Inter, -apple-system, "Segoe UI", sans-serif; font-size: 13.5px; font-weight: 600;
  letter-spacing: -0.01em;
}
.piqtabs button:hover { color: #f2f5f7; }
.piqtabs .iq {
  width: 20px; height: 20px; border-radius: 6px; display: grid; place-items: center;
  background: radial-gradient(130% 130% at 30% 15%, #1b2126, #0a0d10 72%);
  border: 1px solid rgba(201,255,74,.32); color: #dcff6b; font-size: 8px;
  font-weight: 800; letter-spacing: -0.04em; text-shadow: 0 0 6px rgba(201,255,74,.5);
}
.piqinsights { display: inline-flex; align-items: center; gap: 8px; margin-right: 8px; }
.piqinsights button {
  display: inline-flex; align-items: center; gap: 7px; height: 32px; padding: 0 12px;
  border-radius: 999px; border: 1px solid rgba(201,255,74,.28);
  background: rgba(201,255,74,.08); color: #eaffbb; cursor: pointer;
  font-family: Inter, -apple-system, "Segoe UI", sans-serif; font-size: 12px; font-weight: 600;
}
.piqinsights button:hover { background: rgba(201,255,74,.16); border-color: rgba(201,255,74,.5); }
.piqnav { display: flex; align-items: center; gap: 10px; height: 48px; padding: 0 24px;
  color: #c7ced4; font-family: Inter, -apple-system, "Segoe UI", sans-serif; font-size: 14px;
  cursor: pointer; white-space: nowrap; }
.piqnav:hover { background: rgba(255,255,255,.06); }
.piqnav .iq { width: 22px; height: 22px; border-radius: 7px; display: grid; place-items: center;
  background: radial-gradient(130% 130% at 30% 15%, #1b2126, #0a0d10 72%);
  border: 1px solid rgba(201,255,74,.32); color: #dcff6b; font-size: 8.5px; font-weight: 800;
  text-shadow: 0 0 6px rgba(201,255,74,.5); margin-right: 2px; }
.piqnav .ext { margin-left: 6px; opacity: .5; font-size: 11px; }
.piqcard { margin: 16px 0; padding: 16px 18px; border-radius: 14px;
  background: #12161a; border: 1px solid rgba(255,255,255,.08);
  font-family: Inter, -apple-system, "Segoe UI", sans-serif; color: #f2f5f7; }
.piqcard h3 { margin: 0 0 2px; font-size: 14px; font-weight: 650; letter-spacing: -.01em;
  display: flex; align-items: center; gap: 8px; }
.piqcard h3 .iq { width: 20px; height: 20px; border-radius: 6px; display: grid; place-items: center;
  background: radial-gradient(130% 130% at 30% 15%, #1b2126, #0a0d10 72%);
  border: 1px solid rgba(201,255,74,.32); color: #dcff6b; font-size: 8px; font-weight: 800; }
.piqcard p.sub { margin: 0 0 12px; font-size: 11.5px; color: #6f7a83; }
.piqcard .row { display: grid; grid-template-columns: repeat(4, minmax(0,1fr)); gap: 8px; }
.piqcard .cell { background: #171c20; border: 1px solid rgba(255,255,255,.06); border-radius: 10px; padding: 9px 10px; }
.piqcard .cell span { display: block; font-size: 9px; letter-spacing: .08em; text-transform: uppercase; color: #6f7a83; }
.piqcard .cell b { font-size: 15px; font-weight: 650; letter-spacing: -.02em; }
.piqcard .list { display: flex; flex-direction: column; gap: 6px; margin-top: 10px; }
.piqcard .item { display: flex; align-items: center; gap: 8px; font-size: 12px; color: #c7ced4; }
.piqcard .item b { color: #dcff6b; font-weight: 650; min-width: 52px; }
.piqcard .item .dot { width: 6px; height: 6px; border-radius: 50%; background: #c9ff4a; }
.piqcard .more { margin-top: 10px; border: 1px solid rgba(201,255,74,.3); background: rgba(201,255,74,.1);
  color: #eaffbb; border-radius: 8px; padding: 6px 10px; font: inherit; font-size: 11.5px; cursor: pointer; }
`;

function ensurePageStyles() {
  if (document.getElementById(`${PREFIX}-css`)) return;
  const style = document.createElement("style");
  style.id = `${PREFIX}-css`;
  style.textContent = PAGE_CSS;
  document.documentElement.appendChild(style);
}

/* ------------------------------------------------------------------ */
/* Sheet                                                              */
/* ------------------------------------------------------------------ */

const SHEET_CSS = `
:host { all: initial; }
* { box-sizing: border-box; }
.backdrop { position: fixed; inset: 0; z-index: 2147483500; background: rgba(4,6,8,.62);
  display: grid; place-items: center; padding: 24px;
  font-family: Inter, -apple-system, "Segoe UI", sans-serif; color: #f2f5f7; letter-spacing: -.006em; }
.sheet { width: min(720px, 100%); max-height: 84vh; overflow-y: auto; background: #0e1114;
  border: 1px solid rgba(255,255,255,.1); border-radius: 18px; box-shadow: 0 30px 80px rgba(0,0,0,.6); }
.head { display: flex; align-items: center; gap: 10px; padding: 14px 16px; position: sticky; top: 0;
  background: #0e1114; border-bottom: 1px solid rgba(255,255,255,.07); z-index: 2; }
.head .iq { width: 22px; height: 22px; border-radius: 7px; display: grid; place-items: center;
  background: radial-gradient(130% 130% at 30% 15%, #1b2126, #0a0d10 72%);
  border: 1px solid rgba(201,255,74,.32); color: #dcff6b; font-size: 8.5px; font-weight: 800; }
.head h2 { margin: 0; font-size: 15px; font-weight: 650; letter-spacing: -.02em; }
.head .grow { flex: 1; }
.head button { width: 28px; height: 28px; border-radius: 8px; border: 1px solid rgba(255,255,255,.1);
  background: rgba(255,255,255,.04); color: #f2f5f7; cursor: pointer; }
.body { padding: 14px 16px 18px; font-size: 12px; line-height: 1.5; }
.tiles { display: grid; grid-template-columns: repeat(4, minmax(0,1fr)); gap: 8px; margin-bottom: 14px; }
.tile { background: #171c20; border: 1px solid rgba(255,255,255,.06); border-radius: 10px; padding: 9px 10px; }
.tile span { display: block; font-size: 9px; letter-spacing: .08em; text-transform: uppercase; color: #6f7a83; }
.tile b { font-size: 16px; font-weight: 650; letter-spacing: -.02em; }
table { width: 100%; border-collapse: collapse; }
th { text-align: left; font-size: 9.5px; letter-spacing: .08em; text-transform: uppercase;
  color: #6f7a83; font-weight: 600; padding: 6px 8px; border-bottom: 1px solid rgba(255,255,255,.08); }
td { padding: 7px 8px; border-bottom: 1px solid rgba(255,255,255,.05); font-size: 11.5px; }
tr:hover td { background: rgba(255,255,255,.03); }
.score { font-weight: 700; color: #dcff6b; }
.score.mid { color: #ffd489; }
.score.low { color: #ffa3a3; }
.btn { border: 0; border-radius: 8px; background: #c9ff4a; color: #0b0d0f; font: inherit;
  font-size: 12px; font-weight: 700; padding: 8px 12px; cursor: pointer; }
.btn:hover { background: #d6ff6b; }
.btn.ghost { background: rgba(255,255,255,.05); color: #f2f5f7; border: 1px solid rgba(255,255,255,.14); font-weight: 600; }
input, textarea, select { width: 100%; background: #101417; border: 1px solid rgba(255,255,255,.1);
  border-radius: 8px; color: #f2f5f7; font: inherit; font-size: 12px; padding: 8px 10px; outline: none; }
input:focus, textarea:focus { border-color: rgba(201,255,74,.55); }
label { display: block; font-size: 10px; letter-spacing: .08em; text-transform: uppercase;
  color: #6f7a83; margin: 10px 0 4px; }
.list { display: flex; flex-direction: column; gap: 6px; }
.item { display: flex; align-items: center; gap: 8px; padding: 8px 10px; border-radius: 8px;
  background: #171c20; border: 1px solid rgba(255,255,255,.06); font-size: 11.5px; }
.item b { color: #dcff6b; }
.item .grow { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.item button { border: 0; background: none; color: #6f7a83; cursor: pointer; font-size: 12px; }
.item button:hover { color: #ffa3a3; }
.muted { color: #6f7a83; font-size: 11px; }
`;

function openSheet(title: string, body: () => string) {
  closeSheet();
  const host = document.createElement("div");
  host.id = `${PREFIX}-sheet`;
  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = `<style>${SHEET_CSS}</style><div class="wrap"></div>`;
  document.documentElement.appendChild(host);
  state.sheet = { host, shadow, title, body };
  renderSheet();
  shadow.querySelector(".wrap")?.addEventListener("click", (event) => {
    const target = event.target as HTMLElement;
    if (target.classList.contains("backdrop")) closeSheet();
  });
  shadow.addEventListener("keydown", (event) => {
    if ((event as KeyboardEvent).key === "Escape") closeSheet();
  });
}

function renderSheet() {
  const sheet = state.sheet;
  if (!sheet) return;
  const wrap = sheet.shadow.querySelector<HTMLElement>(".wrap");
  if (!wrap) return;
  wrap.innerHTML = `
    <div class="backdrop">
      <div class="sheet" role="dialog" aria-label="${esc(sheet.title)}">
        <div class="head">
          <span class="iq">IQ</span>
          <h2>${esc(sheet.title)}</h2>
          <span class="grow"></span>
          <button data-act="close" aria-label="Close">×</button>
        </div>
        <div class="body">${sheet.body()}</div>
      </div>
    </div>`;
  wrap.querySelector("[data-act='close']")?.addEventListener("click", closeSheet);
  sheet.shadow.querySelectorAll<HTMLElement>("[data-sheet]").forEach((el) =>
    el.addEventListener("click", () => openSheet(el.dataset.sheet!, () => sheetBody(el.dataset.sheet!)))
  );
}

function closeSheet() {
  state.sheet?.host.remove();
  state.sheet = null;
}

/* ------------------------------------------------------------------ */
/* Sheet bodies                                                       */
/* ------------------------------------------------------------------ */

function scoreClass(score: number) {
  return score >= 70 ? "" : score >= 45 ? "mid" : "low";
}

function sheetBody(kind: string): string {
  if (kind === "optimize") {
    const videos = state.videos ?? [];
    const worst = [...videos].sort((a, b) => a.score - b.score).slice(0, 12);
    const avg = videos.length ? videos.reduce((s, v) => s + v.score, 0) / videos.length : 0;
    return `
      <div class="tiles">
        <div class="tile"><span>Channel average</span><b>${Math.round(avg)}/100</b></div>
        <div class="tile"><span>Need work</span><b>${videos.filter((v) => v.score < 55).length}</b></div>
        <div class="tile"><span>Videos</span><b>${videos.length}</b></div>
        <div class="tile"><span>Median views</span><b>${compact(
          videos.length ? [...videos].sort((a, b) => a.views - b.views)[Math.floor(videos.length / 2)]!.views : 0
        )}</b></div>
      </div>
      <table>
        <thead><tr><th>Video</th><th>Score</th><th>Views</th><th>Engagement</th><th></th></tr></thead>
        <tbody>
          ${worst
            .map(
              (v) => `<tr>
                <td style="max-width:280px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(
                  v.title
                )}</td>
                <td class="score ${scoreClass(v.score)}">${Math.round(v.score)}</td>
                <td>${compact(v.views)}</td>
                <td>${v.engagementRate.toFixed(1)}%</td>
                <td><button class="btn ghost" data-opt="${esc(v.id)}">Optimize</button></td>
              </tr>`
            )
            .join("")}
        </tbody>
      </table>
      <p class="muted" style="margin-top:10px">Scores come from PerfectIQ's public-data model. Optimize opens the SEO studio with that title loaded.</p>`;
  }

  if (kind === "ab") {
    return `
      <div id="piq-ab-list" class="list">${renderAbList()}</div>
      <label>Video</label>
      <input id="piq-ab-video" placeholder="e.g. How I edit a video in 30 minutes" />
      <label>Variant A — title</label>
      <input id="piq-ab-a" placeholder="Current title" />
      <label>Variant B — title</label>
      <input id="piq-ab-b" placeholder="Challenger title" />
      <label>What you change</label>
      <input id="piq-ab-note" placeholder="Thumbnail, title, or both" />
      <div style="display:flex;gap:8px;margin-top:12px">
        <button class="btn" data-act="ab-save">Save test</button>
        <button class="btn ghost" data-act="ab-open">Open YouTube Test &amp; Compare ↗</button>
      </div>
      <p class="muted" style="margin-top:10px">PerfectIQ stores the plan locally. YouTube runs the actual A/B test in Studio → Test &amp; compare.</p>`;
  }

  if (kind === "csv") {
    return `
      <p class="muted">Exports every public number PerfectIQ can see: title, video ID, publish date, views, likes, comments, engagement, VPH, score.</p>
      <div style="display:flex;gap:8px;margin-top:12px">
        <button class="btn" data-act="csv">Download CSV (${(state.videos ?? []).length} rows)</button>
        <button class="btn ghost" data-sheet="optimize">See optimize list</button>
      </div>`;
  }

  if (kind === "fit") {
    return `
      <p class="muted">How well an idea fits your channel, scored from your own uploads with the evidence behind it.</p>
      <label>Working title</label>
      <input id="piq-fit-title" value="${esc(readTitle())}" placeholder="e.g. I rebuilt my studio for $200" />
      <div style="margin-top:10px;display:flex;gap:8px">
        <button class="btn" data-act="fit">Score this idea</button>
        <button class="btn ghost" data-act="fit-open">Analyze title DNA</button>
      </div>
      <div id="piq-fit-out" style="margin-top:14px"></div>`;
  }

  if (kind === "dna") {
    const videos = state.videos ?? [];
    const name = videos[0]?.channelTitle ?? "your channel";
    const report = videos.length ? buildDna(name, videos) : null;
    const score = report ? scoreTitle(readTitle(), report) : null;
    return `
      <p class="muted">The shapes your own titles use that beat your median, and how the current title scores against them.</p>
      <div class="tiles">
        <div class="tile"><span>Median views</span><b>${compact(report?.medianViews ?? 0)}</b></div>
        <div class="tile"><span>Sample</span><b>${report?.sample ?? 0}</b></div>
        <div class="tile"><span>Title length</span><b>${report ? `${report.length.min}–${report.length.max}` : "—"}</b></div>
        <div class="tile"><span>This title</span><b class="score">${score ? Math.round(score.score) : "—"}</b></div>
      </div>
      <div class="list">
        ${(report?.traits ?? [])
          .slice(0, 8)
          .map(
            (trait) => `<div class="item"><span class="grow">${esc(trait.label)}</span>
              <b>${trait.lift > 0 ? "+" : ""}${trait.lift.toFixed(0)}%</b>
              <span style="color:#6f7a83">${trait.withCount} of ${trait.withCount + trait.withoutCount}</span></div>`
          )
          .join("") || `<div class="muted">No video data yet.</div>`}
      </div>
      ${
        score
          ? `<p class="muted" style="margin-top:12px">Matched ${score.matched.length} of ${
              score.matched.length + score.missed.length
            } traits your winners share.</p>`
          : ""
      }`;
  }

  if (kind === "keywords") {
    return `
      <p class="muted">Demand, competition and opportunity for a keyword, with related terms.</p>
      <label>Keyword</label>
      <input id="piq-kw" value="${esc((state.videos?.[0]?.title ?? "").slice(0, 40))}" placeholder="e.g. video editing tips" />
      <div style="margin-top:10px"><button class="btn" data-act="kw">Research</button></div>
      <div id="piq-kw-out" style="margin-top:14px"></div>`;
  }

  if (kind === "trending") {
    return `
      <p class="muted">What is rising on YouTube right now, with the numbers we can measure.</p>
      <div class="list" id="piq-trending"><div class="muted">Loading trends…</div></div>`;
  }

  if (kind === "seo") {
    const videos = state.videos ?? [];
    const report = videos.length ? buildDna(videos[0]!.channelTitle, videos) : null;
    const title = state.seoTitle || readTitle();
    const score = report && title ? scoreTitle(title, report) : null;
    return `
      <p class="muted">Title, tags and description for this upload — scored against your channel and inserted with one click.</p>
      <label>Title</label>
      <input id="piq-seo-title" value="${esc(title)}" />
      <div class="tiles" style="margin-top:12px">
        <div class="tile"><span>Title score</span><b class="score">${score ? Math.round(score.score) : "—"}</b></div>
        <div class="tile"><span>Length</span><b>${title.length}</b></div>
        <div class="tile"><span>Channel median</span><b>${compact(report?.medianViews ?? 0)}</b></div>
        <div class="tile"><span>Matched traits</span><b>${score?.matched.length ?? 0}</b></div>
      </div>
      <div style="display:flex;gap:8px;margin-top:10px">
        <button class="btn" data-act="seo-titles">Suggest titles</button>
        <button class="btn ghost" data-act="seo-tags">Suggest tags</button>
      </div>
      <div id="piq-seo-out" style="margin-top:12px"></div>`;
  }

  if (kind === "thumb") {
    return `
      <p class="muted">A free, keyless thumbnail from your title. Generating takes a few seconds.</p>
      <label>Prompt / title</label>
      <input id="piq-thumb-prompt" value="${esc(readTitle())}" />
      <div style="margin-top:10px"><button class="btn" data-act="thumb">Generate thumbnail</button></div>
      <div id="piq-thumb-out" style="margin-top:12px"></div>`;
  }

  if (kind === "compare") {
    return `
      <p class="muted">Put another channel beside yours — subscribers, videos and average views.</p>
      <label>Channel, @handle or URL</label>
      <input id="piq-cmp" placeholder="@channel" />
      <div style="margin-top:10px"><button class="btn" data-act="cmp">Compare</button></div>
      <div id="piq-cmp-out" style="margin-top:12px"></div>`;
  }

  if (kind === "ideas") {
    return `
      <p class="muted">Ideas built from the topics your best-performing uploads already use — free, generated locally or with Gemini if you added a key.</p>
      <div class="list" id="piq-ideas"><div class="muted">Writing ideas…</div></div>
      <div style="margin-top:12px"><button class="btn ghost" data-act="ideas">Regenerate</button></div>`;
  }

  if (kind === "thumbs") {
    const videos = (state.videos ?? []).slice(0, 8);
    return `
      <p class="muted">How your recent thumbnails read at feed size, with the score PerfectIQ gives the video behind each one.</p>
      <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-top:10px">
        ${videos
          .map(
            (v) => `<div style="border:1px solid rgba(255,255,255,.08);border-radius:10px;overflow:hidden;background:#12161a">
              ${v.thumbnail ? `<img src="${esc(v.thumbnail)}" style="width:100%;aspect-ratio:16/9;object-fit:cover;display:block" />` : ""}
              <div style="padding:8px 9px;display:flex;align-items:center;gap:6px">
                <span class="score ${scoreClass(v.score)}">${Math.round(v.score)}</span>
                <span style="font-size:10.5px;color:#98a2ab;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(
                  v.title
                )}</span>
              </div>
            </div>`
          )
          .join("")}
      </div>
      <div style="margin-top:12px"><button class="btn" data-sheet="tools">Make a thumbnail</button></div>`;
  }

  if (kind === "tools") {
    const links: [string, string, string][] = [
      ["seo", "SEO score", "Score a title, tags and description"],
      ["dna", "Title DNA", "What your titles do differently"],
      ["fit", "Creator Fit", "Does this idea fit your channel?"],
      ["thumb", "AI thumbnail", "Free generator + preview"],
      ["keywords", "Keyword research", "Demand, competition, opportunities"],
      ["trending", "Trends", "What is rising right now"],
      ["compare", "Compare channels", "Another channel beside yours"],
      ["optimize", "Optimize list", "Every upload with its score"],
    ];
    return `<div class="list">${links
      .map(
        ([kind, title, sub]) => `<div class="item" data-tool="${kind}" style="cursor:pointer">
          <b style="min-width:auto">${title}</b>
          <span class="grow" style="color:#98a2ab">${esc(sub)}</span>
          <span style="color:#6f7a83">›</span>
        </div>`
      )
      .join("")}</div>`;
  }

  return "";
}

/* ------------------------------------------------------------------ */
/* A/B plans (local)                                                  */
/* ------------------------------------------------------------------ */

interface AbPlan {
  id: string;
  video: string;
  a: string;
  b: string;
  note: string;
  at: number;
}

function readPlans(cb: (plans: AbPlan[]) => void) {
  try {
    chrome.storage.local.get(["piqAbTests"], (stored) => {
      const plans = Array.isArray(stored.piqAbTests) ? (stored.piqAbTests as AbPlan[]) : [];
      cb(plans);
    });
  } catch {
    cb([]);
  }
}

function writePlans(plans: AbPlan[], cb?: () => void) {
  try {
    chrome.storage.local.set({ piqAbTests: plans }, () => cb?.());
  } catch {
    cb?.();
  }
}

function renderAbList(): string {
  let html = `<div class="muted">No tests saved yet.</div>`;
  readPlans((plans) => {
    const list = state.sheet?.shadow.querySelector("#piq-ab-list");
    if (!list) return;
    list.innerHTML = plans.length
      ? plans
          .map(
            (p) => `<div class="item">
              <span class="grow">${esc(p.video)} — <b>A</b> ${esc(p.a)} / <b>B</b> ${esc(p.b)}</span>
              <button data-ab-del="${esc(p.id)}" title="Delete">×</button>
            </div>`
          )
          .join("")
      : `<div class="muted">No tests saved yet.</div>`;
    list.querySelectorAll<HTMLElement>("[data-ab-del]").forEach((btn) =>
      btn.addEventListener("click", () => {
        readPlans((plans) => {
          writePlans(plans.filter((p) => p.id !== btn.dataset.abDel), () => renderSheet());
        });
      })
    );
  });
  return html;
}

/* ------------------------------------------------------------------ */
/* CSV                                                                */
/* ------------------------------------------------------------------ */

function downloadCsv() {
  const videos = state.videos ?? [];
  const header = [
    "video_id",
    "title",
    "published_at",
    "views",
    "likes",
    "comments",
    "engagement_rate",
    "views_per_hour",
    "score",
    "is_short",
  ];
  const cell = (value: string) => `"${value.replace(/"/g, '""')}"`;
  const rows = videos.map((v) =>
    [
      v.id,
      cell(v.title),
      v.publishedAt,
      v.views,
      v.likes,
      v.comments,
      v.engagementRate,
      v.viewsPerHour,
      Math.round(v.score),
      v.isShort,
    ].join(",")
  );
  const csv = [header.join(","), ...rows].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `perfectiq-${channelId() || "channel"}-videos.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/* ------------------------------------------------------------------ */
/* Content tabs                                                       */
/* ------------------------------------------------------------------ */

function injectContentTabs() {
  if (!/\/videos/.test(location.pathname)) return;
  const anchor =
    document.querySelector<HTMLElement>("ytcp-video-section-content") ??
    document.querySelector<HTMLElement>("ytcp-video-list")?.parentElement ??
    null;
  if (!anchor) return;
  if (anchor.querySelector(`.${PREFIX}-tabs`)) return;

  const bar = document.createElement("div");
  bar.className = "piqtabs";
  bar.style.paddingLeft = "0";
  bar.innerHTML = `
    <button data-tab="optimize"><span class="iq">IQ</span>Optimize</button>
    <button data-tab="ab"><span class="iq">IQ</span>A/B Tests</button>
    <button data-tab="csv"><span class="iq">IQ</span>CSV Export</button>`;
  anchor.insertBefore(bar, anchor.firstChild);

  injectEngagedCard(anchor, bar);

  bar.querySelectorAll<HTMLElement>("[data-tab]").forEach((button) => {
    button.addEventListener("click", async () => {
      const tab = button.dataset.tab!;
      if (!state.videos) {
        openSheet("Loading your videos…", () => `<p class="muted">Fetching public video data…</p>`);
        await getVideos();
      }
      const titles: Record<string, string> = {
        optimize: "Optimize",
        ab: "A/B Tests",
        csv: "CSV Export",
      };
      openSheet(titles[tab] ?? "PerfectIQ", () => sheetBody(tab));
      if (tab === "ab") bindAbSheet();
      if (tab === "csv") bindCsvSheet();
      if (tab === "optimize") bindOptimizeSheet();
    });
  });
}

/** vidIQ-style engaged-views strip, from data we can actually see. */
function injectEngagedCard(anchor: HTMLElement, bar: HTMLElement) {
  if (document.getElementById(`${PREFIX}-engaged`)) return;
  const card = document.createElement("div");
  card.id = `${PREFIX}-engaged`;
  card.className = "piqcard";
  card.style.marginTop = "4px";
  card.innerHTML = `
    <h3><span class="iq">IQ</span>Engaged views <span style="font-size:9px;font-weight:700;letter-spacing:.08em;color:#6f7a83;text-transform:uppercase">estimate</span></h3>
    <p class="sub">Likes and comments on your recent uploads — a stand-in for engaged views, because YouTube keeps watch-based engaged views in Analytics.</p>
    <div class="row">
      <div class="cell"><span>Engaged</span><b id="piq-e-total">—</b></div>
      <div class="cell"><span>Per video</span><b id="piq-e-avg">—</b></div>
      <div class="cell"><span>Engagement</span><b id="piq-e-rate">—</b></div>
      <div class="cell"><span>Best</span><b id="piq-e-best" style="font-size:12px">—</b></div>
    </div>`;
  bar.parentElement?.insertBefore(card, bar.nextSibling);

  void getVideos().then(updateEngagedCard);
}

function updateEngagedCard() {
  const card = document.getElementById(`${PREFIX}-engaged`);
  const videos = state.videos;
  if (!card || !videos?.length) return;
  const engaged = (v: Video) => v.likes + v.comments;
  const total = videos.reduce((sum, v) => sum + engaged(v), 0);
  const views = videos.reduce((sum, v) => sum + v.views, 0);
  const best = [...videos].sort((a, b) => engaged(b) - engaged(a))[0];
  const set = (id: string, text: string) => {
    const el = card.querySelector(`#${id}`);
    if (el && el.textContent !== text) el.textContent = text;
  };
  set("piq-e-total", compact(total));
  set("piq-e-avg", compact(total / videos.length));
  set("piq-e-rate", views ? `${((total / views) * 100).toFixed(2)}%` : "—");
  set("piq-e-best", best?.title ?? "—");
}

/* ------------------------------------------------------------------ */
/* Insights shortcuts                                                 */
/* ------------------------------------------------------------------ */

function injectInsightsButtons() {
  if (!/\/analytics/.test(location.pathname)) return;
  const advanced = Array.from(document.querySelectorAll<HTMLElement>("button, ytcp-button")).find(
    (el) => /advanced mode/i.test(el.textContent ?? "")
  );
  const host = advanced?.parentElement;
  if (!host) return;
  if (host.querySelector(`.${PREFIX}-insights`)) return;
  const group = document.createElement("div");
  group.className = "piqinsights";
  group.innerHTML = `
    <button data-go="trends">IQ Outliers</button>
    <button data-go="keywords">IQ Keywords</button>
    <button data-go="seo">IQ Optimize</button>`;
  host.insertBefore(group, advanced ?? null);
  group.querySelectorAll<HTMLElement>("[data-go]").forEach((button) =>
    button.addEventListener("click", () => openTool(button.dataset.go!))
  );
}

/* ------------------------------------------------------------------ */
/* Sidebar entries                                                    */
/* ------------------------------------------------------------------ */

function injectNavItems() {
  const nav =
    document.querySelector<HTMLElement>("ytcp-navigation-drawer #navigation") ??
    document.querySelector<HTMLElement>("ytcp-navigation-drawer");
  if (!nav) return;
  if (nav.querySelector(`.${PREFIX}-nav`)) return;
  const entries: [string, string][] = [
    ["ideas", "Daily Ideas"],
    ["thumbs", "Thumbnail Preview"],
    ["tools", "More Tools"],
  ];
  const holder = document.createElement("div");
  holder.className = `${PREFIX}-nav`;
  holder.style.cssText = "margin-top:6px;border-top:1px solid rgba(255,255,255,.06);padding-top:6px;";
  holder.innerHTML = entries
    .map(
      ([kind, label]) =>
        `<div class="piqnav" data-nav="${kind}"><span class="iq">IQ</span>${label}<span class="ext">↗</span></div>`
    )
    .join("");
  nav.appendChild(holder);
  holder.querySelectorAll<HTMLElement>("[data-nav]").forEach((row) =>
    row.addEventListener("click", async () => {
      const kind = row.dataset.nav!;
      if (!state.videos) await getVideos();
      openSheet(kind === "ideas" ? "Daily Ideas" : kind === "thumbs" ? "Thumbnail Preview" : "More Tools", () =>
        sheetBody(kind)
      );
      if (kind === "ideas") void loadIdeas();
      if (kind === "tools") bindTools();
    })
  );
}

/* ------------------------------------------------------------------ */
/* Community insights                                                 */
/* ------------------------------------------------------------------ */

function injectCommunityCard() {
  if (!/\/community|\/comments/.test(location.pathname)) return;
  const anchor =
    document.querySelector<HTMLElement>("ytcp-comments-section") ??
    document.querySelector<HTMLElement>("ytcp-community") ??
    document.querySelector<HTMLElement>("#comment-section")?.parentElement ??
    null;
  if (!anchor) return;
  if (document.getElementById(`${PREFIX}-community`)) return;

  const card = document.createElement("div");
  card.id = `${PREFIX}-community`;
  card.className = "piqcard";
  card.innerHTML = `
    <h3><span class="iq">IQ</span>Comment insights</h3>
    <p class="sub">Built from public comment counts on your uploads — YouTube doesn't expose comment text without an API key, so themes are only counted, never guessed.</p>
    <div class="row">
      <div class="cell"><span>Comments</span><b id="piq-c-total">—</b></div>
      <div class="cell"><span>Avg / video</span><b id="piq-c-avg">—</b></div>
      <div class="cell"><span>Comment rate</span><b id="piq-c-rate">—</b></div>
      <div class="cell"><span>Top video</span><b id="piq-c-top" style="font-size:12px">—</b></div>
    </div>
    <div class="list" id="piq-c-list"></div>
    <button class="more" data-community-open>See which uploads drive comments</button>`;
  anchor.insertBefore(card, anchor.firstChild);

  card.querySelector("[data-community-open]")?.addEventListener("click", () => openTool("optimize"));

  void (async () => {
    const videos = await getVideos();
    const total = videos.reduce((sum, v) => sum + v.comments, 0);
    const views = videos.reduce((sum, v) => sum + v.views, 0);
    const top = [...videos].sort((a, b) => b.comments - a.comments).slice(0, 4);
    card.querySelector("#piq-c-total")!.textContent = compact(total);
    card.querySelector("#piq-c-avg")!.textContent = videos.length ? compact(total / videos.length) : "—";
    card.querySelector("#piq-c-rate")!.textContent = views ? `${((total / views) * 100).toFixed(2)}%` : "—";
    card.querySelector("#piq-c-top")!.textContent = top[0]?.title ?? "—";
    const list = card.querySelector("#piq-c-list")!;
    list.innerHTML = top
      .map(
        (v) => `<div class="item"><span class="dot"></span><b>${compact(v.comments)}</b>
        <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(v.title)}</span></div>`
      )
      .join("");
  })();
}

/* ------------------------------------------------------------------ */
/* Sheet bindings                                                     */
/* ------------------------------------------------------------------ */

function bindOptimizeSheet() {
  state.sheet?.shadow.querySelectorAll<HTMLElement>("[data-opt]").forEach((button) =>
    button.addEventListener("click", () => {
      const video = state.videos?.find((v) => v.id === button.dataset.opt);
      state.seoTitle = video?.title ?? "";
      openTool("seo");
    })
  );
}

function bindAbSheet() {
  const shadow = state.sheet?.shadow;
  if (!shadow) return;
  shadow.querySelector("[data-act='ab-save']")?.addEventListener("click", () => {
    const value = (id: string) => (shadow.querySelector<HTMLInputElement>(`#${id}`)?.value ?? "").trim();
    const plan: AbPlan = {
      id: String(Date.now()),
      video: value("piq-ab-video"),
      a: value("piq-ab-a"),
      b: value("piq-ab-b"),
      note: value("piq-ab-note"),
      at: Date.now(),
    };
    if (!plan.video || !plan.a || !plan.b) return;
    readPlans((plans) => writePlans([plan, ...plans].slice(0, 25), () => renderSheet()));
  });
  shadow.querySelector("[data-act='ab-open']")?.addEventListener("click", () => {
    window.open("https://studio.youtube.com/", "_blank");
  });
}

function bindCsvSheet() {
  state.sheet?.shadow.querySelector("[data-act='csv']")?.addEventListener("click", () => {
    downloadCsv();
  });
}

function bindTools() {
  state.sheet?.shadow.querySelectorAll<HTMLElement>("[data-tool]").forEach((row) =>
    row.addEventListener("click", () => openTool(row.dataset.tool!))
  );
}

/* ---------------- inline tool bindings ---------------- */

function copy(text: string) {
  try {
    void navigator.clipboard.writeText(text);
  } catch {
    /* clipboard blocked */
  }
}

function bindFitSheet() {
  const shadow = state.sheet?.shadow;
  if (!shadow) return;
  shadow.querySelector("[data-act='fit']")?.addEventListener("click", () => {
    const title = shadow.querySelector<HTMLInputElement>("#piq-fit-title")?.value ?? "";
    const videos = state.videos ?? [];
    const out = shadow.querySelector<HTMLElement>("#piq-fit-out");
    if (!out) return;
    if (!videos.length) {
      out.innerHTML = `<div class="muted">No channel data yet — open this from your own Studio channel.</div>`;
      return;
    }
    let fit: FitResult;
    try {
      fit = creatorFit({ title }, videos, videos[0]!.channelTitle);
    } catch {
      out.innerHTML = `<div class="muted">Could not score that idea.</div>`;
      return;
    }
    if (fit.insufficient || fit.score === null) {
      out.innerHTML = `<div class="muted">${esc(fit.summary)}</div>`;
      return;
    }
    out.innerHTML = `
      <div style="display:flex;align-items:center;gap:14px">
        <div style="width:72px;height:72px;border-radius:20px;display:grid;place-items:center;
          background:#c9ff4a;color:#0b0d0f;font-size:28px;font-weight:750;letter-spacing:-.04em">${fit.score}</div>
        <div>
          <div style="font-weight:650;font-size:14px">${esc(fit.label)}</div>
          <div class="muted" style="margin-top:2px">${esc(fit.factors[0]?.evidence ?? fit.summary)}</div>
        </div>
      </div>
      <div class="list" style="margin-top:12px">
        ${fit.factors
          .map(
            (f) => `<div class="item"><span class="grow">${esc(f.label)}</span>
              <b>${f.score}/100</b><span style="color:#6f7a83">${esc(f.confidence)}</span></div>`
          )
          .join("")}
      </div>
      <p class="muted" style="margin-top:10px">${esc(fit.nextStep)}</p>`;
  });
  shadow.querySelector("[data-act='fit-open']")?.addEventListener("click", () => openTool("dna"));
}

function bindDnaSheet() {
  /* static render */
}

function bindKeywordsSheet() {
  const shadow = state.sheet?.shadow;
  shadow?.querySelector("[data-act='kw']")?.addEventListener("click", async () => {
    const q = shadow.querySelector<HTMLInputElement>("#piq-kw")?.value.trim() ?? "";
    const out = shadow.querySelector<HTMLElement>("#piq-kw-out");
    if (!q || !out) return;
    out.innerHTML = `<div class="muted">Researching…</div>`;
    try {
      const report = await send<KeywordReport>({ type: "piq:api", method: "keywords", q });
      out.innerHTML = `
        <table>
          <thead><tr><th>Term</th><th>Volume</th><th>Competition</th><th>Opportunity</th></tr></thead>
          <tbody>${report.related
            .slice(0, 12)
            .map(
              (term) => `<tr><td>${esc(term.term)}</td><td>${compact(term.volume)}</td>
                <td>${Math.round(term.competition)}</td><td class="score ${scoreClass(term.opportunity)}">${Math.round(
                term.opportunity
              )}</td></tr>`
            )
            .join("")}</tbody>
        </table>`;
    } catch (error) {
      out.innerHTML = `<div class="muted">${esc(error instanceof Error ? error.message : "Could not research that.")}</div>`;
    }
  });
}

async function loadTrending() {
  const host = state.sheet?.shadow.querySelector<HTMLElement>("#piq-trending");
  if (!host) return;
  try {
    const result = await send<{ videos: Video[] }>({
      type: "piq:api",
      method: "trending",
      region: "US",
      category: "0",
    });
    host.innerHTML = result.videos
      .slice(0, 10)
      .map(
        (video) => `<div class="item"><span class="grow">${esc(video.title)}</span>
          <b>${compact(video.views)}</b><span style="color:#6f7a83">${video.engagementRate.toFixed(1)}%</span></div>`
      )
      .join("");
  } catch {
    host.innerHTML = `<div class="muted">Trends need a YouTube API key or the demo dataset.</div>`;
  }
}

function bindSeoSheet() {
  const shadow = state.sheet?.shadow;
  if (!shadow) return;
  const out = () => shadow.querySelector<HTMLElement>("#piq-seo-out");
  const title = () => shadow.querySelector<HTMLInputElement>("#piq-seo-title")?.value.trim() ?? "";

  const suggest = async (kind: "title" | "tags") => {
    const host = out();
    if (!host) return;
    host.innerHTML = `<div class="muted">Writing ${kind === "title" ? "titles" : "tags"}…</div>`;
    try {
      const result = await send<{ items: { text: string; note?: string }[] }>({
        type: "piq:api",
        method: "suggest",
        kind,
        topic: title() || "youtube growth",
        count: kind === "title" ? 4 : 10,
      });
      host.innerHTML = result.items
        .map(
          (item) => `<div class="item"><span class="grow">${esc(item.text)}</span>
            ${item.note ? `<b>${esc(item.note)}</b>` : ""}
            <button data-copy="${esc(item.text)}" title="Copy">⧉</button></div>`
        )
        .join("");
      host.querySelectorAll<HTMLElement>("[data-copy]").forEach((button) =>
        button.addEventListener("click", () => copy(button.dataset.copy ?? ""))
      );
    } catch (error) {
      host.innerHTML = `<div class="muted">${esc(error instanceof Error ? error.message : "Could not write suggestions.")}</div>`;
    }
  };

  shadow.querySelector("[data-act='seo-titles']")?.addEventListener("click", () => void suggest("title"));
  shadow.querySelector("[data-act='seo-tags']")?.addEventListener("click", () => void suggest("tags"));
}

function bindThumbSheet() {
  const shadow = state.sheet?.shadow;
  shadow?.querySelector("[data-act='thumb']")?.addEventListener("click", async () => {
    const prompt = shadow.querySelector<HTMLInputElement>("#piq-thumb-prompt")?.value.trim() ?? "";
    const out = shadow.querySelector<HTMLElement>("#piq-thumb-out");
    if (!prompt || !out) return;
    out.innerHTML = `<div class="muted">Generating a 1280×720 thumbnail…</div>`;
    try {
      const result = await send<{ image: string }>({
        type: "piq:api",
        method: "thumbnail",
        prompt,
        engine: "free",
        aspectRatio: "16:9",
      });
      out.innerHTML = `<img src="${esc(result.image)}" style="width:100%;border-radius:10px" />
        <a href="${esc(result.image)}" download="perfectiq-thumbnail.png" class="btn" style="display:inline-block;margin-top:10px;text-decoration:none">Download</a>`;
    } catch (error) {
      out.innerHTML = `<div class="muted">${esc(error instanceof Error ? error.message : "Could not generate a thumbnail.")}</div>`;
    }
  });
}

function bindCompareSheet() {
  const shadow = state.sheet?.shadow;
  shadow?.querySelector("[data-act='cmp']")?.addEventListener("click", async () => {
    const q = shadow.querySelector<HTMLInputElement>("#piq-cmp")?.value.trim() ?? "";
    const out = shadow.querySelector<HTMLElement>("#piq-cmp-out");
    if (!q || !out) return;
    out.innerHTML = `<div class="muted">Looking up that channel…</div>`;
    try {
      const result = await send<{ channels: Channel[] }>({
        type: "piq:api",
        method: "compare",
        queries: [state.videos?.[0]?.channelTitle ?? "my channel", q],
      });
      out.innerHTML = `<div class="list">${result.channels
        .map(
          (channel) => `<div class="item"><span class="grow">${esc(channel.title)}</span>
            <b>${compact(channel.subscribers)}</b><span style="color:#6f7a83">${compact(
              channel.avgViews
            )} avg</span></div>`
        )
        .join("")}</div>`;
    } catch (error) {
      out.innerHTML = `<div class="muted">${esc(error instanceof Error ? error.message : "Could not compare.")}</div>`;
    }
  });
}

async function loadIdeas() {
  const videos = state.videos ?? (await getVideos());
  const best = [...videos].sort((a, b) => b.score - a.score)[0];
  const topic = best?.title ?? "youtube growth";
  const host = state.sheet?.shadow.querySelector("#piq-ideas");
  if (!host) return;
  try {
    const result = await send<{ items: { text: string; note?: string }[] }>({
      type: "piq:api",
      method: "suggest",
      kind: "title",
      topic,
      count: 6,
    });
    host.innerHTML = result.items
      .map(
        (item) => `<div class="item"><span style="flex:1">${esc(item.text)}</span>${
          item.note ? `<b>${esc(item.note)}</b>` : ""
        }</div>`
      )
      .join("");
  } catch {
    host.innerHTML = `<div class="muted">Could not write ideas. Reload PerfectIQ and try again.</div>`;
  }
  state.sheet?.shadow.querySelector("[data-act='ideas']")?.addEventListener("click", () => void loadIdeas());
}

/* ------------------------------------------------------------------ */
/* Sync                                                               */
/* ------------------------------------------------------------------ */

window.addEventListener("piq:open-tool", (event) => {
  const kind = String((event as CustomEvent).detail ?? "tools");
  if (!TOOL_TITLES[kind]) return;
  void getVideos().then(() => openTool(kind));
});

export function syncStudioTabs(force = false) {
  if (!force && !/studio\.youtube\.com$/.test(location.hostname)) return;
  ensurePageStyles();
  try {
    injectContentTabs();
    updateEngagedCard();
    injectInsightsButtons();
    injectNavItems();
    injectCommunityCard();
  } catch {
    /* never break YouTube Studio */
  }
}
