const AD_SELECTORS = [
  "#masthead-ad",
  "#player-ads",
  ".ytp-ad-module",
  ".ytp-ad-overlay-container",
  ".ytp-ad-overlay-slot",
  ".ytp-ad-text-overlay",
  ".ytp-ad-image-overlay",
  "ytd-ad-slot-renderer",
  "ytd-companion-slot-renderer",
  "ytd-display-ad-renderer",
  "ytd-promoted-sparkles-web-renderer",
  "ytd-promoted-sparkles-text-search-renderer",
  "ytd-promoted-video-renderer",
  "ytd-compact-promoted-video-renderer",
  "ytd-single-promoted-video-renderer",
  "ytd-banner-promoted-video-renderer",
  "ytd-rich-item-renderer:has(ytd-promoted-sparkles-web-renderer)",
  "ytd-rich-item-renderer:has(ytd-display-ad-renderer)",
  "ytd-video-renderer:has(ytd-promoted-sparkles-text-search-renderer)",
  "ytd-video-renderer:has(ytd-display-ad-renderer)",
  "ytd-compact-video-renderer:has(ytd-promoted-video-renderer)",
  ".badge-style-type-ad",
  "ytd-badge-supported-renderer.badge-style-type-ad",
  "ytd-badge-supported-renderer[aria-label=\"Ad\"]",
  ".ytp-ad-badge",
  "iframe[name=\"ad_iframe\"]",
  "iframe[id^=\"ad_iframe\"]",
];

const AD_STYLE_ID = "perfectiq-youtube-adblock-style";
const AD_STYLE_TEXT = `${AD_SELECTORS.join(",")}{display:none!important;}`;

let styleElement: HTMLStyleElement | null = null;
let observer: MutationObserver | null = null;
let observingDocument = false;
let enabled = true;
let listening = false;

function mountStyle(): void {
  if (!enabled) return;
  const root = document.documentElement;
  if (!root) return;
  if (!styleElement) {
    styleElement = document.createElement("style");
    styleElement.id = AD_STYLE_ID;
    styleElement.textContent = AD_STYLE_TEXT;
  }
  if (styleElement.parentNode !== root) root.appendChild(styleElement);
}

export function setYouTubeAdBlockEnabled(value: boolean): void {
  enabled = value;
  if (!enabled) styleElement?.remove();
  else mountStyle();
}

export function installYouTubeAdBlock(): void {
  if (typeof document === "undefined") return;
  mountStyle();
  if (!listening && typeof chrome !== "undefined" && chrome.runtime?.onMessage) {
    chrome.runtime.onMessage.addListener((message) => {
      if (message?.type === "piq:adblock-changed" && typeof message.enabled === "boolean") {
        setYouTubeAdBlockEnabled(message.enabled);
      }
    });
    listening = true;
  }
  if (typeof chrome !== "undefined" && chrome.storage?.local) {
    try {
      chrome.storage.local.get(["piq:adBlockEnabled"], (items) => {
        if (typeof items["piq:adBlockEnabled"] === "boolean") {
          setYouTubeAdBlockEnabled(items["piq:adBlockEnabled"]);
        }
      });
    } catch {
      // Storage is optional in non-extension previews.
    }
  }
  if (typeof MutationObserver === "undefined") return;

  if (!observer) {
    observer = new MutationObserver(() => {
      mountStyle();
      if (observingDocument && document.documentElement) {
        observer?.disconnect();
        observingDocument = false;
        observer?.observe(document.documentElement, { childList: true });
      }
    });
  }

  if (document.documentElement) {
    if (observingDocument) {
      observer.disconnect();
      observingDocument = false;
    }
    observer.observe(document.documentElement, { childList: true });
  } else if (!observingDocument) {
    observingDocument = true;
    observer.observe(document, { childList: true, subtree: true });
  }
}
