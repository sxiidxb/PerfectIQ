import { extractCaptionTracks } from "../../shared/transcript";
import type {
  CaptionTrack,
  TranscriptBundle,
  TranscriptFaq,
  TranscriptInsight,
  TranscriptSegment,
} from "../../shared/transcript";

type TabId = "transcript" | "summary" | "insights" | "faqs";
type PanelStatus = "loading" | "ready" | "empty" | "error";
type JsonRecord = Record<string, unknown>;

interface PanelState {
  videoId: string;
  host: HTMLDivElement;
  shadow: ShadowRoot;
  shell: HTMLElement;
  tabs: HTMLElement;
  content: HTMLElement;
  localBadge: HTMLElement;
  statusText: HTMLElement;
  titleText: HTMLElement;
  footnote: HTMLElement;
  toggleButton: HTMLButtonElement;
  title: string;
  tracks: CaptionTrack[];
  language: string;
  bundle: TranscriptBundle | null;
  status: PanelStatus;
  error: string;
  open: boolean;
  tab: TabId;
  query: string;
  request: number;
  observer: MutationObserver | null;
}

const HOST_ID = "perfectiq-transcript-tools";
const CONTENT_ID = "perfectiq-transcript-content";
const TAB_LABELS: Array<{ id: TabId; label: string }> = [
  { id: "transcript", label: "Transcript" },
  { id: "summary", label: "Summary" },
  { id: "insights", label: "Insights" },
  { id: "faqs", label: "FAQs" },
];

