import test from "node:test";
import assert from "node:assert/strict";
import { defaultBrains, getPageBrain, writeScript } from "../src/brain.js";
import { buildCaptionPlan, srtTime } from "../src/captions.js";
import { runDailyPick } from "../src/picks.js";
import { config } from "../src/config.js";
import {
  nextPostingTime,
  applyDraftDecision,
  approveNextAtPostingTime,
} from "../src/autopilot.js";

// --- Brains ---

test("brains are seeded from the fixture pages", () => {
  const brains = defaultBrains();
  assert.equal(brains.pages["@financewala"].tone.includes("rupee"), true);
  assert.equal(brains.pages["@moneymind"].tone.includes("maths"), true);
  assert.ok(brains.designer.brandGuidelines.length >= 3);
  assert.ok(brains.designer.competitorNotes.length >= 1);
});

test("unknown page falls back to the shared guidelines, not a crash", () => {
  const brains = defaultBrains();
  const brain = getPageBrain(brains, "@nobody");
  assert.equal(brain.handle, "@nobody");
  assert.match(brain.notes, /shared brand guidelines/);
});

test("writeScript keeps the pick's hook, beats follow the shape, style is attached", () => {
  const brains = defaultBrains();
  const pick = { hook: "Your salary didn't shrink.", title: "Why your salary feels smaller", format: "List", durationS: 28 };
  const script = writeScript(pick, getPageBrain(brains, "@financewala"), brains.designer);
  assert.match(script.text, /Your salary didn't shrink/);
  assert.equal(script.beats[0].startsWith("Hook"), true);
  assert.equal(script.beats.length, 5);
  assert.equal(script.style.page, "@financewala");
  assert.ok(script.style.guidelines.length > 0);
  // A different shape gets different beats.
  const story = writeScript({ ...pick, format: "Story" }, getPageBrain(brains, "@financewala"), brains.designer);
  assert.match(story.beats[2], /turn/);
});

// --- Caption plan ---

test("caption plan is word-timed, covers the whole reel, and is deterministic", () => {
  const script = { hook: "Hook line.", text: "one two three four five six seven eight nine ten" };
  const a = buildCaptionPlan(script, 20);
  const b = buildCaptionPlan(script, 20);
  assert.deepEqual(a, b);
  assert.equal(a.hook, "Hook line.");
  assert.equal(a.format, "9:16");
  assert.equal(a.lines[0].start, 0);
  assert.equal(a.lines.at(-1).end, 20);
  assert.ok(a.lines.every((l) => l.end > l.start));
  assert.ok(a.lines.every((l) => l.text.split(" ").length <= 5));
  assert.equal(a.lines.map((l) => l.text).join(" "), script.text);
  assert.match(a.note, /demo background, not real footage/);
  assert.match(a.srt, /00:00:00,000 --> 00:00:10,000/);
});

test("srt timestamps are HH:MM:SS,mmm", () => {
  assert.equal(srtTime(0), "00:00:00,000");
  assert.equal(srtTime(65.5), "00:01:05,500");
});

// --- Make flow: runDailyPick attaches script + style + captions ---

test("daily run drafts carry a script in the page's style and a caption plan", async () => {
  const state = { picks: [], drafts: [], approvalsInRow: 0, autopilot: false, lastRunAt: null };
  const { newDrafts } = await runDailyPick(state, config, defaultBrains());
  assert.equal(newDrafts.length, 9, "3 picks per niche, 3 niches");
  for (const d of newDrafts) {
    assert.equal(d.status, "waiting");
    assert.ok(d.page.startsWith("@"));
    assert.match(d.script, new RegExp(d.hook.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").slice(0, 20)));
    assert.equal(d.style.page, d.page);
    assert.ok(d.captions.lines.length > 0);
    assert.equal(d.captions.lines.at(-1).end, d.durationS);
    assert.match(d.captions.note, /demo background/);
  }
  // A second run does not re-draft the same picks.
  const second = await runDailyPick(state, config, defaultBrains());
  assert.equal(second.newDrafts.length, 0);
});

// --- Approval gate: three distinct outcomes ---

test("approve schedules for the next posting time, post-now does not, reject resets", () => {
  const times = ["13:00", "19:30"];
  const atNoon = new Date(2026, 11, 8, 12, 0);
  const d1 = { status: "waiting" };
  applyDraftDecision(d1, "approve", times, atNoon);
  assert.equal(d1.status, "approved");
  assert.equal(d1.scheduledFor, "13:00");
  const d2 = { status: "waiting" };
  applyDraftDecision(d2, "post-now", times, atNoon);
  assert.equal(d2.status, "posted-now");
  assert.equal(d2.scheduledFor, null);
  const d3 = { status: "waiting" };
  applyDraftDecision(d3, "reject", times, atNoon);
  assert.equal(d3.status, "rejected");
  assert.throws(() => applyDraftDecision({ status: "waiting" }, "delete", times, atNoon), /Unknown draft decision/);
});

test("nextPostingTime picks the next slot today, or tomorrow's first slot", () => {
  const times = ["13:00", "19:30"];
  assert.equal(nextPostingTime(new Date(2026, 11, 8, 6, 0), times), "13:00");
  assert.equal(nextPostingTime(new Date(2026, 11, 8, 13, 0), times), "19:30");
  assert.equal(nextPostingTime(new Date(2026, 11, 8, 20, 0), times), "13:00");
});

// --- Autopilot approval at posting time ---

test("autopilot approves the oldest waiting draft at the posting time", () => {
  const times = ["13:00", "19:30"];
  const now = new Date(2026, 11, 8, 12, 0);
  // Drafts here are realistic: hook opens the script, captions
  // present, no banned claims — so they pass the Muse quality review
  // (a failing draft would be skipped, see test/crosspost-dashboard).
  const valid = (id, title) => ({
    id,
    status: "waiting",
    title,
    hook: "Your salary didn't shrink. Your money did.",
    script: "Your salary didn't shrink. Your money did. This is about the salary reel.",
    captions: { lines: [{ start: 0, end: 5, text: "Your salary didn't shrink." }] },
    durationS: 34,
  });
  const off = { drafts: [valid("a", "First")], approvalsInRow: 10, autopilot: false };
  assert.equal(approveNextAtPostingTime(off, times, now).ok, false);

  const on = {
    drafts: [valid("a", "First"), valid("b", "Second")],
    approvalsInRow: 10,
    autopilot: true,
  };
  const res = approveNextAtPostingTime(on, times, now);
  assert.equal(res.ok, true);
  assert.equal(res.draft.id, "a");
  assert.equal(res.draft.status, "approved");
  assert.equal(res.draft.scheduledFor, "13:00");
  assert.equal(res.draft.approvedBy, "autopilot");
  assert.equal(on.approvalsInRow, 11);
  assert.equal(on.drafts[1].status, "waiting");

  const empty = { drafts: [], approvalsInRow: 10, autopilot: true };
  assert.equal(approveNextAtPostingTime(empty, times, now).ok, false);
});
