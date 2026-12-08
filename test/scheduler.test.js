import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { config } from "../src/config.js";
import { defaultBrains } from "../src/brain.js";
import { runDailyPick } from "../src/picks.js";
import { runMake } from "../src/make-flow.js";
import { approveNextAtPostingTime } from "../src/autopilot.js";
import {
  isPickDue,
  duePostingTimes,
  runSchedulerTick,
  maybeFirstBootMake,
  postDueWindowMs,
  dayKey,
} from "../src/scheduler.js";

// Fake times are local (new Date(y, m, d, h, min)) — posting times and
// the pick time are local times, matching the scheduler's dayKey.
const at = (h, m = 0, s = 0) => new Date(2026, 11, 8, h, m, s);
const yesterday = (h, m = 0) => new Date(2026, 11, 7, h, m);

function freshState(overrides = {}) {
  return {
    picks: [],
    drafts: [],
    approvalsInRow: 0,
    autopilot: false,
    lastRunAt: null,
    scheduler: { lastPickDate: null, handledPosts: {} },
    ...overrides,
  };
}

// --- Daily pick: due / not due / no double-fire ---

test("pick is due after 06:00 when it never ran", () => {
  assert.equal(config.dailyPickTime, "06:00");
  assert.equal(isPickDue(freshState(), config, at(6, 0)), true);
  assert.equal(isPickDue(freshState(), config, at(7, 30)), true);
});

test("pick is not due before the daily pick time", () => {
  assert.equal(isPickDue(freshState(), config, at(5, 59)), false);
  assert.equal(isPickDue(freshState(), config, at(0, 30)), false);
});

test("pick is not due twice in one day (lastRunAt today at/after 06:00)", () => {
  const state = freshState({ lastRunAt: at(6, 30).toISOString() });
  assert.equal(isPickDue(state, config, at(7, 0)), false);
  assert.equal(isPickDue(state, config, at(23, 59)), false);
});

test("pick is due again the next day, and a run before 06:00 does not count", () => {
  const ranYesterday = freshState({ lastRunAt: yesterday(19, 0).toISOString() });
  assert.equal(isPickDue(ranYesterday, config, at(7, 0)), true);
  // A manual run at 05:30 today happened before the pick time, so the
  // daily pick is still due at 07:00.
  const ranEarly = freshState({ lastRunAt: at(5, 30).toISOString() });
  assert.equal(isPickDue(ranEarly, config, at(7, 0)), true);
});

test("pick is not due twice in one day (scheduler lastPickDate record)", () => {
  const state = freshState({ scheduler: { lastPickDate: dayKey(at(7, 0)), handledPosts: {} } });
  assert.equal(isPickDue(state, config, at(7, 0)), false);
});

test("isPickDue works on old state files with no scheduler field", () => {
  const state = freshState();
  delete state.scheduler;
  assert.equal(isPickDue(state, config, at(7, 0)), true);
});

// --- Posting times: due window + no double-fire ---

test("posting due window is one check interval + 5 minutes of grace", () => {
  assert.equal(postDueWindowMs(config), config.schedulerIntervalMs + 5 * 60 * 1000);
  assert.equal(postDueWindowMs(config), 360000);
});

test("a posting time is due just after the slot, not before or hours later", () => {
  const state = freshState();
  assert.deepEqual(duePostingTimes(state, config, at(12, 59)).map((d) => d.time), []);
  assert.deepEqual(duePostingTimes(state, config, at(13, 0)).map((d) => d.time), ["13:00"]);
  assert.deepEqual(duePostingTimes(state, config, at(13, 5, 59)).map((d) => d.time), ["13:00"]);
  // 6 minutes after the slot the window has closed — a server restarted
  // hours later must not approve a draft for this long-past slot.
  assert.deepEqual(duePostingTimes(state, config, at(13, 6, 1)).map((d) => d.time), []);
  assert.deepEqual(duePostingTimes(state, config, at(19, 30)).map((d) => d.time), ["19:30"]);
  assert.deepEqual(duePostingTimes(state, config, at(20, 0)).map((d) => d.time), []);
});

test("a handled posting slot is never due again the same day", () => {
  const state = freshState({
    scheduler: { lastPickDate: null, handledPosts: { "2026-12-08T13:00": true } },
  });
  assert.deepEqual(duePostingTimes(state, config, at(13, 1)).map((d) => d.time), []);
});

// --- Tick: pick once, approvals at posting times, autopilot gate ---

test("tick runs the daily pick once, then not again the same day", async () => {
  const state = freshState();
  let makeCalls = 0;
  const fakeMake = async () => {
    makeCalls += 1;
    return { newDrafts: [{ id: "d1" }] };
  };
  const first = await runSchedulerTick(state, config, at(7, 0), { make: fakeMake });
  assert.equal(first.picked, true);
  assert.equal(first.newDrafts, 1);
  assert.equal(makeCalls, 1);
  assert.equal(state.scheduler.lastPickDate, "2026-12-08");
  const second = await runSchedulerTick(state, config, at(8, 0), { make: fakeMake });
  assert.equal(second.picked, false);
  assert.equal(makeCalls, 1);
});

