import type { SeoReport } from "../../shared/score";

export interface MetadataCounts {
  titleLength: number;
  descriptionLength: number;
  tagCount: number;
  tagCharacters: number;
  duplicateTagCount: number;
  hashtagCount: number;
}

export interface PublishReadiness {
  label: "Ready" | "Needs work";
  tone: "ready" | "work";
  summary: string;
  blockers: number;
}

const STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "are",
  "as",
  "at",
  "be",
  "best",
  "but",
  "by",
  "easy",
  "for",
  "from",
  "how",
  "i",
  "in",
  "is",
  "it",
  "my",
  "of",
  "on",
  "or",
  "our",
  "perfect",
  "quick",
  "simple",
  "that",
  "the",
  "this",
  "to",
  "was",
  "we",
  "what",
  "when",
  "where",
  "why",
  "with",
  "you",
  "your",
  "make",
  "making",
  "made",
  "get",
  "guide",
  "using",
  "use",
  "tried",
  "tested",
  "testing",
]);

const BLOCKING_CHECKS = new Set([
  "title-length",
  "title-keyword",
  "desc-length",
  "desc-keyword",
  "tags-count",
  "tags-dupes",
  "tags-length",
]);

export function metadataCounts(title: string, description: string, tags: string[]): MetadataCounts {
  const cleanTags = tags.map((tag) => tag.trim()).filter(Boolean);
  const uniqueTags = new Set(cleanTags.map((tag) => tag.toLocaleLowerCase()));
  const hashtags = description.match(/#[\p{L}0-9_]+/gu) ?? [];
  return {
    titleLength: title.length,
    descriptionLength: description.length,
    tagCount: cleanTags.length,
    tagCharacters: cleanTags.join(",").length,
    duplicateTagCount: cleanTags.length - uniqueTags.size,
    hashtagCount: hashtags.length,
  };
}

export function inferKeyword(title: string): string {
  const normalized = title.normalize("NFKC").toLocaleLowerCase();
  const words = normalized.match(/[\p{L}0-9]+(?:['’][\p{L}0-9]+)*/gu) ?? [];
  const useful = words.filter(
    (word) => !STOP_WORDS.has(word) && !/^\d+$/.test(word) && !/^20\d{2}$/.test(word)
  );
  if (!useful.length) return "";
  return useful.slice(0, 2).join(" ");
}

export function publishReadiness(report: SeoReport, counts: MetadataCounts): PublishReadiness {
  const blockers = report.checks.filter(
    (check) => check.status === "fail" && BLOCKING_CHECKS.has(check.id)
  ).length;
  const ready = counts.titleLength > 0 && counts.descriptionLength > 0 && blockers === 0 && report.score >= 80;
  return {
    label: ready ? "Ready" : "Needs work",
    tone: ready ? "ready" : "work",
    blockers,
    summary: ready
      ? "Metadata checks pass. Review YouTube's final upload checks before publishing."
      : blockers > 0
        ? `Fix ${blockers} required metadata ${blockers === 1 ? "check" : "checks"} before publishing.`
        : "No blocking gaps. Improve the warnings to lift this metadata score.",
  };
}

export function formatMetadata(title: string, description: string, tags: string[]): string {
  const cleanTags = tags.map((tag) => tag.trim()).filter(Boolean);
  return `Title:\n${title}\n\nDescription:\n${description}\n\nTags:\n${cleanTags.join(", ")}`;
}
