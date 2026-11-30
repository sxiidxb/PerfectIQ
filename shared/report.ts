import { percentile } from "./dna.ts";
import { creatorFit, type FitResult } from "./fit.ts";
import { analyzeMetadata, type MetadataInput, type SeoReport } from "./score.ts";
import type { Video } from "./types";

export interface PublishReportInput extends MetadataInput {
  isShort?: boolean;
}

export interface ReportFinding {
  id: string;
  tone: "pass" | "warn" | "fail";
  title: string;
  detail: string;
}

export interface ReportFix {
  id: string;
  kind: "title" | "description" | "tags" | "keyword";
  title: string;
  detail: string;
  priority: number;
}

export interface ForecastPoint {
  percentile: number;
  views: number;
}

export interface PublishReport {
  score: number;
  grade: string;
  metadata: SeoReport;
  fit: FitResult;
  cohort: {
    total: number;
    mature: number;
    used: number;
  };
  forecast: {
    low: number;
    high: number;
    basis: string;
    points: ForecastPoint[];
  };
  findings: ReportFinding[];
  fixes: ReportFix[];
  note: string;
}

function gradeFor(score: number): string {
  if (score >= 90) return "A+";
  if (score >= 80) return "A";
  if (score >= 70) return "B";
  if (score >= 60) return "C";
  if (score >= 45) return "D";
  return "F";
}

function matureUploads(videos: Video[], now: number): Video[] {
  return videos.filter((video) => {
    const published = new Date(video.publishedAt).getTime();
    return Number.isFinite(published) && now - published >= 14 * 864e5;
  });
}

function validUploads(videos: Video[]): Video[] {
  return videos.filter((video) => video.views > 0 && video.title.trim().length > 0);
}

export function buildPublishReport(
  input: PublishReportInput,
  videos: Video[],
  channelTitle = "your channel",
  now = Date.now()
): PublishReport {
  const metadata = analyzeMetadata(input);
  const clean = validUploads(videos);
  const mature = matureUploads(clean, now);
  const cohort = mature.length >= 5 ? mature : clean;
  const fit = creatorFit(
    { title: input.title, hook: input.description.slice(0, 180), isShort: input.isShort },
    cohort,
    channelTitle
  );

  const score = fit.score == null
    ? metadata.score
    : Math.round(metadata.score * 0.55 + fit.score * 0.45);
  const values = cohort.map((video) => video.views).sort((a, b) => a - b);
  const points = [0, 0.25, 0.5, 0.75, 1].map((p) => ({
    percentile: p,
    views: Math.round(percentile(values, p)),
  }));

  const findings: ReportFinding[] = metadata.checks
    .filter((check) => check.status !== "pass")
    .sort((a, b) => {
      const order = { fail: 0, warn: 1, pass: 2 };
      return order[a.status] - order[b.status] || b.weight - a.weight;
    })
    .slice(0, 5)
    .map((check) => ({
      id: check.id,
      tone: check.status,
      title: check.label,
      detail: check.detail,
    }));

  if (!fit.insufficient) {
    findings.push({
      id: "creator-fit",
      tone: fit.score! >= 65 ? "pass" : fit.score! >= 45 ? "warn" : "fail",
      title: fit.label,
      detail: `${fit.summary}. Based on ${fit.sample} public uploads.`,
    });
  }

  const fixes: ReportFix[] = metadata.checks
    .filter((check) => check.status !== "pass")
    .map<ReportFix>((check, index) => ({
      id: check.id,
      kind: check.group === "keywords" ? "keyword" : check.group,
      title: check.status === "fail" ? `Fix ${check.label.toLowerCase()}` : `Improve ${check.label.toLowerCase()}`,
      detail: check.detail,
      priority: (check.status === "fail" ? 20 : 10) + check.weight + index / 100,
    }))
    .sort((a, b) => b.priority - a.priority)
    .slice(0, 5);

  if (fixes.length < 3 && !fit.insufficient) {
    for (const factor of fit.factors.filter((item) => item.score < 50).slice(0, 3 - fixes.length)) {
      fixes.push({
        id: `fit-${factor.id}`,
        kind: factor.id === "topic" || factor.id === "pattern" || factor.id === "length" ? "title" : "keyword",
        title: `Strengthen ${factor.label.toLowerCase()}`,
        detail: factor.why,
        priority: factor.weight * 10,
      });
    }
  }

  return {
    score,
    grade: gradeFor(score),
    metadata,
    fit,
    cohort: { total: clean.length, mature: mature.length, used: cohort.length },
    forecast: {
      low: fit.expected.low,
      high: fit.expected.high,
      basis: fit.expected.basis,
      points,
    },
    findings,
    fixes: fixes.sort((a, b) => b.priority - a.priority),
    note: "Estimate from public uploads, not YouTube impressions, CTR, retention, or a guarantee. Uploads at least 14 days old are preferred when five or more are available.",
  };
}
