/**
 * Title DNA — packaging pattern analysis.
 *
 * Runs entirely locally on public video data: for a channel's uploads it finds
 * which title structures over-perform that channel's own median, then scores a
 * draft against those patterns. Nothing here is a VidIQ feature — it is the
 * "reverse-engineer a competitor's packaging and transfer it" idea.
 */

import type { Video } from "./types";

export interface Trait {
  id: string;
  label: string;
  hint: string;
  test: (title: string) => boolean;
}

export interface TraitStat {
  id: string;
  label: string;
  hint: string;
  withCount: number;
  withoutCount: number;
  withMedian: number;
  withoutMedian: number;
  lift: number;
  confidence: "strong" | "weak" | "none";
}

export interface DnaReport {
  channel: string;
  sample: number;
  medianViews: number;
  traits: TraitStat[];
  formula: TraitStat[];
  length: { min: number; max: number; avg: number };
}

export interface TitleScore {
  score: number;
  matched: TraitStat[];
  missed: TraitStat[];
}

export const TRAITS: Trait[] = [
  { id: "numbered", label: "Has a number", hint: "3, 7, 24 hours", test: (t) => /\d/.test(t) },
  {
    id: "question",
    label: "Asks a question",
    hint: "starts with how / why / what",
    test: (t) => /\?/.test(t) || /^(how|why|what|is|can|should|does)\b/i.test(t),
  },
  { id: "bracket", label: "Uses brackets", hint: "(2026), [full guide]", test: (t) => /[\[(]/.test(t) },
  { id: "short", label: "Short title", hint: "45 characters or fewer", test: (t) => t.length <= 45 },
  { id: "long", label: "Long title", hint: "over 60 characters", test: (t) => t.length > 60 },
  {
    id: "firstPerson",
    label: "First person",
    hint: "I, my, we, our",
    test: (t) => /\b(i|my|we|our|me)\b/i.test(t),
  },
  { id: "secondPerson", label: "Speaks to you", hint: "you, your", test: (t) => /\b(you|your)\b/i.test(t) },
  { id: "year", label: "Has a year", hint: "2026, 2027", test: (t) => /20\d\d/.test(t) },
  { id: "howTo", label: "How-to framing", hint: "how to, guide, step by step", test: (t) => /how to|guide|step by step|tutorial/i.test(t) },
  { id: "caps", label: "Caps emphasis", hint: "one ALL-CAPS word", test: (t) => /\b[A-Z]{3,}\b/.test(t) },
  {
    id: "urgency",
    label: "Time pressure",
    hint: "now, today, minutes, seconds",
    test: (t) => /now\b|today|minutes?|seconds?|hours?|fast|quick/i.test(t),
  },
  {
    id: "negative",
    label: "Mistake framing",
    hint: "stop, never, mistake, avoid",
    test: (t) => /stop|never|mistake|wrong|avoid|fail|worst/i.test(t),
  },
  { id: "money", label: "Money angle", hint: "$ , free, budget, cheap", test: (t) => /\$|free|budget|cheap|price|cost/i.test(t) },
  { id: "vs", label: "Comparison", hint: "vs, versus, better than", test: (t) => /\bvs\b|versus|better than|instead of/i.test(t) },
];

export function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

export function percentile(values: number[], p: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * p)));
  return sorted[index]!;
}

