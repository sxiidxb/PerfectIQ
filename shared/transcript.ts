export interface CaptionTrack {
  baseUrl: string;
  languageCode: string;
  languageName: string;
  kind?: "asr" | "forced";
  isTranslatable: boolean;
}

export interface TranscriptSegment {
  start: number;
  duration: number;
  text: string;
}

export interface TranscriptInsight {
  id: string;
  title: string;
  detail: string;
  tone: "pass" | "warn" | "info";
}

export interface TranscriptFaq {
  question: string;
  answer: string;
}

export interface TranscriptBundle {
  segments: TranscriptSegment[];
  text: string;
  srt: string;
  vtt: string;
  summary: string[];
  insights: TranscriptInsight[];
  faqs: TranscriptFaq[];
  keywords: string[];
  language: string;
  generatedLocally: true;
}

type JsonRecord = Record<string, unknown>;

const TRUSTED_CAPTION_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
]);
const MAX_SECONDS = Number.MAX_SAFE_INTEGER / 1000;
const WORD_PATTERN = /[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu;
const STOPWORDS = new Set([
  "a", "about", "after", "again", "all", "also", "am", "an", "and", "any", "are", "as", "at",
  "be", "because", "been", "before", "being", "between", "both", "but", "by", "can", "could",
  "did", "do", "does", "doing", "down", "each", "few", "for", "from", "further", "had", "has",
  "have", "having", "he", "her", "here", "hers", "him", "his", "how", "i", "if", "in", "into",
  "is", "it", "its", "itself", "just", "me", "more", "most", "my", "no", "nor", "not", "now",
  "of", "off", "on", "once", "only", "or", "other", "our", "out", "over", "own", "same", "she",
  "should", "so", "some", "such", "than", "that", "the", "their", "them", "then", "there", "these",
  "they", "this", "those", "through", "to", "too", "under", "until", "up", "very", "was", "we",
  "were", "what", "when", "where", "which", "while", "who", "whom", "why", "will", "with", "would",
  "you", "your", "yours", "yourself",
]);
const CTA_PATTERN = /\b(subscribe|like|comment|share|follow|check out|visit|download|sign up|join|support|sponsor|patreon|use code|click|tap|swipe|register|buy|order|pre-order)\b/gi;
const IMPERATIVE_VERBS = "open|create|build|make|choose|use|try|add|remove|keep|avoid|start|stop|check|test|compare|measure|record|write|read|watch|listen|ask|tell|show|give|set|turn|press|click|tap|swipe|download|install|update|restart|wait|move|put|place|hold|mix|apply|visit|join";
const HTML_ENTITIES: Readonly<Record<string, string>> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0",
  ndash: "–", mdash: "—", hellip: "…", lsquo: "‘", rsquo: "’",
  ldquo: "“", rdquo: "”", bull: "•", middot: "·", copy: "©", reg: "®",
  trade: "™", laquo: "«", raquo: "»", euro: "€", pound: "£", yen: "¥",
  cent: "¢", sect: "§", para: "¶", deg: "°", plusmn: "±", times: "×",
  divide: "÷", micro: "µ", acute: "´", ensp: "\u2002", emsp: "\u2003",
  thinsp: "\u2009", zwnj: "\u200c", zwj: "\u200d", lrm: "\u200e", rlm: "\u200f",
  shy: "\u00ad",
};

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readNonNegative(value: unknown): number | null {
  if (typeof value !== "number" && typeof value !== "string") return null;
  if (typeof value === "string" && !value.trim()) return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 && number <= MAX_SECONDS ? number : null;
}

function parseTimestamp(value: unknown): number | null {
  const numeric = readNonNegative(value);
  if (numeric !== null) return numeric;
  if (typeof value !== "string") return null;
  const raw = value.trim().replace(",", ".");
  const parts = raw.split(":");
  if (parts.length < 2 || parts.length > 3) return null;
  if (!parts.every((part) => /^\d+(?:\.\d+)?$/.test(part))) return null;
  const seconds = Number(parts.at(-1));
  const minutes = Number(parts.at(-2));
  const hours = parts.length === 3 ? Number(parts[0]) : 0;
  if (seconds >= 60 || minutes >= 60) return null;
  const total = hours * 3600 + minutes * 60 + seconds;
  return Number.isFinite(total) && total >= 0 && total <= MAX_SECONDS ? total : null;
}