const STYLE = `
:host { all: initial; display: block; position: static; width: 100%; margin: 12px 0 18px; color-scheme: dark; }
* { box-sizing: border-box; }
button, input, select { font: inherit; }
button { cursor: pointer; }
.piq-transcript {
  position: static; width: 100%; max-width: 100%; margin: 0; overflow: hidden;
  border: 1px solid rgba(255,255,255,.1); border-radius: 14px; background: #12161a;
  color: #f2f5f7; font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
  font-size: 13px; line-height: 1.5; -webkit-font-smoothing: antialiased;
}
.panel-header { display: flex; align-items: center; gap: 10px; min-height: 58px; padding: 10px 14px; background: #15191d; }
.brand-mark {
  display: grid; place-items: center; flex: 0 0 30px; width: 30px; height: 30px;
  border-radius: 9px; background: #c9ff4a; color: #0b0d0f; font-size: 11px; font-weight: 850; letter-spacing: -.05em;
}
.heading { flex: 1; min-width: 0; }
.title-row { display: flex; align-items: center; flex-wrap: wrap; gap: 7px; }
.title-row strong { font-size: 13px; font-weight: 700; letter-spacing: -.01em; }
.local-badge {
  display: inline-flex; align-items: center; min-height: 20px; padding: 2px 7px; border: 1px solid rgba(201,255,74,.22);
  border-radius: 999px; background: rgba(201,255,74,.09); color: #dcff6b; font-size: 9px; font-weight: 700; letter-spacing: .02em;
}
.local-badge[data-state="empty"], .local-badge[data-state="error"] { border-color: rgba(255,255,255,.12); background: rgba(255,255,255,.04); color: #98a2ab; }
.video-title { overflow: hidden; margin-top: 1px; color: #98a2ab; font-size: 10.5px; text-overflow: ellipsis; white-space: nowrap; }
.status-text { flex: 0 0 auto; color: #98a2ab; font-size: 10px; font-variant-numeric: tabular-nums; }
.icon-button {
  display: grid; place-items: center; flex: 0 0 28px; width: 28px; height: 28px; padding: 0;
  border: 1px solid rgba(255,255,255,.09); border-radius: 8px; background: rgba(255,255,255,.03); color: #c7d0d8;
  font-size: 16px; line-height: 1;
}
.icon-button:hover { border-color: rgba(201,255,74,.4); background: rgba(201,255,74,.08); color: #eaffbb; }
.panel-body { display: flex; flex-direction: column; border-top: 1px solid rgba(255,255,255,.07); }
.collapsed .panel-body { display: none; }
.tabs { display: flex; gap: 4px; padding: 8px 12px 0; border-bottom: 1px solid rgba(255,255,255,.07); }
.tab {
  position: static; flex: 1; min-width: 0; padding: 9px 8px 11px; border: 0; border-bottom: 2px solid transparent;
  background: transparent; color: #98a2ab; font-size: 11.5px; font-weight: 650;
}
.tab:hover:not(:disabled) { color: #f2f5f7; }
.tab.active { border-bottom-color: #c9ff4a; color: #eaffbb; }
.tab:disabled { cursor: default; opacity: .45; }
.content { min-height: 150px; max-height: 660px; overflow: auto; padding: 16px; outline: none; }
.tab-view { display: flex; flex-direction: column; gap: 14px; }
.view-heading { display: flex; align-items: baseline; justify-content: space-between; flex-wrap: wrap; gap: 6px 12px; }
.view-heading h2 { margin: 0; font-size: 14px; font-weight: 700; letter-spacing: -.01em; }
.view-heading span, .muted { color: #98a2ab; font-size: 10.5px; }
.transcript-toolbar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.search-wrap { flex: 1; min-width: 210px; }
.search-input, .language-select {
  width: 100%; min-height: 34px; padding: 7px 10px; border: 1px solid rgba(255,255,255,.11); border-radius: 8px;
  background: #0e1114; color: #f2f5f7; outline: none; font-size: 11.5px;
}
.search-input::placeholder { color: #6f7a83; }
.search-input:focus, .language-select:focus { border-color: rgba(201,255,74,.55); box-shadow: 0 0 0 2px rgba(201,255,74,.09); }
.transcript-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
.button {
  min-height: 32px; padding: 6px 10px; border: 1px solid rgba(255,255,255,.12); border-radius: 8px;
  background: rgba(255,255,255,.04); color: #dfe7ed; font-size: 10.5px; font-weight: 650; white-space: nowrap;
}
.button:hover:not(:disabled) { border-color: rgba(201,255,74,.45); background: rgba(201,255,74,.08); color: #eaffbb; }
.button.primary { border-color: #c9ff4a; background: #c9ff4a; color: #0b0d0f; }
.button.primary:hover:not(:disabled) { background: #d6ff6b; color: #0b0d0f; }
.button:disabled { cursor: default; opacity: .5; }
.download-group { display: inline-flex; overflow: hidden; border: 1px solid rgba(255,255,255,.12); border-radius: 8px; }
.download-group .button { min-height: 30px; border: 0; border-right: 1px solid rgba(255,255,255,.1); border-radius: 0; }
.download-group .button:last-child { border-right: 0; }
.language-row { display: flex; align-items: center; gap: 9px; color: #98a2ab; font-size: 10.5px; }
.language-row label { flex: 1; min-width: 0; }
.language-row select { max-width: 300px; margin-top: 4px; }
.track-label { color: #c7d0d8; }
.notice { min-height: 18px; color: #dcff6b; font-size: 10.5px; }
.notice[data-error="true"] { color: #ffa3a3; }
.result-count { color: #98a2ab; font-size: 10.5px; font-variant-numeric: tabular-nums; }
.segments { display: flex; flex-direction: column; overflow: hidden; border: 1px solid rgba(255,255,255,.07); border-radius: 10px; }
.segment {
  display: grid; grid-template-columns: 66px minmax(0, 1fr); gap: 11px; align-items: start; width: 100%; padding: 10px 12px;
  border: 0; border-bottom: 1px solid rgba(255,255,255,.06); background: #171c20; color: #e7edf1; text-align: left;
}
.segment:last-child { border-bottom: 0; }
.segment:hover { background: rgba(201,255,74,.06); }
.segment-time { padding-top: 1px; color: #c9ff4a; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 10.5px; font-variant-numeric: tabular-nums; }
.segment-text { min-width: 0; overflow-wrap: anywhere; font-size: 12px; line-height: 1.55; }
.summary-list { display: flex; flex-direction: column; gap: 9px; margin: 0; padding: 0; list-style: none; }
.summary-list li { position: static; padding: 11px 12px 11px 31px; border: 1px solid rgba(255,255,255,.07); border-radius: 9px; background: #171c20; color: #e2e8ed; font-size: 12px; }
.summary-list li::before { content: ""; position: static; display: inline-block; width: 6px; height: 6px; margin: 0 9px 1px -19px; border-radius: 50%; background: #c9ff4a; }
.keyword-row { display: flex; flex-wrap: wrap; gap: 6px; }
.keyword { padding: 4px 8px; border: 1px solid rgba(255,255,255,.09); border-radius: 999px; background: #171c20; color: #b8c2ca; font-size: 10px; }
.insight-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 9px; }
.insight { padding: 12px; border: 1px solid rgba(255,255,255,.08); border-radius: 10px; background: #171c20; }
.insight-label { display: inline-flex; padding: 2px 7px; border-radius: 999px; background: rgba(143,160,173,.12); color: #c2ccd4; font-size: 9px; font-weight: 750; text-transform: uppercase; letter-spacing: .05em; }
.insight.pass .insight-label { background: rgba(201,255,74,.12); color: #dcff6b; }
.insight.warn .insight-label { background: rgba(255,212,137,.12); color: #ffd489; }
.insight h3 { margin: 9px 0 4px; font-size: 12px; font-weight: 700; }
.insight p { margin: 0; color: #aeb8c1; font-size: 11px; line-height: 1.55; }
.faq-list { display: flex; flex-direction: column; gap: 8px; }
.faq-item { overflow: hidden; border: 1px solid rgba(255,255,255,.08); border-radius: 10px; background: #171c20; }
.faq-item summary { padding: 12px 36px 12px 13px; color: #edf1f4; cursor: pointer; font-size: 12px; font-weight: 650; list-style: none; }
.faq-item summary::-webkit-details-marker { display: none; }
.faq-item summary::after { content: "+"; float: right; margin-right: -23px; color: #c9ff4a; font-size: 15px; line-height: 1; }
.faq-item[open] summary { border-bottom: 1px solid rgba(255,255,255,.06); }
.faq-item[open] summary::after { content: "−"; }
.faq-answer { margin: 0; padding: 12px 13px; color: #b8c2ca; font-size: 11.5px; line-height: 1.6; }
.state-state { display: flex; flex-direction: column; align-items: flex-start; gap: 9px; padding: 20px 16px; border: 1px dashed rgba(255,255,255,.12); border-radius: 10px; background: rgba(255,255,255,.02); }
.state-state h2 { margin: 0; font-size: 14px; }
.state-state p { max-width: 620px; margin: 0; color: #98a2ab; font-size: 11.5px; line-height: 1.6; }
.state-state.error { border-color: rgba(255,163,163,.25); }
.state-state.error h2 { color: #ffb4b4; }
.loading-line { display: flex; align-items: center; gap: 9px; color: #c7d0d8; font-size: 12px; }
.spinner { display: inline-block; width: 15px; height: 15px; border: 2px solid rgba(201,255,74,.18); border-top-color: #c9ff4a; border-radius: 50%; animation: piq-spin .8s linear infinite; }
.panel-footnote { padding: 9px 16px; border-top: 1px solid rgba(255,255,255,.06); color: #6f7a83; font-size: 9.5px; }
@keyframes piq-spin { to { transform: rotate(360deg); } }
@media (max-width: 640px) {
  .panel-header { gap: 8px; padding: 9px 10px; }
  .status-text { display: none; }
  .content { max-height: none; padding: 12px; }
  .transcript-toolbar { align-items: stretch; }
  .search-wrap { flex-basis: 100%; }
  .transcript-actions { width: 100%; }
  .insight-grid { grid-template-columns: 1fr; }
  .segment { grid-template-columns: 56px minmax(0, 1fr); gap: 8px; padding: 9px; }
  .tab { padding-inline: 3px; font-size: 10.5px; }
}
@media (prefers-reduced-motion: reduce) { .spinner { animation: none; } }
`;

