import {
  DEFAULT_VIDEO_FILTERS,
  FILTER_PRESETS,
  applyVideoFilters,
} from "../../shared/filters";
import type { FeedVideoRecord, FilterSort, VideoFilters } from "../../shared/filters";
import { syncFeedBadges } from "./feedBadges";

const LAUNCHER_ID = "perfectiq-filter-launcher";
const ROOT_ID = "perfectiq-video-filters";
const STYLE_ID = "perfectiq-video-filters-style";
const STORAGE_KEY = "piq:videoFilters";
const VIDEO_CARD_SELECTOR = [
  "ytd-video-renderer",
  "ytd-grid-video-renderer",
  "ytd-compact-video-renderer",
  "yt-lockup-view-model",
  "ytm-video-view-model",
  "ytd-reel-item-renderer",
  "ytm-shorts-lockup-view-model",
].join(", ");
const AD_SELECTOR = [
  "ytd-ad-slot-renderer",
  "ytd-promoted-video-renderer",
  "ytd-display-ad-renderer",
  "ytd-promoted-sparkles-web-renderer",
  "[data-ad-preview]",
].join(", ");
const SORT_OPTIONS: Array<{ value: FilterSort; label: string }> = [
  { value: "default", label: "YouTube order" },
  { value: "views", label: "Most views" },
  { value: "vph", label: "Fastest views per hour" },
  { value: "outlier", label: "Largest channel outlier" },
  { value: "newest", label: "Newest first" },
  { value: "oldest", label: "Oldest first" },
];

interface StorageArea {
  get?: (keys: string[], callback: (items: Record<string, unknown>) => void) => void;
  set?: (items: Record<string, unknown>, callback?: () => void) => void;
}

interface ExtensionChrome {
  storage?: { local?: StorageArea };
  runtime?: { lastError?: { message?: string } };
}

interface InlineStyleSnapshot {
  display: string;
  displayPriority: string;
  order: string;
  orderPriority: string;
}

interface CardEntry {
  record: FeedVideoRecord;
  element: HTMLElement;
  target: HTMLElement;
}

interface ModalElements {
  root: HTMLDivElement;
  sheet: HTMLElement;
  query: HTMLInputElement;
  format: HTMLSelectElement;
  minViews: HTMLInputElement;
  maxViews: HTMLInputElement;
  minVph: HTMLInputElement;
  minOutlier: HTMLInputElement;
  minAgeDays: HTMLInputElement;
  maxAgeDays: HTMLInputElement;
  sort: HTMLSelectElement;
  reset: HTMLButtonElement;
  loadMore: HTMLButtonElement;
  download: HTMLButtonElement;
  resultCount: HTMLElement;
  loadedCount: HTMLElement;
  loadStatus: HTMLElement;
  presets: Map<string, HTMLButtonElement>;
}

let mounted = false;
let sheetOpen = false;
let filters: VideoFilters = { ...DEFAULT_VIDEO_FILTERS };
let stateVersion = 0;
let launcher: HTMLButtonElement | null = null;
let modal: ModalElements | null = null;
let observer: MutationObserver | null = null;
let pollTimer: number | null = null;
let rescanFrame: number | null = null;
let bodyOverflow: InlineStyleSnapshot | null = null;
let loadedRecords: FeedVideoRecord[] = [];
let filteredRecords: FeedVideoRecord[] = [];
let loadingMore = false;
let loadStartedAtCount = 0;
let loadTimers: number[] = [];
const cardStyles = new Map<HTMLElement, InlineStyleSnapshot>();

