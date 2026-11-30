/**
 * Inline suggestion cards for YouTube Studio.
 *
 * YouTube Studio (and its upload dialog) renders title, description, tags and
 * thumbnail fields as components. Instead of only offering a side panel, this
 * puts a compact "Suggestions" card directly under each field — the same place
 * creators look when they are filling the field in — with one-click insert.
 *
 * Everything is free and local-first: suggestions come from the extension's
 * background worker, which uses a free template engine when no AI key is set.
 */

import { localSuggestions } from "../../shared/coach";

type Kind = "title" | "description" | "tags" | "thumbnail";

interface Suggestion {
  text: string;
  note?: string;
  why?: string;
}

interface FieldState {
  items: Suggestion[];
  source: "ai" | "local";
  error: string;
  busy: boolean;
  open: boolean;
  loadedFor: string;
  host: HTMLElement | null;
  shadow: ShadowRoot | null;
  image: string;
  imageError: string;
}

const FIELDS: { kind: Kind; anchor: string; label: string; count: number }[] = [
  { kind: "title", anchor: "ytcp-video-title", label: "Title ideas", count: 4 },
  { kind: "description", anchor: "ytcp-video-description", label: "Description ideas", count: 3 },
  { kind: "tags", anchor: "ytcp-free-text-chip-bar", label: "Tag ideas", count: 12 },
  {
    kind: "thumbnail",
    anchor: "ytcp-thumbnail-uploader, ytcp-video-thumbnail-editor",
    label: "AI thumbnail",
    count: 0,
  },
];

function blank(): FieldState {
  return {
    items: [],
    source: "local",
    error: "",
    busy: false,
    open: true,
    loadedFor: "",
    host: null,
    shadow: null,
    image: "",
    imageError: "",
  };
}

const state: Record<Kind, FieldState> = {
  title: blank(),
  description: blank(),
  tags: blank(),
  thumbnail: blank(),
};

/* ------------------------------------------------------------------ */
/* Messaging                                                          */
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

/* ------------------------------------------------------------------ */
/* YouTube Studio fields                                              */
/* ------------------------------------------------------------------ */

