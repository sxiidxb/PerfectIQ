import assert from "node:assert/strict";
import test from "node:test";
import { analyzeMetadata, countOccurrences } from "../shared/score.ts";

test("occurrence counting is case-insensitive and non-overlapping", () => {
  assert.equal(countOccurrences("aaa", "aa"), 1);
  assert.equal(countOccurrences("Growth growth GROWTH", "growth"), 3);
  assert.equal(countOccurrences("growth", ""), 0);
});

test("complete metadata passes every check", () => {
  const report = analyzeMetadata({
    title: "YouTube Growth in 2026: 7 Proven Strategies for Beginners",
    description:
      "YouTube growth starts with a clear promise. This guide covers seven practical strategies, " +
      "a publishing checklist and ways to measure your progress. Each section includes practical examples, " +
      "a short exercise and a checklist you can apply to your own channel this week. " +
      "You will also learn how to review audience response, spot patterns in your best work and decide which change to test next. Save the checklist for your next upload after publishing.\n\n" +
      "00:00 Introduction\n01:20 Positioning\n04:00 Packaging\n08:30 Analytics\n\n" +
      "Watch next: https://youtube.com/ and subscribe for another creator guide.\n" +
      "#YouTubeGrowth #CreatorTips",
    tags: ["youtube growth", "creator tips", "channel growth", "video strategy", "analytics"],
    keyword: "youtube growth",
  });
  const failed = report.checks.filter((check) => check.status !== "pass");
  assert.deepEqual(failed, []);
  assert.equal(report.score, 100);
  assert.equal(report.grade, "A+");
});

test("empty metadata reports actionable failures", () => {
  const report = analyzeMetadata({ title: "", description: "", tags: [], keyword: "youtube growth" });
  assert.ok(report.score < 30);
  assert.ok(report.checks.some((check) => check.id === "title-length" && check.status === "fail"));
  assert.ok(report.checks.some((check) => check.id === "tags-count" && check.status === "fail"));
  assert.ok(report.checks.some((check) => check.id === "desc-cta" && check.status === "fail"));
});

test("duplicate tags and excessive hashtags are flagged", () => {
  const report = analyzeMetadata({
    title: "7 YouTube Growth Mistakes to Avoid in 2026",
    description: "YouTube growth advice. #growth #creator #tips #youtube #seo",
    tags: ["growth", "Growth", "youtube"],
    keyword: "youtube growth",
  });
  assert.equal(report.checks.find((check) => check.id === "tags-dupes")?.status, "warn");
  assert.equal(report.checks.find((check) => check.id === "hashtags")?.status, "warn");
});
