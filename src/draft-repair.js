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
import { getPageBrain, writeScript, ensureLearnFields, MAX_LEARNED_NOTES } from "./brain.js";
import { ensureHookFirstPlan } from "./captions.js";
import { addHistory } from "./lifecycle.js";
import { nicheForPage } from "./niches.js";

// ------------------------------------------------------------------
// Page hygiene — drafts and brains from older runs can carry a
// blank page. Drafts made before the multi-page work always had a
// page, but a draft that lost it (or was built from a pick without
// one) shows up as "undefined" in the Drafts filter, "unknown" on
// the Dashboard, and — worst — gets its outcome learned into a
// phantom brains.pages[""] brain with a blank heading. Repair
// re-attributes those drafts from real data that survives: the
// pick, the script style, or the handle embedded in the draft id.
// ------------------------------------------------------------------

// Parse the page handle out of a draft id. Draft ids are
// `draft-<handle>:<reel>` (see src/picks.js), so the handle is real
// data embedded in the id — the last resort when the draft, its
// pick and its style all lost the page. Returns "" when the id does
// not carry a handle.
export function pageFromDraftId(id) {
  if (typeof id !== "string") return "";
  const match = id.match(/^draft-([^:]+):/);
  return match ? match[1] : "";
}

// Resolve a draft's page from every source that can still carry it:
// the draft itself, its pick, the page its script style recorded,
// then the handle embedded in its id. Returns "" only when none of
// those has a page — the caller must treat "" as "unknown", never
// as a page to key anything by.
export function resolveDraftPage(draft, picksById = new Map()) {
  if (!draft || typeof draft !== "object") return "";
  const pick = picksById.get(draft.pickId);
  return draft.page || pick?.page || draft.style?.page || pageFromDraftId(draft.id) || "";
}

// The quoted hook/topic inside a learned note, so a phantom brain's
// note can be matched back to the draft it came from. Positive
// notes read `hook 'X' worked`, rejected notes `'X' — topic to
// avoid`. Returns "" when the note carries no quoted text.
function quotedInNote(note) {
  if (typeof note !== "string") return "";
  const match = note.match(/hook '([^']+)' worked/) ?? note.match(/: '([^']+)' — topic to avoid/);
  return match ? match[1] : "";
}

