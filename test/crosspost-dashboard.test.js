import test from "node:test";
import assert from "node:assert/strict";
import { config } from "../src/config.js";
import { defaultBrains } from "../src/brain.js";
import { runDailyPick } from "../src/picks.js";
import { applyDraftDecision, approveNextAtPostingTime } from "../src/autopilot.js";
import { createCrossPostsForDraft, markScheduledCrossPostsPosted } from "../src/crosspost.js";
import { buildDashboard } from "../src/dashboard.js";
import { addHistory, hasPosted, historyFor } from "../src/lifecycle.js";
import { addConnection, pauseConnection } from "../src/connections.js";
import { runSchedulerTick } from "../src/scheduler.js";

const atNoon = new Date(2026, 11, 8, 12, 0);

async function freshDrafts() {
  const state = { picks: [], drafts: [], approvalsInRow: 0, autopilot: false, lastRunAt: null, posted: [] };
  await runDailyPick(state, config, defaultBrains());
  return state;
}

// --- Cross-posting ---

test("post-now creates a simulated cross-post record for BOTH platforms", async () => {
  const state = await freshDrafts();
  const draft = state.drafts[0];
  applyDraftDecision(draft, "post-now", config.postingTimes, atNoon);
  const records = createCrossPostsForDraft(state, draft, { scheduledFor: null, connections: [] });
  assert.equal(records.length, 2);
  assert.deepEqual(records.map((r) => r.platform).sort(), ["instagram", "youtube"]);
  for (const r of records) {
    assert.equal(r.status, "simulated-posted");
    assert.equal(r.simulated, true);
    assert.ok(r.postedAt);
    assert.equal(r.draftId, draft.id);
    // Each platform gets its own Muse copy.
    assert.ok(r.copy.caption || r.copy.description);
  }
  assert.equal(state.posted.length, 2);
  // Idempotent: creating again for the same draft adds nothing.
  assert.equal(createCrossPostsForDraft(state, draft, { scheduledFor: null, connections: [] }).length, 2);
  assert.equal(state.posted.length, 2);
});

test("approve creates SCHEDULED cross-posts; the scheduler marks them posted at the slot", async () => {
  const state = await freshDrafts();
  const draft = state.drafts[0];
  applyDraftDecision(draft, "approve", config.postingTimes, atNoon);
  assert.equal(draft.scheduledFor, "13:00");
  const records = createCrossPostsForDraft(state, draft, { scheduledFor: draft.scheduledFor, connections: [] });
  assert.ok(records.every((r) => r.status === "scheduled"));
  assert.ok(records.every((r) => r.scheduledFor === "13:00"));
  assert.ok(records.every((r) => r.postedAt === null));

  // A record scheduled for another time is NOT marked posted.
  assert.equal(markScheduledCrossPostsPosted(state, "19:30").length, 0);
  const marked = markScheduledCrossPostsPosted(state, "13:00");
  assert.equal(marked.length, 2);
  assert.ok(marked.every((r) => r.status === "simulated-posted"));
  assert.ok(marked.every((r) => r.postedAt));
});

test("a paused connection is skipped visibly; a connected one still posts", async () => {
  const state = await freshDrafts();
  const { list } = addConnection([], { platform: "instagram", niche: "finance", accountName: "@a" });
  pauseConnection(list, "conn-instagram-finance");
  const draft = state.drafts[0];
  applyDraftDecision(draft, "post-now", config.postingTimes, atNoon);
  const records = createCrossPostsForDraft(state, draft, { scheduledFor: null, connections: list });
  const ig = records.find((r) => r.platform === "instagram");
  const yt = records.find((r) => r.platform === "youtube");
  assert.equal(ig.status, "skipped");
  assert.match(ig.reason, /paused/);
  assert.equal(yt.status, "simulated-posted");
});

test("autopilot approval creates scheduled cross-posts — and refuses when all connections are paused", async () => {
  const state = await freshDrafts();
  state.autopilot = true;
  state.approvalsInRow = 10;
  const { list } = addConnection([], { platform: "instagram", accountName: "@a" });
  const both = addConnection(list, { platform: "youtube", accountName: "Chan" }).list;
  pauseConnection(both, "conn-instagram-general");
  pauseConnection(both, "conn-youtube-general");
  const refused = approveNextAtPostingTime(state, config.postingTimes, atNoon, both);
  assert.equal(refused.ok, false);
  assert.match(refused.reason, /nowhere to post/);
  assert.equal(state.drafts[0].status, "waiting");

  const allowed = approveNextAtPostingTime(state, config.postingTimes, atNoon, []);
  assert.equal(allowed.ok, true);
  const records = createCrossPostsForDraft(state, allowed.draft, { scheduledFor: allowed.scheduledFor, connections: [] });
  assert.ok(records.every((r) => r.status === "scheduled"));
});

