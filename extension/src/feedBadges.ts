/**
 * Velocity chips and machine-readable metrics on loaded YouTube video cards.
 *
 * Publication times are estimates derived from the relative age printed on the
 * card. Outliers are deliberately not calculated here: the filter UI compares a
 * video with the median of its channel's currently loaded cards.
 */

import { parseDurationToSeconds } from "../../shared/filters";

const STYLE_ID = "piq-feed-badge-style";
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
const DATA_KEYS = [
  "piqId",
  "piqTitle",
  "piqChannel",
  "piqViews",
  "piqVph",
  "piqPublished",
  "piqDuration",
  "piqIsShort",
  "piqThumbnail",
  "piqUrl",
] as const;

function compact(n: number): string {
  if (!Number.isFinite(n)) return "0";
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 10_000) return `${Math.round(n / 1000)}K`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}K`;
  return String(Math.round(n));
}

function clean(value: string | null | undefined): string {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

function parseViews(text: string): number | null {
  if (/\bno\s+views?\b/i.test(text)) return 0;
  const match = text.match(/([\d.,]+)\s*([KMB])?\s*views?\b/i);
  if (!match) return null;
  const n = Number(match[1].replace(/,/g, ""));
  if (!Number.isFinite(n) || n < 0) return null;
  const unit = (match[2] || "").toUpperCase();
  const mul = unit === "K" ? 1e3 : unit === "M" ? 1e6 : unit === "B" ? 1e9 : 1;
  return n * mul;
}

/** Hours represented by a displayed relative age. */
function parseHours(text: string): number | null {
  if (/\b(?:live now|watching now|scheduled for)\b/i.test(text)) return null;
  if (/\b(?:just now|moments? ago|today)\b/i.test(text)) return 0;
  if (/\byesterday\b/i.test(text)) return 24;

  const match = text.match(
    /\b(\d+(?:\.\d+)?|an?|one)\s+(seconds?|minutes?|hours?|days?|weeks?|months?|years?)\s+ago\b/i
  );
  if (!match) return null;
  const raw = match[1].toLowerCase();
  const n = raw === "a" || raw === "an" || raw === "one" ? 1 : Number(raw);
  if (!Number.isFinite(n)) return null;
  const unit = match[2].toLowerCase();
  if (unit.startsWith("sec")) return n / 3600;
  if (unit.startsWith("min")) return n / 60;
  if (unit.startsWith("hour")) return n;
  if (unit.startsWith("day")) return n * 24;
  if (unit.startsWith("week")) return n * 24 * 7;
  if (unit.startsWith("month")) return n * 24 * 30;
  return n * 24 * 365;
}

function videoIdFromUrl(value: string): string | null {
  try {
    const url = new URL(value, location.href);
    if (!/(^|\.)youtube\.com$/i.test(url.hostname)) return null;
    let id: string | null = null;
    if (url.pathname === "/watch") id = url.searchParams.get("v");
    else {
      const match = url.pathname.match(/^\/(?:shorts|live|embed)\/([\w-]{6,})/);
      id = match?.[1] ?? null;
    }
    return id && /^[\w-]{11}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

function isAd(card: HTMLElement): boolean {
  if (card.matches(AD_SELECTOR) || card.closest(AD_SELECTOR)) return true;
  if (card.querySelector(AD_SELECTOR)) return true;
  const labels = clean(
    card.querySelector("#badges, .ytd-badge-supported-renderer, [class*='promoted']")?.textContent
  );
  return /sponsored|promoted/i.test(labels) || /sponsored|promoted/i.test(clean(card.innerText).slice(0, 160));
}

function videoLinks(card: HTMLElement): Array<{ anchor: HTMLAnchorElement; id: string }> {
  const anchors = Array.from(card.querySelectorAll<HTMLAnchorElement>("a[href]"));
  if (card instanceof HTMLAnchorElement) anchors.unshift(card);
  return anchors.flatMap((anchor) => {
    const id = videoIdFromUrl(anchor.getAttribute("href") ?? anchor.href);
    return id ? [{ anchor, id }] : [];
  });
}

function readTitle(card: HTMLElement, links: Array<{ anchor: HTMLAnchorElement; id: string }>): string {
  const node = card.querySelector<HTMLElement>(
    [
      "#video-title",
      ".yt-lockup-metadata-view-model__title",
      "[class*='shortsLockupViewModelTitle']",
      "[class*='reelItemHeaderTitle']",
      "[class*='lockupViewModelTitle']",
      "h3",
    ].join(", ")
  );
  const titleLink = links.find(({ anchor }) => anchor.id === "video-title")?.anchor;
  const fallback = card.querySelector<HTMLAnchorElement>("a[title]");
  return clean(
    node?.getAttribute("title") ||
      node?.textContent ||
      titleLink?.getAttribute("title") ||
      titleLink?.textContent ||
      fallback?.getAttribute("title") ||
      fallback?.textContent
  );
}

function readChannel(card: HTMLElement): string {
  const node = card.querySelector<HTMLElement>(
    [
      "#channel-name a",
      "#channel-name",
      "ytd-channel-name a",
      ".ytd-channel-name a",
      ".yt-lockup-metadata-view-model__byline",
      "[class*='shortsLockupViewModelChannel']",
      "[class*='reelItemHeaderChannel']",
      "a[href^='/@']",
      "a[href^='/channel/']",
      "a[href^='/c/']",
      "a[href^='/user/']",
    ].join(", ")
  );
  const text = clean(node?.getAttribute("title") || node?.textContent);
  if (text) return text;

  const href = node?.getAttribute("href");
  if (href) {
    try {
      const path = new URL(href, location.href).pathname;
      return decodeURIComponent(path.split("/").filter(Boolean)[0] || "");
    } catch {
      return "";
    }
  }
  return "";
}

function readThumbnail(card: HTMLElement): string {
  const image =
    card.querySelector<HTMLImageElement>("ytd-thumbnail img, yt-image img, yt-thumbnail-view-model img") ??
    card.querySelector<HTMLImageElement>("img");
  if (!image) return "";
  const source =
    image.getAttribute("src") || image.getAttribute("data-src") || image.currentSrc || image.src;
  if (!source || source === location.href) return "";
  try {
    return new URL(source, location.href).href;
  } catch {
    return "";
  }
}

function readDuration(card: HTMLElement): number {
  const nodes = card.querySelectorAll<HTMLElement>(
    [
      ".ytd-thumbnail-overlay-time-status",
      "#time-status",
      "ytd-thumbnail-overlay-time-status-renderer",
      ".yt-lockup-metadata-view-model__metadata-time",
      "[class*='duration']",
    ].join(", ")
  );
  for (const node of nodes) {
    const label = clean(node.getAttribute("aria-label") || node.textContent);
    const clock = label.match(/\d+:\d{2}(?::\d{2})?/)?.[0] ?? label;
    const seconds = parseDurationToSeconds(clock);
    if (seconds > 0) return seconds;
  }
  return 0;
}

function metadataText(card: HTMLElement): string {
  const metadata = card.querySelector<HTMLElement>(
    "#metadata-line, ytd-video-meta-block, .yt-lockup-metadata-view-model__metadata, [class*='metadata']"
  );
  return clean(metadata?.textContent || card.innerText);
}

function clearCard(card: HTMLElement): void {
  for (const key of DATA_KEYS) delete card.dataset[key];
  card.querySelector(".piq-vph-badge")?.remove();
}

function ensureStyle(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = `
    .piq-vph-badge {
      position: absolute; left: 8px; bottom: 8px; z-index: 4;
      display: inline-flex; align-items: center; gap: 5px;
      padding: 3px 7px; border-radius: 999px;
      background: rgba(10, 12, 14, 0.88); color: #dcff6b;
      border: 1px solid rgba(201,255,74,.45);
      font: 650 11px/1.2 Inter, "Segoe UI", sans-serif;
      letter-spacing: -0.01em; pointer-events: none;
      text-shadow: 0 0 8px rgba(201,255,74,.35);
    }
    .piq-vph-badge i {
      font-style: normal; font-size: 9px; font-weight: 800; letter-spacing: -.04em;
    }
  `;
  document.documentElement.appendChild(style);
}

function syncBadge(card: HTMLElement, vph: number): void {
  const thumb = card.querySelector<HTMLElement>(
    "ytd-thumbnail, a#thumbnail, #thumbnail, yt-thumbnail-view-model, [class*='thumbnail']"
  );
  if (!thumb) return;
  const host = thumb.parentElement ?? thumb;
  if (getComputedStyle(host).position === "static") host.style.position = "relative";

  let badge = card.querySelector<HTMLElement>(".piq-vph-badge");
  if (!badge) {
    badge = document.createElement("div");
    badge.className = "piq-vph-badge";
    const mark = document.createElement("i");
    mark.textContent = "IQ";
    badge.appendChild(mark);
    host.appendChild(badge);
  }
  const label = `IQ ${compact(vph)}/hr`;
  const mark = badge.querySelector("i");
  if (badge.textContent !== label) {
    if (mark) badge.replaceChildren(mark, document.createTextNode(` ${compact(vph)}/hr`));
    else badge.textContent = label;
  }
  const title = "PerfectIQ · average views per hour since upload, estimated from this card";
  if (badge.title !== title) badge.title = title;
}

export function syncFeedBadges(): void {
  if (!/(^|\.)youtube\.com$/i.test(location.hostname)) return;
  if (location.pathname.startsWith("/watch")) return;
  ensureStyle();

  const cards = document.querySelectorAll<HTMLElement>(VIDEO_CARD_SELECTOR);
  cards.forEach((card) => {
    if (isAd(card)) {
      clearCard(card);
      return;
    }

    const links = videoLinks(card);
    const primary = links.find(({ anchor }) => anchor.id === "thumbnail") ?? links[0];
    if (!primary) {
      clearCard(card);
      return;
    }

    const metadata = metadataText(card);
    const views = parseViews(metadata);
    const displayedHours = parseHours(metadata);
    const title = readTitle(card, links);
    if (views == null || displayedHours == null || !title) {
      clearCard(card);
      return;
    }

    // A one-minute floor keeps VPH finite for "just now" cards.
    const hours = Math.max(1 / 60, displayedHours);
    const vph = views / hours;
    const published = new Date(Date.now() - displayedHours * 3_600_000).toISOString();
    const duration = readDuration(card);
    const shortCard =
      card.matches("ytd-reel-item-renderer, ytm-shorts-lockup-view-model") ||
      new URL(primary.anchor.href, location.href).pathname.startsWith("/shorts/") ||
      (duration > 0 && duration <= 180);

    card.dataset.piqId = primary.id;
    card.dataset.piqTitle = title;
    card.dataset.piqChannel = readChannel(card);
    card.dataset.piqViews = String(views);
    card.dataset.piqVph = String(vph);
    card.dataset.piqPublished = published;
    card.dataset.piqDuration = String(duration);
    card.dataset.piqIsShort = String(shortCard);
    card.dataset.piqThumbnail = readThumbnail(card);
    card.dataset.piqUrl = new URL(primary.anchor.href, location.href).href;

    syncBadge(card, vph);
  });
}
