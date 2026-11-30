import type {
  ApiStatus,
  Channel,
  CoachRequest,
  KeywordReport,
  SuggestRequest,
  SuggestResult,
  ThumbnailRequest,
  ThumbnailResult,
  Video,
} from "../../shared/types";
import type { RestApi } from "./api";

interface Envelope<T> {
  data?: T;
  error?: string;
}

/** Talk to the extension's background worker. */
export function send<T>(message: unknown): Promise<T> {
  return new Promise((resolve, reject) => {
    try {
      chrome.runtime.sendMessage(message, (response) => {
        const err = chrome.runtime.lastError;
        if (err) {
          reject(new Error(err.message ?? "Extension messaging failed."));
          return;
        }
        const envelope = response as Envelope<T> | undefined;
        if (!envelope) {
          reject(new Error("The PerfectIQ background service did not respond. Reload the extension."));
          return;
        }
        if (envelope.error) {
          reject(new Error(envelope.error));
          return;
        }
        resolve(envelope.data as T);
      });
    } catch (e) {
      reject(e instanceof Error ? e : new Error("Extension messaging failed."));
    }
  });
}

export const extensionApi: RestApi = {
  status: () => send<ApiStatus>({ type: "piq:api", method: "status" }),
  channel: (q) => send<Channel>({ type: "piq:api", method: "channel", q }),
  videos: (id) => send<{ videos: Video[] }>({ type: "piq:api", method: "videos", id }),
  keywords: (q) => send<KeywordReport>({ type: "piq:api", method: "keywords", q }),
  trending: (region, category) =>
    send<{ videos: Video[] }>({ type: "piq:api", method: "trending", region, category }),
  compare: (queries) =>
    send<{ channels: Channel[] }>({ type: "piq:api", method: "compare", queries }),
  thumbnail: (input: ThumbnailRequest) =>
    send<ThumbnailResult>({ type: "piq:api", method: "thumbnail", ...input }),
  coach: (input: CoachRequest) =>
    send<{ text: string; source?: "ai" | "local" }>({ type: "piq:api", method: "coach", ...input }),
  suggest: (input: SuggestRequest) =>
    send<SuggestResult>({ type: "piq:api", method: "suggest", ...input }),
};
