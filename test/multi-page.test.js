import test from "node:test";
import assert from "node:assert/strict";
import { buildDashboard } from "../src/dashboard.js";
import { runDailyPick } from "../src/picks.js";
import { defaultBrains } from "../src/brain.js";
import { buildCaptionPlan, ensureHookFirstPlan, hookInFirstSeconds } from "../src/captions.js";
import { regenerateDraft } from "../src/draft-repair.js";
import { config } from "../src/config.js";

// --- Dashboard: per-page counts ---

test("dashboard reports per-page picks and drafts", () => {
  const state = {
    picks: [
      { id: "p1", page: "@financewala", status: "picked" },
      { id: "p2", page: "@financewala", status: "skipped" },
      { id: "p3", page: "@moneymind", status: "picked" },
      { id: "p4", page: "@wealthwisdom", status: "picked" },
    ],
    drafts: [
      { id: "d1", page: "@financewala", status: "waiting" },
      { id: "d2", page: "@financewala", status: "approved" },
      { id: "d3", page: "@moneymind", status: "rejected" },
      { id: "d4", page: "@wealthwisdom", status: "posted-now" },
    ],
    posted: [],
    approvalsInRow: 0,
    autopilot: false,
    lastRunAt: null,
  };
  const dash = buildDashboard(state, config);
  assert.deepEqual(dash.perPage["@financewala"], {
    page: "@financewala",
    picks: 2,
    picked: 1,
    drafts: 2,
    waiting: 1,
    approved: 1,
    posted: 0,
    rejected: 0,
  });
  assert.deepEqual(dash.perPage["@moneymind"], {
    page: "@moneymind",
    picks: 1,
    picked: 1,
    drafts: 1,
    waiting: 0,
    approved: 0,
    posted: 0,
    rejected: 1,
  });
  assert.equal(dash.perPage["@wealthwisdom"].posted, 1);
  assert.equal(dash.perPage["@wealthwisdom"].picks, 1);
  // Existing totals are unchanged by the per-page breakdown.
  assert.equal(dash.picksToday, 3);
  assert.equal(dash.draftsTotal, 4);
});

test("dashboard with no picks or drafts reports an empty per-page map", () => {
  const dash = buildDashboard({ picks: [], drafts: [], posted: [] }, config);
  assert.deepEqual(dash.perPage, {});
});

// --- Multi-page: picks stay on their own page ---

test("a pick from @moneymind never becomes a @financewala draft", async () => {
  const state = { picks: [], drafts: [], approvalsInRow: 0, autopilot: false, lastRunAt: null };
  // Lift the daily limit so every fixture pick becomes a draft.
  const { picks, newDrafts } = await runDailyPick(
    state,
    { ...config, collector: "fixture", picksPerDay: 10 },
    defaultBrains(),
  );
  assert.equal(newDrafts.length, 8, "all eight fixture picks at/above 3.0x become drafts (finance 4, tech 2, fitness 2)");
  for (const d of newDrafts) {
    const pick = picks.find((p) => p.id === d.pickId);
    assert.ok(pick, `draft ${d.id} has a matching pick`);
    assert.equal(d.page, pick.page, `draft page follows its pick's page (${d.page})`);
    assert.ok(d.pickId.startsWith(`${d.page}:`), "pick id is namespaced by its page");
  }
  const moneymindDrafts = newDrafts.filter((d) => d.page === "@moneymind");
  assert.equal(moneymindDrafts.length, 1);
  assert.equal(moneymindDrafts[0].pickId, "@moneymind:emisip");
  assert.equal(newDrafts.filter((d) => d.page === "@financewala").length, 3);
  assert.equal(newDrafts.filter((d) => d.page === "@techbytes").length, 2);
  assert.equal(newDrafts.filter((d) => d.page === "@fitfuel").length, 2);
});

test("multi-page picks stay separate across sources too", async () => {
  const state = { picks: [], drafts: [], approvalsInRow: 0, autopilot: false, lastRunAt: null };
  const { picks, newDrafts } = await runDailyPick(state, { ...config, picksPerDay: 10 }, defaultBrains());
  const pages = [...new Set(picks.map((p) => p.page))];
  assert.ok(pages.length >= 6, `picks span pages, got: ${pages.join(", ")}`);
  for (const d of newDrafts) {
    const pick = picks.find((p) => p.id === d.pickId);
    assert.equal(d.page, pick.page);
    assert.equal(d.source, pick.source);
  }
});

