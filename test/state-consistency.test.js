// State-consistency regressions (2026-12-08 E2E defects 2 + 3):
// the dashboard disagreed with itself about how many drafts were
// posted, an approved-not-posted draft reported posted: true, the
// scheduler tick's unconditional save clobbered a concurrent approve
// (streak 2/10 → 1/10), and overlapping make runs could append the
// same drafts twice. Each test below pins one fix.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { config } from "../src/config.js";
import { defaultBrains } from "../src/brain.js";
import { runDailyPick } from "../src/picks.js";
import { dedupeDrafts } from "../src/store.js";
import { withStateLock } from "../src/state-lock.js";
import { buildDashboard } from "../src/dashboard.js";
import { dashboardInsights } from "../src/muse-ai.js";
import { hasPosted, historyFor } from "../src/lifecycle.js";
import { applyDraftDecision, recordDecision } from "../src/autopilot.js";
import { createCrossPostsForDraft, markScheduledCrossPostsPosted } from "../src/crosspost.js";

const atNoon = new Date(2026, 11, 8, 12, 0);

function freshState(overrides = {}) {
  return {
    picks: [],
    drafts: [],
    approvalsInRow: 0,
    autopilot: false,
    lastRunAt: null,
    posted: [],
    scheduler: { lastPickDate: null, handledPosts: {} },
    ...overrides,
  };
}

// Minimal draft that passes the Muse quality review (hook opens the
// script, captions present, no banned claims) — the same shape the
// scheduler tests use.
function goodDraft(id, status, page = "@financewala") {
  return {
    id,
    pickId: id.replace("draft-", ""),
    page,
    title: `Title ${id}`,
    hook: "Your salary didn't shrink. Your money did.",
    script: "Your salary didn't shrink. Your money did. This is about the salary reel.",
    captions: { lines: [{ start: 0, end: 5, text: "Your salary didn't shrink." }] },
    durationS: 34,
    status,
    history: [{ event: "created", at: "2026-12-08T00:00:00.000Z", detail: "Draft created." }],
  };
}

// --- (a) Dashboard: one source of truth for counts ---

test("dashboard counts agree: byStatus sums == draftsTotal == per-page sums, insights posted == postedDrafts", () => {
  const state = freshState({
    picks: [
      { id: "p1", page: "@financewala", title: "A", score: 5.2, views: 52000, status: "picked" },
      { id: "p2", page: "@financewala", title: "B", score: 3.1, views: 12000, status: "skipped" },
      { id: "p3", page: "@wealthwisdom", title: "C", score: 4.4, views: 44000, status: "picked" },
    ],
    drafts: [
      goodDraft("draft-w", "waiting", "@financewala"),
      goodDraft("draft-a", "approved", "@financewala"),
      goodDraft("draft-p", "posted-now", "@wealthwisdom"),
      goodDraft("draft-r", "rejected", "@wealthwisdom"),
    ],
    // Two simulated-posted cross-post records for the ONE posted-now
    // draft — the old insights added these to the draft count and
    // said "3 posted" while postedDrafts was 1.
    posted: [
      { id: "post-draft-p-instagram", draftId: "draft-p", platform: "instagram", status: "simulated-posted" },
      { id: "post-draft-p-youtube", draftId: "draft-p", platform: "youtube", status: "simulated-posted" },
    ],
  });
  const d = buildDashboard(state, config);

  assert.deepEqual(d.draftsByStatus, { waiting: 1, approved: 1, "posted-now": 1, rejected: 1 });
  const byStatusSum = Object.values(d.draftsByStatus).reduce((a, b) => a + b, 0);
  assert.equal(byStatusSum, d.draftsTotal);
  assert.equal(d.draftsTotal, 4);
  // Per-page draft sums come from the same drafts array (every draft
  // here has a page, so the sums must match exactly).
  const perPageSum = Object.values(d.perPage).reduce((a, pg) => a + pg.drafts, 0);
  assert.equal(perPageSum, d.draftsTotal);
  assert.equal(d.postedDrafts, 1);
  assert.equal(d.postedCrossPosts, 2); // still visible separately
  // The insights "posted" number is the draft count, not drafts +
  // cross-post records.
  const postedInNote = Number(d.insights.match(/(\d+) posted/)?.[1]);
  assert.equal(postedInNote, d.postedDrafts);
  assert.match(d.insights, /1 posted/);
});

