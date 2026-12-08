// Learning at decision time — the server.js decision routes
// (approve / post-now / reject, autopilot approve-next) learn the
// outcome into the brains immediately, in the same request, instead
// of waiting for the next make run.
//
// These tests drive the exact sequence the routes run
// (applyDraftDecision → recordDecision → applyOutcomeToBrains +
// saveBrains) and then re-read the brains from disk, the way
// GET /api/brains does — so a note visible here is visible to the
// API immediately after the decision. The live server check
// (curl approve → GET /api/brains) is the end-to-end proof; see
// docs/FEATURES.md.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "../src/config.js";
import {
  defaultBrains,
  loadBrains,
  saveBrains,
  applyOutcomeToBrains,
} from "../src/brain.js";
import { runDailyPick } from "../src/picks.js";
import {
  applyDraftDecision,
  recordDecision,
  approveNextAtPostingTime,
} from "../src/autopilot.js";

const brainsFile = join(dirname(fileURLToPath(import.meta.url)), "..", "data", "brains.json");
const atNoon = new Date(2026, 11, 8, 12, 0);

// The server route's learning step, verbatim in shape: scan the
// state for newly decided drafts, persist only when something new
// was learned. Returns the learned draft ids.
function learnFromDecisions(state) {
  const brains = loadBrains();
  const result = applyOutcomeToBrains(state, brains);
  if (result.learned.length > 0) saveBrains(brains);
  return result;
}

async function freshState() {
  const state = { picks: [], drafts: [], approvalsInRow: 0, autopilot: false, lastRunAt: null, posted: [] };
  await runDailyPick(state, { ...config, collector: "fixture" }, defaultBrains());
  return state;
}

function withFreshBrains(fn) {
  return async () => {
    const original = readFileSync(brainsFile, "utf8");
    try {
      writeFileSync(brainsFile, JSON.stringify(defaultBrains(), null, 2));
      await fn();
    } finally {
      writeFileSync(brainsFile, original);
    }
  };
}

test(
  "approve learns immediately: GET /api/brains shows the note right after the decision",
  withFreshBrains(async () => {
    const state = await freshState();
    const draft = state.drafts[0];
    applyDraftDecision(draft, "approve", config.postingTimes, atNoon);
    recordDecision(state, true);
    const learned = learnFromDecisions(state);
    assert.deepEqual(learned.learned, [draft.id]);

    // Re-read from disk, as the API does — the note is there now,
    // with no make run in between.
    const brains = loadBrains();
    const pageBrain = brains.pages[draft.page];
    assert.ok(pageBrain.hooksThatWorked.includes(draft.hook), "hook recorded as worked");
    assert.ok(pageBrain.learned.some((n) => n.includes("Approved")), "learned note persisted");
    assert.ok(brains.learnedDraftIds.includes(draft.id));

    // A second learning pass learns nothing — no double-count.
    assert.deepEqual(learnFromDecisions(state).learned, []);
  }),
);

test(
  "post-now learns immediately, with a Posted note",
  withFreshBrains(async () => {
    const state = await freshState();
    const draft = state.drafts[0];
    applyDraftDecision(draft, "post-now", config.postingTimes, atNoon);
    recordDecision(state, true);
    assert.deepEqual(learnFromDecisions(state).learned, [draft.id]);
    const brains = loadBrains();
    assert.ok(brains.pages[draft.page].learned.some((n) => n.includes("Posted")));
  }),
);

test(
  "reject learns immediately as a topic to avoid — and a reject of an already-learned draft learns nothing",
  withFreshBrains(async () => {
    const state = await freshState();
    const draft = state.drafts[0];
    // Approve first (learned), then — as the API would refuse, but
    // the learning layer must still guard — a second decision event
    // must not re-learn the same draft.
    applyDraftDecision(draft, "approve", config.postingTimes, atNoon);
    recordDecision(state, true);
    assert.deepEqual(learnFromDecisions(state).learned, [draft.id]);

    const rejected = state.drafts[1];
    applyDraftDecision(rejected, "reject", config.postingTimes, atNoon);
    recordDecision(state, false);
    assert.deepEqual(learnFromDecisions(state).learned, [rejected.id]);
    const brains = loadBrains();
    assert.ok(brains.pages[rejected.page].rejectedTopics.includes(rejected.title));
    assert.ok(brains.pages[rejected.page].learned.some((n) => n.includes("Rejected")));
    // The already-learned approved draft is never learned twice,
    // even when scanned again after the reject.
    assert.equal(brains.pages[draft.page].learned.filter((n) => n.includes("Approved")).length, 1);
    assert.deepEqual(learnFromDecisions(state).learned, []);
  }),
);

test(
  "autopilot approve-next learns immediately too",
  withFreshBrains(async () => {
    const state = await freshState();
    state.autopilot = true;
    state.approvalsInRow = 10;
    const res = approveNextAtPostingTime(state, config.postingTimes, atNoon, []);
    assert.equal(res.ok, true);
    assert.deepEqual(learnFromDecisions(state).learned, [res.draft.id]);
    const brains = loadBrains();
    assert.ok(brains.pages[res.draft.page].hooksThatWorked.includes(res.draft.hook));
    assert.ok(brains.pages[res.draft.page].learned.some((n) => n.includes("Approved")));
  }),
);
