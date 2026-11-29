/**
 * Creator Fit — how well a video idea fits this creator's own channel.
 *
 * Everything is computed locally from the creator's public uploads. Each
 * factor carries its own sample size and confidence so the page can label
 * what is measured, what is estimated, and what has too little data.
 *
 * The score describes correlation with past performance, not a prediction.
 */

import type { Video } from "./types";
import { TRAITS, buildDna, median, percentile } from "./dna.ts";

export type FitConfidence = "measured" | "estimated" | "insufficient";

export interface FitFactor {
  id: string;
  label: string;
  /** 0-100 sub-score. */
  score: number;
  weight: number;
  confidence: FitConfidence;
  /** The numbers behind this factor. */
  evidence: string;
  /** Plain-language explanation of what the factor means. */
  why: string;
}

export interface FitResult {
  /** null when there is not enough channel data. */
  score: number | null;
  label: string;
  factors: FitFactor[];
  sample: number;
  expected: { low: number; high: number; basis: string };
  summary: string;
  nextStep: string;
  insufficient: boolean;
}

export interface FitInput {
  title: string;
  hook?: string;
  isShort?: boolean;
}

const STOP_WORDS = new Set([
  "the", "and", "for", "with", "your", "you", "how", "why", "what", "this", "that", "from",
  "into", "about", "have", "has", "was", "were", "are", "but", "not", "all", "can", "will",
  "out", "one", "two", "get", "got", "make", "made", "just", "like", "more", "most", "than",
  "them", "they", "then", "when", "where", "who", "its", "it's", "i", "my", "we", "our", "vs",
]);

function clamp(value: number, min = 0, max = 100): number {
  return Math.max(min, Math.min(max, value));
}

function words(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOP_WORDS.has(w));
}

function labelFor(score: number): string {
  if (score >= 80) return "Strong fit";
  if (score >= 65) return "Good fit";
  if (score >= 50) return "Stretch";
  if (score >= 35) return "Weak fit";
  return "Off-channel";
}

function hasTag(video: Video, word: string): boolean {
  return (video.tags ?? []).some((tag) => tag.toLowerCase().includes(word));
}