const STYLE = `
  #perfectiq-filter-launcher.piq-vf-launcher {
    position: static !important;
    display: inline-flex !important;
    align-items: center;
    gap: 7px;
    height: 36px;
    margin-inline-start: 10px;
    padding: 0 12px 0 7px;
    border: 1px solid rgba(201,255,74,.34) !important;
    border-radius: 999px !important;
    background: rgba(201,255,74,.08) !important;
    color: #f3f7ed !important;
    font: 700 12px/1 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif !important;
    letter-spacing: -.015em;
    cursor: pointer;
    vertical-align: middle;
  }
  #perfectiq-filter-launcher.piq-vf-launcher:hover {
    background: rgba(201,255,74,.15) !important;
    border-color: rgba(201,255,74,.65) !important;
  }
  #perfectiq-filter-launcher .piq-vf-launcher-iq {
    display: inline-grid;
    place-items: center;
    width: 23px;
    height: 23px;
    border-radius: 50%;
    background: #c9ff4a;
    color: #11140d;
    font-size: 9px;
    font-weight: 900;
    letter-spacing: -.05em;
  }
  #perfectiq-video-filters[hidden] { display: none !important; }
  #perfectiq-video-filters {
    position: fixed;
    inset: 0;
    z-index: 2147483000;
    color: #edf2e7;
    color-scheme: dark;
    font: 13px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, sans-serif;
    letter-spacing: -.01em;
  }
  #perfectiq-video-filters * { box-sizing: border-box; }
  #perfectiq-video-filters .piq-vf-backdrop {
    position: absolute;
    inset: 0;
    background: rgba(5,7,5,.68);
    backdrop-filter: blur(2px);
  }
  #perfectiq-video-filters .piq-vf-sheet {
    position: absolute;
    inset: 0 auto 0 0;
    display: flex;
    flex-direction: column;
    width: 430px;
    max-width: 100vw;
    height: 100vh;
    height: 100dvh;
    overflow: hidden;
    background: #11140f;
    border-right: 1px solid #30372a;
    box-shadow: 24px 0 70px rgba(0,0,0,.4);
  }
  #perfectiq-video-filters .piq-vf-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 18px;
    padding: 24px 24px 19px;
    border-bottom: 1px solid #292f24;
    background: #11140f;
  }
  #perfectiq-video-filters .piq-vf-brand {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 14px;
    color: #aeb8a4;
    font-size: 10px;
    font-weight: 800;
    letter-spacing: .13em;
    text-transform: uppercase;
  }
  #perfectiq-video-filters .piq-vf-brand-mark {
    display: inline-grid;
    place-items: center;
    width: 22px;
    height: 22px;
    border-radius: 6px;
    background: #c9ff4a;
    color: #10140c;
    font-size: 9px;
    font-weight: 950;
    letter-spacing: -.05em;
  }
  #perfectiq-video-filters h2 {
    margin: 0;
    color: #f5f8f0;
    font-size: 26px;
    line-height: 1.1;
    letter-spacing: -.045em;
  }
  #perfectiq-video-filters .piq-vf-subtitle {
    margin: 7px 0 0;
    color: #8f9a87;
    font-size: 12px;
  }
  #perfectiq-video-filters .piq-vf-close {
    display: inline-grid;
    place-items: center;
    flex: 0 0 34px;
    width: 34px;
    height: 34px;
    padding: 0;
    border: 1px solid #30372a;
    border-radius: 9px;
    background: #191e16;
    color: #b8c1af;
    font-size: 21px;
    line-height: 1;
    cursor: pointer;
  }
  #perfectiq-video-filters .piq-vf-close:hover { color: #fff; border-color: #59634f; }
  #perfectiq-video-filters .piq-vf-scroll {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 20px 24px 24px;
    scrollbar-width: thin;
    scrollbar-color: #3b4433 transparent;
  }
  #perfectiq-video-filters .piq-vf-scope {
    margin: 0 0 20px;
    padding: 12px 13px;
    border: 1px solid #313a28;
    border-radius: 10px;
    background: #181e14;
    color: #aab59f;
    font-size: 11.5px;
  }
  #perfectiq-video-filters .piq-vf-scope strong { color: #d9e5ce; font-weight: 700; }
  #perfectiq-video-filters .piq-vf-section-title {
    margin: 0 0 10px;
    color: #7f8b75;
    font-size: 10px;
    font-weight: 800;
    letter-spacing: .12em;
    text-transform: uppercase;
  }
  #perfectiq-video-filters .piq-vf-preset-list {
    display: grid;
    gap: 7px;
    margin-bottom: 24px;
  }
  #perfectiq-video-filters .piq-vf-preset {
    display: grid;
    grid-template-columns: 34px minmax(0,1fr) 16px;
    align-items: center;
    gap: 11px;
    width: 100%;
    padding: 10px 11px;
    border: 1px solid #2b3226;
    border-radius: 10px;
    background: #171b14;
    color: inherit;
    text-align: left;
    cursor: pointer;
  }
  #perfectiq-video-filters .piq-vf-preset:hover { background: #1c2218; border-color: #46513b; }
  #perfectiq-video-filters .piq-vf-preset[aria-pressed="true"] {
    background: rgba(201,255,74,.08);
    border-color: rgba(201,255,74,.52);
  }
  #perfectiq-video-filters .piq-vf-preset-icon {
    display: inline-grid;
    place-items: center;
    width: 34px;
    height: 34px;
    border-radius: 8px;
    background: #22291d;
    color: #c9ff4a;
    font-size: 18px;
    font-weight: 700;
  }
  #perfectiq-video-filters .piq-vf-preset[aria-pressed="true"] .piq-vf-preset-icon { background: #c9ff4a; color: #11150d; }
  #perfectiq-video-filters .piq-vf-preset-copy { min-width: 0; }
  #perfectiq-video-filters .piq-vf-preset-title { display: block; color: #e8eee1; font-size: 12.5px; font-weight: 750; }
  #perfectiq-video-filters .piq-vf-preset-desc { display: block; margin-top: 2px; color: #899580; font-size: 10.5px; }
  #perfectiq-video-filters .piq-vf-chevron { color: #66725d; font-size: 20px; }
  #perfectiq-video-filters .piq-vf-custom {
    padding-top: 20px;
    border-top: 1px solid #292f24;
  }
  #perfectiq-video-filters .piq-vf-field { display: grid; gap: 6px; margin-bottom: 13px; }
  #perfectiq-video-filters .piq-vf-field label { color: #b5c0aa; font-size: 11px; font-weight: 650; }
  #perfectiq-video-filters .piq-vf-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 0 12px; }
  #perfectiq-video-filters input,
  #perfectiq-video-filters select {
    width: 100%;
    min-width: 0;
    height: 38px;
    padding: 0 11px;
    border: 1px solid #343d2d;
    border-radius: 8px;
    outline: none;
    background: #191f15;
    color: #edf3e5;
    font: inherit;
    font-size: 12px;
  }
  #perfectiq-video-filters input::placeholder { color: #65715c; }
  #perfectiq-video-filters input:focus,
  #perfectiq-video-filters select:focus { border-color: #c9ff4a; box-shadow: 0 0 0 2px rgba(201,255,74,.12); }
  #perfectiq-video-filters .piq-vf-hint { margin: 2px 0 0; color: #6f7b65; font-size: 10px; }
  #perfectiq-video-filters .piq-vf-result {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 10px;
    margin-top: 20px;
    padding: 14px 0;
    border-top: 1px solid #292f24;
  }
  #perfectiq-video-filters .piq-vf-result strong { color: #c9ff4a; font-size: 20px; letter-spacing: -.04em; }
  #perfectiq-video-filters .piq-vf-result span { color: #7e8a74; font-size: 11px; }
  #perfectiq-video-filters .piq-vf-footer {
    flex: 0 0 auto;
    padding: 16px 24px 20px;
    border-top: 1px solid #2d3428;
    background: #141811;
  }
  #perfectiq-video-filters .piq-vf-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 9px; }
  #perfectiq-video-filters .piq-vf-button {
    min-height: 39px;
    padding: 0 13px;
    border: 1px solid #3a4432;
    border-radius: 8px;
    background: #1c2218;
    color: #dce5d3;
    font: inherit;
    font-size: 11.5px;
    font-weight: 750;
    cursor: pointer;
  }
  #perfectiq-video-filters .piq-vf-button:hover { border-color: #657455; background: #242c1e; }
  #perfectiq-video-filters .piq-vf-button.primary { border-color: #c9ff4a; background: #c9ff4a; color: #11150c; }
  #perfectiq-video-filters .piq-vf-button.primary:hover { background: #d5ff78; }
  #perfectiq-video-filters .piq-vf-button:disabled { opacity: .5; cursor: default; }
  #perfectiq-video-filters .piq-vf-reset {
    display: block;
    margin: 12px auto 0;
    padding: 2px 8px;
    border: 0;
    background: transparent;
    color: #8f9c83;
    font: inherit;
    font-size: 11px;
    cursor: pointer;
  }
  #perfectiq-video-filters .piq-vf-reset:hover { color: #e5eddc; }
  #perfectiq-video-filters .piq-vf-load-status { min-height: 15px; margin: 8px 0 0; color: #79866e; font-size: 10px; text-align: center; }
  #perfectiq-video-filters button:focus-visible { outline: 2px solid #c9ff4a; outline-offset: 2px; }
  @media (max-width: 640px) {
    #perfectiq-video-filters .piq-vf-sheet { width: 100vw; max-width: none; border-right: 0; }
    #perfectiq-video-filters .piq-vf-header { padding: 20px 20px 16px; }
    #perfectiq-video-filters .piq-vf-scroll { padding: 18px 20px 22px; }
    #perfectiq-video-filters .piq-vf-footer { padding: 14px 20px 18px; }
  }
  @media (prefers-reduced-motion: reduce) {
    #perfectiq-video-filters * { scroll-behavior: auto !important; }
  }
`;