test("tick at a posting time approves when autopilot is on, does nothing when off", async () => {
  // Realistic waiting drafts: hook opens the script, captions
  // present, no banned claims — so they pass the Muse quality review
  // (a failing draft would be skipped by autopilot).
  const waiting = () => ({
    id: "a",
    status: "waiting",
    title: "First",
    hook: "Your salary didn't shrink. Your money did.",
    script: "Your salary didn't shrink. Your money did. This is about the salary reel.",
    captions: { lines: [{ start: 0, end: 5, text: "Your salary didn't shrink." }] },
    durationS: 34,
  });
  const noMake = async () => ({ newDrafts: [] });

  const on = freshState({
    drafts: [waiting(), { ...waiting(), id: "b", title: "Second" }],
    approvalsInRow: 10,
    autopilot: true,
    lastRunAt: at(6, 30).toISOString(), // pick already ran today
  });
  const resOn = await runSchedulerTick(on, config, at(13, 1), {
    make: noMake,
    approveNext: approveNextAtPostingTime,
    connections: [],
  });
  assert.deepEqual(resOn.dueSlots, ["13:00"]);
  assert.equal(resOn.approvals[0].ok, true);
  assert.equal(resOn.approvals[0].draftId, "a");
  assert.equal(on.drafts[0].status, "approved");
  assert.equal(on.drafts[0].approvedBy, "autopilot");
  assert.equal(on.approvalsInRow, 11);
  assert.equal(on.drafts[1].status, "waiting");
  assert.equal(on.scheduler.handledPosts["2026-12-08T13:00"], true);
  // Same slot again inside the window: not handled twice.
  const again = await runSchedulerTick(on, config, at(13, 2), {
    make: noMake,
    approveNext: approveNextAtPostingTime,
    connections: [],
  });
  assert.deepEqual(again.dueSlots, []);
  assert.equal(on.drafts[1].status, "waiting");

  const off = freshState({
    drafts: [waiting()],
    approvalsInRow: 10,
    autopilot: false,
    lastRunAt: at(6, 30).toISOString(),
  });
  let approveCalls = 0;
  const resOff = await runSchedulerTick(off, config, at(13, 1), {
    make: noMake,
    approveNext: (...args) => {
      approveCalls += 1;
      return approveNextAtPostingTime(...args);
    },
    connections: [],
  });
  assert.deepEqual(resOff.dueSlots, ["13:00"]);
  assert.equal(resOff.approvals[0].ok, false);
  assert.equal(approveCalls, 0);
  assert.equal(off.drafts[0].status, "waiting");
  // The slot is still marked handled when autopilot is off — it passed.
  assert.equal(off.scheduler.handledPosts["2026-12-08T13:00"], true);
});

test("tick prunes handled-post records from earlier days", async () => {
  const state = freshState({
    lastRunAt: at(6, 30).toISOString(),
    scheduler: { lastPickDate: null, handledPosts: { "2026-12-07T13:00": true } },
  });
  await runSchedulerTick(state, config, at(7, 0), { make: async () => ({ newDrafts: [] }) });
  assert.deepEqual(state.scheduler.handledPosts, {});
});

// --- First boot ---

test("first boot runs make only when there are no picks and no drafts", async () => {
  let calls = 0;
  const fakeMake = async () => {
    calls += 1;
    return { newDrafts: [{ id: "d1" }, { id: "d2" }] };
  };
  const empty = freshState();
  const ran = await maybeFirstBootMake(empty, config, fakeMake);
  assert.equal(ran.ran, true);
  assert.equal(ran.newDrafts, 2);
  assert.equal(calls, 1);

  const withDrafts = freshState({ drafts: [{ id: "d1", status: "waiting" }] });
  assert.deepEqual(await maybeFirstBootMake(withDrafts, config, fakeMake), { ran: false, newDrafts: 0 });
  const withPicks = freshState({ picks: [{ id: "p1", status: "picked" }] });
  assert.deepEqual(await maybeFirstBootMake(withPicks, config, fakeMake), { ran: false, newDrafts: 0 });
  assert.equal(calls, 1);
});

// --- CLI and server share the same make function ---

test("runMake produces drafts identical in shape to the server's /api/picks/run path", async () => {
  const brains = defaultBrains();
  const viaMake = freshState();
  const makeResult = await runMake(viaMake, config, brains);
  assert.equal(makeResult.newDrafts.length, 9, "3 picks per niche, 3 niches");
  assert.equal(makeResult.picked, 9);
  assert.equal(makeResult.autopilotNote, "Autopilot is off.");

  const viaApi = freshState();
  const apiResult = await runDailyPick(viaApi, config, brains); // what POST /api/picks/run calls
  assert.equal(apiResult.newDrafts.length, 9);
  const shape = (d) => Object.keys(d).sort();
  assert.deepEqual(shape(makeResult.newDrafts[0]), shape(apiResult.newDrafts[0]));
  // Identical drafts except createdAt and the lifecycle history (each
  // run stamps its own timestamps — createdAt and history[].at).
  const { createdAt: _m, history: _hm, ...makeDraft } = makeResult.newDrafts[0];
  const { createdAt: _a, history: _ha, ...apiDraft } = apiResult.newDrafts[0];
  assert.deepEqual(makeDraft, apiDraft);

  // A second runMake does not re-draft the same picks.
  const second = await runMake(viaMake, config, brains);
  assert.equal(second.newDrafts.length, 0);
});

test("the CLI and the server wire the shared make function and scheduler", () => {
  const makeSrc = readFileSync(new URL("../src/make.js", import.meta.url), "utf8");
  assert.match(makeSrc, /import \{ runMake \} from "\.\/make-flow\.js"/);
  assert.match(makeSrc, /export \{ runMake \}/);
  assert.match(makeSrc, /await runMake\(state, config, brains\)/);
  const serverSrc = readFileSync(new URL("../src/server.js", import.meta.url), "utf8");
  assert.match(serverSrc, /import \{ runMake \} from "\.\/make-flow\.js"/);
  assert.match(serverSrc, /runSchedulerTick\(tickState, config, new Date\(\), \{\s*make: runMake,/);
  assert.match(serverSrc, /maybeFirstBootMake\(bootState, config\)/);
  assert.match(serverSrc, /setInterval\(tick, config\.schedulerIntervalMs\)/);
  assert.match(serverSrc, /send\(res, 202, \{\s*status: "rendering"/);
});