export function creatorFit(
  input: FitInput,
  videos: Video[],
  channelTitle = "your channel"
): FitResult {
  const clean = (videos ?? []).filter((v) => v.views > 0 && v.title.trim().length > 0);
  const sample = clean.length;

  const empty: FitResult = {
    score: null,
    label: "Not enough data",
    factors: [],
    sample,
    expected: { low: 0, high: 0, basis: "No channel data yet" },
    summary:
      "PerfectIQ needs at least five uploads from your channel before it can score an idea honestly.",
    nextStep: "Search your channel first, then come back to score the idea.",
    insufficient: true,
  };

  if (sample < 5) return empty;

  const title = input.title.trim();
  const ideaWords = Array.from(new Set(words(`${title} ${input.hook ?? ""}`))).slice(0, 10);
  const baseMedian = median(clean.map((v) => v.views));
  const dna = buildDna(channelTitle, clean);

  /* Topic familiarity ------------------------------------------------ */
  const matched: string[] = [];
  const similar = clean.filter((v) => {
    const text = `${v.title} ${(v.tags ?? []).join(" ")}`.toLowerCase();
    const hit = ideaWords.filter((w) => text.includes(w));
    for (const w of hit) if (!matched.includes(w)) matched.push(w);
    return hit.length > 0;
  });

  const coverage = ideaWords.length ? matched.length / ideaWords.length : 0;
  const similarViews = similar.map((v) => v.views);
  const similarMedian = similarViews.length ? median(similarViews) : baseMedian;
  const topicScore =
    ideaWords.length === 0
      ? 40
      : clamp(coverage * 70 + Math.min(30, (similarMedian / Math.max(1, baseMedian)) * 15));
  const topicConfidence: FitConfidence =
    similar.length >= 5 ? "measured" : similar.length >= 2 ? "estimated" : "insufficient";

  /* Title pattern affinity ------------------------------------------- */
  const positive = dna.traits.filter((t) => t.lift > 1.05);
  const patternHits = positive.filter((t) => TRAITS.find((x) => x.id === t.id)?.test(title));
  const patternScore =
    positive.length === 0 ? 50 : clamp((patternHits.length / positive.length) * 100);
  const patternConfidence: FitConfidence =
    positive.length === 0
      ? "insufficient"
      : dna.sample >= 12
      ? "measured"
      : "estimated";

  /* Title length ----------------------------------------------------- */
  const band = dna.length;
  const length = title.length || 1;
  let lengthScore = 100;
  if (band.max > 0) {
    if (length < band.min) lengthScore = clamp(100 - (band.min - length) * 2.2);
    else if (length > band.max) lengthScore = clamp(100 - (length - band.max) * 1.8);
  }
  const lengthConfidence: FitConfidence = band.max > 0 ? "measured" : "insufficient";

  /* Format ----------------------------------------------------------- */
  const shorts = clean.filter((v) => v.isShort).length;
  const shortShare = shorts / sample;
  const formatScore = input.isShort ? clamp(shortShare * 100) : clamp((1 - shortShare) * 100);
  const formatConfidence: FitConfidence = sample >= 10 ? "measured" : "estimated";

  /* Typical reach ---------------------------------------------------- */
  const reachRatio = baseMedian > 0 ? similarMedian / baseMedian : 0;
  const reachScore = clamp(reachRatio * 50);
  const reachConfidence: FitConfidence = similar.length >= 3 ? "estimated" : "insufficient";

  const factors: FitFactor[] = [
    {
      id: "topic",
      label: "Topic overlap",
      score: Math.round(topicScore),
      weight: 0.3,
      confidence: topicConfidence,
      evidence:
        ideaWords.length === 0
          ? "No topic words in this idea yet."
          : `${matched.length} of ${ideaWords.length} idea words already appear in your uploads` +
            (matched.length ? ` (${matched.slice(0, 5).join(", ")})` : "") +
            ` · ${similar.length} matching video${similar.length === 1 ? "" : "s"}`,
      why:
        topicConfidence === "insufficient"
          ? "No close match in your catalogue — this would be a new topic for your audience."
          : similarMedian >= baseMedian
          ? "Videos in this topic area do at least as well as your channel median."
          : "Videos in this topic area underperform your channel median, so the fit is weaker than it looks.",
    },
    {
      id: "pattern",
      label: "Title pattern fit",
      score: Math.round(patternScore),
      weight: 0.25,
      confidence: patternConfidence,
      evidence:
        positive.length === 0
          ? "No title pattern clears 1.05× on your channel yet."
          : `${patternHits.length} of ${positive.length} patterns that beat your median (${positive
              .map((p) => p.label.toLowerCase())
              .join(", ")}) · sample ${dna.sample}`,
      why:
        positive.length === 0
          ? "Your titles are too varied to say which shape works for you."
          : patternHits.length
          ? "The shape of this title matches patterns that earned more than your median views."
          : "This title uses a shape that has not beaten your median views on your own channel.",
    },
    {
      id: "length",
      label: "Title length",
      score: Math.round(lengthScore),
      weight: 0.1,
      confidence: lengthConfidence,
      evidence:
        band.max > 0
          ? `This title is ${length} characters; your top-performing uploads run ${band.min}–${band.max}`
          : "Not enough uploads to establish a length band.",
      why:
        lengthScore >= 85
          ? "Length sits in the band your best videos already use."
          : "Outside the length band your best videos use — shorter usually reads better in search.",
    },
    {
      id: "format",
      label: "Format match",
      score: Math.round(formatScore),
      weight: 0.15,
      confidence: formatConfidence,
      evidence: `${shorts} of ${sample} uploads are Shorts · this idea is ${
        input.isShort ? "a Short" : "long-form"
      }`,
      why:
        formatScore >= 60
          ? "You already publish mostly in this format, so the production and expectation are proven."
          : "Your channel publishes mostly in the other format, which usually means slower traction.",
    },
    {
      id: "reach",
      label: "Typical reach",
      score: Math.round(reachScore),
      weight: 0.2,
      confidence: reachConfidence,
      evidence:
        similar.length >= 3
          ? `Videos in this topic median ${Math.round(similarMedian).toLocaleString()} views vs ${Math.round(
              baseMedian
            ).toLocaleString()} channel median`
          : "Too few similar uploads to estimate reach.",
      why:
        reachScore >= 55
          ? "Comparable uploads reached at or above your channel median — estimate only."
          : "Comparable uploads sat below your channel median — estimate only.",
    },
  ];

  const usable = factors.filter((f) => f.confidence !== "insufficient");
  const totalWeight = usable.reduce((sum, f) => sum + f.weight, 0);
  const score = totalWeight
    ? Math.round(usable.reduce((sum, f) => sum + f.score * f.weight, 0) / totalWeight)
    : null;

  const rangeVideos = similar.length >= 3 ? similar : clean;
  const rangeViews = rangeVideos.map((v) => v.views);
  const band25 = percentile(rangeViews, 0.25);
  const band75 = percentile(rangeViews, 0.75);

  const summaryParts = [
    `${matched.length}/${ideaWords.length || 0} topic words known to your channel`,
    positive.length ? `${patternHits.length}/${positive.length} proven title patterns` : "",
    `${input.isShort ? "Short" : "long-form"}`,
  ].filter(Boolean);

  return {
    score,
    label: score == null ? "Not enough data" : labelFor(score),
    factors,
    sample,
    expected: {
      low: Math.round(band25),
      high: Math.round(band75),
      basis:
        similarViews.length >= 3
          ? `Middle 50% of ${similar.length} videos matching this topic`
          : `Middle 50% of all ${sample} uploads — no close topic match`,
    },
    summary: summaryParts.join(" · "),
    nextStep:
      score == null
        ? "Add more uploads before trusting this score."
        : score >= 70
        ? "Save this as the brief for your next upload — the evidence points your way."
        : score >= 50
        ? "Rework the angle toward your proven topics before filming."
        : "This sits outside what your audience already watches. Pick a closer idea.",
    insufficient: score == null,
  };
}
