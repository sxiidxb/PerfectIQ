import assert from "node:assert/strict";
import test from "node:test";
import { buildCoachActions } from "../shared/coachActions.ts";
import type { CoachAction } from "../shared/coachActions.ts";

const baseInput = {
  title: "YouTube Growth in 2026: 7 Proven Strategies for Beginners",
  channelTitle: "Creator Lab",
  views: 12_500,
  likes: 310,
  comments: 74,
  engagementRate: 3.07,
  viewsPerHour: 84.5,
  score: 72,
  ageDays: 4,
  tags: ["youtube growth", "creator tips", "channel growth"],
  outlier: 1.4,
};

const priorityRank: Record<CoachAction["priority"], number> = { high: 0, medium: 1, low: 2 };

test("returns four unique, ranked actions with supplied metric evidence", () => {
  const result = buildCoachActions(baseInput);

  assert.equal(result.source, "local");
  assert.equal(result.actions.length, 4);
  assert.equal(new Set(result.actions.map((action) => action.id)).size, 4);
  assert.ok(result.summary.includes("12,500 views"));
  assert.ok(result.summary.includes("3.07% engagement"));
  assert.ok(result.summary.includes("84.5 views/hour"));
  assert.ok(result.summary.includes("72/100"));
  assert.ok(result.actions.every((action) => action.title && action.detail && action.evidence));

  const priorities = result.actions.map((action) => priorityRank[action.priority]);
  assert.deepEqual(priorities, [...priorities].sort((left, right) => left - right));
  const evidence = result.actions.map((action) => action.evidence).join("\n");
  assert.match(evidence, /12,500/);
  assert.match(evidence, /3\.07%/);
  assert.match(evidence, /84\.5/);
  assert.match(evidence, /youtube growth/i);
});

test("low engagement and a slow launch receive high-priority actions", () => {
  const result = buildCoachActions({
    ...baseInput,
    title: "Grow a channel",
    views: 240,
    likes: 1,
    comments: 0,
    engagementRate: 0.42,
    viewsPerHour: 3.5,
    score: 31,
    ageDays: 0.25,
    tags: [],
    outlier: 0.3,
  });

  assert.equal(result.actions.length, 4);
  assert.equal(result.actions[0]?.priority, "high");
  assert.ok(result.actions[0] && result.actions[0].detail.length > 30);
  assert.ok(result.actions.some((action) => action.kind === "engagement" && action.evidence.includes("0.42%")));
  assert.ok(result.actions.some((action) => action.kind === "distribution" && action.evidence.includes("3.5 views/hour")));
  assert.ok(result.actions.some((action) => action.kind === "description" && action.evidence.includes("0 supplied tags")));
});

test("strong metrics still produce concrete packaging and measurement actions", () => {
  const result = buildCoachActions({
    ...baseInput,
    views: 480_000,
    likes: 38_400,
    comments: 2_400,
    engagementRate: 8.5,
    viewsPerHour: 920,
    score: 91,
    ageDays: 12,
    outlier: 3.2,
  });

  assert.equal(result.actions.length, 4);
  assert.ok(result.actions.every((action) => action.detail.length > 30));
  assert.ok(result.actions.some((action) => action.evidence.includes("3.2× supplied outlier")));
  assert.ok(result.actions.some((action) => action.kind === "measurement" || action.kind === "thumbnail"));
});

test("empty and degenerate values stay finite and actionable", () => {
  const result = buildCoachActions({
    title: "   ",
    channelTitle: "",
    views: Number.NaN,
    likes: Number.POSITIVE_INFINITY,
    comments: -20,
    engagementRate: Number.NaN,
    viewsPerHour: Number.NEGATIVE_INFINITY,
    score: 900,
    ageDays: -4,
    tags: ["", "   ", "Growth", "growth"],
    outlier: Number.NaN,
  });

  assert.equal(result.actions.length, 4);
  assert.equal(new Set(result.actions.map((action) => action.id)).size, 4);
  assert.doesNotMatch(JSON.stringify(result), /NaN|Infinity/);
  assert.ok(result.summary.includes("0 views"));
  assert.ok(result.summary.includes("score 100/100"));
  assert.ok(result.actions.every((action) => action.title && action.detail && action.evidence));
  assert.ok(result.actions.every((action) => !/undefined|null/.test(action.evidence)));
});

test("supplied coach text is the summary and numbered lines become ordered actions", () => {
  const coachText = [
    "Coach summary grounded in this snapshot.",
    "1. Pin one specific question about the first result.",
    "2. Share the video in one relevant creator community today.",
    "3) Shorten the title while keeping the main promise.",
    "4. Add chapters that match the actual video sections.",
    "5. This fifth line is outside the four-action result.",
  ].join("\n");
  const result = buildCoachActions({ ...baseInput, coachText });

  assert.equal(result.summary, coachText);
  assert.equal(result.source, "ai");
  assert.equal(result.actions.length, 4);
  assert.deepEqual(result.actions.map((action) => action.detail), [
    "Pin one specific question about the first result.",
    "Share the video in one relevant creator community today.",
    "Shorten the title while keeping the main promise.",
    "Add chapters that match the actual video sections.",
  ]);
  assert.deepEqual(result.actions.map((action) => action.kind), ["engagement", "distribution", "title", "description"]);
  assert.deepEqual(result.actions.map((action) => action.priority), ["high", "medium", "low", "low"]);
  assert.ok(result.actions.every((action) => /\d/.test(action.evidence)));
});

test("partial coach text is filled with deterministic local actions", () => {
  const coachText = "Use the supplied snapshot.\n1. Record the current views and check again in 48 hours.";
  const first = buildCoachActions({ ...baseInput, coachText });
  const second = buildCoachActions({ ...baseInput, coachText });

  assert.deepEqual(first, second);
  assert.equal(first.summary, coachText);
  assert.equal(first.source, "ai");
  assert.equal(first.actions.length, 4);
  assert.equal(first.actions[0]?.detail, "Record the current views and check again in 48 hours.");
  assert.equal(first.actions[0]?.kind, "measurement");
  assert.equal(new Set(first.actions.map((action) => action.id)).size, 4);
});

test("blank coach text uses the deterministic local summary", () => {
  const result = buildCoachActions({ ...baseInput, coachText: "  \n " });
  assert.equal(result.source, "local");
  assert.equal(result.actions.length, 4);
  assert.ok(result.summary.startsWith("Supplied snapshot:"));
  assert.doesNotMatch(result.summary, /private analytics|private data/i);
});

test("local action output is deterministic for identical inputs", () => {
  assert.deepEqual(buildCoachActions(baseInput), buildCoachActions({ ...baseInput, tags: [...baseInput.tags] }));
});