function make<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function setText(node: HTMLElement | null, value: string): void {
  if (node && node.textContent !== value) node.textContent = value;
}

function extensionChrome(): ExtensionChrome | undefined {
  return (globalThis as typeof globalThis & { chrome?: ExtensionChrome }).chrome;
}

function cloneFilters(value: Partial<VideoFilters> = DEFAULT_VIDEO_FILTERS): VideoFilters {
  return { ...DEFAULT_VIDEO_FILTERS, ...value };
}

function nonNegative(value: unknown): number {
  const number = typeof value === "number" ? value : Number(value);
  return Number.isFinite(number) && number >= 0 ? number : 0;
}

function sanitizeFilters(value: unknown): VideoFilters {
  if (!value || typeof value !== "object") return cloneFilters();
  const source = value as Record<string, unknown>;
  const format = source.format === "long" || source.format === "short" ? source.format : "all";
  const sort = SORT_OPTIONS.some((option) => option.value === source.sort)
    ? (source.sort as FilterSort)
    : "default";
  return {
    query: typeof source.query === "string" ? source.query.slice(0, 500) : "",
    format,
    minViews: nonNegative(source.minViews),
    maxViews: nonNegative(source.maxViews),
    minVph: nonNegative(source.minVph),
    minOutlier: nonNegative(source.minOutlier),
    maxAgeDays: nonNegative(source.maxAgeDays),
    minAgeDays: nonNegative(source.minAgeDays),
    sort,
  };
}