function isValidXmlCodePoint(codePoint: number): boolean {
  return codePoint === 0x09 || codePoint === 0x0a || codePoint === 0x0d ||
    (codePoint >= 0x20 && codePoint <= 0xd7ff) ||
    (codePoint >= 0xe000 && codePoint <= 0xfffd) ||
    (codePoint >= 0x10000 && codePoint <= 0x10ffff);
}

function decodeEntities(value: string): string {
  return value.replace(/&(#(?:x[0-9a-f]+|\d+)|[a-z][a-z\d]+);/gi, (entity: string, body: string) => {
    if (body.startsWith("#")) {
      const hexadecimal = body[1]?.toLowerCase() === "x";
      const codePoint = Number.parseInt(body.slice(hexadecimal ? 2 : 1), hexadecimal ? 16 : 10);
      return isValidXmlCodePoint(codePoint) ? String.fromCodePoint(codePoint) : "\ufffd";
    }
    return HTML_ENTITIES[body.toLowerCase()] ?? entity;
  });
}

function stripCaptionMarkup(value: string): string {
  return value
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<\/?[a-z][^>]*>/gi, " ")
    .replace(/<\?[\s\S]*?\?>/g, " ");
}

function normalizeCaptionText(value: unknown): string {
  if (typeof value !== "string") return "";
  return decodeEntities(stripCaptionMarkup(value))
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "")
    .replace(/\s+/gu, " ")
    .trim()
    .normalize("NFC");
}

function xmlInnerText(value: string): string {
  const pattern = /<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<\/?[a-z][^>]*>|<\?[\s\S]*?\?>/gi;
  let output = "";
  let cursor = 0;
  for (const match of value.matchAll(pattern)) {
    const index = match.index ?? 0;
    output += decodeEntities(value.slice(cursor, index));
    output += match[1] ?? " ";
    cursor = index + match[0].length;
  }
  return output + decodeEntities(value.slice(cursor));
}

function trustedCaptionUrl(value: unknown): URL | null {
  if (typeof value !== "string" || !value.trim() || /[\u0000-\u0020\u007f]/.test(value)) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    if (url.port && url.port !== "443") return null;
    if (!TRUSTED_CAPTION_HOSTS.has(url.hostname.toLowerCase())) return null;
    if (!/^\/api\/timedtext\/?$/.test(url.pathname)) return null;
    return url;
  } catch {
    return null;
  }
}

function captionLanguageName(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (!isRecord(value)) return "";
  if (typeof value.simpleText === "string") return value.simpleText.trim();
  if (!Array.isArray(value.runs)) return "";
  return value.runs
    .map((run) => (isRecord(run) && typeof run.text === "string" ? run.text : ""))
    .join("")
    .trim();
}

export function extractCaptionTracks(playerResponse: unknown): CaptionTrack[] {
  if (!isRecord(playerResponse)) return [];
  const captions = isRecord(playerResponse.captions) ? playerResponse.captions : null;
  const renderer = isRecord(playerResponse.captionTracks)
    ? playerResponse.captionTracks.playerCaptionsTracklistRenderer
    : captions?.playerCaptionsTracklistRenderer;
  if (!isRecord(renderer) || !Array.isArray(renderer.captionTracks)) return [];

  const tracks: CaptionTrack[] = [];
  for (const candidate of renderer.captionTracks) {
    if (!isRecord(candidate)) continue;
    const baseUrl = typeof candidate.baseUrl === "string" ? candidate.baseUrl.trim() : "";
    const languageCode = typeof candidate.languageCode === "string" ? candidate.languageCode.trim() : "";
    const languageName = captionLanguageName(candidate.name);
    if (!trustedCaptionUrl(baseUrl) || !languageCode || !languageName) continue;
    if (!/^[a-z\d]+(?:-[a-z\d]+)*$/i.test(languageCode)) continue;
    const kind = candidate.kind === "asr" || candidate.kind === "forced" ? candidate.kind : undefined;
    tracks.push({
      baseUrl,
      languageCode,
      languageName,
      ...(kind ? { kind } : {}),
      isTranslatable: candidate.isTranslatable === true,
    });
  }
  return tracks;
}

export function captionJsonUrl(track: CaptionTrack): string {
  const url = trustedCaptionUrl(track?.baseUrl);
  if (!url) return "";
  url.searchParams.set("fmt", "json3");
  return url.toString();
}

function sortSegments(segments: TranscriptSegment[]): TranscriptSegment[] {
  return segments.sort((left, right) => left.start - right.start);
}

