/**
 * In-extension diagnostics.
 *
 * YouTube changes its DOM without notice, so the only reliable way to support an
 * overlay extension is to be able to say exactly which anchor is missing. Every
 * check below is a selector the panels depend on. The report is generated on
 * demand from the popup and can be pasted into an issue.
 */

export interface DiagnosticCheck {
  id: string;
  label: string;
  ok: boolean;
  detail: string;
}

export interface DiagnosticReport {
  version: string;
  surface: string;
  url: string;
  checks: DiagnosticCheck[];
  errors: string[];
  at: string;
}

const MAX_ERRORS = 8;
const errors: string[] = [];

/** Remember the last few failures so a report explains what actually broke. */
export function recordDiagnosticError(context: string, error: unknown): void {
  const message = error instanceof Error ? error.message : String(error ?? "");
  if (!message) return;
  const entry = `${new Date().toISOString().slice(11, 19)} ${context}: ${message}`;
  if (errors[errors.length - 1] === entry) return;
  errors.push(entry);
  if (errors.length > MAX_ERRORS) errors.shift();
}

function count(selector: string): number {
  try {
    return document.querySelectorAll(selector).length;
  } catch {
    return 0;
  }
}

function check(id: string, label: string, selector: string, detail: string): DiagnosticCheck {
  const found = count(selector);
  return { id, label, ok: found > 0, detail: found > 0 ? `${found} match${found === 1 ? "" : "es"}` : detail };
}

function surface(): string {
  if (/studio\.youtube\.com$/i.test(location.hostname)) return "studio";
  const path = location.pathname;
  if (path.startsWith("/shorts/")) return "shorts";
  if (path === "/watch") return "watch";
  if (/^\/(channel\/|@|c\/|user\/)/.test(path)) return "channel";
  if (path === "/results" || path === "/") return "feed";
  return "youtube";
}

function checksFor(kind: string): DiagnosticCheck[] {
  const common = [
    check("host", "PerfectIQ overlay host", '[id^="perfectiq-"]', "No PerfectIQ host element was mounted on this page."),
    check("tabs-host", "Tab strip host", ".piqtabs", "Studio tab strip was not injected (expected on studio.youtube.com only)."),
  ];

  if (kind === "watch") {
    return [
      check("flexy", "Watch layout", "ytd-watch-flexy", "YouTube's watch layout root was not found."),
      check("secondary", "Right column", "#secondary #secondary-inner, #secondary", "The right column is missing, so the panel cannot dock."),
      check("player", "Player", "#movie_player, ytd-player video", "The player element was not found."),
      check("metadata", "Video metadata", "ytd-watch-metadata, #above-the-fold", "Video metadata block was not found."),
      ...common,
    ];
  }

  if (kind === "shorts") {
    return [
      check("reel", "Shorts container", "ytd-reel-video-renderer, #shorts-container", "No Shorts renderer was found on this page."),
      check("player", "Short player", "#shorts-player, .html5-video-player", "The Shorts player was not found."),
      ...common,
    ];
  }

  if (kind === "channel") {
    return [
      check("header", "Channel header", "#channel-header, ytd-c4-tabbed-header-renderer", "Channel header was not found."),
      check("browse", "Channel content", "ytd-browse", "The channel browse container was not found."),
      ...common,
    ];
  }

  if (kind === "studio") {
    return [
      check("nav", "Studio navigation", "ytcp-navigation-drawer #navigation, #navigation", "Studio's navigation drawer was not found."),
      check("content", "Content table", "ytcp-video-section-content", "The Studio content table was not found."),
      check("rows", "Video rows", "ytcp-video-row", "No video rows are rendered yet."),
      check("upload", "Upload dialog", "ytcp-uploads-dialog", "Expected only while the upload dialog is open."),
      ...common,
    ];
  }

  return [
    check("masthead", "YouTube masthead", "ytd-masthead", "The masthead was not found."),
    check("grid", "Video grid", "ytd-rich-grid-renderer, ytd-video-renderer", "No feed items were found."),
    ...common,
  ];
}

export function buildDiagnosticReport(): DiagnosticReport {
  let version = "";
  try {
    version = chrome.runtime.getManifest().version ?? "";
  } catch {
    version = "unknown";
  }
  const kind = surface();
  const checks = checksFor(kind);
  return {
    version,
    surface: kind,
    url: location.href.replace(/([?&]v=|\/shorts\/)[^&/]+/, "$1…"),
    checks,
    errors: [...errors],
    at: new Date().toISOString(),
  };
}

export function formatDiagnosticReport(report: DiagnosticReport): string {
  const passed = report.checks.filter((entry) => entry.ok).length;
  return [
    `PerfectIQ ${report.version} · ${report.surface} · ${passed}/${report.checks.length} checks passed`,
    report.url,
    "",
    ...report.checks.map((entry) => `${entry.ok ? "PASS" : "FAIL"}  ${entry.label} — ${entry.detail}`),
    ...(report.errors.length ? ["", "Recent errors:", ...report.errors] : []),
  ].join("\n");
}
