import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  defaultBrains,
  learnFromOutcome,
  applyOutcomeToBrains,
  MAX_HOOKS_WORKED,
  MAX_REJECTED_TOPICS,
} from "../src/brain.js";
import { runMake } from "../src/make-flow.js";
import { config } from "../src/config.js";

const brainsFile = join(dirname(fileURLToPath(import.meta.url)), "..", "data", "brains.json");

function draft(overrides = {}) {
  return {
    id: "draft-@financewala:salary",
    pickId: "@financewala:salary",
    page: "@financewala",
    title: "Why your salary feels smaller every year",
    shape: "Explainer",
    durationS: 34,
    hook: "Your salary didn't shrink. Your money did.",
    score: 5.2,
    status: "approved",
    history: [
      { event: "created", at: "2026-12-08T06:00:00.000Z" },
      { event: "approved", at: "2026-12-08T13:05:00.000Z" },
    ],
    ...overrides,
  };
}

// --- learnFromOutcome: approved / posted ---

test("learnFromOutcome: an approved draft's hook joins hooksThatWorked with a learned note", () => {
  const brains = defaultBrains();
  const d = draft();
  const result = learnFromOutcome(brains, d, { decision: "approved", score: 5.2, date: "2026-12-08" });
  assert.equal(result.applied, true);
  assert.match(result.note, /Approved 2026-12-08/);
  assert.match(result.note, /Your salary didn't shrink\. Your money did\./);
  assert.match(result.note, /5\.2x/);
  assert.match(result.note, /Explainer format/);

  const brain = brains.pages["@financewala"];
  assert.ok(brain.hooksThatWorked.includes(d.hook), "hook recorded as worked");
  assert.ok(brain.learned.includes(result.note), "note surfaced in the brain's learned list");
  assert.ok(brain.learnedDraftIds === undefined, "learned ids live on brains, not the page");
  assert.ok(brains.learnedDraftIds.includes(d.id), "draft id marked learned");
});

test("learnFromOutcome: post-now counts as a worked outcome too", () => {
  const brains = defaultBrains();
  const result = learnFromOutcome(brains, draft(), { decision: "posted-now", score: 4.4, date: "2026-12-08" });
  assert.equal(result.applied, true);
  assert.match(result.note, /Posted 2026-12-08/);
  assert.ok(brains.pages["@financewala"].hooksThatWorked.includes("Your salary didn't shrink. Your money did."));
});

test("learnFromOutcome: a rejected draft's topic joins rejectedTopics, not hooksThatWorked", () => {
  const brains = defaultBrains();
  const d = draft({ status: "rejected" });
  const result = learnFromOutcome(brains, d, { decision: "rejected", date: "2026-12-08" });
  assert.equal(result.applied, true);
  assert.match(result.note, /Rejected 2026-12-08/);
  assert.match(result.note, /topic to avoid/);

  const brain = brains.pages["@financewala"];
  assert.ok(brain.rejectedTopics.includes(d.title), "topic recorded as rejected");
  assert.equal(brain.hooksThatWorked.includes(d.hook), true, "hook was already seeded — learning adds nothing here");
  assert.equal(brain.learned.includes(result.note), true);
});

test("learnFromOutcome: unknown decisions are not applied", () => {
  const brains = defaultBrains();
  const before = JSON.stringify(brains);
  assert.deepEqual(learnFromOutcome(brains, draft(), { decision: "maybe" }), {
    applied: false,
    reason: "Unknown decision: maybe",
  });
  assert.equal(JSON.stringify(brains), before, "brains untouched");
});

test("learnFromOutcome: the same draft is never learned twice", () => {
  const brains = defaultBrains();
  const d = draft();
  assert.equal(learnFromOutcome(brains, d, { decision: "approved", date: "2026-12-08" }).applied, true);
  const second = learnFromOutcome(brains, d, { decision: "approved", date: "2026-12-08" });
  assert.equal(second.applied, false);
  assert.match(second.reason, /already learned/);
  assert.equal(brains.pages["@financewala"].learned.length, 1, "no duplicate note");
});

test("learnFromOutcome: hooks dedupe and cap at 10, newest kept", () => {
  const brains = defaultBrains();
  for (let i = 1; i <= 12; i++) {
    const d = draft({ id: `draft-hook-${i}`, hook: `Hook number ${i} works.` });
    assert.equal(learnFromOutcome(brains, d, { decision: "approved", date: "2026-12-08" }).applied, true);
  }
  const hooks = brains.pages["@financewala"].hooksThatWorked;
  assert.equal(hooks.length, MAX_HOOKS_WORKED);
  assert.equal(hooks.includes("Hook number 1 works."), false, "oldest hook dropped");
  assert.equal(hooks.includes("Hook number 2 works."), false, "second-oldest dropped");
  assert.equal(hooks.includes("Hook number 12 works."), true, "newest kept");
  // Same hook twice (two drafts) is stored once.
  const again = learnFromOutcome(brains, draft({ id: "draft-hook-again", hook: "Hook number 12 works." }), {
    decision: "approved",
    date: "2026-12-08",
  });
  assert.equal(again.applied, true);
  assert.equal(hooks.filter((h) => h === "Hook number 12 works.").length, 1);
});

test("learnFromOutcome: rejected topics dedupe and cap at 10", () => {
  const brains = defaultBrains();
  for (let i = 1; i <= 12; i++) {
    learnFromOutcome(brains, draft({ id: `draft-rej-${i}`, title: `Topic ${i}` }), {
      decision: "rejected",
      date: "2026-12-08",
    });
  }
  const topics = brains.pages["@financewala"].rejectedTopics;
  assert.equal(topics.length, MAX_REJECTED_TOPICS);
  assert.equal(topics.includes("Topic 1"), false);
  assert.equal(topics.includes("Topic 12"), true);
});

test("learnFromOutcome: a page with no brain yet gets one created and persisted", () => {
  const brains = defaultBrains();
  const d = draft({ page: "@wealthwisdom", id: "draft-@wealthwisdom:x", pickId: "@wealthwisdom:x" });
  const result = learnFromOutcome(brains, d, { decision: "approved", score: 5.2, date: "2026-12-08" });
  assert.equal(result.applied, true);
  assert.ok(brains.pages["@wealthwisdom"], "fallback brain persisted into brains.pages");
  assert.equal(brains.pages["@wealthwisdom"].handle, "@wealthwisdom");
  assert.ok(brains.pages["@wealthwisdom"].hooksThatWorked.includes(d.hook));
});

test("learnFromOutcome: brains saved before learning existed still work (missing lists)", () => {
  const brains = defaultBrains();
  delete brains.pages["@financewala"].learned;
  delete brains.pages["@financewala"].rejectedTopics;
  delete brains.learnedDraftIds;
  const result = learnFromOutcome(brains, draft(), { decision: "rejected", date: "2026-12-08" });
  assert.equal(result.applied, true);
  assert.ok(Array.isArray(brains.pages["@financewala"].learned));
  assert.ok(Array.isArray(brains.learnedDraftIds));
});

// --- applyOutcomeToBrains: scanning draft history ---

test("applyOutcomeToBrains learns each decided draft once, from its history", () => {
  const brains = defaultBrains();
  const state = {
    picks: [{ id: "@financewala:salary", score: 5.2, views: 52000 }],
    drafts: [
      draft(), // approved
      draft({ id: "draft-@moneymind:emisip", pickId: "@moneymind:emisip", page: "@moneymind", title: "EMI vs SIP", hook: "Five minutes of maths.", shape: "Explainer", score: 3.3, status: "rejected", history: [{ event: "created", at: "2026-12-08T06:00:00.000Z" }, { event: "rejected", at: "2026-12-08T13:06:00.000Z" }] }),
      draft({ id: "draft-@financewala:503020", pickId: "@financewala:503020", title: "The 50/30/20 rule", hook: "50% needs. 30% wants. 20% future you.", score: 4.4, status: "posted-now", history: [{ event: "created", at: "2026-12-08T06:00:00.000Z" }, { event: "posted", at: "2026-12-08T13:07:00.000Z" }] }),
      // Autopilot adds BOTH "approved" and "autopilot-approved" — still one outcome.
      draft({ id: "draft-@financewala:100aday", pickId: "@financewala:100aday", title: "The 100-rupee-a-day habit", hook: "One hundred rupees. Every single day.", score: 3.8, status: "approved", history: [{ event: "created", at: "2026-12-08T06:00:00.000Z" }, { event: "approved", at: "2026-12-08T13:00:00.000Z" }, { event: "autopilot-approved", at: "2026-12-08T13:00:00.000Z" }] }),
      // Waiting draft: no decision event, nothing to learn.
      draft({ id: "draft-waiting", pickId: "@financewala:budgetapps", title: "Budget apps compared", hook: "I compared them.", status: "waiting", history: [{ event: "created", at: "2026-12-08T06:00:00.000Z" }] }),
    ],
  };

  const first = applyOutcomeToBrains(state, brains);
  assert.deepEqual(first.learned.sort(), [
    "draft-@financewala:100aday",
    "draft-@financewala:503020",
    "draft-@financewala:salary",
    "draft-@moneymind:emisip",
  ]);
  assert.equal(first.notes.length, 4);
  assert.ok(first.notes.some((n) => n.includes("Approved 2026-12-08")), "note uses the history date");
  assert.ok(brains.pages["@moneymind"].rejectedTopics.includes("EMI vs SIP"));
  assert.ok(brains.pages["@financewala"].hooksThatWorked.includes("50% needs. 30% wants. 20% future you."));

  // Second scan learns nothing — idempotent.
  const second = applyOutcomeToBrains(state, brains);
  assert.deepEqual(second, { learned: [], notes: [] });
});

test("applyOutcomeToBrains tolerates empty state", () => {
  assert.deepEqual(applyOutcomeToBrains({ drafts: [], picks: [] }, defaultBrains()), { learned: [], notes: [] });
  assert.deepEqual(applyOutcomeToBrains({}, defaultBrains()), { learned: [], notes: [] });
});

// --- Wiring: the shared make flow learns on every run ---

test("runMake learns decided drafts and reports them (brains file restored after)", async () => {
  const originalBrains = readFileSync(brainsFile, "utf8");
  try {
    const brains = defaultBrains();
    const state = {
      picks: [],
      drafts: [draft()],
      approvalsInRow: 0,
      autopilot: false,
      lastRunAt: null,
      scheduler: { lastPickDate: null, handledPosts: {} },
    };
    const result = await runMake(state, { ...config, collector: "fixture", picksPerDay: 0 }, brains);
    assert.deepEqual(result.learned.learned, ["draft-@financewala:salary"]);
    assert.equal(result.learned.notes.length, 1);
    assert.ok(brains.pages["@financewala"].learned.length >= 1);
    // And the brains were persisted (GET /api/brains serves the file).
    const saved = JSON.parse(readFileSync(brainsFile, "utf8"));
    assert.ok(saved.pages["@financewala"].learned.some((n) => n.includes("Approved")));
  } finally {
    writeFileSync(brainsFile, originalBrains);
  }
});
