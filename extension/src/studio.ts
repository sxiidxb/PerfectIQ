import { syncInlineSuggestions } from "./inline";
import { buildDiagnosticReport } from "./diagnostics";
import { syncStudioTabs } from "./studioTabs";
import { localSuggestions } from "../../shared/coach";
import { analyzeMetadata, type SeoCheck, type SeoReport } from "../../shared/score";
import { buildPublishReport, type PublishReport, type ReportFix } from "../../shared/report";
import type { Video } from "../../shared/types";
import {
  formatMetadata,
  inferKeyword,
  metadataCounts,
  publishReadiness,
  type MetadataCounts,
} from "./uploadChecks";

interface Suggestion {
  text: string;
  note?: string;
  why?: string;
}

type Kind = "title" | "tags" | "description" | "thumbnail";
type DockView = "overview" | "coach" | "report";
type PanelMode = "inline" | "hidden";

const HOST_ID = "perfectiq-studio-root";
const OPENER_ID = "perfectiq-studio-opener";
const LAYOUT_STYLE_ID = "perfectiq-studio-layout";

let host: HTMLElement | null = null;
let shadow: ShadowRoot | null = null;
let opener: HTMLElement | null = null;
let kind: Kind = "title";
let dockView: DockView = "overview";
let panelOpen = false;
let busy = false;
let suggestionBusy = false;
let magicBusy = false;
let items: Suggestion[] = [];
let source: "ai" | "local" = "local";
let error = "";
let actionNote = "";
let topic = "";
let channel = "";
let thumbImage = "";
let thumbPrompt = "";
let targetKeyword = "";
let keywordTouched = false;
let report: SeoReport | null = null;
let publishReport: PublishReport | null = null;
let reportVideos: Video[] = [];
let reportVideosFor = "";
let reportLoading = false;
let reportError = "";
let reportRequest = 0;
let counts: MetadataCounts = metadataCounts("", "", []);
let metadataSignature = "";
let lastRenderKey = "";
let suggestionRequest = 0;
let lastUrl = "";
let autoOpenedDialog = false;
let wasUploadDialog = false;
let syncTimer: number | null = null;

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

function loadSettings() {
  try {
    chrome.storage.local.get(["myChannel"], (stored) => {
      channel = String(stored.myChannel ?? "");
    });
  } catch {
    channel = "";
  }
}

