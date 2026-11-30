/**
 * Update awareness.
 *
 * The site publishes the current build in /downloads/release.json. Comparing the
 * manifest version against that file lets the extension tell users a newer ZIP
 * exists without any store or server of its own. Failures are silent: being
 * offline must never block the panels.
 */

const MANIFEST_URL = "https://perfectiq.us.ci/downloads/release.json";
const CACHE_KEY = "piq:updateCheck";
const CACHE_MS = 6 * 60 * 60 * 1000;

export interface UpdateInfo {
  current: string;
  latest: string;
  updateAvailable: boolean;
  checkedAt: number;
}

interface Cached {
  at: number;
  info: UpdateInfo;
}

export function compareVersions(a: string, b: string): number {
  const left = a.split(/[.-]/).map((part) => Number.parseInt(part, 10) || 0);
  const right = b.split(/[.-]/).map((part) => Number.parseInt(part, 10) || 0);
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const diff = (left[i] ?? 0) - (right[i] ?? 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}

function currentVersion(): string {
  try {
    return chrome.runtime.getManifest().version ?? "0.0.0";
  } catch {
    return "0.0.0";
  }
}

function readCache(): Promise<Cached | null> {
  return new Promise((resolve) => {
    try {
      chrome.storage.local.get([CACHE_KEY], (items) => {
        if (chrome.runtime.lastError) {
          resolve(null);
          return;
        }
        const value = items[CACHE_KEY] as Cached | undefined;
        resolve(value && typeof value.at === "number" && value.info ? value : null);
      });
    } catch {
      resolve(null);
    }
  });
}

function writeCache(info: UpdateInfo): void {
  try {
    chrome.storage.local.set({ [CACHE_KEY]: { at: Date.now(), info } satisfies Cached });
  } catch {
    // A full or unavailable storage area only means the check repeats.
  }
}

export async function checkForUpdate(): Promise<UpdateInfo | null> {
  const current = currentVersion();
  const cached = await readCache();
  if (cached && Date.now() - cached.at < CACHE_MS) {
    return { ...cached.info, current };
  }

  try {
    const response = await fetch(MANIFEST_URL, { cache: "no-store" });
    if (!response.ok) return cached?.info ?? null;
    const data = (await response.json()) as { version?: unknown };
    const latest = typeof data.version === "string" ? data.version : "";
    if (!latest) return cached?.info ?? null;
    const info: UpdateInfo = {
      current,
      latest,
      updateAvailable: compareVersions(latest, current) > 0,
      checkedAt: Date.now(),
    };
    writeCache(info);
    return info;
  } catch {
    return cached?.info ?? null;
  }
}

export const DOWNLOAD_PAGE = "https://perfectiq.us.ci/#/download";