// --- Hooks and captions in your style ---

test("every fixture draft's hook appears in the first 6 seconds of its caption plan", async () => {
  const state = { picks: [], drafts: [], approvalsInRow: 0, autopilot: false, lastRunAt: null };
  const { newDrafts } = await runDailyPick(
    state,
    { ...config, collector: "fixture", picksPerDay: 10 },
    defaultBrains(),
  );
  assert.ok(newDrafts.length > 0);
  for (const d of newDrafts) {
    assert.equal(d.captions.lines[0].start, 0);
    assert.ok(
      hookInFirstSeconds(d.captions, d.hook),
      `hook "${d.hook}" must be in the first 6s of ${d.id}`,
    );
    // The hook is literally the first caption line.
    assert.ok(d.captions.lines[0].text.startsWith(d.hook.split(" ")[0]));
  }
});

test("hookInFirstSeconds: a plan built from a script without the hook fails the check", () => {
  const text = "one two three four five six seven eight nine ten eleven twelve";
  const noHook = buildCaptionPlan({ text }, 20);
  assert.equal(noHook.hook, "");
  assert.equal(hookInFirstSeconds(noHook, ""), false);
  assert.equal(hookInFirstSeconds(noHook, "A hook that is nowhere in the script."), false);

  // A script whose hook field names a hook that is not in the text.
  const mismatch = buildCaptionPlan({ hook: "Missing hook entirely.", text }, 20);
  assert.equal(hookInFirstSeconds(mismatch, "Missing hook entirely."), false);
});

test("hookInFirstSeconds: a plan whose hook opens the script passes", () => {
  const plan = buildCaptionPlan(
    { hook: "Your salary didn't shrink.", text: "Your salary didn't shrink. Your money did. This is about the salary reel and the numbers behind it." },
    34,
  );
  assert.equal(hookInFirstSeconds(plan, "Your salary didn't shrink."), true);
});

test("buildCaptionPlan compresses a long hook to fit the first 6 seconds", () => {
  const hook = "One two three four five six seven eight nine ten eleven twelve.";
  const text = `${hook} And then the rest of the script keeps going with many more words to fill a whole minute of talking.`;
  const plan = buildCaptionPlan({ hook, text }, 60);
  assert.equal(hookInFirstSeconds(plan, hook), true, "all 12 hook words land inside 0–6s");
  assert.equal(plan.lines.at(-1).end, 60, "plan still covers the whole reel");
  assert.equal(plan.lines.map((l) => l.text).join(" "), text, "line text is unchanged, only timing moved");
  assert.ok(plan.lines.every((l) => l.text.split(" ").length <= 5), "lines stay short");
  assert.ok(plan.lines.every((l) => l.end > l.start), "every line has positive duration");
});

test("ensureHookFirstPlan repairs a script that does not open with its hook", () => {
  const plan = ensureHookFirstPlan(
    { hook: "Your salary didn't shrink.", text: "This is about the salary reel and nothing else here." },
    30,
  );
  assert.equal(hookInFirstSeconds(plan, "Your salary didn't shrink."), true);
  assert.ok(plan.lines[0].text.startsWith("Your salary"));
});

test("regenerateDraft rebuilds a caption plan that passes the hook check", () => {
  const stale = {
    id: "draft-@financewala:salary",
    pickId: "@financewala:salary",
    page: "@financewala",
    title: "Why your salary feels smaller every year",
    shape: "Explainer",
    durationS: 34,
    hook: "Your salary didn't shrink. Your money did.",
    score: 5.2,
    status: "waiting",
    history: [{ event: "created", at: "2026-12-08T00:00:00.000Z" }],
  };
  const result = regenerateDraft(stale, defaultBrains());
  assert.equal(result.regenerated, true);
  assert.equal(hookInFirstSeconds(stale.captions, stale.hook), true);
  assert.equal(stale.captions.lines[0].start, 0);
});