function loadStoredFilters(): void {
  const requestedVersion = stateVersion;
  try {
    const storage = extensionChrome()?.storage?.local;
    if (!storage?.get) return;
    storage.get([STORAGE_KEY], (items) => {
      try {
        if (extensionChrome()?.runtime?.lastError) return;
        if (stateVersion !== requestedVersion) return;
        filters = sanitizeFilters(items[STORAGE_KEY]);
        syncControls();
        if (sheetOpen) rescan();
      } catch {
        // Storage is optional when the module is exercised outside an extension.
      }
    });
  } catch {
    // Keep the default filters when extension storage is unavailable.
  }
}

function persistFilters(): void {
  try {
    extensionChrome()?.storage?.local?.set?.({ [STORAGE_KEY]: cloneFilters(filters) }, () => {
      try {
        void extensionChrome()?.runtime?.lastError;
      } catch {
        // A disconnected extension must not break filtering.
      }
    });
  } catch {
    // Filtering remains usable when persistence is unavailable.
  }
}

function ensureStyle(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = STYLE;
  document.documentElement.appendChild(style);
}

function ensureLauncher(): void {
  const existing = document.getElementById(LAUNCHER_ID);
  if (existing instanceof HTMLButtonElement) {
    launcher = existing;
    return;
  }
  const end = document.querySelector<HTMLElement>("#masthead #end, ytd-masthead #end, #end");
  if (!end) return;

  const button = make("button", "piq-vf-launcher");
  button.id = LAUNCHER_ID;
  button.type = "button";
  button.setAttribute("aria-haspopup", "dialog");
  button.setAttribute("aria-controls", ROOT_ID);
  button.setAttribute("aria-expanded", "false");
  button.title = "Open PerfectIQ video filters";

  const mark = make("span", "piq-vf-launcher-iq", "IQ");
  mark.setAttribute("aria-hidden", "true");
  const label = make("span", undefined, "PerfectIQ");
  button.append(mark, label);
  button.addEventListener("click", openVideoFilters);
  end.appendChild(button);
  launcher = button;
}

function addField(parent: HTMLElement, labelText: string, control: HTMLElement, hint?: string): void {
  const field = make("div", "piq-vf-field");
  const label = make("label", undefined, labelText);
  const id = control.id;
  if (id) label.htmlFor = id;
  field.append(label, control);
  if (hint) field.appendChild(make("p", "piq-vf-hint", hint));
  parent.appendChild(field);
}

function addNumberField(
  parent: HTMLElement,
  key: "minViews" | "maxViews" | "minVph" | "minOutlier" | "minAgeDays" | "maxAgeDays",
  id: string,
  labelText: string,
  placeholder: string,
  step = "1"
): HTMLInputElement {
  const input = make("input");
  input.id = id;
  input.type = "number";
  input.min = "0";
  input.step = step;
  input.inputMode = "decimal";
  input.placeholder = placeholder;
  input.dataset.filterKey = key;
  addField(parent, labelText, input);
  return input;
}

function addSelect(
  parent: HTMLElement,
  id: string,
  labelText: string,
  options: Array<{ value: string; label: string }>
): HTMLSelectElement {
  const select = make("select");
  select.id = id;
  for (const option of options) {
    const node = make("option", undefined, option.label);
    node.value = option.value;
    select.appendChild(node);
  }
  addField(parent, labelText, select);
  return select;
}

function presetGlyph(icon: string): string {
  switch (icon) {
    case "clock": return "◷";
    case "sprout": return "↗";
    case "flame": return "△";
    case "video": return "▷";
    case "rocket": return "↑";
    case "gem": return "◇";
    case "infinity": return "∞";
    default: return "▦";
  }
}

