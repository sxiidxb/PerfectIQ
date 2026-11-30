export type CheckStatus = "pass" | "warn" | "fail";
export type CheckGroup = "title" | "description" | "tags" | "keywords";

export interface SeoCheck {
  id: string;
  label: string;
  status: CheckStatus;
  detail: string;
  weight: number;
  group: CheckGroup;
}

export interface SeoReport {
  score: number;
  grade: string;
  checks: SeoCheck[];
  keywordDensity: number;
  wordCount: number;
}

export interface MetadataInput {
  title: string;
  description: string;
  tags: string[];
  keyword: string;
}

function grade(score: number): string {
  if (score >= 90) return "A+";
  if (score >= 80) return "A";
  if (score >= 70) return "B";
  if (score >= 60) return "C";
  if (score >= 45) return "D";
  return "F";
}

export function countOccurrences(haystack: string, needle: string): number {
  if (!needle) return 0;
  const h = haystack.toLowerCase();
  const n = needle.toLowerCase();
  let count = 0;
  let i = h.indexOf(n);
  while (i !== -1) {
    count++;
    i = h.indexOf(n, i + n.length);
  }
  return count;
}

export function analyzeMetadata({ title, description, tags, keyword }: MetadataInput): SeoReport {
  const t = title.trim();
  const d = description.trim();
  const kw = keyword.trim().toLowerCase();
  const tagList = tags.map((tag) => tag.trim()).filter(Boolean);
  const checks: SeoCheck[] = [];

  const push = (
    id: string,
    label: string,
    status: CheckStatus,
    detail: string,
    weight: number,
    group: CheckGroup
  ) => checks.push({ id, label, status, detail, weight, group });

  // ---- Title -------------------------------------------------------------
  const titleLen = t.length;
  push(
    "title-length",
    "Title length",
    titleLen >= 40 && titleLen <= 70 ? "pass" : titleLen >= 25 && titleLen <= 85 ? "warn" : "fail",
    titleLen === 0
      ? "Add a title. Aim for 40–70 characters so it reads well on mobile."
      : `${titleLen} characters. Aim for 40–70 — about 6–9 words.`,
    10,
    "title"
  );

  if (!kw) {
    push("title-keyword", "Keyword in title", "warn", "Set a target keyword to check this.", 12, "title");
  } else {
    const idx = t.toLowerCase().indexOf(kw);
    push(
      "title-keyword",
      "Keyword in title",
      idx === -1 ? "fail" : idx <= 25 ? "pass" : "warn",
      idx === -1
        ? `"${keyword}" is missing from the title. Add it near the front.`
        : idx <= 25
        ? `"${keyword}" is front-loaded at character ${idx + 1}.`
        : `"${keyword}" appears at character ${idx + 1} — move it into the opening 25 characters.`,
      12,
      "title"
    );
  }

  push(
    "title-hook",
    "Hook or curiosity gap",
    /[0-9]|\bhow\b|\bwhy\b|\bbest\b|\bworst\b|\bvs\b|\bfree\b|\bsecret\b|\bguide\b|\?|\||\(/i.test(t)
      ? "pass"
      : "warn",
    "Numbers, questions, comparisons and brackets can make the title's promise clearer.",
    6,
    "title"
  );

  push(
    "title-format",
    "Clean formatting",
    /[!?]{2,}/.test(t) || t === t.toUpperCase() && t.length > 12 ? "warn" : "pass",
    "Avoid ALL CAPS and stacked punctuation. Trust beats shouting.",
    4,
    "title"
  );

  // ---- Description -------------------------------------------------------
  const descLen = d.length;
  push(
    "desc-length",
    "Description length",
    descLen >= 250 ? "pass" : descLen >= 100 ? "warn" : "fail",
    `${descLen} characters. 250+ gives viewers more context and room for useful links.`,
    10,
    "description"
  );

  const first100 = d.slice(0, 100).toLowerCase();
  push(
    "desc-keyword",
    "Keyword in first 100 characters",
    !kw ? "warn" : first100.includes(kw) ? "pass" : "fail",
    !kw ? "Set a target keyword to check this." : "The opening line is the part YouTube and viewers see first.",
    10,
    "description"
  );

  push(
    "desc-cta",
    "Link or call to action",
    /https?:\/\//i.test(d) || /\b(subscribe|follow|join|download|watch next|get|try)\b/i.test(d)
      ? "pass"
      : "fail",
    "Send viewers somewhere: a link, a playlist, or an explicit next step.",
    5,
    "description"
  );

  push(
    "desc-structure",
    "Chapters or structure",
    /(^|\n)\s*0?0:00/.test(d) || /(^|\n)\s*\d{1,2}:\d{2}(?::\d{2})?\s+\S/m.test(d) || /\bchapters?\b/i.test(d) || d.split("\n").filter((l) => l.trim()).length >= 4
      ? "pass"
      : "warn",
    "Chapters (starting at 0:00) or clear line breaks make long descriptions scannable.",
    5,
    "description"
  );

  // ---- Tags --------------------------------------------------------------
  push(
    "tags-count",
    "Tag count",
    tagList.length >= 5 && tagList.length <= 15 ? "pass" : tagList.length >= 3 && tagList.length <= 20 ? "warn" : "fail",
    `${tagList.length} tags. Aim for 5–15 specific tags that match the video.`,
    8,
    "tags"
  );

  const tagCharacters = tagList.join(",").length;
  push(
    "tags-length",
    "Tag character count",
    tagCharacters > 0 && tagCharacters <= 500 ? "pass" : "fail",
    tagCharacters > 500
      ? `${tagCharacters} tag characters. YouTube's tag limit is 500 characters.`
      : `${tagCharacters} of 500 tag characters used.`,
    3,
    "tags"
  );

  const tagMatch = kw ? tagList.some((tag) => tag.toLowerCase().includes(kw)) : null;
  push(
    "tags-keyword",
    "Keyword in tags",
    !kw ? "warn" : tagMatch ? "pass" : "fail",
    !kw ? "Set a target keyword to check this." : `Include "${keyword}" and close variants in your tag list.`,
    8,
    "tags"
  );

  const dupes = tagList.length - new Set(tagList.map((x) => x.toLowerCase())).size;
  push(
    "tags-dupes",
    "No duplicate tags",
    dupes === 0 ? "pass" : "warn",
    dupes === 0 ? "Every tag is unique." : `${dupes} duplicate tag${dupes === 1 ? "" : "s"} waste characters.`,
    4,
    "tags"
  );

  // ---- Keywords / stuffing ----------------------------------------------
  const hashtags = d.match(/#[\p{L}0-9_]+/gu) ?? [];
  push(
    "hashtags",
    "Hashtags in description",
    hashtags.length >= 2 && hashtags.length <= 3 ? "pass" : "warn",
    hashtags.length > 3
      ? `${hashtags.length} hashtags. Use 2–3 focused hashtags so the topic stays clear.`
      : hashtags.length === 1
      ? "One hashtag found. Add one more relevant hashtag or keep the description lean."
      : hashtags.length === 0
      ? "No hashtags found. Two or three relevant hashtags can add topic context."
      : `${hashtags.length} focused hashtags found.`,
    5,
    "keywords"
  );

  const words = (t + " " + d).split(/\s+/).filter(Boolean).length;
  const occurrences = kw ? countOccurrences(`${t} ${d}`, kw) : 0;
  const density = words ? (occurrences * kw.split(/\s+/).length * 100) / words : 0;
  push(
    "density",
    "Keyword density",
    !kw ? "warn" : density >= 0.5 && density <= 4 ? "pass" : density > 4 ? "warn" : "fail",
    !kw
      ? "Set a target keyword to check this."
      : `${density.toFixed(2)}% density (${occurrences} mention${occurrences === 1 ? "" : "s"}). 0.5–4% reads naturally.`,
    5,
    "keywords"
  );

  const totalWeight = checks.reduce((a, c) => a + c.weight, 0);
  const earned = checks.reduce(
    (a, c) => a + c.weight * (c.status === "pass" ? 1 : c.status === "warn" ? 0.5 : 0),
    0
  );
  const score = Math.round((earned / totalWeight) * 100);

  return { score, grade: grade(score), checks, keywordDensity: density, wordCount: words };
}