test("dashboardInsights counts posted ONLY from postedDrafts, never cross-post records", () => {
  const note = dashboardInsights({
    picksToday: 1,
    draftsByStatus: { waiting: 0, approved: 0, "posted-now": 1, rejected: 0 },
    postedDrafts: 1,
    postedCrossPosts: 2,
    approvalStreak: 0,
    autopilotUnlockStreak: 10,
    autopilot: false,
    perReelViews: [{ title: "Top", score: 5.2 }],
  });
  assert.match(note, /1 posted/);
  assert.doesNotMatch(note, /3 posted/);
});

// --- (b) One "posted" definition ---

test("hasPosted is false after approve-only, true after post-now", async () => {
  const state = freshState();
  await runDailyPick(state, config, defaultBrains());
  const draft = state.drafts[0];
  assert.equal(hasPosted(draft), false);

  // Approve schedules cross-posts — that writes a "cross-posted"
  // event, which used to make hasPosted lie.
  applyDraftDecision(draft, "approve", config.postingTimes, atNoon);
  createCrossPostsForDraft(state, draft, { scheduledFor: draft.scheduledFor, connections: [] });
  assert.equal(draft.status, "approved");
  assert.equal(hasPosted(draft), false);
  assert.ok(historyFor(draft).some((h) => h.event === "cross-posted"));
  assert.ok(!historyFor(draft).some((h) => h.event === "posted"));
});

test("hasPosted is true after post-now, and the double-post guard still holds", async () => {
  const state = freshState();
  await runDailyPick(state, config, defaultBrains());
  const draft = state.drafts[0];
  applyDraftDecision(draft, "post-now", config.postingTimes, atNoon);
  createCrossPostsForDraft(state, draft, { scheduledFor: null, connections: [] });
  assert.equal(hasPosted(draft), true);
  // Both halves of the server's double-post guard fire for this draft:
  // its status is no longer "waiting" AND its history shows a post.
  assert.notEqual(draft.status, "waiting");
  assert.ok(historyFor(draft).some((h) => h.event === "posted"));
});

test("scheduler marking a slot posted makes the draft posted-now (and only then)", async () => {
  const state = freshState();
  await runDailyPick(state, config, defaultBrains());
  const [first, second] = state.drafts;
  // First draft approved for 13:00; second approved then rejected
  // before its slot — the rejected one must NOT become posted-now.
  applyDraftDecision(first, "approve", config.postingTimes, atNoon);
  createCrossPostsForDraft(state, first, { scheduledFor: "13:00", connections: [] });
  applyDraftDecision(second, "approve", config.postingTimes, atNoon);
  createCrossPostsForDraft(state, second, { scheduledFor: "13:00", connections: [] });
  applyDraftDecision(second, "reject", config.postingTimes, atNoon);
  assert.equal(hasPosted(first), false);
  assert.equal(hasPosted(second), false);

  const marked = markScheduledCrossPostsPosted(state, "13:00");
  assert.equal(marked.length, 4);
  assert.equal(first.status, "posted-now");
  assert.equal(hasPosted(first), true);
  assert.ok(historyFor(first).some((h) => h.event === "posted" && /13:00/.test(h.detail ?? "")));
  assert.equal(second.status, "rejected");
  assert.equal(hasPosted(second), false);
  // And the dashboard now agrees: the first draft counts as posted.
  const d = buildDashboard(state, config);
  assert.equal(d.postedDrafts, 1);
  assert.equal(Number(d.insights.match(/(\d+) posted/)?.[1]), 1);
});

