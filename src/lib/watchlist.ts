import type { WatchEntry } from "../../shared/watchlist";

export interface WatchlistSummary {
  channels: number;
  newUploads: number;
  lastCheckedAt: number | null;
}

export interface WatchlistState {
  entries: WatchEntry[];
  summary: WatchlistSummary;
}

export const watchlistAvailable = typeof chrome !== "undefined" && Boolean(chrome?.runtime?.id);

function send<T>(message: unknown): Promise<T> {
  return new Promise((resolve, reject) => {
    try {
      chrome.runtime.sendMessage(message, (response: any) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message ?? "The extension did not answer."));
          return;
        }
        if (response?.error) {
          reject(new Error(String(response.error)));
          return;
        }
        resolve(response?.data as T);
      });
    } catch (error) {
      reject(error instanceof Error ? error : new Error("The extension did not answer."));
    }
  });
}

function requireExtension(): void {
  if (!watchlistAvailable) {
    throw new Error("The watchlist runs inside the PerfectIQ extension. Install it to track channels locally.");
  }
}

export async function listWatchlist(): Promise<WatchlistState> {
  requireExtension();
  return send<WatchlistState>({ type: "piq:api", method: "watch:list" });
}

export async function addToWatchlist(query: string): Promise<WatchlistState & { added: boolean }> {
  requireExtension();
  return send<WatchlistState & { added: boolean }>({ type: "piq:api", method: "watch:add", q: query });
}

export async function removeFromWatchlist(id: string): Promise<WatchlistState> {
  requireExtension();
  return send<WatchlistState>({ type: "piq:api", method: "watch:remove", id });
}

export async function checkWatchlist(): Promise<WatchlistState & { checked: number }> {
  requireExtension();
  return send<WatchlistState & { checked: number }>({ type: "piq:api", method: "watch:check", force: true });
}

export async function markWatchlistSeen(): Promise<WatchlistState> {
  requireExtension();
  return send<WatchlistState>({ type: "piq:api", method: "watch:seen" });
}
