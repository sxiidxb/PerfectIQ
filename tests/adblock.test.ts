import assert from "node:assert/strict";
import test from "node:test";
import { installYouTubeAdBlock } from "../extension/src/adblock.ts";
import {
  YOUTUBE_AD_HOST_RULES,
  YOUTUBE_AD_PATH_RULES,
} from "../extension/src/adBlockRules.ts";

type AdRule = (typeof YOUTUBE_AD_HOST_RULES)[number];
type ResourceType = AdRule["condition"]["resourceTypes"][number];

const ALL_RULES: AdRule[] = [...YOUTUBE_AD_HOST_RULES, ...YOUTUBE_AD_PATH_RULES];

function domainMatches(hostname: string, domain: string): boolean {
  return hostname === domain || hostname.endsWith(`.${domain}`);
}

function matchesUrlFilter(url: URL, filter: string): boolean {
  if (!filter.startsWith("||")) return false;
  const body = filter.slice(2);
  const slash = body.indexOf("/");
  const domain = slash === -1 ? body : body.slice(0, slash);
  if (!domainMatches(url.hostname, domain)) return false;
  if (slash === -1) return true;
  const pathFilter = body.slice(slash);
  const target = `${url.pathname}${url.search}`;
  if (pathFilter.endsWith("^")) {
    const prefix = pathFilter.slice(0, -1);
    const boundary = target[prefix.length];
    return target.startsWith(prefix) && (boundary === undefined || "/?#".includes(boundary));
  }
  return target.startsWith(pathFilter);
}

function ruleBlocksUrl(rule: AdRule, value: string, resourceType: ResourceType): boolean {
  const condition = rule.condition;
  if (!condition.resourceTypes.includes(resourceType)) return false;
  if (condition.requestDomains) {
    const hostname = new URL(value).hostname;
    if (!condition.requestDomains.some((domain) => domainMatches(hostname, domain))) return false;
  }
  if (condition.urlFilter && !matchesUrlFilter(new URL(value), condition.urlFilter)) return false;
  if (condition.regexFilter && !new RegExp(condition.regexFilter, "i").test(value)) return false;
  return Boolean(condition.requestDomains || condition.urlFilter || condition.regexFilter);
}

function blocks(value: string, resourceType: ResourceType = "xmlhttprequest"): boolean {
  return ALL_RULES.some((rule) => ruleBlocksUrl(rule, value, resourceType));
}

test("dynamic rules use reserved IDs, priority one, and block actions", () => {
  const ids = ALL_RULES.map((rule) => rule.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const rule of YOUTUBE_AD_HOST_RULES) {
    assert.ok(Number.isInteger(rule.id) && rule.id >= 100 && rule.id < 200);
  }
  for (const rule of YOUTUBE_AD_PATH_RULES) {
    assert.ok(Number.isInteger(rule.id) && rule.id >= 200 && rule.id < 300);
  }
  for (const rule of ALL_RULES) {
    assert.equal(rule.priority, 1);
    assert.deepEqual(rule.action, { type: "block" });
  }
});

test("host rules cover known ad delivery domains without blanket YouTube blocks", () => {
  const domains = new Set(YOUTUBE_AD_HOST_RULES.flatMap((rule) => rule.condition.requestDomains ?? []));
  for (const domain of [
    "doubleclick.net",
    "googlesyndication.com",
    "googleadservices.com",
    "googleads.g.doubleclick.net",
    "static.doubleclick.net",
    "adservice.google",
    "pagead2.googlesyndication.com",
  ]) {
    assert.equal(domains.has(domain), true);
  }
  assert.equal([...domains].some((domain) => /(?:^|\.)youtube\.com$|(?:^|\.)googlevideo\.com$/.test(domain)), false);

  const requiredTypes: ResourceType[] = ["script", "image", "xmlhttprequest", "media", "sub_frame"];
  for (const rule of YOUTUBE_AD_HOST_RULES) {
    for (const type of requiredTypes) assert.equal(rule.condition.resourceTypes.includes(type), true);
  }

  assert.equal(blocks("https://static.doubleclick.net/ad.js", "script"), true);
  assert.equal(blocks("https://pagead2.googlesyndication.com/pagead/js/ads.js", "script"), true);
  assert.equal(blocks("https://www.youtube.com/watch?v=abc123"), false);
  assert.equal(blocks("https://www.youtube.com/youtubei/v1/player?prettyPrint=false"), false);
  assert.equal(blocks("https://rr1---sn-test.googlevideo.com/videoplayback?itag=18", "media"), false);
});