let active: PanelState | null = null;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function cleanText(value: unknown): string {
  return typeof value === "string"
    ? value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/gu, " ").trim()
    : "";
}

function makeElement<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text?: string): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function requiredElement<K extends keyof HTMLElementTagNameMap>(root: ParentNode, selector: string, tag: K): HTMLElementTagNameMap[K] {
  const element = root.querySelector<HTMLElementTagNameMap[K]>(selector);
  if (!element) throw new Error(`Transcript panel element missing: ${selector}`);
  return element;
}

function readBalancedJson(source: string, start: number): string | null {
  let cursor = start;
  while (cursor < source.length && /\s/u.test(source[cursor]!)) cursor++;
  if (source[cursor] !== "{") return null;
  const stack: string[] = [];
  let inString = false;
  let escaped = false;
  for (; cursor < source.length; cursor++) {
    const character = source[cursor]!;
    if (inString) {
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === '"') inString = false;
      continue;
    }
    if (character === '"') {
      inString = true;
      continue;
    }
    if (character === "{") stack.push("}");
    else if (character === "[") stack.push("]");
    else if (character === "}" || character === "]") {
      if (stack.pop() !== character) return null;
      if (stack.length === 0) return source.slice(start, cursor + 1);
    } else if (character === ";" && stack.length > 0) {
      return null;
    }
  }
  return null;
}