function createModal(): ModalElements {
  const root = make("div");
  root.id = ROOT_ID;
  root.hidden = true;
  root.setAttribute("aria-hidden", "true");

  const backdrop = make("div", "piq-vf-backdrop");
  backdrop.addEventListener("click", (event) => {
    if (event.target === backdrop) closeVideoFilters();
  });

  const sheet = make("section", "piq-vf-sheet");
  sheet.setAttribute("role", "dialog");
  sheet.setAttribute("aria-modal", "true");
  sheet.setAttribute("aria-labelledby", "piq-vf-title");
  sheet.tabIndex = -1;

  const header = make("header", "piq-vf-header");
  const heading = make("div");
  const brand = make("div", "piq-vf-brand");
  const brandMark = make("span", "piq-vf-brand-mark", "IQ");
  brandMark.setAttribute("aria-hidden", "true");
  brand.append(brandMark, make("span", undefined, "PerfectIQ"));
  const title = make("h2", undefined, "Video filters");
  title.id = "piq-vf-title";
  heading.append(brand, title, make("p", "piq-vf-subtitle", "Find the videos earning attention now."));

  const close = make("button", "piq-vf-close", "×");
  close.type = "button";
  close.setAttribute("aria-label", "Close video filters");
  close.addEventListener("click", closeVideoFilters);
  header.append(heading, close);

  const scroll = make("div", "piq-vf-scroll");
  const scope = make("p", "piq-vf-scope");
  scope.append(
    make("strong", undefined, "Loaded videos only. "),
    document.createTextNode("Filters apply to cards already on this page, not future YouTube results.")
  );

  scroll.appendChild(make("h3", "piq-vf-section-title", "Quick presets"));
  const presetList = make("div", "piq-vf-preset-list");
  const presets = new Map<string, HTMLButtonElement>();
  for (const preset of FILTER_PRESETS) {
    const button = make("button", "piq-vf-preset");
    button.type = "button";
    button.dataset.preset = preset.id;
    button.setAttribute("aria-pressed", "false");
    const icon = make("span", "piq-vf-preset-icon", presetGlyph(preset.icon));
    icon.setAttribute("aria-hidden", "true");
    const copy = make("span", "piq-vf-preset-copy");
    copy.append(
      make("span", "piq-vf-preset-title", preset.title),
      make("span", "piq-vf-preset-desc", preset.description)
    );
    const chevron = make("span", "piq-vf-chevron", "›");
    chevron.setAttribute("aria-hidden", "true");
    button.append(icon, copy, chevron);
    button.addEventListener("click", () => commitFilters(cloneFilters(preset.filters)));
    presetList.appendChild(button);
    presets.set(preset.id, button);
  }
  scroll.appendChild(presetList);

  const custom = make("div", "piq-vf-custom");
  custom.appendChild(make("h3", "piq-vf-section-title", "Custom filters"));
  const query = make("input");
  query.id = "piq-vf-query";
  query.type = "search";
  query.placeholder = "Search title or channel";
  query.autocomplete = "off";
  addField(custom, "Search", query);

  const format = addSelect(custom, "piq-vf-format", "Format", [
    { value: "all", label: "All videos" },
    { value: "long", label: "Long-form" },
    { value: "short", label: "Shorts" },
  ]);

  const metrics = make("div", "piq-vf-grid");
  const minViews = addNumberField(metrics, "minViews", "piq-vf-min-views", "Minimum views", "No minimum");
  const maxViews = addNumberField(metrics, "maxViews", "piq-vf-max-views", "Maximum views", "No maximum");
  const minVph = addNumberField(metrics, "minVph", "piq-vf-min-vph", "Minimum views / hour", "0");
  const minOutlier = addNumberField(metrics, "minOutlier", "piq-vf-min-outlier", "Minimum outlier", "0", "0.1");
  custom.appendChild(metrics);
  custom.appendChild(
    make(
      "p",
      "piq-vf-hint",
      "Outlier = views ÷ the channel median among loaded videos. A one-video channel baseline is 1×."
    )
  );

  const ages = make("div", "piq-vf-grid");
  const minAgeDays = addNumberField(ages, "minAgeDays", "piq-vf-min-age", "Minimum age (days)", "Any age");
  const maxAgeDays = addNumberField(ages, "maxAgeDays", "piq-vf-max-age", "Maximum age (days)", "Any age");
  custom.appendChild(ages);

  const sort = addSelect(custom, "piq-vf-sort", "Sort matching videos", SORT_OPTIONS);
  sort.id = "piq-vf-sort";
  scroll.appendChild(custom);

  const result = make("div", "piq-vf-result");
  const resultCount = make("strong", undefined, "0 videos");
  resultCount.id = "piq-vf-result-count";
  resultCount.setAttribute("aria-live", "polite");
  const loadedCount = make("span", undefined, "0 loaded on this page");
  result.append(resultCount, loadedCount);
  scroll.appendChild(result);

  const footer = make("footer", "piq-vf-footer");
  const actions = make("div", "piq-vf-actions");
  const loadMore = make("button", "piq-vf-button", "Load more videos");
  loadMore.type = "button";
  loadMore.addEventListener("click", loadMoreVideos);
  const download = make("button", "piq-vf-button primary", "Download CSV");
  download.type = "button";
  download.addEventListener("click", downloadCsv);
  actions.append(loadMore, download);

  const reset = make("button", "piq-vf-reset", "Reset all filters");
  reset.type = "button";
  reset.addEventListener("click", () => commitFilters(cloneFilters()));
  const loadStatus = make("p", "piq-vf-load-status");
  loadStatus.setAttribute("role", "status");
  footer.append(actions, reset, loadStatus);

  sheet.append(header, scroll, footer);
  root.append(backdrop, sheet);
  document.body.appendChild(root);

  query.addEventListener("input", () => updateFilters({ query: query.value }));
  format.addEventListener("change", () =>
    updateFilters({ format: format.value === "long" || format.value === "short" ? format.value : "all" })
  );
  sort.addEventListener("change", () => {
    const value = SORT_OPTIONS.find((option) => option.value === sort.value)?.value ?? "default";
    updateFilters({ sort: value });
  });
  for (const input of [minViews, maxViews, minVph, minOutlier, minAgeDays, maxAgeDays]) {
    input.addEventListener("input", () => {
      const key = input.dataset.filterKey as
        | "minViews"
        | "maxViews"
        | "minVph"
        | "minOutlier"
        | "minAgeDays"
        | "maxAgeDays";
      updateFilters({ [key]: nonNegative(input.value) });
    });
  }

  return {
    root,
    sheet,
    query,
    format,
    minViews,
    maxViews,
    minVph,
    minOutlier,
    minAgeDays,
    maxAgeDays,
    sort,
    reset,
    loadMore,
    download,
    resultCount,
    loadedCount,
    loadStatus,
    presets,
  };
}