function fillMissingDurations(segments: TranscriptSegment[]): TranscriptSegment[] {
  return segments.map((segment, index) => {
    if (segment.duration > 0) return segment;
    const next = segments[index + 1];
    const duration = next && next.start > segment.start ? next.start - segment.start : 0;
    return { ...segment, duration: Math.min(duration, MAX_SECONDS - segment.start) };
  });
}

function comparisonWords(value: string): string[] {
  return value.split(/\s+/u).map((word) => word.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""));
}

function overlapWordCount(left: string, right: string): number {
  const leftWords = comparisonWords(left);
  const rightWords = comparisonWords(right);
  const limit = Math.min(leftWords.length, rightWords.length);
  for (let size = limit; size > 0; size--) {
    let matches = true;
    for (let offset = 0; offset < size; offset++) {
      if (leftWords[leftWords.length - size + offset] !== rightWords[offset]) {
        matches = false;
        break;
      }
    }
    if (matches) return size;
  }
  return 0;
}

function joinOverlappingText(left: string, right: string, overlap: number): string {
  const rightWords = right.split(/\s+/u);
  if (overlap >= rightWords.length) return left;
  if (overlap >= comparisonWords(left).length) return right;
  return `${left} ${rightWords.slice(overlap).join(" ")}`.replace(/\s+/gu, " ").trim();
}