test("autopilot skips a draft that fails quality review and approves the next passing one", async () => {
  const state = await freshDrafts();
  state.autopilot = true;
  state.approvalsInRow = 10;
  // First draft now claims a million — unverified, so it must be skipped.
  state.drafts[0].script = `${state.drafts[0].hook} First to a million wins.`;
  state.drafts[0].title = "First to a million";
  const res = approveNextAtPostingTime(state, config.postingTimes, atNoon, []);
  assert.equal(res.ok, true);
  assert.equal(res.draft.id, state.drafts[1].id); // second draft, not the failing first
  assert.equal(state.drafts[0].status, "waiting");
  assert.equal(state.drafts[1].status, "approved");
});

// --- Dashboard ---

test("dashboard counts come from a known state, views are labelled example", async () => {
  const state = await freshDrafts();
  const draft = state.drafts[0];
  applyDraftDecision(draft, "post-now", config.postingTimes, atNoon);
  createCrossPostsForDraft(state, draft, { scheduledFor: null, connections: [] });
  const d = buildDashboard(state, config);
  assert.equal(d.picksToday, 9);
  assert.equal(d.picksSkipped, 20); // multi-niche run: 29 reels scored, 9 picked
  assert.deepEqual(d.draftsByStatus, { waiting: 8, approved: 0, "posted-now": 1, rejected: 0 });
  assert.equal(d.postedCrossPosts, 2);
  assert.equal(d.draftsTotal, 9);
  assert.equal(d.example, true);
  assert.equal(d.perReelViews.length, 29); // one per scored reel, all four example sources
  assert.ok(d.perReelViews.every((r) => r.example === true));
  assert.equal(d.perReelViews[0].views, 52000); // fixture example views
  assert.match(d.insights, /9 picks today/);
  assert.match(d.insights, /No approval streak yet/);
});

// --- Lifecycle + double-post guard ---

test("lifecycle history records created → posted, and hasPosted blocks a second post", async () => {
  const state = await freshDrafts();
  const draft = state.drafts[0];
  assert.deepEqual(historyFor(draft).map((h) => h.event), ["created"]);
  assert.equal(hasPosted(draft), false);
  applyDraftDecision(draft, "post-now", config.postingTimes, atNoon);
  createCrossPostsForDraft(state, draft, { scheduledFor: null, connections: [] });
  assert.deepEqual(historyFor(draft).map((h) => h.event), ["created", "posted", "cross-posted"]);
  assert.equal(hasPosted(draft), true);
  // The history is append-only and timestamped.
  assert.ok(historyFor(draft).every((h) => typeof h.at === "string"));
});

test("lifecycle records rejection and autopilot approval with their own events", async () => {
  const state = await freshDrafts();
  state.autopilot = true;
  state.approvalsInRow = 10;
  applyDraftDecision(state.drafts[0], "reject", config.postingTimes, atNoon);
  assert.deepEqual(historyFor(state.drafts[0]).map((h) => h.event), ["created", "rejected"]);

  const res = approveNextAtPostingTime(state, config.postingTimes, atNoon, []);
  assert.equal(res.ok, true);
  assert.deepEqual(historyFor(res.draft).map((h) => h.event), ["created", "approved", "autopilot-approved"]);
  assert.throws(() => addHistory(res.draft, "teleported"), /Unknown lifecycle event/);
});

test("scheduler tick marks scheduled cross-posts posted at their slot", async () => {
  const state = await freshDrafts();
  state.autopilot = true;
  state.approvalsInRow = 10;
  state.lastRunAt = new Date(2026, 11, 8, 6, 30).toISOString(); // pick already ran today
  // Approve draft 0 for 13:00 ahead of the tick (as the API would).
  const first = state.drafts[0];
  applyDraftDecision(first, "approve", config.postingTimes, atNoon);
  createCrossPostsForDraft(state, first, { scheduledFor: "13:00", connections: [] });
  const noMake = async () => ({ newDrafts: [] });
  const summary = await runSchedulerTick(state, config, new Date(2026, 11, 8, 13, 1), {
    make: noMake,
    approveNext: approveNextAtPostingTime,
    connections: [],
  });
  assert.deepEqual(summary.dueSlots, ["13:00"]);
  // The 13:00 records went live, and the tick also approved the next
  // waiting draft (for 19:30) with its own scheduled records.
  const firstPosts = state.posted.filter((r) => r.draftId === first.id);
  assert.ok(firstPosts.every((r) => r.status === "simulated-posted"));
  assert.equal(summary.approvals[0].postedNow.length, 2);
  assert.equal(summary.approvals[0].ok, true);
});