/** Analyze a channel's uploads: which title shapes beat its own median? */
export function buildDna(channelTitle: string, videos: Video[]): DnaReport {
  const clean = videos.filter((v) => v.views > 0 && v.title.trim().length > 0);
  const allViews = clean.map((v) => v.views);
  const overallMedian = median(allViews);
  const topQuartile = percentile(allViews, 0.75);

  const traits: TraitStat[] = TRAITS.map((trait) => {
    const withTrait = clean.filter((v) => trait.test(v.title));
    const without = clean.filter((v) => !trait.test(v.title));
    const withMedian = median(withTrait.map((v) => v.views));
    const withoutMedian = median(without.map((v) => v.views));
    const lift = withoutMedian > 0 ? withMedian / withoutMedian : 0;
    const confidence: TraitStat["confidence"] =
      withTrait.length >= 6 && without.length >= 6 && lift >= 1.35
        ? "strong"
        : withTrait.length >= 3 && without.length >= 3
        ? "weak"
        : "none";
    return {
      id: trait.id,
      label: trait.label,
      hint: trait.hint,
      withCount: withTrait.length,
      withoutCount: without.length,
      withMedian,
      withoutMedian,
      lift,
      confidence,
    };
  })
    .filter((t) => t.confidence !== "none")
    .sort((a, b) => b.lift - a.lift);

  const winners = clean.filter((v) => v.views >= topQuartile);
  const lengths = winners.map((v) => v.title.length);

  return {
    channel: channelTitle,
    sample: clean.length,
    medianViews: overallMedian,
    traits,
    formula: traits.filter((t) => t.lift > 1.05).slice(0, 3),
    length: {
      min: lengths.length ? Math.min(...lengths) : 0,
      max: lengths.length ? Math.max(...lengths) : 0,
      avg: lengths.length ? Math.round(lengths.reduce((a, b) => a + b, 0) / lengths.length) : 0,
    },
  };
}

/** How well does a draft title match the patterns that win on this channel? */
export function scoreTitle(title: string, report: DnaReport): TitleScore {
  const relevant = report.traits.filter((t) => t.lift > 1.05);
  const matched = relevant.filter((t) => TRAITS.find((x) => x.id === t.id)?.test(title));
  const missed = relevant.filter((t) => !matched.includes(t));

  const gain = matched.reduce((sum, t) => sum + (t.lift - 1), 0);
  const loss = missed.reduce((sum, t) => sum + (t.lift - 1), 0);
  const score = Math.max(0, Math.min(100, Math.round(55 + gain * 18 - loss * 6)));

  return { score, matched, missed };
}

/** Rewrite a topic into the competitor's proven shapes. */
export function titlesFromFormula(topic: string, report: DnaReport): string[] {
  const base = topic.trim().replace(/[.!?]+$/, "");
  if (!base) return [];
  const has = (id: string) => report.formula.some((t) => t.id === id);
  const year = new Date().getFullYear();
  const cap = base.charAt(0).toUpperCase() + base.slice(1);
  const out: string[] = [];

  if (has("numbered")) out.push(`7 ${base} Mistakes Everyone Makes`);
  if (has("question")) out.push(`Why Does ${cap} Keep Failing?`);
  if (has("howTo")) out.push(`How to ${base} (Step by Step)`);
  if (has("negative")) out.push(`Stop Doing ${cap} Like This`);
  if (has("firstPerson")) out.push(`I Tried ${cap} for 30 Days`);
  if (has("secondPerson")) out.push(`${cap}: What You're Missing`);
  if (has("bracket") || has("year")) out.push(`${cap} [${year} Full Guide]`);
  if (has("money")) out.push(`${cap} on a $100 Budget`);
  if (has("vs")) out.push(`${cap} vs What Everyone Recommends`);
  if (has("urgency")) out.push(`${cap} in 10 Minutes`);
  if (has("caps")) out.push(`${cap} — The REAL Truth`);
  if (has("long")) out.push(`${cap}: the one detail that changes everything`);
  if (has("short")) out.push(`${cap} Done Right`);

  const fallback = [
    `${cap}: What Nobody Tells You`,
    `I Tested ${cap} — Here's the Result`,
    `${cap} in ${year}: The Honest Guide`,
    `The ${cap} Mistake Costing You Views`,
  ];

  for (const title of fallback) {
    if (out.length >= 6) break;
    if (!out.includes(title)) out.push(title);
  }

  return out.slice(0, 6);
}