// --- (c) Overlapping make runs never duplicate drafts ---

test("two runDailyPick calls from the same loaded state never produce duplicate draft ids", async () => {
  const empty = freshState();
  // First-boot make + scheduler tick at 1s + manual run all loaded
  // this same snapshot before any of them saved.
  const run1 = JSON.parse(JSON.stringify(empty));
  const run2 = JSON.parse(JSON.stringify(empty));
  await runDailyPick(run1, config, defaultBrains());
  await runDailyPick(run2, config, defaultBrains());
  assert.equal(run1.drafts.length, 3);
  assert.equal(run2.drafts.length, 3);
  assert.deepEqual(
    run1.drafts.map((d) => d.id).sort(),
    run2.drafts.map((d) => d.id).sort(),
  );
  // Merge as the worst case would (both saves landing): loadState's
  // dedupe keeps the first occurrence of each id.
  const merged = { ...empty, drafts: [...run1.drafts, ...run2.drafts] };
  dedupeDrafts(merged);
  assert.equal(merged.drafts.length, 3);
  assert.equal(new Set(merged.drafts.map((d) => d.id)).size, 3);
});

test("runDailyPick twice on the same state object adds nothing the second time", async () => {
  const state = freshState();
  await runDailyPick(state, config, defaultBrains());
  assert.equal(state.drafts.length, 3);
  await runDailyPick(state, config, defaultBrains());
  assert.equal(state.drafts.length, 3);
  assert.equal(new Set(state.drafts.map((d) => d.id)).size, 3);
});

test("dedupeDrafts drops later duplicates, keeps the first occurrence and order", () => {
  const a = goodDraft("draft-a", "waiting");
  const b = goodDraft("draft-b", "waiting");
  const dup = { ...goodDraft("draft-a", "approved"), title: "stale copy" };
  const state = { drafts: [a, b, dup] };
  dedupeDrafts(state);
  assert.deepEqual(state.drafts.map((d) => d.id), ["draft-a", "draft-b"]);
  assert.equal(state.drafts[0].status, "waiting"); // first occurrence kept
});

// --- (d) Approval streak ---

test("streak: approve +1, approve again +1, reject resets to 0", () => {
  const state = freshState();
  assert.equal(recordDecision(state, true), 1);
  assert.equal(state.approvalsInRow, 1);
  assert.equal(recordDecision(state, true), 2);
  assert.equal(state.approvalsInRow, 2);
  assert.equal(recordDecision(state, false), 0);
  assert.equal(state.approvalsInRow, 0);
  assert.equal(state.autopilot, false); // a rejection switches autopilot off
});

test("streak survives the full approve flow for two drafts, then a reject resets it", async () => {
  const state = freshState();
  await runDailyPick(state, config, defaultBrains());
  const [first, second, third] = state.drafts;
  applyDraftDecision(first, "approve", config.postingTimes, atNoon);
  recordDecision(state, true);
  applyDraftDecision(second, "post-now", config.postingTimes, atNoon);
  recordDecision(state, true);
  assert.equal(state.approvalsInRow, 2);
  applyDraftDecision(third, "reject", config.postingTimes, atNoon);
  recordDecision(state, false);
  assert.equal(state.approvalsInRow, 0);
});

// --- (e) The lock + dirty tick: no stale snapshot overwrites a newer one ---

test("withStateLock serializes writers: the second sees the first's save", async () => {
  let disk = 0;
  const order = [];
  const inc = async (n) => {
    await withStateLock(async () => {
      const seen = disk;
      await new Promise((r) => setTimeout(r, 5)); // yield mid-mutation
      disk = seen + 1;
      order.push(n);
    });
  };
  await Promise.all([inc(1), inc(2)]);
  assert.equal(disk, 2); // without the lock both would read 0 and write 1
  assert.deepEqual(order, [1, 2]);
});