function ensureModal(): ModalElements {
  if (modal?.root.isConnected) return modal;
  modal = createModal();
  syncControls();
  return modal;
}

function syncControls(): void {
  if (!modal) return;
  modal.query.value = filters.query;
  modal.format.value = filters.format;
  modal.minViews.value = filters.minViews > 0 ? String(filters.minViews) : "";
  modal.maxViews.value = filters.maxViews > 0 ? String(filters.maxViews) : "";
  modal.minVph.value = filters.minVph > 0 ? String(filters.minVph) : "";
  modal.minOutlier.value = filters.minOutlier > 0 ? String(filters.minOutlier) : "";
  modal.minAgeDays.value = filters.minAgeDays > 0 ? String(filters.minAgeDays) : "";
  modal.maxAgeDays.value = filters.maxAgeDays > 0 ? String(filters.maxAgeDays) : "";
  modal.sort.value = filters.sort;
  updatePresetState();
}

function updatePresetState(): void {
  if (!modal) return;
  const current = JSON.stringify(filters);
  for (const preset of FILTER_PRESETS) {
    const active = JSON.stringify(cloneFilters(preset.filters)) === current;
    modal.presets.get(preset.id)?.setAttribute("aria-pressed", String(active));
  }
}

function commitFilters(next: VideoFilters): void {
  filters = sanitizeFilters(next);
  stateVersion += 1;
  persistFilters();
  syncControls();
  if (sheetOpen) rescan();
}

function updateFilters(patch: Partial<VideoFilters>): void {
  filters = sanitizeFilters({ ...filters, ...patch });
  stateVersion += 1;
  persistFilters();
  updatePresetState();
  if (sheetOpen) rescan();
}