function visible(el: HTMLElement | null): el is HTMLElement {
  if (!el) return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function activeDialog(): HTMLElement | null {
  const dialogs = Array.from(
    document.querySelectorAll<HTMLElement>("ytcp-uploads-dialog, ytcp-uploads-still-processing-dialog")
  ).filter(visible);
  return dialogs[dialogs.length - 1] ?? null;
}

function searchRoots(): ParentNode[] {
  const dialog = activeDialog();
  return dialog ? [dialog] : [document];
}

function queryFirst<T extends HTMLElement = HTMLElement>(selectors: string): T | null {
  for (const root of searchRoots()) {
    const el = root.querySelector<T>(selectors);
    if (visible(el)) return el;
  }
  return null;
}

function queryVisible<T extends HTMLElement = HTMLElement>(selectors: string): T[] {
  const found: T[] = [];
  const seen = new Set<T>();
  for (const root of searchRoots()) {
    for (const el of Array.from(root.querySelectorAll<T>(selectors))) {
      if (visible(el) && !seen.has(el)) {
        seen.add(el);
        found.push(el);
      }
    }
  }
  return found;
}

function editables(): HTMLElement[] {
  return queryVisible<HTMLElement>(
    "#textbox[contenteditable], [role='textbox'][contenteditable='true'], textarea[aria-label*='title' i]"
  );
}

function titleBox(): HTMLElement | null {
  const direct = queryFirst<HTMLElement>(
    "ytcp-video-title [contenteditable='true'], ytcp-video-title #textbox[contenteditable]"
  );
  if (direct) return direct;
  const boxes = editables();
  return (
    boxes.find((el) => /title/i.test(el.getAttribute("aria-label") ?? "")) ??
    queryFirst<HTMLElement>("ytcp-video-metadata-editor-basic #textbox[contenteditable]") ??
    boxes[0] ??
    null
  );
}

function descriptionBox(): HTMLElement | null {
  const direct = queryFirst<HTMLElement>(
    "ytcp-video-description [contenteditable='true'], ytcp-video-description #textbox[contenteditable]"
  );
  if (direct) return direct;
  const boxes = editables();
  return (
    boxes.find((el) => /tell viewers|description/i.test(el.getAttribute("aria-label") ?? "")) ??
    boxes[boxes.length - 1] ??
    null
  );
}

function tagInput(): HTMLInputElement | null {
  return (
    queryFirst<HTMLInputElement>("ytcp-free-text-chip-bar input#text-input") ??
    queryFirst<HTMLInputElement>("ytcp-free-text-chip-bar input") ??
    queryFirst<HTMLInputElement>("ytcp-chip-bar input") ??
    queryFirst<HTMLInputElement>("input[aria-label='Tags' i]") ??
    null
  );
}

function fileInput(): HTMLInputElement | null {
  for (const root of searchRoots()) {
    const input = root.querySelector<HTMLInputElement>(
      "ytcp-thumbnail-uploader input[type='file'], ytcp-video-thumbnail-editor input[type='file'], input[type='file'][accept*='image']"
    );
    if (input) return input;
  }
  return null;
}

function readEditable(el: HTMLElement | null): string {
  if (!el) return "";
  return (el.innerText || el.textContent || "").replace(/\r\n/g, "\n").trim();
}

function readTitle(): string {
  const text = readEditable(titleBox());
  if (text) return text;
  return document.title.replace(/\s*-\s*YouTube Studio\s*$/, "").replace(/^YouTube Studio$/, "").trim();
}

function readDescription(): string {
  return readEditable(descriptionBox());
}

function cleanChipText(value: string): string {
  return value
    .replace(/\s+/g, " ")
    .replace(/^\s*(remove|delete)\s+/i, "")
    .replace(/^\s*(remove|delete)\s*$/i, "")
    .replace(/\s*(remove|delete)\s*$/i, "")
    .replace(/\s*[×✕✖]\s*$/g, "")
    .trim();
}

function readTags(): string[] {
  const bars = queryVisible<HTMLElement>(
    "ytcp-free-text-chip-bar, ytcp-chip-bar, [aria-label='Tags' i], [role='textbox'][aria-label*='tag' i]"
  );
  const chips: HTMLElement[] = [];
  const seen = new Set<HTMLElement>();
  for (const bar of bars) {
    const chipRoots: ParentNode[] = bar.shadowRoot ? [bar, bar.shadowRoot] : [bar];
    for (const chipRoot of chipRoots) {
      for (const chip of Array.from(
        chipRoot.querySelectorAll<HTMLElement>("ytcp-chip, [role='chip'], .chip, .ytcp-chip")
      )) {
        if (visible(chip) && !seen.has(chip)) {
          seen.add(chip);
          chips.push(chip);
        }
      }
    }
  }
  return chips
    .map((chip) => {
      const named = chip.querySelector<HTMLElement>(
        "[id='chip-text'], [id='text'], .chip-text, .ytcp-chip-text, [data-chip-text]"
      );
      const raw =
        named?.textContent?.trim() ||
        chip.getAttribute("data-tag") ||
        chip.shadowRoot?.textContent?.trim() ||
        chip.getAttribute("aria-label") ||
        chip.textContent ||
        "";
      return cleanChipText(raw);
    })
    .filter(Boolean);
}

function nativeValue(el: HTMLInputElement, value: string) {
  let proto = Object.getPrototypeOf(el) as object | null;
  let assigned = false;
  while (proto) {
    const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
    if (setter) {
      setter.call(el, value);
      assigned = true;
      break;
    }
    proto = Object.getPrototypeOf(proto) as object | null;
  }
  if (!assigned) el.value = value;
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

function insertIntoContentEditable(el: HTMLElement, text: string, replaceAll: boolean) {
  el.focus();
  const selection = window.getSelection();
  const range = document.createRange();
  range.selectNodeContents(el);
  if (!replaceAll) range.collapse(false);
  selection?.removeAllRanges();
  selection?.addRange(range);
  let ok = false;
  try {
    ok = document.execCommand("insertText", false, text);
  } catch {
    ok = false;
  }
  if (!ok) {
    if (replaceAll) el.textContent = text;
    else el.textContent = `${el.textContent ?? ""}${text}`;
  }
  el.dispatchEvent(new InputEvent("input", { bubbles: true, data: text, inputType: "insertText" }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
  el.blur();
}

function addTag(value: string): boolean {
  const input = tagInput();
  const tag = value.trim();
  if (!input || !tag) return false;
  input.focus();
  nativeValue(input, tag);
  for (const type of ["keydown", "keypress", "keyup"]) {
    input.dispatchEvent(
      new KeyboardEvent(type, { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true })
    );
  }
  setTimeout(() => nativeValue(input, ""), 60);
  return true;
}

async function addTags(values: string[]): Promise<number> {
  let added = 0;
  for (const value of values) {
    const tag = value.trim();
    if (!tag || readTags().some((existing) => existing.toLocaleLowerCase() === tag.toLocaleLowerCase())) continue;
    if (addTag(tag)) {
      added++;
      await new Promise((resolve) => setTimeout(resolve, 90));
    }
  }
  return added;
}

function applySuggestion(suggestion: Suggestion) {
  if (kind === "title") {
    const box = titleBox();
    if (!box) return setError("Couldn't find the title box. Open the video details page.");
    insertIntoContentEditable(box, suggestion.text, true);
    return;
  }
  if (kind === "description") {
    const box = descriptionBox();
    if (!box) return setError("Couldn't find the description box. Open the video details page.");
    insertIntoContentEditable(box, suggestion.text, true);
    return;
  }
  if (kind === "tags" && !addTag(suggestion.text)) {
    setError("Couldn't find the tag field. Open the video details page.");
  }
}

function setError(message: string) {
  error = message;
  render();
}

const STYLE = `
:host { all: initial; display: block; width: 100%; margin-top: 16px; }
* { box-sizing: border-box; }
.wrap {
  font-family: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
  color: #f2f5f7; font-size: 12px; line-height: 1.45; letter-spacing: -0.006em;
  -webkit-font-smoothing: antialiased;
}
.panel {
  position: relative; inset: auto; width: 100%; height: auto; max-height: none;
  display: flex; flex-direction: column; overflow: visible;
  background: #0e1114; border: 1px solid rgba(255,255,255,.1);
  border-radius: 12px; box-shadow: none;
}
.head { display: flex; align-items: center; gap: 8px; padding: 12px 14px;
  border-bottom: 1px solid rgba(255,255,255,.08); background: #0e1114; }
.brand { font-size: 13px; font-weight: 750; letter-spacing: -.02em; }
.brand span { color: #c9ff4a; }
.badge-free { font-size: 9.5px; font-weight: 700; letter-spacing: .06em;
  text-transform: uppercase; color: #dcff6b; background: rgba(201,255,74,.1);
  padding: 3px 7px; border: 1px solid rgba(201,255,74,.22); border-radius: 999px; }
.grow { flex: 1; }
.iconb { border: 0; background: transparent; color: #98a2ab; cursor: pointer;
  border-radius: 7px; width: 26px; height: 26px; font-size: 14px; line-height: 1; }
.iconb:hover { background: rgba(255,255,255,.08); color: #fff; }
.view-tabs { display: flex; gap: 4px; padding: 8px 12px 0; }
.view-tab { border: 0; border-radius: 7px; background: transparent; color: #98a2ab;
  font: inherit; font-size: 11px; font-weight: 650; padding: 6px 10px; cursor: pointer; }
.view-tab:hover { color: #f2f5f7; background: rgba(255,255,255,.04); }
.view-tab.active { color: #0b0d0f; background: #c9ff4a; }
.dock-scroll { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; }
:host([data-piq-mode="inline"]) .dock-scroll { overflow: visible; }
.insights { padding: 12px 14px 14px; display: flex; flex-direction: column; gap: 12px;
  border-bottom: 1px solid rgba(255,255,255,.08); }
.score-hero { display: grid; grid-template-columns: 62px minmax(0,1fr); align-items: center; gap: 12px; }
.score-ring { width: 62px; height: 62px; border-radius: 50%; display: grid; place-items: center;
  position: relative; color: #0b0d0f; }
.score-ring::before { content: ""; position: absolute; inset: 5px; border-radius: 50%; background: #0e1114; }
.score-ring span { position: relative; font-size: 20px; font-weight: 800; letter-spacing: -.04em; }
.eyebrow { color: #6f7a83; font-size: 9px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; }
.score-value { margin-top: 2px; font-size: 19px; font-weight: 750; letter-spacing: -.03em; }
.score-label { margin-top: 2px; color: #98a2ab; font-size: 10.5px; line-height: 1.4; }
.readiness { display: inline-flex; align-items: center; gap: 6px; width: fit-content; margin-top: 7px;
  border-radius: 999px; padding: 4px 8px; font-size: 10px; font-weight: 700; }
.readiness::before { content: ""; width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
.readiness.ready { color: #c9ff4a; background: rgba(201,255,74,.1); }
.readiness.work { color: #ffd489; background: rgba(255,200,87,.1); }
.counts { display: grid; grid-template-columns: repeat(2, minmax(0,1fr)); gap: 6px; }
.count { min-width: 0; padding: 8px 9px; border-radius: 8px; background: #171c20;
  border: 1px solid rgba(255,255,255,.06); }
.count span { display: block; color: #6f7a83; font-size: 9px; letter-spacing: .06em; text-transform: uppercase; }
.count b { display: block; margin-top: 2px; color: #e7edf1; font-size: 12px; font-weight: 650;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.keyword-row { display: grid; grid-template-columns: minmax(0,1fr) auto; gap: 6px; align-items: end; }
.keyword-field label { display: block; margin-bottom: 4px; color: #6f7a83; font-size: 9px;
  font-weight: 700; letter-spacing: .07em; text-transform: uppercase; }
.keyword-field input { width: 100%; border: 1px solid rgba(255,255,255,.11); border-radius: 8px;
  background: #101417; color: #f2f5f7; font: inherit; font-size: 11.5px; padding: 8px 9px; outline: none; }
.keyword-field input:focus { border-color: rgba(201,255,74,.55); }
.btn { border: 0; border-radius: 8px; padding: 8px 11px; font: inherit;
  font-size: 11px; font-weight: 700; cursor: pointer; }
.btn.lime { background: #c9ff4a; color: #0b0d0f; }
.btn.lime:hover { background: #d6ff6b; }
.btn.lime:disabled { opacity: .5; cursor: default; }
.btn.ghost { background: rgba(255,255,255,.05); color: #e7edf1;
  border: 1px solid rgba(255,255,255,.12); font-weight: 650; }
.btn.ghost:hover { border-color: rgba(201,255,74,.45); color: #eaffbb; }
.actions { display: grid; grid-template-columns: repeat(2, minmax(0,1fr)); gap: 6px; }
.action-note, .honesty { color: #6f7a83; font-size: 10px; line-height: 1.45; }
.action-note { margin-top: -5px; }
.honesty { padding-top: 9px; border-top: 1px solid rgba(255,255,255,.06); }
.section-head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
.section-head h3 { margin: 0; font-size: 12px; font-weight: 700; letter-spacing: -.01em; }
.section-head span { color: #6f7a83; font-size: 9.5px; }
.checklist { display: flex; flex-direction: column; gap: 10px; }
.check-group { color: #6f7a83; font-size: 9px; font-weight: 700; letter-spacing: .08em;
  text-transform: uppercase; margin-bottom: 4px; }
.check-row { display: grid; grid-template-columns: 18px minmax(0,1fr); gap: 7px; padding: 5px 0; }
.check-icon { width: 16px; height: 16px; border-radius: 50%; display: grid; place-items: center;
  font-size: 10px; font-weight: 800; margin-top: 1px; }
.check-icon.pass { color: #c9ff4a; background: rgba(201,255,74,.12); }
.check-icon.warn { color: #ffd489; background: rgba(255,200,87,.12); }
.check-icon.fail { color: #ffa3a3; background: rgba(255,120,120,.12); }
.check-label { color: #dce3e8; font-size: 11px; font-weight: 650; }
.check-detail { margin-top: 2px; color: #7f8a93; font-size: 10px; line-height: 1.4; }
.coach { display: flex; flex-direction: column; gap: 6px; }
.coach-item { display: grid; grid-template-columns: 22px minmax(0,1fr); gap: 8px;
  padding: 9px; border-radius: 9px; background: #171c20; border: 1px solid rgba(255,255,255,.06); }
.coach-rank { width: 22px; height: 22px; border-radius: 7px; display: grid; place-items: center;
  color: #c9ff4a; background: rgba(201,255,74,.1); font-size: 10px; font-weight: 750; }
.suggestion-tabs { position: sticky; top: 0; z-index: 2; display: flex; gap: 2px; padding: 8px;
  background: #0e1114; border-bottom: 1px solid rgba(255,255,255,.08); }
.tab { flex: 1; border: 0; background: transparent; color: #98a2ab; font: inherit;
  font-size: 10.5px; font-weight: 650; padding: 8px 2px; cursor: pointer;
  border-bottom: 2px solid transparent; }
.tab:hover { color: #f2f5f7; }
.tab.active { color: #c9ff4a; border-bottom-color: #c9ff4a; }
.suggestion-body { padding: 12px; display: flex; flex-direction: column; gap: 10px; }
.topic { display: flex; flex-direction: column; gap: 5px; }
.topic label { font-size: 9px; letter-spacing: .07em; text-transform: uppercase; color: #7f8a93; font-weight: 700; }
.topic textarea { width: 100%; min-height: 56px; resize: vertical; padding: 8px 10px;
  border-radius: 8px; border: 1px solid rgba(255,255,255,.12); background: #101417;
  color: #e7edf1; font: inherit; font-size: 11.5px; line-height: 1.45; outline: none; }
.topic textarea:focus { border-color: rgba(201,255,74,.55); }
.row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.item { display: flex; align-items: flex-start; gap: 8px; padding: 9px 10px;
  border-radius: 9px; background: #171c20; border: 1px solid rgba(255,255,255,.06); }
.item .txt { flex: 1; min-width: 0; font-size: 11.5px; }
.item .note { font-size: 9.5px; font-weight: 700; flex-shrink: 0;
  color: #c9ff4a; background: rgba(201,255,74,.1); padding: 2px 5px; border-radius: 5px; }
.item .note.mid { color: #ffd489; background: rgba(255,200,87,.1); }
.item .note.low { color: #98a2ab; background: rgba(255,255,255,.06); }
.item .add { border: 1px solid rgba(255,255,255,.14); background: transparent;
  color: #f2f5f7; border-radius: 6px; width: 22px; height: 22px; cursor: pointer;
  font-size: 12px; line-height: 1; flex-shrink: 0; }
.item .add:hover { background: #c9ff4a; border-color: #c9ff4a; color: #0b0d0f; }
.item .why { margin-top: 3px; font-size: 9.5px; line-height: 1.4; color: #6f7a83; }
.empty { color: #7f8a93; font-size: 11px; line-height: 1.5; }
.err { color: #ffa3a3; font-size: 10.5px; }
.meta { display: flex; align-items: center; justify-content: space-between;
  font-size: 9.5px; color: #6f7a83; }
.thumb-preview { width: 100%; aspect-ratio: 16/9; object-fit: cover; border-radius: 8px;
  border: 1px solid rgba(255,255,255,.1); background: #101417; }
.note-box { font-size: 9.5px; color: #6f7a83; line-height: 1.45; }
.report-view { padding: 14px; display: flex; flex-direction: column; gap: 14px; }
.report-title { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }
.report-title h2 { margin: 0; font-size: 16px; letter-spacing: -.025em; }
.report-title p { margin: 4px 0 0; color: #7f8a93; font-size: 10.5px; }
.report-refresh { flex-shrink: 0; }
.forecast { padding: 13px; border: 1px solid rgba(201,255,74,.18); border-radius: 12px;
  background: linear-gradient(145deg, rgba(201,255,74,.08), rgba(201,255,74,.015)); }
.forecast-label { color: #9eabb4; font-size: 10px; font-weight: 650; }
.forecast-value { margin-top: 3px; color: #eaffbb; font-size: 25px; font-weight: 800; letter-spacing: -.04em; }
.forecast-basis { margin-top: 4px; color: #7f8a93; font-size: 10px; line-height: 1.4; }
.forecast-chart { display: block; width: 100%; height: 112px; margin-top: 8px; overflow: visible; }
.forecast-chart .grid { stroke: rgba(255,255,255,.08); stroke-width: 1; }
.forecast-chart .area { fill: rgba(201,255,74,.1); }
.forecast-chart .line { fill: none; stroke: #c9ff4a; stroke-width: 2.5; stroke-linecap: round; stroke-linejoin: round; }
.forecast-chart .dot { fill: #0e1114; stroke: #c9ff4a; stroke-width: 2; }
.report-grid { display: grid; grid-template-columns: repeat(3,minmax(0,1fr)); gap: 7px; }
.report-stat { padding: 9px; border-radius: 9px; background: #171c20; border: 1px solid rgba(255,255,255,.06); }
.report-stat span { display: block; color: #6f7a83; font-size: 9px; text-transform: uppercase; letter-spacing: .05em; }
.report-stat b { display: block; margin-top: 3px; font-size: 13px; }
.report-section { display: flex; flex-direction: column; gap: 7px; }
.report-section h3 { margin: 0; font-size: 12px; }
.finding { display: grid; grid-template-columns: 20px minmax(0,1fr); gap: 8px; padding: 9px;
  border-radius: 9px; background: #171c20; border: 1px solid rgba(255,255,255,.06); }
.finding .check-icon { margin-top: 1px; }
.fix { display: grid; grid-template-columns: 24px minmax(0,1fr) auto; align-items: center; gap: 8px;
  width: 100%; padding: 10px; border: 1px solid rgba(255,255,255,.07); border-radius: 9px;
  background: #171c20; color: #e7edf1; font: inherit; text-align: left; cursor: pointer; }
.fix:hover { border-color: rgba(201,255,74,.4); background: rgba(201,255,74,.06); }
.fix-rank { display: grid; place-items: center; width: 23px; height: 23px; border-radius: 7px;
  background: rgba(201,255,74,.1); color: #dcff6b; font-size: 10px; font-weight: 750; }
.fix strong { display: block; font-size: 11px; }
.fix small { display: block; margin-top: 3px; color: #7f8a93; font-size: 9.5px; line-height: 1.4; }
.fix-go { color: #c9ff4a; font-size: 15px; }
@media (max-width: 520px) { .report-grid { grid-template-columns: 1fr; } }
`;

const TABS: { id: Kind; label: string }[] = [
  { id: "title", label: "Titles" },
  { id: "tags", label: "Tags" },
  { id: "description", label: "Description" },
  { id: "thumbnail", label: "Thumbnail" },
];

function esc(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function ensurePanel(): ShadowRoot {
  if (host && shadow && document.documentElement.contains(host)) return shadow;
  host = document.createElement("div");
  host.id = HOST_ID;
  shadow = host.attachShadow({ mode: "open" });
  return shadow;
}

function panelMode(): PanelMode {
  return panelOpen ? "inline" : "hidden";
}

function inlineDockContainer(): HTMLElement | null {
  const dialog = activeDialog();
  if (dialog) {
    return (
      dialog.querySelector<HTMLElement>("#content, .dialog-content, ytcp-video-metadata-editor") ??
      dialog
    );
  }
  return (
    document.querySelector<HTMLElement>("ytcp-video-details-section, #video-details, ytcp-video-metadata-editor") ??
    document.body
  );
}

function updateDockLayout(_mode: PanelMode) {
  document.getElementById(LAYOUT_STYLE_ID)?.remove();
  document.documentElement.classList.remove("piq-studio-dock-open");
  document.documentElement.style.removeProperty("--piq-studio-top");
  document.documentElement.style.removeProperty("--piq-studio-dock-width");
  document.documentElement.style.removeProperty("--piq-studio-dialog-shift");
}

function mountPanel() {
  const mode = panelMode();
  if (mode === "hidden") {
    removePanel();
    return;
  }
  const root = ensurePanel();
  const panelHost = host;
  const previousMode = panelHost?.dataset.piqMode;
  const parent = inlineDockContainer();
  if (parent && panelHost && panelHost.parentElement !== parent) parent.appendChild(panelHost);
  if (panelHost) panelHost.dataset.piqMode = mode;
  if (!root.querySelector(".panel")) root.innerHTML = `<style>${STYLE}</style><div class="wrap"><div class="panel"></div></div>`;
  if (previousMode !== mode) lastRenderKey = "";
  if (!topic) topic = readTitle().slice(0, 80);
  updateDockLayout(mode);
}

function removePanel() {
  host?.remove();
  host = null;
  shadow = null;
  lastRenderKey = "";
}

function ensureOpener() {
  const shouldShow = Boolean(activeDialog()) && !panelOpen;
  if (!shouldShow) {
    opener?.remove();
    opener = null;
    return;
  }
  const parent = inlineDockContainer();
  if (!parent) return;
  if (opener && opener.parentElement !== parent) parent.appendChild(opener);
  if (opener) return;
  opener = document.createElement("div");
  opener.id = OPENER_ID;
  opener.style.cssText = "margin:12px 0;";
  opener.innerHTML = `
    <style>
      #perfectiq-studio-opener button {
        display: flex; align-items: center; justify-content: center; gap: 8px;
        width: 100%; min-height: 42px; border: 1px solid rgba(201,255,74,.3);
        border-radius: 10px; background: #0e1114; color: #dcff6b;
        font: 700 12px Inter, "Segoe UI", sans-serif; cursor: pointer;
      }
      #perfectiq-studio-opener button:hover { background: #171c20; }
    </style>
    <button type="button" title="Open PerfectIQ upload insights" aria-label="Open PerfectIQ upload insights"><b>IQ</b> Open PerfectIQ upload insights</button>`;
  parent.appendChild(opener);
  opener.querySelector("button")?.addEventListener("click", () => {
    panelOpen = true;
    autoOpenedDialog = true;
    error = "";
    mountPanel();
    render();
    ensureOpener();
    requestAnimationFrame(() => host?.scrollIntoView({ block: "end", behavior: "smooth" }));
  });
}

function rebuildPublishReport() {
  publishReport = buildPublishReport(
    {
      title: readTitle(),
      description: readDescription(),
      tags: readTags(),
      keyword: targetKeyword,
    },
    reportVideos,
    channel || reportVideos[0]?.channelTitle || "your channel"
  );
}

async function loadPublishReport(force = false) {
  const id = location.pathname.match(/\/channel\/(UC[\w-]{22})/)?.[1] ?? "";
  if (!id) {
    reportVideos = [];
    reportVideosFor = "";
    reportError = "";
    rebuildPublishReport();
    render();
    return;
  }
  if (!force && reportVideosFor === id && reportVideos.length) {
    rebuildPublishReport();
    render();
    return;
  }
  if (reportLoading) return;
  const request = ++reportRequest;
  reportLoading = true;
  reportError = "";
  render();
  try {
    const result = await send<{ videos: Video[] }>({ type: "piq:api", method: "videos", id });
    if (request !== reportRequest) return;
    reportVideos = result.videos ?? [];
    reportVideosFor = id;
  } catch {
    if (request !== reportRequest) return;
    reportVideos = [];
    reportVideosFor = id;
    reportError = "Public channel uploads couldn't be loaded. The metadata report is still available.";
  } finally {
    if (request === reportRequest) {
      reportLoading = false;
      rebuildPublishReport();
      render();
    }
  }
}

function syncMetadata() {
  const title = readTitle();
  const description = readDescription();
  const tags = readTags();
  if (!keywordTouched) targetKeyword = inferKeyword(title);
  counts = metadataCounts(title, description, tags);
  report = analyzeMetadata({ title, description, tags, keyword: targetKeyword });
  metadataSignature = JSON.stringify({ title, description, tags, keyword: targetKeyword });
  rebuildPublishReport();
}

function checkIcon(status: SeoCheck["status"]): string {
  return status === "pass" ? "✓" : status === "warn" ? "!" : "×";
}

function renderInsights(): string {
  const currentReport = report ?? analyzeMetadata({ title: "", description: "", tags: [], keyword: targetKeyword });
  const currentCounts = counts;
  const readiness = publishReadiness(currentReport, currentCounts);
  const score = Math.round(currentReport.score);
  const trouble = currentReport.checks.filter((check) => check.status === "fail").length;
  const warnings = currentReport.checks.filter((check) => check.status === "warn").length;
  const coachItems = [...currentReport.checks]
    .sort((a, b) => {
      const rank = { fail: 0, warn: 1, pass: 2 };
      return rank[a.status] - rank[b.status] || b.weight - a.weight;
    })
    .slice(0, 5);
  const checklist = `
    <div class="section-head"><h3>Metadata checklist</h3><span>${trouble} to fix · ${warnings} warnings</span></div>
    <div class="checklist">
      ${(["title", "description", "tags", "keywords"] as const)
        .map((group) => {
          const checks = currentReport.checks.filter((check) => check.group === group);
          return `<div class="check-group">${group}</div>${checks
            .map(
              (check) => `<div class="check-row">
                <span class="check-icon ${check.status}" aria-label="${check.status}">${checkIcon(check.status)}</span>
                <div><div class="check-label">${esc(check.label)}</div><div class="check-detail">${esc(check.detail)}</div></div>
              </div>`
            )
            .join("")}`;
        })
        .join("")}
    </div>`;
  const coach = `
    <div class="section-head"><h3>IQ Coach</h3><span>highest-impact fixes first</span></div>
    <div class="coach">
      ${coachItems
        .map(
          (check, index) => `<div class="coach-item">
            <span class="coach-rank">${index + 1}</span>
            <div><div class="check-label">${esc(check.label)}</div><div class="check-detail">${esc(check.detail)}</div></div>
          </div>`
        )
        .join("")}
    </div>`;
  return `
    <div class="score-hero">
      <div class="score-ring" style="background:conic-gradient(#c9ff4a ${score * 3.6}deg,#252c31 0)" aria-label="${score} out of 100"><span>${score}</span></div>
      <div>
        <div class="eyebrow">Optimize</div>
        <div class="score-value">Metadata score ${score}/100</div>
        <div class="score-label">PerfectIQ's metadata score, not a YouTube score.</div>
        <div class="readiness ${readiness.tone}">${readiness.label}</div>
      </div>
    </div>
    <div class="action-note">${esc(readiness.summary)}</div>
    <div class="counts">
      <div class="count"><span>Title</span><b>${currentCounts.titleLength} characters</b></div>
      <div class="count"><span>Description</span><b>${currentCounts.descriptionLength} characters</b></div>
      <div class="count"><span>Tags</span><b>${currentCounts.tagCount} tags · ${currentCounts.tagCharacters} chars</b></div>
      <div class="count"><span>Hashtags</span><b>${currentCounts.hashtagCount} found</b></div>
    </div>
    <div class="keyword-row">
      <div class="keyword-field">
        <label for="piq-keyword">Target keyword</label>
        <input id="piq-keyword" value="${esc(targetKeyword)}" placeholder="Inferred from your title" autocomplete="off" />
      </div>
      <button class="btn ghost" data-act="infer-keyword" title="Infer a keyword from the current title">Infer</button>
    </div>
    <div class="actions">
      <button class="btn lime" data-act="magic" ${busy || magicBusy ? "disabled" : ""}>${magicBusy ? "Filling…" : "Magic Fill"}</button>
      <button class="btn ghost" data-act="copy-metadata">Copy metadata</button>
    </div>
    <div class="action-note">${esc(actionNote || "Magic Fill fills empty title, description and tag fields only.")}</div>
    <div class="honesty">Pre-publish checks only. No private CTR, retention, revenue or estimated views.</div>
    ${dockView === "coach" ? coach : checklist}
  `;
}

function compactViews(value: number): string {
  return new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(value);
}

function renderPublishReport(): string {
  const current = publishReport ?? buildPublishReport(
    { title: readTitle(), description: readDescription(), tags: readTags(), keyword: targetKeyword },
    []
  );
  const max = Math.max(1, ...current.forecast.points.map((point) => point.views));
  const coords = current.forecast.points.map((point, index) => ({
    x: 20 + index * 95,
    y: 94 - (point.views / max) * 72,
  }));
  const line = coords.map((point) => `${point.x},${point.y}`).join(" ");
  const area = `20,98 ${line} 400,98`;
  const demo = reportVideos.length > 0 && reportVideos.every((video) => video.source === "demo");
  return `
    <div class="report-title">
      <div><h2>Pre-publish forecast</h2><p>Public-data estimate · free report</p></div>
      <button class="btn ghost report-refresh" data-act="refresh-report" ${reportLoading ? "disabled" : ""}>${reportLoading ? "Loading…" : "Refresh"}</button>
    </div>
    <div class="forecast">
      <div class="forecast-label">Estimated views per video</div>
      <div class="forecast-value">${current.forecast.high > 0 ? `${compactViews(current.forecast.low)} – ${compactViews(current.forecast.high)}` : "Not enough data"}</div>
      <div class="forecast-basis">${esc(current.forecast.basis)}${demo ? " · demo channel data" : ""}</div>
      <svg class="forecast-chart" viewBox="0 0 420 112" role="img" aria-label="Public upload view distribution from minimum to maximum">
        <line class="grid" x1="20" y1="22" x2="400" y2="22" />
        <line class="grid" x1="20" y1="60" x2="400" y2="60" />
        <line class="grid" x1="20" y1="98" x2="400" y2="98" />
        <polygon class="area" points="${area}" />
        <polyline class="line" points="${line}" />
        ${coords.map((point) => `<circle class="dot" cx="${point.x}" cy="${point.y}" r="3.5" />`).join("")}
        <text x="20" y="111" fill="#6f7a83" font-size="8">MIN</text>
        <text x="187" y="111" fill="#6f7a83" font-size="8">MEDIAN</text>
        <text x="382" y="111" fill="#6f7a83" font-size="8">MAX</text>
      </svg>
    </div>
    <div class="report-grid">
      <div class="report-stat"><span>Publish score</span><b>${current.score}/100 · ${current.grade}</b></div>
      <div class="report-stat"><span>Creator fit</span><b>${current.fit.score == null ? "Need data" : `${current.fit.score}/100`}</b></div>
      <div class="report-stat"><span>Sample used</span><b>${current.cohort.used} uploads</b></div>
    </div>
    ${reportError ? `<div class="err">${esc(reportError)}</div>` : ""}
    <div class="report-section">
      <h3>Findings</h3>
      ${current.findings.length
        ? current.findings.map((finding) => `<div class="finding">
            <span class="check-icon ${finding.tone}">${checkIcon(finding.tone)}</span>
            <div><div class="check-label">${esc(finding.title)}</div><div class="check-detail">${esc(finding.detail)}</div></div>
          </div>`).join("")
        : `<div class="note-box">No blocking metadata findings. Review the title promise against the video before publishing.</div>`}
    </div>
    <div class="report-section">
      <h3>Recommended fixes</h3>
      ${current.fixes.length
        ? current.fixes.map((fix, index) => `<button class="fix" data-fix="${index}">
            <span class="fix-rank">${index + 1}</span>
            <span><strong>${esc(fix.title)}</strong><small>${esc(fix.detail)}</small></span>
            <span class="fix-go">→</span>
          </button>`).join("")
        : `<div class="note-box">No metadata fixes queued.</div>`}
    </div>
    <div class="honesty">${esc(current.note)}</div>
  `;
}

function openReportFix(fix: ReportFix) {
  cancelSuggestionLoad();
  kind = fix.kind === "tags" ? "tags" : fix.kind === "description" ? "description" : "title";
  items = [];
  error = "";
  topic = kind === "title" ? targetKeyword || readTitle() : readTitle();
  actionNote = fix.detail;
  render();
  void loadSuggestions();
}

function renderList(currentTitle: string): string {
  const heading =
    kind === "title" ? "Title suggestions" : kind === "tags" ? "Tag suggestions" : "Description suggestions";
  const list = items.length
    ? items
        .map((item, i) => {
          const note = item.note
            ? `<span class="note ${Number(item.note) < 45 ? "low" : Number(item.note) < 70 ? "mid" : ""}">${esc(item.note)}</span>`
            : "";
          return `<div class="item">
            ${kind === "tags" ? note : ""}
            <div class="txt">${esc(item.text)}${item.why ? `<div class="why">${esc(item.why)}</div>` : ""}</div>
            ${kind === "tags" ? "" : note}
            <button class="add" data-insert="${i}" title="${kind === "tags" ? "Add tag" : "Use this"}">+</button>
          </div>`;
        })
        .join("")
    : `<div class="empty">${
        busy ? "Writing suggestions…" : "No suggestions yet. Add a topic and press Generate."
      }</div>`;
  return `
    <div class="topic">
      <label>${kind === "title" ? "Video topic" : kind === "tags" ? "What is the video about?" : "Video topic"}</label>
      <textarea id="piq-topic" placeholder="${esc(currentTitle || "Describe the video")}">${esc(topic)}</textarea>
    </div>
    <div class="row">
      <button class="btn lime" data-act="generate-list" ${busy ? "disabled" : ""}>${
        busy ? "Generating…" : `Generate ${kind === "tags" ? "tags" : kind === "title" ? "titles" : "descriptions"}`
      }</button>
      ${kind === "tags" && items.length ? `<button class="btn ghost" data-act="add-all">Add all</button><button class="btn ghost" data-act="copy-all">Copy</button>` : ""}
    </div>
    <div class="meta"><span>${heading}</span><span>${busy ? "" : `${items.length} · ${source === "ai" ? "Gemini" : "built-in"}`}</span></div>
    ${error ? `<div class="err">${esc(error)}</div>` : ""}
    ${list}
    <div class="note-box">${
      source === "ai"
        ? "Written by Gemini with your free Google AI key."
        : "Generated locally — no key, no quota, unlimited. Add a free Google AI key in PerfectIQ settings for Gemini-written options."
    }</div>
  `;
}

function renderThumbnail(): string {
  const prompt = thumbPrompt || `${readTitle()} — bold YouTube thumbnail`;
  return `
    <div class="topic">
      <label>Thumbnail prompt</label>
      <textarea id="piq-topic" placeholder="Describe the shot, expression and text">${esc(prompt)}</textarea>
    </div>
    <div class="row">
      <button class="btn lime" data-act="generate" ${busy ? "disabled" : ""}>${
        busy ? "Rendering…" : thumbImage ? "Generate another" : "Generate thumbnail"
      }</button>
      ${thumbImage ? `<button class="btn ghost" data-act="download">Download</button>` : ""}
    </div>
    ${error ? `<div class="err">${esc(error)}</div>` : ""}
    ${
      thumbImage
        ? `<img class="thumb-preview" src="${esc(thumbImage)}" alt="Generated thumbnail" />
           <div class="meta"><span>Free engine · no key, no card</span><span>1280×720</span></div>
           <button class="btn ghost" data-act="use">Try to set as YouTube thumbnail</button>
           <div class="note-box">If YouTube doesn't accept it automatically, download the image and drop it on the thumbnail box. PerfectIQ never uploads anything by itself.</div>`
        : `<div class="empty">${busy ? "The free engine is rendering your thumbnail…" : "Generate a thumbnail from the title, right here in Studio. Free and unlimited (the public image service asks for ~45s between images)."}</div>`
    }
  `;
}

function render() {
  if (!panelOpen) return;
  const mode = panelMode();
  if (mode === "hidden") return;
  mountPanel();
  syncMetadata();
  const root = ensurePanel();
  const panel = root.querySelector<HTMLElement>(".panel");
  if (!panel) return;
  const renderKey = JSON.stringify({
    mode,
    kind,
    dockView,
    busy,
    magicBusy,
    items,
    source,
    error,
    actionNote,
    topic,
    thumbImage,
    thumbPrompt,
    metadataSignature,
    counts,
    report,
    publishReport,
    reportLoading,
    reportError,
  });
  if (renderKey === lastRenderKey && panel.querySelector(".dock-scroll")) return;

  const scroll = root.querySelector<HTMLElement>(".dock-scroll");
  const scrollTop = scroll?.scrollTop ?? 0;
  const active = shadow?.activeElement as HTMLElement | null;
  const activeId = active?.id ?? "";
  const selectionStart = active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement ? active.selectionStart : null;
  const selectionEnd = active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement ? active.selectionEnd : null;
  const title = readTitle();

  panel.innerHTML = `
    <div class="head">
      <span class="badge-free">free</span>
      <span class="brand">Perfect<span>IQ</span></span>
      <span class="grow"></span>
      <button class="iconb" data-act="refresh" title="Refresh suggestions">⟳</button>
      <button class="iconb" data-act="close" title="Close">×</button>
    </div>
    <div class="view-tabs" role="tablist" aria-label="Upload insights views">
      <button class="view-tab ${dockView === "overview" ? "active" : ""}" data-view="overview" role="tab">Overview</button>
      <button class="view-tab ${dockView === "coach" ? "active" : ""}" data-view="coach" role="tab">IQ Coach</button>
      <button class="view-tab ${dockView === "report" ? "active" : ""}" data-view="report" role="tab">Forecast</button>
    </div>
    <div class="dock-scroll">
      ${dockView === "report"
        ? `<section class="report-view" aria-label="Pre-publish forecast report">${renderPublishReport()}</section>`
        : `<section class="insights" aria-label="Pre-publish insights">${renderInsights()}</section>
           <div class="suggestion-tabs" role="tablist" aria-label="Metadata suggestions">
             ${TABS.map((tab) => `<button class="tab ${kind === tab.id ? "active" : ""}" data-tab="${tab.id}" role="tab">${tab.label}</button>`).join("")}
           </div>
           <div class="suggestion-body">${kind === "thumbnail" ? renderThumbnail() : renderList(title)}</div>`}
    </div>
  `;

  panel.querySelectorAll<HTMLElement>("[data-view]").forEach((el) =>
    el.addEventListener("click", () => {
      const next = el.dataset.view;
      dockView = next === "coach" || next === "report" ? next : "overview";
      render();
      if (next === "report") void loadPublishReport();
    })
  );
  panel.querySelectorAll<HTMLElement>("[data-tab]").forEach((el) =>
    el.addEventListener("click", () => {
      cancelSuggestionLoad();
      kind = (el.dataset.tab as Kind) ?? "title";
      items = [];
      error = "";
      if (kind === "thumbnail") thumbPrompt = thumbPrompt || `${readTitle()} — bold YouTube thumbnail, high contrast, big readable text, expressive face`;
      render();
      if (kind !== "thumbnail") void loadSuggestions();
    })
  );
  panel.querySelector("[data-act='close']")?.addEventListener("click", () => {
    panelOpen = false;
    removePanel();
    ensureOpener();
    updateDockLayout("hidden");
  });
  panel.querySelector("[data-act='refresh']")?.addEventListener("click", () => {
    if (kind === "thumbnail") void generateThumb();
    else void loadSuggestions();
  });
  panel.querySelector("[data-act='infer-keyword']")?.addEventListener("click", () => {
    targetKeyword = inferKeyword(readTitle());
    keywordTouched = false;
    render();
  });
  const keywordEl = panel.querySelector<HTMLInputElement>("#piq-keyword");
  keywordEl?.addEventListener("input", () => {
    targetKeyword = keywordEl.value;
    keywordTouched = true;
    render();
  });
  panel.querySelector("[data-act='magic']")?.addEventListener("click", () => void magicFill());
  panel.querySelector("[data-act='copy-metadata']")?.addEventListener("click", () => void copyMetadata());
  panel.querySelector("[data-act='refresh-report']")?.addEventListener("click", () => void loadPublishReport(true));
  panel.querySelectorAll<HTMLElement>("[data-fix]").forEach((el) =>
    el.addEventListener("click", () => {
      const fix = publishReport?.fixes[Number(el.dataset.fix)];
      if (fix) openReportFix(fix);
    })
  );
  const topicEl = panel.querySelector<HTMLTextAreaElement>("#piq-topic");
  topicEl?.addEventListener("input", () => {
    if (kind === "thumbnail") thumbPrompt = topicEl.value;
    else topic = topicEl.value;
  });
  panel.querySelectorAll<HTMLElement>("[data-insert]").forEach((el) =>
    el.addEventListener("click", () => {
      const suggestion = items[Number(el.dataset.insert)];
      if (!suggestion) return;
      error = "";
      applySuggestion(suggestion);
      render();
    })
  );
  panel.querySelector("[data-act='generate-list']")?.addEventListener("click", () => void loadSuggestions());
  panel.querySelector("[data-act='add-all']")?.addEventListener("click", () => void addAllTags());
  panel.querySelector("[data-act='copy-all']")?.addEventListener("click", () => void copySuggestions());
  panel.querySelector("[data-act='generate']")?.addEventListener("click", () => void generateThumb());
  panel.querySelector("[data-act='download']")?.addEventListener("click", () => {
    if (!thumbImage) return;
    const link = document.createElement("a");
    link.href = thumbImage;
    link.download = "perfectiq-thumbnail.png";
    document.body.appendChild(link);
    link.click();
    link.remove();
  });
  panel.querySelector("[data-act='use']")?.addEventListener("click", () => void useAsThumbnail());

  if (scroll) scroll.scrollTop = scrollTop;
  if (activeId) {
    const next = root.querySelector<HTMLElement>(`#${CSS.escape(activeId)}`);
    if (next) {
      next.focus({ preventScroll: true });
      if (next instanceof HTMLInputElement || next instanceof HTMLTextAreaElement) {
        if (selectionStart !== null && selectionEnd !== null) next.setSelectionRange(selectionStart, selectionEnd);
      }
    }
  }
  lastRenderKey = renderKey;
}

function cancelSuggestionLoad() {
  suggestionRequest++;
  if (suggestionBusy) {
    suggestionBusy = false;
    busy = false;
  }
}

async function loadSuggestions() {
  if (kind === "thumbnail") return;
  const request = ++suggestionRequest;
  suggestionBusy = true;
  busy = true;
  error = "";
  render();
  try {
    const topicValue = (topic || readTitle()).trim();
    if (!topicValue) throw new Error("Type what the video is about first.");
    const result = await send<{ items: Suggestion[]; source: "ai" | "local" }>({
      type: "piq:api",
      method: "suggest",
      kind,
      topic: topicValue,
      channel,
      current: readTitle(),
    });
    if (request !== suggestionRequest) return;
    items = result.items ?? [];
    source = result.source === "ai" ? "ai" : "local";
  } catch {
    if (request !== suggestionRequest) return;
    const topicValue = (topic || readTitle()).trim();
    items = localSuggestions({
      kind: kind as "title" | "tags" | "description",
      topic: topicValue,
      channel,
      current: readTitle(),
    }).items;
    source = "local";
    error = "";
  } finally {
    if (request === suggestionRequest) {
      suggestionBusy = false;
      busy = false;
      render();
    }
  }
}

async function generateThumb() {
  if (busy) return;
  busy = true;
  error = "";
  render();
  const input = shadow?.querySelector<HTMLTextAreaElement>("#piq-topic");
  const prompt = (input?.value || thumbPrompt || readTitle()).trim();
  thumbPrompt = prompt;
  try {
    const result = await send<{ image: string }>({
      type: "piq:api",
      method: "thumbnail",
      prompt,
      engine: "free",
      aspectRatio: "16:9",
    });
    thumbImage = result.image;
  } catch (e) {
    error = e instanceof Error ? e.message : "Could not generate a thumbnail.";
  } finally {
    busy = false;
    render();
  }
}

async function useAsThumbnail() {
  const input = fileInput();
  if (!input || !thumbImage) {
    error = "YouTube's thumbnail upload box isn't on this screen. Download the image instead.";
    render();
    return;
  }
  try {
    const blob = await (await fetch(thumbImage)).blob();
    const file = new File([blob], "perfectiq-thumbnail.png", { type: blob.type || "image/png" });
    const transfer = new DataTransfer();
    transfer.items.add(file);
    input.files = transfer.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
    input.dispatchEvent(new Event("input", { bubbles: true }));
    error = "";
  } catch {
    error = "Could not hand the file to YouTube. Download it and drag it in instead.";
  }
  render();
}

async function writeClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {}
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.style.cssText = "position:fixed;left:-9999px;top:0;";
  document.body.appendChild(textarea);
  textarea.select();
  let copied = false;
  try {
    copied = document.execCommand("copy");
  } catch {
    copied = false;
  }
  textarea.remove();
  return copied;
}

async function copyMetadata() {
  const title = readTitle();
  const description = readDescription();
  const tags = readTags();
  if (!title && !description && !tags.length) {
    actionNote = "Add metadata before copying it.";
    render();
    return;
  }
  const copied = await writeClipboard(formatMetadata(title, description, tags));
  actionNote = copied ? "Metadata copied to your clipboard." : "Clipboard access was blocked by this page.";
  render();
}

async function copySuggestions() {
  const copied = await writeClipboard(items.map((item) => item.text).join(", "));
  actionNote = copied ? "Suggestions copied to your clipboard." : "Clipboard access was blocked by this page.";
  render();
}

async function addAllTags() {
  const added = await addTags(items.slice(0, 15).map((item) => item.text));
  actionNote = added ? `Added ${added} tags.` : "No new tags to add.";
  render();
}

async function magicFill() {
  if (magicBusy || busy) return;
  const title = readTitle();
  const description = readDescription();
  const tags = readTags();
  if (title && description && tags.length) {
    actionNote = "Title, description and tags are already filled.";
    render();
    return;
  }
  const subject = (targetKeyword || topic || title).trim();
  if (!subject) {
    actionNote = "Add a title or target keyword so Magic Fill knows what the video is about.";
    render();
    return;
  }
  magicBusy = true;
  error = "";
  actionNote = "";
  render();
  try {
    const requested: Kind[] = [];
    if (!title) requested.push("title");
    if (!description) requested.push("description");
    if (!tags.length) requested.push("tags");
    const results = await Promise.all(
      requested.map((requestedKind) =>
        send<{ items: Suggestion[] }>({
          type: "piq:api",
          method: "suggest",
          kind: requestedKind,
          topic: subject,
          current: title,
          count: requestedKind === "tags" ? 12 : 1,
        })
      )
    );
    const resultFor = (requestedKind: Kind) => results[requested.indexOf(requestedKind)]?.items ?? [];
    const filled: string[] = [];
    if (!title) {
      const suggestion = resultFor("title")[0];
      const box = titleBox();
      if (suggestion && box) {
        insertIntoContentEditable(box, suggestion.text, true);
        filled.push("title");
      }
    }
    if (!description) {
      const suggestion = resultFor("description")[0];
      const box = descriptionBox();
      if (suggestion && box) {
        insertIntoContentEditable(box, suggestion.text, true);
        filled.push("description");
      }
    }
    if (!tags.length) {
      const added = await addTags(resultFor("tags").map((item) => item.text));
      if (added) filled.push(`${added} tags`);
    }
    topic = subject;
    actionNote = filled.length ? `Magic Fill added ${filled.join(", ")}.` : "The generated fields couldn't be matched to YouTube's inputs.";
  } catch (e) {
    error = e instanceof Error ? e.message : "Magic Fill couldn't finish.";
  } finally {
    magicBusy = false;
    render();
  }
}

function uploadDialogOpen(): boolean {
  return Boolean(activeDialog());
}

function onVideoPage(): boolean {
  return /^\/(video\/|upload|channel\/[^/]+\/videos)/.test(location.pathname) || uploadDialogOpen();
}

function cleanupStudio() {
  removePanel();
  opener?.remove();
  opener = null;
  panelOpen = false;
  updateDockLayout("hidden");
}

function sync() {
  const upload = uploadDialogOpen();
  if (location.href !== lastUrl) {
    lastUrl = location.href;
    cancelSuggestionLoad();
    items = [];
    error = "";
    actionNote = "";
    busy = false;
    magicBusy = false;
    topic = "";
    thumbImage = "";
    thumbPrompt = "";
    targetKeyword = "";
    keywordTouched = false;
    report = null;
    publishReport = null;
    reportVideos = [];
    reportVideosFor = "";
    reportError = "";
    reportRequest++;
    metadataSignature = "";
    panelOpen = false;
    autoOpenedDialog = false;
    removePanel();
  }
  if (!wasUploadDialog && upload) {
    cancelSuggestionLoad();
    items = [];
    error = "";
    actionNote = "";
    topic = "";
    thumbImage = "";
    thumbPrompt = "";
    targetKeyword = "";
    keywordTouched = false;
    report = null;
    publishReport = null;
    reportVideos = [];
    reportVideosFor = "";
    reportError = "";
    reportRequest++;
    metadataSignature = "";
    lastRenderKey = "";
  }
  if (wasUploadDialog && !upload) {
    panelOpen = false;
    autoOpenedDialog = false;
    removePanel();
  }
  wasUploadDialog = upload;

  if (!onVideoPage()) {
    cleanupStudio();
    return;
  }

  try {
    syncInlineSuggestions(true);
    syncStudioTabs();
  } catch {}

  if (upload && !panelOpen && !autoOpenedDialog) {
    autoOpenedDialog = true;
    panelOpen = true;
  }
  if (!upload) autoOpenedDialog = false;

  const mode = panelMode();
  if (mode === "hidden") {
    removePanel();
    updateDockLayout(mode);
  } else {
    mountPanel();
    render();
  }
  ensureOpener();
  if (upload) void loadPublishReport();
}

function scheduleSync() {
  if (syncTimer !== null) return;
  syncTimer = window.setTimeout(() => {
    syncTimer = null;
    sync();
  }, 180);
}

loadSettings();
setInterval(sync, 1200);
setTimeout(sync, 900);
window.addEventListener("resize", scheduleSync);
window.addEventListener("yt-navigate-finish", () => window.setTimeout(sync, 300));

if ("MutationObserver" in window) {
  const observer = new MutationObserver(() => {
    if (onVideoPage()) scheduleSync();
  });
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ["aria-label", "placeholder", "value", "hidden"],
  });
}

