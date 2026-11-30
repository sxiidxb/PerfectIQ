export interface MediaFormat {
  itag: string;
  kind: "video" | "audio";
  mimeType: string;
  label: string;
  qualityLabel: string;
  bitrate: number;
  width: number;
  height: number;
  hasAudio: boolean;
  hasVideo: boolean;
  url: string;
  contentLength?: number;
}

export interface PlayerMedia {
  videoId: string;
  title: string;
  author: string;
  durationSeconds: number;
  formats: MediaFormat[];
}

type JsonObject = Record<string, unknown>;

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function numberValue(value: unknown): number {
  if (typeof value === "number") return Number.isFinite(value) && value >= 0 ? value : 0;
  if (typeof value !== "string" || !value.trim()) return 0;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

function contentLengthValue(value: unknown): number | undefined {
  if (typeof value !== "number" && typeof value !== "string") return undefined;
  if (typeof value === "string" && !value.trim()) return undefined;
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : undefined;
}

function textValue(value: unknown): string {
  const direct = stringValue(value);
  if (direct) return direct;
  if (!isObject(value)) return "";
  const simpleText = stringValue(value.simpleText);
  if (simpleText) return simpleText;
  if (!Array.isArray(value.runs)) return "";
  return value.runs
    .map((run) => (isObject(run) && typeof run.text === "string" ? run.text : ""))
    .join("")
    .trim();
}

function isDrmFormat(value: JsonObject): boolean {
  if (stringValue(value.drmFamilies)) return true;
  if (Array.isArray(value.drmFamilies) && value.drmFamilies.some((family) => stringValue(family))) {
    return true;
  }
  const drmParams = value.drmParams;
  if (typeof drmParams === "string") return Boolean(drmParams.trim());
  return isObject(drmParams) && Object.keys(drmParams).length > 0;
}

function parseFormat(value: unknown, progressive: boolean): MediaFormat | null {
  if (!isObject(value) || isDrmFormat(value)) return null;

  const itag = typeof value.itag === "number" && Number.isFinite(value.itag)
    ? String(value.itag)
    : stringValue(value.itag);
  const mimeType = stringValue(value.mimeType);
  const url = stringValue(value.url);
  if (!itag || !mimeType || !url || !isAllowedMediaUrl(url)) return null;

  const normalizedMime = mimeType.toLowerCase();
  const mimeHasAudio = normalizedMime.startsWith("audio/");
  const mimeHasVideo = normalizedMime.startsWith("video/");
  if (!mimeHasAudio && !mimeHasVideo) return null;
  if (progressive && !mimeHasVideo) return null;

  const kind = mimeHasVideo ? "video" : "audio";
  const qualityLabel = stringValue(value.qualityLabel);
  const audioQuality = stringValue(value.audioQuality);
  const quality = stringValue(value.quality);
  const width = Math.floor(numberValue(value.width));
  const height = Math.floor(numberValue(value.height));
  const label = kind === "video"
    ? qualityLabel || (height > 0 ? `${height}p` : "") || quality
    : audioQuality || qualityLabel || quality;
  const contentLength = contentLengthValue(value.contentLength);

  return {
    itag,
    kind,
    mimeType,
    label: label || mimeType,
    qualityLabel,
    bitrate: numberValue(value.bitrate),
    width,
    height,
    hasAudio: progressive || mimeHasAudio,
    hasVideo: progressive || mimeHasVideo,
    url,
    ...(contentLength === undefined ? {} : { contentLength }),
  };
}

export function parsePlayerResponse(value: unknown): PlayerMedia | null {
  if (!isObject(value)) return null;

  const details = isObject(value.videoDetails) ? value.videoDetails : {};
  const microformat = isObject(value.microformat) ? value.microformat : {};
  const renderer = isObject(microformat.playerMicroformatRenderer)
    ? microformat.playerMicroformatRenderer
    : {};
  const streamingData = isObject(value.streamingData) ? value.streamingData : {};
  const progressiveFormats = Array.isArray(streamingData.formats) ? streamingData.formats : [];
  const adaptiveFormats = Array.isArray(streamingData.adaptiveFormats)
    ? streamingData.adaptiveFormats
    : [];

  const byItag = new Map<string, MediaFormat>();
  for (const [entries, progressive] of [[progressiveFormats, true], [adaptiveFormats, false]] as const) {
    for (const entry of entries) {
      const format = parseFormat(entry, progressive);
      if (format && !byItag.has(format.itag)) byItag.set(format.itag, format);
    }
  }
  if (!byItag.size) return null;

  const allFormats = [...byItag.values()];
  const videos = allFormats
    .filter((format) => format.kind === "video")
    .sort((a, b) => b.height - a.height || b.bitrate - a.bitrate || a.itag.localeCompare(b.itag));
  const audios = allFormats
    .filter((format) => format.kind === "audio")
    .sort((a, b) => b.bitrate - a.bitrate || a.itag.localeCompare(b.itag));

  return {
    videoId: stringValue(details.videoId) || stringValue(renderer.videoId) || stringValue(value.videoId),
    title: textValue(details.title) || textValue(renderer.title),
    author:
      textValue(details.author) ||
      textValue(renderer.author) ||
      textValue(renderer.ownerChannelName),
    durationSeconds: Math.floor(
      numberValue(details.lengthSeconds) || numberValue(renderer.lengthSeconds)
    ),
    formats: [...videos, ...audios],
  };
}

function assignedJson(text: string, start: number): unknown | null {
  let index = start;
  while (index < text.length && /\s/.test(text[index]!)) index++;
  if (text[index] !== "{") return null;

  const objectStart = index;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (; index < text.length; index++) {
    const character = text[index]!;
    if (inString) {
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === '"') inString = false;
      continue;
    }
    if (character === '"') {
      inString = true;
      continue;
    }
    if (character === "{" || character === "[") depth++;
    else if (character === "}" || character === "]") {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(text.slice(objectStart, index + 1)) as unknown;
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

export function parseInitialPlayerResponseScript(text: string): Record<string, unknown> | null {
  if (typeof text !== "string" || !text) return null;
  const assignment =
    /\b(?:var\s+|let\s+|const\s+)?(?:window\s*\.\s*ytInitialPlayerResponse|window\s*\[\s*["']ytInitialPlayerResponse["']\s*\]|ytInitialPlayerResponse)\s*=/g;

  let match: RegExpExecArray | null;
  while ((match = assignment.exec(text)) !== null) {
    const value = assignedJson(text, assignment.lastIndex);
    if (isObject(value)) return value;
  }
  return null;
}

export function parsePlayerResponseScript(text: string): PlayerMedia | null {
  const value = parseInitialPlayerResponseScript(text);
  return value ? parsePlayerResponse(value) : null;
}

function filenamePart(value: string): string {
  const cleaned = value
    .normalize("NFKC")
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[. ]+/, "")
    .replace(/[. ]+$/, "");
  return Array.from(cleaned).slice(0, 160).join("").replace(/[. ]+$/, "");
}

export function downloadExtension(kind: "video" | "audio", mimeType: string): string {
  const mime = mimeType.toLowerCase();
  if (kind === "audio") {
    return mime.includes("webm") || mime.includes("ogg") || mime.includes("opus") ? "weba" : "m4a";
  }
  return mime.includes("webm") ? "webm" : "mp4";
}

export function safeDownloadFilename(
  title: string,
  kind: "video" | "audio",
  quality: string,
  extension = kind === "audio" ? "m4a" : "mp4"
): string {
  const safeTitle = filenamePart(title) || "youtube";
  const base = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(safeTitle)
    ? `_${safeTitle}`
    : safeTitle;
  const safeQuality = Array.from(filenamePart(quality)).slice(0, 40).join("");
  const suffix = safeQuality ? ` [${safeQuality}]` : "";
  const safeExtension = /^[a-z0-9]{2,5}$/.test(extension) ? extension : (kind === "audio" ? "m4a" : "mp4");
  const maxBaseLength = Math.max(1, 180 - safeExtension.length - 1 - suffix.length);
  const truncatedBase = Array.from(base).slice(0, maxBaseLength).join("").replace(/[. ]+$/, "");
  return `${truncatedBase || "youtube"}${suffix}.${safeExtension}`;
}

export function isAllowedMediaUrl(url: string): boolean {
  if (typeof url !== "string" || !url.trim()) return false;
  try {
    const parsed = new URL(url.trim());
    if (parsed.protocol !== "https:" || parsed.username || parsed.password) return false;
    if (parsed.port && parsed.port !== "443") return false;
    return parsed.hostname === "googlevideo.com" || parsed.hostname.endsWith(".googlevideo.com");
  } catch {
    return false;
  }
}
