export const BROWSER_IDS = ["brave", "chrome", "helium", "arc", "edge", "firefox"] as const;
export type BrowserId = (typeof BROWSER_IDS)[number];
export type BrowserFamily = "chromium" | "firefox";

export interface ReleaseFile {
  browser: BrowserFamily;
  url: string;
  size: number;
  sha256: string;
}

export interface ReleaseManifest {
  version: string;
  files: ReleaseFile[];
}

export interface BrowserInfo {
  id: BrowserId;
  name: string;
  family: BrowserFamily;
  short: string;
}

export const BROWSERS: Record<BrowserId, BrowserInfo> = {
  brave: { id: "brave", name: "Brave", family: "chromium", short: "Private Chromium browsing" },
  chrome: { id: "chrome", name: "Chrome", family: "chromium", short: "Chromium extensions" },
  helium: { id: "helium", name: "Helium", family: "chromium", short: "Chromium-based browsing" },
  arc: { id: "arc", name: "Arc", family: "chromium", short: "Chromium extensions" },
  edge: { id: "edge", name: "Edge", family: "chromium", short: "Chromium extensions" },
  firefox: { id: "firefox", name: "Firefox", family: "firefox", short: "Temporary add-on loading" },
};

const ARTIFACTS: Record<BrowserFamily, { path: string; filename: string; label: string }> = {
  chromium: {
    path: "downloads/perfectiq-chromium.zip",
    filename: "perfectiq-chromium.zip",
    label: "Chromium ZIP · extract, then load unpacked",
  },
  firefox: {
    path: "downloads/perfectiq-firefox.zip",
    filename: "perfectiq-firefox.zip",
    label: "Firefox temporary-install ZIP · unsigned",
  },
};

export function isBrowserId(value: string): value is BrowserId {
  return (BROWSER_IDS as readonly string[]).includes(value);
}

export function browserFamily(browser: BrowserId): BrowserFamily {
  return BROWSERS[browser].family;
}

export function artifactFor(browser: BrowserId, release: ReleaseManifest, baseUrl = "./"): ReleaseFile & {
  href: string;
  filename: string;
  label: string;
} {
  const family = browserFamily(browser);
  const artifact = ARTIFACTS[family];
  const file = release.files.find((entry) => entry.browser === family);
  if (!file) throw new Error(`The ${family} download is missing from this release.`);
  const base = baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
  return { ...file, href: `${base}${artifact.path}`, filename: artifact.filename, label: artifact.label };
}

export function validateRelease(value: unknown): ReleaseManifest {
  if (!value || typeof value !== "object") throw new Error("Release metadata is invalid.");
  const data = value as Record<string, unknown>;
  if (typeof data.version !== "string" || !/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(data.version)) {
    throw new Error("Release metadata has no valid version.");
  }
  if (!Array.isArray(data.files)) throw new Error("Release metadata has no files.");
  const files: ReleaseFile[] = [];
  for (const family of ["chromium", "firefox"] as const) {
    const matches = data.files.filter((entry) => entry && typeof entry === "object" &&
      (entry as Record<string, unknown>).browser === family);
    if (matches.length !== 1) throw new Error(`Release metadata must contain one ${family} file.`);
    const file = matches[0] as Record<string, unknown>;
    const expectedPath = ARTIFACTS[family].path;
    const url = typeof file.url === "string" ? file.url.replace(/^\/+/, "") : "";
    if (
      url !== expectedPath ||
      typeof file.size !== "number" || !Number.isSafeInteger(file.size) || file.size <= 0 ||
      typeof file.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(file.sha256)
    ) throw new Error(`Release metadata for ${family} is invalid.`);
    files.push({ browser: family, url, size: file.size, sha256: file.sha256 });
  }
  return { version: data.version, files };
}

export async function fetchRelease(baseUrl = "./", signal?: AbortSignal): Promise<ReleaseManifest> {
  const base = baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
  const response = await fetch(`${base}downloads/release.json`, { cache: "no-store", signal });
  if (!response.ok) throw new Error(`Release metadata could not be loaded (${response.status}).`);
  return validateRelease(await response.json());
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / 1024 ** index;
  return `${value.toFixed(index === 0 || value >= 10 ? 0 : 1)} ${units[index]}`;
}

export async function sha256File(file: Blob): Promise<string> {
  if (!globalThis.crypto?.subtle) throw new Error("SHA-256 checking requires HTTPS or localhost.");
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