function readPlayerResponse(): JsonRecord | null {
  for (const script of document.querySelectorAll<HTMLScriptElement>("script")) {
    const source = script.textContent ?? "";
    const assignment = /(?:^|[;\s])(?:(?:var|let|const)\s+)?(?:ytInitialPlayerResponse|window\s*\.\s*ytInitialPlayerResponse|window\s*\[\s*["']ytInitialPlayerResponse["']\s*\])\s*=\s*/gu;
    let match: RegExpExecArray | null;
    while ((match = assignment.exec(source)) !== null) {
      const json = readBalancedJson(source, assignment.lastIndex);
      if (!json) continue;
      try {
        const parsed: unknown = JSON.parse(json);
        if (isRecord(parsed)) return parsed;
      } catch {
        continue;
      }
    }
  }
  return null;
}

function readVideoTitle(player: JsonRecord | null): string {
  const details = isRecord(player?.videoDetails) ? player.videoDetails : null;
  const playerTitle = cleanText(details?.title);
  if (playerTitle) return playerTitle;
  const microformat = isRecord(player?.microformat) ? player.microformat : null;
  const renderer = isRecord(microformat?.playerMicroformatRenderer) ? microformat.playerMicroformatRenderer : null;
  const microformatTitle = cleanText(renderer?.title);
  if (microformatTitle) return microformatTitle;
  const metaTitle = cleanText(document.querySelector<HTMLMetaElement>('meta[property="og:title"]')?.content);
  if (metaTitle) return metaTitle;
  const headingTitle = cleanText(document.querySelector("ytd-watch-metadata h1, h1.ytd-watch-metadata")?.textContent);
  if (headingTitle) return headingTitle;
  return cleanText(document.title).replace(/\s*-\s*YouTube\s*$/iu, "");
}

function languageBase(value: string): string {
  return value.trim().toLocaleLowerCase().split(/[-_]/u)[0] ?? "";
}

function chooseLanguage(tracks: CaptionTrack[], current = ""): string {
  if (!tracks.length) return "";
  const exact = tracks.find((track) => track.languageCode.toLocaleLowerCase() === current.toLocaleLowerCase());
  if (exact) return exact.languageCode;
  const requested = [
    current,
    ...(typeof navigator !== "undefined" && Array.isArray(navigator.languages) ? navigator.languages : []),
    typeof navigator !== "undefined" ? navigator.language : "",
    document.documentElement.lang,
    new URL(location.href).searchParams.get("hl") ?? "",
  ].map(languageBase).filter(Boolean);
  for (const language of requested) {
    const match = tracks.find((track) => languageBase(track.languageCode) === language);
    if (match) return match.languageCode;
  }
  return tracks[0]!.languageCode;
}

function friendlyError(error: unknown): string {
  const raw = error instanceof Error ? error.message : "The transcript request failed.";
  if (/unknown method/i.test(raw)) {
    return "The transcript API is unavailable in this PerfectIQ build. Reload PerfectIQ and refresh this watch page.";
  }
  if (/receiving end|message port closed|context invalidated|could not establish connection/i.test(raw)) {
    return "PerfectIQ's extension worker did not answer. Reload PerfectIQ and refresh this watch page.";
  }
  return raw || "The transcript request failed.";
}

function stringArray(value: unknown): string[] | null {
  return Array.isArray(value) && value.every((item) => typeof item === "string") ? value : null;
}

function readBundle(value: unknown): TranscriptBundle | null {
  if (!isRecord(value) || !Array.isArray(value.segments) || value.generatedLocally !== true) return null;
  if (
    typeof value.text !== "string" || typeof value.srt !== "string" || typeof value.vtt !== "string" ||
    typeof value.language !== "string" || !stringArray(value.summary) || !stringArray(value.keywords) ||
    !Array.isArray(value.insights) || !Array.isArray(value.faqs)
  ) return null;
  const segments: TranscriptSegment[] = [];
  for (const candidate of value.segments) {
    if (!isRecord(candidate)) continue;
    const start = candidate.start;
    const duration = candidate.duration;
    const text = cleanText(candidate.text);
    if (typeof start !== "number" || !Number.isFinite(start) || start < 0) continue;
    if (typeof duration !== "number" || !Number.isFinite(duration) || duration < 0) continue;
    if (text) segments.push({ start, duration, text });
  }
  if (!segments.length) return null;
  const insights: TranscriptInsight[] = [];
  for (const candidate of value.insights) {
    if (!isRecord(candidate)) return null;
    if (
      typeof candidate.id !== "string" || typeof candidate.title !== "string" || typeof candidate.detail !== "string" ||
      (candidate.tone !== "pass" && candidate.tone !== "warn" && candidate.tone !== "info")
    ) return null;
    insights.push({ id: candidate.id, title: candidate.title, detail: candidate.detail, tone: candidate.tone });
  }
  const faqs: TranscriptFaq[] = [];
  for (const candidate of value.faqs) {
    if (!isRecord(candidate) || typeof candidate.question !== "string" || typeof candidate.answer !== "string") return null;
    faqs.push({ question: candidate.question, answer: candidate.answer });
  }
  return {
    segments,
    text: value.text,
    srt: value.srt,
    vtt: value.vtt,
    summary: value.summary as string[],
    insights,
    faqs,
    keywords: value.keywords as string[],
    language: value.language,
    generatedLocally: true,
  };
}

function requestTranscript(videoId: string, title: string, tracks: CaptionTrack[], language: string): Promise<TranscriptBundle> {
  return new Promise((resolve, reject) => {
    if (typeof chrome === "undefined" || !chrome.runtime?.sendMessage) {
      reject(new Error("PerfectIQ's extension runtime is unavailable."));
      return;
    }
    const runtime = chrome.runtime;
    try {
      runtime.sendMessage({ type: "piq:api", method: "transcript", videoId, title, tracks, language }, (response: unknown) => {
        const lastError = runtime.lastError;
        if (lastError) {
          reject(new Error(lastError.message ?? "PerfectIQ's extension worker did not answer."));
          return;
        }
        if (!isRecord(response)) {
          reject(new Error("PerfectIQ returned no transcript response."));
          return;
        }
        if (typeof response.error === "string" && response.error.trim()) {
          reject(new Error(response.error));
          return;
        }
        const bundle = readBundle("data" in response ? response.data : response);
        if (!bundle) {
          reject(new Error("PerfectIQ returned an incomplete or empty transcript bundle."));
          return;
        }
        resolve(bundle);
      });
    } catch (error) {
      reject(error instanceof Error ? error : new Error("The transcript request failed."));
    }
  });
}

function placePanel(state: PanelState): boolean {
  const primary = document.querySelector<HTMLElement>("#primary");
  if (!primary) return false;
  const anchor =
    primary.querySelector<HTMLElement>("ytd-watch-metadata") ??
    primary.querySelector<HTMLElement>("#description") ??
    primary.querySelector<HTMLElement>("ytd-video-secondary-info-renderer") ??
    primary.querySelector<HTMLElement>("#above-the-fold");
  if (anchor) {
    if (state.host.parentElement !== anchor.parentElement || anchor.nextElementSibling !== state.host) {
      anchor.insertAdjacentElement("afterend", state.host);
    }
  } else {
    const comments = primary.querySelector<HTMLElement>("#comments, ytd-comments");
    if (comments?.parentElement === primary) {
      if (state.host.parentElement !== primary || comments.previousElementSibling !== state.host) {
        primary.insertBefore(state.host, comments);
      }
    } else if (state.host.parentElement !== primary || primary.lastElementChild !== state.host) {
      primary.appendChild(state.host);
    }
  }
  return primary.contains(state.host);
}

function renderChrome(state: PanelState): void {
  state.shell.classList.toggle("collapsed", !state.open);
  state.toggleButton.setAttribute("aria-expanded", String(state.open));
  state.toggleButton.setAttribute("aria-label", state.open ? "Collapse transcript tools" : "Open transcript tools");
  state.toggleButton.title = state.open ? "Collapse transcript tools" : "Open transcript tools";
  state.toggleButton.replaceChildren(makeElement("span", "", state.open ? "−" : "+"));
  state.titleText.textContent = state.title;
  state.titleText.hidden = !state.title;
  state.localBadge.dataset.state = state.status;
  state.localBadge.textContent = state.status === "ready"
    ? "Generated locally"
    : state.status === "empty"
      ? "No captions"
      : state.status === "error"
        ? "Unavailable"
        : "Local captions";
  state.statusText.textContent = state.status === "ready" && state.bundle
    ? `${state.bundle.segments.length} segments · ${state.bundle.language}`
    : state.status === "loading"
      ? "Loading captions…"
      : state.status === "empty"
        ? "No caption tracks"
        : state.status === "error"
          ? "Transcript unavailable"
          : "";
  state.footnote.textContent = state.status === "ready"
    ? "Generated locally from caption text. Extractive summary and grounded FAQs add no outside claims."
    : "Uses caption tracks exposed by YouTube. PerfectIQ does not invent a transcript when captions are missing.";
}

function renderTabs(state: PanelState): void {
  const enabled = state.status === "ready" && Boolean(state.bundle);
  state.tabs.replaceChildren();
  for (const tab of TAB_LABELS) {
    const button = makeElement("button", `tab${state.tab === tab.id ? " active" : ""}`, tab.label);
    button.type = "button";
    button.id = `perfectiq-transcript-tab-${tab.id}`;
    button.setAttribute("role", "tab");
    button.setAttribute("aria-controls", CONTENT_ID);
    button.setAttribute("aria-selected", String(state.tab === tab.id));
    button.tabIndex = state.tab === tab.id ? 0 : -1;
    button.disabled = !enabled;
    button.addEventListener("click", () => {
      state.tab = tab.id;
      renderTabs(state);
      renderContent(state);
    });
    button.addEventListener("keydown", (event) => {
      if (!enabled || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const index = TAB_LABELS.findIndex((item) => item.id === tab.id);
      const nextIndex = event.key === "Home"
        ? 0
        : event.key === "End"
          ? TAB_LABELS.length - 1
          : (index + (event.key === "ArrowRight" ? 1 : -1) + TAB_LABELS.length) % TAB_LABELS.length;
      state.tab = TAB_LABELS[nextIndex]!.id;
      renderTabs(state);
      renderContent(state);
      requiredElement(state.shadow, `#perfectiq-transcript-tab-${state.tab}`, "button").focus();
    });
    state.tabs.appendChild(button);
  }
}

function stateMessage(state: PanelStatus, title: string, detail: string, error = false): HTMLElement {
  const wrapper = makeElement("div", `state-state${error ? " error" : ""}`);
  wrapper.appendChild(makeElement("h2", "", title));
  wrapper.appendChild(makeElement("p", "", detail));
  return wrapper;
}

function renderContent(state: PanelState): void {
  state.content.replaceChildren();
  state.content.setAttribute("aria-labelledby", `perfectiq-transcript-tab-${state.tab}`);
  if (state.status !== "ready" || !state.bundle) {
    if (state.status === "loading") {
      const wrapper = makeElement("div", "state-state");
      const line = makeElement("div", "loading-line");
      line.appendChild(makeElement("span", "spinner"));
      line.appendChild(makeElement("span", "", "Fetching the selected caption track…"));
      wrapper.appendChild(line);
      wrapper.appendChild(makeElement("p", "", "The extension worker builds the transcript, summary, insights and grounded FAQs locally."));
      state.content.appendChild(wrapper);
    } else if (state.status === "empty") {
      const wrapper = stateMessage("empty", "No caption tracks found", "YouTube did not expose a caption track in this watch page's player response. A transcript cannot be produced without captions.");
      const retry = makeElement("button", "button", "Check again");
      retry.type = "button";
      retry.addEventListener("click", () => void loadTranscript(state));
      wrapper.appendChild(retry);
      state.content.appendChild(wrapper);
    } else {
      const wrapper = stateMessage("error", "Transcript unavailable", state.error || "The transcript request failed.", true);
      const retry = makeElement("button", "button", "Try again");
      retry.type = "button";
      retry.addEventListener("click", () => void loadTranscript(state));
      wrapper.appendChild(retry);
      state.content.appendChild(wrapper);
    }
    return;
  }
  if (state.tab === "transcript") renderTranscriptTab(state);
  else if (state.tab === "summary") renderSummaryTab(state);
  else if (state.tab === "insights") renderInsightsTab(state);
  else renderFaqsTab(state);
}

function formatTimestamp(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const remainder = total % 60;
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`
    : `${minutes}:${String(remainder).padStart(2, "0")}`;
}

function timestampedText(bundle: TranscriptBundle): string {
  return bundle.segments.map((segment) => `[${formatTimestamp(segment.start)}] ${segment.text}`).join("\n");
}

function seekVideo(seconds: number): void {
  const video = document.querySelector<HTMLVideoElement>("video.html5-main-video, video.video-stream, ytd-player video");
  if (!video || !Number.isFinite(seconds) || seconds < 0) return;
  const duration = Number.isFinite(video.duration) ? video.duration : Number.POSITIVE_INFINITY;
  try {
    video.currentTime = Math.min(seconds, duration);
  } catch {
    return;
  }
}

function renderSegmentList(state: PanelState, list: HTMLElement, countLabel: HTMLElement): void {
  const bundle = state.bundle;
  if (!bundle) return;
  const query = state.query.trim().toLocaleLowerCase();
  const matches = query
    ? bundle.segments.filter((segment) => segment.text.toLocaleLowerCase().includes(query) || formatTimestamp(segment.start).includes(query))
    : bundle.segments;
  countLabel.textContent = `${matches.length} of ${bundle.segments.length} timestamps`;
  const fragment = document.createDocumentFragment();
  if (!matches.length) {
    const empty = makeElement("div", "state-state");
    empty.appendChild(makeElement("h2", "", "No matching transcript lines"));
    empty.appendChild(makeElement("p", "", "Try a shorter word or clear the search."));
    fragment.appendChild(empty);
  }
  for (const segment of matches) {
    const row = makeElement("button", "segment");
    row.type = "button";
    row.title = `Seek to ${formatTimestamp(segment.start)}`;
    row.appendChild(makeElement("span", "segment-time", formatTimestamp(segment.start)));
    row.appendChild(makeElement("span", "segment-text", segment.text));
    row.addEventListener("click", () => seekVideo(segment.start));
    fragment.appendChild(row);
  }
  list.replaceChildren(fragment);
}

async function copyText(text: string): Promise<void> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const textarea = makeElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "static";
  textarea.style.width = "1px";
  textarea.style.height = "1px";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  try {
    if (typeof document.execCommand !== "function" || !document.execCommand("copy")) {
      throw new Error("Clipboard access was denied.");
    }
  } finally {
    textarea.remove();
  }
}

function safeFileName(state: PanelState, extension: string): string {
  const title = state.title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  const language = state.language
    .toLocaleLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 16) || "captions";
  const fallback = `transcript-${state.videoId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 11) || "video"}`;
  return `${title || fallback}-${language}.${extension}`;
}

function downloadText(state: PanelState, content: string, extension: string, mime: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const link = makeElement("a");
  link.href = url;
  link.download = safeFileName(state, extension);
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function renderTranscriptTab(state: PanelState): void {
  const bundle = state.bundle!;
  const view = makeElement("div", "tab-view transcript-view");
  const heading = makeElement("div", "view-heading");
  heading.appendChild(makeElement("h2", "", "Timestamped transcript"));
  heading.appendChild(makeElement("span", "", "Select a timestamp to seek the video."));
  view.appendChild(heading);

  const languageRow = makeElement("div", "language-row");
  languageRow.appendChild(makeElement("span", "", "Caption track"));
  if (state.tracks.length > 1) {
    const label = makeElement("label");
    const select = makeElement("select", "language-select");
    select.setAttribute("aria-label", "Caption language");
    for (const track of state.tracks) {
      const option = makeElement("option", "", `${track.languageName} (${track.languageCode})${track.kind === "asr" ? " · automatic" : ""}`);
      option.value = track.languageCode;
      select.appendChild(option);
    }
    select.value = state.language;
    select.addEventListener("change", () => {
      state.language = select.value;
      void fetchTranscript(state);
    });
    label.appendChild(select);
    languageRow.appendChild(label);
  } else {
    const track = state.tracks[0];
    languageRow.appendChild(makeElement("span", "track-label", track ? `${track.languageName} (${track.languageCode})${track.kind === "asr" ? " · automatic" : ""}` : state.language));
  }
  view.appendChild(languageRow);

  const toolbar = makeElement("div", "transcript-toolbar");
  const searchWrap = makeElement("div", "search-wrap");
  const search = makeElement("input", "search-input");
  search.type = "search";
  search.placeholder = "Search transcript";
  search.setAttribute("aria-label", "Search transcript");
  search.value = state.query;
  searchWrap.appendChild(search);
  toolbar.appendChild(searchWrap);

  const actions = makeElement("div", "transcript-actions");
  const copyButton = makeElement("button", "button primary", "Copy Transcript");
  copyButton.type = "button";
  actions.appendChild(copyButton);
  const downloads = makeElement("div", "download-group");
  for (const extension of ["TXT", "SRT", "VTT"] as const) {
    const button = makeElement("button", "button", extension);
    button.type = "button";
    button.title = `Download ${extension}`;
    button.setAttribute("aria-label", `Download transcript ${extension}`);
    button.addEventListener("click", () => {
      const content = extension === "TXT" ? timestampedText(bundle) : extension === "SRT" ? bundle.srt : bundle.vtt;
      const mime = extension === "TXT" ? "text/plain;charset=utf-8" : extension === "SRT" ? "application/x-subrip;charset=utf-8" : "text/vtt;charset=utf-8";
      downloadText(state, content, extension.toLocaleLowerCase(), mime);
    });
    downloads.appendChild(button);
  }
  actions.appendChild(downloads);
  toolbar.appendChild(actions);
  view.appendChild(toolbar);

  const notice = makeElement("div", "notice");
  notice.setAttribute("role", "status");
  copyButton.addEventListener("click", () => {
    void copyText(timestampedText(bundle)).then(
      () => {
        notice.textContent = `Copied ${bundle.segments.length} timestamped lines.`;
        notice.dataset.error = "false";
      },
      (error: unknown) => {
        notice.textContent = error instanceof Error ? error.message : "Copy failed.";
        notice.dataset.error = "true";
      },
    );
  });
  view.appendChild(notice);

  const countLabel = makeElement("div", "result-count");
  const list = makeElement("div", "segments");
  list.setAttribute("aria-label", "Transcript segments");
  search.addEventListener("input", () => {
    state.query = search.value;
    renderSegmentList(state, list, countLabel);
  });
  renderSegmentList(state, list, countLabel);
  view.appendChild(countLabel);
  view.appendChild(list);
  state.content.appendChild(view);
}

function renderSummaryTab(state: PanelState): void {
  const bundle = state.bundle!;
  const view = makeElement("div", "tab-view summary-view");
  const heading = makeElement("div", "view-heading");
  heading.appendChild(makeElement("h2", "", "Summary"));
  heading.appendChild(makeElement("span", "", "Selected transcript sentences · generated locally"));
  view.appendChild(heading);
  if (bundle.summary.length) {
    const list = makeElement("ul", "summary-list");
    for (const sentence of bundle.summary) list.appendChild(makeElement("li", "", sentence));
    view.appendChild(list);
  } else {
    view.appendChild(stateMessage("empty", "No summary extracted", "These captions did not contain enough usable sentences for an extractive summary."));
  }
  if (bundle.keywords.length) {
    const label = makeElement("div", "muted", "Caption keywords");
    const keywords = makeElement("div", "keyword-row");
    for (const keyword of bundle.keywords) keywords.appendChild(makeElement("span", "keyword", keyword));
    view.appendChild(label);
    view.appendChild(keywords);
  }
  const wordCount = bundle.text.trim() ? bundle.text.trim().split(/\s+/u).length : 0;
  view.appendChild(makeElement("div", "muted", `${wordCount} transcript words · ${bundle.segments.length} caption segments`));
  state.content.appendChild(view);
}

function renderInsightsTab(state: PanelState): void {
  const bundle = state.bundle!;
  const view = makeElement("div", "tab-view insights-view");
  const heading = makeElement("div", "view-heading");
  heading.appendChild(makeElement("h2", "", "Transcript insights"));
  heading.appendChild(makeElement("span", "", "Computed from caption text and timing"));
  view.appendChild(heading);
  if (!bundle.insights.length) {
    view.appendChild(stateMessage("empty", "No insights available", "The caption bundle did not contain transcript insight cards."));
  } else {
    const grid = makeElement("div", "insight-grid");
    for (const insight of bundle.insights) {
      const card = makeElement("article", `insight ${insight.tone}`);
      card.appendChild(makeElement("span", "insight-label", insight.tone === "pass" ? "Pass" : insight.tone === "warn" ? "Check" : "Info"));
      card.appendChild(makeElement("h3", "", insight.title));
      card.appendChild(makeElement("p", "", insight.detail));
      grid.appendChild(card);
    }
    view.appendChild(grid);
  }
  state.content.appendChild(view);
}

function renderFaqsTab(state: PanelState): void {
  const bundle = state.bundle!;
  const view = makeElement("div", "tab-view faqs-view");
  const heading = makeElement("div", "view-heading");
  heading.appendChild(makeElement("h2", "", "Grounded FAQs"));
  heading.appendChild(makeElement("span", "", "Answers come only from explicit transcript statements"));
  view.appendChild(heading);
  if (!bundle.faqs.length) {
    view.appendChild(stateMessage("empty", "No grounded FAQs extracted", "The captions did not contain definitions, reasons, steps or explicit question-and-answer pairs that meet the FAQ rules."));
  } else {
    const list = makeElement("div", "faq-list");
    for (const faq of bundle.faqs) {
      const details = makeElement("details", "faq-item");
      details.appendChild(makeElement("summary", "", faq.question));
      details.appendChild(makeElement("p", "faq-answer", faq.answer));
      list.appendChild(details);
    }
    view.appendChild(list);
  }
  state.content.appendChild(view);
}

function render(state: PanelState): void {
  renderChrome(state);
  renderTabs(state);
  renderContent(state);
}

async function fetchTranscript(state: PanelState): Promise<void> {
  if (active !== state) return;
  const request = ++state.request;
  state.status = "loading";
  state.error = "";
  state.bundle = null;
  render(state);
  if (!state.tracks.length) {
    state.status = "empty";
    render(state);
    return;
  }
  try {
    const bundle = await requestTranscript(state.videoId, state.title, state.tracks, state.language);
    if (active !== state || state.request !== request) return;
    state.bundle = bundle;
    state.language = bundle.language || state.language;
    state.status = "ready";
  } catch (error) {
    if (active !== state || state.request !== request) return;
    state.error = friendlyError(error);
    state.status = "error";
  }
  render(state);
}

async function loadTranscript(state: PanelState): Promise<void> {
  const player = readPlayerResponse();
  state.tracks = extractCaptionTracks(player);
  state.title = readVideoTitle(player) || state.title;
  state.language = chooseLanguage(state.tracks, state.language);
  await fetchTranscript(state);
}

export function mountTranscriptTools(videoId: string): void {
  const cleanVideoId = videoId.trim();
  if (!cleanVideoId) return;
  if (active?.videoId === cleanVideoId && active.host.isConnected) {
    active.open = true;
    renderChrome(active);
    scrollPanelIntoView(active);
    return;
  }
  removeTranscriptTools();
  const host = document.createElement("div");
  host.id = HOST_ID;
  host.setAttribute("data-perfectiq-transcript-tools", cleanVideoId);
  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = `
    <style>${STYLE}</style>
    <section class="piq-transcript" aria-label="PerfectIQ transcript tools">
      <header class="panel-header">
        <span class="brand-mark" aria-hidden="true">IQ</span>
        <div class="heading">
          <div class="title-row"><strong>Transcript tools</strong><span class="local-badge"></span></div>
          <div class="video-title" hidden></div>
        </div>
        <span class="status-text"></span>
        <button class="icon-button toggle-button" type="button" aria-expanded="true"><span aria-hidden="true">−</span></button>
      </header>
      <div class="panel-body">
        <div class="tabs" role="tablist" aria-label="Transcript views"></div>
        <div class="content" id="${CONTENT_ID}" role="tabpanel" tabindex="0"></div>
        <footer class="panel-footnote"></footer>
      </div>
    </section>`;
  const state: PanelState = {
    videoId: cleanVideoId,
    host,
    shadow,
    shell: requiredElement(shadow, ".piq-transcript", "section"),
    tabs: requiredElement(shadow, ".tabs", "div"),
    content: requiredElement(shadow, `.content`, "div"),
    localBadge: requiredElement(shadow, ".local-badge", "span"),
    statusText: requiredElement(shadow, ".status-text", "span"),
    titleText: requiredElement(shadow, ".video-title", "div"),
    footnote: requiredElement(shadow, ".panel-footnote", "footer"),
    toggleButton: requiredElement(shadow, ".toggle-button", "button"),
    title: "",
    tracks: [],
    language: "",
    bundle: null,
    status: "loading",
    error: "",
    open: true,
    tab: "transcript",
    query: "",
    request: 0,
    observer: null,
  };
  active = state;
  state.toggleButton.addEventListener("click", () => {
    if (state.open) closeTranscriptTools();
    else openTranscriptTools();
  });
  state.observer = new MutationObserver(() => {
    if (active === state) placePanel(state);
  });
  state.observer.observe(document.documentElement, { childList: true, subtree: true });
  placePanel(state);
  render(state);
  void loadTranscript(state);
}

function scrollPanelIntoView(state: PanelState): void {
  placePanel(state);
  if (typeof state.host.scrollIntoView !== "function") return;
  try {
    state.host.scrollIntoView({ behavior: "smooth", block: "center" });
  } catch {
    try {
      state.host.scrollIntoView();
    } catch {
      return;
    }
  }
}

export function openTranscriptTools(): void {
  if (!active) return;
  active.open = true;
  renderChrome(active);
  scrollPanelIntoView(active);
}

export function closeTranscriptTools(): void {
  if (!active) return;
  active.open = false;
  renderChrome(active);
}

export function removeTranscriptTools(): void {
  if (!active) {
    document.getElementById(HOST_ID)?.remove();
    return;
  }
  const state = active;
  active = null;
  state.request++;
  state.observer?.disconnect();
  state.host.remove();
}