window.addEventListener("piq:open-kind", (event) => {
  const next = (event as CustomEvent).detail;
  if (next !== "title" && next !== "tags" && next !== "description" && next !== "thumbnail") return;
  cancelSuggestionLoad();
  kind = next;
  items = [];
  error = "";
  panelOpen = true;
  mountPanel();
  render();
  if (panelMode() === "inline") requestAnimationFrame(() => host?.scrollIntoView({ block: "end", behavior: "smooth" }));
  if (next !== "thumbnail") void loadSuggestions();
});

window.addEventListener("piq:magic-fill", (event) => {
  const detail = (event as CustomEvent<{ title?: string; description?: string }>).detail ?? {};
  if (detail.title) {
    const box = titleBox();
    if (box) insertIntoContentEditable(box, detail.title, true);
  }
  if (detail.description) {
    const box = descriptionBox();
    if (box) {
      const current = readDescription();
      insertIntoContentEditable(box, current ? `\n\n${detail.description}` : detail.description, false);
    }
  }
  syncMetadata();
  render();
});

// Guarded so the module also loads in a plain page (tests, previews) where the
// extension runtime APIs are absent.
const studioRuntime = (globalThis as { chrome?: typeof chrome }).chrome?.runtime;
studioRuntime?.onMessage?.addListener((message, _sender, sendResponse) => {
  if (message?.type !== "piq:diagnostics") return;
  sendResponse({ data: buildDiagnosticReport() });
});