test("withStateLock keeps the chain alive after a failing step", async () => {
  let ran = 0;
  await assert.rejects(
    withStateLock(async () => {
      throw new Error("boom");
    }),
    /boom/,
  );
  await withStateLock(async () => {
    ran += 1;
  });
  assert.equal(ran, 1);
});

test("tick-then-POST interleave through the lock: a no-op tick never clobbers an approval", async () => {
  // Fake disk + the server's load/mutate/save shape.
  let disk = freshState({ approvalsInRow: 1 });
  let saves = 0;
  const load = () => JSON.parse(JSON.stringify(disk));
  const save = (s) => {
    disk = JSON.parse(JSON.stringify(s));
    saves += 1;
  };
  // A tick that changes nothing: load, JSON-compare, skip the save.
  const noOpTick = () =>
    withStateLock(async () => {
      const tickState = load();
      const before = JSON.stringify(tickState);
      // ...runSchedulerTick would run here; it changes nothing...
      if (JSON.stringify(tickState) !== before) save(tickState);
    });
  // An approve POST: load, increment the streak, save.
  const approve = () =>
    withStateLock(async () => {
      const s = load();
      recordDecision(s, true);
      save(s);
    });

  // Approve first, then the tick: the tick loads the post-approval
  // state and, changing nothing, does not save.
  await Promise.all([approve(), noOpTick()]);
  assert.equal(disk.approvalsInRow, 2);
  assert.equal(saves, 1); // only the approve saved

  // Tick first, then the approve: same result.
  saves = 0;
  await Promise.all([noOpTick(), approve()]);
  assert.equal(disk.approvalsInRow, 3);
  assert.equal(saves, 1);

  // Control — the OLD pattern, no lock and an unconditional tick save:
  // tick loads (streak 3), approve loads + saves (4), tick saves its
  // stale snapshot (3). This is the 2/10 → 1/10 bug.
  disk = freshState({ approvalsInRow: 3 });
  const staleTickState = load();
  const postState = load();
  recordDecision(postState, true);
  save(postState);
  save(staleTickState);
  assert.equal(disk.approvalsInRow, 3); // the increment is lost
});

// --- Wiring: the server actually uses the lock and the dirty check ---

test("server.js routes mutations and the tick through the state lock, and the tick saves only on change", () => {
  const src = readFileSync(new URL("../src/server.js", import.meta.url), "utf8");
  assert.match(src, /import \{ withStateLock \} from "\.\/state-lock\.js"/);
  assert.match(src, /if \(req\.method === "POST" \|\| req\.method === "PATCH"\) \{\s*return withStateLock\(\(\) => handleRequest\(req, res, url\)\);/);
  assert.match(src, /const tick = \(\) =>\s*withStateLock\(async \(\) => \{/);
  assert.match(src, /if \(JSON\.stringify\(tickState\) !== before\) saveState\(tickState\);/);
  // Render completion callbacks go through the lock too.
  assert.match(src, /\.then\(\(result\) =>\s*withStateLock\(\(\) => \{/);
  assert.match(src, /\.catch\(\(err\) =>\s*withStateLock\(\(\) => \{/);
  // The first-boot make runs inside the lock as well.
  assert.match(src, /await withStateLock\(async \(\) => \{\s*const bootState = loadState\(\);/);
});

test("dashboard.js exposes draftsTotal from the same drafts array as draftsByStatus and perPage", () => {
  const src = readFileSync(new URL("../src/dashboard.js", import.meta.url), "utf8");
  assert.match(src, /draftsTotal: drafts\.length/);
  assert.match(src, /for \(const d of drafts\) \{\s*if \(d\.status in draftsByStatus\)/);
});

test("loadDashboard shows the draft total from the payload", () => {
  const src = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");
  assert.match(src, /\$\{d\.draftsTotal \?\? 0\}<\/strong> drafts/);
});