function visible(el: HTMLElement | null): boolean {
  if (!el) return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function anchorFor(selector: string): HTMLElement | null {
  const matches = Array.from(document.querySelectorAll<HTMLElement>(selector)).filter(visible);
  return matches[matches.length - 1] ?? null;
}

function titleBox(): HTMLElement | null {
  return (
    Array.from(
      document.querySelectorAll<HTMLElement>(
        "ytcp-video-title #textbox[contenteditable='true'], ytcp-video-title #textbox[contenteditable]"
      )
    ).find(visible) ?? null
  );
}

function descriptionBox(): HTMLElement | null {
  return (
    Array.from(
      document.querySelectorAll<HTMLElement>(
        "ytcp-video-description #textbox[contenteditable='true'], ytcp-video-description #textbox[contenteditable]"
      )
    ).find(visible) ?? null
  );
}

function tagInput(): HTMLInputElement | null {
  const input =
    document.querySelector<HTMLInputElement>("ytcp-free-text-chip-bar input#text-input") ??
    document.querySelector<HTMLInputElement>("ytcp-free-text-chip-bar input");
  return visible(input) ? input : null;
}

function topic(): string {
  const text = (titleBox()?.textContent ?? "").trim();
  if (text) return text.slice(0, 90);
  return document.title.replace(/\s*-\s*YouTube Studio\s*$/, "").trim().slice(0, 90);
}

function nativeValue(el: HTMLInputElement, value: string) {
  const proto = Object.getPrototypeOf(el) as object;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  if (setter) setter.call(el, value);
  else el.value = value;
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

function writeEditable(el: HTMLElement, text: string, replaceAll: boolean) {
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
    el.textContent = replaceAll ? text : `${el.textContent ?? ""}${text}`;
  }
  el.dispatchEvent(new InputEvent("input", { bubbles: true, data: text, inputType: "insertText" }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
  el.blur();
}

function addTag(value: string): boolean {
  const input = tagInput();
  if (!input) return false;
  input.focus();
  nativeValue(input, value);
  for (const type of ["keydown", "keypress", "keyup"]) {
    input.dispatchEvent(
      new KeyboardEvent(type, { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true })
    );
  }
  setTimeout(() => nativeValue(input, ""), 60);
  return true;
}

function insert(kind: Kind, suggestion: Suggestion): string {
  if (kind === "title") {
    const box = titleBox();
    if (!box) return "The title box isn't on this screen.";
    writeEditable(box, suggestion.text, true);
    return "";
  }
  if (kind === "description") {
    const box = descriptionBox();
    if (!box) return "The description box isn't on this screen.";
    const current = (box.textContent ?? "").trim();
    writeEditable(box, current ? `\n\n${suggestion.text}` : suggestion.text, false);
    return "";
  }
  if (!addTag(suggestion.text)) return "The tag field isn't on this screen.";
  return "";
}

/* ------------------------------------------------------------------ */
/* Card                                                               */
/* ------------------------------------------------------------------ */

const STYLE = `
:host { all: initial; display: block; }
* { box-sizing: border-box; }
.wrap {
  font-family: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
  color: #f2f5f7; font-size: 12px; line-height: 1.45; letter-spacing: -0.006em;
  -webkit-font-smoothing: antialiased;
  margin: 8px 0 4px;
}
.card {
  background: #12161a; border: 1px solid rgba(255,255,255,.08);
  border-radius: 12px; overflow: hidden;
}
.head { display: flex; align-items: center; gap: 8px; padding: 9px 10px; }
.iq {
  display: grid; place-items: center; width: 20px; height: 20px; border-radius: 7px;
  background: radial-gradient(130% 130% at 30% 15%, #1b2126, #0a0d10 72%);
  border: 1px solid rgba(201,255,74,.28); color: #dcff6b;
  font-size: 8.5px; font-weight: 800; letter-spacing: -.06em; text-indent: .04em;
  text-shadow: 0 0 6px rgba(201,255,74,.5);
}
.head .name { font-weight: 650; font-size: 12px; letter-spacing: -.01em; }
.head .meta { font-size: 10px; color: #6f7a83; }
.grow { flex: 1; }
.iconb {
  border: 0; background: transparent; color: #98a2ab; cursor: pointer;
  width: 24px; height: 24px; border-radius: 7px; font-size: 12px; line-height: 1;
}
.iconb:hover { background: rgba(255,255,255,.07); color: #f2f5f7; }
.body { padding: 0 8px 8px; display: flex; flex-direction: column; gap: 4px; }
.row {
  display: grid; grid-template-columns: 24px minmax(0,1fr) auto 24px; align-items: start; gap: 8px;
  width: 100%; padding: 10px 9px; border: 1px solid transparent;
  border-radius: 9px; background: #171c20; color: #e7edf1;
  font: inherit; text-align: left; cursor: pointer;
}
.row:hover { border-color: rgba(201,255,74,.3); background: rgba(201,255,74,.07); }
.row .rank {
  display: grid; place-items: center; width: 22px; height: 22px; border-radius: 6px;
  background: rgba(255,255,255,.06); color: #98a2ab; font-size: 10px; font-weight: 700;
}
.row .txt {
  min-width: 0; white-space: normal; overflow-wrap: anywhere;
  font-size: 12px; line-height: 1.4;
}
.row .why { display: block; margin-top: 4px; color: #7f8a94; font-size: 10px; line-height: 1.35; }
.score {
  margin-top: 2px; font-size: 10px; font-weight: 750; color: #dcff6b;
  background: rgba(201,255,74,.12); padding: 2px 7px; border-radius: 999px;
}
.score.mid { color: #ffd489; background: rgba(255,200,87,.12); }
.add {
  display: grid; place-items: center; width: 22px; height: 22px; border-radius: 6px;
  background: rgba(201,255,74,.12); color: #dcff6b; cursor: pointer;
  font-size: 12px; font-weight: 800; line-height: 1;
}
.row:hover .add { background: #c9ff4a; color: #0b0d0f; }
.tags { display: flex; flex-wrap: wrap; gap: 6px; }
.tag {
  display: inline-flex; align-items: center; gap: 6px; padding: 5px 8px;
  border-radius: 8px; border: 1px solid rgba(255,255,255,.08);
  background: #171c20; color: #e7edf1; font: inherit; font-size: 11.5px; cursor: pointer;
}
.tag b { font-size: 10px; color: #dcff6b; font-weight: 700; }
.tag:hover { border-color: rgba(201,255,74,.5); background: rgba(201,255,74,.1); }
.all {
  align-self: flex-start; margin-top: 2px; border: 1px solid rgba(255,255,255,.14);
  background: rgba(255,255,255,.05); color: #f2f5f7; border-radius: 7px;
  padding: 5px 10px; font: inherit; font-size: 11px; font-weight: 600; cursor: pointer;
}
.all:hover { border-color: rgba(201,255,74,.55); color: #eaffbb; }
.foot {
  display: flex; align-items: center; gap: 6px;
  margin-top: 5px; padding-top: 7px; border-top: 1px solid rgba(255,255,255,.06);
  font-size: 10px; color: #6f7a83;
}
.foot b { color: #dcff6b; font-weight: 650; }
.thumb-actions { display: grid; grid-template-columns: repeat(3, minmax(0,1fr)); gap: 6px; }
.thumb-actions button {
  display: flex; flex-direction: column; align-items: center; gap: 5px; padding: 9px 4px;
  border-radius: 9px; border: 1px solid rgba(255,255,255,.08); background: #171c20;
  color: #e7edf1; font: inherit; font-size: 10.5px; font-weight: 600; cursor: pointer;
}
.thumb-actions button b {
  width: 24px; height: 24px; border-radius: 50%; display: grid; place-items: center;
  background: rgba(201,255,74,.14); color: #dcff6b; font-size: 12px; font-weight: 700;
}
.thumb-actions button:hover { border-color: rgba(201,255,74,.5); background: rgba(201,255,74,.1); }
.thumb-img { width: 100%; aspect-ratio: 16 / 9; object-fit: cover; border-radius: 8px; margin-top: 8px; display: block; }
.thumb-empty { margin-top: 8px; padding: 16px 10px; text-align: center; font-size: 11px; color: #6f7a83;
  border: 1px dashed rgba(255,255,255,.12); border-radius: 9px; }
.thumb-row { display: flex; gap: 6px; margin-top: 7px; }
.note { padding: 8px 10px; font-size: 11px; color: #98a2ab; }
.note.err { color: #ffa3a3; }
.spin { color: #6f7a83; }
`;

function suggestionScore(kind: Kind, item: Suggestion): number {
  const supplied = Number(item.note);
  if (Number.isFinite(supplied) && supplied >= 0 && supplied <= 100) return Math.round(supplied);
  const length = item.text.length;
  const lengthFit = kind === "title" ? Math.max(0, 30 - Math.abs(65 - length)) : Math.min(30, length / 5);
  const clarity = /[?!]/.test(item.text) ? 10 : /\d/.test(item.text) ? 8 : 5;
  return Math.min(98, Math.round(55 + lengthFit + clarity));
}

function render(kind: Kind) {
  const st = state[kind];
  const root = st.shadow;
  const wrap = root?.querySelector<HTMLElement>(".wrap");
  if (!wrap) return;
  const field = FIELDS.find((f) => f.kind === kind)!;

  const header = `
    <div class="head">
      <span class="iq">IQ</span>
      <span class="name">${field.label}</span>
      <span class="meta">${
        kind === "thumbnail"
          ? st.image
            ? "generated"
            : "free AI"
          : st.items.length
          ? `${st.items.length} free`
          : st.busy
          ? "writing…"
          : "free"
      }</span>
      <span class="grow"></span>
      <button class="iconb" data-act="refresh" title="New suggestions">⟳</button>
      <button class="iconb" data-act="toggle" title="${st.open ? "Collapse" : "Expand"}">${
    st.open ? "–" : "+"
  }</button>
    </div>
  `;

  let body = "";
  if (kind === "thumbnail") {
    body = `
      <div class="body">
        <div class="thumb-actions">
          <button data-thumb="quick"><b>✦</b><span>Quick Generate</span></button>
          <button data-thumb="concept"><b>＋</b><span>New Concept</span></button>
          <button data-thumb="frame"><b>▣</b><span>Start from Frame</span></button>
        </div>
        ${
          st.imageError
            ? `<div class="note err">${escapeHtml(st.imageError)}</div>`
            : st.image
            ? `<img class="thumb-img" src="${escapeHtml(st.image)}" alt="Generated thumbnail preview" />
               <div class="thumb-row">
                 <button class="all" data-act="use">Use as thumbnail</button>
                 <button class="all" data-act="download">Download</button>
               </div>`
            : `<div class="thumb-empty">${
                st.busy ? "Generating a 1280×720 thumbnail…" : "Pick a style to generate a free thumbnail from your title."
              }</div>`
        }
        <div class="foot"><b>Free</b> · keyless image engine · no credits</div>
      </div>`;
  } else if (st.error) {
    body = `<div class="note err">${escapeHtml(st.error)}</div>`;
  } else if (st.busy && !st.items.length) {
    body = `<div class="note spin">Writing suggestions…</div>`;
  } else if (!st.open) {
    body = "";
  } else if (kind === "tags") {
    body = `
      <div class="body">
        <div class="tags">
          ${st.items
            .map(
              (item, i) => `
            <button class="tag" data-insert="${i}" title="${escapeHtml(item.why ?? "")}">
              ${item.note ? `<b>${escapeHtml(item.note)}</b>` : ""}${escapeHtml(item.text)}
              <span>+</span>
            </button>`
            )
            .join("")}
        </div>
        ${
          st.items.length > 1
            ? `<button class="all" data-act="all">Add all ${st.items.length} tags</button>`
            : ""
        }
        <div class="foot"><b>Free</b> · unlimited tags, no credits</div>
      </div>
    `;
  } else {
    body = `
      <div class="body">
        ${st.items
          .map(
            (item, i) => {
              const score = suggestionScore(kind, item);
              return `
          <button class="row" data-insert="${i}" title="Use this suggestion">
            <span class="rank">${i + 1}</span>
            <span class="txt">${escapeHtml(item.text)}${
              item.why ? `<span class="why">${escapeHtml(item.why)}</span>` : ""
            }</span>
            <span class="score ${score >= 60 ? "" : "mid"}">${score}</span>
            <span class="add">✓</span>
          </button>`;
            }
          )
          .join("")}
        <div class="foot"><b>Free</b> · ${
          st.source === "ai" ? "written by Gemini" : "local templates"
        } · click to insert</div>
      </div>
    `;
  }

  wrap.innerHTML = `<div class="card">${header}${body}</div>`;

  wrap.querySelector("[data-act='toggle']")?.addEventListener("click", () => {
    st.open = !st.open;
    render(kind);
  });
  wrap.querySelector("[data-act='refresh']")?.addEventListener("click", () => void load(kind));
  wrap.querySelector("[data-act='all']")?.addEventListener("click", () => {
    for (const item of st.items.slice(0, 15)) addTag(item.text);
  });
  wrap.querySelectorAll<HTMLElement>("[data-insert]").forEach((el) =>
    el.addEventListener("click", () => {
      const item = st.items[Number(el.dataset.insert)];
      if (!item) return;
      const problem = insert(kind, item);
      if (problem) {
        st.error = problem;
        render(kind);
      }
    })
  );

  if (kind === "thumbnail") {
    wrap.querySelectorAll<HTMLElement>("[data-thumb]").forEach((el) =>
      el.addEventListener("click", () => void generateThumbnail(el.dataset.thumb as ThumbVariant))
    );
    wrap.querySelector("[data-act='use']")?.addEventListener("click", () => void useAsThumbnail());
    wrap.querySelector("[data-act='download']")?.addEventListener("click", downloadThumbnail);
  }
}

type ThumbVariant = "quick" | "concept" | "frame";

const THUMB_STYLE: Record<ThumbVariant, string> = {
  quick: "",
  concept: "A completely different visual concept, unusual composition: ",
  frame: "Cinematic still frame from the video, shallow depth of field, filmic light: ",
};

async function generateThumbnail(variant: ThumbVariant) {
  const st = state.thumbnail;
  if (st.busy) return;
  st.busy = true;
  st.imageError = "";
  render("thumbnail");
  const subject = topic() || "a YouTube video";
  const prompt = `${THUMB_STYLE[variant]}${subject} — bold YouTube thumbnail, high contrast, large readable text, expressive face, 16:9`;
  try {
    const result = await send<{ image: string }>({
      type: "piq:api",
      method: "thumbnail",
      prompt,
      engine: "free",
      aspectRatio: "16:9",
    });
    st.image = result.image;
  } catch (error) {
    st.imageError = error instanceof Error ? error.message : "Could not generate a thumbnail.";
  } finally {
    st.busy = false;
    render("thumbnail");
  }
}

function thumbnailFileInput(): HTMLInputElement | null {
  return (
    document.querySelector<HTMLInputElement>("ytcp-thumbnail-uploader input[type='file']") ??
    document.querySelector<HTMLInputElement>("ytcp-video-thumbnail-editor input[type='file']") ??
    document.querySelector<HTMLInputElement>("input[type='file'][accept*='image']")
  );
}

async function useAsThumbnail() {
  const st = state.thumbnail;
  const input = thumbnailFileInput();
  if (!input || !st.image) {
    st.imageError = "YouTube's thumbnail upload box isn't on this screen — download the image instead.";
    render("thumbnail");
    return;
  }
  try {
    const blob = await (await fetch(st.image)).blob();
    const file = new File([blob], "perfectiq-thumbnail.png", { type: blob.type || "image/png" });
    const transfer = new DataTransfer();
    transfer.items.add(file);
    input.files = transfer.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
    input.dispatchEvent(new Event("input", { bubbles: true }));
    st.imageError = "";
  } catch {
    st.imageError = "Could not hand the file to YouTube — download it and drag it in instead.";
  }
  render("thumbnail");
}

function downloadThumbnail() {
  const st = state.thumbnail;
  if (!st.image) return;
  const link = document.createElement("a");
  link.href = st.image;
  link.download = "perfectiq-thumbnail.png";
  document.body.appendChild(link);
  link.click();
  link.remove();
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

async function load(kind: Kind) {
  const st = state[kind];
  if (st.busy) return;
  const field = FIELDS.find((f) => f.kind === kind)!;
  const topicText = topic();
  st.busy = true;
  st.error = "";
  st.loadedFor = topicText;
  render(kind);
  try {
    const result = await send<{ items: Suggestion[]; source: "ai" | "local" }>({
      type: "piq:api",
      method: "suggest",
      kind,
      topic: topicText || "youtube growth",
      count: field.count,
      current: kind === "title" ? topicText : undefined,
    });
    st.items = result.items ?? [];
    st.source = result.source === "ai" ? "ai" : "local";
  } catch {
    st.items = localSuggestions({
      kind: kind as "title" | "description" | "tags",
      topic: topicText || "youtube growth",
      count: field.count,
      current: kind === "title" ? topicText : undefined,
    }).items;
    st.source = "local";
    st.error = "";
  } finally {
    st.busy = false;
    render(kind);
  }
}

function mount(kind: Kind, anchor: HTMLElement) {
  const st = state[kind];
  st.host?.remove();
  const host = document.createElement("div");
  host.id = `piq-inline-${kind}`;
  st.host = host;
  st.shadow = host.attachShadow({ mode: "open" });
  st.shadow.innerHTML = `<style>${STYLE}</style><div class="wrap"></div>`;
  anchor.after(host);
  render(kind);
  if (kind !== "thumbnail") void load(kind);
}

function unmount(kind: Kind) {
  const st = state[kind];
  st.host?.remove();
  st.host = null;
  st.shadow = null;
  st.items = [];
  st.loadedFor = "";
  st.error = "";
  st.busy = false;
}

/**
 * Called on every Studio sync tick: keeps one card under each field while the
 * metadata editor (or the upload dialog) is on screen.
 */
export function syncInlineSuggestions(enabled = true) {
  for (const field of FIELDS) {
    const st = state[field.kind];
    if (!enabled) {
      if (st.host) unmount(field.kind);
      continue;
    }
    const anchor = anchorFor(field.anchor);
    if (!anchor) {
      if (st.host) unmount(field.kind);
      continue;
    }
    if (!st.host || !st.host.isConnected) {
      mount(field.kind, anchor);
      continue;
    }
    if (st.host.previousElementSibling !== anchor) anchor.after(st.host);
  }
}