function readNumber(card: HTMLElement, key: string): number | null {
  const value = card.dataset[key];
  if (value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

function hideTarget(card: HTMLElement): HTMLElement {
  return card.closest<HTMLElement>("ytd-rich-item-renderer") ?? card;
}

function readCardEntries(): CardEntry[] {
  const entries: CardEntry[] = [];
  const cards = document.querySelectorAll<HTMLElement>(VIDEO_CARD_SELECTOR);
  for (const card of cards) {
    if (card.matches(AD_SELECTOR) || card.closest(AD_SELECTOR) || card.querySelector(AD_SELECTOR)) continue;
    const id = card.dataset.piqId;
    const views = readNumber(card, "piqViews");
    const vph = readNumber(card, "piqVph");
    const durationSeconds = readNumber(card, "piqDuration");
    const publishedAt = card.dataset.piqPublished;
    if (!id || views === null || vph === null || durationSeconds === null || !publishedAt) continue;

    const record: FeedVideoRecord = {
      id,
      title: card.dataset.piqTitle ?? "",
      channel: card.dataset.piqChannel ?? "",
      views,
      vph,
      outlier: 0,
      publishedAt,
      durationSeconds,
      isShort: card.dataset.piqIsShort === "true",
      thumbnail: card.dataset.piqThumbnail || undefined,
      url: card.dataset.piqUrl || undefined,
    };
    entries.push({ record, element: card, target: hideTarget(card) });
  }
  return entries;
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** Add per-channel outliers calculated only from the current loaded card set. */
function recordsWithOutliers(entries: CardEntry[]): FeedVideoRecord[] {
  const unique = new Map<string, FeedVideoRecord>();
  const groups = new Map<string, { records: FeedVideoRecord[]; views: number[] }>();

  for (const { record } of entries) {
    if (unique.has(record.id)) continue;
    const copy = { ...record, outlier: 0 };
    unique.set(copy.id, copy);
    const key = copy.channel.trim().toLocaleLowerCase();
    if (!key) continue;
    let group = groups.get(key);
    if (!group) {
      group = { records: [], views: [] };
      groups.set(key, group);
    }
    group.records.push(copy);
    group.views.push(copy.views);
  }

  for (const group of groups.values()) {
    const baseline = median(group.views);
    if (baseline <= 0) continue;
    for (const record of group.records) record.outlier = record.views / baseline;
  }
  return [...unique.values()];
}

function snapshotStyle(element: HTMLElement): InlineStyleSnapshot {
  const existing = cardStyles.get(element);
  if (existing) return existing;
  const snapshot = {
    display: element.style.getPropertyValue("display"),
    displayPriority: element.style.getPropertyPriority("display"),
    order: element.style.getPropertyValue("order"),
    orderPriority: element.style.getPropertyPriority("order"),
  };
  cardStyles.set(element, snapshot);
  return snapshot;
}

function restoreProperty(element: HTMLElement, property: string, value: string, priority: string): void {
  if (value) element.style.setProperty(property, value, priority);
  else element.style.removeProperty(property);
}

function restoreCards(): void {
  for (const [element, snapshot] of cardStyles) {
    restoreProperty(element, "display", snapshot.display, snapshot.displayPriority);
    restoreProperty(element, "order", snapshot.order, snapshot.orderPriority);
  }
  cardStyles.clear();
}

function applyCardVisibility(entries: CardEntry[], matching: FeedVideoRecord[]): void {
  restoreCards();
  const matchingIds = new Set(matching.map((record) => record.id));
  const visibleTargets = new Set<HTMLElement>();
  for (const entry of entries) {
    if (matchingIds.has(entry.record.id)) visibleTargets.add(entry.target);
  }

  const orderById = new Map<string, number>();
  if (filters.sort !== "default") {
    matching.forEach((record, index) => orderById.set(record.id, index));
  }

  for (const entry of entries) {
    const snapshot = snapshotStyle(entry.target);
    if (!visibleTargets.has(entry.target)) {
      entry.target.style.setProperty("display", "none", "important");
      continue;
    }
    restoreProperty(entry.target, "display", snapshot.display, snapshot.displayPriority);
    const order = orderById.get(entry.record.id);
    if (order === undefined) restoreProperty(entry.target, "order", snapshot.order, snapshot.orderPriority);
    else entry.target.style.setProperty("order", String(order));
  }
}

function updateResults(): void {
  if (!modal) return;
  const count = filteredRecords.length;
  setText(modal.resultCount, `${count} video${count === 1 ? "" : "s"}`);
  setText(modal.loadedCount, `${loadedRecords.length} loaded on this page`);
  if (loadingMore && loadedRecords.length > loadStartedAtCount) {
    loadingMore = false;
    clearLoadTimers();
    modal.loadMore.disabled = false;
    setText(modal.loadMore, "Load more videos");
    setText(modal.loadStatus, `${loadedRecords.length} loaded videos are now included.`);
  }
}

function rescan(syncCards = true): void {
  if (syncCards) syncFeedBadges();
  const entries = readCardEntries();
  loadedRecords = recordsWithOutliers(entries);
  if (!sheetOpen) {
    filteredRecords = loadedRecords;
    return;
  }
  filteredRecords = applyVideoFilters(loadedRecords, filters);
  applyCardVisibility(entries, filteredRecords);
  updateResults();
}

function scheduleRescan(): void {
  if (rescanFrame !== null) return;
  rescanFrame = window.requestAnimationFrame
    ? window.requestAnimationFrame(() => {
        rescanFrame = null;
        ensureLauncher();
        rescan();
      })
    : window.setTimeout(() => {
        rescanFrame = null;
        ensureLauncher();
        rescan();
      }, 0);
}

function handleNavigation(): void {
  ensureLauncher();
  syncFeedBadges();
  if (sheetOpen) rescan(false);
}

function handleModalKeydown(event: KeyboardEvent): void {
  if (!sheetOpen || !modal) return;
  if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    closeVideoFilters();
    return;
  }
  if (event.key !== "Tab") return;

  const controls = Array.from(
    modal.sheet.querySelectorAll<HTMLElement>(
      "button:not([disabled]), input:not([disabled]), select:not([disabled]), [href], [tabindex]:not([tabindex='-1'])"
    )
  ).filter((control) => control.getClientRects().length > 0);
  if (!controls.length) {
    event.preventDefault();
    modal.sheet.focus();
    return;
  }
  const first = controls[0];
  const last = controls[controls.length - 1];
  const active = document.activeElement;
  if (event.shiftKey && (active === first || active === modal.sheet || !modal.sheet.contains(active))) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && (active === last || !modal.sheet.contains(active))) {
    event.preventDefault();
    first.focus();
  }
}

function lockBody(): void {
  if (bodyOverflow) return;
  bodyOverflow = {
    display: document.body.style.getPropertyValue("overflow"),
    displayPriority: document.body.style.getPropertyPriority("overflow"),
    order: "",
    orderPriority: "",
  };
  document.body.style.setProperty("overflow", "hidden", "important");
}

function unlockBody(): void {
  if (!bodyOverflow) return;
  restoreProperty(document.body, "overflow", bodyOverflow.display, bodyOverflow.displayPriority);
  bodyOverflow = null;
}

function clearLoadTimers(): void {
  for (const timer of loadTimers) window.clearTimeout(timer);
  loadTimers = [];
}

function isAvailable(element: HTMLElement): boolean {
  if (!element.getClientRects().length) return false;
  const style = getComputedStyle(element);
  if (style.display === "none" || style.visibility === "hidden") return false;
  if (element.getAttribute("aria-disabled") === "true") return false;
  return !(element instanceof HTMLButtonElement && element.disabled);
}

function findContinuation(): HTMLElement | null {
  const candidates = document.querySelectorAll<HTMLElement>(
    "ytd-continuation-item-renderer, ytd-rich-grid-renderer ytd-button-renderer"
  );
  for (const candidate of candidates) {
    const control =
      candidate.querySelector<HTMLElement>("button, tp-yt-paper-button#button, #button") ?? candidate;
    if (isAvailable(control)) return control;
  }
  return null;
}

function loadMoreVideos(): void {
  if (!modal || loadingMore) return;
  const continuation = findContinuation();
  if (!continuation) {
    setText(modal.loadStatus, "No continuation control is available on this page.");
    return;
  }

  loadingMore = true;
  loadStartedAtCount = loadedRecords.length;
  modal.loadMore.disabled = true;
  setText(modal.loadMore, "Loading videos…");
  setText(modal.loadStatus, "Asked YouTube to load the next batch.");
  clearLoadTimers();
  continuation.click();

  for (const delay of [250, 700, 1500]) {
    loadTimers.push(window.setTimeout(() => rescan(), delay));
  }
  loadTimers.push(
    window.setTimeout(() => {
      loadingMore = false;
      modal!.loadMore.disabled = false;
      setText(modal!.loadMore, "Load more videos");
      if (loadedRecords.length <= loadStartedAtCount) {
        setText(modal!.loadStatus, "No new cards were added; YouTube may have reached the end.");
      }
      loadTimers = [];
    }, 2600)
  );
}

function csvEscape(value: string | number | boolean): string {
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function downloadCsv(): void {
  if (!modal) return;
  rescan();
  const rows: Array<Array<string | number | boolean>> = [
    ["ID", "Title", "Channel", "Views", "Views per hour", "Published at", "Duration seconds", "Is short", "Thumbnail", "URL", "Channel outlier"],
    ...filteredRecords.map((record) => [
      record.id,
      record.title,
      record.channel,
      record.views,
      Number(record.vph.toFixed(2)),
      record.publishedAt,
      record.durationSeconds,
      record.isShort,
      record.thumbnail ?? "",
      record.url ?? "",
      Number(record.outlier.toFixed(2)),
    ]),
  ];
  const csv = rows.map((row) => row.map(csvEscape).join(",")).join("\r\n");
  try {
    const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `perfectiq-video-filters-${new Date().toISOString().slice(0, 10)}.csv`;
    anchor.style.display = "none";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setText(modal.loadStatus, `Downloaded ${filteredRecords.length} loaded matching video${filteredRecords.length === 1 ? "" : "s"}.`);
  } catch {
    setText(modal.loadStatus, "The CSV download could not be created.");
  }
}

export function mountVideoFilters(): void {
  if (typeof document === "undefined" || !/(^|\.)youtube\.com$/i.test(location.hostname)) return;
  if (mounted) {
    ensureStyle();
    ensureLauncher();
    syncFeedBadges();
    if (sheetOpen) rescan(false);
    return;
  }

  mounted = true;
  ensureStyle();
  ensureLauncher();
  syncFeedBadges();
  loadStoredFilters();

  if (typeof MutationObserver !== "undefined") {
    observer = new MutationObserver(scheduleRescan);
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["href", "title", "aria-label"],
    });
  }
  window.addEventListener("yt-navigate-finish", handleNavigation);
  window.addEventListener("yt-navigate-start", closeVideoFilters);
  pollTimer = window.setInterval(() => {
    ensureLauncher();
    syncFeedBadges();
    if (sheetOpen) rescan(false);
  }, 1500);
}

