import test from "node:test";
import assert from "node:assert/strict";
import { defaultBrains, loadBrains } from "../src/brain.js";
import { qualityReview } from "../src/muse-ai.js";
import { draftNeedsRepair, regenerateDraft, repairStaleDrafts } from "../src/draft-repair.js";

// A draft the way an older make run left it: title/hook/page/shape/
// duration, but no script, beats, style or captions — exactly the
// state the live test found on the user's machine.
function staleDraft(overrides = {}) {
  return {
    id: "draft-@financewala:salary",
    pickId: "@financewala:salary",
    page: "@financewala",
    title: "Why your salary feels smaller every year",
    shape: "Explainer",
    durationS: 34,
    hook: "Your salary didn't shrink. Your money did.",
    score: 5.2,
    status: "waiting",
    createdAt: "2026-12-08T00:00:00.000Z",
    history: [{ event: "created", at: "2026-12-08T00:00:00.000Z", detail: "Draft created." }],
    ...overrides,
  };
}

function goodDraft(overrides = {}) {
  const d = staleDraft(overrides);
  regenerateDraft(d, defaultBrains());
  return d;
}

// --- draftNeedsRepair ---

test("draftNeedsRepair: stale drafts need repair, complete drafts do not", () => {
  assert.equal(draftNeedsRepair(staleDraft()), true);
  assert.equal(draftNeedsRepair(staleDraft({ script: "Some script." })), true); // captions still missing
  assert.equal(
    draftNeedsRepair(staleDraft({ captions: { lines: [{ start: 0, end: 1, text: "hi" }] } })),
    true, // script still missing
  );
  assert.equal(draftNeedsRepair(goodDraft()), false);
  assert.equal(draftNeedsRepair(staleDraft({ script: "   " })), true); // blank script counts as missing
  assert.equal(draftNeedsRepair(null), false);
});

// --- regenerateDraft ---

test("regenerateDraft rebuilds script (hook first), beats, style and a timed caption plan", () => {
  const d = staleDraft();
  const result = regenerateDraft(d, defaultBrains());
  assert.equal(result.regenerated, true);
  assert.deepEqual(result.missing, ["script", "captions"]);
  assert.ok(result.captionLines > 0);

  assert.ok(d.script.startsWith(d.hook), "script opens with the hook");
  assert.ok(Array.isArray(d.beats) && d.beats.length > 0, "beats present");
  assert.match(d.beats[0], /Hook \(first 6 seconds\)/);
  assert.equal(d.style.page, "@financewala");
  assert.ok(d.captions.lines.length > 0, "caption lines present");
  assert.equal(d.captions.format, "9:16");
  assert.ok(d.captions.lines.every((l) => l.start < l.end && typeof l.text === "string" && l.text), "lines are timed");
  assert.equal(d.captions.lines[0].start, 0);
  assert.ok(d.captions.lines.at(-1).end <= d.durationS, "plan ends within the duration");

  // Identity fields untouched; status untouched (still waiting).
  assert.equal(d.id, "draft-@financewala:salary");
  assert.equal(d.title, "Why your salary feels smaller every year");
  assert.equal(d.hook, "Your salary didn't shrink. Your money did.");
  assert.equal(d.status, "waiting");
  assert.ok(d.history.some((h) => h.event === "regenerated"), "regeneration is in the lifecycle history");
});

test("regenerateDraft on a draft missing only captions keeps the reason in the result", () => {
  const d = staleDraft({ script: "Your salary didn't shrink. Your money did. This is about: Why your salary feels smaller every year." });
  const result = regenerateDraft(d, defaultBrains());
  assert.deepEqual(result.missing, ["captions"]);
  assert.ok(d.captions.lines.length > 0);
});

test("a regenerated draft passes the Muse quality review (no hard blocks)", () => {
  const d = staleDraft();
  assert.equal(qualityReview(d).blocked, true, "stale draft is blocked before repair");
  assert.deepEqual(qualityReview(d).reasons, ["Hook is not in the script.", "Missing script.", "Missing captions."]);
  regenerateDraft(d, defaultBrains());
  const review = qualityReview(d);
  assert.equal(review.blocked, false, `regenerated draft must not be blocked: ${review.reasons.join(" ")}`);
  assert.equal(review.verdict, "needs-work", "duration warning only — still postable");
});

test("regenerateDraft works with the real brains file, not just defaults", () => {
  const d = staleDraft();
  regenerateDraft(d, loadBrains());
  assert.ok(d.script.includes(d.hook));
  assert.ok(d.captions.lines.length > 0);
});

test("regenerateDraft rejects a missing draft", () => {
  assert.throws(() => regenerateDraft(null, defaultBrains()), /needs a draft/);
});

// --- repairStaleDrafts ---

test("repairStaleDrafts repairs only the stale drafts and leaves good ones untouched", () => {
  const stale = staleDraft();
  const good = goodDraft({ id: "draft-good", pickId: "good" });
  const goodBefore = JSON.stringify(good);
  const state = { drafts: [stale, good] };

  const repaired = repairStaleDrafts(state, defaultBrains());
  assert.equal(repaired.length, 1);
  assert.equal(repaired[0].id, "draft-@financewala:salary");
  assert.deepEqual(repaired[0].missing, ["script", "captions"]);
  assert.ok(repaired[0].captionLines > 0);

  assert.ok(stale.script && stale.captions.lines.length > 0, "stale draft repaired");
  assert.equal(JSON.stringify(good), goodBefore, "good draft untouched");
  assert.equal(qualityReview(stale).blocked, false, "repaired draft is postable");
});

test("repairStaleDrafts is idempotent — a second run repairs nothing", () => {
  const state = { drafts: [staleDraft()] };
  assert.equal(repairStaleDrafts(state, defaultBrains()).length, 1);
  assert.equal(repairStaleDrafts(state, defaultBrains()).length, 0);
});

test("repairStaleDrafts tolerates an empty state", () => {
  assert.deepEqual(repairStaleDrafts({ drafts: [] }, defaultBrains()), []);
  assert.deepEqual(repairStaleDrafts({}, defaultBrains()), []);
});