function looksLikeContinuation(previous: TranscriptSegment, next: TranscriptSegment): boolean {
  if (/[.!?…]["'”’)]*$/u.test(previous.text)) return false;
  const firstLetter = next.text.match(/\p{L}/u)?.[0] ?? "";
  const startsLower = firstLetter.length > 0 && firstLetter === firstLetter.toLowerCase();
  return startsLower || /^(and|but|or|so|because|that|which|to|of|in|on|for|with)\b/i.test(next.text);
}

function mergeCaptionSegments(segments: TranscriptSegment[]): TranscriptSegment[] {
  const merged: TranscriptSegment[] = [];
  for (const next of segments) {
    const previous = merged.at(-1);
    if (!previous) {
      merged.push({ ...next });
      continue;
    }
    const previousEnd = previous.start + previous.duration;
    const nextEnd = next.start + next.duration;
    const gap = next.start - previousEnd;
    const startDistance = next.start - previous.start;
    const sameText = previous.text.toLowerCase() === next.text.toLowerCase();
    const overlap = overlapWordCount(previous.text, next.text);

    if (sameText && gap <= 0.75 && startDistance <= 15) continue;
    if (startDistance > 15 || gap > 0.75) {
      merged.push({ ...next });
      continue;
    }

    const shouldMerge = overlap >= 2 || (overlap >= 1 && looksLikeContinuation(previous, next)) ||
      (gap <= 0.3 && looksLikeContinuation(previous, next));
    if (!shouldMerge) {
      merged.push({ ...next });
      continue;
    }
    const text = overlap > 0 ? joinOverlappingText(previous.text, next.text, overlap) : `${previous.text} ${next.text}`;
    if (text.length > 320) {
      merged.push({ ...next });
      continue;
    }
    previous.text = text;
    previous.duration = Math.max(0, Math.max(previousEnd, nextEnd) - previous.start);
  }
  return merged;
}

export function parseTranscriptJson3(value: unknown): TranscriptSegment[] {
  if (!isRecord(value) || !Array.isArray(value.events)) return [];
  const segments: TranscriptSegment[] = [];
  for (const event of value.events) {
    if (!isRecord(event) || !Array.isArray(event.segs)) continue;
    const startMs = readNonNegative(event.tStartMs);
    if (startMs === null) continue;
    const durationMs = readNonNegative(event.dDurationMs) ?? 0;
    const rawText = event.segs
      .map((segment) => (isRecord(segment) && typeof segment.utf8 === "string" ? segment.utf8 : ""))
      .join("");
    const text = normalizeCaptionText(rawText);
    if (!text) continue;
    const start = startMs / 1000;
    const duration = Math.min(durationMs / 1000, MAX_SECONDS - start);
    segments.push({ start, duration, text });
  }
  const sorted = fillMissingDurations(sortSegments(segments));
  return mergeCaptionSegments(sorted);
}

function readXmlAttributes(value: string): JsonRecord {
  const attributes: JsonRecord = {};
  const pattern = /([a-z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi;
  for (const match of value.matchAll(pattern)) {
    const name = match[1]?.toLowerCase();
    if (!name || name in attributes) continue;
    attributes[name] = decodeEntities(match[2] ?? match[3] ?? match[4] ?? "");
  }
  return attributes;
}

export function parseTranscriptXml(value: string): TranscriptSegment[] {
  if (typeof value !== "string" || !value.trim()) return [];
  if (/<!doctype|<!entity/i.test(value)) return [];
  const withoutComments = value.replace(/<!--[\s\S]*?-->/g, " ");
  const pattern = /<text\b([^>]*)>([\s\S]*?)<\/text\s*>/gi;
  const segments: TranscriptSegment[] = [];
  for (const match of withoutComments.matchAll(pattern)) {
    const attributes = readXmlAttributes(match[1] ?? "");
    const start = parseTimestamp(attributes.start);
    if (start === null) continue;
    const duration = parseTimestamp(attributes.dur) ?? 0;
    const text = normalizeCaptionText(xmlInnerText(match[2] ?? ""));
    if (!text) continue;
    segments.push({ start, duration: Math.min(duration, MAX_SECONDS - start), text });
  }
  const sorted = fillMissingDurations(sortSegments(segments));
  return mergeCaptionSegments(sorted);
}

function formatTimestamp(seconds: number, separator: "," | "."): string {
  const totalMilliseconds = Math.max(0, Math.round(seconds * 1000));
  const hours = Math.floor(totalMilliseconds / 3_600_000);
  const minutes = Math.floor((totalMilliseconds % 3_600_000) / 60_000);
  const wholeSeconds = Math.floor((totalMilliseconds % 60_000) / 1000);
  const milliseconds = totalMilliseconds % 1000;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(wholeSeconds).padStart(2, "0")}${separator}${String(milliseconds).padStart(3, "0")}`;
}

function buildSrt(segments: TranscriptSegment[]): string {
  if (!segments.length) return "";
  return segments.map((segment, index) => {
    const start = formatTimestamp(segment.start, ",");
    const end = formatTimestamp(Math.max(segment.start + 0.001, segment.start + segment.duration), ",");
    return `${index + 1}\n${start} --> ${end}\n${segment.text}`;
  }).join("\n\n") + "\n";
}

function escapeVttText(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function buildVtt(segments: TranscriptSegment[]): string {
  if (!segments.length) return "WEBVTT\n";
  const cues = segments.map((segment) => {
    const start = formatTimestamp(segment.start, ".");
    const end = formatTimestamp(Math.max(segment.start + 0.001, segment.start + segment.duration), ".");
    return `${start} --> ${end}\n${escapeVttText(segment.text)}`;
  });
  return `WEBVTT\n\n${cues.join("\n\n")}\n`;
}

function tokenize(value: string): string[] {
  return (value.match(WORD_PATTERN) ?? []).map((word) => word.toLowerCase().normalize("NFC"));
}

function contentWords(value: string): string[] {
  return tokenize(value).filter((word) => word.length > 2 && !STOPWORDS.has(word) && !/^\d+$/.test(word));
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function topKeywords(sentences: string[]): string[] {
  const counts = new Map<string, { count: number; first: number }>();
  let position = 0;
  for (const sentence of sentences) {
    for (const word of contentWords(sentence)) {
      const entry = counts.get(word);
      if (entry) entry.count++;
      else counts.set(word, { count: 1, first: position });
      position++;
    }
  }
  return [...counts.entries()]
    .sort((left, right) => right[1].count - left[1].count || left[1].first - right[1].first || compareText(left[0], right[0]))
    .slice(0, 8)
    .map(([word]) => word);
}

function splitSentences(value: string): string[] {
  if (!value) return [];
  const sentences = value.split(/(?<=[.!?…])\s+/u).map((sentence) => sentence.trim()).filter(Boolean);
  return [...new Set(sentences)];
}

function extractiveSummary(sentences: string[], keywords: string[]): string[] {
  if (!sentences.length) return [];
  const keywordSet = new Set(keywords);
  const scored = sentences.map((sentence, index) => {
    const words = tokenize(sentence);
    const meaningful = contentWords(sentence);
    const hits = meaningful.filter((word) => keywordSet.has(word)).length;
    const density = hits / Math.max(1, meaningful.length);
    const positionScore = 1 / (1 + index * 0.12) + (index === 0 ? 0.4 : 0);
    const lengthPenalty = words.length < 5 ? (5 - words.length) * 0.08 : words.length > 45 ? 0.12 : 0;
    return { index, score: positionScore + density * 4 - lengthPenalty };
  });
  const count = Math.min(5, Math.max(1, Math.ceil(sentences.length / 3)));
  return scored
    .sort((left, right) => right.score - left.score || left.index - right.index)
    .slice(0, count)
    .sort((left, right) => left.index - right.index)
    .map(({ index }) => sentences[index]!);
}

function lowerFirst(value: string): string {
  return value ? value[0]!.toLowerCase() + value.slice(1) : value;
}

function cleanFaqSubject(value: string): string {
  return value.trim().replace(/^[,;:\s]+|[,;:\s]+$/g, "");
}

function genericFaqSubject(value: string): boolean {
  return /^(?:it|this|that|there|here|today|tomorrow|yesterday|i|we|you|they|he|she|what|why|how|when|where)$/i.test(value);
}

function questionFromDefinition(sentence: string): string | null {
  const explicit = sentence.match(/^(.{2,100}?)\s+(?:means|refers\s+to)\s+(.{3,})$/i);
  if (explicit) {
    const subject = cleanFaqSubject(explicit[1]!);
    if (!genericFaqSubject(subject)) return `What is ${subject}?`;
  }
  const copula = sentence.match(/^(?:(a|an|the)\s+)?([\p{L}\p{N}][\p{L}\p{M}\p{N}'’()/-]*(?:\s+[\p{L}\p{N}][\p{L}\p{M}\p{N}'’()/-]*){0,7})\s+(is|are)\s+(?=(?:a|an|the)\b)(.{4,})$/iu);
  if (!copula) return null;
  const article = copula[1] ? `${lowerFirst(copula[1])} ` : "";
  const subject = cleanFaqSubject(`${article}${copula[2]}`);
  if (genericFaqSubject(subject)) return null;
  return `What ${copula[3]!.toLowerCase()} ${subject}?`;
}

function questionFromReason(sentence: string): string | null {
  const match = sentence.match(/^(.{3,130}?)\s+because\s+(.{3,})$/i);
  if (!match) return null;
  const clause = cleanFaqSubject(match[1]!);
  const copula = clause.match(/^(.{2,90}?)\s+(is|are|was|were)\s+(.{2,})$/i);
  if (copula) return `Why ${copula[2]!.toLowerCase()} ${cleanFaqSubject(copula[1]!)} ${cleanFaqSubject(copula[3]!)}?`;
  const actor = clause.match(/^(we|you|they|i)\s+(.{2,})$/i);
  if (actor) return `Why do ${actor[1]!.toLowerCase()} ${actor[2]!.trim()}?`;
  const event = clause.match(/^(.{2,90}?)\s+(?:happens|occurs)$/i);
  if (event) return `Why does ${cleanFaqSubject(event[1]!)} happen?`;
  if (new RegExp(`^(?:please\\s+)?(?:${IMPERATIVE_VERBS})\\b`, "i").test(clause)) {
    return `Why ${lowerFirst(clause)}?`;
  }
  return null;
}

function questionFromHowTo(sentence: string): string | null {
  const passive = sentence.match(/^(.{2,90}?)\s+(is|are)\s+(done|made|created|built|achieved|measured|calculated|stored|processed)\s+by\s+(.{3,})$/i);
  if (passive) return `How ${passive[2]!.toLowerCase()} ${cleanFaqSubject(passive[1]!)} ${passive[3]!.toLowerCase()}?`;
  const canBy = sentence.match(/^you\s+can\s+(.{2,100}?)\s+by\s+(.{3,})$/i);
  if (canBy) return `How can you ${canBy[1]!.trim()}?`;
  const purpose = sentence.match(/^to\s+(.{2,100}?),\s*(.{3,})$/i);
  if (purpose) return `How can you ${purpose[1]!.trim()}?`;
  const imperative = sentence.match(new RegExp(`^(?:(?:first|then|next|finally),?\\s+)?((?:${IMPERATIVE_VERBS})\\s+.{2,100}?)(?:[,.!?]|$)`, "i"));
  return imperative ? `How do you ${lowerFirst(imperative[1]!.trim())}?` : null;
}

function groundedFaqs(sentences: string[]): TranscriptFaq[] {
  const faqs: TranscriptFaq[] = [];
  const seen = new Set<string>();
  const add = (question: string | null, answer: string) => {
    if (!question || seen.has(question.toLowerCase())) return;
    seen.add(question.toLowerCase());
    faqs.push({ question, answer });
  };

  for (let index = 0; index < sentences.length - 1; index++) {
    const question = sentences[index]!;
    const answer = sentences[index + 1]!;
    if (question.endsWith("?") && !answer.endsWith("?") && tokenize(answer).length >= 3) {
      add(question, answer);
    }
  }
  for (const sentence of sentences) {
    if (tokenize(sentence).length < 6) continue;
    add(questionFromDefinition(sentence), sentence);
    add(questionFromReason(sentence), sentence);
    add(questionFromHowTo(sentence), sentence);
  }
  return faqs.slice(0, 5);
}

function transcriptInsights(
  segments: TranscriptSegment[],
  sentences: string[],
  keywords: string[],
  title: string,
): TranscriptInsight[] {
  if (!segments.length) {
    return [{ id: "coverage", title: "No transcript", detail: "No usable caption segments were found.", tone: "warn" }];
  }
  const insights: TranscriptInsight[] = [];
  const text = segments.map((segment) => segment.text).join(" ");
  const wordCount = tokenize(text).length;
  if (wordCount < 30 || segments.length < 2) {
    insights.push({
      id: "coverage",
      title: "Short transcript",
      detail: `${wordCount} words across ${segments.length} segment${segments.length === 1 ? "" : "s"}; FAQ coverage is limited.`,
      tone: "warn",
    });
  }
  const label = title ? ` in “${title}”` : "";
  insights.push({
    id: "topics",
    title: "Top topics",
    detail: keywords.length ? `Recurring terms${label}: ${keywords.slice(0, 5).join(", ")}.` : "No recurring topic terms were found.",
    tone: "info",
  });

  const firstStart = segments[0]!.start;
  let lastEnd = firstStart;
  for (const segment of segments) lastEnd = Math.max(lastEnd, segment.start + segment.duration);
  const spanSeconds = lastEnd - firstStart;
  if (spanSeconds > 0) {
    const wordsPerMinute = Math.round((wordCount / spanSeconds) * 60);
    const tone = wordsPerMinute < 90 || wordsPerMinute > 190 ? "warn" : "pass";
    insights.push({
      id: "pacing",
      title: "Pacing",
      detail: `${wordsPerMinute} words per minute across ${Math.round(spanSeconds)} seconds.`,
      tone,
    });
  } else {
    insights.push({ id: "pacing", title: "Pacing", detail: "Caption timing is unavailable.", tone: "info" });
  }

  const ctaMatches = [...text.matchAll(CTA_PATTERN)];
  insights.push({
    id: "cta",
    title: "Call to action",
    detail: ctaMatches.length ? `${ctaMatches.length} CTA phrase${ctaMatches.length === 1 ? "" : "s"} detected.` : "No CTA phrases detected.",
    tone: ctaMatches.length ? "info" : "pass",
  });
  const questionCount = sentences.filter((sentence) => sentence.includes("?")).length;
  insights.push({
    id: "questions",
    title: "Questions",
    detail: questionCount ? `${questionCount} question${questionCount === 1 ? "" : "s"} detected.` : "No questions detected.",
    tone: questionCount ? "info" : "pass",
  });
  return insights;
}

function normalizeBundleSegments(value: TranscriptSegment[]): TranscriptSegment[] {
  if (!Array.isArray(value)) return [];
  const segments: TranscriptSegment[] = [];
  for (const candidate of value) {
    if (!isRecord(candidate)) continue;
    const start = readNonNegative(candidate.start);
    if (start === null) continue;
    const duration = Math.min(readNonNegative(candidate.duration) ?? 0, MAX_SECONDS - start);
    const text = normalizeCaptionText(candidate.text);
    if (text) segments.push({ start, duration, text });
  }
  return fillMissingDurations(sortSegments(segments));
}

export function buildTranscriptBundle(
  segments: TranscriptSegment[],
  title: string,
  language = "en",
): TranscriptBundle {
  const normalizedSegments = normalizeBundleSegments(segments);
  const text = normalizedSegments.map((segment) => segment.text).join(" ");
  const sentences = splitSentences(text);
  const keywords = topKeywords(sentences);
  const cleanTitle = normalizeCaptionText(title);
  const cleanLanguage = typeof language === "string" && language.trim() ? language.trim() : "en";
  return {
    segments: normalizedSegments,
    text,
    srt: buildSrt(normalizedSegments),
    vtt: buildVtt(normalizedSegments),
    summary: extractiveSummary(sentences, keywords),
    insights: transcriptInsights(normalizedSegments, sentences, keywords, cleanTitle),
    faqs: groundedFaqs(sentences),
    keywords,
    language: cleanLanguage,
    generatedLocally: true,
  };
}
