import assert from "node:assert/strict";
import test from "node:test";
import { estMonthlyRevenue, estRevenue } from "../shared/estimate.ts";

const NOW = Date.parse("2026-11-29T12:00:00.000Z");
const DAY = 86_400_000;

test("monthly revenue uses only the trailing 28-day upload sample", () => {
  const uploads = [
    { views: 28_000, publishedAt: new Date(NOW - 14 * DAY).toISOString() },
    { views: 1_000_000, publishedAt: new Date(NOW - 60 * DAY).toISOString() },
    { views: 500_000, publishedAt: new Date(NOW + DAY).toISOString() },
  ];
  assert.ok(Math.abs(estMonthlyRevenue(uploads, NOW) - estRevenue(30_000)) < 1e-9);
  assert.equal(estMonthlyRevenue([], NOW), 0);
});
