import test from "node:test";
import assert from "node:assert/strict";
import {
  qualityReview,
  platformCopy,
  dashboardInsights,
  hookStrength,
  suggestCaptionStyle,
  DURATION_WINDOW_S,
} from "../src/muse-ai.js";

// A realistic fixture-style draft: hook opens the script, captions
// present, no banned claims. Duration 34s — inside the fixture range,
// outside the 45–60s window, so it is "needs-work" (warning), NOT
// blocked. That is the deliberate duration decision (see muse-ai.js).
function goodDraft(overrides = {}) {
  const hook = "Your salary didn't shrink. Your money did.";
  return {
    id: "draft-@financewala:salary",
    title: "Why your salary feels smaller every year",
    page: "@financewala",
    hook,
    script: `${hook} This is about: Why your salary feels smaller every year. The problem in one line.`,
    captions: { lines: [{ start: 0, end: 5, text: "Your salary didn't shrink." }] },
    durationS: 34,
    score: 5.2,
    style: { tone: "Plain-spoken, rupee-first." },
    ...overrides,
  };
}

test("quality review passes a complete draft, with a duration warning only", () => {
  assert.deepEqual(DURATION_WINDOW_S, [45, 60]);
  const q = qualityReview(goodDraft());
  assert.equal(q.blocked, false);
  // 34s is outside 45–60s, so the verdict is needs-work, not pass —
  // but it is NOT blocked: the warning must never block posting.
  assert.equal(q.verdict, "needs-work");
  assert.ok(q.warnings.some((w) => w.includes("34s")));
  assert.equal(q.hookStrength, "strong"); // number-free but has "you" + direct address
  assert.equal(q.claimSafe, true);
});

test("quality review passes cleanly for a 45–60s draft with a strong hook", () => {
  const q = qualityReview(goodDraft({ durationS: 50, hook: "50% needs. 30% wants. 20% future you.", script: "50% needs. 30% wants. 20% future you. This is about the rule." }));
  assert.equal(q.verdict, "pass");
  assert.equal(q.blocked, false);
  assert.deepEqual(q.reasons, []);
  assert.deepEqual(q.warnings, []);
});

test("quality review FAILS and blocks on a missing hook, script, or captions", () => {
  const noHook = qualityReview(goodDraft({ hook: "", script: "No hook here." }));
  assert.equal(noHook.verdict, "fail");
  assert.equal(noHook.blocked, true);
  assert.ok(noHook.reasons.some((r) => r.includes("hook")));

  const noScript = qualityReview(goodDraft({ script: "" }));
  assert.equal(noScript.blocked, true);
  assert.ok(noScript.reasons.some((r) => r.includes("script")));

  const noCaptions = qualityReview(goodDraft({ captions: { lines: [] } }));
  assert.equal(noCaptions.blocked, true);
  assert.ok(noCaptions.reasons.some((r) => r.includes("captions")));
});

test("quality review FAILS and blocks on an unverified banned claim", () => {
  for (const word of ["million", "billion", "guaranteed"]) {
    const q = qualityReview(
      goodDraft({ title: `How to make $1 ${word}`, script: `${goodDraft().hook} Earn a ${word} here.` }),
    );
    assert.equal(q.blocked, true, word);
    assert.equal(q.claimSafe, false);
    assert.ok(q.reasons.some((r) => r.includes(word)));
  }
  // "Million" in a rules context is still unverified in this draft —
  // the review has no verified-claims field to consult, so it fails.
  const q = qualityReview(goodDraft({ script: `${goodDraft().hook} First to a million wins.` }));
  assert.equal(q.blocked, true);
});

test("quality review fails when the hook is not in the script", () => {
  const q = qualityReview(goodDraft({ script: "A completely different opening line." }));
  assert.equal(q.blocked, true);
  assert.ok(q.reasons.some((r) => r.includes("Hook is not in the script")));
});

test("hook strength is deterministic: number/question/you = strong, else plain", () => {
  assert.equal(hookStrength("100 rupees every day."), "strong");
  assert.equal(hookStrength("Which part do you struggle with?"), "strong");
  assert.equal(hookStrength("Your salary didn't shrink."), "strong");
  assert.equal(hookStrength("Budget apps compared."), "plain");
  assert.equal(hookStrength(""), "missing");
});

// --- platformCopy ---

test("platformCopy gives Instagram a caption and YouTube a title + description", () => {
  const draft = goodDraft();
  const ig = platformCopy(draft, "instagram");
  assert.equal(ig.platform, "instagram");
  assert.equal(ig.title, draft.title);
  assert.match(ig.caption, /Your salary didn't shrink/);
  assert.ok(ig.hashtags.length > 0);
  assert.ok(ig.hashtags.every((h) => h.startsWith("#")));

  const yt = platformCopy(draft, "youtube");
  assert.equal(yt.platform, "youtube");
  assert.equal(yt.title, draft.title);
  assert.match(yt.description, /Your salary didn't shrink/);
  assert.ok(yt.hashtags.includes("#Shorts"));
  // The two platforms get different copy from the same draft.
  assert.notEqual(ig.caption, yt.description);
});

test("platformCopy is deterministic and rejects unknown platforms", () => {
  const draft = goodDraft();
  assert.deepEqual(platformCopy(draft, "instagram"), platformCopy(draft, "instagram"));
  assert.deepEqual(platformCopy(draft, "youtube"), platformCopy(draft, "youtube"));
  assert.throws(() => platformCopy(draft, "tiktok"), /Unknown platform/);
  // A >100-char YouTube title is trimmed.
  const long = platformCopy(goodDraft({ title: "x".repeat(150) }), "youtube");
  assert.ok(long.title.length <= 100);
});

// --- dashboardInsights ---

test("dashboardInsights is computed from real dashboard numbers", () => {
  const note = dashboardInsights({
    picksToday: 3,
    draftsByStatus: { waiting: 2, approved: 1, "posted-now": 0, rejected: 0 },
    postedCrossPosts: 0,
    approvalStreak: 4,
    autopilotUnlockStreak: 10,
    autopilot: false,
    perReelViews: [
      { title: "Top reel", score: 5.2 },
      { title: "Second reel", score: 4.4 },
    ],
  });
  assert.match(note, /3 picks today/);
  assert.match(note, /Top reel.*5\.2x/);
  assert.match(note, /2 drafts waiting/);
  assert.match(note, /4\/10 toward the autopilot unlock/);

  const empty = dashboardInsights({
    picksToday: 0,
    draftsByStatus: { waiting: 0, approved: 0, "posted-now": 0, rejected: 0 },
    postedCrossPosts: 0,
    approvalStreak: 0,
    autopilotUnlockStreak: 10,
    autopilot: false,
    perReelViews: [],
  });
  assert.match(empty, /No picks today yet/);
  assert.match(empty, /No approval streak yet/);
});

test("suggestCaptionStyle picks a style per niche, always with a reason", () => {
  assert.equal(suggestCaptionStyle({ niche: "finance" }).styleId, "clean");
  assert.equal(suggestCaptionStyle({ niche: "tech" }).styleId, "neon");
  assert.equal(suggestCaptionStyle({ niche: "fitness" }).styleId, "karaoke");
  assert.equal(suggestCaptionStyle({}).styleId, "clean");
  assert.equal(suggestCaptionStyle({ niche: "unknown" }).styleId, "clean");
  for (const niche of ["finance", "tech", "fitness", "general"]) {
    const s = suggestCaptionStyle({ niche });
    assert.equal(typeof s.reason, "string");
    assert.ok(s.reason.length > 0);
  }
});