// Repair page hygiene across state + brains, in place. Idempotent:
// a second run finds nothing to do.
//   (a) every draft with a falsy page gets one — from its pick, its
//       style, or its id — and its style.page is fixed to match;
//       every draft with no source gets one from its pick (legacy
//       drafts predate the source field);
//   (b) the phantom brains.pages[""] brain is deleted. Each of its
//       learned notes is checked first: a note that already exists
//       under the real page brain is a duplicate and is dropped; a
//       note that exists only under "" is moved to the page brain of
//       the draft it references (matched by its hook/topic); a note
//       whose draft cannot be found is dropped — it cannot be
//       attributed to any page.
//   (c) every brain's learned / hooksThatWorked / rejectedTopics
//       lists are deduped, and every brain gets a non-empty handle.
//   (d) every pick and draft without a niche gains one from its
//       page (see src/niches.js) — drafts made before niches
//       existed would otherwise file under "general" forever even
//       when their page is plainly a finance page.
// Returns { draftsRepaired, sourcesRepaired, viewsRepaired,
// nichesRepaired, phantomRemoved, notesMoved, notesDropped,
// brainsChanged } so the
// caller can log it. The caller owns saving state and brains when
// anything changed.
export function repairPageHygiene(state, brains) {
  const picksById = new Map((state?.picks ?? []).map((p) => [p.id, p]));
  const draftsRepaired = [];
  const sourcesRepaired = [];
  const viewsRepaired = [];
  const nichesRepaired = [];
  for (const draft of state?.drafts ?? []) {
    if (!draft) continue;
    const pick = picksById.get(draft.pickId);
    if (!draft.page) {
      const page = resolveDraftPage(draft, picksById);
      if (page) {
        draft.page = page;
        if (draft.style && typeof draft.style === "object") draft.style.page = page;
        draftsRepaired.push({ id: draft.id, page });
      }
      // A draft with no page and nothing to resolve it from is left
      // alone — the UI guards hide it rather than inventing a page.
    }
    // Same repair for the source: a legacy draft predates the
    // source field, so backfill it from its pick while we are here.
    // This is a separate step from the page repair because the pick
    // only gains a source once the multi collectors have run.
    if (!draft.source && pick?.source) {
      draft.source = pick.source;
      sourcesRepaired.push({ id: draft.id, source: pick.source });
    }
    // Same repair for the views: drafts made before the voiceover
    // existed never stored them, and the narration's number line
    // ("52,000 views, 5.2 times the usual") needs them. Backfill
    // from the pick — the draft's own score is already there.
    if (draft.views == null && pick?.views != null) {
      draft.views = pick.views;
      viewsRepaired.push({ id: draft.id, views: pick.views });
    }
    // Same repair for the niche: a legacy draft predates niches, so
    // backfill it from its (now repaired) page. A page that is not
    // mapped to any niche files under "general" — never blank.
    if (!draft.niche && draft.page) {
      draft.niche = nicheForPage(draft.page);
      nichesRepaired.push({ id: draft.id, niche: draft.niche });
    }
  }
  // Picks get the same backfill — a legacy pick without a niche
  // would otherwise show under "general" on the Niches view.
  for (const pick of state?.picks ?? []) {
    if (pick && !pick.niche && pick.page) {
      pick.niche = nicheForPage(pick.page);
      nichesRepaired.push({ id: pick.id, niche: pick.niche });
    }
  }

  let phantomRemoved = false;
  let notesMoved = 0;
  let notesDropped = 0;
  let brainsChanged = false;
  if (brains?.pages && Object.hasOwn(brains.pages, "")) {
    const phantom = brains.pages[""];
    for (const note of [...(phantom.learned ?? [])]) {
      const quoted = quotedInNote(note);
      const draft = (state?.drafts ?? []).find((d) => d && (d.hook === quoted || d.title === quoted));
      const targetPage = draft ? resolveDraftPage(draft, picksById) : "";
      if (targetPage) {
        if (!brains.pages[targetPage]) brains.pages[targetPage] = getPageBrain(brains, targetPage);
        const targetBrain = ensureLearnFields(brains.pages[targetPage]);
        if (targetBrain.learned.includes(note)) {
          notesDropped += 1; // already under the real page — duplicate
        } else {
          targetBrain.learned = [...targetBrain.learned, note].slice(-MAX_LEARNED_NOTES);
          notesMoved += 1;
        }
      } else {
        notesDropped += 1; // no draft to attribute it to — cannot keep it anywhere real
      }
    }
    delete brains.pages[""];
    phantomRemoved = true;
    brainsChanged = true;
  }

  for (const [key, brain] of Object.entries(brains?.pages ?? {})) {
    if (!brain || typeof brain !== "object") continue;
    for (const field of ["learned", "hooksThatWorked", "rejectedTopics"]) {
      if (Array.isArray(brain[field])) {
        const deduped = [...new Set(brain[field])];
        if (deduped.length !== brain[field].length) {
          brain[field] = deduped;
          brainsChanged = true;
        }
      }
    }
    if (!brain.handle) {
      brain.handle = key;
      brainsChanged = true;
    }
  }

  return { draftsRepaired, sourcesRepaired, viewsRepaired, nichesRepaired, phantomRemoved, notesMoved, notesDropped, brainsChanged };
}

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
export function regenerateDraft(draft, brains, picksById = new Map()) {
  if (!draft || typeof draft !== "object") {
    throw new Error("regenerateDraft needs a draft");
  }
  const missing = [];
  if (typeof draft.script !== "string" || !draft.script.trim()) missing.push("script");
  if (!Array.isArray(draft.captions?.lines) || draft.captions.lines.length === 0) missing.push("captions");

  // The page is resolved the same way the hygiene repair does it —
  // a page-less draft rebuilt with page "" would get a blank
  // style.page and land back in the phantom-brain path.
  const pick = {
    hook: draft.hook || draft.title || "",
    title: draft.title || draft.hook || "Untitled draft",
    format: draft.shape || "Explainer",
    page: resolveDraftPage(draft, picksById),
  };
  const pageBrain = getPageBrain(brains, pick.page);
  const script = writeScript(pick, pageBrain, brains?.designer);
  // Keep the resolved page on the draft itself, not just in the
  // rebuilt style — a page-less draft that only gains a style.page
  // still shows as "undefined" in the Drafts filter.
  if (!draft.page && pick.page) draft.page = pick.page;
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
  const picksById = new Map((state?.picks ?? []).map((p) => [p.id, p]));
  for (const draft of state?.drafts ?? []) {
    if (!draftNeedsRepair(draft)) continue;
    const result = regenerateDraft(draft, brains, picksById);
    repaired.push({ id: draft.id, title: draft.title, missing: result.missing, captionLines: result.captionLines });
  }
  return repaired;
}