test("path rules target specific ad endpoints and ad-bearing get_video_info requests", () => {
  assert.equal(blocks("https://www.youtube.com/pagead/view?id=ad"), true);
  assert.equal(blocks("https://m.youtube.com/api/stats/ads?event=1"), true);
  assert.equal(blocks("https://www.youtube.com/youtubei/v1/player/ad_break"), true);
  assert.equal(blocks("https://www.youtube.com/get_video_info?video_id=abc&adunit=123"), true);
  assert.equal(blocks("https://www.youtube.com/get_video_info?ad_format=preroll&video_id=abc"), true);

  assert.equal(blocks("https://www.youtube.com/get_video_info?video_id=abc&el=embedded"), false);
  assert.equal(blocks("https://www.youtube.com/watch?v=abc"), false);
  assert.equal(blocks("https://www.youtube.com/youtubei/v1/player?key=player"), false);
  assert.equal(blocks("https://rr1---sn-test.googlevideo.com/videoplayback?itag=137", "media"), false);

  const filters = YOUTUBE_AD_PATH_RULES.flatMap((rule) => [
    rule.condition.urlFilter ?? "",
    rule.condition.regexFilter ?? "",
  ]);
  assert.equal(filters.some((filter) => filter === "||youtube.com^" || filter === "||googlevideo.com^"), false);
});

class FakeNode {
  parentNode: FakeElement | null = null;
}

class FakeElement extends FakeNode {
  readonly tagName: string;
  id = "";
  textContent = "";
  children: FakeNode[] = [];

  constructor(tagName: string) {
    super();
    this.tagName = tagName.toUpperCase();
  }

  appendChild<T extends FakeNode>(child: T): T {
    child.parentNode?.removeChild(child);
    child.parentNode = this;
    this.children.push(child);
    return child;
  }

  removeChild(child: FakeNode): void {
    const index = this.children.indexOf(child);
    if (index !== -1) this.children.splice(index, 1);
    if (child.parentNode === this) child.parentNode = null;
  }
}

class FakeDocument {
  documentElement: FakeElement | null = null;

  createElement(tagName: string): FakeElement {
    return new FakeElement(tagName);
  }
}

class FakeMutationObserver {
  static instances: FakeMutationObserver[] = [];
  private readonly callback: MutationCallback;
  target: unknown = null;
  options: MutationObserverInit | undefined;

  constructor(callback: MutationCallback) {
    this.callback = callback;
    FakeMutationObserver.instances.push(this);
  }

  observe(target: unknown, options: MutationObserverInit): void {
    this.target = target;
    this.options = options;
  }

  disconnect(): void {
    this.target = null;
  }

  trigger(): void {
    this.callback([], this as unknown as MutationObserver);
  }
}

test("cosmetic installer is idempotent, observes a missing root, and uses only narrow selectors", () => {
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
  const originalObserver = Object.getOwnPropertyDescriptor(globalThis, "MutationObserver");
  const fakeDocument = new FakeDocument();
  FakeMutationObserver.instances = [];

  Object.defineProperty(globalThis, "document", { configurable: true, value: fakeDocument });
  Object.defineProperty(globalThis, "MutationObserver", {
    configurable: true,
    value: FakeMutationObserver,
  });

  try {
    installYouTubeAdBlock();
    installYouTubeAdBlock();
    assert.equal(FakeMutationObserver.instances.length, 1);
    const observer = FakeMutationObserver.instances[0]!;
    assert.equal(observer.target, fakeDocument);
    assert.equal(observer.options?.subtree, true);

    const root = new FakeElement("html");
    fakeDocument.documentElement = root;
    observer.trigger();
    assert.equal(root.children.length, 1);
    const style = root.children[0] as FakeElement;
    assert.equal(style.tagName, "STYLE");
    assert.equal(style.id, "perfectiq-youtube-adblock-style");
    assert.equal(observer.target, root);
    assert.equal(observer.options?.subtree, undefined);

    installYouTubeAdBlock();
    assert.equal(root.children.length, 1);
    root.removeChild(style);
    observer.trigger();
    assert.equal(root.children.length, 1);
    assert.equal(root.children[0], style);

    const css = style.textContent;
    const selectors = css.slice(0, css.indexOf("{")).split(",").map((selector) => selector.trim());
    for (const selector of [
      "ytd-ad-slot-renderer",
      ".ytp-ad-module",
      ".ytp-ad-overlay-container",
      "ytd-promoted-sparkles-web-renderer",
      ".badge-style-type-ad",
    ]) {
      assert.equal(selectors.includes(selector), true);
    }
    for (const selector of [
      "video",
      "#comments",
      "ytd-comments",
      ".ytp-controls",
      "ytd-watch-next-secondary-results-renderer",
    ]) {
      assert.equal(selectors.includes(selector), false);
    }
  } finally {
    if (originalDocument) Object.defineProperty(globalThis, "document", originalDocument);
    else Reflect.deleteProperty(globalThis, "document");
    if (originalObserver) Object.defineProperty(globalThis, "MutationObserver", originalObserver);
    else Reflect.deleteProperty(globalThis, "MutationObserver");
  }
});
