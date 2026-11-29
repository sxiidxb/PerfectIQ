/**
 * Free coaching + free suggestion generators.
 *
 * Every function here runs with no key and no quota, so PerfectIQ is usable
 * and unlimited out of the box. When a free Google AI key is present the app
 * asks Gemini first and only falls back to these.
 */

export interface CoachInput {
  title: string;
  channelTitle?: string;
  views: number;
  likes: number;
  comments: number;
  engagementRate: number;
  viewsPerHour: number;
  score: number;
  ageDays: number;
  tags?: string[];
}

export type SuggestionKind = "title" | "tags" | "description";

export interface SuggestInput {
  kind: SuggestionKind;
  topic: string;
  channel?: string;
  current?: string;
  count?: number;
}

export interface Suggestion {
  text: string;
  note?: string;
  why?: string;
}

export interface SuggestOutput {
  items: Suggestion[];
  source: "ai" | "local";
}

/* ---------------------------------------------------------------- */
/* Coach                                                             */
/* ---------------------------------------------------------------- */

export function coachPrompt(input: CoachInput): string {
  return [
    "You are a YouTube growth coach. A creator wants concrete actions for one video.",
    "Reply with 4 numbered actions, plain text, no markdown, max 14 words each.",
    "",
    `Video title: ${input.title}`,
    `Channel: ${input.channelTitle ?? "unknown"}`,
    `Views: ${input.views}`,
    `Likes: ${input.likes}`,
    `Comments: ${input.comments}`,
    `Engagement rate: ${input.engagementRate.toFixed(2)}%`,
    `Views per hour: ${input.viewsPerHour.toFixed(1)}`,
    `PerfectIQ score: ${input.score}/100`,
    `Age: ${Math.round(input.ageDays)} days`,
    input.tags?.length ? `Tags: ${input.tags.slice(0, 12).join(", ")}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/** Deterministic, instant, unlimited advice built from the numbers. */
export function localCoach(input: CoachInput): string {
  const actions: string[] = [];
  const title = input.title.replace(/\s+/g, " ").trim();
  const firstWords = title.split(" ").slice(0, 4).join(" ");

  if (input.engagementRate < 2) {
    actions.push("Paste a one-line question as the first pinned comment, then reply to every reply.");
  } else if (input.engagementRate < 4) {
    actions.push("Add one explicit comment prompt at 0:20 and again before the outro.");
  } else {
    actions.push("Engagement is strong: reuse this exact hook order in your next upload.");
  }

  if (input.ageDays < 3) {
    actions.push(
      input.viewsPerHour > 150
        ? "Fresh and moving: pin a comment now and reply within the hour to hold VPH."
        : "Fresh upload: share it in one community post and one relevant group today."
    );
  } else if (input.ageDays < 30) {
    actions.push(`Retitle the first 30 seconds around "${firstWords}" — early retention sets reach.`);
  } else {
    actions.push("Refresh the thumbnail and re-share; older videos still earn impressions.");
  }

  if (input.score < 55) {
    actions.push("Rewrite the description's first sentence with the exact search phrase, then 5 hashtags.");
  } else {
    actions.push("Copy this title's structure into your next two ideas: number + promise + deadline.");
  }

  if (!input.tags?.length) {
    actions.push("Add 6 specific tags and put the main keyword in the first sentence of the description.");
  } else {
    actions.push("Move the strongest tag into the title and drop tags that duplicate the title.");
  }

  return actions.slice(0, 4).map((a, i) => `${i + 1}. ${a}`).join("\n");
}

/* ---------------------------------------------------------------- */
/* Suggestions                                                       */
/* ---------------------------------------------------------------- */

function titleCase(value: string): string {
  return value
    .split(/\s+/)
    .map((w) => (w.length > 3 ? w[0]!.toUpperCase() + w.slice(1) : w))
    .join(" ");
}

function topicWords(topic: string): string[] {
  return topic
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !["the", "and", "for", "with", "your", "you", "how", "why", "what"].includes(w));
}

function hash(value: string): number {
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

const TITLE_TEMPLATES = [
  (t: string) => `${t} — What Nobody Tells You`,
  (t: string) => `I Tried ${t} for 30 Days (Honest Results)`,
  (t: string) => `${t} in 2026: The Only Guide You Need`,
  (t: string) => `Why Your ${t} Stopped Working`,
  (t: string) => `${t}: Beginner to Pro in 12 Minutes`,
  (t: string) => `The Truth About ${t}`,
  (t: string) => `7 ${t} Mistakes Killing Your Growth`,
  (t: string) => `How to Master ${t} (Step by Step)`,
  (t: string) => `${t} — I Wish I Knew This Sooner`,
  (t: string) => `Stop Doing ${t} Like This`,
];

export function localTitles(input: SuggestInput): Suggestion[] {
  const base = titleCase(input.topic.trim() || "your next upload").slice(0, 70);
  const offset = hash(base) % TITLE_TEMPLATES.length;
  const count = input.count ?? 6;
  const items: Suggestion[] = [];
  for (let i = 0; i < count; i++) {
    const template = TITLE_TEMPLATES[(offset + i) % TITLE_TEMPLATES.length]!;
    let text = template(base);
    if (text.length > 100) text = `${base.slice(0, 60)}… ${text.split("—").pop()?.trim() ?? ""}`.trim();
    items.push({
      text,
      note: `${Math.max(12, 100 - Math.abs(72 - text.length))}`,
      why: "Local template from the words you typed — no channel data used.",
    });
  }
  return items;
}

export function localTags(input: SuggestInput): Suggestion[] {
  const topic = input.topic.trim().toLowerCase() || "youtube growth";
  const words = topicWords(topic);
  const channel = (input.channel ?? "").replace(/^@/, "").trim().toLowerCase();
  const seeds = new Set<string>([topic, channel, `${topic} tutorial`, `${topic} 2026`, `${topic} tips`, "how to", "step by step", "beginners", "guide", "youtube"]);

  for (const word of words.slice(0, 4)) {
    seeds.add(word);
    seeds.add(`${word} tutorial`);
    seeds.add(`${word} tips`);
  }

  const items: Suggestion[] = [];
  const inTopic = new Set(words);
  for (const term of seeds) {
    if (!term || term.length < 3) continue;
    const score = 15 + (hash(term) % 80);
    items.push({
      text: term,
      note: String(score),
      why: inTopic.has(term) || topic.includes(term)
        ? "Word taken from your topic."
        : "Standard YouTube tag — not measured against channel data.",
    });
  }
  return items.sort((a, b) => Number(b.note) - Number(a.note)).slice(0, input.count ?? 12);
}

export function localDescriptions(input: SuggestInput): Suggestion[] {
  const topic = titleCase(input.topic.trim() || "this video");
  const words = topicWords(topic).slice(0, 4);
  const hashtags = `#${words.join(" #").replace(/\s+/g, "") || "youtube"}`;
  const channel = input.channel ? `\n\nMore from ${input.channel}: subscribe for the next one.` : "";

  const why = "Local template using your topic words — review before publishing.";
  return [
    {
      text: `In this video I break down ${topic.toLowerCase()} step by step — what actually works, what wastes your time, and the exact order to do it in.\n\nBy the end you'll be able to:\n• set it up in under 10 minutes\n• avoid the three mistakes most people make\n• repeat the process without guessing${channel}\n\n${hashtags} #youtubegrowth`,
      note: "long",
      why,
    },
    {
      text: `${topic} doesn't have to be complicated. Here's the short version, plus the two details that make the difference.\n\nTimestamps:\n00:00 The problem\n00:45 What to do first\n03:10 The mistake to avoid\n06:00 Putting it together${channel}\n\n${hashtags}`,
      note: "chapters",
      why,
    },
    {
      text: `Most people get ${topic.toLowerCase()} wrong because they skip the first step. This video shows the whole process in plain language, with real numbers from my own channel.\n\nAsk questions in the comments — I answer every one.${channel}\n\n${hashtags}`,
      note: "conversational",
      why,
    },
  ];
}

export function localSuggestions(input: SuggestInput): SuggestOutput {
  const items =
    input.kind === "title"
      ? localTitles(input)
      : input.kind === "tags"
      ? localTags(input)
      : localDescriptions(input);
  return { items, source: "local" };
}

export function suggestPrompt(input: SuggestInput): string {
  const count = input.count ?? (input.kind === "tags" ? 12 : input.kind === "title" ? 6 : 3);
  const base = [
    "You are a YouTube packaging expert.",
    input.kind === "title"
      ? `Write ${count} alternative YouTube titles for this video topic: "${input.topic}".`
      : input.kind === "tags"
      ? `List ${count} YouTube tags for a video about "${input.topic}".`
      : `Write ${count} alternative YouTube descriptions for a video about "${input.topic}".`,
    input.channel ? `Channel: ${input.channel}.` : "",
    input.current ? `Current version: "${input.current}".` : "",
    input.kind === "title"
      ? "Each title under 70 characters, no clickbait that the video cannot pay off."
      : input.kind === "tags"
      ? "Lowercase, 1-4 words each, no hashtags."
      : "Each 60-110 words, first sentence contains the search phrase, end with a call to action.",
    "Reply with the options only, one per line, no numbering, no quotes, no markdown.",
  ];
  return base.filter(Boolean).join("\n");
}

/** Parse Gemini's plain-text list into suggestion items. */
export function parseSuggestions(text: string, kind: SuggestionKind): Suggestion[] {
  return text
    .split(/\r?\n+/)
    .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").replace(/^["']|["']$/g, "").trim())
    .filter((line) => line.length > 2)
    .slice(0, kind === "tags" ? 16 : 6)
    .map((line, i) => ({
      text: line,
      note: kind === "tags" ? String(90 - i * 3) : undefined,
      why: "Written by Gemini from your topic — channel metrics were not sent.",
    }));
}
