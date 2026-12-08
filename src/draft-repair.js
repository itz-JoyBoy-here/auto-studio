// Repair stale drafts — drafts created by an older make run, before
// scripts and caption plans were part of a draft, or stripped of them
// since. A draft without a script or a caption plan fails the Muse
// quality review forever (missing hook/script/captions are hard
// blocks), so it sits in Drafts unpostable with no way forward —
// Approve just says no, and the UI shows nothing to approve.
// Repair rebuilds both from the draft's own pick data: the page
// brain writes the script, captions.js times it — exactly what a
// fresh make run would have attached. Pure over the draft object
// (plus brains); the caller owns saving state.
import { getPageBrain, writeScript } from "./brain.js";
import { ensureHookFirstPlan } from "./captions.js";
import { addHistory } from "./lifecycle.js";

// A draft needs repair when it is missing anything the quality
// review hard-blocks on that repair can rebuild: the script (and
// its beats/style) or a word-timed caption plan. A draft with both
// is left alone — repair never rewrites a good draft.
export function draftNeedsRepair(draft) {
  if (!draft || typeof draft !== "object") return false;
  const scriptMissing = typeof draft.script !== "string" || !draft.script.trim();
  const captionsMissing = !Array.isArray(draft.captions?.lines) || draft.captions.lines.length === 0;
  return scriptMissing || captionsMissing;
}

// Rebuild one draft's script + caption plan from its own pick data
// (title, hook, shape, page, duration). Both are always rebuilt
// together — a caption plan is timed to its script's words, so
// rebuilding only one leaves them out of sync. Never changes the
// draft's status: a waiting draft stays waiting, now postable.
// Returns { regenerated, missing, captionLines } where `missing`
// lists what was actually absent before the rebuild.
export function regenerateDraft(draft, brains) {
  if (!draft || typeof draft !== "object") {
    throw new Error("regenerateDraft needs a draft");
  }
  const missing = [];
  if (typeof draft.script !== "string" || !draft.script.trim()) missing.push("script");
  if (!Array.isArray(draft.captions?.lines) || draft.captions.lines.length === 0) missing.push("captions");

  const pick = {
    hook: draft.hook || draft.title || "",
    title: draft.title || draft.hook || "Untitled draft",
    format: draft.shape || "Explainer",
    page: draft.page || "",
  };
  const pageBrain = getPageBrain(brains, pick.page);
  const script = writeScript(pick, pageBrain, brains?.designer);
  const durationS = Math.max(1, Number(draft.durationS) || 30);
  // ensureHookFirstPlan, not buildCaptionPlan directly: the rebuilt
  // plan must open with the hook inside the first 6 seconds, the
  // same guarantee a fresh daily run gives (see src/captions.js).
  const captions = ensureHookFirstPlan({ hook: pick.hook, text: script.text }, durationS);

  draft.script = script.text;
  draft.beats = script.beats;
  draft.style = script.style;
  draft.captions = captions;
  addHistory(
    draft,
    "regenerated",
    `Regenerated script + caption plan (${captions.lines.length} caption lines).` +
      (missing.length ? ` Was missing: ${missing.join(", ")}.` : " Rebuilt on request."),
  );
  return { regenerated: true, missing, captionLines: captions.lines.length };
}

// Repair every stale draft in state, in place. Returns one entry
// per repaired draft ({ id, title, missing, captionLines }) so the
// caller can log what was regenerated. Good drafts are untouched.
export function repairStaleDrafts(state, brains) {
  const repaired = [];
  for (const draft of state?.drafts ?? []) {
    if (!draftNeedsRepair(draft)) continue;
    const result = regenerateDraft(draft, brains);
    repaired.push({ id: draft.id, title: draft.title, missing: result.missing, captionLines: result.captionLines });
  }
  return repaired;
}
