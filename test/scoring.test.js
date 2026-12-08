import test from "node:test";
import assert from "node:assert/strict";
import { median, scoreReel, pickReels } from "../src/scoring.js";
import { canUnlockAutopilot, recordDecision, toggleAutopilot } from "../src/autopilot.js";

test("median ignores one viral outlier", () => {
  assert.equal(median([9000, 10000, 11000, 9500, 10500]), 10000);
});

test("score is views divided by usual views, one decimal", () => {
  assert.equal(scoreReel({ views: 52000 }, 10000), 5.2);
  assert.equal(scoreReel({ views: 11000 }, 10000), 1.1);
  assert.equal(scoreReel({ views: 1000 }, 0), 0);
});

test("Katran example: 5.2x/4.4x/3.8x picked, 1.1x skipped", () => {
  const pages = [{
    handle: "@financewala",
    recentViews: [9000, 10000, 11000, 9500, 10500, 12000, 8000, 10000],
    reels: [
      { id: "a", title: "salary", format: "Explainer", durationS: 34, hook: "", views: 52000 },
      { id: "b", title: "50/30/20", format: "List", durationS: 28, hook: "", views: 44000 },
      { id: "c", title: "100-a-day", format: "Story", durationS: 41, hook: "", views: 38000 },
      { id: "d", title: "budget apps", format: "Explainer", durationS: 36, hook: "", views: 11000 },
    ],
  }];
  const out = pickReels(pages, { threshold: 3.0, limit: 3 });
  assert.deepEqual(out.filter((r) => r.status === "picked").map((r) => r.score), [5.2, 4.4, 3.8]);
  assert.equal(out.find((r) => r.id.endsWith(":d")).status, "skipped");
});

test("autopilot locks until 10 approvals in a row, one rejection resets it", () => {
  const state = { approvalsInRow: 9, autopilot: false };
  assert.equal(canUnlockAutopilot(state, 10), false);
  assert.equal(toggleAutopilot(state, 10).ok, false);
  recordDecision(state, true);
  assert.equal(toggleAutopilot(state, 10).ok, true);
  recordDecision(state, false);
  assert.equal(state.approvalsInRow, 0);
  assert.equal(state.autopilot, false);
});