export function openVideoFilters(): void {
  if (typeof document === "undefined" || !/(^|\.)youtube\.com$/i.test(location.hostname)) return;
  if (!mounted) mountVideoFilters();
  if (sheetOpen) return;

  const elements = ensureModal();
  sheetOpen = true;
  elements.root.hidden = false;
  elements.root.setAttribute("aria-hidden", "false");
  launcher?.setAttribute("aria-expanded", "true");
  lockBody();
  syncControls();
  rescan();
  document.addEventListener("keydown", handleModalKeydown, true);
  window.requestAnimationFrame(() => elements.query.focus());
}

export function closeVideoFilters(): void {
  if (!sheetOpen) return;
  sheetOpen = false;
  restoreCards();
  filteredRecords = loadedRecords;
  loadingMore = false;
  clearLoadTimers();
  document.removeEventListener("keydown", handleModalKeydown, true);
  unlockBody();
  launcher?.setAttribute("aria-expanded", "false");
  if (modal) {
    modal.root.hidden = true;
    modal.root.setAttribute("aria-hidden", "true");
    modal.loadMore.disabled = false;
    setText(modal.loadMore, "Load more videos");
  }
  launcher?.focus({ preventScroll: true });
}

export function removeVideoFilters(): void {
  closeVideoFilters();
  observer?.disconnect();
  observer = null;
  if (pollTimer !== null) window.clearInterval(pollTimer);
  pollTimer = null;
  if (rescanFrame !== null) {
    if (window.cancelAnimationFrame) window.cancelAnimationFrame(rescanFrame);
    else window.clearTimeout(rescanFrame);
    rescanFrame = null;
  }
  window.removeEventListener("yt-navigate-finish", handleNavigation);
  window.removeEventListener("yt-navigate-start", closeVideoFilters);
  restoreCards();
  unlockBody();
  launcher?.remove();
  launcher = null;
  modal?.root.remove();
  modal = null;
  document.getElementById(STYLE_ID)?.remove();
  loadedRecords = [];
  filteredRecords = [];
  mounted = false;
}
